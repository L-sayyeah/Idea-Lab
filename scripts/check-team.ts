import {testCode} from './testInbox.ts'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {manage} from '../server/automation.ts'
import {memberProgress} from '../server/tasks.ts'
import {deliver,review as reviewDelivery} from '../server/deliveries.ts'
import {modelRequest} from '../server/ai.ts'
import {pool} from '../server/store.ts'
import {storeAccount} from '../server/githubAccounts.ts'
import {readMembers,sendInvite,syncMembers} from '../server/teamGithub.ts'

assert.equal(process.env.TEAM_TEST,'isolated','Run only on a disposable Idea Lab database.')
const origin='http://127.0.0.1:4310'
const sample=randomUUID()
async function person(name:string){
 let cookie='',binding=''
 async function request(path:string,data?:any,status=200){
  const form=data instanceof FormData
  const response=await fetch(origin+'/api/'+path,{method:data?'POST':'GET',headers:{
   cookie,origin,'x-idea-session':binding,...(form?{}:{'content-type':'application/json'})
  },body:form?data:JSON.stringify(data)})
  if(response.headers.has('set-cookie')){
   cookie=response.headers.get('set-cookie')!.split(';')[0]
   binding=response.headers.get('x-idea-session')!
  }
  const output=response.headers.get('content-type')?.includes('json')?await response.json():await response.text()
  assert.equal(response.status,status,path+' '+(data?.action||'')+' '+(output.error||response.status))
  return output
 }
 const email=name+sample+'@example.org'
 const setup=(await request('session')).setup
 if(!setup)await request('register/code',{email})
 const user=await request(setup?'setup':'register',{email,name,password:randomUUID(),...(!setup?{code:await testCode(email,'register')}:{})})
 return {request,id:user.id}
}
const {request:a,id:alice}=await person('alice'),{request:b,id:bob}=await person('bob'),{request:c,id:carol}=await person('carol')
const {id}=await a('ideas',{description:'Team QA'})
const route='ideas/'+id,at=new Date().toISOString()
const invite={action:'invite',id,access:'editor',days:7,uses:1}
const practice=(team:boolean)=>{
 const form=new FormData()
 form.set('method','try');form.set('result','ok');form.set('team',String(team))
 form.set('files',new Blob(['attachment']),'test.txt')
 return form
}
const priv=(await a(route+'/experiments',practice(false))).experiments[0].attachments[0].id
await a('journal',{idea:id,body:'private',at})
await a('journal',{idea:id,body:'shared',at,team:true})
await c('team?idea='+id,undefined,404)
await c(route,{notebook:'forbidden',expectedNotebook:''},404)
await a('team',{...invite,send:true},400)
const {code}=await a('team',invite)
const acceptance={action:'accept',id:(await b('team',{action:'preview',code})).id,code}
await b('team',acceptance)
await c('team',acceptance,404)
await b('team',invite,403)
await b(route+'/versions',undefined,404)
await b(route,{archived:true},404)
await b(route,{notebook:'first',expectedNotebook:'',title:'x'},403)
const item=await b(route,{notebook:'first',expectedNotebook:''})
assert.equal(item.showcase,null)
assert.equal(item.experiments.length,0)
assert.equal((await a(route+'/versions'))[0].author,'bob')
await a(route,{notebook:'conflict',expectedNotebook:''},409)
await b('assets/'+priv,undefined,404)
const pub=(await b(route+'/experiments',practice(true))).experiments[0].attachments[0].id
assert.equal(await b('assets/'+pub),'attachment')
await c('assets/'+pub,undefined,404)
assert.deepEqual((await b('journal')).entries.map((x:any)=>x.body),['shared'])
const log=await b('journal',{team:true,idea:id,at,body:'team'})
const board=route+'/tasks'
const create={action:'create',title:'First task',kind:'功能',detail:'Details'}
await c(board,undefined,404)
await c(board,create,404)
await b(board,{...create,author:alice},400)
const privateLog=(await a('journal')).entries.find((e:any)=>!e.team)
await b(board,{...create,journal:privateLog.id},400)
const shared=(await a('ideas'))[0].experiments.find((e:any)=>e.team)
const task=(await b(board,{...create,practice:shared.id,journal:log.id})).tasks[0]
const cmd=(action:string,t:any)=>({action,id:t.id,version:t.version})
await b(board,{...cmd('assign',task),member:alice},403)
await a(board,{...cmd('assign',task),member:carol},400)
const race=await Promise.allSettled([a,b].map(request=>request(board,cmd('claim',task))))
assert.equal(race.filter(x=>x.status==='fulfilled').length,1)
const claimed=(await a(board)).tasks[0]
assert.equal(claimed.state,'doing')
await b(board,cmd('claim',task),409)
const assigned=(await a(board,{...cmd('assign',claimed),member:bob})).tasks[0]
const current=async()=>(await a(board)).tasks[0]
const form=(t:any,values:Record<string,string>={},attach=false)=>{
 const f=new FormData()
 for(const [k,v] of Object.entries({action:'submit',version:String(t.version),summary:'现场测试',outcome:'未达到预期',...values}))f.set(k,v)
 if(attach)f.append('files',new Blob(['measured 2.5']),'测量.txt')
 return f
}
const prefix=board+'/'+assigned.id,submit=prefix+'/deliveries',verdict=prefix+'/verdict'
await b(board,cmd('submit',assigned),409)
await c(submit,undefined,404)
await b(board,{...cmd('edit',assigned),...create,action:'edit'},403)
await a(board,{...create,...cmd('edit',assigned),kind:'现场检查',proof:'file',criteria:'现场测量'})
const ready=await current()
await a(submit,form(ready),403)
await b(submit,form(ready),400)
await b(submit,form(ready,{journal:String(privateLog.id)},true),400)
await b(submit,form(ready,{action:'draft'},true))
const draft=(await b(submit))[0]
assert.equal(draft.status,'draft')
const file='delivery-files/'+draft.files[0].id
assert.deepEqual(await a(submit),[])
const activity=route+'/activity'
assert.deepEqual((await b(activity)).items,[])
await c(activity,undefined,404)
await b(activity+'?page=-1',undefined,400)
assert.equal(await b(file),'measured 2.5')
await a(file,undefined,404)
await c(file,undefined,404)
const fields={keep:String(draft.files[0].id),checks:'0',practice:String(shared.id),journal:String(log.id)}
await b(submit,form(ready,fields),409)
await b(submit,form(ready,{...fields,revision:String(draft.revision)}))
const review=await current()
assert.equal(review.state,'review')
assert.equal(await a(file),'measured 2.5')
await c(file,undefined,404)
const first=(await a(submit))[0]
assert.equal(first.record,'try')
assert.equal(first.note,'team')
const decision={action:'supplement',id:first.id,version:review.version,opinion:'补充照片'}
await b(verdict,decision,403)
await a(verdict,{...decision,opinion:''},400)
await a(verdict,{...decision,action:'advise',consent:true},403)
await a(verdict,decision)
await a(verdict,decision,409)
const redo=await current()
assert.equal(redo.state,'doing')
const returned=(await b(board,cmd('release',redo))).tasks[0]
const next=(await b(board,cmd('claim',returned))).tasks[0]
await b(submit,form(next,{keep:fields.keep}),400)
await b(submit,form(next,{},true))
const pending=(await a(submit))[0]
await a(verdict,{action:'returned',id:pending.id,version:(await current()).version,opinion:'复测'})
await b(submit,form(await current(),{},true))
const submitted=await current()
await a(board,cmd('approve',submitted),409)
await a(verdict,{action:'approved',id:(await a(submit))[0].id,version:submitted.version})
const history=await b(submit)
assert.deepEqual(history.map((x:any)=>x.status),['approved','returned','supplement'])
assert.equal(history[0].body.outcome,'未达到预期')
assert.equal(history[2].opinion,'补充照片')
const done=await current()
assert.equal(done.state,'done')
assert.deepEqual((await b('ideas'))[0].tasks,{total:1,mine:0,done:1})
const events=(await b(activity)).items
assert.equal(events.length,6)
assert.equal(events[0].actor,'bob')
assert.equal(events[0].reviewer,'alice')
assert.equal(events[0].kind,'approved')
assert.deepEqual(events.filter((e:any)=>e.kind==='submitted').map((e:any)=>e.round),[3,2,1])
assert.equal((await a(activity)).done,1)
const watch=await a('team',{...invite,access:'viewer'})
await c('team',{action:'accept',id:(await c('team',{action:'preview',code:watch.code})).id,code:watch.code})
const snapshot=await c(activity)
assert.equal(snapshot.items.length,1)
assert.equal(snapshot.items[0].actor,'bob')
assert.equal(snapshot.items[0].detail,null)
await c(route+'/member-progress',undefined,403)
const doc='github/readme/'+id
assert.equal((await c(doc)).repo,null)
await a('team',{action:'remove',id,member:carol})
await c(activity,undefined,404)
console.log('PASS chronological team activity, roles, drafts, round authors and reviewers')
const reopened=(await a(board,cmd('reopen',done))).tasks[0]
await a(board,cmd('delete',reopened))
await b(file,undefined,404)
const config={...create,kind:'资料收集',method:'receipt',proof:'file'}
await b(board,config,403)
await a(board,{...config,kind:'硬件'},400)
await a(board,{...config,criteria:'需要检查'},400)
const gather=(await a(board,config)).tasks[0]
const collect=board+'/'+gather.id+'/deliveries'
const worker=(await b(board,cmd('claim',gather))).tasks[0]
await b(collect,form(worker,{},true))
assert.equal((await current()).state,'done')
await a(board,cmd('delete',await current()))
console.log('PASS private drafts, file access, evidence policy, immutable rounds, review decisions, receipt')
const second=(await a(board,create)).tasks[0]
assert.equal(second.number,3)
await b(board,cmd('claim',second))
assert.equal((await b('ideas'))[0].tasks.mine,1)
console.log('PASS task claim race, stale edits, evidence, assignment, return, acceptance, progress, reopen')
await a('journal/'+log.id+'/delete',{confirmId:log.id,version:1},404)
assert.equal((await a('journal')).entries.length,3)
const temp=board+'/'+second.id+'/deliveries'
await b(temp,form(await current(),{action:'draft'},true))
const draftFile=(await b(temp))[0].files[0].id
await a('team',{action:'role',id,member:bob,access:'viewer'})
assert.equal((await b(board)).tasks[0].state,'open')
await b('delivery-files/'+draftFile,undefined,404)
await b(board,create,403)
await b(route+'/experiments',practice(true),403)
await b('journal',{team:true,idea:id,at,body:'no'},403)
await b(route,{notebook:'no',expectedNotebook:'first'},403)
await a('team',{action:'remove',id,member:bob})
assert.equal((await b('ideas')).length,0)
assert.equal((await b('journal')).entries[0].idea,null)
await b('assets/'+pub,undefined,404)
await b(board,undefined,404)
const expired=await a('team',invite)
await pool.query("UPDATE lab.idea_invites SET expires=now()-interval '1 hour' WHERE idea=$1",[id])
await b('team',{action:'preview',code:expired.code},404)
const once=await a('team',invite)
const onceId=(await b('team',{action:'preview',code:once.code})).id
const tries=await Promise.allSettled([b,c].map(request=>request('team',{action:'accept',id:onceId,code:once.code})))
assert.equal(tries.filter(t=>t.status==='fulfilled').length,1)
const roster=(await a('team?idea='+id)).roster
assert.equal(roster.length,2)
await a('team',{action:'remove',id,member:roster[1].id})
const another=await a('team',invite)
const offer=await b('team',{action:'preview',code:another.code})
await a('team',{action:'revoke',id,member:offer.id})
await b('team',{action:'preview',code:another.code},404)
console.log('PASS account isolation, invite lifecycle, roles, notebook conflicts, attribution, journals, attachments, revocation')
await pool.query("INSERT INTO lab.project(idea,feed) VALUES($1,$2)",[id,JSON.stringify({name:'tester/demo',id:101})])
await pool.query("INSERT INTO lab.github_identities(account,github,login) VALUES($1,$2,'test-user')",[carol,carol])
const targeted=(await pool.query(`INSERT INTO lab.idea_invites(idea,github,login,access,remaining,expires,send,repo)
 VALUES($1,$2,'test-user','editor',1,now()+interval '1 day',true,101) RETURNING id`,[id,carol])).rows[0]
