import {useState,useEffect} from 'react'
import {api} from './shell'
import {when} from './Winners'
import {io} from 'socket.io-client'
const day=t=>new Date(t-7*3600000).toISOString().slice(0,10)
export default function Release({channels,open}){
 const [result,set]=useState()
 useEffect(()=>{
  let live=true,request=0
  const rooms=channels.filter(c=>!c.locked&&/writeups|expert picks|announcements/.test(c.name))
  const socket=io()
  async function refresh(){
   const n=++request
   const data=await Promise.allSettled(rooms.map(async room=>(await api('/api/messages?channel='+room.id)).messages.map(m=>({...m,room}))))
   if(live&&n===request)set({failed:data.some(x=>x.status==='rejected'),messages:data.flatMap(x=>x.value||[]).filter(m=>day(Date.parse(m.at))===day(Date.now())).sort((a,b)=>b.at.localeCompare(a.at))})
  }
  let timer
  const update=m=>{if(rooms.some(c=>c.id===m.channel)){clearTimeout(timer);timer=setTimeout(refresh,700)}}
  socket.on('message',update);socket.on('remove',update);socket.on('connect',refresh)
  socket.on('disconnect',()=>set(null))
  const poll=setInterval(refresh,60000)
  refresh()
  return()=>{live=false;clearTimeout(timer);clearInterval(poll);socket.disconnect()}
 },[channels])
 if(!result)return <p>Checking today’s channels…</p>
 return <section>{result.failed&&<p role="alert">Some channels couldn’t sync. Open the room to retry.</p>}
 <h2>Latest posts · MST</h2>
 {!result.messages.length&&<p>No posts from today in the latest synced messages.</p>}
 {result.messages.map(m=><article key={m.id} className="opsSummary"><small>{m.room.name} · {when(m.at)}</small>
 <pre>{m.text||m.embeds?.[0]?.title||'Media post'}</pre>
 {m.embeds?.map((e,i)=><pre key={i}>{e.description}</pre>)}
 <button onClick={()=>open(m.room)}>Open full channel</button></article>)}</section>
}
