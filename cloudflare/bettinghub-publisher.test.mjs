import { DISCORD_INVITE_URL } from '../config/discord-invite.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { approvedSlot } = require('../bot/lib/marketing-calendar.js');

const source = await fs.readFile(new URL('./bettinghub-publisher.js', import.meta.url), 'utf8');
const workerModule = await import('./bettinghub-publisher.js');
const worker = workerModule.default;
const workerTest = workerModule.__test;

function auditDb() {
  const prepared = [];
  const records = [];
  return {
    prepared,
    records,
    prepare(sql) {
      const statement = {
        sql,
        bindings: [],
        bind(...bindings) {
          this.bindings = bindings;
          return this;
        },
        async run() {
          if (/INSERT INTO x_api_call_audit/.test(sql)) records.push([...this.bindings]);
          return { meta: { changes: 1 } };
        },
      };
      prepared.push(statement);
      return statement;
    },
    async batch() {
      return [];
    },
  };
}

function memoryKv() {
  const values = new Map();
  return {
    async put(key, value, options = {}) {
      if (options.expirationTtl && options.expirationTtl < 60) throw new Error('KV TTL must be at least 60 seconds');
      values.set(key, { value, metadata: options.metadata || null });
    },
    async get(key, type) {
      const value = values.get(key)?.value;
      if (value == null) return null;
      if (type === 'text' && typeof value !== 'string') return new TextDecoder().decode(value);
      return value;
    },
    async getWithMetadata(key) {
      const stored = values.get(key);
      if (!stored) return { value: null, metadata: null };
      const value = typeof stored.value === 'string' ? new TextEncoder().encode(stored.value).buffer : stored.value;
      return { value, metadata: stored.metadata };
    },
  };
}

function memoryD1() {
  const sqlite = new DatabaseSync(':memory:');
  const wrap = (sql, args = []) => ({
    bind(...values) { return wrap(sql, values); },
    async run() {
      const result = sqlite.prepare(sql).run(...args);
      return { meta: { changes: Number(result.changes) } };
    },
    async first() { return sqlite.prepare(sql).get(...args) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...args) }; },
  });
  return {
    prepare(sql) { return wrap(sql); },
    async batch(statements) { return Promise.all(statements.map(statement => statement.run())); },
    close() { sqlite.close(); },
  };
}

test('war room receipts require the service secret and omit post text', async () => {
  const env = { DB: memoryD1(), DASHBOARD_STATS_SECRET: 'private-war-room-secret' };
  const url = 'https://publisher.test/api/admin/war-room';
  assert.equal((await worker.fetch(new Request(url), env)).status, 401);
  await env.DB.prepare('CREATE TABLE approved_posts (id TEXT, scheduled_at TEXT, status TEXT, published_at TEXT, x_post_id TEXT, last_error TEXT, created_at TEXT, body TEXT)').run();
  await env.DB.prepare("INSERT INTO approved_posts VALUES ('a1','2026-12-06T18:00:00Z','published','2026-12-06T18:01:00Z','123',NULL,'2026-12-06T17:00:00Z','private draft text')").run();
  const response = await worker.fetch(new Request(url, { headers: { authorization: 'Bearer private-war-room-secret' } }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.xPosts.rows[0].status, 'published');
  assert.equal(body.xPosts.rows[0].createdAt, '2026-12-06T17:00:00Z');
  assert.equal(body.calendar.status, 'unavailable');
  assert.doesNotMatch(JSON.stringify(body), /private draft text/);
  env.DB.close();
});

test('external CMO receipts are KBH-only, private and idempotent', async () => {
  const env = { DB: memoryD1(), DASHBOARD_STATS_SECRET: 'war-room-read', KBH_AGENT_REPORT_SECRET: 'agent-write' };
  await env.DB.prepare(`CREATE TABLE war_room_agent_reports (event_id TEXT PRIMARY KEY, agent TEXT, status TEXT,
    area TEXT, summary TEXT, occurred_at TEXT, received_at TEXT)`).run();
  const endpoint = 'https://publisher.test/api/ops/war-room/agent-report';
  const report = { eventId: 'cmo-reel-20261206', project: 'kbh', agent: 'cmo', status: 'scheduled',
    area: 'video', summary: 'Reel scheduled for 4:30 PM Arizona time.', occurredAt: new Date().toISOString() };
  const post = (body, key = 'agent-write') => worker.fetch(new Request(endpoint, {
    method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body) }), env);
  assert.equal((await post(report, 'wrong-key')).status, 401);
  assert.equal((await post({ ...report, project: 'kaimaz' })).status, 400);
  assert.equal((await post({ ...report, agent: 'coo' })).status, 400);
  assert.equal((await post({ ...report, summary: 'Kaimaz Stripe says $0 and email me at a@b.com' })).status, 400);
  assert.equal((await post({ ...report, summary: 'x'.repeat(3000) })).status, 413);
  assert.deepEqual(await (await post(report)).json(), { ok: true, accepted: true });
  assert.deepEqual(await (await post(report)).json(), { ok: true, accepted: false });
  const privateResponse = await worker.fetch(new Request('https://publisher.test/api/admin/war-room', {
    headers: { authorization: 'Bearer war-room-read' } }), env);
  const snapshot = await privateResponse.json();
  assert.equal(snapshot.agents.rows.length, 1);
  assert.equal(snapshot.agents.rows[0].summary, report.summary);
  assert.doesNotMatch(JSON.stringify(snapshot), /agent-write|Kaimaz Stripe/);
  env.DB.close();
});

test('a separately approved Free Pick result reserves one Instagram Story without an X post', async () => {
  const env = { DB: memoryD1(), FREE_PICK_KV: memoryKv(), FREE_PICK_SITE_PUBLISH_SECRET: 'fixture-secret' };
  const bytes = Buffer.alloc(1024, 0);
  bytes[0] = 0xff; bytes[1] = 0xd8; bytes[1022] = 0xff; bytes[1023] = 0xd9;
  const form = new FormData();
  for (const [key, value] of Object.entries({ pickId: '20261109-181-X', resultDigest: 'a'.repeat(20),
    approvedBy: '1209660006383755265', verifiedAt: new Date().toISOString(),
    source: 'https://www.nba.com/game/box-score',
    copy: 'FREE PICK RESULT: WIN\nExact wager | -110\nFinal: 2 made threes' })) form.set(key, value);
  form.set('image', new Blob([bytes], { type: 'image/jpeg' }), 'result.jpg');
  const post = () => worker.fetch(new Request('https://publisher.test/api/free-pick/result-story', {
    method: 'POST', headers: { authorization: 'Bearer fixture-secret' }, body: form }), env);
  const created = await post();
  assert.equal(created.status, 201);
  const receipt = await created.json();
  assert.equal(receipt.status, 'approved');
  assert.equal((await post()).status, 200);
  const image = await worker.fetch(new Request(receipt.imageUrl), env);
  assert.equal(image.status, 200);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), bytes);
  const status = await worker.fetch(new Request('https://publisher.test/api/free-pick/result-story?pickId=20261109-181-X',
    { headers: { authorization: 'Bearer fixture-secret' } }), env);
  assert.equal((await status.json()).state, 'approved');
  form.set('resultDigest', 'b'.repeat(20));
  assert.equal((await post()).status, 409);
  form.set('pickId', '20261109-182-X');
  form.set('resultDigest', 'c'.repeat(20));
  form.set('source', 'Official box score: game 123');
  assert.equal((await post()).status, 201);
  assert.equal((await worker.fetch(new Request('https://publisher.test/api/free-pick/result-story'), env)).status, 401);
  env.DB.close();
});

