import type {PoolClient} from 'pg'
import {ensure} from '../store.ts'
import {baseFile} from './format.ts'
import {pageNumber,plugin,uuid} from './store.ts'
import type {TableView} from '../../src/knowledge/types.ts'

// Compile only this small, literal subset of Bases. Unknown syntax can be read
// and exported verbatim. Never interpret an Obsidian expression as SQL or JS.
const fileColumns:Record<string,string>={
 'file.name':`regexp_replace(regexp_replace(path,'^.*/',''),'\\.[^.]+$','')`,
 'file.path':'path','file.folder':`CASE WHEN strpos(path,'/')>0 THEN regexp_replace(path,'/[^/]+$','') ELSE '' END`,
 'file.ext':`lower(regexp_replace(path,'^.*\\.',''))`,'file.tags':"array_to_string(tags,', ')",
 'file.mtime':"to_char(updated,'YYYY-MM-DD HH24:MI')",'file.size':'coalesce(octet_length(bytes),octet_length(body))::text'
}
function compile(base:any,view:any,account:number){
 const args:unknown[]=[account]
 let count=0
 const bind=(s:unknown)=>{args.push(s);return '$'+args.length+'::text'}
 const value=(name:string)=>{
  if(Object.hasOwn(fileColumns,name))return fileColumns[name]
  if(!/^(?:note\.)?[\p{L}\p{N}_-]{1,80}$/u.test(name))throw new Error()
  return '(properties ->> '+bind(name.replace(/^note\./,''))+')'
 }
 const rule=(expr:unknown,depth=0):string=>{
  if(depth>8||++count>80)throw new Error()
  if(typeof expr==='object'&&expr&&!Array.isArray(expr)){
   const pairs=Object.entries(expr)
   const [op,items]=pairs[0]||[]
   if(pairs.length!==1||!['and','or','not'].includes(op)||!Array.isArray(items)||!items.length)throw new Error()
   return (op==='not'?'NOT ':'')+'('+items.map(x=>rule(x,depth+1)).join(op==='and'?' AND ':' OR ')+')'
  }
  if(typeof expr!=='string'||expr.length>500)throw new Error()
  const fn=/^file\.(inFolder|hasTag)\(["']([^"'\\]+)["']\)$/.exec(expr.trim())
  if(fn){
   if(fn[1]==='hasTag')return bind(fn[2].replace(/^#/,''))+' = ANY(tags)'
   return 'starts_with(path,'+bind(fn[2].replace(/\/$/,'')+'/')+')'
  }
  const term=/^([\p{L}\p{N}_.-]+)\s*(==|!=)\s*(?:"([^"\\]*)"|'([^'\\]*)'|(true|false|\d+))$/u.exec(expr.trim())
  if(!term)throw new Error()
  return value(term[1])+(term[2]==='=='?' IS NOT DISTINCT FROM ':' IS DISTINCT FROM ')+bind(term[3]??term[4]??term[5])
 }
 if(view.type!=='table'||view.groupBy||view.summaries||view.sort)throw new Error()
 const columns=view.order??['file.name','file.folder','file.tags']
 if(!Array.isArray(columns)||columns.length<1||columns.length>20||columns.some(k=>typeof k!=='string'))throw new Error()
 const cells=columns.map(value)
 const where=[base.filters,view.filters].filter(v=>v!=null).map(v=>rule(v))
 const headers=columns.map(k=>{
  const prop=k.replace(/^note\./,'')
  const label=base.properties?.[k]?.displayName??base.properties?.[prop]?.displayName
  return typeof label==='string'?label.slice(0,80):prop
 })
 const limit=view.limit==null?Number.MAX_SAFE_INTEGER:view.limit
 if(!Number.isSafeInteger(limit)||limit<0)throw new Error()
 return {args,where,cells,headers,limit}
}

export async function table(c:PoolClient,account:number,id:unknown,number:unknown,offset:unknown):Promise<TableView>{
 await plugin(c,account,'bases')
 const {rows:[file]}=await c.query("SELECT body FROM lab.kb_files WHERE account=$1 AND id=$2 AND kind='base'",[account,uuid(id)])
 ensure(file,'索引不存在。',404)
 const base=baseFile(file.body),view=base.views[pageNumber(number)]
 ensure(view,'找不到此视图。',404)
 const name=typeof view.name==='string'?view.name:'默认视图'
 let built
 try{built=compile(base,view,account)}
 catch{return {name,columns:[],items:[],more:false,unsupported:true}}
 const {args,where,cells,headers,limit}=built
 const page=pageNumber(offset),size=40
 const {rows}=await c.query(`SELECT id,path,kind,ARRAY[${cells.join(',')}] AS cells FROM lab.kb_files WHERE account=$1
   ${where.map(w=>' AND ('+w+')').join('')} ORDER BY key
   LIMIT ${Math.max(0,Math.min(limit-page*size,size+1))} OFFSET ${page*size}`,args)
 return {name,columns:headers,items:rows.slice(0,size),more:rows.length>size}
}
