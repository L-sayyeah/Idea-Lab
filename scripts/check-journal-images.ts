import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import sharp from 'sharp'
import {connect,db,pool} from '../server/store.ts'

// Run inside an isolated test app after its HTTP server has started.
assert.equal(process.env.JOURNAL_IMAGES_TEST,'isolated')
const database=new URL(process.env.DATABASE_URL!)
assert.ok(database.hostname!=='db'||database.pathname!=='/idealab','Use a disposable test database.')
const origin='http://127.0.0.1:4310'
const journal='/api/journal'
const at=new Date().toISOString()
function client(){
 let cookie='',binding=''
 return async(path:string,data?:object,status=200)=>{
  const headers=new Headers({cookie,origin,'X-Idea-Session':binding})
  if(!(data instanceof FormData))headers.set('Content-Type','application/json')
  const res=await fetch(origin+path,{method:data?'POST':'GET',headers,
   body:data instanceof FormData?data:JSON.stringify(data)})
  const error=res.ok?'':await res.text()
  assert.equal(res.status,status,path+' '+res.status+' '+error)
  if(!res.ok)return
  cookie=res.headers.get('set-cookie')?.split(';')[0]??cookie
  binding=res.headers.get('X-Idea-Session')??binding
  if(path.startsWith('/api/journal-images/')){
   assert.equal(res.headers.get('Content-Type'),'image/webp')
   assert.equal(res.headers.get('Cache-Control'),'no-store')
   return Buffer.from(await res.arrayBuffer())
  }
  return res.json()
 }
}
async function person(name:string){
 const login={email:randomUUID()+'@example.invalid',password:randomUUID()}
 const user=await db.create({collection:'users',data:{...login,name,role:'member'}})
 const request=client()
 await request('/api/login',login)
 return {request,id:user.id}
}
const image=()=>sharp({create:{width:32,height:16,channels:3,background:'#234567'}})
const jpeg=await image().withMetadata({orientation:6}).jpeg().toBuffer()
const png=await image().png().toBuffer()
const webp=await image().webp().toBuffer()
const token=()=>randomBytes(16).toString('hex')
const url=(key:string)=>'/api/journal-images/'+key
const markdown=(key:string)=>'![开发截图]('+url(key)+')'
const file=(key:string,bytes=jpeg,type='image/jpeg')=>new File([new Uint8Array(bytes)],key,{type})
function form(data:object,...images:File[]){
 const upload=new FormData()
 upload.append('data',JSON.stringify(data))
 for(const f of images)upload.append('images',f)
 return upload
}
const count=async(keys:string[])=>(await pool.query(
 'SELECT token FROM lab.journal_images WHERE token=ANY($1::text[])',[keys])).rowCount

