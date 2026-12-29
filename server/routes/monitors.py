import asyncio
import json
from datetime import datetime
from typing import Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field

from agent.rag import ask
from agent.runner import claim, execute
from core.auth import get_current_user_id
from core.db import get_pool
from core.ssrf import SSRFError, resolve_public
from notifier.highlights import matched_stories

router = APIRouter(prefix="/v1/monitors", tags=["monitors"])
tasks = set()


class Webhook(BaseModel):
    url: str = Field(pattern=r"^https://", max_length=4096)
    secret: str = Field(min_length=16, max_length=512)


class Channels(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str | None = Field(None, pattern=r"^[^@\s,]+@[^@\s,]+\.[^@\s,]+$")
    discord_webhook: str | None = Field(None, pattern=r"^https://", max_length=4096)
    webhook: Webhook | None = None


class MonitorPatch(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str | None = Field(None, min_length=1, max_length=200)
    watch_condition: str | None = Field(None, min_length=1, max_length=4000)
    interval_mins: int | None = Field(None, ge=15, le=525600)
    status: Literal["active", "paused"] | None = None
    fetch_mode: Literal["http", "js_render"] | None = None
    notify_channels: Channels | None = None


class MonitorCreate(MonitorPatch):
    name: str = Field(min_length=1, max_length=200)
    url: str = Field(max_length=4096)
    watch_condition: str = Field(min_length=1, max_length=4000)


async def fields(payload):
    data = payload.model_dump(exclude_none=True)
    channels = data.get("notify_channels", {})
    for url in (
        data.get("url"),
        channels.get("discord_webhook"),
        channels.get("webhook", {}).get("url"),
    ):
        if url is not None:
            try:
                await resolve_public(url)
            except SSRFError as exc:
                raise HTTPException(422, str(exc)) from exc
    if "notify_channels" in data:
        data["notify_channels"] = Jsonb(channels)
    return data


def public_monitor(row):
    if not row:
        raise HTTPException(404, "Monitor not found")
    row["notify_channels"] = {k: True for k in row["notify_channels"]}
    return row


@router.post("", status_code=201)
async def create_monitor(
    payload: MonitorCreate, user_id: str = Depends(get_current_user_id)
):
    await limit_requests(user_id, "create")
    data = await fields(payload)
    data["user_id"] = user_id
    async with get_pool().connection() as conn:
        # Keys come exclusively from the validated model.
        return public_monitor(
            await (
                await conn.execute(
                    f"INSERT INTO monitors ({','.join(data)}) VALUES ({','.join(['%s'] * len(data))}) RETURNING *",
                    tuple(data.values()),
                )
            ).fetchone()
        )


@router.get("")
async def list_monitors(user_id: str = Depends(get_current_user_id)):
    async with get_pool().connection() as conn:
        rows = await (
            await conn.execute(
                """SELECT m.*,stats.* FROM monitors m LEFT JOIN LATERAL
            (SELECT count(*) checks,count(*) FILTER(WHERE NOT llm_called AND status='completed') skipped,
            sum(tokens_used) tokens_used,(array_agg(decision ORDER BY created_at DESC))[1] latest_decision
            FROM check_runs WHERE monitor_id=m.id) stats ON true WHERE user_id=%s ORDER BY created_at DESC""",
                (user_id,),
            )
        ).fetchall()
        return [public_monitor(r) for r in rows]


@router.get("/{monitor_id}")
async def detail(monitor_id: UUID, user_id: str = Depends(get_current_user_id)):
    async with get_pool().connection() as conn:
        return public_monitor(
            await (
                await conn.execute(
                    "SELECT * FROM monitors WHERE id=%s AND user_id=%s",
                    (monitor_id, user_id),
                )
            ).fetchone()
        )


@router.patch("/{monitor_id}")
async def update(
    monitor_id: UUID, payload: MonitorPatch, user_id: str = Depends(get_current_user_id)
):
    data = await fields(payload)
    if not data:
        raise HTTPException(422, "No updates")
    assignments = ",".join(f"{key}=%s" for key in data)
    values = list(data.values())
    if "interval_mins" in data:
        # Preserve an already due check, otherwise apply the new cadence from the last claim.
        assignments += """,next_run_at=CASE WHEN next_run_at<=now() THEN next_run_at
            ELSE next_run_at+make_interval(mins=>%s-interval_mins) END"""
        values.append(data["interval_mins"])
    async with get_pool().connection() as conn:
        return public_monitor(
            await (
                await conn.execute(
                    f"""UPDATE monitors SET {assignments},updated_at=now()
            WHERE id=%s AND user_id=%s RETURNING *""",
                    (*values, monitor_id, user_id),
                )
            ).fetchone()
        )


@router.delete("/{monitor_id}", status_code=204)
async def delete(monitor_id: UUID, user_id: str = Depends(get_current_user_id)):
    async with get_pool().connection() as conn:
        result = await conn.execute(
            "DELETE FROM monitors WHERE id=%s AND user_id=%s AND (locked_until IS NULL OR locked_until<=now())",
            (monitor_id, user_id),
        )
        if not result.rowcount:
            raise HTTPException(404, "Monitor missing or busy")


@router.get("/{monitor_id}/runs")
@router.get("/{monitor_id}/alerts")
async def history(
    monitor_id: UUID,
    request: Request,
    cursor: str | None = None,
    limit: int = Query(20, ge=1, le=100),
    user_id: str = Depends(get_current_user_id),
):
    monitor = await detail(monitor_id, user_id)
    alerts = request.url.path.endswith("/alerts")
    # Join the recorded match to its original diff, including historical runs.
    query = (
        """SELECT h.id,h.monitor_id,h.run_id,h.created_at,h.summary,h.matched_excerpt,
                  h.confidence,h.delivery_results,r.diff_text
           FROM alerts h LEFT JOIN check_runs r ON r.id=h.run_id AND r.monitor_id=h.monitor_id"""
        if alerts
        else """SELECT h.*,a.summary,a.matched_excerpt,a.confidence,a.delivery_results
           FROM check_runs h LEFT JOIN alerts a ON a.run_id=h.id AND a.monitor_id=h.monitor_id"""
    )
    args = [monitor_id]
    where = ""
    if cursor:
        try:
            timestamp, key = cursor.split("|")
            args.extend([datetime.fromisoformat(timestamp), UUID(key)])
        except ValueError:
            raise HTTPException(422, "Invalid cursor")
        where = "AND (h.created_at,h.id)<(%s,%s)"
    async with get_pool().connection() as conn:
        rows = await (
            await conn.execute(
                f"{query} WHERE h.monitor_id=%s {where} ORDER BY h.created_at DESC,h.id DESC LIMIT %s",
                (*args, limit + 1),
            )
        ).fetchall()
    for row in rows:
        row["stories"] = matched_stories(
            monitor["url"], row["diff_text"] or "", row["matched_excerpt"]
        )
        if alerts:
            row.pop("diff_text")
    next_cursor = None
    if len(rows) > limit:
        rows.pop()
        next_cursor = f"{rows[-1]['created_at'].isoformat()}|{rows[-1]['id']}"
    return {"items": rows, "next_cursor": next_cursor}


async def start(monitor_id, user_id):
    await limit_requests(user_id, "run")
    if len(tasks) >= 10:
        raise HTTPException(429, "Manual capacity reached")
    job = await claim(monitor_id, user_id)
    if not job:
        await detail(monitor_id, user_id)
        raise HTTPException(409, "Monitor busy")
    task = asyncio.create_task(execute(*job))
    tasks.add(task)
    task.add_done_callback(tasks.discard)
    return job[1]


@router.post("/{monitor_id}/run", status_code=202)
async def manual(monitor_id: UUID, user_id: str = Depends(get_current_user_id)):
    return {"run_id": await start(monitor_id, user_id)}


@router.get("/{monitor_id}/runs/stream")
async def stream_manual_check(
    monitor_id: UUID, user_id: str = Depends(get_current_user_id)
):
    return await stream(monitor_id, UUID(await start(monitor_id, user_id)), user_id)


@router.get("/{monitor_id}/runs/{run_id}/stream")
async def stream(
    monitor_id: UUID, run_id: UUID, user_id: str = Depends(get_current_user_id)
):
    async def read():
        async with get_pool().connection() as conn:
            return await (
                await conn.execute(
                    "SELECT * FROM check_runs WHERE id=%s AND monitor_id=%s AND user_id=%s",
                    (run_id, monitor_id, user_id),
                )
            ).fetchone()

    first = await read()
    if not first:
        raise HTTPException(404, "Run missing")

    async def events():
        started = asyncio.get_running_loop().time()
        index = 0
        row = first
        while row:
            for step in row["trace_json"][index:]:
                yield f"data: {json.dumps(step)}\n\n"
                index += 1
            if row["status"] != "running":
                final = {
                    "type": "decision_ready",
                    "run_id": str(run_id),
                    "status": row["status"],
                    "decision": row["decision"],
                    "reason": row["decision_reason"],
                    "tokens_used": row["tokens_used"],
                    "latency_ms": row["latency_ms"],
                    "diff": row["diff_text"],
                }
                yield f"data: {json.dumps(final)}\n\n"
                return
            if (asyncio.get_running_loop().time() - started) > 330:
                return
            await asyncio.sleep(0.25)
            row = await read()

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


async def limit_requests(user_id, operation):
    async with get_pool().connection() as conn:
        result = await conn.execute(
            """INSERT INTO radar_private.request_limits AS r VALUES (%s,%s,date_trunc('minute',now()),1)
            ON CONFLICT(user_id,operation) DO UPDATE SET window_at=excluded.window_at,
            requests=CASE WHEN r.window_at=excluded.window_at THEN r.requests+1 ELSE 1 END
            WHERE r.window_at<>excluded.window_at OR r.requests<15""",
            (user_id, operation),
        )
        if not result.rowcount:
            raise HTTPException(
                429, "Request limit reached", headers={"Retry-After": "60"}
            )


class Question(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    question: str = Field(min_length=1, max_length=1500)


@router.post("/{monitor_id}/ask")
async def ask_monitor(
    monitor_id: UUID, payload: Question, user_id: str = Depends(get_current_user_id)
):
    await detail(monitor_id, user_id)
    await limit_requests(user_id, "ask")
    try:
        return await ask(monitor_id, user_id, payload.question)
    except httpx.HTTPError as exc:
        provider = "Groq" if exc.request.url.host == "api.groq.com" else "Gemini"
        stage = "embedding" if "embedContent" in exc.request.url.path else "generation"
        status = (
            exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else None
        )
        reason = f"HTTP {status}" if status else type(exc).__name__
        if status == 429:
            reason += " (rate limit or quota)"
        raise HTTPException(
            503 if status in (429, 503) else 502, f"{provider} {stage} failed: {reason}"
        ) from exc
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise HTTPException(
            502, "Invalid structured response from AI provider"
        ) from exc
