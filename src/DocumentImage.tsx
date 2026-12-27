'use client'
import {useEffect,useRef,useState} from 'react'
import {ExternalLink,ImageOff,Image as ImageIcon,RotateCw,X,ZoomIn,ZoomOut} from 'lucide-react'
import {safeURL} from './markdownTree'

interface Props {
 source?:string; alt:string; title?:string; width?:string; href?:string; linked?:boolean
}
export function DocumentImage({source,alt,title,width,href,linked}:Props){
 const [failed,fail]=useState(false)
 const [allowed,allow]=useState('')
 const [zoom,open]=useState(false)
 const [large,expand]=useState(false)
 const dialog=useRef<HTMLDialogElement>(null)
 useEffect(()=>{
  const box=dialog.current
  if(zoom&&box){
   box.showModal()
   return ()=>box.close()
  }
 },[zoom])
 const external=source&&safeURL(source)
 const label=alt||title||'图片'
 if(external&&allowed!==source){
  return <button type="button" className="md-load" onClick={e=>{
   e.preventDefault();e.stopPropagation();allow(source!)
  }} title={label+' · 仅加载这张图片'}><ImageIcon size={15}/>加载外部图片 · {external.host}</button>
 }
 if(!source||failed){
  return <span className="md-broken">
   <ImageOff size={15}/>{label}
   {source&&<button type="button" onClick={e=>{e.preventDefault();fail(false)}}><RotateCw size={13}/>重试</button>}
   {!linked&&href&&<a href={href} target="_blank" rel="noreferrer noopener">查看原图 <ExternalLink size={13}/></a>}
  </span>
 }
 const img=<img src={source} alt={alt} title={title} loading="lazy" decoding="async" referrerPolicy="no-referrer"
   onError={()=>fail(true)} className="md-img" style={width?{width}:undefined}/>
 if(linked)return img
 return <>
  <button type="button" className="md-zoom" aria-label={'放大查看 '+label} onClick={()=>{expand(false);open(true)}}>{img}</button>
  {zoom&&<dialog ref={dialog} className="md-viewer" aria-label={label} onCancel={e=>{e.preventDefault();e.stopPropagation();open(false)}}
    onClick={e=>{if(e.target===e.currentTarget)open(false)}}>
    <span className="md-viewer-bar">
     <span>{label}</span>
     <button type="button" aria-label={large?'适应窗口':'放大图片'} onClick={()=>expand(!large)}>{large?<ZoomOut size={18}/>:<ZoomIn size={18}/>}</button>
     <button type="button" aria-label="关闭大图" onClick={()=>open(false)}><X size={20}/></button>
    </span>
    <span className={'md-canvas'+(large?' is-large':'')} onClick={e=>{if(e.target===e.currentTarget)open(false)}}>
     <img src={source} alt={alt} referrerPolicy="no-referrer" onClick={()=>expand(!large)}/>
    </span>
  </dialog>}
 </>
}
