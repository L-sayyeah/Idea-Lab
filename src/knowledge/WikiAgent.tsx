'use client'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowRight,Check,ChevronDown,Download,Folder,LoaderCircle,Pause,Play,RefreshCw,Sparkles} from 'lucide-react'
import {api,downloadVault} from '../client'
import {decide,execute,hint} from '../global/actions'
import {activeChoices,remember,selectedModel,type SpiritSession,type Controls} from '../global/session'
import type {Preferences} from '../models'
import {useScenes} from '../scenes/SceneWorkspace'
import {providers,localProvider} from '../models'
import {Modal,request,message,Failure,type Navigate} from './common'
import {titleOf,type Note} from './types'
import type {Trigger,WikiStatus,WikiReply} from './wikiTypes'
import {WikiCommands,SpiritCommands,StandaloneCommands,beijing,planLabel,type Turn} from './WikiCommands'
import type {RunResult} from './atlasTypes'
import {Health,Runs,TopicView} from './WikiViews'
import './knowledge.css'
import './wiki.css'

const tabs=['指令','整理','主题','检查','记录'] as const
const skillJobs:Record<string,string>={
 'idea-lab-wiki':'按你的整理偏好提炼知识卡，为每条关系提供两段原文。',
 'llm-wiki':'参考已有主题，交叉比较笔记，标出分歧和可能重复的内容。',
 'obsidian-markdown':'组织属性和双链，供站内工具导出 Markdown。',
 'obsidian-bases':'统一分类和标签，供知识索引表使用。',
 'json-canvas':'确定关系方向和连线名称，供画板使用。'
}
type Tab=typeof tabs[number]
type Mode='auto'|'batch'|'one'
type Props={file:Note|null;initialOne:boolean;initialTopic:string;open:Navigate;close:()=>void;changed:()=>void;models:()=>void;
 spirit?:SpiritSession;modelRevision:number;visit:(page:'cards'|'graph')=>void}
