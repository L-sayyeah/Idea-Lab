import {manage} from './automation.ts'
import {randomUUID} from 'node:crypto'
import type {PoolClient} from 'pg'
import {ensure,clean,pool,Problem} from './store.ts'
import {preferences,practiceModel} from './ai.ts'
import {localProvider} from '../src/models.ts'
import {composeDraft,practiceEvents,recentEvents} from './practiceEvents.ts'
import type {PracticeAgent,PracticeDraft,Evidence} from '../src/integration.ts'

interface State extends PracticeAgent {
 privateRepo:boolean; account?:number; queue?:Evidence[]
}
async function record(c:PoolClient,id:number,draft:PracticeDraft,automatic:boolean){
 const inserted=await c.query(`INSERT INTO public.experiments
 (idea_id,method,result,next,link,assets,created_at,updated_at)
 VALUES($1,$2,$3,$4,'','[]'::jsonb,now(),now()) RETURNING id`,[id,draft.method,draft.result,draft.next])
 const key=inserted.rows[0].id
 await c.query('INSERT INTO lab.practice_sources(experiment,sources,automatic) VALUES($1,$2,$3)',[key,JSON.stringify(draft.sources),automatic])
 await c.query(`UPDATE public.ideas SET updated_at=now(),stage=CASE WHEN stage='pending' THEN 'active' ELSE stage END WHERE id=$1`,[id])
 return key as number
}

function queueDraft(s:State,events:Evidence[]){
 if(!events.length)return
 const free=60-(s.draft?.sources.length||0)
 const incoming=events.slice(0,free)
 if(incoming.length){
  s.draft=composeDraft([...incoming,...(s.draft?.sources||[])])
  if(s.modelRevision&&s.mode==='review')s.draft.pending=true
 }
 if(events.length>free)s.queue=[...(s.queue||[]),...events.slice(free)]
}
async function configure(s:State,data:any,user:number){
 ensure(['off','auto','review'].includes(data.mode),'请重新选择记录方式。')
 if(data.mode==='auto')ensure(data.confirmAuto===true,'请确认将新变化直接记入个人实践。')
 delete s.warning
 delete s.account
 delete s.modelRevision
 s.mode=data.mode
 if(data.useModel===true){
  const p=await preferences(user)
  ensure(s.mode==='review'&&data.consent===true&&p.revision===data.revision&&p.active&&!p.legacy,
   '请选择已保存的模型，并确认发送范围。',409)
  ensure(!s.privateRepo||localProvider(p.active),'私有仓库仅支持本机模型。',403)
  s.account=user
  s.modelRevision=p.revision
 }
 if(s.draft){
  s.draft.pending=!!s.modelRevision
  delete s.draft.notice
 }
}

