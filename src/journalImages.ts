import type {Root,Element} from 'hast'
import {markdownTree} from './markdownTree.ts'

export const imageCountLimit=6
export const imageSizeLimit=10*1024*1024
export const imageBatchLimit=24*1024*1024
const prefix='/api/journal-images/'
export const journalImagePath=(token:string)=>prefix+token
export const journalImageToken=(src:string)=>/^\/api\/journal-images\/([a-f0-9]{32})$/.exec(src)?.[1]

// Use the same Markdown parser as the reader. A code sample or a regular link
// must never keep an attachment alive or count towards the image limit.
const skip=new Set(['script','style','iframe','frame','embed','object','noscript','template','svg','math','textarea','title','button','select','audio','video','canvas','form','pre'])
type Ref={token:string;start:number;end:number}
function scan(body:string,positions=false){
 const tokens=new Set<string>(),refs:Ref[]=[]
 // Character references in HTML and escaped Markdown can encode parts of a path.
 if(!body.includes(prefix)&&!(/[!<]/.test(body)&&/[&\\]/.test(body)))return {tokens,refs}
 function visit(parent:Root|Element,depth:number){
  if(depth>48)return
  for(const node of parent.children){
   if(node.type!=='element'||skip.has(node.tagName))continue
   if(node.tagName!=='img'){visit(node,depth+1);continue}
   const src=node.properties.src
   const token=typeof src==='string'&&journalImageToken(src.trim())
   if(!token)continue
   tokens.add(token)
   const start=node.position?.start.offset,end=node.position?.end.offset
   if(start!=null&&end!=null&&start>=0&&end>start&&end<=body.length)refs.push({token,start,end})
  }
 }
 // The HTML pass drops source offsets. When removing a thumbnail, locate
 // only Markdown image syntax in the original tree, never surrounding text.
 visit(markdownTree(body,{sourcePositions:positions}),1)
 return {tokens,refs}
}
export const journalImageTokens=(body:string):string[]=>[...scan(body).tokens]
export const journalImageRefs=(body:string):Ref[]=>scan(body,true).refs.sort((a,b)=>a.start-b.start)
