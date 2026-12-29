import {ensure,Problem} from './store.ts'
import {imageBatchLimit,imageCountLimit,imageSizeLimit} from '../src/journalImages.ts'

// Only transport fields explicitly used by the endpoint reach application code.
// Actor, ownership, role, file paths, snapshots and sync state never come from clients.
const fields:Record<string,string>={
 '/api/password/code':'email','/api/password/reset':'email code password',
 '/api/setup':'email password name samples','/api/register/code':'email invite','/api/register':'name email password code invite','/api/login':'email password','/api/logout':'',
 '/api/logout-others':'','/api/password':'current password','/api/examples':'','/api/appearance':'style',
 '/api/scenes':'idea layout settings',
 '/api/ideas':'title description tags art','/api/ideas/:id':'title description tags art stage archived notebook expectedNotebook',
 '/api/ideas/:id/restore':'version expected','/api/ideas/:id/delete':'confirmId expected',
 '/api/ideas/:id/showcase':'action title intro body cover demo source',
 '/api/ideas/:id/agent':'action repo version draft edit mode confirmAuto useModel consent revision',
 '/api/ideas/:id/project-agent':'action revision watch autoModel scope modelRevision dailyMode time focus consent confirmAuto question skill useModel',
 '/api/ideas/:id/project-agent/question':'action revision request question modelRevision consent useModel id',
 '/api/drafts':'action id token body at',
 '/api/ideas/:id/automation':'action repo revision mode daily remind useModel modelRevision consent level',
 '/api/ideas/:id/tasks':'action id version member title detail kind practice journal method proof git criteria',
 '/api/ideas/:id/tasks/:id/verdict':'action version id opinion consent revision images',
 '/api/team':'action id code access days uses member username token github send repo enabled',
 '/api/journal':'body at idea team','/api/journal/:id':'body at idea version team','/api/journal/:id/delete':'confirmId version',
 '/api/spirit/plan':'text context revision consent',
 '/api/ai':'revision consent text','/api/models/:op':'revision provider model base key',
 '/api/github/start':'','/api/github/finish':'state code','/api/github/installed':'','/api/github/disconnect':'',
 '/api/github/connect':'token username','/api/github/repos':'page','/api/github/link':'id name',
 '/api/github/mark':'id repo major sha title','/api/github/unmark':'id repo major sha',
 '/api/github/sync':'id','/api/github/unlink':'id repo'
}
const numeric=new Set(['id','practice','journal','member','days','uses','github','repo','remind','page','major','confirmId','art','idea','cover'])
const flag=new Set(['watch','autoModel','images','team','send','enabled','daily','samples','consent','archived','confirmAuto','useModel'])
const text=(v:unknown)=>typeof v==='string'&&!v.includes('\0')&&v.isWellFormed()
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype
export function validateBody(path:string,data:unknown){
 const route=path.replace(/^\/api\/models\/(?:list|test|save|disable|delete)$/,'/api/models/:op')
  .replace(/^\/api\/(ideas|journal|tasks)\/[1-9]\d{0,9}(?=\/|$)/,'/api/$1/:id').replace(/\/tasks\/[1-9]\d{0,9}\//,'/tasks/:id/')
 if(route==='/api/ideas/:id/tasks/:id/deliveries'){
  ensure(data instanceof FormData,'交付应使用表单格式。')
  const seen=new Set<string>()
  for(const [k,v] of data){
   if(k==='files')ensure(v instanceof File,'附件无效。')
   else{
    ensure(['action','version','revision','summary','outcome','url','github','gitRef','practice','journal','keep','checks'].includes(k)&&!seen.has(k)&&text(v),'交付字段无效。')
    seen.add(k)
   }
  }
  return
 }
 if(route==='/api/ideas/:id/experiments'){
  ensure(data instanceof FormData,'附件请求格式不正确。')
  const seen=new Set<string>()
  for(const [k,v] of data){
   if(k==='files')ensure(v instanceof File,'附件格式不正确。')
   else{
    ensure(['method','result','next','link','team'].includes(k)&&!seen.has(k)&&text(v),'实践字段格式不正确。')
    seen.add(k)
   }
  }
  return
 }
 ensure(Object.hasOwn(fields,route),'没有这个接口。',404)
 ensure(plain(data),'请求格式不正确。')
 const allowed=fields[route].split(' ').filter(Boolean)
 for(const [key,value] of Object.entries(data)){
  ensure(allowed.includes(key),'请求包含不允许的字段。')
  if(route==='/api/spirit/plan'&&key==='context'){
   ensure(plain(value),'页面信息格式不正确。')
   continue
  }
  if(route==='/api/scenes'&&(key==='layout'||key==='settings')){
   ensure(plain(value)||(key==='settings'&&value===null),'背景设置格式不正确。')
   continue
  }
  if(value===null&&(key==='idea'||key==='cover'))continue
  if(key==='tags')ensure(Array.isArray(value)&&value.length<=12&&value.every(text),'标签格式不正确。')
  else if(key==='edit')ensure(plain(value)&&Object.entries(value).every(([k,v])=>['method','result','next'].includes(k)&&text(v)),'编辑内容格式不正确。')
  else if(flag.has(key))ensure(typeof value==='boolean','选项格式不正确。')
  else if(numeric.has(key)||(key==='version'&&!route.endsWith('/agent'))||(key==='expected'&&route.endsWith('/restore'))){
   ensure(Number.isSafeInteger(value),'编号格式不正确。')
  }else ensure(text(value),'文字字段格式不正确。')
 }
 if(path==='/api/github/connect')ensure(!!data.token!==!!data.username,'请只选择一种关联方式。')
 if(route==='/api/ideas/:id')ensure(Object.keys(data).some(k=>k!=='expectedNotebook'),'没有可保存的更改。')
}
export function readJson(input:Buffer){
 try{
  const raw=new TextDecoder('utf-8',{fatal:true}).decode(input)
  return JSON.parse(raw)
 }catch{throw new Problem('无法读取请求内容。')}
}

export function readIdeaForm(path:string,form:FormData){
 const data=form.get('data'),cover=form.get('cover')
 ensure([...form].length===2&&typeof data==='string'&&cover instanceof File,'请提交一份创意内容和一张封面。')
 ensure(Buffer.byteLength(data)<=512*1024,'创意内容过大。',413)
 const info=readJson(Buffer.from(data))
 ensure(plain(info)&&Object.keys(info).every(k=>['title','description','tags','stage'].includes(k)),'封面表单包含不支持的字段。')
 if(Object.keys(info).length)validateBody(path,info)
 return {...info,cover}
}

export function readJournalForm(path:string,form:FormData){
 let data:string|undefined,total=0
 const images:File[]=[]
 for(const [key,value] of form){
  if(key==='data'){
   ensure(data===undefined&&typeof value==='string','请只提交一份日志内容。')
   data=value
   continue
  }
  ensure(key==='images'&&value instanceof File&&/^[a-f0-9]{32}$/.test(value.name),'日志图片格式不正确。')
  ensure(!images.some(f=>f.name===value.name),'请勿重复上传同一张图片。')
  ensure(images.length<imageCountLimit,'每条日志最多插入 6 张图片。')
  ensure(value.size>0&&value.size<=imageSizeLimit,'图片不能为空，每张不能超过 10 MB。')
  total+=value.size
  ensure(total<=imageBatchLimit,'一次上传的图片总大小不能超过 24 MB。')
  images.push(value)
 }
 ensure(data!==undefined&&Buffer.byteLength(data)<=512*1024,'日志表单缺少内容或内容过长。')
 const info=readJson(Buffer.from(data))
 validateBody(path,info)
 ensure(path!=='/api/drafts'||info.action==='save','只有保存草稿时才能添加图片。')
 return {...info,images}
}
