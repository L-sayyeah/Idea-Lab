import type {Preferences} from './models.ts'

export const skills={
 overview:'项目诊断',ideas:'发掘创意',plan:'下一步计划',repository:'分析仓库',progress:'梳理进展',daily:'今日复盘'
}
export type Skill=keyof typeof skills
export const writes={task:'创建任务',idea:'存为新创意',journal:'写入日志',practice:'记录实践',note:'追加到创意页'}
export type Operation=keyof typeof writes
export type Scope='none'|'repository'|'project'
export interface AgentSettings {
 watch:boolean
 daily:'legacy'|'personal'|'team'
 time:string
 since:string
 focus:string
 scope:Scope
 autoModel:boolean
 modelRevision?:string
 repo?:string
 visibility?:'public'|'private'
}
export type EvidenceKind='commit'|'release'|'pull'|'repo'|'idea'|'task'|'delivery'|'experiment'|'journal'|'version'
export interface Reference {
 id:string;kind:EvidenceKind;title:string;at?:string;url?:string;target?:number
}
export interface Suggestion {
 title:string;detail:string;check:string;refs:string[]
}
export interface ReasoningResult {
 answer:string
 ideas:Suggestion[]
 improvements:Suggestion[]
 plan:Suggestion[]
 refs:string[]
 action?:{kind:Operation;title:string;body:string;check:string}
}
export interface Brief extends ReasoningResult {
 at:string
 engine:string
 skill:Skill
 sources:Reference[]
 notice?:string
}
// Source IDs are local to one model turn. Show stable labels when a reader
// revisits an older report, promotes a proposal, or opens the daily journal.
export function readableBrief(b:Brief):Brief{
 if(b.engine==='本地规则')return b
 const names=new Map(b.sources.map(s=>{
  const sha=s.url?.match(/\/commit\/([0-9a-f]{8})[0-9a-f]{32}$/)?.[1]
  const label=s.id==='R'?'项目 README':s.id==='S'?'目录与变更统计':
   s.kind==='commit'&&sha?'提交 '+sha:s.kind==='pull'?'PR #'+s.id.slice(1):
   s.kind==='task'?'任务 #'+s.id.slice(1):s.kind==='idea'?'创意页':s.title.slice(0,50)
  return [s.id,label] as const
 }))
 const render=(text:string)=>text.replace(/\b(?:[CPVTAEJ]\d+|[RSIMD](?=\s*(?:提及|提到|显示|描述|说明|中|指出|表明|可见|与|和|[、，。])))/g,
  (id:string,index:number,whole:string)=>/[A-Za-z0-9_-]/.test(whole[index+id.length]||'')?id:names.get(id)||id)
 const item=(s:Suggestion)=>({...s,title:render(s.title),detail:render(s.detail),check:render(s.check)})
 return {...b,answer:render(b.answer),ideas:b.ideas.map(item),improvements:b.improvements.map(item),plan:b.plan.map(item),
  action:b.action&&{kind:b.action.kind,title:render(b.action.title),body:render(b.action.body),check:render(b.action.check)}}
}
export interface AgentTurn {id:number;question:string;reply:Brief;at:string}
export type QuestionState='queued'|'running'|'failed'
export type AgentNotice={
 idea:number
 state:QuestionState|'ready'
 request:string
 turn:number|null
 unread:number
}
export type OpenQuestion={request:string;question:string;state:QuestionState;at:string;useModel:boolean}
export interface AgentDay {day:string;entry:number|null;locked:boolean;at:string;team:boolean}
export type Inventory={
 files:number;tests:number;ci:boolean;partial:boolean;directories:string[];languages:string[]
 changes?:{sha:string;files:number;tests:number;add:number;remove:number;groups:string[];partial:boolean}
}
export interface AgentStatus {
 revision:string
 config:AgentSettings
 model:Preferences
 repository?:{id:string;name:string;private:boolean;branch:string;head?:string;at:string;error:boolean;stats?:Inventory}
 review:number
 brief?:Brief
 previous?:Brief
 turns:AgentTurn[]
 pending?:OpenQuestion
 day?:AgentDay
 checked?:string
 running:boolean
 calls:number
 warning?:string
}
export const agentDefaults:AgentSettings={watch:false,daily:'legacy',time:'21:00',since:'',scope:'none',focus:'',autoModel:false}
