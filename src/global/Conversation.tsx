'use client'
import {useEffect,useRef,useState} from 'react'
import {ArrowUpRight,ChevronDown,Compass,MessageCircle,Sparkles,Trash2} from 'lucide-react'
import {localProvider,providers} from '../models'
import {titleOf} from '../knowledge/types'
import {activeChoices,recognized,selectedModel,type Controls} from './session'
import {filterNames,pageNames} from './plan'
import './conversation.css'

type Props={spirit:Controls;busy:string;ask:(text:string,force?:boolean)=>void;compact?:boolean}
export const examples={
 library:'找一下会议助手，打开第二个',journal:'查一下最近的部署记录',notes:'找出和这篇相关的笔记',
 cards:'打开第二张卡片',graph:'看看这个节点的关联笔记'
}
export function Conversation({spirit,busy,ask,compact}:Props){
 const {thread,preferences,page}=spirit
 const [settings,show]=useState(false)
 const [many,more]=useState(false)
 const view=useRef<HTMLDivElement>(null)
 const model=selectedModel(preferences)
 const enabled=recognized(spirit,preferences)
 const turns=thread.turns,last=turns.at(-1),options=activeChoices(spirit)
 const list=options?.items||[]
 const context=page?.file?titleOf(page.file.path):page?.filter&&page.filter!=='all'?filterNames[page.filter]:page?.query
 const caption=page?pageNames[page.page]+(page.editing?' · 编辑中':context?' · '+context:''):'正在切换页面'
 const count=compact&&!many?3:20
 useEffect(()=>{
  more(false)
  const frame=requestAnimationFrame(()=>{
   if(!view.current)return
   const latest=view.current.querySelector<HTMLElement>('[data-latest="true"]')
   view.current.scrollTop=compact?0:latest?.offsetTop||0
  })
  return ()=>cancelAnimationFrame(frame)
 },[last,compact])
 function toggle(){
  if(!preferences||!model){spirit.models();return}
  spirit.allow(enabled?'':preferences.revision)
  spirit.update({...thread,turns:turns.map(t=>({...t,share:undefined}))})
  show(false)
 }
 return <>
  <div className="gw-top">
   <span title={caption}><Compass size={13}/>{caption}</span>
   <button type="button" onClick={()=>show(!settings)} disabled={!!busy} aria-expanded={settings} data-active={enabled}>
    <Sparkles size={13}/>{enabled?'模型已开':'模型理解'}<ChevronDown size={12}/>
   </button>
  </div>
  {settings&&<div className="gw-settings">
   {model&&preferences?<>
    <strong>{localProvider(model.provider)?'本机':'外部'} · {providers[model.provider].title} / {model.model}</strong>
    <p>本地没听懂时，把本句、页面类型与数量、背景和雨雪档位、开启后最近 4 轮提问及模型答复交给该模型。不会自动附上文件名、笔记或日志正文。每次调用消耗 1 次额度，今日已用 {preferences.used}/{preferences.limit} 次。</p>
    <p>模型可切换页面、调整背景、查找或预填草稿。进入项目、刷新页面或清空对话会关闭此授权。</p>
   </>:<p>搜索、跳转和调整背景可以直接用。配置模型后，可让它理解更复杂的话，也可以直接提问。</p>}
   <button type="button" className="il-link" disabled={!!busy} onClick={toggle}>{enabled?'关闭模型理解':model?'本次会话开启':'配置 AI 模型'}</button>
  </div>}
  {(!compact||last||busy)&&<div ref={view} className={'gw-chat'+(compact?' gw-small':'')} aria-live="polite">
   {!compact&&!last&&<p>告诉我想做什么。比如「{examples[page?.page||'library']}」。</p>}
   {(compact?turns.slice(-1):turns).map((t,i)=><div key={i} data-latest={last===t} className="gw-turn">
    <p className="gw-user" title={t.text}>{t.text}</p>
    <p className="gw-answer">{t.model&&<small>模型 · </small>}{t.reply}</p>
   </div>)}
   {busy?<p className="gw-thinking" role="status">{busy}</p>:<>
    {last?.retry&&(enabled?<button type="button" className="il-link" onClick={()=>ask(last.text,true)}>用模型重试这句</button>:
     !settings&&<button type="button" className="il-link" onClick={()=>show(true)}>{model?'查看模型授权':'如何配置模型'}</button>)}
    {list.length>0&&<div className="gw-choices" role="group" aria-label="当前候选">
     {list.slice(0,count).map((item,i)=><button key={item.id} type="button" title={item.label+(item.hint?' · '+item.hint:'')} aria-current={options?.cursor===i?true:undefined} onClick={()=>ask('打开第'+(i+1)+'个')}>
      <span>{i+1}</span><b>{item.label}</b>{item.hint&&<small>{item.hint}</small>}<ArrowUpRight size={13}/>
     </button>)}
     {list.length>count&&(count===3?<button type="button" className="gw-more" onClick={()=>more(true)}>展开候选 · 共 {list.length} 项</button>:<small>仅列前 20 项，也可以说「打开第 21 个」。</small>)}
    </div>}
   </>}
  </div>}
  {!compact&&<div className="gw-history"><span><MessageCircle size={14}/>本次对话 · 最多保留 12 轮</span>
   <button type="button" className="il-link" onClick={()=>ask('清空对话')} disabled={!!busy||!turns.length&&!enabled}><Trash2 size={14}/>清空对话</button></div>}
 </>
}
