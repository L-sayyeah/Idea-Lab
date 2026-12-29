import type {AgentNotice} from './projectAgent.ts'

// Keep the route independent of loaded ideas. A missing or inaccessible
// project must not turn into an instruction to the personal knowledge agent.
export function projectIdFromHash(hash:string){
 const route=hash.match(/^#idea\/(\d+)(?:\/(?:mine|agent|journal|tasks|development|readme))?(?:\/(?:chat|skills|reply))?$/)
 return route?Number(route[1]):null
}

export const inProgress=(status?:string)=>status==='queued'||status==='running'

export function spiritState(project:number|undefined,items:readonly AgentNotice[],open:boolean,active=false){
 const global=project===undefined
 // Global notifications have their own button. The primary button only
 // reveals an answer when it belongs to the project currently being viewed.
 const target=global?items.find(n=>n.state==='ready')||items.find(n=>n.state==='failed')||items[0]:
  items.find(n=>n.idea===project)
 const state=global&&open?undefined:active?'queued':target?.state
 const mood=inProgress(state)?'thinking':state==='ready'?'ready':state==='failed'?'failed':open?'awake':'idle'
 const showReceipt=!global&&!open&&(mood==='ready'||mood==='failed')
 return {global,target,mood,showReceipt}
}
