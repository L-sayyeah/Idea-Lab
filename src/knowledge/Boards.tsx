'use client'
import {useEffect,useMemo,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,Check,Grip,LoaderCircle,Minus,Plus,RotateCcw} from 'lucide-react'
import {Failure,Icon,message,request,type Navigate} from './common'
import {mediaURL,refKey,titleOf,type Note,type TableView} from './types'
import type {Guard} from './Editor'

export function Database({file,open}:{file:Note;open:Navigate}){
 const [view,choose]=useState(0),[page,move]=useState(0),[data,display]=useState<TableView|null>(null),[error,fail]=useState('')
 useEffect(()=>{
  let active=true
  display(null);fail('')
  request<TableView>('table',{id:file.id,view,page}).then(table=>{if(active)display(table)}).catch(e=>{if(active)fail(message(e))})
  return ()=>{active=false}
 },[view,page,file.id,file.version])
 return <div className="kb-base">
  <div className="kb-controls">{file.views?.map((name,i)=><button className="kb-pill" key={i} aria-pressed={i===view} onClick={()=>{choose(i);move(0)}}>{name}</button>)}</div>
  <Failure text={error}/>
  {!error&&(!data?<LoaderCircle size={18} className="il-spin"/>:data.unsupported?
   <p className="kb-hint">此视图使用了暂不支持的公式、筛选或布局。完整配置保留在源文中，导出后可用 Obsidian 打开。</p>:
   <>
    <div className="kb-base-scroll"><table><thead><tr>{data.columns.map((c,i)=><th key={i}>{c}</th>)}</tr></thead>
     <tbody>{data.items.map(f=><tr key={f.id}>{f.cells.map((v,i)=><td key={i}>
      {i?<span>{v||'—'}</span>:<button type="button" title={f.path} onClick={()=>open(f)}><Icon kind={f.kind} size={14}/>{v||titleOf(f.path)}</button>}
     </td>)}</tr>)}</tbody>
    </table></div>
    {!data.items.length&&<p className="kb-hint">当前视图没有匹配的文件。</p>}
    {(page>0||data.more)&&<div className="kb-actions">
     <button className="il-icon" aria-label="上一页" disabled={!page} onClick={()=>move(page-1)}><ArrowLeft size={16}/></button>
     {page+1}<button className="il-icon" aria-label="下一页" disabled={!data.more} onClick={()=>move(page+1)}><ArrowRight size={16}/></button>
    </div>}
   </>)}
 </div>
}

type Card={id:string;type:'text'|'file'|'link'|'group';x:number;y:number;width:number;height:number;
 text?:string;file?:string;url?:string;label?:string;color?:string}
type Edge={id:string;fromNode:string;toNode:string;label?:string;fromSide?:string;toSide?:string;toEnd?:string;fromEnd?:string}
type Board={nodes?:Card[];edges?:Edge[]}
const palette=['#e05252','#de792d','#dca629','#44a752','#268eaa','#9262c0']
const colorOf=(value?:string)=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value:
 typeof value==='string'&&/^[1-6]$/.test(value)?palette[Number(value)-1]:undefined
