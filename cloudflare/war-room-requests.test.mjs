import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { enqueueWarRoomRequest, runWarRoomRequests } from './war-room-requests.js';

async function setup() {
 const db=new DatabaseSync(':memory:');
 db.exec(await readFile(new URL('./migrations/008_war_room_requests.sql',import.meta.url),'utf8'));
 db.exec(await readFile(new URL('./migrations/009_war_room_more_reviews.sql',import.meta.url),'utf8'));
 db.exec(await readFile(new URL('./migrations/010_war_room_experience_review.sql',import.meta.url),'utf8'));
 db.exec(`CREATE TABLE calendar_posts(scheduled_at TEXT,x_state TEXT,ig_state TEXT); CREATE TABLE approved_posts(status TEXT); CREATE TABLE war_room_agent_reports(agent TEXT,occurred_at TEXT);`);
 const wrap=(sql,args=[])=>({ bind(...a){return wrap(sql,a)}, async run(){return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}}}, async first(){return db.prepare(sql).get(...args)||null}, async all(){return {results:db.prepare(sql).all(...args)}} });
 return {db,prepare:sql=>wrap(sql)};
}
test('only fixed workflows enter the queue; duplicate and conflicting requests are safe',async()=>{
 const DB=await setup(), id='12f99039-1b75-4fb4-a421-0152d512db02';
 assert.equal((await enqueueWarRoomRequest(DB,{requestId:id,workflow:'post_to_x'})).status,'invalid');
 assert.equal((await enqueueWarRoomRequest(DB,{requestId:id,workflow:'cmo_review'})).status,'queued');
 assert.equal((await enqueueWarRoomRequest(DB,{requestId:id,workflow:'cmo_review'})).status,'duplicate');
 assert.equal((await enqueueWarRoomRequest(DB,{requestId:id,workflow:'publisher_review'})).status,'conflict');
 await runWarRoomRequests({DB},Date.now());
 const row=DB.db.prepare('SELECT status,summary FROM war_room_requests').get();
 assert.equal(row.status,'completed'); assert.match(row.summary,/CMO reports in the last 24 hours: 0/);
 DB.db.close();
});
test('queue capacity is enforced without saving arbitrary request text',async()=>{
 const DB=await setup();
 for(let i=0;i<25;i++) { const id=`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`; assert.equal((await enqueueWarRoomRequest(DB,{requestId:id,workflow:'cmo_review',message:'private draft'})).status,'queued'); }
 assert.equal((await enqueueWarRoomRequest(DB,{requestId:'00000000-0000-4000-8000-000000000026',workflow:'cmo_review'})).status,'full');
 assert.doesNotMatch(JSON.stringify(DB.db.prepare('SELECT * FROM war_room_requests').all()),/private draft/);
 DB.db.close();
});
test('production, Reel, and Discord reviews report only their actual source records',async()=>{
 const DB=await setup();
 DB.db.exec(`CREATE TABLE instagram_reel_deliveries(state TEXT,last_error TEXT);
   CREATE TABLE posted_log(platform TEXT,status TEXT);
   INSERT INTO calendar_posts VALUES ('2026-12-07T18:00:00.000Z','held','held');
   INSERT INTO instagram_reel_deliveries VALUES ('pending','provider error');
   INSERT INTO posted_log VALUES ('discord','posted'),('discord','skipped'),('x','posted');`);
 const types=['production_review','distribution_review','community_review'];
 for (let i=0;i<types.length;i++) assert.equal((await enqueueWarRoomRequest(DB,{requestId:`10000000-0000-4000-8000-${String(i).padStart(12,'0')}`,workflow:types[i]})).status,'queued');
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'));
 const rows=DB.db.prepare('SELECT workflow,status,summary FROM war_room_requests ORDER BY workflow').all();
 assert.equal(rows.length,3); assert.ok(rows.every(row=>row.status==='completed'));
 assert.match(rows.find(row=>row.workflow==='production_review').summary,/held X calendar items: 1/);
 assert.match(rows.find(row=>row.workflow==='distribution_review').summary,/Reel deliveries with errors: 1/);
 assert.match(rows.find(row=>row.workflow==='community_review').summary,/Discord truck posts skipped: 1/);
 assert.doesNotMatch(JSON.stringify(rows),/provider error/);
 DB.db.close();
});
test('new department checks use aggregate observed data without exposing sensitive records',async()=>{
 const DB=await setup();
 DB.db.exec(`CREATE TABLE x_api_call_audit(occurred_at TEXT,outcome TEXT,endpoint_class TEXT);
   CREATE TABLE trends_college_refresh_attempt(attempted_at TEXT);
   CREATE TABLE wall_abuse_flags(created_at TEXT,customer_id TEXT);
   INSERT INTO x_api_call_audit VALUES ('2026-12-07T18:00:00.000Z','HTTP_ERROR','private endpoint');
   INSERT INTO trends_college_refresh_attempt VALUES ('2026-12-07T18:00:00.000Z');
   INSERT INTO wall_abuse_flags VALUES ('2026-12-07T18:00:00.000Z','private customer');`);
 const types=['technology_review','sports_review','integrity_review'];
 for(let i=0;i<types.length;i++) assert.equal((await enqueueWarRoomRequest(DB,{requestId:`20000000-0000-4000-8000-${String(i).padStart(12,'0')}`,workflow:types[i]})).status,'queued');
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'));
 const rows=DB.db.prepare('SELECT workflow,status,summary FROM war_room_requests').all();
 assert.equal(rows.length,3); assert.ok(rows.every(r=>r.status==='completed'));
 assert.match(rows.find(r=>r.workflow==='technology_review').summary,/errors in the last 24 hours: 1/);
 assert.match(rows.find(r=>r.workflow==='sports_review').summary,/refresh attempts in the last 24 hours: 1/);
 assert.match(rows.find(r=>r.workflow==='integrity_review').summary,/flags in the last 24 hours: 1/);
 assert.doesNotMatch(JSON.stringify(rows),/private endpoint|private customer/); DB.db.close();
});
test('allowlist migration preserves queued and completed requests and their leases',async()=>{
 const db=new DatabaseSync(':memory:');
 db.exec(await readFile(new URL('./migrations/008_war_room_requests.sql',import.meta.url),'utf8'));
 db.exec("INSERT INTO war_room_requests VALUES ('a','cmo_review','Executive AI Management','running','2026-12-06','2026-12-07',NULL,'lease',NULL)");
 db.exec(await readFile(new URL('./migrations/009_war_room_more_reviews.sql',import.meta.url),'utf8'));
 assert.deepEqual({...db.prepare('SELECT id,workflow,status,lease_token FROM war_room_requests').get()},{id:'a',workflow:'cmo_review',status:'running',lease_token:'lease'});
 db.exec("INSERT INTO war_room_requests(id,workflow,department,status,created_at) VALUES ('b','sports_review','Sports Intelligence','queued','2026-12-07')");
 db.exec(await readFile(new URL('./migrations/010_war_room_experience_review.sql',import.meta.url),'utf8'));
 assert.equal(db.prepare('SELECT COUNT(*) AS count FROM war_room_requests').get().count,2);
 assert.equal(db.prepare("SELECT lease_token FROM war_room_requests WHERE id='a'").get().lease_token,'lease');
 db.exec("INSERT INTO war_room_requests(id,workflow,department,status,created_at) VALUES ('c','experience_review','Customer Experience','queued','2026-12-07')"); db.close();
});

