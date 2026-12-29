import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {lookup} from 'node:dns/promises'
import {once} from 'node:events'
import {fromBufferPromise} from 'yauzl'
import {ZipFile} from 'yazl'
import sharp from 'sharp'
import {connect,db,pool} from '../server/store.ts'
import {initKnowledge,vault} from '../server/knowledge/store.ts'

assert.equal(process.env.KNOWLEDGE_TEST,'isolated','Only run against a disposable test server.')
assert.equal(new URL(process.env.DATABASE_URL!).pathname,'/kb_qa')
const origin='http://127.0.0.1:4310'
async function person(name:string){
 const login={email:randomUUID()+'@example.invalid',password:randomUUID()}
 const user=await db.create({collection:'users',data:{...login,name,role:'member'}})
 let cookie='',binding=''
 async function send(path:string,data?:object,status=200,override?:string){
  const form=data instanceof FormData
  const r=await fetch(origin+(path.startsWith('/')?path:'/api/knowledge/'+path),{
   method:data===undefined?'GET':'POST',headers:{cookie,origin,'X-Idea-Session':override??binding,
    ...(form?{}:{'Content-Type':'application/json'})},body:form?data:JSON.stringify(data)})
  assert.equal(r.headers.get('cache-control'),'no-store')
  assert.equal(r.status,status,path+' '+r.status+' '+(!r.ok?await r.clone().text():''))
  if(!r.ok)return
  cookie=r.headers.get('set-cookie')?.split(';')[0]??cookie
  binding=r.headers.get('X-Idea-Session')??binding
  return r.headers.get('content-type')?.includes('json')?r.json():Buffer.from(await r.arrayBuffer())
 }
 await send('/api/login',login)
 return {send,user,binding}
}
function form(bytes:Buffer,name:string,commit=true){
 const data=new FormData()
 data.append('file',new File([new Uint8Array(bytes)],name))
 data.append('path',name);data.append('strip','true');data.append('commit',String(commit))
 return data
}
async function zipFiles(files:Record<string,string>){
 const zip=new ZipFile()
 for(const [path,body] of Object.entries(files))zip.addBuffer(Buffer.from(body),path)
 zip.end()
 const parts:Buffer[]=[]
 for await(const part of zip.outputStream)parts.push(part as Buffer)
 return Buffer.concat(parts)
}
async function unpack(bytes:Buffer){
 const zip=await fromBufferPromise(bytes)
 const files=new Map<string,Buffer>()
 for await(const entry of zip.eachEntry()){
  const chunks:Buffer[]=[]
  for await(const part of await zip.openReadStreamPromise(entry))chunks.push(part)
  files.set(entry.fileName,Buffer.concat(chunks))
 }
 return files
}
await connect()
await initKnowledge()
try{
 const one=await person('林夏'),two=await person('陈舟')
 const a=one.send,b=two.send
 const blank=await a('list',{})
 assert.equal(blank.total,0)
 assert.deepEqual(blank.settings,{assistant:true,bases:true,canvas:true,graph:true,agent:true})
 await b('list',{},401,one.binding)
 await b('list',{account:one.user.id},400)
 const name='项目/心得.md'
 const note=await a('save',{path:name,body:'访谈 仅林夏知道白鹭暗号\n\n[[行动|去看看]]\n\n`[[代码]]`'})
 const hidden=await b('save',{path:name,body:'陈舟的私密笔记 灰鲸测试 [[行动]]'})
 const target=await a('save',{path:'方法.md',body:'---\naliases: [行动]\ntags: [复盘, 学习]\n---\n\n# 访谈整理\n[[项目/心得]]'})
 assert.equal(target.incoming.length,1)
 assert.equal(target.incoming[0].id,note.id)
 const opened=await a('open',{id:note.id})
 assert.equal(opened.outgoing.length,1)
 assert.equal(opened.outgoing[0].id,target.id)
 assert.deepEqual(target.tags,['复盘','学习'])
 const g=await a('graph',{id:note.id})
 assert.equal(g.items.length,1)
 assert(g.items[0].incoming&&g.items[0].outgoing)
 assert.equal((await b('graph',{id:hidden.id})).items.length,0)
 assert.equal((await b('list',{query:'白鹭暗号'})).total,0)
 const recent=(await a('list',{})).items[0]
 assert.deepEqual(Object.keys(recent).sort(),['id','kind','path','updated'])
 await b('open',{id:note.id},404)
 await b('graph',{id:note.id},404)
 await b('delete',{id:note.id,version:1},404)
 await b('save',{id:note.id,version:1,path:name,body:'other'},404)
 await b('export',{id:note.id},404)
 await a('save',{path:name,body:'repeated'},409)
 await a('save',{path:'../x.md',body:''},400)
 await a('save',{path:'fake.canvas',body:'{"nodes":[{}]}'},400)
 await a('save',{path:'fake.base',body:'a: b'},400)
 await a('save',{path:'evil.md',body:'',account:2},400)
 const png=await sharp({create:{width:32,height:32,channels:3,background:'#ed6c31'}}).png().toBuffer()
 const upload=new FormData()
 upload.append('file',new File([new Uint8Array(png)],'截图.png'))
 const image=await a('upload',upload)
 const pic=await a('media/'+image.id)
 assert.equal((await sharp(pic).metadata()).format,'webp')
 await b('media/'+image.id,undefined,404)
 const update={id:note.id,path:name,version:note.version,body:note.body+'\n![['+image.path+']]'}
 const saved=await a('save',update)
 assert.equal(saved.version,2)
 assert(saved.outgoing.some((r:any)=>r.id===image.id))
 await a('save',update,409)
 const partial=await unpack(await a('export',{id:note.id}))
 assert.equal(partial.size,2)
 assert.deepEqual(partial.get('Idea Lab/'+image.path),pic)
 assert.equal(partial.get('Idea Lab/'+name)?.toString(),update.body)
 const first=await unpack(await a('export',{}))
 assert.equal(first.size,3)
 assert(![...first.values()].some(v=>v.toString().includes('灰鲸测试')))
 const other=await unpack(await b('export',{}))
 assert.equal(other.size,1)
 assert.equal(other.get('Idea Lab/'+name)?.toString(),hidden.body)
 console.log('✓ 账号会话、同名笔记、双链与反链、图片、图谱、并发版本和导出隔离')
 const result=await a('retrieve',{question:'访谈'})
 assert.equal(result.matches.length,2)
 assert.equal((await b('retrieve',{question:'白鹭暗号'})).matches.length,0)
 const ask={question:'访谈',sources:[{id:note.id,version:2}],consent:true,revision:'initial'}
 await b('answer',ask,409)
 await a('answer',{...ask,consent:false},400)
 await a('answer',{...ask,sources:[{id:note.id,version:1}]},409)
 await a('answer',{...ask,sources:[{id:hidden.id,version:1}]},409)
 if(process.env.KB_MODEL_MOCK==='loopback'){
  // This test must not contact a real model, even when the host has Ollama installed.
  assert.deepEqual([...new Set((await lookup('host.docker.internal',{all:true})).map(x=>x.address))],['127.0.0.1'])
  const requests:string[]=[]
  const model=createServer(async(req,res)=>{
   let body=''
   req.setEncoding('utf8')
   for await(const part of req)body+=part
   requests.push(body)
   const chunk=(delta:object,done=false)=>'data: '+JSON.stringify({id:'chatcmpl-mock',object:'chat.completion.chunk',
    created:Math.floor(Date.now()/1000),model:'kb-local',choices:[{index:0,delta,finish_reason:done?'stop':null}]})+'\n\n'
   res.writeHead(200,{'Content-Type':'text/event-stream'})
   res.end(chunk({role:'assistant',content:JSON.stringify({answer:'核对访谈 [1]'})})+chunk({},true)+'data: [DONE]\n\n')
  })
  model.listen(11434,'127.0.0.1')
  await once(model,'listening')
  try{
   const prefs=await a('/api/models/save',{revision:'initial',provider:'ollama',base:'http://host.docker.internal:11434/v1',model:'kb-local',key:''})
   const chosen={...ask,revision:prefs.revision}
   await a('answer',{...chosen,consent:false},400)
   await a('answer',{...chosen,sources:[{id:hidden.id,version:1}]},409)
   assert.equal(requests.length,0)
   const reply=await a('answer',chosen)
   assert.equal(reply.answer,'核对访谈 [1]')
   assert.deepEqual(reply.sources,[note.id])
   assert.equal(requests.length,1)
   const payload=JSON.parse(requests[0])
   assert.equal(payload.model,'kb-local')
   assert(requests[0].includes('[Skill: llm-wiki / Query]'))
   assert(requests[0].includes('白鹭暗号'))
   for(const secret of ['灰鲸测试','访谈整理',one.binding,two.binding])assert(!requests[0].includes(secret))
   console.log('✓ 回环模拟模型只收到手选的当前账号片段，未授权或其他账号片段不会发出')
  }finally{model.close()}
  const curator=await person('整理者'),other=await person('独立资料库'),reader=await person('跨库导入校验')
  const longReader=await person('长文验证')
  await longReader.send('/api/models/save',{revision:'initial',provider:'ollama',base:'http://host.docker.internal:11434/v1',model:'kb-local',key:''})
  await curator.send('/api/models/save',{revision:'initial',provider:'ollama',base:'http://host.docker.internal:11434/v1',model:'kb-local',key:''})
  await (await import('./check-knowledge-agent.ts')).checkAgent(curator.send,other.send,longReader.send,unpack,async bytes=>{
   const use=reader.send
   const imported=await use('import',form(bytes,'ai-wiki.zip'))
   assert.equal(imported.written,10)
   const files=(await use('list',{})).items
   const file=(prefix:string)=>files.find((f:any)=>f.path.startsWith(prefix))
   const idx=file('AI Wiki/知识索引.base'),board=file('AI Wiki/关系图.canvas')
   assert.equal((await use('table',{id:idx.id,view:0})).items.length,2)
   assert.equal((await use('open',{id:board.id})).outgoing.length,2)
   assert.equal((await use('open',{id:file('AI Wiki/主题/').id})).outgoing.length,4)
   const card=await use('open',{id:file('AI Wiki/知识卡/').id})
   assert(card.outgoing.some((f:any)=>f.path.startsWith('研究/')))
   assert(card.outgoing.some((f:any)=>f.path.startsWith('AI Wiki/主题/')))
   const status=await use('wiki-status',{})
   assert.equal(status.pending,3)
   assert.equal(status.runs.length,0)
   assert.equal(status.config.auto,false)
   console.log('✓ Wiki 导入空账号，卡片、主题、双链、Bases、Canvas 可用，生成文件不被再次当作原始证据')
  })
  const global=await person('全局整理'),daily=await person('每日整理')
  await (await import('./check-knowledge-auto.ts')).checkAuto(global.send,daily.send)
  // Simulate an upgrade from the previous excerpt-only version, including
  // a real card with no digest and a persisted automatic setting.
  await vault(Number(longReader.user.id),true,async c=>{
   await c.query('UPDATE lab.kb_wiki_cards SET digest=NULL WHERE account=$1',[longReader.user.id])
   await c.query(`INSERT INTO lab.kb_settings(account,curator) VALUES($1,'{"auto":true,"folder":"设备"}')
    ON CONFLICT(account) DO UPDATE SET curator=EXCLUDED.curator`,[longReader.user.id])
  })
  const legacy=await longReader.send('wiki-status',{})
  assert.equal(legacy.config.auto,false)
  assert.match(legacy.notice,/节选/)
  assert.equal(legacy.compiled,0)
  assert.equal(legacy.legacy,2)
  assert(legacy.pending>=2)
  const old=await longReader.send('cards',{origin:'legacy'})
  assert(old.legacy>=2&&old.ai===0&&old.items.every((n:any)=>n.origin==='legacy'))
  console.log('✓ 旧摘要保留但不算全文精读，旧节选授权不会自动升级为全文授权')
 }
 for(const plugin of ['graph','bases','canvas','assistant']){
  assert.equal((await a('settings',{plugin,enabled:false}))[plugin],false)
  assert.equal((await a('list',{})).settings[plugin],false)
  assert.equal((await b('list',{})).settings[plugin],true)
 }
 await a('retrieve',{question:'访谈'},403)
 await a('answer',ask,403)
 await a('graph',{id:note.id},403)
 await a('save',{path:'白板.canvas',body:'{"nodes":[],"edges":[]}'},403)
 await a('save',{path:'表.base',body:'views:\n  - type: table'},403)
 await a('settings',{plugin:'__proto__',enabled:true},400)
 await vault(Number(one.user.id),false,async c=>{
  const {rows:[r]}=await c.query("SELECT count(*)::int AS n FROM lab.kb_files WHERE account=$1",[two.user.id])
  assert.equal(r.n,0)
  assert.equal((await c.query("SELECT row_security_active('lab.kb_files') AS ok")).rows[0].ok,true)
 })
 console.log('✓ 检索与发送授权、设置隔离、功能关闭后的服务端禁用、RLS 数据库二次过滤')
 const pack=await zipFiles({'库/笔记/示例.md':'---\nkind: 测试\n---\n\n[[目标]]',
  '库/目标.md':'[[笔记/示例]]','库/表.base':'filters:\n  and:\n    - file.inFolder("笔记")\nviews:\n  - type: table\n    order: [file.name, note.kind]',
  '库/图.canvas':JSON.stringify({nodes:[{id:'one',type:'file',file:'目标.md',x:10,y:10,width:200,height:80}],edges:[]}),
  '库/.obsidian/plugins/danger/main.js':'do not run','库/unknown.exe':'not a note'})
 const preview=await b('import',form(pack,'vault.zip',false))
 assert.equal(preview.files.length,4);assert.equal(preview.written,0);assert.equal(preview.skipped.length,2)
 assert.equal((await b('list',{})).total,1)
 const converted=await b('import',form(pack,'vault.zip'))
 assert.equal(converted.written,4)
 assert.equal((await b('import',form(pack,'vault.zip'))).conflicts.length,4)
 const index=(await b('list',{kind:'base'})).items[0]
 const view=await b('table',{id:index.id})
 assert.equal(view.items.length,1)
 assert.deepEqual(view.items[0].cells,['示例','测试'])
 const board=(await b('list',{kind:'canvas'})).items[0]
 assert.equal((await b('open',{id:board.id})).outgoing[0].path,'目标.md')
 await a('settings',{plugin:'bases',enabled:true})
 await a('table',{id:index.id},404)
 await b('import',form(Buffer.from('not valid'),'bad.zip'),400)
 await b('import',form(Buffer.from('not valid'),'bad.jpg'),400)
 await b('import',form(Buffer.from('invalid'),'../unsafe.md'),400)
 await b('import',form(await zipFiles({'a.md':'same','A.md':'different'}),'test.zip'),400)
 assert.equal((await b('list',{})).total,5)
 console.log('✓ ZIP 预览、隐藏配置过滤、导入不覆盖、非法内容拒绝、Bases 筛选与 Canvas 引用')
 const sourceForm=new FormData(),token=randomUUID().replaceAll('-','')
 sourceForm.append('data',JSON.stringify({body:'日记内容\n\n![现场截图](/api/journal-images/'+token+')',at:new Date().toISOString()}))
 sourceForm.append('images',new File([new Uint8Array(png)],token,{type:'image/png'}))
 const journal=await a('/api/journal',sourceForm)
 const copy={id:journal.id,version:1,path:'学习/日志/个人记录.md'}
 await b('journal',copy,404)
 await a('journal',{...copy,version:2},409)
 await a('journal',{...copy,path:'bad.canvas'},400)
 const copied=await a('journal',copy)
 const openedCopy=await a('open',{id:copied.id})
 assert.equal(openedCopy.outgoing.length,1)
 assert.equal(openedCopy.outgoing[0].kind,'image')
 assert(openedCopy.body.includes('![现场截图](../../附件/日志-'))
 assert(!openedCopy.body.includes(token))
 const beforeRepeat=(await a('list',{})).total
 await a('journal',copy,409)
 assert.equal((await a('list',{})).total,beforeRepeat)
 await a('/api/journal/'+journal.id+'/delete',{confirmId:journal.id,version:1})
 const clone=await unpack(await a('export',{id:copied.id}))
 assert.equal(clone.size,2)
 const bytes=clone.get('Idea Lab/'+openedCopy.outgoing[0].path)
 assert(bytes)
 assert.equal((await sharp(bytes).metadata()).format,'webp')
 await b('media/'+openedCopy.outgoing[0].id,undefined,404)
 console.log('✓ 个人日志及图片复制、跨账号拒绝、版本校验、重名回滚、删除原日志后独立导出')
 const link=await b('save',{path:'引用.md',body:'[[月度总结#结论|打开]]'})
 assert.equal(link.outgoing.length,0)
 const west=await b('save',{path:'西区/月度总结.md',body:'## 结论\n完成试验'})
 assert.equal((await b('open',{id:link.id})).outgoing[0].id,west.id)
 const east=await b('save',{path:'东区/月度总结.md',body:'## 结论\n复盘'})
 assert.equal((await b('open',{id:link.id})).outgoing.length,0)
 await b('save',{id:west.id,version:1,path:'西区/已归档.md',body:west.body})
 assert.equal((await b('open',{id:link.id})).outgoing[0].id,east.id)
 await b('save',{id:link.id,version:1,path:link.path,body:'移除链接'})
 assert.equal((await b('open',{id:east.id})).incoming.length,0)
 const special='views:\n  - type: cards\n    name: 资料墙\n    order: [file.name, formula.test]\n'
 const custom=await b('save',{path:'扩展视图.base',body:special})
 assert.equal((await b('table',{id:custom.id})).unsupported,true)
 assert.equal((await unpack(await b('export',{id:custom.id}))).get('Idea Lab/扩展视图.base')?.toString(),special)
 console.log('✓ 路径重名消歧、重命名与删除引用、暂不支持的 Bases 视图源文保留')
 if(process.env.KB_SAMPLE){
  const source=await readFile(process.env.KB_SAMPLE)
  const owner=await person('样例校验'),use=owner.send
  assert.equal((await use('import',form(source,'sample.zip'))).written,14)
  const idx=(await use('list',{kind:'base'})).items[0]
  assert.equal((await use('table',{id:idx.id,view:0})).items.length,7)
  assert.equal((await use('table',{id:idx.id,view:1})).items.length,2)
  const board=(await use('list',{kind:'canvas'})).items[0]
  assert.equal((await use('open',{id:board.id})).outgoing.length,6)
  const log=(await use('list',{query:'开发复盘 2026-12-27.md'})).items[0]
  assert((await use('open',{id:log.id})).outgoing.some((x:any)=>x.kind==='image'))
  const original=await unpack(source),download=await unpack(await use('export',{}))
  assert.equal(original.size,download.size)
  for(const [path,bytes] of original)assert.deepEqual(download.get(path.replace(/^.*?\//,'Idea Lab/')),bytes,path)
  console.log('✓ 原始示例库 14 个文件逐字节往返一致，两个索引分别 7 / 2 条，画板与附件均能解析')
 }
 await a('delete',{id:note.id,version:2})
 assert.equal((await a('open',{id:target.id})).incoming.length,0)
 assert.equal((await b('open',{id:hidden.id})).body,hidden.body)
 console.log('✓ 删除不影响其他账号，引用随文件更新')
}finally{
 await pool.end()
 await db.destroy()
}