test('approved calendar image is queued once at the exact Pacific slot with separate platform states', async () => {
  const env = { DB: memoryD1(), FREE_PICK_KV: memoryKv(), FREE_PICK_SITE_PUBLISH_SECRET: 'fixture-secret' };
  let slot;
  for (let offset = 1; offset <= 8 && !slot; offset += 1) {
    const date = new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    try { slot = approvedSlot(date, 'mon0900'); } catch { /* next date */ }
  }
  assert.ok(slot);
  const bytes = Buffer.alloc(1024, 0);
  bytes[0] = 0xff; bytes[1] = 0xd8; bytes[1022] = 0xff; bytes[1023] = 0xd9;
  const form = new FormData();
  for (const [key, value] of Object.entries({ id: slot.id, scheduledAt: slot.scheduledAt, xText: `Verified weekly record and context. Free Discord: ${DISCORD_INVITE_URL}`, approvedBy: '1209660006383755265', evidence: 'internal verified ledger' })) form.set(key, value);
  form.set('image', new Blob([bytes], { type: 'image/jpeg' }), 'approved.jpg');
  const post = () => worker.fetch(new Request('https://publisher.test/api/calendar/approved', { method: 'POST', headers: { authorization: 'Bearer fixture-secret' }, body: form }), env);
  const queued = await post();
  assert.equal(queued.status, 201);
  const receipt = await queued.json();
  assert.equal(receipt.scheduledAt, slot.scheduledAt);
  assert.equal(receipt.xState, 'approved');
  assert.equal(receipt.igState, 'approved');
  assert.equal((await post()).status, 409);
  form.set('xText', 'No Discord destination');
  assert.equal((await post()).status, 422);
  form.set('xText', `Verified weekly record and context. Free Discord: ${DISCORD_INVITE_URL}`);
  const image = await worker.fetch(new Request(receipt.imageUrl), env);
  assert.equal(image.status, 200);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), bytes);
  const list = await worker.fetch(new Request('https://publisher.test/api/calendar/approved', { headers: { authorization: 'Bearer fixture-secret' } }), env);
  assert.equal((await list.json()).posts[0].id, slot.id);
  assert.equal((await worker.fetch(new Request('https://publisher.test/api/calendar/approved'), env)).status, 401);
  env.DB.close();
});

test('calendar timestamp must match the slot, including Pacific daylight saving', () => {
  assert.equal(workerTest.calendarDateTime('cal-20261112-thu1530', '2026-11-12T23:30:00Z')?.slot, 'thu1530');
  assert.equal(workerTest.calendarDateTime('cal-20270708-thu1530', '2027-07-08T22:30:00Z')?.slot, 'thu1530');
  assert.equal(workerTest.calendarDateTime('cal-20261112-thu1530', '2026-11-12T22:30:00Z'), null);
  assert.equal(workerTest.calendarDateTime('cal-20261112-thu1130', '2026-11-12T19:30:00Z'), null);
  assert.equal(workerTest.calendarDateTime('cal-20269999-thu1530', '2026-11-12T23:30:00Z'), null);
});

test('calendar caption edit preserves the slot and refuses partial delivery or stale copy', async () => {
  const env = { DB: memoryD1(), FREE_PICK_KV: memoryKv(), FREE_PICK_SITE_PUBLISH_SECRET: 'fixture-secret' };
  const id = 'cal-20261118-wed0900';
  const original = `Original approved copy ${DISCORD_INVITE_URL}`;
  const updated = `Revised approved copy ${DISCORD_INVITE_URL}`;
  await env.DB.prepare(`CREATE TABLE calendar_posts (id TEXT PRIMARY KEY, pacific_date TEXT, slot TEXT, scheduled_at TEXT,
    x_text TEXT, media_key TEXT, approved_by TEXT, evidence TEXT, created_at TEXT, x_state TEXT, x_post_id TEXT,
    x_attempted_at TEXT, x_error TEXT, ig_state TEXT, ig_container_id TEXT, ig_media_id TEXT, ig_attempted_at TEXT, ig_error TEXT)`).run();
  await env.DB.prepare("INSERT INTO calendar_posts (id,scheduled_at,x_text,approved_by,x_state,ig_state) VALUES (?,?,?,?,'approved','approved')")
    .bind(id, new Date(Date.now() + 86400000).toISOString(), original, '1209660006383755265').run();
  const edit = (expectedText = original, xText = updated) => worker.fetch(new Request('https://publisher.test/api/calendar/caption', {
    method: 'PATCH', headers: { authorization: 'Bearer fixture-secret', 'content-type': 'application/json' },
    body: JSON.stringify({ id, expectedText, xText, approvedBy: '832944927884312606' })
  }), env);
  assert.equal((await edit()).status, 200);
  assert.equal((await edit()).status, 409);
  const row = await env.DB.prepare('SELECT x_text AS xText, approved_by AS approvedBy FROM calendar_posts WHERE id=?').bind(id).first();
  assert.equal(row.xText, updated);
  assert.equal(row.approvedBy, '832944927884312606');
  await env.DB.prepare("UPDATE calendar_posts SET ig_state='creating_container' WHERE id=?").bind(id).run();
  assert.equal((await edit(updated, original)).status, 409);
  await env.DB.prepare("UPDATE calendar_posts SET ig_state='approved', x_state='publishing' WHERE id=?").bind(id).run();
  assert.equal((await edit(updated, original)).status, 409);
  assert.equal((await worker.fetch(new Request('https://publisher.test/api/calendar/caption', { method: 'PATCH' }), env)).status, 401);
  const mediaKey = `calendar/${id}-${'a'.repeat(64)}.jpg`;
  await env.FREE_PICK_KV.put(mediaKey, Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]));
  await env.DB.prepare('CREATE TABLE instagram_reel_deliveries (pick_id TEXT, operating_date TEXT, state TEXT)').run();
  await env.DB.prepare('CREATE TABLE approved_posts (id TEXT, status TEXT, scheduled_at TEXT)').run();
  await env.DB.prepare("UPDATE calendar_posts SET x_state='approved', ig_state='approved', pacific_date=?, scheduled_at=?, media_key=? WHERE id=?")
    .bind('2026-11-18', new Date(Date.now() - 60_000).toISOString(), mediaKey, id).run();
  const sent = [];
  await workerTest.dispatchCalendarX(Date.now(), env, async (_image, _type, caption) => {
    sent.push(caption);
    return '123456789';
  });
  assert.deepEqual(sent, [updated]);
  const delivered = await env.DB.prepare('SELECT x_state AS state, x_post_id AS postId FROM calendar_posts WHERE id=?').bind(id).first();
  assert.equal(delivered.state, 'published');
  assert.equal(delivered.postId, '123456789');
  env.DB.close();
});

test('calendar dispatch holds a slot when four Free Pick reels already used the day', async () => {
  const env = { DB: memoryD1(), FREE_PICK_KV: memoryKv() };
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const id = `cal-${date.replaceAll('-', '')}-mon0900`;
  await env.DB.prepare(`CREATE TABLE calendar_posts (id TEXT PRIMARY KEY, pacific_date TEXT, scheduled_at TEXT,
    x_text TEXT, media_key TEXT, x_state TEXT, x_error TEXT, x_attempted_at TEXT, ig_state TEXT)`).run();
  await env.DB.prepare(`CREATE TABLE instagram_reel_deliveries (pick_id TEXT PRIMARY KEY, operating_date TEXT, state TEXT)`).run();
  await env.DB.prepare(`CREATE TABLE approved_posts (id TEXT PRIMARY KEY, scheduled_at TEXT, status TEXT)`).run();
  await env.DB.prepare("INSERT INTO calendar_posts (id,pacific_date,scheduled_at,x_text,media_key,x_state,ig_state) VALUES (?,?,?,?,?,'approved','approved')")
    .bind(id, date, new Date(Date.now() - 60000).toISOString(), 'approved copy', 'unused', ).run();
  for (let n = 0; n < 4; n += 1) await env.DB.prepare("INSERT INTO instagram_reel_deliveries VALUES (?,?,'published')").bind(`pick-${n}`, date).run();
  await workerTest.dispatchCalendarX(Date.now(), env);
  const held = await env.DB.prepare('SELECT x_state AS state,x_error AS error FROM calendar_posts').first();
  assert.equal(held.state, 'held');
  assert.equal(held.error, 'FOUR_DAILY_CONTENT_SLOTS_USED');
  env.DB.close();
});

