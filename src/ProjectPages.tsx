'use client'
import {useEffect,useState} from 'react'
import {Activity} from './Activity'
import {ProjectAgent,type AgentView} from './ProjectAgentPanel'
import {Orbit} from 'lucide-react'
import {Tasks} from './Tasks'
import {ListChecks,ArrowUpRight,BookOpen,NotebookPen,GitBranch,Github,PenLine,RefreshCw} from 'lucide-react'
import {api} from './client'
import {Progress} from './GitHub'
import {Automation} from './AutomationPanel'
import {projectLabel} from './automation'
import {Journal} from './Journal'
import {Markdown} from './Markdown'
import {fileURL} from './markdownTree'
import type {Idea} from './types'
import type {Project,Readme} from './integration'
import {branchTitle,codeSummary,readableTitle} from './codeVersions'
import './pages.css'

const clock=(t:string)=>new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})
const err=(e:unknown)=>e instanceof Error?e.message:'请稍后重试。'
function SyncBar({project,changed,archived}:{project:Project;changed:()=>void;archived:boolean}){
 const [busy,wait]=useState(false),[error,warn]=useState('')
 const {feed:f,at,nextAt}=project
 const active=busy||project.syncing
 async function sync(){
  wait(true);warn('')
  try{await api('/api/github/sync',{id:project.idea})}catch(e){warn(err(e))}finally{wait(false);changed()}
 }
 useEffect(()=>warn(''),[at])
 const state=archived?'自动同步已暂停':active?'同步中…':project.error?'等待重试':f.missing.length?'部分更新':'自动同步 · '+(f.intervalMinutes||15)+' 分钟'
 const last=new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
 return <div className="sync-panel">
  <div className="sync-row">
   <a href={'https://github.com/'+f.name} target="_blank" rel="noreferrer"><Github size={16}/>{f.name}<ArrowUpRight size={13}/></a>
   <span className={'sync-state '+(archived||project.error||f.missing.length?'muted':'')}>{state}</span>
   <span>上次 {last}{!archived&&!active&&nextAt&&(' · '+(Date.parse(nextAt)>Date.now()?'预计 '+clock(nextAt):'等待检查'))}</span>
   <button className="il-link" aria-label="同步仓库" disabled={active} onClick={sync}><RefreshCw size={14} className={active?'il-spin':''}/>同步</button>
  </div>
  {(error||project.error)&&<p role="alert" className="gh-alert">{error||project.error}</p>}
  {!!f.missing.length&&<p className="gh-alert">{f.missing.join('、')} 暂未更新，已保留上次可用数据。</p>}
 </div>
}

function RepositoryDoc({project,idea,excerpt,open}:{project?:Project;idea:Idea;excerpt?:boolean;open?:()=>void}){
 const [loaded,set]=useState<{repo:string|null;name:string;branch:string;readme:Readme|null}>()
 const [error,warn]=useState('')
 useEffect(()=>{
  let live=true
  warn('');set(undefined)
  api<NonNullable<typeof loaded>>('/api/github/readme/'+idea.id)
   .then(r=>{if(live)set(r)}).catch(e=>{if(live)warn(err(e))})
  return ()=>{live=false}
 },[idea.id,idea.access,project?.feed.id,project?.feed.readme?.sha,project?.at])
 if(error)return <p className="gh-alert" role="alert">{error}</p>
 if(!loaded)return <p className="doc-hint">正在读取项目说明…</p>
 const readme=loaded.readme
 if(!readme)return excerpt?null:<div className="repo-doc">
   <div className="doc-tools"><strong><BookOpen size={16}/>项目说明</strong><small>{loaded.repo?'仓库暂无可用 README':'未关联仓库'} · 来自{idea.notebook?.trim()?'创意页':'创意简介'}</small></div>
   {idea.notebook?.trim()?<Markdown text={idea.notebook}/>:<p className="doc-hint">{idea.description||'暂无项目说明。'}</p>}
  </div>
 const meta=readme
 const repo={name:loaded.name,branch:loaded.branch,path:meta.path||'README.md'}
 const url=fileURL(repo)
 return <div className={'repo-doc'+(excerpt?' excerpt':'')}>
  <div className="doc-tools"><strong><BookOpen size={16}/>{excerpt?'项目说明':meta.path}</strong>
   {excerpt?<button className="il-link" onClick={open}>阅读全文 <ArrowUpRight size={14}/></button>:
    <a href={url} target="_blank" rel="noreferrer">在 GitHub 查看 <ArrowUpRight size={14}/></a>}</div>
  {readme.body?<div className="doc-body" inert={excerpt||undefined}><Markdown text={excerpt?readme.body.slice(0,1200):readme.body}
   repo={repo} images={readme.images} excerpt={excerpt}/></div>:
   <p className="doc-hint">{meta.cut?'文件过大，请查看 GitHub 原文。':'README 目前为空。'}</p>}
  {!excerpt&&meta.cut&&readme.body&&<p className="doc-hint">预览仅展示前 100,000 字符，可打开原文查看全部。</p>}
 </div>
}

