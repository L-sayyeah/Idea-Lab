import {pool,projectAccess,ensure} from './store.ts'

// Project activity is derived from the original rounds. Never put personal
// drafts, model prompts, attachment paths or account credentials into this feed.
export async function activity(account:number,idea:number,page=1){
 const {access}=await projectAccess(account,idea)
 ensure(Number.isSafeInteger(page)&&page>=1&&page<=100000,'页码无效。')
 const {rows:[info]}=await pool.query(`
  SELECT p.feed->>'id' AS repo,p.at AS synced,
   CASE WHEN $2 THEN (SELECT state->>'revision' FROM lab.management WHERE idea=i.id) END AS revision,
   (SELECT count(*)::int FROM lab.idea_tasks WHERE idea=i.id) AS total,
   (SELECT count(*)::int FROM lab.idea_tasks WHERE idea=i.id AND state='done') AS done
  FROM public.ideas i LEFT JOIN lab.project p ON p.idea=i.id
  WHERE i.id=$1`,[idea,access!=='viewer'])
 const {rows}=await pool.query(`
  WITH rounds AS (
   SELECT d.id,d.round,d.at,d.reviewed,d.status,d.opinion,d.body,d.policy,
    t.id AS task,t.number,coalesce(d.policy->>'title',t.title) AS title,
    a.name AS actor,r.name AS reviewer
   FROM lab.idea_tasks t JOIN lab.deliveries d ON t.id=d.task
    JOIN public.users a ON a.id=d.author LEFT JOIN public.users r ON r.id=d.reviewer
   WHERE t.idea=$1 AND d.status<>'draft'
  ), events AS (
   SELECT id,task,number,title,actor,round,at,'submitted' AS kind,
     NULL::text AS reviewer,left(body->>'summary',300) AS detail,body->>'outcome' AS outcome
   FROM rounds WHERE $2 AND NOT (policy ? 'legacy') AND policy->>'method'<>'receipt'
   UNION ALL
   SELECT id,task,number,title,actor,round,reviewed,status,
     CASE WHEN policy->>'method'='receipt' THEN '系统收件' ELSE reviewer END,
     CASE WHEN $2 THEN left(coalesce(nullif(opinion,''),body->>'summary'),300) END,
     CASE WHEN $2 THEN body->>'outcome' END
   FROM rounds WHERE reviewed IS NOT NULL AND ($2 OR status='approved')
   UNION ALL
   SELECT -t.id,t.id,t.number,t.title,u.name,0,t.changed,'approved',NULL,NULL,NULL
   FROM lab.idea_tasks t JOIN public.users u ON u.id=t.assignee
   WHERE t.idea=$1 AND t.state='done' AND NOT EXISTS (SELECT 1 FROM lab.deliveries d WHERE d.task=t.id)
  )
  SELECT * FROM events ORDER BY at DESC,id DESC,kind ASC LIMIT 41 OFFSET $3
 `,[idea,access!=='viewer',(page-1)*40])
 ensure(info&&(await projectAccess(account,idea)).access===access,'项目权限已变化，请刷新。',409)
 return {access,...info,repo:access==='viewer'?null:info.repo,items:rows.slice(0,40),more:rows.length>40}
}
