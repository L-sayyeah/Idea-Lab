'use client'

import {useEffect,useRef,useState} from 'react'
import {ArrowUpRight,BookmarkPlus,BookOpenText,Check,ChevronDown,CircleCheck,Eye,Github,LockKeyhole,LoaderCircle,Pencil,Plus,Search,Trash2,UsersRound} from 'lucide-react'
import {api} from './client'
import {useAgentPage,type PageSlot} from './global/page'
import {Markdown} from './Markdown'
import {JournalInput,useJournalImages} from './JournalInput'
import {Sheet,useTask} from './WorkspaceEditors'
import {byDay,localMinute,toInstant} from './journalTime'
import type {Daily} from './automation'
import type {JournalCommits,JournalMember} from './integration'
import type {Idea} from './types'
import './journal.css'

type Entry={credits?:Record<string,string>;automatic?:boolean;managed?:boolean;team?:boolean;id:number;at:string;body:string;version:number;author:string;idea:number|null;title:string|null;editable:boolean;removable:boolean}
type Page={drafts:Daily[];entries:Entry[];more:boolean;recent?:JournalCommits;privateSync?:string;members?:JournalMember[]}
type Context={agentPage?:PageSlot;scope?:Idea;changed?:()=>void;synced?:string}
type Action={seed?:string;draft?:Daily;entry?:Entry;remove?:boolean;copy?:boolean}
const timeOf=(at:string)=>localMinute(new Date(at)).slice(11)
const stamp=(at:string)=>localMinute(new Date(at)).replace('T',' ')
function names(people:string[]){
 return people.slice(0,3).join('、')+(people.length>3?' 等 '+people.length+' 人':'')
}
function Authors({credits}:{credits?:Record<string,string>}){
 if(!credits)return null
 return <small className="journal-credit">提交者 · {names([...new Set(Object.values(credits))])}</small>
}
function CurrentMembers({members}:{members:JournalMember[]}){
 const [all,expand]=useState(false)
 return <div className="journal-members">
  <strong><UsersRound size={17}/>当前共创者</strong>
  <ul>{members.slice(0,all?members.length:4).map((m,i)=><li key={i}>
   {m.name}{m.owner&&<small>负责人</small>}
   {m.login?<small>@{m.login}</small>:m.self?<a href="#join/">绑定 GitHub</a>:m.login===null?<small>未绑定</small>:null}
  </li>)}</ul>
  {members.length>4&&<button className="il-link" aria-expanded={all} onClick={()=>expand(!all)}>{all?'收起':'全部 '+members.length+' 人'}</button>}
 </div>
}
function RecentCommits({recent:r}:{recent:JournalCommits}){
 return <details className="journal-commits">
  <summary>
   <strong><Github size={17}/>GitHub 提交者</strong>
   <span>{names(r.contributors)||'未关联 GitHub 账号'}</span>
   <small>最近 {r.commits.length} 次提交 <ChevronDown size={15}/></small>
  </summary>
  <p>{r.repo} · {r.branch} · <time dateTime={r.at}>{r.stale?'上次同步':'已同步'} {stamp(r.at)}</time></p>
  <ol>{r.commits.map(c=><li key={c.sha}>
   <time dateTime={c.at} title={stamp(c.at)}>{stamp(c.at).slice(5)}</time>
   <span>{c.credit}</span>
   <a href={'https://github.com/'+r.repo+'/commit/'+c.sha} target="_blank" rel="noreferrer">
    {c.title||c.sha.slice(0,8)} <ArrowUpRight size={13}/>
   </a>
  </li>)}</ol>
 </details>
}

