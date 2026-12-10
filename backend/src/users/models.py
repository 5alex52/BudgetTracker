import uuid
from datetime import datetime
from typing import List
from typing import Optional
from typing import TYPE_CHECKING

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped
from sqlalchemy.orm import mapped_column
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from ..database import Base

if TYPE_CHECKING:
    from src.finance.models import AccountModel
    from src.finance.models import CategoryModel


class UserModel(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True, index=True, default=uuid.uuid4)
    firstname: Mapped[str] = mapped_column(sa.String(255))
    lastname: Mapped[str] = mapped_column(sa.String(255))
    email: Mapped[str] = mapped_column(sa.String(255), index=True, unique=True)
    password: Mapped[str] = mapped_column(sa.String(128), nullable=False)
    #: Telegram is optional: sign-in is possible via email, so the field is nullable.
    #: unique is kept — two identical Telegram accounts must not exist.
    telegram_id: Mapped[Optional[int]] = mapped_column(sa.Integer, index=True, unique=True, nullable=True)
    is_active: Mapped[bool] = mapped_column(sa.Boolean, default=True)
    is_verified: Mapped[bool] = mapped_column(sa.Boolean, default=False)
    is_superuser: Mapped[bool] = mapped_column(sa.Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, default=func.now())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime, onupdate=func.now(), nullable=True)
    last_login_at: Mapped[datetime] = mapped_column(sa.DateTime, nullable=True)
    timezone: Mapped[str] = mapped_column(sa.String, default="Europe/Minsk")
    #: Currency code used for totals display (references the currencies catalog, no FK:
    #: the catalog lives in finance, and the user should not depend on its seed order)
    base_currency: Mapped[str] = mapped_column(sa.String(3), default="BYN", nullable=True)
    #: Default interface language for new devices
    locale: Mapped[str] = mapped_column(sa.String(8), default="ru", nullable=True)
    #: How many days before a subscription charge the reminder is sent: 0 = same day, 1 (default) = day before, 2 = two days before
    reminder_days_before: Mapped[int] = mapped_column(sa.SmallInteger, default=1, nullable=False)
    #: One-time linking code for the Telegram bot: user sends /start <code>, the bot links the chat
    telegram_link_code: Mapped[Optional[str]] = mapped_column(sa.String(16), index=True, unique=True, nullable=True)
    #: UI theme: system | light | dark
    theme: Mapped[str] = mapped_column(sa.String(16), default="system", nullable=True)
    #: Base reporting period — a picker preset ("thisMonth", "last30Days", …); this is
    #: what "Overview" and "Analytics" open with. See users.schemas.DEFAULT_PERIODS.
    default_period: Mapped[str] = mapped_column(sa.String(24), default="thisMonth", nullable=True)
    photo: Mapped[str] = mapped_column(sa.String, nullable=True)
    git_username: Mapped[str] = mapped_column(sa.String, nullable=True)
    accounts: Mapped[List["AccountModel"]] = relationship("AccountModel", back_populates="user")
    categories: Mapped[List["CategoryModel"]] = relationship("CategoryModel", back_populates="user")
    tags: Mapped[List["TagModel"]] = relationship("TagModel", back_populates="user", cascade="all, delete-orphan")
    templates: Mapped[List["TemplateModel"]] = relationship(
        "TemplateModel", back_populates="user", cascade="all, delete-orphan"
    )
    fullname = sa.orm.column_property(firstname + " " + lastname)


class PushSubscriptionModel(Base):
    """Web Push subscription of one browser: where service-worker pushes are delivered."""

    __tablename__ = "push_subscriptions"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    endpoint: Mapped[str] = mapped_column(sa.Text, unique=True, index=True, nullable=False)
    p256dh: Mapped[str] = mapped_column(sa.Text, nullable=False)
    auth: Mapped[str] = mapped_column(sa.Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime, default=func.now())


class RefreshSessionModel(Base):
    __tablename__ = "refresh_session"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    refresh_token: Mapped[uuid.UUID] = mapped_column(UUID, index=True)
    expires_in: Mapped[int]
    created_at: Mapped[datetime] = mapped_column(sa.TIMESTAMP(timezone=True), server_default=func.now())
    user_id: Mapped[uuid.UUID] = mapped_column(UUID, sa.ForeignKey("users.id", ondelete="CASCADE"))
    device_name: Mapped[str] = mapped_column(sa.String, nullable=True)
    device_type: Mapped[str] = mapped_column(sa.String, nullable=True)
    last_login: Mapped[datetime] = mapped_column(sa.DateTime, onupdate=func.now(), default=func.now())
