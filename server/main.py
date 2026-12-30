import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from psycopg import OperationalError

from agent.graph import init_graph
from core.config import get_settings
from core.db import close_db_pool, get_pool, init_db_pool
from routes import internal, monitors


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db_pool()
    stop = asyncio.Event()
    scheduler = None
    try:
        async with get_pool().connection() as conn:
            await conn.execute("SELECT 1 FROM radar_private.cron_requests LIMIT 0")
            await conn.execute("SELECT indexed_model FROM snapshots LIMIT 0")
            await conn.execute("SELECT 1 FROM radar_private.page_chunks LIMIT 0")
            await conn.execute(
                "SELECT secret_id FROM radar_private.monitor_keys LIMIT 0"
            )
        await init_graph()
        settings = get_settings()
        if settings.scheduler_enabled:
            scheduler = asyncio.create_task(
                internal.run_scheduler(stop, settings.scheduler_interval_seconds),
                name="radar-scheduler",
            )
        yield
    finally:
        stop.set()
        tasks = monitors.tasks.copy()
        if scheduler:
            tasks.add(scheduler)
        if tasks:
            _, pending = await asyncio.wait(tasks, timeout=30)
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
        await close_db_pool()


app = FastAPI(title="ChangeRadar API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[get_settings().frontend_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(monitors.router)
app.include_router(internal.router)


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/ready")
async def ready():
    try:
        async with asyncio.timeout(5), get_pool().connection() as conn:
            await conn.execute("SELECT 1 FROM radar_private.page_chunks LIMIT 0")
    except (OperationalError, TimeoutError) as exc:
        raise HTTPException(503, "Database temporarily unavailable") from exc
    return {"status": "ready"}


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    # FastAPI normally echoes rejected input, potentially including a whole API key.
    return JSONResponse(
        status_code=422,
        content={
            "detail": [
                {
                    "msg": f"{error['loc'][-1] if error['loc'] else 'Request'}: {error['msg']}"
                }
                for error in exc.errors()
            ]
        },
    )