function SaveToKnowledge({entry,close}:{entry:Entry;close:()=>void}){
 const task=useTask()
 const [name,rename]=useState(()=>('个人日志/'+stamp(entry.at).replace(':','-')))
 function submit(){
  void task.run(async()=>{
   const path=name.trim().replace(/\.md$/i,'')+'.md'
   const saved=await api<{id:string}>('/api/knowledge/journal',{id:entry.id,version:entry.version,path})
   close()
   location.hash='knowledge/'+saved.id
  })
 }
 return <Sheet compact title="存入知识库" close={close} busy={task.busy} error={task.error} submit={submit}
  footer={<>
   <button type="button" className="il-btn" onClick={close}>取消</button>
   <button type="submit" className="il-btn il-primary" disabled={!name.trim()}><BookmarkPlus size={16}/>存入并打开</button>
  </>}>
  <label>笔记名称<input required maxLength={410} value={name} onChange={e=>rename(e.target.value)} placeholder="文件夹/标题"/></label>
  <p className="il-hint">将正文和已上传的图片复制到你的个人知识库。副本与原日志分开保存，之后的修改互不影响。</p>
 </Sheet>
}

function JournalEditor({scope,draft,entry,seed,remove,close,done}:Context&Action&{close:()=>void;done:(message:string)=>void}){
 const task=useTask()
 const [at,setAt]=useState(()=>localMinute(draft?new Date(draft.at):entry?new Date(entry.at):new Date()))
 const idea=scope?.id??null
 const name=scope?'开发日志':'个人日志'
 const [share,setShare]=useState(!!entry?.team)
 const team=!!scope&&!draft&&(scope.access==='editor'||share)
 const initial=draft?.body||entry?.body||seed||''
 const [body,write]=useState(initial)
 const images=useJournalImages(body)
 const [preview,show]=useState(false)
 function submit(){
  void task.run(async()=>{
   if(remove&&entry){
    await api('/api/journal/'+entry.id+'/delete',{confirmId:entry.id,version:entry.version})
    done('日志已删除')
    return
   }
   if(!body.trim())throw new Error('请先写下日志内容。')
   const instant=toInstant(at,entry?.at??draft?.at)
   if(draft){
    await api('/api/drafts',images.payload({action:'save',id:draft.id,token:draft.token,at:instant,body}))
    done('已保存开发日志')
    return
   }
   await api('/api/journal'+(entry?'/'+entry.id:''),images.payload({body,at:instant,idea,team,version:entry?.version}))
   done(name+'已保存 · '+stamp(instant))
  })
 }
 if(remove&&entry)return <Sheet compact title="删除这条日志？" close={close} busy={task.busy} error={task.error}
  footer={<>
   <button type="button" className="il-btn" onClick={close}>取消</button>
   <button type="button" className="il-btn il-warning" onClick={submit}><Trash2 size={15}/>确认删除</button>
  </>}>
  <div className="il-delete-copy">
   <p>{stamp(entry.at)}　{entry.author}</p><p className="journal-sample">{entry.body.slice(0,120)}{entry.body.length>120?'…':''}</p>
   <strong>删除后无法恢复。</strong>{scope&&'关联的创意和实践记录会保留。'}
  </div>
 </Sheet>
 return <Sheet wide title={draft?'确认开发日志草稿':(entry?'编辑':'写')+name} close={close} busy={task.busy} error={task.error} submit={submit} modified={body!==initial}
  footer={<>
   <button type="button" className="il-link" onClick={()=>show(!preview)} disabled={!body.trim()}><Eye size={16}/>{preview?'继续编辑':'预览'}</button>
   <button type="submit" className="il-btn il-primary" disabled={!body.trim()}><Check size={16}/>保存日志</button>
  </>}>
  {entry?.automatic&&<p className="il-hint">这是项目 Agent 生成的日志。手动保存后，助手不会再自动更新这篇内容。</p>}
  <div className="journal-fields">
   <label>日志时间<input type="datetime-local" required value={at} min="0001-01-01T00:00" max="9999-12-31T23:59" onChange={e=>setAt(e.target.value)}/></label>
   {scope?<label>所属项目<input readOnly value={scope.title}/></label>:
    <span className="journal-private"><LockKeyhole size={14}/>仅自己可见</span>}
  </div>
  {!draft&&scope&&<label>可见范围<select value={team?'team':'self'} disabled={scope.access==='editor'} onChange={e=>setShare(e.target.value==='team')}>
   <option value="self">仅自己</option><option value="team">项目成员可见</option>
  </select></label>}
  {!preview&&<Authors credits={draft?.credits||entry?.credits}/>}
  {preview?<div className="journal-body journal-preview"><Markdown journal text={body} images={images.previews} credits={draft?.credits||entry?.credits}/></div>:
   <JournalInput body={body} write={write} images={images} warn={task.setError}
    placeholder={scope?'今天推进了什么？有哪些验证结果和下一步计划？':'今天学到了什么？记录一次排查、一个好用的方法，或给未来自己的提醒。'}/>}
  <p className="il-hint">{scope&&(team?'当前与后续项目成员均可查看图文。':'图文仅自己可见。')}时间按本机时区显示。</p>
 </Sheet>
}