const pin=(box:Card,side:string|undefined,to:Card)=>{
 const x=box.x+box.width/2,y=box.y+box.height/2
 const dx=to.x+to.width/2-x,dy=to.y+to.height/2-y
 const direction=side||(Math.abs(dx)>Math.abs(dy)?dx<0?'left':'right':dy<0?'top':'bottom')
 if(direction==='left')return [box.x,y]
 if(direction==='right')return [box.x+box.width,y]
 return [x,direction==='top'?box.y:box.y+box.height]
}
export function BoardView({file,open,saved,guard}:{file:Note;open:Navigate;saved:(note:Note)=>void;guard:Guard}){
 const original=useMemo(()=>JSON.parse(file.body) as Board,[file.body])
 const [draft,change]=useState<Card[]|null>(null)
 const nodes=draft||original.nodes||[]
 const [zoom,scale]=useState(1),[error,fail]=useState(''),[busy,wait]=useState(false)
 const [width,measure]=useState(600)
 const area=useRef<HTMLDivElement>(null)
 const drag=useRef<{id:string;left:number;top:number;x:number;y:number;ratio:number}|null>(null)
 const byId=new Map(nodes.map(n=>[n.id,n]))
 const linked=new Map(file.outgoing.map(r=>[r.ref,r]))
 const frame=useMemo(()=>{
  const start=original.nodes||[]
  const left=start.length?Math.min(...start.map(n=>n.x)):0,top=start.length?Math.min(...start.map(n=>n.y)):0
  return {left,top,w:Math.max(200,...start.map(n=>n.x+n.width-left)),h:Math.max(180,...start.map(n=>n.y+n.height-top))}
 },[original])
 useEffect(()=>{
  const obs=new ResizeObserver(entries=>measure(entries[0].contentRect.width))
  obs.observe(area.current!)
  return ()=>obs.disconnect()
 },[])
 useEffect(()=>{
  guard.current=()=>!busy&&(!draft||window.confirm('画板布局还没有保存，确定放弃更改吗？'))
  const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
  if(draft)window.addEventListener('beforeunload',warn)
  return ()=>{guard.current=()=>true;window.removeEventListener('beforeunload',warn)}
 },[draft,busy,guard])
 const ratio=Math.min(1,Math.max(0.35,(width-32)/frame.w))*zoom
 const px=(x:number)=>(x-frame.left)*ratio+16,py=(y:number)=>(y-frame.top)*ratio+16
 async function persist(){
  wait(true);fail('')
  try{
   const result=await request<Note>('save',{id:file.id,version:file.version,path:file.path,body:JSON.stringify({...original,nodes},null,2)})
   change(null);saved(result)
  }catch(e){fail(message(e))}finally{wait(false)}
 }
 return <>
  <div className="kb-row kb-board-nav">
   <div className="kb-controls"><button className="il-icon" aria-label="缩小画板" disabled={zoom<=.5} onClick={()=>scale(zoom-.25)}><Minus size={16}/></button>
    <button className="il-link" title="重置缩放" onClick={()=>scale(1)}>{Math.round(ratio*100)}%</button>
    <button className="il-icon" aria-label="放大画板" disabled={zoom>=3} onClick={()=>scale(zoom+.25)}><Plus size={16}/></button></div>
   {draft?<div className="kb-controls"><button className="il-icon" aria-label="重置布局" disabled={busy} onClick={()=>change(null)}><RotateCcw size={15}/></button>
    <button className="il-btn il-primary" disabled={busy} onClick={()=>void persist()}><Check size={15}/>保存布局</button></div>:
    <span className="kb-muted">拖动卡片手柄调整位置</span>}
  </div>
  <Failure text={error}/>
  <div ref={area} className="kb-board">
   <div style={{position:'relative',width:Math.min(16000,Math.max(width,32+ratio*frame.w,...nodes.map(n=>px(n.x+n.width)+16))),
    height:Math.min(16000,Math.max(280,32+ratio*frame.h,...nodes.map(n=>py(n.y+n.height)+16)))}}>
    <svg width="100%" height="100%" className="kb-edges" aria-hidden="true">
     <defs><marker id="kb-board-arrow" orient="auto-start-reverse" markerWidth="7" markerHeight="7" refX="6" refY="3.5">
      <path d="M0 0L7 3.5L0 7Z" fill="var(--accent)"/></marker></defs>
     {original.edges?.map(edge=>{
      const from=byId.get(edge.fromNode)!,to=byId.get(edge.toNode)!
      const [x,y]=pin(from,edge.fromSide,to),[x2,y2]=pin(to,edge.toSide,from)
      return <g key={edge.id}>
       <line x1={px(x)} y1={py(y)} x2={px(x2)} y2={py(y2)} stroke="var(--accent)" strokeWidth="1.4"
        markerStart={edge.fromEnd==='arrow'?'url(#kb-board-arrow)':undefined}
        markerEnd={edge.toEnd==='none'?undefined:'url(#kb-board-arrow)'}/>
       {edge.label&&<text x={px((x+x2)/2)} y={py((y+y2)/2)-6} textAnchor="middle" fill="var(--ink)" fontSize={11}>{edge.label.slice(0,30)}</text>}
      </g>
     })}
    </svg>
    {nodes.map(n=>{
     const f=n.type==='file'?linked.get(refKey(n.file!,true)):null
     const label=n.type==='file'?titleOf(n.file!):n.type==='group'?n.label||'分组':n.type==='link'?n.url:n.text
     const color=colorOf(n.color)
     return <div key={n.id} className={'kb-card kb-card-'+n.type} style={{left:px(n.x),top:py(n.y),width:Math.min(8000,n.width*ratio),height:Math.min(8000,n.height*ratio),borderColor:color}}>
      <button type="button" className="kb-grip" disabled={busy} aria-label={'移动 '+(label||'卡片').slice(0,60)}
       style={color?{backgroundColor:color+'22'}:undefined}
       onPointerDown={e=>{
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current={id:n.id,x:e.clientX,y:e.clientY,left:n.x,top:n.y,ratio}
       }}
       onLostPointerCapture={()=>{drag.current=null}}
       onPointerMove={e=>{
        const d=drag.current
        if(!d||d.id!==n.id||!e.buttons)return
        const x=Math.max(frame.left,Math.round(d.left+(e.clientX-d.x)/d.ratio))
        const y=Math.max(frame.top,Math.round(d.top+(e.clientY-d.y)/d.ratio))
        if(x!==n.x||y!==n.y)change(nodes.map(k=>k.id===n.id?{...k,x,y}:k))
       }}
       onKeyDown={e=>{
        if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return
        e.preventDefault()
        const x=Math.max(frame.left,n.x+(e.key==='ArrowLeft'?-15:e.key==='ArrowRight'?15:0))
        const y=Math.max(frame.top,n.y+(e.key==='ArrowUp'?-15:e.key==='ArrowDown'?15:0))
        change(nodes.map(k=>k.id===n.id?{...k,x,y}:k))
       }}><Grip size={14}/></button>
      {f?<button className="kb-board-file" title={f.path} onClick={()=>open(f)}>
       <strong><Icon kind={f.kind}/><span>{label}</span></strong>
       {f.preview&&<small>{f.preview}</small>}
       {f.kind==='image'&&<img alt={f.path} src={mediaURL(f.id)} loading="lazy"/>}</button>:
       <p>{label}{n.type==='file'&&<small> · 未找到文件</small>}</p>}
     </div>
    })}
   </div>
  </div>
 </>
}
