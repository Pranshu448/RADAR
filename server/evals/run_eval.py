"""Run with python -m evals.run_eval. No DB writes or real notifications."""

import argparse
import asyncio
import json
import re
from pathlib import Path
from typing import Literal
from unittest.mock import patch

from pydantic import BaseModel

from agent import graph
from agent.llm import invoke_structured_with_fallback
from fetcher.tiered_fetcher import extract_content, normalized_result


class Baseline(BaseModel):
    decision: Literal["TRIGGER", "SUPPRESS_IRRELEVANT"]


def terms(text):
    return set(re.findall(r"\w+", text.lower())) - {
        "notify",
        "me",
        "about",
        "changes",
        "to",
        "alert",
        "when",
        "in",
    }


async def simulate(tier, schema, system_prompt, user_prompt):
    # Deterministic lexical stand-in, independent of case IDs and labels.
    tokens = (len(system_prompt) + len(user_prompt)) // 4 + 30
    if tier == "classifier":
        noisy = re.search(
            r"(?im)^\+.*(sponsored|views:|visitors online|page visits|advertisement:)",
            user_prompt,
        )
        return schema(
            classification="cosmetic_noise" if noisy else "content_change",
            reason="Offline lexical filter",
        ), tokens
    condition = user_prompt.splitlines()[0].removeprefix("Watch Condition: ")
    if schema is Baseline:
        page = user_prompt.split("After:\n")[-1]
        return schema(
            decision="TRIGGER"
            if terms(condition) <= terms(page)
            else "SUPPRESS_IRRELEVANT"
        ), tokens
    header, diff = user_prompt.split("Unified Diff:\n", 1)
    added = [
        line[1:]
        for line in diff.splitlines()
        if line.startswith("+") and not line.startswith("+++")
    ]
    decision = "SUPPRESS_IRRELEVANT"
    if terms(condition) <= terms(" ".join(added)):
        decision = (
            "SUPPRESS_DUPLICATE"
            if any(line and line in header for line in added)
            else "TRIGGER"
        )
    return schema(
        decision=decision,
        confidence=0.5,
        summary="Simulation",
        reason="Offline lexical match",
    ), tokens


async def evaluate(case, live=False):
    before, after = [
        normalized_result(200, extract_content(case[key]))
        for key in ("before", "after")
    ]
    rule = case["watch_condition"]
    call = invoke_structured_with_fallback if live else simulate
    baseline, cost = await call(
        "baseline",
        Baseline,
        "Compare both full pages and trigger if the condition matches a change.",
        f"Watch Condition: {rule}\nBefore:\n{before.clean_markdown}\nAfter:\n{after.clean_markdown}",
    )

    async def sink(state):
        return {"trace_steps": [{"step": "notifier_node", "status": "dry_run"}]}

    history = [{"summary": s, "matched_excerpt": s} for s in case["past_alerts"]]
    # Each case supplies at most three prior alerts, so the full history fits top-k.
    if len(history) > 3:
        raise ValueError("Fixture exceeds top-k")
    with (
        patch.object(graph, "fetch_page", return_value=after),
        patch.object(graph, "invoke_structured_with_fallback", call),
        patch.object(graph, "similar_alerts", return_value=history),
        patch.object(graph, "notifier_node", sink),
    ):
        result = await graph.build_graph().ainvoke(
            {
                "url": "https://fixture.invalid",
                "fetch_mode": "http",
                "previous_hash": before.content_hash,
                "previous_markdown": before.clean_markdown,
                "watch_condition": rule,
                "tokens_used": 0,
                "llm_called": False,
                "trace_steps": [],
            }
        )
    if result["decision"] == "FETCH_FAILED":
        raise RuntimeError("Fixture fetch failed")
    return {
        "id": case["id"],
        "expected": case["expected"],
        "radar": result["decision"],
        "baseline": baseline.decision,
        "radar_tokens": result["tokens_used"],
        "baseline_tokens": cost,
        "skip": not result["llm_called"],
    }


def metrics(rows, key):
    positives = sum(r["expected"] == "TRIGGER" for r in rows)
    negatives = len(rows) - positives
    tp = sum(r[key] == r["expected"] == "TRIGGER" for r in rows)
    fp = sum(r[key] == "TRIGGER" and r["expected"] != "TRIGGER" for r in rows)
    tokens = sum(r[key + "_tokens"] for r in rows)
    return [
        tp / max(1, tp + fp),
        tp / max(1, positives),
        2 * tp / max(1, tp + fp + positives),
        (negatives - fp) / max(1, negatives),
        sum(r["skip"] for r in rows) / len(rows) if key == "radar" else 0,
        1 - tokens / max(1, sum(r["baseline_tokens"] for r in rows)),
    ]


async def main(live):
    cases = json.loads(
        Path(__file__).with_name("dataset").joinpath("cases.json").read_text()
    )
    rows = [await evaluate(case, live) for case in cases]
    print(
        "##",
        "Live generation usage"
        if live
        else "Offline simulation — lexical decisions and estimated tokens",
    )
    print("| Metric | RADAR | Full-page baseline |\n|---|---:|---:|")
    for label, a, b in zip(
        [
            "Precision",
            "Recall",
            "F1",
            "False-alert suppression",
            "Diff gate skip",
            "Token reduction",
        ],
        metrics(rows, "radar"),
        metrics(rows, "baseline"),
        strict=True,
    ):
        print(f"| {label} | {a:.1%} | {b:.1%} |")
    print(
        "| Generation tokens |",
        sum(r["radar_tokens"] for r in rows),
        "|",
        sum(r["baseline_tokens"] for r in rows),
        "|",
    )
    print(
        "\nDecision mismatches by case ID:",
        [r["id"] for r in rows if r["expected"] != r["radar"]],
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--live", action="store_true", help="Send fixtures to configured model APIs"
    )
    live = parser.parse_args().live
    if live:
        from core.monitor_ai import Credentials, MonitorAI, current_ai
        from routes.monitors import MonitorPatch
        from smoke import monitor_settings

        cfg = MonitorPatch(**monitor_settings())
        current_ai.set(
            Credentials(
                MonitorAI(cfg.provider, cfg.model_name, cfg.api_key),
                MonitorAI(
                    cfg.fallback_provider, cfg.fallback_model_name, cfg.fallback_api_key
                ),
            )
        )
    asyncio.run(main(live))
