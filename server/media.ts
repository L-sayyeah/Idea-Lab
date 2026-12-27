import {writeFile,readFile,unlink} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {basename} from 'node:path'
import sharp from 'sharp'
import {clean,link,safeAsset,ensure,db,pool,ownAsset,update,Problem} from './store.ts'
import type {ServerResponse} from 'node:http'
const formats:Record<string,string>={jpeg:'image/jpeg',png:'image/png',webp:'image/webp'}

// Accept the decoded format only. Orientation is applied before resizing and
// only the re-encoded pixels are stored, without camera or location metadata.
export async function encodeWebP(file:File,width:number,height:number){
 const image=sharp(Buffer.from(await file.arrayBuffer()),{limitInputPixels:64000000})
 const meta=await image.metadata().catch(()=>null)
 ensure(meta?.format&&Object.hasOwn(formats,meta.format),'请使用有效的 JPEG、PNG 或 WebP 图片，最多 6400 万像素。')
 return image.rotate().resize({width,height,fit:'inside',withoutEnlargement:true})
  .webp({quality:87}).toBuffer().catch(()=>{throw new Problem('无法读取图片，请换一张重试。')})
}

export async function practice(row:any,form:FormData,author:number){
 const shared=form.get('team')==='true'
 ensure(author===row.accountId||shared,'共创实践需要选择项目可见。',403)
 const method=clean(form.get('method'),10000,true)
 const result=clean(form.get('result'),10000,true)
 const next=clean(form.get('next')),url=link(form.get('link'))
 const files=form.getAll('files')
 ensure(files.length<=6,'一次最多上传 6 个文件。')
 const assets:any[]=[]
 let saved=false
 try{
  for(const f of files){
   ensure(f instanceof File&&f.size>0&&f.size<=50*1024*1024,'文件不能为空，单个文件不能超过 50 MB。')
   const buffer=Buffer.from(await f.arrayBuffer())
   const diskName=randomUUID()
   const filename=clean(basename(f.name.replaceAll('\\','/')),240,true)
   const metadata=await sharp(buffer,{limitInputPixels:64000000}).metadata().catch(()=>null)
   const mimeType=formats[metadata?.format||'']||'application/octet-stream'
   await writeFile('data/uploads/'+diskName,buffer,{flag:'wx'})
   try{assets.push(await db.create({collection:'assets',data:{filename,ideaId:row.id,diskName,mimeType,filesize:f.size}}))}
   catch(e){await unlink('data/uploads/'+diskName).catch(()=>{});throw e}
  }
  const experiment=await db.create({collection:'experiments',data:{ideaId:row.id,method,result,next,link:url,assets:assets.map(safeAsset)}})
  try{await pool.query('INSERT INTO lab.team_practices(experiment,author,shared) VALUES($1,$2,$3)',[experiment.id,author,shared])}
  catch(e){await db.delete({collection:'experiments',id:experiment.id});throw e}
  saved=true
  await update(row,{stage:row.stage==='pending'?'active':row.stage})
 }catch(e){
   if(!saved)for(const a of assets){
    await db.delete({collection:'assets',id:a.id}).catch(()=>{})
    await unlink('data/uploads/'+a.diskName).catch(()=>{})
   }
   throw e
 }
}
export async function download(account:number,id:number,res:ServerResponse){
 const asset=await ownAsset(account,id)
 const bytes=await readFile('data/uploads/'+asset.diskName)
 const mode=Object.values(formats).includes(asset.mimeType)?'inline':'attachment'
 res.writeHead(200,{'Content-Disposition':mode+"; filename*=UTF-8''"+encodeURIComponent(asset.filename).replaceAll("'","%27"),'Content-Type':asset.mimeType,'Content-Security-Policy':"default-src 'none'; sandbox"})
 res.end(bytes)
}

