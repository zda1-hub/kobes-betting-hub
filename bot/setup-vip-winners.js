// Stage without opening any channel to members. Never change existing permissions.
const {REST,PermissionFlagsBits:P}=require('discord.js')
const guild='1215407647155683358'
const topics={
 'todays-winners':'Featured wins first. Verified results and clearly labeled continuing trends rotate out after 36 hours.',
 'writeup-wins':'Kobe’s graded writeup wins. Check each graphic for the selection, odds and final result.',
 'expert-wins':'Verified expert wins with source attribution and final stats. The full record includes losses.',
 'hot-streaks':'Verified runs and continuing trends with sample sizes and tracking periods. Trends are not new wins.'
}
async function run(){
 const api=new REST().setToken(process.env.DISCORD_TOKEN)
 const path='/guilds/'+guild+'/channels'
 const existing=await api.get(path),bot=await api.get('/users/@me')
 const category=existing.find(c=>c.name==='🔒 STAFF ONLY'&&c.type===4)
 if(!category)throw Error('Staff category missing')
 const acl=[{id:guild,type:0,deny:String(P.ViewChannel)},{id:bot.id,type:1,allow:String(P.ViewChannel|P.ReadMessageHistory|P.SendMessages|P.AttachFiles|P.ManageMessages)}]
 for(const [name,topic] of Object.entries(topics)){
  let c=existing.find(c=>c.name===name)
  if(!c&&process.argv.includes('--apply'))c=await api.post(path,{body:{name,type:0,parent_id:category.id,topic,permission_overwrites:acl},reason:'KBH private winners staging'})
  if(!c){console.log('Missing',name);continue}
  const live=await api.get('/channels/'+c.id)
  if(live.parent_id!==category.id||live.topic!==topic||!live.permission_overwrites.some(o=>o.id===guild&&(BigInt(o.deny)&P.ViewChannel))||live.permission_overwrites.some(o=>o.id!==bot.id&&(BigInt(o.allow)&P.ViewChannel)))throw Error('Check existing channel '+name)
  console.log(name,live.id,'private, topic verified')
 }
}
run().catch(e=>{console.error(e.status||e.name,e.code||'Verify private channels');process.exitCode=1})
