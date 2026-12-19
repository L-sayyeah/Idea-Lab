'use client'

import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  ArrowLeft, ArrowUpRight, Check, CloudUpload, Eye, FileText,
  LoaderCircle, Paperclip, Save, Sparkles, Trash2, X
} from 'lucide-react'
import { api } from './client'
import {providers,type Preferences} from './models'
import {coverPath} from './art'
import type { Idea } from './types'
import { Markdown } from './Markdown'

type Props = { idea:Idea; close:() => void; saved:(item:Idea,message:string) => void }

export function useTask() {
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const running = useRef(false)
  async function run(work: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try { await work() }
    catch(e) { setError(e instanceof Error ? e.message : '未能完成操作，请重试。') }
    finally { setBusy(false); running.current = false }
  }
  return {busy,error,setError,run}
}

type SheetProps = {
  title:string; close:()=>void; busy:boolean; error:string; submit?:()=>void
  children:ReactNode; footer:ReactNode; wide?:boolean; compact?:boolean
}

export function Sheet({title,close,busy,error,submit,children,footer,wide,compact}:SheetProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const dirty = useRef(false)
  useEffect(() => {
    const box = ref.current!
    box.showModal()
    document.documentElement.classList.add('il-open')
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current) { event.preventDefault(); event.returnValue = true }
    }
    window.addEventListener('beforeunload',warn)
    return () => {
      box.close()
      window.removeEventListener('beforeunload',warn)
      document.documentElement.classList.remove('il-open')
    }
  },[])
  useEffect(() => {
    const panel = ref.current?.querySelector('.il-fields')
    if (panel) panel.scrollTop = 0
  },[title])
  function cancel() {
    if (!busy && (!dirty.current || window.confirm('关闭后将丢失未保存的改动。确认关闭？'))) close()
  }
  return <dialog className={'il-sheet'+(wide ? ' il-wide' : compact ? ' il-compact' : '')} ref={ref} aria-labelledby="il-dialog-title"
    onCancel={e => { e.preventDefault(); cancel() }}>
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (!busy) submit?.() }}
      onChange={() => { dirty.current = true }}>
      <div className="il-sheet-head">
        <h2 id="il-dialog-title">{title}</h2>
        <button type="button" className="il-icon" aria-label="关闭" disabled={busy} onClick={cancel}><X size={20}/></button>
      </div>
      <div className="il-fields"><fieldset className="il-controls" disabled={busy}>{children}</fieldset></div>
      {error && <p className="il-formerror" role="alert">{error}</p>}
      <fieldset className="il-foot" disabled={busy}>
        {busy && <LoaderCircle className="il-spin" aria-label="请稍候" size={18}/>}
        {footer}
      </fieldset>
    </form>
  </dialog>
}

export function DeleteIdeaDialog({idea,repository,close,manage,removed}:{
 idea:Idea;repository?:string;close:()=>void;manage:()=>void;removed:(idea:Idea,pending:boolean)=>void
}){
 const task=useTask()
 const live=idea.showcase?.live
 const files=idea.experiments.reduce((n,e)=>n+e.attachments.length,0)
 function confirmDelete(){
  if(live)return
  void task.run(async()=>{
   const result=await api<{cleanupPending:boolean}>('/api/ideas/'+idea.id+'/delete',{
    confirmId:idea.id,expected:idea.updatedAt
   })
   removed(idea,result.cleanupPending)
  })
 }
 return <Sheet title={live?'请先撤下作品':'永久删除创意？'} close={close} busy={task.busy}
  error={task.error} compact
  footer={<>
   <button type="button" className="il-btn" onClick={close}>取消</button>
   {live ? <button type="button" className="il-btn il-primary" onClick={manage}>管理作品</button> :
    <button type="button" className="il-btn il-warning" onClick={confirmDelete}>
     <Trash2 size={16}/>{task.busy?'正在删除…':'永久删除'}
    </button>}
  </>}>
  <section className="il-delete-info">
   <img alt="" width="58" height="58" src={coverPath(idea.art,idea.id)}/>
   <div><strong>{idea.title}</strong>
    <p>{idea.experiments.length} 条实践 · {files} 个附件{idea.showcase && (live?' · 作品已发布':' · 1 份作品草稿')}</p>
   </div>
  </section>
  {live ? <p className="il-copy">这条创意已发布到作品集。请先在「管理作品」中撤下作品，再回来删除创意。</p> :
   <div className="il-delete-copy">
    <p>创意正文、实践记录、附件、版本历史{idea.showcase?'和作品草稿':''}将从工作区永久删除。<strong>此操作无法撤销。</strong></p>
    <p className="il-hint">关联的开发日志会保留在工作区，并解除与此创意的关联。</p>
    {repository&&<p className="il-hint">将停止同步并清除本地版本标记。GitHub 上的 {repository} 仓库和提交不受影响。</p>}
   </div>}
 </Sheet>
}

