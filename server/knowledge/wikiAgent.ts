import {randomUUID} from 'node:crypto'
import type {PoolClient} from 'pg'
import {clean,ensure,pool,Problem} from '../store.ts'
import {preferences,projectModel} from '../ai.ts'
import {fields,pageNumber,plugin,settings,uuid,vault,version} from './store.ts'
import {activeSkills,compileWiki,ingestGuide} from './wikiSkills.ts'
import {plan,modelInput,current} from './wikiPlan.ts'
import {ensureDiscovery} from './discovery.ts'
import {commit} from './wikiWrite.ts'
import {curator,folderPath,writeCurator,lint,topic,topics,removeEdge,today,usage,stats,type Curator} from './wikiStore.ts'
import type {WikiConfig,WikiStatus} from '../../src/knowledge/wikiTypes.ts'

const executing=new Set<number>()
const pending=new Map<number,number>()
const watching=new Set<number>()
const stale='整理期间笔记或授权发生变化，本批没有写入。'
const retry='模型正忙，请稍后重试。'
const changed='个人模型已变更，请重新确认知识 Agent 的授权。'
const spent='今天的自动整理次数已用完。'
const debounce=process.env.KNOWLEDGE_TEST==='isolated'?500:12000
const pause=(cfg:Curator,notice=''):Curator=>({...cfg,auto:false,revision:'',stamp:randomUUID(),notice})

async function status(account:number,folder?:string):Promise<WikiStatus>{
 const prefs=await preferences(account)
 const state=await vault(account,false,async c=>{
  await plugin(c,account,'agent')
  const cfg=await curator(c,account)
  const {day,notice,used,...config}=cfg
  const mismatch=config.auto&&(config.revision!==prefs.revision||!prefs.active)
  return {config,used:usage(cfg),notice:mismatch?changed:notice,skills:activeSkills(await settings(c,account)),
   ...await stats(c,account,folder??config.folder)}
 })
 return {...state,preferences:prefs,busy:executing.has(account)}
}
function options(data:any):WikiConfig{
 ensure(data.consent===true,'请先确认整理范围和模型。')
 ensure(data.fullText===true,'请刷新页面并确认全文精读的发送范围。')
 return {folder:folderPath(data.folder),stamp:clean(data.stamp,50,true),revision:clean(data.revision,80,true),
  focus:clean(data.focus,260),auto:false,cap:3}
}
async function authorized(account:number,revision:string){
 const prefs=await preferences(account)
 ensure(prefs.active&&!prefs.legacy&&prefs.revision===revision,changed,409)
 return prefs
}
export async function disableAgent(c:PoolClient,account:number){
 const cfg=await curator(c,account)
 await writeCurator(c,account,pause(cfg))
}
export async function modelChanged(account:number,previousRevision:string){
 const stopped=await vault(account,true,async c=>{
  const cfg=await curator(c,account)
  if(!cfg.auto||cfg.revision!==previousRevision)return false
  await writeCurator(c,account,pause(cfg,changed))
  return true
 })
 if(stopped)unwatch(account)
}
async function configure(account:number,data:any,live:()=>boolean){
 fields(data,'enabled stamp consent revision cap folder focus fullText')
 ensure(typeof data.enabled==='boolean','请选择整理方式。')
 const next=data.enabled?options(data):undefined
 if(next){
  ensure(Number.isInteger(data.cap)&&data.cap>=1&&data.cap<=10,'自动整理每天可设置 1 到 10 批。')
  const prefs=await authorized(account,next.revision)
  ensure(prefs.limit>0,'当前站点没有可用模型额度。',429)
 }
 await vault(account,true,async c=>{
  await plugin(c,account,'agent')
  const cfg=await curator(c,account)
  ensure(live()&&cfg.stamp===data.stamp,'设置已更新，请重新打开。',409)
  await writeCurator(c,account,next?{...cfg,...next,cap:data.cap,auto:true,fullText:true,stamp:randomUUID(),notice:''}:pause(cfg))
 })
 if(next){watching.add(account);queue(account,debounce)}
 else unwatch(account)
 return status(account)
}
async function undo(account:number,id:string){
 await vault(account,true,async c=>{
  await plugin(c,account,'agent')
  const r=await c.query(`UPDATE lab.kb_wiki_runs SET undone=true
    WHERE account=$1 AND id=$2 AND NOT undone RETURNING id`,[account,id])
  ensure(r.rowCount,'未找到可撤销的这次整理。',404)
  await c.query('DELETE FROM lab.kb_wiki_cards WHERE account=$1 AND run=$2',[account,id])
  const cfg=await curator(c,account)
  await writeCurator(c,account,pause(cfg,'已撤销该批次，原始笔记保持不变。'+(cfg.auto?'自动整理已暂停。':'')))
 })
 unwatch(account)
 return status(account)
}

