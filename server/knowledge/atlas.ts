import type {PoolClient} from 'pg'
import {clean,ensure} from '../store.ts'
import {fields,pageNumber,plugin,settings,uuid,vault} from './store.ts'
import {profiles,related,pairKey} from './affinity.ts'
import {unique} from './discovery.ts'
import {titleOf} from '../../src/knowledge/types.ts'
import type {Atlas,AtlasCard,AtlasEdge,AtlasNode,CardPage,Unit} from '../../src/knowledge/atlasTypes.ts'

// Never return note bodies with a graph. Card text is paginated separately.
const cardRows=`WITH notebooks AS (
 SELECT f.id,f.path,f.updated,f.tags,coalesce(w.category,'') AS category,
  CASE WHEN w.digest IS NOT NULL THEN 'ai' WHEN w.src IS NOT NULL THEN 'legacy' ELSE 'local' END AS origin,
  coalesce(w.digest->'units',f.discovery->'picks','[]') AS units,
  coalesce((f.discovery->>'parts')::int,0) AS parts,coalesce(w.tags,'{}') AS labels
 FROM lab.kb_files f LEFT JOIN lab.kb_wiki_cards w ON $2 AND w.account=f.account AND w.src=f.id AND w.version=f.version
 WHERE f.account=$1 AND f.kind='md' AND coalesce(f.properties->>'idea_lab_wiki','')<>'generated')`
export async function overview(c:PoolClient,account:number,agent:boolean){
 const {rows:[r]}=await c.query(cardRows+`
  SELECT COALESCE(sum(jsonb_array_length(units)),0)::int AS "cardCount",
   count(*) FILTER(WHERE origin<>'ai' AND parts>0)::int AS "needReading" FROM notebooks`,[account,agent])
 return r
}
export async function cards(account:number,data:any):Promise<CardPage>{
 fields(data,'page query origin id')
 const page=pageNumber(data.page),q=clean(data.query,130),kind=clean(data.origin,12),id=data.id?uuid(data.id):null
 ensure(['','ai','local','legacy'].includes(kind),'卡片筛选条件无效。')
 return vault(account,false,async c=>{
  const agent=(await settings(c,account)).agent
  const {rows}=await c.query(cardRows+`,
   expanded AS (
    SELECT n.id,n.path,n.updated,n.origin,n.parts,n.category,n.tags||n.labels AS tags,x.unit,x.ord
    FROM notebooks n CROSS JOIN LATERAL jsonb_array_elements(n.units) WITH ORDINALITY x(unit,ord)
    WHERE ($3::uuid IS NULL OR n.id=$3)
    AND ($4='' OR strpos(lower(concat_ws(' ',n.path,n.category,array_to_string(n.tags||n.labels,' '),x.unit->>'title',x.unit->>'point',x.unit->>'evidence')),lower($4))>0)
   ), counts AS (
    SELECT count(*) FILTER(WHERE origin='ai')::int AS ai,
     count(*) FILTER(WHERE origin='local')::int AS local,
     count(*) FILTER(WHERE origin='legacy')::int AS legacy,
     count(*) FILTER(WHERE $5='' OR origin=$5)::int AS total FROM expanded
   ) SELECT t.*,p.* FROM counts t LEFT JOIN LATERAL (
     SELECT * FROM expanded WHERE $5='' OR origin=$5 ORDER BY updated DESC,id,ord LIMIT 24 OFFSET $6
    ) p ON true ORDER BY p.updated DESC,p.id,p.ord`,[account,agent,id,q,kind,page*24])
  const {total,ai,local,legacy}=rows[0]
  const items=rows.filter(r=>r.id).map((r):AtlasCard=>({...r.unit,file:{id:r.id,path:r.path,kind:'md'},
   key:r.id+'-'+r.ord,origin:r.origin,category:r.category,tags:unique<string>(r.tags).slice(0,6),parts:r.parts}))
  return {items,total,ai,local,legacy,more:total>(page+1)*24}
 })
}

