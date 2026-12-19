import {createHash,randomBytes} from 'node:crypto'
import {ensure,pool,projectAccess,recordId,Problem} from './store.ts'
import {deviceLogin,lookup,queueSync,syncMembers,verifyIdentity} from './teamGithub.ts'

const digest=(code:string)=>createHash('sha256').update(code.replace(/[-\s]/g,'').toLowerCase()).digest('hex')
const preview=`SELECT v.id,v.idea,v.access,v.expires,v.send,i.title,u.name AS owner,
 CASE WHEN v.send THEN p.feed->>'name' END AS repo
 FROM lab.idea_invites v JOIN public.ideas i ON i.id=v.idea JOIN public.users u ON u.id=i.account_id
 LEFT JOIN lab.project p ON p.idea=i.id WHERE v.remaining>0 AND v.expires>now() AND NOT i.archived
 AND i.account_id<>$1 AND NOT EXISTS(SELECT 1 FROM lab.idea_members m WHERE m.idea=v.idea AND m.account=$1)`
export async function teamView(account:number,query:URLSearchParams){
 if(!query.has('idea')){
  const identity=(await pool.query('SELECT login FROM lab.github_identities WHERE account=$1',[account])).rows[0]
  const pending=(await pool.query(preview+' AND v.github=(SELECT github FROM lab.github_identities WHERE account=$1) ORDER BY v.id DESC',[account])).rows
  return {login:identity?.login,pending}
 }
 const idea=Number(query.get('idea'))
 const {owner,access}=await projectAccess(account,idea)
 const roster=(await pool.query(`SELECT u.id,u.name,coalesce(m.access,'owner') AS access,g.login,
  CASE WHEN r.status IS NOT NULL THEN r.status
   WHEN EXISTS(SELECT 1 FROM lab.team_sync s WHERE s.idea=$1 AND s.members @> jsonb_build_array(jsonb_build_object('github',g.github))) THEN 'joined' END AS status,r.detail
  FROM public.users u LEFT JOIN lab.idea_members m ON m.account=u.id AND m.idea=$1
  LEFT JOIN lab.github_identities g ON g.account=u.id
  LEFT JOIN lab.repo_invites r ON r.idea=$1 AND r.account=u.id AND r.github=g.github
  WHERE u.id=$2 OR m.account IS NOT NULL ORDER BY m.joined NULLS FIRST`,[idea,owner])).rows
 if(access!=='owner')return {roster:roster.map(({id,name,access})=>({id,name,access}))}
 const invites=(await pool.query(`SELECT id,access,login,remaining,expires,send FROM lab.idea_invites
  WHERE idea=$1 AND remaining>0 AND expires>now() ORDER BY id DESC`,[idea])).rows
 const sync=(await pool.query(`SELECT p.feed->>'name' AS name,(p.feed->>'id')::float8 AS repo,
  s.members,s.enabled,s.checked,s.error FROM lab.project p LEFT JOIN lab.team_sync s USING(idea) WHERE p.idea=$1`,[idea])).rows[0]
 return {roster,invites,sync}
}
type Action={action:string;id:number;code:string;member:number;access:string;days:number;uses:number;username:string;token?:string;github:number;repo:number;send?:boolean;enabled?:boolean}

