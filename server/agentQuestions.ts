import {randomUUID} from 'node:crypto'
import {clean,ensure,pool,projectAccess} from './store.ts'
import type {AgentNotice,AgentSettings,OpenQuestion} from '../src/projectAgent.ts'

type QuestionInput={action?:string;request?:string;id?:number;revision?:string;question?:string;modelRevision?:string;useModel?:boolean;consent?:boolean}
export type QuestionJob={idea:number;account:number;request:string;revision:string;question:string;useModel:boolean;lease:string}

// The workspace badge never needs the conversation text, project name or model input.
export async function agentNotices(account:number):Promise<AgentNotice[]>{
 const rows=await pool.query(`SELECT DISTINCT ON(q.idea) q.idea,q.state,q.request,q.turn,
   (count(q.turn) OVER (PARTITION BY q.idea))::int AS unread
  FROM lab.agent_questions q JOIN public.ideas i ON i.id=q.idea
   JOIN lab.account_policy u ON u.account=q.account AND NOT u.disabled
   LEFT JOIN lab.idea_members m ON m.idea=i.id AND m.account=q.account
  WHERE q.account=$1 AND q.state<>'read' AND NOT i.archived AND (i.account_id=$1 OR m.access='editor')
  ORDER BY q.idea,q.turn DESC NULLS FIRST`,[account])
 return rows.rows
}
export async function openQuestion(account:number,idea:number):Promise<OpenQuestion|undefined>{
 return (await pool.query(`SELECT request,question,state,at,use_model AS "useModel" FROM lab.agent_questions
  WHERE idea=$1 AND account=$2 AND turn IS NULL`,[idea,account])).rows[0]
}
function requestKey(data:QuestionInput){
 ensure(typeof data.request==='string'&&/^[a-f0-9]{32}$/.test(data.request),'本次提问编号无效。')
 return data.request
}
export async function changeQuestion(account:number,idea:number,data:QuestionInput){
 await projectAccess(account,idea,true)
 if(data.action==='read'){
  ensure(Number.isSafeInteger(data.id)&&data.id!>0&&data.id!<=2147483647,'回答编号无效。')
  // Reading an older answer must not consume a new one that arrived meanwhile.
  await pool.query(`UPDATE lab.agent_questions SET state='read' WHERE idea=$1 AND account=$2
    AND state='ready' AND turn=$3`,[idea,account,data.id])
  return
 }
 const request=requestKey(data)
 if(data.action==='discard'){
  await pool.query(`DELETE FROM lab.agent_questions WHERE idea=$1 AND account=$2 AND request=$3 AND state='failed'`,[idea,account,request])
  return
 }
 ensure(data.action==='submit','不支持此操作。')
 const question=clean(data.question,2200,true)
 const model=data.useModel===true
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  const row=(await c.query(`SELECT a.config,a.revision FROM lab.project_agents a
   JOIN public.ideas i ON i.id=a.idea JOIN lab.account_policy u ON u.account=a.account
   WHERE a.idea=$1 AND a.account=$2 AND NOT i.archived AND NOT u.disabled
    AND (i.account_id=$2 OR EXISTS(SELECT 1 FROM lab.idea_members WHERE idea=$1 AND account=$2 AND access='editor'))
   FOR UPDATE OF a`,[idea,account])).rows[0]
  ensure(row,'项目已变化，请重新打开助手。',409)
  ensure(data.revision===row.revision,'项目助手设置已更新，请重新确认。',409)
  const config:AgentSettings=row.config
  if(model)ensure(data.consent===true&&config.scope!=='none'&&config.modelRevision&&config.modelRevision===data.modelRevision,
   '请先确认模型和发送范围。',409)
  const old=(await c.query(`SELECT q.request,coalesce(q.question,d.question) AS question,q.use_model FROM lab.agent_questions q
   LEFT JOIN lab.agent_dialog d ON d.id=q.turn
   WHERE q.idea=$1 AND q.account=$2 AND (q.request=$3 OR q.turn IS NULL)
   ORDER BY (q.request=$3) DESC LIMIT 1`,[idea,account,request])).rows[0]
  if(old){
   ensure(old.request===request,'这个项目还有一条提问待处理。',409)
   ensure(old.question===question&&old.use_model===model,'提问编号已使用。',409)
  }else{
   await c.query(`INSERT INTO lab.agent_questions(idea,account,request,revision,question,use_model,state)
    VALUES($1,$2,$3,$4,$5,$6,'queued')`,[idea,account,request,row.revision,question,model])
  }
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}

