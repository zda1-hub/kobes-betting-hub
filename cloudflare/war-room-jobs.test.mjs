import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { runWarRoomJobs, evaluateWarRoomWorkflow } from './war-room-jobs.js';

async function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(await readFile(new URL('./migrations/007_war_room_jobs.sql', import.meta.url), 'utf8'));
  db.exec(`CREATE TABLE calendar_posts(scheduled_at TEXT,x_state TEXT,ig_state TEXT,body TEXT);
    CREATE TABLE approved_posts(status TEXT,body TEXT);
    CREATE TABLE war_room_agent_reports(agent TEXT,occurred_at TEXT,summary TEXT);
    INSERT INTO calendar_posts VALUES ('2026-12-07T18:00:00.000Z','approved','none','draft secret');
    INSERT INTO approved_posts VALUES ('failed','private draft');
    INSERT INTO war_room_agent_reports VALUES ('cmo','2026-12-07T13:00:00.000Z','private report');`);
  const wrap = (sql, args = []) => ({ bind(...a){ return wrap(sql,a); },
    async run(){ return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}}; },
    async first(){ return db.prepare(sql).get(...args); } });
  return { db, prepare: sql => wrap(sql) };
}
test('queue creates two fixed read-only jobs, executes once, and excludes private text', async () => {
  const DB = await setup(), time = Date.parse('2026-12-07T14:00:00Z');
  assert.equal((await runWarRoomJobs({DB}, time - 3600000)).status, 'not_due');
  await Promise.all([runWarRoomJobs({DB},time), runWarRoomJobs({DB},time)]);
  await runWarRoomJobs({DB}, time + 300000);
  const rows = DB.db.prepare('SELECT * FROM war_room_jobs ORDER BY workflow').all();
  assert.equal(rows.length,2); assert.equal(rows[0].status,'completed'); assert.equal(rows[1].status,'blocked');
  assert.match(rows[1].summary,/Owner attention: held or failed X/);
  assert.match(rows[0].summary,/CMO reports in the last 24 hours: 1/);
  assert.match(rows[1].summary,/held or failed X: 1/);
  assert.doesNotMatch(JSON.stringify(rows),/draft secret|private draft|private report/);
  DB.db.close();
});
test('unavailable sources block only their own department workflow', async () => {
  const DB = await setup(); DB.db.exec('DROP TABLE calendar_posts');
  await runWarRoomJobs({DB}, Date.parse('2026-12-07T14:00:00Z'));
  const rows = DB.db.prepare('SELECT workflow,status,summary FROM war_room_jobs ORDER BY workflow').all();
  assert.equal(rows[0].status,'completed'); assert.equal(rows[1].status,'blocked');
  assert.match(rows[1].summary,/Owner attention: source unavailable \(upcoming calendar\)/); DB.db.close();
});
test('expired running job is reclaimed while a fresh claim is preserved', async () => {
  const DB = await setup();
  DB.db.exec(`INSERT INTO war_room_jobs VALUES ('publisher_review:2026-12-07','publisher_review','Social Media','2026-12-07','running','2026-12-07T13:00:00.000Z','2026-12-07T13:30:00.000Z',NULL,'old',NULL);
    INSERT INTO war_room_jobs VALUES ('cmo_review:2026-12-07','cmo_review','Executive AI Management','2026-12-07','running','2026-12-07T13:00:00.000Z','2026-12-07T13:59:00.000Z',NULL,'fresh',NULL);`);
  await runWarRoomJobs({DB}, Date.parse('2026-12-07T14:00:00Z'));
  assert.equal(DB.db.prepare("SELECT status FROM war_room_jobs WHERE workflow='publisher_review'").get().status,'blocked');
  assert.equal(DB.db.prepare("SELECT lease_token FROM war_room_jobs WHERE workflow='cmo_review'").get().lease_token,'fresh');
  DB.db.close();
});
test('sports review escalates unresolved refresh attempts and current cooldowns without leaking details', async () => {
  const DB = await setup();
  DB.db.exec(`CREATE TABLE trends_college_refresh_attempt(sport TEXT,game_date TEXT,attempted_at TEXT);
    CREATE TABLE trends_college_refresh(sport TEXT,game_date TEXT,checked_at TEXT);
    CREATE TABLE trends_college_cooldown(sport TEXT,observed_at TEXT,until_at TEXT);
    INSERT INTO trends_college_refresh_attempt VALUES
      ('cbb','2026-12-06','2026-12-07T12:00:00.000Z'),
      ('cfb','2026-12-06','2026-12-07T12:30:00.000Z'),
      ('cbb_backfill','2026-12-05','2026-12-07T13:00:00.000Z');
    INSERT INTO trends_college_refresh VALUES ('cfb','2026-12-06','2026-12-07T12:45:00.000Z');
    INSERT INTO trends_college_cooldown VALUES
      ('cbb','2026-12-07T13:00:00.000Z','2026-12-08T13:00:00.000Z'),
      ('cfb','2026-12-07T10:00:00.000Z','2026-12-07T11:00:00.000Z');`);
  const result = await evaluateWarRoomWorkflow(DB, 'sports_review', new Date('2026-12-07T14:00:00.000Z'));
  assert.equal(result.status, 'blocked');
  assert.match(result.summary, /refresh attempts in the last 24 hours: 3/);
  assert.match(result.summary, /completed college data refreshes in the last 24 hours: 1/);
  assert.match(result.summary, /college refresh attempts without a completed receipt: 1/);
  assert.match(result.summary, /active college provider cooldowns: 1/);
  assert.match(result.summary, /may still be running/);
  DB.db.exec("INSERT INTO trends_college_refresh VALUES ('cbb','2026-12-06','2026-12-07T13:30:00.000Z'); DELETE FROM trends_college_cooldown;");
  const recovered = await evaluateWarRoomWorkflow(DB, 'sports_review', new Date('2026-12-07T14:00:00.000Z'));
  assert.equal(recovered.status, 'completed');
  assert.match(recovered.summary, /college refresh attempts without a completed receipt: 0/);
  DB.db.close();
});
test('null and empty source counts are unavailable rather than fabricated zeroes', async () => {
  for (const count of [null, undefined, '']) {
    const db = { prepare() { return { bind() { return this; }, async first() { return {count}; } }; } };
    const result = await evaluateWarRoomWorkflow(db, 'cmo_review', new Date('2026-12-07T14:00:00.000Z'));
    assert.equal(result.status, 'blocked');
    assert.match(result.summary, /source unavailable/);
    assert.doesNotMatch(result.summary, /reports in the last 24 hours: 0/);
  }
});
