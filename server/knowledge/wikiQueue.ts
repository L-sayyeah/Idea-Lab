import {pool,Problem} from '../store.ts'
import {setTimeout as delay} from 'node:timers/promises'
import {vault} from './store.ts'
import {curator,writeCurator,hasWork,type Curator} from './wikiStore.ts'
import {ensureDiscovery} from './discovery.ts'
import {granted,nextDaily,pause,snapshot,tomorrow} from './wikiSchedule.ts'
import {run,stale,retry} from './wikiRun.ts'

// One timer for all users. A ticket contains no note text or credentials.
// Replacing the entry invalidates in-flight work, including a model response.
type Ticket={stamp:string;onSave:boolean;due?:number}
const watching=new Map<number,Ticket>()
const running=new Set<number>()
const debounce=process.env.KNOWLEDGE_TEST==='isolated'?500:12000
const between=Math.min(1100,debounce)
let timer:NodeJS.Timeout|undefined
let stopping=false
const active=(id:number,t:Ticket)=>watching.get(id)===t

export function unwatch(account:number){
 watching.delete(account)
 arm()
}
export function watch(account:number,cfg:Curator){
 if(!granted(cfg)||!cfg.auto&&!cfg.job)return unwatch(account)
 const ticket:Ticket={stamp:cfg.stamp,onSave:false}
 watching.set(account,ticket)
 schedule(account,ticket,cfg,true)
}
export function queued(account:number){
 const t=watching.get(account)
 return !!t&&(running.has(account)||t.due!=null&&(t.onSave||t.due<=Date.now()+between))
}
export function noteChanged(account:number){
 const t=watching.get(account)
 if(t?.onSave){
  t.due=Date.now()+debounce
  arm()
 }
}
function schedule(account:number,t:Ticket,cfg:Curator,initial=false){
 if(!active(account,t))return
 if(!granted(cfg)||cfg.stamp!==t.stamp||!cfg.auto&&!cfg.job)return unwatch(account)
 const wait=cfg.waitingUntil&&Date.parse(cfg.waitingUntil)
 t.onSave=cfg.auto&&cfg.trigger==='save'&&!cfg.job&&!(wait&&wait>Date.now())
 if(wait&&wait>Date.now())t.due=wait
 else if(cfg.job)t.due=Date.now()+(initial?50:between)
 else if(cfg.auto&&cfg.trigger==='daily'&&cfg.nextAt)t.due=Date.parse(cfg.nextAt)
 else if(t.onSave&&initial)t.due=Date.now()+debounce
 arm()
}
function arm(){
 if(timer)clearTimeout(timer)
 if(stopping||running.size>=2)return
 let earliest=Infinity
 for(const [id,t] of watching)if(!running.has(id)&&t.due!=null)earliest=Math.min(t.due,earliest)
 if(!Number.isFinite(earliest))return
 timer=setTimeout(drain,Math.min(3600000,Math.max(1,earliest-Date.now())))
 timer.unref()
}
function drain(){
 if(stopping)return
 const now=Date.now()
 for(const [id,t] of watching){
  if(running.size>=2)break
  if(running.has(id)||t.due==null||t.due>now)continue
  running.add(id)
  t.due=undefined
  void processTicket(id,t).catch(()=>{
   if(active(id,t))t.due=Date.now()+30000
   console.warn('Knowledge background check failed. Will retry.')
  }).finally(()=>{running.delete(id);arm()})
 }
 arm()
}

