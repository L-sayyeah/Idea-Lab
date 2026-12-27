import {randomUUID} from 'node:crypto'
import {writeFile,readFile,unlink,open} from 'node:fs/promises'
import {basename} from 'node:path'
import type {ServerResponse} from 'node:http'
import type {PoolClient} from 'pg'
import sharp from 'sharp'
import {clean,ensure,link,pool,Problem,projectAccess,recordId} from './store.ts'
import {deliveryModel} from './ai.ts'
import {client,parseRepo} from './github.ts'
import {getAccount} from './githubAccounts.ts'
import {cleanupDeletedFiles} from './deleteIdea.ts'
import {gitChoices,outcomes,type Policy,type DeliveryBody} from '../src/delivery.ts'
import {memberProgress} from './tasks.ts'
import {journalExcerpt} from './journalExcerpt.ts'

const folder='data/uploads/'
const MB=1024*1024
async function tx(fn:(c:PoolClient)=>Promise<void>){
 const c=await pool.connect()
 try{await c.query('BEGIN');await fn(c);await c.query('COMMIT')}
 catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}
export async function historyOf(account:number,idea:number,task:number){
 const {access}=await projectAccess(account,idea);recordId(task)
 const rows=await pool.query(`SELECT d.id,d.status,d.round,d.revision,d.at,d.body,d.policy,d.report,d.opinion,d.reviewed,
  a.name AS author,r.name AS reviewer,${journalExcerpt(500)} AS note,left(e.method,300) AS record,
  coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'mime',f.mime,'size',f.size) ORDER BY f.id)
   FROM lab.delivery_files f WHERE f.delivery=d.id),'[]') AS files
  FROM lab.deliveries d JOIN lab.idea_tasks t ON t.id=d.task JOIN public.users a ON a.id=d.author
  LEFT JOIN public.users r ON r.id=d.reviewer LEFT JOIN lab.journal j ON j.id=(d.body->>'journal')::int AND j.team_idea=t.idea
  LEFT JOIN public.experiments e ON e.id=(d.body->>'practice')::int AND e.idea_id=t.idea
   AND EXISTS(SELECT 1 FROM lab.team_practices p WHERE p.experiment=e.id AND p.shared)
  WHERE t.idea=$1 AND t.id=$2 AND (d.status<>'draft' OR d.author=$3)
  ORDER BY (d.status='draft') DESC,d.round DESC`,[idea,task,account])
 // Observers cannot read repository activity, including stored commit details.
 if(access==='viewer')for(const row of rows.rows)if(row.body.gitProof){
  delete row.body.gitProof
  delete row.body.verified
  row.body.github=''
 }
 return rows.rows
}

export async function downloadDelivery(account:number,id:number,res:ServerResponse){
 recordId(id)
 const f=(await pool.query(`SELECT f.disk_name,f.name,f.mime FROM lab.delivery_files f JOIN lab.deliveries d ON d.id=f.delivery
  JOIN lab.idea_tasks t ON d.task=t.id JOIN public.ideas i ON i.id=t.idea
  WHERE f.id=$1 AND (i.account_id=$2 OR EXISTS(SELECT 1 FROM lab.idea_members WHERE idea=i.id AND account=$2))
   AND (d.status<>'draft' OR d.author=$2)`,[id,account])).rows[0]
 ensure(f,'材料不存在。',404)
 const bytes=await readFile(folder+f.disk_name)
 res.writeHead(200,{'Content-Type':f.mime,'Content-Security-Policy':"default-src 'none'; sandbox",
  'Content-Disposition':(f.mime.startsWith('image/')?'inline':'attachment')+"; filename*=UTF-8''"+encodeURIComponent(f.name).replaceAll("'","%27")})
 res.end(bytes)
}

