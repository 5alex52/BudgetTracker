"""Transfer fee: an optional figure on a transfer that becomes its own expense."""

import pytest
from sqlalchemy import select
from src.finance.models import CategoryModel
from src.finance.models import TransactionModel
from src.finance.schemas import TransactionCreate
from src.finance.schemas import TransactionType
from src.finance.schemas import TransactionUpdate
from src.finance.service import AccountService
from src.finance.service import TransactionService


async def transfer(session_maker, user, account, target, **overrides):
    payload = {
        "account_id": account.id,
        "amount": 100.0,
        "currency_id": "USD",
        "type": TransactionType.TRANSFER,
        "date": "2024-05-15T12:00:00",
        "transfer_account_id": target.id,
    }
    payload.update(overrides)
    return await TransactionService.create_for_user(
        schema=TransactionCreate(**payload),
        user_id=user.id,
        session_maker=session_maker,
    )


async def fee_rows(session_maker, transfer_id: int):
    async with session_maker() as session:
        return (
            (
                await session.execute(
                    select(TransactionModel).where(TransactionModel.fee_for_transaction_id == transfer_id)
                )
            )
            .scalars()
            .all()
        )


async def balance(session_maker, user_id, account_id: int) -> float:
    return (await AccountService.get_by_user(account_id, user_id, session_maker=session_maker)).balance


@pytest.mark.asyncio
async def test_fee_becomes_a_separate_expense_record(account, second_account, user, session_maker):
    moved = await transfer(session_maker, user, account, second_account, transfer_fee=2.5)

    assert moved.transfer_fee == 2.5
    assert await balance(session_maker, user.id, account.id) == 897.5
    assert await balance(session_maker, user.id, second_account.id) == 600.0

    fees = await fee_rows(session_maker, moved.id)
    assert len(fees) == 1
    fee = fees[0]
    assert fee.type == TransactionType.EXPENSE
    assert fee.amount == 2.5
    assert fee.account_id == account.id
    # Filed under the standard fee node of the user tree, created on first use
    assert fee.category.name == "Сборы, комиссии"
    async with session_maker() as session:
        parent_name = await session.scalar(select(CategoryModel.name).where(CategoryModel.id == fee.category.parent_id))
    assert parent_name == "Финансовые расходы"


@pytest.mark.asyncio
async def test_transfer_without_fee_writes_no_record(account, second_account, user, session_maker):
    moved = await transfer(session_maker, user, account, second_account)

    assert moved.transfer_fee is None
    assert await fee_rows(session_maker, moved.id) == []
    assert await balance(session_maker, user.id, account.id) == 900.0


@pytest.mark.asyncio
async def test_editing_the_fee_replaces_its_record(account, second_account, user, session_maker):
    moved = await transfer(session_maker, user, account, second_account, transfer_fee=2.5)

    updated = await TransactionService.update_for_user(
        transaction_id=moved.id,
        schema=TransactionUpdate(transfer_fee=5.0),
        user_id=user.id,
        session_maker=session_maker,
    )

    assert updated.transfer_fee == 5.0
    fees = await fee_rows(session_maker, moved.id)
    assert len(fees) == 1
    assert fees[0].amount == 5.0
    # The first fee is gone: its money came back before the new one was written
    assert await balance(session_maker, user.id, account.id) == 895.0
    assert await balance(session_maker, user.id, second_account.id) == 600.0


@pytest.mark.asyncio
async def test_clearing_the_fee_removes_its_record(account, second_account, user, session_maker):
    moved = await transfer(session_maker, user, account, second_account, transfer_fee=2.5)

    updated = await TransactionService.update_for_user(
        transaction_id=moved.id,
        schema=TransactionUpdate(transfer_fee=0),
        user_id=user.id,
        session_maker=session_maker,
    )

    assert updated.transfer_fee is None
    assert await fee_rows(session_maker, moved.id) == []
    assert await balance(session_maker, user.id, account.id) == 900.0


@pytest.mark.asyncio
async def test_deleting_the_transfer_deletes_its_fee(account, second_account, user, session_maker):
    moved = await transfer(session_maker, user, account, second_account, transfer_fee=2.5)

    await TransactionService.delete_for_user(moved.id, user.id, session_maker=session_maker)

    assert await fee_rows(session_maker, moved.id) == []
    assert await balance(session_maker, user.id, account.id) == 1000.0
    assert await balance(session_maker, user.id, second_account.id) == 500.0


@pytest.mark.asyncio
async def test_bulk_delete_takes_the_fee_with_the_transfer(account, second_account, user, session_maker):
    moved = await transfer(session_maker, user, account, second_account, transfer_fee=2.5)
    fees = await fee_rows(session_maker, moved.id)

    # Selecting both the transfer and its fee must not roll the money back twice
    deleted, missing = await TransactionService.bulk_delete(
        [moved.id, fees[0].id],
        user.id,
        session_maker=session_maker,
    )

    # Both went away, so the count is two while nothing is reported missing
    assert (deleted, missing) == (2, [])
    assert await balance(session_maker, user.id, account.id) == 1000.0
    assert await balance(session_maker, user.id, second_account.id) == 500.0


@pytest.mark.asyncio
async def test_transfer_turned_into_an_expense_drops_the_fee(
    account, second_account, user, expense_category, session_maker
):
    moved = await transfer(session_maker, user, account, second_account, transfer_fee=2.5)

    await TransactionService.update_for_user(
        transaction_id=moved.id,
        schema=TransactionUpdate(type=TransactionType.EXPENSE, category_id=expense_category.id),
        user_id=user.id,
        session_maker=session_maker,
    )

    assert await fee_rows(session_maker, moved.id) == []
    assert await balance(session_maker, user.id, account.id) == 900.0
    assert await balance(session_maker, user.id, second_account.id) == 500.0


@pytest.mark.asyncio
async def test_deleting_the_fee_record_alone_clears_the_transfer_figure(account, second_account, user, session_maker):
    moved = await transfer(session_maker, user, account, second_account, transfer_fee=2.5)
    fees = await fee_rows(session_maker, moved.id)

    await TransactionService.delete_for_user(fees[0].id, user.id, session_maker=session_maker)

    reloaded = await TransactionService.get_by_user(moved.id, user.id, session_maker=session_maker)
    assert reloaded.transfer_fee is None
    # The transfer itself is untouched, the fee's money is back
    assert await balance(session_maker, user.id, account.id) == 900.0
    assert await balance(session_maker, user.id, second_account.id) == 600.0
