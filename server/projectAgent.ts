import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {pool,ensure,Problem,clean,projectAccess} from './store.ts'
import {preferences,projectModel} from './ai.ts'
import {localProvider} from '../src/models.ts'
import {agentDefaults,readableBrief,skills,type AgentSettings,type AgentStatus,type Brief,type Skill} from '../src/projectAgent.ts'
import {contextFor,dayAt,mask,modelFacts,type Context} from './agentContext.ts'
import {repositoryInventory,verifyRemote} from './agentRepository.ts'
import {rememberCommits} from './journalContributors.ts'
import {agentPrompt,finish,intent,localAdvice,lookup,parseAdvice,promptInput,proposalFromReport} from './agentSkills.ts'
import {writeDueDays} from './agentJournal.ts'
import {claimQuestion,clearQuestions,expireQuestions,finishQuestion,openQuestion,type QuestionJob} from './agentQuestions.ts'

type Input={action?:string;revision?:string;watch?:boolean;autoModel?:boolean;scope?:string;modelRevision?:string
 dailyMode?:string;time?:string;focus?:string;consent?:boolean;confirmAuto?:boolean;question?:string;skill?:string;useModel?:boolean}
type Row={config:AgentSettings;revision:string;brief?:Brief;previous?:Brief;auto_brief?:Brief;fingerprint?:string;model_key?:string;checked?:string;
 warning?:string;running:boolean;calls:number;review:number;repository?:AgentStatus['repository'];retry_at?:string}
const active=`FROM lab.project_agents a JOIN public.ideas i ON i.id=a.idea
 JOIN lab.account_policy u ON u.account=a.account AND NOT u.disabled
 LEFT JOIN lab.idea_members m ON m.idea=i.id AND m.account=a.account
 LEFT JOIN lab.project p ON p.idea=i.id
 WHERE a.idea=$1 AND a.account=$2 AND (i.account_id=a.account OR m.access='editor')`
