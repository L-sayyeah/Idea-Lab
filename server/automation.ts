import {randomUUID} from 'node:crypto'
import {ensure,pool} from './store.ts'
import {preferences} from './ai.ts'
import {localProvider} from '../src/models.ts'
import {bump,initial,stableTag,classify,summary,dailyBody,type Manager,type Batch,type Level} from '../src/automation.ts'
import type {Feed,Change} from '../src/integration.ts'

export async function initAutomation(){
 await pool.query(`
 CREATE TABLE IF NOT EXISTS lab.management(
  idea integer PRIMARY KEY REFERENCES lab.project(idea) ON DELETE CASCADE,
  repo_id bigint NOT NULL, state jsonb NOT NULL
 );
 CREATE TABLE IF NOT EXISTS lab.timeline(
  id serial PRIMARY KEY,idea integer NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  repo_id bigint NOT NULL,batch jsonb NOT NULL
 );
 CREATE INDEX IF NOT EXISTS timeline_recent ON lab.timeline(idea,repo_id,id DESC);
 CREATE TABLE IF NOT EXISTS lab.managed_commits(
  idea integer REFERENCES public.ideas(id) ON DELETE CASCADE,repo_id bigint,sha text,
  PRIMARY KEY(idea,repo_id,sha)
 );
 CREATE TABLE IF NOT EXISTS lab.daily_drafts(
  id serial PRIMARY KEY,idea integer NOT NULL REFERENCES lab.project(idea) ON DELETE CASCADE,
  repo_id bigint NOT NULL,day text NOT NULL,at timestamptz NOT NULL,token text NOT NULL,
  notes jsonb NOT NULL,versions jsonb NOT NULL,body text NOT NULL
 );
 CREATE INDEX IF NOT EXISTS draft_day ON lab.daily_drafts(idea,repo_id,day,id DESC);`)
}

