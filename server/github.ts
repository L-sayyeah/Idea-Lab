import {App,Octokit} from 'octokit'
import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {clean,ensure,Problem,find,addIdea,ideas} from './store.ts'
import {pool} from './history.ts'
import {onProjectChange} from './practiceAgent.ts'
import {clearReadmeCache,currentDoc,serveReadmeImage} from './readmeImages.ts'
import type {ServerResponse} from 'node:http'
import type {Branch,Change,CodeInfo,Connection,Feed,Project,Readme,Repository,Page} from '../src/integration.ts'
import {branchMajor,parseTag,remoteVersions} from '../src/codeVersions.ts'

type Account={kind:'app'|'token'|'public';login:string;token?:string;app?:number;pem?:string;slug?:string;installation?:number}
type Client=Pick<Octokit,'request'>
const settings={userAgent:'IDEA-LAB/1.2',retry:{enabled:false},throttle:{enabled:false},request:{timeout:15000},log:{debug(){},info(){},warn(){},error(){}}}
const key=()=>createHash('sha256').update('idealab/gh/'+process.env.PAYLOAD_SECRET).digest()
function seal(account:Account){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv)
 const bytes=Buffer.concat([cipher.update(JSON.stringify(account),'utf8'),cipher.final()])
 return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64')
}
async function getAccount():Promise<Account|null>{
 const row=(await pool.query('SELECT secret FROM lab.account WHERE id=1')).rows[0]
 if(!row)return null
 try{
  const bytes=Buffer.from(row.secret,'base64')
  const decipher=createDecipheriv('aes-256-gcm',key(),bytes.subarray(0,12))
  decipher.setAuthTag(bytes.subarray(12,28))
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8'))
 }catch{throw new Problem('无法读取授权，请恢复原 PAYLOAD_SECRET 或断开授权。',409)}
}
const describe=(a:Account|null):Connection=>({
 login:a?.login||'',kind:a?.kind||'none',
 install:a?.slug?'https://github.com/apps/'+a.slug+'/installations/new':'',
 manage:a?.installation?'https://github.com/settings/installations/'+a.installation:''
})
async function storeAccount(account:Account){
 await pool.query('INSERT INTO lab.account(id,secret) VALUES (1,$1) ON CONFLICT(id) DO UPDATE SET secret=EXCLUDED.secret,changed=now()',[seal(account)])
 return describe(account)
}
function app(a:Account){
 ensure(a.app&&a.pem,'需要重新注册 GitHub App。')
 return new App({appId:a.app,privateKey:a.pem,Octokit:Octokit.defaults(settings)})
}
async function client(a:Account|null):Promise<Client>{
 if(a?.kind==='app'){
  ensure(a.installation,'请先在 GitHub 安装应用，再检查授权。')
  return app(a).getInstallationOctokit(a.installation)
 }
 return new Octokit({...settings,auth:a?.token})
}
let pauseUntil=0
function issue(e:unknown):Problem{
 if(e instanceof Problem)return e
 const err=e as {status?:number;response?:{headers?:Record<string,string>}}
 const h=err.response?.headers
 if(err.status===429||h?.['x-ratelimit-remaining']==='0'||(err.status===403&&h?.['retry-after'])){
  const t=Number(h?.['x-ratelimit-reset'])
  const wait=Number(h?.['retry-after'])
  pauseUntil=Math.max(pauseUntil,Date.now()+(Number.isFinite(wait)&&wait>0?wait:60)*1000,
    h?.['x-ratelimit-remaining']==='0'&&Number.isFinite(t)?t*1000:0)
  const when=t&&Number.isFinite(t)?new Date(t*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):''
  return new Problem('GitHub 请求额度已用完。'+(when?'北京时间 '+when+' 后再试。':'请稍后再试。')+'匿名访问时可改用授权账号。',429)
 }
 if(err.status===401)return new Problem('GitHub 授权已过期或无效，请在关联设置中重新授权。',403)
 if(err.status===403)return new Problem('GitHub 拒绝读取，请检查已选仓库和只读权限。',403)
 if(err.status===404)return new Problem('未找到账号或仓库，请检查名称和该仓库的访问权限。',404)
 if(err.status===422)return new Problem('GitHub 未能识别此次请求，请检查输入或重新授权。',422)
 return new Problem('暂时无法读取 GitHub，请检查网络后重试。已有数据将保留。',502)
}
const flows=new Map<string,{session:string;expires:number}>()
const namePattern=/^[a-z0-9][a-z0-9-]{0,38}$/i
const repoPattern=/^[a-z0-9_.-]{1,100}$/i
export function parseRepo(input:unknown){
 const path=clean(input,250,true).replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/i,'')
 const [owner,repo,...other]=path.split('/')
 ensure(owner&&repo&&namePattern.test(owner)&&repoPattern.test(repo)&&!/^\.+$/.test(repo)&&!other.length,'请输入 GitHub 仓库网址或 owner/repo。')
 return {owner,repo}
}
function repoInfo(r:any):Repository{
 return {id:r.id,name:r.full_name,private:!!r.private,branch:r.default_branch||'main',description:(r.description||'').slice(0,500)}
}
async function repositoryList(a:Account,page:number){
 const oct=await client(a),params={per_page:40,page}
 if(a.kind==='app'){
  const result=await oct.request('GET /installation/repositories',params)
  return result.data.repositories.map(repoInfo)
 }
 if(a.kind==='public')return (await oct.request('GET /users/{username}/repos',{...params,username:a.login,sort:'updated'})).data.map(repoInfo)
 return (await oct.request('GET /user/repos',{...params,sort:'updated'})).data.map(repoInfo)
}
type Review={ref:string;sha:string;title:string;number:number;state:'open'|'merged'|'closed'}
type Cached=Project&{etags:Record<string,string>;feed:Feed&{reviews?:Review[]}}
function change(c:any):Change{
 return {sha:c.sha,title:c.commit.message.split(/\r?\n/)[0].slice(0,180),at:c.commit.committer?.date||c.commit.author?.date}
}
async function readProject(a:Account|null,name:string,prior?:Cached){
 const oct=await client(a)
 const {owner,repo}=parseRepo(name)
 const base={owner,repo}
 const etags:Record<string,string>={}
 const missing:string[]=[]
 async function get<T>(field:string,path:string,params:Record<string,unknown>,select:(v:any,more:boolean)=>T,old:T,optional=false):Promise<T>{
  const etag=prior?.etags?.[field]
  try{
   const result=await oct.request('GET /repos/{owner}/{repo}'+path,{...base,...params,headers:etag?{'if-none-match':etag}:{}})
   if(result.headers.etag)etags[field]=String(result.headers.etag)
   return select(result.data,/rel="next"/.test(result.headers.link||''))
  }catch(e:any){
   if(e.status===304&&etag){etags[field]=etag;return old}
   if(path==='/readme'&&(e.status===404||e.status===409))return select(null,false)
   if(optional&&(!e.status||e.status>=500)&&!e.response?.headers?.['retry-after']){
    missing.push(field);return old
   }
   if(e.status===409&&(path==='/commits'||path==='/tags'||path==='/branches'))return select([],false)
   if(optional&&(e.status===404||e.status===403&&e.response?.headers?.['x-ratelimit-remaining']!=='0'&&!e.response?.headers?.['retry-after'])){
    missing.push(field);return old
   }
   throw e
  }
 }
 const row=await get('metadata','',{},repoInfo,prior?.feed as Repository)
 if(prior)ensure(row.id===prior.feed.id,'原仓库已移动或替换，请核对后重新关联。',409)
 const commits=await get<Change[]>('commits:'+row.branch,'/commits',{sha:row.branch,per_page:8},rows=>rows.map(change),prior?.feed.commits||[])
 const milestone=await get<Feed['milestone']>('里程碑','/milestones',{state:'open',sort:'due_on',direction:'asc',per_page:1},rows=>{
  const m=rows[0];return m?{title:m.title,number:m.number,done:m.closed_issues,total:m.open_issues+m.closed_issues}:null
 },prior?.feed.milestone||null,true)
 const previous=prior?.feed.code
 async function page<T>(field:string,path:string,old:Page<T>|undefined,select:(rows:any[])=>T[]){
  return get<Page<T>>(field,path,{per_page:100},(rows,more)=>({items:select(rows),more}),old||{items:[],more:false},true)
 }
 const code:CodeInfo={
  releases:await page('发行版','/releases',previous?.releases,rows=>rows.filter(r=>!r.draft).map(r=>({
   tag:r.tag_name,name:(r.name||'').slice(0,120),preview:!!r.prerelease,at:r.published_at||null
  }))),
  tags:await page('标签','/tags',previous?.tags,rows=>rows.filter(t=>parseTag(t.name)).map(t=>({tag:t.name,sha:t.commit.sha}))),
  iterations:{items:[],more:false}
 }
 const branches=await page<Branch>('分支','/branches',prior?.feed.branches,rows=>rows.map(b=>({
  branch:b.name,major:branchMajor(b.name)||0,sha:b.commit.sha
 })))
 const reviews=await get<Review[]>('分支合并请求','/pulls',{state:'all',sort:'updated',direction:'desc',per_page:100},
  rows=>rows.map((p:any)=>({
   ref:p.head?.repo?.id===row.id?p.head.ref:'',sha:p.head?.sha||'',title:p.title.slice(0,180),number:p.number,
   state:p.merged_at?'merged':p.state==='open'?'open':'closed',mergedAt:p.merged_at||undefined
  })),prior?.feed.reviews||[],true)
 const latest=reviews[0]
 const pull=latest?{title:latest.title,number:latest.number,merged:latest.state==='merged'}:null
 // A branch may be renamed or deleted, so match a cached commit only by immutable SHA.
 const heads=new Map(commits.map(c=>[c.sha,c]))
 for(const item of prior?.feed.branches?.items||[])if(item.head)heads.set(item.head.sha,item.head)
 const ordered=[...branches.items].sort((a,b)=>b.major-a.major)
 let budget=a?.kind==='app'||a?.kind==='token'?8:2
 const attempted=new Set<string>()
 for(const b of ordered){
  const review=reviews.find(p=>p.ref===b.branch&&p.sha===b.sha)
  b.review=review?{title:review.title,number:review.number,state:review.state}:undefined
  if(b.branch===row.branch){b.head=commits[0];continue}
  if(commits.length&&!heads.has(b.sha)&&!attempted.has(b.sha)&&budget>0){
   budget--;attempted.add(b.sha)
   const list=await get<Change[]>('分支提交 '+b.branch,'/commits',{sha:b.sha,per_page:1},rows=>rows.map(change),[],true)
   if(list[0]?.sha===b.sha)heads.set(b.sha,list[0])
  }
  b.head=heads.get(b.sha)
 }
 code.iterations={items:ordered.filter(b=>b.major>0),more:branches.more}
 // README is an owner-only cache. Never copy it to team text or the public snapshot.
 const readme=await get<Readme|null>('README · '+row.branch,'/readme',{ref:row.branch},r=>{
  if(!r?.path||!r?.sha)return null
  const source=r.encoding==='base64'?Buffer.from(r.content||'','base64').toString('utf8'):''
  return {path:r.path,sha:r.sha,body:source.slice(0,100000).replaceAll('\0',''),cut:source.length>100000||r.encoding!=='base64'}
 },prior?.feed.branch===row.branch?prior.feed.readme||null:null,true)
 const release=remoteVersions(code).find(v=>v.release&&!v.preview)?.tag||null
 const feed:Feed&{reviews:Review[]}={...row,commits,milestone,release,pull,missing,code,reviews,branches,readme,intervalMinutes:a?.kind==='app'||a?.kind==='token'?5:15}
 return {feed,etags}
}
async function put(id:number,read:Awaited<ReturnType<typeof readProject>>,imported:boolean){
 await pool.query(`WITH linked AS (
  INSERT INTO lab.project (idea,feed,etags) VALUES($1,$2,$3)
  ON CONFLICT(idea) DO UPDATE SET feed=excluded.feed,etags=excluded.etags,at=now(),error=NULL RETURNING idea,feed
 ) UPDATE lab.revisions r SET repo=l.feed->>'name',sha=l.feed#>>'{commits,0,sha}'
  FROM linked l WHERE $4 AND r.idea=l.idea AND r.repo IS NULL AND r.id=(SELECT min(id) FROM lab.revisions WHERE idea=$1)`,
  [id,read.feed,read.etags,imported])
 await onProjectChange(id)
}
let epoch=0
const ongoing=new Map<number,Promise<void>>()
async function refresh(id:number){
 if(ongoing.has(id))return ongoing.get(id)
 const revision=epoch
 const run=async()=>{
  const current=(await pool.query<Cached>('SELECT * FROM lab.project WHERE idea=$1',[id])).rows[0]
  ensure(current,'请先关联仓库。',404)
  try{
   const data=await readProject(await getAccount(),current.feed.name,current)
   if(revision===epoch)await pool.query('UPDATE lab.project SET feed=$1,etags=$2,at=now(),error=NULL WHERE idea=$3 AND feed->>\'id\'=$4',[data.feed,data.etags,id,String(current.feed.id)])
   if(revision===epoch)await onProjectChange(id)
  }catch(e){
   const fail=issue(e)
   if(revision===epoch)await pool.query('UPDATE lab.project SET error=$1 WHERE idea=$2',[fail.message,id])
   throw fail
  }
 }
 const job=run().finally(()=>ongoing.delete(id))
 ongoing.set(id,job)
 return job
}
let syncing=false
const retryAt=new Map<number,number>()
export function schedule(){
 async function check(){
  if(syncing||Date.now()<pauseUntil)return
  syncing=true
  try{
   const due=await pool.query(`SELECT p.idea FROM lab.project p JOIN public.ideas i ON i.id=p.idea
    WHERE NOT i.archived AND (NOT (p.feed ? 'branches') OR
     p.at<=now()-CASE WHEN p.feed->>'intervalMinutes'='5' THEN interval '5 minutes' ELSE interval '15 minutes' END)
    ORDER BY p.at`)
   for(const row of due.rows){
    if(Date.now()<(retryAt.get(row.idea)||0))continue
    try{await refresh(row.idea);retryAt.delete(row.idea)}catch(e){
     const status=issue(e).status
     retryAt.set(row.idea,Date.now()+(status===502?60000:300000))
     if(status===429)break
    }
   }
  }finally{syncing=false}
 }
 const tick=()=>check().catch(()=>console.warn('GitHub sync deferred'))
 setTimeout(tick,5000).unref()
 setInterval(tick,30000).unref()
}
export async function githubImage(idea:number,id:string,res:ServerResponse){
 try{
  return await serveReadmeImage(idea,id,res,async()=>client(await getAccount()))
 }catch(e){throw issue(e)}
}
export async function githubRead(path:string){
 if(path==='/api/github/status')return describe(await getAccount())
 const document=path.match(/^\/api\/github\/readme\/(\d+)$/)
 if(document){
  const {repo,readme,index}=await currentDoc(Number(document[1]))
  return {repo,readme:readme?{...readme,images:index?.images}:null}
 }
 if(path==='/api/github/projects')return (await pool.query(`SELECT p.idea,(p.feed - 'reviews') #- '{readme,body}' AS feed,p.at,p.error,i.archived AS paused,
  a.state - 'account' - 'queue' - 'privateRepo' AS agent,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('major',m.major,'title',m.title,'sha',m.sha,'at',m.at) ORDER BY m.major DESC)
   FROM lab.code_marks m WHERE m.idea=p.idea AND m.repo_id=(p.feed->>'id')::bigint),'[]'::jsonb) marks
  FROM lab.project p JOIN public.ideas i ON i.id=p.idea
  LEFT JOIN lab.practice_agents a ON a.idea=p.idea AND a.repo_id=(p.feed->>'id')::bigint`)).rows.map(row=>({
   ...row,syncing:ongoing.has(row.idea),
   nextAt:new Date(Math.max(row.at.getTime()+(row.feed.intervalMinutes||15)*60000,retryAt.get(row.idea)||0,pauseUntil)).toISOString()
  }))
 throw new Problem('没有这个接口。',404)
}
export async function githubWrite(path:string,data:any,session:string,host:string){
 try{
  if(path==='/api/github/disconnect'){
   epoch++;flows.clear();retryAt.clear();pauseUntil=0
   clearReadmeCache()
   await pool.query('WITH clear AS (DELETE FROM lab.project) DELETE FROM lab.account')
   return describe(null)
  }
  const a=await getAccount()
  if(path==='/api/github/start'){
   ensure(!a,'请先断开旧账号。')
   const state=randomBytes(32).toString('hex')
   flows.clear()
   flows.set(state,{session,expires:Date.now()+3600000})
   const root='http://'+host+'/'
   // Sync uses outbound requests only. If hook_attributes exists GitHub requires
   // a nested URL even with active:false, so omit that section altogether.
   return {state,manifest:{name:'IdeaLab-'+state.slice(0,9),url:root,public:false,redirect_url:root,setup_url:root,
    default_permissions:{contents:'read',issues:'read',pull_requests:'read',metadata:'read'},default_events:[]}}
  }
  if(path==='/api/github/finish'){
   const flow=flows.get(data.state)
   ensure(!a&&flow&&flow.session===session&&flow.expires>Date.now(),'授权会话已过期，请在同一个浏览器重新连接。',403)
   flows.delete(data.state)
   const code=clean(data.code,512,true)
   ensure(/^[\w-]+$/.test(code),'授权码格式无效。')
   const result=await new Octokit(settings).request('POST /app-manifests/{code}/conversions',{code})
   const m=result.data
   ensure(m.pem&&m.slug&&m.owner&&'login' in m.owner&&m.owner.login,'应用注册信息不完整。')
   return storeAccount({kind:'app',login:m.owner.login,pem:m.pem,app:m.id,slug:m.slug})
  }
  if(path==='/api/github/installed'){
   ensure(a?.kind==='app','请先注册 GitHub App。')
   const {data:rows}=await app(a).octokit.request('GET /app/installations')
   const found=rows.find(i=>i.account&&'login' in i.account&&i.account.login.toLowerCase()===a.login.toLowerCase()&&!i.suspended_at)
   ensure(found,'还未检测到该账号的安装，请在 GitHub 完成安装后重试。')
   return storeAccount({...a,installation:found.id})
  }
  if(path==='/api/github/connect'){
   ensure(!a,'请先断开当前账号。')
   const token=clean(data.token,512)
   if(token){
    ensure(/^github_pat_[a-zA-Z0-9_]+$/.test(token),'仅支持细粒度个人访问令牌。')
    const user=(await new Octokit({...settings,auth:token}).request('GET /user')).data
    return storeAccount({kind:'token',token,login:user.login})
   }
   const username=clean(data.username,39,true)
   ensure(namePattern.test(username),'GitHub 用户名格式无效。')
   const profile=(await new Octokit(settings).request('GET /users/{username}',{username})).data
   return storeAccount({kind:'public',login:profile.login})
  }
  if(path==='/api/github/repos'){
   ensure(a,'请先关联账号。')
   const page=Number(data.page||1)
   ensure(Number.isInteger(page)&&page>0&&page<=500,'页数无效。')
   return repositoryList(a,page)
  }
  if(path==='/api/github/link'){
   if(data.id)await find('ideas',Number(data.id))
   const read=await readProject(a,clean(data.name,250,true))
   const f=read.feed
   const id=data.id?Number(data.id):Number((await addIdea({description:f.description||'GitHub · '+f.name,title:f.name.split('/')[1].slice(0,100),tags:['GitHub']})).id)
   epoch++
   await put(id,read,!data.id)
   retryAt.delete(id)
   return (await ideas(id))[0]
  }
  if(path==='/api/github/mark'||path==='/api/github/unmark'){
   const {id,repo,major,sha}=data
   ensure(Number.isSafeInteger(id)&&Number.isSafeInteger(repo)&&Number.isInteger(major)&&major>0&&major<=999999,'请输入有效的大版本号。')
   ensure(typeof sha==='string'&&/^[a-f0-9]{40}$/.test(sha),'请选择已同步的提交。')
   if(path==='/api/github/unmark'){
    const result=await pool.query(`DELETE FROM lab.code_marks m USING lab.project p WHERE p.idea=m.idea AND
     (p.feed->>'id')::bigint=m.repo_id AND m.idea=$1 AND m.repo_id=$2 AND m.major=$3 AND m.sha=$4`,[id,repo,major,sha])
    ensure(result.rowCount,'标记已变动，请刷新。',409)
   }else{
    const title=clean(data.title,64,true)
    const result=await pool.query(`INSERT INTO lab.code_marks(idea,repo_id,major,sha,title)
     SELECT p.idea,$2,$3,$4,$5 FROM lab.project p WHERE p.idea=$1 AND (p.feed->>'id')::bigint=$2
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(p.feed->'commits') c WHERE c->>'sha'=$4)
     ON CONFLICT DO NOTHING`,[id,repo,major,sha,title])
    ensure(result.rowCount,'版本号或提交已标记，或仓库动态已更新。请刷新后重选。',409)
     await onProjectChange(id)
   }
   return {ok:true}
  }
  if(path==='/api/github/unlink'){
   epoch++
   clearReadmeCache()
   retryAt.delete(Number(data.id))
   await pool.query('DELETE FROM lab.project WHERE idea=$1',[Number(data.id)])
   return {ok:true}
  }
  if(path==='/api/github/sync'){
   await refresh(Number(data.id))
   retryAt.delete(Number(data.id))
   return {ok:true}
  }
  throw new Problem('没有这个接口。',404)
 }catch(e){throw issue(e)}
}

