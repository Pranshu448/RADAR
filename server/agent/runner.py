import asyncio
import json
import logging
import time
import uuid
from contextlib import AsyncExitStack

import httpx

from agent.graph import get_graph
from agent.llm import ModelFailure
from agent.rag import PASSAGE_SIZE, index_snapshot
from core.db import get_pool
from core.monitor_ai import current_ai, monitor_ai


async def claim(monitor_id=None, user_id=None):
    manual = monitor_id is not None
    predicate = (
        "id=%s AND user_id=%s" if manual else "status='active' AND next_run_at<=now()"
    )
    async with get_pool().connection() as conn, conn.transaction():
        row = await (
            await conn.execute(
                f"""
            SELECT * FROM monitors WHERE {predicate}
            AND EXISTS (SELECT 1 FROM radar_private.monitor_keys k WHERE k.monitor_id=monitors.id)
            AND (locked_until IS NULL OR locked_until<=now())
            ORDER BY next_run_at LIMIT 1 FOR UPDATE SKIP LOCKED
        """,
                (monitor_id, user_id) if manual else (),
            )
        ).fetchone()
        if not row:
            return None
        run_id = uuid.uuid4()
        if row["active_run"]:
            await conn.execute(
                "UPDATE check_runs SET status='failed',decision_reason='Lease expired' WHERE id=%s",
                (row["active_run"],),
            )
        await conn.execute(
            """UPDATE monitors SET active_run=%s,locked_until=now()+interval '5 minutes',
            next_run_at=now()+make_interval(mins=>interval_mins) WHERE id=%s""",
            (run_id, row["id"]),
        )
        await conn.execute(
            """INSERT INTO check_runs(id,monitor_id,user_id,trigger_type,status)
            VALUES (%s,%s,%s,%s,'running')""",
            (run_id, row["id"], row["user_id"], "manual" if manual else "cron"),
        )
        return row, str(run_id)


async def _build_initial_state(monitor: dict, run_id: str) -> dict:
    pool = get_pool()
    async with pool.connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT content_hash, clean_markdown FROM snapshots "
            "WHERE monitor_id = %s::uuid ORDER BY created_at DESC LIMIT 1",
            (str(monitor["id"]),),
        )
        last_snap = await cur.fetchone()

    return {
        "run_id": run_id,
        "monitor_id": str(monitor["id"]),
        "user_id": str(monitor["user_id"]),
        "url": monitor["url"],
        "watch_condition": monitor["watch_condition"],
        "fetch_mode": monitor["fetch_mode"],
        "previous_hash": last_snap["content_hash"] if last_snap else None,
        "previous_markdown": last_snap["clean_markdown"] if last_snap else None,
        "raw_status_code": None,
        "fetch_error": None,
        "clean_markdown": "",
        "content_hash": "",
        "unified_diff": "",
        "diff_changed": False,
        "is_substantive": False,
        "similar_past_alerts": [],
        "decision": "NO_CHANGE",
        "confidence": 0.0,
        "alert_summary": None,
        "matched_excerpt": None,
        "decision_reason": "",
        "llm_called": False,
        "tokens_used": 0,
        "trace_steps": [],
    }


async def execute(monitor, run_id):
    async with AsyncExitStack() as context:
        return await _execute(monitor, run_id, context)


async def _execute(monitor, run_id, context):
    pending = None
    started = time.monotonic()
    state = {}
    status = "failed"
    try:
        async with asyncio.timeout(220):
            await context.enter_async_context(
                monitor_ai(monitor["id"], monitor["user_id"])
            )
            state = await _build_initial_state(monitor, run_id)
            state["decision"] = None
            async for event in get_graph().astream_events(
                state.copy(),
                config={"configurable": {"thread_id": run_id}},
                version="v2",
            ):
                node = event["name"]
                if not node.endswith("_node"):
                    continue
                if event["event"] == "on_chain_start":
                    step = {"type": "step_start", "node": node, "run_id": run_id}
                elif event["event"] == "on_chain_end":
                    output = event["data"]["output"]
                    if not isinstance(output, dict):
                        continue
                    state.update(output)
                    step = {
                        "type": "step_end",
                        "node": node,
                        "run_id": run_id,
                        "trace": output["trace_steps"],
                    }
                else:
                    continue
                async with get_pool().connection() as conn:
                    await conn.execute(
                        "UPDATE check_runs SET trace_json=trace_json || %s::jsonb WHERE id=%s",
                        (json.dumps([step]), run_id),
                    )
            if not state.get("decision"):
                raise RuntimeError("Missing graph decision")
            if state["decision"] != "FETCH_FAILED":
                status = "completed"
    except Exception as exc:  # noqa: BLE001 - isolate external failures at this boundary
        logging.getLogger(__name__).error(
            "Run %s failed (%s)", run_id, type(exc).__name__
        )
        state["decision_reason"] = f"Run failed ({type(exc).__name__})"
        if isinstance(exc, ModelFailure):
            state["decision_reason"] = str(exc)
            state["llm_called"] = True
        if isinstance(exc, httpx.HTTPStatusError) and exc.request.url.host in (
            "api.groq.com",
            "generativelanguage.googleapis.com",
        ):
            code = exc.response.status_code
            hint = (
                "Check the monitor API key and model."
                if code in (400, 401, 403, 404)
                else "Check the provider quota or retry later."
            )
            state["decision_reason"] = (
                f"{current_ai.get().active.provider} HTTP {code}. {hint}"
            )
    finally:
        async with get_pool().connection() as conn, conn.transaction():
            owned = await conn.execute(
                "UPDATE monitors SET active_run=NULL,locked_until=NULL WHERE id=%s AND active_run=%s",
                (monitor["id"], run_id),
            )
            if owned.rowcount:
                if status == "completed" and (
                    not state["previous_hash"] or state["diff_changed"]
                ):
                    snapshot = await conn.execute(
                        """INSERT INTO snapshots(monitor_id,content_hash,clean_markdown,http_status,substantive)
                        VALUES (%s,%s,%s,%s,%s) RETURNING id,substantive""",
                        (
                            monitor["id"],
                            state["content_hash"],
                            state["clean_markdown"],
                            state["raw_status_code"],
                            state["decision"] != "SUPPRESS_NOISE",
                        ),
                    )
                    pending = await snapshot.fetchone()
                    await conn.execute(
                        "UPDATE monitors SET last_hash=%s,updated_at=now() WHERE id=%s",
                        (state["content_hash"], monitor["id"]),
                    )
                await conn.execute(
                    """UPDATE check_runs SET status=%s,diff_text=%s,llm_called=%s,tokens_used=%s,
                    latency_ms=%s,decision=%s,decision_reason=%s WHERE id=%s""",
                    (
                        status,
                        state.get("unified_diff", ""),
                        state.get("llm_called", False),
                        state.get("tokens_used", 0),
                        int((time.monotonic() - started) * 1000),
                        state.get("decision"),
                        state.get("decision_reason", "Interrupted"),
                        run_id,
                    ),
                )
    if (
        pending
        and current_ai.get().active.provider == "gemini"
        and pending["substantive"]
        and len(state["clean_markdown"]) > PASSAGE_SIZE
    ):
        await index_snapshot(pending["id"])
    return {
        "run_id": run_id,
        "monitor_id": str(monitor["id"]),
        "status": status,
        "decision": state.get("decision"),
    }
