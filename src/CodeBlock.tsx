'use client'
import {useEffect,useState,type ReactNode} from 'react'
import {Copy,Check,CodeXml,Workflow} from 'lucide-react'
import type {RootContent} from 'hast'
import {DocumentImage} from './DocumentImage'

function highlightNode(n:RootContent,index:number):ReactNode{
 if(n.type==='text')return n.value
 if(n.type==='element'&&n.tagName==='span'){
  const tags=n.properties.className
  return <span key={index} className={Array.isArray(tags)?tags.join(' '):undefined}>{n.children.map(highlightNode)}</span>
 }
 return null
}
const engine=()=>import('lowlight').then(({common,createLowlight})=>createLowlight(common))
let syntax:ReturnType<typeof engine>|undefined

export function CodeBlock({code,lang}:{code:string;lang:string}){
 const [rich,setRich]=useState<ReactNode>()
 const [diagram,setDiagram]=useState('')
 const [source,showSource]=useState(false)
 const [status,note]=useState('')
 useEffect(()=>{
  let live=true
  setDiagram('');setRich(undefined);showSource(false)
  if(lang==='mermaid'){
   if(code.length<=12000&&code.split('\n').length<=160&&/^\s*(?:flowchart|graph|sequenceDiagram|classDiagram|erDiagram|stateDiagram(?:-v2)?|xychart(?:-beta)?)\b/i.test(code)){
    import('beautiful-mermaid').then(({renderMermaidSVG})=>{
     if(!live)return
     const svg=renderMermaidSVG(code,{bg:'#fbfbf9',fg:'#27312e',accent:'#bc461b'})
     // Display the result as an isolated image, without injecting SVG markup or remote fonts.
     setDiagram('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg.replace(/@import\s+url\([^)]+\);/g,'')))
    }).catch(()=>{})
   }
  }else if(lang&&code.length<30000){
   ;(syntax??=engine()).then(highlighter=>{
    if(live&&highlighter.registered(lang))setRich(highlighter.highlight(lang,code).children.map(highlightNode))
   }).catch(()=>{})
  }
  return ()=>{live=false}
 },[lang,code])
 useEffect(()=>{
  if(!status)return
  const timeout=setTimeout(()=>note(''),2000)
  return ()=>clearTimeout(timeout)
 },[status])
 const drawn=!!diagram&&!source
 return <div className="md-code">
  <div className="md-bar">
   <span>{lang||'text'}</span>
   {diagram&&<button type="button" onClick={()=>showSource(!source)}>{drawn?<CodeXml size={15}/>:<Workflow size={15}/>}{drawn?'源码':'图表'}</button>}
   <button type="button" onClick={async()=>{
    try{await navigator.clipboard.writeText(code);note('已复制')}catch{note('请手动复制')}
   }}>{status==='已复制'?<Check size={14}/>:<Copy size={14}/>}<span aria-live="polite">{status||'复制'}</span></button>
  </div>
  {drawn?<div className="md-diagram"><DocumentImage source={diagram} alt="Mermaid 图表"/></div>:
   <pre tabIndex={0}><code>{rich??code}</code></pre>}
 </div>
}
