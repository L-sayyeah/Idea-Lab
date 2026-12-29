'use client'
import {lazy,Suspense,useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,ArrowUpRight,ArrowRightLeft,BookOpen,Bot,ChevronDown,CloudOff,
 FilePlus2,FileText,GitFork,LayoutDashboard,Layers3,Network,LoaderCircle,LockKeyhole,Pencil,Plug,RefreshCw,Search,
 Sparkles,Table2,Trash2,Upload,X} from 'lucide-react'
import {DocumentImage} from '../DocumentImage'
import {useAgentPage,type PageSlot,type KnowledgeTools} from '../global/page'
import {defaultPlugins,mediaURL,titleOf,type FileKind,type FileRef,type Note,type Page,type Plugins} from './types'
import {Failure,Icon,Modal,Size,dateLabel,kindLabels,message,request} from './common'
import {Related,Reading,showHeading} from './NoteBody'
import {template} from './templates'
import type {Draft} from './Editor'
import './knowledge.css'

const Editor=lazy(()=>import('./Editor'))
const Graph=lazy(()=>import('./Graph'))
const CardWall=lazy(()=>import('./CardWall'))
const AtlasView=lazy(()=>import('./Atlas'))
const Assistant=lazy(()=>import('./Assistant'))
const WikiAgent=lazy(()=>import('./WikiAgent'))
const WikiNote=lazy(()=>import('./WikiNote'))
const Board=lazy(()=>import('./Boards').then(m=>({default:m.BoardView})))
const Database=lazy(()=>import('./Boards').then(m=>({default:m.Database})))
const Settings=lazy(()=>import('./Manage').then(m=>({default:m.Settings})))
const Transfer=lazy(()=>import('./Manage').then(m=>({default:m.Transfer})))
type Popup='assistant'|'agent'|'settings'|'graph'|'transfer'|'delete'|'new'|null
type View='notes'|'cards'|'atlas'
const hashes:Record<View,string>={notes:'#knowledge',cards:'#knowledge/cards',atlas:'#knowledge/graph'}
const currentView=():View=>location.hash===hashes.atlas?'atlas':location.hash===hashes.cards?'cards':'notes'
const spinner=<div className="kb-loading" role="status"><LoaderCircle className="il-spin" size={20}/>正在打开…</div>

function Welcome({create,upload}:{create:()=>void;upload:()=>void}){
 return <div className="kb-welcome">
  <svg viewBox="0 0 300 158" width="300" height="158" fill="none" aria-hidden="true">
   <ellipse cx="154" cy="80" rx="119" ry="60" stroke="currentColor" strokeDasharray="2 7" opacity=".28"/>
   <path d="M40 80Q75 111 138 75T250 38M138 75Q166 137 244 126M138 75Q106 19 75 30" stroke="currentColor" strokeWidth="1.5" opacity=".5"/>
   <g stroke="currentColor" fill="var(--shade)" strokeWidth="1.4">
    <circle cx="40" cy="80" r="6"/><circle cx="75" cy="30" r="5"/><circle cx="244" cy="126" r="6"/>
    <g transform="translate(205 21) rotate(10 24 20)"><rect width="48" height="38" rx="6"/>
     <circle cx="33" cy="12" r="3" fill="var(--accent)"/><path d="M6 29l12-15 7 8 5-3 11 10" strokeLinejoin="round"/></g>
    <rect x="105" y="31" width="84" height="98" rx="9" transform="rotate(-8 147 80)"/>
    <rect x="119" y="31" width="82" height="99" rx="9"/>
   </g>
   <g stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M134 76h50M134 89h50M134 102h33" opacity=".45"/><path d="M134 52h25"/></g>
   <circle cx="189" cy="121" r="17" fill="var(--accent)"/><path d="M182 121h14m-7-7v14" stroke="var(--shade)" strokeWidth="2" strokeLinecap="round"/>
  </svg>
  <h2>从第一篇笔记开始</h2>
  <p>写下灵感、阅读与项目经验。开启<strong>知识 Agent</strong> 自动提炼主题，发现笔记之间的联系。</p>
  <div className="kb-controls">
   <button className="il-btn il-primary" onClick={create}><FilePlus2 size={16}/>写第一篇笔记</button>
   <button className="il-btn" onClick={upload}><Upload size={16}/>导入 Obsidian</button>
  </div>
 </div>
}

