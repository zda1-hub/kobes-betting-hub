import Release from '../Release'
import {Winners,Recaps,useResults} from '../Winners'
import TrendSearch from '../TrendSearch'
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
 const [tab,choose]=useState('Home'),[welcome,greet]=useState(true)
 const {data,error}=useResults()
 useEffect(()=>greet(!localStorage['tour'+me.user.id]),[])
 const [room,go]=useState(()=>me.channels.find(c=>c.id===new URLSearchParams(location.search).get('channel'))||me.channels[0]),[items,set]=useState([]),[status,note]=useState(''),[text,edit]=useState(''),[busy,wait]=useState(false),[trend,preview]=useState(null)
 useEffect(()=>{
  set([]);note('');preview(null);edit('')
  if(tab!=='Discord'||!room||room.locked)return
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
 },[room,tab])
 async function send(e){e.preventDefault();if(busy||!text.trim())return;wait(true);try{await api('/api/messages',{channel:room.id,text});edit('')}catch(e){note(e.message)}finally{wait(false)}}
 const trial=<a className="primary" href="https://kobesbettinghub.com/">Try VIP free for 2 days ↗</a>
 const open=c=>{go(c);choose('Discord')}
 return <main className="vip">
 <div className="destinations">{['Home','Daily release','Recaps','Trend search','Chat','Discord','Account'].map(x=><button key={x} aria-pressed={tab===x} onClick={()=>choose(x)}>{x}</button>)}</div>
 {error&&<p role="alert">{error}</p>}
 {tab==='Home'&&<>
 {welcome&&<div className="tour"><strong>welcome to the hub, {me.user.name}</strong><p>start with daily release for the picks. check recaps for wins and misses, search a trend or jump into chat. billing is under account.</p><button onClick={()=>{localStorage['tour'+me.user.id]='1';greet(false)}}>Got it</button></div>}
 <Winners data={data}/>
 <div className="line"><h2>Inside VIP</h2><a href="https://kobesbettinghub.com/managemembership">Manage membership ↗</a></div>
 <div className="quick">{me.channels.filter(c=>!c.locked).map(c=><button key={c.id} onClick={()=>c.name==='trend search'?choose('Trend search'):open(c)}><Hash/>{c.name}</button>)}</div></>}
 {tab==='Account'&&<section><h2>VIP membership</h2><p>Connected as {me.user.name} through Discord.</p><a className="primary" href="https://kobesbettinghub.com/managemembership">Manage membership ↗</a><p><a href="https://kobesbettinghub.com/refer">Referrals ↗</a></p><Tools id={me.user.id}/><button onClick={()=>{greet(true);choose('Home')}}>Show welcome guide</button></section>}
 {tab==='Recaps'&&<Recaps data={data}/>}
 {tab==='Trend search'&&<><TrendSearch markets={data?.stats?.markets||[]}/><a href={'https://discord.com/channels/1215407647155683358/'+me.channels.find(c=>c.name==='trend search')?.id}>Open full Discord search ↗</a></>}
 {['Daily release','Chat'].includes(tab)&&<><h1>{tab}</h1><p>{tab==='Chat'?'Choose a room to follow the conversation.':'Read the latest published picks and breakdowns directly from the original channels.'}</p>
 <div className="quick">{me.channels.filter(c=>!c.locked&&(tab==='Chat'?c.name.includes('chat'):/writeups|expert picks|announcements/.test(c.name))).map(c=><button key={c.id} onClick={()=>open(c)}><Hash/>{c.name}</button>)}</div></>}
 {tab==='Daily release'&&<Release channels={me.channels} open={open}/>}{tab==='Discord'&&<div className="hub"><aside><small className="eyebrow">VIP • {me.user.name}</small><div className="rooms">{me.channels.map(c=><button key={c.id} aria-pressed={room===c} onClick={()=>c.name==='trend search'?choose('Trend search'):open(c)}>{c.locked?<Lock/>:<Hash/>}{c.name}</button>)}</div></aside>
 <section key={room?.id}><h2>{room?.name||'No channels available'}</h2>{status&&<p role="status">{status}</p>}
 {room?.locked?<><p>This channel needs additional access.</p>{!me.user.vip&&trial}</>:room?.name==='trend search'?<><pre>{trend?.text}</pre>{me.user.vip?https(trend?.url)&&<a href={trend.url}>Search in Discord ↗</a>:trial}</>:<>
 {items.filter(m=>m.channel===room?.id).map(m=><article key={m.id}><div className="row">{https(m.avatar)&&<img src={m.avatar} className="avatar" alt=""/>}<strong>{m.author}</strong><small>{new Date(m.at).toLocaleString()}</small></div><pre>{m.text}</pre>{m.embeds?.map((e,j)=><blockquote key={j}><strong>{e.title}</strong><pre>{e.description}</pre>{e.fields?.map((f,k)=><p key={k}>{f.name} · {f.value}</p>)}{https(e.image)&&<img className="media" src={e.image} alt="Discord attachment"/>}</blockquote>)}{m.attachments?.filter(a=>https(a.url)).map(a=><a key={a.url} href={a.url} rel="noreferrer" target="_blank">{a.name} ↗ </a>)}</article>)}
 {room?.name.includes('chat')&&!room.locked&&!room.writable&&<a href={'https://discord.com/channels/1215407647155683358/'+room.id}>Reply in Discord ↗</a>}{room?.writable&&<form onSubmit={send}><input aria-label="Message" placeholder="Message the community" value={text} maxLength={1800} onChange={e=>edit(e.target.value)}/><button className="primary" aria-label="Send" disabled={busy}><Send/></button></form>}</>}</section></div>}</main>
}
export default function Home(){return <Shell>{me=><Hub me={me}/>}</Shell>}
