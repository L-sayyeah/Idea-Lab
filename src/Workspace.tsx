'use client'

import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Archive, ArchiveRestore, ArrowLeft, ArrowUpRight, ChevronDown, ChevronRight, CircleCheck,
  CloudOff, Download, ExternalLink, FileText, FlaskConical, LoaderCircle, LockKeyhole,
  LogOut, Orbit, Palette, PenLine, Pencil, Plus, Search, Settings, Sparkles, X
} from 'lucide-react'
import { api } from './client'
import type { Asset, Idea, User } from './types'
import { IdeaEditor, PracticeEditor, PublishEditor, Assistant,NotebookEditor,DeleteIdeaDialog } from './WorkspaceEditors'
import './workspace.css'
import {Github,History,LayoutGrid,List,SlidersHorizontal,Trash2} from 'lucide-react'
import Models from './ModelPanel'
import {coverPath} from './art'
import {CoverPicker,randomCover,withCover,type CoverChoice} from './CoverPicker'
import {AppearancePicker} from './AppearancePicker'
import {styles,type PageStyle} from './appearance'
import './studio.css'
import {GitHubPanel,HistoryPanel} from './GitHub'
import {Team,Join} from './Team'
import {UsersRound,Wallpaper,Monitor} from 'lucide-react'
import {Journal} from './Journal'
import {ProjectPages} from './ProjectPages'
import {GlobalSpirit} from './GlobalSpirit'
import {createPageSlot,useAgentPage} from './global/page'
import {AgentInbox} from './AgentInbox'
import {projectIdFromHash} from './spirit'
import {PracticeAssistant,EvidenceList} from './PracticeAssistant'
import type {Project} from './integration'
import {projectLabel} from './automation'
import {codeSummary,readableTitle} from './codeVersions'
import './appearance.css'
import {SceneWorkspace,useScenes} from './scenes/SceneWorkspace'

const Knowledge=lazy(()=>import('./knowledge/Knowledge'))
const isKnowledge=()=>/^#knowledge(?:\/(?:graph|cards|[0-9a-f-]{36}))?$/.test(location.hash)

type Props = {version: string; user: User; publicUrl: string; onSettings: () => void; onLogout: () => void}
type Filter = Idea['stage'] | 'all' | 'archive' | 'mine' | 'joined' | 'tasks'
type Editor = 'edit' | 'practice' | 'publish' | 'ai' | 'notebook' | 'delete'
type Popup = {kind: Editor; idea: Idea}

const stages = {pending: '待验证', active: '实践中', verified: '已验证'}
const filters: [Filter, string][] = [
  ['all','全部'], ['pending','待验证'], ['active','实践中'], ['verified','已验证'], ['mine','我创建的'], ['joined','参与共创'], ['tasks','我的任务'], ['archive','归档']
]

function labelTime(value: string, now: number) {
  const date = new Date(value)
  const mins = Math.max(0, Math.floor((now - date.getTime()) / 60000))
  if (mins < 1) return '刚刚'
  if (mins < 60) return mins+' 分钟前'
  if (mins < 1440) return Math.floor(mins / 60)+' 小时前'
  if (mins < 10080) return Math.floor(mins / 1440)+' 天前'
  return date.toLocaleDateString('zh-CN')
}

function dateText(value: string) {
  return new Date(value).toLocaleString('zh-CN', {
    year: 'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit',hour12:false
  })
}

function Stage({idea}: {idea: Idea}) {
  return <span className={'il-stage '+(idea.archived ? 'archive' : idea.stage)}>
    {idea.archived ? '已归档' : stages[idea.stage]}
  </span>
}

