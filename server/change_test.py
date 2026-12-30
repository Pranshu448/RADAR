"""Five controlled careers snapshots through a private instance of the real API."""

import json
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from smoke import monitor_settings, sign_in

URL = "https://example.com/careers"
RULE = "Alert me only when a new Software Engineering (SWE) internship opens in India. Alert once per requisition ID, including when the same job is reposted or reworded."
SCENARIOS = [
    ("No internships", {"NO_CHANGE"}, 0),
    ("Layout only", {"NO_CHANGE", "SUPPRESS_NOISE"}, 0),
    ("Marketing internship", {"SUPPRESS_IRRELEVANT"}, 0),
    ("SWE internship in Bengaluru", {"TRIGGER"}, 1),
    ("Same SWE job reposted", {"SUPPRESS_DUPLICATE"}, 1),
]


def careers_html(step):
    style = "grid" if step > 1 else "block"
    openings = (
        ["No internships currently available."]
        if step < 3
        else [
            "Marketing Intern | Pune, India | MKT-104. Applications are open for our summer marketing program."
        ]
    )
    if step >= 4:
        openings.append(
            "Software Engineering Intern (SWE) | Bengaluru, India | ENG-204. Applications are now open for the summer engineering internship."
        )
    if step == 5:
        openings.append(
            "Featured opportunity: Apply today for our Bengaluru, India Software Engineering Internship. Requisition ENG-204 is accepting applications."
        )
    return f"""<html><head><title>Northwind Careers</title><style>main {{display:{style}}}</style></head>
    <body><nav>{"Our teams" if step == 1 else "Explore careers"}</nav>
    <main class="{style}"><h1>Northwind Careers</h1>
    <p>Explore open roles across our India offices. Include the requisition number when applying for a position.</p>
    <h2>Student opportunities</h2>{"".join(f"<p>{job}</p>" for job in openings)}</main></body></html>"""


def run_scenarios(api):
    monitor = (
        api.post(
            "/v1/monitors",
            json={
                **monitor_settings(),
                "url": URL,
                "name": "RADAR controlled careers test",
                "watch_condition": RULE,
                "status": "paused",
                "notify_channels": {},
            },
        )
        .raise_for_status()
        .json()
    )
    path = "/v1/monitors/" + monitor["id"]
    print("Temporary paused monitor:", monitor["id"], flush=True)
    total = 0
    failures = []
    trigger_id = None
    try:
        for step, (name, expected, count) in enumerate(SCENARIOS, 1):
            print(f"\n{step}/5  {name}", flush=True)
            response = httpx.Response(
                200,
                headers={"content-type": "text/html"},
                text=careers_html(step),
                request=httpx.Request("GET", URL),
            )
            # Only the target page response is synthetic. No test route is exposed.
            with patch(
                "fetcher.tiered_fetcher._safe_get", return_value=response
            ) as fetch:
                run = api.post(path + "/run").raise_for_status().json()["run_id"]
                stream = api.get(f"{path}/runs/{run}/stream").raise_for_status()
                fetch.assert_awaited_once()
            events = [
                json.loads(line[6:])
                for line in stream.iter_lines()
                if line.startswith("data: ")
            ]
            if not events or events[-1]["type"] != "decision_ready":
                raise RuntimeError("Stream ended without a decision")
            result = events[-1]
            traces = [trace for event in events for trace in event.get("trace", [])]
            checked = max((t.get("past_alerts_checked", 0) for t in traces), default=0)
            notified = sum(t["step"] == "notifier_node" for t in traces)
            alerts = api.get(path + "/alerts").raise_for_status().json()["items"]
            if step == 4:
                trigger_id = run
            total += result["tokens_used"]
            ok = (
                result["status"] == "completed"
                and result["decision"] in expected
                and len(alerts) == count
                and notified == int(step == 4)
                and all(a["run_id"] == trigger_id for a in alerts)
                and (step != 5 or checked == 1)
                and (result["decision"] != "NO_CHANGE" or result["tokens_used"] == 0)
            )
            print(
                f"  {'PASS' if ok else 'FAIL'}  {result['decision']} | {result['tokens_used']} tokens | {checked} past alerts checked | {len(alerts)} stored"
            )
            print(" ", result["reason"])
            if not ok:
                failures.append(step)
                print(
                    "  Expected",
                    " or ".join(sorted(expected)),
                    "and",
                    count,
                    "stored alerts",
                )
        print(
            f"\n{5 - len(failures)}/5 passed | Stored alerts: {len(alerts)} | {total} generation tokens"
        )
        if failures:
            raise SystemExit(f"Failed steps: {failures}")
        return alerts[0]["summary"]
    finally:
        if api.delete(path).status_code == 204:
            print("Temporary monitor and history removed.")
        else:
            print("Cleanup incomplete. Check monitor", monitor["id"])


def main():
    from main import app

    with TestClient(app) as api:
        api.get("/ready").raise_for_status()
        sign_in(api)
        if (
            input(
                "Run five checks with live provider quota? No email or webhooks. [y/N] "
            )
            .strip()
            .lower()
            == "y"
        ):
            print("Single alert:", run_scenarios(api))


if __name__ == "__main__":
    try:
        main()
    except httpx.HTTPStatusError as exc:
        raise SystemExit(
            f"HTTP {exc.response.status_code} at {exc.request.url.path}"
        ) from None
    except httpx.RequestError as exc:
        raise SystemExit(f"Connection failed at {exc.request.url.path}") from None
