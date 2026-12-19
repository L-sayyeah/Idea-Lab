import {Octokit} from 'octokit'
import {client,parseRepo} from './github.ts'
import {getAccount} from './githubAccounts.ts'
import {clean,ensure,pool,Problem} from './store.ts'

type API=Pick<Octokit,'request'>
type Member={github:number;login:string;role:string}
const anonymous=()=>client(null)
function message(error:unknown){
 if(error instanceof Problem)return error.message
 const {status}=error as {status?:number}
 if(status===401)return 'GitHub 授权失效，请重新授权。'
 if(status===403||status===404)return '仓库授权不足或访问受限，请核对 GitHub App 安装范围和权限。'
 if(status===422)return 'GitHub 拒绝了邀请，请检查仓库策略和待处理邀请。'
 return 'GitHub 暂时不可用，请稍后重试。'
}
export async function lookup(login:string){
 const username=clean(login,39,true).replace(/^@/,'')
 ensure(/^[a-z\d][a-z\d-]{0,38}$/i.test(username),'GitHub 用户名无效。')
 const user=await (await anonymous()).request('GET /users/{username}',{username}).catch(()=>null)
 ensure(user?.data.type==='User','没有找到此 GitHub 个人账号。')
 return {github:user.data.id,login:user.data.login}
}

export async function verifyIdentity(account:number,input?:string,device=false){
 const a=await getAccount(account)
 const token=clean(input,512)||a?.token
 ensure(token&&(device||/^github_pat_[a-zA-Z0-9_]+$/.test(token)),'请提供用于验证本人的细粒度令牌。')
 const result=await (await client({kind:'token',token,login:''})).request('GET /user').catch(()=>null)
 ensure(result?.data.type==='User','无法验证身份，请检查 GitHub 授权。',403)
 const {id,login}=result.data
 const updated=await pool.query(`INSERT INTO lab.github_identities(account,github,login) VALUES($1,$2,$3)
  ON CONFLICT(account) DO UPDATE SET login=excluded.login,verified_at=now()
  WHERE lab.github_identities.github=excluded.github`,[account,id,login])
  .catch((e)=>{if(e.code==='23505')throw new Problem('该 GitHub 身份已绑定其他账号。',409);throw e})
 ensure(updated.rowCount,'当前账号已绑定其他身份，请先解除验证。',409)
 return {login}
}

// Use the workspace owner's app client ID. The short-lived user token is never persisted.
type Flow={client_id:string;device_code:string;until:number;next:number;interval:number}
const flows=new Map<number,Flow>()
async function oauth(path:string,params:Record<string,string>){
 const response=await fetch('https://github.com/login/'+path,{method:'POST',body:new URLSearchParams(params),
  signal:AbortSignal.timeout(12000),headers:{Accept:'application/json'}}).catch(()=>null)
 ensure(response,'无法连接 GitHub 登录服务。',502)
 return await response.json() as Record<string,string>
}
export async function deviceLogin(account:number,start:boolean){
 if(start){
  const owner=(await pool.query("SELECT id FROM public.users WHERE role='owner'")).rows[0]
  const a=await getAccount(owner.id)
  ensure(a?.kind==='app'&&a.app&&a.pem,'请改用下方令牌验证。')
  const {App}=await import('octokit')
  const app=new App({appId:a.app,privateKey:a.pem,Octokit:Octokit.defaults({log:{debug(){},info(){},warn(){},error(){}}})})
  const info=await app.octokit.request('GET /app')
  const client_id=info.data?.client_id
  ensure(client_id,'未获取到应用的客户端 ID，请使用令牌验证。')
  const r=await oauth('device/code',{client_id})
  ensure(r.device_code&&r.user_code,'请让管理员在 GitHub App 设置中启用 Device flow，或使用下方令牌验证。')
  const interval=Math.max(5,Number(r.interval)||5)*1000
  flows.set(account,{client_id,device_code:r.device_code,until:Date.now()+Number(r.expires_in)*1000,next:Date.now()+interval,interval})
  return {code:r.user_code,interval}
 }
 const flow=flows.get(account)
 ensure(flow&&flow.until>Date.now(),'验证已过期，请重新获取验证码。')
 if(flow.next>Date.now())return {pending:true}
 flow.next=Date.now()+flow.interval
 const r=await oauth('oauth/access_token',{client_id:flow.client_id,device_code:flow.device_code,grant_type:'urn:ietf:params:oauth:grant-type:device_code'})
 if(r.error==='slow_down')flow.interval+=5000
 if(r.error==='authorization_pending'||r.error==='slow_down')return {pending:true}
 flows.delete(account)
 ensure(r.access_token,'验证未完成，请重试。')
 return verifyIdentity(account,r.access_token,true)
}

