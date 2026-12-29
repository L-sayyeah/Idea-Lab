'use client'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowUp,ArrowUpRight,BookOpenCheck,CheckCircle2,ChevronRight,Compass,GitBranch,History,Lightbulb,LoaderCircle,X,
 MessageSquare,Orbit,Plus,RefreshCw,Send,Settings2,Sparkles,SquareCheckBig,Trash2,Wrench} from 'lucide-react'
import {api} from './client'
import {useScenes} from './scenes/SceneWorkspace'
import type {Idea} from './types'
import {skills,writes,type AgentStatus,type AgentTurn,type Skill,type Brief,type Suggestion,type Reference,type Operation} from './projectAgent'
import {AgentSettingsSheet,ProposalSheet,type Proposal,type Page} from './AgentEditors'
import {Conversation} from './AgentChat'
import {AgentSpirit,AnswerFold} from './AgentSpirit'
import {questionKey,questionURL,useAgentInbox,useReadReceipt} from './AgentInbox'
import {inProgress} from './spirit'
import {Markdown} from './Markdown'
import './projectAgent.css'

type Visit=(tab:Page,id?:number)=>void
export type AgentView='report'|'chat'|'tools'|'closed'|'prompt'|'answer'
type Props={idea:Idea;models:()=>void;changed:()=>void;visit:Visit;view:AgentView;switchView:(view:AgentView)=>void}
type Tools={visit:Visit;propose:(draft:Proposal)=>void;discuss:(s:Suggestion,b:Brief)=>void;readonly:boolean}
const timestamp=(t:string)=>new Date(t).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
const commands:Record<Skill,string>={
 overview:'综合判断目标、近期信号和待验证事项',ideas:'结合项目提出可以小规模验证的尝试',
 plan:'给出有先后顺序的行动和完成条件',repository:'核对主线、目录、测试分布及近期改动',
 progress:'回看版本、提交和任务验收',daily:'汇总可见的当天动态，供人工复盘'
}
const groups={ideas:['新创意',Lightbulb],improvements:['改进建议',Wrench],plan:['下一步计划',SquareCheckBig]} as const
function RepoSummary({repo}:{repo:NonNullable<AgentStatus['repository']>}){
 const stats=repo.stats
 if(!stats)return null
 const change=stats.changes
 return <details className="pa-inventory">
  <summary>仓库概览　{stats.partial?'已读取 ':''}{stats.files} 个文件 · {stats.tests} 个测试或检查文件</summary>
  <p>主要目录　{stats.directories.join('　')||'暂无'}</p>
  <p>文件类型　{stats.languages.join('　')||'暂无'}</p>
  {change&&<p>近期改动　<a target="_blank" rel="noreferrer" href={'https://github.com/'+repo.name+'/commit/'+change.sha}>
   {change.sha.slice(0,8)} ↗</a>　{change.partial?'已读取 ':''}{change.files} 个文件，含 {change.tests} 个测试或检查文件，新增 {change.add} 行，移除 {change.remove} 行。</p>}
  <p>{stats.ci?'发现 GitHub 工作流。':'当前范围未检出 GitHub 工作流。'}测试文件按路径估计，运行结果需另行核对。</p>
 </details>
}
function openEvidence(s:Reference,visit:Visit){
 if(s.kind==='task'||s.kind==='delivery')visit('tasks',s.target)
 else if(s.kind==='journal')visit('journal')
 else if(s.kind==='experiment')document.getElementById('experiment-'+s.target)?.scrollIntoView({block:'center'})
 else if(s.kind==='idea')visit('note')
 else visit('development')
}
function Sources({report,refs,visit}:{report:Brief;refs:string[];visit:Visit}){
 const sources=report.sources.filter(s=>refs.includes(s.id))
 if(!sources.length)return null
 return <div className="pa-sources" aria-label="依据">{sources.map(s=>{
  const label=s.kind==='commit'?(s.url?.split('/').at(-1)?.slice(0,8)+' · '+s.title.replace(/^[a-z]+(?:\([^)]+\))?!?[:：]\s*/i,'')):
   s.id==='R'?'项目 README':s.title
  const content=<><span>{label}</span><ArrowUpRight size={12}/></>
  return s.url?<a key={s.id} href={s.url} title={s.title} target="_blank" rel="noreferrer">{content}</a>:
   <button type="button" key={s.id} title={s.title} onClick={()=>openEvidence(s,visit)}>{content}</button>
 })}</div>
}
function fromCard(s:Suggestion,kind:Operation):Proposal{
 const body=kind==='idea'?[s.detail,s.check&&'最小验证 · '+s.check].filter(Boolean).join('\n\n'):s.detail
 return {kind,title:s.title,body,check:s.check}
}
function Insights({report,tools,compact=false}:{report:Brief;tools:Tools;compact?:boolean}){
 const {visit,propose,readonly}=tools
 const count=report.ideas.length+report.improvements.length+report.plan.length
 if(compact&&report.action){
  const item=report.action
  return <>
   {report.engine!=='本地规则'&&<p className="pa-answer">{report.answer}</p>}
   <div className="pa-action-card">
    <small>操作草稿 · {writes[item.kind]}</small><strong>{item.title}</strong>
    {item.body!==item.title&&<p>{item.body}</p>}
    {item.check&&<p>{item.check}</p>}
    {!readonly&&<button type="button" className="pa-apply" onClick={()=>propose(item)}>查看并确认<ChevronRight size={15}/></button>}
   </div>
   {(report.engine!=='本地规则'||!count)&&<Sources report={report} refs={report.refs} visit={visit}/>}
   {report.notice&&<p className="pa-warn">{report.notice}</p>}
  </>
 }
 const cards=<div className={'pa-groups'+(compact?' pa-compact':'')}>
   {(Object.keys(groups) as (keyof typeof groups)[]).map(group=>{
    if(!report[group].length)return null
    const [name,Icon]=groups[group]
    return <section key={group} className="pa-group">
     <h3><Icon size={17}/>{name}</h3>
     {report[group].map((item,i)=><div key={i} className="pa-step">
      <strong>{group==='plan'&&<em>{String(i+1).padStart(2,'0')}</em>}{item.title}</strong>
      <p>{item.detail}</p>
      {item.check&&<p className="pa-check"><CheckCircle2 size={14}/>{item.check}</p>}
      <Sources report={report} refs={item.refs} visit={visit}/>
      {!readonly&&<div className="pa-links">
       {group==='ideas'&&<button onClick={()=>propose(fromCard(item,'idea'))}><Lightbulb size={14}/>存为新创意</button>}
       <button onClick={()=>propose(fromCard(item,'task'))}><Plus size={15}/>创建任务</button>
       {!compact&&<button onClick={()=>tools.discuss(item,report)}><MessageSquare size={14}/>追问</button>}
      </div>}
     </div>)}
    </section>
   })}
 </div>
 return <>
  {report.engine==='本地规则'?<p className="pa-answer">{report.answer}</p>:<div className="pa-answer pa-rich"><Markdown text={report.answer} excerpt/></div>}
  <Sources report={report} refs={report.refs} visit={visit}/>
  {report.notice&&<p className="pa-warn">{report.notice}</p>}
  {report.action&&!readonly&&<button className="il-btn pa-apply" onClick={()=>propose(report.action!)}>
   <Plus size={15}/>{writes[report.action.kind]} · {report.action.title}</button>}
  {!!count&&(compact?<details className="pa-reply-more"><summary>查看建议与计划 · {count} 项</summary>{cards}</details>:cards)}
 </>}
