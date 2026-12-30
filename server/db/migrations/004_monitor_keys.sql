BEGIN;
-- Only the API's database role may resolve a monitor to its Vault entry.
CREATE TABLE radar_private.monitor_keys (
    monitor_id uuid PRIMARY KEY REFERENCES public.monitors(id) ON DELETE CASCADE,
    provider text NOT NULL CHECK (provider IN ('gemini','groq')),
    model_name text NOT NULL CHECK (length(model_name) BETWEEN 1 AND 120),
    secret_id uuid UNIQUE NOT NULL REFERENCES vault.secrets(id),
    fallback_provider text NOT NULL CHECK (fallback_provider IN ('gemini','groq')),
    fallback_model_name text NOT NULL CHECK (length(fallback_model_name) BETWEEN 1 AND 120),
    fallback_secret_id uuid UNIQUE NOT NULL REFERENCES vault.secrets(id)
);
ALTER TABLE radar_private.monitor_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON radar_private.monitor_keys FROM PUBLIC, anon, authenticated;

CREATE FUNCTION radar_private.delete_monitor_secret() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    DELETE FROM vault.secrets WHERE id IN (OLD.secret_id,OLD.fallback_secret_id);
    RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION radar_private.delete_monitor_secret() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER delete_monitor_secret AFTER DELETE ON radar_private.monitor_keys
FOR EACH ROW EXECUTE FUNCTION radar_private.delete_monitor_secret();
COMMIT;
