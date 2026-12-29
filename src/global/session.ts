import type {AgentPage,PageSlot,Target} from './page'
import type {Filter,LocalPlan,ModelContext,Page,Section} from './plan'
import type {PageStyle} from '../appearance'
import type {Preferences} from '../models'
import {intensityOf,type Scene,type SceneLayout} from '../scenes/settings.ts'

export type Turn={
 text:string;reply:string;op:LocalPlan['op']
 model?:boolean;share?:string;retry?:boolean;query?:string
}
export type Choices={context:string;items:Target[];cursor?:number;section?:Section;related?:boolean;more?:boolean}
export type Place={page:Page;query:string;file?:string;filter?:Filter;grid?:boolean}
export type Thread={turns:Turn[];choices?:Choices;back?:Place}
export type SpiritSession={
 draft:string;write:(text:string)=>void
 page:AgentPage|null;slot:PageSlot;appearance:(value?:PageStyle)=>void
 thread:Thread;update:(next:Thread)=>void
 revision:string;allow:(revision:string)=>void
}
export type Controls=SpiritSession&{
 preferences?:Preferences
 models:()=>void
}
export const place=(p:AgentPage):Place=>({page:p.page,query:p.query,file:p.file?.id,filter:p.filter,grid:p.grid})
// Never resolve a stale ordinal against a reordered page, even after a
// background refresh. This signature, like candidate labels, stays in the tab.
export const signature=(p:AgentPage)=>JSON.stringify([place(p),p.selected,p.editing,p.note?.version,p.items.map(t=>t.id)])
export function activeChoices(s:SpiritSession){
 const choices=s.thread.choices
 return choices&&s.page&&choices.context===signature(s.page)?choices:undefined
}
export const selectedModel=(prefs?:Preferences)=>!prefs?.legacy?prefs?.items.find(p=>p.provider===prefs.active):undefined
export function recognized(s:SpiritSession,prefs?:Preferences){
 return !!s.revision&&s.revision===prefs?.revision&&!!selectedModel(prefs)
}
export function modelContext(p:AgentPage,session:SpiritSession,scene:Scene,layout:SceneLayout):ModelContext {
 const level=(kind:'rain'|'snow')=>{
  const layer=scene.weather.find(v=>v.kind===kind)
  return layer?intensityOf(layer.amount)+1:0
 }
 const history=session.thread.turns.filter(t=>t.share&&t.share===session.revision&&t.op!=='draft'&&t.op!=='wiki'&&t.op!=='clearChat').slice(-4)
 return {page:p.page,selected:!!(p.file||p.selected),editing:p.editing,count:p.items.length,results:activeChoices(session)?.items.length||0,
  filter:p.filter||'all',display:p.grid===false?'list':'grid',scene:scene.scene,mode:layout.mode,transparency:layout.transparency,
  rain:level('rain'),snow:level('snow'),
  history:history.map(t=>({question:t.text,operation:t.op,...(t.model&&t.op==='reply'?{answer:t.reply.slice(0,1000).toWellFormed()}: {})}))}
}
export function remember(s:SpiritSession,turn:Turn,choices?:Choices,back?:Place){
 s.update({turns:[...s.thread.turns,turn].slice(-12),choices,back:back||s.thread.back})
}