assert.equal((await c('team')).pending[0].id,targeted.id)
await b('team',{action:'accept',id:targeted.id},404)
await c('team',{action:'accept',id:targeted.id})
assert.equal((await pool.query('SELECT status FROM lab.repo_invites WHERE idea=$1',[id])).rows[0].status,'queued')
await a('team',{action:'sync',id,repo:101})
assert.ok((await a('team?idea='+id)).sync.error)
// Exercise the real Octokit client against an in-memory transport only.
const network=globalThis.fetch
let writes=0,joined=false
try{
 globalThis.fetch=async(input,options)=>{
  const path=new URL(String(input)).pathname
  if(options?.method==='PUT'){
   assert.equal(path,'/repos/tester/demo/collaborators/test-user')
   writes++
   return Response.json({id:777},{status:201})
  }
  if(path.endsWith('/collaborators'))return Response.json(joined?[{id:carol,type:'User',login:'test-user',role_name:'write'}]:[])
  if(path==='/user/'+carol)return Response.json({id:carol,type:'User',login:'test-user'})
  assert.equal(path,'/repos/tester/demo')
  return Response.json({id:101,owner:{type:'User',id:900001}})
 }
 await storeAccount(alice,{kind:'token',login:'tester',token:'github_pat_localtest'})
 await syncMembers(id)
 const status=async()=>(await pool.query('SELECT status FROM lab.repo_invites WHERE idea=$1',[id])).rows[0].status
 assert.equal(await status(),'pending')
 await syncMembers(id)
 assert.equal(writes,1)
 joined=true
 await syncMembers(id)
 assert.equal(await status(),'joined')
 joined=false
 await syncMembers(id)
 assert.equal(await status(),'removed')
 assert.equal(writes,1)
 console.log('PASS Octokit pending, accepted, removed, no duplicate write')
}finally{globalThis.fetch=network}
// Run the complete read-only evidence path against isolated fake transports.
const check=(await a(board,{...create,kind:'使用测试',criteria:'记录耗时',method:'assist',git:'merged'})).tasks[0]
const runner=(await a(board,cmd('claim',check))).tasks[0]
const evidence=form(runner,{url:'https://example.org/private',github:'https://github.com/tester/demo/pull/41'},true)
const settings=await modelRequest('/api/models/save',alice,{provider:'deepseek',base:'https://api.deepseek.com',model:'qa-model',key:'fake',revision:'initial'}) as any
let target='dev',modelCalls=0
try{
 globalThis.fetch=async(input,options)=>{
  if(String(input)==='https://api.deepseek.com/chat/completions'){
   modelCalls++
   const content=JSON.parse(String(options?.body)).messages[1].content
   assert.ok(content.includes('measured 2.5'))
   assert.ok(!content.includes('example.org'))
   return Response.json({choices:[{message:{content:JSON.stringify({summary:'材料已收到',findings:['缺少测量单位'],suggestion:'请标注单位'})}}]})
  }
  assert.equal(options?.method??'GET','GET')
  const path=new URL(String(input)).pathname
  if(path==='/repos/tester/demo')return Response.json({id:101,default_branch:'main'})
  assert.equal(path,'/repos/tester/demo/pulls/41')
  return Response.json({base:{repo:{id:101},ref:target},merged_at:at,head:{sha:'1'.repeat(40)}})
 }
 await assert.rejects(deliver(alice,id,runner.id,evidence),/默认分支/)
 target='main'
 await deliver(alice,id,runner.id,evidence)
 const record=(await pool.query('SELECT * FROM lab.deliveries WHERE task=$1',[runner.id])).rows[0]
 assert.equal(record.body.verified.target,'main')
 const args={id:record.id,version:runner.version+1,action:'advise',consent:true,images:false,revision:settings.revision,opinion:''}
 await assert.rejects(reviewDelivery(alice,id,runner.id,{...args,consent:false}),/确认/)
 assert.equal(modelCalls,0)
 await reviewDelivery(alice,id,runner.id,args)
 assert.equal(modelCalls,1)
}finally{globalThis.fetch=network}
const preview=(await a(board+'/'+runner.id+'/deliveries'))[0]
assert.equal(preview.status,'pending')
assert.equal(preview.report.findings[0],'缺少测量单位')
console.log('PASS simulated PR read, target branch, model consent, limited evidence, manual decision required')
const readme={path:'README.md',sha:'5'.repeat(40),body:'项目共享说明 ![样图](docs/example.png)',cut:false}
await pool.query('UPDATE lab.project SET feed=feed||$1::jsonb WHERE idea=$2',[JSON.stringify({branch:'main',private:true,readme,commits:[{title:'internal-cache',sha:'3'.repeat(40)}]}),id])
const sharedDoc=await c(doc)
const cached={items:[{author:'@demo',sha:'e'.repeat(40),title:'checked',at}],more:false}
await pool.query("UPDATE lab.project SET feed=feed||$1::jsonb,at=now(),error=NULL WHERE idea=$2",[JSON.stringify({private:false,activity:cached}),id])
assert.equal((await c(route+'/member-progress')).commits[0].author,'@demo')
const tagUpdates=async(version:string,key:string)=>{
 const sha=key.repeat(40),feature={...cached.items[0],sha:'1'.repeat(40),title:'feat!: update'}
 const release={sha,title:'chore(release): v'+version+' · 更新',releaseRefs:['11111111'],at}
 const commits=[release,feature]
 const code={tags:{items:[{tag:'v'+version,sha}],more:false},releases:{items:[],more:false},iterations:{items:[],more:false}}
 await pool.query("UPDATE lab.project SET feed=feed||$1::jsonb WHERE idea=$2",[JSON.stringify({code,commits,activity:{items:commits,more:false}}),id])
 await manage(id)
 return (await pool.query('SELECT state FROM lab.management WHERE idea=$1',[id])).rows[0].state
}
assert.equal((await tagUpdates('1.0.0','a')).version,'1.0.0')
assert.equal((await tagUpdates('1.0.1','b')).version,'1.0.1')
assert.equal((await tagUpdates('1.1.0','c')).version,'1.1.0')
const major=await tagUpdates('2.0.0','d')
assert.equal(major.version,'1.1.0')
assert.equal(major.pendingRemote.version,'2.0.0')
const tagged=await c(route+'/member-progress')
assert.deepEqual(tagged.commits[0].badges,['v2.0.0','大版本待确认'])
assert.deepEqual(tagged.commits[1].badges,['归入 v2.0.0'])
const gitTask=async(git='optional')=>{
 const entry=(await a(board,{...create,proof:'evidence',git})).tasks[0]
 const task=(await a(board,cmd('claim',entry))).tasks[0]
 return {task,path:board+'/'+task.id+'/deliveries'}
}
const byTag=await gitTask(),byCommit=await gitTask('commit')
const tagKey='101:1:'+'d'.repeat(40)+':v2.0.0',commitKey='101:1:'+'1'.repeat(40)+':'
assert.equal(tagged.tags[0].tag,'v2.0.0')
await a(byTag.path,form(byTag.task,{gitRef:'invalid'}),400)
await a(byTag.path,form(byTag.task,{gitRef:tagKey.replace('101:','999:')}),409)
await a(byTag.path,form(byTag.task,{gitRef:tagKey.replace('v2','v3')}),409)
await a(byTag.path,form(byTag.task,{gitRef:tagKey,github:'https://github.com/tester/demo'}),400)
await a(byTag.path,form(byTag.task,{gitRef:tagKey,action:'draft'}))
assert.deepEqual(await c(byTag.path),[])
const gitDraft=(await a(byTag.path))[0]
assert.equal(gitDraft.body.gitProof.key,tagKey)
await a(byTag.path,form(byTag.task,{gitRef:tagKey,revision:String(gitDraft.revision)}))
assert.equal((await c(byTag.path))[0].body.github,'https://github.com/tester/demo/commit/'+'d'.repeat(40))
const onlyPr=await gitTask('pr')
await a(onlyPr.path,form(onlyPr.task,{gitRef:commitKey}),400)
try{
 globalThis.fetch=async(input,opts)=>{
  assert.equal(opts?.method??'GET','GET')
  const path=new URL(String(input)).pathname
  if(path==='/repos/tester/demo')return Response.json({id:101,default_branch:'main'})
  assert.equal(path,'/repos/tester/demo/commits/'+'1'.repeat(40))
  return Response.json({sha:'1'.repeat(40)})
 }
 await deliver(alice,id,byCommit.task.id,form(byCommit.task,{gitRef:commitKey}))
}finally{globalThis.fetch=network}
const proof=(await c(byCommit.path))[0].body
assert.deepEqual(proof.gitProof.badges,['归入 v2.0.0'])
assert.equal(proof.verified.sha,'1'.repeat(40))
const confirmTag={action:'confirmRemote',repo:101,revision:major.revision}
await c(route+'/automation',confirmTag,404)
const updatedTag=await tagUpdates('2.0.0','e')
assert.equal((await c(byTag.path))[0].body.gitProof.sha,'d'.repeat(40))
const movedTag=await gitTask()
await a(movedTag.path,form(movedTag.task,{gitRef:tagKey}),409)
console.log('PASS Git evidence: draft, tag, commit verification, PR policy, repository boundary and immutable SHA')
await a(route+'/automation',confirmTag,409)
const accepted={...confirmTag,revision:updatedTag.revision}
await a(route+'/automation',accepted)
await a(route+'/automation',accepted,409)
assert.equal((await c(route+'/member-progress')).version,'2.0.0')
assert.equal((await tagUpdates('1.0.0','f')).version,'2.0.0')
const lateSha='7'.repeat(40)
const lateCommit={sha:lateSha,at,title:'fix: late tag'}
await pool.query("UPDATE lab.project SET feed=feed||$1::jsonb WHERE idea=$2",[JSON.stringify({commits:[lateCommit]}),id])
await manage(id)
await tagUpdates('2.0.1','7')
const lateDraft=(await pool.query('SELECT versions FROM lab.daily_drafts WHERE idea=$1 ORDER BY id DESC LIMIT 1',[id])).rows[0]
assert.ok(lateDraft.versions.includes('2.0.1'))
console.log('PASS automatic patches and minors, major gate, tag movement, roles, no rollback, SHA labels and late tags')
await pool.query("UPDATE lab.project SET feed=feed||$1::jsonb WHERE idea=$2",[JSON.stringify({private:true}),id])
assert.equal(sharedDoc.readme.body,readme.body)
assert.ok(sharedDoc.readme.images['docs/example.png'])
assert.ok(!JSON.stringify(sharedDoc).includes('internal-cache'))
await b(doc,undefined,404)
try{
 globalThis.fetch=async(input,opts)=>{
  assert.equal(opts?.method||'GET','GET')
  const url=new URL(String(input))
  if(url.pathname==='/repositories/101')return Response.json({id:101,full_name:'tester/demo',default_branch:'main'})
  assert.equal(url.pathname,'/repos/tester/demo/commits')
  assert.ok(['1','2'].includes(url.searchParams.get('page')||''))
  return Response.json([{sha:'9'.repeat(40),author:{login:'ts-author'},commit:{message:'new work',committer:{date:at},author:{email:'private@example.org'}}}])
 }
 const livePrivate=await memberProgress(carol,id)
 assert.equal(livePrivate.commits[0].author,'@ts-author')
 const codePage=await memberProgress(carol,id,2)
 assert.equal(codePage.commits[0].author,'@ts-author')
 assert.ok(!JSON.stringify(codePage).includes('private@example.org'))
}finally{globalThis.fetch=network}
await a('team',{action:'role',id,member:carol,access:'viewer'})
assert.equal((await c(doc)).readme.body,readme.body)
await c(route+'/member-progress',undefined,403)
const observerDelivery=(await c(byTag.path))[0].body
assert.ok(!observerDelivery.gitProof&&!observerDelivery.github&&!observerDelivery.verified)
await c('team',{action:'leave',id})
await c(doc,undefined,404)
await c(sharedDoc.readme.images['docs/example.png'].slice(5),undefined,404)
console.log('PASS README for all project roles, image authorization, GitHub pagination and attribution')
await c('team?idea='+id,undefined,404)
await pool.query('DELETE FROM lab.project WHERE idea=$1',[id])
assert.equal((await pool.query('SELECT * FROM lab.team_sync WHERE idea=$1',[id])).rowCount,0)
const calls:string[]=[]
const api={request:async(path:string,params:any)=>{
 calls.push(path)
 if(path.startsWith('PUT ')){
  assert.equal(params.username,'renamed');assert.equal(params.permission,undefined)
  return {status:201}
 }
 if(path.includes('collaborators'))return {data:[{id:42,type:'User'},{id:43,type:'Bot'},{id:44,type:'User',login:'renamed',role_name:'write'}]}
 if(path.includes('account_id'))return {data:{type:'User',id:44,login:'renamed'}}
 return {data:{id:101,owner:{id:42,type:'User'}}}
}} as any
const members=await readMembers(api,'tester/demo',101)
assert.deepEqual(members.members,[{github:44,login:'renamed',role:'write'}])
assert.equal(await sendInvite(api,'tester/demo',44,false),'pending')
assert.equal(calls.filter(x=>x.startsWith('PUT ')).length,1)
console.log('PASS targeted identity, queue, disconnect, leave and simulated GitHub responses')
await pool.end()
