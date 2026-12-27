import pg from 'pg'
import {randomUUID} from 'node:crypto'
import type {User,Idea,Asset} from '../src/types.ts'
import {presetLimit} from '../src/art.ts'
import type {Payload, Field} from 'payload'
export const pool = new pg.Pool({connectionString:process.env.DATABASE_URL,max:5})
export class Problem extends Error {
 status:number
 constructor(message:string,status=400){super(message); this.status=status}
}
export function ensure(ok:unknown,message:string,status=400):asserts ok {if(!ok)throw new Problem(message,status)}
export const clean=(v:unknown,n=10000,required=false)=>{
 ensure(v==null||typeof v==='string','字段格式无效。')
 const s=(v||'').trim()
 ensure(s.length<=n,'内容过长，最多 '+n+' 个字符。')
 ensure(!s.includes(String.fromCharCode(0)),'不能包含空字符。')
 if(required) ensure(s,'请填写必填字段。')
 return s
}
export function link(v:unknown){
 const s=clean(v,2048)
 if(s){
  let url:URL
  try{url=new URL(s)}catch{throw new Problem('链接格式有误。')}
  ensure(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password,'请填写有效的 http 或 https 链接。')
  return url.href
 }
 return ''
}
export function tags(v:unknown){
 ensure(Array.isArray(v)&&v.length<=12,'最多添加 12 个标签。')
 return [...new Set(v.map(t=>clean(t,24)).filter(Boolean))]
}
export function avatar(v:unknown){ensure(Number.isInteger(v)&&Number(v)>=0&&Number(v)<presetLimit,'请选择封面。');return Number(v)}
const field=(name:string,type='text'):Field=>({name,type} as Field)
export let db:Payload
export async function connect(){
 const connectionString=process.env.DATABASE_URL
 ensure(connectionString&&process.env.PAYLOAD_SECRET,'请配置数据库和密钥。')
 const conn=new pg.Client({connectionString})
 await conn.connect()
 const fresh=!(await conn.query("SELECT to_regclass('public.ideas') AS tbl")).rows[0].tbl
 if(!fresh)await conn.query('ALTER TABLE public.ideas ADD COLUMN IF NOT EXISTS notebook text')
 await conn.end()
 // Initialize a new, empty database only. Never auto-push over an existing schema.
 if(fresh)Object.assign(process.env,{NODE_ENV:'development'})
 const {buildConfig,getPayload}=await import('payload')
 const {postgresAdapter}=await import('@payloadcms/db-postgres')
 const config=buildConfig({
  secret:process.env.PAYLOAD_SECRET,telemetry:false,admin:{disable:true},typescript:{autoGenerate:false},
  db:postgresAdapter({pool:{connectionString,max:8},push:fresh}),
  collections:[
   {slug:'users',auth:{maxLoginAttempts:6,lockTime:600000,useSessions:false},fields:[field('name'),field('mustChange','checkbox'),{name:'role',type:'select',options:['owner','member'],required:true}]},
   {slug:'ideas',fields:[field('accountId','number'),field('title'),field('description','textarea'),field('notebook','textarea'),field('tags','json'),field('stage'),field('archived','checkbox'),field('art','number'),field('shared','json'),field('snapshot','json')]},
   {slug:'experiments',fields:[field('ideaId','number'),field('method','textarea'),field('result','textarea'),field('next','textarea'),field('link'),field('assets','json')]},
   {slug:'assets',fields:[field('ideaId','number'),field('filename'),field('mimeType'),field('filesize','number'),field('diskName')]}
  ]
 })
 db=await getPayload({config})
 Object.assign(process.env,{NODE_ENV:'production'})
}
export const safeUser=(u:any):User=>({id:u.id,email:u.email,name:u.name,mustChange:u.mustChange===true})
export const safeAsset=(a:any):Asset=>({id:a.id,filename:a.filename,mimeType:a.mimeType,filesize:a.filesize})
export const list=async(collection:string,where:any={},sort='-createdAt')=>(await db.find({collection,where,limit:0,pagination:false,depth:0,sort})).docs as any[]
export function recordId(value:unknown):asserts value is number{
 ensure(typeof value==='number'&&Number.isSafeInteger(value)&&value>0&&value<=2147483647,'记录不存在。',404)
}
export async function ownIdea(account:number,id:number){
 recordId(account);recordId(id)
 const [row]=await list('ideas',{and:[{id:{equals:id}},{accountId:{equals:account}}]})
 ensure(row,'记录不存在。',404)
 return row
}
export async function projectAccess(account:number,id:number,write=false){
 recordId(account);recordId(id)
 const row=(await pool.query(`SELECT i.account_id AS owner,i.archived,
   CASE WHEN i.account_id=$1 THEN 'owner' ELSE m.access END AS access
   FROM public.ideas i LEFT JOIN lab.idea_members m ON m.idea=i.id AND m.account=$1
   WHERE i.id=$2 AND (i.account_id=$1 OR m.account IS NOT NULL)`,[account,id])).rows[0]
 ensure(row,'记录不存在。',404)
 if(write){
  ensure(row.access!=='viewer','观察者只能查看项目。',403)
  ensure(!row.archived,'请先恢复已归档的创意。',409)
 }
 return row as {owner:number;access:'owner'|'editor'|'viewer'}
}
export async function ownAsset(account:number,id:number){
 recordId(account);recordId(id)
 const result=await pool.query(`SELECT a.id,a.filename,a.mime_type AS "mimeType",a.disk_name AS "diskName",a.idea_id::integer AS "ideaId"
   FROM public.assets a JOIN public.ideas i ON i.id=a.idea_id
   WHERE a.id=$1 AND (i.account_id=$2 OR EXISTS(
     SELECT 1 FROM lab.idea_members m JOIN public.experiments e ON e.idea_id=m.idea
     JOIN lab.team_practices t ON t.experiment=e.id AND t.shared
     WHERE m.idea=i.id AND m.account=$2 AND e.assets @> jsonb_build_array(jsonb_build_object('id',a.id))))`,[id,account])
 const row=result.rows[0]
 ensure(row&&/^[a-f0-9-]{36}$/.test(row.diskName),'记录不存在。',404)
 return row
}
export async function ideas(account:number,id?:number):Promise<Idea[]>{
 recordId(account)
 if(id!==undefined)await projectAccess(account,id)
 const grants=(await pool.query(`SELECT i.id,m.access,
  (SELECT left(coalesce(a.brief#>>'{plan,0,title}',a.brief#>>'{improvements,0,title}',a.brief#>>'{ideas,0,title}'),100)
    FROM lab.project_agents a WHERE a.idea=i.id AND a.account=$1 AND i.account_id=$1
     AND NOT i.archived AND a.config->>'watch'='true') AS hint,
  (SELECT jsonb_build_object('total',count(*),'done',count(*) FILTER(WHERE state='done'),
    'mine',count(*) FILTER(WHERE state<>'done' AND assignee=$1))
    FROM lab.idea_tasks WHERE idea=i.id) AS tasks,
  (SELECT count(*)::int FROM lab.idea_members t WHERE t.idea=i.id) AS members
  FROM public.ideas i LEFT JOIN lab.idea_members m ON m.idea=i.id AND m.account=$1
  WHERE (i.account_id=$1 OR m.account IS NOT NULL) AND ($2::int IS NULL OR i.id=$2)`,[account,id??null])).rows
 if(!grants.length)return []
 const byId=new Map(grants.map(g=>[g.id,g]))
 const rows=await list('ideas',{id:{in:grants.map(g=>g.id)}},'-updatedAt')
 if(!rows.length)return []
 const exps=await list('experiments',{ideaId:{in:rows.map(r=>r.id)}})
 const evidence=exps.length?await pool.query('SELECT * FROM lab.practice_sources WHERE experiment=ANY($1::int[])',[exps.map(e=>e.id)]):null
 const sourceById=new Map(evidence?.rows.map(s=>[s.experiment,{sources:s.sources,automatic:s.automatic}]))
 const authors=new Map((await pool.query(`SELECT t.experiment,t.shared,u.name FROM lab.team_practices t
  JOIN public.users u ON u.id=t.author WHERE t.experiment=ANY($1::int[])`,[exps.map(x=>x.id)])).rows.map(t=>[t.experiment,t]))
 const logs=new Map<number,any[]>()
 for(const x of exps){
  const author=authors.get(x.id)
  if(byId.get(x.ideaId).access&&!author?.shared)continue
  if(!logs.has(x.ideaId))logs.set(x.ideaId,[])
  logs.get(x.ideaId)!.push({id:x.id,author:author?.name,team:!!author?.shared,method:x.method,result:x.result,next:x.next||'',link:x.link||'',attachments:x.assets||[],createdAt:x.createdAt,origin:sourceById.get(x.id)})
 }
 return rows.map(r=>({agentHint:byId.get(r.id).hint||undefined,tasks:byId.get(r.id).tasks,access:byId.get(r.id).access||"owner",members:byId.get(r.id).members,id:r.id,title:r.title,description:r.description,notebook:r.notebook||'',tags:r.tags||[],stage:r.stage,art:r.art,archived:!!r.archived,createdAt:r.createdAt,updatedAt:r.updatedAt,experiments:logs.get(r.id)||[],showcase:r.accountId===account&&r.shared?{...r.shared,live:!!r.snapshot,publishedAt:r.snapshot?.publishedAt||null}:null}))
}
export const update=(row:any,data:any)=>db.update({collection:'ideas',id:row.id,data:{...data,updatedAt:new Date().toISOString()}})
export async function addIdea(account:number,data:any,cover?:Buffer){
 recordId(account)
 const description=clean(data.description,10000,true)
 const title=clean(data.title,100)||Array.from(description.split(/\r?\n/)[0]).slice(0,48).join('')
 const labels=tags(data.tags||[])
 if(cover){
  // Allocate the cover key in the idea write. The revision trigger sees the
  // final art value once, and both records commit or roll back together.
  const created=await pool.query(`WITH saved AS (
    INSERT INTO public.ideas(account_id,title,description,tags,stage,archived,art,created_at,updated_at)
    VALUES($1,$2,$3,$4::jsonb,'pending',false,-nextval('lab.idea_covers_id_seq'),now(),now())
    RETURNING id,art
   ) INSERT INTO lab.idea_covers(id,idea,image) SELECT -art,id,$5 FROM saved RETURNING idea AS id`,
   [account,title,description,JSON.stringify(labels),cover])
  return created.rows[0]
 }
 return await db.create({collection:'ideas',data:{accountId:account,description,title,tags:labels,stage:'pending',archived:false,art:avatar(data.art??Math.floor(Math.random()*6))}})
}
export async function edit(row:any,data:any,actor:number,cover?:Buffer){
 if(actor!==row.accountId)ensure(Object.keys(data).every(k=>k==='notebook'||k==='expectedNotebook')&&'notebook' in data,'仅负责人能更改项目设置。',403)
 const patch:Record<string,unknown>={}
 if('stage' in data){ensure(['pending','active','verified'].includes(data.stage),'创意阶段无效。');patch.stage=data.stage}
 if('tags' in data)patch.tags=tags(data.tags)
 if('title' in data)patch.title=clean(data.title,100,true)
 if('description' in data)patch.description=clean(data.description,10000,true)
 if('notebook' in data){
  ensure(!row.archived,'请先恢复已归档的创意。',409)
  ensure(data.expectedNotebook===(row.notebook||''),'创意页已有更新。请先复制你的草稿，刷新后合并。',409)
  ensure(typeof data.notebook==='string'&&data.notebook.length<=50000&&!data.notebook.includes('\0'),'创意页最多 50,000 字，不能含空字符。')
  patch.notebook=data.notebook
 }
 if('archived' in data){ensure(typeof data.archived==='boolean','归档状态无效。');patch.archived=data.archived}
 if(cover){
  const saved=await pool.query(`WITH changed AS (
    UPDATE public.ideas SET title=coalesce($3,title),description=coalesce($4,description),stage=coalesce($5,stage),
     tags=coalesce($6::jsonb,tags),art=-nextval('lab.idea_covers_id_seq'),updated_at=clock_timestamp()
    WHERE id=$1 AND account_id=$2 RETURNING id,art
   ) INSERT INTO lab.idea_covers(id,idea,image) SELECT -art,id,$7 FROM changed`,
   [row.id,actor,patch.title,patch.description,patch.stage,JSON.stringify(patch.tags),cover])
  ensure(saved.rowCount,'记录不存在。',404)
  return
 }
 if('art' in data){
  if(Number.isInteger(data.art)&&data.art<0){
   recordId(-data.art)
   ensure((await pool.query('SELECT 1 FROM lab.idea_covers WHERE idea=$1 AND id=$2',[row.id,-data.art])).rowCount,'请选择本创意的封面。')
   patch.art=data.art
  }else patch.art=avatar(data.art)
 }
 if('notebook' in patch){
  const c=await pool.connect()
  try{
   await c.query('BEGIN')
   await c.query("SELECT set_config('idealab.author',$1,true)",[String(actor)])
   const saved=await c.query(`UPDATE public.ideas i SET notebook=$2,updated_at=clock_timestamp()
    WHERE id=$1 AND coalesce(notebook,'')=$3 AND NOT archived AND
    (account_id=$4 OR EXISTS(SELECT 1 FROM lab.idea_members WHERE idea=i.id AND account=$4 AND access='editor'))`,
    [row.id,patch.notebook,data.expectedNotebook,actor])
   ensure(saved.rowCount,'创意页已更新，请先复制草稿并刷新。',409)
   await c.query('COMMIT')
  }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 }else await update(row,patch)
}
export async function samples(account:number){
 recordId(account)
 ensure((await db.count({collection:'ideas',where:{accountId:{equals:account}}})).totalDocs===0,'创意库已有内容，无法加载示例。')
 const seeds=[
  ['轨道声音地图','把城市里采集的声音放到可探索的轨道上。',3,['声音','地图'],'verified',[['试听三个地点','完成三条声音轨道的切换与混音。','']]],
  ['日落提醒灯','让桌灯随当地日落时间逐渐变暖，提醒自己结束工作。',2,['智能硬件'],'pending',[]],
  ['手势控制的粒子花园','用指尖控制粒子的聚拢和散开，做一件不用键盘的交互作品。',1,['交互','粒子'],'verified',[['调整粒子响应','手势追踪稳定，完成第一版交互原型。','测试弱光环境。']]],
  ['AI 会议助手','能不能从会议录音里自动整理待办，并标出每一条的出处？',0,['AI','效率'],'active',[['直接识别多人录音','两个人同时说话时，负责人识别错误。','先用人工校对的文字稿测试。'],['用校对后的文字稿提取待办','已能生成带出处的待办清单。','用多人会议测试负责人匹配。']]]
 ] as const
 for(const [title,description,art,tags,stage,experiments] of seeds){
  const row=await addIdea(account,{title,description,art,tags})
  for(const [method,result,next] of experiments)await db.create({collection:'experiments',data:{ideaId:row.id,method,result,next,assets:[]}})
  const shared=stage==='verified'?{title,intro:description,body:'',cover:null,source:'',demo:'',slug:randomUUID()}:null
  await update(row,{stage,shared})
 }
}