const dateOf=(at:string)=>new Date(Date.parse(at)+8*3600000).toISOString().slice(0,10)
type Command={user:number;data:Record<string,unknown>}
export async function manage(id:number,command?:Command){
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  const row=(await c.query(`SELECT p.feed,i.archived FROM lab.project p JOIN public.ideas i ON i.id=p.idea
   WHERE i.id=$1 AND ($2::integer IS NULL OR i.account_id=$2) FOR UPDATE OF i,p`,[id,command?.user??null])).rows[0]
  if(!row||row.archived){
   ensure(!command,'创意已归档或仓库已解除关联。',409)
   await c.query('COMMIT');return
  }
  const f:Feed&{window?:Change[]}=row.feed,keys=[id,f.id]
  const stored=(await c.query('SELECT state FROM lab.management WHERE idea=$1 AND repo_id=$2 FOR UPDATE',keys)).rows[0]?.state
  const s:Manager=stored||initial(f),before=JSON.stringify(s)
  const latest=f.commits[0],stable=stableTag(f)
  const now=new Date().toISOString()
  const batches:Batch[]=[]
  function add(version:string,reason:string,notes:Change[],sha=latest?.sha||''){
   s.version=version
   batches.push({version,reason,notes,sha,at:now})
  }
  if(!stored){
   const prior=(await c.query('SELECT batch FROM lab.timeline WHERE idea=$1 AND repo_id=$2 ORDER BY id DESC LIMIT 1',keys)).rows[0]?.batch
   if(prior&&!stable)s.version=prior.version
   if(!prior||prior.version!==s.version)add(s.version,stable?'GitHub 稳定版本基线':'本地跟踪起点',stable?[]:latest?[latest]:[],
     stable?f.code?.tags.items.find(t=>t.tag.replace(/^v/i,'')===stable)?.sha||'':latest?.sha||'')
  }
  const list=f.window||f.commits
  let fresh:Change[]=[]
  if(latest&&latest.sha!==s.head){
   const added=await c.query(`INSERT INTO lab.managed_commits(idea,repo_id,sha)
    SELECT $1,$2,unnest($3::text[]) ON CONFLICT DO NOTHING RETURNING sha`,[...keys,list.map(item=>item.sha)])
   const ids=new Set(added.rows.map(item=>item.sha))
   const old=list.findIndex(item=>item.sha===s.head)
   const changedBranch=s.branch!==f.branch
   const first=!stored||changedBranch
   s.gap=changedBranch||!!(s.head&&old<0)
   fresh=list.slice(0,first?1:old<0?list.length:old).filter(item=>ids.has(item.sha)&&!!item.at)
   if(s.mode==='local'&&!first){
    const code=fresh.filter(item=>classify(item))
    if(code.length){
     const notes=[...code,...(s.pending||[])]
     if(s.pending||notes.some(item=>classify(item)==='major'))s.pending=notes
     else{
      const level=code.some(item=>classify(item)==='minor')?'minor':'patch'
      add(bump(s.version,level),summary(code),code)
     }
    }
   }
   s.head=latest.sha;s.branch=f.branch
   delete s.queued
   delete s.review;delete s.reviewError
   if(s.model)s.queued=latest.sha
  }
  const remote=f.code?.tags.items.find(t=>t.tag.replace(/^v/i,'')===stable)
  const remoteSha=remote?.sha||''
  function follow(){
   const current=s.version.split('.').map(Number),next=stable.split('.').map(Number)
   if(next[0]>current[0]){
    s.pendingRemote={version:stable,sha:remoteSha}
   }else if(next[0]===current[0]&&(next[1]>current[1]||next[1]===current[1]&&next[2]>current[2])){
    add(stable,'GitHub 稳定版本',fresh.filter(n=>n.sha===remoteSha),remoteSha)
   }
  }
  if(s.mode==='github'){
   if(s.pendingRemote&&(s.pendingRemote.version!==stable||s.pendingRemote.sha!==remoteSha))delete s.pendingRemote
   if(!s.pendingRemote&&stable&&(stable!==s.lastRemote||Number(stable.split('.')[0])>Number(s.version.split('.')[0])))follow()
  }
  if(stable)s.lastRemote=stable
  if(command){
   const {data,user}=command
   ensure(data.repo===f.id&&data.revision===s.revision&&stored&&before===JSON.stringify(s),'仓库或自动管理设置已变化，请刷新。',409)
   if(data.action==='settings'){
    const {mode,daily,remind,useModel}=data
    ensure((mode==='manual'||mode==='local'||mode==='github')&&typeof daily==='boolean'&&typeof useModel==='boolean'&&
     typeof remind==='number'&&[0,7,14,30,60].includes(remind),'自动管理选项无效。')
    ensure(!s.pending||mode===s.mode,'请先处理待确认的大版本。',409)
    if(mode!==s.mode&&mode==='github'&&stable&&stable!==s.version)follow()
    if(mode!=='github')delete s.pendingRemote
    s.mode=mode;s.daily=daily;s.remind=remind
    if(useModel){
     const p=await preferences(user)
     ensure(data.consent===true&&p.active&&localProvider(p.active)&&!p.legacy&&p.revision===data.modelRevision,'请先启用本机模型并确认分析范围。',409)
     if(p.revision!==s.model||s.reviewError){s.queued=latest?.sha;delete s.reviewError}
     s.model=p.revision
    }else{delete s.model;delete s.queued;delete s.reviewError;delete s.review}
   }else if(data.action==='confirmRemote'){
    const target=s.pendingRemote
    ensure(s.mode==='github'&&target&&target.version===stable&&target.sha===remoteSha,'目标标签已变化，请重新核对。',409)
    add(target.version,'负责人确认 GitHub 大版本',f.commits.filter(n=>n.sha===target.sha),target.sha)
    delete s.pendingRemote
   }else if(data.action==='dismiss'){
    ensure(s.pending,'没有待确认的大版本。',409)
    delete s.pending
   }else if(data.action==='advance'){
    const level=data.level
    ensure((level==='patch'||level==='minor'||level==='major')&&(s.mode==='manual'||s.pending)&&latest,'当前不能手动升级。',409)
    const notes=s.pending||[latest]
    const previous=(await c.query('SELECT batch FROM lab.timeline WHERE idea=$1 AND repo_id=$2 ORDER BY id DESC LIMIT 1',keys)).rows[0]?.batch
    ensure(s.pending||previous?.sha!==latest.sha||previous?.reason?.endsWith('起点')||previous?.reason?.endsWith('基线'),'此提交已记录版本。',409)
    add(bump(s.version,level as Level),'手动确认 · '+summary(notes),notes)
    delete s.pending
   }else ensure(false,'无法识别的操作。')
  }
  for(const batch of batches)await c.query('INSERT INTO lab.timeline(idea,repo_id,batch) VALUES ($1,$2,$3)',[...keys,batch])
  // A tag can arrive one sync after its commit. Update an existing draft too.
  if(s.daily&&batches[0]?.sha){
   const batch=batches[0]
   const draft=(await c.query(`SELECT * FROM lab.daily_drafts WHERE idea=$1 AND repo_id=$2
    AND notes @> $3::jsonb ORDER BY id DESC LIMIT 1 FOR UPDATE`,[...keys,JSON.stringify([{sha:batch.sha}])])).rows[0]
   if(draft){
    const versions=[...new Set<string>([batch.version,...draft.versions])]
    await c.query('UPDATE lab.daily_drafts SET token=$1,versions=$2,body=$3 WHERE id=$4',
     [randomUUID(),JSON.stringify(versions),dailyBody(draft.day,f.name,draft.notes,versions),draft.id])
   }
  }
  if(s.daily&&fresh.length){
   const schedule=(await c.query("SELECT config FROM lab.project_agents WHERE idea=$1 AND config->>'daily' IN ('personal','team') AND config->>'watch'='true'",[id])).rows[0]?.config
   const grouped=new Map<string,Change[]>()
   for(const item of fresh){
    const day=dateOf(item.at)
    if(schedule&&day>=schedule.since)continue
    grouped.set(day,[...(grouped.get(day)||[]),item])
   }
   for(const [day,items] of grouped){
    const prev=(await c.query('SELECT * FROM lab.daily_drafts WHERE idea=$1 AND repo_id=$2 AND day=$3 ORDER BY id DESC LIMIT 1 FOR UPDATE',[...keys,day])).rows[0]
    const notes=[...items,...(prev?.notes||[])]
    const versions=[...batches.filter(b=>items.some(n=>n.sha===b.sha)).map(b=>b.version),...(prev?.versions||[])]
    // Keep each draft below the editor limit, including escaped titles and links.
    for(let offset=0;offset<notes.length;offset+=14){
     const chunk=notes.slice(offset,offset+14)
     const tags=offset?[]:versions
     const body=dailyBody(day,f.name,chunk,tags)
     const values=[...keys,day,chunk[0].at,randomUUID(),JSON.stringify(chunk),JSON.stringify(tags),body]
     if(!offset&&prev)await c.query(`UPDATE lab.daily_drafts SET at=$4,token=$5,notes=$6,versions=$7,body=$8
       WHERE idea=$1 AND repo_id=$2 AND day=$3 AND id=$9`,[...values,prev.id])
     else await c.query('INSERT INTO lab.daily_drafts(idea,repo_id,day,at,token,notes,versions,body) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',values)
    }
   }
  }
  if(!stored||before!==JSON.stringify(s)){
   s.revision=randomUUID()
   await c.query(`INSERT INTO lab.management(idea,repo_id,state) VALUES ($1,$2,$3)
    ON CONFLICT(idea) DO UPDATE SET repo_id=excluded.repo_id,state=excluded.state`,[...keys,s])
  }
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}

export async function timeline(account:number,idea:number,before:number){
 ensure(Number.isSafeInteger(before)&&before>0&&before<=2147483647,'版本页码无效。')
 return (await pool.query(`SELECT t.id,t.batch FROM lab.timeline t JOIN public.ideas i ON i.id=t.idea
  JOIN lab.project p ON p.idea=i.id AND t.repo_id::text=p.feed->>'id'
  WHERE i.account_id=$1 AND t.idea=$2 AND t.id<$3 ORDER BY t.id DESC LIMIT 20`,[account,idea,before])).rows
}
