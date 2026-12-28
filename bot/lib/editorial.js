const { distinctCapperWagers } = require('./capper-recap');
const { verified } = require('./free-pick-results');
const { isPublishedRow } = require('./recap');
const { resultFor } = require('./pick-log');
const { safeXPostLength } = require('./free-pick-x');
const { sourceEvidence, publicPickTerms, assertFreePickEligible } = require('./source-review');
const { previousArizonaDate } = require('./daily-highlight');
const cta = "get the full board and daily writeups with a 2 day free trial at https://kobesbettinghub.com/";
const pending = 'PENDING_APPROVAL';
const day = t => new Date(Date.parse(t)-7*3600000).toISOString().slice(0,10);
const md = d => d.slice(5).replace('-', '/');
const ratio = r => r.w/(r.w+r.l);
const byRate = (a,b)=>ratio(b)-ratio(a)||b.w-a.w||a.source.localeCompare(b.source);
const format = (r,d=0)=>({source:r.source,record:r.w+'–'+r.l,pct:r.w+r.l?(100*ratio(r)).toFixed(d)+'%':'—'});
const line = r => r.record+' ('+r.pct+')';
const name = s => String(s||'').replace(/[^\p{L}\p{N} .’'-]/gu,'').trim().slice(0,45);
const key = s => name(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function normalize(rows, cfg) {
  const groups = new Map();
  for (const r of rows) {
    if (!isPublishedRow(r)||!Number.isFinite(Date.parse(r.published_at))) continue;
    const id=String(r.post_reference).match(/^https:\/\/discord\.com\/channels\/(\d+)\/(\d+)\/\d+$/);
    if(!id||id[1]!==cfg.guild) continue;
    const ids=[id[2],...(r.publication_channel_ids||[])];
    const source=ids.some(i=>cfg.writeups.includes(i))?'Kobe Writeups':ids.some(i=>cfg.experts.includes(i))?name(r.source_name)||'Unattributed':null;
    if(!source) continue;
    const date=day(r.published_at), k=date+':'+key(source);
    if(!groups.has(k)) groups.set(k,[]);
    groups.get(k).push({...r,date,source});
  }
  return [...groups.values()].flatMap(g=>distinctCapperWagers(g).map(({row:r,conflicting})=>({...r,
    outcome:!conflicting&&r.wager_scope==='individual'&&verified(r)&&/^(?:Verified final result: )?https?:\/\//i.test(r.result_verified_source)?resultFor(r):'PENDING'})));
}
function tally(rows,source,override) {
  const a={source,w:override?.w??0,l:override?.l??0,open:0};
  for(const r of rows){
    if(override&&r.date<=override.through)continue;
    if(r.outcome==='W')a.w++;
    if(r.outcome==='L')a.l++;
    if(r.outcome==='PENDING')a.open++;
  }
  if(override?.pct!=null && a.w===override.w && a.l===override.l)a.pct=override.pct;
  return a;
}
function report(rows,end,overrides={}){
  const past=rows.filter(r=>r.date<=end), yesterday=past.filter(r=>r.date===end);
  const date_label='through '+new Date(end+'T12:00Z').toLocaleDateString('en-US',{weekday:'short',timeZone:'UTC'})+', '+md(end);
  const names=new Map(past.map(r=>[key(r.source),r.source]));
  names.set('kobewriteups','Kobe Writeups');
  const stats=(list,label)=>[...names].map(([k,s])=>tally(list.filter(r=>key(r.source)===k),s,overrides[label+'|'+k]));
  const all=stats(past,'All Time'), today=stats(yesterday,'Yesterday '+end);
  const ranked=all.filter(r=>!['Kobe Writeups','Unattributed'].includes(r.source)&&r.w+r.l>=5).sort(byRate).slice(0,2);
  const kobe=all.find(r=>r.source==='Kobe Writeups');
  const sum=list=>list.reduce((a,r)=>({w:a.w+r.w,l:a.l+r.l}),{w:0,l:0});
  const total=sum(all), rest=sum(all.filter(r=>!ranked.includes(r)&&r!==kobe));
  const show=r=>({...format(r),...(r.pct!=null?{pct:r.pct+'%'}:{})});
  const leaders=[...ranked.map((r,i)=>({...show(r),rank:String(i+1)})),{...show(kobe),rank:'note'},{...format({...rest,source:'Everyone Else'}),rank:'other'}];
  const windows=[['All Time',past],...[7,30].map(n=>['Last '+n+' Days',past.filter(r=>Date.parse(end)-Date.parse(r.date)<n*86400000)]),
    ...[...new Set(past.map(r=>String(r.league||r.sport||'').toUpperCase()))].filter(s=>/^[A-Z0-9 ]{2,18}$/.test(s)).map(s=>[s,past.filter(r=>String(r.league||r.sport).toUpperCase()===s)])];
  const seen=new Set(), samples=windows.flatMap(([label,list])=>stats(list,label).map(r=>({...r,label})))
    .filter(r=>r.source!=='Unattributed'&&!r.open&&r.w+r.l>=10&&ratio(r)>.55).sort(byRate)
    .filter(r=>{const id=r.source+':'+r.w+':'+r.l;if(seen.has(id))return false;seen.add(id);return true})
    .map(r=>({label:r.label,...show(r)}));
  const best=today.filter(r=>!r.open&&r.source!=='Unattributed'&&r.w>r.l&&r.w+r.l>=2).sort(byRate).slice(0,2).map(show);
  const {record,pct}=format(total,1);
  const story={status:pending,date_label,yesterdays_best:best,best_sample_winners:samples.slice(0,3),overall_leaders:leaders,whole_channel:{record,pct,total_graded:total.w+total.l}};
  const open=past.filter(r=>r.outcome==='PENDING').length;
  const discord=['📊 **EXPERT-PICKS TRACKER** | '+date_label,total.w+total.l+' picks graded win or loss.',
    ...(best.length?['', '🔥 **Yesterday’s Best ('+md(end)+'):**',...best.map(r=>'• **'+r.source+'**: '+line(r))]:[]),
    ...(samples.length?['','🏆 **Best Sample Winners:**',...samples.slice(0,3).map(r=>'• **'+r.label+'**: '+r.source+' '+line(r))]:[]),
    '','**Overall Leaders:**',...leaders.map(r=>({'1':'🥇','2':'🥈',note:'📝',other:'📉'})[r.rank]+' **'+r.source+'**: '+line(r)),
    '','**Whole channel: '+line(story.whole_channel)+'**',...(open?['Pending: '+open+' unconfirmed.']:[])].join('\n');
  return {story,discord,samples,all,yesterday,open,records:{yesterday:line(show(today.find(r=>r.source==='Kobe Writeups'))),overall:line(format(kobe,1))}};
}
function play(r){
  const final_stat=String(r.score_or_outcome||'').trim();
  const m=final_stat.match(/^([^:]+):\s*(\d+(?:\.\d+)?)\s/);
  const raw=[r.selection,r.published_line].filter(Boolean).join(' ');
  const target=raw.match(/\b(over|under|o|u)\s*(\d+(?:\.\d+)?)/i);
  const delta=m&&target?Math.abs(+m[2]-Number(target[2])):null;
  const player=m?.[1]||r.selection;
  const odds=r.published_odds_american;
  return {result:({W:'CASHED',L:'MISSED',P:'PUSH',V:'VOID',PENDING:'PENDING'})[r.outcome],
    player_short:player,line:[r.selection,!r.selection.includes(r.published_line)?r.published_line:'',odds&&!r.selection.includes(odds)?'('+odds+')':''].filter(Boolean).join(' '),
    final_stat:r.outcome==='PENDING'?'Awaiting confirmation':final_stat,
    ...(r.outcome==='W'?{note:delta!==null?'Cleared the line by '+Number(delta.toFixed(2)):'Finished on the winning side.'}:r.outcome==='L'?{reason:delta===0.5?'Hooked by 0.5':delta!==null?'Missed by '+Number(delta.toFixed(2)):'Needs box score review'}:{})};
}
function thread(main,breakdown,extra={}){
  if(safeXPostLength(main)>=240||/https?:|#|\b(lock|guaranteed|free money)\b/i.test(main))throw Error('Review X hook');
  return {status:pending,...extra,x_main_post:main,x_self_reply_1_recap:breakdown,x_self_reply_2_cta:cta};
}
function free(packet){
  assertFreePickEligible(packet);
  const facts=sourceEvidence(packet), terms=publicPickTerms(packet);
  if(!facts.length||terms.length!==1)throw Error('One approved play and evidence required');
  return thread('FREE PLAY: '+terms[0]+'\n'+facts[0]+'\nRiding or fading?',facts.map(f=>'• '+f).join('\n'));
}
function drafts(report,end){
  const {story:s,yesterday,records,samples}=report, out={};
  if(!yesterday.length)return out;
  out.expertStory=s;
  const top=s.yesterdays_best[0], sample=samples[0], total=line(s.whole_channel);
  const media=rows=>({type:'PHOTO',player:rows.filter(r=>['W','L'].includes(r.outcome)).sort((a,b)=>Number(b.outcome==='W')-Number(a.outcome==='W')).map(r=>r.score_or_outcome?.match(/^([\p{L} .’'-]+): \d/u)?.[1]).find(Boolean)||'',team:'',why_chosen:'Featured in yesterday’s graded plays',source_url:''});
  out.expertX=thread((top?top.source+' went '+top.record+' yesterday.':'How did the experts do yesterday?')+'\n'+(sample?sample.source+' '+sample.record+' '+sample.label+'. ':'')+'Whole channel '+total+'.\nWho are you tailing today?',report.discord.replaceAll('**',''),{date_label:s.date_label,media_attachment:media(yesterday)});
  const wr=yesterday.filter(r=>r.source==='Kobe Writeups'), plays=wr.map(play);
  if(plays.length){
    const photo=media(wr);
    out.writeupGraphic={status:pending,featured_player:{name:photo.player.toUpperCase(),cutout_png_url:''},plays,records};
    out.writeupX=thread('WRITEUPS RECAP: '+records.yesterday+' yesterday | '+records.overall+' overall.\nEvery result and miss below.\nWho’s on your radar today?',plays.map(p=>'• '+[p.result,p.line,p.final_stat,p.note||p.reason].filter(Boolean).join(' · ')).join('\n'),{date_label:'Writeups Recap | '+md(end),records,media_attachment:photo});
  }
  if(samples.length>=3)out.spotlight={status:pending,options:samples.slice(0,5).map((r,i)=>({option:i+1,why:'Shows '+r.source+' across '+r.label,graphic:{pill:'HOT STREAK SPOTLIGHT',...r,source_type:r.source==='Kobe Writeups'?'WRITEUPS':'LEAKED EXPERTS',player:media(yesterday.filter(x=>x.source===r.source&&x.outcome==='W')).player,cutout_png_url:'',bottom:'Inside the Hub every single day. All plays graded & tracked.',footer:'JOIN THE HUB • kobesbettinghub.com'},x_main_post:r.source+' went '+line(r)+' • '+r.label+'. Who are you riding with today?',x_self_reply:cta})),prompt:"Reply with your chosen option number (plus any edits) to lock in today's Spotlight post."};
  out.announcement={status:pending,text:(top?top.source+' went '+top.record+' yesterday. ':'')+'The full tracker is at '+total+' through '+md(end)+'. Which writeup do you want to see broken down today?'};
  return out;
}
function board(rows,report,date,claims){
  const current=rows.filter(r=>r.date===date&&r.wager_scope==='individual');
  const experts=current.filter(r=>r.source!=='Kobe Writeups');
  const writeups=new Set(current.filter(r=>r.source==='Kobe Writeups').map(r=>r.parent_pick_id||r.pick_id)).size;
  if(!current.length)return;
  const hot=report.all.filter(r=>experts.some(e=>key(e.source)===key(r.source))&&r.source!=='Unattributed'&&r.w+r.l>=5&&ratio(r)>.55&&!r.open).sort(byRate).slice(0,2).map(r=>format(r));
  const hints=new Set();
  for(const f of claims){
    const m=f.match(/\b(?:hit|cashed|cleared|over|under)\s+(?:in\s+)?(\d{1,2})\s*(?:of\s+(?:the\s+)?(?:last\s+)?|\/\s*L?)(\d{1,2})\b/i);
    if(m&&+m[1]<=+m[2]&&+m[2]>=5&&+m[1]/+m[2]>.55)hints.add('Hit in '+Number(m[1])+' of '+Number(m[2])+' games');
  }
  // Use only completed recent runs by sources actually on this board.
  const active=new Set(experts.map(e=>key(e.source)));
  for(const sample of report.samples){
    if(hints.size>=3)break;
    if(!active.has(key(sample.source))||!['Last 7 Days','Last 30 Days'].includes(sample.label))continue;
    hints.add('One active source went '+sample.record+' in the '+sample.label.toLowerCase());
  }
  if(hints.size<3)return;
  return {status:pending,graphic_data:{player_cutout:{player_name:'',cutout_png_url:''},exclusive_plays_count:experts.length,writeups_count:writeups,hot_exclusives:hot},
    x_main_post:experts.length+' exclusive plays and '+writeups+' full writeups dropped.\n'+hot.map(r=>r.source+' '+r.record).join(' • ')+'\nSneak peek in the reply below.',
    x_self_reply_teasers:[...[...hints].slice(0,4).map(x=>'• '+x),cta].join('\n')};
}
module.exports={normalize,report,drafts,board,free,key,day,previousArizonaDate};
