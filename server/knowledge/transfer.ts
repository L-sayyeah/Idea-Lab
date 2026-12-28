import {randomUUID} from 'node:crypto'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {crc32} from 'node:zlib'
import type {ServerResponse} from 'node:http'
import {fromBufferPromise} from 'yauzl'
import {ZipFile} from 'yazl'
import sharp from 'sharp'
import {ensure,Problem} from '../store.ts'
import {encodeWebP} from '../media.ts'
import {uuid,vault} from './store.ts'
import {analyze,batchLimit,filePath,fold,imageLimit,kindOf,mimeTypes,textLimit} from './format.ts'
import {insertFile,reindex,type Imported} from './indexing.ts'
import type {ImportSummary} from '../../src/knowledge/types.ts'

function fileParts(form:FormData){
 const files=form.getAll('file')
 ensure(files.length>0&&files.length<=600&&files.every(f=>f instanceof File),'请一次选择 1 到 600 个文件。')
 return files as File[]
}
export async function uploadImage(account:number,form:FormData){
 const files=fileParts(form)
 ensure(files.length===1&&[...form.keys()].length===1&&files[0].size>0&&files[0].size<=imageLimit,'请提交一张不超过 10 MB 的图片。')
 const bytes=await encodeWebP(files[0],3200,3200)
 const item:Imported={path:'附件/图片-'+randomUUID()+'.webp',kind:'image',bytes,mime:'image/webp'}
 return vault(account,true,async c=>{
  const result=await insertFile(c,account,item)
  // The generated name cannot already have an incoming link. Reindex when
  // the note containing the new image reference is saved.
  return result
 })
}

const supported=(path:string)=>kindOf(path)&&!path.split('/').some(s=>s.startsWith('.')||s==='__MACOSX')
function checkBytes(path:string,n:number){
 const limit=kindOf(path)==='image'?imageLimit:textLimit
 ensure(Number.isSafeInteger(n)&&n>=0&&n<=limit,'单份文本最大 512 KiB，图片最大 10 MB。',413)
}
type Part={path:string;bytes:Buffer}
async function unpack(file:File,skipped:string[]){
 const parts:Part[]=[]
 let total=0
 try{
  const zip=await fromBufferPromise(Buffer.from(await file.arrayBuffer()),{strictFileNames:true,validateEntrySizes:true})
  try{
   ensure(zip.entryCount<=1500,'压缩包条目过多，请分批导入。',413)
   for await(const entry of zip.eachEntry()){
    const name=entry.fileName
    ensure(!entry.isEncrypted()&&name.length<=700,'不支持加密或路径过长的压缩包。')
    const mode=(entry.externalFileAttributes>>>16)&0xf000
    ensure(!mode||mode===0x8000||mode===0x4000,'请移除符号链接或特殊文件。')
    if(name.endsWith('/'))continue
    if(!supported(name)){skipped.push(name);continue}
    checkBytes(name,entry.uncompressedSize)
    total+=entry.uncompressedSize
    ensure(total<=batchLimit&&parts.length<600,'每批最多 600 个文件，解压后不超过 32 MB。',413)
    const chunks:Buffer[]=[]
    let received=0
    for await(const chunk of await zip.openReadStreamPromise(entry)){
     received+=chunk.length
     ensure(received<=entry.uncompressedSize,'压缩包文件大小异常。')
     chunks.push(chunk)
    }
    const bytes=Buffer.concat(chunks)
    ensure(received===entry.uncompressedSize&&crc32(bytes)===entry.crc32,'压缩包文件校验失败。')
    parts.push({path:name,bytes})
   }
  }finally{zip.close()}
 }catch(e){if(e instanceof Problem)throw e;throw new Problem('无法读取 ZIP，请检查压缩格式、文件路径和完整性。')}
 return parts
}
async function inspect(part:Part,decode:boolean):Promise<Imported>{
 const path=filePath(part.path)
 if(kindOf(path)==='image'){
  const sharpImage=sharp(part.bytes,{limitInputPixels:64000000})
  const meta=await sharpImage.metadata().catch(()=>null)
  const mime=mimeTypes[path.split('.').at(-1)!.toLowerCase()]
  ensure(meta?.format&&mimeTypes[meta.format]===mime,'图片与扩展名不符或无法解码。')
  if(decode)await sharpImage.resize(4,4).toBuffer().catch(()=>{throw new Problem('图片文件损坏。')})
  return {kind:'image',path,bytes:part.bytes,mime}
 }
 let body
 try{body=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(part.bytes)}
 catch{throw new Problem('请使用 UTF-8 文本。')}
 return analyze(path,body)
}
export async function importVault(account:number,form:FormData,live:()=>boolean){
 ensure([...form.keys()].every(k=>['file','path','commit','strip'].includes(k))&&form.getAll('commit').length===1&&
  ['true','false'].includes(String(form.get('commit')))&&form.getAll('strip').length===1&&
  ['true','false'].includes(String(form.get('strip'))),'导入参数无效。')
 const files=fileParts(form),paths=form.getAll('path'),commit=form.get('commit')==='true'
 const skipped:string[]=[]
 let parts:Part[]=[]
 if(files.length===1&&/\.zip$/i.test(files[0].name)){
  parts=await unpack(files[0],skipped)
 }else{
  ensure(paths.length===files.length,'文件清单不完整。')
  for(const [i,f] of files.entries()){
   const path=paths[i]
   ensure(typeof path==='string'&&path.length<=700,'路径无效。')
   if(!supported(path)){skipped.push(path);continue}
   checkBytes(path,f.size)
   parts.push({path,bytes:Buffer.from(await f.arrayBuffer())})
  }
 }
 const root=parts[0]?.path.split('/')[0]+'/'
 if(form.get('strip')==='true'&&parts.length&&parts.every(p=>p.path.startsWith(root)))
  parts=parts.map(p=>({...p,path:p.path.slice(root.length)}))
 const entries:Imported[]=[],names=new Set<string>()
 for(const part of parts){
  try{
   const key=fold(part.path)
   ensure(!names.has(key),'同一批次内路径重复。')
   names.add(key)
   entries.push(await inspect(part,commit))
  }catch(e){throw new Problem(part.path.slice(0,150)+' · '+(e instanceof Problem?e.message:'文件无法读取。'))}
 }
 ensure(entries.length,'没有可导入的 Markdown、Bases、Canvas 或图片。')
 return vault(account,commit,async c=>{
  const {rows}=await c.query('SELECT key FROM lab.kb_files WHERE account=$1 AND key=ANY($2::text[])',[account,[...names]])
  const existing=new Set(rows.map(r=>r.key))
  const result:ImportSummary={skipped,files:[],conflicts:[],written:0}
  for(const f of entries){
   if(existing.has(fold(f.path))){result.conflicts.push(f.path);continue}
   result.files.push(f.path)
   if(commit){await insertFile(c,account,f);result.written++}
  }
  if(result.written)await reindex(c,account)
  ensure(live(),'登录状态已更新。',401)
  return result
 })
}

