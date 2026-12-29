-- Optional deployment setup. Run as postgres in the Supabase SQL Editor.
-- Enable pg_cron, pg_net and pgcrypto first. Add two secrets in Vault:
-- radar_api_url = https://YOUR-API.onrender.com (no path)
-- radar_cron_secret = the Render API's INTERNAL_CRON_SECRET
-- Use only one scheduler. Set SCHEDULER_ENABLED=false on local and hosted APIs.

begin;
create or replace function radar_private.request_tick(force_run boolean default false)
returns bigint language plpgsql security invoker
set search_path = pg_catalog, extensions
as $$
declare
    api_url text;
    secret text;
    stamp bigint;
begin
    -- Skip idle polls. Also allow recovery of abandoned jobs and daily cleanup.
    if not force_run and not exists (
        select 1 from public.monitors
        where (status='active' and next_run_at<=now() and (locked_until is null or locked_until<=now()))
           or (active_run is not null and locked_until<=now())
    ) and to_char(now() at time zone 'UTC','HH24:MI') <> '03:00' then
        return null;
    end if;

    select rtrim(decrypted_secret,'/') into api_url from vault.decrypted_secrets where name='radar_api_url';
    select decrypted_secret into secret from vault.decrypted_secrets where name='radar_cron_secret';
    if api_url is null or api_url !~ '^https://[a-z0-9-]+[.]onrender[.]com$' then
        raise exception 'Check radar_api_url in Vault. Use the Render HTTPS API origin without a path.';
    end if;
    if secret is null or length(secret)<16 then
        raise exception 'Check radar_cron_secret in Vault.';
    end if;

    -- A JSON number serializes as the exact unquoted digits expected by core/auth.py.
    stamp := floor(extract(epoch from clock_timestamp())*1000)::bigint;
    return net.http_post(
        url := api_url || '/internal/tick',
        body := to_jsonb(stamp),
        headers := jsonb_build_object(
            'Content-Type','application/json',
            'X-ChangeRadar-Signature',encode(hmac(stamp::text,secret,'sha256'),'hex')
        ),
        timeout_milliseconds := 300000
    );
end;
$$;
revoke all on function radar_private.request_tick(boolean) from public, anon, authenticated;
select cron.schedule('radar-due-monitors','* * * * *','select radar_private.request_tick();');
commit;

-- Optional manual test (processes real due monitors). Run separately, then
-- use the returned request ID in the second query after the request finishes.
-- select radar_private.request_tick(true);
-- select status_code, error_msg, timed_out, left(content,500) from net._http_response where id=123;
-- Stop the schedule with:
-- select cron.unschedule('radar-due-monitors');
