import type {PoolClient} from 'pg'
import {hash,mask} from '../agentContext.ts'
import {sourceText,splitText,segmentLimit,coverage} from './wikiSource.ts'
import {tokens,unique} from './discovery.ts'
import {profiles,related,type Profile} from './affinity.ts'
import {ensure} from '../store.ts'
import {eligible,prefix,curator,pendingFilter} from './wikiStore.ts'
import {granted,inScope} from './wikiSchedule.ts'
import {settings} from './store.ts'
import type {Material,Compiled,Edge} from './wikiSkills.ts'
import type {WikiConfig,WikiJob} from '../../src/knowledge/wikiTypes.ts'
import type {Plugins} from '../../src/knowledge/types.ts'

type Candidate={id:string;path:string;version:number;body:string;run:string|null}
export type Piece={card:Compiled;links:Edge[]}
export type Plan={
 sources:Map<string,Material>;neighbors:Map<string,Material>;plugins:Plugins;folder:string
 signature:string;prior:Piece[];previous:string|null;characters:number;replacing:Map<string,string|null>
}

// Locate a relevant window anywhere in a comparison note, including the end.
// The full comparison note is never copied to the model as an implicit source.
function compareWindow(body:string,terms:string[]){
 const text=sourceText(body)
 if(text.length<=420)return text
 const lower=text.toLowerCase()
 const hits:{at:number;term:string}[]=[]
 for(const term of terms){
  const at=lower.indexOf(term)
  if(at>=0)hits.push({at,term})
  const last=lower.lastIndexOf(term)
  if(last>at)hits.push({at:last,term})
 }
 let best=0,score=0
 for(const hit of hits){
  const start=Math.max(0,Math.min(text.length-420,hit.at-150))
  const neighborhood=hits.filter(x=>x.at>=start&&x.at<start+420)
  const n=unique(neighborhood.map(x=>x.term)).reduce((sum,s)=>sum+Math.min(12,s.length),0)
  if(n>score){score=n;best=start}
 }
 return text.slice(best,best+420)
}
function material(row:Candidate,text:string,part:number,total:number,themes:string[]=[]):Material{
 return {id:row.id,path:mask(row.path).slice(0,190),version:row.version,text,origin:row.body,
  part,total,partial:total>1||part===0,themes:themes.slice(0,5)}
}
export async function plan(c:PoolClient,account:number,auth:WikiConfig,id?:string,version?:number,again=false,job?:WikiJob):Promise<Plan>{
 const plugins=await settings(c,account)
 ensure(plugins.agent,'知识 Agent 已关闭。',403)
 const folder=job?.folder??auth.folder,scope=prefix(folder)
 const signature=hash(JSON.stringify(['full-2.1',folder,auth.focus,auth.revision,plugins.bases,plugins.canvas]))
 const p:Plan={sources:new Map(),neighbors:new Map(),folder,plugins,signature,prior:[],previous:null,characters:0,replacing:new Map()}
 const {rows:pending}=await c.query<Candidate&{digest:unknown}>(`SELECT f.id,f.path,f.version,f.body,w.run,w.digest
  FROM lab.kb_files f
  LEFT JOIN lab.kb_wiki_cards w ON w.account=f.account AND w.src=f.id
  LEFT JOIN lab.kb_wiki_steps s ON s.account=f.account AND s.src=f.id AND s.version=f.version AND s.signature=$4
  WHERE ${eligible} AND (($3::uuid IS NULL AND ${pendingFilter('$5','$6')}) OR f.id=$3)
  ORDER BY s.updated DESC NULLS LAST,f.updated DESC,f.id LIMIT 4`,
  [account,scope,id??null,signature,job?.newOnly??(auth.auto&&auth.newOnly),job?.until??null])
 if(id){
  ensure(pending.length,'此笔记不在整理范围内，或没有至少 4 个字符的可引用正文。',404)
  ensure(pending[0].version===version,'笔记已更新，请重新打开。',409)
  ensure(!pending[0].digest||again,'此版本已精读，无需重复调用模型。',409)
 }
 if(!pending.length)return p
 for(const row of pending){
  const text=sourceText(row.body)
  if(p.sources.size&&p.characters+text.length>segmentLimit)break
  const spans=splitText(text)
  ensure(spans.length,'未找到可以精读的正文。',409)
  if(spans.length>1){
   const {rows:[resume]}=await c.query(`SELECT signature,version,pieces,done,total,updated::text AS rev
     FROM lab.kb_wiki_steps WHERE account=$1 AND src=$2`,[account,row.id])
   p.previous=resume?.rev??null
   if(resume?.signature===signature&&resume.version===row.version&&resume.total===spans.length&&resume.done<spans.length){
    p.prior=resume.pieces
   }
  }
  p.characters+=text.length
  const source=material(row,spans[p.prior.length],p.prior.length+1,spans.length)
  if(p.prior.length)source.preceding=spans.slice(0,p.prior.length).join('')
  p.sources.set('S'+(p.sources.size+1),source)
  p.replacing.set(row.id,row.run)
  if(spans.length>1)break
 }
 const sourceIDs=[...p.replacing.keys()]
 const all=await profiles(c,account,true,scope),match=related(all)
 const {rows:manual}=await c.query(`SELECT src,dst FROM lab.kb_links WHERE account=$1 AND (src=ANY($2::uuid[]) OR dst=ANY($2::uuid[]))`,[account,sourceIDs])
 const linked=new Set<string>(manual.flatMap(r=>[r.src,r.dst]))
 const sourceProfiles=all.filter(f=>p.replacing.has(f.id))
 const nearby=new Map<string,number>()
 for(const f of sourceProfiles)for(const m of match(f.id,40))nearby.set(m.id,(nearby.get(m.id)||0)+m.weight)
 const words=new Set([...p.sources.values()].flatMap(f=>tokens(f.text+' '+f.path)))
 const candidates:{entry:Profile;terms:string[];score:number}[]=[]
 for(const entry of all){
  if(p.replacing.has(entry.id)||sourceProfiles.some(s=>s.ignored.includes(entry.id)||entry.ignored.includes(s.id)))continue
  const terms=unique([...entry.titles,...entry.words,...tokens(entry.themes.join(' '))]).filter(w=>words.has(w)).slice(0,52)
  const relevance=terms.reduce((total,w)=>total+Math.min(7,w.length),0)/Math.sqrt(1+entry.words.length)
  candidates.push({entry,terms,score:(linked.has(entry.id)?10:0)+(nearby.get(entry.id)||0)*.35+relevance*3})
 }
 const chosen=candidates.sort((a,b)=>b.score-a.score).slice(0,12)
 if(chosen.length){
  const {rows}=await c.query<Candidate>(`SELECT id,path,body,version FROM lab.kb_files f WHERE ${eligible} AND id=ANY($3::uuid[])
   AND ($4::timestamptz IS NULL OR f.updated<=$4::timestamptz)`,[account,scope,chosen.map(m=>m.entry.id),job?.until??null])
  for(const {entry,terms} of chosen){
   const row=rows.find(f=>f.id===entry.id)
   if(row)p.neighbors.set('N'+(p.neighbors.size+1),material(row,compareWindow(row.body,terms),0,0,entry.themes))
  }
 }
 return p
}

