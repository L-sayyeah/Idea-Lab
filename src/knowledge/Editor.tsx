'use client'
import {useEffect,useRef,useState,type MutableRefObject} from 'react'
import {Bold,Braces,Check,Eye,Heading2,ImagePlus,Italic,Link2,ListChecks,LoaderCircle,Save} from 'lucide-react'
import {Failure,Icon,kindLabels,message,request} from './common'
import {NoteBody} from './NoteBody'
import {refKey,wikiName,type FileRef,type Note,type Page,type Reference} from './types'

export type Draft={kind:'md'|'base'|'canvas';name:string;body:string}
export type Guard=MutableRefObject<()=>boolean>
function fileName(value:string,kind:Draft['kind']){
 const name=value.trim()
 if(!name)return ''
 return name.toLowerCase().endsWith('.'+kind)?name:name+'.'+kind
}
type Props={guard:Guard;initial:Draft;existing:Note|null;cancel:()=>void;saved:(note:Note,done:boolean)=>void}
export default function Editor({guard,initial,existing,cancel,saved}:Props){
 const [name,rename]=useState(initial.name),[body,type]=useState(initial.body)
 const [error,fail]=useState(''),[status,wait]=useState(''),[preview,show]=useState(false)
 const [pictures,attach]=useState<Reference[]>([])
 const [suggest,setSuggest]=useState<{start:number;end:number;query:string}|null>(null)
 const [matches,setMatches]=useState<FileRef[]>([])
 const input=useRef<HTMLInputElement>(null),area=useRef<HTMLTextAreaElement>(null),focusName=useRef<HTMLInputElement>(null)
 const {kind}=initial,md=kind==='md',path=fileName(name,kind)
 const changed=existing?path!==existing.path||existing.body!==body:!!name.trim()||!!body
 const moved=!!existing&&path!==existing.path
 const mounted=useRef(true),lock=useRef(false)
 const savedRef=useRef(saved)
 savedRef.current=saved
 useEffect(()=>{
  mounted.current=true
  if(existing&&area.current)area.current.focus()
  else focusName.current?.focus()
  return ()=>{mounted.current=false;guard.current=()=>true}
 },[])
 useEffect(()=>{
  guard.current=()=>!lock.current&&(!changed||window.confirm('还有未保存的更改，确定要放弃吗？'))
  if(!changed&&!status)return
  const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
  window.addEventListener('beforeunload',warn)
  return ()=>window.removeEventListener('beforeunload',warn)
 },[changed,status,guard])
 useEffect(()=>{
  setMatches([])
  if(!suggest)return
  let live=true
  const timer=setTimeout(()=>request<Page>('list',{query:suggest.query,kind:'md'}).then(p=>{
   if(live)setMatches(p.items.filter(f=>f.id!==existing?.id).slice(0,6))
  }).catch(()=>{if(live)setMatches([])}),160)
  return ()=>{live=false;clearTimeout(timer)}
 },[suggest,existing?.id])
 async function save(done:boolean,copy=false){
  if(lock.current||!path)return
  if(!changed&&existing&&!copy){savedRef.current(existing,done);return}
  lock.current=true;wait(done?'正在保存':'自动保存中');fail('');setSuggest(null)
  try{
   const result=await request<Note>('save',{id:copy?undefined:existing?.id,version:copy?undefined:existing?.version,path,body})
   if(mounted.current)savedRef.current(result,done)
  }catch(e){if(mounted.current)fail(message(e))}
  finally{lock.current=false;if(mounted.current)wait('')}
 }
 useEffect(()=>{
  // A new filename and raw Canvas/Bases edits always require explicit save.
  if(!existing||!changed||moved||!md||status||error)return
  const timer=setTimeout(()=>void save(false),1200)
  return ()=>clearTimeout(timer)
 },[existing,changed,moved,md,status,error,body,name])
 const edit=(text:string)=>{
  type(text);fail('')
  const cursor=area.current?.selectionStart??0
  const found=md&&/\[\[([^[\]\n|]{0,100})$/.exec(text.slice(0,cursor))
  setSuggest(found?{query:found[1],start:cursor-found[0].length,end:cursor}:null)
 }
 function replace(text:string,start:number,end:number,offset=0,length=0){
  const value=body.slice(0,start)+text+body.slice(end)
  type(value);fail('');setSuggest(null)
  requestAnimationFrame(()=>{
   const el=area.current
   if(!el)return
   el.focus()
   const cursor=start+text.length+offset
   el.setSelectionRange(cursor,cursor+length)
  })
 }
 function surround(before:string,after='',hint=''){
  const el=area.current
  if(!el)return
  const {selectionStart:start,selectionEnd:end}=el
  const middle=body.slice(start,end)||hint
  replace(before+middle+after,start,end,-(middle+after).length,middle.length)
  if(before==='[['&&!middle)setSuggest({query:'',start,end:start+2})
 }
 function insertNote(f:FileRef){
  if(suggest)replace('[['+wikiName(f.path)+']]',suggest.start,body.slice(suggest.end,suggest.end+2)===']]'?suggest.end+2:suggest.end)
 }
 async function upload(file?:File){
  if(!file||!area.current||lock.current)return
  const {selectionStart:start,selectionEnd:end}=area.current
  lock.current=true;wait('正在上传图片');fail('')
  try{
   const data=new FormData();data.append('file',file)
   const f=await request<FileRef>('upload',data)
   if(mounted.current){
    attach(items=>[...items,{...f,ref:refKey(f.path,true)}])
    replace('![['+f.path+']]',start,end)
   }
  }catch(e){if(mounted.current)fail(message(e))}
  finally{lock.current=false;if(mounted.current)wait('')}
 }
 return <div className="kb-edit">
  <div className="kb-row kb-edit-top">
   <span className="kb-caption"><Icon kind={kind}/>{existing?'编辑':'新建'}{kindLabels[kind]}</span>
   <div className="kb-controls">
    <button className="il-link" disabled={!!status} onClick={cancel}>{changed?'取消':'返回'}</button>
    <button className="il-btn il-primary" disabled={!!status||!path} onClick={()=>void save(true)}>
     {status?<LoaderCircle className="il-spin" size={15}/>:<Save size={15}/>}保存</button>
   </div>
  </div>
  <div className="kb-edit-title">
   <input ref={focusName} aria-label="文件名称" placeholder="输入标题，或 文件夹/标题" value={name} maxLength={410}
    disabled={!!status} onChange={e=>{rename(e.target.value);fail('')}} onKeyDown={e=>{if(e.key==='Enter')area.current?.focus()}}/>
   <span>.{kind}</span>
  </div>
  {moved&&<p className="kb-hint">重命名会重新匹配链接。其他文件中使用旧路径的引用需手动修改。</p>}
  <Failure text={error}/>
  {error&&existing&&<button className="kb-wiki" onClick={()=>rename(name+' - 副本')}>更改名称</button>}
  {md&&<div className="kb-format">
   {!preview&&<>
    {([[Heading2,'标题','## ','','标题'],[Bold,'加粗','**','**','加粗文字'],[Italic,'斜体','*','*','斜体文字'],
     [ListChecks,'任务','- [ ] ','','待办事项'],[Braces,'代码','`','`','代码'],[Link2,'双向链接','[[',']]','']] as const)
     .map(([I,label,left,right,hint])=><button key={label} className="il-icon" type="button" aria-label={label} title={label} disabled={status==='正在上传图片'||status==='正在保存'} onMouseDown={e=>e.preventDefault()} onClick={()=>surround(left,right,hint)}><I size={17}/></button>)}
    <input hidden ref={input} type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{void upload(e.target.files?.[0]);e.target.value=''}}/>
    <button type="button" className="il-icon" disabled={!!status} title="插入图片" aria-label="插入图片" onClick={()=>input.current?.click()}><ImagePlus size={17}/></button>
   </>}
   <button className="il-link kb-end" disabled={!!status} onClick={()=>{show(!preview);setSuggest(null)}}><Eye size={15}/>{preview?'继续编辑':'预览'}</button>
  </div>}
  {md&&preview?<div className="kb-preview">
   <NoteBody body={body} outgoing={[...(existing?.outgoing||[]),...pictures]} open={()=>show(false)}/>
   <p className="kb-hint">保存后解析新链接和笔记属性。</p>
  </div>:<>
   {suggest&&!!matches.length&&<div className="kb-suggest" aria-label="关联笔记">
    {matches.map(item=><button key={item.id} onClick={()=>insertNote(item)}>{wikiName(item.path)}</button>)}
   </div>}
   <textarea ref={area} aria-label={md?'Markdown 正文':'文件源文'} className="kb-source" value={body}
    disabled={status==='正在上传图片'||status==='正在保存'} spellCheck={false}
    placeholder={md?'从一个想法开始…\n\n输入 [[ 关联另一篇笔记，或直接粘贴图片。':'输入文件内容'}
    onChange={e=>edit(e.target.value)}
    onClick={()=>setSuggest(null)}
    onKeyDown={e=>{
     if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void save(false)}
     if(e.key==='Escape')setSuggest(null)
     if(e.key==='Enter'&&suggest&&matches.length&&!e.nativeEvent.isComposing){e.preventDefault();insertNote(matches[0])}
    }}
    onPaste={e=>{const f=e.clipboardData.files[0];if(md&&f){e.preventDefault();void upload(f)}}}
    onDragOver={e=>{if(md&&e.dataTransfer.types.includes('Files'))e.preventDefault()}}
    onDrop={e=>{if(md&&e.dataTransfer.files.length){e.preventDefault();void upload(e.dataTransfer.files[0])}}}/>
  </>}
  {!!pictures.length&&<p className="kb-hint">图片已单独存入附件文件夹。取消编辑不会删除图片。</p>}
  <div className="kb-row kb-status">
   <span aria-live="polite">{status||(!changed&&existing?<><Check size={14}/>已保存</>:error?'未保存':!existing?'首次保存后可在其他设备打开':moved||!md?'请手动保存':'等待自动保存')}</span>
   {moved&&existing&&<button className="kb-wiki" disabled={!path||!!status} onClick={()=>void save(true,true)}>另存为新文件</button>}
   <span>{body.length.toLocaleString('zh-CN')} 字符</span>
  </div>
 </div>
}
