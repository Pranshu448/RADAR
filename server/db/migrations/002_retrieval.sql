BEGIN;
ALTER TABLE snapshots ADD COLUMN substantive boolean NOT NULL DEFAULT true;
ALTER TABLE snapshots ADD COLUMN indexed_model text;
ALTER TABLE snapshots ADD COLUMN indexing_until timestamptz;
CREATE INDEX snapshot_content ON snapshots(monitor_id,created_at DESC,id DESC) WHERE substantive;

CREATE TABLE radar_private.page_chunks (
 snapshot_id uuid REFERENCES snapshots ON DELETE CASCADE,
 ordinal integer NOT NULL,
 content text NOT NULL,
 embedding vector(768) NOT NULL,
 PRIMARY KEY(snapshot_id,ordinal)
);
REVOKE ALL ON radar_private.page_chunks FROM PUBLIC,anon,authenticated;
ALTER TABLE radar_private.page_chunks ENABLE ROW LEVEL SECURITY;
CREATE INDEX expired_runs ON monitors(locked_until) WHERE active_run IS NOT NULL;
CREATE TABLE radar_private.request_limits (
 user_id uuid REFERENCES auth.users ON DELETE CASCADE,
 operation text NOT NULL,
 window_at timestamptz NOT NULL,
 requests integer NOT NULL,
 PRIMARY KEY(user_id,operation)
);
REVOKE ALL ON radar_private.request_limits FROM PUBLIC,anon,authenticated;
COMMIT;
