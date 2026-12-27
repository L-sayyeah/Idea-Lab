import {clean,ensure,pool,Problem,projectAccess,recordId} from './store.ts'
import {client,parseRepo,change} from './github.ts'
import {labelCommits} from '../src/commitVersions.ts'
import type {Change as Commit} from '../src/integration.ts'
import {policyFor} from './deliverySchema.ts'
import {getAccount} from './githubAccounts.ts'
import {memberCredits} from './journalContributors.ts'
import {journalExcerpt} from './journalExcerpt.ts'

export async function initTasks(){
 await pool.query(`
 BEGIN;
 CREATE TABLE IF NOT EXISTS lab.idea_tasks(
  id serial PRIMARY KEY, idea int NOT NULL REFERENCES public.ideas ON DELETE CASCADE,
  number int NOT NULL, UNIQUE(idea,number),
  author int NOT NULL REFERENCES public.users, assignee int REFERENCES public.users,
  title text NOT NULL, detail text NOT NULL, kind text NOT NULL,
  state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','doing','review','done')),
  CHECK ((state='open')=(assignee IS NULL)),
  practice int REFERENCES public.experiments ON DELETE SET NULL,
  journal int REFERENCES lab.journal ON DELETE SET NULL,
  changed timestamptz NOT NULL DEFAULT now(), version int NOT NULL DEFAULT 1
 );
 CREATE TABLE IF NOT EXISTS lab.task_numbers(
  idea int PRIMARY KEY REFERENCES public.ideas ON DELETE CASCADE, last_number int NOT NULL
 );
 CREATE OR REPLACE FUNCTION lab.release_open_tasks() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
  IF TG_OP='DELETE' OR NEW.access='viewer' THEN
   UPDATE lab.idea_tasks SET assignee=NULL,state='open',changed=now(),version=version+1
   WHERE idea=OLD.idea AND assignee=OLD.account AND state<>'done';
  END IF;
  RETURN NULL;
 END $$;
 CREATE OR REPLACE TRIGGER member_release AFTER DELETE OR UPDATE OF access ON lab.idea_members
 FOR EACH ROW EXECUTE FUNCTION lab.release_open_tasks();
 CREATE OR REPLACE FUNCTION lab.unlink_task_note() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
  UPDATE lab.idea_tasks SET journal=NULL,version=version+1 WHERE journal=OLD.id;
  RETURN NULL;
 END $$;
 CREATE OR REPLACE TRIGGER task_note AFTER UPDATE OF team_idea ON lab.journal
 FOR EACH ROW WHEN (OLD.team_idea IS DISTINCT FROM NEW.team_idea) EXECUTE FUNCTION lab.unlink_task_note();
 COMMIT;`)
}

export async function taskList(account:number,idea:number){
 const {access}=await projectAccess(account,idea)
 const people=(await pool.query(`SELECT u.id,u.name,u.id=i.account_id AS owner FROM public.ideas i
  JOIN public.users u ON u.id=i.account_id OR EXISTS(SELECT 1 FROM lab.idea_members m WHERE m.idea=i.id AND m.account=u.id AND m.access='editor')
  WHERE i.id=$1 ORDER BY owner DESC,u.id`,[idea])).rows
 const tasks=(await pool.query(`SELECT t.id,t.number,t.policy,
  (SELECT count(*)::int FROM lab.deliveries d WHERE d.task=t.id AND d.status<>'draft') AS rounds,
  (SELECT status FROM lab.deliveries d WHERE d.task=t.id AND d.status<>'draft' ORDER BY round DESC LIMIT 1) AS latest,
  EXISTS(SELECT 1 FROM lab.deliveries d WHERE d.task=t.id AND d.status='draft' AND d.author=$2) AS draft,
  t.title,t.detail,t.kind,t.state,t.assignee,t.author,t.changed,t.version,
  u.name AS creator,a.name AS responsible,t.practice,j.id AS journal
  FROM lab.idea_tasks t JOIN public.users u ON t.author=u.id LEFT JOIN public.users a ON t.assignee=a.id
  LEFT JOIN lab.journal j ON j.id=t.journal AND j.team_idea=t.idea
  WHERE t.idea=$1 ORDER BY t.number DESC`,[idea,account])).rows
 const notes=(await pool.query(`SELECT id,${journalExcerpt(110)} AS text FROM lab.journal j
   WHERE team_idea=$1 ORDER BY happened_at DESC,id DESC`,[idea])).rows
 const linked=!!(await pool.query('SELECT 1 FROM lab.project WHERE idea=$1',[idea])).rowCount
 return {tasks,people,notes,access,me:account,linked}
}

