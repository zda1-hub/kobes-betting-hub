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
 db.exec(await readFile(new URL('./migrations/011_war_room_delegations.sql',import.meta.url),'utf8'));
 db.exec(await readFile(new URL('./migrations/012_war_room_leads_review.sql',import.meta.url),'utf8'));
 db.exec(await readFile(new URL('./migrations/013_war_room_industry_review.sql',import.meta.url),'utf8'));
 db.exec(await readFile(new URL('./migrations/014_war_room_acquisition_review.sql',import.meta.url),'utf8'));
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
 CREATE TABLE instagram_story_deliveries(state TEXT,last_error TEXT);
   CREATE TABLE posted_log(platform TEXT,status TEXT,posted_at TEXT,claimed_at TEXT);
   INSERT INTO calendar_posts VALUES ('2026-12-07T18:00:00.000Z','held','held');
   INSERT INTO instagram_reel_deliveries VALUES ('pending','provider error');
   INSERT INTO instagram_story_deliveries VALUES ('held','private provider detail'),('published',NULL);
   INSERT INTO posted_log VALUES ('discord','posted','2026-12-07T18:00:00.000Z','2026-12-07T18:00:00.000Z'),('discord','skipped',NULL,'2026-12-07T18:00:00.000Z'),('x','posted','2026-12-07T18:00:00.000Z','2026-12-07T18:00:00.000Z');`);
 const types=['production_review','distribution_review','community_review'];
 for (let i=0;i<types.length;i++) assert.equal((await enqueueWarRoomRequest(DB,{requestId:`10000000-0000-4000-8000-${String(i).padStart(12,'0')}`,workflow:types[i]})).status,'queued');
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'));
 const rows=DB.db.prepare('SELECT workflow,status,summary FROM war_room_requests ORDER BY workflow').all();
 assert.equal(rows.length,3); assert.equal(rows.find(row=>row.workflow==='production_review').status,'blocked');
 assert.equal(rows.find(row=>row.workflow==='distribution_review').status,'blocked');
 assert.equal(rows.find(row=>row.workflow==='community_review').status,'completed');
 assert.match(rows.find(row=>row.workflow==='production_review').summary,/held X calendar items: 1/);
 assert.match(rows.find(row=>row.workflow==='production_review').summary,/historical records; held items are not approval to publish/);
 assert.match(rows.find(row=>row.workflow==='distribution_review').summary,/Reel deliveries with errors: 1/i);
 assert.match(rows.find(row=>row.workflow==='distribution_review').summary,/Free Pick Story deliveries with errors: 1/i);
 assert.match(rows.find(row=>row.workflow==='distribution_review').summary,/Held items require review before any retry/);
 assert.match(rows.find(row=>row.workflow==='distribution_review').summary,/older Reels and Stories are not automatically eligible for backfill/);
 assert.match(rows.find(row=>row.workflow==='community_review').summary,/Discord truck posts skipped: 1/);
 assert.match(rows.find(row=>row.workflow==='community_review').summary,/posts recorded in the last 24 hours: 1/);
 assert.doesNotMatch(JSON.stringify(rows),/provider error/);
 DB.db.close();
});
test('Discord community review escalates old uncompleted claims without guessing delivery',async()=>{
 const DB=await setup();
 DB.db.exec(`CREATE TABLE posted_log(platform TEXT,status TEXT,posted_at TEXT,claimed_at TEXT,detail TEXT);
 INSERT INTO posted_log VALUES ('discord','claimed',NULL,'2026-12-05T18:00:00.000Z','private text'),('discord','claimed',NULL,'2026-12-07T18:30:00.000Z','private text'),('x','claimed',NULL,'2026-12-05T18:00:00.000Z','private text');`);
 await enqueueWarRoomRequest(DB,{requestId:'11000000-0000-4000-8000-000000000000',workflow:'community_review'});
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'));
 const row=DB.db.prepare('SELECT status,summary FROM war_room_requests').get();
 assert.equal(row.status,'blocked'); assert.match(row.summary,/completion receipt for over 24 hours: 1/);
 assert.match(row.summary,/Owner attention: Discord truck claims/); assert.match(row.summary,/do not establish whether a Discord message was sent/);
 assert.match(row.summary,/Do not automatically retry/); assert.doesNotMatch(row.summary,/private text/); DB.db.close();
});
test('new department checks use aggregate observed data without exposing sensitive records',async()=>{
 const DB=await setup();
 DB.db.exec(`CREATE TABLE x_api_call_audit(occurred_at TEXT,outcome TEXT,endpoint_class TEXT);
   CREATE TABLE trends_college_refresh_attempt(sport TEXT,game_date TEXT,attempted_at TEXT);
   CREATE TABLE trends_college_refresh(sport TEXT,game_date TEXT,checked_at TEXT);
   CREATE TABLE trends_college_cooldown(sport TEXT,observed_at TEXT,until_at TEXT);
   CREATE TABLE wall_abuse_flags(created_at TEXT,customer_id TEXT);
   INSERT INTO x_api_call_audit VALUES ('2026-12-07T18:00:00.000Z','HTTP_ERROR','private endpoint');
   INSERT INTO trends_college_refresh_attempt VALUES ('cbb','2026-12-06','2026-12-07T18:00:00.000Z');
   INSERT INTO trends_college_refresh VALUES ('cbb','2026-12-06','2026-12-07T18:15:00.000Z');
   INSERT INTO wall_abuse_flags VALUES ('2026-12-07T18:00:00.000Z','private customer');`);
 const types=['technology_review','sports_review','integrity_review'];
 for(let i=0;i<types.length;i++) assert.equal((await enqueueWarRoomRequest(DB,{requestId:`20000000-0000-4000-8000-${String(i).padStart(12,'0')}`,workflow:types[i]})).status,'queued');
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'));
 const rows=DB.db.prepare('SELECT workflow,status,summary FROM war_room_requests').all();
 assert.equal(rows.length,3); assert.equal(rows.find(r=>r.workflow==='technology_review').status,'blocked');
 assert.equal(rows.find(r=>r.workflow==='integrity_review').status,'blocked');
 assert.equal(rows.find(r=>r.workflow==='sports_review').status,'completed');
 assert.match(rows.find(r=>r.workflow==='technology_review').summary,/errors in the last 24 hours: 1/);
 assert.match(rows.find(r=>r.workflow==='sports_review').summary,/refresh attempts in the last 24 hours: 1/);
 assert.match(rows.find(r=>r.workflow==='sports_review').summary,/completed college data refreshes in the last 24 hours: 1/);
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
 DB.db.exec(`CREATE TABLE free_pick_email_outbox(status TEXT,email TEXT,created_at TEXT,attempts INTEGER DEFAULT 0); CREATE TABLE free_pick_email_receipts(accepted_at TEXT,provider_message_id TEXT);
 INSERT INTO free_pick_email_outbox VALUES ('pending','private@example.com','2026-12-07T18:00:00.000Z',1),('sent','other@example.com','2026-12-07T18:00:00.000Z',1);
 INSERT INTO free_pick_email_receipts VALUES ('2026-12-07T18:00:00.000Z','private-provider-id');`);
 assert.equal((await enqueueWarRoomRequest(DB,{requestId:'30000000-0000-4000-8000-000000000000',workflow:'experience_review'})).status,'queued');
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'));
 const row=DB.db.prepare('SELECT status,summary FROM war_room_requests').get();
 assert.equal(row.status,'completed'); assert.match(row.summary,/awaiting delivery: 1/); assert.match(row.summary,/accepted in the last 24 hours: 1/); assert.match(row.summary,/previous delivery attempt: 1/); assert.match(row.summary,/does not confirm inbox delivery/);
 assert.doesNotMatch(row.summary,/example.com|private-provider/); DB.db.close();
});

test('stale delivery backlog escalates without exposing an address',async()=>{
 const DB=await setup();
 DB.db.exec(`CREATE TABLE free_pick_email_outbox(status TEXT,email TEXT,created_at TEXT,attempts INTEGER DEFAULT 0); CREATE TABLE free_pick_email_receipts(accepted_at TEXT);
 INSERT INTO free_pick_email_outbox VALUES ('pending','private@example.com','2026-12-05T18:00:00.000Z',1);`);
 await enqueueWarRoomRequest(DB,{requestId:'40000000-0000-4000-8000-000000000000',workflow:'experience_review'});
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'));
 const row=DB.db.prepare('SELECT status,summary FROM war_room_requests').get();
 assert.equal(row.status,'blocked'); assert.match(row.summary,/Owner attention: Free Pick emails awaiting delivery for over 24 hours/);
 assert.doesNotMatch(row.summary,/example.com/); DB.db.close();
});

test('executive review executes thirteen fixed reviews and records each real result',async()=>{
 const DB=await setup();
 DB.db.exec(`CREATE TABLE instagram_reel_deliveries(state TEXT,last_error TEXT);
 CREATE TABLE instagram_story_deliveries(state TEXT,last_error TEXT);
 CREATE TABLE posted_log(platform TEXT,status TEXT,posted_at TEXT,claimed_at TEXT);
 CREATE TABLE x_api_call_audit(occurred_at TEXT,outcome TEXT);
 CREATE TABLE trends_college_refresh_attempt(sport TEXT,game_date TEXT,attempted_at TEXT);
 CREATE TABLE trends_college_refresh(sport TEXT,game_date TEXT,checked_at TEXT);
 CREATE TABLE trends_college_cooldown(sport TEXT,observed_at TEXT,until_at TEXT);
 CREATE TABLE wall_abuse_flags(created_at TEXT);
 CREATE TABLE free_pick_email_outbox(status TEXT,created_at TEXT,attempts INTEGER DEFAULT 0);
 CREATE TABLE free_pick_email_receipts(accepted_at TEXT);
 CREATE TABLE free_pick_gate_events(event TEXT,occurred_at TEXT,source TEXT);
 INSERT INTO approved_posts VALUES ('approved');`);
 const id='50000000-0000-4000-8000-000000000000';
 assert.equal((await enqueueWarRoomRequest(DB,{requestId:id,workflow:'executive_review'})).status,'queued');
 await runWarRoomRequests({DB,WAR_ROOM_FETCH:async()=>new Response('<html>Discord VIP</html>',{headers:{'content-type':'text/html'}})},Date.parse('2026-12-07T19:00:00Z'));
 let parent=DB.db.prepare('SELECT status,summary FROM war_room_requests WHERE id=?').get(id);
 let children=DB.db.prepare('SELECT * FROM war_room_delegations WHERE parent_id=?').all(id);
 assert.equal(parent.status,'completed'); assert.match(parent.summary,/13 checks completed; 0 need owner attention/);
 assert.equal(children.length,13); assert.ok(children.every(row=>row.status==='completed'));
 assert.match(children.find(row=>row.workflow==='publisher_review').summary,/held or failed X: 0/);
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:05:00Z'));
 assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM war_room_delegations').get().n,13); DB.db.close();
});
test('executive review reports blocked departments when sources are missing',async()=>{
 const DB=await setup(), id='60000000-0000-4000-8000-000000000000';
 await enqueueWarRoomRequest(DB,{requestId:id,workflow:'executive_review'});
 await runWarRoomRequests({DB,WAR_ROOM_FETCH:async()=>new Response('<html>community</html>',{headers:{'content-type':'text/html'}})},Date.parse('2026-12-07T19:00:00Z'));
 const parent=DB.db.prepare('SELECT status,summary FROM war_room_requests WHERE id=?').get(id);
 const children=DB.db.prepare('SELECT * FROM war_room_delegations WHERE parent_id=?').all(id);
 assert.equal(parent.status,'blocked'); assert.equal(children.length,13);
 assert.ok(children.some(row=>row.status==='blocked' && row.summary.includes('source unavailable')));
 assert.ok(children.some(row=>row.status==='completed')); DB.db.close();
});
test('a replaced parent lease prevents an old executive attempt completing a child',async()=>{
 const DB=await setup(), id='70000000-0000-4000-8000-000000000000';
 await enqueueWarRoomRequest(DB,{requestId:id,workflow:'executive_review'});
 const prepare=DB.prepare; let replaced=false;
 DB.prepare=sql=>{
   const stmt=prepare(sql);
   if (!replaced && sql.includes('SELECT COUNT(*) AS count FROM approved_posts')) {
     replaced=true;
     DB.db.prepare("UPDATE war_room_requests SET lease_token='replacement' WHERE id=?").run(id);
   }
   return stmt;
 };
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'));
 const parent=DB.db.prepare('SELECT status,lease_token FROM war_room_requests WHERE id=?').get(id);
 const child=DB.db.prepare('SELECT status FROM war_room_delegations WHERE parent_id=?').get(id);
 assert.equal(parent.status,'running'); assert.equal(parent.lease_token,'replacement'); assert.equal(child.status,'running');
 DB.prepare=prepare;
 await runWarRoomRequests({DB,WAR_ROOM_FETCH:async()=>new Response('<html>community</html>',{headers:{'content-type':'text/html'}})},Date.parse('2026-12-07T19:20:00Z'));
 assert.equal(DB.db.prepare('SELECT status FROM war_room_requests WHERE id=?').get(id).status,'blocked');
 assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM war_room_delegations WHERE parent_id=?').get(id).n,13);
 DB.db.close();
});

test('lead activity review counts recorded events without claiming paid memberships',async()=>{
 const DB=await setup(), id='80000000-0000-4000-8000-000000000000';
 DB.db.exec(`CREATE TABLE free_pick_gate_events(event TEXT,occurred_at TEXT,session_id TEXT);
 INSERT INTO free_pick_gate_events VALUES ('form_view','2026-12-07T18:00:00.000Z','private-session'),('submit_success','2026-12-07T18:00:00.000Z','private-session');`);
 await enqueueWarRoomRequest(DB,{requestId:id,workflow:'leads_review'});
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'));
 const row=DB.db.prepare('SELECT status,summary FROM war_room_requests WHERE id=?').get(id);
 assert.equal(row.status,'completed'); assert.match(row.summary,/not unique people.*: 1/);
 assert.match(row.summary,/not paid memberships.*: 1/); assert.doesNotMatch(row.summary,/private-session/); DB.db.close();
});
test('lead and peer allowlist migration preserves a parent and its child receipts',async()=>{
 const db=new DatabaseSync(':memory:');
 for(const file of ['008_war_room_requests.sql','009_war_room_more_reviews.sql','010_war_room_experience_review.sql','011_war_room_delegations.sql'])
  db.exec(await readFile(new URL('./migrations/'+file,import.meta.url),'utf8'));
 db.exec("INSERT INTO war_room_requests VALUES ('a','executive_review','Executive AI Management','running','2026-12-08','2026-12-08',NULL,'lease',NULL)");
 db.exec("INSERT INTO war_room_delegations VALUES ('a','cmo_review','Executive AI Management','completed','2026-12-08','2026-12-08','lease','actual result')");
 db.exec(await readFile(new URL('./migrations/012_war_room_leads_review.sql',import.meta.url),'utf8'));
 assert.equal(db.prepare("SELECT lease_token FROM war_room_requests WHERE id='a'").get().lease_token,'lease');
 assert.equal(db.prepare("SELECT summary FROM war_room_delegations WHERE parent_id='a'").get().summary,'actual result');
 db.exec("INSERT INTO war_room_requests(id,workflow,department,status,created_at) VALUES ('b','competitor_review','Competitor Intelligence','queued','2026-12-08')");
 db.close();
});
test('immediate execution only claims the newly authorized request',async()=>{
 const DB=await setup(), first='90000000-0000-4000-8000-000000000000', second='90000000-0000-4000-8000-000000000001';
 await enqueueWarRoomRequest(DB,{requestId:first,workflow:'cmo_review'});
 await enqueueWarRoomRequest(DB,{requestId:second,workflow:'cmo_review'});
 await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'),second);
 assert.equal(DB.db.prepare('SELECT status FROM war_room_requests WHERE id=?').get(first).status,'queued');
 assert.equal(DB.db.prepare('SELECT status FROM war_room_requests WHERE id=?').get(second).status,'completed'); DB.db.close();
});

test('acquisition review reports source events without claiming advertising spend or paid conversions',async()=>{
 const DB=await setup(),id='a0000000-0000-4000-8000-000000000000';
 DB.db.exec(`CREATE TABLE free_pick_gate_events(event TEXT,occurred_at TEXT,source TEXT,session_id TEXT);
 INSERT INTO free_pick_gate_events VALUES ('form_view','2026-12-07T18:00:00.000Z','x','private-session'),('form_view','2026-12-07T18:00:00.000Z','google','other');`);
 await enqueueWarRoomRequest(DB,{requestId:id,workflow:'acquisition_review'}); await runWarRoomRequests({DB},Date.parse('2026-12-07T19:00:00Z'));
 const row=DB.db.prepare('SELECT status,summary FROM war_room_requests WHERE id=?').get(id);
 assert.equal(row.status,'completed'); assert.match(row.summary,/labeled X in the last 24 hours: 1/); assert.match(row.summary,/labeled Google in the last 24 hours: 1/);
 assert.match(row.summary,/not proof of paid advertising/); assert.doesNotMatch(row.summary,/private-session/); DB.db.close();
});
