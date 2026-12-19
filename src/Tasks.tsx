'use client'
import {useEffect,useRef,useState} from 'react'
import {ArrowUpRight,Check,ChevronDown,ChevronRight,CircleDashed,ListChecks,Plus,RefreshCw} from 'lucide-react'
import {api} from './client'
import {Sheet,useTask} from './WorkspaceEditors'
import type {Idea} from './types'
import './tasks.css'
import {DeliveryPanel,Rules} from './DeliveryPanel'
import {decisions,proofs,methods,gitRules,type Policy} from './delivery'

const labels={open:'待认领',doing:'进行中',review:'待验收',done:'已完成'}
type State=keyof typeof labels
type Filter='all'|'mine'|State
export type Task={policy:Policy;rounds:number;latest?:keyof typeof decisions;draft:boolean;id:number;number:number;version:number;state:State;author:number;creator:string;assignee:number|null;responsible:string|null;
 title:string;detail:string;kind:string;practice:number|null;journal:number|null;changed:string}
export type Board={me:number;access:Idea['access'];tasks:Task[];people:{id:number;name:string;owner:boolean}[];notes:{id:number;text:string}[];linked:boolean}
const types=['功能','修复','设计','实验','文档','硬件','现场检查','使用测试','调研','资料收集','其他']
const path=(idea:Idea)=>'/api/ideas/'+idea.id+'/tasks'
const shortTime=(s:string)=>new Date(s).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
const numberOf=(t:Task)=>'#'+String(t.number).padStart(2,'0')
const filters:Record<Filter,string>={all:'全部',mine:'我的任务',...labels}

function TaskForm({idea,board,item,save,close}:{idea:Idea;board:Board;item?:Task;save:(data:object)=>Promise<void>;close:()=>void}){
 const request=useTask()
 const [title,name]=useState(item?.title||''),[detail,write]=useState(item?.detail||'')
 const [kind,select]=useState(item?.kind||types[0])
 const [practice,link]=useState(item?.practice||0),[journal,attach]=useState(item?.journal||0)
 const [policy,setPolicy]=useState<Policy>(item?.policy??{proof:'summary',method:'manual',git:'optional',criteria:[]})
 const records=idea.experiments.filter(e=>e.team)
 function submit(){
  void request.run(()=>save({action:item?'edit':'create',id:item?.id,version:item?.version,
   title,detail,kind,...policy,criteria:policy.criteria.join('\n'),practice:practice||undefined,journal:journal||undefined}))
 }
 return <Sheet title={item?'编辑任务 '+numberOf(item):'提出任务'} close={close} busy={request.busy} error={request.error} submit={submit}
  footer={<button className="il-btn il-primary" type="submit" disabled={!title.trim()}><Check size={16}/>{item?'保存修改':'加入清单'}</button>}>
  <label>想解决什么？<input required autoFocus maxLength={100} value={title} onChange={e=>name(e.target.value)} placeholder="例如，支持从设计文档提取待办事项"/></label>
  <label>任务类型<select value={kind} onChange={e=>select(e.target.value)}>{types.map(k=><option key={k}>{k}</option>)}</select></label>
  <label>任务说明（选填）<textarea rows={4} maxLength={3000} value={detail} onChange={e=>write(e.target.value)} placeholder="描述目标、场景和操作要求。"/></label>
  <Rules board={board} value={policy} set={setPolicy} locked={!!item&&board.access!=='owner'} kind={kind}/>
  {!!records.length&&<label>关联共享实践<select value={practice} onChange={e=>link(+e.target.value)}><option value={0}>不关联</option>
   {records.map(e=><option key={e.id} value={e.id}>{e.method.slice(0,85)}</option>)}</select></label>}
  {!!board.notes.length&&<label>关联项目日志<select value={journal} onChange={e=>attach(+e.target.value)}><option value={0}>不关联</option>
   {board.notes.map(e=><option key={e.id} value={e.id}>{e.text}</option>)}</select></label>}
  <p className="il-hint">本项目的成员均可查看。任务保存在 Idea Lab，不会写入 GitHub。</p>
 </Sheet>
}

