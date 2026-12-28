import Shell,{api} from '../shell'
import Operations from '../Operations'
import {when,useResults} from '../Winners'
import {useState,useEffect} from 'react'

function Review({card,report,archive}){
 const [reason,note]=useState(''),[evidence,link]=useState('')
 async function request(e){
  e.preventDefault()
  try{
   const result=await api('/api/correction',{id:card.id,reason,evidence})
   report('Review request '+result.status+'. '+(result.detail||'The original grade stays until staff verify the change.'))
  }catch(e){report(e.message)}
 }
 async function act(op){
  try{await api('/api/highlights',{id:card.id,op});report(op==='regenerate'?'Regeneration requested for the next verified scan.':'Saved.')}
  catch(e){report(e.message)}
 }
 return <details><summary>{card.source} • {card.selection}</summary><article>
 <small>{when(card.publishedAt)} · {card.kind}</small>
 <img loading="lazy" className="media" src={'/api/graphic?id='+card.id} alt={card.result}/>
 {!archive&&<div className="row">{Object.entries({feature:'Feature',remove:'Unfeature',auto:'Auto rank',regenerate:'Regenerate',retry:'Retry delivery'}).map(([op,label])=><button key={op} onClick={()=>act(op)}>{label}</button>)}</div>}
 {['writeup','expert'].includes(card.kind)&&<form className="review" onSubmit={request}>
 <label>What needs correcting?<input required minLength={5} maxLength={300} value={reason} onChange={e=>note(e.target.value)}/></label>
 <label>Official box score URL<input type="url" required value={evidence} onChange={e=>link(e.target.value)}/></label>
 <button>Request grade review</button></form>}</article></details>
}
function Dashboard(){
 const {data:d,error}=useResults()
 const [members,set]=useState(),[id,edit]=useState(''),[message,report]=useState(''),[warning,note]=useState('')
 const load=()=>api('/api/memberships').then(set).catch(()=>note('Stripe membership counts unavailable.'))
 useEffect(()=>{load()},[])
 const count=kind=>d.items.filter(c=>c.kind===kind).length
 return <main className="board"><div className="line"><h1>Team dashboard</h1><a href="/board">Master Board ↗</a></div>
 <Operations/>
 {error&&<p role="alert">{error}</p>}
 {message&&<p role="status" className="opsNotice">{message}</p>}
 {d&&<><section className="opsSummary"><small>LAST 36 HOURS</small><h2>Today’s winners</h2>
 <p>{count('writeup')} writeups · {count('expert')} expert wins · {d.items.length} graphics</p>
 <p>{d.featured.length} featured · {d.items.filter(x=>x.score>=200&&['expert','writeup'].includes(x.kind)).length} big wins · {d.streaks.length} streaks · {d.trends.length} trends</p>
 {d.stats.asOf?<p>{d.stats.pending} pending verification · {d.stats.generationFailures} render failures · {d.stats.deliveryFailures} upload failures<br/>{when(d.stats.asOf)}</p>:<p>Waiting for a verified ledger sync.</p>}
 {d.featured.map(c=><p key={c.id}>★ {c.source} · {c.selection}</p>)}
 {d.items.map(c=><Review key={c.id} card={c} report={report}/>)}
 <details><summary>History · latest 100</summary>{d.archive.map(c=><Review key={c.id} card={c} report={report} archive/>)}</details></section>
 <section className="opsSummary"><h2>Discord</h2><p>{d.connected?'Gateway connected':'Gateway offline'} · {d.discord.configured?'Private delivery configured':'Delivery off'}</p>
 <p>Last delivery · {d.discord.lastSent?when(d.discord.lastSent):'No receipt'}<br/>{d.discord.failed} failed · {d.discord.pendingDeletion} awaiting removal</p>
 <details><summary>Activity</summary>{d.events.map((e,i)=><p key={i}>{when(e.at)} · {e.event} · {e.card.slice(0,8)}</p>)}</details></section></>}
 <section className="opsSummary"><h2>VIP membership</h2>{warning&&<p>{warning}</p>}
 {members&&<><p>{members.active} active · {members.trialing} on trial · {members.expired} expired</p><p>{members.failedRenewals} failed renewals · {members.linked} linked accounts · {members.blocked} blocked</p><small>Stripe ledger • {new Date(members.asOf).toLocaleString()}</small>
 <form className="review" onSubmit={async e=>{e.preventDefault();if(!confirm('Recheck Stripe and sync Discord access for '+id+'?'))return
 try{const result=await api('/api/memberships',{op:'repair',id});report(result.outcome);load()}catch(e){report(e.message)}}}>
 <label>Discord user ID<input inputMode="numeric" pattern="[0-9]{17,20}" required value={id} onChange={e=>edit(e.target.value)}/></label><button>Reconcile with Stripe</button></form></>}</section>
 </main>
}
export default function Ops(){return <Shell board>{()=> <Dashboard/>}</Shell>}
