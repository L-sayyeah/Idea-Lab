'use client'

import {Check,Wallpaper} from 'lucide-react'
import {useScenes} from './scenes/SceneWorkspace'
import {api} from './client'
import {Sheet,useTask} from './WorkspaceEditors'
import {coverPath} from './art'
import {styles,type PageStyle} from './appearance'

export function AppearancePicker({value,current,preview,close,saved}:{
  value:PageStyle; current:PageStyle; preview:(style:PageStyle)=>void; close:()=>void; saved:(style:PageStyle)=>void
}) {
  const scenes=useScenes()
  const task=useTask()
  function submit(background=false) {
    void task.run(async()=>{
      const response=await api<{style:PageStyle}>('/api/appearance',{style:value})
      saved(response.style)
      if(background)scenes.open()
    })
  }
  return <Sheet title="页面风格" close={close} submit={()=>submit()} busy={task.busy} error={task.error}
    footer={<>
      <button type="button" className="il-btn" onClick={close}>取消</button>
      <button type="submit" className="il-btn il-primary"><Check size={16}/>保存风格</button>
    </>}>
    <div className="style-options" role="group" aria-label="选择页面风格">
      {(Object.keys(styles) as PageStyle[]).map(style=>{
        const {name,art}=styles[style]
        return <button type="button" key={style} data-sample={style} aria-pressed={style===value} onClick={()=>preview(style)}>
          <span aria-hidden="true" className="style-sample">
            <img alt="" src={coverPath(art,0)}/>
            <span><b>Aa</b><i/><i/></span>
          </span>
          <span className="style-name">{name}{style===value && <Check size={16}/>}</span>
        </button>
      })}
    </div>
    <p className="il-hint">风格随账号保存，只影响你的工作区。黑白风格下，选图和发布预览仍显示原色。</p>
    <button type="button" className="il-link" disabled={task.busy} onClick={()=>{
      if(value!==current)submit(true)
      else{close();scenes.open()}
    }}><Wallpaper size={16}/>{value===current?'动态背景':'保存风格并设置动态背景'}</button>
  </Sheet>
}
