import {unified} from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import {toHast} from 'mdast-util-to-hast'
import {raw} from 'hast-util-raw'
import type {Root,Element,RootContent} from 'hast'

const parser=unified().use(remarkParse).use(remarkGfm)
// The tree is data only. React reconstructs allowed elements and properties.
// Never serialize raw nodes back to the DOM.
export function markdownTree(text:string,options?:{sourcePositions:boolean}):Root{
 const tree=toHast(parser.parse(text),{allowDangerousHtml:true,footnoteLabel:'注释'})
 // The raw HTML pass drops offsets needed to edit the original Markdown.
 return options?.sourcePositions?tree as Root:raw(tree) as Root
}
export function plainText(node:RootContent|Root):string{
 return node.type==='text'?node.value:'children' in node?node.children.map(plainText).join(''):''
}
export function imageSources(tree:Root){
 const found=new Set<string>()
 function visit(node:Element|Root,depth:number){
  if(depth>48)return
  for(const n of node.children){
   if(n.type!=='element'||['script','style','iframe','object','svg','template','noscript'].includes(n.tagName))continue
   if(n.tagName==='img'&&typeof n.properties.src==='string')found.add(n.properties.src)
   else visit(n,depth+1)
  }
 }
 visit(tree,0)
 return found
}
export interface RepoLocation {name:string;branch:string;path:string;head?:string}
export function safeURL(input:string,base?:string){
 try{
  const url=new URL(input,base)
  if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password)return url
 }catch{}
}
export const encodePath=(path:string)=>path.split('/').map(encodeURIComponent).join('/')
export function fileURL(repo:RepoLocation,path=repo.path){
 return 'https://github.com/'+repo.name+'/blob/'+encodeURIComponent(repo.branch)+'/'+encodePath(path)
}
function segments(path:string){
 try{
  const parts=path.split('/').map(decodeURIComponent)
  if(parts.some(s=>/[\\/\x00-\x1f\x7f]/.test(s)))return
  return parts
 }catch{return}
}
function relativeFile(input:string,repo:RepoLocation){
 if(!input||/^[a-z][\w+.-]*:|^\/\/|\\|[\u0000-\u001f]/i.test(input))return
 const rawPath=input.split(/[?#]/,1)[0]
 const parts=segments(rawPath)
 if(!parts||!rawPath)return
 const stack=rawPath.startsWith('/')?[]:repo.path.split('/').slice(0,-1)
 for(const part of parts){
  if(!part||part==='.')continue
  if(part==='..'){
   if(!stack.length)return
   stack.pop()
  }else stack.push(part)
 }
 return stack.join('/')
}
export function docLink(input:string,repo?:RepoLocation){
 if(!repo||/^[a-z][\w+.-]*:|^\/\//i.test(input))return safeURL(input,repo?fileURL(repo):undefined)?.href
 const path=relativeFile(input,repo)
 if(path===undefined)return
 const file=fileURL(repo,path)
 return (input.split(/[?#]/,1)[0].endsWith('/')?file.replace('/blob/','/tree/'):file)+input.slice(input.split(/[?#]/,1)[0].length)
}
// Only same-repository references can be read with the installation's credentials.
export function repoImage(src:string,repo:RepoLocation){
 let path=relativeFile(src,repo)
 let ref=repo.head||repo.branch
 if(!path){
  const url=safeURL(src)
  if(!url||url.protocol!=='https:'||!['github.com','raw.githubusercontent.com'].includes(url.host))return
  const parts=segments(url.pathname.slice(1))
  if(!parts||parts.slice(0,2).join('/').toLowerCase()!==repo.name.toLowerCase())return
  parts.splice(0,2)
  if(url.host==='github.com'&&!['raw','blob'].includes(parts.shift()||''))return
  if(parts[0]==='refs'&&parts[1]==='heads')parts.splice(0,2)
  const rest=parts.join('/')
  if(rest.startsWith(repo.branch+'/'))path=rest.slice(repo.branch.length+1)
  else {
   const other=parts.shift()
   if(!other||!(/^[a-f0-9]{40}$/i.test(other)))return
   ref=other
   path=parts.join('/')
  }
 }
 if(!path||path.length>1024||path.split('/').some(p=>!p||p==='.'||p==='..')||
    !/\.(?:avif|gif|jpe?g|png|webp|svg)$/i.test(path))return
 return {path,ref}
}