export function NotebookEditor({idea,close,saved}:Props){
 const task=useTask()
 const input=useRef<HTMLTextAreaElement>(null)
 const images=idea.experiments.flatMap(e=>e.attachments).filter(file=>['image/png','image/jpeg','image/webp'].includes(file.mimeType))
 const [text,setText]=useState(idea.notebook)
 const [preview,show]=useState(false)
 function insert(id:number){
  const file=images.find(f=>f.id===id),box=input.current
  if(!file||!box)return
  const {selectionStart:start,selectionEnd:end}=box
  const alt=file.filename.replace(/[\r\n]/g,' ').replace(/[\\[\]]/g,'\\$&')
  const image=(start&&text[start-1]!=='\n'?'\n\n':'')+'!['+alt+'](/api/assets/'+id+')\n\n'
  const updated=text.slice(0,start)+image+text.slice(end)
  if(updated.length>50000){task.setError('正文长度超过上限，请精简后再插入。');return}
  setText(updated)
  requestAnimationFrame(()=>{box.focus();box.setSelectionRange(start+image.length,start+image.length)})
 }
 function submit(){
  if(text===idea.notebook)return close()
  if(!text.trim()&&idea.notebook&&!confirm('清空这份创意页？旧版仍可在历史中恢复。'))return
  void task.run(async()=>{
   const item=await api<Idea>('/api/ideas/'+idea.id,{notebook:text,expectedNotebook:idea.notebook})
   saved(item,'创意页已保存')
  })
 }
 return <Sheet title="编辑创意页" close={close} busy={task.busy} error={task.error} submit={submit} wide
  footer={<><button type="button" className="il-link" onClick={()=>show(!preview)}><Eye size={16}/>{preview?'继续编辑':'预览'}</button>
   <button className="il-btn il-primary" disabled={text===idea.notebook}><Save size={16}/>保存创意页</button></>}>
  <p className="doc-hint">仅你的账号可查看和编辑。保存会记录版本，GitHub 同步不会改动这里。</p>
  {preview?<Markdown text={text||'还没有正文。'}/>:<>
   <textarea ref={input} className="doc-editor" aria-label="创意页正文" autoFocus rows={15} maxLength={50000} value={text}
    placeholder={'用自己的方式记录这个项目。支持 Markdown。\n\n## 为什么做\n\n## 设计思路\n\n## 下一步\n- [ ] 第一次验证'}
    onChange={e=>setText(e.target.value)}/>
   <div className="doc-tools">
    {!text&&<button type="button" className="il-link" onClick={()=>setText('## 为什么做\n\n'+idea.description+'\n\n## 设计思路\n\n\n## 下一步\n\n- [ ] '+(idea.experiments[0]?.next||''))}>从创意简介开始</button>}
    {!!images.length&&<select aria-label="插入实践图片" className="md-insert" value="" onChange={e=>insert(Number(e.target.value))}>
      <option value="" disabled>插入实践图片</option>
      {images.map(file=><option key={file.id} value={file.id}>{file.filename}</option>)}
    </select>}
    <small>{text.length.toLocaleString()} / 50,000</small>
   </div>
  </>}
 </Sheet>
}