export function modelInput(p:Plan,focus:string){
 const list=(items:Map<string,Material>)=>[...items].map(([id,f])=>({id,title:f.path,text:f.text,partial:f.partial,themes:f.themes,part:f.part,total:f.total,
  anchors:f.part?coverage(f.text).anchors:undefined}))
 const max=Math.max(16,Math.floor(2200/Math.max(1,p.prior.length)))
 const prior=p.prior.length?{overview:p.prior.at(-1)?.card.overview,
  sections:p.prior.map(({card},i)=>({part:i+1,summary:card.summary.slice(0,max)}))}:undefined
 return JSON.stringify({focus:mask(focus),sources:list(p.sources),neighbors:list(p.neighbors),prior})
}

export async function current(c:PoolClient,account:number,p:Plan,authorization:WikiConfig,background:boolean,job?:WikiJob){
 const prefs=await curator(c,account),plugins=await settings(c,account)
 if(prefs.stamp!==authorization.stamp||!plugins.agent||plugins.bases!==p.plugins.bases||plugins.canvas!==p.plugins.canvas)return false
 if(background&&(!granted(prefs)||prefs.revision!==authorization.revision||prefs.focus!==authorization.focus||
  !inScope(prefs.folder,p.folder)||prefs.job?.id!==job?.id||
  (job?prefs.job?.folder!==p.folder:!prefs.auto||prefs.trigger!=='save'||prefs.folder!==p.folder)))return false
 const all=[...p.sources.values(),...p.neighbors.values()]
 const {rows}=await c.query(`SELECT f.id,f.version,w.run,s.updated::text AS rev FROM lab.kb_files f
  LEFT JOIN lab.kb_wiki_cards w ON w.account=f.account AND w.src=f.id
  LEFT JOIN lab.kb_wiki_steps s ON s.account=f.account AND s.src=f.id
  WHERE ${eligible} AND f.id=ANY($3::uuid[])`,[account,prefix(p.folder),all.map(f=>f.id)])
 return all.every(f=>rows.some(r=>r.id===f.id&&r.version===f.version))&&[...p.sources.values()].every(f=>
  rows.some(r=>r.id===f.id&&r.run===p.replacing.get(f.id)&&(f.total===1||r.rev===p.previous)))
}
