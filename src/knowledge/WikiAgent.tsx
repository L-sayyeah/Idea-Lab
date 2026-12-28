'use client'
import {useEffect,useRef,useState} from 'react'
import {ArrowRight,Check,ChevronDown,Download,Folder,LoaderCircle,Pause,Play,RefreshCw,Sparkles} from 'lucide-react'
import {downloadVault} from '../client'
import {providers,localProvider} from '../models'
import {Modal,request,message,Failure,type Navigate} from './common'
import {titleOf,type Note} from './types'
import type {WikiStatus} from './wikiTypes'
import type {RunResult} from './atlasTypes'
import {Health,Runs,TopicView} from './WikiViews'
import './wiki.css'

const tabs=['整理','主题','检查','记录'] as const
const skillJobs:Record<string,string>={
 'idea-lab-wiki':'按你的整理偏好提炼知识卡，为每条关系提供两段原文。',
 'llm-wiki':'参考已有主题，交叉比较笔记，标出分歧和可能重复的内容。',
 'obsidian-markdown':'组织属性和双链，供站内工具导出 Markdown。',
 'obsidian-bases':'统一分类和标签，供知识索引表使用。',
 'json-canvas':'确定关系方向和连线名称，供画板使用。'
}
type Tab=typeof tabs[number]
type Mode='auto'|'batch'|'one'
type Props={file:Note|null;initialOne:boolean;initialTopic:string;open:Navigate;close:()=>void;changed:()=>void;models:()=>void}
const normalized=(s:string)=>s.trim().replace(/\/+$/,'')
export default function WikiAgent({file,initialTopic,initialOne,open,close,changed,models}:Props){
 const [tab,choose]=useState<Tab>(initialTopic?'主题':'整理')
 const [state,set]=useState<WikiStatus|null>(null),[mode,select]=useState<Mode>(initialOne?'one':'auto')
 const stopping=useRef(false)
 const [reading,progress]=useState('')
 useEffect(()=>()=>{stopping.current=true},[])
 const [error,fail]=useState(''),[info,notify]=useState(''),[busy,wait]=useState('')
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
 const synced=!!state&&shown===prefix
 const pending=!!busy||!!state?.busy
 const canRun=configured&&synced&&consent&&!pending&&!!prefs&&prefs.used<prefs.limit&&
  (mode==='auto'||(mode==='one'?one:!!state?.pending))
 const modified=state&&(state.config.folder!==prefix||state.config.cap!==cap||state.config.focus!==focus.trim())
 const folderOfFile=file?.path.includes('/')?file.path.slice(0,file.path.lastIndexOf('/')):''
 const reset=()=>{agree(false);notify('');fail('')}
 function install(data:WikiStatus){
  set(data)
  if(!ready.current){
   const c=data.config
   const outside=initialOne&&file&&c.folder&&!file.path.toLowerCase().startsWith(c.folder.toLowerCase()+'/')
   changeFolder(outside?folderOfFile:c.folder);setCap(c.cap);edit(c.focus)
   if(outside&&!folderOfFile)retry(n=>n+1)
   if(c.auto&&!initialOne)select('batch')
   ready.current=true
  }
 }
 useEffect(()=>{
  let active=true,timer:ReturnType<typeof setTimeout>
  const ticket=++order.current
  const read=async()=>{
   if(busy||!active||order.current!==ticket)return
   try{
    const data=await request<WikiStatus>('wiki-status',ready.current?{folder:prefix}:{})
    if(!active||order.current!==ticket)return
    if(state&&(data.config.stamp!==state.config.stamp||state.preferences.revision!==data.preferences.revision))agree(false)
    preview(ready.current?prefix:data.config.folder);install(data)
    if(data.busy||(data.config.auto&&data.pending&&!data.notice))timer=setTimeout(read,data.busy?2800:5500)
   }catch(e){if(active&&order.current===ticket)fail(message(e))}
  }
  if(!busy)timer=setTimeout(read,ready.current?220:0)
  return ()=>{active=false;clearTimeout(timer)}
 },[prefix,tick,busy])
 useEffect(()=>{if(!one&&mode==='one')select('batch')},[one,mode])
 async function operate(label:string,action:()=>Promise<void>){
  if(busy)return
  ++order.current;wait(label);reset()
  try{await action();changed()}
  catch(e){fail(message(e))}
  finally{wait('');retry(n=>n+1)}
 }
 async function run(){
  if(!state||!canRun)return
  const opts={stamp:state.config.stamp,folder:prefix,focus:focus.trim(),revision:state.preferences.revision,consent,fullText:true}
  if(mode==='auto'){
   await operate('正在启用',async()=>{
    const data=await request<WikiStatus>('wiki-config',{...opts,enabled:true,cap})
    install(data);select('batch')
    notify('已开启自动整理。可以关闭窗口，稍后在主题和记录中查看结果。')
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
  install(data);select('auto');notify('自动整理已暂停，现有结果会保留。')
 })
 const undo=(id:string)=>{
  if(!window.confirm('撤销这一批 AI 整理并暂停自动整理？不会修改原始笔记。'))return
  void operate('正在撤销',async()=>{install(await request<WikiStatus>('wiki-undo',{id}));select('auto');notify('已撤销这批整理。')})
 }
 const download=()=>operate('正在导出',()=>downloadVault(undefined,true))
 return <Modal title="知识 Agent" close={close} wide locked={!!busy}>
  <div className="kw-panel">
   <div className="kb-row kw-tabs">
    <nav aria-label="知识 Agent 功能">{tabs.map(name=><button className="kb-pill" key={name} aria-pressed={tab===name}
     disabled={!!busy} onClick={()=>{choose(name);notify('')}}>{name}</button>)}</nav>
    <button className="il-icon" title="刷新整理状态" aria-label="刷新整理状态" disabled={!!busy} onClick={()=>{reset();retry(n=>n+1)}}><RefreshCw size={15}/></button>
   </div>
   <Failure text={error}/>
   {info&&<div className="kw-ok" role="status"><Check size={16}/>{info}</div>}
   {reading&&<div className="kw-notice kb-row" role="status"><span>{reading}</span>
    <button className="il-link" onClick={()=>{stopping.current=true;progress('本次请求返回后暂停，不再发送下一段。')}}>停止续读</button>
   </div>}
   {state?.notice&&!info&&<p className="kw-notice" role="status">{state.notice}</p>}
   {!state&&!error&&<p className="kb-loading"><LoaderCircle size={17} className="il-spin"/>正在读取你的知识库…</p>}
   {state&&tab==='整理'&&<>
    <section className="kw-progress">
     <div className="kb-row"><strong><Sparkles size={17}/>{state.busy?'正在分析笔记':auto?'自动整理已开启':'让笔记自动建立联系'}</strong>
      {auto&&<button className="il-link" disabled={!!busy} onClick={()=>void pause()}><Pause size={14}/>暂停自动整理</button>}</div>
     <p>{auto?'持续处理「'+(state.config.folder||'全部个人笔记')+'」 · 今日自动调用 '+state.used+' / '+state.config.cap+' 次':'分段读完正文，按独立要点制卡，引用双方原文解释关系。'}</p>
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
     <div className="kw-fields">
      <label>资料范围
       <div className="kw-input"><Folder size={15}/><input placeholder="全部个人笔记，或输入文件夹路径" value={folder} maxLength={360}
        onChange={e=>{changeFolder(e.target.value);reset()}}/>
        {prefix?<button type="button" onClick={()=>{changeFolder('');reset()}}>全部</button>:folderOfFile?<button type="button" onClick={()=>{changeFolder(folderOfFile);reset()}}>当前目录</button>:null}
       </div></label>
      {mode==='auto'&&<label>每日自动上限<select value={cap} onChange={e=>{setCap(Number(e.target.value));reset()}}>
       {Array.from({length:10},(_,i)=><option value={i+1} key={i}>{i+1} 次</option>)}
      </select></label>}
     </div>
     <label className="kw-focus">整理偏好 <small>可选</small>
      <div className="kw-input"><input aria-label="整理偏好" placeholder="例如，按研究问题归类，重点找出方法间的分歧" maxLength={260} value={focus} onChange={e=>{edit(e.target.value);reset()}}/></div>
     </label>
     {mode==='one'&&file?<p className="kb-hint">「{titleOf(file.path)}」共 {file.parts||1} 段，最多调用 {file.parts||1} 次。{reread?'将替换已有精读结果，撤销新批次无法找回旧卡片。':'其他笔记仅作对照。'}</p>:
      synced&&<details className="kw-queue"><summary><ChevronDown size={14}/>{state.pending?'待整理 '+state.pending+' 篇 · 查看下一批':'当前范围暂无待整理笔记'}</summary>
       {state.upcoming.map(item=><p key={item.id}>{item.path} · {item.parts} 段</p>)}
      </details>}
     {!configured?<div className="kw-model-needed"><p>需要先为当前账号配置 AI 模型。选择本机模型时可以在自己的设备上处理资料。</p>
      <button className="il-btn" onClick={()=>{close();models()}}>配置 AI 模型<ArrowRight size={15}/></button></div>:
      <>
       <div className="kw-model"><strong>{localProvider(provider)?'本机模型':'外部模型'} · {providers[provider].title} / {model.model}</strong>
        <span>{new URL(model.base).host} · 今日已用 {prefs!.used}/{prefs!.limit} 次</span>
       </div>
       <label className="kb-check kw-consent"><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)}/>
        <span>同意{mode==='auto'?'持续精读':'本次精读'}「{prefix||'全部个人笔记'}」内{mode==='one'?'本篇':'笔记'}的完整正文。发送整理偏好、文件名、前文提要和主题，每次最多 12 篇同目录范围内的对照摘录。跳过 YAML、围栏代码和图片。敏感资料请移出范围。</span>
       </label>
       <div className="kb-row kw-execute">
        <small>{mode==='auto'?'退出后仍运行，直至暂停或更换模型。':mode==='batch'?'每批最多 4 篇短文或 1 篇长文。':''}长文每段调用一次，额度不足时保存进度。</small>
        <button className="il-btn il-primary" disabled={!canRun||mode==='auto'&&auto&&!modified} onClick={()=>void run()}>
         {pending?<LoaderCircle size={15} className="il-spin"/>:<Play size={14}/>}
         {busy||(state.busy?'整理中':mode==='auto'?auto?'更新自动设置':'开启自动整理':reread?'确认重新精读':mode==='one'?'开始整理本篇':'开始整理一批')}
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
   {state&&state.stored>0&&<div className="kb-row kw-download">
    <small>ZIP 包含整个个人库和独立的 AI Wiki 目录。</small>
    <button className="il-link" disabled={!!busy} onClick={()=>void download()}><Download size={16}/>导出原稿和 Wiki</button>
   </div>}
  </div>
 </Modal>
}
