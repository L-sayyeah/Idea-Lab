import {Readable} from 'node:stream'
import type {PoolClient} from 'pg'
import type {ZipFile} from 'yazl'
import {stringify} from 'yaml'
import {ensure} from '../store.ts'
import {settings} from './store.ts'
import {titleOf} from '../../src/knowledge/types.ts'
import type {WikiCard,Topic,WikiRun} from '../../src/knowledge/wikiTypes.ts'

type Card=WikiCard&{src:string;path:string}
type Link={src:string;dst:string;target:string;label:string;reason:string;src_quote:string;dst_quote:string}
type Page={path:string;name:string;entries:{point:string;card:Card;evidence:string}[]}
const safe=(s:string)=>s.replace(/[\\/:*?"<>|#\[\]^\x00-\x1f]/g,'-').replace(/\s+/g,' ').trim().slice(0,40)||'资料'
const plain=(s:string)=>s.replace(/[\r\n]+/g,' ').replace(/[\\`*_[\]<>#!{}~|]/g,'\\$&')
const date=(stamp:Date|string)=>new Date(stamp).toISOString().slice(0,10)
const header=(extra:Record<string,unknown>={})=>'---\n'+stringify({idea_lab_wiki:'generated',...extra})+'---\n\n'
function link(file:string,caption:string,depth=1){
 if(/[#\[\]^%]/.test(file))return '['+plain(caption)+']('+'../'.repeat(depth)+file.split('/').map(s=>encodeURIComponent(s).replaceAll('(','%28').replaceAll(')','%29')).join('/')+')'
 return '[['+file.replace(/\.md$/i,'')+'|'+caption.replace(/[\[\]|\r\n]/g,' ')+']]'
}
function pages<T>(data:T[],size:number,render:(items:T[],i:number)=>void){
 for(let i=0;i<data.length;i+=size)render(data.slice(i,i+size),i/size)
}
function canvas(edges:Link[],byId:Map<string,Card>){
 const unique=new Map<string,string>()
 for(const e of edges){
  unique.set(e.src,byId.get(e.src)!.path)
  unique.set(e.dst,e.target)
 }
 const ids=new Map<string,string>()
 const nodes=[...unique].map(([src,file],i)=>{
  const id=(i+1).toString(16).padStart(16,'0')
  ids.set(src,id)
  return {id,type:'file',file,x:i%3*410,y:Math.floor(i/3)*310,width:290,height:210,color:String(1+i%6)}
 })
 return JSON.stringify({nodes,edges:edges.map((e,i)=>({
  id:(nodes.length+i+1).toString(16).padStart(16,'0'),fromNode:ids.get(e.src),toNode:ids.get(e.dst),label:e.label
 }))},null,2)
}

// Materialize the same user-owned projections as ordinary Obsidian files on
// demand. Raw notes are streamed separately and are never rewritten.
export async function appendWiki(c:PoolClient,account:number,zip:ZipFile,files:{path:string}[],live:()=>boolean){
 const plugins=await settings(c,account)
 ensure(plugins.agent,'知识 Agent 已关闭。',403)
 const {rows:cards}=await c.query<Card>(`SELECT w.src,w.summary,w.category,w.tags,w.topics,w.evidence,w.digest,w.at,f.path
  FROM lab.kb_wiki_cards w JOIN lab.kb_files f ON f.account=w.account AND f.id=w.src
  WHERE w.account=$1 ORDER BY w.category,f.path`,[account])
 ensure(cards.length,'尚无整理结果，请先整理笔记。',404)
 const {rows:edges}=await c.query<Link>(`SELECT e.*,f.path AS target FROM lab.kb_wiki_edges e
  JOIN lab.kb_files f ON f.account=e.account AND f.id=e.dst WHERE e.account=$1 ORDER BY e.src,e.dst`,[account])
 const {rows:log}=await c.query<WikiRun>('SELECT * FROM lab.kb_wiki_runs WHERE account=$1 ORDER BY at DESC',[account])
 const roots=new Set(files.map(f=>f.path.split('/')[0].toLowerCase()))
 let root='AI Wiki',n=1
 while(roots.has(root.toLowerCase()))root='AI Wiki '+(++n)
 const add=(name:string,make:()=>string)=>{
  zip.addReadStreamLazy('Idea Lab/'+root+'/'+name,{},cb=>{
   if(!live()){cb(new Error('Session ended'),Readable.from([]));return}
   try{cb(null,Readable.from(Buffer.from(make())))}catch{cb(new Error('Cannot prepare wiki file'),Readable.from([]))}
  })
 }
 const byId=new Map(cards.map(f=>[f.src,f]))
 const cardPath=new Map(cards.map((f,i)=>[f.src,root+'/知识卡/'+(i+1)+' '+safe(titleOf(f.path))+'.md']))
 const topics=new Map<string,Page>()
 for(const card of cards)for(const t of card.topics){
  let page=topics.get(t.key)
  if(!page){
   page={name:t.name,path:root+'/主题/'+(topics.size+1)+' '+safe(t.name)+'.md',entries:[]}
   topics.set(t.key,page)
  }
  page.entries.push({card,point:t.point,evidence:t.evidence||card.evidence})
 }
 const outgoing=new Map<string,Link[]>()
 for(const edge of edges){
  if(!outgoing.has(edge.src))outgoing.set(edge.src,[])
  outgoing.get(edge.src)!.push(edge)
 }
 const cardLink=(card:Card)=>link(cardPath.get(card.src)!,titleOf(card.path))
 const topicLink=(t:Topic)=>link(topics.get(t.key)!.path,t.name)
 const lines=[
  ...[...topics.values()].map(t=>'- '+link(t.path,t.name)+' · '+t.entries.length+' 篇'),
  '\n## 知识卡\n',
  ...cards.map(f=>'- '+cardLink(f)+' · '+plain(f.category)+' · '+plain(f.summary))
 ]
 pages(lines,150,(part,i)=>add(i?'index-'+(i+1)+'.md':'index.md',()=>header()+'# 个人知识索引\n\n'+
  cards.length+' 篇笔记 · '+topics.size+' 个主题 · '+edges.length+' 条关系\n\n'+link(root+'/log.md','整理记录')+
  (plugins.bases?' · '+link(root+'/知识索引.base','表格索引'):'')+(plugins.canvas&&edges.length?' · '+link(root+'/关系图.canvas','关系图'):'')+
  (i?'\n\n':'\n\n## 主题\n\n')+part.join('\n')+((i+1)*150<lines.length?'\n\n'+link(root+'/index-'+(i+2)+'.md','下一页'):'')+'\n'))
 for(const f of cards){
  const name=cardPath.get(f.src)!.slice(root.length+1)
  const units=f.digest?.units||[],edges=outgoing.get(f.src)||[],size=40
  const total=Math.max(1,Math.ceil(Math.max(units.length,f.topics.length,edges.length)/size))
  const pageName=(i:number)=>i?name.replace(/\.md$/,' · '+(i+1)+'.md'):name
  for(let i=0;i<total;i++)add(pageName(i),()=>{
   const range=<T,>(a:T[])=>a.slice(i*size,(i+1)*size)
   const facts=range(units),themes=range(f.topics),links=range(edges),sections=range(f.digest?.sections||[])
   const meta=f.digest?{parts:f.digest.parts,points:units.length,characters:f.digest.characters}:{}
   return header({category:f.category,tags:f.tags,updated:date(f.at),...meta})+'# '+plain(titleOf(f.path))+
    '\n\n来源　'+link(f.path,titleOf(f.path),2)+(i?' · '+cardLink(f):'\n\n'+plain(f.summary))+
    (!f.digest?'\n\n> '+plain(f.evidence):'')+
    (sections.length?'\n\n## 分段阅读记录\n\n'+sections.map(s=>'- 第 '+s.part+' 段 · '+s.count+' 张卡片　'+plain(s.summary)).join('\n'):'')+
    (facts.length?'\n\n## 精读要点\n\n'+facts.map(u=>'### '+plain(u.title)+'\n\n'+plain(u.point)+
     '\n\n> '+plain(u.evidence)+'\n\n第 '+u.part+' 段 · 原文第 '+u.line+' 行'+(u.section?' · '+plain(u.section):'')).join('\n\n'):'')+
    (themes.length?'\n\n## 主题\n\n'+themes.map(t=>'- '+topicLink(t)+' · '+plain(t.point)).join('\n'):'')+
    (links.length?'\n\n## 关联\n\n'+links.map(e=>'- '+e.label+' · '+link(e.target,titleOf(e.target),2)+' · '+plain(e.reason)+
     '\n  - 本篇原句　'+plain(e.src_quote)+'\n  - 对照原句　'+plain(e.dst_quote)).join('\n'):'')+
    (i+1<total?'\n\n'+link(root+'/'+pageName(i+1),'下一页',2):'')+'\n'
  })
 }
 for(const page of topics.values()){
  const name=page.path.slice(root.length+1)
  pages(page.entries,100,(part,i)=>add(i?name.replace(/\.md$/,' · '+(i+1)+'.md'):name,()=>header()+
   '# '+plain(page.name)+'\n\n'+part.map(({point,card,evidence})=>'## '+cardLink(card)+'\n\n'+plain(point)+'\n\n> '+plain(evidence)+'\n\n'+link(card.path,'查看原文',2)).join('\n\n')+
   ((i+1)*100<page.entries.length?'\n\n'+link(page.path.replace(/\.md$/,' · '+(i+2)+'.md'),'下一页'):'')+'\n'))
 }
 pages(log,300,(part,i)=>add(i?'log-'+(i+1)+'.md':'log.md',()=>header()+'# 整理记录\n\n'+part.map(r=>
  '- '+new Date(r.at).toISOString()+' · '+(r.automatic?'自动':'手动')+' · '+r.notes+' 篇 · '+r.edges+' 条关系'+(r.undone?' · 已撤销':'')+
  ' · '+r.skills.join(', ')).join('\n')+'\n'))
 if(plugins.bases)add('知识索引.base',()=>stringify({filters:{and:['file.inFolder("'+root+'/知识卡")','file.ext == "md"']},
  properties:{'file.name':{displayName:'知识卡'},'note.category':{displayName:'类别'},'file.tags':{displayName:'标签'},'note.updated':{displayName:'更新日期'}},
  views:[{type:'table',name:'全部知识卡',order:['file.name','note.category','file.tags','note.updated']}]}))
 if(plugins.canvas)pages(edges,35,(part,i)=>add(i?'关系图-'+(i+1)+'.canvas':'关系图.canvas',()=>canvas(part,byId)))
}
