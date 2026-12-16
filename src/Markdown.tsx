'use client'
import {Fragment,useMemo,type ReactNode} from 'react'
import {unified} from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import type {Root,RootContent} from 'mdast'

const engine=unified().use(remarkParse).use(remarkGfm)
function safeURL(raw:string,base?:string){
 try{
  const url=new URL(raw,base)
  if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password)return url.href
 }catch{}
}
// Render a small set of Markdown nodes. HTML, styles, embeds and remote image requests stay disabled.
function render(source:string,base?:string){
 const root=engine.parse(source)
 const definitions=new Map(root.children.flatMap(n=>n.type==='definition'?[[n.identifier,n.url] as const]:[]))
 function view(n:Root|RootContent,depth:number,insideLink=false):ReactNode{
  if(depth>48)return null
  const children=(nested=insideLink)=>'children' in n?n.children.map((c,i)=><Fragment key={i}>{view(c,depth+1,nested)}</Fragment>):null
  switch(n.type){
   case 'root':return children()
   case 'text':return n.value
   case 'heading':{
    const H=([null,'h2','h3','h4','h5','h6','h6'] as const)[n.depth]
    return <H>{children()}</H>
   }
   case 'paragraph':return <p>{children()}</p>
   case 'blockquote':return <blockquote>{children()}</blockquote>
   case 'thematicBreak':return <hr/>
   case 'break':return <br/>
   case 'inlineCode':return <code>{n.value}</code>
   case 'code':return <pre><code>{n.value}</code></pre>
   case 'strong':return <strong>{children()}</strong>
   case 'emphasis':return <em>{children()}</em>
   case 'delete':return <del>{children()}</del>
   case 'list':return n.ordered?<ol start={n.start??1}>{children()}</ol>:<ul>{children()}</ul>
   case 'listItem':return <li>{n.checked!=null&&<span className="doc-check">{n.checked?'☑':'☐'} </span>}{children()}</li>
   case 'table':return <div className="doc-table"><table><tbody>{children()}</tbody></table></div>
   case 'tableRow':return <tr>{children()}</tr>
   case 'tableCell':return <td>{children()}</td>
   case 'imageReference':case 'image':case 'linkReference':case 'link':{
    const raw='url' in n?n.url:definitions.get(n.identifier)
    const href=raw?safeURL(raw,base):undefined
    const label='alt' in n?'▧ '+(n.alt||'查看图片'):children(true)
    return href&&!insideLink?<a href={href} target="_blank" rel="noreferrer noopener">{label}</a>:label
   }
   case 'html':return /^<br\s*\/?\s*>$/i.test(n.value)?<br/>:null
   default:return null
  }
 }
 return view(root,0)
}
export function Markdown({text,base}:{text:string;base?:string}){
 const content=useMemo(()=>{try{return render(text,base)}catch{return <pre>{text}</pre>}},[text,base])
 return <article className="lab-doc">{content}</article>
}
