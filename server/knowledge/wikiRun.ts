import {ensure,Problem} from '../store.ts'
import {preferences,projectModel} from '../ai.ts'
import {vault} from './store.ts'
import {compileWiki,ingestGuide} from './wikiSkills.ts'
import {plan,modelInput,current} from './wikiPlan.ts'
import {ensureDiscovery} from './discovery.ts'
import {commit} from './wikiWrite.ts'
import {curator,writeCurator,today,usage} from './wikiStore.ts'
import {granted} from './wikiSchedule.ts'
import type {WikiConfig,WikiJob} from '../../src/knowledge/wikiTypes.ts'

export const executing=new Set<number>()
export const stale='整理期间笔记或授权发生变化，本批没有写入。'
export const retry='模型正忙，请稍后重试。'
export const changed='个人模型已变更，请重新确认知识 Agent 的授权。'
const spent='今天的自动整理次数已用完。'
export async function authorized(account:number,revision:string){
 const prefs=await preferences(account)
 ensure(prefs.active&&!prefs.legacy&&prefs.revision===revision,changed,409)
 return prefs
}
export async function run(account:number,auth:WikiConfig,live:()=>boolean,id?:string,ver?:number,again=false,job?:WikiJob){
 const background=auth.auto||!!job
 ensure(!executing.has(account),retry,409)
 executing.add(account)
 try{
  await ensureDiscovery(account)
  const p=await vault(account,false,async c=>{
   const cfg=await curator(c,account)
   ensure(live()&&cfg.stamp===auth.stamp&&(!background||granted(cfg)&&cfg.job?.id===job?.id&&(!!job||cfg.auto)),stale,409)
   return plan(c,account,auth,id,ver,again,job)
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
    return await vault(account,background,async c=>{
     ensure(live()&&await current(c,account,p,auth,background,job),stale,409)
     if(background){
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
   ensure(live()&&await current(c,account,p,auth,background,job),stale,409)
   const saved=await commit(c,account,p,compiled,{automatic:background,model:result.model,skills:guide.names,
    origin:job?.origin??(background?'save':'manual')})
   ensure(live(),stale,409)
   return saved
  })
 }catch(e){
  if(e instanceof Problem)throw e
  throw new Problem('知识整理未完成，请检查模型服务和输出格式。原始资料未更改。',502)
 }finally{executing.delete(account)}
}