// A single short transaction owns the sync cursor, deduplication and record.
// Network work runs separately, never while holding a project or idea lock.
export async function processPractice(id:number,command?:{user:number;data:any}){
 const c=await pool.connect()
 let pending=false
 try{
  await c.query('BEGIN')
  const row=(await c.query(`SELECT p.feed,i.archived FROM public.ideas i JOIN lab.project p ON i.id=p.idea
   WHERE i.id=$1
    AND ($2::integer IS NULL OR i.account_id=$2) FOR UPDATE OF i,p`,[id,command?.user??null])).rows[0]
  if(!row||row.archived){
   ensure(!command,'创意已归档或仓库已解除关联。',409)
   await c.query('COMMIT')
   return
  }
  const f=row.feed,keys=[id,f.id]
  const stored=(await c.query('SELECT state FROM lab.practice_agents WHERE idea=$1 AND repo_id=$2 FOR UPDATE',keys)).rows[0]
  const s:State=stored?.state||{mode:'review',version:'',privateRepo:f.private}
  const before=JSON.stringify(s)
  if(s.privateRepo!==f.private){
   s.privateRepo=f.private
   if(s.mode!=='off')s.mode='review'
   delete s.modelRevision
   delete s.account
   if(s.draft)s.draft.pending=false
   s.warning='仓库可见性有变化，请重新确认助手设置。'
  }
  if(command){
   const {data,user}=command
   ensure(data.repo===f.id&&data.version===s.version&&before===JSON.stringify(s),'项目或草稿有更新，请核对后再操作。',409)
   if(data.action==='settings')await configure(s,data,user)
   else{
    const draft=s.draft
    ensure(draft&&draft.id===data.draft,'这份草稿已处理或已更新，请刷新。',409)
    if(data.action==='retry'){
     ensure(s.mode==='review'&&s.modelRevision&&!draft.pending,'请重新确认模型设置。',409)
     draft.pending=true
     delete draft.notice
    }else{
     ensure(data.action==='accept'||data.action==='ignore','无法识别的操作。')
     if(data.action==='accept'){
      const values=data.edit?{
       method:clean(data.edit.method,10000,true),result:clean(data.edit.result,10000,true),next:clean(data.edit.next)
      }:{}
      s.lastSaved=await record(c,id,{...draft,...values},false)
     }
     delete s.draft
     const backlog=s.queue||[]
     delete s.queue
     queueDraft(s,backlog)
    }
   }
  }
  if(s.mode!=='off'){
   const marks=await c.query('SELECT major,sha,title,at FROM lab.code_marks WHERE idea=$1 AND repo_id=$2 ORDER BY at DESC',keys)
   const events=practiceEvents(f,marks.rows)
   if(events.size){
    const added=await c.query(`INSERT INTO lab.practice_seen(idea,repo_id,fingerprint)
     SELECT $1,$2,unnest($3::text[]) ON CONFLICT DO NOTHING RETURNING fingerprint`,[...keys,Array.from(events.keys())])
    const ids=new Set(added.rows.map(r=>r.fingerprint))
    const all=Array.from(events).filter(([key])=>ids.has(key)).map(([,e])=>e)
    const newEvents=stored?all:recentEvents(all)
    if(s.mode==='auto'){
     for(let i=0;i<newEvents.length;i+=60)s.lastSaved=await record(c,id,composeDraft(newEvents.slice(i,i+60)),true)
    }else queueDraft(s,newEvents)
   }
  }
  if(!stored||JSON.stringify(s)!==before){
   s.version=randomUUID()
   await c.query(`INSERT INTO lab.practice_agents(idea,repo_id,state) VALUES($1,$2,$3)
    ON CONFLICT(idea) DO UPDATE SET repo_id=excluded.repo_id,state=excluded.state`,[...keys,s])
  }
  pending=!!s.draft?.pending
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 if(pending)startWorker()
}

async function work(){
 while(true){
  const next=(await pool.query(`SELECT a.idea,a.repo_id,a.state FROM lab.practice_agents a
   JOIN public.ideas i ON i.id=a.idea JOIN lab.project p ON p.idea=a.idea
   WHERE NOT i.archived AND i.account_id::text=a.state->>'account' AND a.state#>>'{draft,pending}'='true' AND a.state->>'mode'='review'
    AND p.feed->>'id'=a.repo_id::text AND p.feed->>'private'=a.state->>'privateRepo'
   ORDER BY a.state#>>'{draft,at}' LIMIT 1`)).rows[0]
  if(!next)return
  const s:State=next.state,draft=s.draft!
  const keys=[next.idea,next.repo_id,s.version]
  const consistent=`FROM lab.project p JOIN public.ideas i ON i.id=p.idea
   WHERE a.idea=$1 AND a.repo_id=$2 AND a.state->>'version'=$3
   AND p.idea=a.idea AND p.feed->>'id'=a.repo_id::text AND NOT i.archived
   AND p.feed->>'private'=a.state->>'privateRepo'`
  // Re-check consent immediately before the only outbound request.
  const valid=async()=>!!(await pool.query(`SELECT 1 FROM lab.practice_agents a WHERE EXISTS(
   SELECT 1 `+consistent+` AND EXISTS(SELECT 1 FROM lab.model_settings m
    WHERE m.account=$4 AND m.account=i.account_id AND m.revision=$5))`,[...keys,s.account,s.modelRevision])).rowCount
  try{
   const input=JSON.stringify(draft.sources.slice(0,16).map(({kind,title})=>({kind,title})))
   const summary=await practiceModel(s.account!,s.modelRevision!,s.privateRepo,input,valid)
   Object.assign(draft,summary)
   delete draft.notice
  }catch(e){
   const changed=e instanceof Problem&&e.status===409&&e.message.includes('配置')
   if(changed){delete s.modelRevision;delete s.account;s.warning='模型设置已更改，请重新授权。'}
   draft.notice=e instanceof Problem&&e.status===429?'今日额度已用完，已保留本地草稿。':
    '模型未完成整理，已保留原草稿。'
  }
  draft.pending=false
  s.version=randomUUID()
  await pool.query('UPDATE lab.practice_agents a SET state=$4 '+consistent,[...keys,s])
 }
}
let running=false
function startWorker(){
 if(running)return
 running=true
 void work().catch(()=>console.warn('Practice model work deferred')).finally(()=>{running=false})
}

export async function onProjectChange(id:number){
 try{await manage(id)}catch{console.warn('Project automation deferred for idea',id)}
 try{await processPractice(id)}catch{console.warn('Practice scan deferred for idea',id)}
}
export function startPracticeAgent(){
 let scanning=false
 async function recover(){
  if(scanning)return
  scanning=true
  try{
   const rows=await pool.query('SELECT p.idea FROM lab.project p JOIN public.ideas i ON p.idea=i.id WHERE NOT i.archived')
   for(const row of rows.rows)await onProjectChange(row.idea)
   startWorker()
  }catch{console.warn('Practice scan will retry')}finally{scanning=false}
 }
 void recover()
 setInterval(recover,60000).unref()
}
