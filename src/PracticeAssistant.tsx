'use client'

import {useEffect,useState} from 'react'
import {ArrowUpRight,Check,ChevronDown,GitBranch,LoaderCircle,Pencil,SlidersHorizontal,Sparkles} from 'lucide-react'
import {api} from './client'
import type {Idea} from './types'
import {providers,localProvider,type Preferences} from './models'
import type {Project,PracticeAgent,PracticeDraft,PracticeMode,Evidence} from './integration'
import {Sheet,useTask} from './WorkspaceEditors'
import './practice.css'

const modes={review:'自动起草',auto:'自动记录',off:'已关闭'}
const tips={
 review:'同步后合并近期变化，生成一份仅负责人可见的草稿。',
 auto:'将新变化直接记入实践，工作区成员都可见。仅按本地规则整理，已有草稿仍由你处理。',
 off:'停止整理，保留已有草稿和记录。重新开启时会检查最近的变化。'
}
const when=(s:string)=>new Date(s).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
export function EvidenceList({sources}:{sources:Evidence[]}){
 return <details className="practice-evidence">
  <summary><GitBranch size={14}/>{sources.length} 条变更来源<ChevronDown size={14}/></summary>
  <div>{sources.map((e,i)=><a key={i} href={e.url} rel="noreferrer" target="_blank">
   <small>{e.kind}</small><span>{e.title}</span><ArrowUpRight size={14}/>
  </a>)}</div>
 </details>
}

type Submit=(action:string,data?:Record<string,unknown>)=>Promise<void>
type SheetTask={close:()=>void;submit:Submit}
function Settings({project,s,close,submit,models}:SheetTask&{project:Project;s:PracticeAgent;models:()=>void}){
 const task=useTask()
 const [mode,choose]=useState<PracticeMode>(s.mode)
 const [pi,enable]=useState(false)
 const [preferences,set]=useState<Preferences>()
 useEffect(()=>{
  api<Preferences>('/api/models').then(p=>{set(p);enable(p.revision===s.modelRevision)})
   .catch(()=>task.setError('无法读取模型设置。'))
 },[])
 const profile=preferences?.items.find(p=>p.provider===preferences.active)
 const local=profile&&localProvider(profile.provider)
 const canUse=profile&&!preferences?.legacy&&(local||!project.feed.private)
 const ai=mode==='review'&&!!canUse&&pi
 function save(){
  void task.run(()=>submit('settings',{mode,confirmAuto:mode==='auto',useModel:ai,consent:ai,revision:preferences?.revision}))
 }
 return <Sheet {...task} close={close} submit={save} title="实践助手"
  footer={<button className="il-btn il-primary" disabled={!preferences}>{mode==='auto'?'开启自动记录':ai?'允许并保存':'保存设置'}</button>}>
  <p className="il-hint">{project.feed.name} · 跟随 GitHub 同步，约每 {project.feed.intervalMinutes||15} 分钟检查一次</p>
  <div className="practice-modes" role="group" aria-label="记录方式">
   {(['review','auto','off'] as const).map(key=><button key={key} type="button" aria-pressed={key===mode} onClick={()=>choose(key)}>
    {key==='off'?'关闭':modes[key]}
   </button>)}
  </div>
  <p className="practice-explain">{tips[mode]}</p>
  {mode==='auto'&&<p className="il-hint">提交、合并请求、版本标题及来源链接将随记录保存。首次记入会将「待验证」推进到「实践中」。不会自动发布。</p>}
  {mode==='review'&&<div className="practice-pi">
   <div><strong><Sparkles size={15}/>Pi 模型增强</strong>
    <button type="button" className="il-link" onClick={models}>配置模型 <ArrowUpRight size={14}/></button>
   </div>
   {canUse&&profile?<><label className="il-consent"><input type="checkbox" checked={pi} onChange={e=>enable(e.target.checked)}/>
     <span>允许将当前及后续草稿的变更类型和标题发送给 {providers[profile.provider].title} · {profile.model}</span>
    </label>
    <p className="il-hint">{profile.base}</p>
    <p className="il-hint">每批最多 16 条，包含本地大版本标题。仅生成摘要和下一步建议。{local?'':'云端可能计费。'}今日已用 {preferences?.used} / {preferences?.limit} 次。</p>
   </>:<p className="il-hint">{project.feed.private?'私有仓库仅可使用本机 Ollama 或 LM Studio。':'先在「AI 模型」里保存并启用模型，即可生成摘要和下一步建议。'}当前使用本地规则。</p>}
   {s.modelRevision&&s.modelRevision!==preferences?.revision&&preferences&&<p className="il-hint">模型配置有变化，需要重新确认。</p>}
  </div>}
 </Sheet>
}