test('VIP preview feed strips all private fields and expires by operating date', async () => {
  const env = { FREE_PICK_KV: memoryKv(), FREE_PICK_SITE_PUBLISH_SECRET: 'fixture-secret' };
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const input = { date, previews: [{ sport: 'football', topics: ['Recent production', 'Giants allow 8 catches'],
    stats: ['4/5 in recent games', 'Higbee had 8 targets', 'Recent yardage outputs: 75 and 101', '15 targets and 12 catches across two cited games', '67 receiving yards and 4 targets in the cited game'],
    selection: 'Higbee Over 4.5', team: 'Rams', market: 'receptions' }] };
  const put = await worker.fetch(new Request('https://publisher.test/api/vip-preview/current', { method: 'PUT', headers: { authorization: 'Bearer fixture-secret', 'content-type': 'application/json' }, body: JSON.stringify(input) }), env);
  assert.equal(put.status, 200);
  const response = await worker.fetch(new Request('https://publisher.test/api/vip-preview/current'), env);
  const body = await response.text();
  assert.equal(response.status, 200);
  assert.doesNotMatch(body, /Higbee|Giants|Rams|Over 4\.5|receptions/);
  assert.deepEqual(JSON.parse(body).previews[0].topics, ['Recent production']);
  assert.deepEqual(JSON.parse(body).previews[0].stats, ['4/5 in recent games', 'Recent yardage outputs: 75 and 101', '15 targets and 12 catches across two cited games']);
  const unauthorized = await worker.fetch(new Request('https://publisher.test/api/vip-preview/current', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }), env);
  assert.equal(unauthorized.status, 401);
});

test('text-only Free Pick remains readable after publication', async () => {
  const env = {
    FREE_PICK_KV: memoryKv(),
    FREE_PICK_SITE_PUBLISH_SECRET: 'test-publisher-secret',
  };
  const publishResponse = await worker.fetch(new Request('https://publisher.test/api/free-pick/publish', {
    method: 'POST',
    headers: {
      authorization: 'Bearer test-publisher-secret',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      date: '2026-09-12',
      caption: 'FREE PLAY\nBijan Robinson over 29.5 receiving yards',
      details: { selection: 'Bijan Robinson over 29.5 receiving yards' },
    }),
  }), env);
  assert.equal(publishResponse.status, 201);

  const currentResponse = await worker.fetch(new Request('https://publisher.test/api/free-pick/current'), env);
  assert.equal(currentResponse.status, 200);
  const current = await currentResponse.json();
  assert.equal(current.publishedDate, '2026-09-12');
  assert.equal(current.details.selection, 'Bijan Robinson over 29.5 receiving yards');
  assert.equal(current.imageUrl, null);
  assert.equal(current.storyUrl, null);
});

test('email gate exposes only availability, supports an authorized switch, and rejects invalid consent', async () => {
  const env = { FREE_PICK_KV: memoryKv(), FREE_PICK_SITE_PUBLISH_SECRET: 'fixture-secret' };
  const endpoint = 'https://publisher.test/api/free-pick/gate';
  const before = await worker.fetch(new Request(endpoint, { headers: { origin: 'https://kobesbettinghub.com' } }), env);
  assert.equal(before.status, 200);
  assert.deepEqual(await before.json(), { enabled: false, date: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()), hasPick: false });
  assert.equal((await worker.fetch(new Request(endpoint, { method: 'PUT', body: JSON.stringify({ enabled: true }) }), env)).status, 401);
  const enabled = await worker.fetch(new Request(endpoint, { method: 'PUT', headers: { authorization: 'Bearer fixture-secret' }, body: JSON.stringify({ enabled: true, dayStatus: 'no_pick' }) }), env);
  assert.equal(enabled.status, 200);
  const state = await (await worker.fetch(new Request(endpoint), env)).json();
  assert.equal(state.enabled, true);
  assert.equal(state.hasPick, false);
  const invalid = await worker.fetch(new Request('https://publisher.test/api/free-pick/unlock', {
    method: 'POST', headers: { origin: 'https://kobesbettinghub.com', 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'person@example.com', legalAge: true, consent: false }),
  }), env);
  assert.equal(invalid.status, 400);
  assert.equal(invalid.headers.get('access-control-allow-origin'), 'https://kobesbettinghub.com');
});

test('legacy email signup records the campaign source and free-pick tag after success', async () => {
  const env = { FREE_PICK_KV: memoryKv(), DB: memoryD1() };
  try {
    const response = await worker.fetch(new Request('https://publisher.test/api/email/subscribe', {
      method: 'POST', headers: { origin: 'https://kobesbettinghub.com', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.21' },
      body: JSON.stringify({ email: 'legacy@example.com', legalAge: true, consent: true, source: 'instagram' }),
    }), env);
    assert.equal(response.status, 200);
    const tag = await env.DB.prepare("SELECT tag, source FROM email_subscriber_tags WHERE email = 'legacy@example.com'").first();
    assert.equal(tag.tag, 'free-pick-subscriber');
    assert.equal(tag.source, 'instagram');
  } finally { env.DB.close(); }
});

test('unlock saves the source tag, reveals today’s pick, and sends the same pick with unsubscribe', async () => {
  const env = { FREE_PICK_KV: memoryKv(), DB: memoryD1(), FREE_PICK_SITE_PUBLISH_SECRET: 'fixture-secret', DASHBOARD_STATS_SECRET: 'stats-fixture-secret', RESEND_API_KEY: 'fixture-key' };
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    sent.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ id: 'email_fixture' }), { status: 200 });
  };
  try {
    await env.FREE_PICK_KV.put('free-picks/email-gate-enabled', 'on');
    const published = await worker.fetch(new Request('https://publisher.test/api/free-pick/publish', {
      method: 'POST', headers: { authorization: 'Bearer fixture-secret', 'content-type': 'application/json' },
      body: JSON.stringify({ date, caption: 'Approved test pick', details: { selection: 'Team A moneyline', odds: '+110' } }),
    }), env);
    assert.equal(published.status, 201);
    const background = [];
    const response = await worker.fetch(new Request('https://publisher.test/api/free-pick/unlock', {
      method: 'POST', headers: { origin: 'https://kobesbettinghub.com', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
      body: JSON.stringify({ email: 'subscriber@example.com', legalAge: true, consent: true, source: 'discord' }),
    }), env, { waitUntil(promise) { background.push(promise); } });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.hasPick, true);
    assert.equal(result.pick.details.selection, 'Team A moneyline');
    await Promise.all(background);
    const tag = await env.DB.prepare("SELECT tag, source FROM email_subscriber_tags WHERE email = 'subscriber@example.com'").first();
    assert.equal(tag.tag, 'free-pick-subscriber');
    assert.equal(tag.source, 'discord');
    const outbox = await env.DB.prepare('SELECT status FROM free_pick_email_outbox').first();
    assert.equal(outbox.status, 'sent');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to[0], 'subscriber@example.com');
    assert.match(sent[0].text, /Team A moneyline/);
    assert.match(sent[0].text, /Unsubscribe: https:\/\//);
    const statsPath = 'https://publisher.test/api/admin/email-stats?start=1970-01-01T00%3A00%3A00.000Z&end=2100-01-01T00%3A00%3A00.000Z';
    const denied = await worker.fetch(new Request(statsPath), env);
    assert.equal(denied.status, 401);
    await env.DB.prepare("INSERT INTO free_pick_email_outbox (id, email, pick_json, unsubscribe_token, status, created_at) VALUES ('unsubscribed-skip', 'gone@example.com', '{}', 'skip-token', 'skipped', ?)").bind(new Date().toISOString()).run();
    const statsResponse = await worker.fetch(new Request(statsPath, { headers: { authorization: 'Bearer stats-fixture-secret' } }), env);
    assert.equal(statsResponse.status, 200);
    assert.deepEqual(await statsResponse.json(), { activeSubscribers: 1, optIns: 1, unlocks: 1,
      unlocksWithPick: 1, pickEmailsSent: 1, pickEmailsPending: 0 });
  } finally {
    globalThis.fetch = originalFetch;
    env.DB.close();
  }
});

