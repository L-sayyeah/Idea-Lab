'use client'
import {useEffect,useRef,useState} from 'react'
import {ArrowUp,CalendarClock,FileStack,GitFork,LoaderCircle,Maximize2,Settings2,Sparkles,Wallpaper,X} from 'lucide-react'
import {useScenes} from '../scenes/SceneWorkspace'
import type {WikiConfig,WikiStatus} from './wikiTypes'
import {activeChoices,type Controls} from '../global/session'
import {Conversation,examples} from '../global/Conversation'

export const beijing=(date:string)=>new Date(date).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
export function planLabel(c:WikiConfig){
 return c.auto?c.trigger==='daily'?'每天 '+c.time+' · 北京时间':'保存后整理':'仅听指令'
}
export type Turn={text:string;reply:string}
type Props={state:WikiStatus;busy:string;ask:(text:string,forceModel?:boolean)=>void;turn?:Turn;setup:()=>void;visit:(page:'cards'|'graph')=>void;spirit?:Controls}
function CommandInput({busy,ask,spirit,compact=false}:Pick<Props,'busy'|'ask'|'spirit'>&{compact?:boolean}){
 const [local,edit]=useState('')
 const {draft,write}=spirit??{draft:local,write:edit}
 const field=useRef<HTMLInputElement>(null)
 useEffect(()=>{
  if(compact)field.current?.focus({preventScroll:true})
 },[compact])
 return <form className="kw-say" onSubmit={e=>{
  e.preventDefault()
  if(!busy&&draft.trim()){write('');ask(draft.trim())}
 }}>
  <input ref={field} type="text" aria-label="告诉全局 Agent" placeholder={spirit?examples[spirit.page?.page||'library']:'试试「每天晚上 9 点整理新文件」'} value={draft} autoComplete="off"
   onChange={e=>write(e.target.value)} maxLength={spirit?800:200} readOnly={!!busy}
   onKeyDown={e=>{if(e.key==='Enter'&&(e.nativeEvent.isComposing||e.keyCode===229))e.preventDefault()}}/>
  <button type="submit" disabled={!!busy||!draft.trim()} aria-label="发送指令">{busy?<LoaderCircle className="il-spin" size={17}/>:<ArrowUp size={18}/>}</button>
 </form>
}
type CompactProps=Omit<Props,'visit'|'state'|'spirit'>&{spirit:Controls;state:WikiStatus|null;expand:()=>void;close:()=>void;daily:()=>void;retry:()=>void;error:string}
function suggestionsFor(spirit:Controls,scene:ReturnType<typeof useScenes>['scene']){
 const last=spirit.thread.turns.at(-1)
 const p=spirit.page,choices=activeChoices(spirit)
 if(!p||!last||last.op==='wiki'||last.op==='wikiOne')return []
 if(last.op==='scene'){
  const rain=scene.weather.find(p=>p.kind==='rain'),snow=scene.weather.find(p=>p.kind==='snow')
  if(rain&&snow)return ['雨小点雪大点','只停雨','撤销背景']
  if(rain)return [rain.amount>=1.62?'换成小雨':'下大雨','再加点雪','撤销背景']
  if(snow)return [snow.amount>=1.62?'换成小雪':'下大雪','再加点雨','撤销背景']
  return ['再慢一点','只在留白处显示','撤销背景']
 }
 if(p.editing)return ['我能做什么','查看进度']
 if(choices?.related&&choices.items.length)return ['打开第一个','这篇的图谱','这篇的卡片']
 if(p.page==='notes'&&p.file&&(last.op==='select'||choices?.cursor!==undefined||last.op==='tool'))return ['这篇讲了什么','相关笔记','本篇图谱']
 if(p.query)return [choices?.items.length?'打开第一个':'查看当前页面',p.page==='notes'?'日志也找一下':'知识库也找一下','清空搜索']
 if(p.page==='library')return ['我的任务',p.grid?'换成列表':'换成画廊','最近在忙什么']
 if(p.page==='journal')return ['新建日志','打开第一条','去知识库']
 if(p.page==='graph')return ['看看当前页面','相关笔记','本篇卡片']
 if(p.page==='cards')return ['打开第一张','看看当前页面','去知识库']
 return ['新建笔记','查看进度','知识图谱']
}
export function StandaloneCommands({busy,ask,spirit}:Pick<Props,'busy'|'ask'>&{spirit:Controls}){
 return <div className="kw-commands">
  <Conversation spirit={spirit} busy={busy} ask={ask}/>
  <CommandInput busy={busy} ask={ask} spirit={spirit}/>
 </div>
}
export function SpiritCommands({state,busy,ask,turn,setup,spirit,expand,close,daily,retry,error}:CompactProps){
 const scenes=useScenes()
 const follow=suggestionsFor(spirit,scenes.scene)
 const c=state?.config
 const pending=state&&(c?.newOnly?state.unread:state.pending)
 const reading=state?.progress[0]
 const activity=state?.busy?'正在精读':state?.waitingUntil?'等待额度恢复':state?.queued?'已排队':pending?pending+' 篇待整理':'暂无待整理文件'
 return <section className="kw-quick" aria-label="全局 Agent" aria-busy={!!busy}>
  <div className="kw-quick-head">
   <strong><Sparkles size={15}/>全局 Agent</strong>
   <button className="sp-action" type="button" title="动态背景" aria-label="动态背景" disabled={!!busy} onClick={()=>{close();scenes.open()}}><Wallpaper size={16}/></button>
   <button className="sp-action" type="button" title="整理设置" aria-label="整理设置" disabled={!state||!!busy} onClick={setup}><Settings2 size={16}/></button>
   <button className="sp-action" type="button" title="展开全局 Agent" aria-label="展开全局 Agent" disabled={!!busy} onClick={expand}><Maximize2 size={15}/></button>
   <button className="sp-action" type="button" aria-label="关闭指令窗口" onClick={close}><X size={17}/></button>
  </div>
  <Conversation spirit={spirit} busy={busy} ask={ask} compact/>
  {error?<div className="kw-quick-error" role="alert">{error}
   {error.includes('插件已关闭')?<button onClick={expand}>管理插件</button>:<button onClick={retry}>重试</button>}</div>:
   !state||!c?<p className="sp-info" role="status">正在读取个人知识库…</p>:<>
    {!turn&&<div className="kw-quick-state">
     <span title={c.folder||'个人知识库'}>{c.folder||'个人知识库'}</span>
     <span>{activity}</span>
    </div>}
    <div className="kw-quick-reply" aria-live="polite">
     {!turn&&state.notice&&<p>{state.notice}</p>}
     {!turn&&reading&&<p>{reading.path} · 已读 {reading.done} / {reading.total} 段</p>}
     {!turn&&!state.notice&&!reading&&state.granted&&<p>{planLabel(c)} · 今日后台 {state.used} / {c.cap} 次</p>}
    </div>
   </>}
   <div className="kw-quick-actions">
    {follow.length?follow.map(text=><button key={text} disabled={!!busy} onClick={()=>ask(text)}>{text}</button>):state&&<>
     <button disabled={!!busy} onClick={()=>ask('帮我整理知识库')}>帮我整理</button>
     <button disabled={!!busy} onClick={daily}>每天定时</button>
     <button disabled={!!busy} onClick={()=>ask('查看进度')}>查看进度</button>
    </>}
   </div>
   <CommandInput compact busy={busy} ask={ask} spirit={spirit}/>
 </section>
}
export function WikiCommands({state,busy,ask,turn,setup,visit,spirit}:Props){
 const c=state.config
 const count=c.newOnly?state.unread:state.pending
 const latest=state.runs.find(r=>r.remaining&&!r.undone)
 const current=state.progress[0]
 const suggestions=['帮我整理知识库','每天晚上 9 点整理新文件','查看进度',...(c.auto||state.job?['暂停自动整理']:[])]
 return <div className="kw-commands">
  <section className="kw-progress kw-home">
   <div className="kb-row">
    <strong><Sparkles size={17}/>{state.busy?'正在精读':state.waitingUntil?'等待额度恢复':state.queued?'已排队':count?count+' 篇待整理':'暂无待整理文件'}</strong>
    <button className="il-link" onClick={setup} disabled={!!busy}><Settings2 size={15}/>{state.granted?'整理设置':'配置知识整理'}</button>
   </div>
   <p>{c.folder||'全部个人笔记'} · 已精读 {state.compiled} / {state.total} 篇{state.granted&&' · 今日后台调用 '+state.used+' / '+c.cap+' 次'}</p>
   <div className="kw-meter"><i style={{width:(state.total?100*state.compiled/state.total:0)+'%'}}/></div>
   {state.granted&&<p className="kw-schedule"><CalendarClock size={15}/>{planLabel(c)} · {c.newOnly?'仅新文件':'新增和修改'}
    {(state.waitingUntil||c.nextAt)&&' · 下次 '+beijing((state.waitingUntil||c.nextAt)!)}</p>}
   {current&&<p>{current.path} · 已读 {current.done} / {current.total} 段</p>}
   {state.job&&<p>{state.job.origin==='command'?'指令任务':'定时任务'} · {state.job.folder||'全部个人笔记'} · 关闭页面后仍会继续</p>}
  </section>
  {spirit?<Conversation spirit={spirit} busy={busy} ask={ask}/>:<div className="kw-chat" aria-live="polite">
   {turn?<><p className="kw-user">{turn.text}</p><p>{turn.reply}</p></>:
    <p>我可以帮你通读笔记、提炼知识卡，找出笔记间有原文支持的关联。{state.granted?'告诉我现在整理，或指定每天的时间。':'首次使用时确认一次模型和范围，以后直接下指令即可。'}</p>}
   {latest&&<small>最近一次整理 · {beijing(latest.at)} · {latest.notes} 篇笔记 · {latest.edges} 条关联</small>}
  </div>}
  {spirit&&<CommandInput busy={busy} ask={ask} spirit={spirit}/>}
  <div className="kw-suggest" role="group" aria-label="常用指令">
   {suggestions.map(text=><button key={text} type="button" disabled={!!busy} onClick={()=>ask(text)}>{text}</button>)}
  </div>
  {!spirit&&<CommandInput busy={busy} ask={ask}/>}
  <div className="kb-row kw-shortcuts">
   <small>{spirit?'对话只在本页暂存。草稿需手动保存。':'只在个人知识库中操作。空队列不调用模型。'}</small>
   <div><button className="il-link" disabled={!!busy} onClick={()=>visit('cards')}><FileStack size={14}/>知识卡片</button>
    <button className="il-link" disabled={!!busy} onClick={()=>visit('graph')}><GitFork size={14}/>知识图谱</button></div>
  </div>
 </div>
}
