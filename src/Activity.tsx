'use client'
import {useEffect,useRef,useState} from 'react'
import {ArrowUpRight,Check,GitCommitHorizontal,RefreshCw,Send,Undo2} from 'lucide-react'
import {api} from './client'
import type {Idea} from './types'
import type {Change,Project} from './integration'
import './activity.css'

const roles={owner:'负责人',editor:'共创者',viewer:'观察者'}
const labels={approved:'任务完成',submitted:'提交验收',returned:'退回修改',supplement:'要求补充',withdrawn:'交付撤回',commit:'代码提交'}
type Kind=keyof typeof labels
type Event={kind:Kind;id:number;task:number;number:number;round:number;at:string;actor:string;title:string;reviewer?:string;detail?:string;outcome?:string}
type Timeline={revision?:string;access:keyof typeof roles;total:number;done:number;repo:string|null;synced:string|null;items:Event[];more:boolean}
type Code={version?:string;mode?:string;pending?:string;synced?:string;id:string;name:string;branch:string;commits:Change[];more:boolean}
type Entry={key:string;kind:Kind;at:string;actor:string;title:string;event?:Event;sha?:string;badges?:string[]}
const date=(t:string)=>new Date(t).toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric'})
const clock=(t:string)=>new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
const filters={all:'全部动态',task:'任务',commit:'代码提交'}

