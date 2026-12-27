'use client'
import {useEffect,useState,useRef,type ReactNode} from 'react'
import {ArrowUpRight,GitBranch,GitCommitHorizontal,GitPullRequest,Github,History,RefreshCw,LoaderCircle,X,LockKeyhole,Tag} from 'lucide-react'
import {api} from './client'
import {coverName,coverPath} from './art'
import type {Idea} from './types'
import type {CodeMark,Connection,Project,Repository,Revision,Profile} from './integration'
import {branchTitle,codeSummary,readableTitle} from './codeVersions'
import {labelCommits} from './commitVersions'
import './github.css'

const when=(v:string)=>new Date(v).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
const err=(e:unknown)=>e instanceof Error?e.message:'稍后重试。'
const gh='/api/github/'
const repoURL=(name:string)=>'https://github.com/'+name
function Outside({url,children}:{url:string;children:ReactNode}){
 return <a href={url} target="_blank" rel="noreferrer">{children}<ArrowUpRight size={14}/></a>
}

function Panel({title,close,busy,children,error}:{title:string;close:()=>void;busy:boolean;children:ReactNode;error:string}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const dialog=ref.current!;dialog.showModal();document.documentElement.classList.add('il-open')
  return ()=>{dialog.close();document.documentElement.classList.remove('il-open')}
 },[])
 return <dialog className="gh-panel" ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
  <header><h2>{title}</h2><button className="il-icon" aria-label="关闭" disabled={busy} onClick={close}><X size={20}/></button></header>
  <div className="gh-content">{children}</div>
  {busy&&<p role="status" className="gh-status"><LoaderCircle size={17} className="il-spin"/>正在处理…</p>}
  {error&&<p role="alert" className="gh-alert">{error}</p>}
 </dialog>
}

