'use client'
import {useLayoutEffect,useRef,type ReactNode} from 'react'
import {ArrowUpRight,LockKeyhole,Orbit} from 'lucide-react'
import type {AgentStatus,AgentTurn} from './projectAgent'
import type {Idea} from './types'
import './agentChat.css'

type ThreadProps={
 idea:Idea;status:AgentStatus;outgoing:string;choose:(s:string)=>void
 renderReply:(turn:AgentTurn)=>ReactNode;composer:ReactNode;notice:ReactNode
}
const stamp=(s:string)=>new Date(s).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
export function Conversation({idea,status,outgoing,choose,renderReply,composer,notice}:ThreadProps){
 const log=useRef<HTMLDivElement>(null)
 const {turns,brief}=status
 const latest=turns.at(-1)?.id
 useLayoutEffect(()=>{
  const holder=log.current
  if(!holder)return
  function reveal(){
   if(!holder)return
   const last=holder.querySelector<HTMLElement>('.pa-turn:last-of-type')
   const question=last?.querySelector<HTMLElement>('.pa-question')
   const offset=Math.max(0,(question?.offsetHeight||0)-holder.clientHeight*.36)
   holder.scrollTop=last?Math.max(0,last.offsetTop+offset-12):0
  }
  reveal()
  // Recheck once the transcript layout settles after route changes.
  const frame=requestAnimationFrame(reveal)
  return ()=>cancelAnimationFrame(frame)
 },[latest,outgoing])
 const plan=brief?.plan[0]?.title
 const prompts=['我的待办有哪些？','今天有哪些进展？','下一步优先做什么？']
 if(brief?.improvements.length)prompts.push('把第一条改进建议转成任务')
 return <div className="pa-conversation">
  <div className="pa-chat" ref={log} role="log" aria-label="对话记录" aria-live="polite" aria-relevant="additions">
   <p className="pa-chat-private"><LockKeyhole size={12}/>仅自己可见 · 保留最近 24 轮</p>
   {!turns.length&&!outgoing&&<div className="pa-welcome">
    <span className="pa-welcome-mark"><Orbit size={30} strokeWidth={1.5}/></span>
    <h3>{idea.archived?'项目已归档':'想一起看看什么？'}</h3>
    <p>{idea.archived?'这个项目还没有对话。':plan?'当前建议 · '+plan:'可以一起梳理项目进展、讨论创意，或起草一项任务。'}</p>
    {!idea.archived&&<div>{prompts.map(s=><button key={s} type="button" onClick={()=>choose(s)}>{s}<ArrowUpRight size={15}/></button>)}</div>}
   </div>}
   {turns.map(t=><article key={t.id} className="pa-turn">
    <p className="pa-question" aria-label="我的消息">{t.question}</p>
    <div className="pa-speaker"><Orbit size={16}/><b>项目 Agent</b><span>{t.reply.engine}</span><time dateTime={t.at}>{stamp(t.at)}</time></div>
    <div className="pa-reply">{renderReply(t)}</div>
   </article>)}
   {outgoing&&<article className="pa-turn">
    <p className="pa-question" aria-label="我的消息">{outgoing}</p>
    <div className="pa-speaker" role="status"><Orbit size={16}/><b>项目 Agent</b>正在查阅项目资料<span className="pa-thinking" aria-hidden="true"><i/><i/><i/></span></div>
   </article>}
  </div>
  {notice}
  {composer}
 </div>
}
