'use client'
import {lazy,useEffect,useMemo,useRef,useState,type PointerEvent as Pointer,type CSSProperties} from 'react'
import {ArrowLeft,ArrowRight,ArrowUpRight,BookOpen,ChevronRight,Eye,EyeOff,FileText,Focus,Layers3,LoaderCircle,Maximize2,Minus,Network,Plus,RefreshCw,Search,Sparkles,X} from 'lucide-react'
import {Failure,request,message,type Navigate} from './common'
import type {FileRef} from './types'
import type {Atlas,AtlasCard,AtlasEdge,AtlasNode,EdgeKind} from './atlasTypes'
import {arrange,clamp,labelFor,labelWidth,type Point} from './graphLayout'
import {useAgentPage,type KnowledgeTools} from '../global/page'
import './atlas.css'

type Props={actions:KnowledgeTools;focus:string;open:Navigate;cards:(f:FileRef)=>void;rev:number;reload:()=>void;create:()=>void}
type Picked={id:string;edge?:AtlasEdge}
const CardDetails=lazy(()=>import('./CardWall').then(m=>({default:m.CardDetails})))
const filters:[EdgeKind,string][]=[['manual','手写链接'],['ai','AI 关联'],['local','自动匹配'],['topic','主题与标签'],['card','卡片要点']]
const color=(k:EdgeKind)=>'var(--ka-'+k+')'
const styles=(k:EdgeKind)=>({'--ka-color':color(k)} as CSSProperties)
const nodeColor=(node:AtlasNode)=>node.type==='card'?color('card'):node.type==='topic'?color('topic'):node.read?color('ai'):'var(--ka-note)'
const identity={x:0,y:0,k:1}
const zoom=(v:typeof identity,k:number,p:Point)=>{
 const z=clamp(k,.36,4)
 return {k:z,x:p.x-(p.x-v.x)*z/v.k,y:p.y-(p.y-v.y)*z/v.k}
}
const shortFile=(n:AtlasNode):FileRef=>({id:n.id,path:n.path,kind:'md'})
type MapProps={nodes:AtlasNode[];edges:AtlasEdge[];selected:string;choose:(v:Picked)=>void}
function Plot({nodes,edges,selected,choose}:MapProps){
 const svg=useRef<SVGSVGElement>(null)
 const [size,resize]=useState({width:810,height:540}),[camera,pan]=useState(identity)
 const [hover,highlight]=useState(''),[edits,move]=useState<Record<string,Point>>({})
 const drag=useRef<{start:Point;pos:Point;id:string;pid:number;moved:boolean}|null>(null)
 const {width,height}=size
 const active=hover||selected
 const nodeById=useMemo(()=>new Map(nodes.map(n=>[n.id,n])),[nodes])
 const layout=useMemo(()=>arrange(nodes,edges,width,height),[nodes,edges,width,height])
 const linked=new Set<string>([active])
 for(const e of edges){if(e.a===active)linked.add(e.b);if(e.b===active)linked.add(e.a)}
 const plotted=layout.map(v=>({...v,...edits[v.id]}))
 const at=new Map(plotted.map(v=>[v.id,v]))
 const origin={x:width/2,y:height/2}
 useEffect(()=>{
  const el=svg.current!
  const obs=new ResizeObserver(entries=>{
   const r=entries[0].contentRect
   if(r.width&&r.height)resize({width:Math.round(r.width),height:Math.round(r.height)})
  })
  obs.observe(el)
  const wheel=(event:WheelEvent)=>{
   if(!event.ctrlKey&&!event.metaKey&&document.activeElement!==el&&!el.contains(document.activeElement))return
   event.preventDefault()
   const box=el.getBoundingClientRect()
   pan(v=>zoom(v,v.k*Math.exp(-event.deltaY*.0019),{x:event.clientX-box.left,y:event.clientY-box.top}))
  }
  el.addEventListener('wheel',wheel,{passive:false})
  return ()=>{obs.disconnect();el.removeEventListener('wheel',wheel)}
 },[])
 useEffect(()=>{pan(identity);move({});highlight('')},[width,height,nodes])
 function start(event:Pointer<SVGSVGElement>){
  if(event.button!==0||drag.current)return
  svg.current?.focus({preventScroll:true})
  const button=(event.target as Element).closest<SVGElement>('[data-node]')
  const id=button?.dataset.node||''
  const pos=at.get(id)||camera
  drag.current={id,pid:event.pointerId,pos:{x:pos.x,y:pos.y},start:{x:event.clientX,y:event.clientY},moved:false}
  event.currentTarget.setPointerCapture(event.pointerId)
 }
 function moving(event:Pointer<SVGSVGElement>){
  const d=drag.current
  if(!d||event.pointerId!==d.pid)return
  const x=event.clientX-d.start.x,y=event.clientY-d.start.y
  if(!d.moved&&Math.abs(x)+Math.abs(y)<4)return
  d.moved=true
  if(d.id)move(m=>({...m,[d.id]:{x:d.pos.x+x/camera.k,y:d.pos.y+y/camera.k}}))
  else pan(v=>({...v,x:d.pos.x+x,y:d.pos.y+y}))
 }
 function finish(event:Pointer<SVGSVGElement>){
  const d=drag.current
  if(!d||event.pointerId!==d.pid)return
  drag.current=null
  highlight('')
  if(!d.moved&&d.id)choose({id:d.id})
 }
 const names:{id:string;s:string;x:number;y:number;w:number}[]=[]
 const visible=plotted.slice().sort((a,b)=>Number(b.id===active)-Number(a.id===active)||Number(linked.has(b.id))-Number(linked.has(a.id)))
 for(const v of visible){
  if(nodes.length>42&&!linked.has(v.id)&&camera.k<1.4&&names.length>=19)continue
  const s=labelFor(nodeById.get(v.id)!.name,width<490?7:12),w=labelWidth(s)
  const x=clamp(v.x,w/2+2,width-w/2-2)
  const options=[{x,y:v.y+v.radius+17},{x,y:v.y-v.radius-17},
   {x:v.x+v.radius+w/2+7,y:v.y},{x:v.x-v.radius-w/2-7,y:v.y}]
  const place=options.find(({x,y})=>x-w/2>=1&&x+w/2<=width-1&&y>=12&&y<=height-54&&
   !names.some(n=>Math.abs(x-n.x)<(w+n.w)/2+3&&Math.abs(y-n.y)<23)&&
   !plotted.some(p=>p.id!==v.id&&Math.abs(p.x-x)<w/2+p.radius+2&&Math.abs(p.y-y)<p.radius+12))
  if(place||v.id===active)names.push({id:v.id,s,w,...(place||options[0])})
 }
 return <div className="ka-plot">
  <svg ref={svg} viewBox={'0 0 '+width+' '+height} role="group" tabIndex={0} aria-label="互动知识图谱"
   onPointerDown={start} onPointerMove={moving} onPointerUp={finish}
   onPointerLeave={()=>highlight('')} onPointerCancel={()=>{drag.current=null;highlight('')}}
   onKeyDown={e=>{if(e.key==='+'||e.key==='-')pan(v=>zoom(v,v.k*(e.key==='+'?1.22:.82),origin));if(e.key==='0')pan(identity)}}>
   <g transform={'translate('+camera.x+','+camera.y+')scale('+camera.k+')'}>
    {edges.map((e,i)=>{
     const a=at.get(e.a),b=at.get(e.b)
     if(!a||!b)return null
     const lit=e.a===active||e.b===active
     return <line key={i} x1={a.x} x2={b.x} y1={a.y} y2={b.y} stroke={color(e.kind)}
      strokeWidth={lit?2.2:1.3} opacity={lit?.92:hover?.14:.46} strokeDasharray={e.kind==='local'?'5 5':e.kind==='topic'?'2 4':undefined} strokeLinecap="round" pointerEvents="none"/>
    })}
    {plotted.map(v=>{
     const f=nodeById.get(v.id)!,r=v.radius,c=nodeColor(f),picked=v.id===selected,hot=v.id===active
     const name=names.find(n=>n.id===v.id)
     return <g key={v.id} className="ka-node" data-node={v.id} tabIndex={0} role="button" aria-pressed={picked}
       aria-label={(v.topic?'主题 ':f.card?'卡片 ':'笔记 ')+f.name+'，'+v.degree+' 条连接'}
       onPointerEnter={()=>{if(!drag.current)highlight(v.id)}} onPointerLeave={()=>highlight('')}
       onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose({id:v.id})}}}
       onClick={e=>{if(e.detail===0)choose({id:v.id})}} opacity={hover&&!linked.has(v.id)?.34:1}>
      <title>{f.card?f.name:f.path||f.name}</title>
      <circle cx={v.x} cy={v.y} r={Math.max(18,r+7)} fill="transparent"/>
      <circle className="ka-ring" cx={v.x} cy={v.y} r={r+6} fill={c} fillOpacity={hot?.17:.065}
       stroke={c} strokeWidth={picked?1.6:1} strokeOpacity={hot||picked?.8:0}/>
      {f.card?<rect x={v.x-r} y={v.y-r*.85} width={r*2} height={r*1.7} rx={4} fill={c} stroke="var(--shade)" strokeWidth={1.7}/>:
       v.topic?<rect x={v.x-r*.82} y={v.y-r*.82} width={r*1.64} height={r*1.64} rx={r*.42} fill={c}
       transform={'rotate(45 '+v.x+' '+v.y+')'} stroke="var(--shade)" strokeWidth={1.7}/>:
       <circle cx={v.x} cy={v.y} r={r} fill={c} stroke="var(--shade)" strokeWidth={2}/>}
      {r>=10&&(v.topic?<text x={v.x} y={v.y+4} fill="white" fontSize={12} fontWeight={600} textAnchor="middle">#</text>:
       f.card?<Layers3 x={v.x-6} y={v.y-6} size={12} color="white"/>:f.read?<Sparkles x={v.x-6} y={v.y-6} size={12} color="white"/>:<FileText x={v.x-6} y={v.y-6} size={12} color="white"/>)}
      {name&&<g><rect x={name.x-name.w/2} y={name.y-11} width={name.w} height={22} rx={6}
       fill={picked?c:'var(--shade)'} fillOpacity={picked?1:.91}/>
       <text x={name.x} y={name.y+4} fontWeight={picked?650:500} fill={picked?'white':'var(--ink)'} fontSize={12} textAnchor="middle">{name.s}</text></g>}
     </g>
    })}
   </g>
  </svg>
  <div className="ka-zoom">
   <button onClick={()=>pan(v=>zoom(v,v.k/1.25,origin))} aria-label="缩小图谱"><Minus size={15}/></button>
   <span>{Math.round(camera.k*100)}%</span>
   <button onClick={()=>pan(v=>zoom(v,v.k*1.25,origin))} aria-label="放大图谱"><Plus size={15}/></button>
   <button onClick={()=>{pan(identity);move({})}} aria-label="复位图谱" title="复位图谱"><Maximize2 size={15}/></button>
  </div>
  <small className="ka-help">拖动节点或画布 · 点击查看关联</small>
 </div>
}

