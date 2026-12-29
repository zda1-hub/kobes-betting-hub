const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter,once}=require('node:events');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {database,createServer,trend}=require('./server.cjs');
const {hash}=require('./lib/oauth.cjs');
const {getUser}=require('./lib/session.cjs');
const {rights,channels,parseSubscription}=require('./lib/access.cjs');
const origin='http://localhost:3000';
const gid='1215407647155683358';
const id='101010101010101010';
const env={KBH_ORIGIN:origin,COMPANION_MEMBERSHIP_SECRET:'T'.repeat(32), DISCORD_CLIENT_ID:'test-client',DISCORD_CLIENT_SECRET:'test-only'};
const msg={id:'m',channelId:'1276995106779693088',guildId:gid,createdTimestamp:Date.now(),author:{username:'tester',displayAvatarURL:()=>''},embeds:[],attachments:new Map(),content:'hello'};
function setup(t){
  const access={active:true};
  const realFetch=global.fetch;
  t.mock.method(global,'fetch',(url,opts)=>String(url).endsWith('/ops/companion-membership')
    ? Promise.resolve(Response.json(access)):realFetch(url,opts));
  const db=database(':memory:');
  const client=new EventEmitter();
  client.isReady=()=>true;
  const member={id,guild:{id:gid},user:{id,username:'tester',displayAvatarURL:()=>''},roles:{cache:new Map()},isCommunicationDisabled:()=>false};
  const cache=new Map(channels(env).map(r=>[r.id,{id:r.id,type:0,guildId:gid,name:r.name,permissionsFor:()=>({has:()=>true}),messages:{fetch:async()=>new Map([[msg.id,msg]])}}]));
  client.guilds={cache:new Map([[gid,{channels:{cache},members:{fetch:async()=>member}}]])};
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash('ticket'),id,Date.now()+60000);
  const {server,io}=createServer({db,client,env,nextHandler:(req,res)=>res.end('next')});
  t.after(()=>{io.close();db.close()});
  return {server,client,member,cache,db,access};
}

test('refuse private staff and mismatched guild, honor mutes and role restrictions',t=>{
  const {member,cache}=setup(t);
  const chat=channels(env).find(r=>r.kind==='CHAT');
  const ch=cache.get(chat.id);
  assert.equal(rights(chat,ch,member,false,true).writable,true);
  assert.equal(rights(chat,{...ch,rateLimitPerUser:30},member,false,true).writable,false);
  assert.equal(rights(chat,{...ch,name:'pick-approvals'},member,true,true).locked,true);
  assert.equal(rights(chat,{...ch,guildId:'another'},member,true,true).locked,true);
  assert.equal(rights(chat,{...ch,permissionsFor:()=>null},member,true,true).locked,true);
  assert.equal(rights({...chat,vip:true},ch,member,false,true).locked,true);
  assert.equal(rights(chat,ch,{...member,isCommunicationDisabled:()=>true},true,true).writable,false);
  assert.throws(()=>channels({FREE_WRITEUPS_CHANNEL_ID:chat.id}));
});

test('session cookie, OAuth state, board isolation, Discord membership checks and logout',async t=>{
  const {server,member,db}=setup(t);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const headers={cookie:'kbh_session=ticket',origin};
  const me=()=>fetch(base+'/api/me',{headers}).then(r=>r.json());
  const login=await fetch(base+'/auth/discord',{redirect:'manual'});
  const loc=new URL(login.headers.get('location'));
  assert.equal(loc.searchParams.get('scope'),'identify guilds.members.read');
  assert.match(login.headers.get('set-cookie'),/HttpOnly/);
  assert.equal((await fetch(base+'/auth/callback?code=bad&state=x',{redirect:'manual'})).headers.get('location'),'/?login=retry');
  assert.equal(await getUser({headers}),null);
  assert.equal((await me()).user,null);
  const vip='/api/messages?channel=1562152923725701141';
  assert.equal((await fetch(base+vip)).status,401);
  assert.equal((await fetch(base+vip,{headers})).status,401);

  member.roles.cache.set('1542668360985088070',{});
  assert.equal((await me()).user.vip,true);
  assert.equal((await getUser({headers})).admin,false);
  assert.equal((await fetch(base+'/api/messages?channel=1570287328918896680',{headers})).status,403);
  assert.equal((await fetch(base+vip,{headers})).status,200);
  member.roles.cache.clear();
  assert.equal((await fetch(base+vip,{headers})).status,401);
  assert.equal((await fetch(base+'/auth/logout',{method:'POST',headers:{...headers,origin:'https://foreign.invalid'}})).status,403);
  await fetch(base+'/auth/logout',{method:'POST',headers});
  assert.equal((await me()).user,null);
  assert.equal(db.prepare('SELECT COUNT(*) as count FROM sessions').get().count,0);
});

