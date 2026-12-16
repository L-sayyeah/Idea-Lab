import assert from 'node:assert/strict'
import type {Feed} from '../src/integration.ts'
import {composeDraft,practiceEvents,recentEvents} from '../server/practiceEvents.ts'
const sha='1'.repeat(40),at='2026-01-02T00:00:00Z'
const change={sha,title:'feat: 支持导出',at}
const feed:Feed&{reviews:{number:number;state:string;title:string}[]}={
 id:42,name:'example/repo',description:'',branch:'main',private:true,commits:[change,change],
 release:null,milestone:null,pull:null,missing:[],reviews:[
  {number:1,state:'open',title:'还没有合并'},{number:2,state:'merged',title:'合并导出功能'}
 ],
 code:{
  tags:{items:[],more:false},
  iterations:{items:[{branch:'next/v2',major:2,head:change,sha}],more:false},
  releases:{items:[{tag:'v1.0',preview:false,name:'首版',at},{tag:'v2.0-rc',preview:true,name:'预发布',at}],more:false}
 }
}
const events=practiceEvents(feed,[])
assert.deepEqual([...events.values()].map(e=>e.kind),['发行','合并','提交'])
const draft=composeDraft([...events.values()])
assert.equal(draft.sources.length,3)
assert.match(draft.result,/1 次提交/)
assert(!draft.result.includes('预发布'))
assert(!draft.result.includes('通过测试'))
assert(draft.sources.every(e=>e.url.startsWith('https://github.com/example/repo/')))
feed.commits[0].title='改了名字'
assert.deepEqual([...practiceEvents(feed,[]).keys()],[...events.keys()])
const many=Array.from({length:100},(_,i)=>({...change,sha:i.toString(16).padStart(40,'0')}))
const recent=recentEvents([...practiceEvents({...feed,commits:many},[]).values()])
assert.equal(recent.filter(e=>e.kind==='提交').length,8)
assert.equal(practiceEvents({...feed,commits:[],reviews:[],code:undefined},[]).size,0)
console.log('通过 · 实践事件去重、来源链接、初次整理范围与空仓库')
