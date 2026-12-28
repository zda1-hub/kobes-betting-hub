'use strict';
const path=require('node:path');
const fs=require('node:fs');
const http=require('node:http');
const {DatabaseSync}=require('node:sqlite');
const {Client,GatewayIntentBits:G,Partials}=require('discord.js');
const {Server}=require('socket.io');
const {channels,parseSubscription}=require('./lib/access.cjs');
const {install}=require('./lib/session.cjs');
const {createAuth}=require('./lib/oauth.cjs');
const {createSync}=require('./lib/sync.cjs');
const {loadEnvConfig}=require('@next/env');
const routes=new Set(['/api/correction','/api/operations','/api/highlights','/api/graphic','/api/ingest','/api/memberships','/api/support','/api/owner','/auth/discord','/auth/callback','/auth/logout','/api/me','/api/messages','/api/push','/api/trend']);

function database(file){
  if(file!==':memory:')fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const db=new DatabaseSync(file);
  db.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
  return db;
}

async function json(req,limit=12288){
  if(req.headers['content-type']?.split(';')[0]!=='application/json')throw Error('Expected JSON');
  const body=[];let total=0;
  for await (const chunk of req){
    total+=chunk.length;if(total>limit)throw Error('Too large');
    body.push(chunk);
  }
  return JSON.parse(Buffer.concat(body).toString());
}

async function trend(env,user,id,guild,now=new Date()){
  const url='https://discord.com/channels/'+guild+'/'+id;
  if(user.vip)return {text:'open /prop in discord to search available stats and compare lines.',url};
  let text='no verified trend yet. check back later.';
  const root=env.REVIEW_QUEUE_ROOT||env.X_REVIEW_QUEUE_PATH||(env.EDITORIAL_DIR&&path.resolve(env.EDITORIAL_DIR,'../x-review-queue'));
  if(root){
    const date=new Date(now.getTime()-7*3600000).toISOString().slice(0,10);
    try{
      const {kind,hits,n}=JSON.parse(await fs.promises.readFile(path.join(root,'trends','blind-preview',date+'.json'),'utf8'));
      if(['play','source'].includes(kind)&&Number.isInteger(hits)&&Number.isInteger(n)&&hits>=0&&n>=6&&hits<=n&&n<=30){
        const label=kind==='play'?'one play on today’s board':'one source’s last '+n+' graded plays';
        text='today’s free look • '+label+'\n'+hits+' of '+n+' hit ('+Math.round(100*hits/n)+'%). new one tomorrow.';
      }
    }catch(e){if(e.code!=='ENOENT')console.warn('Trend data not available')}
  }
  return {text:text+'\nwant vip writeups and unlimited trend searches? try vip free for 2 days',url:'https://kobesbettinghub.com/'};
}

