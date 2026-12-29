import manifest from '../package.json' with {type:'json'}
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import {randomBytes} from 'node:crypto'
import {extname,resolve,sep} from 'node:path'
import {readFile,mkdir} from 'node:fs/promises'
import {connect,db,ensure,clean,ownIdea,list,ideas,addIdea,edit,safeUser,samples,Problem} from './store.ts'
import {showcase,bootstrapSite} from './publish.ts'
import {practice,download} from './media.ts'
import {initCovers,encodeCover,readCover} from './covers.ts'
import {modelRequest,preferences} from './ai.ts'
import {initAutomation,manage,timeline} from './automation.ts'
import {startCodeReview} from './codeReview.ts'
import {initProjectAgents} from './agentSchema.ts'
import {agentCommand,agentStatus,startProjectAgents,wakeQuestions} from './projectAgent.ts'
import {agentNotices,changeQuestion} from './agentQuestions.ts'
import {handleDraft} from './journal.ts'
import {initDeliveries} from './deliverySchema.ts'
import {deliver,historyOf,review,downloadDelivery} from './deliveries.ts'
import {activity} from './activity.ts'
import {initTasks,taskList,changeTask,memberProgress} from './tasks.ts'
import {initTeams} from './teamSchema.ts'
import {team,teamView} from './team.ts'
import {startMemberSync} from './teamGithub.ts'
import {projectAccess} from './store.ts'
import {initGitHub} from './githubAccounts.ts'
import {isolateAccounts} from './isolation.ts'
import {readIdeaForm,readJournalForm,readJson,validateBody} from './inputs.ts'
import {imageBatchLimit,journalImageToken} from '../src/journalImages.ts'
import {readJournalImage} from './journalImages.ts'
import {initJournal,journal,writeJournal} from './journal.ts'
import {initKnowledge} from './knowledge/store.ts'
import {initPlatform,policy,saveAppearance,registration,registrationGate} from './platform.ts'
import {initScenes,scenePreferences,saveScenePreferences} from './scenes.ts'
import {lan} from './lan.ts'
import {initRecovery,recoveryRate,requestCode,resetPassword,consumeCode} from './recovery.ts'
import {initHistory,restore,versions} from './history.ts'
import {deleteIdea,cleanupDeletedFiles} from './deleteIdea.ts'
import {githubRead,githubWrite,githubImage,schedule} from './github.ts'
import {processPractice,startPracticeAgent} from './practiceAgent.ts'
import type {User} from '../src/types.ts'