// Claim the existing per-account agent lease as well as the private queue row.
// No transaction is held open during repository access or model inference.
export async function claimQuestion():Promise<QuestionJob|undefined>{
 const lease=randomUUID()
 const row=await pool.query(`WITH candidate AS (
  SELECT a.idea,a.account,q.request FROM lab.agent_questions q
   JOIN lab.project_agents a USING(idea,account)
   JOIN public.ideas i ON i.id=q.idea JOIN lab.account_policy u ON u.account=q.account
  WHERE q.state='queued' AND q.revision=a.revision AND NOT i.archived AND NOT u.disabled
   AND (a.lease_until IS NULL OR a.lease_until<=now())
   AND (i.account_id=q.account OR EXISTS(SELECT 1 FROM lab.idea_members m WHERE m.idea=q.idea AND m.account=q.account AND m.access='editor'))
  ORDER BY q.at LIMIT 1 FOR UPDATE OF a,q SKIP LOCKED
 ), claimed AS (
  UPDATE lab.project_agents a SET lease=$1,lease_until=now()+interval '4 minutes'
  FROM candidate c WHERE a.idea=c.idea AND a.account=c.account RETURNING c.idea,c.account,c.request
 )
 UPDATE lab.agent_questions q SET state='running',started=now()
 FROM claimed c WHERE (q.idea,q.account,q.request)=(c.idea,c.account,c.request)
 RETURNING q.idea,q.account,q.request,q.revision,q.question,q.use_model AS "useModel"`,[lease])
 return row.rowCount?{...row.rows[0],lease}:undefined
}
export async function finishQuestion(job:QuestionJob){
 // Successful answers and receipts are committed together in saveTurn.
 // Never repeat an uncertain model call on timeout or process restart.
 const {account,idea,request,lease}=job
 await pool.query(`UPDATE lab.agent_questions SET state='failed'
  WHERE idea=$1 AND account=$2 AND request=$3 AND state='running'`,[idea,account,request])
 await pool.query('UPDATE lab.project_agents SET lease=NULL,lease_until=NULL WHERE idea=$1 AND account=$2 AND lease=$3',[idea,account,lease])
}
export async function expireQuestions(){
 await pool.query(`UPDATE lab.agent_questions q SET state='failed' FROM lab.project_agents a
  JOIN public.ideas i ON i.id=a.idea JOIN lab.account_policy u ON u.account=a.account
  WHERE a.idea=q.idea AND a.account=q.account AND q.turn IS NULL AND q.state<>'failed'
   AND (q.revision<>a.revision OR i.archived OR u.disabled
    OR q.state='running' AND (a.lease_until IS NULL OR a.lease_until<=now() OR q.started<now()-interval '4 minutes')
    OR q.state='queued' AND q.at<now()-interval '10 minutes')`)
}
export async function clearQuestions(account:number,idea:number,revision:string){
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  const row=await c.query(`SELECT 1 FROM lab.project_agents WHERE idea=$1 AND account=$2 AND revision=$3
   AND (lease_until IS NULL OR lease_until<=now()) FOR UPDATE`,[idea,account,revision])
  ensure(row.rowCount,'请等待本轮结束后再清空。',409)
  const pending=await c.query(`SELECT 1 FROM lab.agent_questions WHERE idea=$1 AND account=$2 AND state IN ('queued','running')`,[idea,account])
  ensure(!pending.rowCount,'请等待回答完成后再清空。',409)
  await c.query('DELETE FROM lab.agent_questions WHERE idea=$1 AND account=$2',[idea,account])
  await c.query('DELETE FROM lab.agent_dialog WHERE idea=$1 AND account=$2',[idea,account])
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}
