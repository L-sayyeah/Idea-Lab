'use client'
import {useId,useLayoutEffect,useRef,type ReactNode} from 'react'
import {Check,ChevronRight,ChevronDown,ChevronUp,History,RotateCcw,Sparkles,X} from 'lucide-react'
import {useAgentInbox} from './AgentInbox'
import {spiritState} from './spirit'
import type {AgentNotice,AgentTurn} from './projectAgent'
import './agentSpirit.css'

// An original little lab companion. The shell, face, antenna and orbit move
// independently. All gradients are local so no tracking or asset fetch is needed.
export function SpiritArt(){
 const k='sprite'+useId().replace(/[^a-z0-9]/gi,'')
 const paint=(part:string)=>'url(#'+k+part+')'
 return <svg className="sp-art" viewBox="0 0 104 104" width="86" height="86" fill="none" aria-hidden="true">
  <defs>
   <radialGradient id={k+'shell'} cx=".32" cy=".16" r=".85">
    <stop stopColor="#fff"/><stop offset=".32" stopColor="#fffdfa"/><stop offset=".65" stopColor="var(--sp-pale)"/>
    <stop offset=".87" stopColor="var(--sp-soft)"/><stop offset="1" stopColor="var(--sp-base)"/>
   </radialGradient>
   <radialGradient id={k+'light'} cx=".28" cy=".16" r=".85">
    <stop stopColor="#fff"/><stop offset=".35" stopColor="var(--sp-glow)"/>
    <stop offset=".63" stopColor="var(--sp-base)"/><stop offset="1" stopColor="var(--sp-ink)"/>
   </radialGradient>
   <linearGradient id={k+'glass'} x1=".1" y1=".03" x2=".35" y2="1">
    <stop stopColor="#555661"/><stop offset=".4" stopColor="#21222c"/><stop offset=".78" stopColor="#13151e"/><stop offset="1" stopColor="#35323f"/>
   </linearGradient>
   <linearGradient id={k+'band'} x1="0" y1=".55" x2="1" y2=".45">
    <stop stopColor="var(--sp-ink)"/><stop offset=".35" stopColor="var(--sp-base)"/><stop offset=".6" stopColor="var(--sp-glow)"/><stop offset="1" stopColor="var(--sp-base)"/>
   </linearGradient>
   <radialGradient id={k+'shadow'}><stop stopColor="var(--sp-ink)" stopOpacity=".31"/><stop offset=".65" stopColor="var(--sp-ink)" stopOpacity=".11"/><stop offset="1" stopColor="var(--sp-base)" stopOpacity="0"/></radialGradient>
  </defs>
  <ellipse className="sp-shadow" cx="52" cy="93" rx="34" ry="6" fill={paint('shadow')}/>
  <g className="sp-flight">
   <g className="sp-jump">
    <circle className="sp-wave" cx="52" cy="53" r="35" stroke="var(--sp-base)" strokeWidth="2"/>
    <g className="sp-scan">
     <circle cx="52" cy="53" r="38" stroke="var(--sp-soft)" strokeWidth="1.3" strokeDasharray="2 6"/>
     <path d="M14 53a38 38 0 0 1 38-38" stroke="var(--sp-base)" strokeWidth="3" strokeLinecap="round"/>
     <circle cx="52" cy="15" r="4" fill={paint('light')}/>
    </g>
    <path d="M8 67C1 53 94 25 96 40" stroke={paint('band')} strokeWidth="2.8" strokeLinecap="round"/>
    <g className="sp-stem">
     <path d="M52 30Q51 19 61 14" stroke="var(--sp-ink)" strokeWidth="3" strokeLinecap="round"/>
     <circle cx="62" cy="13" r="5.3" fill={paint('light')} stroke="white" strokeWidth="1.25"/>
    </g>
    <ellipse cx="22.5" cy="54" rx="6" ry="10" fill={paint('light')}/>
    <ellipse cx="81.5" cy="54" rx="6" ry="10" fill={paint('light')}/>
    <path d="M52 22C72 22 83 35 83 54C83 73 70 84 52 84C34 84 21 73 21 54C21 35 32 22 52 22Z" fill={paint('shell')} stroke="var(--sp-soft)" strokeWidth="1.4"/>
    <path d="M30 35Q41 21 62 26" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" opacity=".93"/>
    <g className="sp-face">
     <path d="M27 52C27 40 35 35 52 35C69 35 77 40 77 52C77 65 67 68 52 68C37 68 27 65 27 52Z" fill={paint('glass')} stroke="#fff" strokeWidth="1.8"/>
     <path d="M33 44Q42 37 60 39" stroke="#fff" strokeOpacity=".27" strokeWidth="1.6" strokeLinecap="round"/>
     <g className="sp-gaze">
      <g className="sp-blink" fill="var(--sp-eye)">
       <rect x="39.5" y="45.5" width="6" height="12.5" rx="3"/>
       <rect x="58.5" y="45.5" width="6" height="12.5" rx="3"/>
      </g>
      <path className="sp-smile" d="M37.5 53q4.8-9 9.6 0M56.9 53q4.8-9 9.6 0" stroke="var(--sp-eye)" strokeWidth="3.9" strokeLinecap="round"/>
      <g className="sp-dots" fill="var(--sp-eye)"><circle cx="41" cy="52" r="3"/><circle cx="52" cy="52" r="3"/><circle cx="63" cy="52" r="3"/></g>
      <path d="M34 57h3m30 0h3" stroke="var(--sp-glow)" strokeWidth="2" opacity=".6" strokeLinecap="round"/>
     </g>
    </g>
    <path d="M96 40C103 54 10 82 8 67" stroke={paint('band')} strokeWidth="3.4" strokeLinecap="round"/>
    <circle cx="16" cy="70" r="4" fill={paint('light')} stroke="#fff" strokeWidth="1.1"/>
    <g className="sp-stars" fill="var(--sp-base)">
     <path d="M22 15q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9Z"/>
     <path d="M85 62q1 7 7 8-6 1-7 8-1-7-7-8 6-1 7-8Z"/>
     <path d="M77 13q1 4 5 5-4 1-5 5-1-4-5-5 4-1 5-5Z"/>
    </g>
   </g>
  </g>
 </svg>
}

