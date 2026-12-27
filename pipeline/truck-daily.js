const hooks = require('../content/truck_daily_hooks.json');
const { queue, forbidden, dayNumber } = require('./road-to-truck-schedule');

const reply = queue.find(item => item.id === 'truck-daily-empty-wall')?.first_reply;

function unsafeName(name) {
  return typeof name!=='string' || !name.trim() || [...name].length>20 ||
    /[<>@\x00-\x1f]|https?:|www\.|discord\.|\.(?:com|net|org|io|gg|co|bet)\b|^\d{15,}$/i.test(name) ||
    forbidden(name+' 21+ | not a guarantee');
}

// Only use the wall API's public display names. It resolves /wallname and
// replaces hidden or unlinked accounts with numbered placeholders.
function checkWall(snapshot, now=Date.now()) {
  const verified=Date.parse(snapshot?.verifiedAt);
  if(!Number.isFinite(verified) || verified < now-10*60000 || verified > now+60000)
    throw new Error('Verified truck wall is stale or unavailable');
  if(!Number.isInteger(snapshot.spot) || snapshot.spot<0 || !Array.isArray(snapshot.wallNames) ||
      snapshot.wallNames.length!==snapshot.spot || snapshot.wallNames.some(unsafeName) ||
      (snapshot.topRefCount>=1 && snapshot.topRef!=null && unsafeName(snapshot.topRef)))
    throw new Error('Verified paid VIP names must match the current active paid VIP count and be safe to publish');
  return snapshot;
}

function withWallNames(text, wallNames, lead=null) {
  const footer='21+ | not a guarantee';
  if (!text.endsWith(footer)) throw new Error('Missing truck caption footer');
  const body=text.slice(0,-footer.length).trimEnd();
  const names=wallNames.filter(name=>name!==lead && !/^member #\d+$/i.test(name));
  // Keep names intact and allow two characters for non-ASCII in X's weighted limit.
  for(let n=Math.min(12,names.length);n>0;n--) {
    const line=names.slice(0,n).join(', ')+(n<names.length?' +'+(names.length-n)+' more':'');
    const result=body+'\n\n'+(lead?'also on the wall: ':'on the wall: ')+line+'\n\n'+footer;
    if(result.replace(/[^\x00-\x7f]/gu,'xx').length<=280) return result;
  }
  return text;
}
function dayFromLaunch(startedAt, date) {
  if (!startedAt || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Verified launch date required');
  // Campaign Day 1 is the owner's Nov 19 X launch, even if setup happened earlier.
  const n = dayNumber(date);
  if (n < 1) throw new Error('Daily card predates wall activation');
  return n;
}
function hookForDate(date) {
  if (hooks.length < 10) throw new Error('At least 10 daily hooks are required');
  const index=(dayNumber(date)-1)%hooks.length;
  return {index,text:hooks[index]};
}
function buildDaily(snapshot, date) {
  if (!Number.isInteger(snapshot.spot) || snapshot.spot < 0 || !snapshot.startedAt || !snapshot.verifiedAt ||
      !Array.isArray(snapshot.wallNames) || snapshot.wallNames.length !== snapshot.spot || !Array.isArray(snapshot.newNames))
    throw new Error('Verified paid VIP names must match the current active paid VIP count');
  const day = dayFromLaunch(snapshot.startedAt, date);
  const id=`truck-daily-${date}`;
  if (!snapshot.newNames.length) return {id,day,spot:snapshot.spot,skipReason:'no new paid VIP names in the last 24 hours'};
  const names=snapshot.newNames.filter(name=>snapshot.wallNames.includes(name) && !/^member #\d+$/i.test(name));
  if(!names.length) return {id,day,spot:snapshot.spot,skipReason:'no new public VIP names in the last 24 hours'};
  const {index,text:hook}=hookForDate(date);
  const rendered=hook.replaceAll('{lead}',names[0]).replaceAll('{count}',String(snapshot.spot))
    .replaceAll('{new_count}',String(names.length));
  const text=`day ${day}. ${rendered}\n\n21+ | not a guarantee`;
  if (/\{[^}]+\}/.test(text)) throw new Error('Unfilled daily hook');
  const blocked=forbidden(text);
  if (blocked || text.length>280) throw new Error(`Daily caption held: ${blocked||`X length ${text.length}`}`);
  if (!reply || forbidden(reply,{firstReply:true}) || reply.length>280)
    throw new Error('Daily first reply failed compliance');
  return {id,platform:'x',scheduled_at:`${date}T10:00:00-07:00`,text,first_reply:reply,
    day,spot:snapshot.spot,newNames:names,wallNames:snapshot.wallNames,topRef:snapshot.topRefCount>=1?snapshot.topRef:null,
    hookIndex:index,sourceId:`truck-daily-hook-${index+1}`};
}
module.exports={buildDaily,dayFromLaunch,hookForDate,checkWall,withWallNames};