type Change={proof?:string;method?:string;git?:string;criteria?:string;id:number;version:number;action:string;title:string;detail:string;kind:string;member?:number;practice?:number;journal?:number}
export async function changeTask(account:number,idea:number,d:Change){
 const {access,owner}=await projectAccess(account,idea,true)
 const admin=access==='owner'
 const {action,id,member,practice,journal}=d
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  const mutate=async()=>{
   const task=action==='create'?null:(await c.query('SELECT * FROM lab.idea_tasks WHERE idea=$1 AND id=$2 FOR UPDATE',[idea,id])).rows[0]
   if(action!=='create'){
    ensure(task,'任务不存在。',404)
    ensure(task.version===d.version,'任务刚刚有变化，请查看最新状态后重试。',409)
   }
   const mine=task?.assignee===account
   const manage=admin||task?.author===account
   if(action==='create'||action==='edit'){
    ensure(!task||((admin||(manage&&task.state==='open'))&&['open','doing'].includes(task.state)),'不能编辑验收中的任务或修改他人的验收要求。',403)
    const policy=policyFor(d,task?.policy,admin)
    if(policy.method==='receipt')ensure(d.kind==='资料收集','仅资料收集任务支持自动收件。')
    if(policy.git!=='optional')ensure((await c.query('SELECT 1 FROM lab.project WHERE idea=$1',[idea])).rowCount,'请先关联 GitHub 仓库。')
    const title=clean(d.title,100,true),detail=clean(d.detail,3000)
    ensure(['功能','修复','设计','实验','文档','其他','硬件','现场检查','使用测试','调研','资料收集'].includes(d.kind),'请选择任务类型。')
    if(practice!==undefined){
     recordId(practice)
     ensure((await c.query(`SELECT 1 FROM public.experiments e JOIN lab.team_practices t ON t.experiment=e.id
       WHERE e.id=$1 AND e.idea_id=$2 AND t.shared`,[practice,idea])).rowCount,'请关联本项目的共享实践。')
    }
    if(journal!==undefined){
     recordId(journal)
     ensure((await c.query('SELECT 1 FROM lab.journal WHERE id=$1 AND team_idea=$2 FOR SHARE',[journal,idea])).rowCount,'请关联本项目的共享日志。')
    }
    const values=[title,detail,d.kind,practice,journal]
    if(!task){
     await c.query(`WITH counter AS (INSERT INTO lab.task_numbers(idea,last_number) VALUES($6,1)
      ON CONFLICT(idea) DO UPDATE SET last_number=lab.task_numbers.last_number+1 RETURNING last_number)
      INSERT INTO lab.idea_tasks(title,detail,kind,practice,journal,idea,author,number,policy)
      SELECT $1,$2,$3,$4,$5,$6,$7,last_number,$8 FROM counter`,[...values,idea,account,policy])
    }else await c.query(`UPDATE lab.idea_tasks SET title=$1,detail=$2,kind=$3,practice=$4,journal=$5,policy=$7,
       version=version+1,changed=now() WHERE id=$6`,[...values,id,policy])
    return
   }
   if(action==='delete'){
    ensure(admin||(manage&&task.state==='open'&&!(await c.query('SELECT 1 FROM lab.deliveries WHERE task=$1',[id])).rowCount),'仅负责人或未认领任务的提出人可删除。',403)
    await c.query('DELETE FROM lab.idea_tasks WHERE id=$1',[id])
    return
   }
   let state=task.state,assignee=task.assignee
   switch(action){
    case 'assign':
     ensure(admin,'仅负责人可以分配任务。',403)
     ensure(state==='open'||state==='doing','当前任务不可分配。',409)
     recordId(member)
     if(member!==owner)ensure((await c.query("SELECT 1 FROM lab.idea_members WHERE idea=$1 AND account=$2 AND access='editor' FOR SHARE",[idea,member])).rowCount,'仅可分配给项目共创者。')
     state='doing';assignee=member;break
    case 'claim':
     ensure(state==='open','任务已被认领。',409)
     state='doing';assignee=account;break
    case 'release':
     ensure((admin||mine)&&state==='doing','无法放回该任务。',403)
     state='open';assignee=null;break
    case 'submit':case 'approve':case 'return':
     throw new Problem('请使用交付与验收面板，直接切换状态已停用。',409)
    case 'reopen':
     ensure(admin&&state==='done','仅负责人可重新开放已完成任务。',403)
     state='open';assignee=null;break
    default:throw new Problem('无法识别任务操作。')
   }
   await c.query('UPDATE lab.idea_tasks SET state=$2,assignee=$3,version=version+1,changed=now() WHERE id=$1',[id,state,assignee])
  }
  await mutate()
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 return taskList(account,idea)
}