function asText(b:Brief){
 return [b.answer,...b.plan.map((s,i)=>(i+1)+'. '+s.title+' · '+s.detail+(s.check?'\n   完成条件 · '+s.check:''))].join('\n\n')
}
export function ProjectAgent({idea,models,changed,visit,view,switchView:tab}:Props){
 const url='/api/ideas/'+idea.id+'/project-agent'
 const [data,set]=useState<AgentStatus>(),[settings,configure]=useState<AgentStatus>()
 const mode=view, prompt=view==='prompt',open=view==='answer'
 const compact=prompt||open||view==='closed'
 const inbox=useAgentInbox()
 const scenes=useScenes()
 const receipt=inbox.items.find(x=>x.idea===idea.id)
 const [pinned,pin]=useState<number>(),[following,follow]=useState(false)
 const [draft,propose]=useState<Proposal>(),[message,write]=useState('')
 const [submitting,send]=useState(''),[lastQuestion,remember]=useState('')
 const [pending,wait]=useState(''),[error,warn]=useState(''),[saved,notify]=useState<{kind:Operation;id?:number}>()
 const [local,onlyLocal]=useState(false)
 const sequence=useRef(0),sending=useRef(false),focus=useRef<HTMLTextAreaElement>(null)
 const retry=useRef<{question:string;request:string;revision:string;useModel:boolean}|undefined>(undefined)
 const showing=useRef(view)
 const watchingProgress=useRef(false)
 showing.current=view
 const working=!!submitting||inProgress(receipt?.state)
 const failed=receipt?.state==='failed'
 const reading=open||prompt&&following
 const target=reading?pinned||receipt?.turn||undefined:receipt?.turn||pinned
 const selected=target?data?.turns.find(t=>t.id===target):open?data?.turns.at(-1):undefined
 const expanding=reading&&!working&&!failed
 const hasError=!!error&&!data
 const hidden=mode==='closed'
 const inactive=hidden&&!receipt&&!submitting
 useReadReceipt(idea.id,mode==='chat'||(expanding&&!!selected),expanding?selected?.id:undefined,data)
 useEffect(()=>{
  if(expanding&&selected&&!pinned)pin(selected.id)
 },[expanding,selected?.id,pinned])
 useEffect(()=>{
  if(!prompt)follow(false)
  if(open&&(working||failed))tab('closed')
  if(prompt&&watchingProgress.current&&receipt?.state==='ready')tab('closed')
  watchingProgress.current=prompt&&working
 },[prompt,open,working,failed])
 async function read(){
  if(sending.current)return
  const key=++sequence.current
  try{
   const result=await api<AgentStatus>(url)
   if(sequence.current===key){
    set(result)
    if(hasError)warn('')
   }
  }catch(e){
   if(sequence.current===key){
    set(undefined);warn(e instanceof Error?e.message:'无法读取助手。')
   }
  }
 }
 useEffect(()=>{
  if(inactive)return
  void read()
  if(hidden&&receipt?.state==='ready'&&data?.turns.some(t=>t.id===receipt.turn))return
  const visible=()=>{if(!document.hidden)void read()}
  const id=setInterval(visible,data?.running?3000:20000)
  document.addEventListener('visibilitychange',visible)
  window.addEventListener('focus',visible)
  return ()=>{if(!sending.current)sequence.current++;clearInterval(id);document.removeEventListener('visibilitychange',visible);window.removeEventListener('focus',visible)}
 },[idea.id,data?.running,inactive,receipt?.state,receipt?.request,hidden])
 useLayoutEffect(()=>{
  const field=focus.current
  if(!prompt||!field)return
  field.style.height='auto'
  field.style.height=field.scrollHeight+'px'
 },[prompt,message,!!data,working,failed])
 useEffect(()=>{
  if(prompt&&data&&!working&&!failed)focus.current?.focus({preventScroll:true})
 },[prompt,!!data,working,failed])
 function minimize(){
  tab(following&&!working?'answer':'closed')
  requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('.sp-toggle')?.focus({preventScroll:true}))
 }
 function reveal(){
  if(failed){tab('prompt');return}
  if(working){
   tab(prompt?'closed':'prompt')
   return
  }
  if(expanding&&(!receipt?.turn||receipt.turn===selected?.id)){tab('closed');return}
  pin(receipt?.turn||pinned)
  tab('answer')
 }
 function spirit(content?:React.ReactNode){
  if(idea.archived)return null
  if(!compact){
   const chat=()=>{
    if(mode!=='chat')tab('chat')
    requestAnimationFrame(()=>{
     if(location.hash.split('/')[1]!==String(idea.id))return
     focus.current?.focus({preventScroll:true})
     focus.current?.scrollIntoView({block:'center'})
    })
   }
   return <AgentSpirit project={idea.id} name={idea.title} open={false} active={!!submitting}
    viewing={mode==='chat'} close={minimize} toggle={chat} reveal={chat}/>
  }
  return <AgentSpirit project={idea.id} name={idea.title} open={prompt} active={!!submitting}
    viewing={expanding&&receipt?.turn===selected?.id} close={minimize} toggle={()=>prompt?minimize():tab('prompt')} reveal={reveal}>
    <div className="sp-prompt">
     {content}
    </div>
  </AgentSpirit>
 }
 if(!data){
  const loading=<div className={compact?'sp-info':'pa-empty'} role="status">{error||'正在读取项目…'} {error&&<button className="il-link" onClick={()=>{warn('');void read()}}>重试</button>}</div>
  return <>{spirit(loading)}{(!compact||open)&&loading}</>
 }
 const {brief,turns,model,config,repository,day}=data
 const active=model.active&&model.items.find(p=>p.provider===model.active)
 const enabled=!!active&&config.scope!=='none'&&config.modelRevision===model.revision
 const useModel=enabled&&!local
 const locked=idea.archived||!!pending||data.running||working
 const outgoing=submitting||(working?data.pending?.question||lastQuestion:'')
 function discuss(item:Suggestion,report:Brief){
  if(report.engine==='本地规则')onlyLocal(true)
  const prompt='关于「'+item.title+'」，'+item.detail+'\n请拆成可以直接执行的步骤，并说明如何验证结果。'
  write(v=>[v,prompt].filter(Boolean).join('\n').slice(0,2200))
  tab('chat')
  requestAnimationFrame(()=>{focus.current?.focus();focus.current?.scrollIntoView({block:'center'})})
 }
 const tools={visit,propose,discuss,readonly:idea.archived}
 const form={revision:data.revision,modelRevision:model.revision,consent:useModel,useModel}
 async function run(label:string,fn:()=>Promise<void>){
  if(sending.current)return
  sending.current=true;sequence.current++;wait(label);warn('');notify(undefined)
  try{await fn()}catch(e){warn(e instanceof Error?e.message:'操作未完成。')}
  finally{sending.current=false;wait('')}
 }
 async function command(input:object){
  const key=++sequence.current
  const result=await api<AgentStatus>(url,input)
  if(key===sequence.current)set(result)
  void inbox.refresh()
  changed()
 }
 function analyze(skill:Skill){
  tab('report')
  void run(skills[skill],()=>command({action:'analyze',skill,...form}))
 }
 function ask(){
  if(!message.trim()||idea.archived||working||failed||sending.current||pending)return
  if(scenes.command(message.trim())){write('');if(prompt)tab('closed');return}
  if(!compact&&mode!=='chat')tab('chat')
  const question=message.trim()
  const prior=retry.current
  const request=prior&&prior.question===question&&prior.revision===form.revision&&prior.useModel===useModel?prior.request:questionKey()
  retry.current={request,question,useModel,revision:form.revision}
  send(question)
  void run('正在提交提问',async()=>{
   try{
    await api(questionURL(idea.id),{action:'submit',request,question,...form})
    retry.current=undefined
    remember(question);write('');pin(undefined)
    if(showing.current==='prompt')tab('closed')
    await inbox.refresh()
   }catch(e){
    await inbox.refresh()
    throw e
   }finally{send('')}
  }).then(()=>{if(showing.current!=='closed')void read()})
 }
 function recover(restore:boolean){
  const job=data?.pending
  if(!job||job.state!=='failed'||receipt?.request!==job.request)return
  void run('正在更新状态',async()=>{
   await api(questionURL(idea.id),{action:'discard',request:job.request})
   if(restore){write(job.question);onlyLocal(true)}
   retry.current=undefined
   await inbox.refresh()
  }).then(()=>void read())
 }
 function compose(kind:Operation){
  if(brief){
   const first=brief.plan[0]
   if(kind==='task'&&first)return propose(fromCard(first,kind))
   if(kind==='idea'&&brief.ideas[0])return propose(fromCard(brief.ideas[0],kind))
  }
  propose({kind,title:'',body:brief?asText(brief):'',check:brief?.plan[0]?.check||''})
 }
 const showSettings=()=>configure(data)
 const notice=<>
  {saved&&<div role="status" className="pa-success">已{writes[saved.kind]}。
   {saved.id?<a href={'#idea/'+saved.id}>查看新创意 ↗</a>:<button onClick={()=>saved.kind==='practice'?document.getElementById('practice')?.scrollIntoView():visit(saved.kind==='task'?'tasks':saved.kind==='note'?'note':'journal')}>查看记录 ↗</button>}
  </div>}
  {error&&<p role="alert" className="pa-warn">{error}</p>}
  {data.warning&&data.warning!==brief?.notice&&<p className="pa-warn">{data.warning}</p>}
  {(!outgoing&&(!!pending||data.running))&&<p className="pa-busy" role="status"><LoaderCircle className="il-spin" size={16}/>{pending||'常驻助手正在检查项目'}…</p>}
 </>
 const recovery=<div className="sp-recover">
  <p>上次回答未完成，没有自动重发。取回问题后可重新选择模型。</p>
  <button type="button" disabled={!!pending||data.pending?.state!=='failed'} onClick={()=>recover(true)}>取回问题</button>
  <button type="button" disabled={!!pending||data.pending?.state!=='failed'} onClick={()=>recover(false)}>忽略</button>
 </div>
 const field=<textarea aria-label="向项目 Agent 提问" ref={focus} rows={prompt?1:2} maxLength={2200} value={message}
   placeholder={prompt?'问问「'+idea.title+'」':mode==='chat'?'输入消息，或说「新建任务…」':'询问项目进度、讨论一个想法，或输入「新建任务：…」'} readOnly={!!pending}
   onChange={e=>write(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();ask()}}}/>
 const sendButton=<button type="button" className="pa-send" aria-label="发送" disabled={idea.archived||!!pending||working||!message.trim()} onClick={ask}>
   {prompt?<ArrowUp size={19}/>:<><Send size={15}/>发送</>}</button>
 const composer=!idea.archived&&(failed?recovery:<div className="pa-compose">
   {prompt?<div className="sp-compose-line">
    <button type="button" className="sp-action" aria-label="查看对话历史" title="查看对话历史" onClick={()=>tab('chat')}><History size={17}/></button>
    {field}
    {message.trim()?sendButton:<button type="button" className="sp-action" aria-label="关闭提问" onClick={minimize}><X size={17}/></button>}
   </div>:field}
   <div className="pa-row">
    {prompt&&<b className="sp-name" title={idea.title}>{idea.title}</b>}
    {enabled&&active?<select aria-label="本次分析方式" value={useModel?'model':'rules'} onChange={e=>onlyLocal(e.target.value==='rules')}>
     <option value="model">{active.model} · {model.used}/{model.limit}</option><option value="rules">仅本地规则</option>
    </select>:<button type="button" className="il-link" onClick={showSettings}><Sparkles size={14}/>本地规则 · 启用模型</button>}
    {!prompt&&sendButton}
   </div>
   {useModel&&<small>模型会收到问题、最近 4 轮同授权的模型对话及{config.scope==='repository'?'仓库摘要':'授权项目资料'}。</small>}
  </div>)
 const dialogs=<>
  {settings&&<AgentSettingsSheet idea={idea} status={settings} save={command} close={()=>configure(undefined)} models={models}/>}
  {draft&&<ProposalSheet idea={idea} draft={draft} close={()=>propose(undefined)}
    saved={(kind,id)=>{propose(undefined);notify({kind,id});changed()}}/>}
 </>
 const reply=(t:AgentTurn)=><>
  <Insights report={t.reply} tools={tools} compact/>
  {!idea.archived&&!t.reply.action&&<div className="pa-links">
   <button onClick={()=>propose({kind:'journal',title:'',body:asText(t.reply),check:''})}>保存为日志</button>
   <button onClick={()=>propose({kind:'task',title:t.question.slice(0,70),body:t.reply.answer,check:''})}>转为任务</button>
  </div>}
 </>
 if(compact){
  const question=working||failed?data.pending?.question||outgoing||lastQuestion:selected?.question||lastQuestion
  return <>
   {spirit(<>
    {working?<p className="sp-info">正在后台思考，回答好了会变成薄荷绿。你可以先离开。</p>:composer}
    {error&&<p role="alert" className="pa-warn">{error}</p>}
   </>)}
   {(receipt||submitting||expanding||!!pinned&&selected)&&<AnswerFold open={expanding} unread={receipt} working={working}
     question={question} turn={selected} toggle={reveal} error={error||(!receipt&&!selected?'暂无可展开的回答，点击精灵开始提问。':'')}
     hide={()=>{pin(undefined);tab('closed')}} history={()=>tab('chat')} follow={()=>{follow(true);tab('prompt')}}>
    {selected&&reply(selected)}
    {notice}
   </AnswerFold>}
   {dialogs}
  </>
 }
 const thread=<Conversation idea={idea} status={data} outgoing={outgoing} composer={composer} notice={notice}
   choose={s=>{write(s);focus.current?.focus()}} renderReply={reply}/>
 return <>{spirit()}<section className="pa" aria-label="项目 Agent">
  <div className="pa-hero">
   <div className="pa-row">
    <div className="pa-ident"><span className="pa-orb"><Orbit size={25} strokeWidth={1.4}/></span>
     <div><h2>项目 Agent</h2>
      <small><i className={config.watch&&!idea.archived?'online':''}/>{idea.archived?'归档暂停':config.watch?'常驻运行':'手动使用'}
       {data.checked?' · 上次检查 '+timestamp(data.checked):''}</small></div>
    </div>
    {!idea.archived&&<button className="pa-config" onClick={showSettings}><Settings2 size={16}/>设置</button>}
   </div>
   <div className="pa-facts">
    <span>{idea.tasks?.done||0} / {idea.tasks?.total||0} 任务已验收</span>
    {!!data.review&&<button className="pa-review" onClick={()=>visit('tasks')}><SquareCheckBig size={15}/>{data.review} 项待验收<ChevronRight size={14}/></button>}
    <span>{repository?<><GitBranch size={14}/>{repository.branch} · {repository.head?.slice(0,8)||'空仓库'}</>:'项目资料'}</span>
    {config.autoModel&&<span>后台分析 {data.calls} / 2</span>}
    {config.daily!=='legacy'&&<button onClick={()=>visit('journal')}>
     <BookOpenCheck size={15}/>{config.time} · {config.daily==='team'?'共享日志':'个人日志'}<ChevronRight size={14}/></button>}
   </div>
   {repository&&<RepoSummary repo={repository}/>}
  </div>
  <div className="pa-row pa-nav">
   <div role="group" aria-label="助手功能">
    <button aria-pressed={mode==='report'} onClick={()=>tab('report')}><Compass size={15}/>洞察</button>
    <button aria-pressed={mode==='chat'} onClick={()=>{tab('chat');requestAnimationFrame(()=>focus.current?.focus())}}><MessageSquare size={15}/>对话</button>
    <button aria-pressed={mode==='tools'} onClick={()=>tab('tools')}><Wrench size={15}/>技能</button>
   </div>
   {!idea.archived&&(mode==='chat'&&turns.length?<button className="il-link" disabled={locked} onClick={()=>{
    if(confirm('清空你在这个项目的全部对话？已保存的日志和任务会保留。'))void run('清空对话',()=>command({action:'clear',revision:data.revision,confirmAuto:true}))
   }}><Trash2 size={14}/>清空对话</button>:<button className="il-link" disabled={locked} onClick={()=>analyze('overview')}><RefreshCw size={14}/>重新分析</button>)}
  </div>
  {mode==='chat'?thread:<>{notice}
   {receipt&&<button type="button" className="sp-tab-status" data-mood={working?'thinking':failed?'failed':'ready'}
     onClick={()=>tab('chat')}><Orbit size={15}/>{working?'正在后台回答':failed?'提问未完成':'有新回答，查看对话'}<ChevronRight size={14}/></button>}
   {composer}</>}
  {mode==='report'&&<>
   {brief&&<section className="pa-report">
    <div className="pa-row"><h3>{skills[brief.skill]}</h3><small>{brief.engine} · {timestamp(brief.at)}</small></div>
    <Insights report={brief} tools={tools}/>
    {!idea.archived&&<div className="pa-links"><button onClick={()=>compose('note')}>追加到创意页</button><button onClick={()=>compose('journal')}>整理为日志</button></div>}
   </section>}
   {day&&<button className="pa-day" onClick={()=>visit('journal')}><BookOpenCheck size={17}/>{day.day} · {day.team?'共享':'个人'}日志{!day.entry?'已删除，停止补写':day.locked?'已编辑，停止补写':'已生成'}<ChevronRight size={15}/></button>}
   {data.previous&&<details className="pa-before"><summary>上次分析 · {data.previous.engine} · {timestamp(data.previous.at)}</summary><Insights report={data.previous} tools={tools}/></details>}
  </>}
  {mode==='tools'&&<div className="pa-catalog">
   <h3>读取与分析</h3><p>选择技能会按上方设置分析本项目。仓库分析会尝试读取最新同步提交的目录与变更统计。</p>
   <div>{(Object.keys(skills) as Skill[]).map(k=><button key={k} disabled={locked} onClick={()=>analyze(k)}>
    <strong>{skills[k]} <ArrowUpRight size={14}/></strong><small>{commands[k]}</small></button>)}</div>
   <h3>管理项目</h3><p>根据当前分析预填内容，确认后才会写入。不会更改仓库代码或审批任务。</p>
   <div>{(Object.keys(writes) as Operation[]).map(k=><button key={k} disabled={locked} onClick={()=>compose(k)}><strong><Plus size={15}/>{writes[k]}</strong></button>)}
    {idea.access==='owner'&&repository&&<button disabled={locked} onClick={()=>void run('同步仓库',async()=>{await api('/api/github/sync',{id:idea.id});changed();await command({action:'analyze',skill:'progress',revision:data.revision,useModel:false})})}>
     <strong><RefreshCw size={14}/>同步仓库</strong></button>}</div>
  </div>}
  {dialogs}
 </section></>
}