type SpiritProps={project?:number;name?:string;open:boolean;toggle:()=>void;close:()=>void;reveal?:()=>void;
 active?:boolean;children?:ReactNode;viewing?:boolean}
export function AgentSpirit({project,name,open,toggle,close,reveal,active,children,viewing}:SpiritProps){
 const {items}=useAgentInbox()
 const {global,target,mood,showReceipt}=spiritState(project,items,open,active)
 const label=mood==='thinking'?'思考中':mood==='ready'?'回答好了':mood==='failed'?'需要重试':''
 const host=useRef<HTMLElement>(null),button=useRef<HTMLButtonElement>(null)
 const onClose=useRef(close)
 onClose.current=close
 const promptId=useId()
 useLayoutEffect(()=>{
  if(!open)return
  const el=host.current!
  const viewport=window.visualViewport
  const position=()=>{
   const gap=viewport?Math.max(0,innerHeight-viewport.height-viewport.offsetTop):0
   el.style.setProperty('--sp-keyboard',gap+'px')
   el.style.setProperty('--sp-visible',(viewport?.height||innerHeight)+'px')
  }
  const escape=(event:KeyboardEvent)=>{
   if(event.key!=='Escape'||event.isComposing||event.defaultPrevented||document.querySelector('dialog[open]'))return
   event.preventDefault()
   onClose.current()
   button.current?.focus({preventScroll:true})
  }
  const outside=(event:PointerEvent)=>{
   if(el.contains(event.target as Node)||document.querySelector('dialog[open]')||el.querySelector('[aria-busy="true"]'))return
   onClose.current()
  }
  position()
  if(global)document.addEventListener('pointerdown',outside)
  viewport?.addEventListener('resize',position)
  viewport?.addEventListener('scroll',position)
  window.addEventListener('keydown',escape)
  return ()=>{
   el.style.removeProperty('--sp-keyboard')
   el.style.removeProperty('--sp-visible')
   viewport?.removeEventListener('resize',position)
   viewport?.removeEventListener('scroll',position)
   document.removeEventListener('pointerdown',outside)
   window.removeEventListener('keydown',escape)
  }
 },[open,global])
 function visit(){
  if(!target)return
  if(!global&&reveal)reveal()
  else location.hash='idea/'+target.idea+(target.state==='ready'?'/reply':target.state==='failed'?'/chat':'')
 }
 const waiting=mood==='thinking'
 const action=global?(open?'收起全局 Agent':'唤醒全局 Agent'):
  open?'收起提问':showReceipt?mood==='ready'?'展开新回答':'取回失败的提问':'唤醒项目精灵'
 const badge=label&&(global?'项目 · ':'')+label
 const hint=global?'全局 Agent':name?'项目 · '+name:'项目 Agent'
 return <aside ref={host} className="sp-home" data-mood={mood} data-awake={open}
  data-scope={global?'global':'project'} data-project={project} aria-label="Idea Lab 精灵">
  <span className="sp-sr" role="status" aria-live="polite">{badge}</span>
  {open?<div className="sp-input" id={promptId}>{children}</div>:
   label&&!viewing?<button className="sp-badge" type="button" onClick={visit} disabled={!target}
    aria-label={waiting?'查看后台进度':mood==='failed'?'处理失败的提问':'查看回答'}>
    {waiting?<i className="sp-pulse"/>:mood==='ready'?<Check size={14}/>:<RotateCcw size={13}/>}
    <span>{badge}</span>{!waiting&&<ChevronRight size={13}/>}
   </button>:<span className="sp-hello" aria-hidden="true">{hint}</span>}
  <button type="button" className="sp-toggle" ref={button} aria-label={action} title={open||showReceipt?action:hint}
   aria-expanded={open} aria-controls={open?promptId:undefined}
   onClick={showReceipt?visit:toggle}>
   <SpiritArt/>
  </button>
 </aside>
}


