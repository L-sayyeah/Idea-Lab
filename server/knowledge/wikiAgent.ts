import {randomUUID} from 'node:crypto'
import type {PoolClient} from 'pg'
import {clean,ensure,Problem} from '../store.ts'
import {preferences} from '../ai.ts'
import {fields,pageNumber,plugin,settings,uuid,vault,version} from './store.ts'
import {activeSkills} from './wikiSkills.ts'
import {curator,folderPath,writeCurator,lint,topic,topics,removeEdge,usage,stats,hasWork,type Curator} from './wikiStore.ts'
import {checkedTime,granted,inScope,interpret,nextDaily,pause,snapshot} from './wikiSchedule.ts'
import {run,changed,authorized,executing} from './wikiRun.ts'
import {watch,unwatch,queued} from './wikiQueue.ts'
import type {WikiConfig,WikiStatus,WikiReply,Trigger} from '../../src/knowledge/wikiTypes.ts'
export {noteChanged,unwatch} from './wikiQueue.ts'

async function status(account:number,folder?:string,newOnly?:boolean):Promise<WikiStatus>{
 const prefs=await preferences(account)
 const state=await vault(account,false,async c=>{
  await plugin(c,account,'agent')
  const cfg=await curator(c,account)
  const {day,notice,used,job,fullText,waitingUntil,...config}=cfg
  const mismatch=granted(cfg)&&(config.revision!==prefs.revision||!prefs.active||prefs.legacy)
  return {config,job,waitingUntil,granted:granted(cfg)&&!mismatch,used:usage(cfg),notice:mismatch?changed:notice,
   skills:activeSkills(await settings(c,account)),...await stats(c,account,folder??config.folder,newOnly??(!granted(cfg)||config.newOnly))}
 })
 return {...state,preferences:prefs,busy:executing.has(account),queued:!state.waitingUntil&&(!!state.job||queued(account))}
}
function options(data:any):WikiConfig{
 ensure(data.consent===true,'请先确认整理范围和模型。')
 ensure(data.fullText===true,'请刷新页面并确认全文精读的发送范围。')
 return {folder:folderPath(data.folder),stamp:clean(data.stamp,50,true),revision:clean(data.revision,80,true),
  focus:clean(data.focus,260),auto:false,cap:3,trigger:'manual',time:'21:00',newOnly:false}
}
export async function disableAgent(c:PoolClient,account:number){
 const cfg=await curator(c,account)
 await writeCurator(c,account,pause(cfg))
}
export async function modelChanged(account:number,previousRevision:string){
 const stopped=await vault(account,true,async c=>{
  const cfg=await curator(c,account)
  if(!granted(cfg)||cfg.revision!==previousRevision)return false
  await writeCurator(c,account,pause(cfg,changed))
  return true
 })
 if(stopped)unwatch(account)
}
const outdated='设置已更新，请刷新后重试。'
function schedule(cfg:Curator,trigger:Trigger,time:string,newOnly:boolean):Curator{
 return {...cfg,stamp:randomUUID(),notice:'',waitingUntil:undefined,trigger,time,newOnly,auto:trigger!=='manual',
  nextAt:trigger==='daily'?cfg.trigger==='daily'&&cfg.nextAt&&time===cfg.time?cfg.nextAt:nextDaily(time,Date.now(),true):undefined}
}
async function configure(account:number,data:any,live:()=>boolean){
 fields(data,'enabled stamp consent revision cap folder focus fullText trigger time newOnly start')
 ensure(typeof data.enabled==='boolean','请选择整理方式。')
 const next=data.enabled?options(data):undefined
 const trigger=data.trigger??'save'
 ensure(['manual','daily','save'].includes(trigger),'请选择有效的整理方式。')
 const time=checkedTime(data.time??'21:00')
 ensure(data.newOnly===undefined||typeof data.newOnly==='boolean','请选择要处理的笔记。')
 ensure(data.start===undefined||typeof data.start==='boolean','请确认是否立即开始。')
 if(next){
  ensure(Number.isInteger(data.cap)&&data.cap>=1&&data.cap<=10,'后台整理每天可设置 1 到 10 次。')
  const prefs=await authorized(account,next.revision)
  ensure(prefs.limit>0,'当前站点没有可用模型额度。',429)
 }
 const value=await vault(account,true,async c=>{
  await plugin(c,account,'agent')
  const cfg=await curator(c,account)
  ensure(live()&&cfg.stamp===data.stamp,outdated,409)
  let value=pause(cfg)
  if(next){
   value=schedule({...cfg,folder:next.folder,focus:next.focus,revision:next.revision,job:undefined,
    cap:data.cap,fullText:true},trigger,time,data.newOnly??trigger==='daily')
   if(data.start)value.job=await snapshot(c,account,value,'command')
  }
  await writeCurator(c,account,value)
  return value
 })
 watch(account,value)
 return status(account)
}

