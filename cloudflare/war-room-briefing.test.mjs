import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { runWarRoomBriefing } from './war-room-briefing.js';

function database() {
  const db = new DatabaseSync(':memory:');
  const wrap = (sql, args = []) => ({
    bind(...values) { return wrap(sql, values); },
    async run() { return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }; },
    async first() { return db.prepare(sql).get(...args); },
  });
  return { db, prepare: sql => wrap(sql) };
}

test('daily briefing executes once, records bounded counts, and reports missing sources', async () => {
  const DB = database();
  DB.db.exec(await readFile(new URL('./migrations/006_war_room_briefings.sql', import.meta.url), 'utf8'));
  DB.db.exec(`CREATE TABLE calendar_posts (scheduled_at TEXT, x_state TEXT, ig_state TEXT);
    CREATE TABLE approved_posts (status TEXT, created_at TEXT);
    INSERT INTO calendar_posts VALUES ('2026-12-07T18:00:00.000Z', 'approved', 'none');
    INSERT INTO approved_posts VALUES ('failed', '2026-12-07T12:00:00.000Z');`);
  const time = Date.parse('2026-12-07T14:05:00.000Z');
  assert.equal((await runWarRoomBriefing({ DB }, time - 3600000)).status, 'not_due');
  assert.equal((await runWarRoomBriefing({ DB }, time)).status, 'blocked');
  assert.equal((await runWarRoomBriefing({ DB }, time + 300000)).status, 'already_recorded');
  const row = DB.db.prepare('SELECT * FROM war_room_briefings').get();
  assert.equal(row.day, '2026-12-07');
  assert.match(row.summary, /1 upcoming approved calendar/);
  assert.match(row.summary, /1 failed or held X/);
  assert.match(row.summary, /Sources unavailable: cmo/);
  DB.db.close();
});

test('a stale running lease can be reclaimed; a completed run cannot', async () => {
  const DB = database();
  DB.db.exec(await readFile(new URL('./migrations/006_war_room_briefings.sql', import.meta.url), 'utf8'));
  DB.db.exec(`CREATE TABLE calendar_posts (scheduled_at TEXT, x_state TEXT, ig_state TEXT);
    CREATE TABLE approved_posts (status TEXT, created_at TEXT);
    CREATE TABLE war_room_agent_reports (agent TEXT, occurred_at TEXT);
    INSERT INTO war_room_briefings (day,status,attempt,started_at) VALUES ('2026-12-07','running','old','2026-12-07T13:30:00.000Z');`);
  assert.equal((await runWarRoomBriefing({ DB }, Date.parse('2026-12-07T14:05:00Z'))).status, 'completed');
  assert.equal((await runWarRoomBriefing({ DB }, Date.parse('2026-12-07T14:25:00Z'))).status, 'already_recorded');
  assert.equal(DB.db.prepare('SELECT status FROM war_room_briefings').get().status, 'completed');
  DB.db.close();
});

test('overlapping runs have only one claimant and never include source content', async () => {
  const DB = database();
  DB.db.exec(await readFile(new URL('./migrations/006_war_room_briefings.sql', import.meta.url), 'utf8'));
  DB.db.exec(`CREATE TABLE calendar_posts (scheduled_at TEXT, x_state TEXT, ig_state TEXT, x_text TEXT);
    CREATE TABLE approved_posts (status TEXT, created_at TEXT, body TEXT);
    CREATE TABLE war_room_agent_reports (agent TEXT, occurred_at TEXT, summary TEXT);
    INSERT INTO calendar_posts VALUES ('2026-12-07T18:00:00.000Z', 'approved', 'none', 'private draft');
    INSERT INTO approved_posts VALUES ('failed', '2026-12-07T12:00:00.000Z', 'private post');
    INSERT INTO war_room_agent_reports VALUES ('cmo', '2026-12-07T13:00:00.000Z', 'private report');`);
  const time = Date.parse('2026-12-07T14:00:00Z');
  const results = await Promise.all([runWarRoomBriefing({ DB }, time), runWarRoomBriefing({ DB }, time)]);
  assert.deepEqual(results.map(row => row.status).sort(), ['already_recorded', 'completed']);
  const rows = DB.db.prepare('SELECT * FROM war_room_briefings').all();
  assert.equal(rows.length, 1);
  assert.doesNotMatch(JSON.stringify(rows), /private draft|private post|private report/);
  DB.db.close();
});

test('a superseded attempt cannot replace a newer claim', async () => {
  const DB = database();
  DB.db.exec(await readFile(new URL('./migrations/006_war_room_briefings.sql', import.meta.url), 'utf8'));
  DB.db.exec(`CREATE TABLE calendar_posts (scheduled_at TEXT, x_state TEXT, ig_state TEXT);
    CREATE TABLE approved_posts (status TEXT, created_at TEXT);
    CREATE TABLE war_room_agent_reports (agent TEXT, occurred_at TEXT);`);
  const original = DB.prepare;
  let intercepted = false;
  DB.prepare = sql => {
    const statement = original(sql);
    if (!intercepted && sql.startsWith('SELECT COUNT(*)')) {
      intercepted = true;
      DB.db.exec("UPDATE war_room_briefings SET attempt='replacement' WHERE day='2026-12-07'");
    }
    return statement;
  };
  const result = await runWarRoomBriefing({ DB }, Date.parse('2026-12-07T14:00:00Z'));
  assert.equal(result.status, 'lost_lease');
  assert.equal(DB.db.prepare('SELECT status FROM war_room_briefings').get().status, 'running');
  DB.db.close();
});
