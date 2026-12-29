# RADAR workspace

The existing Spline page stays at `/`. Login and Get started open `/dashboard`. The workspace also accepts `/login` and `/brief`. A Supabase session unlocks the monitor dashboard.

## Local development

1. Start FastAPI from server/ with `.venv/release/bin/uvicorn main:app --port 8000`.
2. In client/, install packages with `npm ci`. Set the two public Supabase fields from .env.example in .env.local. Never copy server/.env into the client or expose a database URL, signing secret, service role, or AI key.
3. Run `npm run dev` and open http://localhost:4173/. The Vite proxy forwards /v1/monitors requests to FastAPI on 127.0.0.1:8000. Use the Supabase Auth email and password used by smoke.py.
4. Create a monitor, then choose Run check to capture its first snapshot. Creation does not issue a manual check. Active monitors can also be claimed by the signed backend scheduler. Pause a monitor to suspend scheduled runs. Asking questions or checking changed content can use provider quota.

## Deployment

Build with `npm run build`. Serve dist/ with an SPA fallback to index.html. Route /v1/monitors and its subpaths to FastAPI before the fallback, with buffering disabled for event streams. Alternatively set VITE_API_BASE_URL to the backend origin before building and configure FRONTEND_ORIGIN on the backend. Allow the deployed /dashboard URL in Supabase Auth for confirmations and OAuth. The Google button redirects directly through Supabase Auth. Enable Google in Supabase Auth with a Web OAuth client, using the Supabase callback URL in Google Cloud. Keep the Google client secret in Supabase. Enable Confirm Email and configure custom SMTP to send signup confirmations to public users. Existing notification destinations are hidden by the API. Selecting replacement in the editor replaces the complete channel configuration.
