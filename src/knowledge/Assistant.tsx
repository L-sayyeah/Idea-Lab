'use client'
import {useState,type FormEvent} from 'react'
import {ArrowUpRight,Bot,LoaderCircle,Search} from 'lucide-react'
import {localProvider,providers,type Preferences} from '../models'
import {Failure,message,Modal,request,type Navigate} from './common'
import type {Snippet} from './types'

type Result={matches:Snippet[];preferences:Preferences}
type Answer={answer:string;model:string;sources:string[]}
export default function Assistant({close,open,models}:{close:()=>void;open:Navigate;models:()=>void}){
 const [text,type]=useState(''),[working,wait]=useState(''),[error,fail]=useState('')
 const [result,show]=useState<Result|null>(null),[answer,setAnswer]=useState<Answer|null>(null)
 const [picked,choose]=useState<string[]>([]),[consent,agree]=useState(false)
 const prefs=result?.preferences,provider=prefs?.active,model=prefs?.items.find(f=>f.provider===provider)
 const available=!!model&&!prefs?.legacy&&!!provider
 async function find(event:FormEvent){
  event.preventDefault()
  show(null);setAnswer(null);choose([]);agree(false);wait('search');fail('')
  try{show(await request<Result>('retrieve',{question:text.trim()}))}
  catch(e){fail(message(e))}finally{wait('')}
 }
 async function ask(){
  if(!result||!consent)return
  const sources=result.matches.filter(r=>picked.includes(r.id)).map(({id,version})=>({id,version}))
  wait('answer');fail('');setAnswer(null)
  try{setAnswer(await request<Answer>('answer',{question:text.trim(),sources,consent,revision:result.preferences.revision}))}
  catch(e){fail(message(e))}finally{wait('');agree(false)}
 }
 return <Modal title="AI 检索" close={close} wide locked={working==='answer'}>
  <p className="kb-hint">先在自己的笔记中查找关键词。检索不调用模型，也不会读取其他账号或项目的资料。</p>
  <form className="kb-query" onSubmit={find}>
   <input autoFocus value={text} disabled={!!working} onChange={e=>{type(e.target.value);show(null);setAnswer(null);agree(false);fail('')}}
    aria-label="知识库问题" maxLength={240} placeholder="例如，访谈时如何确认行动项？"/>
   <button className="il-btn il-primary" disabled={!text.trim()||!!working}>{working==='search'?<LoaderCircle size={15} className="il-spin"/>:<Search size={15}/>}检索</button>
  </form>
  <Failure text={error}/>
  {answer&&<div className="kb-answer" role="status">
   <h3><Bot size={17}/>{answer.model}</h3><p>{answer.answer}</p>
   {answer.sources.map((id,i)=>{
    const doc=result!.matches.find(f=>f.id===id)!
    return <button className="kb-wiki" key={id} onClick={()=>open({...doc,kind:'md'})}>[{i+1}] {doc.path}<ArrowUpRight size={13}/></button>
   })}
  </div>}
  {result&&!result.matches.length&&<p className="kb-hint">没有找到相关笔记。试试具体的标题或关键词。</p>}
  {result&&!!result.matches.length&&<>
   <p className="kb-hint">{result.matches.length} 条候选摘录 · 勾选本次要发送的内容</p>
   <div className="kb-matches">{result.matches.map(item=><section key={item.id}>
    <div className="kb-row"><label className="kb-check"><input type="checkbox" disabled={!!working} checked={picked.includes(item.id)}
     onChange={e=>{choose(e.target.checked?[...picked,item.id]:picked.filter(id=>id!==item.id));agree(false)}}/>{item.path}</label>
     <button className="il-icon" aria-label={'打开 '+item.path} disabled={!!working} onClick={()=>open({...item,kind:'md'})}><ArrowUpRight size={16}/></button>
    </div><p>{item.excerpt}</p>
   </section>)}</div>
   {available?<div className="kb-block">
    <p>本次使用{localProvider(provider)?'本机模型':'外部服务'} · {providers[provider].title} / {model.model} · {new URL(model.base).host}</p>
    <label className="kb-check"><input type="checkbox" checked={consent} disabled={!picked.length||!!working} onChange={e=>agree(e.target.checked)}/>
     同意仅将本次问题及选中的 {picked.length} 个文件名和上方摘录发给该模型</label>
    <div className="kb-actions"><button className="il-btn il-primary" disabled={!picked.length||!!working||!consent} onClick={ask}>
     {working==='answer'?<><LoaderCircle className="il-spin" size={16}/>正在回答</>:<><Bot size={16}/>生成回答</>}
    </button></div>
   </div>:<div className="kb-actions"><p className="kb-hint">保存一个模型后可根据摘录生成回答。</p><button className="il-btn" onClick={()=>{close();models()}}>配置模型</button></div>}
  </>}
 </Modal>
}
