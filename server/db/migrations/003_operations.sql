BEGIN;
CREATE TABLE radar_private.cron_requests (
    signature text PRIMARY KEY,
    received_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON radar_private.cron_requests FROM PUBLIC,anon,authenticated;
CREATE INDEX snapshot_age ON snapshots(created_at);

-- When a monitor or user disappears, also remove private LangGraph state.
CREATE FUNCTION radar_private.purge_run() RETURNS trigger LANGUAGE plpgsql
SET search_path=radar_private,pg_catalog AS $$
BEGIN
    IF to_regclass('radar_private.checkpoints') IS NOT NULL THEN
        DELETE FROM checkpoint_writes WHERE thread_id=OLD.id::text;
        DELETE FROM checkpoint_blobs WHERE thread_id=OLD.id::text;
        DELETE FROM checkpoints WHERE thread_id=OLD.id::text;
    END IF;
    RETURN OLD;
END $$;
CREATE TRIGGER purge_run AFTER DELETE ON check_runs
    FOR EACH ROW EXECUTE FUNCTION radar_private.purge_run();
COMMIT;