type FoldProps={open:boolean;unread?:AgentNotice;working:boolean;question:string;turn?:AgentTurn;engine?:string;
 children?:ReactNode;toggle:()=>void;hide:()=>void;history:()=>void;follow:()=>void;error?:string}
export function AnswerFold({open,unread,working,question,turn,engine,children,toggle,hide,history,follow,error}:FoldProps){
 const host=useRef<HTMLElement>(null)
 const detail=useRef<HTMLDivElement>(null)
 const id=useId()
 const failed=unread?.state==='failed'
 const mood=working?'thinking':failed?'failed':unread?.state==='ready'?'ready':'read'
 useLayoutEffect(()=>{
  if(!open)return
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
  const area=detail.current
  const height=area?.getBoundingClientRect().height||0
  const animation=area&&!reduce?area.animate(
   [{height:'0px',opacity:0,overflow:'hidden'},{height:height+'px',opacity:1,overflow:'hidden'}],
   {duration:285,easing:'cubic-bezier(.2,.78,.28,1)'}):undefined
  const frame=requestAnimationFrame(()=>{
   const el=host.current
   if(!el)return
   el.querySelector<HTMLButtonElement>('.sp-summary')?.focus({preventScroll:true})
   const box=el.getBoundingClientRect()
   // Keep the current paragraph in view. Move only as far as needed to read
   // the answer, leaving the project tabs and some source context on screen.
   const margin=Math.min(104,innerHeight*.2)
   const extra=box.top+Math.min(height+52,innerHeight-margin-80)+74-innerHeight
   const delta=box.top<12?box.top-margin:Math.max(0,Math.min(box.top-margin,extra))
   if(delta)window.scrollBy({top:delta,behavior:reduce?'instant':'smooth'})
  })
  return ()=>{cancelAnimationFrame(frame);animation?.cancel()}
 },[open,turn?.id])
 return <section ref={host} className="pa sp-fold" data-mood={mood} aria-label="项目回答">
  <div className="sp-line">
   <button type="button" className="sp-summary" onClick={toggle} aria-expanded={open} aria-controls={id}
    aria-label={working?'查看提问进度':failed?'取回问题':open?'折叠回答':'展开回答'}>
    {working?<i className="sp-pulse"/>:failed?<RotateCcw size={16}/>:open?<ChevronDown size={17}/>:<ChevronRight size={17}/>}
    <b>{working?'后台思考中':failed?'未完成':mood==='ready'?'新回答':'项目回答'}</b>
    <span>{question||'项目 Agent'}</span>
   </button>
   <button type="button" className="sp-action" aria-label="完整对话记录" title="完整对话记录" onClick={history}><History size={16}/></button>
   {!working&&mood==='read'&&<button type="button" className="sp-action" onClick={hide} aria-label="隐藏本条回答"><X size={16}/></button>}
  </div>
  <div ref={detail} className="sp-detail" id={id} hidden={!open}>
   {open&&(turn?<><div className="sp-attribution"><Sparkles size={15}/>{engine||turn.reply.engine}<span>仅自己可见</span></div>
    {children}
    <div className="sp-follow"><button type="button" onClick={follow}>继续追问 <ChevronUp size={14}/></button>
     <button type="button" onClick={toggle}>收起回答</button></div></>:
    <p role="status">{error||'正在取回回答…'}</p>)}
  </div>
 </section>
}
