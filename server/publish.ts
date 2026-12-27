import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {cp,writeFile,readFile,rename,rm,mkdir,mkdtemp,access} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import sharp from 'sharp'
import {coverPath} from '../src/art.ts'
import {readCover} from './covers.ts'
import {ownAsset,ensure,clean,link,list,update,Problem} from './store.ts'
const run=promisify(execFile)
const root='data/site'
const ptr=root+'/current'
const active=async()=>readFile(ptr,'utf8').then(v=>v.trim()).catch(()=>'')
async function point(id:string){
 const p=ptr+'-'+randomUUID()
 await writeFile(p,id)
 await rename(p,ptr)
}
async function compile(changed?:any,replace?:any,coverAsset?:any){
 const id=randomUUID(),previous=await active(),dir=join(root,id)
 const rows=await list('ideas',{snapshot:{exists:true}})
 if(changed&&!rows.some(row=>row.id===changed.id))rows.push(changed)
 const entries=rows.map(row=>row.id===changed?.id?replace:row.snapshot).filter(Boolean)
 entries.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt))
 const stage=await mkdtemp(join(tmpdir(),'idea-publish-'))
 try {
  await writeFile(join(stage,'works.json'),JSON.stringify(entries))
  await run(process.execPath,['gallery/build.ts',stage],{timeout:120000,env:{NODE_ENV:'production',HOME:tmpdir(),PATH:process.env.PATH,ASTRO_TELEMETRY_DISABLED:'1'}})
  await cp(join(stage,'dist'),dir,{recursive:true})
  await cp('public/art',join(dir,'art'),{recursive:true})
  await mkdir(join(dir,'media'),{recursive:true})
  for(const work of entries){
   if(work.cover.startsWith('/media/')){
    if(work===replace&&Buffer.isBuffer(coverAsset)){
      await writeFile(dir+work.cover,coverAsset)
    }else if(work===replace&&coverAsset){
      await sharp(join('data/uploads',coverAsset.diskName),{limitInputPixels:64000000}).rotate().resize({width:1800,height:1440,fit:'inside',withoutEnlargement:true}).webp({quality:87}).toFile(dir+work.cover)
    }else{
      await cp(root+'/'+previous+work.cover,dir+work.cover)
    }
   }
   await access(dir+work.cover)
   await access(join(dir,'works',work.slug,'index.html'))
  }
  await access(dir+'/index.html')
  await point(id)
  return {id,previous}
 }catch(e){
  await rm(dir,{recursive:true,force:true}).catch(()=>{})
  console.error('Publication failed',e)
  throw new Problem('无法生成静态作品集，已保留线上版本。请检查封面或稍后重试。',500)
 }finally{
  await rm(stage,{recursive:true,force:true}).catch(()=>{})
 }
}
async function retire(id:string){
 if(/^[0-9a-f-]{36}$/.test(id))await rm(join(root,id),{recursive:true,force:true}).catch(()=>{})
}
export async function bootstrapSite(){
 await mkdir(root,{recursive:true})
 const id=await active()
 if(!id||!await access(root+'/'+id+'/art/atlas/eclipse.webp').then(()=>true,()=>false)||!await access(root+'/'+id+'/index.html').then(()=>true,()=>false))await compile()
}
export async function showcase(row:any,data:any,publishing:boolean){
 const action=data.action
 ensure(['save','publish','withdraw'].includes(action),'操作不支持。')
 ensure(action!=='publish'||publishing,'账号未开通作品集发布权限。',403)
 let shared=row.shared,snapshot=null,asset=null
 if(action==='withdraw'){
   ensure(row.snapshot,'作品尚未发布。')
 }else{
   ensure(action==='save'||(row.stage==='verified'&&!row.archived),'请先完成验证并恢复归档。')
   const cover=data.cover??null
   if(cover!==null){
    ensure(Number.isSafeInteger(cover),'请重新选择封面。')
    asset=await ownAsset(row.accountId,cover)
    ensure(asset.ideaId===row.id&&['image/jpeg','image/png','image/webp'].includes(asset.mimeType),'封面必须是本创意下的 JPEG、PNG 或 WebP 图片。')
   }
   shared={title:clean(data.title,100,true),intro:clean(data.intro,250,action==='publish'),body:clean(data.body),demo:link(data.demo),source:link(data.source),cover,slug:row.shared?.slug||randomUUID()}
   if(action==='save')return update(row,{shared})
   if(cover===null&&row.art<0)asset=await readCover(row.accountId,row.id,-row.art)
   snapshot={...shared,cover:asset?'/media/'+randomUUID()+'.webp':coverPath(row.art,row.id),publishedAt:new Date().toISOString()}
 }
 const {id,previous}=await compile(row,snapshot,asset)
 try{await update(row,{shared,snapshot})}
 catch(e){await point(previous);await retire(id);throw e}
 await retire(previous)
}

