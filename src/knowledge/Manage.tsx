'use client'
import {useRef,useState} from 'react'
import {Bot,Box,Check,Download,FileArchive,FolderOpen,GitFork,LayoutDashboard,LoaderCircle,Sparkles,Table2,Upload} from 'lucide-react'
import {downloadVault} from '../client'
import {Failure,Modal,message,request} from './common'
import type {ImportSummary,Note,Plugins} from './types'

const choices=[
 ['agent','知识 Agent','使用 Skill 生成摘要、主题和关联。自动整理需单独授权，关闭插件会停止自动整理。',Sparkles],
 ['graph','关系图','从当前笔记探索链接、反向链接和图片。',GitFork],
 ['bases','Bases 索引','在网页查看表格，按文件夹、标签和属性筛选笔记。',Table2],
 ['canvas','Canvas 画板','在画板上查看、移动和打开关联的资料。',LayoutDashboard],
 ['assistant','AI 检索','先搜索自己的笔记，确认后才把所选摘录发给模型。',Bot]
] as const
export function Settings({plugins,update,close,guard}:{plugins:Plugins;update:(p:Plugins)=>void;close:()=>void;guard:()=>boolean}){
 const [error,fail]=useState(''),[working,wait]=useState('')
 async function toggle(plugin:keyof Plugins){
  if(plugin==='canvas'&&plugins.canvas&&!guard())return
  fail('');wait(plugin)
  try{update(await request<Plugins>('settings',{plugin,enabled:!plugins[plugin]}))}
  catch(e){fail(message(e))}finally{wait('')}
 }
 return <Modal close={close} title="知识库插件" locked={!!working}>
  <p className="kb-hint">仅对当前账号生效。关闭插件会保留文件，你仍可查看源文和导出。</p>
  <Failure text={error}/>
  {choices.map(([key,name,detail,I])=><div className="kb-switch-line" key={key}>
   <I size={19}/><div><strong>{name}</strong><p>{detail}</p></div>
   <button role="switch" className="kb-switch" type="button" aria-checked={plugins[key]} aria-label={name} disabled={!!working}
    onClick={()=>void toggle(key)}><span/>{plugins[key]?'开':'关'}</button>
  </div>)}
  <div className="kb-actions"><button className="il-btn il-primary" disabled={!!working} onClick={close}>完成</button></div>
 </Modal>
}
export function Transfer({file,close,changed}:{file:Note|null;close:()=>void;changed:()=>void}){
 const [files,pick]=useState<File[]>([]),[pending,wait]=useState(''),[error,fail]=useState('')
 const [report,show]=useState<ImportSummary|null>(null),[done,finish]=useState(false),[strip,setStrip]=useState(true)
 const input=useRef<HTMLInputElement>(null),folder=useRef<HTMLInputElement>(null)
 const imported=useRef(false)
 const dismiss=()=>{close();if(imported.current)changed()}
 function select(list:FileList|null){
  if(!list?.length)return
  pick(Array.from(list));fail('');show(null);finish(false)
 }
 async function upload(commit:boolean){
  fail('');wait(commit?'正在导入':'检查文件')
  try{
   if(files.length>600||files.reduce((n,f)=>n+f.size,0)>32*1024*1024)throw new Error('每批最多 600 个文件、32 MB。请分批选择或上传 ZIP。')
   if(files.length>1&&files.some(f=>/\.zip$/i.test(f.name)))throw new Error('请单独选择一个 ZIP，或选择普通文件。')
   const form=new FormData()
   for(const f of files){form.append('file',f);form.append('path',f.webkitRelativePath||f.name)}
   form.append('commit',String(commit));form.append('strip',String(strip))
   const result=await request<ImportSummary>('import',form)
   show(result);finish(commit)
   if(commit&&result.written)imported.current=true
  }catch(e){fail(message(e))}finally{wait('')}
 }
 async function download(id?:string){
  fail('');wait('正在打包')
  try{await downloadVault(id)}catch(e){fail(message(e))}finally{wait('')}
 }
 return <Modal title="导入与导出" close={dismiss} locked={!!pending}>
  <div className="kb-block">
   <h3><FileArchive size={17}/>导出到 Obsidian</h3>
   <p>ZIP 保留文件夹、笔记、图片、双链、.base 与 .canvas 文件。解压后，在 Obsidian 中把「Idea Lab」文件夹作为库打开。</p>
   <div className="kb-controls">
    <button className="il-btn" disabled={!!pending} onClick={()=>void download()}><Download size={15}/>导出全部</button>
    {file&&<button className="il-btn" disabled={!!pending} onClick={()=>void download(file.id)}>仅当前文件及引用图片</button>}
   </div>
  </div>
  <div className="kb-block">
   <h3><Upload size={17}/>导入个人资料</h3>
   <p>支持 ZIP、Markdown、Bases、Canvas 和 PNG、JPEG、WebP。请选择自己的知识库。每批 32 MB 以内。跳过隐藏设置和不支持的文件，不覆盖同名内容。</p>
   <input hidden type="file" multiple ref={input} accept=".zip,.md,.base,.canvas,.png,.jpg,.jpeg,.webp" onChange={e=>{select(e.target.files);e.target.value=''}}/>
   <input hidden type="file" multiple ref={el=>{folder.current=el;el?.setAttribute('webkitdirectory','')}} onChange={e=>{select(e.target.files);e.target.value=''}}/>
   <div className="kb-controls">
    <button className="il-btn" disabled={!!pending} onClick={()=>input.current?.click()}><Box size={15}/>选择文件或 ZIP</button>
    <button className="il-btn" disabled={!!pending} onClick={()=>folder.current?.click()}><FolderOpen size={15}/>选择文件夹</button>
   </div>
   {!!files.length&&!done&&<>
    <p>{files.length===1?files[0].name:'已选择 '+files.length+' 个文件'}</p>
    <label className="kb-check"><input type="checkbox" checked={strip} disabled={!!pending} onChange={e=>{setStrip(e.target.checked);show(null)}}/>去掉共同的最外层文件夹</label>
   </>}
   {report&&<div className="kb-report" role="status">
    <strong>{done?'已导入 '+report.written+' 个文件':'将新增 '+report.files.length+' 个文件'}</strong>
    {([['新增',report.files],['重名，保留已有文件',report.conflicts],['跳过',report.skipped]] as const).map(([label,list])=>list.length?
     <details key={label}><summary>{label} · {list.length}</summary><ul>{list.map((p,i)=><li key={i}>{p}</li>)}</ul></details>:null)}
   </div>}
  </div>
  <Failure text={error}/>
  <div className="kb-actions"><button className="il-btn" onClick={dismiss} disabled={!!pending}>{done?'完成':'返回'}</button>
   {!done&&!!files.length&&<button className="il-btn il-primary" disabled={!!pending||!!report&&!report.files.length} onClick={()=>void upload(!!report)}>
    {pending?<LoaderCircle className="il-spin" size={15}/>:<Check size={15}/>}{pending||(report?'确认导入':'预览导入')}
   </button>}
  </div>
 </Modal>
}
