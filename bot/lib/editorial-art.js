const fs=require('node:fs/promises');
const path=require('node:path');
const sharp=require('sharp');
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
async function freeHtml(fields){
 const template=await fs.readFile(path.join(__dirname,'../../templates/editorial-free.html'),'utf8');
 return template.replace(/{{(\w+)}}/g,(_,k)=>{
   let s=String(fields[k]??'').trim();
   if(!s||k==='PLAYER_CUTOUT_PNG_URL'&&!/^https:\/\//.test(s))throw Error('Missing '+k);
   if(k==='ODDS')s=s.replace(/[()]/g,'');
   if(['PLAYER_NAME','PROP_LINE','PROP_STAT'].includes(k))s=s.toUpperCase();
   return esc(s);
 });
}
async function story(s){
 const parts=['<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><defs><pattern id="grid" width="120" height="120" patternUnits="userSpaceOnUse"><path d="M120 0H0V120" stroke="#323232" stroke-width="3" fill="none"/></pattern></defs><rect width="1080" height="1920" fill="#151515"/><rect width="1080" height="1920" fill="url(#grid)"/>'];
 const orange='#ff5500';
 const box=(x,y,w,h,color,border=color,r=16)=>parts.push('<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+color+'" stroke="'+border+'" stroke-width="3"/>');
 const text=(x,y,t,n=38,color='white',center=true)=>parts.push('<text x="'+x+'" y="'+y+'" text-anchor="'+(center?'middle':'start')+'" font-family="DejaVu Sans, sans-serif" font-weight="bold" font-size="'+n+'" fill="'+color+'">'+esc(t)+'</text>');
 box(390,100,300,66,orange,orange,33);text(540,146,'DAILY RECAP',34);
 text(540,245,'KOBE’S BETTING HUB',58);parts[parts.length-1]=parts.at(-1).replace('BETTING','<tspan fill="#ff5500">BETTING</tspan>');
 box(400,275,280,3,orange);text(540,390,'LEAKED EXPERTS TRACKER',60);
 text(540,445,'EVERY BOT & EXCLUSIVE PICK GRADED | INSIDE THE HUB',27,'#bbb');
 function card(y,h,title,list){
   box(98,y,884,h,'#222','#555');box(100,y,880,10,orange);text(128,y+65,title,39,'white',false);
   box(100,y+90,880,1,'#444');
   if(!list.length)text(540,y+155,'No qualifying sample',33,'#aaa');
   list.forEach((r,i)=>{
     const label=(r.label?r.label+' • ':'')+r.source;
     const size=Math.min(35,Math.floor(1100/label.length));
     if(size<22)throw Error('Shorten sample label');
     text(128,y+148+i*55,label,size,'white',false);text(809,y+148+i*55,r.record,32);text(914,y+148+i*55,r.pct,30,orange);
   });
 }
 card(500,235,'YESTERDAY’S BEST',s.yesterdays_best);
 card(770,290,'BEST SAMPLE WINNERS',s.best_sample_winners);
 card(1095,350,'OVERALL LEADERS',s.overall_leaders);
 box(98,1490,884,200,'#222',orange);box(98,1490,884,68,orange);text(540,1538,'Whole Channel Total',38);
 text(540,1614,'WHOLE CHANNEL: '+s.whole_channel.record+' ('+s.whole_channel.pct+')',39);
 text(540,1664,s.whole_channel.total_graded+' Total Picks Graded Win/Loss',31,'#bbb');
 box(240,1750,600,120,'#222',orange);text(540,1800,'JOIN THE HUB • LINK IN BIO',34);text(540,1848,'kobesbettinghub.com',30,'#bbb');
 return sharp(Buffer.from(parts.join('')+'</svg>')).png().toBuffer();
}
module.exports={freeHtml,story};

async function poster(d){
 const wr=d.featured_player, board=d.graphic_data, spot=d.graphic;
 const player=wr||board?.player_cutout||spot;
 const url=player?.cutout_png_url;
 if(!url||!/^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net|[a-z0-9.-]+\.supabase\.co|kobesbettinghub\.com)\//i.test(url))throw Error('Supply a transparent cutout from Discord or the Hub');
 const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!res.ok||Number(res.headers.get('content-length'))>8000000)throw Error('Cutout unavailable');
 const data=Buffer.from(await res.arrayBuffer());
 const image=sharp(data,{limitInputPixels:24000000});
 const meta=await image.metadata();
 if(meta.format!=='png'||!meta.hasAlpha||data.length>8000000)throw Error('Use a transparent PNG');
 const h=wr?1440:1350;
 const png=await image.resize(430,h-555,{fit:'contain',background:'#00000000'}).png().toBuffer();
 const {svg,orange,box,label}=posterCanvas(h);
 box(54,52,295,65,orange);label(202,95,wr?'DAILY RECAP':board?'TODAY’S RELEASE':spot.pill,33,'white',270);
 label(694,103,'KOBE’S BETTING HUB',55,'white',650);
 svg[svg.length-1]=svg.at(-1).replace('BETTING','<tspan fill="#ff5500">BETTING</tspan>');
 label(540,215,wr?'WRITEUPS RECAP':board?'DAILY BOARD RELEASE':'HOT STREAK SPOTLIGHT',64);
 label(540,272,wr?'YESTERDAY’S PLAYS & POST-GAME BREAKDOWN':board?'EXCLUSIVE SOURCES & WRITEUPS DROPPED':spot.source_type,35,'#aaa');
 box(50,325,440,h-555,'#191919',orange);
 label(270,h-183,player.name||player.player_name||player.player,30,'white',430);
 if(wr){
   if(d.plays.length>3)throw Error('Use multiple cards for more than three plays');
   d.plays.forEach((p,i)=>{
     const y=325+i*280,col=p.result==='CASHED'?'#3dcc7a':p.result==='MISSED'?'#ff5a5a':'#aaa';
     box(515,y,520,255,'#202020',col);label(775,y+49,p.result,36,col);
     label(775,y+103,p.line,31,'white',490);label(775,y+158,p.final_stat,29,'white',490);
     label(775,y+213,p.reason?'REASON: '+p.reason:p.note||p.result,27,orange,490);
   });
 }else{
   box(515,325,520,730,'#202020',orange);
   const lines=board?[board.exclusive_plays_count+' EXCLUSIVE PLAYS',board.writeups_count+' FULL WRITEUPS','HOT EXCLUSIVES LIVE NOW',...board.hot_exclusives.map(r=>r.source+' '+r.record+' ('+r.pct+')')]:[spot.record,spot.pct+' WIN RATE',spot.source,spot.label,spot.source_type];
   lines.forEach((t,i)=>label(775,470+i*116,t,i===0?100:46,i===1?orange:'white',475));
 }
 box(50,h-155,980,92,'#191919',orange);
 label(540,h-113,wr?'YESTERDAY '+d.records.yesterday+' | OVERALL '+d.records.overall:board?'SNEAK PEEK IN REPLIES ↓':spot.bottom,32);
 label(540,h-79,wr?'Transparency & accountability every day.':board?'Anonymous trends & hit-rate teasers posted below':spot.label,24,'#bbb');
 label(540,h-20,'JOIN THE HUB • kobesbettinghub.com',26);
 return sharp(Buffer.from(svg.join('')+'</svg>')).composite([{input:png,left:55,top:325}]).png().toBuffer();
}
module.exports.poster=poster;

function posterCanvas(h){
 const svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="'+h+'"><defs><pattern id="p" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" stroke="#242424" fill="none"/></pattern></defs><rect width="1080" height="'+h+'" fill="#121212"/><rect width="1080" height="'+h+'" fill="url(#p)"/>'];
 const orange='#ff5500';
 const box=(x,y,w,height,fill,stroke=fill)=>svg.push('<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+height+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="3" rx="14"/>');
 const label=(x,y,str,size=32,color='#fff',w=960)=>{
   const n=Math.min(size,Math.floor(w/(Math.max(1,[...str].length)*.64)));
   if(n<17)throw Error('Shorten card copy to fit');
   svg.push('<text x="'+x+'" y="'+y+'" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="'+n+'" font-weight="bold" fill="'+color+'">'+esc(str)+'</text>');
 };
 return {svg,orange,box,label};
}
module.exports.posterCanvas=posterCanvas;
