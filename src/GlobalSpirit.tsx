'use client'
import {lazy,Suspense,useLayoutEffect,useState,useSyncExternalStore} from 'react'
import {AgentSpirit} from './AgentSpirit'
import type {PageSlot} from './global/page'
import type {PageStyle} from './appearance'
import type {Thread} from './global/session'

const WikiAgent=lazy(()=>import('./knowledge/WikiAgent'))

// The thread belongs to this account's global workspace, not to the popup.
// Project chats never get this state. Project entry also ends model consent.
type Props={active:boolean;models:()=>void;modelRevision:number;slot:PageSlot;appearance:(value?:PageStyle)=>void}
export function GlobalSpirit({active,models,modelRevision,slot,appearance}:Props){
 const [awake,wake]=useState(false)
 const [draft,write]=useState('')
 const [thread,update]=useState<Thread>({turns:[]})
 const [revision,allow]=useState('')
 const page=useSyncExternalStore(slot.subscribe,slot.read,()=>null)
 useLayoutEffect(()=>{
  if(!active){wake(false);allow('')}
 },[active])
 if(!active)return null
 const close=()=>wake(false)
 return <AgentSpirit open={awake} close={close} toggle={()=>wake(!awake)}>
  <Suspense fallback={<p className="sp-info" role="status">正在唤醒全局 Agent…</p>}>
   <div className="kb kw-portal">
    <WikiAgent spirit={{draft,write,thread,update,slot,page,appearance,revision,allow}}
     file={page?.note??null} initialOne={false} initialTopic=""
     modelRevision={modelRevision} models={models} close={close} changed={()=>slot.read()?.knowledge?.changed()}
     open={f=>{
      const active=slot.read()
      if(active?.editing)return
      close()
      if(active?.knowledge)void active.knowledge.open(f)
      else location.hash='knowledge/'+f.id
     }} visit={target=>{
      const active=slot.read()
      if(active?.editing)return
      close()
      if(active?.knowledge)active.knowledge.visit(target)
      else location.hash='knowledge/'+target
     }}/>
   </div>
  </Suspense>
 </AgentSpirit>
}