export default function Knowledge({models,modelRevision,agentPage}:{models:()=>void;modelRevision:number;agentPage:PageSlot}){
 const [query,type]=useState(''),[kind,filter]=useState<FileKind|''>(''),[page,turn]=useState(0)
 const [list,show]=useState<Page|null>(null),[rev,bump]=useState(0),[loading,load]=useState(true)
 const [file,select]=useState<Note|null>(null),[previous,remember]=useState<FileRef[]>([])
 const [draft,edit]=useState<Draft|null>(null),[creating,create]=useState(false)
 const [popup,present]=useState<Popup>(null),[busy,wait]=useState(false),[browsing,browse]=useState(true)
 const [error,fail]=useState(''),[listError,retry]=useState(''),[alert,flash]=useState('')
 const [plugins,configure]=useState<Plugins>(defaultPlugins)
 const [topic,pickTopic]=useState(''),[wikiRev,rescan]=useState(0)
 const [view,showView]=useState<View>(currentView),[startOne,only]=useState(false)
 const [inFile,scope]=useState<FileRef|null>(null)
 const [focus,center]=useState('')
 const lastReading=useRef('')
 const showAgent=(key='',single=false)=>{only(single);pickTopic(key);present('agent')}
 const wikiChanged=()=>{reload();rescan(n=>n+1)}
 const sequence=useRef(0),listSeq=useRef(0),first=useRef(true)
 const guard=useRef<()=>boolean>(()=>true)
 const heading=useRef('')
 const doc=useRef<HTMLDivElement>(null)
 const search=useRef<HTMLInputElement>(null)
 const items=list?.items||[]
 const empty=list&&!list.total&&!kind&&!query&&!page
 const close=()=>present(null)
 function chooseView(next:View){
  if(hashes[next]!==location.hash&&location.hash.startsWith('#knowledge'))history.replaceState(history.state,'',hashes[next])
  showView(next)
 }
 function switchView(next:View,target?:FileRef){
  if(view==='notes'&&next==='notes')return
  if(busy||!guard.current())return
  if(next!=='notes'){edit(null);create(false)}
  if(next==='atlas')center(target?.id||'')
  if(next==='cards')scope(target||null)
  close();chooseView(next)
 }
 const reload=()=>{listSeq.current++;bump(n=>n+1)}
 const clear=()=>{type('');filter('');turn(0);reload()}
 const refresh=()=>{first.current=!file&&!draft;clear();if(file&&!draft)void open(file,false)}
 useEffect(()=>{
  if(view==='atlas'&&!plugins.graph){
   chooseView('notes')
   flash('知识图谱已关闭，可在插件中重新开启。')
  }
 },[view,plugins.graph])
 useEffect(()=>{
  if(list?.autoFolder==null||draft)return
  const delay=list.nextAt&&!list.organizing?Math.max(5000,Date.parse(list.nextAt)-Date.now()+1000):
   list.organizing?6000:0
  if(!delay)return
  const check=()=>{if(document.visibilityState==='visible')reload()}
  const timer=setInterval(check,delay)
  document.addEventListener('visibilitychange',check)
  return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',check)}
 },[list?.autoFolder,list?.needReading,list?.notice,list?.nextAt,list?.organizing,list?.scheduled,!!draft])
 useEffect(()=>{
  if(!plugins.agent||draft||file?.kind!=='md')return
  const {id,version}=file
  const folder=list?.autoFolder
  const active=list?.organizing&&file.canOrganize!==false&&folder!=null&&(!folder||file.path.toLowerCase().startsWith(folder.toLowerCase()+'/'))
  const snapshot=[id,version,list?.cardCount,list?.needReading,list?.organizing,list?.nextAt].join('/')
  const updated=lastReading.current.startsWith(id+'/'+version+'/')&&snapshot!==lastReading.current
  lastReading.current=snapshot
  let live=true,attempts=0,timer:ReturnType<typeof setTimeout>
  const update=async()=>{
   if(!live)return
   try{
    const result=await request<Pick<Note,'wiki'|'progress'|'suggestions'>>('wiki-note',{id,version})
    if(!live)return
    select(prev=>prev?.id===id&&prev.version===version?{...prev,wiki:result.wiki,progress:result.progress,suggestions:result.suggestions}:prev)
    if(result.wiki?.card?.digest&&!result.progress)return
   }catch{return}
   if(active&&++attempts<7)timer=setTimeout(update,18000)
  }
  if(wikiRev||updated)void update()
  else if(active&&!file.wiki?.card?.digest)timer=setTimeout(update,15500)
  return ()=>{live=false;clearTimeout(timer)}
 },[file?.id,file?.version,!!draft,plugins.agent,list?.autoFolder,list?.cardCount,list?.needReading,list?.organizing,list?.nextAt,wikiRev])
 function begin(which:Draft['kind']='md',seed=''){
  if(busy||!guard.current())return
  first.current=false;close();fail('');chooseView('notes');create(true)
  const content=template(which,file,items)
  if(seed&&which==='md'){
   content.body=seed
   content.name=seed.split('\n')[0].replace(/^#+\s*/,'').replace(/[\\/:*?"<>|]/g,' ').trim().slice(0,60)
  }
  edit(content);browse(false)
 }
 async function open(ref:Pick<FileRef,'id'>&{heading?:string},linked:boolean|'back'=true){
  if(!guard.current())return false
  first.current=false
  const order=++sequence.current
  close();chooseView('notes');wait(true);fail('')
  try{
   const next=await request<Note>('open',{id:ref.id})
   if(sequence.current!==order)return false
   if(linked==='back')remember(stack=>stack.slice(0,-1))
   else if(linked&&file&&file.id!==next.id)remember(stack=>[...stack,{id:file.id,kind:file.kind,path:file.path}].slice(-18))
   else if(!linked)remember([])
   heading.current=ref.heading||''
   edit(null);select(next);browse(false)
   return true
  }catch(e){if(order===sequence.current)fail(message(e));return false}
  finally{if(order===sequence.current)wait(false)}
 }
 function back(){
  if(previous.length)void open(previous[previous.length-1],'back')
  else if(guard.current())browse(true)
 }
 function save(note:Note,done:boolean){
  select(note);create(false)
  if(done){edit(null);remember([]);clear();flash('文件已保存')}
  else reload()
 }
 function editCurrent(){
  if(!file||file.kind==='image'||!guard.current())return
  fail('');create(false);edit({kind:file.kind,name:file.path.replace(/\.(md|base|canvas)$/i,''),body:file.body})
 }
 function cancel(){
  if(!guard.current())return
  edit(null);reload();if(!file)browse(true)
 }
 async function remove(){
  if(!file)return
  wait(true);fail('')
  try{
   await request('delete',{id:file.id,version:file.version})
   select(null);close();remember([]);turn(0);reload();browse(true);flash('已删除文件')
  }catch(e){close();fail(message(e))}finally{wait(false)}
 }
 useEffect(()=>{
  const ticket=++listSeq.current
  load(true);retry('')
  const timer=setTimeout(async()=>{
   try{
    const data=await request<Page>('list',{kind,query,page})
    if(listSeq.current!==ticket)return
    if(page&&!data.items.length){turn(0);return}
    show(data);configure(data.settings)
    if(first.current&&!query&&!kind&&!page){
     first.current=false
     const target=location.hash.match(/^#knowledge\/([0-9a-f-]{36})$/)?.[1]
     if(target){
      history.replaceState(history.state,'','#knowledge')
      void open({id:target},false)
     }else if(data.items.length&&window.innerWidth>760&&view==='notes')void open(data.items.find(f=>f.kind==='md')||data.items[0],false)
    }
   }catch(e){if(listSeq.current===ticket)retry(message(e))}
   finally{if(listSeq.current===ticket)load(false)}
  },query?180:0)
  return ()=>{clearTimeout(timer);listSeq.current++}
 },[query,kind,page,rev])
 useEffect(()=>{
  if(!busy&&file&&heading.current){
   showHeading(doc.current,heading.current)
   heading.current=''
  }
 },[file,busy])
 useEffect(()=>{
  // A same-document navigation can trigger popstate before hashchange. Guard
  // the original click too so a cancelled link never changes browser history.
  let approved:string|undefined
  const leaving=(e:MouseEvent)=>{
   if(e.defaultPrevented||e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return
   const link=e.target instanceof Element?e.target.closest<HTMLAnchorElement>('.il-head a[href^="#"]'):null
   if(!link||link.hash==='#knowledge')return
   if(!guard.current()){e.preventDefault();e.stopPropagation();return}
   approved=link.hash
  }
  const historyChange=(e:PopStateEvent)=>{
   const accepted=approved===location.hash
   approved=undefined
   if(location.hash==='#knowledge'||accepted||guard.current())return
   e.stopImmediatePropagation()
   history.pushState(history.state,'','#knowledge')
  }
  const follow=()=>{
   if(!Object.values(hashes).includes(location.hash))return
   const next=currentView()
   if(next!=='notes'){edit(null);create(false)}
   center('');scope(null);close();showView(next)
  }
  const keys=(e:KeyboardEvent)=>{
   if(e.ctrlKey||e.altKey||e.metaKey||e.defaultPrevented||document.querySelector('dialog[open]')||e.target instanceof HTMLElement&&e.target.matches('input,textarea,select,[contenteditable]'))return
   if(e.key==='/'&&!document.querySelector('.kb-edit')){e.preventDefault();browse(true);requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('.kb .kb-search input')?.focus())}
   if(e.key.toLowerCase()==='n'){e.preventDefault();document.querySelector<HTMLButtonElement>('.kb-new')?.click()}
  }
  document.addEventListener('click',leaving,true)
  window.addEventListener('popstate',historyChange,true)
  window.addEventListener('hashchange',follow)
  document.addEventListener('keydown',keys)
  return ()=>{
   sequence.current++
   document.removeEventListener('click',leaving,true)
   window.removeEventListener('popstate',historyChange,true)
   window.removeEventListener('hashchange',follow)
   document.removeEventListener('keydown',keys)
  }
 },[])
 useEffect(()=>{
  if(!alert)return
  const timer=setTimeout(()=>flash(''),2700)
  return ()=>clearTimeout(timer)
 },[alert])
 const actions:KnowledgeTools={
  slot:agentPage,plugins,open,changed:wikiChanged,
  visit(next,target){switchView(next==='graph'?'atlas':next,target)}
 }
 useAgentPage(agentPage,view==='notes'?{
  page:'notes',query,loading:loading||busy,editing:!!draft||!!popup,error:listError,more:list?.more,
  selected:file?.id,file:draft?null:file,note:draft?null:file,knowledge:actions,
  items:items.map(item=>({id:item.id,label:titleOf(item.path),hint:item.path})),
  find(text){first.current=false;type(text);filter('');turn(0);browse(true)},
  draft(text){begin('md',text)},
  open:id=>open({id})
 }:null)
 const mode=file?.kind
 return <main className="kb">
  <div className="kb-row kb-heading">
   <div className="kb-identity"><h1>知识库</h1><span className="kb-private"><LockKeyhole size={13}/>仅自己可见</span></div>
   <div className="kb-controls kb-toolbar">
    {plugins.agent&&<button className="il-link kb-agent-button" aria-label="知识 Agent" title="知识 Agent" onClick={()=>showAgent()}>
      <Sparkles size={17}/><span>知识 Agent</span>{list?.autoFolder!=null&&<i aria-label="自动整理已开启"/>}
    </button>}
    {plugins.assistant&&<button className="il-link" aria-label="AI 检索" onClick={()=>present('assistant')}><Bot size={17}/><span>AI 检索</span></button>}
    <button className="il-link" aria-label="导入与导出" disabled={!!draft||busy} title={draft?'请先保存或退出编辑':'导入与导出'} onClick={()=>present('transfer')}><ArrowRightLeft size={16}/><span>导入与导出</span></button>
    <button className="il-link" aria-label="插件设置" title="插件设置" onClick={()=>present('settings')}><Plug size={16}/><span>插件</span></button>
    <div className="kb-split">
     <button className="kb-new" disabled={busy||!!draft} onClick={()=>begin()}><FilePlus2 size={16}/>新建笔记</button>
     {(plugins.bases||plugins.canvas)&&<button disabled={busy||!!draft} onClick={()=>present('new')} aria-label="其他新建选项"><ChevronDown size={15}/></button>}
    </div>
   </div>
  </div>
  <Failure text={error}/>
  <nav className="kb-views" aria-label="知识库视图">
   <div>
    <button aria-pressed={view==='notes'} aria-label="笔记视图" onClick={()=>switchView('notes')}><FileText size={16}/>笔记</button>
    <button aria-pressed={view==='cards'} aria-label="知识卡片" onClick={()=>switchView('cards')}><Layers3 size={17}/>知识卡片{list&&<small>{list.cardCount}</small>}</button>
    {plugins.graph&&<button aria-pressed={view==='atlas'} aria-label="知识图谱" onClick={()=>switchView('atlas')}><Network size={17}/>知识图谱</button>}
   </div>
   {plugins.agent&&list&&<button type="button" aria-label="查看全文精读状态" className="kb-read-state" onClick={()=>showAgent()} title={list.notice||'查看全文精读设置'}>
    <Sparkles size={14}/>{list.notice?'查看整理提示':list.organizing?'后台整理中':list.scheduled?'每天 '+list.scheduled:list.autoFolder!=null?'自动精读已开':list.needReading?'全文精读':'知识 Agent'}{list.needReading>0&&!list.notice&&' · '+list.needReading+' 篇待处理'}
   </button>}
  </nav>
  {plugins.agent&&list?.notice&&<button className="kb-notice-line" onClick={()=>showAgent()}>{list.notice} <span>查看设置</span></button>}
  {alert&&<div className="kb-toast" role="status">{alert}</div>}
  {view!=='notes'?<Suspense fallback={spinner}>
   {view==='cards'?<CardWall actions={actions} target={inFile} clear={()=>scope(null)} graph={plugins.graph?f=>switchView('atlas',f):undefined}
    open={f=>void open(f,false)} agent={plugins.agent?()=>showAgent():undefined} rev={rev} create={()=>begin()}/>:
    plugins.graph&&<AtlasView actions={actions} focus={focus} open={f=>void open(f,false)} cards={f=>switchView('cards',f)}
     rev={rev} reload={reload} create={()=>begin()}/>}
  </Suspense>:<div className="kb-work" data-view={browsing?'browse':'reader'} data-empty={empty&&!draft&&!file?'yes':'no'}>
   <aside className="kb-library" aria-label="个人文件">
    <div className="kb-search"><Search size={16}/><input placeholder="搜索标题、标签与正文" ref={search} aria-label="搜索知识库" value={query}
     maxLength={160} onChange={e=>{type(e.target.value);turn(0)}}/>
     {query&&<button aria-label="清空搜索" onClick={()=>{type('');turn(0)}}><X size={15}/></button>}
    </div>
    <div className="kb-filter" role="group" aria-label="文件类型">
     {(['','md','image','base','canvas'] as const).map(k=><button type="button" className="kb-pill" key={k} aria-pressed={kind===k}
       onClick={()=>{filter(k);turn(0)}}>{k?kindLabels[k]:'全部'}</button>)}
    </div>
    <div className="kb-row kb-recent"><span>{query?'搜索结果':'最近更新'}{list?' · '+list.total:''}</span>
     <button className="il-icon" title="刷新文件列表" aria-label="刷新文件列表" onClick={reload}><RefreshCw size={13} className={loading?'il-spin':''}/></button>
    </div>
    <Failure text={listError}/>
    {!list&&loading?spinner:<div className="kb-files">{items.map(item=><button key={item.id} type="button" className="kb-file" title={item.path}
      aria-current={!creating||!draft?file?.id===item.id?'page':undefined:undefined}
      onClick={()=>void open(item,false)} disabled={busy}>
      <Icon kind={item.kind} size={17}/><div><strong>{titleOf(item.path)}</strong>
       <span>{item.path.includes('/')?item.path.slice(0,item.path.lastIndexOf('/')):kindLabels[item.kind]} · {dateLabel(item.updated)}</span></div>
      <ArrowUpRight size={14}/>
    </button>)}
    {!items.length&&!loading&&!listError&&<div className="kb-no-files">{empty?'你的文件将显示在这里':'未找到匹配的文件'}
     {!empty&&<button className="il-link" onClick={clear}>查看全部</button>}</div>}
    </div>}
    {(page>0||list?.more)&&<div className="kb-row kb-page"><button className="il-icon" aria-label="上一页文件" disabled={!page||loading} onClick={()=>turn(page-1)}><ArrowLeft size={16}/></button>
     <span>{page+1} / {Math.ceil((list?.total||1)/30)}</span><button className="il-icon" aria-label="下一页文件" disabled={!list?.more||loading} onClick={()=>turn(page+1)}><ArrowRight size={16}/></button></div>}
   </aside>
   <section className="kb-main" aria-label="知识内容">
    <Suspense fallback={spinner}>
    {draft?<Editor initial={draft} existing={creating?null:file} guard={guard} saved={save} cancel={cancel}/>:
     busy||(!list&&!file&&loading)?spinner:
     file?<div className="kb-open" key={file.id}>
      <div className="kb-row kb-file-top">
       <div className="kb-controls kb-location">
        <button className={'il-link kb-back'+(previous.length?' kb-back-trail':'')} onClick={back}><ArrowLeft size={16}/>{previous.length?'返回':'全部文件'}</button>
        <span className="kb-caption"><Icon kind={file.kind}/>{kindLabels[file.kind]} · <Size value={file.size}/></span>
       </div>
       <div className="kb-controls kb-file-tools">
        {plugins.graph&&<button className="il-link" onClick={()=>present('graph')}><GitFork size={16}/>关系图</button>}
        {mode!=='image'&&<button className="il-link" onClick={editCurrent}><Pencil size={15}/>{mode==='md'?'编辑':'编辑源文'}</button>}
        <button className="il-icon" title="重新读取" aria-label="重新读取" onClick={()=>void open(file,false)}><RefreshCw size={15}/></button>
        <button className="il-icon" disabled={busy} onClick={()=>{if(guard.current())present('delete')}} title="删除文件" aria-label="删除文件"><Trash2 size={16}/></button>
       </div>
      </div>
      <div className="kb-doc" ref={doc}>
       <h2>{titleOf(file.path)}</h2>
       <div className="kb-meta"><span>{file.path}</span><span>{new Date(file.updated).toLocaleString('zh-CN',{dateStyle:'medium',timeStyle:'short'})}</span></div>
       {mode==='md'?<>
        {file.canOrganize!==false&&<div className="kb-note-access">
         <button onClick={()=>switchView('cards',file)}><Layers3 size={14}/>本篇卡片</button>
         {plugins.graph&&<button onClick={()=>switchView('atlas',file)}><Network size={14}/>在图谱中查看</button>}
         {plugins.agent&&<button className="kb-ai-label" onClick={()=>showAgent('',true)}><Sparkles size={14}/>
          {file.progress?'续读 '+file.progress.done+' / '+file.progress.total:file.wiki?.card?.digest?'重新精读':'精读全文'+(file.parts&&file.parts>1?' · '+file.parts+' 段':'')}</button>}
        </div>}
        {plugins.agent&&file.wiki&&<WikiNote wiki={file.wiki} showAgent={showAgent} changed={wikiChanged} open={open} cards={()=>switchView('cards',file)}/>}
        <Reading file={file} open={open}/>
        {plugins.graph&&!!file.suggestions?.length&&<section className="kb-auto-links">
         <h3><Network size={16}/>自动关联 <small>按主题、标签和正文匹配</small></h3>
         {file.suggestions.map(link=><div key={link.id}>
          <button onClick={()=>void open(link)} title={link.path}><strong>{titleOf(link.path)} <ArrowUpRight size={13}/></strong>{link.reason}</button>
          <button className="il-icon" aria-label={'忽略与 '+link.path+' 的关联'} title="忽略此关联，直到原文更改" onClick={async()=>{
           try{await request('dismiss',{id:file.id,other:link.id});void open(file,false)}catch(e){fail(message(e))}
          }}><X size={14}/></button>
         </div>)}
        </section>}
       </>:mode==='image'?
        <div className="kb-photo"><DocumentImage source={mediaURL(file.id)} alt={file.path}/></div>:
        mode==='base'&&plugins.bases?<Database file={file} open={open}/>:
        mode==='canvas'&&plugins.canvas?<Board file={file} guard={guard} open={open} saved={n=>save(n,true)}/>:
        <><p className="kb-hint">预览插件已关闭，以下为保留的文件源文。</p><pre className="kb-raw">{file.body}</pre></>}
       <Related file={file} open={open}/>
      </div>
     </div>:listError?<div className="kb-loading"><CloudOff size={16}/><button className="il-link" onClick={reload}>重新加载知识库</button></div>:
     empty?<Welcome create={()=>begin()} upload={()=>present('transfer')}/>:
     <div className="kb-read-prompt"><BookOpen size={29}/><h2>选择一份资料</h2><p>打开文件查看正文、属性和关联笔记。</p></div>}
    </Suspense>
   </section>
  </div>}
  <Suspense fallback={spinner}>
   {popup==='settings'&&<Settings plugins={plugins} guard={()=>file?.kind!=='canvas'||!!draft||guard.current()} update={p=>{configure(p);wikiChanged()}} close={close}/>}
   {popup==='agent'&&plugins.agent&&<WikiAgent modelRevision={modelRevision} open={open} file={draft||view!=='notes'?null:file}
    initialOne={startOne} initialTopic={topic} changed={wikiChanged} close={()=>{close();wikiChanged()}} models={models}
    visit={target=>{close();switchView(target==='cards'?'cards':'atlas')}}/>}
   {popup==='assistant'&&plugins.assistant&&<Assistant open={open} close={close} models={models}/>}
   {popup==='transfer'&&<Transfer file={file} changed={refresh} close={close}/>}
   {popup==='graph'&&file&&plugins.graph&&<Graph file={file} open={open} close={close}/>}
   {popup==='new'&&<Modal title="新建文件" close={close}>
    <div className="kb-new-menu">
     <button onClick={()=>begin()}><FileText size={21}/><span><strong>Markdown 笔记</strong>书写正文、插入图片、引用其他笔记</span></button>
     {plugins.bases&&<button onClick={()=>begin('base')}><Table2 size={21}/><span><strong>Bases 索引</strong>生成可在 Obsidian 中使用的笔记清单</span></button>}
     {plugins.canvas&&<button onClick={()=>begin('canvas')}><LayoutDashboard size={21}/><span><strong>Canvas 画板</strong>用当前文件及其关联或最近资料生成画板</span></button>}
    </div>
   </Modal>}
   {popup==='delete'&&file&&<Modal title="删除文件" close={close} locked={busy}>
    <p className="kb-hint">确定删除「{file.path}」？此操作无法撤销。其他文件和图片会保留，原有引用将重新匹配。</p>
    <div className="kb-actions"><button className="il-btn" onClick={close} disabled={busy}>取消</button><button className="il-btn kb-danger" onClick={()=>void remove()} disabled={busy}>确认删除</button></div>
   </Modal>}
  </Suspense>
 </main>
}
