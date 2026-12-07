-- Owner-requested read-only workflow runs. Request IDs are idempotency keys.
CREATE TABLE IF NOT EXISTS war_room_requests (
  id TEXT PRIMARY KEY,
  workflow TEXT NOT NULL CHECK(workflow IN ('publisher_review','cmo_review','production_review','distribution_review','community_review')),
  department TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('queued','running','completed','blocked')),
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  lease_token TEXT,
  summary TEXT
);
CREATE INDEX IF NOT EXISTS war_room_requests_status ON war_room_requests(status,created_at);
