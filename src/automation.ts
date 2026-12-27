import type {Change,Feed,Project} from './integration.ts'
import {readableTitle,remoteVersions} from './codeVersions.ts'

export type Mode='local'|'github'|'manual'
export type Level='patch'|'minor'|'major'
export type Batch={sha:string;at:string;notes:Change[];reason:string;version:string}
export interface Manager {
 revision:string; mode:Mode; daily:boolean; remind:number; version:string; lastRemote:string
 head:string; branch:string; pending?:Change[]; pendingRemote?:{version:string;sha:string}; gap?:boolean
 model?:string; review?:{sha:string;summary:string;next:string;stats:string;model:string}
 reviewError?:string; queued?:string
}
export interface Daily {id:number;token:string;idea:number;title:string;body:string;at:string;day:string;credits?:Record<string,string>}
export const modes={local:'本地自动',github:'跟随 GitHub',manual:'手动管理'}
export const levels={patch:'修订',minor:'功能',major:'大版本'}
export function bump(base:string,level:Level){
 const [x,y,z]=base.split('.').map(Number)
 return level==='major'?`${x+1}.0.0`:level==='minor'?`${x}.${y+1}.0`:`${x}.${y}.${z+1}`
}
export function classify(c:Change):Level|null{
 if(c.breaking||/^[a-z]+(?:\([^)]+\))?![:：]|^BREAKING[ -]CHANGE[:：]/i.test(c.title))return 'major'
 if(/^(?:docs|test|ci)(?:\([^)]+\))?[:：]|^chore\(release\)[:：]|^Merge (?:branch|pull request|remote-tracking branch) /i.test(c.title))return null
 if(/^(?:feat(?:\([^)]+\))?[:：]|新增功能[:：])/i.test(c.title))return 'minor'
 return 'patch'
}
export function stableTag(f:Feed){
 const v=f.code&&remoteVersions(f.code).find(v=>!v.preview&&v.version)?.version
 return v?[v.major,v.minor,v.patch].join('.'):''
}
export function projectLabel(p:Project){
 const s=p.automation
 if(!s)return ''
 if(s.pendingRemote)return 'v'+s.version+' · 大版本待确认'
 if(s.mode==='github')return s.version?'v'+s.version:''
 return s.pending?'大版本待确认':s.version?'本地 v'+s.version:''
}
export function summary(notes:Change[]){
 const categories=new Map<string,number>()
 for(const n of notes){
  const kind=classify(n)
  const k=kind==='major'?'不兼容变更':kind==='minor'?'新功能':/^fix(?:\(|[:：])/i.test(n.title)?'修复':/^refactor/i.test(n.title)?'重构':'其他'
  categories.set(k,(categories.get(k)||0)+1)
 }
 return [...categories].map(([key,num])=>key+' '+num+' 项').join(' · ')
}
export function advice(notes:Change[]){
 if(notes.some(c=>classify(c)==='major'))return '先用旧数据验证升级路径，确认兼容范围和回退方案。'
 if(notes.some(c=>/^fix(?:\(|[:：])/i.test(c.title)))return '复现原问题，补充一条能捕获回归的测试并记录结果。'
 if(notes.some(c=>classify(c)==='minor'))return '走一遍新功能的主流程和异常分支，记录实际结果。'
 return '核对本轮改动的预期与实际表现，补充验证结果。'
}
export function initial(f:Feed):Manager{
 const stable=stableTag(f)
 return {revision:'',mode:stable?'github':'local',daily:true,remind:14,version:stable||'0.1.0',
  lastRemote:stable,head:'',branch:f.branch}
}
export function dailyBody(day:string,repo:string,notes:Change[],versions:string[]){
 const safe=(s:string)=>s.replace(/[\\`*_[\]<>!~&|#]/g,'\\$&')
 return ['## '+day+' · 开发记录',summary(notes),...versions.map(v=>'版本记录 · v'+v),
  ...notes.map(c=>'- '+safe(readableTitle(c.title))+' ['+c.sha.slice(0,8)+'](https://github.com/'+repo+'/commit/'+c.sha+')'),
  '### 下一步',advice(notes),'### 验证与经验','待补充实际结果、遇到的问题和解决方法。'].join('\n\n')
}
