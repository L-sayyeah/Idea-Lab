import {useEffect,useState} from 'react'
import {Paperclip,Save,Send,Sparkles} from 'lucide-react'
import {api} from './client'
import {PracticeEditor,Sheet,useTask} from './WorkspaceEditors'
import type {Board,Task} from './Tasks'
import type {Idea} from './types'
import type {Preferences} from './models'
import {decisions,proofs,methods,gitRules,outcomes,type Policy,type Delivery,type DeliveryFile} from './delivery'
import './delivery.css'
import {GitEvidence,GitSummary} from './GitEvidence'

export function Rules({value:p,set,board,locked,kind}:{value:Policy;set:(p:Policy)=>void;board:Board;locked:boolean;kind:string}){
 const auto=p.method==='receipt'
 return <>
  <label>验收条件（每行一条）<textarea rows={2} placeholder={'记录 3 台设备的检测结果\n附现场照片和异常说明'} disabled={locked||auto}
    value={p.criteria.join('\n')} onChange={e=>set({...p,criteria:e.target.value.split('\n')})}/></label>
  <details className="dl-box"><summary>{proofs[p.proof]} · {methods[p.method]}{p.git!=='optional'?' · GitHub':''}</summary>
   <div className="dl-stack">
    <label>审核方式<select disabled={locked} value={p.method} onChange={e=>{
     const method=e.target.value as Policy['method']
     set(method==='receipt'?{method,proof:'file',git:'optional',criteria:[]}:{...p,method})
    }}>{Object.entries(methods).map(([v,label])=><option key={v} value={v} disabled={v==='receipt'&&(board.access!=='owner'||kind!=='资料收集'||!!p.criteria.join('').trim()||p.git!=='optional')}>{label}</option>)}</select></label>
    <label>最低交付要求<select disabled={locked||auto} value={p.proof} onChange={e=>set({...p,proof:e.target.value as Policy['proof']})}>
     {Object.entries(proofs).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
    {p.proof==='evidence'&&<small>文件、Git 提交或标签、链接、共享实践或项目日志，任选一项。</small>}
    {(board.linked||p.git!=='optional')&&<label>GitHub 核验<select disabled={locked||auto} value={p.git} onChange={e=>set({...p,git:e.target.value as Policy['git']})}>
     {Object.entries(gitRules).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>}
    {p.method==='assist'&&<small>提交后由负责人选择是否将材料发送到自己的模型，最终由负责人决定。</small>}
    <small>{auto?'收到说明和至少一个文件即计为完成，不检查文件内容。仅适用于资料收集。':'仅负责人可对无额外条件的「资料收集」任务启用自动收件。'}</small>
   </div>
  </details>
 </>
}

const date=(s:string)=>new Date(s).toLocaleString('zh-CN',{hour12:false})
const fileUrl=(id:number)=>'/api/delivery-files/'+id
const size=(n:number)=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB'
function Round({row:d}:{row:Delivery}){
 const {body:b,policy:p,report}=d
 return <div className="dl-stack">
  <small>{d.author} · {date(d.at)} · {methods[p.method]}</small>
  <strong>{p.title} · {proofs[p.proof]}</strong>
  {p.detail&&<p>{p.detail}</p>}
  <p>{b.summary}</p>
  {b.outcome!=='不适用'&&<strong>实践结论 · {b.outcome}</strong>}
  {p.criteria.map((c,i)=><div key={c}>{b.checks.includes(i)?'✓ 已自查':'○ 未确认'}　{c}</div>)}
  {b.practice&&<p>共享实践 · {d.record||'已取消共享'}</p>}
  {b.journal&&<p>项目日志 · {d.note||'已取消共享'}</p>}
  {b.url&&<a href={b.url} rel="noreferrer" target="_blank">链接 ↗ {b.url}</a>}
  {b.gitProof?<div className="dl-box dl-stack"><GitSummary item={b.gitProof}/>
   <a href={b.github} rel="noreferrer" target="_blank">在 GitHub 查看这次提交 ↗</a>
  </div>:b.github&&<a href={b.github} rel="noreferrer" target="_blank">GitHub ↗ {b.github}</a>}
  {b.verified?<small>{gitRules[p.git]} · 提交时已核验 {b.verified.sha.slice(0,10)} {b.verified.target&&'→ '+b.verified.target+(b.verified.merged?' 已合并':' 未合并')} · {b.verified.matched?'作者匹配':'未确认作者身份'}</small>:b.github&&<small>{b.gitProof?'来自项目仓库记录，未核验提交者身份。':'仅作参考，未核验。'}</small>}
  {d.files.map(f=><a className="dl-asset" key={f.id} href={fileUrl(f.id)} target="_blank" rel="noreferrer">
   {f.mime.startsWith('image/')?<img src={fileUrl(f.id)} alt="" loading="lazy"/>:<Paperclip size={15}/>}<span>{f.name} · {size(f.size)}</span></a>)}
  {report&&<div className="dl-box"><strong>Agent 预审 · {report.model}</strong><p>{report.summary}</p>
   {report.findings.map((f,i)=><p key={i}>{p.criteria[i]}　{f}</p>)}<p>{report.suggestion}</p><small>{date(report.at)} · 仅供参考</small></div>}
  {d.reviewed&&<div className="dl-note">{d.reviewer||'系统'} · {decisions[d.status]} · {date(d.reviewed)}{d.opinion&&<p>{d.opinion}</p>}</div>}
 </div>
}

type Props={idea:Idea;board:Board;item:Task;close:()=>void;done:()=>void}
export function DeliveryPanel({idea,board,item:t,close,done}:Props){
 const root='/api/ideas/'+idea.id+'/tasks/'+t.id
 const request=useTask()
 const [rows,setRows]=useState<Delivery[]>()
 const [practice,setPractice]=useState<Delivery>()
 const [kept,keep]=useState<DeliveryFile[]>([]),[files,pick]=useState<File[]>([])
 const [checks,mark]=useState<number[]>([])
 const [opinion,write]=useState('')
 const [prefs,setPrefs]=useState<Preferences>(),[images,allow]=useState(false)
 const profile=prefs?.items.find(x=>x.provider===prefs.active)
 const draft=rows?.find(x=>x.status==='draft'),history=rows?.filter(x=>x.status!=='draft')||[]
 const latest=history[0],p=t.policy
 const writable=!idea.archived&&board.access!=='viewer'
 const submit=!!rows&&writable&&t.state==='doing'&&board.me===t.assignee
 const review=writable&&board.access==='owner'&&t.state==='review'&&latest?.status==='pending'
 const records=idea.experiments.filter(e=>e.team)
 async function load(){
  const list=await api<Delivery[]>(root+'/deliveries')
  const saved=list.find(x=>x.status==='draft')
  keep(saved?.files||[])
  mark(saved?.body.checks.filter(i=>saved.policy.criteria[i]===p.criteria[i])||[])
  setRows(list)
 }
 useEffect(()=>{void request.run(load)},[])
 function add(selected:FileList|null){
  const next=[...files,...Array.from(selected||[])]
  if(next.length+kept.length>6||next.some(f=>!f.size||f.size>50*1048576)||[...kept,...next].reduce((n,f)=>n+f.size,0)>100*1048576){
   request.setError('请检查文件数量与大小，不能上传空文件。');return
  }
  request.setError('');pick(next)
 }
 function deliver(form:HTMLFormElement,action:string){
  const data=new FormData(form)
  for(const [key,value] of Object.entries({action,version:t.version,revision:draft?.revision||0,checks,keep:kept.map(f=>f.id)}))data.set(key,String(value))
  files.forEach(f=>data.append('files',f))
  void request.run(async()=>{await api(root+'/deliveries',data);done()})
 }
 function verdict(action:string){
  void request.run(async()=>{
   await api(root+'/verdict',{action,id:latest.id,version:t.version,opinion,...(action==='advise'?{consent:true,images,revision:prefs?.revision}:{})})
   if(action==='advise'){setPrefs(undefined);await load()}else done()
  })
 }
 if(practice)return <PracticeEditor idea={idea} close={()=>setPractice(undefined)} saved={done} initial={{
  method:practice.policy.title+' · 第 '+practice.round+' 轮\n'+practice.body.summary,
  result:[practice.body.outcome==='不适用'?'':practice.body.outcome,practice.opinion].filter(Boolean).join('\n')
 }}/>
 return <Sheet title={(submit?'提交验收':review?'审核交付':'交付记录')+' · #'+t.number} close={close} {...request}
  footer={submit?<>{['draft','submit'].map((a,i)=><button type="button" key={a} className={'il-btn'+(i?' il-primary':'')} onClick={e=>deliver(e.currentTarget.form!,a)}>
   {i?<Send size={15}/>:<Save size={15}/>}{i?'正式提交':'保存草稿'}</button>)}</>:review?
   <>{(['returned','supplement','approved'] as const).map(a=><button type="button" key={a} disabled={a==='approved'&&latest.policy.legacy}
     className={'il-btn'+(a==='approved'?' il-primary':'')} onClick={()=>verdict(a)}>{decisions[a]}</button>)}</>:
   <button type="button" className="il-btn" onClick={close}>关闭</button>}>
  <strong>{t.title}</strong>
  {submit&&<>
   {latest?.opinion&&<div className="dl-note">{decisions[latest.status]} · {latest.opinion}</div>}
   <small>第 {t.rounds+1} 轮 · {proofs[p.proof]} · {methods[p.method]}</small>
   {t.detail&&<p>{t.detail}</p>}
   {!!p.criteria.length&&<div className="dl-box">逐项自查 · 未满足的条件可以留空
    {p.criteria.map((c,i)=><label className="dl-check" key={c}><input type="checkbox" checked={checks.includes(i)} onChange={e=>mark(e.target.checked?[...checks,i]:checks.filter(n=>n!==i))}/>{c}</label>)}</div>}
   <label>完成说明<textarea name="summary" rows={4} defaultValue={draft?.body.summary} maxLength={8000} placeholder="做了什么？观察到什么？还有哪些问题？"/></label>
   {p.git==='pr'||p.git==='merged'?<label>{gitRules[p.git]}<input type="url" name="github" placeholder="https://github.com/…/pull/…" defaultValue={draft?.body.gitProof?'':draft?.body.github}/></label>:
    (board.linked||draft?.body.gitProof)&&<GitEvidence idea={idea.id} draft={draft?.body} required={p.git==='commit'}/>}
   <label>实践结论<select name="outcome" defaultValue={draft?.body.outcome}>{outcomes.map(o=><option key={o}>{o}</option>)}</select></label>
   <div className="dl-stack">
    <label className="dl-drop" onDrop={e=>{e.preventDefault();if(!request.busy)add(e.dataTransfer.files)}} onDragOver={e=>e.preventDefault()}>
     <Paperclip size={16}/>选择或拖入照片、报告、视频等{p.proof==='file'?'（必填）':''}
     <input type="file" multiple onChange={e=>{add(e.target.files);e.target.value=''}}/>
    </label>
    <small>最多 6 个文件，单个不超过 50 MB，总计不超过 100 MB。</small>
    {[...kept,...files].map((f,i)=><div className="dl-asset" key={i}><span>{'id' in f?<a href={fileUrl(f.id)} target="_blank" rel="noreferrer">{f.name}</a>:f.name} · {size(f.size)}</span>
     <button className="il-link" type="button" onClick={()=>'id' in f?keep(kept.filter(k=>k!==f)):pick(files.filter(k=>k!==f))}>移除</button></div>)}
   </div>
   <details className="dl-box" open={p.proof==='evidence'||!!draft}><summary>其他材料 · 链接、实践、日志</summary>
    <div className="dl-stack">
     <label>外部链接<input type="url" name="url" placeholder="https://" defaultValue={draft?.body.url}/></label>
     {!!records.length&&<label>共享实践<select name="practice" defaultValue={draft?.body.practice}><option value="">不关联</option>
      {records.map(e=><option key={e.id} value={e.id}>{e.method.slice(0,70)}</option>)}</select></label>}
     {!!board.notes.length&&<label>项目日志<select name="journal" defaultValue={draft?.body.journal}><option value="">不关联</option>
      {board.notes.map(e=><option key={e.id} value={e.id}>{e.text}</option>)}</select></label>}
     {!board.linked&&!draft?.body.gitProof&&p.git==='optional'&&<label>GitHub 链接<input type="url" name="github" placeholder="https://github.com/…" defaultValue={draft?.body.github}/></label>}
    </div>
   </details>
   <p className="il-hint">草稿仅自己可见，变更执行人后清除。正式提交后项目成员可查看本轮材料。{p.method==='assist'&&'负责人可授权模型预审。'}</p>
  </>}
  {history.map((d,i)=><details className="dl-box" key={d.id} open={!submit&&i===0}>
   <summary>第 {d.round} 轮 · {decisions[d.status]} · {d.author}</summary>
   <Round row={d}/>
   {writable&&d.status==='approved'&&d.policy.method!=='receipt'&&<button type="button" className="il-link" onClick={()=>setPractice(d)}>整理为实践草稿 ↗</button>}
  </details>)}
  {review&&<>
   {latest.policy.method==='assist'&&!latest.policy.legacy&&<div className="dl-box dl-stack">
    <button type="button" className="il-link" onClick={()=>void request.run(async()=>setPrefs(await api<Preferences>('/api/models')))}><Sparkles size={15}/>选择当前模型预审</button>
    {prefs&&(profile?<><b>{profile.model} · {profile.base}</b>
     <small>将发送任务标题、说明、条件、完成说明、实践结论、文件名及文本附件（txt、md、csv、json、log）前 2400 字节。不会读取外链或文档、视频正文。预审意见对项目成员可见。</small>
     <label className="dl-check"><input type="checkbox" checked={images} onChange={e=>allow(e.target.checked)}/>另发送最多 3 张压缩图片（需视觉模型）</label>
     <button type="button" className="il-btn" onClick={()=>verdict('advise')}>确认发送并{latest.report?'重新':''}预审</button></>:<small>请先在模型设置中启用模型，也可以直接人工审核。</small>)}
   </div>}
   <label>负责人意见<textarea rows={3} value={opinion} maxLength={3000} onChange={e=>write(e.target.value)} placeholder="要求补充或退回修改时，请写明原因和下一步。"/></label>
   <small>验收通过表示任务已按要求执行。实践未达到预期也可以通过。</small>
  </>}
 </Sheet>
}