type PickerProps={idea?:Idea;close:()=>void;linked:(item?:Idea)=>void}
export function GitHubPanel({account,idea,close,linked}:PickerProps & {account:number}){
 const [status,setStatus]=useState<Connection|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [target,setTarget]=useState(''),[token,setToken]=useState(''),[name,setName]=useState('')
 const [list,setList]=useState<Repository[]>([]),[page,setPage]=useState(1),[filter,setFilter]=useState('')
 const mounted=useRef(false)
 const inFlight=useRef(false)
 async function run(fn:()=>Promise<void>){
  if(inFlight.current)return
  inFlight.current=true;setBusy(true);setError('')
  try{await fn()}catch(e){setError(err(e))}finally{setBusy(false);inFlight.current=false}
 }
 async function browse(p=1){
  const repos=await api<Repository[]>(gh+'repos',{page:p})
  setPage(p);setList(repos);setFilter('')
 }
 async function load(c:Connection){
  setStatus(c)
  if(c.kind!=='none'&&(c.kind!=='app'||c.manage))await browse()
 }
 useEffect(()=>{
  if(mounted.current)return
  mounted.current=true
  const query=new URLSearchParams(location.search)
  const code=query.get('code'),state=query.get('state'),installed=query.has('installation_id')||query.has('setup_action')
  if(code||installed)history.replaceState(null,'','/#github')
  void run(async()=>{
   const existing=await api<Connection>(gh+'status')
   setStatus(existing)
   if(code&&state&&existing.kind==='none'){
    const c=await api<Connection>(gh+'finish',{code,state})
    setStatus(c)
    if(c.install)location.assign(c.install)
   }else if(installed&&existing.kind==='app')await load(await api(gh+'installed',{}))
   else await load(existing)
  })
 },[])
 function begin(){void run(async()=>{
  const {state,manifest}=await api<{state:string;manifest:unknown}>(gh+'start',{})
  if(idea)sessionStorage.setItem('lab-link-idea-'+account,String(idea.id))
  else sessionStorage.removeItem('lab-link-idea-'+account)
  const form=document.createElement('form'),field=document.createElement('input')
  form.method='POST';form.action='https://github.com/settings/apps/new?state='+encodeURIComponent(state)
  field.type='hidden';field.name='manifest';field.value=JSON.stringify(manifest)
  form.append(field);document.body.append(form);form.submit();form.remove()
 })}
 function attach(){
  void run(async()=>{
   const row=await api<Idea>(gh+'link',{id:idea?.id,name:target.trim()})
   linked(row)
  })
 }
 function connect(byToken:boolean){void run(async()=>{
   const c=await api<Connection>(gh+'connect',byToken?{token:token.trim()}:{username:name.trim()})
   setToken('');setName('');await load(c)
 })}
 const pending=status?.kind==='app'&&!status.manage
 const action=idea?'关联到当前创意':'导入为新创意'
 const choices=list.filter(r=>r.name.toLowerCase().includes(filter.trim().toLowerCase()))
 return <Panel title={idea?'关联 GitHub 仓库':'GitHub 项目'} busy={busy} error={error} close={close}>
  <fieldset disabled={busy}>
   {status?.kind==='none'&&<>
    <div className="gh-head"><Github size={24}/><strong>连接你的 GitHub</strong></div>
    <p>仅关联到当前 IDEA LAB 账号。创建只读应用后，在 GitHub 选择要同步的仓库。</p>
    <button className="il-btn il-primary" onClick={begin}><Github size={16}/>连接 GitHub <ArrowUpRight size={15}/></button>
    <details><summary>使用细粒度访问令牌</summary>
     <p>也可以在 <Outside url="https://github.com/settings/personal-access-tokens/new">GitHub 新建令牌</Outside>，仅选择目标仓库，授予 Contents、Issues 和 Pull requests 读取权限。密钥只在本机加密保存。</p>
     <div className="gh-line"><input type="password" autoComplete="off" aria-label="细粒度令牌" placeholder="github_pat_…" value={token} onChange={e=>setToken(e.target.value)}/>
      <button className="il-btn" disabled={!token.trim()} onClick={()=>connect(true)}>验证并连接</button></div>
    </details>
    <details><summary>只浏览公开账号</summary>
     <div className="gh-line"><input aria-label="公开用户名" placeholder="GitHub 用户名" value={name} onChange={e=>setName(e.target.value)}/>
     <button className="il-btn" disabled={!name.trim()} onClick={()=>connect(false)}>读取公开库</button></div>
     <p>此方式不验证身份，匿名访问受 GitHub 限流。</p>
    </details>
   </>}
   {status&&status.kind!=='none'&&<>
    <div className="gh-line"><div className="gh-grow"><strong><Github size={18}/> @{status.login}</strong>
     <p>{pending?'等待安装应用':status.kind==='public'?'公开资料 · 未授权':status.kind==='app'?'GitHub App · 已连接':'个人令牌 · 已连接'}</p></div>
     <button className="il-link" onClick={()=>{if(confirm('断开后将清除你的本地授权、仓库关联、自动管理设置和未确认草稿，保留创意和历史版本。其他账号不受影响。若需撤销 GitHub 端权限，请在 GitHub 设置中操作。'))void run(async()=>{
       setStatus(await api(gh+'disconnect',{}));setList([]);setTarget('');linked()
     })}}>断开连接</button>
    </div>
    {pending?<div className="gh-line"><a href={status.install} className="il-btn il-primary">安装到个人账号 ↗</a>
     <button className="il-btn" onClick={()=>void run(async()=>load(await api(gh+'installed',{})))}>检查安装</button></div>:<>
     {status.manage&&<Outside url={status.manage}>管理仓库授权</Outside>}
     <div className="gh-line"><input type="search" aria-label="筛选本页仓库" placeholder="筛选本页仓库" value={filter} onChange={e=>setFilter(e.target.value)}/>
      <button className="il-icon" aria-label="刷新仓库" onClick={()=>void run(()=>browse(page))}><RefreshCw size={16}/></button></div>
     <div className="gh-repos">{choices.map(r=><button key={r.id} type="button" aria-pressed={target===r.name} onClick={()=>setTarget(r.name)}>
      <span>{r.private?<LockKeyhole size={14}/>:<GitBranch size={14}/>} {r.name}</span><small>{r.branch}</small>
     </button>)}{!choices.length&&!busy&&<p>没有匹配的仓库。可以在下方直接填写仓库地址。</p>}</div>
     {(page>1||list.length===40)&&<div className="gh-line">
      <button className="il-link" disabled={page<=1} onClick={()=>void run(()=>browse(page-1))}>上一页</button>
      <span>第 {page} 页</span><button className="il-link" disabled={list.length<40} onClick={()=>void run(()=>browse(page+1))}>下一页</button>
     </div>}
    </>}
   </>}
   {!pending&&status&&<form className="gh-stack" onSubmit={e=>{e.preventDefault();attach()}}>
    <label>{status.kind==='none'?'或直接填写公开仓库网址':'仓库地址'}
     <input required autoComplete="off" value={target} placeholder="https://github.com/owner/repo" onChange={e=>setTarget(e.target.value)}/>
    </label>
    <p>{idea?'只跟踪「'+idea.title+'」的开发进展，保留原文。':'使用仓库名和简介创建创意。'} 仓库动态和创意正文仅你的账号可见。</p>
    <button className="il-btn il-primary" disabled={!target.trim()}>{action}</button>
   </form>}
  </fieldset>
 </Panel>
}

