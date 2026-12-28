import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {addIdea,connect,db,pool,safeUser} from '../server/store.ts'
import {initHistory} from '../server/history.ts'
import {initJournal,journal,handleDraft,writeJournal} from '../server/journal.ts'
import {isolateAccounts} from '../server/isolation.ts'
import {initPlatform} from '../server/platform.ts'
import {initGitHub,storeAccount} from '../server/githubAccounts.ts'
import {verifyIdentity} from '../server/teamGithub.ts'
import {initTeams} from '../server/teamSchema.ts'
import {initTasks,memberProgress} from '../server/tasks.ts'
import {initDeliveries} from '../server/deliverySchema.ts'
import {initAutomation} from '../server/automation.ts'
import {initProjectAgents} from '../server/agentSchema.ts'
import {dailyText} from '../server/agentJournal.ts'
import {refresh} from '../server/github.ts'

// Run on a disposable PostgreSQL database with a test-only PAYLOAD_SECRET.
assert.equal(process.env.JOURNAL_TEST,'isolated')
assert.equal(new URL(process.env.DATABASE_URL!).pathname,'/journal_suite')
await connect()
await initHistory()
await initJournal()
await isolateAccounts()
await initPlatform()
await initGitHub()
await initTeams()
await initTasks()
await initDeliveries()
await initAutomation()
await initProjectAgents()
const q=pool.query.bind(pool)
const person=async(name:string)=>safeUser(await db.create({collection:'users',data:{
 name,email:randomUUID()+'@example.org',password:randomUUID(),role:'member'
}}))
const a=await person('负责人甲'),b=await person('共创乙'),v=await person('观察丙'),o=await person('其他项目丁')
const idea=Number((await addIdea(a.id,{description:'测试项目'})).id)
const read=(user=a)=>journal(user,new URLSearchParams({idea:String(idea)}))
const repo='example/qa'
const at='2026-12-25T01:00:00.000Z'
async function identify(account:number,identity:{id:number;login:string}){
 const fetcher=globalThis.fetch
 try{
  globalThis.fetch=async(input,opts)=>{
   assert.equal(new URL(String(input)).pathname,'/user')
   assert.equal(opts?.method||'GET','GET')
   return Response.json({...identity,type:'User'})
  }
  await verifyIdentity(account,'github_pat_journaltest')
 }finally{globalThis.fetch=fetcher}
}
const github=(id:number,login:string)=>({id:idea*100+id,login})
await q("INSERT INTO lab.idea_members(idea,account,access) VALUES($1,$2,'editor'),($1,$3,'viewer')",[idea,b.id,v.id])
for(const [user,identity] of [[a,github(1,'owner')],[v,github(3,'viewer')],[o,github(4,'outside')]] as const){
 await identify(user.id,identity)
}
await q('INSERT INTO lab.project(idea,feed,etags) VALUES($1,$2,$3)',[idea,{id:1,name:repo,branch:'main',commits:[]},{'activity-v2:main':'outdated'}])
const commit=(seed:string,author?:ReturnType<typeof github>,committer?:ReturnType<typeof github>)=>({
 sha:seed.repeat(40),author,committer,
 commit:{message:'fix: '+seed,author:{email:'private@example.org',name:'共创乙'},committer:{date:at}}
})
const rows=[
 commit('a',github(2,'old-login')),commit('b',github(1,'owner'),github(2,'old-login')),
 commit('c',github(3,'viewer')),commit('d',github(4,'outside')),commit('e',github(9,'owner')),
 commit('f'),commit('0',undefined,github(2,'old-login')),commit('1',github(1,'owner'),github(1,'owner'))
]
const url='https://github.com/'+repo+'/commit/'+rows[0].sha
const network=globalThis.fetch
try{
 globalThis.fetch=async(input,opts)=>{
  assert.equal(opts?.method||'GET','GET')
  const path=new URL(String(input)).pathname
  assert.ok(path.startsWith('/repos/'+repo))
  if(path==='/repos/'+repo)return Response.json({id:1,full_name:repo,default_branch:'main',private:false})
  if(path.endsWith('/commits')){
   assert.equal(new Headers(opts?.headers).get('if-none-match'),null)
   return Response.json(rows)
  }
  if(path.endsWith('/readme'))return Response.json(null,{status:404})
  return Response.json([])
 }
 await refresh(a.id,idea)
}finally{globalThis.fetch=network}
const before=await read()
assert.equal(before.entries.length,0)
assert.deepEqual(before.members?.map(m=>m.login),['owner',null])
assert.deepEqual((await read(b)).members?.map(m=>m.login),[undefined,null])
assert.equal((await read(v)).members,undefined)
assert.equal((await read(o)).members,undefined)
assert.equal(before.recent?.commits[0].credit,'@old-login')
assert.equal(before.drafts[0].credits[url],'@old-login')
await identify(b.id,github(2,'current'))
const bound=await read()
assert.equal(bound.members?.find(m=>!m.owner)?.login,'current')
assert.deepEqual(bound.recent?.commits.map(c=>c.credit),[
 '共创乙 @current','负责人甲 @owner · 由 共创乙 @current 提交','@viewer','@outside','@owner',
 '未关联 GitHub 账号','共创乙 @current','负责人甲 @owner'
])
assert.doesNotMatch(JSON.stringify(bound),/private@example|观察丙|其他项目丁|authorId|old-login/)
assert.equal(bound.drafts[0].credits[url],'共创乙 @current')
assert.equal(bound.drafts[0].token,before.drafts[0].token)
assert.deepEqual((await read(b)).recent,bound.recent)
assert.equal((await read(b)).drafts.length,0)
assert.equal((await read(v)).recent,undefined)
assert.equal((await read(o)).recent,undefined)
assert.equal((await journal(a,new URLSearchParams({scope:'personal'}))).recent,undefined)
const d=bound.drafts[0]
await handleDraft(a.id,{id:d.id,token:d.token,at,action:'save',body:d.body})
const feed=(await q('SELECT feed FROM lab.project WHERE idea=$1',[idea])).rows[0].feed
const text=await dailyText({account:a.id,idea,day:'2026-12-25',feed,team:true})
assert.ok(text?.includes(url))
const entry=await writeJournal(a,null,false,{idea,team:true,body:text,at})
await q('INSERT INTO lab.agent_days(idea,account,day,entry,entry_version,team,fingerprint) VALUES($1,$2,$3,$4,1,true,$5)',[idea,a.id,'2026-12-25',entry.id,'test'])
await q("UPDATE lab.project SET feed=feed||$1::jsonb WHERE idea=$2",[JSON.stringify({activity:{items:[]},commits:[]}),idea])
await q("UPDATE public.users SET name='乙改名' WHERE id=$1",[b.id])
const logs=await read()
assert.equal(logs.members?.find(m=>!m.owner)?.name,'乙改名')
assert.equal(logs.recent,undefined)
assert.equal(logs.entries.length,2)
assert.ok(logs.entries.every(e=>e.credits[url]==='乙改名 @current'&&e.version===1))
assert.equal(logs.entries[0].body,text)
assert.equal(logs.entries[0].managed,true)
assert.equal((await read(b)).entries[0].credits[url],'乙改名 @current')
assert.equal((await read(v)).entries[0].credits,undefined)
await q("UPDATE lab.project SET at=now()-interval '31 minutes',feed=$1 WHERE idea=$2",[feed,idea])
assert.equal((await read(b)).recent,undefined)
assert.equal((await read(b)).entries[0].credits,undefined)
await q("UPDATE lab.project SET at=now(),feed=feed||'{\"private\":true}' WHERE idea=$1",[idea])
assert.equal((await read(b)).recent,undefined)
assert.equal((await read(b)).entries[0].credits,undefined)
assert.equal((await read()).entries[0].credits[url],'乙改名 @current')
assert.equal((await read(b)).privateSync,undefined)
await storeAccount(b.id,{kind:'token',login:'current',token:'test-editor-only'})
assert.ok((await read(b)).privateSync)
try{
 globalThis.fetch=async(input,opts)=>{
  assert.match(new Headers(opts?.headers).get('authorization')||'',/test-editor-only$/)
  const path=new URL(String(input)).pathname
  if(path==='/repositories/1')return Response.json({id:1,full_name:repo,default_branch:'main',private:true})
  assert.equal(path,'/repos/'+repo+'/commits')
  return Response.json([rows[0]])
 }
 const scoped=await memberProgress(b.id,idea)
 assert.equal(scoped.recent?.commits.length,1)
 assert.equal(scoped.recent?.commits[0].credit,'乙改名 @current')
 globalThis.fetch=async()=>Response.json({},{status:404})
 await assert.rejects(memberProgress(b.id,idea),/无法读取/)
}finally{globalThis.fetch=network}
await q("UPDATE lab.idea_members SET access='viewer' WHERE idea=$1 AND account=$2",[idea,b.id])
assert.equal((await read()).members?.length,1)
assert.equal((await read(b)).privateSync,undefined)
assert.equal((await read()).entries[0].credits[url],'@old-login')
await q("DELETE FROM lab.github_identities WHERE account=$1",[a.id])
assert.doesNotMatch(JSON.stringify((await read()).recent),/负责人甲|乙改名/)
await q('DELETE FROM lab.project WHERE idea=$1',[idea])
assert.equal((await read()).entries[0].credits,undefined)
assert.equal((await read()).entries[0].body,text)
console.log('PASS GitHub sync, current bindings, author/committer, drafts, signed-off notes, agent logs, role and visibility isolation')
await pool.end()
await db.destroy()
