import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { enqueueWarRoomRequest, runWarRoomRequests } from './war-room-requests.js';

async function setup() {
 const db=new DatabaseSync(':memory:');
 db.exec(await readFile(new URL('./migrations/008_war_room_requests.sql',import.meta.url),'utf8'));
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
