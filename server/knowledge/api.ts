import type {IncomingMessage,ServerResponse} from 'node:http'
import type {PoolClient} from 'pg'
import {readJson} from '../inputs.ts'
import {clean,ensure,Problem} from '../store.ts'
import {defaultPlugins,type Plugins} from '../../src/knowledge/types.ts'
import {fields,pageNumber,plugin,settings,summary,uuid,vault,version} from './store.ts'
import {analyze,batchLimit,frontOf,viewNames} from './format.ts'
import {reindex,saveFile} from './indexing.ts'
import {curator,noteWiki,pendingCount} from './wikiStore.ts'
import {ensureDiscovery} from './discovery.ts'
import {overview,cards,atlas,dismiss} from './atlas.ts'
import {suggestions} from './affinity.ts'
import {disableAgent,unwatch,wikiAction,noteChanged} from './wikiAgent.ts'
import {queued} from './wikiQueue.ts'

export async function payload(req:IncomingMessage,action:string){
 const form=action==='import'||action==='upload'
 const type=req.headers['content-type']||''
 ensure(form?type.startsWith('multipart/form-data;'):type.split(';')[0].trim()==='application/json','请求格式有误。',415)
 const limit=form?batchLimit+1024*1024:action==='save'?3200*1024:24000
 let size=0
 const chunks:Buffer[]=[]
 for await(const chunk of req){
  size+=chunk.length
  ensure(size<=limit,'请求过大，请分批上传。',413)
  chunks.push(chunk)
 }
 const buffer=Buffer.concat(chunks)
 if(form)return new Response(buffer,{headers:{'Content-Type':type}}).formData()
  .catch(()=>{throw new Problem('无法读取上传文件。')})
 return readJson(buffer)
}
async function list(c:PoolClient,account:number,data:any){
 fields(data,'query kind page')
 const query=clean(data.query,160),kind=clean(data.kind,10),page=pageNumber(data.page)
 ensure(['','md','base','canvas','image'].includes(kind),'文件类型无效。')
 const {rows}=await c.query(`SELECT ${summary},count(*) OVER()::int AS total
   FROM lab.kb_files WHERE account=$1 AND ($2='' OR kind=$2)
    AND ($3='' OR strpos(lower(path),lower($3))>0 OR strpos(lower(array_to_string(aliases,' ')),lower($3))>0
      OR strpos(lower(body),lower($3))>0)
   ORDER BY updated DESC,id LIMIT 31 OFFSET $4`,[account,kind,query,page*30])
 const items=rows.slice(0,30).map(({id,path,kind,updated})=>({id,path,kind,updated}))
 const profile=await curator(c,account)
 const plugins=await settings(c,account)
 const totals=await overview(c,account,plugins.agent)
 if(plugins.agent&&(profile.auto||profile.job))totals.needReading=await pendingCount(c,account,profile.job??profile)
 return {items,total:rows[0]?.total??0,more:rows.length>30,settings:plugins,
  autoFolder:profile.job?.folder??(profile.auto?profile.folder:null),
  scheduled:profile.auto&&profile.trigger==='daily'?profile.time:undefined,nextAt:profile.waitingUntil||profile.nextAt,
  organizing:!profile.waitingUntil&&(!!profile.job||queued(account)),
  notice:plugins.agent?profile.notice:'',...totals}
}
async function detail(c:PoolClient,account:number,id:string){
 const {rows:[file]}=await c.query(`SELECT ${summary},body,version,tags,
   (kind='md' AND wiki_ready IS NOT FALSE AND coalesce(properties->>'idea_lab_wiki','')<>'generated') AS "canOrganize",
   (discovery->>'parts')::int AS parts,
   coalesce(octet_length(bytes),octet_length(body)) AS size FROM lab.kb_files WHERE account=$1 AND id=$2`,[account,id])
 ensure(file,'文件不存在。',404)
 const {rows:outgoing}=await c.query(`SELECT l.ref,f.id,f.path,f.kind,
   CASE WHEN $3 AND f.kind='md' THEN left(f.body,1400) END AS preview FROM lab.kb_links l
  JOIN lab.kb_files f ON f.account=l.account AND f.id=l.dst WHERE l.account=$1 AND l.src=$2 ORDER BY f.key`,[account,id,file.kind==='canvas'])
 for(const ref of outgoing){
  if(!ref.preview){delete ref.preview;continue}
  const front=frontOf(ref.preview)
  const body=!front&&ref.preview.startsWith('---')?'':ref.preview.slice(front.length)
  const preview=body.replace(/^\s*# [^\r\n]*(?:\r?\n|$)/,'').replace(/^#{1,6} +/gm,'')
   .replace(/^(?:```|~~~)[\s\S]*$/m,'').replace(/!?\[([^\n\]]{0,160})\]\([^\n)]*\)/g,'$1')
   .replace(/!?\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/g,(_raw:string,name:string,alias:string)=>alias||name)
   .replace(/(\*\*|__|`)/g,'').replace(/[\r\n\t ]+/g,' ').trim()
  ref.preview=preview.length>90?preview.slice(0,90)+'…':preview
 }
 const {rows:incoming}=await c.query(`SELECT DISTINCT f.id,f.path,f.kind FROM lab.kb_links l
  JOIN lab.kb_files f ON f.account=l.account AND f.id=l.src WHERE l.account=$1 AND l.dst=$2 AND l.src<>$2
  ORDER BY f.path LIMIT 51`,[account,id])
 const plugins=await settings(c,account)
 const progress=file.kind==='md'&&plugins.agent?(await c.query('SELECT done,total FROM lab.kb_wiki_steps WHERE account=$1 AND src=$2 AND version=$3',[account,id,file.version])).rows[0]:undefined
 return {...file,progress,front:file.kind==='md'?frontOf(file.body):'',views:file.kind==='base'?viewNames(file.body):undefined,
  suggestions:file.kind==='md'&&plugins.graph?await suggestions(c,account,id,plugins.agent):[],
  incoming:incoming.slice(0,50),outgoing,more:incoming.length>50,
  wiki:file.kind==='md'?await noteWiki(c,account,id):undefined}
}
async function graph(c:PoolClient,account:number,id:string,page:number){
 await plugin(c,account,'graph')
 const {rows:[center]}=await c.query('SELECT id,path,kind FROM lab.kb_files WHERE account=$1 AND id=$2',[account,id])
 ensure(center,'文件不存在。',404)
 const agent=(await settings(c,account)).agent
 const local=center.kind==='md'?await suggestions(c,account,id,agent):[]
 const {rows}=await c.query(`WITH adjacent AS (
   SELECT dst AS id,false AS incoming,NULL::text AS semantic,NULL::text AS automatic FROM lab.kb_links WHERE account=$1 AND src=$2
   UNION ALL SELECT src AS id,true AS incoming,NULL,NULL FROM lab.kb_links WHERE account=$1 AND dst=$2
   UNION ALL SELECT dst AS id,false AS incoming,label,NULL FROM lab.kb_wiki_edges WHERE account=$1 AND src=$2 AND $4
   UNION ALL SELECT src AS id,true AS incoming,label,NULL FROM lab.kb_wiki_edges WHERE account=$1 AND dst=$2 AND $4
   UNION ALL SELECT m.id,NULL,NULL,m.label FROM jsonb_to_recordset($5::jsonb) AS m(id uuid,label text)
  ) SELECT f.id,f.path,f.kind,bool_or(a.incoming) AS incoming,bool_or(NOT a.incoming) AS outgoing,max(a.semantic) AS semantic,max(a.automatic) AS automatic
   FROM adjacent a JOIN lab.kb_files f ON f.account=$1 AND f.id=a.id
   WHERE a.id<>$2 GROUP BY f.id,f.path,f.kind ORDER BY f.path LIMIT 13 OFFSET $3`,[account,id,page*12,agent,JSON.stringify(local)])
 return {center,items:rows.slice(0,12),more:rows.length>12}
}
async function deleteFile(c:PoolClient,account:number,id:string,rev:number){
 const {rows:[file]}=await c.query('SELECT version FROM lab.kb_files WHERE account=$1 AND id=$2',[account,id])
 ensure(file,'文件不存在。',404)
 ensure(file.version===rev,'文件已更新，请重新打开。',409)
 await c.query('DELETE FROM lab.kb_files WHERE account=$1 AND id=$2',[account,id])
 await c.query('UPDATE lab.kb_files SET ignored=array_remove(ignored,$2) WHERE account=$1 AND $2=ANY(ignored)',[account,id])
 await reindex(c,account)
 return {ok:true}
}
async function configure(c:PoolClient,account:number,data:any){
 fields(data,'plugin enabled')
 ensure(typeof data.plugin==='string'&&Object.hasOwn(defaultPlugins,data.plugin)&&typeof data.enabled==='boolean','插件设置无效。')
 const next:Plugins={...await settings(c,account),[data.plugin]:data.enabled}
 if(data.plugin==='agent'&&!data.enabled)await disableAgent(c,account)
 await c.query(`INSERT INTO lab.kb_settings(account,plugins) VALUES($1,$2)
  ON CONFLICT(account) DO UPDATE SET plugins=EXCLUDED.plugins`,[account,next])
 return next
}
export async function media(account:number,id:string,res:ServerResponse){
 const image=await vault(account,false,async c=>{
  const {rows:[item]}=await c.query("SELECT bytes,mime FROM lab.kb_files WHERE account=$1 AND id=$2 AND kind='image'",[account,uuid(id)])
  ensure(item,'图片不存在。',404)
  return item
 })
 res.writeHead(200,{'Content-Type':image.mime,'Content-Length':image.bytes.length,'Content-Security-Policy':"default-src 'none'; sandbox"})
 res.end(image.bytes)
}

export async function knowledge(account:number,action:string,data:any,res:ServerResponse,live:()=>boolean){
 if(['list','open','graph','cards','atlas','wiki-status','wiki-run','wiki-config','wiki-command'].includes(action))await ensureDiscovery(account)
 if(action==='wiki-note'){
  fields(data,'id version')
  const id=uuid(data.id),ver=version(data.version)
  return vault(account,false,async c=>{
   await plugin(c,account,'agent')
   const {rows:[f]}=await c.query("SELECT version FROM lab.kb_files WHERE account=$1 AND id=$2 AND kind='md'",[account,id])
   ensure(f,'文件不存在。',404)
   ensure(f.version===ver,'笔记已变更。',409)
   const progress=(await c.query('SELECT done,total FROM lab.kb_wiki_steps WHERE account=$1 AND src=$2 AND version=$3',[account,id,ver])).rows[0]
   return {wiki:await noteWiki(c,account,id),progress,
    suggestions:(await settings(c,account)).graph?await suggestions(c,account,id,true):[]}
  })
 }
 if(action.startsWith('wiki-'))return wikiAction(account,action,data,live)
 const result=await dispatch(account,action,data,res,live)
 if(action==='journal'||action==='import'&&result?.written||action==='save'&&result?.kind==='md')noteChanged(account)
 if(action==='settings'&&data.plugin==='agent'&&!data.enabled)unwatch(account)
 return result
}
async function dispatch(account:number,action:string,data:any,res:ServerResponse,live:()=>boolean):Promise<any>{
 switch(action){
  case 'cards':return cards(account,data)
  case 'atlas':return atlas(account,data)
  case 'dismiss':return dismiss(account,data)
  case 'list':return vault(account,false,c=>list(c,account,data))
  case 'journal':return (await import('./fromJournal.ts')).fromJournal(account,data,live)
  case 'open':
   fields(data,'id')
   return vault(account,false,c=>detail(c,account,uuid(data.id)))
  case 'save':{
   fields(data,'id version path body')
   const file=analyze(data.path,data.body)
   const edit=data.id!==undefined
   return vault(account,true,async c=>{
    if(!edit&&file.kind!=='md')await plugin(c,account,file.kind==='base'?'bases':'canvas')
    const saved=await saveFile(c,account,file,edit?uuid(data.id):undefined,edit?version(data.version):undefined)
    ensure(live(),'登录状态已更新。',401)
    return detail(c,account,saved.id)
   })
  }
  case 'delete':
   fields(data,'id version')
   return vault(account,true,c=>deleteFile(c,account,uuid(data.id),version(data.version)))
  case 'settings':return vault(account,true,c=>configure(c,account,data))
  case 'graph':
   fields(data,'id page')
   return vault(account,false,c=>graph(c,account,uuid(data.id),pageNumber(data.page)))
  case 'table':{
   fields(data,'id view page')
   const {table}=await import('./bases.ts')
   return vault(account,false,c=>table(c,account,data.id,data.view,data.page))
  }
  case 'retrieve':
   fields(data,'question')
   return (await import('./assistant.ts')).retrieve(account,data.question)
  case 'answer':return (await import('./assistant.ts')).answer(account,data,live)
  case 'upload':return (await import('./transfer.ts')).uploadImage(account,data)
  case 'import':return (await import('./transfer.ts')).importVault(account,data,live)
  case 'export':
   fields(data,'id wiki')
   ensure(data.wiki===undefined||typeof data.wiki==='boolean'&&(!data.wiki||data.id===undefined),'请选择完整知识库导出。')
   return (await import('./transfer.ts')).exportVault(account,data.id,res,live,data.wiki)
  default:throw new Problem('没有这个接口。',404)
 }
}