async function accept(account:number,data:Action){
 const c=await pool.connect()
 let send=false,idea=0
 try{
  await c.query('BEGIN')
  const v=(await c.query(`SELECT v.*,g.github AS verified FROM lab.idea_invites v JOIN public.ideas i ON i.id=v.idea
   LEFT JOIN lab.github_identities g ON g.account=$1
   WHERE v.id=$2 AND i.account_id<>$1 AND NOT i.archived AND v.expires>now() AND v.remaining>0
    AND ((v.github IS NOT NULL AND v.github=g.github) OR v.digest=$3) FOR UPDATE OF v`,
   [account,data.id,data.code?digest(data.code):null])).rows[0]
  ensure(v,'邀请已失效、身份不匹配或项目已归档。',404)
  idea=v.idea
  const added=await c.query('INSERT INTO lab.idea_members(idea,account,access) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[idea,account,v.access])
  ensure(added.rowCount,'你已加入该创意。',409)
  await c.query('UPDATE lab.idea_invites SET remaining=remaining-1 WHERE id=$1',[v.id])
  await c.query('DELETE FROM lab.idea_invites WHERE idea=$1 AND github=$2',[idea,v.verified])
  if(v.send){
   await c.query('INSERT INTO lab.repo_invites(idea,account,repo,github) VALUES($1,$2,$3,$4)',[idea,account,v.repo,v.github])
   send=true
  }
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 if(send)queueSync(idea)
 return {idea}
}
export async function team(account:number,d:Action){
 const {action,id,access,member,repo}=d
 if(action==='verify')return verifyIdentity(account,d.token)
 if(action==='device'||action==='poll')return deviceLogin(account,action==='device')
 if(action==='unbind'){
  await pool.query(`WITH gone AS (DELETE FROM lab.github_identities WHERE account=$1)
   DELETE FROM lab.repo_invites WHERE account=$1`,[account])
  return {ok:true}
 }
 if(action==='preview'){
  ensure(d.code&&d.code.length<=80,'请输入邀请码。')
  const invite=(await pool.query(preview+' AND v.digest=$2',[account,digest(d.code)])).rows[0]
  ensure(invite,'邀请无效、已过期，或你已加入该项目。',404)
  return invite
 }
 recordId(id)
 if(action==='accept')return accept(account,d)
 if(action==='decline'){
  await pool.query('DELETE FROM lab.idea_invites WHERE id=$1 AND github=(SELECT github FROM lab.github_identities WHERE account=$2)',[id,account])
  return {ok:true}
 }
 const current=await projectAccess(account,id)
 if(action==='leave'){
  ensure(current.access!=='owner','负责人不能退出自己的创意。')
  await pool.query('DELETE FROM lab.idea_members WHERE idea=$1 AND account=$2',[id,account])
  return {ok:true}
 }
 ensure(current.access==='owner','仅项目负责人可以管理共创。',403)
 if(action==='revoke'||action==='remove'||action==='role'){
  recordId(member)
  if(action==='revoke')await pool.query('DELETE FROM lab.idea_invites WHERE idea=$1 AND id=$2',[id,member])
  if(action==='remove')await pool.query('DELETE FROM lab.idea_members WHERE idea=$1 AND account=$2',[id,member])
  if(action==='role'){
   ensure(access==='editor'||access==='viewer','无效的角色。')
   await pool.query(`WITH changed AS (UPDATE lab.idea_members SET access=$3 WHERE idea=$1 AND account=$2)
    DELETE FROM lab.repo_invites WHERE idea=$1 AND account=$2 AND $3='viewer' AND status='queued'`,[id,member,access])
  }
  return {ok:true}
 }
 await projectAccess(account,id,true)
 if(action==='sync'||action==='send'||action==='options'||d.send||d.github){
  ensure(Number.isSafeInteger(repo)&&repo>0,'需要指定当前仓库。')
  const synced=await pool.query(`INSERT INTO lab.team_sync(idea,repo,enabled)
   SELECT idea,$2::bigint,coalesce($3,true) FROM lab.project WHERE idea=$1 AND feed->>'id'=($2::bigint)::text
   ON CONFLICT(idea) DO UPDATE SET enabled=coalesce($3,lab.team_sync.enabled) RETURNING members,error`,[id,repo,action==='options'?d.enabled:null])
  ensure(synced.rowCount,'仓库关联已变化，请刷新。',409)
  if(action==='options')return {ok:true}
  if(action==='sync'){await syncMembers(id);return {ok:true}}
  if(action==='send'){
   recordId(member)
   const result=await pool.query(`INSERT INTO lab.repo_invites(idea,account,repo,github)
    SELECT m.idea,m.account,$3,g.github FROM lab.idea_members m JOIN lab.github_identities g USING(account)
    WHERE m.idea=$1 AND m.account=$2 AND m.access='editor' AND g.login=$4
    ON CONFLICT(idea,repo,account) DO UPDATE SET status='queued',detail=NULL,github=excluded.github
     WHERE lab.repo_invites.status NOT IN ('queued','pending','joined')`,[id,member,repo,d.username])
   ensure(result.rowCount,'仅可邀请已验证且尚未加入仓库的共创者。',409)
   queueSync(id)
   return {ok:true}
  }
 }
 if(action==='invite'){
  ensure(access==='editor'||access==='viewer','无效的角色。')
  ensure([1,7,30].includes(d.days)&&[1,5,20].includes(d.uses),'有效期或人数不正确。')
  const target=d.username?await lookup(d.username):null
  if(d.github)ensure(target?.github===d.github,'账号已变更，请刷新。',409)
  ensure(!d.send||(target&&access==='editor'),'仓库邀请必须指定共创者账号。')
  if(target){
   const exists=await pool.query(`SELECT 1 FROM lab.idea_invites WHERE idea=$1 AND github=$2 AND remaining>0 AND expires>now()
    UNION ALL SELECT 1 FROM lab.github_identities g WHERE g.github=$2 AND (g.account=$3 OR EXISTS(
    SELECT 1 FROM lab.idea_members m WHERE m.idea=$1 AND m.account=g.account))`,[id,target.github,account])
   ensure(!exists.rowCount,'该账号已经加入或已收到邀请。',409)
  }
  const code=target?undefined:randomBytes(12).toString('hex').match(/.{4}/g)!.join('-')
  await pool.query(`INSERT INTO lab.idea_invites(idea,digest,github,login,access,expires,remaining,repo,send)
   VALUES($1,$2,$3,$4,$5,now()+$6::int*interval '1 day',$7,$8,$9)`,
   [id,code?digest(code):null,target?.github,target?.login,access,d.days,target?1:d.uses,d.send||d.github?repo:null,!!d.send])
  return {code,login:target?.login}
 }
 throw new Problem('未知共创操作。')
}