function splitTags(text:string) {
  const tags = [...new Set(text.split(/[,，、;；\s#]+/).filter(Boolean))]
  if (tags.length > 12 || tags.some(t => t.length > 24)) throw new Error('最多 12 个标签，每个不超过 24 字。')
  return tags
}

function Tags({value,set}: {value:string;set:(text:string)=>void}) {
  return <label>标签
    <input placeholder="以逗号或空格分隔，最多 12 个" value={value} onChange={e => set(e.target.value)}/>
  </label>
}

function url(raw:string) {
  const value = raw.trim()
  if (!value) return ''
  let parsed: URL
  try { parsed = new URL(value) }
  catch { throw new Error('请填写完整的网址。') }
  if (!/^https?:\/\/[^\s]+$/i.test(value) || parsed.username || parsed.password) throw new Error('请填写不含账号或密码的 http 或 https 链接。')
  return value
}

export function IdeaEditor({idea,close,saved}:Props) {
  const task = useTask()
  const [title,setTitle] = useState(idea.title)
  const [description,setDescription] = useState(idea.description)
  const [stage,setStage] = useState(idea.stage)
  const [tags,setTags] = useState(idea.tags.join('，'))
  const [art,setArt] = useState(idea.art)
  function submit() {
    void task.run(async () => {
      if (!title.trim() || !description.trim()) throw new Error('请填写标题和创意描述。')
      const item = await api<Idea>('/api/ideas/'+idea.id,{title,description,stage,tags:splitTags(tags),art})
      saved(item,'已保存创意')
    })
  }
  return <Sheet {...task} title="编辑创意" close={close} submit={submit}
    footer={<button type="submit" className="il-btn il-primary"><Save size={16}/>保存更改</button>}>
    <label>创意标题<input required value={title} maxLength={100} onChange={e => setTitle(e.target.value)}/></label>
    <label>创意描述<textarea rows={4} required maxLength={10000} value={description} onChange={e => setDescription(e.target.value)}/></label>
    <div className="il-pair">
      <Tags value={tags} set={setTags}/>
      <label>当前阶段
        <select value={stage} onChange={e => setStage(e.target.value as Idea['stage'])}>
          <option value="pending">待验证</option>
          <option value="active">实践中</option>
          <option value="verified">已验证</option>
        </select>
      </label>
    </div>
    <div><span className="il-label">创意封面</span>
      <div className="il-picker">
        {[0,1,2,3,4,5].map(value => <label key={value}>
          <input type="radio" name="art" aria-label={'封面 '+(value+1)} checked={art === value} onChange={() => setArt(value)}/>
          <img src={coverPath(value,idea.id)} alt=""/>
          {art === value && <Check size={14}/>}
        </label>)}
      </div>
    </div>
    {idea.showcase?.live && <p className="il-hint">修改创意不会改变已发布的作品。</p>}
  </Sheet>
}

export function PracticeEditor({idea,close,saved,initial}:Props&{initial?:{method:string;result:string}}) {
  const task = useTask()
  const [shared,setShared]=useState(idea.access==='editor')
  const [method,setMethod] = useState(initial?.method||'')
  const [result,setResult] = useState(initial?.result||'')
  const [next,setNext] = useState('')
  const [link,setLink] = useState('')
  const [files,setFiles] = useState<File[]>([])
  function pick(list:FileList | null) {
    const selected = [...files, ...Array.from(list || [])]
    if (selected.length > 6 || selected.some(file => file.size > 50*1024*1024 || !file.size)) {
      task.setError('每次实践最多 6 个非空附件，单个文件不超过 50 MB。')
      return
    }
    task.setError('')
    setFiles(selected)
  }
  function submit() {
    void task.run(async () => {
      if (!method.trim() || !result.trim()) throw new Error('请填写做法和结果。')
      const data = new FormData()
      data.set('team',String(shared))
      data.set('method',method.trim())
      data.set('result',result.trim())
      data.set('next',next.trim())
      data.set('link',url(link))
      files.forEach(file => data.append('files',file))
      const item = await api<Idea>('/api/ideas/'+idea.id+'/experiments',data)
      saved(item,'已记录实践')
    })
  }
  return <Sheet title="记录实践" {...task} close={close} submit={submit}
    footer={<button className="il-btn il-primary" type="submit"><Check size={17}/>保存实践</button>}>
    <p className="il-hint">{idea.title}</p>
    <label>实践与附件可见范围<select value={shared?'team':'self'} disabled={idea.access==='editor'} onChange={e=>setShared(e.target.value==='team')}>
     <option value="self">仅自己</option><option value="team">项目成员可见</option></select></label>
    <label>做了什么<textarea rows={2} required maxLength={10000} value={method} onChange={e => setMethod(e.target.value)}/></label>
    <label>结果如何<textarea rows={3} required maxLength={10000} placeholder="失败的原因也值得留下。" value={result} onChange={e => setResult(e.target.value)}/></label>
    <label>下一步（选填）<textarea rows={2} maxLength={10000} value={next} onChange={e => setNext(e.target.value)}/></label>
    <label>相关链接（选填）<input type="url" maxLength={2048} value={link} onChange={e => setLink(e.target.value)} placeholder="https://"/></label>
    <div className="il-pickfiles">
      <label>
        <Paperclip size={16}/>添加附件
        <input type="file" multiple disabled={files.length >= 6} onChange={e => { pick(e.target.files); e.target.value = '' }}/>
      </label>
      <span>最多 6 个，每个不超过 50 MB</span>
    </div>
    {files.map((file,i) => <div className="il-upload" key={i}>
      <FileText size={16}/><span>{file.name}</span>
      <button className="il-icon" aria-label={'移除 '+file.name} type="button"
        onClick={() => { setFiles(files.filter((_,j) => i !== j)); task.setError('') }}><X size={16}/></button>
    </div>)}
  </Sheet>
}

export function PublishEditor({idea,owner,publicUrl,close,saved}: Props & {owner:boolean;publicUrl:string}) {
  const task = useTask()
  const draft = idea.showcase
  const canPublish = owner && !idea.archived && idea.stage === 'verified'
  const [title,setTitle] = useState(draft?.title ?? idea.title)
  const [intro,setIntro] = useState(draft?.intro ?? '')
  const [body,setBody] = useState(draft?.body ?? '')
  const [cover,setCover] = useState<number | null>(draft?.cover ?? null)
  const [demo,setDemo] = useState(draft?.demo ?? '')
  const [source,setSource] = useState(draft?.source ?? '')
  const [mode,setMode] = useState<'edit'|'preview'|'withdraw'>('edit')
  const images = idea.experiments.flatMap(e => e.attachments).filter(
    file => ['image/png','image/jpeg','image/webp'].includes(file.mimeType)
  )
  const covers = [{id:null,src:coverPath(idea.art,idea.id),name:'创意封面'},
    ...images.map(file => ({id:file.id,src:'/api/assets/'+file.id,name:file.filename}))]
  function change(to: typeof mode) { task.setError(''); setMode(to) }
  function action(act:'save'|'publish'|'withdraw'|'preview') {
    void task.run(async () => {
      if (act !== 'withdraw' && !title.trim()) throw new Error('请填写公开标题。')
      if ((act === 'publish' || act === 'preview') && !intro.trim()) throw new Error('请填写一句话介绍。')
      const payload = act === 'withdraw' ? {action:act} :
        {action:act,title:title.trim(),intro:intro.trim(),body:body.trim(),cover,demo:url(demo),source:url(source)}
      if (act === 'preview') { change('preview'); return }
      const item = await api<Idea>('/api/ideas/'+idea.id+'/showcase',payload)
      saved(item,{save:'已保存作品草稿',publish:'已发布到作品集',withdraw:'作品已撤下'}[act])
    })
  }
  const back = <button type="button" className="il-link" onClick={() => change('edit')}><ArrowLeft size={15}/>继续编辑</button>
  return <Sheet {...task} wide close={close} title={{edit:'整理为作品',preview:'发布预览',withdraw:'撤下作品'}[mode]}
    submit={() => { if (mode === 'edit') action('preview') }}
    footer={mode === 'edit' ? <>
      {owner && draft?.live && <button className="il-link il-danger" type="button" onClick={() => change('withdraw')}>撤下作品</button>}
      <button className="il-btn" type="button" onClick={() => action('save')}>保存草稿</button>
      <button className="il-btn il-primary" type="submit"><Eye size={16}/>预览作品</button>
    </> : mode === 'preview' ? <>
      {back}
      {canPublish ?
        <button className="il-btn il-primary" type="button" onClick={() => action('publish')}><CloudUpload size={16}/>{task.busy ? '正在发布…' : '确认发布'}</button> :
        <button className="il-btn il-primary" type="button" onClick={() => action('save')}>保存草稿</button>}
    </> : <>
      {back}<button className="il-btn il-warning" type="button" onClick={() => action('withdraw')}>确认撤下</button>
    </>}>
    {mode === 'edit' ? <>
      <p className="il-hint">
        {draft?.live ? <>{publicUrl?<a href={publicUrl+'/works/'+draft.slug+'/'} target="_blank" rel="noopener noreferrer">查看已发布版本 ↗</a>:'作品集仅在主机上预览。'}　保存草稿不会影响已发布的内容。</> :
          '只发布这里选定的封面和填入的内容。实践记录与其他附件保留在工作区。'}
      </p>
      <label>公开标题<input required value={title} maxLength={100} onChange={e => setTitle(e.target.value)}/></label>
      <label>一句话介绍<textarea rows={2} required value={intro} maxLength={250} onChange={e => setIntro(e.target.value)}/></label>
      <label>作品说明（选填）<textarea rows={4} value={body} maxLength={10000} placeholder="解决了什么问题？用什么方法？结果如何？" onChange={e => setBody(e.target.value)}/></label>
      <div>
        <span className="il-label">公开封面</span>
        <div className="il-picker il-coverpicker">
          {covers.map(file => <label key={file.src} title={file.name}>
            <input type="radio" aria-label={file.name} name="public-cover" checked={cover === file.id} onChange={() => setCover(file.id)}/>
            <img src={file.src} alt="" loading="lazy"/>
            {file.id === cover && <Check size={14}/>}
          </label>)}
        </div>
        {!images.length && <p className="il-hint">在实践记录中添加 JPG、PNG 或 WebP 图片后，可在这里选择。</p>}
      </div>
      <div className="il-pair il-links">
        <label>体验网址（选填）<input type="url" maxLength={2048} placeholder="https://" value={demo} onChange={e => setDemo(e.target.value)}/></label>
        <label>源码地址（选填）<input type="url" maxLength={2048} placeholder="https://" value={source} onChange={e => setSource(e.target.value)}/></label>
      </div>
    </> : mode === 'preview' ? <>
      <p className="il-hint">{canPublish ? '请确认封面、文字和外链都可以对外公开。' : owner ? '请先恢复归档或将创意标记为已验证。' : '草稿仅保存在你的个人空间，不会对外发布。'}</p>
      <article className="il-preview">
        <img alt="公开封面" src={covers.find(item => item.id === cover)?.src}/>
        <h2>{title}</h2><p>{intro}</p>
        {body && <p className="il-copy">{body}</p>}
        {demo && <a href={demo.trim()} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={16}/>体验作品 · {demo}</a>}
        {source && <a href={source.trim()} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={16}/>查看源码 · {source}</a>}
      </article>
    </> : <p className="il-copy">撤下后，作品将从作品集移除，原链接不再可用。内部记录和已保存的草稿会保留，本次未保存的修改会丢失。</p>}
  </Sheet>
}

type Advice = {title:string;tags:string[];summary:string;suggestion:string}
export function Assistant({idea,close,saved,configure,revision}:Props&{configure:()=>void;revision:number}) {
  const [prefs,load]=useState<Preferences|null>(null)
  const profile=prefs?.items.find(v=>v.provider===prefs.active)
  useEffect(()=>{
    let live=true
    setConsent(false);load(null)
    api<Preferences>('/api/models').then(p=>{if(live)load(p)}).catch(e=>{if(live)task.setError(e.message)})
    return ()=>{live=false}
  },[revision])
  const task = useTask()
  const [text,setText] = useState(idea.description.slice(0,4000))
  const [consent,setConsent] = useState(false)
  const [advice,setAdvice] = useState<Advice | null>(null)
  const [tags,setTags] = useState('')
  const [notes,setNotes] = useState('')
  function submit() {
    void task.run(async () => {
      if (!advice) {
        if (!profile||!prefs||!consent || !text.trim()) throw new Error('请核对文本并同意本次发送。')
        setConsent(false)
        const next = await api<Advice>('/api/ai',{text:text.trim(),consent:true,revision:prefs.revision})
        setAdvice(next)
        setTags([...new Set([...idea.tags,...next.tags])].join('，'))
        setNotes([next.summary && '摘要\n'+next.summary,next.suggestion && '最小实践\n'+next.suggestion].filter(Boolean).join('\n\n'))
      } else {
        if (!advice.title.trim()) throw new Error('标题不能为空。')
        const description = [idea.description,notes.trim()].filter(Boolean).join('\n\n')
        if (description.length > 10000) throw new Error('创意描述已达长度上限，请精简或清空补充说明。')
        const item = await api<Idea>('/api/ideas/'+idea.id,{title:advice.title,description,tags:splitTags(tags)})
        saved(item,'已采纳整理建议')
      }
    })
  }
  return <Sheet title="帮我整理" {...task} close={close} submit={submit}
    footer={advice ?
      <button className="il-btn il-primary" type="submit"><Check size={16}/>采纳并保存</button> :
      <button className="il-btn il-primary" type="submit" disabled={!profile||!consent || !text.trim()}><Sparkles size={16}/>生成建议</button>}>
    {!advice ? <>
      <div className="ai-destination"><div><strong>{profile?providers[profile.provider].title+' · '+profile.model:prefs?'尚未启用 AI 模型':'正在读取模型…'}</strong>
      <p className="il-hint">{profile?profile.base:'选择服务并配置接口后再生成建议。'}</p></div>
      <button type="button" className="il-link" onClick={configure}>{profile?'切换模型':'配置模型'}</button></div>
      <p className="il-hint">仅发送下方文字，不包含附件、README 和其他记录。请先移除敏感信息。</p>
      <label>待发送文字（最多 4000 字）
        <textarea rows={7} maxLength={4000} required value={text} onChange={e => { setText(e.target.value); setConsent(false) }}/>
      </label>
      <label className="il-consent"><input disabled={!profile} type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/>仅本次同意将以上文字发送至所选模型</label>
    </> : <>
      <label>创意标题<input required maxLength={100} value={advice.title} onChange={e => setAdvice({...advice,title:e.target.value})}/></label>
      <Tags value={tags} set={setTags}/>
      <label>追加到原文后的内容<textarea rows={7} value={notes} maxLength={10000} onChange={e => setNotes(e.target.value)}/></label>
      <p className="il-hint">以上建议均可编辑。采纳后将更新标题与标签，保留原始描述。</p>
    </>}
  </Sheet>
}
