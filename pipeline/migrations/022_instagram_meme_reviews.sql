CREATE TABLE IF NOT EXISTS instagram_meme_reviews (
  source_id text PRIMARY KEY,
  source_permalink text NOT NULL,
  digest text NOT NULL,
  caption text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  discord_channel_id text,
  discord_message_id text UNIQUE,
  status text NOT NULL CHECK (status IN ('preparing', 'pending', 'approved', 'rejected', 'failed')),
  submitted_by text NOT NULL,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO pick_operations_schema_migrations (version, applied_at)
VALUES ('022_instagram_meme_reviews', now()) ON CONFLICT (version) DO NOTHING;