async function run(account:number,auth:WikiConfig,live:()=>boolean,id?:string,ver?:number,again=false){
 ensure(!executing.has(account),retry,409)
 executing.add(account)
 try{
  await ensureDiscovery(account)
  const p=await vault(account,false,async c=>{
   const cfg=await curator(c,account)
   ensure(live()&&cfg.stamp===auth.stamp&&(!auth.auto||cfg.auto),stale,409)
   return plan(c,account,auth,id,ver,again)
  })
  if(!p.sources.size)return {notes:0,edges:0,progress:undefined}
  const guide=await ingestGuide(p.plugins)
  const prefs=await authorized(account,auth.revision)
  ensure(prefs.used<prefs.limit,'已达到今日模型调用上限，明天再试。',429)
  // The managed model calls this exactly once, after acquiring its per-account
  // lock and immediately before sending. A busy provider must not cost a batch.
  let rejected:unknown
  const beforeSend=async()=>{
   try{
    ensure(live(),stale,409)
    const latest=await authorized(account,auth.revision)
    ensure(latest.used<latest.limit,'已达到今日模型调用上限，明天再试。',429)
    return await vault(account,auth.auto,async c=>{
     ensure(live()&&await current(c,account,p,auth,auth.auto),stale,409)
     if(auth.auto){
      const cfg=await curator(c,account)
      ensure(usage(cfg)<cfg.cap,spent,429)
      await writeCurator(c,account,{...cfg,used:usage(cfg)+1,day:today(),notice:''})
     }
     return true
    })
   }catch(e){rejected=e;return false}
  }
  const result=await projectModel(account,auth.revision,false,modelInput(p,auth.focus),guide.prompt,beforeSend)
   .catch(e=>{throw rejected||e})
  ensure(live(),stale,409)
  await authorized(account,auth.revision)
  const compiled=compileWiki(result.output,p.sources,p.neighbors)
  return await vault(account,true,async c=>{
   ensure(live()&&await current(c,account,p,auth,auth.auto),stale,409)
   const saved=await commit(c,account,p,compiled,{automatic:auth.auto,model:result.model,skills:guide.names})
   ensure(live(),stale,409)
   return saved
  })
 }catch(e){
  if(e instanceof Problem)throw e
  throw new Problem('知识整理未完成，请检查模型服务和输出格式。原始资料未更改。',502)
 }finally{executing.delete(account)}
}

export async function wikiAction(account:number,action:string,data:any,live:()=>boolean){
 switch(action){
  case 'wiki-status':
   fields(data,'folder')
   return status(account,data.folder==null?undefined:folderPath(data.folder))
  case 'wiki-config':return configure(account,data,live)
  case 'wiki-run':{
   fields(data,'consent revision stamp folder focus id version fullText again')
   ensure(!data.again||data.id&&data.again===true,'重新精读需指定一篇笔记。')
   const auth=options(data)
   return run(account,auth,live,data.id?uuid(data.id):undefined,data.id?version(data.version):undefined,data.again===true)
  }
  case 'wiki-undo':
   fields(data,'id')
   return undo(account,uuid(data.id))
  case 'wiki-unlink':
   fields(data,'edge')
   return removeEdge(account,uuid(data.edge))
  case 'wiki-topics':
   fields(data,'query page')
   return topics(account,clean(data.query,100),pageNumber(data.page))
  case 'wiki-topic':
   fields(data,'key page')
   return topic(account,clean(data.key,110,true),pageNumber(data.page))
  case 'wiki-lint':
   fields(data,'')
   return lint(account)
  default:throw new Problem('没有这个知识管理操作。',404)
 }
}

// One coalescing scheduler for all opted-in accounts. Only ids and deadlines
// reside here. Source text, skills, inbox and authorization are rebuilt in the
// scoped transaction for each batch, including after a process restart.
let timer:NodeJS.Timeout|undefined
let working=false
export function unwatch(account:number){watching.delete(account);pending.delete(account)}
function queue(account:number,after:number){
 if(!watching.has(account))return
 pending.set(account,Date.now()+after)
 arm()
}
export function noteChanged(account:number){queue(account,debounce)}
function arm(){
 if(working)return
 if(timer)clearTimeout(timer)
 if(!pending.size)return
 let first=Infinity
 for(const due of pending.values())first=Math.min(first,due)
 timer=setTimeout(()=>void drain(),Math.max(1,first-Date.now()))
 timer.unref()
}
async function drain(){
 if(working)return
 working=true
 try{
  const scheduled=Array.from(pending).find(([,due])=>due<=Date.now())
  if(!scheduled)return
  const account=scheduled[0]
  pending.delete(account)
  const cfg=await vault(account,false,c=>curator(c,account))
  if(!cfg.auto){unwatch(account);return}
  try{
   const result=await run(account,cfg,()=>watching.has(account))
   if((result.notes||result.progress)&&!pending.has(account))queue(account,result.progress?Math.min(debounce,1100):debounce)
  }catch(e){
   const reason=e instanceof Problem?e.message:'后台整理失败，请检查模型设置。'
   if(reason===stale||reason===retry){
    queue(account,debounce*2)
    return
   }
   const limited=e instanceof Problem&&e.status===429
   const updated=await vault(account,true,async c=>{
    const fresh=await curator(c,account)
    if(cfg.stamp!==fresh.stamp||!fresh.auto)return false
    await writeCurator(c,account,limited?{...fresh,notice:reason}:pause(fresh,'自动整理已暂停。'+reason))
    return true
   })
   if(!updated)return
   if(limited){
    const day=24*3600*1000
    queue(account,day-(Date.now()+8*3600*1000)%day+10000)
   }else unwatch(account)
  }
 }catch{console.warn('Knowledge background check failed.')}
 finally{working=false;arm()}
}
export async function resumeWiki(){
 // The shared model registry only supplies account ids. Never read private
 // vault tables outside the role-scoped transaction.
 const {rows}=await pool.query('SELECT account FROM lab.model_settings')
 for(const {account} of rows){
  const cfg=await vault(account,false,c=>curator(c,account))
  if(cfg.auto){watching.add(account);queue(account,debounce)}
 }
}