test('a no-pick signup receives the next published pick once with a concise VIP link', async () => {
  const env = { FREE_PICK_KV: memoryKv(), DB: memoryD1(), FREE_PICK_SITE_PUBLISH_SECRET: 'fixture-secret', RESEND_API_KEY: 'fixture-key' };
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    sent.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ id: `email_${sent.length}` }), { status: 200 });
  };
  try {
    await env.FREE_PICK_KV.put('free-picks/email-gate-enabled', 'on');
    await env.FREE_PICK_KV.put('free-picks/day-state.json', JSON.stringify({ date, status: 'no_pick' }));
    const signupTasks = [];
    const signup = await worker.fetch(new Request('https://publisher.test/api/free-pick/unlock', {
      method: 'POST', headers: { origin: 'https://kobesbettinghub.com', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.11' },
      body: JSON.stringify({ email: 'newfan@example.com', legalAge: true, consent: true, source: 'twitter' }),
    }), env, { waitUntil(promise) { signupTasks.push(promise); } });
    assert.equal((await signup.json()).hasPick, false);
    await Promise.all(signupTasks);
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /No free pick is posted today/);

    const publish = (replace = false) => worker.fetch(new Request('https://publisher.test/api/free-pick/publish', {
      method: 'POST', headers: { authorization: 'Bearer fixture-secret', 'content-type': 'application/json' },
      body: JSON.stringify({ date, replace, caption: 'Approved free pick', details: { selection: 'Team A moneyline', odds: '+110' } }),
    }), env, { waitUntil(promise) { publishTasks.push(promise); } });
    const publishTasks = [];
    assert.equal((await publish()).status, 201);
    await Promise.all(publishTasks);
    assert.equal(sent.length, 2);
    assert.match(sent[1].text, /Team A moneyline/);
    assert.match(sent[1].text, /Start your 2-day VIP trial: https:\/\/kobesbettinghub.com\/join/);
    assert.doesNotMatch(sent[1].text, /See the Hub:/);
    assert.equal((await env.DB.prepare("SELECT status FROM free_pick_email_outbox WHERE email = 'newfan@example.com'").first()).status, 'sent');
    assert.equal((await (await worker.fetch(new Request('https://publisher.test/api/free-pick/gate'), env)).json()).hasPick, true);
    publishTasks.length = 0;
    assert.equal((await publish(true)).status, 201);
    await Promise.all(publishTasks);
    assert.equal(sent.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
    env.DB.close();
  }
});

test('homepage email signup receives the current pick instead of a second welcome email', async () => {
  const env = { FREE_PICK_KV: memoryKv(), DB: memoryD1(), FREE_PICK_SITE_PUBLISH_SECRET: 'fixture-secret', RESEND_API_KEY: 'fixture-key' };
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    sent.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ id: 'email_fixture' }), { status: 200 });
  };
  try {
    assert.equal((await worker.fetch(new Request('https://publisher.test/api/free-pick/publish', {
      method: 'POST', headers: { authorization: 'Bearer fixture-secret', 'content-type': 'application/json' },
      body: JSON.stringify({ date, details: { selection: 'Team B spread', odds: '-110' } }),
    }), env)).status, 201);
    const background = [];
    const signup = await worker.fetch(new Request('https://publisher.test/api/email/subscribe', {
      method: 'POST', headers: { origin: 'https://kobesbettinghub.com', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.12' },
      body: JSON.stringify({ email: 'homepage@example.com', legalAge: true, consent: true, source: 'home' }),
    }), env, { waitUntil(promise) { background.push(promise); } });
    assert.equal(signup.status, 200);
    await Promise.all(background);
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /Team B spread/);
    assert.match(sent[0].text, /Start your 2-day VIP trial: https:\/\/kobesbettinghub.com\/join/);
  } finally {
    globalThis.fetch = originalFetch;
    env.DB.close();
  }
});

test('result reply parent lookup requires a confirmed original X receipt', async () => {
  const env = {
    FREE_PICK_X_QUEUE_SECRET: 'test-key', FREE_PICK_KV: memoryKv(),
    DB: { prepare() { return { bind() { return this; }, async first() { return null; } }; } },
  };
  const url = 'https://publisher.test/api/queue/x/parent?queueId=free-x-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&date=2026-09-30';
  assert.equal((await worker.fetch(new Request(url), env)).status, 401);
  const authorized = { headers: { authorization: 'Bearer test-key' } };
  assert.equal((await worker.fetch(new Request(url, authorized), env)).status, 404);
  await env.FREE_PICK_KV.put('free-picks/by-date/2026-09-30.json', JSON.stringify({
    xQueueId: 'free-x-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', xPostId: '123456789',
  }));
  const result = await worker.fetch(new Request(url, authorized), env);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { xPostId: '123456789' });
});

test('verified results reply to the original X pick while ordinary posts stay standalone', () => {
  assert.deepEqual(workerTest.xPostPayload({ id: 'result-x-123456789-aaaaaaaaaaaaaaaaaaaa', body: 'LOSS' }), {
    text: 'LOSS', reply: { in_reply_to_tweet_id: '123456789' },
  });
  assert.deepEqual(workerTest.xPostPayload({ id: 'free-x-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', body: 'PICK' }), { text: 'PICK' });
  assert.deepEqual(workerTest.xPostPayload({ id: 'breakdown-x-123456789-aaaaaaaaaaaaaaaaaaaa-01', body: 'More on this pick' }), {
    text: 'More on this pick', reply: { in_reply_to_tweet_id: '123456789' },
  });
  assert.throws(() => workerTest.xPostPayload({ id: 'result-x-0-aaaaaaaaaaaaaaaaaaaa', body: 'LOSS' }), /Standalone free-pick result posts are disabled/);
});

test('result cutover blocks new standalone results and duplicate legacy grades', async () => {
  const DB = memoryD1();
  await DB.prepare('CREATE TABLE approved_posts (id TEXT PRIMARY KEY, status TEXT, x_post_id TEXT, last_error TEXT)').run();
  await DB.prepare('INSERT INTO approved_posts (id, status, x_post_id) VALUES (?, ?, ?)')
    .bind('result-x-0-aaaaaaaaaaaaaaaaaaaa', 'published', '987654321').run();
  const env = { DB, FREE_PICK_X_QUEUE_SECRET: 'test-key' };
  const submit = (id) => worker.fetch(new Request('https://publisher.test/api/queue/x', {
    method: 'POST', headers: { authorization: 'Bearer test-key', 'content-type': 'application/json' },
    body: JSON.stringify({ id, body: 'FREE PICK RESULT: LOSS', scheduledAt: '2026-10-28T12:00:00Z' }),
  }), env);
  assert.equal((await submit('result-x-0-bbbbbbbbbbbbbbbbbbbb')).status, 422);
  const duplicate = await submit('result-x-123456789-aaaaaaaaaaaaaaaaaaaa');
  assert.equal(duplicate.status, 409);
  assert.deepEqual((await duplicate.json()).xPostId, '987654321');
  DB.close();
});

