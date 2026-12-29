import type {PoolClient} from 'pg'
import {ensure,clean} from '../store.ts'
import {filePath,fold} from './format.ts'
import {plugin,settings,vault} from './store.ts'
import type {WikiConfig,WikiJob,NoteWiki,Topics,TopicPage,WikiHealth} from '../../src/knowledge/wikiTypes.ts'

export type Curator=WikiConfig&{notice:string;day:string;used:number;fullText?:boolean;job?:WikiJob;waitingUntil?:string}
export const emptyConfig:Curator={stamp:'initial',auto:false,folder:'',focus:'',cap:3,revision:'',notice:'',day:'',used:0,
 trigger:'manual',time:'21:00',newOnly:false}
export const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10)
export const usage=(cfg:Curator)=>cfg.day===today()?cfg.used:0
export function folderPath(raw:unknown){
 const value=clean(raw,360).replace(/\/+$/,'')
 return value?filePath(value):''
}
export const prefix=(folder:string)=>folder?fold(folder)+'/':''
// A generated export can be reimported as ordinary files, but must never be
// recursively fed to the model as though it were new evidence.
export const eligible=`f.account=$1 AND f.kind='md' AND starts_with(f.key,$2)
 AND coalesce(f.properties->>'idea_lab_wiki','')<>'generated'
 AND coalesce(f.wiki_ready,length(btrim(f.body,E' \\t\\n\\r'))>=4)`
export async function curator(c:PoolClient,account:number):Promise<Curator>{
 const {rows}=await c.query('SELECT curator FROM lab.kb_settings WHERE account=$1',[account])
 const saved=rows[0]?.curator
 const cfg:Curator={...emptyConfig,trigger:saved?.auto?'save':'manual',...saved}
 // A prior grant covered only the first excerpt. It cannot authorize
 // sending previously unseen parts of an existing note.
 if(!cfg.fullText)return {...cfg,auto:false,revision:'',job:undefined,nextAt:undefined,waitingUntil:undefined,
  notice:cfg.auto?'原授权仅限节选，已暂停自动整理。请确认全文范围后重新开启。':cfg.notice}
 return cfg
}
export async function writeCurator(c:PoolClient,account:number,config:Curator){
 await c.query(`INSERT INTO lab.kb_settings(account,curator) VALUES($1,$2)
  ON CONFLICT(account) DO UPDATE SET curator=EXCLUDED.curator`,[account,config])
}
// The cutoff freezes a command's source versions. Files arriving during a
// background pass are reserved for the next trigger.
export const pendingFilter=(newOnly:string,until:string)=>`w.digest IS NULL
 AND (NOT ${newOnly}::boolean OR NOT f.wiki_read)
 AND (${until}::timestamptz IS NULL OR f.updated<=${until}::timestamptz)`
type Scope=Pick<WikiJob,'folder'|'newOnly'>&{until?:string}
const pendingFrom=`FROM lab.kb_files f
  LEFT JOIN lab.kb_wiki_cards w ON w.account=f.account AND w.src=f.id AND w.version=f.version
  WHERE ${eligible} AND ${pendingFilter('$3','$4')}`
