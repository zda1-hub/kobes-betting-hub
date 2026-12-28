'use strict';
const {SlashCommandBuilder,PermissionFlagsBits:P}=require('discord.js');
const path=require('node:path'),fs=require('node:fs/promises');
const {day,key,report}=require('./editorial');
const guild='1215407647155683358',alerts='1587240436689281148',tracking='1587240450685796404';
const optIns={
  '🏀':['NBA','1587240653904019466'],'🏈':['NFL','1587240655023906962'],
  '🎓':['NCAAF','1587240656462413895'],'🏟️':['NCAAB','1587240657146089614'],'📊':['Cappers','1587240658496655480']
};
const panel='pick your alerts. tap again to turn one off.\n'+Object.entries(optIns).map(([e,[n]])=>e+' '+n).join('  ');
const slash=(name,d)=>new SlashCommandBuilder().setName(name).setDescription(d);
const commands=[
 slash('refer','Check your referral eligibility, link and pending rewards privately'),
 slash('sport-alerts','Set up the sport opt-in panel in sport-alerts').setDefaultMemberPermissions(P.ManageRoles),
 slash('records','Check a capper’s verified results or the whole community').addStringOption(o=>o.setName('source').setDescription('Exact capper name or leave blank for everyone')),
 slash('track','Track your own picks in track-a-slip')
  .addSubcommand(s=>s.setName('add').setDescription('Log a new play privately')
    .addStringOption(o=>o.setName('play').setDescription('Your play').setRequired(true).setMaxLength(140))
    .addIntegerOption(o=>o.setName('odds').setDescription('Signed American odds').setRequired(true).setMinValue(-100000).setMaxValue(100000))
    .addNumberOption(o=>o.setName('units').setDescription('Units risked').setRequired(true).setMinValue(.01).setMaxValue(1000)))
  .addSubcommand(s=>s.setName('grade').setDescription('Self report an outcome once')
    .addStringOption(o=>o.setName('id').setDescription('Slip ID').setRequired(true))
    .addStringOption(o=>o.setName('result').setDescription('Final result').setRequired(true).addChoices(...['W','L','P','V'].map(value=>({name:value,value})))))
  .addSubcommand(s=>s.setName('open').setDescription('List your open slips'))
  .addSubcommand(s=>s.setName('leaders').setDescription('Self reported ROI today and last 7 days. Ranking by units returned on risked units'))
];
function standings(rows,today,days){
 const totals=new Map();
 for(const r of rows){
  if(!['W','L','P'].includes(r.result)||r.date>today||Date.parse(today)-Date.parse(r.date)>=days*86400000)continue;
  const t=totals.get(r.owner)||{owner:r.owner,risk:0,net:0,count:0};
  t.risk+=r.units;t.count++;
  if(r.result==='W')t.net+=r.units*(r.odds>0?r.odds/100:100/Math.abs(r.odds));
  if(r.result==='L')t.net-=r.units;
  totals.set(r.owner,t);
 }
 return [...totals.values()].map(t=>({...t,roi:t.net/t.risk*100})).sort((a,b)=>b.roi-a.roi).slice(0,10);
}
function tracker(rows,source,today,overrides={}){
 const matches=rows.filter(r=>r.date<=today&&(!source||key(r.source)===key(source)));
 if(!matches.length)return 'no matching source found.';
 const confirmed=matches.filter(r=>['W','L'].includes(r.outcome));
 const summary=report(matches,today,source?Object.fromEntries(Object.entries(overrides).filter(([entry])=>entry.endsWith('|'+key(source)))):overrides);
 const wl=list=>list.filter(r=>r.outcome==='W').length+'–'+list.filter(r=>r.outcome==='L').length;
 const window=n=>wl(confirmed.filter(r=>Date.parse(today)-Date.parse(r.date)<n*86400000));
 const sports=new Map();
 for(const r of confirmed.filter(r=>r.date===today)){
  const name=r.league||r.sport||'other';
  if(!sports.has(name))sports.set(name,[]);
  sports.get(name).push(r);
 }
 return [source?matches[0].source:'whole channel','overall '+summary.story.whole_channel.record+' • last 5 days '+window(5)+' • last 30 days '+window(30),
 'today • '+([...sports].map(([s,list])=>s+' '+wl(list)).join(' • ')||'no verified decisions yet')].join('\n');
}
async function referral(i,query,vip){
 const link='https://kobesbettinghub.com/refer';
 const member=await i.guild.members.fetch({user:i.user.id,force:true});
 const eligible=[...vip].some(id=>member.roles.cache.has(id))||member.joinedTimestamp&&Date.now()-member.joinedTimestamp>=7*86400000;
 if(!eligible)return 'free members need 7 days in the server. check back then. '+link;
 try{
  const data=await query(`SELECT p.referral_code, COALESCE(SUM(r.reward_amount_cents) FILTER (WHERE r.status IN ('HOLDING','AWAITING_PAYOUT_SETUP','AWAITING_MEMBER_IDENTITY','READY','REVIEW_REQUIRED')),0) pending
    FROM referral_profiles p LEFT JOIN referral_rewards r ON r.referrer_discord_user_id=p.discord_user_id
    WHERE p.discord_user_id=$1 AND p.contact_email IS NOT NULL GROUP BY p.referral_code`,[i.user.id]);
  const entry=data?.rows?.[0];
  if(/^KBH-[A-Z0-9]{10}$/.test(entry?.referral_code))return 'your link → https://kobesbettinghub.com/join?ref='+entry.referral_code+'\npending review or payout • $'+(Number(entry.pending)/100).toFixed(2)+'\n'+link;
 }catch{console.warn('Referral lookup unavailable, sending member to the secure portal');}
 return 'you meet the server time requirement. confirm eligibility and get your link or check payouts here → '+link;
}
let serial=Promise.resolve();
async function slips(i,root){
 const file=path.join(root,'community-slips.json');
 const rows=await fs.readFile(file,'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
 const owner=i.user.id,today=day(new Date().toISOString()),o=i.options,cmd=o.getSubcommand();
 if(cmd==='leaders'){
  const rank=n=>standings(rows,today,n).map((t,j)=> (j+1)+'. <@'+t.owner+'> '+t.roi.toFixed(1)+'% ('+t.count+' settled)').join('\n')||'no settled slips';
  return 'self reported ROI • by day logged, MST\ntoday\n'+rank(1)+'\nlast 7 days\n'+rank(7);
 }
 const open=rows.filter(r=>r.owner===owner&&!r.result);
 if(cmd==='open')return open.slice(-10).map(r=>r.id+' • '+r.play).join('\n')||'no open slips';
 let response;
 if(cmd==='add'){
  const odds=o.getInteger('odds');
  if(Math.abs(odds)<100)return 'use American odds like +110 or -120.';
  if(open.length>=10)return 'grade an open play first.';
  const id=i.id;
  if(rows.some(r=>r.id===id))return 'already logged '+id;
  rows.push({owner,id,date:today,odds,units:o.getNumber('units'),play:o.getString('play')});
  response='saved • '+id+'\nuse /track grade with that id. self reported ROI appears under your Discord name.';
 }else{
  const r=open.find(r=>r.id===o.getString('id'));
  if(!r)return 'no matching open slip.';
  r.result=o.getString('result');response='recorded '+r.result+' for '+r.id;
 }
 await fs.mkdir(root,{recursive:true});await fs.writeFile(file+'.tmp',JSON.stringify(rows),{mode:0o600});
 await fs.rename(file+'.tmp',file);
 return response;
}
async function handle(i,{root,query,vip,records}){
 if(!i.isChatInputCommand()||!commands.some(c=>c.name===i.commandName))return false;
 await i.deferReply({flags:64});
 const say=content=>i.editReply({content,allowedMentions:{parse:[]}});
 try{
  if(i.guildId!==guild)await say('use this in kobe’s betting hub.');
  else if(i.commandName==='refer')await say(await referral(i,query,vip));
  else if(i.commandName==='records')await say(await records(i.options.getString('source')));
  else if(i.commandName==='track'){
   if(i.channelId!==tracking)await say('use /track in <#'+tracking+'>');
   else {const work=serial.then(()=>slips(i,root));serial=work.catch(()=>{});await say(await work);}
  }else if(i.channelId===alerts&&i.memberPermissions.has(P.ManageRoles)){
   const last=await i.channel.messages.fetch({limit:50});
   const msg=last.find(m=>m.author.id===i.client.user.id&&m.content===panel)||await i.channel.send({content:panel,allowedMentions:{parse:[]}});
   for(const emoji of Object.keys(optIns))await msg.react(emoji);
   await say('ready • '+msg.url);
  }else await say('staff only in <#'+alerts+'>');
 }catch{await say('couldn’t verify that request. check again shortly.');}
 return true;
}
async function react(reaction,user,add){
 const m=reaction.message;
 if(user.bot||m.guildId!==guild||m.channelId!==alerts)return;
 if(m.partial)await m.fetch();
 if(m.author.id!==m.client.user.id||m.content!==panel)return;
 const binding=optIns[reaction.emoji.name];
 if(!binding)return;
 const [name,id]=binding,role=await m.guild.roles.fetch(id,{force:true});
 if(role?.name!==name||role.permissions.bitfield!==0n||!role.editable||m.guild.channels.cache.some(c=>c.permissionOverwrites?.cache.get(id)?.allow.bitfield))return;
 const member=await m.guild.members.fetch(user.id);
 if(!member.user.bot)await member.roles[add?'add':'remove'](id,'Self service sport alert preference');
}
module.exports={commands,handle,react,standings,tracker,referral};