test('one complete breakdown reply may exceed 280 characters, but old thread IDs may not', async () => {
  const DB = memoryD1();
  await DB.prepare('CREATE TABLE approved_posts (id TEXT PRIMARY KEY, channel TEXT, body TEXT, scheduled_at TEXT, status TEXT, created_at TEXT, x_post_id TEXT, last_error TEXT)').run();
  const env = { DB, FREE_PICK_X_QUEUE_SECRET: 'test-key' };
  const submit = (id, body) => worker.fetch(new Request('https://publisher.test/api/queue/x', {
    method: 'POST', headers: { authorization: 'Bearer test-key', 'content-type': 'application/json' },
    body: JSON.stringify({ id, body, scheduledAt: '2026-11-14T12:00:00Z' }),
  }), env);
  const body = `Full breakdown:\n${'Verified evidence. '.repeat(22)}`;
  assert.equal((await submit('breakdown-x-123456789-aaaaaaaaaaaaaaaaaaaa-01', body)).status, 400);
  assert.equal((await submit('breakdown-x-123456789-aaaaaaaaaaaaaaaaaaaa-00', body)).status, 201);
  DB.close();
});

test('Free Pick reports the active kobebettinghub Story connection and delivery receipt', async () => {
  const queries = [];
  const env = {
    FREE_PICK_KV: memoryKv(),
    FREE_PICK_SITE_PUBLISH_SECRET: 'test-publisher-secret',
    DB: {
      prepare(sql) {
        const statement = {
          sql,
          bind() { return this; },
          async first() {
            if (sql.includes('FROM instagram_connections_v2')) {
              return { accountId: '17841462044214309', expiresAt: Date.now() + 86400000, checkedAt: Date.now() };
            }
            if (sql.includes('FROM instagram_story_deliveries')) {
              return { state: 'published', publishedAt: Date.parse('2026-09-21T19:00:00.000Z'), lastError: null };
            }
            return null;
          },
        };
        queries.push(statement);
        return statement;
      },
    },
  };
  const publishResponse = await worker.fetch(new Request('https://publisher.test/api/free-pick/publish', {
    method: 'POST',
    headers: { authorization: 'Bearer test-publisher-secret', 'content-type': 'application/json' },
    body: JSON.stringify({ date: '2026-09-21', caption: 'Today’s free pick', details: { selection: 'Test selection' } }),
  }), env);
  assert.equal(publishResponse.status, 201);

  const response = await worker.fetch(new Request('https://publisher.test/api/free-pick/current'), env);
  assert.equal(response.status, 200);
  const current = await response.json();
  assert.equal(current.instagramConnectionStatus, 'connected');
  assert.equal(current.instagramAccountId, '17841462044214309');
  assert.equal(current.instagramStoryStatus, 'published');
  assert.equal(current.instagramStatus, 'published');
  assert.equal(current.instagramStoryPublishedAt, '2026-09-21T19:00:00.000Z');
  const connectionQuery = queries.find((statement) => statement.sql.includes('FROM instagram_connections_v2'));
  assert.match(connectionQuery.sql, /target = 'kobebettinghub'/);
});

test('verified Free Pick results require authorization and expose only the approved snapshot', async () => {
  const env = { FREE_PICK_KV: memoryKv(), FREE_PICK_SITE_PUBLISH_SECRET: 'test-publisher-secret' };
  const snapshot = {
    generatedAt: '2026-09-21T23:00:00.000Z', operatingDate: '2026-09-21',
    overall: { wins: 2, losses: 1, pushes: 1, voids: 0 },
    today: { wins: 1, losses: 1, pushes: 0, voids: 0 }, pending: 2,
    recentWins: [{ date: '2026-09-21', selection: 'Test free pick', line: '+3.5', odds: '-110', netUnits: 0.91, postUrl: 'https://discord.com/channels/1/2/3', secret: 'do not expose' }],
    bestWins: [], secret: 'do not expose',
  };
  const url = 'https://publisher.test/api/free-pick/results';
  const submit = (body, token = 'test-publisher-secret') => worker.fetch(new Request(url, {
    method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), env);
  assert.equal((await submit(snapshot, 'wrong')).status, 401);
  assert.equal((await submit(snapshot)).status, 200);
  const response = await worker.fetch(new Request(url), env);
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.doesNotMatch(body, /do not expose/);
  assert.equal(JSON.parse(body).overall.losses, 1);
  assert.equal((await submit({ ...snapshot, generatedAt: '2026-09-20T23:00:00.000Z' })).status, 409);
  assert.equal((await submit({ ...snapshot, recentWins: [{ ...snapshot.recentWins[0], postUrl: 'https://example.com/private' }] })).status, 400);
});

test('stores and serves a dated Instagram Story without publishing it to X', async () => {
  const store = memoryKv();
  const storyBytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]).buffer;
  const form = new FormData();
  form.set('date', '2026-09-14');
  form.set('caption', 'FREE PLAY\nArizona over 20.5 points');
  form.set('selection', 'Arizona over 20.5 points');
  form.set('story', new File([storyBytes], 'story.jpg', { type: 'image/jpeg' }));
  const env = { FREE_PICK_KV: store, FREE_PICK_SITE_PUBLISH_SECRET: 'test-publisher-secret' };
  const publishResponse = await worker.fetch(new Request('https://publisher.test/api/free-pick/publish', {
    method: 'POST', headers: { authorization: 'Bearer test-publisher-secret' }, body: form,
  }), env);
  assert.equal(publishResponse.status, 201);
  const published = await publishResponse.json();
  assert.equal(published.imageUrl, null);
  assert.equal(published.xPosted, false);
  assert.equal(published.storyUrl, 'https://publisher.test/media/free-pick/story/2026-09-14');
  assert.equal(published.instagramStatus, 'story_ready');

  const storyResponse = await worker.fetch(new Request(published.storyUrl), env);
  assert.equal(storyResponse.status, 200);
  assert.equal(storyResponse.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await storyResponse.arrayBuffer()), new Uint8Array(storyBytes));
});

test('stores a bounded Reel video and serves it to Instagram with byte ranges', async () => {
  const store = memoryKv();
  const reelBytes = Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112, 1, 2, 3, 4]);
  const form = new FormData();
  form.set('date', '2026-11-09');
  form.set('pickId', 'approved-reel-pick');
  form.set('caption', `Approved free pick ${DISCORD_INVITE_URL}`);
  form.set('selection', 'Fixture selection');
  form.set('reel', new File([reelBytes], 'reel.mp4', { type: 'video/mp4' }));
  const env = { FREE_PICK_KV: store, FREE_PICK_SITE_PUBLISH_SECRET: 'test-publisher-secret' };
  const published = await worker.fetch(new Request('https://publisher.test/api/free-pick/publish', {
    method: 'POST', headers: { authorization: 'Bearer test-publisher-secret' }, body: form,
  }), env);
  assert.equal(published.status, 201);
  const reelUrl = (await published.json()).reelUrl;
  assert.equal(reelUrl, 'https://publisher.test/media/free-pick/reel/2026-11-09');
  const full = await worker.fetch(new Request(reelUrl), env);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('content-type'), 'video/mp4');
  assert.deepEqual(new Uint8Array(await full.arrayBuffer()), reelBytes);
  const partial = await worker.fetch(new Request(reelUrl, { headers: { range: 'bytes=4-7' } }), env);
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), 'bytes 4-7/12');
  assert.deepEqual(new Uint8Array(await partial.arrayBuffer()), reelBytes.slice(4, 8));
});

