-- One explicit top-up per scan day; never replace or reset the original run.
CREATE TABLE IF NOT EXISTS instagram_meme_topup_runs (
  phoenix_date date PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('running','completed','failed')),
  started_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, result jsonb
);
-- All paths use this table, so even simultaneous manual submissions cannot
-- reserve a second live approval for the same scheduled time.
CREATE UNIQUE INDEX IF NOT EXISTS instagram_meme_active_slot_unique
  ON instagram_meme_reviews(scheduled_at) WHERE status IN ('preparing','pending','approved');
INSERT INTO pick_operations_schema_migrations(version,applied_at) VALUES ('025_instagram_meme_review_topups',now()) ON CONFLICT DO NOTHING;
