import type {PoolClient} from 'pg'
import {ensure} from '../store.ts'
import {unique} from './discovery.ts'
import type {Compiled,Edge} from './wikiSkills.ts'
import type {Plan,Piece} from './wikiPlan.ts'
import type {RunResult} from '../../src/knowledge/atlasTypes.ts'
import type {Topic} from '../../src/knowledge/wikiTypes.ts'

function combine(pieces:Piece[]){
 const last=pieces.at(-1)!.card
 const tags=unique(pieces.flatMap(x=>x.card.tags)).slice(0,18)
 const topics:Topic[]=[]
 for(const {card} of pieces){
  for(const topic of card.topics)if(!topics.some(t=>t.key===topic.key))topics.push(topic)
 }
 // Retain every fact, including the final section, even if the model omitted
 // an overview. This fallback is a digest of all spans rather than the prefix.
 const summary=pieces.length===1?last.summary:last.overview||
  pieces.map(p=>p.card.summary.slice(0,Math.max(12,Math.floor(840/pieces.length)))).join(' · ')
 return {...last,summary,tags,topics,units:pieces.flatMap(x=>x.card.units)}
}

type Meta={automatic:boolean;model:string;skills:string[];origin:'manual'|'daily'|'command'|'save'}
export async function commit(c:PoolClient,account:number,p:Plan,compiled:{cards:Compiled[];links:Edge[]},meta:Meta):Promise<RunResult&{run?:string;model?:string;skills?:string[]}>{
 const first=p.sources.get('S1')!
 const segmented=first.total>1
 let {cards,links}=compiled
 if(segmented){
  const pieces:Piece[]=[...p.prior,{card:cards[0],links}]
  if(first.part<first.total){
   await c.query(`INSERT INTO lab.kb_wiki_steps(account,src,version,signature,done,total,pieces)
    VALUES($1,$2,$3,$4,$5,$6,$7::jsonb) ON CONFLICT(account,src) DO UPDATE SET
    version=EXCLUDED.version,signature=EXCLUDED.signature,done=EXCLUDED.done,total=EXCLUDED.total,
    pieces=EXCLUDED.pieces,updated=clock_timestamp()`,
    [account,first.id,first.version,p.signature,first.part,first.total,JSON.stringify(pieces)])
   return {notes:0,edges:0,progress:{id:first.id,path:first.path,kind:'md',version:first.version,done:first.part,total:first.total}}
  }
  ensure(pieces.length===first.total,'阅读进度已更新，请重新打开。',409)
  cards=[combine(pieces)]
  links=pieces.flatMap(x=>x.links)
 }
 const {rows:[record]}=await c.query(`INSERT INTO lab.kb_wiki_runs(account,automatic,model,skills,notes,origin)
  VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[account,meta.automatic,meta.model,meta.skills,cards.length,meta.origin])
 const ids=cards.map(card=>card.src)
 // Retain this bit across edits and undo. A previously read file is not new.
 await c.query('UPDATE lab.kb_files SET wiki_read=true WHERE account=$1 AND id=ANY($2::uuid[]) AND NOT wiki_read',[account,ids])
 // v1 or a requested re-read remains visible up to this atomic swap.
 await c.query('DELETE FROM lab.kb_wiki_steps WHERE account=$1 AND src=ANY($2::uuid[])',[account,ids])
 await c.query('DELETE FROM lab.kb_wiki_cards WHERE account=$1 AND src=ANY($2::uuid[])',[account,ids])
 for(const card of cards){
  const src=[...p.sources.values()].find(m=>m.id===card.src)!
  const sections=segmented?[...p.prior.map(item=>item.card),compiled.cards[0]].map((item,i)=>({
   part:i+1,summary:item.summary,count:item.units.length
  })):undefined
  const digest={format:2,units:card.units,parts:src.total,characters:segmented?p.characters:src.text.length,sections}
  await c.query(`INSERT INTO lab.kb_wiki_cards(account,src,version,run,category,summary,tags,topics,evidence,digest)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10::jsonb)`,
   [account,card.src,card.version,record.id,card.category,card.summary,card.tags,JSON.stringify(card.topics),card.evidence,JSON.stringify(digest)])
 }
 // A comparison note might have changed since a much earlier span. Preserve
 // only edges with exactly the same target version and no user dismissal.
 const written=await c.query(`INSERT INTO lab.kb_wiki_edges(account,src,dst,label,reason,src_quote,dst_quote)
  SELECT $1,e.src,e.dst,e.label,e.reason,e."srcQuote",e."dstQuote"
   FROM jsonb_to_recordset($2::jsonb) AS e(src uuid,dst uuid,"dstVersion" int,label text,reason text,"srcQuote" text,"dstQuote" text)
   JOIN lab.kb_files a ON a.account=$1 AND a.id=e.src
   JOIN lab.kb_files b ON b.account=$1 AND b.id=e.dst AND b.version=e."dstVersion"
   WHERE NOT (b.id=ANY(a.ignored)) AND NOT (a.id=ANY(b.ignored)) AND e.src=ANY($3::uuid[])
   ON CONFLICT DO NOTHING`,[account,JSON.stringify(links),ids])
 const edges=written.rowCount||0
 await c.query('UPDATE lab.kb_wiki_runs SET edges=$3 WHERE account=$1 AND id=$2',[account,record.id,edges])
 return {run:record.id,notes:cards.length,units:cards.reduce((n,f)=>n+f.units.length,0),edges,model:meta.model,skills:meta.skills}
}
