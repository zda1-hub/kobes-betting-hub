-- One bounded internal operations briefing per Phoenix day. No member or post content.
CREATE TABLE IF NOT EXISTS war_room_briefings (
  day TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK(status IN ('running', 'completed', 'blocked')),
  attempt TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  summary TEXT
);