export async function readMembers(api:API,name:string,repoId:number){
 const target=parseRepo(name)
 const info=(await api.request('GET /repos/{owner}/{repo}',target)).data
 ensure(info.id===repoId,'仓库已被替换，请重新关联。',409)
 const members:Member[]=[]
 for(let page=1;page<=50;page++){
  const {data}=await api.request('GET /repos/{owner}/{repo}/collaborators',{...target,per_page:100,page})
  for(const user of data)if(user.type==='User'&&user.id!==info.owner.id)
   members.push({github:Number(user.id),login:user.login,role:user.role_name||'成员'})
  if(data.length<100)return {members,owner:info.owner.id,organization:info.owner.type==='Organization'}
 }
 throw new Problem('仓库成员过多，无法安全完成全量同步。')
}

export async function sendInvite(api:API,name:string,github:number,org:boolean){
 const {data:user}=await api.request('GET /user/{account_id}',{account_id:github})
 ensure(user.id===github&&user.type==='User','GitHub 身份不匹配。')
 const result=await api.request('PUT /repos/{owner}/{repo}/collaborators/{username}',{
  ...parseRepo(name),username:user.login,...(org?{permission:'push' as const}:{})
 })
 return result.status===201?'pending':'checking'
}

const running=new Set<number>()
export async function syncMembers(idea:number){
 if(running.has(idea))return
 running.add(idea)
 try{
  const row=(await pool.query(`SELECT i.account_id,p.feed->>'name' AS name,s.repo::float8 AS repo
    FROM lab.team_sync s JOIN lab.project p USING(idea) JOIN public.ideas i ON i.id=s.idea
    WHERE s.idea=$1 AND s.repo::text=p.feed->>'id' AND NOT i.archived`,[idea])).rows[0]
  if(!row)return
  const {repo,name}=row
  try{
   const a=await getAccount(row.account_id)
   ensure(a&&a.kind!=='public','请先授权 GitHub App 或细粒度令牌。')
   const api=await client(a)
   const {members,owner,organization}=await readMembers(api,name,repo)
   const saved=await pool.query(`UPDATE lab.team_sync SET checked=now(),members=$3,error=NULL WHERE idea=$1 AND repo=$2`,[idea,repo,JSON.stringify(members)])
   if(!saved.rowCount)return
   const jobs=await pool.query(`SELECT account,github::float8 AS github,status FROM lab.repo_invites WHERE idea=$1 AND repo=$2`,[idea,repo])
   for(const job of jobs.rows){
    const params=[idea,repo,job.account,job.github]
    const mark=(status:string,detail:string|null=null)=>pool.query(`UPDATE lab.repo_invites SET status=$5,detail=$6
     WHERE idea=$1 AND repo=$2 AND account=$3 AND github=$4`,[...params,status,detail])
    if(owner===job.github||members.some(m=>m.github===job.github)){await mark('joined');continue}
    if(job.status==='joined'){await mark('removed');continue}
    if(job.status!=='queued')continue
    const claimed=await pool.query(`UPDATE lab.repo_invites r SET status='checking' FROM lab.idea_members m,lab.github_identities g
     WHERE r.idea=$1 AND r.repo=$2 AND r.account=$3 AND r.github=$4 AND r.status='queued'
     AND m.account=r.account AND m.idea=r.idea AND m.access='editor' AND g.account=r.account AND g.github=r.github`,params)
    if(!claimed.rowCount)continue
    try{
     await mark(await sendInvite(api,name,job.github,organization))
    }catch(e){
     await mark('failed',(e as {status?:number}).status===403?'请确认仓库 Administration 读写授权与组织策略。':message(e))
    }
   }
  }catch(e){await pool.query('UPDATE lab.team_sync SET error=$3,checked=now() WHERE idea=$1 AND repo=$2',[idea,repo,message(e)])}
 }finally{running.delete(idea)}
}
export function queueSync(id:number){void syncMembers(id).catch(()=>console.warn('Member sync deferred'))}
export function startMemberSync(){
 const tick=async()=>{
  for(const [account,f] of flows)if(f.until<=Date.now())flows.delete(account)
  const rows=await pool.query(`SELECT s.idea FROM lab.team_sync s JOIN public.ideas i ON i.id=s.idea
   WHERE NOT i.archived AND (s.enabled AND (s.checked IS NULL OR s.checked<now()-interval '5 minutes')
     OR EXISTS(SELECT 1 FROM lab.repo_invites r WHERE r.idea=s.idea AND r.status='queued'))`)
  for(const {idea} of rows.rows)await syncMembers(idea)
 }
 setInterval(()=>{void tick().catch(()=>console.warn('Member sync deferred'))},30000).unref()
}
