import test from 'node:test';
import assert from 'node:assert/strict';
import { __test as api } from './kobes-checkout-worker.js';
async function token(secret,id) {
 const body=Buffer.from(JSON.stringify({purpose:'admin',discordUserId:id,expiresAt:Math.floor(Date.now()/1000)+300})).toString('base64url');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return `${body}.${Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(body))).toString('hex')}`;
}
test('only an approved admin can enqueue a fixed task via the private service',async()=>{
 let calls=0; const env={DISCORD_OAUTH_STATE_SECRET:'auth-key',ADMIN_DISCORD_USER_IDS:'123456789012345678',WAR_ROOM_TASK_SECRET:'private-tasks',PUBLISHER_SERVICE:{async fetch(req){calls++;assert.equal(req.headers.get('authorization'),'Bearer private-tasks');assert.deepEqual(await req.json(),{requestId:'12f99039-1b75-4fb4-a421-0152d512db02',workflow:'cmo_review'});return Response.json({status:'queued'},{status:202})}}};
 const body={requestId:'12f99039-1b75-4fb4-a421-0152d512db02',workflow:'cmo_review',extra:'discard'};
 const request=(auth,value=body)=>new Request('https://worker.test/admin/war-room/request',{method:'POST',headers:{Authorization:`Bearer ${auth}`},body:JSON.stringify(value)});
 assert.equal((await api.adminWarRoomRequest(request('bad'),env,null)).status,401);
 assert.equal((await api.adminWarRoomRequest(request(await token('auth-key','999999999999999999')),env,null)).status,401);
 const auth=await token('auth-key','123456789012345678');
 assert.equal((await api.adminWarRoomRequest(request(auth,{...body,workflow:'publish'}),env,null)).status,400);
 const response=await api.adminWarRoomRequest(request(auth),env,null);assert.equal(response.status,202);assert.equal(calls,1);
 assert.doesNotMatch(await response.text(),/private-tasks/);
});
test('new department reviews use the same admin boundary and task-only service',async()=>{
 const received=[]; const env={DISCORD_OAUTH_STATE_SECRET:'auth-key',ADMIN_DISCORD_USER_IDS:'123456789012345678',WAR_ROOM_TASK_SECRET:'private-tasks',PUBLISHER_SERVICE:{async fetch(req){received.push(await req.json());return Response.json({status:'queued'},{status:202})}}};
 const auth=await token('auth-key','123456789012345678');
 for(const workflow of ['technology_review','sports_review','integrity_review','experience_review','executive_review','leads_review','competitor_review','business_review','acquisition_review']){
  const req=new Request('https://worker.test/admin/war-room/request',{method:'POST',headers:{Authorization:`Bearer ${auth}`},body:JSON.stringify({requestId:crypto.randomUUID(),workflow})});
  assert.equal((await api.adminWarRoomRequest(req,env,null)).status,202);
 }
 assert.deepEqual(received.map(row=>row.workflow),['technology_review','sports_review','integrity_review','experience_review','executive_review','leads_review','competitor_review','business_review','acquisition_review']);
});
