'use strict';
const {createHash}=require('node:crypto');
const {normalize,key}=require('./editorial');
const {netUnitsFor}=require('./pick-log');
const {recordEligibility}=require('./record-eligibility');
const ttl=36*3600000;
const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
const period=rows=>rows[0].date+' to '+rows.at(-1).date;
const decided=r=>r.outcome==='W'||r.outcome==='L';
const wins=rows=>rows.filter(r=>r.outcome==='W').length;
const group=(rows,fn)=>{
 const out=new Map();
 for(const r of rows){const k=fn(r);if(!k)continue;if(!out.has(k))out.set(k,[]);out.get(k).push(r)}
 return out;
};
function official(row,now){
 const sources=clean(row.result_verified_source).replace(/^Verified final result: /,'').split(' | ');
 const time=Date.parse(row.result_verified_at);
 return time>=Date.parse(row.published_at)&&time<=now&&sources.every((s,i)=>{
  try{
   const u=new URL(s);
   if(i>0&&u.origin==='https://site.web.api.espn.com'&&/\/athletes\/\d+\/gamelog$/.test(u.pathname))return true;
   return u.protocol==='https:'&&!u.username&&!u.password&&
    (/^(www\.)?espn\.com$/i.test(u.hostname)?/\/(?:game|match|boxscore)\/_\/gameId\/\d+/i.test(u.pathname):
    /^(www\.)?(?:nba|nfl|mlb|nhl|wnba|wtatennis)\.com$/i.test(u.hostname)&&/\/(?:game|games|scores|boxscore|gameday)\/.+/.test(u.pathname));
  }catch{return false}
 });
}
function totalUnits(rows){
 const units=rows.map(netUnitsFor);
 return units.length&&units.every(Number.isFinite)?+units.reduce((a,b)=>a+b,0).toFixed(2):null;
}
function best(rows,field){
 const choices=[...group(rows,r=>clean(r[field])).entries()].filter(([,g])=>g.length>=5);
 choices.sort(([,a],[,b])=>wins(b)/b.length-wins(a)/a.length||b.length-a.length);
 return choices.length?choices[0][0]+' ('+wins(choices[0][1])+'/'+choices[0][1].length+')':null;
}
function summary(rows){
 const d=rows.filter(decided),w=wins(d);
 let current=0,longest=0;
 for(const r of rows){
  if(r.outcome==='W')longest=Math.max(longest,++current);
  else if(r.outcome!=='P'&&r.outcome!=='V')current=0;
 }
 const last=n=>d.slice(-n).map(r=>r.outcome).join('');
 return {source:rows.at(-1).source,wins:w,losses:d.length-w,current,longest,last5:last(5),last10:last(10),
  pct:d.length?+(100*w/d.length).toFixed(1):null,units:totalUnits(d),bestSport:best(d,'sport'),bestMarket:best(d,'market')};
}
function build(rows,cfg,now=Date.now(),records={}){
 const inputs=recordEligibility(rows).eligible;
 const history=normalize(inputs,cfg).map(r=>{
  const verified=official(r,now)&&r.pick_id&&clean(r.selection)&&
   (['P','V'].includes(r.outcome)||(/\d/.test(r.score_or_outcome||'')&&!/postpon|cancel|pending|void/i.test(r.score_or_outcome)));
  const line=clean(r.published_line),selection=clean(r.selection);
  return {...r,outcome:verified?r.outcome:'PENDING',at:Date.parse(r.result_verified_at),
   terms:[selection,line&&!selection.includes(line)?line:''].filter(Boolean).join(' ')};
 }).sort((a,b)=>Date.parse(a.published_at)-Date.parse(b.published_at)||String(a.pick_id).localeCompare(String(b.pick_id)));
 const cards=[],stats={asOf:now,pending:history.filter(r=>r.outcome==='PENDING').length,sources:[]};
 function add(kind,sample,details,previous=false){
  const latest=sample.at(-1);
  const id=hash([kind,kind==='trend'?details.selection:key(latest.source),latest.pick_id]);
  if(previous&&!records[id])return;
  if(!((records[id]?.publishedAt||latest.at)>now-ttl))return;
  cards.push({id,kind,period:period(sample),sample:sample.length,hits:wins(sample),odds:'',units:null,
   source:latest.source,publishedAt:now,expiresAt:now+ttl,...details,pickId:latest.pick_id});
 }
 const named=history.filter(r=>!['unattributed','sourcenotstated','unknown'].includes(key(r.source)));
 for(const list of group(named,r=>key(r.source)).values()){
  const metric=summary(list);
  stats.sources.push(metric);
  const sequence=[];
  const meaningful=list.filter(r=>r.outcome!=='P'&&r.outcome!=='V');
  for(const r of meaningful){
   if(r.outcome!=='W'){sequence.length=0;continue}
   const count=sequence.push(r);
   if(count>=3)add('streak',sequence,{title:'HOT STREAK',selection:count+' straight wins',result:count+' of '+count+' • 100%',
    units:totalUnits(sequence),score:Math.min(450,250+count*20)},r!==meaningful.at(-1));
  }
 }
 // Resolve same event and identical market/selection once. Historical source records stay separate.
 const wagers=[];
 for(const g of group(named,r=>JSON.stringify([r.date,clean(r.event).toLowerCase(),clean(r.league),clean(r.market),r.terms.toLowerCase()])).values()){
  if(new Set(g.map(r=>r.outcome)).size!==1)continue;
  const r=g.find(r=>r.source==='Kobe Writeups')||g[0];
  if(!decided(r))continue;
  wagers.push(r);
  if(r.outcome!=='W')continue;
  const u=netUnitsFor(r),units=u>0?+u.toFixed(2):null;
  const odds=clean(r.published_odds_american),writeup=r.source==='Kobe Writeups';
  add(writeup?'writeup':'expert',[r],{title:writeup?'BETTING HUB WRITEUP WIN':'EXPERT PICK WIN',
   selection:r.terms,result:clean(r.score_or_outcome),odds:/^[+-]?[1-9]\d{2,5}$/.test(odds)?(Number(odds)>0?'+':'')+Number(odds):'',
   units,score:Math.min(399,100+Math.round((units||0)*50))});
 }
 // Same terms including the threshold, never a claim about games KBH did not track.
 for(const trend of group(wagers,r=>r.league&&r.market&&/\d/.test(r.terms)&&/[a-z]{3}/i.test(r.terms)&&
   !/^(over|under|game total|total|spread|home|away)\b/i.test(r.terms)&&JSON.stringify([r.league,r.market,r.terms.toLowerCase()])).values()){
  for(let i=5;i<=trend.length;i++){
  const s=trend.slice(Math.max(i-10,0),i),n=s.length,w=wins(s);
  if(n<5||w/n<.8||s.at(-1).outcome!=='W'||new Set(s.map(r=>r.date)).size!==n)continue;
  add('trend',s,{title:'CONTINUING TREND',source:'Tracked plays',selection:s.at(-1).terms,result:w+' of '+n+' • '+Math.round(100*w/n)+'%',score:Math.round(w/n*90)},i!==trend.length);
  }
 }
 stats.markets=[...group(wagers,r=>JSON.stringify([r.league||r.sport,r.market,r.terms.toLowerCase()])).values()]
  .sort((a,b)=>b.at(-1).at-a.at(-1).at).slice(0,2000).map(entries=>{
   const r=entries.at(-1);
   return {league:clean(r.league||r.sport).slice(0,48),market:clean(r.market).slice(0,80),selection:r.terms,
    hits:wins(entries),sample:entries.length,start:entries[0].date,end:r.date,
    recent:entries.slice(-10).reverse().map(entry=>({date:entry.date,event:clean(entry.event).slice(0,100),result:entry.outcome,
     stat:clean(entry.score_or_outcome).slice(0,140),odds:/^[+-]?[1-9]\d{2,5}$/.test(clean(entry.published_odds_american))?clean(entry.published_odds_american):''}))};
  });
 return {cards,stats};
}
module.exports={build,official,hash,ttl};
