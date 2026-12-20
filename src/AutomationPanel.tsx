'use client'
import {useEffect,useState} from 'react'
import {SlidersHorizontal,ArrowUpRight,History} from 'lucide-react'
import {api} from './client'
import {Sheet,useTask} from './WorkspaceEditors'
import {localProvider,type Preferences} from './models'
import {advice,bump,modes,summary,levels,stableTag,type Batch,type Manager,type Mode,type Level} from './automation'
import type {Project} from './integration'
import './automation.css'

type Managed=Project&{automation:Manager}
type Write=(fields:Record<string,unknown>)=>Promise<void>
function Settings({p,close,write}:{p:Managed;close:()=>void;write:Write}){
 const s=p.automation,task=useTask()
 const [opened]=useState(s.revision)
 const [mode,setMode]=useState(s.mode),[daily,log]=useState(s.daily),[remind,days]=useState(s.remind)
 const [profile,set]=useState<Preferences>(),[allow,consent]=useState(false)
 useEffect(()=>{
  api<Preferences>('/api/models').then(r=>{set(r);consent(!!r.active&&localProvider(r.active)&&r.revision===s.model)})
   .catch(()=>task.setError('无法读取模型设置，请重新打开。'))
 },[])
 const model=profile?.active&&localProvider(profile.active)&&profile.items.find(i=>i.provider===profile.active)
 function submit(){void task.run(async()=>{
  await write({action:'settings',revision:opened,mode,daily,remind,useModel:allow,consent:allow,modelRevision:profile?.revision});close()
 })}
 return <Sheet {...task} close={close} title="自动管理" submit={submit}
  footer={<button type="submit" disabled={!profile} className="il-btn il-primary">保存设置</button>}>
  <p className="il-hint">{p.feed.name} · 仅影响当前创意，不写入 GitHub</p>
  <div className="practice-modes" role="group" aria-label="版本来源">
   {(Object.keys(modes) as Mode[]).map(m=><button key={m} type="button" aria-pressed={mode===m} onClick={()=>setMode(m)}>{modes[m]}</button>)}
  </div>
  <p className="il-hint">{mode==='github'?'自动跟随稳定版本的修订和功能更新。跨主版本需负责人确认，不会自动回退。':mode==='local'?'每轮新提交合并升级一次。feat 升功能版本，修复升修订号，明确的不兼容变更等你确认。':'自己选择提交批次的升级级别。切换模式不会补算之前的提交。'}</p>
  {p.agentDaily&&p.agentDaily!=='legacy'?<p className="il-hint">当前由「项目 Agent」写入每日日志。可在助手设置中恢复按提交生成草稿。</p>:
   <label className="il-consent"><input type="checkbox" checked={daily} onChange={e=>log(e.target.checked)}/>每天按提交日期生成开发日志草稿</label>}
  <label>停更提醒<select value={remind} onChange={e=>days(Number(e.target.value))}>
   {[0,7,14,30,60].map(n=><option value={n} key={n}>{n?n+' 天无主线提交':'关闭'}</option>)}
  </select></label>
  {model?<label className="il-consent"><input type="checkbox" checked={allow} onChange={e=>consent(e.target.checked)}/>
   允许把当前及后续每次同步的最新主线提交标题和差异节选发送至 {model.model}（{model.base}）分析</label>:
   <p className="il-hint">如需分析代码差异，请先在「AI 模型」中启用本机 Ollama 或 LM Studio。</p>}
  <p className="il-hint">每次最多抽取 6 个源码文件，每个最多 800 字符，占用个人模型额度。仅保存分析结果。请确认本机模型可接收代码。</p>
 </Sheet>
}

type Row={id:number;batch:Batch}
function Timeline({p}:{p:Managed}){
 const [rows,set]=useState<Row[]>([]),[more,show]=useState(true)
 const task=useTask()
 function load(){void task.run(async()=>{
  const result=await api<Row[]>('/api/ideas/'+p.idea+'/timeline?before='+(rows.at(-1)?.id||2147483647))
  set(old=>Array.from(new Map([...old,...result].map(row=>[row.id,row])).values()));show(result.length===20)
 })}
 useEffect(load,[])
 return <div className="auto-history">
  {rows.map(({id,batch:b})=><div key={id}>
   <strong>v{b.version}</strong>　{b.reason}　<time>{new Date(b.at).toLocaleDateString('zh-CN')}</time>
   {b.notes.map(n=><a key={n.sha} target="_blank" rel="noreferrer" href={'https://github.com/'+p.feed.name+'/commit/'+n.sha}><code>{n.sha.slice(0,7)}</code> {n.title}</a>)}
   {!b.notes.length&&b.sha&&<a href={'https://github.com/'+p.feed.name+'/commit/'+b.sha} target="_blank" rel="noreferrer">{b.sha.slice(0,8)}</a>}
  </div>)}
  {task.error&&<p role="alert">{task.error}</p>}
  {more&&<button disabled={task.busy} className="il-link" onClick={load}>{task.busy?'读取中…':'更早记录'}</button>}
 </div>
}

