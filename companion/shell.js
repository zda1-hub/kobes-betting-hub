import Help from './Help'
import {useState,useEffect} from 'react'
import {ArrowUpRight,Bell,ShieldCheck} from 'lucide-react'
export async function api(url,data){
 const r=await fetch(url,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'})
 const d=await r.json().catch(()=>({}))
 if(!r.ok)throw Error(d.error||'Connection unavailable. Try again.')
 return d
}
export default function Shell({board,children}){
 const [me,set]=useState(),[notice,note]=useState(''),[modal,show]=useState(false)
 useEffect(()=>{
  if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>note('App alerts unavailable.'))
  api('/api/me').then(m=>{set(m);if(!m.user&&location.search.includes("login=vip"))note("VIP access couldn’t be confirmed. Check your Discord link and billing status.");if(m.user&&!board&&!localStorage['mute'+m.user.id])show(true)}).catch(e=>{set({});note(e.message)})
 },[])
 useEffect(()=>{
  if(!me?.user)return
  let live=true
  const check=async()=>{try{const next=await api('/api/me');if(live&&!next.user)set(next)}catch{if(live)set({})}}
  const timer=setInterval(check,60000)
  window.addEventListener('pageshow',check)
  return()=>{live=false;clearInterval(timer);window.removeEventListener('pageshow',check)}
 },[me?.user?.id])
 const u=me?.user
 async function enable(){
  try{
   if(!me.vapidKey||!('PushManager'in window)||!('Notification'in window))throw Error('Push unavailable. Check app setup and phone permissions before muting Discord.')
   if(await Notification.requestPermission()!=='granted')throw Error('Alerts are off. Check browser permissions.')
   const reg=await navigator.serviceWorker.ready
   const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:me.vapidKey})
   await api('/api/push',sub);note('App alerts enabled.');close()
  }catch(e){note(e.message)}
 }
 function close(){localStorage['mute'+u.id]='1';show(false)}
 return <><header><nav><a href="/" className="brand"><img src="/icon192.png" alt=""/>KOBE’S <em>BETTING</em> HUB</a>
 {u&&<div className="row">{u.admin&&<a href="/operations">Ops</a>}{u.admin&&<a href={board?'/':'/board'}>{board?'Hub':'Board'}</a>}<Help me={me}/><button aria-label="Alerts" onClick={()=>show(true)}><Bell size={19}/></button><button onClick={async()=>{await api('/auth/logout',{});location.replace('/')}}>Sign out</button></div>}</nav></header>
 {notice&&!modal&&<p role="status">{notice}</p>}
 {!me?<main>Checking access…</main>:!u?<main className="login"><img alt="" src="/icon192.png" width="90"/><small>VIP MEMBERS • DISCORD</small><h1>{board?'Master Board':'Inside the Hub'}</h1><p>{board?'For authorized reviewers only.':'Use the Discord account linked to your active VIP membership.'}</p>{me.ready===false?<p role="status">Discord sign in is offline. Check back once the server is connected.</p>:<a className="primary" href="/auth/discord">Continue with Discord <ArrowUpRight size={20}/></a>}<p><ShieldCheck size={18}/> Discord verifies your identity and server roles. Your password stays with Discord.</p><p><a href="https://kobesbettinghub.com/managemembership">Manage membership</a> · <a href="https://kobesbettinghub.com/join">Link Discord with VIP</a></p><a href="https://discord.gg/GVG54wNR3V">Join the free Discord ↗</a></main>:board&&!u.admin?<main>Only KBH reviewers can access this board.</main>:children(me)}
 {modal&&<dialog ref={el=>{if(el&&!el.open)el.showModal()}} onCancel={close}><Bell color="#ff5500"/><h2>One set of alerts</h2><p>Switch alerts to the app so you don't get double-pinged: Mute Kobe's Betting Hub in Discord (Hold/Right-click Server → Mute Server → Until I turn it back on).</p><p>Make sure app alerts work before muting Discord.</p>{notice&&<p role="status">{notice}</p>}<button className="primary" onClick={enable}>Done — Enable App Alerts</button> <button onClick={close}>Later</button></dialog>}</>
}
