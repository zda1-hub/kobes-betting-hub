-- Fixed, internal read-only jobs. No free-form commands or publishing authority.
CREATE TABLE IF NOT EXISTS war_room_jobs (
  id TEXT PRIMARY KEY,
  workflow TEXT NOT NULL CHECK(workflow IN ('publisher_review', 'cmo_review')),
  department TEXT NOT NULL,
  operating_day TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('queued','running','completed','blocked')),
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  lease_token TEXT,
  summary TEXT,
  UNIQUE(workflow, operating_day)
);
CREATE INDEX IF NOT EXISTS war_room_jobs_status ON war_room_jobs(status, created_at);
