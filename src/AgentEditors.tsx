import {useState} from 'react'
import {ArrowUpRight,Check,SlidersHorizontal} from 'lucide-react'
import {api} from './client'
import {Sheet,useTask} from './WorkspaceEditors'
import {JournalInput,useJournalImages} from './JournalInput'
import {localProvider} from './models'
import type {Idea} from './types'
import {writes,type AgentStatus,type AgentSettings,type Brief} from './projectAgent'

export type Proposal=NonNullable<Brief['action']>
export type Page='note'|'journal'|'tasks'|'development'|'readme'
type Common={idea:Idea;close:()=>void}
export function AgentSettingsSheet({idea,status,close,save,models}:Common&{
 status:AgentStatus;save:(input:object)=>Promise<void>;models:()=>void
}){
 const request=useTask()
 const [state,edit]=useState(status.config)
 const [consent,agree]=useState(false),[approve,confirm]=useState(false)
 const {model,repository}=status
 const profile=model.active&&model.items.find(x=>x.provider===model.active)
 const available=!!profile&&!model.legacy&&(!repository?.private||localProvider(profile.provider))
 const owner=idea.access==='owner'
 const using=state.scope!=='none'
 const scheduled=state.watch&&state.daily!=='legacy'
 function change(fields:Partial<AgentSettings>){
  if('scope' in fields||'autoModel' in fields)agree(false)
  if('daily' in fields||'watch' in fields)confirm(false)
  edit({...state,...fields})
 }
 function submit(){
  void request.run(async()=>{
   await save({action:'settings',revision:status.revision,watch:state.watch,scope:state.scope,time:state.time,
    focus:state.focus,autoModel:state.watch&&using&&state.autoModel,dailyMode:scheduled?state.daily:'legacy',
    modelRevision:model.revision,consent,confirmAuto:approve})
   close()
  })
 }
 return <Sheet title="项目 Agent 设置" {...request} close={close} submit={submit}
  footer={<button type="submit" className="il-btn il-primary" disabled={(using&&(!available||!consent))||(scheduled&&!approve)}>
   <Check size={15}/>保存设置</button>}>
  {owner?<div className="dl-box dl-stack">
   <label className="il-consent"><input type="checkbox" checked={state.watch} onChange={e=>change({watch:e.target.checked})}/>常驻分析 · 服务运行时持续检查变化</label>
   {state.watch?<><label>每日开发日志<select value={state.daily} onChange={e=>change({daily:e.target.value as AgentSettings['daily']})}>
    <option value="legacy">沿用开发进展中的草稿设置</option>
    <option value="personal">自动写入 · 仅我可见</option>
    <option value="team">自动写入 · 项目成员可见</option>
   </select></label>
   {scheduled&&<>
    <label>写入时间（北京时间）<input type="time" required value={state.time} onChange={e=>change({time:e.target.value})}/></label>
    <p className="il-hint">有提交、任务变化或其他可见进展才写日志，每天最多一篇。没有进展的日期会跳过，后续同步到进展时可补记最近七天的日志。手动修改或删除后不再补写。</p>
    <label className="il-consent"><input type="checkbox" checked={approve} onChange={e=>confirm(e.target.checked)}/>
     {state.daily==='team'?'允许自动写入本项目的共享开发日志，仅使用公开仓库和项目成员可见的记录。':'允许自动写入本项目的开发日志，仅我可见。'}</label>
   </>}</>:<small>暂停后不再自动分析和写入日志，原有开发进展草稿设置继续生效。</small>}
  </div>:<p className="il-hint">对话与你的授权仅自己可见。常驻分析和日志计划由项目负责人配置。</p>}
  <label>关注重点（可选）<textarea value={state.focus} rows={2} maxLength={700} placeholder="例如，下一阶段优先降低第一次使用的难度" onChange={e=>change({focus:e.target.value})}/></label>
  <div className="dl-box dl-stack">
   <div className="pa-row"><b>{profile?profile.model:'未启用模型'}</b><button type="button" className="il-link" onClick={()=>{close();models()}}><SlidersHorizontal size={15}/>模型配置</button></div>
   <label>模型可读取的资料<select value={state.scope} onChange={e=>change({scope:e.target.value as AgentSettings['scope']})}>
    <option value="none">仅本地规则 · 不调用模型</option>
    <option value="repository" disabled={!available||!repository}>仅仓库摘要</option>
    <option value="project" disabled={!available||!owner&&!!profile&&!localProvider(profile.provider)}>仓库与项目资料</option>
   </select></label>
   {!available&&<small>{repository?.private?'私有仓库仅限已保存的本机模型。':'请先保存并启用模型，再为此项目授权。'}</small>}
   {!owner&&available&&profile&&!localProvider(profile.provider)&&<small>共创者可使用公开仓库摘要。项目资料只能由负责人授权发送到外部模型。</small>}
   {using&&profile&&<>
    <p className="il-hint">仓库摘要包括 README 节选、目录与改动统计、提交和 PR 标题。{state.scope==='project'?'另含关注重点、项目说明、版本、任务、共享实践、交付摘要及共享日志。'+(localProvider(profile.provider)?'本机模型还可以读取本项目中仅自己可见的开发日志和实践。':'不发送私密开发日志、私有实践、代码正文或附件。'):'不发送项目清单、私人记录和代码正文。'}项目助手不会读取个人日志。</p>
    {owner&&state.watch&&<label className="il-consent"><input type="checkbox" checked={state.autoModel} onChange={e=>change({autoModel:e.target.checked})}/>有新动态时自动调用，每天最多 2 次</label>}
    <small>与其他 AI 功能共享每日额度，今天已用 {model.used} / {model.limit}。自动分析不会发送对话。手动选择模型对话时会发送问题和最近四轮同授权下的模型对话。</small>
    <label className="il-consent"><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)}/>同意将上述资料发送至 {profile.model}（{profile.base}）</label>
   </>}
  </div>
 </Sheet>
}