export function Automation({project,changed,journal,archived}:{project:Project;changed:()=>void;journal:()=>void;archived:boolean}){
 const [settings,open]=useState(false),[history,expand]=useState(false)
 const task=useTask(),s=project.automation,f=project.feed
 if(!s)return null
 const p=project as Managed
 const commits=f.commits
 const latest=commits[0],ms=f.milestone
 const age=latest?Math.max(0,Math.floor((Date.now()-Date.parse(latest.at))/86400000)):0
 const idle=!!s.remind&&age>=s.remind
 const version=s.version
 const report=s.review
 const hint=s.pendingRemote?'请核对 GitHub 的新主版本，确认后更新项目版本。':s.pending?'先核对不兼容改动，再确认本地版本。':idle?(age>=30?'建议复盘剩余任务，考虑继续推进或归档。':'建议检查阻塞项，安排一次最小验证。'):
  report?.next||(!latest?'推送首次提交后会开始跟踪。':ms&&ms.total>0&&ms.done===ms.total?'里程碑任务已全部关闭，建议整理阶段成果并验证。':advice([latest]))
 const write:Write=async fields=>{
  await api('/api/ideas/'+p.idea+'/automation',{...fields,repo:f.id,revision:s.revision})
  changed()
 }
 function action(level?:Level){
  const target=level?bump(p.automation.version,level):''
  if(!confirm(level?'确认生成本地版本 v'+target+'？':'跳过这批升级？日志及实践记录不受影响。'))return
  void task.run(()=>write(level?{action:'advance',level}:{action:'dismiss'}))
 }
 return <section className="auto-panel">
  <div className="auto-line">
   <strong>{version?'v'+version:'等待稳定版本'}</strong>
   <span className="auto-mode">{modes[s.mode]}</span>
   {latest&&<span>{age?age+' 天前提交':'24 小时内提交'}</span>}
   {!archived&&<button className="il-link" onClick={()=>open(true)}><SlidersHorizontal size={15}/>自动管理</button>}
  </div>
  <p>{commits.length?'最近 '+commits.length+' 次主线提交 · '+summary(commits):'暂无主线提交'}</p>
  {latest&&<details className="auto-summary"><summary>阶段小结</summary>
   <p>主线 {f.branch} · 最近一次变更来自 {new Date(latest.at).toLocaleDateString('zh-CN')}，{latest.title}。</p>
   {ms&&<p>里程碑「{ms.title}」已关闭 {ms.done} / {ms.total} 项。</p>}
   {f.pull&&<p>最近合并请求 · {f.pull.title}（{f.pull.merged?'已合并':'未合并'}）</p>}
   <p>{stableTag(f)?'GitHub 稳定版本 v'+stableTag(f):'未发现 GitHub 稳定版本'} · {project.drafts||0} 份日志草稿待确认。</p>
  </details>}
  {report&&<div className="auto-insight"><small>{report.model} · {report.stats} · {report.sha.slice(0,7)}</small><p>{report.summary}</p></div>}
  {s.queued&&<p>正在等待本机模型分析…</p>}
  {s.reviewError&&<p role="alert">{s.reviewError} 请打开自动管理重新确认设置。</p>}
  {s.gap&&<p>主线切换或上次提交已超出同步范围，记录可能不完整。</p>}
  {!archived&&<p className="auto-next"><b>{idle?'停更提醒':'下一步'}</b>　{hint}</p>}
  {!archived&&s.pendingRemote&&<div className="auto-action">
   <p><b>大版本待确认</b>　v{s.version} → v{s.pendingRemote.version}　{ s.pendingRemote.sha.slice(0,8) }</p>
   <button type="button" disabled={task.busy} className="il-btn il-primary" onClick={()=>{
    if(confirm('确认将本项目跟踪版本升级至 v'+s.pendingRemote!.version+'？只更新 Idea Lab 内的记录，不改动 GitHub。'))
     void task.run(()=>write({action:'confirmRemote'}))
   }}>确认跟随 v{s.pendingRemote.version}</button>
  </div>}
  {!archived&&latest&&(s.mode==='manual'||s.pending)&&<div className="auto-action">
   {s.pending&&<p><b>大版本待确认</b> · {s.pending.length} 次改动　{s.pending.find(n=>n.breaking||n.title.includes('!'))?.title||s.pending[0]?.title}</p>}
   {(['patch','minor','major'] as Level[]).map(level=><button className="il-btn" disabled={task.busy} onClick={()=>action(level)} key={level}>{levels[level]} v{bump(s.version,level)}</button>)}
   {s.pending&&<button className="il-link" disabled={task.busy} onClick={()=>action()}>跳过本批</button>}
  </div>}
  {task.error&&<p role="alert">{task.error}</p>}
  <div className="auto-links">
   <button className="il-link" aria-expanded={history} onClick={()=>expand(!history)}><History size={15}/>{history?'收起记录':'本地版本与更新说明'}</button>
   {!!project.drafts&&<button className="il-link" onClick={journal}>{project.drafts} 份日志草稿 <ArrowUpRight size={15}/></button>}
  </div>
  {history&&<Timeline key={s.revision} p={p}/>}
  {settings&&<Settings p={p} close={()=>open(false)} write={write}/>}
 </section>
}
