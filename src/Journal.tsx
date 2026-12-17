'use client'

import {useEffect,useRef,useState} from 'react'
import {ArrowUpRight,BookOpenText,Check,CircleCheck,Eye,Link2,LoaderCircle,Pencil,Plus,Search,Trash2} from 'lucide-react'
import {api} from './client'
import {Markdown} from './Markdown'
import {Sheet,useTask} from './WorkspaceEditors'
import {byDay,localMinute,toInstant} from './journalTime'
import type {Idea} from './types'
import './journal.css'

type Entry={id:number;at:string;body:string;version:number;author:string;idea:number|null;title:string|null;editable:boolean;removable:boolean}
type Page={entries:Entry[];more:boolean}
type Context={ideas:Idea[];scope?:Idea}
type Action={entry?:Entry;remove?:boolean}
const timeOf=(at:string)=>localMinute(new Date(at)).slice(11)
const stamp=(at:string)=>localMinute(new Date(at)).replace('T',' ')

function JournalEditor({ideas,scope,entry,remove,close,done}:Context&Action&{close:()=>void;done:(message:string)=>void}){
 const task=useTask()
 const [at,setAt]=useState(()=>localMinute(entry?new Date(entry.at):new Date()))
 const [idea,associate]=useState(entry?.idea??scope?.id??null)
 const [body,write]=useState(entry?.body||'')
 const [preview,show]=useState(false)
 function submit(){
  void task.run(async()=>{
   if(remove&&entry){
    await api('/api/journal/'+entry.id+'/delete',{confirmId:entry.id,version:entry.version})
    done('日志已删除')
    return
   }
   if(!body.trim())throw new Error('请先写下日志内容。')
   const instant=toInstant(at,entry?.at)
   await api('/api/journal'+(entry?'/'+entry.id:''),{body,at:instant,idea,version:entry?.version})
   done('已保存到 '+stamp(instant))
  })
 }
 if(remove&&entry)return <Sheet compact title="删除这条日志？" close={close} busy={task.busy} error={task.error}
  footer={<>
   <button type="button" className="il-btn" onClick={close}>取消</button>
   <button type="button" className="il-btn il-warning" onClick={submit}><Trash2 size={15}/>确认删除</button>
  </>}>
  <div className="il-delete-copy">
   <p>{stamp(entry.at)}　{entry.author}</p><p className="journal-sample">{entry.body.slice(0,120)}{entry.body.length>120?'…':''}</p>
   <strong>删除后无法恢复。</strong>关联的创意和实践记录会保留。
  </div>
 </Sheet>
 return <Sheet wide title={entry?'编辑开发日志':'写开发日志'} close={close} busy={task.busy} error={task.error} submit={submit}
  footer={<>
   <button type="button" className="il-link" onClick={()=>show(!preview)} disabled={!body.trim()}><Eye size={16}/>{preview?'继续编辑':'预览'}</button>
   <button type="submit" className="il-btn il-primary" disabled={!body.trim()}><Check size={16}/>保存日志</button>
  </>}>
  <div className="journal-fields">
   <label>日志时间<input type="datetime-local" required value={at} min="0001-01-01T00:00" max="9999-12-31T23:59" onChange={e=>setAt(e.target.value)}/></label>
   {scope?<label>关联创意<input readOnly value={scope.title}/></label>:
    <label>关联创意<select value={idea??''} onChange={e=>associate(Number(e.target.value)||null)}>
     <option value="">不关联创意</option>
     {ideas.map(i=><option key={i.id} value={i.id}>{i.title}{i.archived?'（已归档）':''}</option>)}
    </select></label>}
  </div>
  {preview?<div className="journal-body journal-preview"><Markdown text={body}/></div>:
   <label>日志内容<textarea autoFocus required rows={9} maxLength={12000} value={body}
    onChange={e=>write(e.target.value)} onKeyDown={e=>{
     if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form?.requestSubmit()}
    }} placeholder="今天解决了什么问题？试过哪些方法？下次会怎么做？"/></label>}
  <p className="il-hint">支持 Markdown。仅你的账号可见，不会发布到作品集。时间按本机时区显示。</p>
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
function JournalCard({entry:e,edit,scoped}:{entry:Entry;edit:(action:Action)=>void;scoped:boolean}){
 const [expanded,expand]=useState(false)
 const long=e.body.length>600||e.body.split('\n').length>12
 return <li className="journal-card">
  <header>
   <time dateTime={e.at} title={stamp(e.at)}>{timeOf(e.at)}</time>
   <span className="journal-author">{e.author}</span>
   {e.version>1&&<small>已编辑</small>}
   <div className="journal-actions">
    {e.editable&&<button className="il-icon" aria-label="编辑日志" title="编辑日志" onClick={()=>edit({entry:e})}><Pencil size={15}/></button>}
    {e.removable&&<button className="il-icon" aria-label="删除日志" title="删除日志" onClick={()=>edit({entry:e,remove:true})}><Trash2 size={15}/></button>}
   </div>
  </header>
  <div className={'journal-body'+(long&&!expanded?' journal-folded':'')} inert={long&&!expanded||undefined}>
   <Markdown text={e.body}/>
  </div>
  {(long||(!scoped&&e.idea))&&<footer>
   {!scoped&&e.idea&&<a href={'#idea/'+e.idea}><Link2 size={14}/><span>{e.title}</span><ArrowUpRight size={13}/></a>}
   {long&&<button className="il-link" aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?'收起':'展开全文'}</button>}
  </footer>}
 </li>
}

