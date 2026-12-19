'use client'
import {useState,useEffect} from 'react'
import {Check,Copy,Github,UsersRound,RefreshCw} from 'lucide-react'
import {Sheet,useTask} from './WorkspaceEditors'
import {api} from './client'
import type {Idea} from './types'
import './team.css'

const roles={owner:'负责人',editor:'共创者',viewer:'观察者'}
const states:Record<string,string>={pending:'等待 GitHub 接受',queued:'等待发送',checking:'待核对',joined:'已加入仓库',failed:'发送失败',removed:'已离开仓库'}
type Invite={id:number;title:string;access:keyof typeof roles;owner:string;expires:string;remaining:number;login?:string;send:boolean;repo?:string}
type Inbox={login?:string;pending:Invite[]}
type Panel={roster:{id:number;name:string;access:keyof typeof roles;login?:string;status?:string;detail?:string}[];invites?:Invite[]
 sync?:{repo:number;name:string;members?:{github:number;login:string;role:string}[];checked?:string;error?:string;enabled?:boolean}}
type Props={close:()=>void;load:()=>void}
const date=(s:string)=>new Date(s).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
const call=<T,>(action:string,fields:object={})=>api<T>('/api/team',{action,...fields})
export function Join({close,load}:Props){
 const task=useTask()
 const [inbox,set]=useState<Inbox>()
 const [code,write]=useState(()=>location.hash.startsWith('#join/')?location.hash.slice(6):'')
 const [offer,preview]=useState<Invite>()
 const [token,secret]=useState('')
 const [device,show]=useState('')
 async function refresh(){set(await api<Inbox>('/api/team'))}
 async function check(){preview(await call<Invite>('preview',{code:code.trim().split('#join/').pop()}))}
 useEffect(()=>{void task.run(async()=>{await refresh();if(code)await check()})},[])
 function invitation(v:Invite,fromCode=false){
  return <div className="team-offer" key={v.id}>
   <strong>{v.title}</strong><p>{v.owner} 邀请你成为{roles[v.access]} · {date(v.expires)} 到期</p>
   {v.send&&<p>确认后将同时申请加入 {v.repo}，请在 GitHub 接受仓库写入邀请。</p>}
   <div className="team-line">
    <button type="button" className="il-btn il-primary" onClick={()=>void task.run(async()=>{
     const result=await call<{idea:number}>('accept',{id:v.id,code:fromCode?code.trim().split('#join/').pop():undefined})
     close();load();location.hash='idea/'+result.idea
    })}><Check size={16}/>加入共创</button>
    {!fromCode&&<button className="il-link" type="button" onClick={()=>void task.run(async()=>{await call('decline',{id:v.id});await refresh()})}>拒绝</button>}
   </div>
  </div>
 }
 return <Sheet title="加入共创" close={close} busy={task.busy} error={task.error} submit={()=>void task.run(check)}
  footer={<button type="button" className="il-btn" onClick={close}>完成</button>}>
  <label>邀请码或邀请链接<div className="team-line"><input value={code} placeholder="粘贴后先查看项目信息" onChange={e=>{write(e.target.value);preview(undefined)}}/>
   <button type="submit" className="il-btn" disabled={!code.trim()}>查看邀请</button></div></label>
  {offer&&invitation(offer,true)}
  <div className="team-line"><Github size={17}/><strong>{inbox?.login?'已验证 @'+inbox.login:'GitHub 定向邀请'}</strong>
   {inbox?.login&&<button className="il-link" type="button" onClick={()=>void task.run(async()=>{
    if(confirm('解除身份验证？仓库授权和已加入的项目将保留。')){await call('unbind');await refresh()}
   })}>解除验证</button>}
  </div>
  {inbox?.login?inbox.pending.length?inbox.pending.map(v=>invitation(v)):<p className="il-hint">没有待认领的邀请。</p>:<>
   <p className="il-hint">验证本人身份后显示发给你的项目邀请。已有仓库连接保持不变。</p>
   {device?<div className="team-offer"><strong>{device}</strong>
    <p>在 <a href="https://github.com/login/device" target="_blank" rel="noreferrer">GitHub 设备验证页 ↗</a> 输入此码，确认应用与账号后返回。</p>
    <button type="button" className="il-btn" onClick={()=>void task.run(async()=>{
     const r=await call<{pending?:boolean}>('poll')
     if(r.pending)throw Error('等待 GitHub 确认，请稍后再检查。')
     show('');await refresh()
    })}>检查验证</button> <button type="button" className="il-link" onClick={()=>show('')}>重新获取</button></div>:
    <button type="button" className="il-btn" onClick={()=>void task.run(async()=>show((await call<{code:string}>('device')).code))}><Github size={16}/>通过 GitHub 验证</button>}
   <details className="team-more"><summary>使用细粒度令牌验证</summary>
    <p>可使用仅有公开读取权限的 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">临时令牌 ↗</a>。只用于查询本人身份，不保存。已连接令牌可留空复用。</p>
    <input type="password" autoComplete="off" aria-label="临时令牌" placeholder="github_pat_…" value={token} onChange={e=>secret(e.target.value)}/>
    <button type="button" className="il-btn" onClick={()=>void task.run(async()=>{secret('');await call('verify',{token});await refresh()})}>验证身份</button>
   </details>
  </>}
 </Sheet>
}

