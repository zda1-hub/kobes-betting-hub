-- Public names supplied by the owner for paid slots whose Stripe records
-- have not yet completed Connect Discord. This table never assigns a Discord
-- identity to a Stripe customer or changes the paid spot count.
CREATE TABLE IF NOT EXISTS wall_owner_confirmed_names (
  discord_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