function Edit({draft,submit,close}:SheetTask&{draft:PracticeDraft}){
 const task=useTask()
 const [values,set]=useState({method:draft.method,result:draft.result,next:draft.next})
 return <Sheet {...task} title="核对实践记录" close={close} submit={()=>void task.run(()=>submit('accept',{edit:values}))}
  footer={<button className="il-btn il-primary"><Check size={15}/>确认记录</button>}>
  <p className="il-hint">保存后工作区成员可见，变更来源会一并保留。</p>
  {(['method','result','next'] as const).map(k=><label key={k}>
   {{method:'做了什么',result:'结果如何',next:'下一步（选填）'}[k]}
   <textarea rows={k==='result'?4:2} value={values[k]} required={k!=='next'} maxLength={10000}
    onChange={e=>set({...values,[k]:e.target.value})}/>
  </label>)}
  <EvidenceList sources={draft.sources}/>
 </Sheet>
}

type Props={project:Project;changed:()=>void;saved:(item:Idea,message:string)=>void;models:()=>void}
export function PracticeAssistant({project,changed,saved,models}:Props){
 const s=project.agent
 const task=useTask()
 const [modal,set]=useState<{kind:'settings'|'edit';state:PracticeAgent}>()
 if(!s)return <p className="il-muted">正在检查仓库变化…</p>
 const d=s.draft
 const close=()=>set(undefined)
 const submit:Submit=async(action,data={})=>{
  const snapshot=modal?.state||s
  try{
   const item=await api<Idea>('/api/ideas/'+project.idea+'/agent',{
    action,repo:project.feed.id,version:snapshot.version,draft:snapshot.draft?.id,...data
   })
   close()
   task.setError('')
   saved(item,action==='accept'?'已记入实践':action==='ignore'?'已忽略这批变化':action==='retry'?'正在重新整理':'助手设置已保存')
  }finally{changed()}
 }
 const run=(action:string)=>void task.run(()=>submit(action))
 return <div className={'practice-agent'+(d?' has-draft':'')}>
  <div className="practice-top">
   <strong><Sparkles size={16}/>实践助手</strong>
   <span>{modes[s.mode]}{s.modelRevision?' · Pi':''}</span>
   <button className="il-link" disabled={task.busy} onClick={()=>{task.setError('');set({kind:'settings',state:s})}}
    aria-label="实践助手设置"><SlidersHorizontal size={14}/>设置</button>
  </div>
  {s.warning&&<p className="practice-note">{s.warning}</p>}
  {!d?<p className="practice-note">{s.mode==='off'?'已停止整理仓库变化。':
    s.mode==='auto'?'下次同步发现新变化时，将自动记入实践。':'暂无待确认的草稿。有新变化时会自动整理。'}</p>:
   <article className="practice-draft">
    <div className="practice-meta"><span>待确认</span>{when(d.at)} · {d.pending?'Pi 正在整理…':d.model?'Pi · '+d.model:'本地整理'}</div>
    <h3>{d.method}</h3>
    <p>{d.result}</p>
    {d.next&&<p><b>下一步</b>　{d.next}</p>}
    <EvidenceList sources={d.sources}/>
    {d.notice&&<p className="practice-note">{d.notice} {s.modelRevision&&!d.pending&&
      <button className="il-link" disabled={task.busy} onClick={()=>run('retry')}>重试</button>}</p>}
    <small className="practice-note">确认后，记录和来源对工作区成员可见。</small>
    <div className="practice-actions">
     <button className="il-btn il-primary" disabled={task.busy} onClick={()=>run('accept')}>
      {task.busy?<LoaderCircle className="il-spin" size={15}/>:<Check size={15}/>}确认记录
     </button>
     <button className="il-link" disabled={task.busy} onClick={()=>set({kind:'edit',state:s})}><Pencil size={14}/>编辑</button>
     <button className="il-link" disabled={task.busy} onClick={()=>{if(confirm('忽略这批变化？相同的变更不会再次起草。'))run('ignore')}}>忽略</button>
    </div>
   </article>}
  {task.error&&<p className="gh-alert" role="alert">{task.error}</p>}
  {modal?.kind==='settings'&&<Settings s={modal.state} project={project} submit={submit} close={close} models={()=>{close();models()}}/>}
  {modal?.kind==='edit'&&modal.state.draft&&<Edit draft={modal.state.draft} submit={submit} close={close}/>}
 </div>
}
