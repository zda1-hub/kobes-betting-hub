CREATE TABLE IF NOT EXISTS instagram_meme_preparation_runs (
  phoenix_date date PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('running','completed','failed')),
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  result jsonb
);
INSERT INTO pick_operations_schema_migrations(version,applied_at) VALUES ('023_instagram_meme_preparations',now()) ON CONFLICT DO NOTHING;
