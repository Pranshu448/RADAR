"""Interactive live staging check. Run from server/ with the API running locally."""

import json
from getpass import getpass
from urllib.parse import urlsplit

import httpx
from dotenv import dotenv_values


def sign_in(api):
    env = dotenv_values(".env")
    required = (
        "SUPABASE_URL",
        "DATABASE_URL",
        "SUPABASE_JWKS_URL",
        "SUPABASE_PUBLISHABLE_KEY",
    )
    missing = [name for name in required if not env.get(name)]
    if missing:
        raise SystemExit("Missing settings: " + ", ".join(missing))
    project = env["SUPABASE_URL"].rstrip("/")
    parsed = urlsplit(project)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or not parsed.hostname.endswith(".supabase.co")
        or parsed.path
        or parsed.query
        or parsed.fragment
        or parsed.username
    ):
        raise SystemExit(
            "Use your standard https://PROJECT_REF.supabase.co project URL."
        )
    print("Database ready. Signing in at", project)
    auth = httpx.post(
        project + "/auth/v1/token?grant_type=password",
        headers={"apikey": env["SUPABASE_PUBLISHABLE_KEY"]},
        json={
            "email": input("Test user email: ").strip(),
            "password": getpass("Supabase Auth user password (typing is hidden): "),
        },
        timeout=20,
        trust_env=False,
    )
    if auth.is_error:
        try:
            error = auth.json()
        except ValueError:
            error = {}
        messages = {
            "invalid_credentials": "Check the email and password under Authentication > Users in this project.",
            "email_not_confirmed": "Confirm the test user's email before signing in.",
            "email_provider_disabled": "Enable email sign-in in Supabase Authentication.",
            "over_request_rate_limit": "Too many requests. Wait before retrying.",
        }
        if isinstance(error, dict):
            code = error.get("error_code") or error.get("code")
            if isinstance(code, str) and code in messages:
                raise SystemExit(f"HTTP {auth.status_code} ({code}). {messages[code]}")
        auth.raise_for_status()
    api.headers["Authorization"] = (
        "Bearer " + auth.raise_for_status().json()["access_token"]
    )
    api.get("/v1/monitors").raise_for_status()
    print("Supabase login and API authorization passed.")


def monitor_settings():
    data = {}
    for prefix, label in (("", "Primary"), ("fallback_", "Fallback")):
        data[prefix + "provider"] = (
            input(f"{label} provider (gemini or groq): ").strip().lower()
        )
        data[prefix + "model_name"] = input(f"{label} model ID: ").strip()
        data[prefix + "api_key"] = getpass(f"{label} API key (hidden): ").strip()
    return data


def main():
    with httpx.Client(
        base_url="http://127.0.0.1:8000", trust_env=False, timeout=180
    ) as api:
        api.get("/ready").raise_for_status()
        sign_in(api)
        if (
            input(
                "Create a temporary example.com monitor and use real model quota? [y/N] "
            )
            .strip()
            .lower()
            != "y"
        ):
            return
        monitor = (
            api.post(
                "/v1/monitors",
                json={
                    **monitor_settings(),
                    "name": "RADAR smoke test",
                    "url": "https://example.com/",
                    "watch_condition": "Notify me when the example domain purpose changes.",
                    "status": "paused",
                },
            )
            .raise_for_status()
            .json()
        )
        path = "/v1/monitors/" + monitor["id"]
        print("Temporary monitor", monitor["id"])
        try:
            for i in range(2):
                run = api.post(path + "/run").raise_for_status().json()["run_id"]
                with api.stream("GET", path + "/runs/" + run + "/stream") as stream:
                    stream.raise_for_status()
                    final = None
                    for line in stream.iter_lines():
                        if line.startswith("data: "):
                            event = json.loads(line[6:])
                            if event["type"] == "decision_ready":
                                final = event
                if (
                    not final
                    or final["status"] != "completed"
                    or final["decision"] != "NO_CHANGE"
                    or final["tokens_used"] != 0
                ):
                    raise SystemExit("Unexpected check outcome. Inspect run " + run)
                print("Baseline" if not i else "Unchanged check", "passed")
            response = api.post(
                path + "/ask", json={"question": "What is this domain intended for?"}
            )
            if (
                response.status_code == 503
                and "Snapshot index unavailable" in response.text
            ):
                import time

                time.sleep(30)
                response = api.post(
                    path + "/ask",
                    json={"question": "What is this domain intended for?"},
                )
            if response.is_error and response.headers.get(
                "content-type", ""
            ).startswith("application/json"):
                raise SystemExit(
                    f"Q&A HTTP {response.status_code}: {response.json().get('detail', 'Unknown error')}"
                )
            answer = response.raise_for_status().json()
            if not answer["sources"]:
                raise SystemExit("No citations returned. Check the snapshot and model.")
            print("Grounded Q&A:", answer["answer"], "Sources:", len(answer["sources"]))
        finally:
            if api.delete(path).status_code != 204:
                print(
                    "Temporary monitor still exists. Remove it after the active check finishes."
                )


if __name__ == "__main__":
    try:
        main()
    except httpx.HTTPStatusError as exc:
        raise SystemExit(
            f"HTTP {exc.response.status_code} at {exc.request.url.path}"
        ) from None
    except httpx.RequestError as exc:
        raise SystemExit("Connection failed at " + exc.request.url.path) from None
