import {unified} from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import type {Root,RootContent} from 'mdast'
import {parseDocument} from 'yaml'
import {ensure,Problem} from '../store.ts'
import {refKey,wikiPattern,type FileKind} from '../../src/knowledge/types.ts'

export const mimeTypes:Record<string,string>={png:'image/png',webp:'image/webp',jpg:'image/jpeg',jpeg:'image/jpeg'}
export const textLimit=512*1024
export const imageLimit=10*1024*1024
export const batchLimit=32*1024*1024
export const fold=(s:string)=>s.normalize('NFC').toLowerCase()
export function kindOf(path:string):FileKind|undefined{
 const ext=path.split('.').at(-1)?.toLowerCase()
 if(ext==='md'||ext==='base'||ext==='canvas')return ext
 if(ext&&Object.hasOwn(mimeTypes,ext))return 'image'
}
export function filePath(raw:unknown){
 ensure(typeof raw==='string'&&raw.length<=420&&!/[\\:*?"<>|\x00-\x1f\x7f]/.test(raw),'文件路径无效，请使用 / 分隔文件夹。')
 const path=raw.normalize('NFC'),parts=path.split('/')
 ensure(parts.length<=20&&parts.every(p=>p&&p===p.trim()&&p[0]!=='.'&&!p.endsWith('.')&&
  Buffer.byteLength(p)<=240&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)),'请检查文件名，不能包含隐藏目录、保留名或上级路径。')
 return path
}
const record=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v)
function yamlObject(raw:string){
 ensure(Buffer.byteLength(raw)<=96*1024,'属性或 Bases 配置过大。')
 try{
  // Never evaluate templates, aliases, custom tags or user supplied code.
  const doc=parseDocument(raw,{schema:'core',uniqueKeys:true,strict:true})
  if(doc.errors.length||doc.warnings.length)throw new Error()
  const value=doc.toJS({maxAliasCount:0})
  if(record(value))return value
 }catch{ /* surface a bounded error, never the parser's input excerpt */ }
 throw new Problem('无法读取 YAML，请检查格式，不支持自定义标签、别名引用或重复字段。')
}
export function frontOf(raw:string){
 return /^(?:\uFEFF)?---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(raw)?.[0]||''
}
export function baseFile(body:string){
 const base=yamlObject(body)
 ensure(Array.isArray(base.views)&&base.views.length&&base.views.length<=32&&base.views.every(record),'Bases 需要 1 到 32 个有效的视图。')
 return base
}
export function viewNames(body:string){
 return baseFile(body).views.map((v:any,i:number)=>typeof v.name==='string'?v.name.slice(0,80):'视图 '+(i+1)) as string[]
}
export function canvasFile(body:string){
 let data
 try{data=JSON.parse(body)}catch{throw new Problem('画板需要有效的 JSON Canvas 文件。')}
 ensure(record(data)&&(Array.isArray(data.nodes)||Array.isArray(data.edges)),'画板缺少节点或连线。')
 const nodes=data.nodes??[],edges=data.edges??[]
 ensure(Array.isArray(nodes)&&Array.isArray(edges)&&nodes.length<=1000&&edges.length<=4000,'画板最多支持 1,000 个节点和 4,000 条连线。')
 const ids=new Set<string>()
 for(const n of nodes){
  ensure(record(n)&&typeof n.id==='string'&&n.id&&!ids.has(n.id)&&['file','text','link','group'].includes(n.type)
   &&[n.x,n.y,n.width,n.height].every(k=>Number.isSafeInteger(k)&&Math.abs(k)<=10000000)&&n.width>0&&n.height>0,
   '画板节点编号、类型、位置或尺寸无效。')
  const key=({file:'file',text:'text',link:'url',group:'label'} as Record<string,string>)[n.type]
  ensure(typeof n[key]==='string'||(n.type==='group'&&n.label===undefined),'画板节点缺少内容。')
  ids.add(n.id)
 }
 const all=new Set(ids)
 for(const e of edges){
  ensure(record(e)&&typeof e.id==='string'&&e.id&&!all.has(e.id)&&ids.has(e.fromNode)&&ids.has(e.toNode)
   &&(e.label===undefined||typeof e.label==='string'),'画板连线需要唯一编号和有效的起止节点。')
  all.add(e.id)
 }
 return nodes
}
const md=unified().use(remarkParse).use(remarkGfm)
function strings(values:unknown){
 const arr=Array.isArray(values)?values:[values]
 return arr.filter((v):v is string=>typeof v==='string'||typeof v==='number'||typeof v==='boolean').map(v=>String(v).slice(0,300)).slice(0,64)
}
export function analyze(path:string,body:unknown){
 const kind=kindOf(filePath(path))
 ensure(kind&&kind!=='image','只支持 .md、.base 和 .canvas 文件。')
 ensure(typeof body==='string'&&!body.includes('\0')&&Buffer.byteLength(body)<=textLimit,'文本文件最大 512 KiB，不能包含空字符。',413)
 const refs=new Set<string>(),tags=new Set<string>(),aliases=new Set<string>()
 const properties:Record<string,string|string[]>=Object.create(null)
 const ref=(s:string,wiki:boolean)=>{
  const key=refKey(s,wiki)
  if(key&&key.length<=460)refs.add(key)
 }
 const scan=(line:string,inlineTags=false)=>{
  for(const m of line.matchAll(wikiPattern))ref(m[2],true)
  if(inlineTags)for(const m of line.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]{1,64})(?=\s|$|[，。,.!！])/gu)){
   if(!/^\d+$/.test(m[1])&&tags.size<64)tags.add(m[1])
  }
 }
 if(kind==='canvas'){
  for(const n of canvasFile(body)){
   if(n.type==='file')ref(n.file,true)
   if(n.type==='text')scan(n.text)
  }
 }else if(kind==='base')baseFile(body)
 else{
  const front=frontOf(body)
  if(front){
   // Keep arbitrary frontmatter verbatim, even if it cannot be indexed.
   let values:Record<string,unknown>={}
   try{values=yamlObject(front.split(/\r?\n/).slice(1).join('\n').replace(/---[ \t]*\n?$/,''))}catch{}
   for(const [k,v] of Object.entries(values).slice(0,96)){
    const items=strings(v)
    if(!items.length||k.length>80)continue
    properties[k]=Array.isArray(v)?items:items[0]
    if(k==='aliases'||k==='alias')for(const item of items)if(item.trim())aliases.add(item.trim())
    if(k==='tags'||k==='tag')for(const item of items)if(item.trim())tags.add(item.trim().replace(/^#/,''))
    for(const item of items)scan(item)
   }
  }
  const visit=(node:Root|RootContent,depth=0)=>{
   if(depth>64)return
   if(node.type==='text')scan(node.value,true)
   if(node.type==='link'||node.type==='image'||node.type==='definition')ref(node.url,false)
   if('children' in node&&node.type!=='link'&&node.type!=='linkReference')for(const child of node.children)visit(child,depth+1)
  }
  try{visit(md.parse(body.slice(front.length)))}catch{throw new Problem('笔记结构过于复杂，无法建立索引。')}
 }
 ensure(refs.size<=1200,'一个文件最多支持 1,200 个不同的引用。')
 return {path,kind,body,refs:[...refs],tags:[...tags],aliases:[...aliases],properties}
}
