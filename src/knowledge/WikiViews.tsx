'use client'
import {useEffect,useState} from 'react'
import {ArrowLeft,ArrowRight,ArrowUpRight,BookOpen,CheckCheck,History,LoaderCircle,Search,Undo2} from 'lucide-react'
import {Failure,message,request,type Navigate} from './common'
import {titleOf,type FileRef} from './types'
import type {Topics,TopicPage,WikiHealth,WikiRun} from './wikiTypes'

function Pager({page,set,more}:{page:number;set:(n:number)=>void;more:boolean}){
 if(!page&&!more)return null
 return <div className="kb-actions"><button className="il-icon" disabled={!page} aria-label="上一页" onClick={()=>set(page-1)}><ArrowLeft size={15}/></button>
  {page+1}<button className="il-icon" disabled={!more} aria-label="下一页" onClick={()=>set(page+1)}><ArrowRight size={15}/></button></div>
}
export function TopicView({initial,open,revision}:{initial:string;open:Navigate;revision:string}){
 const [query,type]=useState(''),[key,choose]=useState(initial),[label,title]=useState(initial)
 const [page,setPage]=useState(0),[index,setIndex]=useState<Topics|null>(null),[topic,show]=useState<TopicPage|null>(null)
 const [error,fail]=useState('')
 useEffect(()=>{
  let active=true
  setIndex(null);show(null);fail('')
  const timer=setTimeout(async()=>{
   try{
    if(key){
     const data=await request<TopicPage>('wiki-topic',{key,page})
     if(active)show(data)
    }else{
     const data=await request<Topics>('wiki-topics',{query,page})
     if(active)setIndex(data)
    }
   }catch(e){if(active)fail(message(e))}
  },query&&!key?160:0)
  return ()=>{active=false;clearTimeout(timer)}
 },[key,page,query,revision])
 return <div className="kw-view">
  {key?<div className="kb-row"><h3><BookOpen size={17}/>{label}</h3><button className="il-link" onClick={()=>{choose('');setPage(0)}}><ArrowLeft size={15}/>全部主题</button></div>:
   <div className="kb-search"><Search size={15}/><input aria-label="搜索主题" placeholder="搜索知识主题" value={query} maxLength={96} onChange={e=>{type(e.target.value);setPage(0)}}/></div>}
  <Failure text={error}/>
  {!index&&!topic&&!error&&<LoaderCircle className="il-spin" size={20}/>}
  {index&&<>
   <div className="kw-topic-grid">{index.items.map(t=><button key={t.key} onClick={()=>{choose(t.key);title(t.name);setPage(0)}}>
    <BookOpen size={17}/><strong>{t.name}</strong><small>{t.n} 篇</small><ArrowUpRight size={14}/>
   </button>)}</div>
   {!index.items.length&&<p className="kb-hint">{query?'没有找到匹配的主题。':'整理第一批笔记后，相关要点会在这里按主题汇集。'}</p>}
   <Pager page={page} set={setPage} more={index.more}/>
  </>}
  {topic&&<>
   {topic.items.map(item=><article key={item.id} className="kw-source">
    <button className="kb-wiki" title={item.path} onClick={()=>open(item)}>{titleOf(item.path)}<ArrowUpRight size={14}/></button>
    <p>{item.point}</p><blockquote>{item.evidence}</blockquote>
    <small>{item.category} · {item.path}</small>
   </article>)}
   {!topic.items.length&&<p className="kb-hint">资料已更新，这个主题暂时没有来源。</p>}
   <Pager page={page} set={setPage} more={topic.more}/>
  </>}
 </div>
}
export function Health({open,revision}:{open:Navigate;revision:string}){
 const [data,show]=useState<WikiHealth|null>(null),[error,fail]=useState('')
 useEffect(()=>{
  let active=true
  request<WikiHealth>('wiki-lint',{}).then(r=>{if(active)show(r)}).catch(e=>{if(active)fail(message(e))})
  return ()=>{active=false}
 },[revision])
 const to=(f:FileRef)=><button className="kb-wiki" onClick={()=>open(f)}>{f.path}<ArrowUpRight size={14}/></button>
 return <div className="kw-view">
  <p className="kb-hint">检查整个个人库的链接和已有 AI 判断，不额外调用模型。需要核实的记录由你决定如何处理。</p>
  <Failure text={error}/>
  {!data&&!error&&<LoaderCircle className="il-spin" size={19}/>}
  {data&&<>
   <section className="kw-check"><h3>待核实的关系 <small>{data.review.length}</small></h3>
    {data.review.map((f,i)=><div key={i}>{to(f)}<p>{f.label} · {f.other}</p><p>{f.reason}</p></div>)}
    {!data.review.length&&<p><CheckCheck size={14}/> 已整理资料中暂无标记的重复或分歧。</p>}</section>
   <section className="kw-check"><h3>未解析的双链 <small>{data.missing.length}</small></h3>
    {data.missing.map((f,i)=><div key={i}>{to(f)}<p>找不到唯一的「{f.issue}」</p></div>)}
    {!data.missing.length&&<p><CheckCheck size={14}/> 没有未解析的双链。</p>}</section>
   <section className="kw-check"><h3>还没有关联的笔记 <small>{data.orphans.length}</small></h3>
    {data.orphans.map(f=><div key={f.id}>{to(f)}</div>)}
    {!data.orphans.length&&<p>暂时没有孤立笔记。</p>}</section>
   {data.more&&<p className="kb-hint">每类最多列出最近 20 项。</p>}
  </>}
 </div>
}
export function Runs({runs,undo,locked}:{runs:WikiRun[];undo:(id:string)=>void;locked:boolean}){
 return <div className="kw-view">
  <p className="kb-hint">最近 24 次成功整理。撤销会移除该批次仍有效的知识卡和关联，并暂停自动整理。手写内容和双链保留。</p>
  {runs.map(run=><section key={run.id} className="kw-run">
   <div className="kb-row">
    <strong><History size={15}/> {run.origin?{daily:'每日定时',save:'保存后整理',manual:'手动整理',command:'全局指令'}[run.origin]:run.automatic?'自动整理':'手动整理'} · {run.notes} 篇 · {run.edges} 条关联</strong>
    {run.undone?<small>已撤销</small>:!run.remaining?<small>已失效</small>:
     <button className="il-link" disabled={locked} onClick={()=>undo(run.id)}><Undo2 size={14}/>撤销本批</button>}
   </div>
   <small>{new Date(run.at).toLocaleString('zh-CN')} · {run.model}</small>
   <p>Skills · {run.skills.join(' / ')}</p>
  </section>)}
  {!runs.length&&<p className="kb-hint">还没有整理记录。</p>}
 </div>
}