function Day({day}:{day:string}){
 const date=new Date(day+'T12:00')
 const now=new Date(),yesterday=new Date()
 yesterday.setDate(now.getDate()-1)
 const relative=day===localMinute(now).slice(0,10)?'今天':day===localMinute(yesterday).slice(0,10)?'昨天':''
 return <h2 className="journal-date">
  <time dateTime={day}>
   <b>{relative||date.toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})}</b>
   <span>{relative?day:date.getFullYear()+' 年'} · {'周'+'日一二三四五六'[date.getDay()]}</span>
  </time>
 </h2>
}
function ReleaseLabels({body}:{body:string}){
 const versions=new Set([...body.matchAll(/^版本记录 · (v\d+\.\d+\.\d+)$/gm)].map(m=>m[1]))
 return <>{[...versions].map(v=><strong key={v} className="event-badge">{v}</strong>)}</>
}
function JournalCard({entry:e,edit,scoped,focus}:{entry:Entry;edit:(action:Action)=>void;scoped:boolean;focus?:{id:number}}){
 const [expanded,expand]=useState(false)
 const card=useRef<HTMLLIElement>(null)
 useEffect(()=>{
  if(!focus)return
  expand(true)
  const frame=requestAnimationFrame(()=>card.current?.scrollIntoView({block:'center'}))
  return ()=>cancelAnimationFrame(frame)
 },[focus])
 const long=e.body.length>600||e.body.split('\n').length>12
 return <li ref={card} className="journal-card" aria-current={focus?true:undefined}>
  <header>
   <time dateTime={e.at} title={stamp(e.at)}>{timeOf(e.at)}</time>
   {scoped&&<span className="journal-author">{e.automatic?'项目 Agent · ':''}{e.author} · {e.team?'项目共享':'仅自己'}</span>}
   {scoped&&<ReleaseLabels body={e.body}/>}
   {e.version>1&&<small>{e.managed?'已自动补充':e.automatic?'已手动编辑 · 停止补写':'已编辑'}</small>}
   <div className="journal-actions">
    {!scoped&&e.editable&&!e.idea&&!e.team&&<button className="il-icon" aria-label="存入知识库" title="存入知识库" onClick={()=>edit({entry:e,copy:true})}><BookmarkPlus size={15}/></button>}
    {e.editable&&<button className="il-icon" aria-label="编辑日志" title="编辑日志" onClick={()=>edit({entry:e})}><Pencil size={15}/></button>}
    {e.removable&&<button className="il-icon" aria-label="删除日志" title="删除日志" onClick={()=>edit({entry:e,remove:true})}><Trash2 size={15}/></button>}
   </div>
  </header>
  <div className={'journal-body'+(long&&!expanded?' journal-folded':'')} inert={long&&!expanded||undefined}>
   <Markdown journal text={e.body} credits={e.credits}/>
  </div>
  {long&&<footer>
   <button className="il-link" aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?'收起':'展开全文'}</button>
  </footer>}
 </li>
}

