"""Reconcile an existing user's category tree with the current baseline.

Registration creates the standard tree (default_categories), but the baseline
itself evolves: categories get new names and move between roots. This module
brings a tree created by an older baseline up to date and adds what is still
missing, without ever touching a category the user has edited.

A rename or a move is applied only while the row still looks exactly like the
old default: same name, icon and color, same type, still under the expected
parent, and no category with the target name yet. The moment the user repaints
or renames something, the row is left alone — their edits win over the
baseline.

A move can point at a root the old tree does not have yet («Автотранспорт»):
the row is reparented as soon as that root has been created, keeping its id
and therefore its records.

The returned strings are human-readable actions, produced in dry-run mode as
well, where nothing is written to the session.
"""

from dataclasses import dataclass
from typing import List
from typing import Optional
from typing import Tuple

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .default_categories import Subcategory
from .default_categories import default_categories
from .models import CategoryModel
from .schemas import CategoryType


@dataclass(frozen=True)
class LegacyRename:
    """An old default subcategory that the baseline renamed."""

    parent: str
    old_name: str
    old_icon: str
    old_color: str
    new_name: str
    new_icon: str
    new_color: str
    category_type: str


@dataclass(frozen=True)
class LegacyMove:
    """An old default subcategory that the baseline moved under another root."""

    from_parent: str
    name: str
    old_icon: str
    old_color: str
    to_parent: str
    new_icon: str
    new_color: str
    category_type: str


#: Renamed defaults. «Такси» is deliberately absent: the baseline keeps that
#: name, only «Командировки» and «Дальние поездки» are new next to it.
LEGACY_RENAMES: Tuple[LegacyRename, ...] = (
    LegacyRename(
        parent="Еда и напитки",
        old_name="Кафе и рестораны",
        old_icon="chef-hat",
        old_color="#e06fa0",
        new_name="Ресторан, фаст-фуд",
        new_icon="utensils",
        new_color="#c9a227",
        category_type="expense",
    ),
    LegacyRename(
        parent="Жильё",
        old_name="Коммунальные услуги",
        old_icon="plug",
        old_color="#e08a3c",
        new_name="Энергия, коммунальные услуги",
        new_icon="zap",
        new_color="#c9a227",
        category_type="expense",
    ),
    LegacyRename(
        parent="Покупки",
        old_name="Одежда",
        old_icon="shirt",
        old_color="#3aa76d",
        new_name="Одежда и обувь",
        new_icon="shirt",
        new_color="#2ba7d6",
        category_type="expense",
    ),
    LegacyRename(
        parent="Покупки",
        old_name="Техника",
        old_icon="smartphone",
        old_color="#c26bd6",
        new_name="Электроника, аксессуары",
        new_icon="laptop",
        new_color="#2ba7d6",
        category_type="expense",
    ),
    LegacyRename(
        parent="Жизнь и развлечения",
        old_name="Кино",
        old_icon="theater",
        old_color="#8b6fd6",
        new_name="Культура, спортивные мероприятия",
        new_icon="ticket",
        new_color="#8b6fd6",
        category_type="expense",
    ),
    LegacyRename(
        parent="Жизнь и развлечения",
        old_name="Спорт",
        old_icon="dumbbell",
        old_color="#2b9a8f",
        new_name="Активный спорт, фитнес",
        new_icon="dumbbell",
        new_color="#3aa76d",
        category_type="expense",
    ),
    LegacyRename(
        parent="Связь и подписки",
        old_name="Мобильная связь",
        old_icon="smartphone",
        old_color="#c26bd6",
        new_name="Телефония, мобильный телефон",
        new_icon="phone",
        new_color="#c26bd6",
        category_type="expense",
    ),
    LegacyRename(
        parent="Финансовые расходы",
        old_name="Банковские комиссии",
        old_icon="landmark",
        old_color="#5b8fd6",
        new_name="Сборы, комиссии",
        new_icon="percent",
        new_color="#5b8fd6",
        category_type="expense",
    ),
    LegacyRename(
        parent="Доход",
        old_name="Зарплата",
        old_icon="briefcase",
        old_color="#2b9a6d",
        new_name="Зарплата, счета",
        new_icon="briefcase",
        new_color="#2b9a6d",
        category_type="income",
    ),
    LegacyRename(
        parent="Доход",
        old_name="Проценты",
        old_icon="percent",
        old_color="#3aa76d",
        new_name="Проценты, дивиденды",
        new_icon="percent",
        new_color="#3aa76d",
        category_type="income",
    ),
)

#: Moved defaults: «Топливо» belongs to the new «Автотранспорт» root instead of
#: staying under «Транспорт», so its records keep the same category id.
LEGACY_MOVES: Tuple[LegacyMove, ...] = (
    LegacyMove(
        from_parent="Транспорт",
        name="Топливо",
        old_icon="fuel",
        old_color="#5b8fd6",
        to_parent="Автотранспорт",
        new_icon="fuel",
        new_color="#c9a227",
        category_type="expense",
    ),
)


