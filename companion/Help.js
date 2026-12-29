import {useEffect,useState,useRef} from 'react'
import {io} from 'socket.io-client'
import {MessageCircle,Send,X} from 'lucide-react'
import {api} from './shell'

export default function Help({me}){
 const owner=me.user.owner
 const [tab,show]=useState(''),[id,select]=useState(''),[notice,alert]=useState(''),[error,fail]=useState('')
 const [view,set]=useState({list:[],messages:[],log:[]}),[text,edit]=useState(''),[busy,wait]=useState(false)
 const [now,time]=useState(Date.now()),[version,refresh]=useState(0)
 const dialog=useRef(),end=useRef()
 const current=view.list.find(x=>x.id===id)
 const commands=tab==='Commands'
 const path=commands?'/api/owner':'/api/support'
 function change(next,key=''){
  edit('');select(key);show(next);fail('');set({list:[],messages:[],log:[]})
 }
 async function open(key){
  try{
   if(owner&&key!==id)await api('/api/support',{op:'claim',id:key})
   if(key===id&&tab==='Support'){alert('');return}
   alert(n=>n===key?'':n);change('Support',key)
  }catch(e){fail(e.message)}
 }
 useEffect(()=>{
  if(!me.supportReady)return
  const socket=io()
  socket.on('support',()=>refresh(n=>n+1))
  socket.on('connect',()=>refresh(n=>n+1))
  if(owner){
   socket.on('question',key=>alert(key))
   const key=new URLSearchParams(location.search).get('support')
   if(key){history.replaceState(null,'',location.pathname);open(key)}
  }
  return ()=>socket.disconnect()
 },[])
 useEffect(()=>{
  if(!tab)return
  let live=true
  api(path+(id?'?id='+id:'')).then(data=>{
   if(!live)return
   set(v=>({...v,...data}))
   if(data.serverTime)time(data.serverTime)
  }).catch(e=>{if(live)fail(e.message)})
  return ()=>{live=false}
 },[tab,id,version])
 useEffect(()=>{
  if(!tab)return
  if(!dialog.current.open)dialog.current.showModal()
  const timer=setInterval(()=>time(n=>n+1000),1000)
  const poll=setInterval(()=>refresh(n=>n+1),10000)
  return ()=>{clearInterval(timer);clearInterval(poll)}
 },[tab])
 useEffect(()=>{end.current?.scrollIntoView({block:'nearest'})},[view.messages.length,view.log.length,id])
 async function act(op,key=id){
  if(busy)return
  wait(true);fail('')
  try{
   const d=await api(path,{op,id:key,text})
   if(d.id)select(d.id)
   if(op==='ask'||op==='reply')edit('')
   refresh(n=>n+1)
  }catch(e){fail(e.message)}finally{wait(false)}
 }
 const banner=owner&&notice&&<button role="alert" className="primary question" onClick={()=>open(notice)}>New question • Open chat</button>
 if(!me.supportReady)return null
 const list=!commands&&!id
 return <>{!tab&&banner&&<div className="helpbar">{banner}</div>}<button onClick={()=>change('Support')}><MessageCircle/> {owner?'Inbox':'Support'}</button>
 {tab&&<dialog className="desk" ref={dialog} aria-label="KBH support" onCancel={()=>show('')}>
 <div className="line"><small>KBH / {owner?'OWNER':'PRIVATE CHAT'}</small><button aria-label="Close panel" onClick={()=>show('')}><X/></button></div>
 <div className="row">{(owner?['Support','Commands']:['Support']).map(x=><button key={x} aria-pressed={x===tab} onClick={()=>change(x)}>{x}</button>)}</div>
 {banner}
 {error&&<p role="alert">{error}</p>}
 <section aria-live="polite">
 {commands?<><p>Only you. Ask about activity, support logs or records.</p>
 <details><summary>Draft a change</summary><p>announce: your post<br/>edit messageID: new post<br/>topic chat: new description<br/>trial: https://kobesbettinghub.com/join<br/>preview: off</p></details>
 {view.log.map(c=><article key={c.id}><strong>{c.prompt}</strong><p>{c.answer}</p><small>{c.state} {c.receipt}</small>
 {c.state==='pending'&&<div className="row"><button disabled={busy} className="primary" onClick={()=>act('confirm',c.id)}>Confirm</button><button disabled={busy} onClick={()=>act('cancel',c.id)}>Cancel</button></div>}</article>)}</>:<>
 {!owner&&<p>if i don’t open your question in 15 seconds, the ai helper will jump in. i can still take over for personal stuff. leave out passwords and card info.</p>}
 {list&&<><strong>{owner?'Member questions':'Your conversations'}</strong>
 {!view.list.length&&<p>{owner?'No questions yet.':'ask about writeups, results or your membership.'}</p>}
 {view.list.map(t=><button key={t.id} className="ticket" onClick={()=>owner&&t.state==='closed'?change('Support',t.id):open(t.id)}>{owner?t.name:'Support'} • {new Date(t.updated).toLocaleString()} • {t.state}</button>)}</>}
 {current&&<><div className="line"><small>{owner?current.name+' • ':''}{current.state==='waiting'?Math.max(0,Math.ceil((current.deadline-now)/1000))+'s before AI':current.state==='human'?'Admin here':current.state==='ai'?'AI helper':'Closed'}</small>
 {owner&&current.state!=='closed'&&<button onClick={()=>act('close')}>Resolve</button>}</div>
 {owner&&<small>Push • {current.push_state}</small>}
 {view.messages.map((m,i)=><article key={i}><small>{m.author==='ai'?'AI helper':m.author==='human'?'Admin':current.name}</small>
 <div>{m.body.split(/(https:\/\/[^\s]+)/g).map((part,j)=>m.author==='ai'&&part.startsWith('https://')?<a key={j} href={part}>{part}</a>:part)}</div></article>)}</>}
 </>}<div ref={end}/></section>
 {(commands||(!owner||current)&&current?.state!=='closed')&&<form onSubmit={e=>{e.preventDefault();act(commands||!owner?'ask':'reply')}}>
 <textarea aria-label="Message" rows={2} maxLength={1500} disabled={busy} value={text} placeholder={commands?'Ask or draft a change':owner?'Reply personally':'Ask a question'} onChange={e=>edit(e.target.value)}/>
 <button aria-label="Send" className="primary" disabled={busy||!text.trim()}><Send/></button></form>}
 </dialog>}</>
}
