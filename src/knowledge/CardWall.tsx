'use client'
import {useEffect,useState} from 'react'
import {ArrowLeft,ArrowRight,ArrowUpRight,BookOpen,ChevronRight,FileText,Layers3,LoaderCircle,Network,Plus,Quote,Search,Sparkles,X} from 'lucide-react'
import {Failure,Modal,request,message,type Navigate} from './common'
import {titleOf,type FileRef,type Note} from './types'
import type {AtlasCard,CardPage} from './atlasTypes'
import {useAgentPage,type KnowledgeTools} from '../global/page'
import './cards.css'

type Props={actions:KnowledgeTools;open:Navigate;agent?:(()=>void);rev:number;graph?:(f:FileRef)=>void;target:FileRef|null;clear:()=>void;create:()=>void}
const options=[['','全部'],['ai','AI 精读'],['local','原文摘录'],['legacy','旧版待精读']] as const
type Origin=typeof options[number][0]
const source=(c:AtlasCard)=>c.origin==='ai'?'AI 精读':c.origin==='legacy'?'原文 · 待升级':'原文摘录'
export function CardDetails({card,open,graph,close}:{card:AtlasCard;open:Navigate;graph?:Props['graph'];close:()=>void}){
 const [note,show]=useState<Note|null>(null),[error,fail]=useState('')
 useEffect(()=>{
  let alive=true
  request<Note>('open',{id:card.file.id}).then(n=>{if(alive)show(n)}).catch(e=>{if(alive)fail(message(e))})
  return ()=>{alive=false}
 },[card.file.id])
 const evidence=card.origin==='ai'?card.evidence:card.point
 const body=note?.body.normalize('NFC')||''
 const raw=body.replace(/\s+/g,' ')
 const from=body.split('\n',Math.max(0,card.line-1)).join('\n').replace(/\s+/g,' ').length
 const at=raw.indexOf(evidence,from)
 return <Modal title={source(card)} close={close} wide>
  <section className="kc-detail">
   <div className="kc-tagline"><FileText size={15}/>{card.file.path}</div>
   <h3>{card.title}</h3>
   <p>{card.point}</p>
   {card.tags.length>0&&<div className="kc-tags">{card.tags.map(tag=><span key={tag}>#{tag}</span>)}</div>}
   <h4><Quote size={15}/>原文上下文 <small>第 {card.line} 行{card.section?' · '+card.section:''}</small></h4>
   <Failure text={error}/>
   {!note&&!error&&<LoaderCircle size={16} className="il-spin"/>}
   {note&&(at>=0?<blockquote>{at>150?'…':''}{raw.slice(Math.max(0,at-150),at)}
    <mark>{evidence}</mark>{raw.slice(at+evidence.length,at+evidence.length+200)}{raw.length>at+evidence.length+200?'…':''}</blockquote>:
    <p className="kb-hint">原稿可能已更新，当前无法定位这段引文。请重新打开卡片。</p>)}
   <div className="kb-row kc-bottom">
    {graph&&<button className="il-link" onClick={()=>graph(card.file)}><Network size={15}/>在图谱中查看</button>}
    <button className="il-btn il-primary" onClick={()=>{close();open(card.file)}}>打开原笔记<ArrowUpRight size={15}/></button>
   </div>
  </section>
 </Modal>
}
export default function CardWall({actions,target,clear,agent,open,graph,create,rev}:Props){
 const [query,search]=useState(''),[origin,pick]=useState<Origin>(''),[page,turn]=useState(0)
 const [result,set]=useState<CardPage|null>(null),[error,fail]=useState(''),[busy,wait]=useState(true)
 const [detail,inspect]=useState<AtlasCard|null>(null)
 useEffect(()=>{turn(0);pick('');search('');inspect(null)},[target?.id])
 useEffect(()=>{
  let alive=true
  wait(true);fail('')
  const timer=setTimeout(async()=>{
   try{
    const data=await request<CardPage>('cards',{page,query,origin,id:target?.id})
    if(!alive)return
    if(!data.items.length&&page>0)turn(0)
    else set(data)
   }catch(e){if(alive)fail(message(e))}
   finally{if(alive)wait(false)}
  },query?150:0)
  return ()=>{alive=false;clearTimeout(timer)}
 },[query,page,origin,rev,target?.id])
 function reset(){turn(0);pick('');search('');clear()}
 const cards=result?.items||[]
 useAgentPage(actions.slot,{
  page:'cards',query,loading:busy,editing:!!detail,error,more:result?.more,
  file:target,knowledge:actions,
  items:cards.map(c=>({id:c.key,label:c.title,hint:titleOf(c.file.path)})),
  describe(key){
   const card=cards.find(c=>c.key===key)
   return card&&[card.title,card.point,titleOf(card.file.path)+' · 第 '+card.line+' 行'].join('\n')
  },
  find(text){search(text);turn(0)},
  open(id){
   const card=cards.find(c=>c.key===id)
   if(!card)return false
   inspect(card)
   return true
  }
 })
 const narrowed=!!origin||!!query||!!target
 return <section className="kc-wall" aria-label="知识卡片列表">
  <header className="kb-row kc-top">
   <div className="kb-controls">
    {options.map(([key,label])=>key==='legacy'&&!result?.legacy&&origin!==key?null:
     <button key={key} className="kb-pill" aria-pressed={origin===key} onClick={()=>{pick(key);turn(0)}}>
      {key==='ai'&&<Sparkles size={14}/>}{label} <span>{result?key?result[key]:result.ai+result.local+result.legacy:'…'}</span>
     </button>)}
   </div>
   <div className="kb-search"><Search size={15}/><input aria-label="搜索知识卡片" placeholder="搜索观点、引文、标签" value={query} maxLength={120}
    onChange={e=>{search(e.target.value);turn(0)}}/>{query&&<button aria-label="清空卡片搜索" onClick={()=>{search('');turn(0)}}><X size={14}/></button>}</div>
  </header>
  {target&&<button className="kc-scope" onClick={reset}><FileText size={14}/>{target.path}<X size={14}/></button>}
  <div className="kb-row kc-desc">
   <span>{busy?'正在读取卡片…':origin==='ai'?'每张精读卡都能打开对应的原文依据。':'按原文小节自动摘录，完成 AI 精读后展示逐条知识点。'}</span>
   {agent&&<button className="il-link kb-ai-label" onClick={agent}><Sparkles size={14}/>全文精读设置<ChevronRight size={14}/></button>}
  </div>
  <Failure text={error}/>
  {!result&&busy?<div className="kb-loading"><LoaderCircle size={17} className="il-spin"/>正在整理视图…</div>:
   cards.length?<div className="kc-grid">{cards.map((c,i)=>{
    const ai=c.origin==='ai',where=titleOf(c.file.path)
    return <button key={c.key} className={'kc-card '+(ai?'kc-ai':'kc-raw')} onClick={()=>inspect(c)} aria-label={c.title+' · '+where}>
     <span className="kc-kicker"><span>{ai?<Sparkles size={14}/>:<BookOpen size={14}/>}{source(c)}</span>
      <small>{ai?c.category+' · ':''}{String(page*24+i+1).padStart(2,'0')}</small></span>
     <strong>{c.title}</strong>
     <span className="kc-point">{c.point}</span>
     {c.evidence!==c.point&&<span className="kc-proof"><Quote size={13}/><span>{c.evidence}</span></span>}
     {c.tags.length>0&&<span className="kc-tags">{c.tags.slice(0,3).map(t=><span key={t}>#{t}</span>)}</span>}
     <span className="kc-foot"><FileText size={14}/><span title={c.file.path}>{where}</span>
      <small>{ai&&c.parts>1?'第 '+c.part+' 段':'第 '+c.line+' 行'}</small><ArrowUpRight size={14}/></span>
    </button>
   })}</div>:!busy&&!error&&<div className="kc-empty">
    <Layers3 size={36} strokeWidth={1.3}/><h3>{narrowed?'这个范围内还没有卡片':'写下第一篇有正文的笔记'}</h3>
    <p>{origin==='ai'?'授权知识 Agent 精读后，带有证据的观点会出现在这里。':'有内容的小节会自动生成原文卡片。'}</p>
    <button className="il-btn" onClick={narrowed?reset:create}>{narrowed?<ArrowLeft size={15}/>:<Plus size={15}/>}{narrowed?'查看全部卡片':'写一篇笔记'}</button>
   </div>}
  {(page>0||result?.more)&&<div className="kb-actions"><button className="il-icon" aria-label="上一页卡片" disabled={!page||busy} onClick={()=>turn(page-1)}><ArrowLeft size={15}/></button>
   {page+1} / {Math.ceil((result?.total||1)/24)}
   <button className="il-icon" aria-label="下一页卡片" disabled={!result?.more||busy} onClick={()=>turn(page+1)}><ArrowRight size={15}/></button></div>}
  {detail&&<CardDetails card={detail} open={open} graph={graph} close={()=>inspect(null)}/>}
 </section>
}
