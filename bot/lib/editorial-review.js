const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {PermissionFlagsBits:P}=require('discord.js');
const {normalize,report,drafts,board,free,key,day,previousArizonaDate}=require('./editorial');
const {sourcePacketPath,gradeWagerRows}=require('./wager-ledger');
const {sourceEvidence}=require('./source-review');
const {isPublishedRow}=require('./recap');
const {eligibleFreeRows,packetMatchesRow}=require('./free-pick-delivery');
const {freeHtml,story}=require('./editorial-art');
const {safeXPostLength}=require('./free-pick-x');
const hash=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0,22);
const quiet={parse:[],repliedUser:false};
async function read(file,fallback){
  try{return JSON.parse(await fs.readFile(file,'utf8'))}catch(e){if(e.code==='ENOENT')return fallback;throw e}
}
async function save(file,value){
  await fs.writeFile(file+'.tmp',JSON.stringify(value),{mode:0o600});
  await fs.rename(file+'.tmp',file);
}
function privateRoom(c,cfg){
  if(!c?.isTextBased()||c.guildId!==cfg.guild||c.id!==cfg.review||!/approval/i.test(c.name))return false;
  const roles=[c.guild.roles.everyone,c.guild.roles.cache.get(cfg.vip),...[...c.guild.roles.cache.values()].filter(r=>/^free$/i.test(r.name))];
  return roles.every(role=>role&&c.permissionsFor(role)?.has(P.ViewChannel)===false);
}
function validate(d){
  if(d.options)throw Error('Choose a spotlight number first');
  if(d.x_main_post&&(safeXPostLength(d.x_main_post)>=240||/https?:|#/.test(d.x_main_post)))throw Error('Check main post length and links');
  if(d.media_attachment&&!/^https:\/\//.test(d.media_attachment.source_url))throw Error('Add a verified player photo or GIF first');
  if(d.plays?.some(p=>p.reason==='Needs box score review'))throw Error('Review incomplete miss reasons');
  if(d.graphic_data&&!d.graphic_data.player_cutout.cutout_png_url)throw Error('Add an off board cutout first');
  if(d.featured_player&&!d.featured_player.cutout_png_url)throw Error('Add the player cutout first');
}
function createEditorial(cfg){
  const dir=path.join(cfg.root,'daily-editorial');
  const file=id=>path.join(dir,id+'.json');
  let running=false;
  async function send(c,id,d,revision=1){
    const token=hash([id,revision,d]);
    const msg=await c.send({allowedMentions:quiet,nonce:token,enforceNonce:true,
      content:'**KBH • '+id+'**  |  private draft v'+revision+'\n'+(d.prompt||'Reply APPROVED or DENY. To revise, reply EDIT followed by the updated JSON.')+
        '\nApproval saves the decision here. No automatic social posting.',
      files:[{attachment:Buffer.from(JSON.stringify(d,null,2)),name:id+'.json'}]});
    await save(file(msg.id),{id,revision,d});
    await save(file(id),{message:msg.id,revision,digest:hash(d),status:'PENDING_APPROVAL'});
    console.log('KBH editorial draft',id,msg.url);
  }
  async function tick(now=new Date(),force=false){
    if(running||!cfg.review||await cfg.paused())return;
    running=true;
    try{
      await fs.mkdir(dir,{recursive:true});
      const end=previousArizonaDate(now),date=day(now.toISOString());
      const c=await cfg.client.channels.fetch(cfg.review,{force:true});
      if(!privateRoom(c,cfg))throw Error('Private approval room unavailable');
      const raw=(await cfg.readRows()).filter(r=>isPublishedRow(r)&&Number.isFinite(Date.parse(r.published_at))&&day(r.published_at)<=date);
      const queue=async(id,d)=>{
        if(!d)return;
        const old=await read(file(id));
        if(old&&((!force&&old.revision>1)||old.status!=='PENDING_APPROVAL'||old.digest===hash(d)))return;
        await send(c,id,d,(old?.revision||0)+1);
      };
      for(const row of eligibleFreeRows(raw,date,cfg.free)){
        const packet=await cfg.packet(row);
        if(packetMatchesRow(packet,row)){
          try{const d=free(packet);
          const extraction=packet.analysis.extraction;
          const play=extraction.plays?.[0]||extraction;
          const fields={PLAYER_NAME:play.player_name||'',TEAM_NAME:play.team_name||'',PROP_LINE:play.line||'',PROP_STAT:play.market||'',ODDS:play.odds_american||'',PLAYER_CUTOUT_PNG_URL:''};
          const facts=sourceEvidence(packet);
          for(let i=0;i<6;i++)fields['BULLET_'+(i+1)]=facts[i]||'';
          await queue('free-'+hash(row.pick_id),{...d,fields})}catch(e){console.warn('Free draft held',e.message)}
        }
      }
      const expanded=[];
      const byDate=new Map();
      for(const r of raw){
        if(!byDate.has(r.operating_date))byDate.set(r.operating_date,[]);
        byDate.get(r.operating_date).push(r);
      }
      for(const [op,rows] of byDate){
        if(!/^\d{4}-\d{2}-\d{2}$/.test(op))continue;
        const result=await gradeWagerRows({rows,date:op,root:cfg.queue,file:path.join(cfg.root,'wager-results-'+op+'.json'),grade:async()=>({status:'PENDING'})});
        expanded.push(...result.rows);
      }
      const rows=normalize(expanded,cfg);
      const r=report(rows,end,await read(file('overrides'),{}));
      const items=drafts(r,end);
      for(const [kind,d] of Object.entries(items))await queue(kind+'-'+end,d);
      const claims=[];
      for(const row of raw.filter(x=>rows.some(y=>y.date===date&&(y.parent_pick_id||y.pick_id)===x.pick_id))){
        const p=sourcePacketPath(cfg.queue,row.pick_id);
        const packet=p&&await read(p);
        if(packet?.pick_id===row.pick_id)claims.push(...sourceEvidence(packet));
      }
      await queue('board-'+date,board(rows,r,date,claims));
      console.log('KBH editorial ledger',end,JSON.stringify({yesterday:r.yesterday.length,decisions:r.story.whole_channel.total_graded,pending:r.open,types:Object.keys(items)}));
      if(!r.yesterday.some(x=>['W','L'].includes(x.outcome))||!r.story.whole_channel.total_graded||!cfg.recap||cfg.recap===cfg.review)return;
      const dest=await cfg.channel(cfg.recap);
      if(dest.guildId!==cfg.guild||!/recap/i.test(dest.name)||/approval|review/i.test(dest.name))return;
      const marker='tracker-'+end;
      const last=await read(file(marker));
      if(last?.digest===hash(r.discord))return;
      const payload={allowedMentions:quiet,embeds:[{description:r.discord,color:0xff5500,footer:{text:marker}}]};
      const msg=last?await dest.messages.fetch(last.message):null;
      if(msg&&msg.author.id!==cfg.client.user.id)throw Error('Unexpected tracker author');
      const sent=msg?await msg.edit(payload):await dest.send({...payload,nonce:marker,enforceNonce:true});
      await save(file(marker),{message:sent.id,digest:hash(r.discord)});
      console.log('KBH tracker receipt',sent.url);
    }finally{running=false}
  }
  async function reply(m){
    if(m.author.bot||m.channelId!==cfg.review||!m.reference?.messageId||!privateRoom(m.channel,cfg)||!cfg.authorized(m))return;
    const old=await read(file(m.reference.messageId));
    if(!old)return;
    if(running)return m.reply({content:'Update in progress. Please retry shortly.',allowedMentions:quiet});
    running=true;
    let refresh=false;
    try{
      const state=await read(file(old.id));
      if(state?.message!==m.reference.messageId||state.status!=='PENDING_APPROVAL')return;
      const text=m.content.trim();
      const match=text.match(/^OVERRIDE:\s*(.+?)\s+(?:is |to )?(\d+)[–-](\d+)(?:\s*\((\d+(?:\.\d+)?)%\))?$/i);
      if(match){
        const overrides=await read(file('overrides'),{});
        const [source,label='All Time']=match[1].split(' / ');
        if(!key(source)||Number(match[4])>100)throw Error('Invalid correction');
        const item={through:previousArizonaDate(),w:+match[2],l:+match[3],pct:match[4]??null,by:m.author.id,reference:m.id};
        await save(file('correction-'+m.id),{source,label,...item});
        overrides[label+'|'+key(source)]=item;
        await save(file('overrides'),overrides);
        refresh=true;
      }else if(/^EDIT\s+/i.test(text)||old.d.options&&/^[1-5]$/.test(text)){
        const d=old.d.options&&/^[1-5]$/.test(text)?old.d.options[+text-1]:JSON.parse(text.replace(/^EDIT\s+/i,''));
        if(!d||typeof d!=='object'||Array.isArray(d))throw Error('Invalid draft');
        await send(m.channel,old.id,{...d,status:'PENDING_APPROVAL'},old.revision+1);
      }else if(/^(APPROVED|DENY)$/.test(text)){
        if(text==='APPROVED')validate(old.d);
        const status=text==='APPROVED'?'APPROVED_TO_POST':'DENIED';
        const files=[];
        if(text==='APPROVED'){
          if(old.id.startsWith('expertStory-'))files.push({attachment:await story(old.d),name:'tracker.png'});
          if(old.id.startsWith('free-'))files.push({attachment:Buffer.from(await freeHtml(old.d.fields)),name:'free-play.html'});
        }
        await save(file(old.id),{...state,status,by:m.author.id,d:{...old.d,status}});
        await m.reply({content:old.id+' • '+status,files,allowedMentions:quiet});
      }
    }catch(e){await m.reply({content:'Held for review. '+(e instanceof SyntaxError?'Send valid JSON after EDIT.':e.message.slice(0,120)),allowedMentions:quiet})}finally{running=false}
    if(refresh)await tick(new Date(),true);
  }
  return {tick,reply};
}
module.exports={createEditorial,privateRoom,validate};
