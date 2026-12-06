"""Add the current default categories to users who already exist.

Registration creates the standard tree, but the baseline itself grows over
time and renames old defaults. The sync applies those renames and moves to
untouched legacy categories and creates what is still missing; anything the
user repainted or renamed is left alone. The script is idempotent: a second
run reports no actions.

Without --apply it only prints the plan. Run in the backend container from the
project root::

    docker compose exec backend python -m scripts.sync_default_categories
    docker compose exec backend python -m scripts.sync_default_categories --apply
    docker compose exec backend python -m scripts.sync_default_categories --apply --email user@example.com
"""

import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import redis.asyncio as aioredis  # noqa: E402
from sqlalchemy import select  # noqa: E402

import src.finance.models  # noqa: F401,E402 — register the mappers
import src.users.models  # noqa: F401,E402
from src.cache import Cache  # noqa: E402
from src.config import settings  # noqa: E402
from src.database import async_session_maker  # noqa: E402
from src.finance.default_sync import sync_defaults_for_user  # noqa: E402
from src.users.models import UserModel  # noqa: E402


async def _connect_cache() -> aioredis.Redis | None:
    """Wire the app cache: the script runs outside the app startup, so it is off by default."""
    client = aioredis.Redis(
        host=settings.REDIS_HOST, port=settings.REDIS_PORT, db=0, decode_responses=True, socket_connect_timeout=2
    )
    try:
        await client.ping()
    except Exception:  # noqa: BLE001 — no cache is not a reason to fail the sync
        await client.aclose()
        return None
    Cache.configure(client)
    return client


async def main(apply: bool, email: str | None) -> None:
    async with async_session_maker() as session:
        stmt = select(UserModel)
        if email:
            stmt = stmt.where(UserModel.email == email)
        users = (await session.execute(stmt)).scalars().all()

    if email and not users:
        print(f"No user with email {email}")

    total = 0
    touched = 0
    for user in users:
        # One session per user: a failure rolls back only its own tree.
        async with async_session_maker() as session:
            actions = await sync_defaults_for_user(session, user.id, apply=apply)
            for action in actions:
                print(f"{user.email}: {action}")
            if apply:
                await session.commit()
        if actions:
            touched += 1
            total += len(actions)

    if apply:
        client = await _connect_cache()
        await Cache.delete_scope("categories")
        await Cache.delete_scope("analytics")
        if client is not None:
            await client.aclose()
    print(f"Done ({'applied' if apply else 'dry run'}): {total} actions in {touched} users")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="write changes (default: dry run)")
    parser.add_argument("--email", default=None, help="sync only the user with this email")
    args = parser.parse_args()
    asyncio.run(main(args.apply, args.email))