async function command(account:number,data:any,live:()=>boolean):Promise<WikiReply>{
 fields(data,'stamp text')
 const intent=interpret(clean(data.text,200,true))
 const stamp=clean(data.stamp,50,true)
 if(intent.action==='status'){
  const state=await status(account)
  const n=state.config.newOnly?state.unread:state.pending
  return {state,message:'当前范围已精读 '+state.compiled+' / '+state.total+' 篇，'+(n?'还有 '+n+' 篇待处理。':'没有符合条件的待整理笔记。')+
   (state.waitingUntil?'额度恢复后自动继续。':state.busy||state.queued?'后台正在处理。':'')}
 }
 const prefs=await preferences(account)
 const result=await vault(account,true,async c=>{
  await plugin(c,account,'agent')
  const cfg=await curator(c,account)
  ensure(live()&&cfg.stamp===stamp,outdated,409)
  const save=async(value:Curator,message:string)=>{
   await writeCurator(c,account,value)
   return {value,message}
  }
  if(intent.action==='pause'){
   if(!cfg.auto&&!cfg.job)return {message:'目前没有正在运行的后台任务或计划。'}
   return save(schedule({...cfg,job:undefined},'manual',cfg.time,cfg.newOnly),
    '已停止后台整理并取消自动计划。已保存的卡片和进度会保留，之后可以直接告诉我继续整理。')
  }
  if(intent.folder&&granted(cfg))ensure(inScope(cfg.folder,intent.folder),'指定的目录不在授权范围内，请在设置中调整。',403)
  if(intent.action==='run'&&!granted(cfg)&&!await hasWork(c,account,{folder:intent.folder??cfg.folder,newOnly:!!intent.newOnly}))
   return {message:'当前范围没有符合条件的待整理文件，未调用模型。可以设置每日检查，等有新文件时再处理。'}
  if(!granted(cfg)||prefs.revision!==cfg.revision||!prefs.active||prefs.legacy||cfg.newOnly&&intent.newOnly===false)
   return {message:'请先确认允许我使用的模型、资料范围和每日上限。以后在这个范围内下指令就能直接执行。',setup:intent}
  ensure(prefs.limit>0,'当前站点没有可用模型额度。',429)
  if(intent.action==='run'){
   if(cfg.job)return {message:cfg.waitingUntil?'已有任务在等待额度恢复，不会重复排队。':'已有整理任务在进行中，可以关闭这个窗口。'}
   const job=await snapshot(c,account,cfg,'command',intent.folder,intent.newOnly)
   if(!job)return {message:'「'+(intent.folder||cfg.folder||'全部个人笔记')+'」没有符合条件的待整理文件，未调用模型。'}
   return save({...cfg,job,stamp:randomUUID(),notice:'',waitingUntil:undefined},
    '已开始整理「'+(job.folder||'全部个人笔记')+'」中当前待处理的文件。关掉页面也会继续，达到每日上限后自动续读。')
  }
  const daily=intent.action==='daily'
  const value=schedule(cfg,daily?'daily':'save',intent.time??cfg.time,
   intent.newOnly??(daily&&cfg.trigger!=='daily'||cfg.newOnly))
  return save(value,(daily?'已设为每天北京时间 '+value.time+' 检查。':'已开启保存后整理。')+
   (value.newOnly?'只处理从未精读完成的文件。':'处理新增和修改后待整理的笔记。')+'没有待办时不会调用模型。')
 })
 if('value' in result&&result.value)watch(account,result.value)
 return {message:result.message,setup:'setup' in result?result.setup:undefined,state:await status(account)}
}

async function undo(account:number,id:string){
 await vault(account,true,async c=>{
  await plugin(c,account,'agent')
  const r=await c.query(`UPDATE lab.kb_wiki_runs SET undone=true
    WHERE account=$1 AND id=$2 AND NOT undone RETURNING id`,[account,id])
  ensure(r.rowCount,'未找到可撤销的这次整理。',404)
  await c.query(`UPDATE lab.kb_files SET wiki_read=true WHERE account=$1 AND id IN
    (SELECT src FROM lab.kb_wiki_cards WHERE account=$1 AND run=$2 AND digest IS NOT NULL)`,[account,id])
  await c.query('DELETE FROM lab.kb_wiki_cards WHERE account=$1 AND run=$2',[account,id])
  const cfg=await curator(c,account)
  await writeCurator(c,account,pause(cfg,'已撤销该批次，原始笔记保持不变。'+(cfg.auto?'自动整理已暂停。':'')))
 })
 unwatch(account)
 return status(account)
}

export async function wikiAction(account:number,action:string,data:any,live:()=>boolean){
 switch(action){
  case 'wiki-status':
   fields(data,'folder newOnly')
   ensure(data.newOnly===undefined||typeof data.newOnly==='boolean','请选择要处理的笔记。')
   return status(account,data.folder==null?undefined:folderPath(data.folder),data.newOnly)
  case 'wiki-command':return command(account,data,live)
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
