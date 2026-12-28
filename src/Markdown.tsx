'use client'

import {createElement,Fragment,useMemo,type MouseEvent,type ReactNode} from 'react'
import type {Root,RootContent} from 'hast'
import GithubSlugger from 'github-slugger'
import {docLink,markdownTree,plainText,safeURL,type RepoLocation} from './markdownTree'
import {DocumentImage} from './DocumentImage'
import {journalImageToken} from './journalImages'
import {CodeBlock} from './CodeBlock'
import './markdown.css'

export interface NoteLinks {
 text:(value:string)=>ReactNode
 link:(href:string,content:ReactNode)=>ReactNode|undefined
 image:(src:string)=>string|undefined
}
interface Props {text:string;repo?:RepoLocation;images?:Record<string,string>;excerpt?:boolean;credits?:Record<string,string>;journal?:boolean;noteLinks?:NoteLinks}
const formatting=new Set(['p','strong','em','b','i','del','s','ins','sub','sup','mark','blockquote','code','kbd','br','hr','ul','ol','li','details','summary','figure','figcaption','thead','tbody','tfoot','tr','td','th','div','span','section','dl','dt','dd','abbr'])
const skip=new Set(['script','style','iframe','frame','embed','object','noscript','template','svg','math','textarea','title','button','select','audio','video','canvas','form'])
function jump(event:MouseEvent<HTMLAnchorElement>,anchor:string){
 event.preventDefault()
 const doc=event.currentTarget.closest('.lab-doc')
 const target=Array.from(doc?.querySelectorAll<HTMLElement>('[data-anchor]')||[]).find(x=>x.dataset.anchor===anchor)
 if(!target)return
 for(let el=target.parentElement;el&&el!==doc;el=el.parentElement)if(el instanceof HTMLDetailsElement)el.open=true
 target.scrollIntoView({block:'start'})
 target.focus({preventScroll:true})
}
function render({text,repo,images,excerpt,credits,journal,noteLinks}:Props){
 const root=markdownTree(text)
 const slugger=new GithubSlugger()
 function view(n:Root|RootContent,depth:number,insideLink=false):ReactNode{
  if(depth>48)return null
  if(n.type==='text')return !insideLink&&noteLinks?noteLinks.text(n.value):n.value
  if(n.type!=='root'&&n.type!=='element')return null
  const children=(linked=insideLink)=>n.children.map((child,i)=><Fragment key={i}>{view(child,depth+1,linked)}</Fragment>)
  if(n.type==='root')return children()
  const tag=n.tagName,p=n.properties
  if(skip.has(tag))return null
  if(noteLinks&&tag==='code')return <code>{plainText(n)}</code>
  const title=typeof p.title==='string'?p.title:undefined
  const anchor=typeof p.id==='string'?p.id:undefined
  if(/^h[1-6]$/.test(tag)){
   const heading=Number(tag[1])
   const id=slugger.slug(plainText(n))
   return createElement('h'+Math.min(heading+1,6),{'data-anchor':anchor||id,tabIndex:-1},children())
  }
  if(tag==='a'){
   if(typeof p.href!=='string'||!p.href||insideLink)return <span data-anchor={anchor||p.name}>{children()}</span>
   if(p.href.startsWith('#')){
    let hash=p.href.slice(1)
    try{hash=decodeURIComponent(hash)}catch{}
    return <a href={p.href} title={title} data-anchor={anchor} onClick={e=>jump(e,hash)}>{children(true)}</a>
   }
   const internal=noteLinks?.link(p.href,children(true))
   if(internal!==undefined)return internal
   const url=docLink(p.href,repo)
   const credit=url&&credits?.[url]
   return url?<><a href={url} title={title} target="_blank" rel="noopener noreferrer">{children(true)}</a>
    {credit&&<span className="journal-credit"> · {credit}</span>}</>:children()
  }
  if(tag==='img'){
   const src=typeof p.src==='string'?p.src.trim():''
   const alt=typeof p.alt==='string'?p.alt:''
   if(!src||excerpt)return null
   const href=docLink(src,repo)
   const web=safeURL(src)
   const path=images&&Object.hasOwn(images,src)?images[src]:undefined
   const local=!noteLinks&&!repo&&(/^\/api\/assets\/[1-9]\d*$/.test(src)||journal&&journalImageToken(src))
   const source=noteLinks?.image(src)||path||(local?src:web?.protocol==='https:'?web.href:undefined)
   const size=String(p.width||'')
   const width=/^\d{1,4}$/.test(size)?size+'px':/^\d{1,3}%$/.test(size)?size:undefined
   return <DocumentImage key={source||src} source={source} href={href} alt={alt} title={title} width={width} linked={insideLink}/>
  }
  if(tag==='pre'){
   const child=n.children[0]
   const classNames=child?.type==='element'?child.properties.className:null
   const language=Array.isArray(classNames)?String(classNames.find(c=>String(c).startsWith('language-'))||'').slice(9).toLowerCase():''
   return excerpt?<pre>{plainText(n)}</pre>:<CodeBlock code={plainText(n).replace(/\n$/,'')} lang={language.slice(0,36)}/>
  }
  if(tag==='table')return <div className="doc-table"><table>{children()}</table></div>
  if(tag==='input')return p.type==='checkbox'?<input type="checkbox" checked={!!p.checked} readOnly disabled/>:null
  if(!formatting.has(tag))return children()
  const props:Record<string,unknown>={'data-anchor':anchor,title}
  if(tag==='ol'&&Number.isInteger(p.start))props.start=p.start
  if(tag==='li'&&Array.isArray(p.className)&&p.className.includes('task-list-item'))props.className='md-task'
  if(tag==='details'&&p.open)props.open=true
  if(['left','center','right'].includes(String(p.align)))props.style={textAlign:p.align}
  if(tag==='td'||tag==='th'){
   if(Number(p.colSpan)>1&&Number(p.colSpan)<=50)props.colSpan=Number(p.colSpan)
   if(Number(p.rowSpan)>1&&Number(p.rowSpan)<=100)props.rowSpan=Number(p.rowSpan)
  }
  return createElement(tag,props,tag==='br'||tag==='hr'?undefined:children())
 }
 return view(root,0)
}

export function Markdown({text,repo,images,excerpt,credits,journal,noteLinks}:Props){
 const content=useMemo(()=>{
  try{return render({text,repo,images,excerpt,credits,journal,noteLinks})}catch{return <pre>{text}</pre>}
 },[text,repo?.branch,repo?.name,repo?.path,images,excerpt,credits,journal,noteLinks])
 return <article className="lab-doc">{content}</article>
}
