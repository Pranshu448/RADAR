from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from core.config import get_settings

_pool: AsyncConnectionPool | None = None


async def init_db_pool() -> AsyncConnectionPool:
    global _pool
    settings = get_settings()
    _pool = AsyncConnectionPool(
        conninfo=settings.database_url,
        min_size=2,
        max_size=10,
        check=AsyncConnectionPool.check_connection,
        max_lifetime=600,
        timeout=10,
        open=False,
        kwargs={
            "autocommit": True,
            "connect_timeout": 8,
            "keepalives_idle": 30,
            "keepalives_interval": 10,
            "keepalives_count": 3,
            "row_factory": dict_row,
            "options": "-c search_path=radar_private,public,extensions",
        },
    )
    await _pool.open(wait=True)
    return _pool


async def close_db_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None


def get_pool() -> AsyncConnectionPool:
    if _pool is None:
        raise RuntimeError("Database pool not initialized")
    return _pool
