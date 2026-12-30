# ChangeRadar backend

Run commands from server/ with Python 3.12. The legacy Node backend has been removed. Its JWTs and MongoDB records do not transfer to Supabase.

## Setup

1. Apply [001](db/migrations/001_initial_schema.sql), [002](db/migrations/002_retrieval.sql), [003](db/migrations/003_operations.sql), then [004](db/migrations/004_monitor_keys.sql) once in order. Existing installations should apply only missing migrations. Enable asymmetric JWT signing. Use a direct PostgreSQL connection or session pooler with a trusted backend role that can access all monitor rows and create tables in radar_private. Keep that schema outside exposed REST schemas.
2. Create the environment and edit the local configuration before starting.

```sh
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp -n .env.example .env
```

Set the database URI, Supabase URLs and random cron secret. Clear unused optional credentials. Configure a verified sender for Resend. Keep embedding dimensionality at 768. Changing embedding models requires re-embedding existing alerts.

```sh
.venv/bin/uvicorn main:app --port 8000
```

Startup initializes LangGraph checkpoint tables. Check /health for liveness, /ready for database readiness and /docs for the API. Send a Supabase access token in Authorization as Bearer on all monitor requests.

## Monitoring

POST /v1/monitors accepts a body like

```json
{
  "name": "Engineering internships",
  "provider": "groq",
  "model_name": "<primary-model-id>",
  "api_key": "<primary-key>",
  "fallback_provider": "gemini",
  "fallback_model_name": "<fallback-model-id>",
  "fallback_api_key": "<fallback-key>",
  "url": "https://example.org/jobs",
  "watch_condition": "Alert when a new software engineering internship opens in India",
  "interval_mins": 60,
  "fetch_mode": "http",
  "notify_channels": {"email": "me@example.org"}
}
```

Each monitor requires two user-supplied key and model pairs. Each pair may use Gemini or Groq. A failed generation switches the rest of the check or question to the fallback. Each new run starts with the primary. Use Gemini IDs without the models/ prefix. Groq models must support tool calling. Providers validate credentials and model access on first use. A baseline alone does not verify the key. Generation never falls back to server keys. The live benchmark prompts for both pairs.

Apply 004 to a Vault-enabled Supabase database before starting the new API, then deploy the dashboard. Existing monitors without credentials need editing before they can run. Keep Vault and radar_private inaccessible to browser roles. The API stores keys in Vault and can decrypt them to make requests. Use HTTPS and keep request bodies and database bind parameters out of logs. Monitor responses expose only provider and model. PATCH /v1/monitors/{id} accepts either key or model independently. Omit a key to keep it. Changing provider requires both fields. DELETE removes both Vault secrets and monitor history. This does not revoke the key at the provider.

Gemini uses the active user key for fixed-format 768-dimensional embeddings with local text retrieval if unavailable. Groq uses local token cosine ranking for up to 128 passages and the most recent 100 alerts, then the chosen model for verification and answers. Switching providers can send historical alert excerpts and page content to the new provider.

Optional channels include discord_webhook (URL) and webhook (object with url and secret of at least 16 characters). Use HTTPS for delivery. The webhook signature is the lowercase hex HMAC-SHA256 of the raw JSON bytes under X-ChangeRadar-Signature. Channel reads show configured flags. PATCH replaces the entire channel object when supplied. js_render sends the page URL to Jina Reader. Changed text goes to configured model providers. The verifier sees the first 12,000 characters of a diff.

The first successful check captures a baseline. POST /v1/monitors/{id}/run returns a run_id. Read /v1/monitors/{id}/runs/{run_id}/stream with authenticated fetch for live events or full replay. GET /v1/monitors/{id}/runs/stream starts a new manual check on each connection. Use the run-specific URL when reconnecting. List /runs or /alerts under the monitor with limit and cursor. Inspect delivery_results for individual channel outcomes. Each tick prunes completed checkpoints older than 24 hours and snapshots older than 30 days with newer substantive replacements, in bounded batches. Audit rows and alerts remain until monitor deletion.

## Grounded Q&A

POST /v1/monitors/{id}/ask with an authenticated JSON request.

```json
{"question":"Which engineering roles are open in India?"}
```

A successful response includes answer, snapshot_id, captured_at, url, tokens_used and sources with cited ordinals and passage text. No evidence returns an explicit abstention. Q&A uses the full snapshot directly for pages of at most 1,800 characters. For larger pages it indexes the baseline and substantive changes, including duplicate and irrelevant changes, using overlapping passages and 768-dimensional vectors. Indexing sends snapshot text to Gemini. Model calls, including the verifier, send content to the configured providers. Unchanged pages skip both generation and indexing. Embedding usage is separate from generation token counts.

A check may finish before indexing completes. A 409 means no snapshot exists. A 503 indicates an unavailable index. The next question retries an unfinished index, with a 128-passage maximum per page. A 502 indicates a provider failure or invalid answer. Source identifiers are validated, but citation relevance still needs human review.

## Email alerts

Set RESEND_API_KEY and RESEND_FROM_EMAIL in server/.env. Use a sender authorized by Resend. From server/ run `python -m notifier.smoke` and confirm your own test inbox. This uses the production mail function without creating a monitor or calling AI. Check Resend logs and your inbox for delivery. Provider acceptance alone does not confirm inbox delivery.

