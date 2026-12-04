import logging
from typing import List

from fastapi import APIRouter
from fastapi import Depends
from fastapi import HTTPException
from fastapi import Query
from fastapi import Request
from fastapi import Response
from fastapi import status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.ext.asyncio import async_sessionmaker
from src.config import settings
from src.database import get_async_session_maker

from .dependencies import get_current_active_user
from .dependencies import get_current_superuser
from .schemas import AccountDeleteConfirmation
from .schemas import PasswordChange
from .schemas import PushEndpointRequest
from .schemas import PushPublicKeyResponse
from .schemas import PushSubscribeRequest
from .schemas import SessionInfo
from .schemas import TelegramAuthRequest
from .schemas import TelegramLinkInfo
from .schemas import User
from .schemas import UserCreate
from .schemas import UserExport
from .schemas import UserProfileUpdate
from .utils import get_device_info
from .viewsets import AuthViewSet
from .viewsets import UserViewSet

users_router = APIRouter(prefix="/api/users", tags=["Users"])
auth_router = APIRouter(prefix="/api/auth", tags=["auth"])


@auth_router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(
    user_data: UserCreate,
    request: Request,
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> User:
    return await UserViewSet.create(
        request=request,
        obj_data=user_data,
        session_maker=session_maker,
        base_url=request.base_url,
    )


@auth_router.post("/login")
async def login(
    request: Request,
    response: Response,
    credentials: OAuth2PasswordRequestForm = Depends(),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> dict:
    return await AuthViewSet.login(
        request=request,
        response=response,
        credentials=credentials,
        session_maker=session_maker,
    )


@auth_router.post("/telegram")
async def login_telegram(
    request: Request,
    response: Response,
    payload: TelegramAuthRequest,
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> dict:
    """Login from Telegram Mini App via signed initData (no password)."""
    return await AuthViewSet.login_telegram(
        request=request,
        response=response,
        init_data=payload.init_data,
        session_maker=session_maker,
    )


@auth_router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    user: User = Depends(get_current_active_user),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
):
    return await AuthViewSet.logout(user=user, request=request, response=response, session_maker=session_maker)


@auth_router.post("/refresh")
async def refresh_token(
    request: Request,
    response: Response,
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> dict:
    return await AuthViewSet.refresh(request=request, response=response, session_maker=session_maker)


@auth_router.get("/sessions")
async def get_user_sessions(
    user: User = Depends(get_current_active_user),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> List[SessionInfo]:
    return await AuthViewSet.sessions(user=user, session_maker=session_maker)


@auth_router.post("/abort")
async def abort_all_sessions(
    response: Response,
    user: User = Depends(get_current_active_user),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
):
    return await AuthViewSet.abort(user=user, response=response, session_maker=session_maker)


@auth_router.post("/send-verification-email")
async def verify(
    request: Request,
    user_email: str,
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
):
    return await UserViewSet.send_verification_email(
        user_email=user_email, request=request, session_maker=session_maker
    )


@auth_router.post("/verify-email")
async def verify_email(
    request: Request,
    response: Response,
    token: str = Query(...),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> dict:
    """Email address verification with automatic login"""
    user_agent = request.headers.get("User-Agent")
    device_info = None
    if user_agent:
        try:
            device_info = get_device_info(user_agent)
        except HTTPException:
            # Invalid User-Agent: just skip the auto-login token
            pass
    result = await UserViewSet.verify_email(token=token, session_maker=session_maker, device_info=device_info)
    if result is not None:
        # Set cookies for automatic login
        response.set_cookie(
            "access_token",
            result.access_token,
            max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
            httponly=True,
            secure=settings.ENVIRONMENT != "LOCAL",
            samesite="strict",
        )
        response.set_cookie(
            "refresh_token",
            result.refresh_token,
            max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
            httponly=True,
            secure=settings.ENVIRONMENT != "LOCAL",
            samesite="strict",
        )
        return {"message": "Email verified and logged in"}
    return {"message": "Email verified"}


@users_router.get("/", status_code=status.HTTP_200_OK)
async def get_list(
    user: User = Depends(get_current_superuser),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> List[User]:
    return await UserViewSet.list(user=user, session_maker=session_maker)


@users_router.get("/me", status_code=status.HTTP_200_OK)
async def get_me(
    user: User = Depends(get_current_active_user),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> User:
    """Current user: who is logged in, for header and settings page."""
    return await UserViewSet.get_profile(user=user, session_maker=session_maker)


@users_router.patch("/me", status_code=status.HTTP_200_OK)
async def update_me(
    user_data: UserProfileUpdate,
    user: User = Depends(get_current_active_user),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> User:
    """Edit own profile: name, email, photo, timezone, language, base currency, theme."""
    return await UserViewSet.update_profile(obj_data=user_data, user=user, session_maker=session_maker)


@users_router.post("/me/password", status_code=status.HTTP_204_NO_CONTENT)
async def change_my_password(
    payload: PasswordChange,
    user: User = Depends(get_current_active_user),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> Response:
    """Change password with current password verification."""
    await UserViewSet.change_password(obj_data=payload, user=user, session_maker=session_maker)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@users_router.get("/me/export", status_code=status.HTTP_200_OK)
async def export_my_data(
    user: User = Depends(get_current_active_user),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> UserExport:
    """Export all user data as a single JSON — "Download my data"."""
    return await UserViewSet.export_data(user=user, session_maker=session_maker)


@users_router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
async def delete_my_account(
    payload: AccountDeleteConfirmation,
    user: User = Depends(get_current_active_user),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> Response:
    """Delete account along with financial data (password required)."""
    await UserViewSet.delete_own_account(obj_data=payload, user=user, session_maker=session_maker)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@users_router.get("/me/telegram/link", status_code=status.HTTP_200_OK)
async def telegram_link(
    user: User = Depends(get_current_active_user),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> TelegramLinkInfo:
    """Code + deep link for linking the Telegram bot (user sends /start <code>)."""
    return await UserViewSet.telegram_link(user=user, session_maker=session_maker)


@users_router.delete("/me/telegram", status_code=status.HTTP_204_NO_CONTENT)
async def unlink_telegram(
    user: User = Depends(get_current_active_user),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> Response:
    await UserViewSet.unlink_telegram(user=user, session_maker=session_maker)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@users_router.get("/me/push/public-key", status_code=status.HTTP_200_OK)
async def push_public_key(
    user: User = Depends(get_current_active_user),
) -> PushPublicKeyResponse:
    """VAPID public key for pushManager.subscribe."""
    return PushPublicKeyResponse(public_key=settings.VAPID_PUBLIC_KEY)


@users_router.post("/me/push", status_code=status.HTTP_204_NO_CONTENT)
async def subscribe_push(
    payload: PushSubscribeRequest,
    user: User = Depends(get_current_active_user),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> Response:
    """Store the browser's Web Push subscription."""
    await UserViewSet.subscribe_push(obj_data=payload, user=user, session_maker=session_maker)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@users_router.delete("/me/push", status_code=status.HTTP_204_NO_CONTENT)
async def unsubscribe_push(
    payload: PushEndpointRequest,
    user: User = Depends(get_current_active_user),
    session_maker: async_sessionmaker = Depends(get_async_session_maker),
) -> Response:
    """Remove the browser's push subscription for this device."""
    await UserViewSet.unsubscribe_push(obj_data=payload, user=user, session_maker=session_maker)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
