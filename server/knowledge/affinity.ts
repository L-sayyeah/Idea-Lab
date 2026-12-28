import type {PoolClient} from 'pg'
import {titleOf} from '../../src/knowledge/types.ts'
import type {AutoRef} from '../../src/knowledge/atlasTypes.ts'
import {stopword,unique} from './discovery.ts'

export type Profile={
 id:string;path:string;tags:string[];themes:string[];titles:string[];words:string[];ignored:string[]
 summary:string;cards:number;read:boolean;version:number;sample:string
}
export type Match=AutoRef&{weight:number}
const norm=(s:string)=>s.normalize('NFC').toLowerCase().trim()
const key=(a:string,b:string)=>[a,b].sort().join('/')
export const pairKey=key
const useful=(s:string)=>s.length>=2&&!stopword(s)&&!/^(?:md|pdf|未分类|摘录|总结|标签|技术|知识|应用|学习|笔记|资料|日记|未命名|想法|实验|第.章|第.节|[0-9]+)$/i.test(s)
const independent=(list:string[])=>unique(list).sort((a,b)=>b.length-a.length).filter((s,i,all)=>!all.slice(0,i).some(t=>t.includes(s)))

export async function profiles(c:PoolClient,account:number,agent:boolean,scope=''){
 const {rows}=await c.query<Profile>(`SELECT f.id,f.path,f.version,f.ignored,
   f.tags[1:20] AS tags,coalesce(f.discovery->'titles','[]') AS titles,coalesce(f.discovery->'words','[]') AS words,
   coalesce(w.summary,f.discovery->'picks'->0->>'point','') AS summary,
   coalesce(f.discovery->'picks'->0->>'section','') AS sample,w.digest IS NOT NULL AS read,
   coalesce(jsonb_array_length(w.digest->'units'),jsonb_array_length(f.discovery->'picks'),0) AS cards,
   ARRAY(SELECT t->>'name' FROM jsonb_array_elements(w.topics) t LIMIT 16) AS themes
   FROM lab.kb_files f LEFT JOIN lab.kb_wiki_cards w ON $2 AND w.account=f.account AND w.src=f.id AND w.version=f.version
   WHERE f.account=$1 AND f.kind='md' AND starts_with(f.key,$3) AND coalesce(f.properties->>'idea_lab_wiki','')<>'generated'
   ORDER BY f.updated DESC,f.id`,[account,agent,scope])
 return rows
}

export function related(profiles:Profile[]){
 const index=new Map<string,number[]>()
 const features=profiles.map((p,i)=>{
  const words=new Set(p.words.map(norm).filter(useful)),titles=new Set(p.titles.map(norm).filter(useful))
  const tags=unique(p.tags.map(norm).filter(Boolean)),topics=unique(p.themes.map(norm).filter(useful))
  const keys=[...words,...tags.map(t=>'#'+t),...topics.map(t=>'@'+t)]
  for(const k of keys){
   const postings=index.get(k)
   if(!postings)index.set(k,[i])
   else postings.push(i)
  }
  return {words,titles,tags,topics,keys,title:norm(titleOf(p.path))}
 })
 const ids=new Map(profiles.map((p,i)=>[p.id,i]))
 return (id:string,limit=6):Match[]=>{
  const i=ids.get(id)
  if(i===undefined)return []
  const a=features[i],file=profiles[i],candidates=new Set<number>()
  for(const k of a.keys){
   const post=index.get(k)!
   if(post.length>Math.max(24,profiles.length*.42)&&!k.startsWith('#')&&!k.startsWith('@'))continue
   for(const j of post.slice(0,120))if(j!==i)candidates.add(j)
  }
  const matches:Match[]=[]
  for(const j of candidates){
   const peer=profiles[j],b=features[j]
   if(peer.ignored.includes(id)||file.ignored.includes(peer.id))continue
   const tags=a.tags.filter(t=>b.tags.includes(t)),topics=a.topics.filter(t=>b.topics.includes(t))
   const raw=[...a.words].filter(t=>b.words.has(t))
   const common=independent(raw).sort((x,y)=>(index.get(x)?.length||0)-(index.get(y)?.length||0))
   const exact=useful(a.title)&&a.title.length>=3&&b.words.has(a.title)?a.title:
    useful(b.title)&&b.title.length>=3&&a.words.has(b.title)?b.title:''
   const distinctive=common.some(w=>w.length>=4||/^[a-z]{3,}$/.test(w))
   const sharedTitle=common.some(w=>a.titles.has(w)&&b.titles.has(w))
   const strongPair=common.length>=2&&common.some(w=>w.length>=3||a.titles.has(w)||b.titles.has(w))
   const matched=topics.length?topics:tags.length?tags:exact?[exact]:common
   if(!matched.length||(!topics.length&&!tags.length&&!exact&&common.length<3&&!strongPair&&!distinctive&&!sharedTitle))continue
   const label=topics.length?'共同主题':tags.length?'共同标签':exact?'提到标题':'正文相近'
   const words=matched.slice(0,4)
   // These are transparent hints, never a model-authored causal assertion.
   const content=common.slice(0,7).reduce((n,w)=>n+Math.log(1+profiles.length/(index.get(w)?.length||1))+
    ((a.titles.has(w)||b.titles.has(w))?1:0),0)
   const weight=topics.length*14+tags.length*10+(exact?8:0)+content
   const reason=(topics.length?'两篇知识卡都归入':tags.length?'两篇笔记都有标签':exact?'一篇笔记提到了另一篇的标题':'两篇笔记共同出现')+
    '「'+words.join('」、「')+'」。'
   matches.push({id:peer.id,path:peer.path,kind:'md',label,reason,words,weight})
  }
  return matches.sort((a,b)=>b.weight-a.weight||a.path.localeCompare(b.path)).slice(0,limit)
 }
}

export async function suggestions(c:PoolClient,account:number,id:string,agent:boolean){
 const {rows}=await c.query(`SELECT CASE WHEN src=$2 THEN dst ELSE src END AS id FROM lab.kb_links
  WHERE account=$1 AND (src=$2 OR dst=$2)
  UNION SELECT CASE WHEN src=$2 THEN dst ELSE src END FROM lab.kb_wiki_edges
  WHERE account=$1 AND (src=$2 OR dst=$2) AND $3`,[account,id,agent])
 const existing=new Set(rows.map(r=>r.id))
 return related(await profiles(c,account,agent))(id,32).filter(x=>!existing.has(x.id)).slice(0,6)
}
