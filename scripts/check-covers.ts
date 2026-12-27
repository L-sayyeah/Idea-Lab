import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import sharp from 'sharp'
import {connect,db,pool} from '../server/store.ts'
import {coverPath,presets} from '../src/art.ts'

// Run inside the isolated test app after startup. This exercises its local
// publication directory and must never target the workspace database.
assert.equal(process.env.COVER_TEST,'isolated')
const database=new URL(process.env.DATABASE_URL!)
assert.ok(database.hostname!=='db'||database.pathname!=='/idealab')
const origin='http://127.0.0.1:4310'
function client(){
 let cookie='',binding=''
 return async(path:string,body?:object,expected=200)=>{
  const headers=new Headers({cookie,origin,'X-Idea-Session':binding})
  if(!(body instanceof FormData))headers.set('Content-Type','application/json')
  const response=await fetch(origin+path,{method:body?'POST':'GET',headers,body:body instanceof FormData?body:JSON.stringify(body)})
  assert.equal(response.status,expected,path+' '+response.status+' '+(!response.ok?await response.text():''))
  cookie=response.headers.get('set-cookie')?.split(';')[0]??cookie
  binding=response.headers.get('X-Idea-Session')??binding
  if(!response.ok)return
  if(response.headers.get('Content-Type')==='image/webp'){
   assert.equal(response.headers.get('Cache-Control'),'no-store')
   return Buffer.from(await response.arrayBuffer())
  }
  return response.json()
 }
}
const jpeg=await sharp({create:{width:20,height:30,channels:3,background:'#232323'}})
 .withMetadata({orientation:6}).jpeg().toBuffer()
function upload(data:object,image:Uint8Array=jpeg){
 const form=new FormData()
 form.append('data',JSON.stringify(data))
 form.append('cover',new File([new Uint8Array(image)],'test.jpg',{type:'image/jpeg'}))
 return form
}
async function person(name:string,publish=false){
 const login={email:randomUUID()+'@example.invalid',password:randomUUID()}
 const user=await db.create({collection:'users',data:{...login,name,role:'member'}})
 if(publish)await pool.query('UPDATE lab.account_policy SET publishing=true WHERE account=$1',[user.id])
 const request=client()
 await request('/api/login',login)
 return {request,login,id:user.id}
}

await connect()
try{
 const {request:owner,login}=await person('封面测试负责人',true)
 const {request:guest,id:member}=await person('封面测试共创者')
 await owner('/api/appearance',{style:'unknown'},400)
 await owner('/api/appearance',{style:'mono'})
 assert.equal((await owner('/api/session')).user.style,'mono')
 assert.equal((await client()('/api/login',login)).style,'mono')
 assert.equal((await guest('/api/session')).user.style,'studio')
 for(let art=0;art<6;art++)for(const id of [1,2])assert.equal(coverPath(art,id),'/art/atlas/'+art+'-'+id%2+'.webp')
 const paths=new Set(presets.map(p=>coverPath(p.art,1)))
 assert.equal(paths.size,12)
 for(const path of paths)assert.ok((await readFile('public'+path)).length)
 console.log('通过 · 风格按账号保存，旧创意构图未变，12 张预设可读')

 const info={description:'自定义封面',tags:['测试']}
 await owner('/api/ideas',{...info,art:18},400)
 await owner('/api/ideas',upload({...info,art:11}),400)
 await owner('/api/ideas',upload(info,Buffer.from('invalid')),400)
 await owner('/api/ideas',upload(info,new Uint8Array(10*1024*1024+1)),400)
 const duplicate=upload(info)
 duplicate.append('data','{}')
 await owner('/api/ideas',duplicate,400)
 assert.deepEqual(await owner('/api/ideas'),[])

 const first=await owner('/api/ideas',upload(info))
 const {id,art}=first,path='/api/ideas/'+id,cover=coverPath(art,id)
 assert.ok(art<0)
 assert.equal(first.title,info.description)
 assert.deepEqual(first.tags,info.tags)
 assert.deepEqual(first.experiments,[])
 assert.equal((await owner(path+'/versions')).length,1)
 const bytes=await owner(cover)
 const meta=await sharp(bytes).metadata()
 assert.equal(meta.format,'webp')
 assert.equal(meta.exif,undefined)
 assert.deepEqual([meta.width,meta.height],[30,20])
 await client()(cover,undefined,401)
 await guest(cover,undefined,404)
 await guest('/api/ideas',{...info,art},400)
 const other=await guest('/api/ideas',{...info,art:17})
 assert.equal(other.art,17)
 await guest('/api/ideas/'+other.id,{art},400)
 await guest(coverPath(art,other.id),undefined,404)
 await pool.query("INSERT INTO lab.idea_members(idea,account,access) VALUES($1,$2,'editor')",[id,member])
 assert.deepEqual(await guest(cover),bytes)
 await guest(path,upload(info),404)
 await owner(path,{title:'改名',art})
 const changed=await owner(path,upload({title:'更换',tags:[],stage:'verified'}))
 assert.ok(changed.art<0&&changed.art!==art)
 assert.equal(changed.description,info.description)
 assert.deepEqual(changed.tags,[])
 assert.equal(changed.stage,'verified')
 await guest(cover,undefined,404)
 assert.deepEqual(await owner(cover),bytes)
 assert.deepEqual(await guest(coverPath(changed.art,id)),bytes)
 await owner(path,{art:6})
 const versions=await owner(path+'/versions')
 const restored=await owner(path+'/restore',{version:versions.at(-1).id,expected:versions[0].id})
 assert.equal(restored.art,art)
 assert.deepEqual(await guest(cover),bytes)
 await owner('/api/team',{action:'remove',id,member})
 await guest(cover,undefined,404)
 console.log('通过 · 新建与替换、输入校验、成员访问、历史恢复、撤销权限')

 await owner(path,{stage:'verified'})
 const fields={title:'封面测试',intro:'展示自选封面',cover:null}
 const snapshot=async()=>(await pool.query('SELECT snapshot FROM public.ideas WHERE id=$1',[id])).rows[0].snapshot
 await owner(path+'/showcase',{action:'save',...fields})
 assert.equal(await snapshot(),null)
 await owner(path+'/showcase',{action:'publish',...fields})
 const published=(await snapshot()).cover
 assert.match(published,/^\/media\/[a-f0-9-]+\.webp$/)
 const live='data/site/'+(await readFile('data/site/current','utf8')).trim()
 assert.deepEqual(await readFile(live+published),bytes)
 await owner(path,{art:17})
 assert.equal((await snapshot()).cover,published)
 const withdrawn=await owner(path+'/showcase',{action:'withdraw'})
 await owner(path+'/delete',{confirmId:id,expected:withdrawn.updatedAt})
 assert.equal((await pool.query('SELECT 1 FROM lab.idea_covers WHERE idea=$1',[id])).rowCount,0)
 await owner(cover,undefined,404)
 await guest('/api/ideas/'+other.id+'/delete',{confirmId:other.id,expected:other.updatedAt})
 console.log('通过 · 作品草稿、发布快照隔离、撤下、删除后清理历史图片')
}finally{
 await pool.end()
 await db.destroy()
}