function Related({idea,ideas}:{idea:Idea;ideas:Idea[]}){
 const terms=typeof Intl.Segmenter==='function'?Array.from(new Intl.Segmenter('zh',{granularity:'word'}).segment(idea.title)).filter(t=>t.isWordLike).map(t=>t.segment):[]
 const words=[...new Set([...idea.tags,...terms,...((idea.title+' '+idea.description).match(/[a-zA-Z][a-zA-Z0-9+#.-]{2,}/g)||[])])]
  .map(t=>t.toLowerCase()).filter(t=>t.length>1&&!['github','项目','系统','测试','一个','助手','https','http','www','com','the','and'].includes(t)).slice(0,16)
 if(!words.length)return null
 const list=ideas.filter(i=>i.id!==idea.id).map(i=>{
  const text=[i.title,i.description,i.tags.join(' '),i.notebook,...i.experiments.slice(0,8).map(e=>e.method+' '+e.result)].join(' ').toLowerCase()
  return {i,hits:words.filter(w=>text.includes(w))}
 }).filter(r=>r.hits.length).sort((a,b)=>b.hits.length-a.hits.length).slice(0,3)
 return list.length?<aside className="related-list"><b>相关经验</b>{list.map(({i,hits})=><a key={i.id} href={'#idea/'+i.id}>{i.title} · {hits.slice(0,2).join(' / ')}</a>)}</aside>:null
}

export function ProjectPages({ideas,idea,project,write,changed,refresh,models}:{models:()=>void;refresh:()=>void;ideas:Idea[];idea:Idea;project?:Project;write:()=>void;changed:()=>void}){
 const allowAgent=idea.access==='owner'||idea.access==='editor'
 type Tab='note'|'readme'|'development'|'journal'|'tasks'|'agent'
 function page():Tab{
  const name=location.hash.replace(/\/(chat|reply)$/,'').split('/')[2]
  if(name==='mine')return 'tasks'
  if(name==='agent'&&allowAgent)return 'agent'
  return name==='journal'||name==='tasks'||name==='development'||name==='readme'?name:'note'
 }
 function currentView():AgentView{
  if(page()==='agent')return location.hash.endsWith('/chat')?'chat':location.hash.endsWith('/skills')?'tools':'report'
  if(idea.archived)return 'closed'
  return location.hash.endsWith('/chat')?'prompt':location.hash.endsWith('/reply')?'answer':'closed'
 }
 const [chosen,choose]=useState<Tab>(page)
 const [view,display]=useState<AgentView>(currentView)
 useEffect(()=>{
  const follow=()=>{
   if(location.hash.split('/')[1]!==String(idea.id))return
   choose(page());display(currentView())
  }
  window.addEventListener('hashchange',follow)
  return ()=>window.removeEventListener('hashchange',follow)
 },[idea.id,allowAgent,idea.archived])
 function select(next:Tab,mode:AgentView=next==='agent'?'report':view==='prompt'?'prompt':'closed'){
  if(location.hash.split('/')[1]!==String(idea.id))return
  const section=next==='note'?'':next==='tasks'&&location.hash.replace(/\/(chat|reply)$/,'').endsWith('/mine')?'/mine':'/'+next
  const suffix=mode==='chat'||mode==='prompt'?'/chat':mode==='answer'?'/reply':mode==='tools'?'/skills':''
  // This workspace owns its fragment. Keep the browser's native hash events
  // so a delayed router state update cannot replace a newer project selection.
  const hash='#idea/'+idea.id+section+suffix
  if(location.hash!==hash)location.replace(hash)
  choose(next);display(mode)
 }
 function switchAgent(next:AgentView){
  if(next==='closed'||next==='prompt'||next==='answer')select(chosen==='agent'?'note':chosen,next)
  else{
   select('agent',next)
   if(chosen!=='agent'||next==='chat'){
    requestAnimationFrame(()=>document.querySelector('.project-pages .page-choices')?.scrollIntoView({block:'start'}))
   }
  }
 }
 const [focus,focusOn]=useState<number>()
 const tab=chosen==='agent'&&!allowAgent?'note':chosen
 const f=project?.feed
 const summary=project?codeSummary(project.feed,project.marks):null
 const latest=[...(f?.branches?.items||[])].sort((a,b)=>(b.head?.at||'').localeCompare(a.head?.at||''))[0]
 const tip=latest&&f?branchTitle(latest,f.branch,summary?.stable?.version?.major):null
 const hasText=!!idea.notebook?.trim()
 const newest=idea.experiments[0]
 return <section className="project-pages">
  {project&&<SyncBar project={project} changed={changed} archived={idea.archived}/>}
  <nav aria-label="创意内容" className="page-choices">
   <button aria-pressed={tab==='note'} onClick={()=>select('note')}><PenLine size={16}/>创意页</button>
   {allowAgent&&<button aria-pressed={tab==='agent'} onClick={()=>switchAgent(idea.archived?'report':'chat')}><Orbit size={16}/>项目 Agent</button>}
   <button aria-pressed={tab==='tasks'} onClick={()=>{focusOn(undefined);select('tasks')}}><ListChecks size={16}/>共创清单{idea.tasks?.total?' · '+idea.tasks.total:''}</button>
    <button aria-pressed={tab==='readme'} onClick={()=>select('readme')}><BookOpen size={16}/>项目 README</button>
    <button aria-pressed={tab==='development'} onClick={()=>select('development')}><GitBranch size={16}/>开发进展</button>
   <button aria-pressed={tab==='journal'} onClick={()=>select('journal')}><NotebookPen size={16}/>开发日志{project?.drafts?' · '+project.drafts:''}</button>
  </nav>
  {allowAgent&&<ProjectAgent idea={idea} models={models} changed={()=>{refresh();changed()}}
    view={idea.archived&&(view==='prompt'||view==='answer')?'closed':view} switchView={switchAgent}
    visit={(destination,id)=>{focusOn(id);select(destination,'closed')}}/>}
  {tab==='tasks'&&<Tasks focus={focus} idea={idea} refresh={refresh} mine={location.hash.replace(/\/(chat|reply)$/,'').endsWith('/mine')}/>}
  {tab==='note'&&!!idea.tasks?.total&&<button type="button" className="work-brief" onClick={()=>select('tasks')}>
   <ListChecks size={17}/>已验收 {idea.tasks.done} / {idea.tasks.total}
   <progress value={idea.tasks.done} max={idea.tasks.total}/><span>{idea.tasks.mine?'我的待办 '+idea.tasks.mine:'查看清单'}</span><ArrowUpRight size={15}/>
  </button>}
  {tab==='journal'&&<Journal scope={idea} changed={changed} synced={project?.at}/>}
  {tab==='note'&&<div className="idea-body">
   {allowAgent&&idea.agentHint&&<button className="dev-brief pa-hint" onClick={()=>select('agent')}>
    <Orbit size={17}/><b>Agent 建议</b><span>{idea.agentHint}</span><ArrowUpRight size={15}/>
   </button>}
   <div className="note-block">
    <div className="doc-tools"><strong>{hasText?'创意正文':'创意手记'}</strong>
     {idea.access!=='viewer'&&!idea.archived&&<button className="il-link" onClick={write}><PenLine size={14}/>{hasText?'编辑创意页':'撰写创意页'}</button>}
    </div>
    {hasText?<Markdown text={idea.notebook}/>:<div className="note-placeholder">
     <p>{idea.archived?'尚未撰写创意页。':'记录项目初衷、设计思路和下一步计划。支持 Markdown，保存后可回看历史。'}</p>
     {newest?.next&&<p><b>下一步</b>　{newest.next}</p>}
    </div>}
   </div>
   {project&&<>
    <button className="dev-brief" onClick={()=>select('development')}>
     <GitBranch size={17}/><b>{tip?.category||'项目主线'}</b>
     <span>{tip?.title||readableTitle(f?.commits[0]?.title||'暂无提交')}</span>
     {(projectLabel(project)||summary?.label)&&<small>{projectLabel(project)||summary?.label}</small>}<ArrowUpRight size={15}/>
    </button>
    {!hasText&&<RepositoryDoc idea={idea} project={project} excerpt open={()=>select('readme')}/>}
   </>}
  </div>}
  {tab==='readme'&&<RepositoryDoc idea={idea} project={project}/>}
  {tab==='development'&&idea.access==='owner'&&project&&<Automation key={project.feed.id} project={project} changed={changed} journal={()=>select('journal')} archived={idea.archived}/>}
  {tab==='development'&&<Activity key={idea.access} idea={idea} project={project} task={id=>{focusOn(id);select('tasks')}}/>}
  {tab==='note'&&<Related idea={idea} ideas={ideas}/>}
  {tab==='development'&&idea.access==='owner'&&project&&<>
   <Progress project={project} changed={changed} archived={idea.archived}/>
  </>}
 </section>
}
