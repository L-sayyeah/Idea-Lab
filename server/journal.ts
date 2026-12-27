import {clean,ensure,pool,projectAccess} from './store.ts'
import {saveWithImages} from './journalImages.ts'
import {journalContributors,journalMembers,privateJournalSync} from './journalContributors.ts'
import type {User} from '../src/types.ts'

// A journal entry belongs to its author. Deleting a project only unlinks it.
export async function initJournal(){
 await pool.query(`
  CREATE TABLE IF NOT EXISTS lab.journal(
   id serial PRIMARY KEY,
   author integer NOT NULL REFERENCES public.users(id),
   idea integer REFERENCES public.ideas(id) ON DELETE SET NULL,
   happened_at timestamptz NOT NULL,
   body text NOT NULL CHECK (length(body) BETWEEN 1 AND 12000),
   version integer NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS journal_recent ON lab.journal(happened_at DESC,id DESC);
  CREATE INDEX IF NOT EXISTS journal_idea ON lab.journal(idea,happened_at DESC,id DESC);
  CREATE TABLE IF NOT EXISTS lab.journal_images(
   token text PRIMARY KEY CHECK(token ~ '^[a-f0-9]{32}$'),
   entry integer NOT NULL REFERENCES lab.journal(id) ON DELETE CASCADE,
   image bytea NOT NULL
  );
  CREATE INDEX IF NOT EXISTS journal_images_entry ON lab.journal_images(entry);
 `)
}

function validId(value:unknown):value is number{
 return typeof value==='number'&&Number.isSafeInteger(value)&&value>0&&value<=2147483647
}
function instant(value:unknown){
 ensure(typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&
  Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value,'请填写有效的日志时间。')
 return value
}

export async function journal(user:User,params:URLSearchParams){
 const idea=params.has('idea')?Number(params.get('idea')):null
 ensure(idea===null||validId(idea),'创意编号无效。')
 // Keep the original unfiltered feed for older clients. Both workspace
 // views request an explicit scope, including on search and pagination.
 const personal=params.get('scope')==='personal'
 ensure(!params.has('scope')||personal&&idea===null&&params.getAll('scope').length===1,'日志范围无效。')
 const q=clean(params.get('q'),120).toLowerCase()
 const before=params.get('before')
 const cursor=before===null?null:instant(before)
 const last=cursor?Number(params.get('last')):null
 ensure(!cursor||validId(last),'日志页码无效。')
 const result=await pool.query(`
  SELECT j.id, j.happened_at AS at, j.body, j.version, i.id AS idea, j.team_idea IS NOT NULL AS team, i.title, u.name AS author,
   j.author=$1 AS editable, j.author=$1 AS removable,
   EXISTS(SELECT 1 FROM lab.agent_days d WHERE d.entry=j.id) AS automatic,
   EXISTS(SELECT 1 FROM lab.agent_days d WHERE d.entry=j.id AND d.entry_version=j.version) AS managed
  FROM lab.journal j JOIN public.users u ON u.id=j.author LEFT JOIN public.ideas i ON i.id=coalesce(j.team_idea,j.idea)
    AND (i.account_id=$1 OR EXISTS(SELECT 1 FROM lab.idea_members m WHERE m.idea=i.id AND m.account=$1))
  WHERE (j.author=$1 OR (j.team_idea IS NOT NULL AND i.id IS NOT NULL)) AND ($2::integer IS NULL OR i.id=$2)
   AND (NOT $6::boolean OR (j.author=$1 AND j.idea IS NULL AND j.team_idea IS NULL))
   AND ($3::text='' OR strpos(lower(CASE WHEN $6 THEN j.body ELSE concat_ws(' ',j.body,u.name,i.title) END),$3)>0)
   AND ($4::timestamptz IS NULL OR (j.happened_at,j.id)<($4,$5::integer))
  ORDER BY j.happened_at DESC,j.id DESC LIMIT 21
 `,[user.id,idea,q,cursor,last,personal])
 const drafts=personal||cursor||q?[]:(await pool.query(`SELECT d.id,d.token,d.idea,d.at,d.day,d.body,i.title
  FROM lab.daily_drafts d JOIN public.ideas i ON i.id=d.idea JOIN lab.project p ON p.idea=i.id
  WHERE i.account_id=$1 AND ($2::integer IS NULL OR i.id=$2) AND d.repo_id::text=p.feed->>'id'
   AND NOT EXISTS(SELECT 1 FROM lab.agent_days ad WHERE ad.idea=i.id AND ad.day=d.day)
  ORDER BY d.at DESC,d.id DESC LIMIT 20`,[user.id,idea])).rows
 const entries=result.rows.slice(0,20)
 const recent=idea?await journalContributors(user.id,idea,entries,drafts):undefined
 const members=idea&&!cursor&&!q?await journalMembers(user.id,idea):[]
 const privateSync=idea&&!recent&&members.some(m=>m.self&&!m.owner)?await privateJournalSync(user.id,idea):undefined
 return {drafts,entries,more:result.rows.length>20,...(recent&&!cursor&&!q?{recent}:{}),
  ...(members.length?{members}:{}),...(privateSync?{privateSync}:{})}
}

