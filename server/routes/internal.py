import asyncio
import logging

from fastapi import APIRouter, Depends

from agent.runner import claim, execute
from core.auth import verify_cron_hmac
from core.db import get_pool

router = APIRouter(prefix="/internal", tags=["internal"])
_slots = asyncio.Semaphore(5)
logger = logging.getLogger("uvicorn.error")


async def run_scheduler(stop: asyncio.Event, interval: int):
    """Poll immediately, then at most once per interval without overlapping ticks."""
    logger.info("RADAR scheduler started (poll interval %ds)", interval)
    loop = asyncio.get_running_loop()
    while not stop.is_set():
        deadline = loop.time() + interval
        try:
            result = await scheduler_tick(stop=stop)
            if result["processed"]:
                failed = sum(row["status"] == "failed" for row in result["results"])
                logger.info(
                    "RADAR processed %d checks (%d failed)", result["processed"], failed
                )
        except Exception as exc:  # noqa: BLE001 - isolate scheduler failures
            logger.error("RADAR scheduler tick failed (%s)", type(exc).__name__)
        try:
            async with asyncio.timeout_at(deadline):
                await stop.wait()
        except TimeoutError:
            pass


@router.post("/tick", dependencies=[Depends(verify_cron_hmac)])
async def signed_tick():
    return await scheduler_tick()


async def scheduler_tick(*, stop: asyncio.Event | None = None):
    async with get_pool().connection() as conn:
        await conn.execute("""WITH expired AS (
            SELECT id,active_run FROM monitors WHERE locked_until<=now() AND active_run IS NOT NULL
            LIMIT 100 FOR UPDATE SKIP LOCKED
        ), released AS (
            UPDATE monitors m SET active_run=NULL,locked_until=NULL,next_run_at=now()
            FROM expired e WHERE m.id=e.id RETURNING e.active_run
        ) UPDATE check_runs SET status='failed',decision_reason='Worker lease expired'
          WHERE id IN (SELECT active_run FROM released) AND status='running'""")
        # Retain audit rows, but expire bulky checkpoint payloads after one day.
        for table in ("checkpoint_blobs", "checkpoint_writes", "checkpoints"):
            await conn.execute(f"""DELETE FROM radar_private.{table} WHERE ctid IN (
                SELECT c.ctid FROM radar_private.{table} c JOIN check_runs r ON c.thread_id=r.id::text
                WHERE r.status!='running' AND r.created_at<now()-interval '1 day' LIMIT 500)""")
        await conn.execute("""DELETE FROM snapshots WHERE id IN (
            SELECT s.id FROM snapshots s WHERE s.created_at<now()-interval '30 days'
            AND EXISTS (SELECT 1 FROM snapshots newer WHERE newer.monitor_id=s.monitor_id
              AND newer.substantive AND newer.created_at>s.created_at) LIMIT 100)""")
    results = []
    jobs = iter(range(25))

    async def worker():
        for _ in jobs:
            async with _slots:
                if stop is not None and stop.is_set():
                    break
                job = await claim()
                if not job:
                    break
                try:
                    results.append(await execute(*job))
                except Exception as exc:  # noqa: BLE001 - isolate scheduler failures
                    logger.error(
                        "RADAR worker failed for %s (%s)", job[1], type(exc).__name__
                    )
                    results.append(
                        {
                            "run_id": job[1],
                            "monitor_id": str(job[0]["id"]),
                            "status": "failed",
                        }
                    )

    # Wait for the other workers even if one database claim fails.
    outcomes = await asyncio.gather(
        *(worker() for _ in range(5)), return_exceptions=True
    )
    for outcome in outcomes:
        if isinstance(outcome, BaseException):
            raise outcome
    return {"processed": len(results), "results": results}
