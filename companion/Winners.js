import {useEffect,useState,useRef} from 'react'
import {ChevronLeft,ChevronRight} from 'lucide-react'
import {io} from 'socket.io-client'
import {api} from './shell'
export function useResults(){
 const [data,set]=useState(),[error,note]=useState('')
 useEffect(()=>{
  let live=true,serial=0,expiry
  const socket=io()
  async function load(){
   const n=++serial
   try{
    const d=await api('/api/highlights')
    if(!live||n!==serial)return
    set(d);note('');clearTimeout(expiry)
    const soon=Math.min(...[...d.feed,...d.featured,...d.streaks,...d.trends,...(d.items||[])].map(x=>x.expiresAt-d.serverTime))
    if(Number.isFinite(soon))expiry=setTimeout(()=>{set(null);load()},Math.max(0,soon))
   }catch{if(live&&n===serial){set(null);note('Couldn’t verify live results. Check your connection or sign in again.')}}
  }
  const refresh=()=>location.reload()
  socket.on('refresh',refresh);let burst;socket.on('highlights',()=>{clearTimeout(burst);burst=setTimeout(load,300)})
  socket.on('disconnect',()=>{if(live)set(null)})
  load()
  const timer=setInterval(load,60000)
  document.addEventListener('visibilitychange',load)
  return()=>{live=false;clearTimeout(burst);socket.disconnect();clearTimeout(expiry);clearInterval(timer);document.removeEventListener('visibilitychange',load)}
 },[])
 return {data,error}
}
export const when=n=>new Date(n).toLocaleString('en-US',{timeZone:'America/Phoenix',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' MST'
function Carousel({title,items}){
 const [index,go]=useState(0),[manual,stop]=useState(()=>typeof window!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches),start=useRef()
 const total=items.length,i=index%total,c=items[i]
 useEffect(()=>{
  if(total<2||manual)return
  const timer=setInterval(()=>{if(!document.hidden)go(i=>(i+1)%total)},8000)
  return()=>clearInterval(timer)
 },[total,manual])
 if(!c)return null
 function step(n){stop(true);go((i+n+total)%total)}
 return <section aria-label={title} className="showcase"><div className="line"><h2>{title}</h2>
 {total>1&&<div className="row"><button aria-label="Previous" onClick={()=>step(-1)}><ChevronLeft/></button>{i+1} / {total}<button aria-label="Next" onClick={()=>step(1)}><ChevronRight/></button></div>}</div>
 <div className="slide" onTouchStart={e=>start.current=e.touches[0].clientX} onTouchEnd={e=>{const dx=e.changedTouches[0].clientX-start.current;if(Math.abs(dx)>48)step(dx<0?1:-1)}}>
 <img src={'/api/graphic?id='+c.id} alt={c.title+' • '+c.selection}/>
 <div><small>{c.title}</small><h3>{c.source}</h3><strong>{c.selection}</strong><p>{c.result}</p><p>{c.period}</p>
 <small>{when(c.publishedAt)}</small>{total>1&&<button onClick={()=>stop(!manual)}>{manual?'Resume rotation':'Pause rotation'}</button>}</div></div></section>
}
export function Winners({data}){
 if(!data)return <p role="status">Checking verified results…</p>
 return <><Carousel title="Featured winners" items={data.featured}/>
 {!data.feed.length?<div className="emptyWins"><small>VERIFIED RESULTS</small><h2>Today’s winners</h2><p>{data.stats.asOf?'No qualifying results in the last 36 hours.':'The results feed is waiting for its first verified sync.'}</p></div>:<Carousel title="Today’s winners" items={data.feed}/>}
 <Carousel title="Hot streaks" items={data.streaks}/><Carousel title="Continuing trends" items={data.trends}/></>
}
export function Recaps({data}){
 return <><h1>Recaps</h1><p>{data?.stats.asOf?'Verified through '+when(data.stats.asOf):'Waiting for the official record.'}</p>
 {data?.stats.sources.map(x=><details key={x.source}><summary>{x.source} <span>{x.wins}–{x.losses}</span></summary><article>
 <strong>{x.pct??'—'}% • {x.units==null?'Units unavailable':x.units+'u'}</strong>
 <p>Last 5 · {x.last5||'—'}<br/>Last 10 · {x.last10||'—'}</p><p>Current win streak {x.current} · Longest {x.longest}</p>
 <p>Best sport · {x.bestSport||'—'}<br/>Best market · {x.bestMarket||'—'}</p></article></details>)}</>
}