function Header({user,version,publicUrl,onLogout,onSettings,models,github,journal,knowledge,appearance}: Props&{journal:boolean;knowledge:boolean;models:()=>void;github:()=>void;appearance:()=>void}) {
  const scenes = useScenes()
  const [menu,setMenu] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!menu) return
    const outside = (event: Event) => {
      if (!container.current?.contains(event.target as Node)) setMenu(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMenu(false); trigger.current?.focus() }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [menu])
  return <header className="il-head">
    <div className="il-wrap il-headbar">
      <a href="#library" className="il-brand" aria-label={`IDEA LAB v${version} 创意库`}>
        <img alt="" src="/art/mark.svg" width="31" height="31"/>
        <span className="il-wordmark">Idea Lab<small className="lab-version">v{version}</small></span>
      </a>
      <a href="#library" className="studio-section" aria-current={journal||knowledge?undefined:'page'}>创意库</a>
      <a href="#journal" className="journal-link" aria-current={journal?'page':undefined}>个人日志</a>
      <a href="#knowledge" className="journal-link kb-nav" aria-current={knowledge?'page':undefined}>知识库</a>
      {publicUrl&&<a className="il-gallery" href={publicUrl+'/'} target="_blank" rel="noopener noreferrer">
        作品集 <ArrowUpRight size={17}/>
      </a>}
      <div className="studio-nav">
       <button aria-label="GitHub" title="GitHub" onClick={github}><Github size={17}/><span>GitHub</span></button>
       <button aria-label="AI 模型" title="AI 模型" onClick={models}><SlidersHorizontal size={16}/><span>AI 模型</span></button>
      </div>
      <div className="il-user" ref={container}>
        <button className="il-account" ref={trigger} onClick={() => setMenu(!menu)}
          aria-label="账号菜单" aria-expanded={menu} aria-controls="il-user-menu">
          <span>{Array.from(user.name || user.email)[0]?.toUpperCase()}</span>
          <ChevronDown size={14}/>
        </button>
        {menu && <div className="il-menu" id="il-user-menu">
          <div className="il-person"><strong>{user.name} · 个人空间</strong><small>{user.email}</small></div>
          {publicUrl&&<a className="kb-gallery" href={publicUrl+'/'} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={16}/>作品集</a>}
          <button onClick={() => {setMenu(false);appearance()}}><Palette size={16}/>页面风格</button>
          <button onClick={() => {setMenu(false);scenes.open()}}><Wallpaper size={16}/>动态背景</button>
          <button onClick={() => {setMenu(false);scenes.desktop()}}><Monitor size={16}/>显示桌面</button>
          <button onClick={() => {setMenu(false);models()}}><SlidersHorizontal size={16}/>模型配置</button>
          <button onClick={() => { setMenu(false); onSettings() }}><Settings size={16}/>账号设置</button>
          <button onClick={() => { setMenu(false); onLogout() }}><LogOut size={16}/>退出登录</button>
        </div>}
      </div>
    </div>
  </header>
}

function Attachment({file}: {file: Asset}) {
  const image = ['image/jpeg','image/png','image/webp'].includes(file.mimeType)
  const url = '/api/assets/'+file.id
  return <a className="il-file" href={url} target={image ? '_blank' : undefined}
    download={image ? undefined : file.filename} rel="noopener noreferrer" title={file.filename}>
    {image ? <img src={url} alt="" loading="lazy"/> : <FileText size={20}/>}
    <span><span>{file.filename}</span>
      <small>{file.filesize >= 1048576 ? (file.filesize / 1048576).toFixed(1)+' MB' : Math.ceil(file.filesize / 1024)+' KB'}</small>
    </span>{image ? <ArrowUpRight size={16}/> : <Download size={16}/>}
  </a>
}