async function state(account:number,idea:number,newRow=false,now=new Date()):Promise<Row>{
 const grant=await projectAccess(account,idea)
 ensure(grant.access!=='viewer','观察者不可使用项目 Agent。',403)
 if(newRow)await pool.query(`INSERT INTO lab.project_agents(idea,account,config)
  SELECT i.id,$2,$3 FROM public.ideas i JOIN lab.account_policy u ON u.account=$2 AND NOT u.disabled
  WHERE i.id=$1 AND (i.account_id=$2 OR EXISTS(SELECT 1 FROM lab.idea_members WHERE idea=$1 AND account=$2 AND access='editor'))
  ON CONFLICT DO NOTHING`,[idea,account,agentDefaults])
 const row=(await pool.query(`SELECT a.*,coalesce(a.lease_until>now(),false) AS running,
   coalesce((SELECT count FROM lab.agent_usage WHERE account=$2 AND idea=$1 AND day=$3),0) AS calls,
   (SELECT count(*)::int FROM lab.idea_tasks WHERE idea=$1 AND state='review') AS review,
   CASE WHEN p.idea IS NOT NULL AND (i.account_id=a.account OR p.feed->>'private'='false' AND p.error IS NULL AND p.at>now()-interval '30 minutes')
    THEN jsonb_build_object('id',p.feed->>'id','private',p.feed->'private','name',p.feed->>'name',
      'branch',p.feed->>'branch','at',p.at,'head',p.feed#>>'{commits,0,sha}','error',p.error IS NOT NULL,
      'stats',(SELECT snapshot FROM lab.agent_repository r WHERE r.idea=p.idea AND r.repo_id::text=p.feed->>'id'
       AND r.head=p.feed#>>'{commits,0,sha}')) END AS repository
   `+active,[idea,account,dayAt(now)])).rows[0]
 ensure(row,'当前账号无法使用该项目助手。',403)
 return row as Row
}
export async function agentStatus(account:number,idea:number):Promise<AgentStatus>{
 const row=await state(account,idea,true)
 const model=await preferences(account)
 const pending=await openQuestion(account,idea)
 const turns=(await pool.query('SELECT id,question,reply,at FROM lab.agent_dialog WHERE idea=$1 AND account=$2 ORDER BY id DESC LIMIT 24',[idea,account])).rows.reverse()
 const day=(await pool.query(`SELECT d.day,d.entry,d.at,d.team,d.entry IS NULL OR d.entry_version<>j.version AS locked
  FROM lab.agent_days d LEFT JOIN lab.journal j ON j.id=d.entry WHERE d.idea=$1 AND d.account=$2 ORDER BY d.day DESC LIMIT 1`,[idea,account])).rows[0]
 const {config,repository,revision,brief,previous,checked,running,calls}=row
 const context=!brief?await contextFor(account,idea,config.focus):undefined
 const preview=context?finish(context,localAdvice(context,'overview'),'本地规则','overview',context.warning):undefined
 const warning=config.modelRevision&&config.modelRevision!==model.revision?'模型配置已更改，重新授权前只做本地分析。':row.warning
 const access=await projectAccess(account,idea)
 ensure(access.access!=='viewer','项目权限已变更。',403)
 return {config,repository,revision,review:row.review,brief:brief?readableBrief(brief):preview,previous:previous&&readableBrief(previous),
  checked,running,calls,warning,turns:turns.map(t=>({...t,reply:readableBrief(t.reply)})),day,model,pending}
}
async function configure(account:number,idea:number,data:Input,row:Row,owner:boolean,now:Date){
 const {scope,autoModel,watch,time,dailyMode:daily}=data
 ensure((scope==='none'||scope==='repository'||scope==='project')&&typeof autoModel==='boolean'&&typeof watch==='boolean','请选择分析方式。')
 ensure((daily==='legacy'||daily==='personal'||daily==='team')&&typeof time==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(time),'请选择写入时间和范围。')
 ensure(owner||!watch&&!autoModel&&daily==='legacy','只有负责人能配置常驻分析及每日日志。',403)
 ensure(!autoModel||watch&&scope!=='none','后台模型分析需要开启常驻和模型授权。')
 ensure(daily==='legacy'||watch&&data.confirmAuto===true,'请确认自动写入范围。')
 const since=daily==='legacy'?'':daily===row.config.daily&&row.config.since||dayAt(now)
 const config:AgentSettings={scope,watch,autoModel,time,daily,since,focus:clean(data.focus,700)}
 if(scope!=='none'){
  const p=await preferences(account)
  ensure(p.active&&!p.legacy&&p.revision===data.modelRevision&&data.consent===true,'请确认当前已保存的模型及发送范围。',409)
  ensure(!row.repository?.private||localProvider(p.active),'私有仓库仅允许本机模型。',403)
  ensure(owner||scope!=='project'||localProvider(p.active),'只有负责人可以授权发送项目资料至外部模型。',403)
  ensure(scope!=='repository'||row.repository,'请先关联可读取的仓库。')
  config.modelRevision=p.revision
  config.repo=row.repository?.id
  if(config.repo)config.visibility=row.repository?.private?'private':'public'
 }
 const keep=autoModel&&row.config.autoModel&&row.config.scope===scope&&row.config.repo===config.repo&&
  row.config.modelRevision===config.modelRevision&&(scope==='repository'||row.config.focus===config.focus)
 const saved=await pool.query(`UPDATE lab.project_agents SET config=$3,revision=$4,fingerprint=NULL,checked=NULL,calendar_at=NULL,
  model_key=CASE WHEN $6 THEN model_key END,auto_brief=CASE WHEN $6 THEN auto_brief END,
  warning=NULL,retry_at=NULL,lease=NULL,lease_until=NULL WHERE idea=$1 AND account=$2 AND revision=$5`,
 [idea,account,config,randomUUID(),row.revision,keep])
 ensure(saved.rowCount,'项目设置已变化，请刷新。',409)
}
async function reserveBackground(account:number,idea:number,day:string){
 const r=await pool.query(`INSERT INTO lab.agent_usage AS u(idea,account,day,count) VALUES($1,$2,$3,1)
  ON CONFLICT(idea,account) DO UPDATE SET day=$3,count=CASE WHEN u.day=$3 THEN u.count+1 ELSE 1 END
  WHERE u.day<>$3 OR u.count<2`,[idea,account,day])
 return !!r.rowCount
}
type Run={account:number;idea:number;row:Row;lease:string;auto:boolean;skill:Skill;question:string;now:Date;request?:string}
async function valid(run:Run,checkModel=false){
 const {account,idea,row,lease}=run
 const r=await pool.query('SELECT 1 '+active+` AND NOT i.archived AND a.revision=$3 AND a.lease=$4
  AND a.lease_until>now() AND ($5::boolean=false OR (
    EXISTS(SELECT 1 FROM lab.model_settings s WHERE s.account=a.account AND s.revision=$6)
    AND (CASE WHEN i.account_id=a.account OR p.feed->>'private'='false' THEN p.feed->>'id' END) IS NOT DISTINCT FROM $7
    AND ($7::text IS NULL OR (p.feed->>'private'=$8 AND p.error IS NULL AND p.at>now()-interval '30 minutes'))))`,
 [idea,account,row.revision,lease,checkModel,row.config.modelRevision||null,row.config.repo||null,String(row.config.visibility==='private')])
 return !!r.rowCount
}
async function infer(r:Run,ctx:Context){
 const {account,idea,row,auto,skill,question}=r
 const {scope,modelRevision}=row.config
 const p=await preferences(account)
 ensure(p.active&&modelRevision&&p.revision===modelRevision&&!p.legacy,'模型配置已更改，请重新授权。',409)
 ensure(p.used<p.limit,'已达到今日模型调用上限。',429)
 const local=localProvider(p.active)
 ensure(await valid(r,true),'项目同步或授权状态已变化，请核对。',409)
 if(ctx.feed){
  ensure(String(ctx.feed.id)===row.config.repo&&(!ctx.feed.private||local),'仓库授权已变化。',409)
  if(!local)await verifyRemote(account,ctx.feed)
 }
 const facts=modelFacts(ctx,scope,skill,local,question)
 ensure(facts.length,'当前授权范围内没有可用资料。',409)
 const history=question?(await pool.query(`SELECT question,reply FROM lab.agent_dialog
   WHERE idea=$1 AND account=$2 AND revision=$3 AND reply->>'engine'<>'本地规则' ORDER BY id DESC LIMIT 4`,
 [idea,account,row.revision])).rows.reverse().map(v=>({question:mask(v.question.slice(0,600)),answer:mask(v.reply.answer.slice(0,700)),
  suggestions:[...v.reply.ideas,...v.reply.improvements,...v.reply.plan].map(s=>mask(s.title)).slice(0,7)})):[]
 const input=promptInput(skill,question,scope==='project'?ctx.focus:'',history,facts)
 const {output,model}=await projectModel(account,modelRevision,!!ctx.feed?.private,input,agentPrompt,async()=>{
  if(!await valid(r,true))return false
  return !auto||await reserveBackground(account,idea,ctx.day)
 })
 ensure(await valid(r,true),'项目或模型授权已更新，结果未保存。',409)
 return finish(ctx,parseAdvice(output,facts.map(f=>f.id),!!question),model,skill,ctx.warning)
}
const warningFor=(e:unknown)=>e instanceof Problem&&e.status===429?'今日模型额度已用完，继续使用本地分析。':
 e instanceof Problem&&e.status===409?e.message:'本次模型分析未完成，已使用本地资料。请检查模型、仓库权限及网络。'
