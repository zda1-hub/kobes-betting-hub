-- Expand the owner-request workflow allowlist while retaining every request and lease.
CREATE TABLE war_room_requests_next (
  id TEXT PRIMARY KEY,
  workflow TEXT NOT NULL CHECK(workflow IN ('publisher_review','cmo_review','production_review','distribution_review','community_review','technology_review','sports_review','integrity_review','experience_review','executive_review','leads_review','competitor_review','business_review','acquisition_review')),
  department TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('queued','running','completed','blocked')),
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  lease_token TEXT,
  summary TEXT
);
INSERT INTO war_room_requests_next SELECT id,workflow,department,status,created_at,started_at,finished_at,lease_token,summary FROM war_room_requests;
DROP TABLE war_room_requests;
ALTER TABLE war_room_requests_next RENAME TO war_room_requests;
CREATE INDEX war_room_requests_status ON war_room_requests(status,created_at);