test('gateway events sync create, update and delete but never ingest reviews',async t=>{
  const {db,client}=setup(t);
  const fire=async(event,...args)=>{client.emit(event,...args);await new Promise(resolve=>setImmediate(resolve))};
  const rows=()=>db.prepare('SELECT body FROM synced_messages').all().map(r=>JSON.parse(r.body));
  await fire('messageCreate',{...msg,channelId:'1570287328918896680'});
  assert.equal(rows().length,0);
  await fire('messageCreate',msg);
  assert.equal(rows()[0].text,'hello');
  await fire('messageUpdate',msg,{...msg,content:'edited'});
  assert.equal(rows()[0].text,'edited');
  await fire('messageDelete',msg);
  assert.equal(rows().length,0);
});

test('push subscription endpoints are constrained to public browser services',()=>{
  const keys={auth:'a'.repeat(22),p256dh:'b'.repeat(87)};
  for(const endpoint of ['http://fcm.googleapis.com/a','https://localhost','https://fcm.googleapis.com.attacker.invalid/','https://user@fcm.googleapis.com/'])
    assert.throws(()=>parseSubscription({endpoint,keys}));
  const endpoint='https://fcm.googleapis.com/push/example';
  assert.deepEqual(parseSubscription({endpoint,keys}),{endpoint,keys});
});

test('one shared date-bound free preview cannot expose player names',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'kbh-preview-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const dir=path.join(root,'trends','blind-preview');
  await fs.mkdir(dir,{recursive:true});
  await fs.writeFile(path.join(dir,'2026-12-28.json'),JSON.stringify({hits:7,n:10,kind:'play',name:'PRIVATE'}));
  const preview=(time,vip=false)=>trend({REVIEW_QUEUE_ROOT:root},{vip},'1571285899717771365',gid,new Date(time));
  const free=await preview('2026-12-29T06:59Z');
  assert.match(free.text,/7 of 10/);assert.doesNotMatch(free.text,/PRIVATE/);
  assert.match((await preview('2026-12-29T07:00Z')).text,/no verified/);
  assert.match((await preview('2026-12-29T06:59Z',true)).url,/discord.com/);
});
test('authenticated websocket receives only authorized events and reacts to role loss',{timeout:3500},async t=>{
  const {server,member,client}=setup(t);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const connect=require('socket.io-client').io;
  const anonymous=connect(base,{transports:['websocket'],extraHeaders:{origin},reconnection:false});
  t.after(()=>anonymous.disconnect());
  await once(anonymous,'connect_error');
  const denied=connect(base,{transports:['websocket'],extraHeaders:{origin,cookie:'kbh_session=ticket'},reconnection:false});
  t.after(()=>denied.disconnect());
  await once(denied,'connect_error');
  member.roles.cache.set('1542668360985088070',{});
  const socket=connect(base,{transports:['websocket'],extraHeaders:{origin,cookie:'kbh_session=ticket'},reconnection:false});
  t.after(()=>socket.disconnect());
  await once(socket,'connect');
  const seen=[];
  socket.on('message',m=>seen.push(m.id));
  async function checkpoint(id){
    const got=once(socket,'message');
    client.emit('messageCreate',{...msg,id});
    await got;
  }
  const vip={...msg,channelId:'1562152923725701141'};

  await checkpoint('public');
  assert.deepEqual(seen,['public']);
  member.roles.cache.set('1542668360985088070',{});
  const ok=once(socket,'message');
  client.emit('messageCreate',{...vip,id:'allowed'});await ok;
  member.roles.cache.clear();
  const refresh=once(socket,'refresh'), disconnected=once(socket,'disconnect');
  client.emit('guildMemberUpdate',member,member);await refresh;
  client.emit('messageCreate',{...vip,id:'removed'});
  await disconnected;
  assert.deepEqual(seen,['public','allowed']);
});