function MarkDialog({project,initial,close,saved}:{project:Project;initial:number;close:()=>void;saved:()=>void}){
 const {feed:f,marks}=project
 const choices=f.commits.filter(c=>!marks.some(m=>m.sha===c.sha))
 const [major,setMajor]=useState(String(initial)),[sha,setSha]=useState(choices[0]?.sha||'')
 const [title,setTitle]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const current=choices.find(c=>c.sha===sha)
 async function create(){
  setBusy(true);setError('')
  try{
   await api(gh+'mark',{id:project.idea,repo:f.id,major:Number(major),sha,title:title.trim()||current?.title.slice(0,64)||'项目迭代'})
   saved();close()
  }catch(e){setError(err(e))}finally{setBusy(false)}
 }
 return <Panel title="标记大版本" close={close} busy={busy} error={error}>
  <form onSubmit={e=>{e.preventDefault();void create()}}>
   <fieldset disabled={busy}>
    <p>给一次重要改动留个本地标记。后续提交不会移动标记，也不会在 GitHub 创建标签或发行版。</p>
    <label>选择 {f.branch} 上的提交
     <select aria-label="选择提交" required value={sha} onChange={e=>setSha(e.target.value)}>
      {!current&&<option value="">请重新选择提交</option>}
      {choices.map(c=><option key={c.sha} value={c.sha}>{c.sha.slice(0,7)} · {c.title}</option>)}
     </select>
    </label>
    <label>本地大版本号
     <input type="number" min="1" max="999999" required value={major} onChange={e=>setMajor(e.target.value)}/>
    </label>
    <label>迭代说明
     <input value={title} maxLength={64} onChange={e=>setTitle(e.target.value)} placeholder={current?.title.slice(0,64)||'例如，重构数据同步模块'}/>
    </label>
    {marks.some(m=>m.major===Number(major))&&<p role="alert">这个大版本号已使用。</p>}
    <button className="il-btn il-primary" disabled={!current||marks.some(m=>m.major===Number(major))}>保存本地标记</button>
   </fieldset>
  </form>
 </Panel>
}

function Branches({project}:{project:Project}){
 const {feed:f,marks}=project
 const stable=codeSummary(f,marks).stable?.version?.major||0
 const all=f.branches?.items||[]
 const [expanded,expand]=useState(false)
 const sorted=[...all].sort((a,b)=>Number(b.branch===f.branch)-Number(a.branch===f.branch)||
  Number(b.major>stable)-Number(a.major>stable)||(b.head?.at||'').localeCompare(a.head?.at||''))
 if(!sorted.length)return null
 return <section className="branch-list">
  <h3>开发分支 <small>{all.length}{f.branches?.more?'+':''}</small></h3>
  {sorted.slice(0,expanded?100:4).map(b=>{
   const display=branchTitle(b,f.branch,stable)
   const url=repoURL(f.name)
   return <details key={b.branch}>
    <summary>
     <span className={'branch-kind '+(display.isDefault?'primary':b.major>stable?'next':'')}><GitBranch size={14}/>{display.category}</span>
     <span className="branch-title">{display.title}</span>
     {b.head?.at&&<time>{when(b.head.at)}</time>}
    </summary>
    {display.recent&&display.recent!==display.title&&<p>最近提交 · {display.recent}</p>}
    <div className="gh-line">
     <Outside url={url+'/tree/'+b.branch.split('/').map(encodeURIComponent).join('/')}>{b.branch}</Outside>
     <Outside url={url+'/commit/'+b.sha}><code>{b.sha.slice(0,7)}</code></Outside>
     {b.review&&<Outside url={url+'/pull/'+b.review.number}>合并请求 · {{open:'待合并',merged:'已合并',closed:'已关闭'}[b.review.state]}</Outside>}
    </div>
   </details>
  })}
  {all.length>4&&<button className="il-link" onClick={()=>expand(!expanded)}>{expanded?'收起分支':'展开其余 '+(all.length-4)+' 个分支'}</button>}
 </section>
}

