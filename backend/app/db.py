"""Mongo client wrapper. Lazy-initializes on first access so the motor client
binds to whatever event loop is running (pytest-asyncio loop, uvicorn loop, …)
rather than a stale loop captured at import time.
"""
from motor.motor_asyncio import AsyncIOMotorClient
from .settings import MONGO_URL, DB_NAME

_client: AsyncIOMotorClient | None = None


class _DBProxy:
    """Forwards attribute access (collections, .command, etc.) to the live db.
    Recreates the underlying client if MONGO_URL or DB_NAME env changes
    between test sessions."""
    _last_url: str | None = None
    _last_name: str | None = None

    def _resolve(self):
        global _client
        from . import settings as s
        if (_client is None
                or self._last_url != s.MONGO_URL
                or self._last_name != s.DB_NAME):
            _client = AsyncIOMotorClient(s.MONGO_URL)
            self._last_url = s.MONGO_URL
            self._last_name = s.DB_NAME
        return _client[s.DB_NAME]

    def __getattr__(self, item):
        return getattr(self._resolve(), item)

    def __getitem__(self, item):
        return self._resolve()[item]


db = _DBProxy()


def client() -> AsyncIOMotorClient:
    db._resolve()
    return _client  # type: ignore[return-value]


async def ensure_indexes():
    real = db._resolve()
    await real.principals.create_index("phone", unique=True)
    await real.tasks.create_index("status")
    await real.tasks.create_index("worker_id")
    await real.tasks.create_index("booking_id")
    await real.bookings.create_index("user_id")
    await real.bookings.create_index("status")
    await real.transactions.create_index("user_id")
    await real.notifications.create_index("principal_id")
    await real.messages.create_index("booking_id")
    await real.timeline.create_index("booking_id")
    await real.earnings.create_index("worker_id")
    await real.proof_checkins.create_index([("worker_id", 1), ("hash", 1)])


async def close():
    global _client
    if _client is not None:
        _client.close()
        _client = None
