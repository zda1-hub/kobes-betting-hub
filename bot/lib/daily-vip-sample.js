const fs = require('node:fs/promises');
const path = require('node:path');
const { withTrial } = require('./vip-trial');

// Only Kobe Bot's published single writeup embeds in the two verified VIP rooms.
// Do not consume approvals, raw social feeds, DMs or the redacted public board.
const guild = '1215407647155683358';
const free = '1539061878062583848';
const sources = {
  '1539055413633228881': ['football/nfl'],
  '1562152923725701141': ['basketball/nba','basketball/mens-college-basketball','hockey/nhl']
};
const label = "Today's free VIP writeup preview";
const day = time => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Phoenix',year:'numeric',month:'2-digit',day:'2-digit'}).format(time);
const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g,'');
function candidate(m, bot, now) {
  const at = Date.parse(m.timestamp);
  if (!sources[m.channel_id] || m.author?.id !== bot || !m.author.bot || m.webhook_id ||
      m.type !== 0 || m.content || m.embeds?.length !== 1 || !Number.isFinite(at) ||
      at > now || day(at) !== day(now) || m.embeds[0].fields?.length) return;
  const text = m.embeds[0].description?.trim() || '';
  const match = text.match(/^\*\*([^*\n]+)\*\*\n\*([^*\n]+)\*\n([^\n]+)\n+([\s\S]+)$/);
  if (!match || !/\b(over|under)\s+\d/i.test(match[3]) || match[4].length < 45 ||
      !/^[-•] .{12}/m.test(match[4]) || /\[|\]\(|\*\*.*\n\*/i.test(match[4]) ||
      /\$|\b(locks?|locked|profit\w*|guaranteed|parlays?)\b|https?:|@|</i.test(text)) return;
  const body = text.replace(/^- /gm,'• ');
  if (/[\p{Dash_Punctuation}−]/u.test(body.replace(/[( ](?:-|−)\d{3,4}(?=\)|\s|$)/g,''))) return;
  const content = [label,body,'Try VIP free for 2 days. Card required. Then $32.99/month unless canceled before the trial ends.\n21+ | not a guarantee'].join('\n\n');
  if (content.length > 2000) return;
  const score = body.match(/^(?:• )?(?:confidence|edge)\s*:\s*([+]?\d+(?:\.\d+)?)%?\s*$/im);
  return {id:m.id,source:m.channel_id,at,team:match[2],player:match[1],line:match[3],content,score:score?Number(score[1]):null};
}
async function scoreboard(league,date) {
  const r=await fetch('https://site.api.espn.com/apis/site/v2/sports/'+league+'/scoreboard?dates='+date.replaceAll('-','')+'&limit=500',{signal:AbortSignal.timeout(9000)});
  if(!r.ok) throw Error('scoreboard HTTP '+r.status);
  return (await r.json()).events;
}
function eligible(p, events, now) {
  const fixtures=events.filter(e=>e.competitions?.[0]?.competitors?.some(c=>norm(c.team.displayName)===norm(p.team)));
  if(fixtures.length!==1) return false;
  const e=fixtures[0], start=Date.parse(e.date);
  return e.status?.type?.state==='pre' && start>now && day(start)===day(now) &&
    start-p.at >= (p.score===null?1800000:1);
}
async function run({rest,bot,dir,clock=Date.now,board=scoreboard,dry=true}) {
  const date=day(clock()),file=path.join(dir,date+'.json');
  if(!dry) {
    try {await fs.access(file);return 'claimed '+date;} catch(e){if(e.code!=='ENOENT')throw e;}
  }
  const history=async id=>rest.get('/channels/'+id+'/messages',{query:new URLSearchParams({limit:'100'})});
  const seen=await history(free);
  if(seen.length===100 && day(Date.parse(seen.at(-1).timestamp))===date) return 'incomplete free channel history';
  if(seen.some(m=>m.author.id===bot && m.content.startsWith(label) && day(Date.parse(m.timestamp))===date))return 'already posted '+date;
  const options=[];
  for(const id of Object.keys(sources)){
    for(const m of await history(id)){
      const p=candidate(m,bot,clock());
      if(p && !seen.some(s=>day(Date.parse(s.timestamp))===date && s.author.id===bot &&
        [s.content,...s.embeds.map(e=>e.description||'')].some(t=>norm(t).includes(norm(p.player))&&norm(t).includes(norm(p.line.split('(')[0])))))options.push(p);
    }
  }
  const fixtures=new Map();
  for(const p of options.sort((a,b)=>(b.score??-1)-(a.score??-1)||a.at-b.at)){
    const games=[];
    for(const league of sources[p.source]){
      if(!fixtures.has(league))fixtures.set(league,await board(league,date));
      games.push(...fixtures.get(league));
    }
    if(!eligible(p,games,clock()))continue;
    const payload=withTrial({content:p.content,allowed_mentions:{parse:[]},nonce:'vippreview'+date.replaceAll('-',''),enforce_nonce:true},'daily_vip_writeup');
    if(dry)return payload;
    // Re-read the exact published message. Never send an edited or removed version.
    const fresh=await rest.get('/channels/'+p.source+'/messages/'+p.id);
    if(candidate(fresh,bot,clock())?.content!==p.content||!eligible(p,games,clock()))return 'source changed';
    await fs.mkdir(dir,{recursive:true});
    try{await fs.writeFile(file,JSON.stringify({source:p.id,date}),{flag:'wx'});}
    catch(e){if(e.code==='EEXIST')return 'claimed '+date;throw e;}
    // Keep the claim on ambiguous delivery. Channel history survives disk replacement.
    const sent=await rest.post('/channels/'+free+'/messages',{body:payload});
    return 'posted https://discord.com/channels/'+guild+'/'+free+'/'+sent.id;
  }
  return 'no eligible writeup '+date;
}
function start(client,channel,dir){
  if(process.env.DISCORD_GUILD_ID!==guild||channel!==free||process.env.DAILY_VIP_PREVIEW_ENABLED==='false'){
    console.log('Daily VIP sample: disabled or channel mismatch');
    return;
  }
  let busy=false,last='';
  const tick=async()=>{
    if(busy)return;
    busy=true;
    try{
      const result=await run({rest:client.rest,bot:client.user.id,dir,dry:false});
      if(last!==result)console.log('Daily VIP sample:',result);
      last=result;
    }catch(e){console.error('Daily VIP sample needs review:',e.status||e.code||e.name);}
    finally{busy=false;}
  };
  void tick();
  setInterval(tick,180000).unref();
}
module.exports={start,run,candidate,eligible,day,guild,free,sources};