async function saveTurn(r:Run,reply:Brief){
 const {idea,account,question,row,lease,request}=r
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  const result=await c.query(`INSERT INTO lab.agent_dialog(idea,account,question,reply,revision)
   SELECT a.idea,a.account,$3,$4,a.revision `+active+` AND NOT i.archived AND a.revision=$5 AND a.lease=$6
   AND a.lease_until>now() FOR UPDATE OF a RETURNING id`,[idea,account,question,reply,row.revision,lease])
  ensure(result.rowCount,'项目状态已变化。',409)
  if(request){
   const done=await c.query(`UPDATE lab.agent_questions SET turn=$4,question=NULL,state='ready'
    WHERE idea=$1 AND account=$2 AND request=$3 AND revision=$5 AND state='running'`,
    [idea,account,request,result.rows[0].id,row.revision])
   ensure(done.rowCount,'回答已失效。',409)
  }
  await c.query(`DELETE FROM lab.agent_dialog WHERE idea=$1 AND account=$2 AND id IN
   (SELECT id FROM lab.agent_dialog WHERE idea=$1 AND account=$2 ORDER BY id DESC OFFSET 24)`,[idea,account])
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}
async function execute(r:Run,model:boolean){
 const {account,idea,row,lease,auto,question,skill,now}=r
 const config=row.config
 let ctx=await contextFor(account,idea,config.focus,now)
 let warning=ctx.warning
 const cooling=!!(row.retry_at&&Date.parse(row.retry_at)>+now)
 if(ctx.owner&&ctx.feed){
  if(config.daily!=='legacy')await rememberCommits(idea,ctx.feed)
  if(!ctx.warning&&((!auto&&skill==='repository')||(!ctx.inventory&&!cooling&&auto&&config.autoModel))){
   try{
    const info=await repositoryInventory(account,idea,ctx.feed,!auto&&skill==='repository')
    if(info)ctx=await contextFor(account,idea,config.focus,now)
   }catch{warning='暂未读到最新目录统计，已使用可用的同步资料。'}
  }
 }
 ensure(await valid(r),'权限已变化或项目已归档。',409)
 if(question){
  const last=/上[一面]条?|刚才|上次回答/.test(question)?(await pool.query(
   'SELECT reply FROM lab.agent_dialog WHERE idea=$1 AND account=$2 AND revision=$3 ORDER BY id DESC LIMIT 1',
   [idea,account,row.revision])).rows[0]?.reply:undefined
  const source=last||row.brief||finish(ctx,localAdvice(ctx,'overview'),'本地规则','overview',warning)
  const proposal=proposalFromReport(question,source)
  if(proposal){await saveTurn(r,proposal);return}
 }
 const found=question?lookup(ctx,question):undefined
 if(found){
  await saveTurn(r,finish(ctx,found,'本地规则',skill,warning))
  return
 }
 // Repository-only summaries intentionally omit timestamps and task details.
 // A same-day recap must be computed locally from the original dated events.
 if(skill==='daily'&&config.scope==='repository')model=false
 const key=config.scope==='repository'?ctx.remoteKey:ctx.key
 const changed=row.fingerprint!==ctx.key||!row.brief
 const needModel=model&&(!auto||row.model_key!==key&&!cooling&&row.calls<2)
 let next=changed||!auto?undefined:row.brief
 let automatic=row.auto_brief
 if(auto&&model&&row.model_key===key&&automatic&&!next)next=automatic
 let modelKey=row.model_key
 let failed=false
 if(needModel){
  try{next=await infer(r,ctx);if(auto){modelKey=key;automatic=next}}
  catch(e){warning=warningFor(e);failed=true}
 }
 if(!next||failed){
  next=finish(ctx,localAdvice(ctx,skill,question),'本地规则',skill,warning)
 }
 if(question){
  await saveTurn(r,next)
  return
 }
 if(auto&&model&&row.calls>=2&&row.model_key!==key)warning='今天的两次后台分析已用完。新动态先由本地规则整理。'
 if(!needModel&&cooling&&row.warning)warning=row.warning
 // Public model recommendations are isolated from private local observations.
 // A manual analysis or dialogue must never become automatic shared content.
 const report=config.scope==='repository'&&ctx.feed?.private===false?automatic:undefined
 if(auto&&ctx.owner)await writeDueDays({idea,account,feed:ctx.feed,report,warning:ctx.warning},config,row.revision,now)
 const write=await pool.query(`UPDATE lab.project_agents a SET checked=CASE WHEN $11 THEN now() ELSE checked END,
  auto_brief=$12,fingerprint=$5,warning=$6,
  previous=CASE WHEN brief IS NOT NULL AND brief->>'at'<>$7 THEN brief ELSE previous END,
  brief=$8,model_key=$9,retry_at=CASE WHEN $10::boolean THEN now()+interval '30 minutes'
   WHEN retry_at>now() AND $11::boolean THEN retry_at ELSE NULL END
  WHERE idea=$1 AND account=$2 AND revision=$3 AND lease=$4 AND EXISTS
    (SELECT 1 FROM public.ideas WHERE id=$1 AND NOT archived)`,
 [idea,account,row.revision,lease,ctx.key,warning||null,next.at,next,modelKey||null,failed||!!(warning&&!ctx.inventory&&!cooling),auto,automatic||null])
 ensure(write.rowCount,'项目已变化。',409)
}
export async function runAgent(account:number,idea:number,options:{now?:Date;manual?:Input}={}){
 const {manual,now=new Date()}=options
 const row=await state(account,idea,false,now)
 if(!manual&&!row.config.watch)return
 const question=manual?.action==='ask'?clean(manual.question,2200,true):''
 const skill=manual?.skill??(question?intent(question):'overview')
 ensure(Object.hasOwn(skills,skill),'当前技能不存在。')
 if(manual)ensure(manual.revision===row.revision,'项目助手设置已更新。',409)
 const model=manual?manual.useModel===true:row.config.autoModel
 if(manual&&model)ensure(manual.consent===true&&row.config.modelRevision&&manual.modelRevision===row.config.modelRevision,'请先确认模型和发送范围。',409)
 const lease=randomUUID()
 const claim=()=>pool.query(`UPDATE lab.project_agents SET lease=$3,lease_until=now()+interval '4 minutes'
   WHERE idea=$1 AND account=$2 AND revision=$4 AND (lease_until IS NULL OR lease_until<=now())
    AND NOT EXISTS(SELECT 1 FROM lab.agent_questions WHERE idea=$1 AND account=$2 AND state IN ('queued','running'))`,
  [idea,account,lease,row.revision])
 let claimed=await claim()
 // A quick local scan may have started between rendering the composer and
 // submitting. Let it finish without resending or charging the user's request.
 if(manual)for(const ms of [100,200,350,550,800]){
  if(claimed.rowCount)break
  await delay(ms)
  claimed=await claim()
 }
 if(!claimed.rowCount){ensure(!manual,'助手正在分析，请稍后重试。',409);return}
 try{
  const fresh=await state(account,idea,false,now)
  ensure(fresh.revision===row.revision,'项目助手设置已更新。',409)
  const run:Run={account,idea,row:fresh,lease,auto:!manual,skill:skill as Skill,question,now}
  ensure(await valid(run),'项目已归档或权限变化。',409)
  await execute(run,model)
 }finally{
  await pool.query('UPDATE lab.project_agents SET lease=NULL,lease_until=NULL WHERE idea=$1 AND account=$2 AND lease=$3',[idea,account,lease])
 }
}
export async function agentCommand(account:number,idea:number,data:Input,now=new Date()){
 const grant=await projectAccess(account,idea,true)
 const row=await state(account,idea,true,now)
 ensure(data.revision===row.revision,'设置已更新，请刷新重试。',409)
 if(data.action==='settings'){
  await configure(account,idea,data,row,grant.access==='owner',now)
  if(data.watch)wakeAgents()
 }else if(data.action==='clear'){
  ensure(!row.running&&data.confirmAuto===true,'请等待本轮结束并确认清空。',409)
  await clearQuestions(account,idea,row.revision)
 }else{
  ensure(data.action==='ask'||data.action==='analyze','不支持该操作。')
  await runAgent(account,idea,{manual:data,now})
 }
 return agentStatus(account,idea)
}

