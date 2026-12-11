import uuid
from datetime import datetime
from typing import List
from typing import Optional

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped
from sqlalchemy.orm import mapped_column
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from ..database import Base
from ..users.models import UserModel
from .schemas import AccountType
from .schemas import CategoryType
from .schemas import SubscriptionFrequency
from .schemas import TransactionType


def _enum_values(enum_cls) -> List[str]:
    """Stores enum members by their value (income) instead of their name (INCOME)."""
    return [member.value for member in enum_cls]


class CurrencyModel(Base):
    __tablename__ = "currencies"

    code: Mapped[str] = mapped_column(sa.String(3), primary_key=True, index=True)
    name: Mapped[str] = mapped_column(sa.String(255), nullable=False)
    symbol: Mapped[str] = mapped_column(sa.String(10), default="$", nullable=False)
    exchange_rate_to_base: Mapped[float] = mapped_column(sa.Float, default=1.0, nullable=False)
    last_updated: Mapped[datetime] = mapped_column(sa.DateTime, default=func.now(), onupdate=func.now())
    #: Where the catalog rate came from ("myfin.by") and when it was pulled; both empty
    #: once someone set the rate by hand, so the UI never credits an outside source
    #: for a number the service did not fetch.
    rate_source: Mapped[Optional[str]] = mapped_column(sa.String(64), nullable=True)
    rate_updated_at: Mapped[Optional[datetime]] = mapped_column(sa.DateTime, nullable=True)

    accounts: Mapped[List["AccountModel"]] = relationship("AccountModel", back_populates="currency")
    transactions: Mapped[List["TransactionModel"]] = relationship("TransactionModel", back_populates="currency")


class AccountModel(Base):
    __tablename__ = "accounts"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(sa.String(255), nullable=False)
    type: Mapped[AccountType] = mapped_column(
        sa.Enum(AccountType, name="account_type", values_callable=_enum_values),
        nullable=False,
    )
    currency_id: Mapped[str] = mapped_column(sa.String(3), sa.ForeignKey("currencies.code"), index=True, nullable=False)
    balance: Mapped[float] = mapped_column(sa.Float, default=0.0, nullable=False)
    is_archived: Mapped[bool] = mapped_column(sa.Boolean, default=False, nullable=False)
    #: Excluded from statistics: account lives on, operations are visible, but it does not affect totals or charts
    is_excluded: Mapped[bool] = mapped_column(sa.Boolean, default=False, nullable=False)
    #: User-defined display order within the account list (lower = earlier)
    sort_order: Mapped[int] = mapped_column(sa.Integer, default=0, server_default="0", nullable=False)
    #: Set for crypto-wallet accounts (trust/telegram/manual): balance is maintained by sync,
    #: the wallet's extra fields live in crypto_* tables and are editable only from the crypto page
    crypto_kind: Mapped[Optional[str]] = mapped_column(
        sa.Enum("trust", "telegram", "manual", name="crypto_wallet_kind", create_type=False),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, default=func.now())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime, onupdate=func.now(), nullable=True)

    user: Mapped["UserModel"] = relationship("UserModel", back_populates="accounts")
    currency: Mapped["CurrencyModel"] = relationship("CurrencyModel", back_populates="accounts", lazy="joined")
    transactions: Mapped[List["TransactionModel"]] = relationship(
        "TransactionModel",
        back_populates="account",
        cascade="all, delete-orphan",
        foreign_keys="TransactionModel.account_id",
    )


