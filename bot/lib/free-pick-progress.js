'use strict';
const {auditedFetch}=require('../../pipeline/api-client');
const {freePickXPostId,safeXPostLength}=require('./free-pick-x');
const {breakdownReplyId}=require('./free-pick-breakdown');

function basketballReaction(first,actual,{direction,line},elapsed,slot){
  if(direction==='UNDER'){
    if(actual>line)return first+' did us dirty 😭';
    if(actual===line)return 'please stop right there '+first+' 😭';
    if(line-actual<=1)return 'get '+first+' on the bench 😭';
    return actual>line*elapsed ? first+' chill out 😭' : 'stay quiet '+first+' 🤫';
  }
  if(direction!=='OVER')return;
  if(actual>line)return first+' came through 🤝';
  if(Math.floor(line)+1-actual===1)return 'one more '+first+' 😭';
  if(actual<line*elapsed){
    if(slot===90)return first+' needs to pick it up😒';
    if(slot===91)return 'need a big second half from '+first+' 😭';
    return first+' we’re running out of time 😭';
  }
  return slot===92 ? 'bring it home '+first+' 👀' : 'keep it going '+first+' 👀';
}

// Existing X thread transport: 00 is the full writeup, 90-92 are reserved
// for the three checkpoints. D1's unique queue ID survives bot restarts.
function checkpoint({event,summary,league,row,entries,spec,comparison,value},now=Date.now()){
  const game=summary.header?.competitions?.[0];
  const status=game?.status;
  if(!event.id||String(game?.id)!==String(event.id)||!status||status.type?.completed!==false||
    !Number.isFinite(Date.parse(row.published_at))||Date.parse(row.published_at)>now-15*60000||
    /\b(parlay|quarter|half|1h|2h|1q|2q|3q|4q|first|period|live)\b/i.test(row.selection+' '+row.market))return;
  const until=Date.parse(event.date)-now;
  if(!Number.isFinite(until)||until< -6*3600000||Date.parse(row.published_at)>=Date.parse(event.date))return;
  const football=league.path.startsWith('football/');
  const college=league.path==='basketball/mens-college-basketball';
  const hockey=league.path==='hockey/nhl';
  if(!football&&!hockey&&!league.path.startsWith('basketball/'))return;
  const over=comparison?.direction==='OVER';
  const target=over?Math.floor(comparison?.line)+1:Math.ceil(comparison?.line)-1;
  const label=spec?.label;
  const name=spec?.player?.name;
  const prop=label&&name&&Number.isFinite(target)&&target>=0&&spec.category!=='football-combined';
  if(status.type.state!=='in'||until>0||!['STATUS_IN_PROGRESS','STATUS_HALFTIME','STATUS_END_PERIOD'].includes(status.type.name))return;
  const {period,displayClock:clock}=status;
  const half=status.type.name==='STATUS_HALFTIME';
  const end=status.type.name==='STATUS_END_PERIOD';
  if(!half&&!end&&!/^\d{1,2}:[0-5]\d$/.test(clock))return;
  const seconds=half||end?0:Number(clock.split(':')[0])*60+Number(clock.slice(-2));
  const periodLength=college||hockey?20:football?15:league.path==='basketball/nba'?12:10;
  if(seconds>periodLength*60||(!half&&!end&&seconds===0))return;
  const early=(period===1&&!half&&(college?seconds>=480&&seconds<=780:seconds<=360))||(!college&&!hockey&&period===2&&!half&&seconds>=540);
  const mid=hockey?period===2&&seconds<=360:half&&period===(college?1:2);
  const late=period===(college?2:hockey?3:4)&&seconds>0&&seconds<=480&&!half&&!end;
  if(!early&&!mid&&!late)return;
  const part=college?'half':hockey?'period':'quarter';
  const ordinal=['','first','second','third','fourth'][period];
  const stamp=half?'halftime':end?'end of the '+ordinal:clock+' left in the '+ordinal+' '+part;
  let detail;
  if(prop){
    const matches=entries.filter(a=>a.name===name&&!a.didNotPlay&&(a.category===spec.category||
      (spec.category==='basketball'&&league.path.startsWith('basketball/'))));
    if(matches.length!==1)return;
    const entry=matches[0];
    const actual=spec.sum?spec.key.reduce((sum,k)=>sum+value(entry,k),0):spec.transform(value(entry,spec.key));
    if(!Number.isFinite(actual))return;
    if(spec.category==='basketball'&&league.path.startsWith('basketball/')){
      const slot=early?90:mid?91:92;
      const elapsed=(period-seconds/(periodLength*60))/(college?2:4);
      const body=basketballReaction(name.trim().split(/\s+/)[0],actual,comparison,elapsed,slot);
      if(body)return {slot,body};
      return;
    }
    const diff=target-actual;
    const line=over?(diff>0?(label.startsWith('longest')?'need one for '+target+' 👀':'need '+diff+' more 👀'):'already over the line 👀'):
      (diff<0?'above the line right now 😬':diff===0?'one more puts us over 😅':'still under 👀');
    const targets=label==='receiving yards'?value(entry,'receivingTargets'):NaN;
    const looks=Number.isInteger(targets)&&targets>=0?' on '+targets+(targets===1?' target':' targets'):'';
    const need=over&&diff>0&&label==='receiving yards'?
      (early?'gonna need a few more looks 😅':mid?'still need '+diff+' yards in the second half 👀':'one catch for '+diff+' would do it 👀'):line;
    detail=name+' has '+actual+' '+label+looks+'\n\n'+need;
  }else{
    if(!/moneyline|spread|game total|team total/i.test(row.market||''))return;
    const teams=game.competitors||[];
    if(teams.length!==2||!teams.every(t=>/^[A-Z0-9]{2,6}$/.test(t.team?.abbreviation||'')&&/^\d+$/.test(String(t.score))))return;
    detail=teams.map(t=>t.team.abbreviation+' '+t.score).join('  |  ')+'\n\nhow we feeling?';
  }
  return {slot:early?90:mid?91:92,body:stamp+' 🍿\n'+detail};
}
async function send(row,update,env=process.env,fetchImpl=fetch){
  if(!update||env.FREE_PICK_X_SYNC_ENABLED!=='true'||env.FREE_PICK_X_PROGRESS_ENABLED!=='true')return;
  const origin=env.FREE_PICK_X_PUBLISH_URL?.replace(/\/$/,'');
  const secret=env.FREE_PICK_X_QUEUE_SECRET;
  if(!secret||!origin?.startsWith('https://')||safeXPostLength(update.body)>280||!/^9[012]$/.test(update.slot))return;
  const headers={authorization:'Bearer '+secret,'content-type':'application/json'};
  const api=(suffix,options)=>auditedFetch(origin+'/api/queue/x'+suffix,{headers,signal:AbortSignal.timeout(12000),...options},
    {service:'cloudflare-worker',endpointClass:'/api/queue/x',callerComponent:'bot/lib/free-pick-progress',triggerType:'free_pick_checkpoint',pickId:row.pick_id},fetchImpl);
  const parent=await api('/parent?queueId='+freePickXPostId(row.pick_id)+'&date='+row.operating_date);
  if(parent.status===404)return;
  if(!parent.ok)throw Error('X receipt unavailable');
  const id=String((await parent.json()).xPostId||'');
  if(!/^[1-9]\d{0,24}$/.test(id))return;
  const key=breakdownReplyId(row.pick_id,id).slice(0,-2)+update.slot;
  const res=await api('',{method:'POST',body:JSON.stringify({id:key,body:update.body,scheduledAt:new Date().toISOString(),publishNow:true})});
  const receipt=await res.json();
  if(![201,202,409].includes(res.status)||receipt.status==='failed')throw Error('X progress delivery held');
  return {id:key,status:receipt.status,xPostId:receipt.xPostId};
}
module.exports={checkpoint,send};
