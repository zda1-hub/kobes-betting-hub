const {PermissionFlagsBits:P, ChannelType}=require('discord.js');
const channels = (env=process.env) => {
  const ids=new Set();
  return [
    ['ANNOUNCEMENTS','announcements',false,true,'1543282349960204449'],
    ['FREE_WRITEUPS','free writeups',false,true,'1539061878062583848'],
    ['LEDGER','verified ledger',false,false,'1587240434533400619'],
    ['TREND','trend search',false,false,'1571285899717771365'],
    ['VIP_WRITEUPS','vip writeups',true,true,'1562152923725701141'],
    ['EXPERT_PICKS','expert picks',true,false,'1539055850075852911'],
    ['VIP_CHAT','vip chat',true,false,'1572327953612669084'],
    ['FOOTBALL','football writeups',true,false,'1539055413633228881'],
    ['MLB','mlb writeups',true,false,'1487451739459293336'],
    ['EXPERT_LIST','expert list',true,false,'1550273195079114792'],
    ['CHAT','community chat',false,false,'1276995106779693088']
  ].flatMap(([kind,name,vip,alerts,fallback])=>{
    const id=env[kind+'_CHANNEL_ID'] ?? fallback;
    if(!id)return [];
    if(ids.has(id)||!/^\d{17,20}$/.test(id))throw Error('Check channel configuration for '+kind);
    ids.add(id);
    return [{id,name,kind,vip,alerts}];
  });
};
function rights(rule,channel,member,vip,hasWebhook){
  const denied={locked:true,writable:false};
  if(!rule || !channel || /approval|review|staff|moderator|master.board/i.test(channel.name||'') || rule.id!==channel.id || channel.type!==ChannelType.GuildText ||
    !member || member.pending || member.guild.id!==channel.guildId || (rule.vip&&!vip))return denied;
  const perms=channel.permissionsFor(member);
  if(!perms?.has([P.ViewChannel,P.ReadMessageHistory]))return denied;
  return {locked:false,writable:Boolean(hasWebhook && ['CHAT','VIP_CHAT'].includes(rule.kind) && perms.has(P.SendMessages) &&
    !member.isCommunicationDisabled() && !channel.rateLimitPerUser)};
}
function parseSubscription(body){
  const url=new URL(body.endpoint);
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||
    !/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)?push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(url.hostname)||
    url.href.length>2048 || !/^[A-Za-z0-9_-]{87}={0,2}$/.test(body.keys?.p256dh)||
    !/^[A-Za-z0-9_-]{22}={0,2}$/.test(body.keys?.auth))throw Error('Invalid subscription');
  return {endpoint:url.href,keys:{auth:body.keys.auth,p256dh:body.keys.p256dh}};
}
function snapshot(m){
  return {id:m.id,channel:m.channelId,at:new Date(m.createdTimestamp).toISOString(),
    author:m.author.username,avatar:m.author.displayAvatarURL(),text:m.content,
    embeds:m.embeds.map(e=>({title:e.title,description:e.description,url:e.url,image:e.image?.url,
      fields:e.fields.map(({name,value})=>({name,value}))})),
    attachments:[...m.attachments.values()].map(a=>({name:a.name,url:a.url}))};
}
module.exports={channels,rights,parseSubscription,snapshot};
