import {useCallback,useEffect,useRef,useState} from 'react'
import {ChevronLeft,ChevronRight,Pencil,Plus} from 'lucide-react'
import {io} from 'socket.io-client'
import {api} from './shell'

function offset(day,n){
 const d=new Date(day+'T00:00:00Z')
 d.setUTCDate(d.getUTCDate()+n)
 return d.toISOString().slice(0,10)
}
const time=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'})
const date=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric',year:'numeric'})

export default function Operations(){
 const [view,set]=useState(null),[draft,edit]=useState(null),[busy,wait]=useState(false),[error,note]=useState('')
 const [past,pick]=useState(''),serial=useRef(0),writing=useRef(false)
 const load=useCallback(async mutation=>{
  if(writing.current)return
  const token=++serial.current
  if(mutation){writing.current=true;wait(true)}
  try{
   const data=await api('/api/operations',mutation||(past?{op:'view',day:past}:undefined))
   if(token===serial.current){
    set(data);note('')
    if(mutation)edit(null)
   }
  }catch(e){if(token===serial.current)note(e.message)}
  finally{if(mutation){writing.current=false;wait(false)}}
 },[past])
 useEffect(()=>{
  load()
  const socket=io()
  socket.on('operations',()=>load())
  const timer=setInterval(()=>load(),30000)
  return ()=>{socket.disconnect();clearInterval(timer)}
 },[load])
 useEffect(()=>{edit(null)},[view?.day])
 if(error)return <div className="ops"><p role="alert">{error}</p><button onClick={()=>{edit(null);load()}}>Refresh</button></div>
 if(!view)return <p role="status">Loading daily operations…</p>
 const {day,today,first,tasks,staff,daily,week,month,reminder}=view
 const live=day===today
 function go(next){edit(null);pick(next===today?'':next)}
 const editor=draft&&<form className="opsEditor" onSubmit={e=>{
   e.preventDefault()
   load({day,op:draft.id?'edit':'add',id:draft.id,version:draft.version,title:draft.title,assignee:draft.assignee})
 }}>
   <label>Task<input required maxLength={140} autoFocus value={draft.title} onChange={e=>edit({...draft,title:e.target.value})}/></label>
   <label>Assign to<select value={draft.assignee} onChange={e=>edit({...draft,assignee:e.target.value})}>
    <option value="">Unassigned</option>
    {staff.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
   </select></label>
   <small>Task changes apply today and going forward. Past lists stay as they were.</small>
   <div className="row">
    <button className="primary" disabled={busy||!draft.title.trim()}>Save</button>
    <button type="button" disabled={busy} onClick={()=>edit(null)}>Cancel</button>
    {draft.id&&<button type="button" className="deny" disabled={busy} onClick={()=>{
     if(confirm('Remove this task from today and future lists?'))load({day,op:'remove',id:draft.id,version:draft.version})
    }}>Remove</button>}
   </div>
 </form>
 return <section className="ops" id="operations" aria-label="Daily operations">
  <div className="line">
   <h2>Daily checklist</h2>
   {live?<button disabled={busy||!!draft} onClick={()=>edit({title:'',assignee:''})}><Plus/>Add task</button>:<button disabled={busy} onClick={()=>go(today)}>Today</button>}
  </div>
  <div className="opsDay">
   <button aria-label="Previous day" disabled={busy||day===first} onClick={()=>go(offset(day,-1))}><ChevronLeft/></button>
   <strong>{date.format(new Date(day+'T00:00:00Z'))}</strong>
   <button aria-label="Next day" disabled={busy||live} onClick={()=>go(offset(day,1))}><ChevronRight/></button>
  </div>
  <div className="line" aria-live="polite"><strong>{daily.done} done • {daily.total-daily.done} left</strong><b>{daily.percent}%</b></div>
  <progress max={daily.total||1} value={daily.done} aria-label="Daily completion"/>
  <div className="opsStats">{[['Week',week],['Month',month]].map(([label,stats])=>
   <div key={label}>{label} to date <strong>{stats.percent}%</strong><small>{stats.done} of {stats.total} tasks</small></div>)}</div>
  <small>{live?'Resets at midnight Pacific. Weekly totals start Monday.':'Past checklist • Pacific time • read only'}</small>
  {reminder>0&&<p role="status">Before midnight, check {reminder} open {reminder===1?'task':'tasks'} assigned to you or still unassigned.</p>}
  {draft&&!draft.id&&editor}
  {!tasks.length&&!draft&&<p>No tasks for this date.</p>}
  {tasks.map(t=><div className="opsTask" key={t.id}>
   {draft?.id===t.id?editor:<>
    <label><input type="checkbox" checked={t.completed!==null} disabled={busy||!live||!!draft}
     onChange={e=>load({day,op:'check',id:t.id,version:t.version,done:e.target.checked})}/>
     <span>{t.title}<small>{t.completed!==null?'Done by '+(t.completedBy||t.actor)+' • '+time.format(t.completed)+' PT':t.assigned||t.assignee||'Unassigned'}</small></span>
    </label>
    {live&&<button aria-label={'Edit '+t.title} disabled={busy||!!draft} onClick={()=>edit(t)}><Pencil/></button>}
   </>}
  </div>)}
 </section>
}