// Advance the deadline and persist the exact source cutoff together. A crash
// after this transaction resumes the job. Empty days create no run or usage.
async function prepare(id:number,t:Ticket){
 await ensureDiscovery(id)
 return vault(id,true,async c=>{
  let cfg=await curator(c,id)
  if(!active(id,t)||cfg.stamp!==t.stamp||!granted(cfg)||!cfg.auto&&!cfg.job)return
  if(cfg.waitingUntil&&Date.parse(cfg.waitingUntil)>Date.now())return cfg
  let dirty=false
  if(cfg.waitingUntil){
   cfg={...cfg,waitingUntil:undefined,notice:''}
   dirty=true
  }
  if(!cfg.job&&cfg.auto&&cfg.trigger==='daily'&&cfg.nextAt&&Date.parse(cfg.nextAt)<=Date.now()){
   const job=await snapshot(c,id,cfg,'daily')
   cfg={...cfg,job,nextAt:nextDaily(cfg.time),notice:''}
   dirty=true
  }
  if(dirty)await writeCurator(c,id,cfg)
  return cfg
 })
}
async function processTicket(id:number,t:Ticket){
 const cfg=await prepare(id,t)
 if(stopping||!active(id,t))return
 if(!cfg)return unwatch(id)
 if(cfg.waitingUntil||!cfg.job&&cfg.trigger!=='save')return schedule(id,t,cfg)
 try{
  const result=await run(id,cfg,()=>active(id,t),undefined,undefined,false,cfg.job)
  if(!active(id,t))return
  if(!cfg.job){
   if((result.notes||result.progress)&&!t.due)t.due=Date.now()+between
   return schedule(id,t,cfg)
  }
  const updated=await vault(id,true,async c=>{
   const fresh=await curator(c,id)
   if(!active(id,t)||fresh.stamp!==cfg.stamp||!fresh.job||cfg.job?.id!==fresh.job.id)return
   if((result.notes||result.progress)&&await hasWork(c,id,fresh.job))return fresh
   const done={...fresh,job:undefined,notice:''}
   await writeCurator(c,id,done)
   return done
  })
  if(updated)schedule(id,t,updated,!updated.job)
 }catch(e){
  if(!active(id,t))return
  const reason=e instanceof Problem?e.message:'后台整理失败，请检查模型设置。'
  if(reason===stale||reason===retry){
   t.due=Date.now()+debounce*2
   return
  }
  const limited=e instanceof Problem&&e.status===429
  const next=await vault(id,true,async c=>{
   const fresh=await curator(c,id)
   if(!active(id,t)||fresh.stamp!==cfg.stamp||fresh.job?.id!==cfg.job?.id)return
   const daily=fresh.job?.origin==='daily'
   // The next daily pass picks up unfinished segments and newly arrived files.
   // An explicit command keeps its original cutoff even across quota resets.
   const waitingUntil=daily?nextDaily(fresh.time):tomorrow()
   const value=limited?{...fresh,notice:reason,waitingUntil,job:daily?undefined:fresh.job,
     nextAt:daily?waitingUntil:fresh.nextAt}:pause(fresh,'后台整理已暂停。'+reason)
   await writeCurator(c,id,value)
   return value
  })
  if(next)schedule(id,t,next)
 }
}
// The container normally allows ten seconds on SIGTERM. Let a short request
// finish its atomic checkpoint, without dispatching another segment.
export async function settleWiki(){
 stopping=true
 if(timer)clearTimeout(timer)
 const deadline=Date.now()+8000
 while(running.size&&Date.now()<deadline)await delay(40)
}
export async function resumeWiki(){
 // Read only account ids outside each vault's row-level security boundary.
 const {rows}=await pool.query('SELECT account FROM lab.model_settings')
 for(const {account} of rows){
  if(stopping)return
  if(watching.has(account))continue
  try{
   const cfg=await vault(account,false,c=>curator(c,account))
   if(!watching.has(account)&&(cfg.auto||cfg.job))watch(account,cfg)
  }catch{console.warn('Could not restore a knowledge queue. Will retry.');retryResume()}
 }
}
let recovery:NodeJS.Timeout|undefined
export function retryResume(){
 if(stopping||recovery)return
 recovery=setTimeout(()=>{
  recovery=undefined
  if(!stopping)void resumeWiki().catch(retryResume)
 },60000)
 recovery.unref()
}
