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