def _root(
    categories: List[CategoryModel],
    name: str,
    category_type: Optional[CategoryType] = None,
) -> Optional[CategoryModel]:
    """A top-level category with this exact name (and type, when given)."""
    for category in categories:
        if category.parent_id is not None or category.name != name:
            continue
        if category_type is not None and category.type != category_type:
            continue
        return category
    return None


def _child(categories: List[CategoryModel], parent: CategoryModel, name: str) -> Optional[CategoryModel]:
    """A subcategory with this exact name under the given parent."""
    for category in categories:
        if category.parent_id == parent.id and category.name == name:
            return category
    return None


def _untouched(category: CategoryModel, icon: str, color: str, category_type: str) -> bool:
    """True while the row still looks exactly like the old default it came from."""
    return category.icon == icon and category.color == color and category.type == category_type


def _move(category: CategoryModel, target: CategoryModel, rule: LegacyMove) -> None:
    """Reparents an untouched legacy row and adopts the new icon and color."""
    category.parent_id = target.id
    category.icon = rule.new_icon
    category.color = rule.new_color


async def sync_defaults_for_user(session: AsyncSession, user_id, *, apply: bool = True) -> List[str]:
    """Bring one user's category tree in line with the current baseline.

    Renames and moves of untouched legacy rows run first, then every missing
    category and subcategory of default_categories is created. Existing
    categories are never recolored or renamed, so user edits survive.

    Returns the actions as human-readable lines; with apply=False nothing is
    changed, only the plan is reported. The session is not committed: the
    caller decides when to commit.
    """
    rows = await session.execute(select(CategoryModel).where(CategoryModel.user_id == user_id))
    categories = list(rows.scalars().all())

    actions: List[str] = []
    # Subcategory names the reported renames and moves already supply, so the
    # additions phase does not create a second copy of them.
    supplied: dict[str, set[str]] = {}

    for rule in LEGACY_RENAMES:
        parent = _root(categories, rule.parent)
        if parent is None:
            continue
        category = _child(categories, parent, rule.old_name)
        if category is None or not _untouched(category, rule.old_icon, rule.old_color, rule.category_type):
            continue
        # The target name is taken: keep both rows instead of merging into one.
        if _child(categories, parent, rule.new_name) is not None:
            continue
        actions.append(f"rename «{rule.parent} → {rule.old_name}» → «{rule.new_name}»")
        supplied.setdefault(rule.parent, set()).add(rule.new_name)
        if apply:
            category.name = rule.new_name
            category.icon = rule.new_icon
            category.color = rule.new_color

    # Legacy rows waiting for their new root: (category, rule) pairs.
    deferred_moves: List[Tuple[CategoryModel, LegacyMove]] = []

    for rule in LEGACY_MOVES:
        source = _root(categories, rule.from_parent)
        if source is None:
            continue
        category = _child(categories, source, rule.name)
        if category is None or not _untouched(category, rule.old_icon, rule.old_color, rule.category_type):
            continue
        target = _root(categories, rule.to_parent)
        # A category of that name already lives under the target root.
        if target is not None and _child(categories, target, rule.name) is not None:
            continue
        actions.append(f"move «{rule.from_parent} → {rule.name}» → «{rule.to_parent}»")
        supplied.setdefault(rule.to_parent, set()).add(rule.name)
        if not apply:
            continue
        if target is None:
            # The target root is part of the baseline as well: it is created
            # below, and the row moves there the moment it exists.
            deferred_moves.append((category, rule))
        else:
            _move(category, target, rule)

    # Roots with the subcategories still missing under them. Actions are
    # reported grouped per root, and the rows are written once the new root
    # ids are known.
    pending: List[Tuple[CategoryModel, List[Subcategory], CategoryType]] = []
    for spec, category_type in default_categories():
        name, icon, color, children = spec
        type_enum = CategoryType(category_type)
        root = _root(categories, name, type_enum)
        created = root is None
        if created:
            actions.append(f"+ «{name}»")
            if apply:
                root = CategoryModel(
                    user_id=user_id,
                    name=name,
                    type=type_enum,
                    parent_id=None,
                    icon=icon,
                    color=color,
                )
                session.add(root)
                categories.append(root)
        missing: List[Subcategory] = []
        for child in children:
            if child[0] in supplied.get(name, ()):
                continue  # a rename or move reported above supplies this one
            if not created and _child(categories, root, child[0]) is not None:
                continue
            missing.append(child)
            actions.append(f"+ «{name} → {child[0]}»")
        if apply:
            pending.append((root, missing, type_enum))

    if apply and pending:
        # Subcategories need their parent id: write the new roots first. One
        # transaction still — the caller commits the whole tree.
        await session.flush()

    for root, missing, type_enum in pending:
        for category, rule in deferred_moves:
            if rule.to_parent == root.name:
                _move(category, root, rule)
        for child_name, child_icon, child_color in missing:
            session.add(
                CategoryModel(
                    user_id=user_id,
                    name=child_name,
                    type=type_enum,
                    parent_id=root.id,
                    icon=child_icon,
                    color=child_color,
                )
            )

    if apply:
        await session.flush()
    return actions