// Agent suggestions use exactly the same permission and validation paths as
// hand-written content. The user chooses the destination and edits the payload.
export function ProposalSheet({idea,draft,close,saved}:Common&{draft:Proposal;saved:(kind:Proposal['kind'],id?:number)=>void}){
 const [title,name]=useState(draft.title),[body,write]=useState(draft.body),[check,verify]=useState(draft.check)
 const [result,record]=useState('')
 const [team,share]=useState(idea.access!=='owner')
 const [original]=useState(idea.notebook||'')
 const request=useTask(),kind=draft.kind,root='/api/ideas/'+idea.id
 const images=useJournalImages(kind==='journal'?body:'')
 const shared=kind==='task'||kind==='note'||(kind==='journal'||kind==='practice')&&team
 const needsTitle=kind==='task'||kind==='idea'
 async function apply(){
  const text=body.trim()
  if(!text||needsTitle&&!title.trim())throw new Error('请先补全内容。')
  if(kind==='task'){
   await api(root+'/tasks',{action:'create',kind:'其他',title:title.trim(),detail:text,criteria:check})
  }else if(kind==='idea'){
   const item=await api<Idea>('/api/ideas',{title:title.trim(),description:text+'\n\n来源项目 · '+idea.title,tags:[]})
   saved(kind,item.id);return
  }else if(kind==='journal'){
   await api('/api/journal',images.payload({body:text,at:new Date().toISOString(),idea:idea.id,team}))
  }else if(kind==='practice'){
   const data=new FormData()
   data.set('method',text);data.set('result',result.trim());data.set('next',check);data.set('team',String(team))
   await api(root+'/experiments',data)
  }else if(kind==='note'){
   await api(root,{notebook:[original,text].filter(Boolean).join('\n\n'),expectedNotebook:original})
  }
  saved(kind)
 }
 return <Sheet title={writes[kind]} close={close} {...request} submit={()=>void request.run(apply)} modified={body!==draft.body}
   footer={<><button type="button" className="il-link" onClick={close}>取消</button>
    <button type="submit" className="il-btn il-primary"><ArrowUpRight size={16}/>确认{writes[kind]}</button></>}>
  <p className="il-hint">{idea.title}{kind==='journal'?' · 开发日志':''} · {shared?'项目成员可见':'仅自己可见'}{kind==='note'?'。内容将追加在当前正文末尾。':''}</p>
  {needsTitle&&<label>标题<input value={title} maxLength={100} required onChange={e=>name(e.target.value)}/></label>}
  {kind==='journal'?<JournalInput body={body} write={write} images={images} warn={request.setError} rows={6}/>:
   <label>{kind==='practice'?'实践过程':kind==='task'?'任务说明':'内容'}<textarea rows={6} required value={body}
    maxLength={kind==='task'?3000:9000} onChange={e=>write(e.target.value)}/></label>}
  {kind==='practice'&&<label>实际结果<textarea required rows={3} value={result} onChange={e=>record(e.target.value)} placeholder="请亲自补充观察结果，尚未验证可写清原因。"/></label>}
  {(kind==='task'||kind==='practice')&&<label>{kind==='task'?'验收条件':'下一步'}<textarea rows={2} maxLength={240} value={check} onChange={e=>verify(e.target.value)}/></label>}
  {idea.access==='owner'&&(kind==='practice'||kind==='journal')&&<label className="il-consent"><input type="checkbox" checked={team} onChange={e=>share(e.target.checked)}/>向项目成员共享</label>}
 </Sheet>
}
