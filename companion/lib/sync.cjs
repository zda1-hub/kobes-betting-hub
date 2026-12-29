const {Events, WebhookClient,PermissionFlagsBits:P}=require('discord.js');
const {rights,snapshot}=require('./access.cjs');
const webpush=require('web-push');
function createSync({db,client,guild,auth,io,rules,env=process.env}){
  const hooks=new Map(['CHAT','VIP_CHAT'].filter(k=>env[k+'_WEBHOOK_URL']).map(k=>[k,new WebhookClient({url:env[k+'_WEBHOOK_URL']})]));
  const pushReady=!!(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY&&env.VAPID_SUBJECT);
  if(pushReady)webpush.setVapidDetails(env.VAPID_SUBJECT,env.VAPID_PUBLIC_KEY,env.VAPID_PRIVATE_KEY);
  const find=id=>rules.find(x=>x.id===id);
  const channels=id=>client.guilds.cache.get(guild)?.channels.cache.get(id);
  const perms=(r,a)=>{
    const channel=channels(r?.id);
    if(!channel?.permissionsFor(client.user)?.has([P.ViewChannel,P.ReadMessageHistory]))
      return {locked:true,writable:false};
    return rights(r,channel,a.member,a.user.vip,hooks.get(r.kind));
  };
  function allowed(rule,a){return a&&!perms(rule,a).locked}
  const save=db.prepare('INSERT INTO synced_messages(id,channel_id,created_at,body) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body');
  const clear=db.prepare('DELETE FROM synced_messages WHERE id=?');
  const put=m=>save.run(m.id,m.channelId,m.createdTimestamp,JSON.stringify(snapshot(m)));
  const erase=m=>clear.run(m.id);
  db.prepare('UPDATE channels SET active=0').run();
  for(const r of rules)db.prepare('INSERT INTO channels VALUES(?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET name=excluded.name,vip=excluded.vip,alerts=excluded.alerts,active=1').run(r.id,r.name,+r.vip,+r.alerts);
  db.prepare('DELETE FROM channels WHERE active=0').run();
  // Authoritative history comes from Discord so deleted messages cannot reappear after downtime.
  async function history(rule){
    const recent=await channels(rule.id).messages.fetch({limit:50,cache:false});
    const messages=[...recent.values()].reverse();
    for(const m of messages)put(m);
    return messages.map(snapshot);
  }
  // A gateway reconnect can replay a message. Do not fan out a second alert.
  const known=db.prepare('SELECT body FROM synced_messages WHERE id=?');
  async function publish(rule,type,item){
    await Promise.all([...io.sockets.sockets.values()].map(async socket=>{
      const a=await auth.identity(socket.request,false);
      if(!a){socket.emit('refresh');return socket.disconnect(true)}
      if(allowed(rule,a))socket.emit(type,item);
    }));
  }
  async function notify(rule){
    if(!pushReady||!rule.alerts)return;
    const rows=db.prepare('SELECT * FROM push_subscriptions').all();
    const payload=JSON.stringify({title:"Kobe’s Betting Hub",body:'New post in '+rule.name,url:'/?channel='+rule.id,tag:rule.id});
    for(const row of rows){
      const a=await auth.memberFor(row.user_id,false);
      if(!allowed(rule,a))continue;
      try{await webpush.sendNotification(JSON.parse(row.subscription),payload,{TTL:300,timeout:8000})}
      catch(e){if([404,410].includes(e.statusCode))db.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').run(row.endpoint)}
    }
  }
  function handle(event,fn){
    client.on(event,(...args)=>Promise.resolve().then(()=>fn(...args)).catch(()=>console.warn('Companion sync held',event)));
  }
  function ruleFor(m){
    const r=find(m.channelId);
    if(m.guildId===guild&&r&&r.kind!=='TREND'&&!/approval|review|staff|moderator|master.board/i.test(channels(r.id)?.name||''))return r;
  }
  handle(Events.MessageCreate,async m=>{
    const r=ruleFor(m); if(!r)return;
    const prior=known.get(m.id);
    put(m);
    await publish(r,'message',snapshot(m));
    if(!prior||prior.body==='{}')await notify(r);
  });
  handle(Events.MessageUpdate,async(before,m)=>{
    const r=ruleFor(m);if(!r)return;
    if(m.partial)m=await m.fetch();
    put(m);await publish(r,'message',snapshot(m));
  });
  async function deleted(m){
    const r=ruleFor(m);if(!r)return;
    erase(m);await publish(r,'remove',{id:m.id,channel:m.channelId});
  }
  handle(Events.MessageDelete,deleted);
  handle(Events.MessageBulkDelete,messages=>Promise.all([...messages.values()].map(deleted)));
  handle(Events.GuildMemberUpdate,(_,member)=>{
    if(member.guild.id!==guild)return;
    const room='user:'+member.id;
    io.to(room).emit('refresh');
    if(![...io.sockets.sockets.values()].some(socket=>socket.data.uid===member.id))return;
    return auth.memberFor(member.id,false).then(a=>{if(!a)io.in(room).disconnectSockets(true)});
  });
  handle(Events.GuildMemberRemove,member=>{
    if(member.guild.id!==guild)return;
    for(const t of ['sessions','push_subscriptions'])db.prepare('DELETE FROM '+t+' WHERE user_id=?').run(member.id);
    io.to('user:'+member.id).emit('refresh');
    io.in('user:'+member.id).disconnectSockets(true);
  });
  handle(Events.ChannelUpdate,(_,c)=>{if(find(c.id))io.emit('refresh')});
  io.use(async(socket,next)=>{
    try{
      const a=await auth.identity(socket.request);
      if(!a)return next(Error('Member required'));
      socket.data.uid=a.user.id;next();
    }catch{next(Error('Retry later'))}
  });
  io.on('connection',socket=>socket.join('user:'+socket.data.uid));
  const lastPost=new Map();
  async function relay(rule,a,text){
    if(!perms(rule,a)?.writable||typeof text!=='string'||!text.trim()||text.length>1900)return 400;
    if((lastPost.get(a.user.id)||0)>Date.now()-5000)return 429;
    lastPost.set(a.user.id,Date.now());
    const hook=hooks.get(rule.kind);
    const confirmed=await client.fetchWebhook(hook.id,hook.token);
    if(confirmed.channelId!==rule.id||confirmed.guildId!==guild)return 403;
    // Discord displays the webhook APP badge. The gateway echo is the only broadcast.
    const sent=await hook.send({content:text.trim(),username:a.user.name,avatarURL:a.user.avatar,
      allowedMentions:{parse:[]},flags:4});
    // Preserve attribution even if the Discord gateway event races the REST receipt.
    db.prepare('INSERT INTO synced_messages(id,channel_id,created_at,body,relayed_by) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET relayed_by=excluded.relayed_by')
      .run(sent.id,rule.id,Date.now(),'{}',a.user.id);
    return 200;
  }
  return {find,perms,allowed,history,relay,pushReady};
}
module.exports={createSync};