class CategoryModel(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(sa.String(255), nullable=False)
    parent_id: Mapped[Optional[int]] = mapped_column(sa.Integer, sa.ForeignKey("categories.id"), nullable=True)
    type: Mapped[CategoryType] = mapped_column(
        sa.Enum(CategoryType, name="category_type", values_callable=_enum_values),
        nullable=False,
    )
    icon: Mapped[str] = mapped_column(sa.String(255), default="category", nullable=False)
    color: Mapped[str] = mapped_column(sa.String(20), default="#6366f1", nullable=False)
    #: Hidden from the record form and template pickers; reports keep it
    is_hidden: Mapped[bool] = mapped_column(sa.Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, default=func.now())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime, onupdate=func.now(), nullable=True)

    user: Mapped["UserModel"] = relationship("UserModel", back_populates="categories")
    parent: Mapped[Optional["CategoryModel"]] = relationship(
        "CategoryModel", remote_side=[id], back_populates="children"
    )
    children: Mapped[List["CategoryModel"]] = relationship("CategoryModel", back_populates="parent")
    transactions: Mapped[List["TransactionModel"]] = relationship("TransactionModel", back_populates="category")


class TransactionModel(Base):
    __tablename__ = "transactions"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    account_id: Mapped[int] = mapped_column(
        sa.Integer,
        sa.ForeignKey("accounts.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    category_id: Mapped[int] = mapped_column(sa.Integer, sa.ForeignKey("categories.id"), index=True, nullable=False)
    #: Destination account for a transfer (only for type=transfer)
    transfer_account_id: Mapped[Optional[int]] = mapped_column(
        sa.Integer,
        sa.ForeignKey("accounts.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    #: Amount credited to the destination account in its currency; cross-currency
    #: transfers only. The service resolves it at the personal rates and stores it
    #: with the record, so the credit is a fact and not something each reader has
    #: to re-derive; it stays empty only for same-currency transfers and for the
    #: source-only rows created before this column existed.
    transfer_amount: Mapped[Optional[float]] = mapped_column(sa.Float, nullable=True)
    #: Bank fee paid for the transfer itself, mirrored from the separate expense
    #: record it produced (that record carries fee_for_transaction_id).
    transfer_fee: Mapped[Optional[float]] = mapped_column(sa.Float, nullable=True)
    #: Set on the expense record that holds a transfer's fee, pointing at the transfer
    fee_for_transaction_id: Mapped[Optional[int]] = mapped_column(
        sa.Integer,
        sa.ForeignKey("transactions.id", ondelete="CASCADE"),
        index=True,
        nullable=True,
    )
    amount: Mapped[float] = mapped_column(sa.Float, nullable=False)
    currency_id: Mapped[str] = mapped_column(sa.String(3), sa.ForeignKey("currencies.code"), index=True, nullable=False)
    type: Mapped[TransactionType] = mapped_column(
        sa.Enum(TransactionType, name="transaction_type", values_callable=_enum_values),
        nullable=False,
    )
    date: Mapped[datetime] = mapped_column(sa.DateTime, nullable=False, index=True)
    note: Mapped[Optional[str]] = mapped_column(sa.Text, nullable=True)
    is_subscription: Mapped[bool] = mapped_column(sa.Boolean, default=False, nullable=False)
    #: Hidden from statistics (the record itself stays in lists)
    is_excluded: Mapped[bool] = mapped_column(sa.Boolean, default=False, nullable=False)
    receipt_url: Mapped[Optional[str]] = mapped_column(sa.String(255), nullable=True)
    #: Set on records created by a tracked service subscription's auto rule
    service_sub_id: Mapped[Optional[int]] = mapped_column(
        sa.Integer,
        sa.ForeignKey("service_subscriptions.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    #: What the subscription itself charges, in its own currency. The record is
    #: stored in the account currency (so its amount can be edited there), and this
    #: keeps the original figure readable in the list. Empty when both currencies match.
    service_sub_amount: Mapped[Optional[float]] = mapped_column(sa.Float, nullable=True)
    service_sub_currency_id: Mapped[Optional[str]] = mapped_column(sa.String(3), nullable=True)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, default=func.now())

    account: Mapped["AccountModel"] = relationship(
        "AccountModel", back_populates="transactions", foreign_keys=[account_id]
    )
    transfer_account: Mapped[Optional["AccountModel"]] = relationship(
        "AccountModel", foreign_keys=[transfer_account_id]
    )
    category: Mapped["CategoryModel"] = relationship("CategoryModel", back_populates="transactions", lazy="joined")
    currency: Mapped["CurrencyModel"] = relationship("CurrencyModel", back_populates="transactions", lazy="joined")
    subscription: Mapped[Optional["SubscriptionModel"]] = relationship(
        "SubscriptionModel",
        back_populates="transaction",
        uselist=False,
        cascade="all, delete-orphan",
    )
    tags: Mapped[List["TagModel"]] = relationship(
        "TagModel", secondary="transaction_tags", back_populates="transactions"
    )

    @property
    def balance_delta(self) -> float:
        """Effect of the transaction on its account balance."""
        if self.type == TransactionType.INCOME:
            return self.amount
        return -self.amount


class SubscriptionModel(Base):
    __tablename__ = "subscriptions"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    transaction_id: Mapped[int] = mapped_column(
        sa.Integer,
        sa.ForeignKey("transactions.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )
    frequency: Mapped[SubscriptionFrequency] = mapped_column(
        sa.Enum(
            SubscriptionFrequency,
            name="subscription_frequency",
            values_callable=_enum_values,
        ),
        nullable=False,
    )
    next_payment_date: Mapped[datetime] = mapped_column(sa.DateTime, nullable=False, index=True)
    is_active: Mapped[bool] = mapped_column(sa.Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, default=func.now())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime, onupdate=func.now(), nullable=True)

    transaction: Mapped["TransactionModel"] = relationship("TransactionModel", back_populates="subscription")


#: Tags and records are related many-to-many: one purchase may appear in several collections
transaction_tags = sa.Table(
    "transaction_tags",
    Base.metadata,
    sa.Column(
        "transaction_id",
        sa.Integer,
        sa.ForeignKey("transactions.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    sa.Column(
        "tag_id",
        sa.Integer,
        sa.ForeignKey("tags.id", ondelete="CASCADE"),
        primary_key=True,
    ),
)


class TagModel(Base):
    """User tag: "vacation", "renovation", "work"."""

    __tablename__ = "tags"
    __table_args__ = (sa.UniqueConstraint("user_id", "name", name="uq_tags_user_name"),)

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(sa.String(64), nullable=False)
    color: Mapped[str] = mapped_column(sa.String(20), default="#6366f1", nullable=False)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, default=func.now())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime, onupdate=func.now(), nullable=True)

    user: Mapped["UserModel"] = relationship("UserModel", back_populates="tags")
    transactions: Mapped[List["TransactionModel"]] = relationship(
        "TransactionModel", secondary=transaction_tags, back_populates="tags"
    )


#: Template tags: when the template is applied, these are attached to the created record
template_tags = sa.Table(
    "template_tags",
    Base.metadata,
    sa.Column(
        "template_id",
        sa.Integer,
        sa.ForeignKey("templates.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    sa.Column(
        "tag_id",
        sa.Integer,
        sa.ForeignKey("tags.id", ondelete="CASCADE"),
        primary_key=True,
    ),
)


class TemplateModel(Base):
    """Quick-entry template: a pre-set record that creates a transaction."""

    __tablename__ = "templates"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(sa.String(255), nullable=False)
    type: Mapped[TransactionType] = mapped_column(
        sa.Enum(TransactionType, name="transaction_type", values_callable=_enum_values),
        nullable=False,
    )
    amount: Mapped[float] = mapped_column(sa.Float, nullable=False)
    currency_id: Mapped[str] = mapped_column(sa.String(3), sa.ForeignKey("currencies.code"), nullable=False)
    account_id: Mapped[int] = mapped_column(
        sa.Integer, sa.ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False
    )
    category_id: Mapped[int] = mapped_column(sa.Integer, sa.ForeignKey("categories.id"), nullable=False)
    note: Mapped[Optional[str]] = mapped_column(sa.Text, nullable=True)
    icon: Mapped[str] = mapped_column(sa.String(255), default="bolt", nullable=False)
    #: How many times the template was used — the frontend sorts by popularity
    usage_count: Mapped[int] = mapped_column(sa.Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, default=func.now())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime, onupdate=func.now(), nullable=True)

    user: Mapped["UserModel"] = relationship("UserModel", back_populates="templates")
    tags: Mapped[List["TagModel"]] = relationship("TagModel", secondary=template_tags)


class UserCurrencyRateModel(Base):
    """Personal user rate: overrides the catalog rate for their calculations."""

    __tablename__ = "user_currency_rates"
    __table_args__ = (sa.UniqueConstraint("user_id", "code", name="uq_user_currency_rates_user_code"),)

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(sa.String(3), sa.ForeignKey("currencies.code"), nullable=False)
    rate: Mapped[float] = mapped_column(sa.Float, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime, onupdate=func.now(), nullable=True)


class ServiceSubscriptionModel(Base):
    """Paid service subscription: Netflix, Spotify, hosting — anything recurring."""

    __tablename__ = "service_subscriptions"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(sa.String(120), nullable=False)
    #: Key from the popular-services set OR a data: URL of an uploaded icon
    icon: Mapped[Optional[str]] = mapped_column(sa.Text, nullable=True)
    price: Mapped[float] = mapped_column(sa.Numeric(12, 2), nullable=False)
    currency_id: Mapped[str] = mapped_column(sa.String(3), sa.ForeignKey("currencies.code"), index=True)
    started_at: Mapped[datetime] = mapped_column(sa.DateTime, nullable=False)
    #: How often the service is paid; the rule (when an account is attached) bills at this rate
    frequency: Mapped[SubscriptionFrequency] = mapped_column(
        sa.Enum(SubscriptionFrequency, name="subscription_frequency", values_callable=_enum_values),
        default=SubscriptionFrequency.MONTHLY,
        nullable=False,
    )
    #: Auto-charge wiring: account to bill, the service's expense category, next due date
    account_id: Mapped[Optional[int]] = mapped_column(
        sa.Integer, sa.ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True
    )
    category_id: Mapped[Optional[int]] = mapped_column(
        sa.Integer, sa.ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    next_payment_date: Mapped[Optional[datetime]] = mapped_column(sa.DateTime, nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, default=func.now())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime, onupdate=func.now(), nullable=True)

    #: The visible automatic billing rule created together with the subscription
    rule: Mapped[Optional["ServiceSubRuleModel"]] = relationship(
        "ServiceSubRuleModel",
        uselist=False,
        back_populates="service_sub",
        cascade="all, delete-orphan",
    )


class ServiceSubRuleModel(Base):
    """Automatic billing rule: runs every period and writes a charge record.

    One rule per tracked service subscription; deleting the subscription
    removes the rule (and vice versa is not allowed — the rule is owned by it).
    """

    __tablename__ = "service_sub_rules"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    service_sub_id: Mapped[int] = mapped_column(
        sa.Integer,
        sa.ForeignKey("service_subscriptions.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )
    frequency: Mapped[SubscriptionFrequency] = mapped_column(
        sa.Enum(SubscriptionFrequency, name="subscription_frequency", values_callable=_enum_values),
        default=SubscriptionFrequency.MONTHLY,
        nullable=False,
    )
    next_payment_date: Mapped[datetime] = mapped_column(sa.DateTime, nullable=False, index=True)
    is_active: Mapped[bool] = mapped_column(sa.Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, default=func.now())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime, onupdate=func.now(), nullable=True)

    service_sub: Mapped["ServiceSubscriptionModel"] = relationship("ServiceSubscriptionModel", back_populates="rule")


class ServiceSubReminderModel(Base):
    """Dedup log for subscription charge reminders: one notification per due date.

    The reminder loop checks this table before sending, so a subscription is
    reminded about a given charge at most once even across restarts.
    """

    __tablename__ = "service_sub_reminders"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    service_sub_id: Mapped[int] = mapped_column(
        sa.Integer,
        sa.ForeignKey("service_subscriptions.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    due_date: Mapped["datetime"] = mapped_column(sa.Date, nullable=False)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, default=func.now())

    __table_args__ = (sa.UniqueConstraint("service_sub_id", "due_date", name="uq_sub_reminder_once"),)
