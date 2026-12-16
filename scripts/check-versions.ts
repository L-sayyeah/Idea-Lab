import assert from 'node:assert/strict'
import {activeIterations,branchMajor,branchTitle,parseTag,remoteVersions} from '../src/codeVersions.ts'
import type {CodeInfo} from '../src/integration.ts'

for(const name of ['next/v2','release/v2.0.0','refactor/v2','v2','v2.0','rewrite-v2','重构/2'])assert.equal(branchMajor(name),2)
const title=(branch:string)=>branchTitle({branch,sha:'a'.repeat(40),major:branchMajor(branch)||0},'main')
assert.equal(title('main').category,'项目主线')
assert.equal(title('feature/data-export').title,'数据导出')
assert.equal(title('fix/login-timeout').title,'登录超时')
assert.equal(title('fix/login-timeout').category,'问题修复')
assert.equal(title('next/v3').category,'第 3 代开发')
assert.equal(branchTitle({branch:'ticket/128',sha:'a',major:0,head:{sha:'a',title:'feat(editor): 支持表格',at:''}},'main').title,'支持表格')
for(const name of ['main','feature/v2','next/v2-more','release/v1.2.0','next/v0'])assert.equal(branchMajor(name),null)
assert.equal(parseTag('v2.0.0')?.boundary,true)
assert.equal(parseTag('v2.0.0-rc.1')?.boundary,false)
assert.equal(parseTag('v1.3.0')?.boundary,false)
assert.equal(parseTag('nightly'),null)

const fixture:CodeInfo={
 tags:{items:['v2.0.0-rc.1','v1.9.2','v1.10.0','nightly'].map((tag,i)=>({tag,sha:String(i).repeat(40)})),more:false},
 releases:{items:[{tag:'v1.10.0',preview:false,name:'更新',at:null}],more:false},
 iterations:{items:[{branch:'next/v2',major:2,sha:'c'.repeat(40)}],more:false}
}
assert.deepEqual(remoteVersions(fixture).map(r=>r.tag),['v2.0.0-rc.1','v1.10.0','v1.9.2'])
assert.equal(activeIterations(fixture).length,1)
fixture.tags.items.push({tag:'v2.0.0',sha:'d'.repeat(40)})
assert.equal(activeIterations(fixture).length,0)
fixture.releases.items.push({tag:'v2.0.0',preview:true,name:'测试',at:null})
assert.equal(activeIterations(fixture).length,1)
fixture.releases.items[1].preview=false
const published=remoteVersions(fixture)
assert.equal(published[0].release,true)
assert.equal(published[0].sha,'d'.repeat(40))
assert.equal(published.filter(r=>r.tag==='v2.0.0').length,1)
assert.equal(activeIterations(fixture).length,0)
console.log('通过 · 迭代分支、预发布、版本排序、标签与正式发行版合并')
