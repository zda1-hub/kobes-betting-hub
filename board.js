(async()=>{
 const api=['localhost','127.0.0.1','kobes-betting-hub-staging.kobedirwin.workers.dev'].includes(location.hostname)?'/preview-api/':'https://bettinghub-publisher.kobedirwin.workers.dev/api/';
 const get=async route=>{const res=await fetch(api+route,{cache:'no-store'});if(!res.ok)throw Error();return res.json()};
 const add=(node,tag,value)=>{const el=document.createElement(tag);el.textContent=value;node.append(el);return el};
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Phoenix'}).format(new Date());
 const card=document.querySelector('#today-board'),grid=document.querySelector('#vip-cards'),records=document.querySelector('#records');
 try{
   if(card){
     const p=await get('free-pick/current');
     if(p.publishedDate!==today){card.textContent='No approved pick yet today. Check back before tipoff.';return}
     const d=p.details||{};
     card.replaceChildren();
     const title=d.selection||d.pick||'Approved free play';
     document.title=title+' | Free player prop • Kobe’s Betting Hub';
     document.querySelector('meta[name=description]').content=[title,d.event,d.reason].filter(Boolean).join(' • ').slice(0,155);
     add(card,'p',[today+' MST',d.sport,d.event].filter(Boolean).join(' • '));
     add(card,'h2',[title,d.line&&!title.includes(d.line)?d.line:'',d.odds].filter(Boolean).join(' '));
     if(d.confidence)add(card,'p','Confidence • '+d.confidence);
     const ul=add(card,'ul','');
     for(const note of String(d.reason||'').split(/[•\n]/).filter(x=>x.trim()))add(ul,'li',note);
     if(!d.reason&&p.imageUrl&&new URL(p.imageUrl).origin===new URL(api,location.href).origin){const img=add(card,'img','');img.alt=title;img.src=p.imageUrl;img.style.maxWidth='100%'}
   }else if(grid){
     const p=await get('vip-preview/current');
     if(p.date!==today)return;
     for(const item of p.previews.slice(0,3)){
       const link=add(grid,'a',[(item.sport||'Sport').toUpperCase(),item.stats?.[0]||item.topics?.[0],'VIP • $32.99/mo'].filter(Boolean).join(' · '));link.href='/join';
     }
   }else if(records){
     const data=await get('results'),period=document.querySelector('#period');
     document.querySelector('#cutoff').textContent='Through '+data.operatingDate+' MST • '+data.overall.wins+' wins, '+data.overall.losses+' losses • '+data.pending+' pending';
     const splits=data.byDay||[];
     if(!splits.length){period.disabled=true;records.textContent='Waiting for the next verified breakdown.';return}
     for(const size of [10,7])for(const date of [...new Set(splits.map(r=>r[0].slice(0,size)))].sort().reverse())add(period,'option',date).value=date;
     function show(){
       records.replaceChildren();
       const totals=new Map();
       for(const [date,source,sport,...counts] of splits){
         if(!date.startsWith(period.value))continue;
         const key=source+' • '+sport;
         totals.set(key,counts.map((n,i)=>n+(totals.get(key)?.[i]||0)));
       }
       for(const [key,[w,l,p,v]] of [...totals].sort(([a],[b])=>a.localeCompare(b))){
         const el=add(records,'article','');add(el,'strong',key);
         add(el,'div',w+' W · '+l+' L · '+p+' push · '+v+' void'+(w+l?' • '+(100*w/(w+l)).toFixed(1)+'%':''));
       }
     }
     period.onchange=show;show();
   }
 }catch{
   if(card)card.textContent='Today’s pick is unavailable. Check the free Discord.';
   if(records)document.querySelector('#cutoff').textContent='Results unavailable. Please try again later.';
 }
})();
