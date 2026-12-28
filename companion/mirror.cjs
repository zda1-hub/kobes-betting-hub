const {day,ingest,reel,hash}=require('./board.cjs')
async function mirror(s,env=process.env){
 const token=env.BOARD_TOKEN,bot=env.BOARD_BOT_ID
 if(!token||!bot)return
 async function get(endpoint){
  const r=await fetch('https://discord.com/api/v10/'+endpoint,{headers:{Authorization:'Bot '+token},signal:AbortSignal.timeout(7000)})
  if(!r.ok)throw Error('Discord unavailable ('+r.status+')')
  return r.json()
 }
 for(const channel of (env.BOARD_CHANNEL_IDS||'').split(',').filter(Boolean)){
  if(!/^\d+$/.test(channel))throw Error('Invalid channel ID')
  const route='channels/'+channel,room=await get(route)
  if(room.guild_id!==env.DISCORD_GUILD_ID||!room.name.includes('approval'))throw Error('Unexpected approval channel')
  const msgs=(await get(route+'/messages?limit=100')).reverse()
  for(const m of msgs){
   if(m.author.id!==bot||m.channel_id!==channel)continue
   const date=day(Date.parse(m.timestamp)),a=m.attachments[0],embed=m.embeds[0],buttons=m.components.flatMap(r=>r.components||[])
   const key=m.id+':'+(m.edited_timestamp||'')
   if(s.db.prepare('SELECT 1 FROM seen WHERE id=?').get(key))continue
   if(a?.filename.endsWith('.json')&&m.content.startsWith('**KBH • ')&&a.size<150000&&new URL(a.url).hostname==='cdn.discordapp.com'){
    const r=await fetch(a.url,{redirect:'error',signal:AbortSignal.timeout(6000)})
    if(!r.ok)throw Error('Expired private attachment')
    const d=await r.json()
    if(d.status==='PENDING_APPROVAL')ingest(s,a.filename.slice(0,-5),d,date)
   }else if(buttons.some(x=>x.custom_id&&!x.disabled)){
    const media=m.attachments.find(f=>/^(image|video)\//.test(f.content_type))?.url||embed?.image?.url
    if(a?.content_type?.startsWith('video/')&&embed?.description){
      for(const item of reel(m.id,embed.description,media,date,m.content.match(/\d{4}-\d\d-\d\dT[\d:.]+Z/)?.[0]))s.put(item)
    }else{
     const copy=[m.content,...m.embeds.flatMap(e=>[e.description,...(e.fields||[]).map(f=>f.name+' • '+f.value)])].filter(Boolean).join('\n')
     s.put({id:m.id,title:embed?.title||'Review pick',date,copy,media,folder:/exclusive|expert/.test(room.name)?'Expert picks':'Pick approvals',error:'Original approval card. Check the final payload in Discord before release.'})
    }
   }else if(buttons.length)s.db.prepare("UPDATE cards SET status='Archived' WHERE substr(id,1,?)=? AND status='Pending'").run(m.id.length,m.id)
   s.db.prepare('INSERT OR IGNORE INTO seen VALUES(?)').run(key)
  }
 }
}
module.exports={mirror}
