import {randomUUID} from 'node:crypto'
import {pool,Problem} from './store.ts'
import {diffSample} from './github.ts'
import {practiceModel} from './ai.ts'

// Only the summary is persisted. The raw patch never enters the project feed,
// journal, public site, or the general-purpose practice agent.
async function nextReview(){
 const match=` FROM lab.management m JOIN public.ideas i ON i.id=m.idea JOIN lab.project p ON p.idea=m.idea
  WHERE NOT i.archived AND m.repo_id::text=p.feed->>'id' AND m.state->>'queued'=p.feed#>>'{commits,0,sha}'
  AND m.state->>'model' IS NOT NULL`
 const row=(await pool.query(`SELECT i.account_id,m.idea,m.repo_id,m.state,p.feed->>'name' AS name,
   p.feed#>>'{commits,0,title}' AS title`+match+' ORDER BY p.at LIMIT 1')).rows[0]
 if(!row)return false
 const {state:s,idea,account_id:user}=row
 const keys=[idea,user,s.revision,row.repo_id]
 const unchanged=match+` AND m.idea=$1 AND i.account_id=$2 AND m.state->>'revision'=$3 AND m.repo_id=$4`
 const valid=async()=>!!(await pool.query('SELECT 1'+unchanged+
  ` AND EXISTS (SELECT 1 FROM lab.model_settings a WHERE a.account=i.account_id AND a.revision=m.state->>'model')`,keys)).rowCount
 try{
  if(!await valid())throw new Problem('模型设置有变化，请重新确认。',409)
  const {samples,stats}=await diffSample(user,row.name,s.queued)
  const input=JSON.stringify([{kind:'提交',title:row.title},...samples])
  // Enforce local-only even for public repositories.
  const result=await practiceModel(user,s.model,true,input,valid)
  s.review={sha:s.queued,summary:result.method,next:result.next,stats,model:result.model}
  delete s.reviewError
 }catch(e){
  if(e instanceof Problem&&e.message.includes('模型正忙'))return false
  s.reviewError=e instanceof Problem?e.message:'本次差异分析未完成，保留规则摘要。'
 }
 delete s.queued
 s.revision=randomUUID()
 await pool.query(`UPDATE lab.management SET state=$5 WHERE idea=$1 AND state->>'revision'=$3 AND EXISTS (SELECT 1`+unchanged+')',[...keys,s])
 return true
}
export function startCodeReview(){
 let running=false
 const tick=async()=>{
  if(running)return
  running=true
  try{while(await nextReview()){ /* drain pending heads */ }}
  catch{console.warn('Local code analysis deferred')}
  finally{running=false}
 }
 void tick()
 setInterval(tick,15000).unref()
}