test('multipart Free Pick keeps a 280-character approved caption after line-ending normalization', async () => {
  const caption = `${'A'.repeat(270)}\n${'B'.repeat(9)}`;
  assert.equal(caption.length, 280);
  const form = new FormData();
  form.set('date', '2026-09-27');
  form.set('caption', caption);
  form.set('selection', 'Jalen McMillan over 14.5 receiving yards');
  const env = { FREE_PICK_KV: memoryKv(), FREE_PICK_SITE_PUBLISH_SECRET: 'test-publisher-secret' };
  const response = await worker.fetch(new Request('https://publisher.test/api/free-pick/publish', {
    method: 'POST', headers: { authorization: 'Bearer test-publisher-secret' }, body: form,
  }), env);
  assert.equal(response.status, 201);
  assert.equal((await response.json()).caption, caption);
});

test('recap delivery can start at activation without releasing the old backlog', async () => {
  const statements = [];
  const env = {
    RECAP_NOTIFICATION_QUEUE_SECRET: 'recap-secret',
    DB: {
      prepare(sql) {
        const statement = {
          sql,
          bindings: [],
          bind(...values) { this.bindings = values; return this; },
          async all() { return { results: [] }; },
          async run() { return { meta: { changes: 0 } }; },
        };
        statements.push(statement);
        return statement;
      },
      async batch() { return []; },
    },
  };
  const response = await worker.fetch(new Request('https://publisher.test/api/queue/recap-notifications?after=2026-09-14T02%3A00%3A00.000Z', {
    headers: { authorization: 'Bearer recap-secret' },
  }), env);
  assert.equal(response.status, 200);
  const select = statements.find((statement) => /SELECT id, recipient, subject/.test(statement.sql));
  assert.match(select.sql, /created_at >= \?/);
  assert.deepEqual(select.bindings, ['2026-09-14T02:00:00.000Z']);

  const invalid = await worker.fetch(new Request('https://publisher.test/api/queue/recap-notifications?after=not-a-date', {
    headers: { authorization: 'Bearer recap-secret' },
  }), env);
  assert.equal(invalid.status, 400);
});

test('isolated staging health does not require an X binding or OAuth table', async () => {
  const response = await worker.fetch(new Request('https://publisher.test/health'), {
    FREE_PICK_KV: memoryKv(),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    service: 'bettinghub-publisher',
    status: 'ready',
    xConnected: false,
    freePickReady: true,
    socialEmailReady: false,
  });
});

test('audited X fetch writes a durable redacted D1 record with Worker attribution', async () => {
  const db = auditDb();
  const env = { DB: db, CF_VERSION_METADATA: { id: 'publisher-version-test' } };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    access_token: 'response-secret-token',
    refresh_token: 'response-refresh-token',
    data: { id: 'private-provider-object-id' },
  }), {
    status: 200,
    headers: { 'content-type': 'application/json', 'x-request-id': 'x-request-test' },
  });
  try {
    const response = await workerTest.auditedXFetch(env, 'https://api.x.com/2/oauth2/token', {
      method: 'POST',
      body: 'grant_type=authorization_code&code=private-oauth-code',
    }, {
      triggerType: 'oauth_callback',
      requestShape: { authorizationCodePresent: true, grantType: 'authorization_code', verifierPresent: true },
    });
    assert.equal(response.status, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(db.records.length, 1);
  const [id, occurredAt, endpointClass, method, triggerType, outcome, responseStatus, latencyMs, providerRequestId, requestHash, responseHash, workerVersion] = db.records[0];
  assert.match(id, /^[0-9a-f-]{36}$/i);
  assert.ok(Number.isFinite(Date.parse(occurredAt)));
  assert.equal(endpointClass, '/2/oauth2/token');
  assert.equal(method, 'POST');
  assert.equal(triggerType, 'oauth_callback');
  assert.equal(outcome, 'SUCCEEDED');
  assert.equal(responseStatus, 200);
  assert.ok(Number.isInteger(latencyMs) && latencyMs >= 0);
  assert.equal(providerRequestId, 'x-request-test');
  assert.match(requestHash, /^[0-9a-f]{64}$/);
  assert.match(responseHash, /^[0-9a-f]{64}$/);
  assert.equal(workerVersion, 'publisher-version-test');

  const persisted = JSON.stringify({ sql: db.prepared.map((item) => item.sql), bindings: db.records });
  for (const forbidden of ['private-oauth-code', 'response-secret-token', 'response-refresh-token', 'private-provider-object-id']) {
    assert.equal(persisted.includes(forbidden), false);
  }
  assert.ok(db.prepared.some((item) => item.sql.includes('CREATE TABLE IF NOT EXISTS x_api_call_audit')));
  assert.ok(db.prepared.some((item) => item.sql.includes('BEFORE UPDATE ON x_api_call_audit')));
  assert.ok(db.prepared.some((item) => item.sql.includes('BEFORE DELETE ON x_api_call_audit')));
});