function Inspector({node,all,edges,chosen,choose,open,cards,expand,inspect}:{node:AtlasNode;all:AtlasNode[];edges:AtlasEdge[];chosen:Picked;choose:(v:Picked)=>void;open:Navigate;cards:Props['cards'];expand?:()=>void;inspect:(card:AtlasCard)=>void}){
 const adjacent=edges.filter(e=>e.a===node.id||e.b===node.id)
 const peer=(e:AtlasEdge)=>all.find(n=>n.id===(e.a===node.id?e.b:e.a))!
 const chosenEdge=chosen.edge&&adjacent.find(e=>e.a===chosen.edge?.a&&e.b===chosen.edge?.b&&e.kind===chosen.edge.kind)
 return <section className="ka-inspect" aria-label="节点详情">
  <div className="ka-type" style={{color:nodeColor(node)}}>{node.card?node.read?'AI 精读卡片':'原文卡片':node.type==='topic'?'主题或关键词':node.read?'已精读笔记':'原始笔记'}</div>
  <h3 title={node.path}>{node.name}</h3>
  {node.summary&&<p>{node.summary}</p>}
  {node.tags.length>0&&<div className="ka-pills">{node.tags.slice(0,5).map(t=><span key={t}>{t}</span>)}</div>}
  {node.type==='note'&&<div className="kb-controls ka-actions">
   <button className="il-btn" onClick={()=>open(shortFile(node))}>打开笔记<ArrowUpRight size={14}/></button>
   {node.cards>0&&<button className="il-link" onClick={()=>cards(shortFile(node))}><Layers3 size={15}/>{node.cards} 张卡片</button>}
   {expand&&<button className="il-link" onClick={expand}><Focus size={14}/>展开局部图谱</button>}
   {!expand&&node.cards>8&&<span className="kb-hint">图中选取 8 张卡片，可打开卡片列表查看全部。</span>}
  </div>}
  {node.card&&<div className="kb-controls ka-actions">
   <button className="il-btn" onClick={()=>inspect(node.card!)}>查看原文依据<ArrowUpRight size={14}/></button>
   <button className="il-link" onClick={()=>cards(node.card!.file)}><Layers3 size={14}/>本篇卡片</button>
  </div>}
  {chosenEdge&&<div className="ka-why" style={styles(chosenEdge.kind)}><strong>{chosenEdge.label}</strong>{chosenEdge.reason}</div>}
  <div className="ka-peers">
   <h4>相邻节点 <span>{adjacent.length}</span></h4>
   {adjacent.map((e,i)=>{const other=peer(e)
    return <button key={i} style={styles(e.kind)} onClick={()=>choose({id:other.id,edge:e})}>
     <span><small>{e.label}</small><b>{other.name}</b>{e.kind!=='topic'&&<em>{e.reason}</em>}</span><ChevronRight size={15}/>
    </button>})}
   {!adjacent.length&&<p>当前筛选范围内没有关联。可以调整图谱筛选，或用知识 Agent 对照更多资料。</p>}
  </div>
 </section>
}