export function Team({idea,load,close}:Props&{idea:Idea}){
 const task=useTask()
 const [data,set]=useState<Panel>()
 const [tab,choose]=useState('成员')
 const [access,role]=useState('editor')
 const [days,expire]=useState(7),[uses,limit]=useState(1)
 const [code,display]=useState(''),[username,name]=useState('')
 const [send,enable]=useState(false),[note,tell]=useState('')
 const owner=idea.access==='owner',id=idea.id,sync=data?.sync
 async function refresh(){set(await api<Panel>('/api/team?idea='+id))}
 useEffect(()=>{void task.run(refresh)},[id])
 function run(action:string,params:object={},message=''){
  void task.run(async()=>{
   tell('')
   const result=await call<{code?:string;login?:string}>(action,{id,repo:sync?.repo,...params})
   if(action==='leave'){close();location.hash='library';load();return}
   if(action==='invite'){display(result.code||'');name('');enable(false)}
   if(action==='revoke')display('')
   tell(result.login?'已邀请 @'+result.login+'，请对方在「加入共创」验证身份。':message)
   await refresh();load()
  })
 }
 function invite(login?:string,github?:number){
  const grant=!!login&&send&&!github&&access==='editor'&&!!sync
  if(grant&&!confirm('确认 @'+login+' 加入项目后自动邀请其写入 '+sync?.name+'？'))return
  run('invite',{username:login,github,days,uses,access,send:grant})
 }
 const link=location.origin+'/#join/'+code
 async function copy(value:string){
  try{await navigator.clipboard.writeText(value);tell('已复制')}catch{window.prompt('请手动复制',value)}
 }
 return <Sheet title={owner?'共创管理':'项目成员'} close={close} busy={task.busy} error={task.error}
  footer={<>{note&&<span role="status" className="team-feedback">{note}</span>}<button type="button" className="il-btn" onClick={close}>完成</button></>}>
  <div className="team-line"><UsersRound size={17}/><strong>{idea.title}</strong><small>{data?.roster.length} 人</small></div>
  {owner&&!idea.archived&&<nav className="team-tabs">{['成员','邀请码','GitHub 邀请',...(sync?['仓库导入']:[])].map(t=>
   <button type="button" key={t} aria-pressed={tab===t} onClick={()=>{choose(t);tell('');enable(false);task.setError('')}}>{t}</button>)}</nav>}
  {tab==='成员'?<>
   {data?.roster.map(m=><div className="team-person" key={m.id}>
    <span className="team-letter">{m.name.slice(0,1)}</span><div><strong>{m.name}</strong>
     {m.login&&<small>@{m.login} {states[m.status||'']} {m.detail}</small>}</div>
    {owner&&m.access!=='owner'?<>
     {sync&&m.access==='editor'&&m.login&&!['pending','joined','queued'].includes(m.status||'')&&<button type="button" className="il-link" onClick={()=>{
      if(confirm('邀请 @'+m.login+' 写入 '+sync.name+'？'))run('send',{member:m.id,username:m.login},'已排队，请刷新成员状态。')
     }}>邀请入仓</button>}
     <select aria-label={m.name+' 的角色'} value={m.access} onChange={e=>run('role',{member:m.id,access:e.target.value})}>
      <option value="editor">共创者</option><option value="viewer">观察者</option></select>
     <button className="il-link il-danger" type="button" onClick={()=>{if(confirm('移除 '+m.name+'？GitHub 权限保留。'))run('remove',{member:m.id})}}>移除</button>
    </>:<small>{roles[m.access]}</small>}
   </div>)}
   {owner&&!!data?.invites?.length&&<><strong>待加入</strong>
    {data.invites.map(v=><div className="team-person" key={v.id}><div>{v.login?'@'+v.login:'邀请码 #'+v.id} · {roles[v.access]}{v.send?' · 含仓库邀请':''}
     <small>还可加入 {v.remaining} 人 · {date(v.expires)} 到期</small></div>
     <button className="il-link" type="button" onClick={()=>run('revoke',{member:v.id})}>撤销</button></div>)}</>}
   <p className="il-hint">项目成员可见创意页、共享实践和项目日志。调整成员不会撤销 GitHub 权限。</p>
   {owner?<button type="button" className="il-link" onClick={()=>void task.run(refresh)}><RefreshCw size={14}/>刷新状态</button>:
    <button type="button" className="il-link il-danger" onClick={()=>{if(confirm('退出后需要重新邀请才能访问。已共享的内容会保留。'))run('leave')}}>退出共创</button>}
  </>:<>
   <div className="team-settings">
    <label>项目角色<select value={access} onChange={e=>{role(e.target.value);enable(false)}}><option value="editor">共创者</option><option value="viewer">观察者</option></select></label>
    <label>有效期<select value={days} onChange={e=>expire(+e.target.value)}>{[1,7,30].map(n=><option key={n} value={n}>{n} 天</option>)}</select></label>
    {tab==='邀请码'&&<label>人数<select value={uses} onChange={e=>limit(+e.target.value)}>{[1,5,20].map(n=><option key={n} value={n}>{n} 人</option>)}</select></label>}
   </div>
   <p className="il-hint">{access==='editor'?'可编辑创意页、上传实践附件和撰写项目日志。':'仅可查看共享内容。'}个人日志、仓库缓存和模型配置保持私有。</p>
   {tab==='邀请码'?<>
    <button type="button" className="il-btn il-primary" onClick={()=>invite()}>生成邀请码</button>
    {code&&<div className="team-offer"><code>{code}</code><p>仅显示这一次。异地访问请使用工作区的 Tailscale 地址，或直接分享邀请码。</p>
     <div className="team-line"><button type="button" className="il-link" onClick={()=>void copy(code)}><Copy size={14}/>复制邀请码</button>
     <button type="button" className="il-link" onClick={()=>void copy(link)}>复制邀请链接</button></div></div>}
   </>:tab==='GitHub 邀请'?<>
    <label>指定 GitHub 账号<input placeholder="@username" value={username} maxLength={40} onChange={e=>name(e.target.value)}/></label>
    {sync&&access==='editor'&&<label>仓库授权<select value={send?'yes':'no'} onChange={e=>enable(e.target.value==='yes')}>
     <option value="no">仅加入平台</option><option value="yes">加入后邀请写入 {sync.name}</option></select></label>}
    <button type="button" className="il-btn il-primary" disabled={!username.trim()} onClick={()=>invite(username.trim())}>创建定向邀请</button>
   </>:sync&&<>
    <div className="team-line"><b>{sync.name}</b><button type="button" className="il-link" onClick={()=>run('sync')}><RefreshCw size={14}/>同步成员</button></div>
    {sync.checked&&<label>上次检查 {date(sync.checked)}<select value={sync.enabled?'on':'off'} onChange={e=>run('options',{enabled:e.target.value==='on'})}><option value="on">约每 5 分钟检查</option><option value="off">仅手动同步</option></select></label>}
    {sync.error?<p role="alert">{sync.error}</p>:sync.checked&&!sync.members?.length?<p className="il-hint">仓库中还没有其他个人协作者。</p>:sync.members?.map(m=>
     <div className="team-person" key={m.github}><div>@{m.login}<small>{m.role}</small></div>
      {data?.roster.some(x=>x.login===m.login)||data?.invites?.some(v=>v.login===m.login)?'已处理':<button type="button" className="il-link" onClick={()=>invite(m.login,m.github)}>邀请认领</button>}</div>)}
    <p className="il-hint">首次同步会开启定期检查。选择成员后，受邀人需在「加入共创」验证 GitHub 身份并接受邀请。</p>
   </>}
  </>}
 </Sheet>
}
