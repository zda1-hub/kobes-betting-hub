import Shell,{api} from '../shell'
import {useState,useEffect} from 'react'
import {io} from 'socket.io-client'
import {Lock,Hash,Send} from 'lucide-react'
const https=s=>/^https:\/\//.test(s||'')
function Tools({id}){
 const key='bank-'+id
 const [bank,balance]=useState(''),[unit,risk]=useState('1'),[posted,line]=useState(''),[other,now]=useState('')
 useEffect(()=>balance(localStorage[key]||''),[key])
 return <details><summary>Unit calculator &amp; lines</summary><article><p>Saved on this device only. Enter your own current line.</p>
 <label>Bankroll<input type="number" min="0" value={bank} onChange={e=>{balance(e.target.value);localStorage[key]=e.target.value}}/></label>
 <label>Unit %<input type="number" min="0" max="100" value={unit} onChange={e=>risk(e.target.value)}/></label>
 {bank&&unit&&+unit<=100&&+unit>=0&&+bank>=0&&<strong>1 unit = ${(+bank*+unit/100).toFixed(2)}</strong>}
 <div className="line"><label>Posted line<input type="number" value={posted} onChange={e=>line(e.target.value)}/></label><label>Current line<input type="number" value={other} onChange={e=>now(e.target.value)}/></label></div>
 {posted&&other&&<strong>Change {(+other- +posted).toFixed(2)}</strong>}</article></details>
}
function Hub({me}){
 const [room,go]=useState(()=>me.channels.find(c=>c.id===new URLSearchParams(location.search).get('channel'))||me.channels[0]),[items,set]=useState([]),[status,note]=useState(''),[text,edit]=useState(''),[busy,wait]=useState(false),[trend,preview]=useState(null)
 useEffect(()=>{
  set([]);note('');preview(null);edit('')
  if(!room||room.locked)return
  let active=true
  if(room.name==='trend search'){
   api('/api/trend').then(d=>active&&preview(d)).catch(e=>active&&note(e.message))
   return()=>{active=false}
  }
  const socket=io()
  const refresh=()=>api('/api/messages?channel='+room.id).then(d=>{if(active){set(d.messages);note('')}}).catch(e=>{if(active){set([]);note(e.message)}})
  socket.on('connect',refresh)
  socket.on('message',m=>{if(m.channel===room.id)set(old=>[...old.filter(x=>x.id!==m.id),m].sort((a,b)=>a.at.localeCompare(b.at)).slice(-100))})
  socket.on('remove',m=>set(old=>old.filter(x=>x.id!==m.id)))
  socket.on('refresh',()=>location.reload())
  socket.on('disconnect',()=>{set([]);note('Reconnecting…')})
  socket.on('connect_error',()=>note('Live feed unavailable. Check your connection.'))
  return()=>{active=false;socket.disconnect()}
 },[room])
 async function send(e){e.preventDefault();if(busy||!text.trim())return;wait(true);try{await api('/api/messages',{channel:room.id,text});edit('')}catch(e){note(e.message)}finally{wait(false)}}
 const trial=<a className="primary" href="https://kobesbettinghub.com/">Try VIP free for 2 days ↗</a>
 return <main className="hub"><aside><small className="eyebrow">{me.user.vip?'VIP':'FREE'} • {me.user.name}</small><div className="rooms">{me.channels.map(c=><button key={c.id} aria-pressed={room===c} onClick={()=>go(c)}>{c.locked?<Lock/>:<Hash/>}{c.name}</button>)}</div><Tools id={me.user.id}/></aside>
 <section key={room?.id}><h2>{room?.name||'No channels available'}</h2>{status&&<p role="status">{status}</p>}
 {room?.locked?<><p>This channel needs additional access.</p>{!me.user.vip&&trial}</>:room?.name==='trend search'?<><pre>{trend?.text}</pre>{me.user.vip?https(trend?.url)&&<a href={trend.url}>Search in Discord ↗</a>:trial}</>:<>
 {items.filter(m=>m.channel===room?.id).map(m=><article key={m.id}><div className="row">{https(m.avatar)&&<img src={m.avatar} className="avatar" alt=""/>}<strong>{m.author}</strong><small>{new Date(m.at).toLocaleString()}</small></div><pre>{m.text}</pre>{m.embeds?.map((e,j)=><blockquote key={j}><strong>{e.title}</strong><pre>{e.description}</pre>{e.fields?.map((f,k)=><p key={k}>{f.name} · {f.value}</p>)}{https(e.image)&&<img className="media" src={e.image} alt="Discord attachment"/>}</blockquote>)}{m.attachments?.filter(a=>https(a.url)).map(a=><a key={a.url} href={a.url} rel="noreferrer" target="_blank">{a.name} ↗ </a>)}</article>)}
 {room?.writable&&<form onSubmit={send}><input aria-label="Message" placeholder="Message the community" value={text} maxLength={1800} onChange={e=>edit(e.target.value)}/><button className="primary" aria-label="Send" disabled={busy}><Send/></button></form>}</>}</section></main>
}
export default function Home(){return <Shell>{me=><Hub me={me}/>}</Shell>}
