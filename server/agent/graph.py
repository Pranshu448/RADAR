import difflib
import json
import time

import httpx
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.graph import END, START, StateGraph

from agent.llm import embed_text, invoke_structured_with_fallback
from agent.rag import lexical_matches
from agent.state import ClassifierOutput, MonitorRunState, VerifierOutput
from core.db import get_pool
from core.monitor_ai import current_ai
from core.ssrf import ResponseError, SSRFError
from fetcher.tiered_fetcher import fetch_page
from notifier.dispatcher import dispatch_alert
from notifier.highlights import matched_stories

_compiled_graph = None


async def fetcher_node(state: MonitorRunState) -> dict:
    t0 = time.perf_counter()
    try:
        result = await fetch_page(state["url"], state["fetch_mode"])
        return {
            "raw_status_code": result.status_code,
            "clean_markdown": result.clean_markdown,
            "content_hash": result.content_hash,
            "fetch_error": None,
            "trace_steps": [
                {
                    "step": "fetcher_node",
                    "status": "ok",
                    "http_status": result.status_code,
                    "latency_ms": int((time.perf_counter() - t0) * 1000),
                }
            ],
        }
    except Exception as exc:  # noqa: BLE001 - isolate external failures at this boundary
        reason = type(exc).__name__
        if isinstance(exc, (ResponseError, SSRFError)):
            reason = str(exc)
        elif isinstance(exc, httpx.HTTPStatusError):
            reason = f"HTTP {exc.response.status_code} from {exc.request.headers.get('host', 'upstream')}"
        elif isinstance(exc, (httpx.TimeoutException, TimeoutError)):
            reason = "Request timed out. Try again later."
        return {
            "fetch_error": type(exc).__name__,
            "decision": "FETCH_FAILED",
            "decision_reason": f"Fetch failed: {reason}",
            "trace_steps": [
                {
                    "step": "fetcher_node",
                    "status": "error",
                    "error": type(exc).__name__,
                    "latency_ms": int((time.perf_counter() - t0) * 1000),
                }
            ],
        }


async def diff_gate_node(state: MonitorRunState) -> dict:
    t0 = time.perf_counter()
    prev_hash = state.get("previous_hash")
    prev_md = state.get("previous_markdown") or ""
    curr_hash = state["content_hash"]
    curr_md = state["clean_markdown"]

    # First baseline snapshot or identical hash -> 0 tokens spent
    if not prev_hash:
        return {
            "diff_changed": False,
            "unified_diff": "",
            "decision": "NO_CHANGE",
            "decision_reason": "Initial baseline snapshot captured.",
            "trace_steps": [
                {
                    "step": "diff_gate_node",
                    "status": "baseline_captured",
                    "tokens_saved": True,
                    "latency_ms": int((time.perf_counter() - t0) * 1000),
                }
            ],
        }

    if prev_hash == curr_hash:
        return {
            "diff_changed": False,
            "unified_diff": "",
            "decision": "NO_CHANGE",
            "decision_reason": "SHA-256 content hash unchanged.",
            "trace_steps": [
                {
                    "step": "diff_gate_node",
                    "status": "hash_match_skip",
                    "tokens_saved": True,
                    "latency_ms": int((time.perf_counter() - t0) * 1000),
                }
            ],
        }

    diff_lines = list(
        difflib.unified_diff(
            prev_md.splitlines(),
            curr_md.splitlines(),
            fromfile="previous",
            tofile="current",
            lineterm="",
            n=2,
        )
    )
    unified_diff = "\n".join(diff_lines)[:12_000]

    if not unified_diff.strip():
        return {
            "diff_changed": False,
            "unified_diff": "",
            "decision": "NO_CHANGE",
            "decision_reason": "Normalized diff was empty.",
            "trace_steps": [
                {
                    "step": "diff_gate_node",
                    "status": "empty_diff_skip",
                    "latency_ms": int((time.perf_counter() - t0) * 1000),
                }
            ],
        }

    return {
        "diff_changed": True,
        "unified_diff": unified_diff,
        "trace_steps": [
            {
                "step": "diff_gate_node",
                "status": "diff_detected",
                "diff_chars": len(unified_diff),
                "latency_ms": int((time.perf_counter() - t0) * 1000),
            }
        ],
    }