In a monitor's notification settings, set the email recipient and save. Only TRIGGER sends an email. Baselines, unchanged pages, failures and suppressed changes send none. Inspect delivery_results.email in alert history. RADAR retries transport failures, HTTP 408, 429 and 5xx up to three total attempts with the same alert-specific idempotency key. A Retry-After beyond five seconds or outside the supported integer format ends retries. Retries run in memory and do not survive process termination. Discord and custom webhooks are attempted once.

## Scheduling

Choose one scheduler. Both run the same database claims and graph. Each monitor's interval determines when it is due. Polling only looks for due work. A baseline or unchanged hash skips generation. Large new snapshots can still require embedding calls.

### Always-on server

Set SCHEDULER_ENABLED=true and SCHEDULER_INTERVAL_SECONDS=60 in server/.env and restart the API. Look for `RADAR scheduler started` in the logs. The first poll runs on startup. Later polls wait until the previous poll finishes. Set the interval between 15 and 3600 seconds. The minimum per-monitor interval is 15 minutes. Check the monitor's run history for trigger_type=cron after its next due time. Paused monitors stay out of scheduled runs. Local scheduling stops when the API stops or the laptop sleeps.

### External scheduler

Leave SCHEDULER_ENABLED=false. For GitHub Actions, copy [the workflow template](ops/radar-tick.yml) to .github/workflows/radar-tick.yml in the repository root. Configure repository secrets RADAR_API_URL (deployed HTTPS API base URL without /v1) and INTERNAL_CRON_SECRET (same value as the API). Commit to the default branch. Use Run workflow for an immediate test. The template requests a tick every five minutes and reports failed checks. The host must be reachable and support long requests. This template is inactive inside server/ops/.

Call POST /internal/tick over HTTPS from an external scheduler. Send exactly the current 13-digit Unix timestamp in milliseconds, with no newline. The server enforces five-minute clock skew and rejects replayed signatures. Export INTERNAL_CRON_SECRET in the scheduler environment.

```sh
stamp=$(python3 -c 'import time; print(time.time_ns()//1000000)')
signature=$(python3 -c 'import os,hmac,sys; print(hmac.digest(os.environ["INTERNAL_CRON_SECRET"].encode(),sys.argv[1].encode(),"sha256").hex())' "$stamp")
curl --fail -X POST --data-binary "$stamp" -H "X-ChangeRadar-Signature: $signature" http://localhost:8000/internal/tick
```

Each invocation processes up to 25 due monitors with five concurrent workers per process. The request waits for results. An interrupted worker's five-minute lease is recovered on the next tick. An expired run is marked failed and the active monitor becomes due again. Monitor delivery_results for channel failures.

## Deployment

Build from server/ with `docker build -t radar-api .` and run with `docker run --env-file .env -p 8000:8000 radar-api`. Use Python 3.12 and the pinned requirements.txt for reproducible installs. requirements.in lists the direct dependencies. Use one process per container and size the database for ten connections per process. Enforce TLS, request body limits, access logs without credentials, rate limits and public-only egress at the hosting boundary. Disable proxy buffering for SSE. The API enforces 15 requests per user per minute separately on creation, manual runs and Q&A. The webhook secret is stored in monitor configuration. Restrict database access and secure backups. Test signed ticks, provider quotas, real authentication, mail delivery and webhook receiving against a staging project before launch.

## Tests and evaluation

Run `python -m unittest discover -s tests -v` in the environment. For integration coverage create a disposable PostgreSQL cluster with pgvector available. Run tests/bootstrap.sql and tests/test_vault.sql once on the disposable database only, followed by all four migrations, then set DATABASE_URL and RADAR_TEST_DB to the same isolated test DSN. Supply dummy Supabase URLs, and a random internal secret. Never use a production database. External calls are mocked. The tests use real PostgreSQL locks, pgvector, LangGraph and FastAPI.

Run `python -m evals.run_eval` for 40 offline cases. The harness uses production HTML extraction, normalization, diffing, graph nodes and conditional routing. The offline model uses lexical rules and approximates tokens by character counts. It never reads expected labels when making decisions. Run `python -m evals.run_eval --live` to send the synthetic cases to configured providers and use actual generation usage. Both modes supply up to three prior alerts directly and replace notification delivery with a dry run. Retrieval and persistence are tested separately. The baseline compares both complete normalized pages without gating, classification or history. False-alert suppression is TN / (TN + FP). Negative token reduction means the agent used more tokens. The small synthetic corpus is a regression aid, not a production cost forecast.

## Five-step live careers test

From server/, run `.venv/release/bin/python change_test.py` (or `python change_test.py` in the activated release environment). No Uvicorn process is required. Enter the same Supabase Auth credentials as smoke.py, then confirm with y. This consumes model quota and five manual runs. The script runs FastAPI in its own process against the configured database with a temporary paused monitor. Only the monitored HTTP response is substituted. The HTML parser, hashes, diff, live models, pgvector history lookup, notifier, database writes and SSE event checks all run normally.

1. No openings establishes a zero-token baseline.
2. A navigation and layout update should leave the normalized page unchanged.
3. Marketing in Pune should be irrelevant.
4. Software engineering in Bengaluru should trigger a single stored alert.
5. A new featured posting of ENG-204 should produce a different diff and be suppressed as a duplicate after checking the previous alert.

The script checks the trigger run ID, notifier calls, past alert count and stored alert total. No email or webhook is sent. Results print in the terminal before the temporary records are deleted. If interrupted during a run, check for the printed temporary monitor ID and delete only that monitor once the run finishes. On HTTP 429 allow a minute for the manual run window to reset. Live provider responses vary and a failed step exits with a nonzero status.
