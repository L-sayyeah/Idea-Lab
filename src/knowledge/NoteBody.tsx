'use client'
import {useMemo,type ReactNode} from 'react'
import {Markdown,type NoteLinks} from '../Markdown'
import {DocumentImage} from '../DocumentImage'
import {mediaURL,refKey,titleOf,wikiPattern,type Note,type Reference,type FileRef} from './types'
import {Icon,type Navigate} from './common'
import {ArrowUpRight,Link2,CornerDownLeft} from 'lucide-react'

export function showHeading(root:Element|null,name:string){
 if(!root||!name)return
 const key=name.trim().toLowerCase()
 const el=Array.from(root.querySelectorAll<HTMLElement>('[data-anchor]'))
  .find(item=>item.dataset.anchor===key||item.textContent?.trim().toLowerCase()===key)
 if(!el)return
 for(let p=el.parentElement;p&&p!==root;p=p.parentElement)if(p instanceof HTMLDetailsElement)p.open=true
 el.scrollIntoView({block:'start'})
 el.focus({preventScroll:true})
}

export function NoteBody({body,outgoing,open}:{body:string;outgoing:Reference[];open:Navigate}){
 const links=useMemo<NoteLinks>(()=>{
  const map=new Map(outgoing.map(item=>[item.ref,item]))
  function link(target:FileRef,label:ReactNode,heading?:string){
   return <button className="kb-wiki" type="button" onClick={()=>open({...target,heading})} title={target.path}>{label}</button>
  }
  return {
   text(value){
    const elements:ReactNode[]=[]
    let start=0
    for(const match of value.matchAll(wikiPattern)){
     const [raw,bang,ref,alias]=match
     const heading=ref.split('#').slice(1).join('#').trim()
     const target=map.get(refKey(ref,true))
     elements.push(value.slice(start,match.index))
     let item:ReactNode
     if(ref.startsWith('#')&&heading)item=<button className="kb-wiki" type="button"
      onClick={e=>showHeading(e.currentTarget.closest('.lab-doc'),heading)}>{alias||heading}</button>
     else if(!target)item=<span className="kb-unresolved" title="没有找到唯一的关联文件">{alias||raw}</span>
     else if(bang&&target.kind==='image'){
      const pixels=alias&&/^(\d{1,4})(?:x\d{1,4})?$/.exec(alias)
      item=<DocumentImage source={mediaURL(target.id)} alt={pixels?target.path:alias||target.path} width={pixels?pixels[1]+'px':undefined}/>
     }else item=link(target,alias||titleOf(target.path)+(heading?' › '+heading:''),heading)
     elements.push(<span key={match.index}>{item}</span>)
     start=match.index+raw.length
    }
    return start?[...elements,value.slice(start)]:value
   },
   link(href,children){
    const target=map.get(refKey(href,false))
    let heading=href.split('#').slice(1).join('#')
    try{heading=decodeURIComponent(heading)}catch{}
    return target?link(target,children,heading):undefined
   },
   image(src){
    const target=map.get(refKey(src,false))
    return target?.kind==='image'?mediaURL(target.id):undefined
   }
  }
 },[outgoing,open])
 return <Markdown text={body} noteLinks={links}/>
}
export function Reading({file,open}:{file:Note;open:Navigate}){
 const source=file.body.slice(file.front.length)
 const heading=/^\s*#\s+([^\n\r]+)(?:\r?\n+|$)/.exec(source)
 const body=heading&&heading[1].trim()===titleOf(file.path)?source.slice(heading[0].length):source
 return <>
  {!!file.tags.length&&<div className="kb-tags">{file.tags.map(t=><span key={t}>#{t}</span>)}</div>}
  {file.front&&<details className="kb-properties"><summary>笔记属性</summary><pre>{file.front}</pre></details>}
  {body.trim()?<NoteBody body={body} outgoing={file.outgoing} open={open}/>:<p className="kb-muted">这篇笔记还没有正文。</p>}
 </>
}
export function Related({file,open}:{file:Note;open:Navigate}){
 const unique=[...new Map(file.outgoing.map(r=>[r.id,r])).values()].filter(f=>f.id!==file.id&&f.kind!=='image')
 const refs=(list:FileRef[])=>list.map(item=><button key={item.id} onClick={()=>open(item)} title={item.path}>
  <Icon kind={item.kind} size={14}/><span>{item.path.replace(/\.md$/i,'')}</span><ArrowUpRight size={13}/></button>)
 return <div className="kb-related">
  <section><h3><CornerDownLeft size={15}/>反向链接 <small>{file.incoming.length}{file.more?'+':''}</small></h3>
   {file.incoming.length?refs(file.incoming):<p>还没有其他笔记引用它</p>}</section>
  {file.kind!=='image'&&<section><h3><Link2 size={15}/>引用的文件 <small>{unique.length}</small></h3>
   {unique.length?refs(unique):<p>还没有手动引用的文件</p>}</section>}
 </div>
}
