"""The default category baseline and the sync of existing trees with it."""

import pytest
from sqlalchemy import delete
from sqlalchemy import select
from src.finance.default_categories import default_categories
from src.finance.default_sync import sync_defaults_for_user
from src.finance.models import CategoryModel
from src.finance.models import TransactionModel
from src.finance.schemas import CategoryCreate
from src.finance.schemas import CategoryType
from src.finance.schemas import TransactionCreate
from src.finance.schemas import TransactionType
from src.finance.service import CategoryService
from src.finance.service import TransactionService

#: The baseline every tree should reach: nine expense roots and one income root.
EXPENSE_ROOTS = 9
INCOME_ROOTS = 1
SUBCATEGORIES = 72


def _find(categories, name, parent=None):
    """Category by name, optionally only among the children of the given parent."""
    for category in categories:
        if category.name != name:
            continue
        if parent is None:
            if category.parent_id is None:
                return category
        elif category.parent_id == parent.id:
            return category
    return None


async def _load(session_maker, user_id):
    """All categories of the user, read in their own session."""
    async with session_maker() as session:
        rows = await session.execute(select(CategoryModel).where(CategoryModel.user_id == user_id))
        return list(rows.scalars().all())


async def _drop_categories(session_maker, user_id):
    """Removes the whole tree, children first: the parent foreign key is not deferrable."""
    async with session_maker() as session:
        await session.execute(
            delete(CategoryModel).where(CategoryModel.user_id == user_id, CategoryModel.parent_id.is_not(None))
        )
        await session.execute(delete(CategoryModel).where(CategoryModel.user_id == user_id))
        await session.commit()


def test_default_tree_shape():
    specs = default_categories()

    expense = [spec for spec, category_type in specs if category_type == "expense"]
    income = [spec for spec, category_type in specs if category_type == "income"]

    assert len(expense) == EXPENSE_ROOTS
    assert len(income) == INCOME_ROOTS
    assert sum(len(spec[3]) for spec in expense + income) == SUBCATEGORIES

    for spec, _ in specs:
        names = [child[0] for child in spec[3]]
        assert len(names) == len(set(names)), f"duplicate subcategory under {spec[0]}"

    # Subscription auto-charges are filed into this exact pair: renaming either
    # name silently breaks them.
    subscription = next(spec for spec, _ in specs if spec[0] == "Связь и подписки")
    assert "Подписки" in [child[0] for child in subscription[3]]


@pytest.mark.asyncio
async def test_sync_keeps_a_current_tree_unchanged(user, session_maker):
    # The user fixture creates the tree from the current baseline, so the sync
    # has nothing to do and must not add a second copy.
    before = await _load(session_maker, user.id)
    assert len(before) == EXPENSE_ROOTS + INCOME_ROOTS + SUBCATEGORIES

    async with session_maker() as session:
        actions = await sync_defaults_for_user(session, user.id)
        await session.commit()

    assert actions == []
    assert len(await _load(session_maker, user.id)) == len(before)


@pytest.mark.asyncio
async def test_sync_upgrades_a_legacy_tree(user, account, session_maker):
    # Rebuild the tree an older baseline left behind.
    await _drop_categories(session_maker, user.id)

    food = await CategoryService.create_for_user(
        schema=CategoryCreate(name="Еда и напитки", type=CategoryType.EXPENSE, icon="utensils", color="#e0913c"),
        user_id=user.id,
        session_maker=session_maker,
    )
    await CategoryService.create_for_user(
        schema=CategoryCreate(
            name="Кафе и рестораны",
            type=CategoryType.EXPENSE,
            parent_id=food.id,
            icon="chef-hat",
            color="#e06fa0",
        ),
        user_id=user.id,
        session_maker=session_maker,
    )
    transport = await CategoryService.create_for_user(
        schema=CategoryCreate(name="Транспорт", type=CategoryType.EXPENSE, icon="bus", color="#2ba7d6"),
        user_id=user.id,
        session_maker=session_maker,
    )
    fuel = await CategoryService.create_for_user(
        schema=CategoryCreate(
            name="Топливо",
            type=CategoryType.EXPENSE,
            parent_id=transport.id,
            icon="fuel",
            color="#5b8fd6",
        ),
        user_id=user.id,
        session_maker=session_maker,
    )
    transaction = await TransactionService.create_for_user(
        schema=TransactionCreate(
            account_id=account.id,
            category_id=fuel.id,
            amount=42.5,
            currency_id="USD",
            type=TransactionType.EXPENSE,
            date="2024-05-01T12:00:00",
        ),
        user_id=user.id,
        session_maker=session_maker,
    )

    async with session_maker() as session:
        actions = await sync_defaults_for_user(session, user.id)
        await session.commit()

    categories = await _load(session_maker, user.id)

    # The renamed default keeps its id but gets the new name, icon and color.
    restaurant = _find(categories, "Ресторан, фаст-фуд", food)
    assert restaurant is not None
    assert restaurant.icon == "utensils"
    assert restaurant.color == "#c9a227"
    assert _find(categories, "Кафе и рестораны", food) is None

    # «Топливо» moved under the new «Автотранспорт» root instead of being copied.
    auto = _find(categories, "Автотранспорт")
    assert auto is not None
    assert auto.icon == "car"
    moved = _find(categories, "Топливо", auto)
    assert moved is not None
    assert moved.id == fuel.id
    assert moved.color == "#c9a227"
    assert _find(categories, "Топливо", transport) is None

    # Records follow the category: only the parent changed, never the id.
    async with session_maker() as session:
        stored = await session.get(TransactionModel, transaction.id)
    assert stored is not None
    assert stored.category_id == fuel.id

    assert any(action.startswith("rename") for action in actions)
    assert "move «Транспорт → Топливо» → «Автотранспорт»" in actions


@pytest.mark.asyncio
async def test_sync_leaves_a_user_edited_category_alone(user, session_maker):
    categories = await _load(session_maker, user.id)
    food = _find(categories, "Еда и напитки")
    assert food is not None

    # Free the target name, so only the "row was repainted" guard can stop the
    # rename from happening.
    async with session_maker() as session:
        await session.execute(
            delete(CategoryModel).where(
                CategoryModel.user_id == user.id,
                CategoryModel.parent_id == food.id,
                CategoryModel.name == "Ресторан, фаст-фуд",
            )
        )
        await session.commit()

    edited = await CategoryService.create_for_user(
        schema=CategoryCreate(
            name="Кафе и рестораны",
            type=CategoryType.EXPENSE,
            parent_id=food.id,
            icon="chef-hat",
            color="#123456",
        ),
        user_id=user.id,
        session_maker=session_maker,
    )

    async with session_maker() as session:
        actions = await sync_defaults_for_user(session, user.id)
        await session.commit()

    categories = await _load(session_maker, user.id)
    kept = _find(categories, "Кафе и рестораны", food)
    assert kept is not None
    assert kept.id == edited.id
    assert kept.icon == "chef-hat"
    assert kept.color == "#123456"
    assert not any(action.startswith("rename") for action in actions)