// Public first pages can be shared after sync. Private history and older
// pages always use the visitor's connection, never the owner's credentials.
export async function memberProgress(account:number,idea:number,page=1){
 const {access}=await projectAccess(account,idea)
 ensure(access!=='viewer','观察者可以查看项目说明和已完成任务。',403)
 ensure(Number.isSafeInteger(page)&&page>=1&&page<=100000,'页码无效。')
 const source=(await pool.query(`SELECT feed->>'id' AS id,feed->>'name' AS name,feed->>'branch' AS branch,
  CASE WHEN feed->'private'='false'::jsonb AND error IS NULL AND at>now()-interval '30 minutes'
   THEN feed->'activity' END AS shared,at
  FROM lab.project WHERE idea=$1`,[idea])).rows[0]
 ensure(source?.id,'项目尚未关联仓库。',404)
 const {id}=source
 async function annotated(commits:Commit[],more:boolean,name:string,branch:string,synced?:string){
  const {rows:[info]}=await pool.query(`SELECT p.feed#>'{code,tags,items}' AS tags,p.feed#>'{activity,items}' AS recent,m.state,
   (SELECT jsonb_agg(batch ORDER BY id DESC) FROM lab.timeline t WHERE t.idea=p.idea AND t.repo_id=$2
    AND (t.batch->>'sha'=ANY($3::text[]) OR EXISTS(
     SELECT 1 FROM jsonb_array_elements(t.batch->'notes') n WHERE n->>'sha'=ANY($3::text[])))) AS history
   FROM lab.project p LEFT JOIN lab.management m ON m.idea=p.idea AND m.repo_id=$2
   WHERE p.idea=$1 AND p.feed->>'id'=$2::bigint::text AND ($4::boolean=false OR p.feed->>'private'='false')`,
   [idea,id,commits.map(c=>c.sha),!!synced])
  ensure(info,'仓库关联已变化，请刷新。',409)
  const recent=!synced&&page===1&&access==='editor'?await memberCredits(idea,name,branch,commits):undefined
  ensure((await projectAccess(account,idea)).access!=='viewer','权限已变化。',403)
  const state=info.state
  const pending=state?.pendingRemote?.version||(state?.pending?.length?'major':'')
  return {id,name,branch,synced,more,recent,version:state?.version,pending,mode:state?.mode,
   tags:info.tags||[],commits:labelCommits(commits,info.tags||[],info.history||[],state,info.recent||[])}
 }
 if(page===1&&source.shared){
  return annotated(source.shared.items,!!source.shared.more,source.name,source.branch,source.at)
 }
 try{
  const api=await client(await getAccount(account))
  const repo=(await api.request('GET /repositories/{repository_id}',{repository_id:Number(id)})).data
  ensure(String(repo.id)===id,'仓库关联已更改。',409)
  const target=parseRepo(repo.full_name)
  const commits=await api.request('GET /repos/{owner}/{repo}/commits',{...target,sha:repo.default_branch,per_page:30,page})
    .catch(e=>{if(e.status===409)return {data:[],headers:{link:''}};throw e})
  return annotated(commits.data.map(change),/rel="next"/.test(commits.headers.link||''),repo.full_name,repo.default_branch)
 }catch(e){
  if(e instanceof Problem)throw e
  throw new Problem('无法读取仓库进展。请检查自己的 GitHub 授权、仓库权限和网络。',403)
 }
}
