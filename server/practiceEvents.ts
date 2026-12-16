import {createHash,randomUUID} from 'node:crypto'
import type {CodeMark,Evidence,Feed,PracticeDraft} from '../src/integration.ts'
import {readableTitle} from '../src/codeVersions.ts'

type Input=Feed&{reviews?:{state:string;title:string;number:number;mergedAt?:string}[]}
export function practiceEvents(f:Input,marks:CodeMark[]){
 const base='https://github.com/'+f.name
 const items=new Map<string,Evidence>()
 function add(key:string,kind:Evidence['kind'],title:string,path:string,at?:string){
  const id=createHash('sha256').update(key).digest('hex')
  if(!items.has(id))items.set(id,{kind,title:title.trim().slice(0,220)||kind,url:base+path,at})
 }
 for(const m of marks)add('mark:'+m.major+':'+m.sha,'大版本','v'+m.major+' · '+m.title,'/commit/'+m.sha,m.at)
 for(const r of f.code?.releases.items||[]){
  if(!r.preview)add('release:'+r.tag,'发行',r.tag+(r.name&&r.name!==r.tag?' · '+r.name:''),'/releases/tag/'+encodeURIComponent(r.tag),r.at||undefined)
 }
 for(const p of f.reviews||[])if(p.state==='merged')add('pr:'+p.number,'合并','#'+p.number+' · '+p.title,'/pull/'+p.number,p.mergedAt)
 for(const c of f.commits)add('sha:'+c.sha,'提交',readableTitle(c.title),'/commit/'+c.sha,c.at)
 for(const b of f.code?.iterations.items||[]){
  if(b.branch!==f.branch&&b.head?.sha===b.sha)add('sha:'+b.sha,'分支','第 '+b.major+' 代开发 · '+readableTitle(b.head.title),'/commit/'+b.sha,b.head.at)
 }
 return items
}

// Bootstrap from a short window. Older visible entries are marked as observed
// too, so pagination changes and repeated syncs don't produce a second draft.
export function recentEvents(items:Evidence[]){
 const limits={'大版本':1,'发行':1,'合并':3,'提交':8,'分支':2}
 return items.filter(e=>limits[e.kind]-- > 0)
}
export function composeDraft(sources:Evidence[]):PracticeDraft{
 const relevant=sources.slice(0,60)
 const head=relevant[0]
 const names={'大版本':'标记大版本','发行':'发布','合并':'合并变更','提交':'','分支':''}
 const method=[names[head.kind],head.title].filter(Boolean).join(' ')
 const counts=new Map<string,number>()
 for(const e of relevant)counts.set(e.kind,1+(counts.get(e.kind)||0))
 const labels={'提交':'次提交','合并':'个已合并请求','发行':'个正式发行版','分支':'次迭代分支更新','大版本':'个本地大版本标记'}
 const facts=Array.from(counts,([k,n])=>n+' '+labels[k as Evidence['kind']]).join('、')
 const more=[...new Set(relevant.slice(1).map(e=>e.title))].filter(t=>t!==head.title).slice(0,3).map(t=>t.length>70?t.slice(0,69)+'…':t)
 const result='本次整理覆盖 '+facts+'。'+(more.length?'其他变更包括「'+more.join('」「')+'」。':'')
 const next=counts.has('发行')?'核对发布说明，记录升级后的实际表现。':
  counts.has('合并')?'验证合并后的主要流程，补充实测结果。':
  '验证「'+head.title.slice(0,70)+'」的实际效果，补充测试结果。'
 return {id:randomUUID(),at:new Date().toISOString(),method,result,next,sources:relevant}
}
