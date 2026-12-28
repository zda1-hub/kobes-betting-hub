CREATE TABLE IF NOT EXISTS board_pass (
  id TEXT PRIMARY KEY, channel TEXT NOT NULL, contact TEXT UNIQUE NOT NULL,
  created INTEGER NOT NULL, due INTEGER NOT NULL, stage INTEGER NOT NULL,
  consent_version TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS board_pass_due ON board_pass(due) WHERE stage<3;
