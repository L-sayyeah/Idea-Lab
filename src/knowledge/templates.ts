import {titleOf,type Note,type FileRef} from './types'
import type {Draft} from './Editor'

const index=`filters:
  and:
    - 'file.ext == "md"'
properties:
  file.name:
    displayName: 笔记
  file.folder:
    displayName: 文件夹
  file.tags:
    displayName: 标签
  file.mtime:
    displayName: 更新日期
views:
  - type: table
    name: 全部笔记
    order:
      - file.name
      - file.folder
      - file.tags
      - file.mtime
`
function board(center:Note|null,files:FileRef[]){
 const known=center?[center,...center.outgoing,...center.incoming]:files
 const items=[...new Map(known.map(item=>[item.id,item])).values()].filter(f=>f.kind==='md'||f.kind==='image').slice(0,13)
 const group=items.length<=1?1:Math.ceil((items.length-1)/2)
 const nodes=items.map((f,i)=>({
  id:'file-'+(i+1),type:'file',file:f.path,width:240,height:130,
  x:i?(i%2?0:760):380,y:i?Math.floor((i-1)/2)*190:(group-1)*95
 }))
 const edges=center&&items[0]?.id===center.id?items.slice(1).map((f,i)=>{
  const out=center.outgoing.some(r=>r.id===f.id)
  return {id:'edge-'+(i+1),fromNode:out?nodes[0].id:nodes[i+1].id,toNode:out?nodes[i+1].id:nodes[0].id}
 }):[]
 if(!nodes.length)return JSON.stringify({nodes:[{id:'idea',type:'text',x:0,y:0,width:300,height:140,text:'我的第一张画板'}],edges},null,2)
 return JSON.stringify({nodes,edges},null,2)
}
export function template(kind:Draft['kind'],file:Note|null,items:FileRef[]):Draft{
 if(kind==='base')return {kind,name:'知识索引',body:index}
 if(kind==='canvas'){
  const center=file&&['md','image'].includes(file.kind)?file:null
  return {kind,name:center?titleOf(center.path)+' · 关系画板':'知识画板',body:board(center,items)}
 }
 return {kind,name:'',body:''}
}