export async function atlas(account:number,data:any):Promise<Atlas>{
 fields(data,'query page id')
 const q=clean(data.query,130).toLowerCase(),page=pageNumber(data.page),focus=data.id?uuid(data.id):null
 return vault(account,false,async c=>{
  await plugin(c,account,'graph')
  const agent=(await settings(c,account)).agent
  const all=await profiles(c,account,agent)
  const match=related(all)
  const raw=await c.query<AtlasEdge>(`SELECT DISTINCT l.src AS a,l.dst AS b,'manual' AS kind,'双链' AS label,'原稿中的内部链接' AS reason
   FROM lab.kb_links l WHERE account=$1 AND src<>dst
   UNION ALL SELECT src,dst,'ai',label,reason FROM lab.kb_wiki_edges WHERE account=$1 AND $2`,[account,agent])
  const hit=new Set<string>()
  if(focus){
   ensure(all.some(p=>p.id===focus),'未找到笔记。',404)
   hit.add(focus)
   for(const link of raw.rows){
    if(link.a===focus)hit.add(link.b)
    if(link.b===focus)hit.add(link.a)
   }
   for(const item of match(focus,30))hit.add(item.id)
  }
  const pool=all.filter(p=>(!focus||hit.has(p.id))&&(!q||[p.path,p.summary,...p.tags,...p.themes,...p.words].join(' ').toLowerCase().includes(q)))
  if(focus)pool.sort((a,b)=>Number(b.id===focus)-Number(a.id===focus))
  const size=220,files=pool.slice(page*size,(page+1)*size)
  const picked=new Set(files.map(f=>f.id))
  const edges:AtlasEdge[]=[],occupied=new Set<string>(),count=new Map<string,number>()
  function add(e:AtlasEdge){
   if(!picked.has(e.a)||!picked.has(e.b))return
   edges.push(e)
   occupied.add(pairKey(e.a,e.b))
   for(const id of [e.a,e.b])count.set(id,(count.get(id)||0)+1)
  }
  for(const e of raw.rows)add(e)
  for(const f of files){
   for(const m of match(f.id,6)){
    if(!picked.has(m.id)||occupied.has(pairKey(f.id,m.id)))continue
    if((count.get(f.id)||0)>=5||(count.get(m.id)||0)>=7)continue
    add({a:f.id,b:m.id,kind:'local',label:m.label,reason:m.reason})
   }
  }
  const nodes:AtlasNode[]=files.map(f=>({id:f.id,type:'note',name:titleOf(f.path),path:f.path,read:f.read,
   summary:f.summary,tags:unique([...f.themes,...f.tags]).slice(0,7),cards:f.cards}))
  const concepts=new Map<string,{name:string;from:Map<string,string>}>()
  for(const f of files){
   const put=(text:string,label:string)=>{
    const word=text.trim(),id='t:'+word.toLowerCase()
    if(!word||word.length>64||word===titleOf(f.path))return
    if(!concepts.has(id))concepts.set(id,{name:word,from:new Map()})
    const concept=concepts.get(id)!
    if(!concept.from.has(f.id))concept.from.set(f.id,label)
   }
   for(const t of f.themes.slice(0,4))put(t,'AI 主题')
   for(const t of f.tags.slice(0,5))put(t,'原文标签')
   if(!f.themes.length&&!f.tags.length){
    if(f.sample)put(f.sample,'原文小节')
    for(const t of f.words.filter(t=>!f.titles.includes(t)&&t.length>=3).slice(0,files.length<=5?3:1))put(t,'原文关键词')
   }
  }
  const order=[...concepts].sort(([,a],[,b])=>b.from.size-a.from.size)
  for(const [id,t] of order.slice(0,Math.max(8,Math.min(48,files.length*2)))){
   if(files.length>18&&t.from.size<2)continue
   nodes.push({id,name:t.name,type:'topic',path:'',read:false,tags:unique([...t.from.values()]),cards:0,
    summary:t.from.size+' 篇笔记包含这个主题、标签或关键词。'})
   for(const [src,label] of t.from)edges.push({a:src,b:id,kind:'topic',label,reason:label+' · '+t.name})
  }
  // Show a note's own ideas as leaves when zoomed in. Sampling across the
  // whole document keeps the last section reachable even in very long notes.
  const subject=focus?files.find(f=>f.id===focus):all.length===1?files[0]:undefined
  if(subject?.cards){
   const {rows:[info]}=await c.query(cardRows+` SELECT origin,units,category,parts,tags||labels AS tags
    FROM notebooks WHERE id=$3`,[account,agent,subject.id])
   const units:Unit[]=info?.units||[],size=Math.min(8,units.length)
   for(let i=0;i<size;i++){
    const ord=Math.round(i*(units.length-1)/Math.max(1,size-1)),unit=units[ord]
    const id='c:'+subject.id+':'+ord
    const card:AtlasCard={...unit,file:{id:subject.id,path:subject.path,kind:'md'},key:subject.id+'-'+(ord+1),
     origin:info.origin,category:info.category,tags:unique<string>(info.tags).slice(0,6),parts:info.parts}
    const name=unit.title===titleOf(subject.path)||units.some((u,k)=>k!==ord&&unit.title===u.title)
     ?(ord+1)+' · '+(unit.section||unit.point.slice(0,30)):unit.title
    nodes.push({id,type:'card',name,path:subject.path,read:subject.read,summary:unit.point,
     tags:['原文第 '+unit.line+' 行',...unit.section?[unit.section]:[]],cards:0,card})
    edges.push({a:subject.id,b:id,kind:'card',label:subject.read?'精读要点':'原文摘录',reason:'原文第 '+unit.line+' 行'})
   }
  }
  return {nodes,edges,total:pool.length,shown:files.length,more:pool.length>(page+1)*size}
 })
}

export async function dismiss(account:number,data:any){
 fields(data,'id other')
 const id=uuid(data.id),other=uuid(data.other)
 return vault(account,true,async c=>{
  await plugin(c,account,'graph')
  const {rows}=await c.query("SELECT id FROM lab.kb_files WHERE account=$1 AND id=ANY($2::uuid[]) AND kind='md'",[account,[id,other]])
  ensure(rows.length===2,'这条关系已经不可用。',404)
  await c.query(`UPDATE lab.kb_files SET ignored=array_append(ignored,$3::uuid)
   WHERE account=$1 AND id=$2 AND NOT ($3::uuid=ANY(ignored))`,[account,id,other])
  return {ok:true}
 })
}