function Details({ideas,idea,team,refresh,publicUrl,edit,update,busy,open,project,changed,saved,models}: {
  refresh:()=>void;team:()=>void
  saved:(item:Idea,message:string)=>void;models:()=>void
  open:(mode:'link'|'versions')=>void;project?:Project;changed:()=>void
  ideas:Idea[];idea: Idea; publicUrl:string; edit:(kind: Editor) => void;
  update:(changes: Partial<Idea>,message: string) => void; busy:boolean
}) {
  const owner=idea.access==='owner'
  const posted = idea.showcase?.live
  const canPrepare = idea.stage === 'verified' || !!idea.showcase
  return <main className="il-wrap il-detail">
    <div className="il-toolbar">
      <a href="#library" className="il-link" aria-label="返回创意库"><ArrowLeft size={17}/><span>创意库</span></a>
      <div className="il-actions">
        <button className="il-link" onClick={team}><UsersRound size={16}/>{owner?'邀请共创':'项目成员'} · {(idea.members||0)+1}</button>
        {owner&&<><button className="il-link" aria-label="版本历史" onClick={()=>open('versions')}><History size={16}/>历史</button>
        {!idea.archived && <button className="il-link" disabled={busy} onClick={() => edit('edit')}><Pencil size={15}/>编辑</button>}
        <button className="il-link" disabled={busy}
          onClick={() => update({archived: !idea.archived},idea.archived ? '已恢复创意' : '已归档，可随时恢复')}>
          {idea.archived ? <><ArchiveRestore size={16}/>恢复</> : <><Archive size={16}/>归档</>}
        </button>
        <button className="il-link il-danger" disabled={busy} onClick={() => edit('delete')}>
          <Trash2 size={15}/>删除
        </button></>}
      </div>
    </div>
    <section className="il-overview">
      <div>
        <div className="il-meta">
          <Stage idea={idea}/>
          {posted && !publicUrl && <span>已发布</span>}
          {posted && publicUrl && <a href={publicUrl+'/works/'+idea.showcase!.slug+'/'} target="_blank" rel="noopener noreferrer">
            已发布 <ArrowUpRight size={14}/>
          </a>}
          <time dateTime={idea.createdAt}>{dateText(idea.createdAt)} 创建</time>
        </div>
        <h1>{idea.title}</h1>
        {idea.description !== idea.title && <p className="il-copy">{idea.description}</p>}
        {!!idea.tags.length && <div className="il-tags">{idea.tags.map(tag => <span key={tag}>#{tag}</span>)}</div>}
      </div>
      <img className="il-detailart" src={coverPath(idea.art,idea.id)} alt=""/>
    </section>
    <div className="il-operations">
      {idea.access!=='viewer'&&!idea.archived && <>
        <button className="il-btn il-primary" disabled={busy} onClick={() => edit('practice')}><Plus size={17}/>记录实践</button>
        {project?.agent?.draft&&<button className="il-link practice-jump"
          onClick={()=>document.getElementById('practice')?.scrollIntoView({block:'start'})}>
          <Sparkles size={15}/>实践草稿待确认<ChevronDown size={14}/>
        </button>}
        {owner&&idea.stage !== 'verified' && <button className="il-btn" disabled={busy}
          onClick={() => update({stage:'verified'},'已验证，可以整理为作品')}>
          <CircleCheck size={16}/>标记已验证
        </button>}
      </>}
      {owner&&canPrepare && (!idea.archived || posted) &&
        <button className="il-btn" disabled={busy} onClick={() => edit('publish')}>
          <ExternalLink size={16}/>{posted ? '管理作品' : idea.showcase ? '继续编辑作品' : '整理为作品'}
        </button>}
      {owner&&!project&&!idea.archived&&<button className="il-btn" onClick={()=>open('link')}><Github size={16}/>关联 GitHub</button>}
      {owner&&!idea.archived && <button className="il-link il-ai" disabled={busy} onClick={() => edit('ai')}><Sparkles size={16}/>帮我整理</button>}
    </div>
    <ProjectPages models={models} refresh={refresh} ideas={ideas} key={idea.id} idea={idea} project={project} changed={changed} write={()=>edit('notebook')}/>
    <section className="il-history" id="practice">
      <h2>实践记录 <span>{String(idea.experiments.length).padStart(2,'0')}</span></h2>
      {project&&!idea.archived&&<PracticeAssistant key={idea.id+'-'+project.feed.id} project={project}
       changed={changed} saved={saved} models={models}/>}
      {!idea.experiments.length && (!project||idea.archived) && <p className="il-muted">还没有实践记录。{!idea.archived && '尝试过的做法和遇到的问题都可以记在这里。'}</p>}
      <ol>
        {idea.experiments.map(log => <li key={log.id} id={'experiment-'+log.id}>
          <time dateTime={log.createdAt}>{dateText(log.createdAt)} {log.author} {log.team?' · 项目共享':''}</time>
          {log.origin&&<span className="practice-origin">{log.origin.automatic?'自动记录':'助手整理 · 已确认'}</span>}
          <h3>{log.method}</h3>
          <p className="il-copy">{log.result}</p>
          {log.next && <p className="il-copy il-next"><b>下一步</b>{log.next}</p>}
          {log.origin&&<EvidenceList sources={log.origin.sources}/>}
          {log.link && <a className="il-resource" target="_blank" rel="noopener noreferrer" href={log.link}>
            <ArrowUpRight size={16}/>{log.link}
          </a>}
          {!!log.attachments.length && <div className="il-files">{log.attachments.map(file =>
            <Attachment file={file} key={file.id}/>)}</div>}
        </li>)}
      </ol>
    </section>
  </main>
}

function currentId() {
  return projectIdFromHash(window.location.hash)
}

export default function Workspace(props: Props) {
  const [models,configure]=useState(false),[modelRevision,bump]=useState(0)
  const [panel,present]=useState<'team'|'join'|null>(()=>location.hash.startsWith('#join/')?'join':null)
  const [invitations,count]=useState(0)
  function closePanel(){
    sessionStorage.removeItem('team-invite')
    if(location.hash.startsWith('#join/'))history.replaceState(null,'','/#library')
    present(null)
    void api<{pending:unknown[]}>('/api/team').then(x=>count(x.pending.length)).catch(()=>{})
  }
  const [agentPage]=useState(createPageSlot)
  const [grid,layout]=useState(true)
  function showLayout(show:boolean){
    layout(show)
    localStorage.setItem('idea-lab-layout-'+props.user.id,show?'grid':'list')
  }
  const [style,setStyle]=useState<PageStyle>(props.user.style??'studio')
  const [preview,previewStyle]=useState<PageStyle|null>(null)
  const [cover,setCover]=useState<CoverChoice|null>(null)
  const quick=useRef<HTMLDialogElement>(null)
  function quickAdd(){
    setCover(randomCover())
    quick.current?.showModal()
    input.current?.focus()
  }
  function closeModels(){
    configure(false);bump(n=>n+1);refreshProjects()
    if(location.hash==='#models')history.replaceState(null,'','/#library')
  }
  const [mode,open]=useState<'link'|'versions'|'import'|null>(null)
  const [projects,setProjects]=useState<Project[]>([])
  const [resume,setResume]=useState<number|null>(null)
  const projectRequest=useRef(0)
  function refreshProjects(){
    const token=++projectRequest.current
    void api<Project[]>('/api/github/projects').then(items=>{
      if(projectRequest.current===token)setProjects(items)
    }).catch(e=>{if(projectRequest.current===token)setError(e.message)})
  }
  function closeIntegration(){
    open(null)
    refreshProjects()
    void api<{pending:unknown[]}>('/api/team').then(x=>count(x.pending.length)).catch(()=>{})
    const previous=resume
    setResume(null)
    sessionStorage.removeItem('lab-link-idea-'+props.user.id)
    if(location.hash==='#github')location.hash=previous?'idea/'+previous:'library'
  }
  const [ideas,setIdeas] = useState<Idea[] | null>(null)
  const [id,setId] = useState<number | null>(currentId)
  const [journal,setJournal]=useState(false)
  const [knowledge,setKnowledge]=useState(isKnowledge)
  const [filter,setFilter] = useState<Filter>('all')
  const [query,setQuery] = useState('')
  const [capture,setCapture] = useState('')
  const [busy,setBusy] = useState(false)
  const [popup,setPopup] = useState<Popup | null>(null)
  const [error,setError] = useState('')
  const [flash,setFlash] = useState('')
  const [now,setNow] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const isSaving = useRef(false)

  function clear() { setFilter('all'); setQuery('') }
  function load() {
    void api<{pending:unknown[]}>('/api/team').then(x=>count(x.pending.length)).catch(()=>{})
    const version = ++request.current
    setError('')
    api<Idea[]>('/api/ideas').then(list => {
      if (version === request.current) setIdeas(list)
    }).catch(e => {
      if (version === request.current) setError(e.message)
    })
  }

  const waiting=projects.some(p=>(p.agent?.draft?.pending||p.automation?.queued)&&!p.paused)
  useEffect(()=>{
    if(!waiting)return
    const timer=window.setInterval(()=>{if(!document.hidden)refreshProjects()},3000)
    return ()=>window.clearInterval(timer)
  },[waiting])
  useEffect(()=>{
    if(ideas&&projects.some(p=>p.agent?.lastSaved&&ideas.some(i=>
      i.id===p.idea&&!i.experiments.some(x=>x.id===p.agent?.lastSaved))))load()
  },[projects])

  useEffect(() => {
    load()
    refreshProjects()
    const params=new URLSearchParams(location.search)
    const callback=params.has('state')||params.has('installation_id')||params.has('setup_action')
    if(callback||location.hash==='#github'){
      const old=callback?Number(sessionStorage.getItem('lab-link-idea-'+props.user.id))||null:null
      setResume(old)
      open(old?'link':'import')
    }
    function route(event?:HashChangeEvent) {
      if(location.hash.startsWith('#join/'))present('join')
      setId(currentId())
      setJournal(location.hash==='#journal')
      setKnowledge(isKnowledge())
      if(location.hash==='#models')configure(true)
      if(location.hash==='#github')open('import')
      const previous=event&&new URL(event.oldURL).hash.match(/^#idea\/(\d+)/)
      if(!previous||Number(previous[1])!==currentId())window.scrollTo(0,0)
    }
    route()
    layout(localStorage.getItem('idea-lab-layout-'+props.user.id)!=='list')
    const shortcut=(event:KeyboardEvent)=>{
      if(event.ctrlKey||event.altKey||event.metaKey||event.defaultPrevented||document.querySelector('dialog[open],.scene-panel,[data-desktop=true]')||currentId())return
      if(event.target instanceof HTMLElement&&event.target.matches('input,textarea,select,[contenteditable]'))return
      if(isKnowledge())return
      if(event.key==='n'||event.key==='N'){event.preventDefault();if(location.hash==='#journal')document.querySelector<HTMLButtonElement>('.journal-new')?.click();else quickAdd()}
      if(event.key==='/'){event.preventDefault();document.querySelector<HTMLInputElement>('.il-search input')?.focus()}
    }
    document.addEventListener('keydown',shortcut)
    window.addEventListener('hashchange',route)
    setNow(Date.now())
    const visible = () => {if(!document.hidden)refreshProjects()}
    document.addEventListener('visibilitychange',visible)
    const timer = window.setInterval(() => {setNow(Date.now());visible();if(!document.hidden)load()},30000)
    return () => {
      request.current++
      window.removeEventListener('hashchange',route)
      document.removeEventListener('keydown',shortcut)
      document.removeEventListener('visibilitychange',visible)
      window.clearInterval(timer)
    }
  },[])
  useEffect(() => {
    if (!flash) return
    const timer = window.setTimeout(() => setFlash(''),2800)
    return () => window.clearTimeout(timer)
  },[flash])

  function received(item: Idea,message: string) {
    request.current++
    setIdeas(list => [item,...(list || []).filter(x => x.id !== item.id)])
    setPopup(null)
    setNow(Date.now())
    setError('')
    setFlash(message)
  }

  function removed(item:Idea,cleanupPending:boolean){
    request.current++
    setIdeas(list => list?.filter(x=>x.id!==item.id) ?? null)
    setProjects(list => list.filter(p=>p.idea!==item.id))
    setPopup(null)
    setError(cleanupPending?'创意已删除。部分附件暂时无法清理，服务重启后会重试。':'')
    if(!cleanupPending)setFlash('创意已永久删除')
    if(currentId()===item.id){
      history.replaceState(null,'','#library')
      setId(null)
      window.scrollTo(0,0)
    }
  }

  async function save(path: string,data: unknown,message: string) {
    if (isSaving.current) return
    isSaving.current = true
    setBusy(true)
    setError('')
    try {
      const item = await api<Idea>(path,data)
      received(item,message)
      if (path === '/api/ideas') {
        clear()
        setCapture('')
        quick.current?.close()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '暂时无法保存，请稍后重试。')
    } finally {
      isSaving.current = false
      setBusy(false)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!capture.trim()) { input.current?.focus(); return }
    if (cover!==null) void save('/api/ideas',withCover({description:capture.trim()},cover),'创意已记下')
  }

  const selected = ideas?.find(x => x.id === id)
  const term = query.trim().toLowerCase()
  const list = (ideas || []).filter(x =>
    (filter === 'archive' ? x.archived : !x.archived && (filter === 'all' || x.stage === filter || (filter==='tasks'&&!!x.tasks?.mine)||(filter==='mine'&&x.access==='owner')||(filter==='joined'&&x.access!=='owner'))) &&
    (!term || [x.title,x.description,x.notebook,...x.tags,...x.experiments.flatMap(e => [e.method,e.result,e.next])]
      .join(' ').toLowerCase().includes(term))
  )
  useAgentPage(agentPage,id===null&&!knowledge&&!journal?{
    page:'library',query,filter,grid,loading:ideas===null&&!error,editing:busy||!!popup,error:ideas===null?error:'',
    items:list.map(x=>({id:String(x.id),label:x.title,updated:x.updatedAt,mine:x.tasks?.mine,hint:x.archived?'归档':stages[x.stage]})),
    describe(key){
      const idea=list.find(i=>String(i.id)===key)
      if(!idea)return
      const stage=idea.archived?'归档':stages[idea.stage]
      const tags=idea.tags.map(name=>'#'+name).join(' ')
      const tasks=idea.tasks?'任务 '+idea.tasks.done+' / '+idea.tasks.total+'，分配给你的未完成任务 '+idea.tasks.mine+' 个。':''
      return ['「'+idea.title+'」 · '+stage,idea.description.slice(0,380),tags,tasks].filter(Boolean).join('\n')
    },
    find(text,scope,display){
      setQuery(text)
      if(scope)setFilter(scope)
      if(display!==undefined)showLayout(display)
    },
    open(key,section){
      if(!list.some(i=>String(i.id)===key))return false
      const tab=section==='note'?'':section|| (filter==='tasks'?'mine':'')
      location.hash='idea/'+key+(tab?'/'+tab:'')
      return true
    },
    draft(text){
      if(capture.trim()&&text&&capture!==text)throw new Error('新建创意里还有未保存的内容，请先处理原草稿。')
      if(text)setCapture(text)
      quickAdd()
    }
  }:null)
  const empty = !ideas?.length && !term && filter === 'all'
  const editorProps = popup && {idea:popup.idea,close:() => setPopup(null),saved:received}
  return <AgentInbox key={props.user.id}><SceneWorkspace style={preview??style} project={selected?.id??null}
    header={<Header {...props} journal={journal} knowledge={knowledge} models={()=>configure(true)} github={()=>open('import')} appearance={()=>previewStyle(style)}/>}>
    {error && <div className="il-wrap il-error" role="alert">
      <CloudOff size={18}/><span>{error}</span>
      {ideas === null ? <button className="il-link" onClick={load}>重试</button> :
        <button className="il-icon" aria-label="关闭提示" onClick={() => setError('')}><X size={16}/></button>}
    </div>}
    {knowledge ? <Suspense fallback={<div className="il-empty" role="status"><LoaderCircle className="il-spin" size={22}/>正在打开知识库</div>}>
       <Knowledge key={props.user.id} agentPage={agentPage} models={()=>configure(true)} modelRevision={modelRevision}/>
     </Suspense> :
      ideas === null ? !error && <div className="il-empty" role="status"><LoaderCircle className="il-spin" size={22}/>正在打开创意库</div> :
      journal ? <main className="il-wrap journal-page"><Journal agentPage={agentPage}/></main> :
      id !== null ? (selected ?
        <Details refresh={load} team={()=>present("team")} ideas={ideas} idea={selected} publicUrl={props.publicUrl} busy={busy} open={open} changed={refreshProjects} project={projects.find(p=>p.idea===selected.id)}
          models={()=>configure(true)} saved={received}
          edit={kind => setPopup({kind,idea:selected})}
          update={(data,message) => void save('/api/ideas/'+id,data,message)}/> :
        <div className="il-empty"><p>未找到这条创意</p><a className="il-link" href="#library">返回创意库</a></div>) :
      <main className="studio-library">
        <section className="il-wrap studio-head">
          <div className="studio-heading"><h1>创意库</h1><small>{String(list.length).padStart(2,'0')}</small><button className="il-link team-join" onClick={()=>present('join')}><UsersRound size={16}/>加入共创{invitations?' · '+invitations:''}</button></div>
          <label className="il-search">
            <Search size={17}/>
            <input type="search" placeholder="搜索创意、标签、实践" aria-label="搜索创意、标签、实践" value={query} onChange={e=>setQuery(e.target.value)}/>
            {!query&&<kbd>/</kbd>}
          </label>
          <button className="il-btn il-primary add-idea" onClick={quickAdd} title="新建创意 (N)"><Plus size={17}/>新建创意</button>
          <dialog className="quick-note" ref={quick} aria-label="新建创意" onClose={()=>{if(!quick.current?.open)setCover(null)}} onCancel={e=>{if(busy)e.preventDefault()}}>
            <header><h2>新建创意</h2><button className="il-icon" disabled={busy} onClick={()=>quick.current?.close()} aria-label="关闭"><X size={18}/></button></header>
            <form onSubmit={submit}>
             <div className="il-capture">
              <PenLine size={18}/>
              <input value={capture} onChange={e => setCapture(e.target.value)} ref={input}
                placeholder="记下此刻的想法…" aria-label="一句话记录创意" required
                maxLength={10000} readOnly={busy} autoComplete="off"/>
              <button type="submit" className="il-btn il-primary" disabled={busy}>
                {busy ? <LoaderCircle className="il-spin" size={18}/> : <Plus size={18}/>}记下
              </button>
             </div>
             {cover!==null&&<CoverPicker value={cover} change={setCover} disabled={busy}/>}
            </form>
            {error&&<p role="alert">{error}</p>}
          </dialog>
        </section>
        <section className="il-wrap">
          <div className="il-nav">
            <div className="il-filters" role="group" aria-label="按进度筛选">
              {filters.map(([value,name]) =>
                <button key={value} onClick={() => setFilter(value)} aria-pressed={filter === value}>
                  {value === 'archive' && <Archive size={15}/>}{name}
                </button>)}
            </div>
            <div className="studio-views">
             <button className="il-link style-trigger" title={'页面风格 · '+styles[style].name} aria-label="页面风格"
               onClick={()=>previewStyle(style)}><Palette size={17}/><span>页面风格</span></button>
             <div className="switch-layout">
             {[true,false].map(show=><button key={String(show)} aria-label={show?'画廊视图':'列表视图'} title={show?'画廊视图':'列表视图'}
              aria-pressed={grid===show} onClick={()=>showLayout(show)}>
              {show?<LayoutGrid size={16}/>:<List size={18}/>}</button>)}
             </div>
            </div>
          </div>
          {list.length > 0 ? <ul className={'il-list '+(grid?'studio-grid':'studio-rows')}>
            {list.map(idea => {
              const latest = idea.experiments[0]?.result || (idea.description !== idea.title ? idea.description : '')
              const project=projects.find(p=>p.idea===idea.id)
              const feed=project?.feed
              const badge=project?projectLabel(project)||codeSummary(project.feed,project.marks).label:''
              return <li key={idea.id}>
                <a className="il-line" href={'#idea/'+idea.id+(filter==='tasks'?'/mine':'')}>
                  <img alt="" src={coverPath(idea.art,idea.id)} loading="lazy"/>
                  <span className="il-desc">
                    <strong>{idea.title}</strong>
                    {!!idea.tasks?.total&&<small className="work-count">已验收 {idea.tasks.done}/{idea.tasks.total}{idea.tasks.mine?'　我的待办 '+idea.tasks.mine:''}</small>}
                    {!!idea.members&&<small className="team-mark"><UsersRound size={13}/>{idea.access==='owner'?'我创建的':idea.access==='viewer'?'观察者':'共创者'} · {idea.members+1} 人</small>}
                    {feed&&<small className="gh-mini"><Github size={13}/> {!idea.archived&&project?.agent?.draft&&<b className="practice-flag">实践待确认</b>} {badge||'项目主线'} · {!!project?.drafts&&'日志待确认 · '} {feed.milestone?.total?feed.milestone.done+'/'+feed.milestone.total+' 已关闭':readableTitle(feed.commits[0]?.title||'暂无提交')}</small>}
                    {(!feed||!grid)&&(latest ? <span>{latest}</span> : !!idea.tags.length && <span>#{idea.tags.join('　#')}</span>)}
                  </span>
                  <Stage idea={idea}/>
                  <time dateTime={idea.updatedAt} title={dateText(idea.updatedAt)}>{labelTime(idea.updatedAt,now)}</time>
                  {grid?<ArrowUpRight size={17}/>:<ChevronRight size={17}/>}
                </a>
              </li>
            })}
          </ul> : <div className="il-empty" role="status">
            {empty ? <><Orbit size={32}/><h2>从第一个想法开始</h2>
              <p>点击「新建创意」，用一句话记下想法。</p></> :
              <><FlaskConical size={27}/><p>{term ? '没有匹配的创意' : filter==='tasks'?'没有分配给你的未完成任务':'这里暂时没有创意'}</p>
                <button className="il-link" onClick={clear}>查看全部</button></>}
          </div>}
        </section>
      </main>}
    <GlobalSpirit active={id===null} slot={agentPage} modelRevision={modelRevision} models={()=>configure(true)}
     appearance={value=>previewStyle(value??style)}/>
    {preview!==null&&<AppearancePicker value={preview} current={style} preview={previewStyle} close={()=>previewStyle(null)}
      saved={value=>{setStyle(value);previewStyle(null);setFlash('已切换为'+styles[value].name+'风格')}}/>}
    {panel==='join'&&<Join close={closePanel} load={load}/>}
    {panel==='team'&&selected&&<Team key={selected.id} idea={selected} close={closePanel} load={load}/>}
    {flash && <div role="status" className="il-toast"><CircleCheck size={18}/>{flash}</div>}
    {(mode==='import'||mode==='link')&&ideas&&<GitHubPanel account={props.user.id} idea={mode==='link'?ideas.find(i=>i.id===(resume||id)):undefined}
      close={closeIntegration} linked={item=>{closeIntegration();refreshProjects();if(item){received(item,'已关联 GitHub');location.hash='idea/'+item.id}}}/>}
    {mode==='versions'&&selected&&<HistoryPanel idea={selected} close={closeIntegration}
      linked={item=>{closeIntegration();if(item)received(item,'已恢复为新版本')}}/>}
    {popup && editorProps && <>
      {popup.kind === 'edit' && <IdeaEditor {...editorProps}/>}
      {popup.kind === 'delete' && <DeleteIdeaDialog idea={popup.idea} close={editorProps.close}
        repository={projects.find(p=>p.idea===popup.idea.id)?.feed.name}
        manage={()=>setPopup({kind:'publish',idea:popup.idea})} removed={removed}/>}
      {popup.kind === 'notebook' && <NotebookEditor {...editorProps}/>}
      {popup.kind === 'practice' && <PracticeEditor {...editorProps}/>}
      {popup.kind === 'publish' && <PublishEditor {...editorProps} owner={!!props.user.publishing} publicUrl={props.publicUrl}/>}
      {popup.kind === 'ai' && <Assistant {...editorProps} revision={modelRevision} configure={()=>configure(true)}/>}
    </>}
    {models&&<Models close={closeModels}/>}
  </SceneWorkspace></AgentInbox>
}