const normalized=(s:string)=>s.trim().replace(/\/+$/,'')
export default function WikiAgent({file,initialTopic,initialOne,open,close,changed,models,spirit,modelRevision,visit}:Props){
 const commands=!!spirit
 const scenes=useScenes()
 const [expanded,expand]=useState(false)
 const [tab,choose]=useState<Tab>(commands?'指令':initialTopic?'主题':'整理')
 const [localReply,showReply]=useState<Turn>()
 const turn=spirit?spirit.thread.turns.at(-1):localReply
 const [modelsOnly,getModels]=useState<Preferences>()
 const attached=useRef(true)
 useLayoutEffect(()=>{attached.current=true;return ()=>{attached.current=false}},[])
 function reply(t:Turn){
  if(spirit)remember(spirit,{...t,op:'wiki'})
  else showReply(t)
 }
 const [trigger,triggerOn]=useState<Trigger>('daily'),[time,setTime]=useState('21:00')
 const [newOnly,onlyNew]=useState(true),[start,immediate]=useState(false)
 const [state,set]=useState<WikiStatus|null>(null),[mode,select]=useState<Mode>(initialOne?'one':'auto')
 const stopping=useRef(false)
 const [reading,progress]=useState('')
 useEffect(()=>()=>{stopping.current=true},[])
 const [error,fail]=useState(''),[info,notify]=useState(''),[processing,wait]=useState('')
 const [executing,say]=useState('')
 const busy=processing||executing
 const loadingStatus=useRef<Promise<WikiStatus>|null>(null)
 function initialStatus(){
  if(!loadingStatus.current)loadingStatus.current=request<WikiStatus>('wiki-status',{}).finally(()=>{loadingStatus.current=null})
  return loadingStatus.current
 }
 const [folder,changeFolder]=useState(''),[cap,setCap]=useState(3),[focus,edit]=useState('')
 const [consent,agree]=useState(false),[shown,preview]=useState<string|null>(null),[tick,retry]=useState(0)
 const ready=useRef(false),order=useRef(0)
 const prefix=normalized(folder)
 const inRange=!prefix||file?.path.toLowerCase().startsWith(prefix.toLowerCase()+'/')
 const one=file?.kind==='md'&&file.canOrganize!==false&&!!inRange
 const reread=mode==='one'&&!!file?.wiki?.card?.digest
 const auto=state?.config.auto??false
 const revision=state?.runs.map(r=>r.id+r.undone).join(',')||''
 const prefs=state?.preferences,provider=prefs?.active
 const model=prefs?.items.find(p=>p.provider===provider)
 const configured=!!model&&!!provider&&!prefs?.legacy
 const controls:Controls|undefined=spirit&&{...spirit,models,preferences:prefs||modelsOnly}
 useEffect(()=>{
  if(!commands||prefs||!error)return
  let live=true
  api<Preferences>('/api/models').then(data=>{if(live)getModels(data)}).catch(()=>{})
  return ()=>{live=false}
 },[commands,!!prefs,error,modelRevision])
 const synced=!!state&&shown===prefix
 const pending=!!busy||!!state?.busy
 const canRun=configured&&synced&&consent&&!busy&&!!prefs&&prefs.limit>0&&
  (mode==='auto'?(trigger!=='daily'||!!time):!pending&&prefs.used<prefs.limit&&(mode==='one'?one:!!state?.pending))
 const modified=state&&(state.config.folder!==prefix||state.config.cap!==cap||state.config.focus!==focus.trim()||
  state.config.trigger!==trigger||state.config.newOnly!==newOnly||trigger==='daily'&&state.config.time!==time)
 const count=state&&(mode==='auto'&&newOnly?state.unread:state.pending)
 const folderOfFile=file?.path.includes('/')?file.path.slice(0,file.path.lastIndexOf('/')):''
 const reset=()=>{agree(false);notify('');fail('')}
 function restore(data:WikiStatus,outside=false){
  const c=data.config
  changeFolder(outside?folderOfFile:c.folder);setCap(c.cap);edit(c.focus)
  triggerOn(data.granted?c.trigger:'daily');setTime(c.time);onlyNew(data.granted?c.newOnly:true)
  immediate(false)
 }
 function install(data:WikiStatus){
  set(data)
  if(!ready.current){
   const c=data.config
   const outside=initialOne&&file&&c.folder&&!file.path.toLowerCase().startsWith(c.folder.toLowerCase()+'/')
   restore(data,!!outside)
   if(outside&&!folderOfFile)retry(n=>n+1)
   if(!initialOne)select('auto')
   ready.current=true
  }
 }
 useEffect(()=>{
  let active=true,timer:ReturnType<typeof setTimeout>
  const ticket=++order.current
  const read=async()=>{
   if(processing||!active||order.current!==ticket)return
   try{
    const data=await (ready.current?request<WikiStatus>('wiki-status',{folder:prefix,newOnly:mode==='auto'&&newOnly}):initialStatus())
    if(!active||order.current!==ticket)return
    if(state&&(data.config.stamp!==state.config.stamp||state.preferences.revision!==data.preferences.revision))agree(false)
    preview(ready.current?prefix:data.config.folder);install(data)
    const next=data.waitingUntil||data.config.nextAt
    if(data.busy||data.queued)timer=setTimeout(read,2400)
    else if(next)timer=setTimeout(read,Math.max(4000,Date.parse(next)-Date.now()+1200))
   }catch(e){if(active&&order.current===ticket)fail(message(e))}
  }
  if(!processing)timer=setTimeout(read,ready.current?220:0)
  return ()=>{active=false;clearTimeout(timer)}
 },[prefix,tick,processing,newOnly,mode,modelRevision])
 useEffect(()=>{if(!one&&mode==='one')select('batch')},[one,mode])
 async function operate(label:string,action:()=>Promise<void>){
  if(busy)return
  ++order.current;wait(label);reset()
  try{await action();changed()}
  catch(e){fail(message(e))}
  finally{wait('');retry(n=>n+1)}
 }
 function toCommands(){
  reset();choose('指令')
  if(state){restore(state);select('auto')}
 }
 function setup(){
  reset();choose('整理');select('auto')
  if(state)restore(state)
 }
 async function ask(text:string,forceModel=false){
  if(busy)return
  if(!controls)return askWiki(text)
  const live=()=>attached.current
  const service={session:{...controls},scenes,live,progress:say}
  say('正在处理…')
  let refreshModel=false
  try{
   if(controls.revision&&!controls.preferences){
    service.session.preferences=await api<Preferences>('/api/models')
    if(!live())return
   }
   const {p,plan,model,enabled}=await decide(text,service,forceModel)
   refreshModel=model
   if(!live())return
   if(!plan){
    const offer=selectedModel(controls.preferences)?'可以开启模型理解后再试。':'可以配置模型来理解更复杂的问题。'
    remember(controls,{text,op:'reply',reply:'我还不确定你想做什么。'+hint(p.page)+' '+offer,retry:true},activeChoices(controls))
    return
   }
   if(plan.op==='clearChat'){
    controls.update({turns:[]});controls.write('');controls.allow('');return
   }
   if(plan.op==='wiki'||plan.op==='wikiOne'||plan.op==='tool'&&['progress','wikiSettings'].includes(plan.name)){
    if(!state&&error)throw new Error(error)
    const status=state||await initialStatus()
    if(!live())return
    if(!state){install(status);preview(status.config.folder)}
    if(plan.op==='wiki'||plan.op==='tool'&&plan.name==='progress'){
     const command=plan.op==='wiki'?plan.command:'查看进度'
     if(command.length>200)throw new Error('整理指令请控制在 200 字以内。')
     await askWiki(command,text,status)
     return
    }
    if(plan.op==='wikiOne'&&!one)throw new Error('请先打开授权目录内的一篇可整理的 Markdown 笔记。')
    setup()
    if(plan.op==='wikiOne')select('one')
    remember(controls,{op:plan.op,text,reply:plan.op==='wikiOne'?'已选中当前笔记，请确认精读范围。':'已打开知识库整理设置。'})
    return
   }
   const result=await execute(plan,service,p,model)
   if(!live())return
   const query=plan.op==='find'?plan.query:plan.op==='tool'&&plan.name==='clearSearch'?'':undefined
   remember(controls,{op:plan.op,text,reply:result.reply,model,share:enabled?controls.revision:undefined,query},result.choices,result.back)
   if(result.close)close()
  }catch(e){
   if(live())remember(controls,{op:'reply',text,reply:message(e)},activeChoices(controls))
  }finally{
   if(live()){
    say('')
    if(refreshModel){
     if(state)retry(n=>n+1)
     else api<Preferences>('/api/models').then(getModels).catch(()=>{})
    }
   }
  }
 }
 async function askWiki(command:string,text=command,status=state){
  if(!status||busy)return
  if(!spirit)reply({text,reply:'正在检查你的知识库…'})
  await operate('正在处理指令',async()=>{
   try{
    const result=await request<WikiReply>('wiki-command',{text:command,stamp:status.config.stamp})
    const data=result.state
    install(data);restore(data);preview(data.config.folder)
    reply({text,reply:result.message})
    if(result.setup){
     const intent=result.setup
     const kind=intent.action==='daily'||intent.action==='save'?intent.action:'manual'
     select('auto');choose('整理');triggerOn(kind);immediate(intent.action==='run')
     onlyNew(intent.newOnly??(kind==='daily'))
     setTime(intent.time??data.config.time)
     changeFolder(intent.folder??data.config.folder)
     notify(result.message)
    }
   }catch(e){reply({text,reply:message(e)})}
  })
 }
 async function run(){
  if(!state||!canRun)return
  const opts={stamp:state.config.stamp,folder:prefix,focus:focus.trim(),revision:state.preferences.revision,consent,fullText:true}
  if(mode==='auto'){
   await operate('正在启用',async()=>{
    const data=await request<WikiStatus>('wiki-config',{...opts,enabled:true,cap,trigger,time:time||'21:00',newOnly,start})
    install(data);restore(data)
    const result=start?(data.job?'已排入后台，会继续处理本次待整理的文件。':'没有符合条件的待整理文件，未调用模型。'):
     trigger==='daily'?'已设为每天北京时间 '+time+' 检查。空队列不调用模型。':
     trigger==='save'?'已开启保存后整理，关掉页面也会继续。':'已授权，之后可以直接告诉我整理知识库。'
    if(commands||start){choose('指令');reply({text:turn?.text||'保存整理设置',reply:result})}
    else notify(result)
   })
  }else await operate('Agent 正在整理',async()=>{
   stopping.current=false
   let target=mode==='one'&&file?{id:file.id,version:file.version}:undefined
   let available=state.preferences.limit-state.preferences.used
   progress('正在阅读正文…')
   try{
    while(!stopping.current&&available>0){
     const result=await request<RunResult>('wiki-run',{...opts,...target,again:reread})
     available--
     const step=result.progress
     if(!step){
      notify(result.notes?'已精读 '+result.notes+' 篇，生成 '+result.units+' 张知识卡、'+result.edges+' 条 AI 关联。原稿保持不变。':'当前范围没有需要更新的笔记。')
      return
     }
     target={id:step.id,version:step.version}
     const msg=step.path+' · 已读 '+step.done+' / '+step.total+' 段'
     if(stopping.current||available<=0){notify(msg+'，已保存进度。'+(!available?'今日额度已用完，明天可续读。':'下次可继续。'));return}
     progress(msg+'，正在读取下一段…')
     changed()
    }
   }finally{progress('')}
  })
 }
 const pause=()=>operate('正在暂停',async()=>{
  const data=await request<WikiStatus>('wiki-config',{stamp:state?.config.stamp,enabled:false})
  install(data);restore(data);select('auto');notify('后台整理已停止，已撤销授权。现有结果会保留。')
 })
 const undo=(id:string)=>{
  if(!window.confirm('撤销这一批 AI 整理并暂停自动整理？不会修改原始笔记。'))return
  void operate('正在撤销',async()=>{install(await request<WikiStatus>('wiki-undo',{id}));select('auto');notify('已撤销这批整理。')})
 }
 const download=()=>operate('正在导出',()=>downloadVault(undefined,true))
 if(controls&&tab==='指令'&&!expanded)return <SpiritCommands state={state} busy={busy} ask={ask} turn={turn} spirit={controls}
  close={close} setup={setup} error={error} retry={()=>{reset();retry(n=>n+1)}} expand={()=>expand(true)}
  daily={()=>{setup();triggerOn('daily');if(!state?.config.auto||state.config.trigger!=='daily')onlyNew(true)}}/>
 function dismiss(){
  if(!spirit)return close()
  toCommands();expand(false);retry(n=>n+1)
 }
 return <Modal title={commands?'全局 Agent':'知识 Agent'} close={dismiss} wide locked={!!busy}>
  <div className="kw-panel">
   <div className="kb-row kw-tabs">
    <nav aria-label="知识 Agent 功能">{tabs.map(name=><button className="kb-pill" key={name} aria-pressed={tab===name}
     disabled={!!busy} onClick={()=>{if(name==='指令')toCommands();else{choose(name);notify('')}}}>{name}</button>)}</nav>
    <button className="il-icon" title="刷新整理状态" aria-label="刷新整理状态" disabled={!!busy} onClick={()=>{reset();retry(n=>n+1)}}><RefreshCw size={15}/></button>
   </div>
   <Failure text={error}/>
   {error.includes('插件已关闭')&&<button className="il-btn" disabled={!!busy} onClick={()=>void operate('正在开启',async()=>{
    await request('settings',{plugin:'agent',enabled:true})
   })}>开启知识 Agent 插件</button>}
   {info&&<div className="kw-ok" role="status"><Check size={16}/>{info}</div>}
   {reading&&<div className="kw-notice kb-row" role="status"><span>{reading}</span>
    <button className="il-link" onClick={()=>{stopping.current=true;progress('本次请求返回后暂停，不再发送下一段。')}}>停止续读</button>
   </div>}
   {state?.notice&&!info&&<p className="kw-notice" role="status">{state.notice}</p>}
   {!state&&!error&&<p className="kb-loading"><LoaderCircle size={17} className="il-spin"/>正在读取你的知识库…</p>}
   {!state&&error&&controls&&tab==='指令'&&<StandaloneCommands spirit={controls} ask={ask} busy={busy}/>}
   {state&&tab==='指令'&&<WikiCommands state={state} busy={busy} turn={turn} ask={ask} setup={setup} visit={visit} spirit={controls}/>}
   {state&&tab==='整理'&&<>
    <section className="kw-progress">
     <div className="kb-row"><strong><Sparkles size={17}/>{state.busy?'正在分析笔记':state.granted?planLabel(state.config):'让笔记自动建立联系'}</strong>
      {state.granted&&<button className="il-link" disabled={!!busy} onClick={()=>void pause()}><Pause size={14}/>{auto?'暂停自动整理':'撤销后台授权'}</button>}</div>
     <p>{state.granted?'授权范围「'+(state.config.folder||'全部个人笔记')+'」 · 今日后台调用 '+state.used+' / '+state.config.cap+' 次':'分段读完正文，按独立要点制卡，引用双方原文解释关系。'}</p>
     {(state.waitingUntil||state.config.nextAt)&&<p>下次检查 · 北京时间 {beijing((state.waitingUntil||state.config.nextAt)!)}</p>}
     <div className="kw-overview">
      <span title="当前目录内可处理的 Markdown">已整理 <b>{synced?state.compiled+' / '+state.total:'…'}</b> 篇</span>
      <button title="查看整个知识库的主题" onClick={()=>choose('主题')}><b>{state.topics}</b> 个主题 <ArrowRight size={12}/></button>
      <span title="整个知识库的 AI 关联"><b>{state.edges}</b> 条 AI 关联</span>
     </div>
     <div className="kw-meter"><i style={{width:(synced&&state.total?100*state.compiled/state.total:0)+'%'}}/></div>
     {state.legacy>0&&<p>{state.legacy} 篇旧版卡片仅覆盖开头。全文精读完成后再替换。</p>}
     {state.progress.map(f=><p key={f.id}>{f.path} · 已读 {f.done} / {f.total} 段，按原范围与偏好续读</p>)}
    </section>
    <fieldset className="kw-options" disabled={!!busy}>
     <div className="kw-modes" role="group" aria-label="整理方式">
      {([['auto',auto?'自动设置':'自动整理'],['batch','整理一批'],['one','只整理本篇']] as const).map(([key,text])=>
       <button key={key} aria-pressed={mode===key} disabled={key==='one'&&!one} onClick={()=>{select(key);reset()}}>{text}</button>)}
     </div>
     {mode==='auto'&&<div className="kw-plan">
      <div className="kw-triggers" role="group" aria-label="后台触发方式">
       {([['manual','仅听指令'],['save','保存后'],['daily','每天定时']] as const).map(([key,label])=>
        <button key={key} aria-pressed={trigger===key} onClick={()=>{
         triggerOn(key);onlyNew(key==='daily');immediate(false);reset()
        }}>{label}</button>)}
      </div>
      <div className="kw-fields">
       {trigger==='daily'&&<label>每天检查时间 · 北京时间
        <div className="kw-input"><input type="time" value={time} aria-label="每天检查时间" onChange={e=>{setTime(e.target.value);reset()}}/></div></label>}
       <label>处理对象
        <select value={newOnly?'new':'all'} onChange={e=>{onlyNew(e.target.value==='new');reset()}}>
         <option value="new">仅从未精读完成的新文件</option>
         <option value="all">所有待整理文件，含修改后的笔记</option>
        </select></label>
      </div>
      <small>{trigger==='daily'?'到点检查，服务离线时恢复后补查。':trigger==='save'?'开启后先检查存量，保存或导入后再自动检查。':'在创意库、个人日志或知识库点精灵，告诉它何时整理。'}{newOnly?'包括尚未读完的长文，已读旧文件编辑后跳过。':''}空队列不调用模型。</small>
     </div>}
     <div className="kw-fields">
      <label>资料范围
       <div className="kw-input"><Folder size={15}/><input placeholder="全部个人笔记，或输入文件夹路径" value={folder} maxLength={360}
        onChange={e=>{changeFolder(e.target.value);reset()}}/>
        {prefix?<button type="button" onClick={()=>{changeFolder('');reset()}}>全部</button>:folderOfFile?<button type="button" onClick={()=>{changeFolder(folderOfFile);reset()}}>当前目录</button>:null}
       </div></label>
      {mode==='auto'&&<label>每日后台上限<select value={cap} onChange={e=>{setCap(Number(e.target.value));reset()}}>
       {Array.from({length:10},(_,i)=><option value={i+1} key={i}>{i+1} 次</option>)}
      </select></label>}
     </div>
     <label className="kw-focus">整理偏好 <small>可选</small>
      <div className="kw-input"><input aria-label="整理偏好" placeholder="例如，按研究问题归类，重点找出方法间的分歧" maxLength={260} value={focus} onChange={e=>{edit(e.target.value);reset()}}/></div>
     </label>
     {mode==='one'&&file?<p className="kb-hint">「{titleOf(file.path)}」共 {file.parts||1} 段，最多调用 {file.parts||1} 次。{reread?'将替换已有精读结果，撤销新批次无法找回旧卡片。':'其他笔记仅作对照。'}</p>:
      synced&&<details className="kw-queue"><summary><ChevronDown size={14}/>{count?'待整理 '+count+' 篇 · 查看下一批':'当前范围暂无待整理笔记'}</summary>
       {state.upcoming.map(item=><p key={item.id}>{item.path} · {item.parts} 段</p>)}
      </details>}
     {!configured?<div className="kw-model-needed"><p>需要先为当前账号配置 AI 模型。选择本机模型时可以在自己的设备上处理资料。</p>
      <button className="il-btn" onClick={models}>配置 AI 模型<ArrowRight size={15}/></button></div>:
      <>
       <div className="kw-model"><strong>{localProvider(provider)?'本机模型':'外部模型'} · {providers[provider].title} / {model.model}</strong>
        <span>{new URL(model.base).host} · 今日已用 {prefs!.used}/{prefs!.limit} 次</span>
       </div>
       <label className="kb-check kw-consent"><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)}/>
        <span>同意{mode==='auto'?'全局 Agent 按指令或计划在后台精读':'本次精读'}「{prefix||'全部个人笔记'}」内{mode==='one'?'本篇':mode==='auto'&&newOnly?'新文件':'笔记'}的完整正文。发送整理偏好、文件名、前文提要和主题，每次最多 12 篇同目录范围内的对照摘录。跳过 YAML、围栏代码和图片。敏感资料请移出范围。</span>
       </label>
       <div className="kb-row kw-execute">
        <small>{mode==='auto'?'后台任务退出后继续，额度恢复后自动续读。'+(state.job?'更新设置会停止原任务。':''):mode==='batch'?'每批最多 4 篇短文或 1 篇长文。':''}长文每段调用一次。</small>
        <button className="il-btn il-primary" disabled={!canRun||mode==='auto'&&state.granted&&!modified&&!start} onClick={()=>void run()}>
         {pending?<LoaderCircle size={15} className="il-spin"/>:<Play size={14}/>}
         {busy||(mode==='auto'?start?'授权并开始整理':state.granted?'更新整理设置':trigger==='manual'?'授权全局 Agent':'开启自动整理':state.busy?'整理中':reread?'确认重新精读':mode==='one'?'开始整理本篇':'开始整理一批')}
        </button>
       </div>
      </>}
    </fieldset>
    <details className="kw-skills"><summary>本次可用 Skills · {state.skills.length}</summary>
     <dl>{state.skills.map(name=><div key={name}><dt>{name}</dt><dd>{skillJobs[name]}</dd></div>)}</dl>
     <p>仅处理所选目录中的 Markdown 正文。跳过生成的 Wiki、代码块、图片和不足 4 个可引用字符的笔记。模型可能出错，请核对原文。</p>
    </details>
   </>}
   {state&&tab==='主题'&&<TopicView initial={initialTopic} open={open} revision={revision}/>}
   {state&&tab==='检查'&&<Health open={open} revision={revision}/>}
   {state&&tab==='记录'&&<Runs runs={state.runs} locked={pending} undo={undo}/>}
   {state&&tab!=='指令'&&state.stored>0&&<div className="kb-row kw-download">
    <small>ZIP 包含整个个人库和独立的 AI Wiki 目录。</small>
    <button className="il-link" disabled={!!busy} onClick={()=>void download()}><Download size={16}/>导出原稿和 Wiki</button>
   </div>}
  </div>
 </Modal>
}
