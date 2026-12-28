'use strict';
// One-time, operator-run migration. Never send messages or sync permissions here.
const {Client,GatewayIntentBits,ChannelType,PermissionFlagsBits:P}=require('discord.js');
const fs=require('node:fs/promises');
const guildId='1215407647155683358';
const groups=[
  ['👋 START HERE','1559311884258377868',['1215407647155683361','1543282349960204449','1539061878062583848']],
  ['📊 RESULTS & TOOLS','1539055688586891284',['verified-ledger','1571285899717771365','sport-alerts','1550942922520928256','1555358321744019506','1550273195079114792']],
  ['🏆 VIP',null,['1562152923725701141','1539055850075852911','1572327953612669084','1539055413633228881','1487451739459293336','1557117816228806786']],
  ['💬 COMMUNITY',null,['1276995106779693088','game-day-sweat','requests','track-a-slip']],
  ['🔒 STAFF ONLY',null,['master-board','1570287328918896680','1539135477355905094','1550684925718700172','1550992219555762216','1569551927115780187','1555357708780183612','1557117727657951302','1552534762021978202']],
];
const templates={
  'master-board':'1570287328918896680','verified-ledger':'1543282349960204449',
  'sport-alerts':'1543282349960204449','game-day-sweat':'1276995106779693088',
  requests:'1276995106779693088','track-a-slip':'1276995106779693088'
};
function snapshot(channels){
  return [...channels.values()].filter(Boolean).map(c=>({id:c.id,name:c.name,parent:c.parentId,position:c.rawPosition,
    acl:[...c.permissionOverwrites.cache.values()].map(o=>[o.id,o.type,String(o.allow.bitfield),String(o.deny.bitfield)]).sort()}));
}
function verify(before,after){
  for(const row of before){
    const current=after.find(c=>c.id===row.id);
    if(!current||JSON.stringify(row.acl)!==JSON.stringify(current.acl))throw Error('ACL changed for '+row.id+' — stop and inspect');
  }
}
async function setup(g,apply){
  const all=await g.channels.fetch(),before=snapshot(all);
  if(g.id!==guildId)throw Error('Expected KBH guild');
  for(const [,id,ids] of groups){
    if(id&&!all.get(id))throw Error('Missing category '+id);
    for(const i of ids)if(!templates[i]&&!all.get(i))throw Error('Missing channel '+i);
  }
  if(!apply)return console.log('Verified',before.length,'existing channels, use --apply to organize');
  const file='/private/tmp/kbh-channel-layout-'+Date.now()+'.json';
  await fs.writeFile(file,JSON.stringify(before),{flag:'wx',mode:0o600});
  console.log('Original positions and ACL backup',file);
  const order=[],placed=[];
  for(const [name,id,ids] of groups){
    let category=id?all.get(id):all.find(c=>c?.type===4&&c.name===name);
    if(!category)category=await g.channels.create({name,type:ChannelType.GuildCategory,
      permissionOverwrites:name.includes('STAFF')||name.includes('VIP')?[{id:g.id,deny:[P.ViewChannel]}]:[],reason:'Approved KBH navigation'});
    if(category.name!==name)await category.setName(name,'Approved KBH navigation');
    order.push(category.id);
    for(const i of ids){
      let room=all.get(i);
      if(templates[i]){
        room=all.find(c=>c?.name===i&&c.type===0);
        if(!room){
          const source=all.get(templates[i]);
          room=await g.channels.create({name:i,type:0,parent:category.id,
            permissionOverwrites:[...source.permissionOverwrites.cache.values()].map(o=>({id:o.id,type:o.type,allow:o.allow,deny:o.deny})),reason:'Approved KBH navigation'});
          verify([{...snapshot(new Map([[source.id,source]]))[0],id:room.id}],snapshot(new Map([[room.id,room]])));
          console.log('Created',i,room.id);
        }
      }
      if(room.parentId!==category.id)await room.setParent(category.id,{lockPermissions:false,reason:'Approved KBH navigation'});
      placed.push({channel:room.id,parent:category.id});
    }
  }
  const after=await g.channels.fetch();
  verify(before,snapshot(after));
  // Place uncategorized legacy rooms without changing their access.
  for(const [id,parent] of [['1571242111389667380',order[0]],['1569566456415260722',order[2]]]){
    const ch=after.get(id);
    if(ch&&!ch.parentId)await ch.setParent(parent,{lockPermissions:false,reason:'Preserve existing picks channels'});
  }
  const sorted=[...after.values()].filter(Boolean).sort((a,b)=>a.rawPosition-b.rawPosition);
  const categories=order.concat(sorted.filter(c=>c.type===4&&!order.includes(c.id)).map(c=>c.id));
  const texts=placed.map(p=>p.channel).concat(sorted.filter(c=>c.type===0&&!placed.some(p=>p.channel===c.id)).map(c=>c.id));
  await g.channels.setPositions([categories,texts].flatMap(list=>list.map((channel,position)=>({channel,position}))));
  const final=await g.channels.fetch();
  verify(before,snapshot(final));
  for(const p of placed)if(final.get(p.channel)?.parentId!==p.parent)throw Error('Unexpected parent '+p.channel);
  console.log('Permissions intact for',before.length,'existing channels. Verified parents',placed.length);
  for(const c of order)console.log(final.get(c).name,final.get(c).rawPosition);
}
if(require.main===module){
 const client=new Client({intents:[GatewayIntentBits.Guilds]});
 client.once('clientReady',async()=>{try{await setup(client.guilds.cache.get(guildId),process.argv.includes('--apply'))}
 catch(e){console.error(e.message);process.exitCode=1}finally{client.destroy()}});
 client.login(process.env.DISCORD_TOKEN).catch(e=>{console.error(e.message);process.exitCode=1});
}
module.exports={verify,snapshot};
