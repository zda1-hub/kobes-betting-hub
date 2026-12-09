CREATE TABLE IF NOT EXISTS instagram_meme_discovery_runs (
  phoenix_date date PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('running', 'complete', 'partial', 'failed')),
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  attempted_accounts integer NOT NULL DEFAULT 0,
  eligible_candidates integer NOT NULL DEFAULT 0,
  report jsonb,
  error_code text
);

INSERT INTO pick_operations_schema_migrations (version, applied_at)
VALUES ('021_instagram_meme_discovery', now()) ON CONFLICT (version) DO NOTHING;
