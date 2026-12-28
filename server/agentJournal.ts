import {pool} from './store.ts'
import {dayAt,hash,mask,short} from './agentContext.ts'
import {journalExcerpt} from './journalExcerpt.ts'
import {advice} from '../src/automation.ts'
import type {RepoFeed} from './agentRepository.ts'
import type {Change} from '../src/integration.ts'
import {readableBrief,type AgentSettings,type Brief} from '../src/projectAgent.ts'

const esc=(s:string,n=180)=>short(mask(s),n).replace(/[\\`*_[\]<>!~&|#]/g,'\\$&')
const previous=(day:string,days:number)=>new Date(Date.parse(day)-days*86400000).toISOString().slice(0,10)
export function dueDays(config:AgentSettings,now:Date){
 if(!config.watch||config.daily==='legacy'||!config.since)return []
 const day=dayAt(now)
 const clock=new Date(+now+28800000).toISOString().slice(11,16)
 const end=clock>=config.time?day:previous(day,1)
 return Array.from({length:7},(_,i)=>previous(end,i)).filter(d=>d>=config.since)
}
type DayInfo={idea:number;account:number;day:string;team:boolean;feed?:RepoFeed;report?:Brief;warning?:string}
export async function dailyText({idea,account,day,team,feed:f,report,warning}:DayInfo){
 const start=Date.parse(day+'T00:00:00+08:00'),end=start+86400000
 const params=[idea,new Date(start),new Date(end)]
 const allowed=f&&(!team||f.private===false&&!warning)
 const commits:Change[]=allowed?(await pool.query(`SELECT info FROM lab.agent_commits WHERE idea=$1 AND at>=$2 AND at<$3
   AND repo_id=$4 ORDER BY at DESC,sha LIMIT 100`,[...params,f.id])).rows.map(r=>r.info):[]
 const tasks=(await pool.query(`SELECT t.number,t.title,t.state,a.name FROM lab.idea_tasks t
  LEFT JOIN public.users a ON a.id=t.assignee WHERE t.idea=$1 AND t.changed>=$2 AND t.changed<$3
  ORDER BY t.number DESC LIMIT 40`,params)).rows
 const deliveries=(await pool.query(`SELECT t.number,t.title,a.name,d.status,d.round,
   d.at>=$2 AND d.at<$3 AS submitted,d.reviewed>=$2 AND d.reviewed<$3 AS judged
   FROM lab.deliveries d JOIN lab.idea_tasks t ON t.id=d.task JOIN public.users a ON a.id=d.author
   WHERE t.idea=$1 AND d.status<>'draft' AND ((d.at>=$2 AND d.at<$3) OR (d.reviewed>=$2 AND d.reviewed<$3))
   ORDER BY t.number DESC,d.round DESC LIMIT 40`,params)).rows
 const experiments=(await pool.query(`SELECT left(e.method,180) AS method,left(e.result,140) AS result FROM public.experiments e
   LEFT JOIN lab.team_practices t ON t.experiment=e.id WHERE e.idea_id=$1 AND e.created_at>=$2 AND e.created_at<$3
   AND (NOT $4::boolean OR t.shared) ORDER BY e.id DESC LIMIT 15`,[...params,team])).rows
 const journals=(await pool.query(`SELECT ${journalExcerpt(180)} AS body FROM lab.journal j
   WHERE (j.team_idea=$1 OR (NOT $4::boolean AND j.author=$5 AND j.idea=$1)) AND j.happened_at>=$2 AND j.happened_at<$3
   AND NOT EXISTS(SELECT 1 FROM lab.agent_days d WHERE d.entry=j.id)
   ORDER BY j.happened_at DESC,j.id DESC LIMIT 8`,[...params,team,account])).rows
 const merged=allowed?(f.reviews||[]).filter(p=>p.state==='merged'&&p.mergedAt&&dayAt(new Date(p.mergedAt))===day):[]
 const versions=allowed?(f.code?.tags.items||[]).filter(t=>commits.some(c=>c.sha===t.sha)):[]
 const opened=tasks.filter(t=>t.state==='review')
 const work=commits.filter(c=>!/^chore\(release\):/.test(c.title))
 const release=commits.length-work.length
 const verdict:Record<string,string>={approved:'验收通过',supplement:'要求补充',returned:'退回修改',withdrawn:'已撤回'}
 const timeline=deliveries.map(d=>'#'+d.number+' '+esc(d.title,90)+' · '+esc(d.name,42)+' · 第 '+d.round+' 轮'+
  (d.submitted?'提交':'')+(d.judged?' · '+(verdict[d.status]||'已审核'):''))
 const state:Record<string,string>={done:'已完成',doing:'进行中',open:'待认领',review:'待验收'}
 const statuses=tasks.filter(t=>!deliveries.some(d=>d.number===t.number)).map(t=>
  '#'+t.number+' '+esc(t.title,90)+' · '+state[t.state]+(t.name?' · '+esc(t.name,42):''))
 const headline=[work.length&&work.length+' 次开发提交',release&&release+' 次版本提交',merged.length&&merged.length+' 个合并请求已合入',
  deliveries.length&&deliveries.length+' 轮交付动态',statuses.length&&statuses.length+' 项任务变化',
  experiments.length&&experiments.length+' 条实践',journals.length&&journals.length+' 条人工日志'].filter(Boolean).join('，')
 // Only visible activity counts. Warnings and suggestions alone are not progress.
 if(!headline)return null
 const lines=['## '+day+' · 开发日志',headline]
 for(const t of versions.slice(0,5))lines.push('版本记录 · '+esc(t.tag.replace(/^v?/,'v'),65))
 function section(title:string,items:string[],max=8){
  if(!items.length)return
  lines.push('### '+title,items.slice(0,max).map(x=>'- '+x).join('\n')+(items.length>max?'\n- 另有 '+(items.length-max)+' 条记录未展开。':''))
 }
 if(allowed){
  section('代码与版本',commits.map(c=>esc(c.title,145)+' ['+c.sha.slice(0,8)+'](https://github.com/'+f.name+'/commit/'+c.sha+')'))
  section('合并进展',merged.map(p=>'PR #'+p.number+' · '+esc(p.title)),4)
 }
 section('任务与验收',[...timeline,...statuses])
 section('实践与观察',experiments.map(e=>esc(e.method,100)+' · '+esc(e.result,100)),5)
 section('经验摘录',journals.map(j=>esc(j.body,140)),4)
 if(warning)lines.push('部分来源未同步，本篇仅汇总当前可用记录。')
 const next=opened[0]?'请负责人核对 #'+opened[0].number+' 的交付材料和验收条件。':
  work.length?advice(work):tasks.length?'按清单核对未完成事项的执行人和验证材料。':'下一次实践时记录目标、实际观察和仍待验证的问题。'
 // Only an independently authorized public-repository brief can enrich a shared log.
 // Never publish a conversation or a recommendation based on private project data.
 const proposal=report&&readableBrief(report).plan.find(x=>x.refs.some(id=>{
  const url=report.sources.find(s=>s.id===id)?.url
  return commits.some(c=>url?.endsWith('/commit/'+c.sha))
 }))
 if(proposal&&report&&f){
  lines.push('### 下一步建议','**'+esc(proposal.title,110)+'**　'+esc(proposal.detail,440))
  if(proposal.check)lines.push('验收条件 · '+esc(proposal.check,240))
  const references=report.sources.flatMap(s=>{
   if(!proposal.refs.includes(s.id)||s.kind!=='commit')return []
   const sha=s.url?.match(/\/commit\/([a-f0-9]{40})$/)?.[1]
   return sha?['['+sha.slice(0,8)+'](https://github.com/'+f.name+'/commit/'+sha+')']:[]
  })
  if(references.length)lines.push('参考提交 · '+references.join('　'))
 }else lines.push('### 下一步建议',next)
 return lines.join('\n\n').slice(0,11900)
}

// A new or updated entry and its exact editor version are committed atomically.
// An author edit, visibility change, move or deletion permanently wins.
export async function saveDay(input:DayInfo,revision:string,now:Date,body:string){
 const {idea,account,day,team}=input
 const fingerprint=hash(body)
 const when=new Date(Math.min(+now,Date.parse(day+'T23:59:00+08:00')))
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  const current=await c.query(`SELECT 1 FROM lab.project_agents a JOIN public.ideas i ON i.id=a.idea
   JOIN lab.account_policy u ON u.account=a.account
   WHERE a.idea=$1 AND a.account=$2 AND a.revision=$3 AND i.account_id=$2 AND NOT i.archived AND NOT u.disabled
    AND a.config->>'daily'=$4 AND a.config->>'watch'='true' FOR UPDATE OF a`,[idea,account,revision,team?'team':'personal'])
  if(!current.rowCount){await c.query('ROLLBACK');return}
  const old=(await c.query('SELECT * FROM lab.agent_days WHERE idea=$1 AND account=$2 AND day=$3 FOR UPDATE',[idea,account,day])).rows[0]
  if(old&&(!old.entry||old.fingerprint===fingerprint||old.team!==team)){await c.query('COMMIT');return}
  if(old){
   const update=await c.query(`UPDATE lab.journal SET body=$1,version=version+1 WHERE id=$2 AND author=$3 AND version=$4
    AND coalesce(team_idea,idea)=$5 AND (team_idea IS NOT NULL)=$6 RETURNING version`,[body,old.entry,account,old.entry_version,idea,team])
   if(update.rowCount)await c.query(`UPDATE lab.agent_days SET fingerprint=$1,entry_version=$2,at=now() WHERE entry=$3`,[fingerprint,update.rows[0].version,old.entry])
  }else{
   const saved=(await c.query(`INSERT INTO lab.journal(author,idea,team_idea,happened_at,body) VALUES($1,$2,$3,$4,$5) RETURNING id,version`,
    [account,team?null:idea,team?idea:null,when,body])).rows[0]
   await c.query(`INSERT INTO lab.agent_days(idea,account,day,entry,entry_version,team,fingerprint)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,[idea,account,day,saved.id,saved.version,team,fingerprint])
  }
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}
export async function writeDueDays(info:Omit<DayInfo,'day'|'team'>,config:AgentSettings,revision:string,now:Date){
 const all=dueDays(config,now)
 if(!all.length)return
 const found=await pool.query(`SELECT d.day,d.entry IS NULL OR d.entry_version<>j.version AS locked FROM lab.agent_days d
  LEFT JOIN lab.journal j ON j.id=d.entry WHERE d.idea=$1 AND d.account=$2 AND d.day=ANY($3::text[])`,[info.idea,info.account,all])
 for(const day of all){
  const old=found.rows.find(r=>r.day===day)
  if(old&&(old.locked||info.warning||day<previous(dayAt(now),1)))continue
  const item={...info,day,team:config.daily==='team'}
  const text=await dailyText(item)
  // Leave the day open for late syncs and never overwrite an existing log with an empty scan.
  if(text===null)continue
  await saveDay(item,revision,now,text)
 }
}