interface Input {team?:boolean;at?:unknown;body?:unknown;idea?:unknown;version?:unknown;confirmId?:unknown;images?:File[]}
export async function writeJournal(user:User,id:number|null,remove:boolean,data:Input){
 if(id!==null){
  ensure(validId(id),'日志编号无效。')
  const row=(await pool.query('SELECT version FROM lab.journal WHERE id=$1 AND author=$2',[id,user.id])).rows[0]
  ensure(row,'日志已删除，请刷新列表。',404)
  ensure(row.version===data.version,'日志已有更新，请刷新后再试。',409)
 }
 if(remove){
  ensure(id!==null&&data.confirmId===id,'请先确认要删除的日志。')
  const result=await pool.query('DELETE FROM lab.journal WHERE id=$1 AND version=$2 AND author=$3',[id,data.version,user.id])
  ensure(result.rowCount,'日志已更改，请刷新后再试。',409)
  return {ok:true}
 }
 const body=clean(data.body,12000,true)
 const at=instant(data.at)
 const idea=data.idea??null
 if(data.team){
  ensure(validId(idea),'共享日志必须关联创意。')
  await projectAccess(user.id,idea,true)
 }else if(idea!==null){
  ensure(validId(idea),'创意编号无效。')
  const row=await pool.query('SELECT id FROM public.ideas WHERE id=$1 AND account_id=$2',[idea,user.id])
  ensure(row.rowCount,'关联的创意已不存在，请重新选择。',409)
 }
 const saved=await saveWithImages(body,data.images,async c=>{
  const result=id===null?
   await c.query('INSERT INTO lab.journal(author,idea,happened_at,body,team_idea) VALUES($1,$2,$3,$4,$5) RETURNING id',[user.id,data.team?null:idea,at,body,data.team?idea:null]):
   await c.query(`UPDATE lab.journal SET idea=$2,team_idea=$7,happened_at=$3,body=$4,version=version+1
     WHERE id=$1 AND author=$5 AND version=$6
      AND coalesce(idea,team_idea) IS NOT DISTINCT FROM coalesce($2::integer,$7::integer)
     RETURNING id`,[id,data.team?null:idea,at,body,user.id,data.version,data.team?idea:null])
  ensure(result.rowCount,'日志已更改，请刷新后再试。',409)
  return result.rows[0].id
 })
 return {id:saved}
}

// Claim a draft and persist the edited journal in one statement. Neither a
// stale editor nor two concurrent clicks can consume the same revision twice.
export async function handleDraft(account:number,data:Record<string,unknown>){
 const {id,action,token}=data
 ensure(validId(id)&&typeof token==='string'&&(action==='save'||action==='ignore'),'草稿操作无效。')
 const claim=`WITH claimed AS (
  DELETE FROM lab.daily_drafts d USING public.ideas i,lab.project p WHERE d.id=$2 AND d.token=$3
   AND i.id=d.idea AND i.account_id=$1 AND p.idea=i.id AND d.repo_id::text=p.feed->>'id'
   RETURNING d.idea
 ) `
 const stale='草稿已更新或处理，请重新打开。'
 if(action==='ignore'){
  const result=await pool.query(claim+'SELECT idea FROM claimed',[account,id,token])
  ensure(result.rowCount,stale,409)
 }else{
  const body=clean(data.body,12000,true),at=instant(data.at)
  await saveWithImages(body,data.images,async c=>{
   const result=await c.query(claim+'INSERT INTO lab.journal(author,idea,happened_at,body) SELECT $1,idea,$4,$5 FROM claimed RETURNING id',[account,id,token,at,body])
   ensure(result.rowCount,stale,409)
   return result.rows[0].id
  })
 }
 return {ok:true}
}