const ids=(value:FormDataEntryValue|null)=>{
 if(!value)return []
 const parts=String(value).split(',')
 ensure(parts.length<=12&&parts.every(s=>/^\d{1,9}$/.test(s))&&new Set(parts).size===parts.length,'选择内容无效。')
 return parts.map(Number)
}
const association=(value:FormDataEntryValue|null)=>{
 if(!value)return undefined
 const n=Number(value);recordId(n);return n
}
async function checkGithub(account:number,idea:number,rule:Policy['git'],url:string){
 const project=(await pool.query("SELECT feed->>'id' AS id,feed->>'name' AS name FROM lab.project WHERE idea=$1",[idea])).rows[0]
 ensure(project,'请先关联仓库。')
 const match=/^https:\/\/github\.com\/([^/]+\/[^/]+)\/(commit|pull)\/([a-f0-9]+)\/?$/i.exec(url)
 ensure(match&&match[1].toLowerCase()===project.name.toLowerCase(),'请填写本项目所关联仓库的 GitHub 链接。')
 const commit=rule==='commit'
 ensure(commit?match[2]==='commit'&&match[3].length===40:match[2]==='pull'&&/^[1-9]\d{0,8}$/.test(match[3]),commit?'请提供完整 40 位 SHA 的 Commit 链接。':'请提供 PR 链接。')
 const api=await client(await getAccount(account))
 const target=parseRepo(project.name)
 const identity=(await pool.query('SELECT github::text FROM lab.github_identities WHERE account=$1',[account])).rows[0]
 const at=new Date().toISOString()
 try{
  const repo=(await api.request('GET /repos/{owner}/{repo}',target)).data
  ensure(String(repo.id)===project.id,'仓库已变化。',409)
  if(commit){
   const r=(await api.request('GET /repos/{owner}/{repo}/commits/{ref}',{...target,ref:match[3]})).data
   ensure(r.sha===match[3].toLowerCase(),'提交编号不匹配，请重新选择。',409)
   return {sha:r.sha,matched:!!identity&&String(r.author?.id)===identity.github,repo:project.id,at}
  }
  const p=(await api.request('GET /repos/{owner}/{repo}/pulls/{pull_number}',{...target,pull_number:Number(match[3])})).data
  ensure(String(p.base.repo.id)===project.id,'PR 仓库不匹配。')
  if(rule==='merged')ensure(p.merged_at&&p.base.ref===repo.default_branch,'需要已合入仓库默认分支的 PR。')
  return {sha:p.head.sha,merged:!!p.merged_at,target:p.base.ref,matched:!!identity&&String(p.user?.id)===identity.github,repo:project.id,at}
 }catch(e){if(e instanceof Problem)throw e;throw new Problem('GitHub 核验失败，请检查链接和本人仓库读取权限。',409)}
}

async function locked(c:PoolClient,idea:number,task:number,version:number){
 const t=(await c.query(`SELECT t.* FROM lab.idea_tasks t JOIN public.ideas i ON t.idea=i.id
   WHERE t.id=$1 AND t.idea=$2 AND NOT i.archived FOR UPDATE OF t FOR SHARE OF i`,[task,idea])).rows[0]
 ensure(t&&t.version===version,'任务已变化，请重新打开。',409)
 return t
}

