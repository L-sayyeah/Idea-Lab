'use client'

import {useEffect,useState} from 'react'
import {Check,ImageUp,Shuffle} from 'lucide-react'
import {coverName,coverPath,presetArt,presets} from './art'
import type {Idea} from './types'
import './covers.css'

export type CoverChoice = number | File

export function randomCover(except?:number) {
  const choices = presets.filter(p=>p.art!==except)
  return choices[Math.floor(Math.random()*choices.length)].art
}

export function withCover(data:object,cover:CoverChoice) {
  if (typeof cover==='number') return {...data,art:cover}
  const form = new FormData()
  form.set('data',JSON.stringify(data))
  form.set('cover',cover)
  return form
}

export function CoverPicker({value,change,idea,disabled}:{
  value:CoverChoice; change:(cover:CoverChoice)=>void; idea?:Idea; disabled?:boolean
}) {
  const [preview,setPreview] = useState('')
  const [error,warn] = useState('')
  const id = idea?.id??0
  const selected = typeof value==='number'?presetArt(value,id):null
  const saved = idea && idea.art<0 ? idea.art : null
  useEffect(()=>{
    if (typeof value==='number') return
    const url = URL.createObjectURL(value)
    setPreview(url)
    return ()=>URL.revokeObjectURL(url)
  },[value])
  function pick(cover:CoverChoice) {
    warn('')
    // Re-selecting a legacy cover must not create a visual no-op revision.
    change(idea && cover===presetArt(idea.art,id)?idea.art:cover)
  }
  function upload(file?:File) {
    if (!file) return
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || !file.size || file.size>10*1024*1024) {
      warn('请重新选择 10 MB 以内的 JPG、PNG 或 WebP 图片。当前封面未更改。')
      return
    }
    pick(file)
  }
  return <fieldset className="cover-choices" disabled={disabled}>
    <legend>创意封面</legend>
    <div className="cover-current">
      <img src={typeof value==='number'?coverPath(value,id):preview||undefined} alt="所选封面预览"/>
      <div>
        <div className="cover-caption">
          <strong aria-live="polite">{typeof value==='number'?coverName(value,id):value.name}</strong>
          <button type="button" className="il-link" onClick={()=>pick(randomCover(selected??undefined))}><Shuffle size={14}/>换一张</button>
        </div>
        <div className="cover-controls">
          <label><ImageUp size={15}/>上传图片
            <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="上传创意封面"
              onChange={e=>{upload(e.target.files?.[0]);e.target.value=''}}/>
          </label>
          {saved!==null && saved!==selected && <button type="button" className="il-link" onClick={()=>pick(saved)}>用原图</button>}
        </div>
        <small>JPG、PNG、WebP · 最大 10 MB</small>
      </div>
    </div>
    {error && <div className="cover-warning" role="alert">{error}</div>}
    <div className="il-picker cover-presets">
      {presets.map(({art,name})=><label key={art} title={name}>
        <input type="radio" name="art" aria-label={name} checked={art===selected} onChange={()=>pick(art)}/>
        <img src={coverPath(art,id)} alt=""/>
        {art===selected && <Check size={16}/>}
      </label>)}
    </div>
    {(selected===null||selected<0) && <small>项目成员可以看到封面。只有确认发布作品后，选作公开封面的图片才会对外展示。</small>}
  </fieldset>
}
