import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import {randomBytes} from 'node:crypto'
import {extname,resolve,sep} from 'node:path'
import {readFile,mkdir} from 'node:fs/promises'
import {connect,db,ensure,clean,find,list,ideas,addIdea,edit,safeUser,samples,Problem} from './store.ts'
import {showcase,bootstrapSite} from './publish.ts'
import {practice,download} from './media.ts'
import {modelRequest,preferences} from './ai.ts'
import {initHistory,restore,versions} from './history.ts'
import {deleteIdea,cleanupDeletedFiles} from './deleteIdea.ts'
import {githubRead,githubWrite,githubImage,schedule} from './github.ts'
import {processPractice,startPracticeAgent} from './practiceAgent.ts'
import type {User} from '../src/types.ts'

const sessions=new Map<string,{user:User,expires:number}>()
const token=(req:IncomingMessage)=>req.headers.cookie?.match(/(?:^|;\s*)il_session=([0-9a-f]{64})(?:;|$)/)?.[1]||''
const cookie=(key:string,age:number)=>'il_session='+key+'; HttpOnly; SameSite=Strict; Path=/api; Max-Age='+age
const signIn=(user:User,res:ServerResponse)=>{
 const id=randomBytes(32).toString('hex')
 const seconds=7*86400
 sessions.set(id,{user,expires:Date.now()+seconds*1000})
 res.setHeader('Set-Cookie',cookie(id,seconds))
}
setInterval(()=>{for(const [key,s] of sessions)if(Date.now()>s.expires)sessions.delete(key)},3600000).unref()
const json=(res:ServerResponse,data:unknown,status=200)=>{
 res.writeHead(status,{'Content-Type':'application/json;charset=utf-8'})
 res.end(JSON.stringify(data))
}
const fresh=async()=>(await db.count({collection:'users'})).totalDocs===0
async function createAccount(data:any,role:'member'|'owner'){
 const email=clean(data.email,180,true).toLowerCase(),name=clean(data.name,40,true)
 ensure(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email),'邮箱格式有误。')
 passwordCheck(data.password)
 const users=await list('users',{email:{equals:email}})
 ensure(!users.length,'该邮箱已注册。',409)
 return safeUser(await db.create({collection:'users',data:{email,name,role,password:data.password}}))
}
function passwordCheck(p:unknown){ensure(typeof p==='string'&&p.length>=10&&p.length<=128&&p.trim().length>=10,'密码请设置为 10 至 128 位。')}
async function authenticate(data:any){
 const email=clean(data.email,180,true).toLowerCase()
 ensure(typeof data.password==='string'&&data.password.length<=128,'请填写登录密码。')
 try{
  const login=await db.login({collection:'users',data:{email,password:data.password}})
  return safeUser(login.user)
 }catch{throw new Problem('邮箱或密码不正确，连续尝试过多时请稍后再登录。',401)}
}
async function parse(req:IncomingMessage,multipart:boolean){
 const type=req.headers['content-type']||''
 ensure(multipart?type.startsWith('multipart/form-data;'):type.startsWith('application/json'),'请求格式有误。',415)
 const max=multipart?301*1024*1024:512*1024
 const chunks:Buffer[]=[]
 let size=0
 for await(const chunk of req){size+=chunk.length;ensure(size<=max,'请求过大。',413);chunks.push(chunk)}
 const input=Buffer.concat(chunks)
 try{
  if(multipart)return await new Response(input,{headers:{'Content-Type':type}}).formData()
  const data=JSON.parse(input.toString())
  if(!data||typeof data!=='object'||Array.isArray(data))throw 0
  return data
 }catch{throw new Problem('无法读取请求内容。')}
}
let pending:Promise<unknown>=Promise.resolve()
function exclusive<T>(fn:()=>Promise<T>){
 const result=pending.then(fn)
 pending=result.catch(()=>{})
 return result
}
async function post(path:string,key:string,user:User|undefined,data:any,res:ServerResponse){
 if(path==='/api/setup'){
  ensure(await fresh(),'系统已初始化，请直接登录。',409)
  const owner=await createAccount(data,'owner')
  signIn(owner,res)
  if(data.samples===true)await samples()
  return owner
 }
 if(path==='/api/login'){
  const account=await authenticate(data)
  sessions.delete(key)
  signIn(account,res)
  return account
 }
 if(path==='/api/logout'){
  sessions.delete(key);res.setHeader('Set-Cookie',cookie('',0))
  return {ok:true}
 }
 ensure(user&&sessions.has(key),'请先登录。',401)
 const owner=user.role==='owner'
 if(path==='/api/password'){
  passwordCheck(data.password)
  try{await authenticate({email:user.email,password:data.current})}catch{throw new Problem('当前密码错误或尝试次数过多。')}
  await db.update({collection:'users',id:user.id,data:{password:data.password}})
  for(const [k,s] of sessions)if(s.user.id===user.id)sessions.delete(k)
  signIn(user,res)
  return {ok:true}
 }
 if(path==='/api/users'){
  ensure(owner,'仅负责人可以添加成员。',403)
  return createAccount(data,'member')
 }
 if(path==='/api/examples'){
  ensure(owner,'仅负责人可以加载示例。',403)
  await samples()
  return {ok:true}
 }
 if(path==='/api/ideas'){
  const r=await addIdea(data)
  return (await ideas(Number(r.id)))[0]
 }
 const match=path.match(/^\/api\/ideas\/(\d+)(?:\/(experiments|showcase|restore|delete|agent))?$/)
 ensure(match,'没有这个接口。',404)
 if(match[2]==='delete'){
  ensure(owner,'仅负责人可以永久删除创意。',403)
  return deleteIdea(Number(match[1]),data)
 }
 const row=await find('ideas',Number(match[1]))
 if(match[2]==='agent'){
  ensure(owner,'仅负责人可以管理实践助手。',403)
  await processPractice(row.id,{user:user.id,data})
  return (await ideas(row.id))[0]
 }
 if(match[2]==='restore'){
  ensure(owner,'仅负责人可以恢复版本。',403)
  return restore(row.id,data.version,data.expected)
 }
 if(match[2]==='experiments')await practice(row,data)
 else if(match[2]==='showcase')await showcase(row,data,owner)
 else await edit(row,data)
 return (await ideas(row.id))[0]
}
const getMime:Record<string,string>={'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.ico':'image/x-icon'}
async function serve(req:IncomingMessage,res:ServerResponse){
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Frame-Options','DENY')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://github.com")
 const host=req.headers.host||''
 ensure(/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host),'仅允许本机访问。',403)
 const path=new URL(req.url||'/','http://localhost').pathname
 const isGet=req.method==='GET'||req.method==='HEAD'
 if(!path.startsWith('/api/')){
  ensure(isGet,'请求方法错误。',405)
  const file=path==='/'?'/index.html':path
  const mime=getMime[extname(file)]
  ensure(mime&&(file==='/index.html'||file.startsWith('/_next/')||file.startsWith('/art/')),'没有这个页面。',404)
  const full=resolve('out','.'+file)
  ensure(full.startsWith(resolve('out')+sep),'没有这个页面。',404)
  const content=await readFile(full).catch(()=>null)
  ensure(content,'页面不存在。',404)
  res.writeHead(200,{'Content-Type':mime});res.end(content)
  return
 }
 const key=token(req),s=sessions.get(key)
 const user=s&&s.expires>Date.now()?s.user:undefined
 if(isGet&&path==='/api/session')return json(res,{user:user||null,setup:!user&&await fresh(),publicUrl:process.env.PUBLIC_URL})
 if(path==='/api/ai'||path.startsWith('/api/models')){
  ensure(user,'请先登录。',401)
  if(isGet&&path==='/api/models')return json(res,await preferences(user.id))
  ensure(req.method==='POST'&&req.headers.origin==='http://'+host,'请求来源不匹配。',403)
  return json(res,await modelRequest(path,user.id,await parse(req,false)))
 }
 if(path.startsWith('/api/github/')){
  ensure(user,'请先登录。',401)
  ensure(user.role==='owner','仅负责人可以连接 GitHub。',403)
  const imagePath=path.match(/^\/api\/github\/readme-image\/(\d{1,9})\/([a-f0-9]{64})$/)
  if(isGet&&imagePath)return githubImage(Number(imagePath[1]),imagePath[2],res)
  if(isGet)return json(res,await githubRead(path))
  ensure(req.method==='POST'&&req.headers.origin==='http://'+host,'请求来源不匹配。',403)
  const data=await parse(req,false)
  if(path==='/api/github/repos'||path==='/api/github/sync')return json(res,await githubWrite(path,data,key,host))
  return json(res,await exclusive(()=>githubWrite(path,data,key,host)))
 }
 if(!isGet){
  ensure(req.method==='POST','请求方法错误。',405)
  ensure(req.headers.origin==='http://'+host,'请求来源不匹配，请在本机浏览器操作。',403)
  if(!['/api/setup','/api/login','/api/logout'].includes(path))ensure(user,'请先登录。',401)
  const data=await parse(req,path.endsWith('/experiments'))
  return json(res,await exclusive<unknown>(()=>post(path,key,user,data,res)))
 }
 ensure(user,'请先登录。',401)
 if(path==='/api/users'){
  ensure(user.role==='owner','仅负责人可查看。',403)
  return json(res,(await list('users')).map(safeUser))
 }
 if(path==='/api/ideas')return json(res,await ideas())
 const history=path.match(/^\/api\/ideas\/(\d+)\/versions$/)
 if(history){
  ensure(user.role==='owner','仅负责人可以查看版本。',403)
  return json(res,await versions(Number(history[1])))
 }
 const asset=path.match(/^\/api\/assets\/(\d+)$/)
 if(asset)return download(Number(asset[1]),res)
 throw new Problem('没有这个接口。',404)
}
await mkdir('data/uploads',{recursive:true})
await connect()
await initHistory()
await cleanupDeletedFiles()
startPracticeAgent()
schedule()
await bootstrapSite()
createServer((req,res)=>{serve(req,res).catch(err=>{
 if(res.headersSent){res.end();return}
 const known=err instanceof Problem
 if(!known)console.error(err?.name,err?.message)
 json(res,{error:known?err.message:'操作未完成，请检查输入和本地服务。'},known?err.status:500)
})}).listen(4310,'0.0.0.0',()=>console.log('IDEA LAB is ready on port 4310'))

