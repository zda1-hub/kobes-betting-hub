PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=3500;
CREATE TABLE IF NOT EXISTS channels (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, vip INTEGER NOT NULL,
 alerts INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS synced_messages (
 id TEXT PRIMARY KEY, channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
 created_at INTEGER NOT NULL, body TEXT NOT NULL, relayed_by TEXT
);
CREATE INDEX IF NOT EXISTS channel_time ON synced_messages(channel_id, created_at DESC);
CREATE TABLE IF NOT EXISTS push_subscriptions (
 endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL, subscription TEXT NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS oauth_states (
 state_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS support_threads (
 id TEXT PRIMARY KEY, member TEXT NOT NULL, name TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('waiting','human','ai','closed')),
 created INTEGER NOT NULL, deadline INTEGER NOT NULL, claimed INTEGER,
 answered INTEGER, updated INTEGER NOT NULL, push_state TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS support_due ON support_threads(state,deadline);
CREATE INDEX IF NOT EXISTS support_inbox ON support_threads(member,updated DESC);
CREATE TABLE IF NOT EXISTS support_messages (
 id INTEGER PRIMARY KEY, thread TEXT NOT NULL REFERENCES support_threads(id) ON DELETE CASCADE,
 author TEXT NOT NULL CHECK(author IN ('member','human','ai')),
 body TEXT NOT NULL, sent INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS support_history ON support_messages(thread,id);
CREATE TABLE IF NOT EXISTS owner_commands (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, prompt TEXT NOT NULL, answer TEXT NOT NULL,
 action TEXT, state TEXT NOT NULL, created INTEGER NOT NULL, decided INTEGER, receipt TEXT
);
CREATE TABLE IF NOT EXISTS help_settings (name TEXT PRIMARY KEY,value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS highlights(
 id TEXT PRIMARY KEY, published INTEGER NOT NULL, expires INTEGER NOT NULL,
 details TEXT NOT NULL, png BLOB NOT NULL, enabled INTEGER DEFAULT 1,
 override INTEGER DEFAULT 0, regenerate INTEGER DEFAULT 0,
 CHECK(expires=published+129600000)
);
CREATE INDEX IF NOT EXISTS highlight_expiry ON highlights(enabled,expires);
CREATE TABLE IF NOT EXISTS scoreboard(id INTEGER PRIMARY KEY, stats TEXT NOT NULL, available TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS deliveries(
 card TEXT REFERENCES highlights(id), channel TEXT, message TEXT,
 status TEXT DEFAULT 'queued', attempts INTEGER DEFAULT 0, retry INTEGER DEFAULT 0,
 pinned INTEGER DEFAULT 0, last_sent INTEGER, error TEXT,
 PRIMARY KEY(card,channel)
);
CREATE TABLE IF NOT EXISTS highlight_events(
 at INTEGER, actor TEXT, card TEXT, event TEXT
);