export async function deliver(account:number,idea:number,task:number,form:FormData){
 await projectAccess(account,idea,true);recordId(task)
 const action=form.get('action'),submit=action==='submit'
 ensure(submit||action==='draft','提交方式无效。')
 const version=Number(form.get('version')),revision=Number(form.get('revision'))
 const t=(await pool.query("SELECT * FROM lab.idea_tasks WHERE idea=$1 AND id=$2 AND assignee=$3 AND state='doing'",[idea,task,account])).rows[0]
 ensure(t,'只有当前执行人可以提交进行中的任务。',403)
 ensure(t.version===version,'任务已变化，请重新打开。',409)
 const policy=t.policy as Policy
 const body:DeliveryBody={summary:clean(form.get('summary'),8000,submit),outcome:clean(form.get('outcome'),40)||'不适用',
  url:link(form.get('url')),github:link(form.get('github')),checks:ids(form.get('checks')),
  practice:association(form.get('practice')),journal:association(form.get('journal'))}
 ensure(outcomes.includes(body.outcome)&&body.checks.every(n=>n<policy.criteria.length),'请检查实践结论与自查项。')
 if(body.github)ensure(/^https:\/\/github\.com\//i.test(body.github),'请使用 GitHub 链接。')
 const key=clean(form.get('gitRef'),512)
 if(key){
  ensure(!body.github,'请选择一条 Git 提交或填写一个 GitHub 链接。')
  ensure(policy.git==='optional'||policy.git==='commit','此任务要求 PR，不能用代码提交代替。')
  const parts=/^([1-9]\d{0,15}):([1-9]\d{0,5}):([a-f0-9]{40}):([a-zA-Z0-9+.-]*)$/.exec(key)
  ensure(parts,'提交选择无效。')
  const page=Number(parts[2])
  const source=await memberProgress(account,idea,page)
  const selected=gitChoices(source,page,!!parts[4]).find(item=>item.key===key)
  ensure(selected,'仓库、提交列表或标签已变化，请重新选择。',409)
  body.gitProof=selected
  body.github='https://github.com/'+source.name+'/commit/'+selected.sha
 }
 const keep=ids(form.get('keep')),uploads=form.getAll('files')
 ensure(uploads.length+keep.length<=6,'最多保留 6 个文件。')
 if(submit){
  const hasFiles=keep.length+uploads.length>0
  if(policy.proof==='file')ensure(hasFiles,'请上传文件。')
  if(policy.proof==='evidence')ensure(hasFiles||body.url||body.github||body.practice||body.journal,'至少添加一项证明材料。')
  if(policy.git!=='optional')body.verified=await checkGithub(account,idea,policy.git,body.github)
 }
 const created:string[]=[]
 try{
  await tx(async c=>{
   await locked(c,idea,task,version)
   if(body.gitProof){
    const [repo]=body.gitProof.key.split(':')
    const current=await c.query("SELECT feed#>'{code,tags,items}' AS tags FROM lab.project WHERE idea=$1 AND feed->>'id'=$2 FOR SHARE",[idea,repo])
    const {sha,tag}=body.gitProof
    ensure(current.rowCount&&(!tag||current.rows[0].tags?.some((t:{tag:string;sha:string})=>t.tag===tag&&t.sha===sha)),'仓库或标签已变化，请重新选择。',409)
   }
   if(body.verified)ensure((await c.query("SELECT 1 FROM lab.project WHERE idea=$1 AND feed->>'id'=$2 FOR SHARE",[idea,(body.verified as {repo?:string}).repo])).rowCount,'仓库关联已变化，请重新提交。',409)
   if(body.practice)ensure((await c.query(`SELECT 1 FROM public.experiments e JOIN lab.team_practices p ON e.id=p.experiment
     WHERE e.id=$1 AND e.idea_id=$2 AND p.shared`,[body.practice,idea])).rowCount,'请选择本项目的共享实践。')
   if(body.journal)ensure((await c.query('SELECT 1 FROM lab.journal WHERE id=$1 AND team_idea=$2 FOR SHARE',[body.journal,idea])).rowCount,'请选择本项目的共享日志。')
   let draft=(await c.query("SELECT id,revision FROM lab.deliveries WHERE task=$1 AND author=$2 AND status='draft' FOR UPDATE",[task,account])).rows[0]
   ensure((draft?.revision??0)===revision,'草稿已更新，请重新打开以免覆盖。',409)
   const snapshot={...policy,title:t.title,detail:t.detail}
   if(!draft)draft=(await c.query(`INSERT INTO lab.deliveries(task,author,status,body,policy)
     VALUES($1,$2,'draft',$3,$4) RETURNING id`,[task,account,body,snapshot])).rows[0]
   const existing=(await c.query('SELECT id,size FROM lab.delivery_files WHERE delivery=$1 AND id=ANY($2::int[])',[draft.id,keep])).rows
   ensure(existing.length===keep.length,'不能引用其他交付的附件。')
   let size=existing.reduce((n,f)=>n+f.size,0)
   await c.query('DELETE FROM lab.delivery_files WHERE delivery=$1 AND NOT(id=ANY($2::int[]))',[draft.id,keep])
   for(const file of uploads){
    ensure(file instanceof File&&file.size>0&&file.size<=50*MB,'单个文件需在 0 到 50 MB 之间。')
    size+=file.size;ensure(size<=100*MB,'每次交付文件合计最多 100 MB。')
    const name=clean(basename(file.name.replaceAll('\\','/')),240,true)
    ensure(!/[\x00-\x1f]/.test(name)&&name.isWellFormed(),'文件名无效。')
    const bytes=Buffer.from(await file.arrayBuffer())
    const meta=await sharp(bytes,{limitInputPixels:40000000}).metadata().catch(()=>null)
    const mime=['jpeg','png','webp'].includes(meta?.format||'')?'image/'+meta!.format:'application/octet-stream'
    const uuid=randomUUID()
    await writeFile(folder+uuid,bytes,{flag:'wx'});created.push(uuid)
    await c.query('INSERT INTO lab.delivery_files(delivery,disk_name,name,mime,size) VALUES($1,$2,$3,$4,$5)',[draft.id,uuid,name,mime,file.size])
   }
   const auto=submit&&policy.method==='receipt'
   await c.query(`UPDATE lab.deliveries SET body=$2,policy=$3,revision=revision+1,at=now(),status=$4,
    round=CASE WHEN $5 THEN (SELECT max(round)+1 FROM lab.deliveries WHERE task=$6) ELSE 0 END,
    reviewed=CASE WHEN $7 THEN now() END,opinion=CASE WHEN $7 THEN '已按收件规则确认收到文件，未核实内容。' ELSE '' END WHERE id=$1`,
    [draft.id,body,snapshot,auto?'approved':submit?'pending':'draft',submit,task,auto])
   if(submit)await c.query('UPDATE lab.idea_tasks SET state=$1,version=version+1,changed=now() WHERE id=$2',[auto?'done':'review',task])
  })
 }catch(e){await Promise.all(created.map(id=>unlink(folder+id).catch(()=>{})));throw e}
 void cleanupDeletedFiles().catch(()=>{})
 return {ok:true}
}

type Review={action:string;id:number;version:number;opinion:string;consent:boolean;revision:string;images:boolean}
export async function review(account:number,idea:number,task:number,data:Review){
 const {access}=await projectAccess(account,idea,true)
 ensure(access==='owner','仅负责人可进行审核。',403)
 recordId(task);recordId(data.id)
 const {action,id,version}=data
 const row=(await pool.query(`SELECT d.body,d.policy,d.revision FROM lab.deliveries d JOIN lab.idea_tasks t ON t.id=d.task
  WHERE t.idea=$1 AND t.id=$2 AND t.version=$3 AND t.state='review' AND d.id=$4 AND d.status='pending'`,[idea,task,version,id])).rows[0]
 ensure(row,'该提交已处理或任务已变化。',409)
 if(action==='advise'){
  ensure(row.policy.method==='assist','该任务未启用 Agent 预审。',403)
  ensure(data.consent===true&&!row.policy.legacy,'请确认本次发给模型的材料。')
  const files=(await pool.query('SELECT name,mime,disk_name FROM lab.delivery_files WHERE delivery=$1 ORDER BY id',[id])).rows
  const images:string[]=[],materials:object[]=[]
  for(const f of files){
   let excerpt='仅文件名，内容未提供'
   if(f.mime.startsWith('image/')&&data.images&&images.length<3){
    const img=await sharp(folder+f.disk_name,{limitInputPixels:40000000}).rotate().resize(1200,1200,{fit:'inside',withoutEnlargement:true}).jpeg().toBuffer()
    images.push('data:image/jpeg;base64,'+img.toString('base64'))
    excerpt='图片 '+images.length
   }else if(/\.(txt|md|csv|json|log)$/i.test(f.name)&&f.mime==='application/octet-stream'){
    const h=await open(folder+f.disk_name,'r')
    try{
     const b=Buffer.alloc(2400),r=await h.read(b,0,b.length,0)
     excerpt=b.subarray(0,r.bytesRead).toString('utf8').replaceAll('\0','')
    }finally{await h.close()}
   }
   materials.push({name:f.name,excerpt})
  }
  const text=JSON.stringify({title:row.policy.title,detail:row.policy.detail,criteria:row.policy.criteria,
    summary:row.body.summary,outcome:row.body.outcome,materials})
  const report=await deliveryModel(account,data.revision,text,images)
  ensure(report.findings.length===row.policy.criteria.length,'预审未逐项回应验收条件，请重试或手工审核。',502)
  const saved=await pool.query(`UPDATE lab.deliveries d SET report=$1,revision=d.revision+1 FROM lab.idea_tasks t
    WHERE d.id=$2 AND d.status='pending' AND t.id=d.task AND t.version=$3 AND d.revision=$4`,[report,id,version,row.revision])
  ensure(saved.rowCount,'交付已变化，预审结果未保存。',409)
  return {ok:true}
 }
 ensure(['approved','supplement','returned'].includes(action),'未知审核操作。')
 ensure(action!=='approved'||!row.policy.legacy,'旧版任务需要补交材料。')
 const opinion=clean(data.opinion,3000,action!=='approved')
 await tx(async c=>{
  const t=await locked(c,idea,task,version)
  ensure(t.state==='review','任务已变化。',409)
  const saved=await c.query(`UPDATE lab.deliveries SET status=$1,opinion=$2,reviewer=$3,reviewed=now(),revision=revision+1
   WHERE id=$4 AND status='pending' AND task=$5`,[action,opinion,account,id,task])
  ensure(saved.rowCount,'已经处理。',409)
  await c.query('UPDATE lab.idea_tasks SET state=$1,version=version+1,changed=now() WHERE id=$2',[action==='approved'?'done':'doing',task])
 })
 return {ok:true}
}
