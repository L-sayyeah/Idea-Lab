'use client'
import {lazy,Suspense,useState} from 'react'
import {AgentSpirit} from './AgentSpirit'
import type {Navigate} from './knowledge/common'

const WikiAgent=lazy(()=>import('./knowledge/WikiAgent'))

// The closed companion does not mount the knowledge UI or request vault data.
// A draft is kept only in this page's memory, never shared with project chats.
type Props={models:()=>void;modelRevision:number;open:Navigate;visit:(page:'cards'|'graph')=>void;changed?:()=>void}
export function GlobalSpirit({models,modelRevision,open,visit,changed}:Props){
 const [awake,wake]=useState(false)
 const [draft,write]=useState('')
 const close=()=>wake(false)
 return <AgentSpirit open={awake} close={close} toggle={()=>wake(!awake)}>
  <Suspense fallback={<p className="sp-info" role="status">正在唤醒全局 Agent…</p>}>
   <div className="kb kw-portal">
    <WikiAgent spirit={{draft,write}} file={null} initialOne={false} initialTopic=""
     modelRevision={modelRevision} models={models} close={close} changed={()=>changed?.()}
     open={f=>{close();open(f)}} visit={page=>{close();visit(page)}}/>
   </div>
  </Suspense>
 </AgentSpirit>
}