export async function hasWork(c:PoolClient,account:number,job:Scope){
 const r=await c.query(`SELECT 1 ${pendingFrom} LIMIT 1`,[account,prefix(job.folder),job.newOnly,job.until])
 return !!r.rowCount
}
export async function pendingCount(c:PoolClient,account:number,job:Scope):Promise<number>{
 const {rows:[{n}]}=await c.query(`SELECT count(*)::int AS n ${pendingFrom}`,[account,prefix(job.folder),job.newOnly,job.until??null])
 return n
}
export async function stats(c:PoolClient,account:number,folder:string,newOnly=false){
 const params=[account,prefix(folder)]
 const {rows:[r]}=await c.query(`SELECT count(*)::int AS total,count(w.digest)::int AS compiled,
  count(*) FILTER(WHERE w.src IS NOT NULL AND w.digest IS NULL)::int AS legacy,
  count(*) FILTER(WHERE w.digest IS NULL AND NOT f.wiki_read)::int AS unread,
  count(*) FILTER(WHERE w.digest IS NULL)::int AS pending FROM lab.kb_files f
  LEFT JOIN lab.kb_wiki_cards w ON w.account=f.account AND w.src=f.id AND w.version=f.version
  WHERE ${eligible}`,params)
 const {rows:upcoming}=await c.query(`SELECT f.id,f.path,f.kind,(f.discovery->>'parts')::int AS parts FROM lab.kb_files f
  LEFT JOIN lab.kb_wiki_cards w ON w.account=f.account AND w.src=f.id
  LEFT JOIN lab.kb_wiki_steps s ON s.account=f.account AND s.src=f.id AND s.version=f.version
  WHERE ${eligible} AND w.digest IS NULL AND (NOT $3::boolean OR NOT f.wiki_read)
  ORDER BY s.updated DESC NULLS LAST,f.updated DESC,f.id LIMIT 4`,[...params,newOnly])
 const {rows:progress}=await c.query(`SELECT f.id,f.path,f.kind,s.done,s.total FROM lab.kb_wiki_steps s
   JOIN lab.kb_files f ON f.account=s.account AND f.id=s.src AND s.version=f.version WHERE ${eligible}
   ORDER BY s.updated DESC LIMIT 10`,params)
 const {rows:[counts]}=await c.query(`SELECT (SELECT count(*)::int FROM lab.kb_wiki_edges WHERE account=$1) AS edges,
  (SELECT count(*)::int FROM lab.kb_wiki_cards WHERE account=$1) AS stored,
  (SELECT count(DISTINCT t->>'key')::int FROM lab.kb_wiki_cards w CROSS JOIN LATERAL jsonb_array_elements(w.topics) t WHERE account=$1) AS topics`,[account])
 const {rows:runs}=await c.query(`SELECT r.id,r.at,r.model,r.automatic,r.origin,r.notes,r.edges,r.skills,r.undone,
  (SELECT count(*)::int FROM lab.kb_wiki_cards w WHERE w.account=r.account AND w.run=r.id) AS remaining
  FROM lab.kb_wiki_runs r WHERE r.account=$1 ORDER BY r.at DESC LIMIT 24`,[account])
 return {...r,...counts,upcoming,progress,runs}
}
export async function noteWiki(c:PoolClient,account:number,id:string):Promise<NoteWiki|undefined>{
 if(!(await settings(c,account)).agent)return
 const {rows:[card]}=await c.query(`SELECT category,summary,tags,topics,evidence,at,digest FROM lab.kb_wiki_cards WHERE account=$1 AND src=$2`,[account,id])
 const {rows:links}=await c.query(`SELECT f.id,f.kind,f.path,e.id AS edge,e.label,e.reason,e.dst=$2 AS incoming,
   CASE WHEN e.src=$2 THEN e.dst_quote ELSE e.src_quote END AS quote,
   CASE WHEN e.src=$2 THEN e.src_quote ELSE e.dst_quote END AS "sourceQuote"
  FROM lab.kb_wiki_edges e JOIN lab.kb_files f ON f.account=e.account AND f.id=CASE WHEN e.src=$2 THEN e.dst ELSE e.src END
  WHERE e.account=$1 AND (e.src=$2 OR e.dst=$2) ORDER BY f.path LIMIT 50`,[account,id])
 return card||links.length?{card,links}:undefined
}
export async function topics(account:number,query:string,page:number):Promise<Topics>{
 return vault(account,false,async c=>{
  await plugin(c,account,'agent')
  const {rows}=await c.query(`SELECT t->>'key' AS key,min(t->>'name') AS name,count(*)::int AS n
   FROM lab.kb_wiki_cards w CROSS JOIN LATERAL jsonb_array_elements(w.topics) t
   WHERE account=$1 AND strpos(t->>'key',lower($2))>0 GROUP BY t->>'key'
   ORDER BY count(*) DESC,min(t->>'name') LIMIT 25 OFFSET $3`,[account,query,page*24])
  return {items:rows.slice(0,24),more:rows.length>24}
 })
}
export async function topic(account:number,key:string,page:number):Promise<TopicPage>{
 return vault(account,false,async c=>{
  await plugin(c,account,'agent')
  const {rows}=await c.query(`SELECT f.id,f.path,f.kind,w.category,t->>'point' AS point,coalesce(t->>'evidence',w.evidence) AS evidence
   FROM lab.kb_wiki_cards w JOIN lab.kb_files f ON f.account=w.account AND f.id=w.src
   CROSS JOIN LATERAL jsonb_array_elements(w.topics) t WHERE w.account=$1 AND t->>'key'=$2
   ORDER BY w.at DESC,f.path LIMIT 21 OFFSET $3`,[account,key,page*20])
  return {items:rows.slice(0,20),more:rows.length>20}
 })
}
export async function lint(account:number):Promise<WikiHealth>{
 return vault(account,false,async c=>{
  await plugin(c,account,'agent')
  const {rows:missing}=await c.query(`SELECT f.id,f.path,f.kind,substring(t.ref FROM 3) AS issue FROM lab.kb_files f
   CROSS JOIN LATERAL unnest(f.refs) t(ref) WHERE f.account=$1 AND f.kind='md' AND t.ref LIKE 'w:%'
    AND NOT EXISTS(SELECT 1 FROM lab.kb_links l WHERE l.account=f.account AND l.src=f.id AND l.ref=t.ref)
   ORDER BY f.updated DESC LIMIT 21`,[account])
  const {rows:orphans}=await c.query(`SELECT f.id,f.path,f.kind FROM lab.kb_files f
   WHERE f.account=$1 AND f.kind='md' AND NOT EXISTS(SELECT 1 FROM lab.kb_links l WHERE l.account=f.account
    AND (l.src=f.id OR l.dst=f.id) AND l.src<>l.dst) AND NOT EXISTS(SELECT 1 FROM lab.kb_wiki_edges e
    WHERE e.account=f.account AND (e.src=f.id OR e.dst=f.id)) ORDER BY f.updated DESC LIMIT 21`,[account])
  const {rows:review}=await c.query(`SELECT f.id,f.path,f.kind,o.path AS other,e.label,e.reason
   FROM lab.kb_wiki_edges e JOIN lab.kb_files f ON f.account=e.account AND f.id=e.src
   JOIN lab.kb_files o ON o.account=e.account AND o.id=e.dst
   WHERE e.account=$1 AND e.label IN ('可能重复','存在分歧') ORDER BY f.path LIMIT 21`,[account])
  return {missing:missing.slice(0,20),orphans:orphans.slice(0,20),review:review.slice(0,20),
   more:[missing,orphans,review].some(list=>list.length>20)}
 })
}
export async function removeEdge(account:number,id:string){
 return vault(account,true,async c=>{
  await plugin(c,account,'agent')
  const r=await c.query('DELETE FROM lab.kb_wiki_edges WHERE account=$1 AND id=$2 RETURNING src,dst',[account,id])
  ensure(r.rowCount,'这条 AI 关联已不存在。',404)
  await c.query('UPDATE lab.kb_files SET ignored=array_append(ignored,$3::uuid) WHERE account=$1 AND id=$2 AND NOT ($3::uuid=ANY(ignored))',
   [account,r.rows[0].src,r.rows[0].dst])
  return {ok:true}
 })
}
