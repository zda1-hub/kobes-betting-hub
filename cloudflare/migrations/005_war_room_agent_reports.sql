-- KBH-only status receipts from external agents. No transcripts or other ventures.
CREATE TABLE IF NOT EXISTS war_room_agent_reports (
  event_id TEXT PRIMARY KEY,
  agent TEXT NOT NULL CHECK (agent IN ('cmo', 'coo')),
  status TEXT NOT NULL CHECK (status IN ('working', 'scheduled', 'completed', 'blocked')),
  area TEXT NOT NULL,
  summary TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  received_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS war_room_agent_reports_recent
  ON war_room_agent_reports(agent, occurred_at DESC);
