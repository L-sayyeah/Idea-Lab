'use client'
import {useEffect,useRef,type ReactNode} from 'react'
import {FileText,ImageIcon,LayoutDashboard,Table2,X} from 'lucide-react'
import {api} from '../client'
import type {FileKind,FileRef} from './types'

export type Navigate=(file:FileRef&{heading?:string})=>void
export const request=<T,>(action:string,body:unknown={})=>api<T>('/api/knowledge/'+action,body)
export const kindLabels:Record<FileKind,string>={md:'笔记',image:'图片',base:'索引',canvas:'画板'}
export const message=(e:unknown)=>e instanceof Error?e.message:'操作未完成，请重试。'
export function Icon({kind,size=16}:{kind:FileKind;size?:number}){
 const C=({md:FileText,image:ImageIcon,base:Table2,canvas:LayoutDashboard})[kind]
 return <C size={size} aria-hidden="true"/>
}
export function Modal({title,close,children,wide=false,locked=false}:{title:string;close:()=>void;children:ReactNode;wide?:boolean;locked?:boolean}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{
  const dialog=ref.current!
  dialog.showModal()
  return ()=>dialog.close()
 },[])
 return <dialog ref={ref} className={'kb-dialog'+(wide?' kb-wide':'')} aria-label={title}
  onCancel={e=>{e.preventDefault();if(!locked)close()}} onClick={e=>{if(!locked&&e.target===e.currentTarget)close()}}>
  <div className="kb-dialog-inner">
   <div className="kb-row kb-dialog-top"><h2>{title}</h2>
    <button className="il-icon" disabled={locked} onClick={close} aria-label="关闭"><X size={18}/></button>
   </div>
   {children}
  </div>
 </dialog>
}
export function Failure({text}:{text:string}){
 return text?<div className="kb-alert" role="alert">{text}</div>:null
}
export const dateLabel=(stamp:string)=>new Date(stamp).toLocaleDateString('zh-CN',{month:'short',day:'numeric'})
export function Size({value}:{value:number}){
 return <>{value<1024?value+' B':value<1048576?Math.ceil(value/1024)+' KB':(value/1048576).toFixed(1)+' MB'}</>
}
