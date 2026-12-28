import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {connect,db,pool,addIdea} from '../server/store.ts'
import {initHistory} from '../server/history.ts'
import {initTeams} from '../server/teamSchema.ts'
import {initJournal,journal,writeJournal} from '../server/journal.ts'
import {initPlatform} from '../server/platform.ts'
import {initGitHub} from '../server/githubAccounts.ts'
import {isolateAccounts} from '../server/isolation.ts'
import {initTasks} from '../server/tasks.ts'
import {initDeliveries} from '../server/deliverySchema.ts'
import {initAutomation} from '../server/automation.ts'
import {initProjectAgents} from '../server/agentSchema.ts'
import {agentStatus,agentCommand,runAgent,answerNext} from '../server/projectAgent.ts'
import {agentNotices,changeQuestion,claimQuestion,expireQuestions} from '../server/agentQuestions.ts'
import {modelRequest,preferences} from '../server/ai.ts'
import {dailyText,dueDays} from '../server/agentJournal.ts'
import {agentDefaults} from '../src/projectAgent.ts'
import {validateBody} from '../server/inputs.ts'
import {parseAdvice} from '../server/agentSkills.ts'
import {dayAt} from '../server/agentContext.ts'

assert.equal(process.env.AGENT_TEST,'isolated')
const dest=new URL(process.env.DATABASE_URL!)
assert.equal(dest.hostname,'idealab-mail-db')
assert.equal(dest.pathname,'/agent_suite')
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
await initProjectAgents()
const q=pool.query.bind(pool)
const network=globalThis.fetch
const person=async(name:string)=>await db.create({collection:'users',data:{name,email:randomUUID()+'@example.org',password:randomUUID(),role:'member'}}) as any
const a=await person('team-a'),b=await person('team-b'),v=await person('observer'),o=await person('external')
const {id}=await addIdea(a.id,{description:'PLATFORM-ONLY 内容不应出现在模型输入'})
const idea=Number(id)
await q("INSERT INTO lab.idea_members(idea,account,access) VALUES($1,$2,'editor'),($1,$3,'viewer')",[idea,b.id,v.id])
const begin=new Date(dayAt(new Date())+'T20:55:00+08:00')
const end=new Date(+begin+5*60000)
const day=dayAt(begin)
const sha='a'.repeat(40)
const commits=[{sha,title:'feat: collect experiment measurements',at:begin.toISOString(),author:'PRIVATE-AUTHOR'}]
const repo={name:'demo/test',id:621,private:false,branch:'main',description:'case',commits,activity:{items:commits,more:false},
 readme:{body:'readme-only\n```ts\nHIDDEN-CODE\n```\npassword=HIDDEN-SECRET\n[link](https://example.org/never)'}}