async def classifier_node(state: MonitorRunState) -> dict:
    t0 = time.perf_counter()
    system_prompt = (
        "You are a web-change noise filter. Classify a unified text diff as either "
        "'cosmetic_noise' (timestamps, counters, cookie banners, ad rotation, minor formatting) "
        "or 'content_change' (new items, updated pricing, job listings, announcements, policy edits)."
    )
    parsed, tokens = await invoke_structured_with_fallback(
        tier="classifier",
        schema=ClassifierOutput,
        system_prompt=system_prompt,
        user_prompt=f"Unified Diff:\n{state['unified_diff']}",
    )
    is_substantive = parsed.classification == "content_change"
    update = {
        "is_substantive": is_substantive,
        "llm_called": True,
        "tokens_used": state.get("tokens_used", 0) + tokens,
        "trace_steps": [
            {
                "step": "classifier_node",
                "classification": parsed.classification,
                "reason": parsed.reason,
                "tokens": tokens,
                "latency_ms": int((time.perf_counter() - t0) * 1000),
            }
        ],
    }
    if not is_substantive:
        update["decision"] = "SUPPRESS_NOISE"
        update["decision_reason"] = parsed.reason
    return update


async def semantic_verifier_node(state: MonitorRunState) -> dict:
    t0 = time.perf_counter()
    past_alerts_clean = await similar_alerts(state)
    system_prompt = (
        "You are ChangeRadar's semantic verifier. Compare the webpage diff against the user's "
        "watch_condition and past sent alerts.\n"
        "- Keep summary to one short sentence. For multiple matching items, put each exact title on its own line in matched_excerpt. Ignore unchanged items that moved in the rankings.\n"
        "- Return TRIGGER only if the diff satisfies the watch_condition AND is not already covered by a past alert.\n"
        "- Return SUPPRESS_DUPLICATE if this exact announcement/item was already alerted previously.\n"
        "- Return SUPPRESS_IRRELEVANT if the content changed, but does NOT match the user's watch_condition."
    )
    user_prompt = (
        f"Watch Condition: {state['watch_condition']}\n\n"
        f"Top-3 Similar Past Alerts:\n{json.dumps(past_alerts_clean, indent=2)}\n\n"
        f"Unified Diff:\n{state['unified_diff']}"
    )

    parsed, tokens = await invoke_structured_with_fallback(
        tier="verifier",
        schema=VerifierOutput,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
    )
    return {
        "similar_past_alerts": past_alerts_clean,
        "decision": parsed.decision,
        "confidence": parsed.confidence,
        "alert_summary": parsed.summary,
        "matched_excerpt": parsed.matched_excerpt,
        "decision_reason": parsed.reason,
        "llm_called": True,
        "tokens_used": state.get("tokens_used", 0) + tokens,
        "trace_steps": [
            {
                "step": "semantic_verifier_node",
                "decision": parsed.decision,
                "confidence": parsed.confidence,
                "past_alerts_checked": len(past_alerts_clean),
                "tokens": tokens,
                "latency_ms": int((time.perf_counter() - t0) * 1000),
            }
        ],
    }


async def optional_vector(text):
    if current_ai.get().active.provider != "gemini":
        return None
    try:
        return json.dumps(await embed_text(text), allow_nan=False)
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError):
        return None


async def notifier_node(state: MonitorRunState) -> dict:
    t0 = time.perf_counter()
    vec_literal = await optional_vector(
        f"{state.get('alert_summary', '')}\n{state.get('matched_excerpt', '')}"
    )

    # Reserve before sending. Replaying the same run must not resend webhooks.
    async with get_pool().connection() as conn:
        row = await (
            await conn.execute(
                """
            INSERT INTO alerts(monitor_id,run_id,summary,matched_excerpt,confidence,embedding)
            SELECT id,active_run,%s,%s,%s,%s::vector FROM monitors
            WHERE id=%s AND active_run=%s AND locked_until>now()
            ON CONFLICT(run_id) DO NOTHING RETURNING id
        """,
                (
                    state["alert_summary"],
                    state.get("matched_excerpt"),
                    state["confidence"],
                    vec_literal,
                    state["monitor_id"],
                    state["run_id"],
                ),
            )
        ).fetchone()
        if not row:
            raise RuntimeError("Expired or already dispatched run")
        monitor = await (
            await conn.execute(
                "SELECT notify_channels FROM monitors WHERE id=%s",
                (state["monitor_id"],),
            )
        ).fetchone()
    delivery_results = await dispatch_alert(
        alert_id=row["id"],
        stories=matched_stories(
            state["url"], state["unified_diff"], state.get("matched_excerpt")
        ),
        channels=monitor["notify_channels"] or {},
        url=state["url"],
        summary=state.get("alert_summary") or "Change detected",
        matched_excerpt=state.get("matched_excerpt"),
        confidence=state.get("confidence", 0.0),
    )

    async with get_pool().connection() as conn:
        await conn.execute(
            "UPDATE alerts SET delivery_results=%s::jsonb WHERE id=%s",
            (json.dumps(delivery_results), row["id"]),
        )

    return {
        "trace_steps": [
            {
                "step": "notifier_node",
                "status": "dispatched",
                "delivery_results": delivery_results,
                "latency_ms": int((time.perf_counter() - t0) * 1000),
            }
        ],
    }


