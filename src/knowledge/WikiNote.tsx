'use client'
import {useState} from 'react'
import {Sparkles,ArrowUpRight,ChevronRight,Unlink2} from 'lucide-react'
import {type Navigate,request,Failure,message} from './common'
import {titleOf} from './types'
import type {NoteWiki} from './wikiTypes'
import './wiki.css'

export default function WikiNote({wiki,showAgent,changed,open,cards}:{wiki:NoteWiki;showAgent:(key?:string)=>void;changed:()=>void;open:Navigate;cards:()=>void}){
 const [error,fail]=useState(''),[busy,wait]=useState(false)
 const [expanded,expand]=useState(false)
 const {card,links}=wiki
 const units=card?.digest?.units||[]
 const preview=units.length>3?[units[0],units[Math.floor(units.length/2)],units[units.length-1]]:units
 async function unlink(edge:string){
  if(!window.confirm('移除这条 AI 关联？两篇笔记和手动双链都会保留。'))return
  wait(true);fail('')
  try{await request('wiki-unlink',{edge});changed()}catch(e){fail(message(e))}finally{wait(false)}
 }
 return <section className="kw-note" aria-label="AI 整理结果">
  <div className="kb-row">
   <strong className="kb-ai-label"><Sparkles size={15}/>{card?'AI 知识卡':'AI 关联'} {card&&<small>{card.category} · {card.digest?'全文精读 '+card.digest.parts+' / '+card.digest.parts+' 段 · '+card.digest.characters.toLocaleString()+' 字符':'旧版节选，尚未精读全文'}</small>}</strong>
   <button className="il-link" onClick={()=>showAgent()}>管理<ChevronRight size={14}/></button>
  </div>
  {card&&<>
   <p className="kw-summary">{card.summary}</p>
   {card.digest&&<div className="kw-facts">
    {card.digest.sections&&<details className="kw-sections">
     <summary>分段阅读记录 · {card.digest.sections.length} 段</summary>
     {card.digest.sections.map(s=><div key={s.part}>
      <small>第 {s.part} 段 · {s.count} 张卡片</small><p>{s.summary}</p>
     </div>)}
    </details>}
    {preview.map((fact,i)=><details key={i}>
     <summary>{card.digest!.parts>1?'第 '+fact.part+' 段 · ':''}{fact.title}</summary>
     <p>{fact.point}</p><blockquote>{fact.evidence}</blockquote>
     <small>第 {fact.part} 段 · 原稿第 {fact.line} 行</small>
    </details>)}
    <button className="il-link" onClick={cards}>全部 {card.digest.units.length} 张知识卡 <ChevronRight size={14}/></button>
   </div>}
   <div className="kb-controls kw-tags">{card.topics.map(t=><button key={t.key} onClick={()=>showAgent(t.key)} title={t.point}>{t.name}<ArrowUpRight size={13}/></button>)}
    {card.tags.map(t=><span key={t}>#{t}</span>)}</div>
   <details className="kw-evidence"><summary>查看原文依据</summary><blockquote>{card.evidence}</blockquote></details>
  </>}
  {!!links.length&&<div className="kw-links">
   {links.slice(0,expanded?links.length:3).map(l=><div className="kw-link" key={l.edge}>
    <div className="kb-row">
     <button className="kw-to" title={l.path} onClick={()=>open(l)}><small>{l.incoming?'来自 · ':''}{l.label}</small>{titleOf(l.path)}<ArrowUpRight size={15}/></button>
     <button className="il-icon" title="移除 AI 关联" aria-label={'移除与 '+l.path+' 的 AI 关联'} disabled={busy} onClick={()=>void unlink(l.edge)}><Unlink2 size={14}/></button>
    </div>
    <details className="kw-evidence"><summary>{l.reason}</summary>
     <blockquote>本篇 · {l.sourceQuote}</blockquote><blockquote>{titleOf(l.path)} · {l.quote}</blockquote>
    </details>
   </div>)}
   {links.length>3&&<button className="il-link" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
    {expanded?'收起关联':'再看 '+(links.length-3)+' 条关联'}
   </button>}
  </div>}
  <Failure text={error}/>
 </section>
}