export function Tasks({idea,refresh,mine,focus}:{focus?:number;idea:Idea;refresh:()=>void;mine:boolean}){
 const [board,set]=useState<Board>()
 const [filter,choose]=useState<Filter>(mine&&!focus?'mine':'all')
 const [expanded,open]=useState<number|undefined>(focus)
 useEffect(()=>{
  if(focus&&board)document.getElementById('work-'+focus)?.scrollIntoView({block:'center'})
 },[focus,!!board])
 const [delivery,showDelivery]=useState<Task>()
 const [form,edit]=useState<Task|'new'>()
 const request=useTask(),sequence=useRef(0)
 const [failure,warn]=useState('')
 async function read(){
  const key=++sequence.current
  try{
   const result=await api<Board>(path(idea))
   if(sequence.current===key){set(result);warn('')}
  }catch(e){if(sequence.current===key){set(undefined);warn(e instanceof Error?e.message:'清单读取失败。')}}
 }
 useEffect(()=>{
  void read()
  const visible=()=>{if(!document.hidden)void read()}
  const timer=setInterval(visible,15000)
  document.addEventListener('visibilitychange',visible)
  return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',visible);sequence.current++}
 },[idea.id])
 async function save(data:object){
  try{
   const updated=await api<Board>(path(idea),data)
   sequence.current++;set(updated);warn('');refresh()
  }catch(e){void read();throw e}
 }
 function action(t:Task,action:string,member?:number){
  if((action==='release'||action==='assign'&&t.assignee&&member!==t.assignee)&&!confirm('变更执行人会清除未提交的个人草稿与附件，确认继续？'))return
  if(action==='delete'&&!confirm('确定删除「'+t.title+'」？将删除全部交付记录与附件。关联日志与实践会保留。'))return
  void request.run(()=>save({id:t.id,version:t.version,action,member}))
 }
 if(!board)return <p className="il-muted">{failure||'正在读取清单…'} {failure&&<button className="il-link" onClick={()=>void read()}>重试</button>}</p>
 const admin=board.access==='owner',writable=!idea.archived&&board.access!=='viewer'
 const list=board.tasks
 const match=(t:Task,f:Filter)=>f==='all'||(f==='mine'?t.assignee===board.me&&t.state!=='done':t.state===f)
 const counts=(f:Filter)=>list.filter(t=>match(t,f)).length
 const total=list.length,done=counts('done'),percent=total?Math.round(done/total*100):0
 const rows=list.filter(t=>match(t,filter)).sort((a,b)=>Number(a.state==='done')-Number(b.state==='done')||b.number-a.number)
 return <section aria-label="共创清单" className="work-list">
  <header className="work-head">
   <div className="work-title"><strong>共创清单</strong><span>{total?done+' / '+total+' 已验收':'还没有任务'}</span></div>
   <button className="il-icon" title="刷新清单" aria-label="刷新清单" disabled={request.busy} onClick={()=>void read()}><RefreshCw size={15}/></button>
   {writable&&<button className="il-btn il-primary" onClick={()=>edit('new')}><Plus size={16}/>提出任务</button>}
  </header>
  {total>0&&<>
   <div className="work-meter"><progress value={done} max={total} aria-label="已验收任务进度"/><b>{percent}%</b></div>
   <div className="work-filters" role="group" aria-label="筛选任务">
    {(Object.keys(filters) as Filter[]).filter(f=>f!=='mine'||writable).map(f=>
     <button key={f} aria-pressed={filter===f} onClick={()=>{choose(f);open(undefined)}}>{filters[f]} <small>{counts(f)}</small></button>)}
   </div>
  </>}
  {request.error&&<p role="alert" className="il-error">{request.error}</p>}
  {!rows.length&&<div className="work-empty"><ListChecks size={30}/>
   <b>{total?'这里暂时没有任务':writable?'从一件可以验收的小事开始':'还没有人提出任务'}</b>
   {total?<button className="il-link" onClick={()=>choose('all')}>查看全部任务</button>:writable&&<p>提出任务，自己认领或交给同伴。负责人验收后计入进度。</p>}
  </div>}
  {rows.map(t=>{
   const mine=t.assignee===board.me,control=admin||mine,manage=admin||t.author===board.me
   const panel=(text:string)=><button className="work-command" type="button" onClick={()=>showDelivery(t)}>{text}</button>
   const opened=expanded===t.id
   const record=idea.experiments.find(e=>e.team&&e.id===t.practice)
   const note=board.notes.find(e=>e.id===t.journal)
   const command=(key:string,text:string)=><button type="button" className="work-command" disabled={request.busy} onClick={()=>action(t,key)}>{text}</button>
   return <article id={'work-'+t.id} className={'work-item is-'+t.state} key={t.id}>
    <div className="work-row">
     <button type="button" className="work-expand" aria-expanded={opened} onClick={()=>open(opened?undefined:t.id)}>
      {opened?<ChevronDown size={15}/>:<ChevronRight size={15}/>}
      <span className="work-state"><i/>{labels[t.state]}</span>
      <span className="work-name"><b>{t.title}</b><small>{numberOf(t)}　{t.kind} · {t.creator} 提出{t.state==='doing'&&t.latest&&['returned','supplement'].includes(t.latest)?' · '+decisions[t.latest]:''}</small></span>
      <span className="work-who">{t.responsible?<><i>{t.responsible.slice(0,1)}</i>{mine?'我':t.responsible}</>:<><CircleDashed size={16}/>未分配</>}</span>
     </button>
     <div className="work-tools">{writable&&(
      t.state==='open'?command('claim','认领'):
      t.state==='doing'&&mine?panel(t.draft?'继续草稿':'提交验收'):
      t.state==='review'&&admin?panel('审核交付'):t.rounds?panel('查看交付'):null)}</div>
    </div>
    {opened&&<div className="work-detail">
     <p>{t.detail||'暂无补充说明。'}</p>
     <small>{proofs[t.policy.proof]} · {methods[t.policy.method]}{t.policy.git!=='optional'&&' · '+gitRules[t.policy.git]}</small>
     {!!t.policy.criteria.length&&<ol>{t.policy.criteria.map(c=><li key={c}>{c}</li>)}</ol>}
     {t.rounds>0&&panel('交付记录 · '+t.rounds+' 轮')}
     {record&&<button className="il-link" onClick={()=>document.getElementById('experiment-'+record.id)?.scrollIntoView({block:'center'})}>实践 · {record.method.slice(0,90)}<ArrowUpRight size={14}/></button>}
     {note&&<p className="work-note">项目日志 · {note.text}</p>}
     <div className="work-actions"><small>更新于 {shortTime(t.changed)}</small>
      {writable&&<>
       {admin&&(t.state==='open'||t.state==='doing')&&<select aria-label={'分配 '+t.title} disabled={request.busy} value={t.assignee||''} onChange={e=>action(t,'assign',+e.target.value)}>
        <option value="" disabled>分配给…</option>{board.people.map(p=><option value={p.id} key={p.id}>{p.name}{p.owner?' · 负责人':''}</option>)}</select>}
       {t.state==='doing'&&control&&command('release','放回清单')}
       {t.state==='done'&&admin&&command('reopen','重新开放')}
       {(t.state==='open'&&manage||t.state==='doing'&&admin)&&<button onClick={()=>edit(t)}>编辑</button>}
       {(admin||manage&&t.state==='open'&&!t.rounds)&&command('delete','删除')}
      </>}
     </div>
    </div>}
   </article>
  })}
  {delivery&&<DeliveryPanel idea={idea} board={board} item={delivery} close={()=>showDelivery(undefined)}
   done={()=>{showDelivery(undefined);open(delivery.id);void read();refresh()}}/>}
  {form&&<TaskForm idea={idea} board={board} item={form==='new'?undefined:form} close={()=>edit(undefined)}
   save={async data=>{await save(data);if(form==='new'){choose('all');open(undefined)}edit(undefined);request.setError('')}}/>}
 </section>
}