await connect()
try{
 const {request:owner}=await person('日志负责人')
 const {request:editor,id:member}=await person('日志共创者')
 const {request:viewer,id:observer}=await person('日志观察者')
 const {request:other}=await person('项目外用户')
 const a=token(),b=token(),c=token()
 const one={at,body:markdown(a)}
 const duplicate=form(one,file(a))
 duplicate.append('data','{}')
 await owner(journal,duplicate,400)
 await owner(journal,form({...one,author:member},file(a)),400)
 await owner(journal,form(one,file(a+'.jpg')),400)
 await owner(journal,form(one,file(a),file(a)),400)
 await owner(journal,form(one,file(a,Buffer.from('broken'))),400)
 await owner(journal,form(one,file(a,await image().gif().toBuffer(),'image/png')),400)
 await owner(journal,form({at,body:'未引用图片'},file(a)),400)
 await owner(journal,form({at,body:'~~~md\n'+markdown(a)+'\n~~~'},file(a)),400)
 await owner(journal,one,400)
 const MiB=1024*1024
 // Pad valid JPEGs so both failures specifically exercise byte limits.
 const padded=(key:string,size:number)=>new File([new Uint8Array(jpeg),new Uint8Array(size-jpeg.length)],key,{type:'image/jpeg'})
 await owner(journal,form(one,padded(a,10*MiB+1)),400)
 await owner(journal,form({at,body:[a,b,c].map(markdown).join('\n')},
  padded(a,8*MiB),padded(b,8*MiB),padded(c,8*MiB+1)),400)
 assert.equal(await count([a,b,c]),0)
 assert.equal((await owner(journal+'?scope=personal')).entries.length,0)
 console.log('通过 · 表单、伪造格式、正文引用、单张及合计大小校验')

 const body=[a,b,a].map(markdown).join('\n\n')
 const {id}=await owner(journal,form({at,body},file(a),file(b,png,'image/png')))
 const route=journal+'/'+id
 assert.equal((await owner(journal+'?scope=personal')).entries[0].body,body)
 assert.equal(await count([a,b]),2)
 const original=await owner(url(a))
 const meta=await sharp(original).metadata()
 assert.equal(meta.format,'webp')
 assert.equal(meta.exif,undefined)
 assert.deepEqual([meta.width,meta.height],[16,32])
 assert.equal((await sharp(await owner(url(b))).metadata()).format,'webp')
 await client()(url(a),undefined,401)
 await editor(url(a),undefined,404)
 await editor(journal,one,400)
 await owner(journal,one,400)
 await other(journal,form(one,file(a)),400)
 await editor(route,form({at,body:markdown(c),version:1},file(c)),404)
 await owner(route,{at,body:'保留图片\n'+body,version:1})
 await owner(route,form({at,body:markdown(c),version:1},file(c)),409)
 await owner(route,form({at,body:markdown(c)+markdown(token()),version:2},file(c)),400)
 assert.equal(await count([c]),0)
 assert.deepEqual(await owner(url(a)),original)
 await owner(route,form({at,body:markdown(a)+'\n'+markdown(c),version:2},file(c,webp,'image/webp')))
 assert.deepEqual(await owner(url(a)),original)
 await owner(url(b),undefined,404)
 await owner(url(c))
 await owner(route,{at,body:'仅保留文字',version:3})
 assert.equal(await count([a,b,c]),0)
 await owner(route,{at,body:markdown(a),version:4},400)
 await owner(route+'/delete',{confirmId:id,version:4})
 console.log('通过 · 私有读取、转码与 EXIF、跨日志引用、过期编辑、失败回滚及增删保留')

 const keys=Array.from({length:7},token)
 const six=keys.slice(0,6)
 const full=await owner(journal,form({at,body:[...six,six[0]].map(markdown).join('\n')},...six.map(k=>file(k))))
 const fullPath=journal+'/'+full.id
 await owner(fullPath,form({at,version:1,body:keys.map(markdown).join('\n')},file(keys[6])),400)
 assert.equal(await count(keys),6)
 await owner(fullPath,form({at,version:1,body:keys.slice(1).map(markdown).join('\n')},file(keys[6])))
 assert.equal(await count(keys),6)
 await owner(url(keys[0]),undefined,404)
 await owner(fullPath+'/delete',{confirmId:full.id,version:2})
 assert.equal(await count(keys),0)
 console.log('通过 · 新旧图片合计上限、重复引用、满额替换与删除清理')

 const project=await owner('/api/ideas',{description:'开发日志图片权限'})
 const idea=project.id,feed=journal+'?idea='+idea
 await pool.query("INSERT INTO lab.idea_members(idea,account,access) VALUES($1,$2,'editor'),($1,$3,'viewer')",[idea,member,observer])
 const shared=token(),contribution=token(),privateNote=token()
 const note={idea,at,body:markdown(shared)}
 const entry=await owner(journal,form(note,file(shared)))
 const path=journal+'/'+entry.id
 await editor(url(shared),undefined,404)
 await owner(path,{...note,team:true,version:1})
 await editor(url(shared))
 await viewer(url(shared))
 await other(url(shared),undefined,404)
 await viewer(journal,form({idea,at,team:true,body:markdown(contribution)},file(contribution)),403)
 await editor(journal,{...note,team:true},400)
 await owner(path,{...note,team:false,version:2})
 await editor(url(shared),undefined,404)
 await viewer(url(shared),undefined,404)
 await owner(url(shared))
 await editor(journal,form({idea,at,team:true,body:markdown(contribution)},file(contribution)))
 await owner(url(contribution))
 await viewer(url(contribution))
 await owner('/api/team',{action:'remove',id:idea,member:observer})
 await viewer(url(contribution),undefined,404)
 console.log('通过 · 项目日志可见性切换、共创者上传、观察者只读、成员移除即时撤权')

 // A failed multipart request must not consume the draft or leave orphaned images.
 const repo={id:123,name:'example/isolated',branch:'main',private:true,commits:[],branches:{items:[],more:false}}
 await pool.query('INSERT INTO lab.project(idea,feed) VALUES($1,$2)',[idea,repo])
 const draftToken=randomUUID()
 await pool.query(`INSERT INTO lab.daily_drafts(idea,repo_id,day,at,token,notes,versions,body)
  VALUES($1,$2,$3,$4,$5,'[]','[]','待确认草稿')`,[idea,repo.id,at.slice(0,10),at,draftToken])
 const [draft]=(await owner(feed)).drafts
 const save={action:'save',id:draft.id,token:draftToken,at,body:markdown(privateNote)}
 await editor('/api/drafts',form(save,file(privateNote)),409)
 await owner('/api/drafts',form({...save,token:randomUUID()},file(privateNote)),409)
 await owner('/api/drafts',form({...save,body:save.body+markdown(contribution)},file(privateNote)),400)
 assert.equal((await owner(feed)).drafts[0].token,draftToken)
 assert.equal(await count([privateNote]),0)
 await owner('/api/drafts',form(save,file(privateNote)))
 const saved=await owner(feed)
 assert.equal(saved.drafts.length,0)
 assert.equal(saved.entries.filter((e:{body:string})=>e.body===save.body).length,1)
 await owner(url(privateNote))
 await editor(url(privateNote),undefined,404)
 const retry=token()
 await owner('/api/drafts',form({...save,body:markdown(retry)},file(retry)),409)
 assert.equal(await count([retry]),0)
 const latest=(await owner('/api/ideas')).find((i:{id:number})=>i.id===idea)
 await owner('/api/ideas/'+idea+'/delete',{confirmId:idea,expected:latest.updatedAt})
 await editor(url(contribution))
 await owner(url(contribution),undefined,404)
 await owner(url(privateNote))
 assert.ok((await editor(journal+'?scope=personal')).entries.some((e:{body:string})=>e.body===markdown(contribution)))
 console.log('通过 · 草稿原子确认与重复提交、删除项目后日志及图片归原作者')
}finally{
 await pool.end()
 await db.destroy()
}