export function Journal({ideas,scope}:Context){
 const [page,setPage]=useState<Page>()
 const [query,search]=useState('')
 const [counter,refresh]=useState(0)
 const [editor,edit]=useState<Action>()
 const [busy,loading]=useState(true)
 const [error,warn]=useState('')
 const [flash,notify]=useState('')
 const request=useRef(0)
 const term=query.trim()
 async function read(after?:Entry){
  const seq=++request.current
  const params=new URLSearchParams({q:term})
  if(scope)params.set('idea',String(scope.id))
  if(after){params.set('before',after.at);params.set('last',String(after.id))}
  loading(true);warn('')
  try{
   const result=await api<Page>('/api/journal?'+params)
   if(seq===request.current)setPage(prev=>after&&prev?{entries:prev.entries.concat(result.entries),more:result.more}:result)
  }catch(e){if(seq===request.current)warn(e instanceof Error?e.message:'日志加载失败。')}
  finally{if(seq===request.current)loading(false)}
 }
 useEffect(()=>{
  setPage(undefined);loading(true);warn('')
  const timer=window.setTimeout(()=>void read(),term?220:0)
  return ()=>{window.clearTimeout(timer);request.current++}
 },[term,scope?.id,counter])
 useEffect(()=>{
  if(!flash)return
  const timer=window.setTimeout(()=>notify(''),2600)
  return ()=>window.clearTimeout(timer)
 },[flash])
 function done(message:string){
  edit(undefined);notify(message)
  if(!editor?.remove)search('')
  refresh(v=>v+1)
 }
 return <section className={'journal'+(scope?' journal-scoped':'')} aria-label="开发日志">
  <div className="studio-head">
   {!scope?<div className="studio-heading"><h1>开发日志</h1></div>:<a className="il-link journal-all" href="#journal">全部日志 <ArrowUpRight size={14}/></a>}
   <label className="il-search">
    <Search size={17}/><input type="search" aria-label="搜索日志" maxLength={120} value={query}
     placeholder={scope?'搜索当前创意的日志':'搜索日志或创意'} onChange={e=>search(e.target.value)}/>
    {!query&&!scope&&<kbd>/</kbd>}
   </label>
   <button className="il-btn il-primary journal-new" onClick={()=>edit({})}><Plus size={17}/>写日志</button>
  </div>
  {error&&<p role="alert" className="il-error">{error} <button className="il-link" onClick={()=>void read(page?.entries.at(-1))}>重试</button></p>}
  {page&&!page.entries.length&&<div className="journal-empty">
   {term?<><Search size={28}/><h2>没有找到相关日志</h2><button className="il-link" onClick={()=>search('')}>清除搜索</button></>:
    <><BookOpenText size={32}/><h2>{scope?'为这个创意写下第一条日志':'写下第一条开发经验'}</h2>
     <p>记录一次排查、一个技术取舍，或一句下次想提醒自己的话。</p>
     <button className="il-link" onClick={()=>edit({})}>开始记录 <ArrowUpRight size={15}/></button></>}
  </div>}
  {page&&byDay(page.entries).map(([day,entries])=><section className="journal-day" key={day}>
   <Day day={day}/><ol>{entries.map(entry=><JournalCard key={entry.id} entry={entry} edit={edit} scoped={!!scope}/>)}</ol>
  </section>)}
  {busy?<div role="status" className="journal-loading"><LoaderCircle className="il-spin" size={18}/>读取日志…</div>:
   page?.more&&!error&&<button className="il-btn journal-more" onClick={()=>void read(page.entries.at(-1))}>更早的日志</button>}
  {editor&&<JournalEditor {...editor} ideas={ideas} scope={scope} close={()=>edit(undefined)} done={done}/>}
  {flash&&<div className="il-toast" role="status"><CircleCheck size={17}/>{flash}</div>}
 </section>
}