# Conditional Routers
def _after_fetch(state: MonitorRunState) -> str:
    return END if state.get("decision") == "FETCH_FAILED" else "diff_gate_node"


def _after_diff(state: MonitorRunState) -> str:
    return "classifier_node" if state.get("diff_changed") else END


def _after_classify(state: MonitorRunState) -> str:
    return "semantic_verifier_node" if state.get("is_substantive") else END


def _after_verify(state: MonitorRunState) -> str:
    return "notifier_node" if state.get("decision") == "TRIGGER" else END


async def init_graph():
    global _compiled_graph
    pool = get_pool()
    checkpointer = AsyncPostgresSaver(pool)
    # Serialize migrations across workers, including simultaneous container starts.
    async with pool.connection() as conn, conn.transaction():
        await conn.execute("SELECT pg_advisory_xact_lock(80434709)")
        await checkpointer.setup()

    _compiled_graph = build_graph(checkpointer)
    return _compiled_graph


def build_graph(checkpointer=None):
    builder = StateGraph(MonitorRunState)
    builder.add_node("fetcher_node", fetcher_node)
    builder.add_node("diff_gate_node", diff_gate_node)
    builder.add_node("classifier_node", classifier_node)
    builder.add_node("semantic_verifier_node", semantic_verifier_node)
    builder.add_node("notifier_node", notifier_node)

    builder.add_edge(START, "fetcher_node")
    builder.add_conditional_edges("fetcher_node", _after_fetch)
    builder.add_conditional_edges("diff_gate_node", _after_diff)
    builder.add_conditional_edges("classifier_node", _after_classify)
    builder.add_conditional_edges("semantic_verifier_node", _after_verify)
    builder.add_edge("notifier_node", END)

    return builder.compile(checkpointer=checkpointer)


def get_graph():
    if _compiled_graph is None:
        raise RuntimeError("LangGraph pipeline not initialized")
    return _compiled_graph


async def similar_alerts(state):
    # Include earlier Groq alerts without vectors after a switch to Gemini.
    vector = await optional_vector(state["unified_diff"][:4000])
    past_alerts = []
    if vector:
        async with get_pool().connection() as conn:
            past_alerts = await (
                await conn.execute(
                    "SELECT summary, matched_excerpt, created_at, similarity "
                    "FROM match_past_alerts(%s::uuid, %s::vector, 3)",
                    (state["monitor_id"], vector),
                )
            ).fetchall()
    async with get_pool().connection() as conn:
        rows = await (
            await conn.execute(
                """SELECT summary,matched_excerpt,created_at FROM alerts
            WHERE monitor_id=%s AND (%s OR embedding IS NULL)
            ORDER BY created_at DESC LIMIT 100""",
                (state["monitor_id"], not vector),
            )
        ).fetchall()
    if rows:
        ranked = lexical_matches(
            state["unified_diff"][:4000],
            [row["summary"] + " " + (row["matched_excerpt"] or "") for row in rows],
            3,
        )
        past_alerts.extend(dict(rows[i], similarity=score) for i, score in ranked)
        past_alerts = sorted(
            past_alerts, key=lambda row: row["similarity"], reverse=True
        )[:3]

    past_alerts_clean = [
        {
            "summary": row["summary"],
            "matched_excerpt": row["matched_excerpt"],
            "similarity": round(float(row["similarity"]), 3),
            "sent_at": row["created_at"].isoformat(),
        }
        for row in past_alerts
    ]

    return past_alerts_clean