function createServer({nextHandler,env=process.env,db,client}){
  const origin=new URL(env.KBH_ORIGIN||'http://localhost:3000').origin;
  if(!origin.startsWith('https://')&&!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))throw Error('HTTPS required');
  const guild=env.DISCORD_GUILD_ID||'1215407647155683358';
  const rules=channels(env);
  const auth=createAuth({db,client,guild,origin,env});
  install(auth.identity);
  const server=http.createServer((req,res)=>{
    route(req,res).catch(()=>{
      if(res.headersSent)return res.end();
      res.writeHead(503,{'Cache-Control':'no-store','Content-Type':'application/json'});
      res.end(JSON.stringify({error:'Service unavailable. Check Discord membership and retry.'}));
    });
  });
  const io=new Server(server,{allowRequest:(req,cb)=>cb(null,req.headers.origin===origin ||
    (!req.headers.origin&&req.headers['sec-fetch-site']==='same-origin')),serveClient:false});
  const sync=createSync({db,client,guild,auth,io,rules,env});
  const corrections=require('./lib/correction.cjs').corrections({db,env,guild});
  const ops=require('./lib/operations.cjs').createOperations({db,io,env,sync});
  const highlights=require('./lib/highlights.cjs').highlights({db,io,env,guild});
  server.once('close',()=>{ops.stop();highlights.stop()});
  const desk=require('./lib/help.cjs').help({db,io,env,sync,guild,client,rules});
  server.once('close',desk.stop);
  const cleanup=()=>{
    auth.prune();
    db.prepare('DELETE FROM synced_messages WHERE created_at<?').run(Date.now()-30*86400000);
  };
  cleanup();
  const timer=setInterval(cleanup,3600000);
  timer.unref();
  server.once('close',()=>clearInterval(timer));

  async function route(req,res){
    const url=new URL(req.url,origin), p=url.pathname;
    if(!routes.has(p))return nextHandler(req,res);
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    function send(status,data){
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(data));
    }
    const error=(status,message)=>send(status,{error:message});
    if(p==='/api/ingest'){
      const token=env.VIP_FEED_TOKEN||'';
      const expected=Buffer.from('Bearer '+token),provided=Buffer.from(req.headers.authorization||'');
      if(req.method!=='POST'||token.length<32||expected.length!==provided.length||
        !require('node:crypto').timingSafeEqual(expected,provided))return error(403,'Private feed');
      try{return send(200,highlights.ingest(await json(req,8*1024*1024)))}
      catch{return error(400,'Check snapshot, publication dates and image.')}
    }
    if(req.method!=='GET'&&req.headers.origin!==origin)return error(403,'Same origin required');
    if(p==='/auth/logout'&&req.method==='POST'){
      auth.logout(req,res);return send(200,{ok:true});
    }
    if(p.startsWith('/auth/')){
      if(req.method!=='GET')return error(405,'Unsupported method');
      if(!auth.ready())return error(503,'Discord sign in is not configured or the bot is offline.');
      if(p==='/auth/discord')return auth.begin(res);
      try{return await auth.callbackLogin(url,req,res)}
      catch{return res.writeHead(303,{Location:'/?login=retry'}).end()}
    }
    const a=await auth.identity(req);
    if(p==='/api/me'&&req.method==='GET'){
      return send(200,{user:a?{...a.user,owner:a.user.id===desk.owner}:null,supportReady:Boolean(desk.owner),channels:a?rules.map(r=>({id:r.id,name:r.name,...sync.perms(r,a)})):[],
        vapidKey:a&&sync.pushReady?env.VAPID_PUBLIC_KEY:'',ready:auth.ready()});
    }
    if(!a)return error(401,'Sign in with Discord');
    if(p==='/api/graphic'&&req.method==='GET'){
      const png=highlights.image(url.searchParams.get('id'),a.user.admin);
      if(!png)return error(404,'Graphic unavailable');
      res.writeHead(200,{'Content-Type':'image/png'});return res.end(png);
    }
    if(p==='/api/highlights'&&req.method==='GET'){
      const view=highlights.list(a.user.admin);
      if(a.user.admin)view.connected=client.isReady();
      return send(200,view);
    }
    if(['/api/correction','/api/operations','/api/highlights','/api/memberships'].includes(p)){
      if(!a.user.admin)return error(403,'Team only');
      if(!['GET','POST'].includes(req.method))return error(405,'Method unavailable');
      const data=req.method==='POST'?await json(req):{};
      if(p==='/api/correction'){
        try{return send(200,req.method==='GET'?corrections.list(a.user):await corrections.request(a.user,data))}
        catch{return error(400,'Check winner, official evidence and correction note.')}
      }
      if(p==='/api/operations')return ops.route(a.user,data,send);
      if(p==='/api/memberships'){
        if(req.method==='GET')return send(200,await auth.memberships({op:'summary',actor:a.user.id}));
        if(data?.op!=='repair'||!/^\d{17,20}$/.test(data.id))return error(400,'Check Discord ID');
        return send(200,await auth.memberships({op:'repair',actor:a.user.id,id:data.id}));
      }
      try{highlights.act(data,a.user.id);return send(200,{ok:true})}
      catch{return error(400,'Check action and winner ID')}
    }
    if(p==='/api/support'||p==='/api/owner'){
      if(p==='/api/owner'&&a.user.id!==desk.owner)return error(403,'Private.');
      if(!['GET','POST'].includes(req.method))return error(405,'Unsupported method');
      let data;
      try{data=req.method==='GET'?{id:url.searchParams.get('id')}:await json(req)}
      catch{return error(400,'Invalid body')}
      if(!data||typeof data!=='object')return error(400,'Invalid request');
      return p==='/api/owner'?desk.command(a.user,data,send):desk.support(a.user,data,send);
    }
    if(p==='/api/messages'){
      const data=req.method==='POST'?await json(req):null;
      const r=sync.find(data?.channel||url.searchParams.get('channel'));
      if(!r||r.kind==='TREND'||!sync.allowed(r,a))return error(403,'Channel unavailable');
      if(req.method==='GET')return send(200,{messages:await sync.history(r)});
      if(req.method==='POST'){
        const status=await sync.relay(r,a,data.text);
        return status===200?send(200,{ok:true}):error(status,status===429?'Wait a few seconds.':'Message not permitted.');
      }
    }
    if(p==='/api/push'){
      if(req.method==='DELETE'){
        db.prepare('DELETE FROM push_subscriptions WHERE user_id=?').run(a.user.id);
        return send(200,{ok:true});
      }
      if(req.method==='POST'){
        if(!sync.pushReady)return error(503,'App notifications are not configured');
        let subscription;
        try{subscription=parseSubscription(await json(req))}catch{return error(400,'Invalid subscription')}
        db.prepare('INSERT OR REPLACE INTO push_subscriptions VALUES(?,?,?,?)')
          .run(subscription.endpoint,a.user.id,JSON.stringify(subscription),Date.now());
        return send(200,{ok:true});
      }
    }
    if(p==='/api/trend'&&req.method==='GET'){
      const r=rules.find(x=>x.kind==='TREND');
      if(!r||!sync.allowed(r,a))return error(403,'Trend search unavailable');
      if(!a.user.vip&&desk.setting('preview')==='off')return send(200,{text:'free previews are paused. try vip free for 2 days',url:desk.setting('trial')||'https://kobesbettinghub.com/'});
      return send(200,await trend(env,a.user,r.id,guild));
    }
    return error(405,'Unsupported method');
  }
  return {server,io};
}

async function main(){
  const dev=process.env.NODE_ENV!=='production';
  loadEnvConfig(__dirname,dev);
  const env=process.env;
  const port=Number(env.PORT||3000),hostname=env.HOSTNAME_BIND||'127.0.0.1';
  const app=require('next')({dev,dir:__dirname,hostname,port});
  await app.prepare();
  const db=database(env.KBH_DB||path.join(__dirname,'.data','companion.sqlite'));
  const client=new Client({intents:[G.Guilds,G.GuildMembers,G.GuildMessages,G.MessageContent],partials:[Partials.Message]});
  client.on('error',()=>console.warn('Discord connection interrupted'));
  const {server}=createServer({nextHandler:app.getRequestHandler(),db,client});
  if(env.DISCORD_TOKEN)await client.login(env.DISCORD_TOKEN);
  server.listen(port,hostname,()=>console.log('Companion listening on '+hostname+':'+port));
}
if(require.main===module)main().catch(e=>{console.error('Companion startup failed:',e.code||e.name);process.exit(1)});
module.exports={createServer,database,trend};
