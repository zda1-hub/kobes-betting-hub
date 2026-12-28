import {getUser} from '../../lib/session.cjs'
import {friday,store,local,day} from '../../board.cjs'
import {mirror} from '../../mirror.cjs'
import fs from 'node:fs'
import path from 'node:path'
export const config={api:{bodyParser:{sizeLimit:'5mb'},responseLimit:false}}
let board,refresh,until=0,warning=''
export default async function handler(req,res){
 res.setHeader('Cache-Control','private,no-store')
 const user=await getUser(req)
 if(!user?.admin)return res.status(403).json({error:'Reviewer access required.'})
 const env=process.env
 if(!board){
  const dir=path.dirname(env.KBH_DB||'./.data/companion.sqlite')
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  board=store(path.join(dir,'board.sqlite'))
 }
 if(!['GET','POST'].includes(req.method))return res.status(405).end()
 if(req.method==='POST'&&(req.headers.origin!==env.KBH_ORIGIN||!req.headers['content-type']?.startsWith('application/json')))return res.status(403).end()
 const date=req.query.date||day()
 if(!/^\d{4}-\d\d-\d\d$/.test(date))return res.status(400).end()
 if(!refresh&&Date.now()>until){
  refresh=(async()=>{
    warning=''
    friday(board,day())
    if(!env.EDITORIAL_DIR&&!env.BOARD_TOKEN)warning='Connect the approval feed first.'
    if(env.EDITORIAL_DIR&&!fs.existsSync(env.EDITORIAL_DIR))warning='Bot volume unavailable.'
    await mirror(board)
    local(board,env.EDITORIAL_DIR)
  })().catch(()=>{warning='Feed unavailable. Showing saved cards. Decisions paused.'}).finally(()=>{until=Date.now()+30000;refresh=null})
 }
 if(refresh)await refresh
 if(req.method==='POST'){
  if(warning)return res.status(503).json({error:warning})
  try{board.decide(req.body,user.id)}catch(e){return res.status(409).json({error:e.message})}
 }
 res.json({items:board.list(date),warning})
}