await q('INSERT INTO lab.project(idea,feed) VALUES ($1,$2)',[idea,repo])
await q("INSERT INTO lab.idea_tasks(idea,number,author,title,kind,detail,changed) VALUES ($1,1,$2,'TASK-ONLY','硬件','try this',$3)",[idea,a.id,begin])
await writeJournal(a,null,false,{idea,body:'PRIVATE-JOURNAL',at:begin.toISOString()})
await writeJournal(b,null,false,{idea,body:'TEAM-NOTE',team:true,at:begin.toISOString()})
const personal=(user:typeof a,params:Record<string,string>={})=>journal(user,new URLSearchParams({scope:'personal',...params}))
const projectNotes=()=>journal(a,new URLSearchParams({idea:String(idea)}))
const noteAt=begin.toISOString()
for(let n=1;n<=21;n++)await writeJournal(a,null,false,{body:'PRIVATE-LESSON-'+n,at:noteAt})
await writeJournal(b,null,false,{body:'PRIVATE-OTHER',at:noteAt})
await q("INSERT INTO lab.daily_drafts(idea,repo_id,day,at,token,notes,versions,body) VALUES($1,621,$2,$3,'demo','[]','[]','DRAFT-ONLY')",[idea,day,begin])
const notes=await personal(a)
assert.ok(notes.more&&notes.entries.length===20&&!notes.drafts.length)
assert.ok(notes.entries.every(entry=>!entry.idea&&!entry.team&&entry.body.startsWith('PRIVATE-LESSON-')))
assert.deepEqual((await personal(a,{before:noteAt,last:String(notes.entries.at(-1)!.id)})).entries.map(e=>e.body),['PRIVATE-LESSON-1'])
assert.deepEqual((await personal(b)).entries.map(e=>e.body),['PRIVATE-OTHER'])
assert.equal((await personal(a,{q:'TEAM-NOTE'})).entries.length,0)
assert.equal((await personal(a,{q:'lesson-21'})).entries.length,1)
await assert.rejects(personal(a,{idea:String(idea)}),/范围/)
const dev=await projectNotes()
assert.equal(dev.entries.length,2)
assert.equal(dev.drafts.length,1)
const editLog={at:noteAt,version:1,body:'do not move'}
await assert.rejects(writeJournal(a,notes.entries[0].id,false,{...editLog,idea,team:true}),/已更改/)
await assert.rejects(writeJournal(a,dev.entries.find(e=>!e.team)!.id,false,editLog),/已更改/)
await assert.rejects(writeJournal(b,notes.entries[0].id,false,editLog),/已删除/)
console.log('PASS personal journal isolation, search, pagination, project drafts, author and scope checks')
await q("INSERT INTO public.experiments(idea_id,method,result,created_at,updated_at) VALUES($1,'PRIVATE-EXPERIMENT','still private',$2,$2)",[idea,begin])
const path='/api/ideas/'+idea+'/project-agent'
for(const values of [{account:23},{autoModel:1},{scope:[]},{confirmAuto:'yes'},{question:{command:'bad'}}])assert.throws(()=>validateBody(path,values))
assert.throws(()=>parseAdvice({answer:'bad refs',ideas:[{title:'hello',detail:'hi',refs:['fake']}]},['I'],false))
await assert.rejects(agentStatus(o.id,idea),/不存在/)
await assert.rejects(agentStatus(v.id,idea),/观察者/)
const status=()=>agentStatus(a.id,idea)
const initial=await status()
assert.equal(initial.config.watch,false)
const local=await agentCommand(a.id,idea,{action:'ask',question:'新建任务：第一次使用测试',revision:initial.revision})
assert.equal(local.turns[0].reply.action?.kind,'task')
assert.equal((await q('SELECT * FROM lab.idea_tasks WHERE idea=$1',[idea])).rowCount,1)
assert.equal((await agentStatus(b.id,idea)).turns.length,0)
const ticket=()=>randomUUID().replaceAll('-','')
const ask={action:'submit',request:ticket(),question:'当前有哪些待认领的任务？',revision:initial.revision,useModel:false}
const submit=(data:Parameters<typeof changeQuestion>[2])=>changeQuestion(a.id,idea,data)
const queuePath=path+'/question'
validateBody(queuePath,ask)
for(const invalid of [{account:a.id},{request:[]},{consent:42},{question:{text:'a'}},{id:'5'}])assert.throws(()=>validateBody(queuePath,invalid))
await assert.rejects(changeQuestion(v.id,idea,ask),/观察者/)
await assert.rejects(changeQuestion(o.id,idea,ask),/不存在/)
await assert.rejects(submit({...ask,request:'xyz'}),/编号/)
await assert.rejects(submit({...ask,useModel:true,consent:true}),/确认/)
await assert.rejects(submit({...ask,revision:'stale'}),/更新/)
await Promise.all([submit(ask),submit(ask)])
await assert.rejects(submit({...ask,request:ticket()}),/待处理/)
await assert.rejects(submit({...ask,question:'改过的问题'}),/已使用/)
assert.equal((await status()).pending?.question,ask.question)
assert.equal((await agentStatus(b.id,idea)).pending,undefined)
assert.equal((await agentNotices(b.id)).length,0)
const notices=async()=> (await agentNotices(a.id)).filter(n=>n.idea===idea)
assert.equal((await notices())[0].state,'queued')
assert.ok(!JSON.stringify(await notices()).includes(ask.question))
await assert.rejects(agentCommand(a.id,idea,{action:'clear',revision:initial.revision,confirmAuto:true}),/等待/)
assert.equal((await Promise.all([answerNext(),answerNext()])).filter(Boolean).length,1)
const first=(await notices())[0]
assert.equal(first.state,'ready')
assert.equal(first.unread,1)
assert.equal((await status()).pending,undefined)
assert.equal((await status()).turns.at(-1)?.id,first.turn)
await submit(ask)
assert.equal(await answerNext(),false)
await submit({...ask,request:ticket(),question:'新建任务：复核硬件照片'})
await answerNext()
const second=(await notices())[0]
assert.equal(second.unread,2)
assert.notEqual(first.turn,second.turn)
await changeQuestion(b.id,idea,{action:'read',id:first.turn!})
assert.equal((await notices())[0].unread,2)
await submit({action:'read',id:first.turn!})
assert.equal((await notices())[0].turn,second.turn)
await submit({action:'read',id:second.turn!})
assert.equal((await notices()).length,0)
assert.equal((await q('SELECT * FROM lab.idea_tasks WHERE idea=$1',[idea])).rowCount,1)
const lost={...ask,request:ticket()}
await submit(lost)
assert.ok(await claimQuestion())
await q("UPDATE lab.project_agents SET lease_until=now()-interval '1 minute' WHERE idea=$1 AND account=$2",[idea,a.id])
await expireQuestions()
assert.equal((await notices())[0].state,'failed')
assert.equal(await answerNext(),false)
await submit({action:'discard',request:lost.request})
assert.equal((await notices()).length,0)
console.log('PASS private background questions, idempotent send, concurrent workers, targeted read receipts, interrupted jobs and proposal-only actions')
const settings={action:'settings',revision:initial.revision,watch:true,dailyMode:'team',time:'21:00',focus:'PRIVATE-FOCUS',autoModel:true,scope:'repository',consent:true,confirmAuto:true}
await assert.rejects(agentCommand(b.id,idea,settings),/负责人/)
const profile=await modelRequest('/api/models/save',a.id,{revision:'initial',provider:'deepseek',model:'test-model',base:'https://api.deepseek.com',key:'test-only'}) as any
const request={...settings,modelRevision:profile.revision}
await assert.rejects(agentCommand(a.id,idea,{...request,consent:false}),/确认/)
await assert.rejects(agentCommand(a.id,idea,{...request,confirmAuto:false}),/确认/)
const configured=await agentCommand(a.id,idea,request,begin)
assert.deepEqual(dueDays(configured.config,begin),[])
assert.deepEqual(dueDays(configured.config,end),[day])
assert.equal(dueDays({...agentDefaults,watch:true},end).length,0)
await assert.rejects(agentCommand(a.id,idea,request),/更新/)
console.log('PASS membership, user-scoped dialogue, input allowlist, proposal-only actions and revision-bound consent')
let calls=0,fail=false,chat=false
const transcript:string[]=[]
try{
 globalThis.fetch=async(input,opts)=>{
  const url=String(input)
  if(url.includes('api.github.com')){
   assert.equal(opts?.method||'GET','GET')
   const p=new URL(url).pathname
   if(p==='/repos/demo/test')return Response.json({id:621,private:false,full_name:'demo/test'})
   if(p.includes('/git/trees/'))return Response.json({tree:[{type:'blob',path:'src/pages/index.ts'},{type:'blob',path:'tests/check.ts'},{type:'blob',path:'.env'}]})
  if(p.includes('/commits/'))return Response.json({sha:repo.commits[0].sha,stats:{additions:80,deletions:3},files:[{filename:'src/index.ts',patch:'HIDDEN-PATCH'}]})
   throw Error(p)
  }
  assert.equal(url,'https://api.deepseek.com/chat/completions')
  calls++
  const raw=String(opts?.body)
  transcript.push(raw)
  assert.ok(raw.includes('readme-only'))
  assert.ok(raw.includes('src × 1'))
  assert.ok(!/PLATFORM-ONLY|TASK-ONLY|PRIVATE-|TEAM-NOTE|HIDDEN-|example.org|test-only/.test(raw))
  if(!chat)assert.ok(!raw.includes('chat-only'))
  if(fail)return new Response('unavailable',{status:503})
  const advice={title:'可回放的测量集',detail:'结合 C1 将同一样例连续测量三次，比较两种采样设置。',check:'输出一份对照表',refs:['C1','invented']}
  const content=JSON.stringify({answer:'最近添加了实验数据采集。',refs:['C1'],ideas:[advice],improvements:[advice],plan:[advice],
   action:{kind:'task',title:'记录复测',body:'保存重复采样记录',check:'得到三条记录'}})
  const chunk={id:'one',object:'chat.completion.chunk',created:1,model:'test-model',choices:[{index:0,delta:{role:'assistant',content},finish_reason:'stop'}]}
  return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}})
 }
 await Promise.all([runAgent(a.id,idea,{now:begin}),runAgent(a.id,idea,{now:begin})])
 const after=await status()
 assert.equal(after.brief?.engine,'test-model',JSON.stringify({warning:after.warning,notice:after.brief?.notice,calls}))
 assert.equal(after.repository?.stats?.files,2)
 assert.equal(after.repository?.stats?.tests,1)
 assert.equal(after.repository?.stats?.changes?.add,80)
 assert.equal(after.review,0)
 assert.equal(after.brief.action,undefined)
 assert.deepEqual(after.brief.ideas[0].refs,['C1'])
 assert.equal(calls,1)
 const query=await agentCommand(a.id,idea,{action:'ask',question:'还有哪些任务待认领？',revision:configured.revision,modelRevision:profile.revision,useModel:true,consent:true})
 assert.equal(query.turns.at(-1)?.reply.engine,'本地规则')
 assert.match(query.turns.at(-1)!.reply.answer,/TASK-ONLY/)
 const apply=await agentCommand(a.id,idea,{action:'ask',question:'把第一条改进建议转成任务',revision:configured.revision,modelRevision:profile.revision,useModel:true,consent:true})
 assert.equal(apply.turns.at(-1)?.reply.action?.kind,'task')
 assert.match(apply.turns.at(-1)!.reply.action!.body,/提交 aaaaaaaa/)
 assert.equal(apply.turns.at(-1)?.reply.action?.title,'可回放的测量集')
 assert.equal((await q('SELECT * FROM lab.idea_tasks WHERE idea=$1',[idea])).rowCount,1)
 assert.equal(calls,1)
 assert.equal(after.day,undefined)
 await runAgent(a.id,idea,{now:end})
 const saved=await status()
 assert.ok(saved.day?.entry)
 const entries=()=>q('SELECT j.* FROM lab.journal j JOIN lab.agent_days d ON j.id=d.entry WHERE d.idea=$1 ORDER BY d.day DESC',[idea])
 let logs=await entries()
 assert.equal(logs.rowCount,1)
 assert.equal(logs.rows[0].team_idea,idea)
 assert.ok(logs.rows[0].body.includes('TASK-ONLY')&&logs.rows[0].body.includes('TEAM-NOTE'))
 assert.ok(logs.rows[0].body.includes('可回放的测量集'))
 assert.ok(!logs.rows[0].body.includes('C1')&&logs.rows[0].body.includes('提交 aaaaaaaa'))
 assert.ok(logs.rows[0].body.includes('参考提交 · [aaaaaaaa](https://github.com/demo/test/commit/'))
 assert.ok(!logs.rows[0].body.includes('PRIVATE-'))
 assert.ok((await journal(v,new URLSearchParams({idea:String(idea)}))).entries.some(x=>x.automatic))
 assert.equal((await personal(a,{q:'开发日志'})).entries.length,0)
 assert.ok((await personal(v)).entries.length===0)
 await runAgent(a.id,idea,{now:end})
 assert.equal((await entries()).rows[0].version,1)
 assert.equal(calls,1)
 console.log('PASS concurrent agent run, live Pi transport with simulated DeepSeek, repository-only disclosure, 21:00 team journal and deduplication')
 const update=async(n:number)=>{
  repo.commits.unshift({...commits[0],sha:String(n).repeat(40),title:'feat: collect experiment measurements '+n})
  await q('UPDATE lab.project SET feed=$1 WHERE idea=$2',[repo,idea])
 }
 await update(2)
 await runAgent(a.id,idea,{now:end})
 assert.equal(calls,2)
 logs=await entries()
 assert.equal(logs.rowCount,1)
 assert.equal(logs.rows[0].version,2)
 const ownLog=logs.rows[0]
 await writeJournal(a,ownLog.id,false,{at:ownLog.happened_at.toISOString(),version:ownLog.version,idea,team:true,body:'人的修改'})
 await update(3)
 await runAgent(a.id,idea,{now:end})
 assert.equal(calls,2)
 assert.equal((await status()).calls,2)
 assert.equal((await entries()).rows[0].body,'人的修改')
 assert.ok((await status()).day?.locked)
 await writeJournal(a,ownLog.id,true,{version:3,confirmId:ownLog.id})
 await runAgent(a.id,idea,{now:end})
 assert.equal((await entries()).rowCount,0)
 assert.equal((await status()).day?.entry,null)
 console.log('PASS late data coalescing, two-call budget, human edits and deletion preserved')
 chat=true
 const message={action:'ask',question:'chat-only 请给出一个任务',useModel:true,revision:configured.revision,modelRevision:profile.revision,consent:true}
 const manual={...message,action:'submit',request:ticket()}
 await assert.rejects(submit({...manual,consent:false}),/确认/)
 await submit(manual)
 assert.equal((await notices())[0].state,'queued')
 await answerNext()
 assert.equal((await notices())[0].state,'ready')
 assert.equal((await status()).turns.at(-1)?.reply.engine,'test-model')
 assert.equal((await status()).calls,2)
 await submit(manual)
 assert.equal(await answerNext(),false)
 assert.equal(calls,3)
 await assert.rejects(agentCommand(a.id,idea,{...message,consent:false}),/确认/)
 const reply=await agentCommand(a.id,idea,message)
 assert.equal(reply.turns.at(-1)?.reply.action?.kind,'task')
 await agentCommand(a.id,idea,{...message,question:'如何验证上一项？'})
 assert.match(transcript.at(-1)!,/chat-only/)
 fail=true
 const fallback=await agentCommand(a.id,idea,message)
 assert.equal(fallback.turns.at(-1)?.reply.engine,'本地规则')
 assert.ok(fallback.turns.at(-1)?.reply.notice)
 assert.equal((await preferences(a.id)).used,6)
 await agentCommand(a.id,idea,{action:'clear',confirmAuto:true,revision:configured.revision})
 assert.equal((await status()).turns.length,0)
 assert.equal((await notices()).length,0)
 await submit({...manual,request:ticket()})
 const missed=new Date(+end+86400000),now=new Date(+end+2*86400000)
 const privateCommit={...commits[0],sha:'5'.repeat(40),at:now.toISOString(),title:'PRIVATE-COMMIT'}
 await q('UPDATE lab.project SET feed=$1 WHERE idea=$2',[{...repo,private:true,commits:[privateCommit,...commits]},idea])
 const switched=await status()
 assert.equal(switched.config.scope,'none')
 assert.equal(switched.pending,undefined)
 assert.equal(await answerNext(),false)
 assert.equal(switched.brief?.engine,'本地规则')
 await assert.rejects(agentCommand(a.id,idea,{...request,revision:switched.revision}),/私有仓库/)
 const scan=()=>runAgent(a.id,idea,{now})
 const hidden=await writeJournal(a,null,false,{idea,body:'PRIVATE-LATER',at:now.toISOString()})
 const info={idea,account:a.id,day:dayAt(now)}
 assert.equal(await dailyText({...info,team:true}),null)
 assert.ok((await dailyText({...info,team:false}))?.includes('PRIVATE-LATER'))
 await scan()
 const later=await entries()
 assert.equal(later.rowCount,0)
 assert.equal((await q('SELECT 1 FROM lab.agent_days WHERE idea=$1 AND day>$2',[idea,day])).rowCount,0)
 assert.deepEqual((await q('SELECT id FROM lab.journal WHERE coalesce(team_idea,idea)=$1 AND happened_at>$2',[idea,end])).rows,[{id:hidden.id}])

 // Backfill a previously empty date from a late public commit. A task change
 // alone qualifies the following day, without exposing its private note.
 repo.commits.unshift({...commits[0],sha:'4'.repeat(40),at:missed.toISOString(),title:'late public change'})
 await q('UPDATE lab.project SET feed=$1,at=now() WHERE idea=$2',[repo,idea])
 await q('UPDATE lab.idea_tasks SET changed=$2 WHERE idea=$1',[idea,now])
 await scan()
 const filled=await entries()
 assert.equal(filled.rowCount,2)
 assert.match(filled.rows[1].body,/late public change/)
 assert.match(filled.rows[0].body,/TASK-ONLY/)
 assert.ok(filled.rows.every(r=>r.version===1&&!r.body.includes('PRIVATE-')))
 await scan()
 assert.deepEqual((await entries()).rows,filled.rows)
 await q('UPDATE lab.idea_tasks SET changed=$2 WHERE idea=$1',[idea,begin])
 assert.equal(await dailyText({...info,team:true}),null)
 await scan()
 assert.deepEqual((await entries()).rows,filled.rows)
 assert.equal(calls,6)
 console.log('PASS empty and private-only dates skipped, late commits and tasks backfilled once, prior reports preserved')
 await q("UPDATE lab.idea_members SET access='viewer' WHERE idea=$1 AND account=$2",[idea,b.id])
 assert.equal((await q('SELECT 1 FROM lab.project_agents WHERE account=$1 AND idea=$2',[b.id,idea])).rowCount,0)
 const {revision}=await status()
 await q('UPDATE public.ideas SET archived=true WHERE id=$1',[idea])
 await assert.rejects(agentCommand(a.id,idea,{action:'ask',question:'x',revision}),/归档/)
 console.log('PASS chat memory, service fallback, clearing, private repository transition, restart catch-up, member revocation, archive')
}finally{
 globalThis.fetch=network
 await pool.end()
 await db.destroy()
}
