import type {PoolClient} from 'pg'
import {ensure} from '../store.ts'
import {analyze,fold} from './format.ts'
import {discover} from './discovery.ts'
import {titleOf} from '../../src/knowledge/types.ts'

type IndexItem={id:string;path:string;aliases:string[]}
// A short wikilink must resolve to one file. Identical basenames in different
// folders are disambiguated by an exact path or by the source folder.
function resolver(files:IndexItem[]){
 const full=new Map<string,string>(),short=new Map<string,string|null>(),aliases=new Map<string,string|null>()
 const candidate=(map:Map<string,string|null>,key:string,id:string)=>{
  const k=fold(key)
  map.set(k,map.has(k)&&map.get(k)!==id?null:id)
 }
 for(const f of files){
  full.set(fold(f.path),f.id)
  candidate(short,f.path.split('/').at(-1)!,f.id)
  if(/\.md$/i.test(f.path))candidate(short,titleOf(f.path),f.id)
  for(const name of f.aliases)candidate(aliases,name,f.id)
 }
 const lookup=(s:string)=>full.get(s)||full.get(s+'.md')
 return (path:string,ref:string)=>{
  const wiki=ref.startsWith('w:')
  const key=fold(ref.slice(2)),root=key.replace(/^\/+/,'')
  const parts=fold(path).split('/').slice(0,-1)
  for(const p of key.split('/')){
   if(!p||p==='.')continue
   if(p==='..'){if(!parts.length)return;parts.pop()}else parts.push(p)
  }
  const relative=parts.join('/')
  return (wiki&&(key.includes('/')||!path.includes('/'))&&lookup(root))||lookup(relative)||lookup(root)||
   (wiki&&(short.get(root)||aliases.get(root)))||undefined
 }
}
export async function reindex(c:PoolClient,account:number,only?:string){
 const {rows}=await c.query<IndexItem>('SELECT id,path,aliases FROM lab.kb_files WHERE account=$1',[account])
 const resolve=resolver(rows)
 const ids=only?[only]:rows.map(f=>f.id)
 // A new or renamed file can change which short names are ambiguous. Resolve
 // these in bounded batches and leave all unchanged sources untouched.
 type Source={id:string;path:string;refs:string[];prior:Record<string,string>|null}
 for(let i=0;i<ids.length;i+=128){
  const {rows:sources}=await c.query<Source>(`SELECT f.id,f.path,f.refs,
    (SELECT jsonb_object_agg(l.ref,l.dst) FROM lab.kb_links l WHERE l.account=f.account AND l.src=f.id) AS prior
    FROM lab.kb_files f WHERE f.account=$1 AND f.id=ANY($2::uuid[])`,[account,ids.slice(i,i+128)])
  const remove:string[]=[],batch:{src:string;ref:string;dst:string}[]=[]
  for(const f of sources){
   const next:{src:string;ref:string;dst:string}[]=[]
   for(const ref of f.refs){
    const dst=resolve(f.path,ref)
    if(dst)next.push({src:f.id,ref,dst})
   }
   if(next.length===Object.keys(f.prior||{}).length&&next.every(r=>f.prior?.[r.ref]===r.dst))continue
   if(f.prior)remove.push(f.id)
   batch.push(...next)
  }
  if(remove.length)await c.query('DELETE FROM lab.kb_links WHERE account=$1 AND src=ANY($2::uuid[])',[account,remove])
  for(let n=0;n<batch.length;n+=1000){
   await c.query(`INSERT INTO lab.kb_links(account,src,ref,dst)
    SELECT $1,v.* FROM jsonb_to_recordset($2::jsonb) AS v(src uuid,ref text,dst uuid)`,[account,JSON.stringify(batch.slice(n,n+1000))])
  }
 }
}
export type Imported=ReturnType<typeof analyze>|{kind:'image';path:string;bytes:Buffer;mime:string}
export async function insertFile(c:PoolClient,account:number,f:Imported){
 const note='body' in f?f:undefined,img='bytes' in f?f:undefined
 const index=note?.kind==='md'?discover(note.path,note.body,note.properties):null
 const {rows}=await c.query(`INSERT INTO lab.kb_files(account,path,key,kind,body,bytes,mime,aliases,tags,properties,refs,wiki_ready,discovery)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id,version,path,kind`,
  [account,f.path,fold(f.path),f.kind,note?.body||'',img?.bytes,img?.mime,note?.aliases||[],note?.tags||[],note?.properties||{},note?.refs||[],
   !!index?.parts,index])
 return rows[0] as {id:string;path:string;version:number;kind:string}
}
export async function saveFile(c:PoolClient,account:number,note:ReturnType<typeof analyze>,id?:string,version?:number){
 if(!id){
  const inserted=await insertFile(c,account,note)
  await reindex(c,account)
  return inserted
 }
 const {rows:[old]}=await c.query('SELECT path,kind,version,aliases,refs,body=$3 AS unchanged FROM lab.kb_files WHERE account=$1 AND id=$2',[account,id,note.body])
 ensure(old,'文件不存在。',404)
 ensure(old.version===version,'此文件已在其他窗口更新。请先保留草稿，再重新打开或另存。',409)
 ensure(old.kind===note.kind,'不能改变文件类型。')
 if(note.kind==='md'&&old.path===note.path&&old.unchanged)return {id,version:old.version,path:old.path,kind:old.kind}
 const index=note.kind==='md'?discover(note.path,note.body,note.properties):null
 const {rows}=await c.query(`UPDATE lab.kb_files SET path=$3,key=$4,body=$5,aliases=$6,tags=$7,properties=$8,refs=$9,
   wiki_read=wiki_read OR EXISTS(SELECT 1 FROM lab.kb_wiki_cards WHERE account=$1 AND src=$2 AND digest IS NOT NULL),
   version=version+1,updated=clock_timestamp(),wiki_ready=$11,discovery=$12 WHERE account=$1 AND id=$2 AND version=$10 RETURNING id,version,path,kind`,
  [account,id,note.path,fold(note.path),note.body,note.aliases,note.tags,note.properties,note.refs,version,!!index?.parts,index])
 ensure(rows.length,'文件有更新，请重新打开。',409)
 if(note.kind==='md'){
  // The facts and supporting quotes are pinned to the exact text. A changed
  // source drops its card and links in both directions in this same transaction.
  await c.query('DELETE FROM lab.kb_wiki_cards WHERE account=$1 AND src=$2',[account,id])
  await c.query('DELETE FROM lab.kb_wiki_steps WHERE account=$1 AND src=$2',[account,id])
  await c.query(`UPDATE lab.kb_files SET ignored=CASE WHEN id=$2 THEN '{}'::uuid[] ELSE array_remove(ignored,$2) END
   WHERE account=$1 AND cardinality(ignored)>0 AND (id=$2 OR $2=ANY(ignored))`,[account,id])
  await c.query('DELETE FROM lab.kb_wiki_edges WHERE account=$1 AND dst=$2',[account,id])
 }
 if(old.path!==note.path||JSON.stringify(old.aliases)!==JSON.stringify(note.aliases))await reindex(c,account)
 else if(JSON.stringify(old.refs)!==JSON.stringify(note.refs))await reindex(c,account,id)
 return rows[0]
}