export default function AtlasView({actions,focus,open,cards,rev,reload,create}:Props){
 const [data,set]=useState<Atlas|null>(null),[error,fail]=useState(''),[busy,wait]=useState(true)
 const [detail,inspect]=useState<AtlasCard|null>(null)
 const [chosen,choose]=useState<Picked>({id:focus}),[center,pin]=useState(focus),[q,query]=useState('')
 const [hidden,hide]=useState<EdgeKind[]>([]),[isolated,all]=useState(true),[page,turn]=useState(0)
 useEffect(()=>{pin(focus);choose({id:focus});query('');turn(0)},[focus])
 useEffect(()=>{
  let alive=true
  wait(true);fail('')
  const timer=setTimeout(async()=>{
   try{
    const next=await request<Atlas>('atlas',{id:center||undefined,query:q,page})
    if(!alive)return
    if(page&&!next.shown)turn(0)
    else set(next)
   }catch(e){if(alive){fail(message(e));set(null)}}finally{if(alive)wait(false)}
  },q?170:0)
  return ()=>{alive=false;clearTimeout(timer)}
 },[q,center,page,rev])
 const edges=useMemo(()=>(data?.edges||[]).filter(e=>!hidden.includes(e.kind)),[data,hidden])
 const nodes=useMemo(()=>{
  const linked=new Set(edges.flatMap(e=>[e.a,e.b]))
  return (data?.nodes||[]).filter(n=>n.type==='note'?isolated||linked.has(n.id):linked.has(n.id))
 },[data,hidden,isolated,edges])
 const node=nodes.find(f=>f.id===chosen.id)||nodes.find(f=>f.type==='note')||nodes[0]
 useAgentPage(actions.slot,{
  page:'graph',query:q,loading:busy,editing:!!detail,error,more:data?.more,selected:node?.id,
  file:node?.type==='note'?shortFile(node):node?.card?.file,knowledge:actions,
  items:nodes.map(n=>({id:n.id,label:n.name,hint:n.type==='topic'?'主题':n.type==='note'?'笔记':'卡片'})),
  describe(key){
   const picked=nodes.find(c=>c.id===key)
   return picked&&[picked.name,picked.summary,'相邻节点 '+edges.filter(e=>e.a===key||e.b===key).length+' 个'].filter(Boolean).join('\n')
  },
  find(text){query(text);turn(0)},
  open(id){
   if(!nodes.some(n=>n.id===id))return false
   choose({id})
   return true
  }
 })
 const cardCount=nodes.filter(n=>n.type==='card').length
 const hasCards=data?.nodes.some(n=>n.type==='card')
 function local(id:string){pin(id);query('');turn(0);all(true);hide(k=>k.filter(x=>x!=='card'));choose({id})}
 function reset(){pin('');query('');turn(0);hide([]);all(true);choose({id:''})}
 return <section className="ka-wrap" aria-label="知识图谱视图">
  <header className="kb-row ka-top">
   <div className="kb-controls ka-filters">
    {filters.map(([key,label])=>key==='card'&&!hasCards?null:<button key={key} style={styles(key)} aria-pressed={!hidden.includes(key)}
     onClick={()=>hide(k=>k.includes(key)?k.filter(e=>e!==key):[...k,key])}><i/>{label}<small>{data?.edges.filter(e=>e.kind===key).length||0}</small></button>)}
   </div>
   <div className="kb-search"><Search size={15}/><input placeholder="搜索笔记或主题" aria-label="搜索图谱" value={q} maxLength={110} onChange={e=>{query(e.target.value);turn(0)}}/>
    {q&&<button aria-label="清空图谱搜索" onClick={()=>query('')}><X size={14}/></button>}</div>
  </header>
  <div className="kb-row ka-caption">
   <div className="kb-controls">
    <strong>{center?'局部图谱':'全库图谱'}</strong>
    <span>{nodes.filter(n=>n.type==='note').length} 篇笔记 · {nodes.filter(n=>n.type==='topic').length} 个主题{cardCount?' · '+cardCount+' 张卡片':''} · {edges.length} 条连接</span>
    {!!center&&<button className="il-link" onClick={reset}><Focus size={14}/>回到全库</button>}
   </div>
   <div className="kb-controls">
    {data&&(page>0||data.more)&&<>
     <button className="il-icon" disabled={busy||!page} aria-label="图谱上一页" onClick={()=>turn(page-1)}><ArrowLeft size={14}/></button>
     <span>第 {page+1} / {Math.ceil(data.total/220)} 页</span>
     <button className="il-icon" disabled={busy||!data.more} aria-label="图谱下一页" onClick={()=>turn(page+1)}><ArrowRight size={14}/></button>
    </>}
    <button className="il-link" onClick={()=>all(v=>!v)}>{isolated?<EyeOff size={14}/>:<Eye size={14}/>}{isolated?'隐藏孤点':'显示孤点'}</button>
    <button className="il-icon" aria-label="刷新图谱" onClick={reload}><RefreshCw size={14} className={busy?'il-spin':''}/></button>
   </div>
  </div>
  <Failure text={error}/>
  {node&&data?<div className="ka-map">
   <Plot nodes={nodes} edges={edges} selected={node.id} choose={choose}/>
   <Inspector key={node.id} node={node} all={nodes} edges={edges} chosen={chosen} choose={choose} open={open} cards={cards} inspect={inspect}
    expand={node.type==='note'&&center!==node.id&&!(data.shown===1&&hasCards)?()=>local(node.id):undefined}/>
  </div>:busy?<div className="kb-loading"><LoaderCircle size={20} className="il-spin"/>准备图谱…</div>:
   !error&&<div className="ka-empty"><Network size={36} strokeWidth={1.25}/>
    <h3>{q||!isolated||center?'当前范围内没有节点':'第一篇笔记就是图谱的起点'}</h3>
    <p>笔记、原文链接、共同主题和自动关联会呈现在这里。</p>
    {q||!isolated||center?<button className="il-btn" onClick={reset}>查看全库</button>:<button className="il-btn" onClick={create}><BookOpen size={15}/>写一篇笔记</button>}
   </div>}
  {detail&&<CardDetails card={detail} open={open} close={()=>inspect(null)}/>}
 </section>
}