// Serve forwards raw TCP to loopback. Only the configured authorities may be
// used in addition to localhost. Never trust a forwarded Host or Origin.
const tailHosts=new Set((process.env.TAILSCALE_HOSTS||'').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean))
const sessions=new Map<string,{user:User,expires:number,binding:string}>()
const token=(req:IncomingMessage)=>req.headers.cookie?.match(/(?:^|;\s*)il_session=([0-9a-f]{64})(?:;|$)/)?.[1]||''
const cookie=(key:string,age:number)=>'il_session='+key+'; HttpOnly; SameSite=Strict; Path=/api; Max-Age='+age
const signIn=(user:User,res:ServerResponse)=>{
 const id=randomBytes(32).toString('hex')
 const seconds=7*86400
 const binding=randomBytes(24).toString('hex')
 for(const [key,s] of sessions)if(s.expires<=Date.now())sessions.delete(key)
 const active=[...sessions].filter(([,s])=>s.user.id===user.id)
 for(const [k] of active.slice(0,-7))sessions.delete(k)
 sessions.set(id,{user,expires:Date.now()+seconds*1000,binding})
 res.setHeader('X-Idea-Session',binding)
 res.setHeader('Set-Cookie',cookie(id,seconds))
}
setInterval(()=>{for(const [key,s] of sessions)if(Date.now()>s.expires)sessions.delete(key)},3600000).unref()
const json=(res:ServerResponse,data:unknown,status=200)=>{
 res.writeHead(status,{'Content-Type':'application/json;charset=utf-8'})
 res.end(JSON.stringify(data))
}
const fresh=async()=>(await db.count({collection:'users'})).totalDocs===0
const registrationTimes:number[]=[]
function checkRegistrationRate(){
 const now=Date.now()
 while(registrationTimes.length&&registrationTimes[0]<=now-60000)registrationTimes.shift()
 ensure(registrationTimes.length<12,'注册请求过于频繁，请稍后再试。',429)
 registrationTimes.push(now)
}
async function createAccount(data:any,source:'setup'|'register'){
 const role=source==='setup'?'owner':'member'
 const email=clean(data.email,180,true).toLowerCase(),name=clean(data.name,40,true)
 ensure(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email),'邮箱格式有误。')
 passwordCheck(data.password)
 if(source==='register')await consumeCode(email,data.code,'register')
 const users=await list('users',{email:{equals:email}})
 ensure(!users.length,'该邮箱已注册。',409)
 const user=safeUser(await db.create({collection:'users',data:{email,name,role,mustChange:false,password:data.password}}))
 return {...user,...await policy(user.id)}
}
function passwordCheck(p:unknown){ensure(typeof p==='string'&&p.length>=10&&p.length<=128&&p.trim().length>=10,'密码请设置为 10 至 128 位。')}
async function authenticate(data:any){
 const email=clean(data.email,180,true).toLowerCase()
 ensure(/^[^@\s]+@[^@\s]+$/.test(email),'请填写正确的邮箱地址。')
 ensure(typeof data.password==='string'&&data.password.length<=128,'请填写登录密码。')
 let user:User
 try{
  const login=await db.login({collection:'users',data:{email,password:data.password}})
  user=safeUser(login.user)
 }catch{throw new Problem('邮箱或密码不正确，连续尝试过多时请稍后再登录。',401)}
 return {...user,...await policy(user.id)}
}
async function parse(req:IncomingMessage,path:string){
 const type=req.headers['content-type']||''
 const upload=/^\/api\/ideas(?:\/[1-9]\d{0,9})?$/.test(path)&&type.startsWith('multipart/form-data;')
 const journalForm=/^\/api\/(?:journal(?:\/[1-9]\d{0,9})?|drafts)$/.test(path)&&type.startsWith('multipart/form-data;')
 const multipart=upload||journalForm||path.endsWith('/experiments')||path.endsWith('/deliveries')
 ensure(multipart?type.startsWith('multipart/form-data;'):type.split(';',1)[0].trim()==='application/json','请求格式有误。',415)
 const mb=1024*1024
 const max=path==='/api/spirit/plan'?36*1024:path==='/api/scenes'?8192:path==='/api/register/code'||path.startsWith('/api/password/')?4096:
  journalForm?imageBatchLimit+mb:upload?11*mb:path.endsWith('/deliveries')?101*mb:multipart?301*mb:512*1024
 const chunks:Buffer[]=[]
 let size=0
 for await(const chunk of req){size+=chunk.length;ensure(size<=max,'请求过大。',413);chunks.push(chunk)}
 const input=Buffer.concat(chunks)
 const data=multipart?await new Response(input,{headers:{'Content-Type':type}}).formData()
   .catch(()=>{throw new Problem('无法读取附件。')}):readJson(input)
 if(upload)return readIdeaForm(path,data)
 if(journalForm)return readJournalForm(path,data)
 validateBody(path,data)
 return data
}
const writes=new Map<number,Promise<unknown>>()
function exclusive<T>(fn:()=>Promise<T>,account=0){
 const result=(writes.get(account)||Promise.resolve()).then(fn)
 const tail=result.catch(()=>{}).finally(()=>{if(writes.get(account)===tail)writes.delete(account)})
 writes.set(account,tail)
 return result
}
async function post(path:string,key:string,user:User|undefined,data:any,res:ServerResponse){
 if(path==='/api/setup'){
  ensure(await fresh(),'系统已初始化，请直接登录。',409)
  const owner=await createAccount(data,'setup')
  signIn(owner,res)
  if(data.samples===true)await samples(owner.id)
  return owner
 }
 if(path==='/api/register'){
  ensure(!user,'请先退出当前账号。',409)
  ensure(!await fresh(),'请先在主机创建首个账号。',409)
  const release=await registrationGate(data.invite,true)
  const account=await createAccount(data,'register').catch(async e=>{await release();throw e})
  signIn(account,res)
  return account
 }
 if(path==='/api/register/code'||path==='/api/password/code'||path==='/api/password/reset'){
  ensure(!user,'请先退出当前账号。',409)
  if(path==='/api/register/code'){
   ensure(!await fresh(),'请先在主机创建首个账号。',409)
   await registrationGate(data.invite,false)
   return requestCode(data.email,'register')
  }
  if(path==='/api/password/code')return requestCode(data.email,'reset')
  passwordCheck(data.password)
  const account=await resetPassword(data.email,data.code,data.password)
  for(const [k,s] of sessions)if(s.user.id===account)sessions.delete(k)
  return {ok:true}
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
 if(path==='/api/logout-others'){
  for(const [k,s] of sessions)if(k!==key&&s.user.id===user.id)sessions.delete(k)
  return {ok:true}
 }
 const taskPath=path.match(/^\/api\/ideas\/(\d+)\/tasks$/)
 if(taskPath)return changeTask(user.id,Number(taskPath[1]),data)
 if(path==='/api/team')return team(user.id,data)
 if(path==='/api/drafts')return handleDraft(user.id,data)
 const logPath=path.match(/^\/api\/journal(?:\/(\d+)(\/delete)?)?$/)
 if(logPath)return writeJournal(user,logPath[1]?Number(logPath[1]):null,!!logPath[2],data)
 if(path==='/api/password'){
  passwordCheck(data.password)
  try{await authenticate({email:user.email,password:data.current})}catch{throw new Problem('当前密码错误或尝试次数过多。')}
  ensure(data.password!==data.current,'新密码不能与当前密码相同。')
  await db.update({collection:'users',id:user.id,data:{password:data.password,mustChange:false}})
  for(const [k,s] of sessions)if(s.user.id===user.id)sessions.delete(k)
  const changed={...user,mustChange:false}
  signIn(changed,res)
  return changed
 }
 if(path==='/api/scenes')return saveScenePreferences(user.id,data)
 if(path==='/api/appearance'){
  const style=await saveAppearance(user.id,data.style)
  for(const session of sessions.values())if(session.user.id===user.id)session.user.style=style
  return {style}
 }
 if(path==='/api/examples'){
  await samples(user.id)
  return {ok:true}
 }
 if(path==='/api/ideas'){
  const r=await addIdea(user.id,data,data.cover&&await encodeCover(data.cover))
  return (await ideas(user.id,Number(r.id)))[0]
 }
 const match=path.match(/^\/api\/ideas\/(\d+)(?:\/(experiments|showcase|restore|delete|agent|automation))?$/)
 ensure(match,'没有这个接口。',404)
 if(match[2]==='delete'){
  return deleteIdea(user.id,Number(match[1]),data)
 }
 const id=Number(match[1])
 const actor=match[2]==='experiments'||(!match[2]&&'notebook' in data)?await projectAccess(user.id,id,true):null
 const row=await ownIdea(actor?.owner??user.id,id)
 if(match[2]==='automation'){
  await manage(row.id,{user:user.id,data})
  return {ok:true}
 }
 if(match[2]==='agent'){
  await processPractice(row.id,{user:user.id,data})
  return (await ideas(user.id,row.id))[0]
 }
 if(match[2]==='restore'){
  return restore(user.id,row.id,data.version,data.expected)
 }
 if(match[2]==='experiments')await practice(row,data,user.id)
 else if(match[2]==='showcase')await showcase(row,data,!!user.publishing)
 else await edit(row,data,user.id,data.cover&&await encodeCover(data.cover))
 return (await ideas(user.id,row.id))[0]
}
const getMime:Record<string,string>={'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.ico':'image/x-icon'}
async function serve(req:IncomingMessage,res:ServerResponse,fromLan:boolean){
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Frame-Options','DENY')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://github.com")
 const host=(req.headers.host||'').toLowerCase()
 if(fromLan)ensure(lan&&host===lan.workspace,'未配置此局域网工作区地址。',403)
 const local=!fromLan&&/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
 ensure(local||fromLan||tailHosts.has(host),'未配置此工作区地址。',403)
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
 if(isGet&&path==='/api/session'){
  if(user&&s)res.setHeader('X-Idea-Session',s.binding)
  return json(res,{version:manifest.version,user:user||null,setup:!user&&await fresh(),registration:user?undefined:await registration(),publicUrl:fromLan?lan!.gallery:local?process.env.PUBLIC_URL:''})
 }
 if(path==='/api/setup')ensure(local,'请在主机上创建首个账号。',403)
 const recovering=path==='/api/register/code'||path==='/api/password/code'||path==='/api/password/reset'
 const initial=recovering||path==='/api/login'||path==='/api/setup'||path==='/api/register'
 const binding=req.headers['x-idea-session']
 if(!initial){
  ensure(user&&s,'请先登录。',401)
  if(!isGet||binding!==undefined)ensure(binding===s.binding,'会话已变化，请重新加载。',401)
  ensure(!user.mustChange||path==='/api/password'||path==='/api/logout','请先修改初始密码。',403)
 }
 const body=async()=>{
  const data=await parse(req,path)
  if(!initial)ensure(sessions.get(key)===s&&s&&s.expires>Date.now(),'请先登录。',401)
  return data
 }
 if(path.startsWith('/api/knowledge/')){
  ensure(user&&s,'请先登录。',401)
  const active=()=>sessions.get(key)===s&&s.expires>Date.now()
  const image=path.match(/^\/api\/knowledge\/media\/([a-f0-9-]{36})$/)
  const kb=await import('./knowledge/api.ts')
  if(isGet&&image)return kb.media(user.id,image[1],res)
  ensure(req.method==='POST'&&req.headers.origin==='http://'+host,'请求来源不匹配。',403)
  const action=path.slice('/api/knowledge/'.length)
  const data=await kb.payload(req,action)
  ensure(active(),'登录状态已更新。',401)
  const result=await kb.knowledge(user.id,action,data,res,active)
  if(!res.writableEnded)json(res,result)
  return
 }
 if(isGet&&path==='/api/agent-notices'){
  ensure(user,'请先登录。',401)
  return json(res,await agentNotices(user.id))
 }
 const question=path.match(/^\/api\/ideas\/([1-9]\d{0,9})\/project-agent\/question$/)
 if(question){
  ensure(user,'请先登录。',401)
  ensure(req.method==='POST'&&req.headers.origin==='http://'+host,'请求来源不匹配。',403)
  const data=await body()
  await changeQuestion(user.id,Number(question[1]),data)
  if(data.action==='submit')wakeQuestions()
  ensure(sessions.has(key),'会话已更新。',401)
  return json(res,{ok:true},data.action==='submit'?202:200)
 }
 const assistant=path.match(/^\/api\/ideas\/([1-9]\d{0,9})\/project-agent$/)
 if(assistant){
  ensure(user,'请先登录。',401)
  const idea=Number(assistant[1])
  if(isGet)return json(res,await agentStatus(user.id,idea))
  ensure(req.method==='POST'&&req.headers.origin==='http://'+host,'请求来源不匹配。',403)
  const result=await agentCommand(user.id,idea,await body())
  ensure(sessions.has(key),'会话已更新。',401)
  return json(res,result)
 }
 const deliveries=path.match(/^\/api\/ideas\/(\d+)\/tasks\/(\d+)\/(deliveries|verdict)$/)
 if(deliveries){
  ensure(user,'请先登录。',401)
  const idea=Number(deliveries[1]),task=Number(deliveries[2])
  if(isGet&&deliveries[3]==='deliveries')return json(res,await historyOf(user.id,idea,task))
  ensure(req.method==='POST'&&req.headers.origin==='http://'+host,'请求来源不匹配。',403)
  const data=await body()
  return json(res,deliveries[3]==='deliveries'?await deliver(user.id,idea,task,data):await review(user.id,idea,task,data))
 }
 if(path==='/api/spirit/plan'){
  ensure(user&&s,'请先登录。',401)
  ensure(req.method==='POST'&&req.headers.origin===origin,'请求来源不匹配。',403)
  const data=await body()
  const {planGlobal}=await import('./globalAgent.ts')
  return json(res,await planGlobal(user.id,data,()=>sessions.get(key)===s&&s.expires>Date.now()))
 }
 if(path==='/api/ai'||path.startsWith('/api/models')){
  ensure(user,'请先登录。',401)
  if(isGet&&path==='/api/models')return json(res,await preferences(user.id))
  ensure(req.method==='POST'&&req.headers.origin==='http://'+host,'请求来源不匹配。',403)
  const data=await body()
  const result=await modelRequest(path,user.id,data)
  if(['/api/models/save','/api/models/disable','/api/models/delete'].includes(path)){
   await import('./knowledge/wikiAgent.ts').then(m=>m.modelChanged(user.id,data.revision))
    .catch(()=>console.warn('Knowledge Agent will recheck the model on the next run.'))
  }
  return json(res,result)
 }
 if(path.startsWith('/api/github/')){
  ensure(user,'请先登录。',401)
  const imagePath=path.match(/^\/api\/github\/readme-image\/(\d{1,9})\/([a-f0-9]{64})$/)
  if(isGet&&imagePath)return githubImage(user.id,Number(imagePath[1]),imagePath[2],res)
  if(isGet)return json(res,await githubRead(user.id,path))
  ensure(req.method==='POST'&&req.headers.origin==='http://'+host,'请求来源不匹配。',403)
  const data=await body()
  if(path==='/api/github/repos'||path==='/api/github/sync')return json(res,await githubWrite(user.id,path,data,key,host))
  return json(res,await exclusive(()=>{
   ensure(sessions.has(key),'请先登录。',401)
   return githubWrite(user.id,path,data,key,host)
  },user.id))
 }
 if(!isGet){
  ensure(req.method==='POST','请求方法错误。',405)
  ensure(req.headers.origin==='http://'+host,'请求来源不匹配，请从当前工作区重新打开。',403)
  if(recovering)recoveryRate()
  if(path==='/api/register')checkRegistrationRate()
  const data=await body()
  return json(res,await exclusive<unknown>(()=>post(path,key,user,data,res)))
 }
 ensure(user,'请先登录。',401)
 if(path==='/api/scenes')return json(res,await scenePreferences(user.id))
 if(path==='/api/journal')return json(res,await journal(user,new URL(req.url!,'http://localhost').searchParams))
 if(path==='/api/team')return json(res,await teamView(user.id,new URL(req.url!,'http://localhost').searchParams))
 const work=path.match(/^\/api\/ideas\/(\d+)\/(tasks|member-progress|activity)$/)
 if(work){
  const page=Number(new URL(req.url!,'http://localhost').searchParams.get('page')??1)
  const read=work[2]==='tasks'?taskList:work[2]==='activity'?activity:memberProgress
  return json(res,await read(user.id,Number(work[1]),page))
 }
 if(path==='/api/ideas')return json(res,await ideas(user.id))
 const cover=path.match(/^\/api\/ideas\/([1-9]\d{0,9})\/covers\/([1-9]\d{0,9})$/)
 const journalImage=journalImageToken(path)
 if(cover||journalImage){
  const image=cover?await readCover(user.id,Number(cover[1]),Number(cover[2])):await readJournalImage(user.id,journalImage!)
  res.writeHead(200,{'Content-Type':'image/webp','Content-Length':image.length})
  res.end(image)
  return
 }
 const versionsPath=path.match(/^\/api\/ideas\/(\d+)\/timeline$/)
 if(versionsPath){
  const id=Number(versionsPath[1]);await ownIdea(user.id,id)
  return json(res,await timeline(user.id,id,Number(new URL(req.url!,'http://localhost').searchParams.get('before')||2147483647)))
 }
 const history=path.match(/^\/api\/ideas\/(\d+)\/versions$/)
 if(history){
  const id=Number(history[1]);await ownIdea(user.id,id)
  return json(res,await versions(user.id,id))
 }
 const evidence=path.match(/^\/api\/delivery-files\/(\d+)$/)
 if(evidence)return downloadDelivery(user.id,Number(evidence[1]),res)
 const asset=path.match(/^\/api\/assets\/(\d+)$/)
 if(asset)return download(user.id,Number(asset[1]),res)
 throw new Problem('没有这个接口。',404)
}
await mkdir('data/uploads',{recursive:true})
await connect()
await initHistory()
await initCovers()
await initRecovery()
await initJournal()
await initKnowledge()
await isolateAccounts()
await initPlatform()
await initGitHub()
await initTeams()
await initScenes()
await initTasks()
await initDeliveries()
startMemberSync()
await initAutomation()
await initProjectAgents()
await cleanupDeletedFiles()
// Task reassignment, member revocation and cascades can all queue delivery files.
setInterval(()=>void cleanupDeletedFiles(),60000).unref()
startPracticeAgent()
startCodeReview()
startProjectAgents()
void import('./knowledge/wikiQueue.ts').then(m=>{
 process.once('SIGTERM',()=>void m.settleWiki().finally(()=>process.exit(0)))
 return m.resumeWiki().catch(m.retryResume)
}).catch(()=>console.warn('Knowledge Agent resume failed.'))
schedule()
await bootstrapSite()
const workspaceServer=(fromLan:boolean)=>createServer((req,res)=>{serve(req,res,fromLan).catch(err=>{
 if(res.headersSent){res.end();return}
 const known=err instanceof Problem
 if(!known)console.error('Request failed',err?.name)
 json(res,{error:known?err.message:'操作未完成，请检查输入和本地服务。'},known?err.status:500)
})})
workspaceServer(false).listen(4310,'0.0.0.0',()=>console.log('IDEA LAB is ready on port 4310'))
if(lan)workspaceServer(true).listen(14310,'0.0.0.0')