export function Activity({idea,project,task}:{idea:Idea;project?:Project;task:(id:number)=>void}){
 const [data,set]=useState<Timeline>(),[code,repo]=useState<Code>()
 const [problem,warn]=useState(''),[notice,message]=useState('')
 const [filter,choose]=useState<keyof typeof filters>('all')
 const [busy,wait]=useState(false)
 const state=useRef({key:'',tasks:1,commits:1,token:0,busy:false,head:''}).current
 const root='/api/ideas/'+idea.id+'/'
 async function load(mode:'sync'|'refresh'|'tasks'|'commits'){
  if(state.busy)return
  state.busy=true
  const token=++state.token
  const current=()=>state.token===token
  const more=mode==='tasks'||mode==='commits'
  try{
   if(mode!=='sync')wait(true)
   const page=mode==='tasks'?state.tasks+1:1
   const next=await api<Timeline>(root+'activity?page='+page)
   if(!current())return
   warn('')
   const head=next.items[0]
   const stamp=[head?.id,head?.kind,head?.at,next.access].join(':')
   const key=[next.repo,next.synced,next.access,next.revision].join(':')
   const changed=key!==state.key
   const reset=mode==='refresh'||changed||(!more&&state.head!==stamp)
   if(mode==='tasks'&&!changed){
    state.tasks=page
    set(prev=>({...next,items:[...new Map([...(prev?.items||[]),...next.items].map(v=>[v.id+v.kind,v])).values()]}))
   }else if(page===1){
    if(reset){state.tasks=1;state.head=stamp;set(next)}
    else set(prev=>prev?{...prev,total:next.total,done:next.done}:next)
   }
   state.key=key
   if(changed||mode==='refresh'){state.commits=1;repo(undefined);message('');if(!next.repo)choose('all')}
   if(!next.repo||(!changed&&mode!=='refresh'&&mode!=='commits'))return
   wait(true)
   const n=mode==='commits'&&!changed?state.commits+1:1
   try{
    const result=await api<Code>(root+'member-progress?page='+n)
    if(!current()||result.id!==next.repo)return
    message('')
    state.commits=n
    repo(prev=>n===1||!prev||prev.id!==result.id||prev.branch!==result.branch?result:{
     ...result,commits:[...new Map([...prev.commits,...result.commits].map(c=>[c.sha,c])).values()]
    })
   }catch(e){
    if(!current())return
    if(n>1){message('未能加载更早的提交，请检查 GitHub 读取权限和请求额度。');return}
    const cached=next.access==='owner'&&project&&String(project.feed.id)===next.repo?project.feed:null
    repo(cached?{id:next.repo,name:cached.name,branch:cached.branch,commits:cached.commits,more:false}:undefined)
    message((e instanceof Error?e.message:'仓库暂不可用。')+(cached?' 当前显示上次同步的记录。':''))
   }
  }catch(e){
   if(current()){
    state.key='';set(undefined);repo(undefined);message('')
    warn(e instanceof Error?e.message:'进展暂不可用。')
   }
  }finally{if(current()){wait(false);state.busy=false}}
 }
 useEffect(()=>{
  void load('refresh')
  const refresh=()=>{if(!document.hidden)void load('sync')}
  const timer=setInterval(refresh,15000)
  document.addEventListener('visibilitychange',refresh)
  return ()=>{state.token++;state.busy=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
 },[idea.id,idea.access,project?.feed.id,project?.at])
 const items:Entry[]=[]
 if(filter!=='commit')for(const event of data?.items||[])items.push({key:event.id+event.kind,...event,event})
 if(filter!=='task')for(const c of code?.commits||[])items.push({
  key:c.sha,sha:c.sha,badges:c.badges,kind:'commit',actor:c.author||'作者未标注',at:c.at,title:c.title
 })
 items.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))
 return <section className="il-activity" aria-label="开发进展">
  <header><strong>项目动态</strong>{data&&<><span>{roles[data.access]} · 已完成 {data.done} / {data.total}</span>
   <progress max={data.total||1} value={data.done} aria-label="任务完成进度"/></>}
   <button className="il-icon" title="刷新项目动态" aria-label="刷新项目动态" disabled={busy} onClick={()=>void load('refresh')}><RefreshCw className={busy?'il-spin':''} size={16}/></button>
  </header>
  {problem&&<p role="alert" className="gh-alert">{problem}</p>}
  {data?.repo&&<div className="work-filters">{(Object.keys(filters) as (keyof typeof filters)[]).map(k=>
    <button type="button" key={k} aria-pressed={filter===k} onClick={()=>choose(k)}>{filters[k]}</button>)}</div>}
  {data?.access==='viewer'&&<small>观察者视图 · 仅显示已完成的任务和完成人</small>}
  {code?.version&&<div className="event-version"><b>v{code.version}</b>
   {code.mode==='github'?'跟随 GitHub':code.mode==='local'?'本地自动':'手动管理'}
   {code.pending&&<strong>大版本待确认{code.pending==='major'?'':' · v'+code.pending}</strong>}
  </div>}
  {code&&filter!=='task'&&<small>{code.name} · 默认分支 {code.branch}{code.synced&&' · 同步于 '+clock(code.synced)}</small>}
  {notice&&<p className="gh-alert" role="status">{notice}</p>}
  {data&&!items.length&&!busy&&<p className="doc-hint">{filter==='commit'?'暂无可显示的代码提交。':'暂无动态。任务提交或验收后，记录会出现在这里。'}</p>}
  {items.map(({key,at,title,kind,actor,event:e,sha,badges},i)=>{
   const Icon=sha?GitCommitHorizontal:kind==='approved'?Check:kind==='submitted'?Send:Undo2
   const reviewer=e?.reviewer
   return <div key={key}>
    {(!i||date(at)!==date(items[i-1].at))&&<h4>{date(at)}</h4>}
    <article className={'event-'+kind}>
     <time dateTime={at}>{clock(at)}</time><i><Icon size={15}/></i>
     <div><div className="event-meta"><b>{actor}</b><span>{labels[kind]}</span>
      {e&&<small>#{e.number}{e.round>0?' · 第 '+e.round+' 轮':''}</small>}
      {sha&&!badges?.length&&<small>未标记版本</small>}
      {badges?.map(label=><strong className="event-badge" key={label}>{label}</strong>)}
      {sha&&<code>{sha.slice(0,7)}</code>}
     </div>
     {e?<button type="button" onClick={()=>task(e.task)}>{title}<ArrowUpRight size={13}/></button>:
       <a href={'https://github.com/'+code?.name+'/commit/'+sha} target="_blank" rel="noreferrer">{title||'查看提交'} <ArrowUpRight size={13}/></a>}
     {e?.detail&&<p>{e.detail}</p>}
     {e?.outcome&&e.outcome!=='不适用'&&<small>实践结论 · {e.outcome}　</small>}
     {reviewer&&<small>{reviewer==='系统收件'?'自动收件':('审核人 · '+reviewer)}</small>}
     </div>
    </article>
   </div>
  })}
  <footer>
   {filter!=='commit'&&data?.more&&<button className="il-link" disabled={busy} onClick={()=>void load('tasks')}>更早的任务动态</button>}
   {filter!=='task'&&code?.more&&<button className="il-link" disabled={busy} onClick={()=>void load('commits')}>更早的代码提交</button>}
  </footer>
 </section>
}
