-- Disposable PostgreSQL only. Minimal stand-in for Supabase Vault.
CREATE SCHEMA vault;
CREATE TABLE vault.secrets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), secret text NOT NULL);
CREATE VIEW vault.decrypted_secrets AS SELECT id,secret AS decrypted_secret FROM vault.secrets;
CREATE FUNCTION vault.create_secret(text) RETURNS uuid LANGUAGE sql AS $$
 INSERT INTO vault.secrets(secret) VALUES($1) RETURNING id
$$;
CREATE FUNCTION vault.update_secret(uuid,text) RETURNS void LANGUAGE sql AS $$
 UPDATE vault.secrets SET secret=$2 WHERE id=$1
$$;
