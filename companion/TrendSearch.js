import {useState,useMemo} from 'react'
import {Search} from 'lucide-react'

const clean=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()

export default function TrendSearch({markets=[]}){
 const [query,input]=useState(''),[league,filter]=useState(''),[limit,show]=useState(6)
 const leagues=useMemo(()=>[...new Set(markets.map(m=>m.league).filter(Boolean))].sort(),[markets])
 const matches=useMemo(()=>{
  const tokens=clean(query).split(/\s+/).filter(Boolean)
  return markets.filter(m=>{
   if(league&&m.league!==league)return false
   if(!tokens.length)return true
   const text=clean([m.league,m.selection,m.market,...m.recent.map(g=>g.event)].join(' '))
   return tokens.every(token=>text.includes(token))
  })
 },[query,league,markets])
 return <section className="vip-search" aria-label="Search verified picks">
  <div className="vs-filters">
   <label><Search size={18} aria-hidden/><input type="search" aria-label="Player, team or market" placeholder="Player, team or market" value={query} onChange={e=>{input(e.target.value);show(6)}}/></label>
   <select aria-label="League" value={league} onChange={e=>{filter(e.target.value);show(6)}}>
    <option value="">All leagues</option>{leagues.map(l=><option key={l}>{l}</option>)}
   </select>
  </div>
  <p>Verified Hub picks only. Each line has its own record. Pushes and voids are excluded.</p>
  <p role="status">{!markets.length?'No verified picks synced yet.':!matches.length?'No matches. Try a shorter name or clear the league filter.':matches.length+' tracked '+(matches.length===1?'line':'lines')+(markets.length===2000?' • Latest 2,000 lines':'')}</p>
  {matches.slice(0,limit).map(m=><details key={JSON.stringify([m.league,m.market,m.selection])}>
   <summary>
    <div><small>{[m.league,m.market].filter(Boolean).join(' · ')}</small>
     <strong>{m.selection}</strong>
     <small>{m.start===m.end?m.end:m.start+' to '+m.end}</small>
    </div>
    <div><b>{+(100*m.hits/m.sample).toFixed(1)}%</b><small>{m.hits} of {m.sample} hit</small></div>
   </summary>
   <div className="vs-history">
    <small>Latest {m.recent.length} graded {m.recent.length===1?'pick':'picks'} • newest first</small>
    {m.recent.map((g,i)=><div key={i}><b data-result={g.result}>{g.result==='W'?'Win':'Loss'}</b>
     <div><small>{g.date}{g.event?' · '+g.event:''}</small>{g.stat}{g.odds?' · '+(Number(g.odds)>0?'+':'')+Number(g.odds):''}</div></div>)}
   </div>
  </details>)}
  {matches.length>limit&&<button onClick={()=>show(n=>n+6)}>Show more lines</button>}
 </section>
}
