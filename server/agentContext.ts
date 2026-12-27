import {createHash} from 'node:crypto'
import {ensure,pool,projectAccess} from './store.ts'
import type {Reference,Scope,Skill,Inventory} from '../src/projectAgent.ts'
import type {RepoFeed} from './agentRepository.ts'
import type {Manager} from '../src/automation.ts'
import {labelCommits} from '../src/commitVersions.ts'
import {journalExcerpt} from './journalExcerpt.ts'

export const hash=(input:unknown)=>createHash('sha256').update(JSON.stringify(input)).digest('hex')
export const dayAt=(date:Date)=>new Date(+date+28800000).toISOString().slice(0,10)
export const short=(s:string,n=130)=>String(s||'').replace(/\s+/g,' ').trim().slice(0,n)
export const mask=(s:string)=>s
 .replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g,'[代码块已省略]')
 .replace(/-----BEGIN[^-]+-----[\s\S]*?(?:-----END[^-]+-----|$)/g,'[凭据已省略]')
 .replace(/https?:\/\/[^\s)]+|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/gi,'[地址]')
 .replace(/(?:bearer\s+|gh[pousr]_|github_pat_|sk-|AKIA)[a-z\d_.+-]{8,}|(?:api[-_ ]?key|token|authorization|password|secret|密码|密钥|授权码)\s*[:=：]\s*["']?[^\s"',;]+/gi,'[已隐去]')
 .replace(/\b[a-zA-Z0-9_-]{40,}\b/g,'[长标识]')
type Task={id:number;number:number;title:string;detail:string;state:'open'|'doing'|'review'|'done';person?:string;mine:boolean;changed:string}
type RecordRow={id:number;title:string;body:string;at:string;shared:boolean}
type DeliveryRow={id:number;task:number;number:number;status:string;summary:string;at:string;who:string;opinion:string;sha?:string}
export type Fact=Reference&{text:string;access:'repo'|'shared'|'personal'}
export type Context={
 idea:number;owner:boolean;title:string;stage:string;focus:string;day:string
 facts:Fact[];tasks:Task[];total:number;done:number;feed?:RepoFeed;manager?:Manager;inventory?:Inventory
 warning?:string;key:string;remoteKey:string
}
export const ref=({id,title,kind,at,url,target}:Fact):Reference=>({id,title,kind,at,url,target})
export const stateNames={open:'待认领',doing:'进行中',review:'待验收',done:'已完成'}
const resultNames:Record<string,string>={pending:'待审核',approved:'验收通过',supplement:'要求补充',returned:'退回修改',withdrawn:'已撤回'}
export async function contextFor(account:number,idea:number,focus:string,now=new Date()):Promise<Context>{
 const grant=await projectAccess(account,idea)
 ensure(grant.access!=='viewer','观察者不可使用项目 Agent。',403)
 const owner=account===grant.owner
 const {rows:[row]}=await pool.query(`SELECT i.title,i.stage,i.description,left(i.notebook,3200) AS notebook,
  i.updated_at AS changed, p.feed,p.error,p.at,m.state,r.snapshot,
  (SELECT count(*)::int FROM lab.idea_tasks WHERE idea=i.id) AS total,
  (SELECT count(*)::int FROM lab.idea_tasks WHERE idea=i.id AND state='done') AS done
  FROM public.ideas i LEFT JOIN lab.project p ON p.idea=i.id
  LEFT JOIN lab.management m ON m.idea=i.id AND m.repo_id::text=p.feed->>'id'
  LEFT JOIN lab.agent_repository r ON r.idea=i.id AND r.repo_id::text=p.feed->>'id' AND r.head=p.feed#>>'{commits,0,sha}'
  WHERE i.id=$1`,[idea])
 ensure(row,'创意已不存在。',404)
 const tasks=(await pool.query(`SELECT t.id,t.number,t.title,left(t.detail,450) AS detail,t.state,u.name AS person,t.assignee=$2 AS mine,t.changed
  FROM lab.idea_tasks t LEFT JOIN public.users u ON u.id=t.assignee WHERE t.idea=$1
  ORDER BY (t.state='done'),(t.state='review') DESC,(t.assignee=$2) DESC NULLS LAST,t.changed DESC,t.id DESC LIMIT 50`,[idea,account])).rows as Task[]
 const deliveries=(await pool.query(`SELECT d.id,d.task,t.number,d.status,d.at,a.name AS who,
  left(d.body->>'summary',340) AS summary,left(d.opinion,250) AS opinion,d.body#>>'{gitProof,sha}' AS sha
  FROM lab.deliveries d JOIN lab.idea_tasks t ON t.id=d.task JOIN public.users a ON a.id=d.author
  WHERE t.idea=$1 AND d.status<>'draft' ORDER BY coalesce(d.reviewed,d.at) DESC,d.id DESC LIMIT 10`,[idea])).rows as DeliveryRow[]
 const experiments=(await pool.query(`SELECT e.id,left(e.method,160) AS title,left(concat_ws(' · ',e.result,e.next),580) AS body,
  e.created_at AS at,coalesce(t.shared,false) AS shared FROM public.experiments e
  LEFT JOIN lab.team_practices t ON t.experiment=e.id WHERE e.idea_id=$1 AND ($2 OR t.shared) ORDER BY e.created_at DESC,e.id DESC LIMIT 10`,[idea,owner])).rows as RecordRow[]
 const journals=(await pool.query(`SELECT j.id,'开发日志' AS title,${journalExcerpt(720)} AS body,j.happened_at AS at,j.team_idea IS NOT NULL AS shared
  FROM lab.journal j WHERE (j.team_idea=$1 OR (j.author=$2 AND j.idea=$1)) AND NOT EXISTS
   (SELECT 1 FROM lab.agent_days d WHERE d.entry=j.id) ORDER BY happened_at DESC,id DESC LIMIT 8`,[idea,account])).rows as RecordRow[]
 const f:RepoFeed|undefined=row.feed&&(owner||(!row.error&&row.feed.private===false&&+now-Number(row.at)<1800000))?row.feed:undefined
 const manager:Manager|undefined=f&&row.state||undefined
 const inventory:Inventory|undefined=f&&row.snapshot||undefined
 const facts:Fact[]=[]
 const day=dayAt(now)
 const push=(r:Fact)=>{if(r.at)r.at=new Date(r.at).toISOString();facts.push(r)}
 push({kind:'idea',id:'I',title:row.title,text:short(row.description,650)+'\n'+(row.notebook||'').slice(0,1600),access:'shared'})
 if(f){
  const base='https://github.com/'+f.name
  const repo=(r:Omit<Fact,'access'>)=>push({...r,access:'repo'})
  repo({id:'R',kind:'repo',title:f.name+' · '+f.branch,url:base,text:(f.readme?.body||'').slice(0,5000)})
  if(inventory){
   const x=inventory.changes
   const info=[(inventory.partial?'部分目录':'仓库目录')+' · '+inventory.files+' 个文件，按路径识别到 '+inventory.tests+' 个测试或检查文件',
    '目录 '+inventory.directories.join('，'),'扩展名 '+inventory.languages.join('，'),inventory.ci?'有 GitHub 工作流':'未在样本中发现 GitHub 工作流']
   if(x)info.push('近期非发版提交涉及 '+x.files+' 个文件，其中测试或检查 '+x.tests+' 个，新增 '+x.add+' 行，移除 '+x.remove+' 行。'+x.groups.join('，')+(x.partial?'（文件列表不完整）':''))
   repo({id:'S',kind:'repo',title:'目录与变更统计',text:info.join('\n'),url:x?base+'/commit/'+x.sha:base})
  }
  const all=labelCommits(f.activity?.items||f.commits,f.code?.tags.items||[],[],manager)
  all.slice(0,30).forEach((c,n)=>repo({kind:'commit',id:'C'+(n+1),title:short(c.title,180),text:[c.sha.slice(0,8),c.author,...c.badges].filter(Boolean).join(' · '),at:c.at,url:base+'/commit/'+c.sha}))
  for(const p of (f.reviews||[]).slice(0,10))repo({kind:'pull',id:'P'+p.number,title:short(p.title,175),text:p.state,at:p.mergedAt,url:base+'/pull/'+p.number})
  for(const [n,t] of (f.code?.tags.items||[]).slice(0,6).entries())repo({kind:'release',id:'V'+n,title:t.tag,text:t.sha.slice(0,8),url:base+'/commit/'+t.sha})
  if(manager?.version)push({id:'M',kind:'version',title:'当前版本 v'+manager.version,text:manager.pendingRemote||manager.pending?'大版本待负责人确认':'已记录',access:'shared'})
  if(owner&&manager?.review&&manager.review.sha===f.commits[0]?.sha)push({id:'D',kind:'repo',title:'本机差异分析',text:short(manager.review.summary,500),access:'personal'})
 }
 for(const t of tasks)push({kind:'task',id:'T'+t.number,target:t.id,title:'#'+t.number+' '+t.title,
  text:[stateNames[t.state],t.person,t.detail].filter(Boolean).join(' · '),at:t.changed,access:'shared'})
 for(const d of deliveries)push({kind:'delivery',id:'A'+d.id,target:d.task,title:'#'+d.number+' '+resultNames[d.status],
  text:[d.who,d.summary,d.opinion,d.sha?.slice(0,8)].filter(Boolean).join(' · '),at:d.at,access:'shared'})
 for(const e of experiments)push({kind:'experiment',id:'E'+e.id,target:e.id,title:short(e.title),text:short(e.body,580),at:e.at,access:e.shared?'shared':'personal'})
 for(const j of journals)push({kind:'journal',id:'J'+j.id,target:j.id,title:'日志 · '+short(j.body,38),text:short(j.body,720),at:j.at,access:j.shared?'shared':'personal'})
 const stale=row.feed&&Date.now()-Number(row.at)>1800000
 const warning=row.error||stale?'仓库同步异常，已有记录可能滞后。':!owner&&row.feed&&!f?'未使用负责人私有或过期的仓库记录。':manager?.gap?'同步记录可能不连续。':undefined
 return {idea,owner,title:row.title,stage:row.stage,focus,day,tasks,total:row.total,done:row.done,
  feed:f,inventory,manager,facts,warning,key:hash([day,focus,row.stage,facts,row.total,row.done,warning]),
  remoteKey:hash(facts.filter(x=>x.access==='repo'))}
}

// Build the outbound request from a positive list. Public-only analysis never
// includes platform titles, identity, activity, personal focus, or prior chats.
export function modelFacts(ctx:Context,scope:Scope,skill:Skill,local:boolean,question=''){
 const allowed=ctx.facts.filter(f=>{
  if(f.access==='repo')return !!ctx.feed&&(local||ctx.feed.private===false)
  return scope==='project'&&(local||f.access==='shared')
 })
 const priority:Record<Skill,string[]>={
  overview:['idea','repo','task','delivery','commit'],repository:['repo','commit','release','pull'],
  ideas:['idea','experiment','repo','journal','commit'],plan:['task','delivery','experiment','commit'],
  progress:['commit','task','delivery','release'],daily:['commit','delivery','experiment','journal']
 }
 const keywords=question.toLowerCase().match(/[a-z0-9_-]{3,}|[\u4e00-\u9fff]{2,5}/g)||[]
 const score=(f:Fact)=>Number(f.at&&dayAt(new Date(f.at))===ctx.day?4:0)+
  (priority[skill].includes(f.kind)?3:0)+(f.id==='R'||f.id==='S'||f.id==='I'?5:0)+
  (keywords.some(w=>(f.title+' '+f.text).toLowerCase().includes(w))?10:0)
 let size=0
 return allowed.sort((a,b)=>score(b)-score(a)).flatMap(f=>{
  const only=scope==='repository'
  if(only&&f.kind!=='repo'&&f.kind!=='commit'&&f.kind!=='pull')return []
  const text=only&&f.kind!=='repo'?'':mask(f.text).slice(0,f.id==='R'?2300:f.id==='S'?900:400)
  const title=f.id==='R'&&only?'README':mask(f.title).slice(0,180)
  size+=title.length+text.length+40
  return size>9200?[]:[{id:f.id,title,text,...(!only&&f.at?{day:dayAt(new Date(f.at))}:{})}]
 }).slice(0,42)
}