export function Journal({scope,changed,synced,agentPage}:Context){
 const [focus,locate]=useState<{id:number}>()
 const [page,setPage]=useState<Page>()
 const [query,search]=useState('')
 const [counter,refresh]=useState(0)
 const [editor,edit]=useState<Action>()
 const [busy,loading]=useState(true)
 const [error,warn]=useState('')
 const [flash,notify]=useState('')
 const request=useRef(0)
 const lastSync=useRef(synced)
 const [personal,setPersonal]=useState<{key:string;recent:JournalCommits}>()
 const key=scope?.access==='editor'&&page?.privateSync?scope.id+'/'+page.privateSync:''
 const verified=key&&personal?.key===key?personal.recent:undefined
 const recent=page?.recent||verified
 const entries=verified?page?.entries.map(entry=>{
  const credits=verified.commits.flatMap(c=>{
   const url='https://github.com/'+verified.repo+'/commit/'+c.sha
   return entry.body.includes(url)?[[url,c.credit]]:[]
  })
  return credits.length?{...entry,credits:Object.fromEntries(credits)}:entry
 }):page?.entries
 useEffect(()=>{
  if(!key||!scope){setPersonal(undefined);return}
  let live=true
  api<{recent?:JournalCommits}>('/api/ideas/'+scope.id+'/member-progress?page=1')
   .then(r=>{if(live)setPersonal(r.recent?{key,recent:r.recent}:undefined)})
   .catch(()=>{if(live)setPersonal(undefined)})
  return ()=>{live=false}
 },[key,scope?.id])
 useAgentPage(agentPage,agentPage&&!scope?{
  page:'journal',query,loading:busy,editing:!!editor,more:page?.more,error,
  items:(entries||[]).map(e=>({id:String(e.id),label:e.body.trim().split('\n')[0].replace(/^#+\s*/,'').slice(0,70)||'日志',hint:stamp(e.at)})),
  selected:focus?String(focus.id):undefined,
  describe(key){
   const entry=entries?.find(e=>String(e.id)===key)
   if(!entry)return
   const body=entry.body.trim()
   return stamp(entry.at)+' · 日志原文'+(body.length>460?'节选':'')+'\n'+(body.length>460?body.slice(0,300)+'\n…\n'+body.slice(-150):body)
  },
  find(text){search(text);locate(undefined)},
  open(key){
   const entry=entries?.find(e=>String(e.id)===key)
   if(!entry)return false
   locate({id:entry.id})
   return true
  },
  draft(seed){edit({seed})}
 }:null)
 const term=query.trim()
 const feed=scope?'/api/journal?idea='+scope.id:'/api/journal?scope=personal'
 async function read(after?:Entry){
  const seq=++request.current
  const params=new URLSearchParams({q:term})
  if(after){params.set('before',after.at);params.set('last',String(after.id))}
  loading(true);warn('')
  try{
   const result=await api<Page>(feed+'&'+params)
   if(seq===request.current)setPage(prev=>after&&prev?{...prev,entries:prev.entries.concat(result.entries),more:result.more}:result)
  }catch(e){if(seq===request.current)warn(e instanceof Error?e.message:'日志加载失败。')}
  finally{if(seq===request.current)loading(false)}
 }
 useEffect(()=>{
  setPage(undefined);loading(true);warn('');locate(undefined)
  const timer=window.setTimeout(()=>void read(),term?220:0)
  return ()=>{window.clearTimeout(timer);request.current++}
 },[term,scope?.id,counter])
 useEffect(()=>{
  if(editor||term)return
  let live=true
  const update=()=>{
   if(document.hidden)return
   const seq=request.current
   api<Page>(feed).then(r=>{
    if(live&&seq===request.current)setPage(prev=>{
     if(!prev||prev.entries.length<=20||!r.more)return r
     const edge=prev.entries.findIndex(e=>e.id===r.entries.at(-1)?.id)
     if(edge<0)return r
     const ids=new Set(r.entries.map(e=>e.id))
     return {...prev,members:r.members,recent:r.recent,privateSync:r.privateSync,drafts:r.drafts,entries:[...r.entries,...prev.entries.slice(edge+1).filter(e=>!ids.has(e.id))]}
    })
   }).catch(()=>{})
  }
  if(lastSync.current!==synced){lastSync.current=synced;update()}
  const timer=window.setInterval(update,30000)
  document.addEventListener('visibilitychange',update)
  return ()=>{live=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',update)}
 },[scope?.id,term,editor,synced])
 useEffect(()=>{
  if(!flash)return
  const timer=window.setTimeout(()=>notify(''),2600)
  return ()=>window.clearTimeout(timer)
 },[flash])
 function done(message:string){
  edit(undefined);notify(message);changed?.()
  if(!editor?.remove)search('')
  refresh(v=>v+1)
 }
 async function ignore(draft:Daily){
  if(!confirm('忽略这份草稿？已保存的日志不受影响。'))return
  try{
   await api('/api/drafts',{action:'ignore',id:draft.id,token:draft.token})
   done('已忽略草稿')
  }catch(e){warn(e instanceof Error?e.message:'请刷新后重试。')}
 }
 return <section className={'journal'+(scope?' journal-scoped':'')} aria-label={scope?'开发日志':'个人日志'}>
  <div className="studio-head">
   {scope?<h2 className="journal-project">开发日志</h2>:
    <div className="studio-heading journal-heading"><h1>个人日志</h1><span className="journal-private"><LockKeyhole size={14}/>仅自己可见</span></div>}
   <label className="il-search">
    <Search size={17}/><input type="search" aria-label="搜索日志" maxLength={120} value={query}
     placeholder={scope?'搜索本项目的开发日志':'搜索个人日志'} onChange={e=>search(e.target.value)}/>
    {!query&&!scope&&<kbd>/</kbd>}
   </label>
   {scope?.access!=='viewer'&&<button className="il-btn il-primary journal-new" onClick={()=>edit({})}><Plus size={17}/>写日志</button>}
  </div>
  {error&&<p role="alert" className="il-error">{error} <button className="il-link" onClick={()=>void read(page?.entries.at(-1))}>重试</button></p>}
  {scope&&page?.members&&<CurrentMembers members={page.members}/>}
  {scope&&recent&&<RecentCommits recent={recent}/>}
  {scope&&!!page?.drafts.length&&<div className="journal-inbox">
   <strong>待确认草稿 · {page.drafts.length}</strong>
   {page.drafts.map(d=><div className="journal-incoming" key={d.id}>
    <button className="il-link" onClick={()=>edit({draft:d})}><span>{d.day}　{d.title} <ReleaseLabels body={d.body}/></span>
     <Authors credits={d.credits}/><small>{d.body.split('\n\n')[1]} · 查看并编辑</small></button>
    <button className="il-link" onClick={()=>void ignore(d)}>忽略</button>
   </div>)}
  </div>}
  {page&&!page.entries.length&&!page.drafts.length&&<div className="journal-empty">
   {term?<><Search size={28}/><h2>没有找到相关日志</h2><button className="il-link" onClick={()=>search('')}>清除搜索</button></>:
    <><BookOpenText size={32}/><h2>{scope?'这个项目还没有开发日志':'写下第一条开发经验'}</h2>
     <p>{scope?'在这里回顾项目进展、实验结果和关键决策。':'记录一次排查、一个技术取舍，或一句下次想提醒自己的话。'}</p>
     {scope?.access!=='viewer'&&<button className="il-link" onClick={()=>edit({})}>开始记录 <ArrowUpRight size={15}/></button>}</>}
  </div>}
  {entries&&byDay(entries).map(([day,entries])=><section className="journal-day" key={day}>
   <Day day={day}/><ol>{entries.map(entry=><JournalCard key={entry.id} entry={entry} edit={edit} scoped={!!scope} focus={focus?.id===entry.id?focus:undefined}/>)}</ol>
  </section>)}
  {busy?<div role="status" className="journal-loading"><LoaderCircle className="il-spin" size={18}/>读取日志…</div>:
   page?.more&&!error&&<button className="il-btn journal-more" onClick={()=>void read(page.entries.at(-1))}>更早的日志</button>}
  {editor?.copy&&editor.entry?<SaveToKnowledge entry={editor.entry} close={()=>edit(undefined)}/>:
   editor&&<JournalEditor {...editor} scope={scope} close={()=>{edit(undefined);if(editor.draft)refresh(n=>n+1)}} done={done}/>}
  {flash&&<div className="il-toast" role="status"><CircleCheck size={17}/>{flash}</div>}
 </section>
}
