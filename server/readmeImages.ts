import {createHash} from 'node:crypto'
import type {ServerResponse} from 'node:http'
import type {Octokit} from 'octokit'
import {ensure,pool,Problem} from './store.ts'
import {imageSources,markdownTree,repoImage,type RepoLocation} from '../src/markdownTree.ts'
import type {Readme} from '../src/integration.ts'

interface Entry {path:string;ref:string}
interface Index {images:Record<string,string>; paths:Map<string,Entry>}
interface Photo {mime:string;bytes:Buffer}
const indexes=new Map<string,Index>()
const photos=new Map<string,{photo:Photo;until:number}>()
const fetching=new Map<string,Promise<Photo>>()
const MB=1024*1024
const generations=new Map<number,number>()
export function clearReadmeCache(account:number){
 generations.set(account,(generations.get(account)||0)+1)
 for(const cache of [indexes,photos,fetching]){
  for(const key of cache.keys())if(key.startsWith(account+':'))cache.delete(key)
 }
}

function indexFor(account:number,idea:number,repo:string,loc:RepoLocation,readme:Readme){
 const key=account+':'+JSON.stringify([idea,repo,loc,readme.sha])
 const hit=indexes.get(key)
 if(hit)return hit
 const index:Index={images:Object.create(null),paths:new Map()}
 try{
  for(const src of imageSources(markdownTree(readme.body||''))){
   const entry=repoImage(src,loc)
   if(!entry)continue
   const id=createHash('sha256').update(JSON.stringify([repo,entry])).digest('hex')
   index.paths.set(id,entry)
   index.images[src]='/api/github/readme-image/'+idea+'/'+id
  }
 }catch{ /* The document remains readable even if image indexing fails. */ }
 if(indexes.size>=16)indexes.delete(indexes.keys().next().value!)
 indexes.set(key,index)
 return index
}
export async function currentDoc(account:number,idea:number){
 const query=await pool.query(`SELECT feed->>'id' AS repo,feed->>'name' AS name,feed->>'branch' AS branch,
    feed#>>'{commits,0,sha}' AS head,feed->'readme' AS readme FROM public.ideas i LEFT JOIN lab.project p ON p.idea=i.id
    WHERE i.id=$1 AND (i.account_id=$2 OR EXISTS(
     SELECT 1 FROM lab.idea_members m WHERE m.idea=i.id AND m.account=$2))`,[idea,account])
 const row=query.rows[0]
 ensure(row,'仓库关联已变化，请刷新。',404)
 const {repo,name,branch,head,readme}=row
 const index=readme?.body?indexFor(account,idea,repo,{name,branch,path:readme.path,head},readme):undefined
 return {name,branch,repo,readme,index}
}

export function imageType(data:Buffer,path:string){
 const header=data.subarray(0,12).toString('hex')
 if(header.startsWith('89504e470d0a1a0a'))return 'image/png'
 if(header.startsWith('ffd8ff'))return 'image/jpeg'
 if(/^47494638(37|39)61/.test(header))return 'image/gif'
 if(/^52494646........57454250/.test(header))return 'image/webp'
 if(/^........66747970617669(66|73)/.test(header))return 'image/avif'
 if(/\.svg$/i.test(path)&&/^(?:\s|<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE svg[^>]*>)*<svg(?:\s|>)/i.test(data.subarray(0,8192).toString()))return 'image/svg+xml'
 throw new Problem('文件不是支持的图片。',415)
}

async function readPhoto(oct:Pick<Octokit,'request'>,name:string,entry:Entry){
 const [owner,repo]=name.split('/')
 const reply=await oct.request('GET /repos/{owner}/{repo}/contents/{path}',{
  owner,repo,...entry,headers:{accept:'application/vnd.github.raw+json'},
  request:{parseSuccessResponseBody:false,redirect:'error',signal:AbortSignal.timeout(20000)}
 })
 const stream=reply.data as unknown as ReadableStream<Uint8Array>
 ensure(stream?.getReader,'暂时无法读取图片。',502)
 const reader=stream.getReader()
 const chunks:Uint8Array[]=[]
 let total=0
 try{
  while(true){
   const part=await reader.read()
   if(part.done)break
   total+=part.value.length
   ensure(total<=12*MB,'图片超过 12 MB，请到 GitHub 查看。',413)
   chunks.push(part.value)
  }
 }finally{await reader.cancel().catch(()=>{})}
 const bytes=Buffer.concat(chunks)
 return {mime:imageType(bytes,entry.path),bytes}
}

// Only a digest from the currently linked README can select a file. No
// caller-controlled URL, repository, file path or credentials reach Octokit.
export async function serveReadmeImage(account:number,idea:number,id:string,res:ServerResponse,client:()=>Promise<Pick<Octokit,'request'>>){
 const stamp=generations.get(account)
 const {name,index}=await currentDoc(account,idea)
 const path=index?.paths.get(id)
 ensure(path,'这张图片不在当前 README 中。',404)
 const key=account+':'+idea+':'+id
 const cached=photos.get(key)
 let photo=cached&&cached.until>Date.now()?cached.photo:undefined
 if(!photo){
  let pending=fetching.get(key)
  if(!pending){
   ensure(fetching.size<20,'同时加载的图片过多，请重试。',429)
   pending=client().then(oct=>readPhoto(oct,name,path)).finally(()=>{if(stamp===generations.get(account))fetching.delete(key)})
   fetching.set(key,pending)
  }
  photo=await pending
  ensure(stamp===generations.get(account),'仓库关联已变化，请刷新。',409)
  photos.set(key,{photo,until:Date.now()+600000})
  let used=0,count=0
  for(const [k,v] of [...photos].reverse()){
   used+=v.photo.bytes.length
   if(used>48*MB||++count>100)photos.delete(k)
  }
 }
 res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; sandbox")
 res.setHeader('Cross-Origin-Resource-Policy','same-origin')
 res.setHeader('Content-Type',photo.mime)
 res.setHeader('Content-Length',photo.bytes.length)
 res.end(photo.bytes)
}