export function Progress({project,changed,archived}:{project:Project;changed:()=>void;archived:boolean}){
 const {feed:f}=project,url=repoURL(f.name),ms=f.milestone
 const [busy,setBusy]=useState(false),[error,setError]=useState('')
 const [marking,setMarking]=useState(false)
 const {marks}=project
 const {stable,versions,highest}=codeSummary(f,marks)
 const preview=versions.find(v=>v.preview)
 const versionURL=(v:typeof versions[number])=>url+(v.release?'/releases/tag/':'/tree/')+encodeURIComponent(v.tag)
 const more=f.code&&(f.code.tags.more||f.code.releases.more||f.code.iterations.more)
 const available=f.commits.some(c=>!marks.some(m=>m.sha===c.sha))
 async function act(op:'unlink'|'unmark',mark?:CodeMark){
  if(op==='unlink'&&!confirm('停止跟踪这个仓库？待确认草稿和自动管理设置将清除，已有创意、版本历史和本地标记保留。'))return
  if(mark&&!confirm('移除本地 v'+mark.major+' 标记？GitHub 上的代码和版本不受影响。'))return
  setBusy(true);setError('')
  try{await api(gh+op,{id:project.idea,repo:f.id,major:mark?.major,sha:mark?.sha})}catch(e){setError(err(e))}finally{setBusy(false);changed()}
 }
 return <section className="gh-area">
  <Branches project={project}/>
  <div className="gh-versions">
   <div className="gh-line">
    <span><Tag size={15}/>GitHub 版本与本地标记</span>
    {stable&&<span className="gh-stable"><Outside url={versionURL(stable)}>{stable.tag}</Outside>{stable.release?'正式发布':'Git 标签'}</span>}
    {marks[0]&&<span className="gh-local">本地 v{marks[0].major} · {marks[0].title}</span>}
    {!stable&&!marks.length&&<span>{!f.code?'等待同步':f.missing.some(s=>['标签','发行版'].includes(s))?'版本信息不完整':'暂无稳定版本'}</span>}
    <div className="gh-grow"/>
    {!archived&&available&&<button className="il-link gh-mark" disabled={busy} onClick={()=>setMarking(true)}>标记大版本</button>}
   </div>
   {preview&&versions[0]===preview&&<div className="gh-line"><span>预发布</span><Outside url={versionURL(preview)}>{preview.tag}</Outside></div>}
   <details>
    <summary>{versions.length+marks.length?'版本记录 · '+(versions.length+marks.length):'如何跟踪大版本'}</summary>
    {marks.map((m,i)=><div className="gh-commit" key={m.major}>
     <strong>本地 v{m.major}</strong><span className="gh-grow">{m.title}</span>
     <Outside url={url+'/commit/'+m.sha}><code>{m.sha.slice(0,7)}</code></Outside>
     <time>{when(m.at)}</time>
     {marks[i+1]&&<Outside url={url+'/compare/'+marks[i+1].sha+'...'+m.sha}>对比</Outside>}
     <button className="il-link" aria-label={'移除本地 v'+m.major+' 标记'} disabled={busy} onClick={()=>act('unmark',m)}>移除</button>
    </div>)}
    {versions.map((v,i)=>{
     const previous=versions.slice(i+1).find(a=>!a.preview&&a.sha)
     return <div className="gh-commit" key={v.tag}>
      <Outside url={versionURL(v)}>{v.tag}</Outside>
      <span>{v.preview?'预发布':(v.version?.boundary?'大版本 · ':'')+(v.release?'正式发布':'Git 标签')}</span>
      <span className="gh-grow">{v.name!==v.tag?v.name:''}</span>
      {v.sha&&<Outside url={url+'/commit/'+v.sha}><code>{v.sha.slice(0,7)}</code></Outside>}
      {v.at&&<time>{new Date(v.at).toLocaleDateString('zh-CN')}</time>}
      {previous&&v.sha&&v.sha!==previous.sha&&<Outside url={url+'/compare/'+previous.sha+'...'+v.sha}>对比 {previous.tag}</Outside>}
     </div>
    })}
    <p>重构时推送 <code>next/v2</code>，这里会跟踪 v2 的最新提交。合并后在 GitHub 标记 <code>v2.0.0</code>，或选择一次提交，仅在本地标记大版本。</p>
    <p><Outside url={url+'/releases'}>全部发行版</Outside>　<Outside url={url+'/tags'}>标签</Outside>　<Outside url={url+'/branches'}>分支</Outside></p>
   </details>
   {more&&<p>分支、发行版和标签各读取前 100 条。更多记录可在 GitHub 查看。</p>}
  </div>
  {marking&&<MarkDialog project={project} initial={highest+1} saved={changed} close={()=>setMarking(false)}/>}
  {ms&&<div className="gh-line"><Outside url={url+'/milestone/'+ms.number}>{ms.title}</Outside>
   {ms.total>0?<><progress aria-label="里程碑关闭比例" max={ms.total} value={ms.done}/><span>{ms.done}/{ms.total} 已关闭</span></>:<span>暂无关联任务</span>}
  </div>}
  {f.pull&&<div className="gh-line"><GitPullRequest size={15}/><Outside url={url+'/pull/'+f.pull.number}>#{f.pull.number} {f.pull.title} {f.pull.merged?'· 已合并':''}</Outside></div>}
  {f.commits.length?<details><summary>最近提交　{readableTitle(f.commits[0].title)}</summary>
   {labelCommits(f.commits,f.code?.tags.items||[],[],project.automation).map(c=><div key={c.sha} className="gh-commit"><Outside url={url+'/commit/'+c.sha}>{c.badges.map(b=><strong className="event-badge" key={b}>{b}</strong>)} <code>{c.sha.slice(0,7)}</code> {c.title}</Outside><time>{when(c.at)}</time></div>)}
  </details>:<p>默认分支暂无提交。</p>}
  {error&&<p className="gh-alert" role="alert">{error}</p>}
  <div className="gh-line gh-synced"><span className="gh-grow"><Outside url={url+'/branches'}>查看 GitHub 分支</Outside></span>
   <button className="il-link" onClick={()=>act('unlink')} disabled={busy}>解除关联</button></div>
 </section>
}
const fields:Record<keyof Profile,string>={title:'标题',description:'描述',notebook:'创意页',tags:'标签',art:'封面',stage:'阶段'}
const stage={pending:'待验证',active:'实践中',verified:'已验证'}
export function HistoryPanel({idea,close,linked}:Required<PickerProps>){
 const show=(p:Profile,k:keyof Profile)=>k==='stage'?stage[p.stage]:k==='art'?
  <>{coverName(p.art,idea.id)}<img className="history-cover" alt="" src={coverPath(p.art,idea.id)}/></>:k==='tags'?p.tags.join('、')||'无':p[k]
 const [rows,set]=useState<Revision[]>([]),[pick,select]=useState(0),[busy,wait]=useState(true),[error,warn]=useState('')
 useEffect(()=>{api<Revision[]>('/api/ideas/'+idea.id+'/versions').then(set).catch(e=>warn(err(e))).finally(()=>wait(false))},[idea.id])
 const rev=rows[pick],current=rows[0]
 const changes=rev?(Object.keys(fields) as (keyof Profile)[]).filter(k=>JSON.stringify(rev.content[k])!==JSON.stringify(current.content[k])):[]
 async function restore(){
  if(!confirm('将所选内容保存为新版本，现有历史全部保留。继续恢复？'))return
  wait(true);warn('')
  try{linked(await api<Idea>('/api/ideas/'+idea.id+'/restore',{version:rev.id,expected:current.id}))}
  catch(e){warn(err(e))}finally{wait(false)}
 }
 return <Panel title="创意版本历史" close={close} busy={busy} error={error}>
  {rev&&<fieldset disabled={busy}>
   <label><span><History size={16}/> 选择版本</span>
    <select value={pick} onChange={e=>select(Number(e.target.value))}>
     {rows.map((r,i)=><option key={r.id} value={i}>V{rows.length-i}　{new Date(r.at).toLocaleString('zh-CN')} {r.author} {i===0?'（当前）':''}{r.from?' · 恢复自 V'+(rows.length-rows.findIndex(v=>v.id===r.from)):''}</option>)}
    </select>
   </label>
   {rev.repo&&rev.sha&&<div className="gh-line"><GitCommitHorizontal size={18}/>记录时最近同步的代码
    <Outside url={repoURL(rev.repo)+'/commit/'+rev.sha}>{rev.sha.slice(0,7)}</Outside>
    {current.repo===rev.repo&&current.sha&&current.sha!==rev.sha&&<Outside url={repoURL(rev.repo)+'/compare/'+rev.sha+'...'+current.sha}>比较代码</Outside>}
   </div>}
   {pick===0||!changes.length?<><strong>{rev.content.title}</strong><p className="gh-copy">{rev.content.description}</p>
    {rev.content.notebook&&<><strong>创意页</strong><p className="gh-copy">{rev.content.notebook}</p></>}
    <p>{pick?'所选版本与当前内容一致。':rows.length===1?'这是第一个可恢复版本。编辑并保存后会自动记录新版本。':'选择历史版本以比较更改。'}</p></>:<>
    {changes.map(k=><div key={k} className="gh-compare"><strong>{fields[k]}</strong><p>当前 · {show(current.content,k)}</p><p>恢复后 · {show(rev.content,k)}</p></div>)}
    <p>恢复会创建新版本，保留实践、附件、归档状态、关联仓库和已发布内容，不会更改 GitHub 代码。</p>
    <button className="il-btn il-primary" onClick={restore}>恢复为 V{rows.length-pick} 的内容</button>
   </>}
  </fieldset>}
 </Panel>
}