// Accepted questions survive navigation. They run under the same scoped
// permissions, context and billing checks as a manual question.
async function answer(job:QuestionJob){
 const {account,idea,question,request,lease}=job
 try{
  const row=await state(account,idea)
  ensure(row.revision===job.revision,'项目授权已更新。',409)
  const run:Run={account,idea,request,lease,row,question,skill:intent(question),auto:false,now:new Date()}
  ensure(await valid(run),'项目不可用。',409)
  await execute(run,job.useModel)
 }finally{await finishQuestion(job)}
}
export async function answerNext(){
 const job=await claimQuestion()
 if(!job)return false
 await answer(job)
 return true
}
let running=false,started=false,workers=0
async function questionWorker(){
 workers++
 try{
  while(await answerNext()){ /* Drain serially within this worker. */ }
 }catch{console.warn('A project question could not be completed')}
 finally{workers--}
}
export function wakeQuestions(){
 if(!started)return
 if(workers<3)void questionWorker()
}
async function recoverQuestions(){
 await expireQuestions()
 wakeQuestions()
}
async function scan(){
 if(running)return
 running=true
 try{
  const rows=(await pool.query(`SELECT a.idea,a.account FROM lab.project_agents a JOIN public.ideas i ON i.id=a.idea AND i.account_id=a.account
   JOIN lab.account_policy u ON u.account=a.account WHERE NOT u.disabled AND NOT i.archived AND a.config->>'watch'='true'
   AND (a.lease_until IS NULL OR a.lease_until<=now()) AND (a.checked IS NULL OR a.checked<now()-interval '45 seconds')
   ORDER BY a.checked NULLS FIRST LIMIT 50`)).rows
  for(const {account,idea} of rows){
   try{await runAgent(account,idea)}
   catch{
    await pool.query(`UPDATE lab.project_agents SET warning='上次后台检查未完成，将自动重试。',checked=now()
     WHERE idea=$1 AND account=$2 AND lease IS NULL`,[idea,account])
   }
  }
 }catch{console.warn('Project agent scan deferred')}finally{running=false}
}
// Calendar work stays independent of chat, model latency, and the analysis lease.
// The journal transaction checks the editor version and the settings revision.
let writing=false
async function calendar(){
 if(writing)return
 writing=true
 try{
  const now=new Date()
  const rows=(await pool.query(`SELECT a.idea,a.account,a.revision,a.config,a.auto_brief,p.feed,p.error,p.at
   FROM lab.project_agents a JOIN public.ideas i ON i.id=a.idea AND i.account_id=a.account
   JOIN lab.account_policy u ON u.account=a.account LEFT JOIN lab.project p ON p.idea=i.id
   WHERE NOT i.archived AND NOT u.disabled AND a.config->>'watch'='true' AND a.config->>'daily' IN ('personal','team')
    AND (a.calendar_at IS NULL OR date_trunc('minute',a.calendar_at)<date_trunc('minute',now()))
   ORDER BY a.calendar_at NULLS FIRST LIMIT 60`)).rows
  for(const row of rows){
   try{
    const {idea,account,feed,config,revision}=row
    if(feed)await rememberCommits(idea,feed)
    const warning=feed&&(row.error||+now-Number(row.at)>1800000)?'仓库状态待确认':undefined
    const report=config.scope==='repository'&&feed?.private===false?row.auto_brief:undefined
    await writeDueDays({idea,account,feed,warning,report},config,revision,now)
    await pool.query('UPDATE lab.project_agents SET calendar_at=now() WHERE idea=$1 AND account=$2 AND revision=$3',[idea,account,revision])
   }catch{console.warn('Project journal deferred for idea',row.idea)}
  }
 }finally{writing=false}
}
const tick=()=>{void calendar().catch(()=>console.warn('Project calendar deferred'));void scan();void recoverQuestions().catch(()=>console.warn('Project questions deferred'))}
export function wakeAgents(){if(started)setTimeout(tick,100).unref()}
export function startProjectAgents(){
 if(started)return
 started=true
 tick()
 setInterval(tick,15000).unref()
}
