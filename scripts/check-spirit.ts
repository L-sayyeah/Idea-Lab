import assert from 'node:assert/strict'
import {projectIdFromHash,spiritState} from '../src/spirit.ts'
import type {AgentNotice} from '../src/projectAgent.ts'

for(const hash of ['','#library','#journal','#knowledge','#knowledge/cards','#knowledge/graph',
 '#knowledge/930199db-43fb-4d45-87a3-106c70a0f080']){
 assert.equal(projectIdFromHash(hash),null,hash)
}
for(const section of ['','/tasks','/mine','/readme','/journal','/development','/agent']){
 for(const suffix of ['','/chat','/reply']){
  const hash='#idea/21'+section+suffix
  assert.equal(projectIdFromHash(hash),21,hash)
 }
}
assert.equal(projectIdFromHash('#idea/35/agent/skills'),35)
assert.equal(projectIdFromHash('#idea/9999'),9999)

const ready:AgentNotice={idea:21,state:'ready',turn:91,unread:1,request:'a'}
const failed:AgentNotice={idea:35,state:'failed',turn:null,unread:0,request:'b'}
const running:AgentNotice={idea:99,state:'running',turn:null,unread:0,request:'c'}
const items=[running,failed,ready]
for(const inbox of [[],[ready],[failed],[running],items]){
 const state=spiritState(undefined,inbox,false)
 assert.equal(state.global,true)
 assert.equal(state.showReceipt,false)
 assert.equal(spiritState(undefined,inbox,true).mood,'awake')
}
assert.equal(spiritState(undefined,items,false).target,ready)
assert.equal(spiritState(undefined,[running,failed],false).target,failed)
for(const item of items){
 const state=spiritState(item.idea,items,false)
 assert.equal(state.global,false)
 assert.equal(state.target,item)
 assert.equal(state.showReceipt,item.state!=='running')
 assert.equal(spiritState(item.idea,items,true).showReceipt,false)
}
const other=spiritState(17,items,false)
assert.equal(other.target,undefined)
assert.equal(other.mood,'idle')
assert.equal(other.showReceipt,false)
assert.equal(spiritState(17,items,false,true).mood,'thinking')
console.log('Spirit routes, project isolation and notification actions passed.')