test('customer experience review reports delivery aggregates and never email addresses',async()=>{
 const DB=await setup();
 DB.db.exec(`CREATE TABLE free_pick_email_outbox(status TEXT,email TEXT,created_at TEXT); CREATE TABLE free_pick_email_receipts(accepted_at TEXT,provider_message_id TEXT);
 INSERT INTO free_pick_email_outbox VALUES ('pending','private@example.com','2026-12-07T18:00:00.000Z'),('sent','other@example.com','2026-12-07T18:00:00.000Z');
 INSERT INTO free_pick_email_receipts VALUES ('2026-12-07T18:00:00.000Z','private-provider-id');`);
 assert.equal((await enqueueWarRoomRequest(DB,{requestId:'30000000-0000-4000-8000-000000000000',workflow:'experience_review'})).status,'queued');
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'));
 const row=DB.db.prepare('SELECT status,summary FROM war_room_requests').get();
 assert.equal(row.status,'completed'); assert.match(row.summary,/awaiting delivery: 1/); assert.match(row.summary,/accepted in the last 24 hours: 1/);
 assert.doesNotMatch(row.summary,/example.com|private-provider/); DB.db.close();
});

test('stale delivery backlog escalates without exposing an address',async()=>{
 const DB=await setup();
 DB.db.exec(`CREATE TABLE free_pick_email_outbox(status TEXT,email TEXT,created_at TEXT); CREATE TABLE free_pick_email_receipts(accepted_at TEXT);
 INSERT INTO free_pick_email_outbox VALUES ('pending','private@example.com','2026-12-05T18:00:00.000Z');`);
 await enqueueWarRoomRequest(DB,{requestId:'40000000-0000-4000-8000-000000000000',workflow:'experience_review'});
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'));
 const row=DB.db.prepare('SELECT status,summary FROM war_room_requests').get();
 assert.equal(row.status,'blocked'); assert.match(row.summary,/Owner attention: Free Pick emails awaiting delivery for over 24 hours/);
 assert.doesNotMatch(row.summary,/example.com/); DB.db.close();
});
