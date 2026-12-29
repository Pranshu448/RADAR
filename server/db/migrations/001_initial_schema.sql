-- Enable extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "vector";

-- 1. Monitors
CREATE TABLE IF NOT EXISTS monitors (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    watch_condition TEXT NOT NULL,
    fetch_mode TEXT NOT NULL DEFAULT 'http' CHECK (fetch_mode IN ('http', 'js_render')),
    interval_mins INTEGER NOT NULL DEFAULT 60 CHECK (interval_mins >= 15),
    notify_channels JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_hash TEXT,
    next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Snapshots
CREATE TABLE IF NOT EXISTS snapshots (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    monitor_id UUID NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
    content_hash TEXT NOT NULL,
    clean_markdown TEXT NOT NULL,
    http_status INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Check Runs
CREATE TABLE IF NOT EXISTS check_runs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    monitor_id UUID NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    trigger_type TEXT NOT NULL CHECK (trigger_type IN ('cron', 'manual')),
    status TEXT NOT NULL,
    diff_text TEXT,
    llm_called BOOLEAN NOT NULL DEFAULT FALSE,
    tokens_used INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    decision TEXT,
    decision_reason TEXT,
    trace_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Alerts (with 768-dim pgvector embedding for semantic deduplication)
CREATE TABLE IF NOT EXISTS alerts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    monitor_id UUID NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
    run_id UUID NOT NULL REFERENCES check_runs(id) ON DELETE CASCADE,
    summary TEXT NOT NULL,
    matched_excerpt TEXT,
    confidence FLOAT NOT NULL DEFAULT 0.0,
    embedding vector(768),
    delivery_results JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Composite & Vector Indexes
CREATE INDEX IF NOT EXISTS idx_monitors_due
    ON monitors (next_run_at) WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_runs_monitor_cursor
    ON check_runs (monitor_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_snapshots_monitor_latest
    ON snapshots (monitor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_alerts_embedding
    ON alerts USING hnsw (embedding vector_cosine_ops);

-- Row-Level Security (RLS)
ALTER TABLE monitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE check_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE alerts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own monitors" ON monitors
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "Users read own snapshots" ON snapshots
    FOR SELECT USING (
        monitor_id IN (SELECT id FROM monitors WHERE user_id = auth.uid())
    );

CREATE POLICY "Users read own check_runs" ON check_runs
    FOR SELECT USING (user_id = auth.uid());

CREATE POLICY "Users read own alerts" ON alerts
    FOR SELECT USING (
        monitor_id IN (SELECT id FROM monitors WHERE user_id = auth.uid())
    );

-- Semantic deduplication helper (top-3 past alerts for a monitor)
CREATE OR REPLACE FUNCTION match_past_alerts(
    p_monitor_id UUID,
    p_query_embedding vector(768),
    p_match_count INT DEFAULT 3
)
RETURNS TABLE (
    id UUID,
    summary TEXT,
    matched_excerpt TEXT,
    created_at TIMESTAMPTZ,
    similarity FLOAT
)
LANGUAGE sql STABLE
AS $$
    SELECT
        a.id,
        a.summary,
        a.matched_excerpt,
        a.created_at,
        1 - (a.embedding <=> p_query_embedding) AS similarity
    FROM alerts a
    WHERE a.monitor_id = p_monitor_id
      AND a.embedding IS NOT NULL
    ORDER BY a.embedding <=> p_query_embedding
    LIMIT p_match_count;
$$;

-- Keep checkpoint contents outside the Supabase REST API.
CREATE SCHEMA IF NOT EXISTS radar_private;
REVOKE ALL ON SCHEMA radar_private FROM PUBLIC, anon, authenticated;
ALTER TABLE monitors ADD COLUMN IF NOT EXISTS active_run UUID;
ALTER TABLE monitors ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_alert_run ON alerts(run_id);
CREATE INDEX IF NOT EXISTS idx_alert_cursor ON alerts(monitor_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_monitor_owner ON monitors(user_id);
-- Writes go through FastAPI validation and lease management.
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON monitors,snapshots,check_runs,alerts FROM anon,authenticated;
