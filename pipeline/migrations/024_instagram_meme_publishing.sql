-- Each approved source receives at most one publication attempt. An uncertain
-- provider outcome stays held for operator reconciliation, never auto-retried.
ALTER TABLE instagram_meme_reviews ADD COLUMN IF NOT EXISTS scheduled_at_text text;
CREATE TABLE IF NOT EXISTS instagram_meme_publications (
  source_id text PRIMARY KEY REFERENCES instagram_meme_reviews(source_id),
  status text NOT NULL CHECK (status IN ('creating','container_created','publishing','published','held')),
  container_id text, media_id text, error_code text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO pick_operations_schema_migrations(version,applied_at) VALUES ('024_instagram_meme_publishing',now()) ON CONFLICT DO NOTHING;
