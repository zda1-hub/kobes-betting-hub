import {useState,useEffect} from 'react'
import {ChevronLeft,ChevronRight,ChevronDown,Check,X,Pencil,Archive,Layers,Radio,Clapperboard,Image as Picture,MessageSquare,ChartNoAxesCombined,AlertCircle,Clock3} from 'lucide-react'
import Shell,{api} from '../shell'
const today=()=>new Date(Date.now()-25200000).toISOString().slice(0,10)
const icons={'Instagram Reels':Clapperboard,'Instagram Stories':Picture,'Announcements & promos':Radio,'X posts':MessageSquare,Records:ChartNoAxesCombined,'Scheduled / Sent':Archive}
const channelNames={'1539061878062583848':'free-picks','1571285899717771365':'trend-search-new','1555358321744019506':'expert-wins-sheet','1276995106779693088':'community-chat','1587240449549140119':'requests','1587240434533400619':'verified-ledger'}
const readable=text=>text.replace(/<#(\d+)>/g,(match,id)=>channelNames[id]?'#'+channelNames[id]:match)
function Card({item:i,decide}){
 const [mode,set]=useState(''),[copy,edit]=useState(i.copy),[note,reason]=useState(''),[image,swap]=useState(''),[err,error]=useState(''),[busy,wait]=useState(false)
 const pending=i.status==='Pending',media=image||i.media
 async function send(action){
  wait(true);error('')
  try{await decide({action,id:i.id,rev:i.rev,copy,note,image});set('')}catch(e){error(e.message)}finally{wait(false)}
 }
 const when=(i.scheduled||i.expires)&&Number.isFinite(Date.parse(i.scheduled||i.expires))?(i.scheduled?'Posts ':'Closes ')+new Date(i.scheduled||i.expires).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Phoenix'})+' MST':'Unscheduled'
 function win(){
  const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1350
  const c=canvas.getContext('2d');c.fillStyle='#121212';c.fillRect(0,0,1080,1350);c.fillStyle='#ff5500';c.fillRect(65,80,950,12);c.font='bold 52px sans-serif';c.fillText('KOBE’S BETTING HUB',65,188);c.font='900 162px sans-serif';c.fillText('CASHED',65,510);c.fillStyle='white';c.font='bold 52px sans-serif';copy.split('\n').slice(0,2).forEach((line,j)=>c.fillText(line,65,675+j*98,950));c.fillStyle='#ff5500';c.fillText('kobesbettinghub.com/refer',65,1240)
  const link=document.createElement('a');link.href=canvas.toDataURL();link.download='KBH-win.png';link.click()
 }
 return <article><div className="line"><strong>{i.title}</strong><small><Clock3 size={14}/>{when}</small></div>
 {media&&(i.video&&!image?<video controls preload="metadata" src={media}/>:<img className="media" src={media} alt="Draft attachment"/>)}
 {mode==='edit'?<><textarea aria-label="Post copy" rows={7} value={copy} onChange={e=>edit(e.target.value)}/>{!i.video&&<label>Swap image<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const file=e.target.files[0];if(!file)return;if(file.size>3100000)return error('Choose an image below 3 MB.');const r=new FileReader();r.onload=()=>swap(r.result);r.readAsDataURL(file)}}/></label>}</>:<pre className={i.win?'win':''}>{readable(i.copy)}</pre>}
 {i.win&&<button onClick={win}>Download win card</button>}
 {i.comment&&<p>Pinned comment · {i.comment}</p>}
 {(i.error||i.missingMedia&&!image)&&<p className="issue"><AlertCircle size={17}/>{i.error||i.missingMedia}</p>}
 {pending&&i.note&&<p>Revision requested · {i.note}</p>}{err&&<p role="alert">{err}</p>}
 {!pending?<><small>{i.status} {i.note}</small>{i.status==='Denied'&&<button onClick={()=>send('regenerate')} disabled={busy}>Reopen for revision</button>}</>:mode==='deny'?<><input placeholder="Optional reason" aria-label="Denial reason" value={note} onChange={e=>reason(e.target.value)}/><button disabled={busy} className="deny" onClick={()=>send('deny')}>Confirm denial</button> <button onClick={()=>set('')}>Cancel</button></>:mode==='edit'?<div className="row"><button disabled={busy} className="yes" onClick={()=>send('approve')}>Save &amp; Approve</button><button disabled={busy} onClick={()=>send('save')}>Save edit</button><button onClick={()=>{set('');edit(i.copy);swap('')}}>Cancel</button></div>:<div className="actions"><button disabled={busy} className="yes" onClick={()=>send('approve')}><Check/>Approve</button><button className="deny" onClick={()=>set('deny')}><X/>Deny</button><button onClick={()=>set('edit')}><Pencil/>Edit</button></div>}
 </article>
}
function Board(){
 const [date,change]=useState(today),[data,set]=useState(null),[err,error]=useState('')
 const url='/api/board?date='+date
 useEffect(()=>{let seen=today();const t=setInterval(()=>{const now=today();if(now!==seen){change(old=>old===seen?now:old);seen=now}},30000);return()=>clearInterval(t)},[])
 useEffect(()=>{let active=true;set(null);const load=()=>api(url).then(d=>{if(active){set(d);error('')}}).catch(e=>active&&error(e.message));load();const timer=setInterval(load,30000);return()=>{active=false;clearInterval(timer)}},[url])
 const rows=data?.items||[],open=rows.filter(i=>i.status==='Pending'),groups=[...new Set(open.map(i=>i.folder)),'Denied','Scheduled / Sent']
 function move(n){change(new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10))}
 return <main className="board"><small className="eyebrow">PRIVATE • EDITORIAL</small><h1>Master Board</h1>
 <section className="date"><button aria-label="Previous day" onClick={()=>move(-1)}><ChevronLeft/></button><button onClick={()=>change(today())}>{new Date(date+'T12:00Z').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'})}</button><button aria-label="Next day" onClick={()=>move(1)}><ChevronRight/></button></section>
 <div className="summary"><b>{open.length} Pending</b> • {rows.filter(i=>i.status==='Approved').length} Approved</div>
 <p>Approval saves a decision. Publishing requires a separate delivery receipt.</p>
 {(err||data?.warning)&&<p className="issue">{err||data.warning}</p>}{!data&&!err?'Checking drafts…':data&&!rows.length&&!data.warning?'No drafts for this date.':null}
 {groups.map(name=>{const list=rows.filter(i=>name==='Scheduled / Sent'?['Approved','Archived','Sent'].includes(i.status):name==='Denied'?i.status==='Denied':i.status==='Pending'&&i.folder===name)
 const Icon=icons[name]||Layers
 return list.length?<details key={date+name}><summary><Icon/>{name}<span>{list.length}</span><ChevronDown/></summary>{list.map(i=><Card key={i.id+i.rev} item={i} decide={async d=>set(await api(url,d))}/>)}</details>:null})}
 </main>
}
export default function Review(){return <Shell board>{()=> <Board/>}</Shell>}
