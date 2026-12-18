import assert from 'node:assert/strict'
import {bump,classify,initial,dailyBody,advice,stableTag} from '../src/automation.ts'
import {validateBody} from '../server/inputs.ts'
import type {Feed,Change} from '../src/integration.ts'
const sha='e'.repeat(40),at='2026-12-17T15:00:00.000Z'
const note=(title:string):Change=>({title,sha,at})
const feed:Feed={id:123,name:'example/lab',private:true,branch:'main',description:'',commits:[],release:null,
 milestone:null,pull:null,missing:[],code:{tags:{items:[],more:false},releases:{items:[],more:false},iterations:{items:[],more:false}}}
assert.equal(initial(feed).mode,'local')
assert.equal(initial(feed).version,'0.1.0')
feed.code!.tags.items.push({tag:'v2.0.0-rc.1',sha})
assert.equal(stableTag(feed),'')
feed.code!.tags.items.push({tag:'v1.10.0',sha},{tag:'v1.9.0',sha})
assert.equal(initial(feed).mode,'github')
assert.equal(initial(feed).version,'1.10.0')
assert.equal(classify(note('feat(ui): 新增筛选')),'minor')
assert.equal(classify(note('fix: 更新')),'patch')
assert.equal(classify(note('refactor!: 升级接口')),'major')
assert.equal(classify({...note('fix: 升级'),breaking:true}),'major')
for(const title of ['Merge pull request #17','chore(release): v2.0.0','docs: 说明','test: 新测试'])assert.equal(classify(note(title)),null)
assert.equal(bump('1.9.8','patch'),'1.9.9')
assert.equal(bump('1.9.8','minor'),'1.10.0')
assert.equal(bump('1.9.8','major'),'2.0.0')
const body=dailyBody('2026-12-17',feed.name,[note('fix: ![隐私](https://example.invalid)')],['1.9.9'])
assert(body.includes('/commit/'+sha)&&body.includes('v1.9.9')&&body.includes('待补充'))
assert(!body.includes('![隐私]'))
assert(advice([note('fix: 处理边界')]).includes('回归'))
validateBody('/api/ideas/1/automation',{action:'settings',mode:'local',repo:2,revision:'abc',remind:14,daily:true,useModel:false})
for(const input of [{account:3},{daily:'true'},{version:3},{repo:{}},{remind:'7'}])
 assert.throws(()=>validateBody('/api/ideas/1/automation',input))
assert.throws(()=>validateBody('/api/drafts',{id:1,author:3}))
console.log('通过 · 项目版本基线、提交分级、日报引用与转义、账号与输入边界')