export async function exportVault(account:number,selected:unknown,res:ServerResponse,live:()=>boolean,wiki=false){
 const id=selected===undefined?null:uuid(selected)
 await vault(account,false,async c=>{
  const {rows}=await c.query(`SELECT f.id,f.path,f.kind,f.updated FROM lab.kb_files f
   WHERE f.account=$1 AND ($2::uuid IS NULL OR f.id=$2 OR (f.kind='image' AND EXISTS(
    SELECT FROM lab.kb_links l WHERE l.account=$1 AND l.src=$2 AND l.dst=f.id)))
   ORDER BY f.path`,[account,id])
  ensure(rows.length,id?'文件不存在。':'知识库还是空的。',404)
  const zip=new ZipFile()
  const output=zip.outputStream as Readable
  zip.on('error',err=>output.destroy(err))
  if(wiki)await (await import('./wikiExport.ts')).appendWiki(c,account,zip,rows,live)
  for(const file of rows){
   zip.addReadStreamLazy('Idea Lab/'+file.path,{mtime:file.updated,compress:file.kind!=='image'},cb=>{
    if(!live()||res.destroyed){output.destroy(new Error('Session ended'));return}
    c.query('SELECT body,bytes FROM lab.kb_files WHERE account=$1 AND id=$2',[account,file.id])
     .then(({rows:[entry]})=>cb(null,Readable.from(entry.bytes||Buffer.from(entry.body))))
     .catch(e=>output.destroy(e))
   })
  }
  ensure(live(),'登录状态已更新。',401)
  res.setHeader('Content-Type','application/zip')
  res.setHeader('Content-Disposition',wiki?'attachment; filename="Idea-Lab-Wiki.zip"':'attachment; filename="Idea-Lab-Vault.zip"')
  const done=pipeline(output,res,{signal:AbortSignal.timeout(120000)})
  zip.end()
  await done
 })
}
