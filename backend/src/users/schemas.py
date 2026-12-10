import uuid
from datetime import datetime
from typing import Optional

from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import field_validator

#: Reporting periods the app offers — must match PERIOD_PRESETS on the frontend.
#: "Overview" and "Analytics" open with the chosen one.
DEFAULT_PERIODS = (
    "today",
    "thisWeek",
    "lastWeek",
    "last7Days",
    "last14Days",
    "last30Days",
    "last90Days",
    "thisMonth",
    "lastMonth",
    "last3Months",
    "thisYear",
)


class UserBase(BaseModel):
    firstname: Optional[str] = Field(None)
    lastname: Optional[str] = Field(None)
    email: Optional[str] = Field(None)
    telegram_id: Optional[int] = Field(None)
    photo: Optional[str] = Field(None)
    git_username: Optional[str] = Field(None)
    is_active: bool = Field(True)
    is_verified: bool = Field(False)
    is_superuser: bool = Field(False)
    timezone: Optional[str] = Field("Europe/Minsk")
    base_currency: Optional[str] = Field("BYN")
    locale: Optional[str] = Field("ru")
    theme: Optional[str] = Field("system")
    default_period: Optional[str] = Field("thisMonth")

    model_config = ConfigDict(from_attributes=True)


class UserCreate(UserBase):
    firstname: str
    lastname: str
    email: str
    password: str = Field(..., min_length=8)
    timezone: Optional[str] = Field(None)
    git_username: Optional[str] = Field(None)


class UserUpdate(UserBase):
    password: Optional[str] = Field(None)


class UserProfileUpdate(BaseModel):
    """Edit own profile from Settings.

    Privileges are intentionally absent here: `is_superuser`, `is_active`, and
    `is_verified` are not changed through the profile, otherwise the user could
    grant themselves elevated rights.
    """

    firstname: Optional[str] = Field(None, min_length=1, max_length=255)
    lastname: Optional[str] = Field(None, min_length=1, max_length=255)
    email: Optional[str] = Field(None, max_length=255)
    photo: Optional[str] = Field(None, max_length=2048)
    timezone: Optional[str] = Field(None, max_length=64)
    base_currency: Optional[str] = Field(None, min_length=3, max_length=3)
    locale: Optional[str] = Field(None, max_length=8)
    #: How many days before a subscription charge the reminder is sent: 0 = same day, 1 (default) = day before, 2 = two days before
    reminder_days_before: Optional[int] = Field(None, ge=0, le=2)
    theme: Optional[str] = Field(None, max_length=16)
    default_period: Optional[str] = Field(None, max_length=24)

    @field_validator("email")
    @classmethod
    def _check_email(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and "@" not in value:
            raise ValueError("Invalid email address")
        return value

    @field_validator("theme")
    @classmethod
    def _check_theme(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and value not in {"system", "light", "dark"}:
            raise ValueError("theme must be one of: system, light, dark")
        return value

    @field_validator("default_period")
    @classmethod
    def _check_default_period(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and value not in DEFAULT_PERIODS:
            raise ValueError(f"default_period must be one of: {', '.join(DEFAULT_PERIODS)}")
        return value


class PasswordChange(BaseModel):
    """Change password: current password is required."""

    old_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=8, max_length=128)


class AccountDeleteConfirmation(BaseModel):
    """Confirm account deletion with a password."""

    password: str = Field(..., min_length=1)


class UserExport(BaseModel):
    """User data archive for "Download my data"."""

    user: "User"
    exported_at: datetime
    accounts: list = Field(default_factory=list)
    categories: list = Field(default_factory=list)
    transactions: list = Field(default_factory=list)
    subscriptions: list = Field(default_factory=list)
    currencies: list = Field(default_factory=list)


class User(UserBase):
    id: uuid.UUID
    fullname: str
    email: str
    #: Not all users have Telegram linked: email registration doesn't fill it in
    telegram_id: Optional[int] = None
    is_active: bool
    is_verified: bool
    is_superuser: bool
    created_at: datetime
    updated_at: Optional[datetime]
    last_login_at: Optional[datetime]
    timezone: Optional[str]
    photo: Optional[str]
    git_username: Optional[str]
    base_currency: Optional[str] = None
    locale: Optional[str] = None
    theme: Optional[str] = None
    default_period: Optional[str] = None
    #: 0 = remind on the charge day, 1 = day before (default), 2 = two days before
    reminder_days_before: Optional[int] = None


class TelegramLinkInfo(BaseModel):
    """How to link the Telegram bot: code to send as /start and the deep link."""

    code: str
    bot_username: Optional[str] = None
    deep_link: Optional[str] = None
    chat_id: Optional[int] = None


class TelegramAuthRequest(BaseModel):
    """Signed launch data from a Telegram Mini App (window.Telegram.WebApp.initData)."""

    init_data: str = Field(..., min_length=1, max_length=8192)


class PushSubscribeRequest(BaseModel):
    """Browser Web Push subscription from PushManager.subscribe()."""

    endpoint: str = Field(..., max_length=1024)
    keys: "PushKeys"

    @field_validator("endpoint")
    @classmethod
    def endpoint_https_only(cls, value: str) -> str:
        # The server POSTs to this URL (pywebpush): plain http would let a client
        # aim the backend at internal hosts (SSRF). Real push services use https.
        if not value.startswith("https://"):
            raise ValueError("Push endpoint must use https")
        return value


class PushKeys(BaseModel):
    p256dh: str = Field(..., max_length=256)
    auth: str = Field(..., max_length=256)


class PushPublicKeyResponse(BaseModel):
    public_key: str


class PushEndpointRequest(BaseModel):
    """Unsubscribe only needs the endpoint."""

    endpoint: str = Field(..., max_length=1024)


class UserInline(BaseModel):
    id: uuid.UUID
    fullname: str
    photo: Optional[str]

    model_config = ConfigDict(from_attributes=True)


class RefreshSessionBase(BaseModel):
    refresh_token: uuid.UUID
    expires_in: int


class RefreshSessionCreate(RefreshSessionBase):
    user_id: uuid.UUID
    device_name: str
    device_type: str


class Token(BaseModel):
    access_token: str
    refresh_token: uuid.UUID
    token_type: str


class DeviceInfo(BaseModel):
    device_name: str
    device_type: str
    last_login: datetime


class SessionInfo(BaseModel):
    device_name: str
    device_type: str
    last_login: datetime
    refresh_token: uuid.UUID


UserExport.model_rebuild()
PushSubscribeRequest.model_rebuild()