test('VIP role alone cannot bypass blocked or expired Stripe entitlement',async t=>{
  const {server,access,member}=setup(t);
  member.roles.cache.set('1539063967878619218',{});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const headers={cookie:'kbh_session=ticket',origin};
  assert.equal((await getUser({headers})).vip,true);
  access.active=false;
  assert.equal(await getUser({headers}),null);
  for(const path of ['/api/support','/api/messages?channel=1562152923725701141','/api/trend'])
    assert.equal((await fetch(base+path,{headers})).status,401);
});

test('Discord OAuth issues a session only after a linked live Stripe check and guild role',async t=>{
  const {server,db}=setup(t);
  const flags={active:false,roles:['1539063967878619218']};
  const original=global.fetch;
  let verified=0;
  t.mock.method(global,'fetch',(url,opts)=>{
    if(String(url).startsWith('https://discord.com/api/v10/')){
      if(url.endsWith('/oauth2/token'))return Promise.resolve(Response.json({access_token:'fixture'}));
      if(url.endsWith('/users/@me'))return Promise.resolve(Response.json({id}));
      if(url.endsWith('/member'))return Promise.resolve(Response.json({user:{id},roles:flags.roles}));
      throw Error('Unknown Discord operation');
    }
    if(String(url).endsWith('/ops/companion-membership')){
      assert.equal(opts.headers.Authorization,'Bearer '+env.COMPANION_MEMBERSHIP_SECRET);
      assert.deepEqual(JSON.parse(opts.body),{op:'verify',id});
      verified++;
      return Promise.resolve(Response.json({active:flags.active}));
    }
    return original(url,opts);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const signIn=async()=>{
    const start=await original(base+'/auth/discord',{redirect:'manual'});
    const state=new URL(start.headers.get('location')).searchParams.get('state');
    return original(base+'/auth/callback?code=test&state='+state,{redirect:'manual',headers:{cookie:'kbh_state='+state}});
  };
  const count=()=>db.prepare('SELECT COUNT(*) n FROM sessions').get().n;
  const before=count();
  assert.equal((await signIn()).headers.get('location'),'/?login=vip');assert.equal(count(),before);
  flags.active=true;flags.roles=[];
  assert.equal((await signIn()).headers.get('location'),'/?login=vip');assert.equal(count(),before);
  flags.roles=['1539063967878619218'];
  assert.equal((await signIn()).headers.get('location'),'/');assert.equal(count(),before+1);
  assert.equal(verified,2);
});

test('VIP dashboard routes deny members without staff authority and revoke on Stripe block',async t=>{
  const {server,member,access}=setup(t)
  server.listen(0,'127.0.0.1');await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port+'/api/'
  const headers={cookie:'kbh_session=ticket',origin}
  const get=path=>fetch(base+path,{headers})
  assert.equal((await get('highlights')).status,401)
  member.roles.cache.set('1539063967878619218',{})
  const view=await (await get('highlights')).json()
  assert.deepEqual(view.feed,[])
  for(const field of ['events','archive','discord','items'])assert.equal(field in view,false)
  for(const path of ['operations','memberships','owner','correction'])assert.equal((await get(path)).status,403)
  assert.equal((await fetch(base+'highlights',{method:'POST',headers})).status,403)
  assert.equal((await fetch(base+'ingest',{method:'POST',headers})).status,403)
  access.active=false
  assert.equal((await get('highlights')).status,401)
  assert.equal((await get('graphic?id='+'a'.repeat(64))).status,401)
})
