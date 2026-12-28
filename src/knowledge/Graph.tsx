'use client'
import {useEffect,useRef,useState} from 'react'
import {ArrowDownLeft,ArrowLeft,ArrowLeftRight,ArrowRight,ArrowUpRight,LoaderCircle,Sparkles} from 'lucide-react'
import {Failure,Icon,Modal,request,message,type Navigate} from './common'
import {titleOf,type FileRef,type Graph} from './types'

function Diagram({graph,visit,open}:{graph:Graph;visit:Navigate;open:Navigate}){
 const pane=useRef<HTMLDivElement>(null)
 const [width,set]=useState(680)
 useEffect(()=>{
  const obs=new ResizeObserver(entries=>set(Math.floor(entries[0].contentRect.width)))
  obs.observe(pane.current!)
  return ()=>obs.disconnect()
 },[])
 const mobile=width<560,rows=Math.ceil(graph.items.length/2)
 const height=mobile?110+rows*65:Math.max(300,rows*74+58)
 const mid=width/2,cy=mobile?42:height/2
 const side=mobile?Math.max(100,mid-22):Math.min(206,Math.floor(width*.29))
 const core=mobile?Math.min(200,width-36):Math.min(160,Math.floor(width*.23))
 const points=graph.items.map((f,i)=>{
  const left=i%2===0
  const x=mobile?(left?mid-12-side/2:mid+12+side/2):(left?16+side/2:width-16-side/2)
  const y=mobile?126+Math.floor(i/2)*65:cy+(Math.floor(i/2)-(Math.ceil((graph.items.length-(left?0:1))/2)-1)/2)*74
  const start=mid+(left?-1:1)*core/2,end=x+(left?1:-1)*(side/2+3)
  const path=mobile?'M'+mid+' '+(cy+23)+' V'+y+' H'+end:
   'M'+start+' '+cy+' C'+((start+end)/2)+' '+cy+' '+((start+end)/2)+' '+y+' '+end+' '+y
  return {f,x,y,path}
 })
 return <div className="kb-diagram" ref={pane} style={{height}}>
  <svg width="100%" height="100%" aria-hidden="true">
   <defs>
    <marker id="kb-out" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto-start-reverse">
     <path d="M0 0 L6 3 L0 6 Z" fill="var(--accent)"/></marker>
    <marker id="kb-semantic-out" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto-start-reverse">
     <path d="M0 0 L6 3 L0 6 Z" fill="var(--kb-ai)"/></marker>
   </defs>
   {points.map(({path,f})=><path d={path} key={f.id} stroke={f.semantic?'var(--kb-ai)':'var(--accent)'} fill="none" strokeWidth={f.semantic?2:1.4} strokeOpacity={.64}
    strokeDasharray={f.incoming&&!f.outgoing?'5 3':undefined}
    markerEnd={f.outgoing?(f.semantic?'url(#kb-semantic-out)':'url(#kb-out)'):undefined}
    markerStart={!mobile&&f.incoming?(f.semantic?'url(#kb-semantic-out)':'url(#kb-out)'):undefined}/>)}
  </svg>
  <button className="kb-vertex kb-center" title={graph.center.path} aria-label={'打开 '+graph.center.path} onClick={()=>open(graph.center)}
   style={{width:core,left:mid,top:cy}}><Icon kind={graph.center.kind}/><span>{titleOf(graph.center.path)}</span></button>
  {points.map(({x,y,f})=>{
   const Dir=f.incoming?(f.outgoing?ArrowLeftRight:ArrowDownLeft):ArrowUpRight
   const direction=f.semantic?'AI · '+f.semantic:f.automatic?'自动匹配 · '+f.automatic:f.incoming?(f.outgoing?'互相引用':'引用中心'):'由中心引用'
   return <button className={'kb-vertex'+(f.semantic?' kb-semantic':'')} key={f.id} onClick={()=>visit(f)} title={f.path+' · '+direction} aria-label={'查看关联 '+f.path+' · '+direction}
    style={{width:side,left:x,top:y}}>{f.semantic?<Sparkles size={14}/>:f.automatic?<ArrowLeftRight size={14}/>:<Dir size={13}/>}<span>{f.kind==='image'?'图片 · ':f.semantic?f.semantic+' · ':f.automatic?'匹配 · ':''}{titleOf(f.path)}</span></button>
  })}
 </div>
}
export default function RelationsGraph({file,open,close}:{file:FileRef;open:Navigate;close:()=>void}){
 const [trail,setTrail]=useState<FileRef[]>([file]),[page,setPage]=useState(0)
 const center=trail.at(-1)!
 const [data,set]=useState<Graph|null>(null),[error,fail]=useState('')
 useEffect(()=>{
  let live=true
  set(null);fail('')
  request<Graph>('graph',{id:center.id,page}).then(g=>{if(live)set(g)}).catch(e=>{if(live)fail(message(e))})
  return ()=>{live=false}
 },[center.id,page])
 return <Modal title="关系图" wide close={close}>
  <div className="kb-row kb-graph-header">
   <div className="kb-controls">
    {trail.length>1&&<button className="il-icon" aria-label="返回上一个节点" onClick={()=>{setPage(0);setTrail(trail.slice(0,-1))}}><ArrowLeft size={17}/></button>}
    <strong>{center.path}</strong>
   </div>
   <button className="il-btn" onClick={()=>open(center)}>打开文件</button>
  </div>
  <Failure text={error}/>
  {data?(data.items.length?<>
   <Diagram graph={data} open={open} visit={f=>{setPage(0);setTrail([...trail,f])}}/>
   <div className="kb-row"><div className="kb-legend">
    <span><ArrowDownLeft size={14}/>反向链接</span><span><ArrowUpRight size={14}/>引用</span><span><ArrowLeftRight size={14}/>互相引用</span>
    {data.items.some(i=>i.semantic)&&<span className="kb-ai-label"><Sparkles size={14}/>AI 关联</span>}
   </div>
   {(page>0||data.more)&&<div className="kb-controls"><button className="il-icon" aria-label="上一组" disabled={!page} onClick={()=>setPage(page-1)}><ArrowLeft size={16}/></button>
    {page+1}<button className="il-icon" aria-label="下一组" disabled={!data.more} onClick={()=>setPage(page+1)}><ArrowRight size={16}/></button></div>}</div>
   <p className="kb-hint">点选外围节点继续探索，点击中心节点打开文件。</p>
  </>:<p className="kb-hint">暂未发现关联。可以由知识 Agent 从内容中发现关系，也可以在正文中手动添加双链。</p>):!error&&<LoaderCircle className="il-spin" size={19}/>}
 </Modal>
}