test('audited X fetch records HTTP and network failures without retaining payloads', async () => {
  const db = auditDb();
  const env = { DB: db, WORKER_VERSION: 'fallback-version-test' };
  const originalFetch = globalThis.fetch;
  let call = 0;
  globalThis.fetch = async () => {
    call += 1;
    if (call === 1) return new Response(JSON.stringify({ detail: 'private provider failure detail' }), { status: 429, headers: { 'x-transaction-id': 'x-transaction-test' } });
    throw new Error('private network failure detail');
  };
  try {
    const response = await workerTest.auditedXFetch(env, 'https://api.x.com/2/tweets', {
      method: 'POST', body: JSON.stringify({ text: 'private approved tweet text' }),
    }, {
      triggerType: 'scheduled_dispatch', requestShape: { mediaCount: 0, textPresent: true },
    });
    assert.equal(response.status, 429);
    await assert.rejects(() => workerTest.auditedXFetch(env, 'https://api.x.com/2/media/upload', {
      method: 'POST', body: JSON.stringify({ media: 'private-media-bytes' }),
    }, {
      triggerType: 'free_pick_publish', requestShape: { mediaCategory: 'tweet_image', mediaPresent: true },
    }), /private network failure detail/);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(db.records.length, 2);
  assert.equal(db.records[0][5], 'HTTP_ERROR');
  assert.equal(db.records[0][6], 429);
  assert.equal(db.records[0][8], 'x-transaction-test');
  assert.equal(db.records[1][5], 'NETWORK_ERROR');
  assert.equal(db.records[1][6], null);
  assert.equal(db.records[1][8], null);
  assert.equal(db.records[1][10], null);
  assert.equal(db.records[1][11], 'fallback-version-test');
  const persisted = JSON.stringify(db.records);
  for (const forbidden of ['private approved tweet text', 'private-media-bytes', 'private provider failure detail', 'private network failure detail']) {
    assert.equal(persisted.includes(forbidden), false);
  }
});

test('response-shape redaction removes every scalar value before hashing', () => {
  assert.deepEqual(workerTest.redactedResponseShape({
    data: { id: 'private-id', count: 3, active: true },
    errors: [{ message: 'private message' }],
  }), {
    data: { active: '<boolean>', count: '<number>', id: '<string>' },
    errors: [{ message: '<string>' }],
  });
});

test('every X media, post, refresh, and exchange call is routed through the audit wrapper', () => {
  assert.equal((source.match(/auditedXFetch\(env, MEDIA_UPLOAD_ENDPOINT/g) || []).length, 1);
  assert.equal((source.match(/auditedXFetch\(env, CREATE_POST_ENDPOINT/g) || []).length, 2);
  assert.equal((source.match(/auditedXFetch\(env, TOKEN_ENDPOINT/g) || []).length, 2);
  assert.equal(/\bfetch\((?:MEDIA_UPLOAD_ENDPOINT|CREATE_POST_ENDPOINT|TOKEN_ENDPOINT)/.test(source), false);
});

test('free-pick email numbers approved points and avoids repeating the line', () => {
  const lines = workerTest.freePickEmailLines({publishedDate:'2026-10-10',details:{selection:'Utah -15.5',line:'-15.5',sport:'College Football',event:'Kansas @ Utah',reason:'Utah is 4-0 • They are averaging 43 points • Backing Utah ✅'}}, 'https://example.com/unsubscribe');
  assert.equal(lines.filter(line => line.includes('-15.5')).length, 1);
  assert.ok(lines.includes('College Football - Kansas @ Utah'));
  assert.ok(lines.includes('1. Utah is 4-0'));
  assert.ok(lines.includes('3. Backing Utah ✅'));
  assert.ok(lines.some(line => line.includes('/join')));
  assert.ok(lines.includes(`Join the free KBH Discord: ${DISCORD_INVITE_URL}`));
  assert.ok(lines.some(line => line.includes('Wager responsibly')));
  assert.equal(lines.at(-1), 'Unsubscribe: https://example.com/unsubscribe');
  assert.ok(workerTest.freePickEmailLines({details:{selection:'Utah',line:'-15.5',reason:'1. First point\n2. Second point'}}, 'link').includes('2. Second point'));
});

test('free-pick invitation states trial, renewal and cancellation terms without personal tracking data', () => {
  const lines = workerTest.freePickEmailLines({ publishedDate: '2026-10-11', details: { selection: 'DeVaughn Vele Over 3.5 receptions', odds: '-125', reason: 'Approved explanation' } }, 'https://example.com/unsubscribe');
  const body = lines.join('\n');
  assert.match(body, /DeVaughn Vele Over 3.5 receptions/);
  assert.match(body, /free for 2 days/);
  assert.match(body, /\$0 today, then \$32\.99\/month until canceled/);
  assert.match(body, /Cancel before the trial ends to avoid the first charge/);
  const url = new URL(lines.find(line => line.startsWith('Start your 2-day VIP trial: ')).split(': ').slice(1).join(': '));
  assert.equal(url.origin, 'https://kobesbettinghub.com');
  assert.equal(url.pathname, '/join');
  assert.deepEqual(Object.fromEntries(url.searchParams), { utm_source: 'kbh_email', utm_medium: 'email', utm_campaign: 'daily_free_pick', utm_content: 'vip_trial' });
  assert.equal(lines.at(-1), 'Unsubscribe: https://example.com/unsubscribe');
  assert.match(body, /no outcome is guaranteed/);
});

test('Kobe social email sends inline approved JPEG once and preserves existing public pick', async t=>{
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Phoenix',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const pick={pickId:'approved-social-1',publishedDate:date,caption:'approved',objectKey:null,storyObjectKey:'existing.jpg',details:{selection:'DeVaughn Vele Over 3.5 receptions',odds:'-125',reason:'Approved fact'}};
 const env={DB:memoryD1(),FREE_PICK_KV:memoryKv(),FREE_PICK_SITE_PUBLISH_SECRET:'fixture-secret',RESEND_API_KEY:'fixture-key',RECAP_NOTIFICATION_RECIPIENT:'kobedirwin@gmail.com'};
 t.after(()=>env.DB.close());await env.FREE_PICK_KV.put('free-picks/current.json',JSON.stringify(pick));
 let sends=0;const old=globalThis.fetch;t.after(()=>globalThis.fetch=old);
 globalThis.fetch=async(url,init)=>{assert.equal(url,'https://api.resend.com/emails');sends++;
  const body=JSON.parse(init.body);assert.deepEqual(body.to,['kobedirwin@gmail.com']);assert.match(body.html,/cid:kbh-free-pick/);assert.equal(body.attachments[0].content_id,'kbh-free-pick');assert.match(body.text,/DeVaughn Vele/);assert.match(init.headers['Idempotency-Key'],/^kbh-social-(approved-social-1|another-approved-pick)$/);
  return new Response(JSON.stringify({id:'provider-receipt'}),{status:200});};
 const make=(id=pick.pickId,odds='-125',publishedDate=date)=>{const form=new FormData();form.set('pickId',id);form.set('selection',pick.details.selection);form.set('odds',odds);form.set('publishedDate',publishedDate);form.set('reason','Approved fact');form.set('discordUrl','https://discord.com/channels/1/2/3');form.set('card',new Blob([Uint8Array.from([255,216,255,1])],{type:'image/jpeg'}),'card.jpg');return new Request('https://publisher.test/api/free-pick/social-email',{method:'POST',headers:{authorization:'Bearer fixture-secret'},body:form});};
 assert.equal((await worker.fetch(make('another-approved-pick','-125','2020-01-01'),env)).status,409);assert.equal((await worker.fetch(make(pick.pickId,'-155'),env)).status,409);assert.equal(sends,0);
 const first=await worker.fetch(make(),env);assert.equal(first.status,201);assert.equal((await first.json()).status,'sent');
 assert.equal((await worker.fetch(make(),env)).status,200);assert.equal(sends,1);
 const second=await worker.fetch(make('another-approved-pick'),env);assert.equal(second.status,201);assert.equal((await second.json()).status,'sent');assert.equal(sends,2);
 assert.deepEqual(JSON.parse(await env.FREE_PICK_KV.get('free-picks/current.json')),pick);
});
test('social email uncertainty reuses same provider key and stops before its 24-hour expiry',async t=>{
 const {dispatchSocialEmails,ensureSocialEmailTable}=await import('./free-pick-social-email.js');
 const env={DB:memoryD1(),RESEND_API_KEY:'fixture-key',RECAP_NOTIFICATION_RECIPIENT:'kobedirwin@gmail.com'};t.after(()=>env.DB.close());await ensureSocialEmailTable(env);
 const pick={publishedDate:'2026-10-11',details:{selection:'Approved play',odds:'+350',reason:'Approved fact'}};
 await env.DB.prepare('INSERT INTO free_pick_social_emails (pick_id,object_key,pick_json,discord_url,created_at) VALUES (?,?,?,?,?)').bind('retry-1','image',JSON.stringify(pick),'https://discord.com/channels/1/2/3',new Date().toISOString()).run();
 let calls=0;const keys=[],old=globalThis.fetch;t.after(()=>globalThis.fetch=old);globalThis.fetch=async(_url,init)=>{calls++;keys.push(init.headers['Idempotency-Key']);throw Error('response lost');};
 const helpers={getFreePickObject:async()=>({body:new Uint8Array([255,216,255]).buffer}),base64FromArrayBuffer:()=>'/9j/'};
 await dispatchSocialEmails(env,helpers);await dispatchSocialEmails(env,helpers);assert.equal(calls,2);assert.equal(keys[0],keys[1]);
 await env.DB.prepare('UPDATE free_pick_social_emails SET first_attempt_at=?').bind(new Date(Date.now()-24*3600000).toISOString()).run();
 await dispatchSocialEmails(env,helpers);assert.equal(calls,2);assert.equal((await env.DB.prepare('SELECT status FROM free_pick_social_emails').first()).status,'held');
});

test('public results normalization preserves count-only expert records and rejects malformed values', () => {
  const record={wins:1,losses:0,pushes:0,voids:0};
  const input={generatedAt:'2026-10-13T20:00:00Z',operatingDate:'2026-10-13',overall:record,today:record,pending:0,settled:1,recent:[],wins:[],expertRecords:{date:'2026-10-12',experts:[{source:'Alpha',...record,pending:2,selection:'Private extra discarded'}]}};
  assert.deepEqual(workerTest.normalizedPublicResults(input).expertRecords,{date:'2026-10-12',experts:[{source:'Alpha',...record,pending:2}]});
  assert.equal(workerTest.normalizedPublicResults({...input,expertRecords:{...input.expertRecords,experts:[{source:'Alpha',...record,pending:-1}]}}),null);
});

test('public results preserve only validated scoped writeup counts', () => {
 const record={wins:2,losses:3,pushes:1,voids:0};
 const input={generatedAt:'2026-10-25T20:00:00Z',operatingDate:'2026-10-25',overall:record,today:record,pending:2,settled:6,recent:[],writeupRecord:{scope:'writeup_channels',...record,pending:2,trackingSince:'2026-10-01',through:'2026-10-25',channelIds:['private'],percentage:100}};
 const value=workerTest.normalizedPublicResults(input).writeupRecord;
 assert.deepEqual(value,{scope:'writeup_channels',...record,pending:2,trackingSince:'2026-10-01',through:'2026-10-25'});
 for(const change of [{wins:-1},{scope:'all_picks'},{through:'2027-01-01'},{trackingSince:null}])assert.equal(workerTest.normalizedPublicResults({...input,writeupRecord:{...input.writeupRecord,...change}}),null);
 assert.equal(workerTest.normalizedPublicResults({...input,writeupRecord:undefined}).writeupRecord,null);
});

 test('automated free-pick payload removes retired like gate and keeps result replies linked', () => {
 const body = 'TODAY’S FREE PICK\n\nPlayer over 2.5 (-115)\n\n❤️ 10 likes and we’ll post another free pick.\nFull writeup → example.com';
 assert.deepEqual(workerTest.xPostPayload({id:'free-x-12345678',body}),{text:'TODAY’S FREE PICK\n\nPlayer over 2.5 (-115)\n\nFull writeup → example.com'});
 assert.deepEqual(workerTest.xPostPayload({id:'result-x-123-01234567890123456789',body:'RESULT: LOSS'}),{text:'RESULT: LOSS',reply:{in_reply_to_tweet_id:'123'}});
 assert.deepEqual(workerTest.xPostPayload({id:'manual-post',body}),{text:body});
 });


test('membership email uses the standard two-day trial and no retired promotion link', () => {
 const lines=workerTest.vipTrialEmailLines('test_offer');
 const body=lines.join('\n');
 assert.match(body,/free for 2 days/);
 assert.match(body,/\$0 today, then \$32\.99\/month until canceled/);
 assert.doesNotMatch(body,/\$5|first20/);
 const link=new URL(lines.find(line=>line.startsWith('Start your 2-day VIP trial:')).split(': ').slice(1).join(': '));
 assert.equal(link.searchParams.has('deal'),false);
 assert.equal(link.searchParams.get('utm_content'),'vip_trial');
});

test('pending retired promotion follow-up is skipped without emailing', async () => {
 const env={DB:memoryD1(),RESEND_API_KEY:'fixture'};await workerTest.ensureEmailSubscribers(env);
 await env.DB.prepare("INSERT INTO email_subscribers (email,unsubscribe_token,consent_at,welcome_status) VALUES (?,?,?,?)").bind('optin@example.com','token','2026-10-16T04:45:48Z','sent').run();
 await env.DB.prepare("INSERT INTO free_pick_email_outbox (id,email,pick_json,unsubscribe_token,created_at) VALUES (?,?,?,?,?)").bind('first20-fixture','optin@example.com',JSON.stringify({promotionOnly:true}),'token',new Date().toISOString()).run();
 const original=globalThis.fetch;let sends=0;
 globalThis.fetch=async()=>{sends++;throw new Error('Retired promotion must not send');};
 try {
  await workerTest.deliverPendingFreePickEmails(env);
  const row=await env.DB.prepare('SELECT * FROM free_pick_email_outbox WHERE id=?').bind('first20-fixture').first();
  assert.equal(row.status,'skipped');
  assert.equal(sends,0);
 } finally {globalThis.fetch=original;env.DB.close();}
});

test('owner request endpoint uses a separate secret and rejects unsupported workflows', async () => {
  const DB = memoryD1();
  await DB.prepare(`CREATE TABLE war_room_requests (id TEXT PRIMARY KEY, workflow TEXT, department TEXT, status TEXT,
    created_at TEXT, started_at TEXT, finished_at TEXT, lease_token TEXT, summary TEXT)`).run();
  const env = { DB, DASHBOARD_STATS_SECRET:'read-only', KBH_AGENT_REPORT_SECRET:'cmo-only', WAR_ROOM_TASK_SECRET:'tasks-only' };
  const url = 'https://publisher.test/api/admin/war-room/request';
  const id = '12f99039-1b75-4fb4-a421-0152d512db02';
  const send = (key, input) => worker.fetch(new Request(url,{method:'POST',headers:{authorization:`Bearer ${key}`},body:JSON.stringify(input)}),env);
  assert.equal((await send('read-only',{requestId:id,workflow:'cmo_review'})).status,401);
  assert.equal((await send('cmo-only',{requestId:id,workflow:'cmo_review'})).status,401);
  assert.equal((await send('tasks-only',{requestId:id,workflow:'post_to_x'})).status,400);
  assert.equal((await send('tasks-only',{requestId:id,workflow:'cmo_review'})).status,202);
  assert.equal((await send('tasks-only',{requestId:id,workflow:'cmo_review'})).status,200);
  DB.close();
});

test('authorized owner request starts only its own read-only job in the background', async () => {
  const DB = memoryD1();
  await DB.prepare(`CREATE TABLE war_room_requests (id TEXT PRIMARY KEY, workflow TEXT, department TEXT, status TEXT,
    created_at TEXT, started_at TEXT, finished_at TEXT, lease_token TEXT, summary TEXT)`).run();
  await DB.prepare('CREATE TABLE war_room_agent_reports(agent TEXT,occurred_at TEXT)').run();
  const env = {DB, WAR_ROOM_TASK_SECRET:'tasks-only'};
  const id='10000000-0000-4000-8000-000000000000';
  const tasks=[]; const ctx={waitUntil(p){tasks.push(p)}};
  const req=new Request('https://publisher.test/api/admin/war-room/request',{method:'POST',headers:{authorization:'Bearer tasks-only'},body:JSON.stringify({requestId:id,workflow:'cmo_review'})});
  const response=await worker.fetch(req,env,ctx);
  assert.equal(response.status,202); assert.equal(tasks.length,1); await Promise.all(tasks);
  assert.equal((await DB.prepare('SELECT status FROM war_room_requests WHERE id=?').bind(id).first()).status,'completed');
  DB.close();
});

test('only live updates quote the original free pick, no changes to writeups, picks or final replies',()=>{
  const text='live checkpoint';
  const payload=id=>workerTest.xPostPayload({id,body:text});
  const prefix='breakdown-x-2135115921710522726-029e714a6ea4c0675d63-';
  for(const slot of [90,91,92])assert.deepEqual(payload(prefix+slot),{text,quote_tweet_id:'2135115921710522726'});
  for(const slot of ['00','01','02'])assert.deepEqual(payload(prefix+slot),{text,reply:{in_reply_to_tweet_id:'2135115921710522726'}});
  assert.deepEqual(payload('free-x-0123456789'),{text});
  assert.deepEqual(payload('result-x-123-01234567890123456789'),{text,reply:{in_reply_to_tweet_id:'123'}});
});
test('public transparency splits survive a round trip and reconcile with all outcomes',()=>{
 const totals={wins:1,losses:1,pushes:1,voids:0}
 const input={generatedAt:'2026-12-26T21:00:00Z',operatingDate:'2026-12-26',overall:totals,today:totals,pending:1,settled:3,recent:[],byDay:[['2026-12-26','test','NBA',1,1,1,0]]}
 const snapshot=workerTest.normalizedPublicResults(input)
 assert.deepEqual(workerTest.normalizedPublicResults(snapshot).byDay,input.byDay)
 assert.equal(workerTest.normalizedPublicResults({...input,byDay:[]}),null)
 assert.equal(workerTest.normalizedPublicResults({...input,byDay:[[...input.byDay[0],'private play']]}),null)
})
