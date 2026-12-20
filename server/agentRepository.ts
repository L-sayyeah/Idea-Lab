import {client,parseRepo} from './github.ts'
import {getAccount} from './githubAccounts.ts'
import {ensure,pool} from './store.ts'
import type {Feed,Change,Page} from '../src/integration.ts'
import type {Inventory} from '../src/projectAgent.ts'

export type RepoFeed=Feed&{
 activity?:Page<Change>;window?:Change[]
 reviews?:{number:number;title:string;sha:string;state:string;mergedAt?:string}[]
}
const excluded=/(^|\/)(node_modules|dist|coverage|vendor|\.next|build|\.git|target|out)(\/|$)|secret|credential|password|\.env|private.key/i
const test=/(^|[./_-])(__tests__|tests?|spec|checks?)([./_-]|$)/i
const group=(s:string)=>s.includes('/')?s.split('/')[0]:'根目录'
function top(names:string[]){
 const counts=new Map<string,number>()
 for(const n of names)if(n&&n.length<=45)counts.set(n,(counts.get(n)||0)+1)
 return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([name,n])=>name+' × '+n)
}
export function inventory(paths:string[],partial:boolean):Inventory{
 const files=paths.filter(p=>!excluded.test(p))
 return {files:files.length,partial,tests:files.filter(p=>test.test(p)).length,
  ci:files.some(p=>/^\.github\/workflows\/.*\.ya?ml$/i.test(p)),
  directories:top(files.map(group)),languages:top(files.map(s=>/\.([a-z0-9]{1,12})$/i.exec(s)?.[1]?.toLowerCase()||''))}
}
export async function verifyRemote(account:number,f:RepoFeed){
 const api=await client(await getAccount(account))
 const target=parseRepo(f.name)
 const {data}=await api.request('GET /repos/{owner}/{repo}',target)
 ensure(data.id===f.id&&data.private===f.private&&data.full_name.toLowerCase()===f.name.toLowerCase(),
  '仓库身份或可见性已变化，请先同步。',409)
 return {api,target}
}
// Read at a specific commit. Discard paths, patches and file contents before
// returning. A release bot often only touches metadata, so inspect the feature too.
export async function repositoryInventory(account:number,idea:number,f:RepoFeed,refresh=false){
 const head=f.commits[0]?.sha
 if(!head||!/^[0-9a-f]{40}$/.test(head))return
 const cached=(await pool.query('SELECT snapshot FROM lab.agent_repository WHERE idea=$1 AND repo_id=$2 AND head=$3',[idea,f.id,head])).rows[0]
 if(cached&&!refresh)return cached.snapshot as Inventory
 const {api,target}=await verifyRemote(account,f)
 const {data:tree}=await api.request('GET /repos/{owner}/{repo}/git/trees/{tree_sha}',{...target,tree_sha:head,recursive:'1'})
 const info=inventory(tree.tree.flatMap(t=>t.type==='blob'&&t.path?[t.path]:[]),!!tree.truncated)
 const sha=f.commits.find(c=>!/^chore\(release\):/.test(c.title))?.sha||head
 try{
  const {data:r,headers}=await api.request('GET /repos/{owner}/{repo}/commits/{ref}',{...target,ref:sha,per_page:100})
  if(r.sha===sha&&r.stats){
   const files=(r.files||[]).filter(v=>!excluded.test(v.filename))
   info.changes={sha,files:files.length,tests:files.filter(v=>test.test(v.filename)).length,
    add:r.stats.additions||0,remove:r.stats.deletions||0,groups:top(files.map(v=>group(v.filename))),
    partial:/rel="next"/.test(headers.link||'')}
  }
 }catch{ /* Tree statistics are still useful when diff metadata is unavailable. */ }
 const current=await pool.query(`INSERT INTO lab.agent_repository(idea,repo_id,head,snapshot)
  SELECT idea,$2::bigint,$3,$4 FROM lab.project WHERE idea=$1 AND feed->>'id'=$2::bigint::text
    AND feed#>>'{commits,0,sha}'=$3 AND feed->>'private'=$5
  ON CONFLICT(idea) DO UPDATE SET repo_id=excluded.repo_id,head=excluded.head,snapshot=excluded.snapshot,at=now()`,
 [idea,f.id,head,info,String(f.private)])
 ensure(current.rowCount,'仓库已更新，请重试。',409)
 return info
}
export async function rememberCommits(idea:number,f:RepoFeed){
 const commits=[...new Map([...(f.window||[]),...(f.activity?.items||[]),...f.commits].map(x=>[x.sha,x])).values()]
  .filter(c=>/^[a-f0-9]{40}$/.test(c.sha)&&Number.isFinite(Date.parse(c.at)))
 if(!commits.length)return
 await pool.query(`INSERT INTO lab.agent_commits(idea,repo_id,sha,at,info)
  SELECT p.idea,$2::bigint,x->>'sha',(x->>'at')::timestamptz,x
  FROM lab.project p CROSS JOIN jsonb_array_elements($3::jsonb) x
  WHERE p.idea=$1 AND p.feed->>'id'=$2::bigint::text AND p.feed->>'private'=$4
  ON CONFLICT DO NOTHING`,[idea,f.id,JSON.stringify(commits.map(({sha,at,title})=>({sha,at,title}))),String(f.private)])
}
