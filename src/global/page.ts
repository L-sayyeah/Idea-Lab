import {useLayoutEffect} from 'react'
import type {FileRef,Note,Plugins} from '../knowledge/types'
import type {Filter,Page,Section} from './plan'

export type Target = {id:string;label:string;hint?:string;updated?:string;mine?:number}
export type KnowledgeTools = {
 slot: PageSlot
 plugins: Plugins
 visit: (page:'notes'|'cards'|'graph',target?:FileRef)=>void
 open: (file:Pick<FileRef,'id'>)=>Promise<boolean>
 changed: ()=>void
}
export type AgentPage = {
 page: Page
 items: Target[]
 query: string
 filter?: Filter
 grid?: boolean
 loading: boolean
 editing: boolean
 more?: boolean
 error?: string
 selected?: string
 file?: FileRef|null
 note?: Note|null
 knowledge?: KnowledgeTools
 find: (query:string,filter?:Filter,grid?:boolean)=>void
 draft?: (text:string)=>void
 describe?: (id:string)=>string|undefined
 open: (id:string,section?:Section)=>Promise<boolean>|boolean
}

// Only the mounted screen registers its operations. Per-account, no global
// event bus, no DOM scraping, no independent copy of a user's data.
export function createPageSlot(){
 let current:AgentPage|null=null
 const listeners=new Set<()=>void>()
 return {
  read:()=>current,
  subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}},
  show(page:AgentPage|null){current=page;listeners.forEach(fn=>fn())}
 }
}
export type PageSlot=ReturnType<typeof createPageSlot>
export function useAgentPage(slot:PageSlot|undefined,page:AgentPage|null){
 useLayoutEffect(()=>{
  if(!slot||!page)return
  slot.show(page)
  return ()=>{if(slot.read()===page)slot.show(null)}
 })
}
