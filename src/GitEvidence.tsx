import {useState} from 'react'
import {GitCommitHorizontal,Tag,Check} from 'lucide-react'
import {api} from './client'
import {gitChoices,type GitProof,type GitOptions,type DeliveryBody} from './delivery'

export function GitSummary({item}:{item:GitProof}){
 return <span className="dl-git-summary">
  <span>{item.badges.map(label=><b key={label}>{label}</b>)}<code>{item.sha.slice(0,8)}</code></span>
  {item.title!==item.tag&&<strong>{item.title}</strong>}
  {(item.author||item.at)&&<small>{[item.author,item.at&&new Date(item.at).toLocaleDateString('zh-CN')].filter(Boolean).join(' · ')}</small>}
 </span>
}

export function GitEvidence({idea,draft,required}:{idea:number;draft?:DeliveryBody;required:boolean}){
 const [selection,select]=useState(draft?.gitProof)
 const [mode,setMode]=useState<'commits'|'tags'|'link'|null>(draft?.github&&!draft.gitProof?'link':null)
 const [link,edit]=useState(draft?.gitProof?'':draft?.github||'')
 const [source,show]=useState<GitOptions>()
 const [page,setPage]=useState(1),[query,search]=useState('')
 const [busy,wait]=useState(false),[error,warn]=useState('')
 async function load(n:number){
  wait(true);warn('')
  try{
   const data=await api<GitOptions>('/api/ideas/'+idea+'/member-progress?page='+n)
   setPage(n);show(data)
  }catch(e){warn(e instanceof Error?e.message:'无法读取提交记录。')}
  finally{wait(false)}
 }
 function open(next:'commits'|'tags'|'link'){
  setMode(mode===next?null:next);search('')
  if(next!=='link'&&(!source||error)&&!busy)void load(1)
 }
 const needle=query.trim().toLowerCase()
 const options=source?gitChoices(source,page,mode==='tags').filter(c=>
  [c.sha,c.title,c.author,...c.badges].join(' ').toLowerCase().includes(needle)):[]
 return <div className="dl-box dl-stack dl-git">
  <div className="dl-git-bar"><strong>Git 交付{required?' · 必填':''}</strong>
   {selection?<button type="button" className="il-link" onClick={()=>{select(undefined);setMode(null)}}>移除</button>:
    <button type="button" className="il-link" onClick={()=>open('link')}>{mode==='link'?'返回选择':'手动填链接'}</button>}
  </div>
  {selection&&<><input type="hidden" name="gitRef" value={selection.key}/><GitSummary item={selection}/></>}
  {mode==='link'?<label>GitHub 链接<input type="url" name="github" value={link} onChange={e=>edit(e.target.value)} placeholder="https://github.com/…"/></label>:<>
   <div className="dl-git-tabs">
    <button type="button" aria-pressed={mode==='commits'} onClick={()=>open('commits')}><GitCommitHorizontal size={16}/>选择提交</button>
    <button type="button" aria-pressed={mode==='tags'} onClick={()=>open('tags')}><Tag size={15}/>版本标签</button>
   </div>
   {mode&&<>
    <div className="dl-git-bar"><small>{source&&source.name+' · '+source.branch}</small>
     <button className="il-link" type="button" disabled={busy} onClick={()=>void load(1)}>刷新列表</button>
    </div>
    {busy?<small role="status">正在读取仓库记录…</small>:error?<small role="alert">{error}</small>:source&&<>
     <input aria-label="筛选 Git 记录" type="search" value={query} onChange={e=>search(e.target.value)}
      placeholder={mode==='tags'?'搜索版本号或提交编号':'筛选本页标题、作者、版本或提交编号'}/>
     {!!options.length?<div className="dl-git-list" role="group" aria-label="可选 Git 记录">
      {options.map(item=><button key={item.key} type="button" aria-pressed={item.key===selection?.key}
       onClick={()=>{select(item);setMode(null);edit('')}}>
       <GitSummary item={item}/>{item.key===selection?.key&&<Check size={16}/>}
      </button>)}
     </div>:<small>{needle?'没有匹配项。':mode==='tags'?'尚未同步到版本标签，可直接选择提交。':'当前分支没有提交。'}</small>}
     {mode==='commits'&&(page>1||source.more)&&<div className="dl-git-bar">
      <button type="button" className="il-link" disabled={page===1} onClick={()=>void load(page-1)}>上一页</button>
      <small>第 {page} 页</small>
      <button type="button" className="il-link" disabled={!source.more} onClick={()=>void load(page+1)}>下一页</button>
     </div>}
    </>}
   </>}
  </>}
  <small>{required?'正式提交时使用你的 GitHub 读取权限核验。':'可作为证明材料。'}{selection&&'本轮将保留提交编号，项目负责人和共创者可查看。'}</small>
 </div>
}
