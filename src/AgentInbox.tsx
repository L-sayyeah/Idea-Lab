'use client'
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react'
import {api} from './client'
import type {AgentNotice,AgentStatus} from './projectAgent'

type Inbox={items:AgentNotice[];refresh:()=>Promise<void>;mark:(idea:number,id:number)=>Promise<void>}
const agentInbox=createContext<Inbox|null>(null)
export function useAgentInbox(){
 const inbox=useContext(agentInbox)
 if(!inbox)throw new Error('项目助手未初始化。')
 return inbox
}
export const questionURL=(idea:number)=>'/api/ideas/'+idea+'/project-agent/question'
export const inProgress=(status?:string)=>status==='queued'||status==='running'
export function questionKey(){
 return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
}

// Only receipt metadata is polled. Drafts and answers never enter browser storage.
export function AgentInbox({children}:{children:ReactNode}){
 const [items,setItems]=useState<AgentNotice[]>([])
 const latest=useRef(0),active=useRef(true),reading=useRef(new Set<number>())
 const refresh=useCallback(async()=>{
  if(!active.current)return
  const key=++latest.current
  try{
   const rows=await api<AgentNotice[]>('/api/agent-notices')
   if(active.current&&key===latest.current)setItems(rows)
  }catch{ /* A transient failure must not remove pending or unread markers. */ }
 },[])
 const mark=useCallback(async(idea:number,id:number)=>{
  if(reading.current.has(id)||!active.current)return
  reading.current.add(id)
  try{
   await api(questionURL(idea),{action:'read',id})
   await refresh()
  }finally{reading.current.delete(id)}
 },[refresh])
 const waiting=items.some(x=>inProgress(x.state))
 useEffect(()=>{
  active.current=true
  const visible=()=>{if(!document.hidden)void refresh()}
  visible()
  const timer=window.setInterval(visible,waiting?1400:30000)
  window.addEventListener('focus',visible)
  document.addEventListener('visibilitychange',visible)
  return ()=>{
   active.current=false;latest.current++
   window.clearInterval(timer)
   window.removeEventListener('focus',visible)
   document.removeEventListener('visibilitychange',visible)
  }
 },[waiting,refresh])
 return <agentInbox.Provider value={{items,refresh,mark}}>{children}</agentInbox.Provider>
}

// An unread marker is cleared by seeing its matching answer, never by polling
// it, opening the composer, or receiving the answer on another project page.
export function useReadReceipt(idea:number,shown:boolean,turn:number|undefined,data?:AgentStatus){
 const {items,mark}=useAgentInbox()
 const item=items.find(x=>x.idea===idea)
 const id=item?.turn
 const visible=!!(shown&&id&&(!turn||turn===id)&&data?.turns.some(x=>x.id===id))
 useEffect(()=>{
  if(!id||!visible)return
  const acknowledge=()=>{
   if(!document.hidden)void mark(idea,id).catch(()=>{})
  }
  const frame=requestAnimationFrame(acknowledge)
  document.addEventListener('visibilitychange',acknowledge)
  return ()=>{cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',acknowledge)}
 },[visible,id,idea,mark,item])
}
