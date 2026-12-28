import type {PoolClient} from 'pg'
import {titleOf} from '../../src/knowledge/types.ts'
import type {Outline,Unit} from '../../src/knowledge/atlasTypes.ts'
import {hasWords,hidden,lineOf,normalized,sourceText,splitText} from './wikiSource.ts'
import {vault} from './store.ts'

// This index is local to the account. No embeddings, model calls, shared
// corpus or background process are needed to browse cards and suggestions.
const stop=new Set(('一个 一些 一种 这样 如果 可以 应该 已经 需要 以及 我们 他们 没有 然后 因为 所以 对于 进行 如何 使用 通过 这个 这些 每个 其他 可能 当前 之后 最后 开始 其中 主要 作为 发现 非常 相关 是否 自己 比较 以及 就是 分别 还要 关于 要求 设计 问题 结果 方法 主要 内容 笔记 示例 记录 数据 项目 系统 资料 时间 主题 之前 情况 必须 确认 根据 什么 总结 同一 这里 也能 支持 只有 学习 第一 第二 第三 代码块 已省略 附件 地址 隐去 目前 作用 整理 文档 实现 方案 个人 知识库 '+
 '变化 保留 普通 过程 对应 完成 采用 建议 注意 自动 例如 同时 一般 另外 需要 直接 处理 方式 用于 具有 还是 继续 不同 上面 具体 有效 主要 重点 检查 '+
 'the this and for from more with what why how our are not have when into was these will about you that true false here test data example note notes').split(' '))
export const stopword=(s:string)=>stop.has(s)
const wordBreak=new Intl.Segmenter('zh-CN',{granularity:'word'})
export function tokens(input:string){
 const words:string[]=[]
 for(let i=0;i<input.length;i+=1400){
  const text=input.slice(i,i+1400).normalize('NFC').toLowerCase().replace(/\[(?:代码块已省略|凭据已省略|地址|已隐去|长标识|附件)\]/g,' ')
  let previous='',end=-1
  for(const token of wordBreak.segment(text)){
   const s=token.segment
   if(!token.isWordLike||s.length<2||s.length>32||/^[\d._]+$/.test(s)||stop.has(s)){previous='';continue}
   if(previous&&token.index===end&&/^[\p{Script=Han}]+$/u.test(previous+s)&&(previous+s).length<=9)words.push(previous+s)
   if(!/^[a-z]{2}$/.test(s)||['ai','ui','ux','ml','db','vr','ar','js','ts','go'].includes(s))words.push(s)
   previous=s;end=token.index+s.length
  }
 }
 return words
}
export const unique=<T,>(a:T[])=>[...new Set(a)]
const front=(s:string,n:number)=>Array.from(s).slice(0,n).join('')
function distributed<T>(items:T[],count:number){
 if(items.length<=count)return items
 return Array.from({length:count},(_,i)=>items[Math.round(i*(items.length-1)/(count-1))])
}

const heading=/^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/
function highlights(raw:string,text:string,title:string){
 const blocks:{section:string;rows:string[]}[]=[]
 let block={section:'',rows:[] as string[]},length=0
 const flush=()=>{
  if(block.rows.length)blocks.push(block)
  block={section:block.section,rows:[]};length=0
 }
 for(const line of text.split(/\r?\n/)){
  const h=heading.exec(line)
  if(h){flush();block.section=front(h[1].replace(/[*_`]/g,''),72);continue}
  for(const part of line.split(hidden)){
   if(!hasWords(part))continue
   const cleaned=normalized(part.replace(/^\s*(?:[-+*>]|\d+\.)\s+/,''))
   if(!cleaned)continue
   for(const match of cleaned.matchAll(/[^。！？!?；]{1,220}[。！？!?；]?/gu)){
    const s=match[0].trim()
    if(length>960)flush()
    if(s.length<4)continue
    block.rows.push(s);length+=s.length
   }
  }
 }
 flush()
 const picks:Unit[]=[],seen=new Set<string>()
 for(const group of distributed(blocks,40)){
  const score=(s:string)=>Math.min(70,s.length)/18+(s.length<=156?2:0)+
   (/结论|原因|从而|因此|关键|决定|只有|避免|必须|提高|下降|适用于|限制|风险|验证|建议|发现|表明/.test(s)?3:0)+
   (/\d+(?:\.\d+)?\s*(?:%|ms|秒|次|倍|人|件|元|分钟|天)/.test(s)?3:0)
  const best=group.rows.reduce((a,b)=>score(a)>=score(b)?a:b)
  const tail=group.rows.at(-1)!
  const extra=best!==tail?tail:group.rows[0]
  const point=best
  if(seen.has(point))continue
  seen.add(point)
  picks.push({title:group.section&&group.section!==title?group.section:title,point,
   evidence:extra!==point?extra:point,section:group.section,line:lineOf(raw,point),part:picks.length+1})
 }
 if(!picks.length&&hasWords(text)){
  const point=front(normalized(text),180)
  picks.push({title,point,evidence:point,section:'',line:lineOf(raw,point),part:1})
 }
 return picks
}

export function discover(path:string,body:string,properties:Record<string,unknown>):Outline{
 const text=sourceText(body),title=titleOf(path)
 if(properties.idea_lab_wiki==='generated'||!hasWords(text))return {words:[],titles:[],picks:[],characters:0,parts:0}
 const pieces=splitText(text),picks=highlights(body,text,title)
 const titles=unique(tokens(title)).slice(0,16)
 const counts=new Map<string,number>(),salient:string[]=[]
 const boost=(w:string,n:number)=>counts.set(w,(counts.get(w)||0)+n)
 for(const w of titles)boost(w,12)
 for(const w of unique(picks.flatMap(p=>tokens(p.section))))boost(w,7)
 for(const s of pieces){
  const local=new Map<string,number>()
  for(const w of tokens(s)){boost(w,1);local.set(w,(local.get(w)||0)+1)}
  const top=[...local.keys()].sort((a,b)=>local.get(b)!-local.get(a)!||b.length-a.length)
  salient.push(...top.slice(0,2))
  if(s.length>800)salient.push(...tokens(s.slice(-220)).filter(w=>w.length>2).slice(-4))
 }
 const top=[...counts.keys()].sort((a,b)=>counts.get(b)!-counts.get(a)!||b.length-a.length)
 const words=unique([...titles,...distributed(unique(salient),40),...top]).slice(0,96)
 return {titles,words,picks,parts:pieces.length,characters:text.length}
}

// Upgrade notes written before the local index existed. Only touch notes of
// this account, and never update the user's file version or edit timestamp.
export async function ensureDiscovery(account:number){
 const more=await vault(account,false,async c=>
  (await c.query("SELECT 1 FROM lab.kb_files WHERE account=$1 AND kind='md' AND discovery IS NULL LIMIT 1",[account])).rowCount)
 if(!more)return
 while(await vault(account,true,c=>indexPage(c,account))){}
}
async function indexPage(c:PoolClient,account:number){
 const {rows}=await c.query("SELECT id,path,body,properties FROM lab.kb_files WHERE account=$1 AND kind='md' AND discovery IS NULL LIMIT 24",[account])
 if(!rows.length)return false
 const values=rows.map(r=>({id:r.id,d:discover(r.path,r.body,r.properties)}))
 await c.query(`UPDATE lab.kb_files f SET discovery=v.d,wiki_ready=(v.d->>'parts')::int>0
  FROM jsonb_to_recordset($2::jsonb) AS v(id uuid,d jsonb) WHERE f.account=$1 AND f.id=v.id`,[account,JSON.stringify(values)])
 return rows.length===24
}
