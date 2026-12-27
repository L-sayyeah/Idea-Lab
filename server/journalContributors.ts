import {pool} from './store.ts'
import {getAccount} from './githubAccounts.ts'
import type {RepoFeed} from './agentRepository.ts'
import type {Change,JournalCommits,JournalMember} from '../src/integration.ts'

// The existing commit cache is scoped to one project and repo. Its trigger
// clears it on unlink or a visibility change. Never cache local names here.
export async function rememberCommits(idea:number,f:RepoFeed){
 const commits=[...new Map([...(f.window||[]),...(f.activity?.items||[]),...f.commits].map(x=>[x.sha,x])).values()]
  .filter(c=>/^[a-f0-9]{40}$/.test(c.sha)&&Number.isFinite(Date.parse(c.at)))
  .map(({sha,at,title,author,authorId,committer})=>({sha,at,title,author:author?.startsWith('@')?author:undefined,authorId,committer}))
 if(!commits.length)return
 await pool.query(`INSERT INTO lab.agent_commits AS cached(idea,repo_id,sha,at,info)
  SELECT p.idea,$2::bigint,x->>'sha',(x->>'at')::timestamptz,x
  FROM lab.project p CROSS JOIN jsonb_array_elements($3::jsonb) x
  WHERE p.idea=$1 AND p.feed->>'id'=$2::bigint::text AND p.feed->>'private'=$4
  ON CONFLICT(idea,repo_id,sha) DO UPDATE SET info=excluded.info
  WHERE cached.info IS DISTINCT FROM excluded.info`,[idea,f.id,JSON.stringify(commits),String(f.private)])
}

type Note={id:number;body:string;credits?:Record<string,string>}
type Member={id:number;name:string;login:string}
type Source={
 repo:string;branch:string;at:string;stale:boolean;commits:Change[];members:Member[]|null
 history?:Change[]|null;drafts?:Change[][]|null
}
const roster=`(SELECT jsonb_agg(jsonb_build_object('id',g.github,'name',u.name,'login',g.login))
 FROM lab.github_identities g JOIN public.users u ON u.id=g.account
 JOIN lab.account_policy a ON a.account=u.id AND NOT a.disabled
 WHERE g.account=i.account_id OR EXISTS(SELECT 1 FROM lab.idea_members m
  WHERE m.idea=i.id AND m.account=g.account AND m.access='editor'))`

// Being on the project and having authored a commit are independent.
// Only the owner can see the whole team's bindings. Other editors see their
// own login and teammates' display names, as in the project member list.
export async function journalMembers(account:number,idea:number):Promise<JournalMember[]>{
 const {rows}=await pool.query(`SELECT u.name,u.id=i.account_id AS owner,u.id=$1 AS self,i.account_id=$1 AS managing,
   CASE WHEN i.account_id=$1 OR u.id=$1 THEN g.login END AS login
  FROM public.ideas i JOIN lab.project p ON p.idea=i.id
  JOIN LATERAL (
   SELECT i.account_id AS account,NULL::timestamptz AS joined
   UNION ALL SELECT account,joined FROM lab.idea_members WHERE idea=i.id AND access='editor'
  ) t ON true
  JOIN public.users u ON u.id=t.account
  JOIN lab.account_policy a ON a.account=u.id AND NOT a.disabled
  LEFT JOIN lab.github_identities g ON g.account=u.id
  WHERE i.id=$2 AND (i.account_id=$1 OR EXISTS(
    SELECT 1 FROM lab.idea_members WHERE idea=i.id AND account=$1 AND access='editor'))
  ORDER BY t.joined NULLS FIRST,u.id`,[account,idea])
 return rows.map(({name,owner,self,login,managing})=>({name,owner,self,...(self||managing?{login}:{})}))
}

// No repository details leave this check. A private editor can request
// member-progress with their own grant whenever the repository is synced.
export async function privateJournalSync(account:number,idea:number){
 const {rows:[r]}=await pool.query(`SELECT concat(p.at,'/',g.changed) AS version
  FROM lab.project p JOIN lab.idea_members m ON m.idea=p.idea AND m.access='editor'
  JOIN lab.github_accounts g ON g.account=m.account
  WHERE p.idea=$1 AND m.account=$2 AND p.feed->'private'='true'::jsonb`,[idea,account])
 if(!r)return
 const auth=await getAccount(account).catch(()=>null)
 if(auth?.kind!=='token'&&!(auth?.kind==='app'&&auth.installation))return
 return r?.version as string|undefined
}

