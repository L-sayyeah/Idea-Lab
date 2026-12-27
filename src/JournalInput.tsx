'use client'

import {useDeferredValue,useEffect,useId,useMemo,useRef,useState} from 'react'
import {ImagePlus,X} from 'lucide-react'
import {imageBatchLimit,imageCountLimit,imageSizeLimit,journalImagePath,journalImageTokens,journalImageRefs} from './journalImages'
import './journalInput.css'

const formats=['image/jpeg','image/png','image/webp']
const mb=1024*1024
const limit=12000
type Picture={token:string;file:File;url:string}

// getRandomValues also works on a workspace accessed over local HTTP.
function token(){
 return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
}
function alt(file:File){
 const name=file.name.replace(/\.[^.]*$/,'').replace(/[\x00-\x1f\\[\]<>*_&|~]/g,' ').trim()
 return !name||/^image$/i.test(name)?'截图':Array.from(name).slice(0,60).join('')
}

export function useJournalImages(body:string){
 const [pending,stage]=useState<Picture[]>([])
 const urls=useRef(new Set<string>())
 useEffect(()=>{
  const active=urls.current
  return ()=>{for(const url of active)URL.revokeObjectURL(url)}
 },[])
 const deferred=useDeferredValue(body)
 const tokens=useMemo(()=>{
  // Allow partially typed Markdown. Saving always revalidates the exact text.
  try{return journalImageTokens(deferred)}catch{return []}
 },[deferred])
 const previews=useMemo(()=>Object.fromEntries(pending.map(p=>[journalImagePath(p.token),p.url])),[pending])
 function payload(data:object){
  if(!pending.length)return data
  const current=journalImageTokens(body)
  const used=pending.filter(p=>current.includes(p.token))
  if(!used.length)return data
  const form=new FormData()
  form.set('data',JSON.stringify(data))
  for(const {file,token} of used)form.append('images',file,token)
  return form
 }
 function insert(files:File[],start:number,end:number){
  const full='每条日志最多上传 '+imageCountLimit+' 张图片，请先移除部分图片。'
  if(files.length>imageCountLimit)throw new Error(full)
  if(files.some(f=>!formats.includes(f.type)||!f.size||f.size>imageSizeLimit))
   throw new Error('请选择 JPG、PNG 或 WebP 图片，每张不超过 '+imageSizeLimit/mb+' MB。')
  const additions=files.map(file=>({file,token:token()}))
  const before=body.slice(0,start),after=body.slice(end)
  const gap=before&&!before.endsWith('\n\n')?(before.endsWith('\n')?'\n':'\n\n'):''
  const markdown=additions.map(p=>'!['+alt(p.file)+']('+journalImagePath(p.token)+')').join('\n\n')
  const inserted=gap+markdown+(after.startsWith('\n\n')?'':after.startsWith('\n')?'\n':'\n\n')
  const text=before+inserted+after
  if(text.length>limit)throw new Error('插图后正文会超过 12,000 个字符，请先精简内容。')
  const next=journalImageTokens(text)
  if(additions.some(p=>!next.includes(p.token)))throw new Error('此处无法显示图片，请在代码块外另起一行插入。')
  if(next.length>imageCountLimit)throw new Error(full)
  const keep=pending.filter(p=>next.includes(p.token))
  if([...keep,...additions].reduce((sum,p)=>sum+p.file.size,0)>imageBatchLimit)
   throw new Error('一次保存最多上传 '+imageBatchLimit/mb+' MB 图片，请分次添加。')
  // Retain cut images until the next upload so moving Markdown keeps its file.
  for(const p of pending)if(!keep.includes(p)){
   URL.revokeObjectURL(p.url)
   urls.current.delete(p.url)
  }
  stage([...keep,...additions.map(p=>{
   const url=URL.createObjectURL(p.file)
   urls.current.add(url)
   return {...p,url}
  })])
  return {text,caret:start+inserted.length}
 }
 return {tokens,previews,insert,payload}
}

export function JournalInput({body,write,images,warn,placeholder,rows=8}:{
 body:string;write:(text:string)=>void;images:ReturnType<typeof useJournalImages>;warn:(message:string)=>void;placeholder?:string;rows?:number
}){
 const input=useRef<HTMLTextAreaElement>(null)
 const picker=useRef<HTMLInputElement>(null)
 const [dragging,highlight]=useState(false)
 const id=useId()
 function update(text:string,caret:number){
  warn('')
  write(text)
  requestAnimationFrame(()=>{
   const area=input.current
   if(!area)return
   area.focus()
   area.setSelectionRange(caret,caret)
  })
 }
 function add(list:FileList|null){
  const area=input.current
  if(!area||!list?.length||area.matches(':disabled'))return
  try{
   const {text,caret}=images.insert(Array.from(list),area.selectionStart,area.selectionEnd)
   update(text,caret)
  }catch(e){warn(e instanceof Error?e.message:'无法插入图片，请重新选择。')}
 }
 function remove(token:string){
  const refs=journalImageRefs(body).filter(r=>r.token===token)
  if(!refs.length){warn('请在正文中删除这张图片的 Markdown 引用。');return}
  let text=body
  for(const {start,end} of refs.reverse()){
   const after=text.slice(end)
   const ownLine=!start||text[start-1]==='\n'
   text=text.slice(0,start)+(ownLine?after.replace(/^\n{1,2}/,''):after)
  }
  update(text,refs.at(-1)!.start)
 }
 const count=images.tokens.length
 return <div className="journal-input">
  <div className="journal-input-head">
   <label htmlFor={id}>日志内容</label>
   <small>Markdown · {body.length.toLocaleString()} / 12,000</small>
  </div>
  <div className={'journal-compose'+(dragging?' is-dragging':'')}
   onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();highlight(true)}}}
   onDragLeave={e=>{if(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget))highlight(false)}}
   onDrop={e=>{highlight(false);if(e.dataTransfer.files.length){e.preventDefault();add(e.dataTransfer.files)}}}>
   <textarea id={id} ref={input} autoFocus required rows={rows} maxLength={limit} value={body} placeholder={placeholder}
    onChange={e=>write(e.target.value)}
    onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();add(e.clipboardData.files)}}}
    onKeyDown={e=>{
     if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form?.requestSubmit()}
    }}/>
   {count>0&&<ul className="journal-thumbs" aria-label="日志插图">
    {images.tokens.map((token,i)=>{
     const path=journalImagePath(token)
     return <li key={token}>
      <img src={images.previews[path]||path} alt={'插图 '+(i+1)}/>
      <button type="button" aria-label={'移除插图 '+(i+1)} title="移除这张图片的所有引用" onClick={()=>remove(token)}><X size={14}/></button>
     </li>
    })}
   </ul>}
   <div className="journal-image-tools">
    <input ref={picker} type="file" hidden multiple accept={formats.join(',')} aria-label="选择日志图片"
     onChange={e=>{add(e.target.files);e.target.value=''}}/>
    <button type="button" className="il-link" onClick={()=>picker.current?.click()}><ImagePlus size={17}/>插入图片</button>
    <small>{dragging?'松开以插入图片':'可粘贴截图或拖入图片'}</small>
    <small aria-live="polite">{count} / {imageCountLimit}</small>
   </div>
  </div>
  <small>JPG、PNG、WebP · 单张 ≤ {imageSizeLimit/mb} MB · 每次保存 ≤ {imageBatchLimit/mb} MB</small>
 </div>
}