// The caller has already read this exact page using the editor's own client.
// Annotate only those commits, without consulting the cached private history.
export async function memberCredits(idea:number,repo:string,branch:string,commits:Change[]){
 const {rows:[r]}=await pool.query(`SELECT ${roster} AS members FROM public.ideas i WHERE i.id=$1`,[idea])
 if(r)return annotate({repo,branch,at:new Date().toISOString(),stale:false,commits,members:r.members},[])
}

// Resolve on read so a new binding, rename, removal or role change takes
// effect even on old notes, without rewriting anyone's Markdown or version.
export async function journalContributors(account:number,idea:number,entries:Note[],drafts:Note[]):Promise<JournalCommits|undefined>{
 const notes=[...entries,...drafts].map(note=>({
  note,links:[...note.body.matchAll(/https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/commit\/([a-f\d]{40})\b/gi)]
 }))
 const shas=[...new Set(notes.flatMap(n=>n.links.map(l=>l[2].toLowerCase())))]
 // Match the shared activity cache rules. Never borrow the owner's private
 // credentials, and never expose the roster or bindings without a commit.
 const {rows:[source]}=await pool.query<Source>(`
  SELECT p.feed->>'name' AS repo,p.feed->>'branch' AS branch,p.at,
   p.error IS NOT NULL OR p.at<=now()-interval '30 minutes' AS stale,
   coalesce(p.feed#>'{activity,items}',p.feed->'commits','[]') AS commits,
   ${roster} AS members,
   (SELECT jsonb_agg(h.info) FROM lab.agent_commits h WHERE h.idea=p.idea
    AND h.repo_id=(p.feed->>'id')::bigint AND h.sha=ANY($3::text[])) AS history,
   (SELECT jsonb_agg(d.notes) FROM lab.daily_drafts d WHERE d.idea=p.idea
    AND i.account_id=$1 AND d.repo_id::text=p.feed->>'id' AND d.id=ANY($4::int[])) AS drafts
  FROM lab.project p JOIN public.ideas i ON i.id=p.idea
  WHERE i.id=$2 AND (i.account_id=$1 OR (
   p.feed->'private'='false'::jsonb AND p.error IS NULL AND p.at>now()-interval '30 minutes'
   AND EXISTS(SELECT 1 FROM lab.idea_members m WHERE m.idea=i.id AND m.account=$1 AND m.access='editor')
  ))`,[account,idea,shas,drafts.map(d=>d.id)])
 if(!source?.repo)return
 return annotate(source,notes)
}
function annotate(source:Source,notes:{note:Note;links:RegExpMatchArray[]}[]):JournalCommits|undefined{
 const members=new Map(source.members?.map(m=>[m.id,m]))
 function label(id?:number,handle?:string){
  const member=id&&members.get(id)
  if(member)return member.name+' @'+member.login
  // Historical @handles have no stable id. Display them without guessing
  // from a recycled login, an email or the free-form git author name.
  return handle?.startsWith('@')?handle:''
 }
 const people=new Set<string>(),others=new Set<string>()
 function credit(c:Change,recent=false){
  const author=label(c.authorId,c.author)
  const committer=c.committer?label(c.committer.id,'@'+c.committer.login):''
  if(recent){
   if(author)(c.authorId&&members.has(c.authorId)?people:others).add(author)
   if(committer)(c.committer&&members.has(c.committer.id)?people:others).add(committer)
  }
  return author&&committer?author+' · 由 '+committer+' 提交':author||committer
 }
 const commits=source.commits.slice(0,30).map(c=>({
  sha:c.sha,at:c.at,title:c.title,credit:credit(c,true)||'未关联 GitHub 账号'
 }))
 const known=new Map([...(source.drafts||[]).flat(),...(source.history||[]),...source.commits].map(c=>[c.sha,c]))
 for(const {note,links} of notes){
  for(const [url,repo,sha] of links){
   if(repo.toLowerCase()!==source.repo.toLowerCase())continue
   const commit=known.get(sha.toLowerCase())
   const name=commit&&credit(commit)
   if(name)(note.credits??={})[url]=name
  }
 }
 if(commits.length)return {repo:source.repo,branch:source.branch,at:source.at,stale:source.stale,contributors:[...people,...others],commits}
}
