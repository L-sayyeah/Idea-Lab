import {useEffect, useRef, useState} from "react"
import {
  ArrowUp, ChevronDown, CloudRain, CloudSnow, Fish, Focus, Image as ImageIcon, LayoutPanelTop, Monitor,
  MountainSnow, PanelRight, Pause, Play, Sparkles, Stars, Undo2, Wallpaper, X
} from "lucide-react"
import type {usePreferences} from "./preferences"
import {
  defaultScene, describeScene, intensityNames, intensityOf, placements, sceneNames, weatherNames,
  type Placement, type Scene, type SceneLayout, type SceneName, type WeatherKind
} from "./settings"

type Props = {
  project: number | null, scene: Scene, layout: SceneLayout, prefs: ReturnType<typeof usePreferences>,
  close: () => void, change: (scene?: Scene | null, layout?: SceneLayout, replace?: boolean) => void,
  toggle: () => void, desktop: () => void, undo: () => void, command: (text: string) => void, notice: string
}
const modes = {banner:LayoutPanelTop,rail:PanelRight,focus:Focus,background:Wallpaper}
const icons = {pond:Fish,sky:Stars,glow:Sparkles,lake:MountainSnow}

function Slider({name,value,min=0,max=100,unit="%",disabled=false,edit}:{
  name: string, value: number, min?: number, max?: number, unit?: string, disabled?: boolean,
  edit:(value:number, replace:boolean)=>void
}) {
  const dragging = useRef(false)
  const changed = useRef(false)
  return <label className="scene-slider">
    <span>{name}</span>
    <input type="range" min={min} max={max} value={value} disabled={disabled}
      aria-label={name} aria-valuetext={value + unit}
      onPointerDown={() => {dragging.current=true;changed.current=false}}
      onPointerUp={() => {dragging.current=false}} onPointerCancel={() => {dragging.current=false}}
      onChange={e => {edit(e.target.valueAsNumber,dragging.current && changed.current);changed.current=true}}/>
    <output>{value}{unit}</output>
  </label>
}

export default function SceneControls({project,scene,layout,prefs,close,change,toggle,desktop,undo,command,notice}:Props) {
  const [text,write] = useState("")
  const panel = useRef<HTMLElement>(null)
  const exit = useRef(close)
  exit.current = close
  useEffect(() => {
    const outside = (e:Event) => {
      const target = e.target
      if (target instanceof Element && !panel.current?.contains(target) && !target.closest(".scene-world")) exit.current()
    }
    const escape = (e:KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing) {
        e.preventDefault()
        exit.current()
        document.querySelector<HTMLButtonElement>(".il-account")?.focus({preventScroll:true})
      }
    }
    panel.current?.focus({preventScroll:true})
    document.addEventListener("pointerdown",outside)
    document.addEventListener("focusin",outside)
    document.addEventListener("keydown",escape)
    return () => {
      document.removeEventListener("pointerdown",outside)
      document.removeEventListener("focusin",outside)
      document.removeEventListener("keydown",escape)
    }
  },[])
  function adjust(part:Partial<Scene>,replace=false) {
    change({...prefs.scene,...part},undefined,replace)
  }
  function preset(name:SceneName) {
    const next = {...defaultScene(name),count:scene.count,paused:prefs.scene.paused}
    if (name==="lake") {
      next.winter=true
      next.weather=[{kind:"snow",amount:.8,size:1,flow:1,tint:""}]
    }
    change(next)
  }
  function weather(kind:WeatherKind) {
    const layers = scene.weather
    const next = layers.some(v => v.kind===kind) ? layers.filter(v => v.kind!==kind) :
      [...layers.slice(-3), {kind,amount:1,size:1,flow:1,tint:""}]
    adjust({weather:next})
  }
  const rain = scene.weather.find(v=>v.kind==="rain")
  const snow = scene.weather.find(v=>v.kind==="snow")
  return <aside className="scene-panel" ref={panel} role="dialog" aria-label="动态背景" tabIndex={-1}>
    <header>
      <h2><ImageIcon size={17}/>动态背景</h2>
      <button className="scene-icon" onClick={undo} title="撤销上次调整" aria-label="撤销上次调整" disabled={!prefs.canUndo}><Undo2 size={16}/></button>
      <button className="scene-icon" onClick={close} aria-label="关闭背景设置"><X size={18}/></button>
    </header>
    {prefs.status==="loading" ? <p role="status">正在读取个人设置…</p> :
      prefs.status==="failed" ? <p role="alert">无法加载背景设置。<button onClick={prefs.reload}>重试</button></p> :
    <>
      <div className="scene-scope">
        <span>{project===null ? "全局场景" : prefs.inherited ? "当前创意 · 跟随全局" : "当前创意 · 独立场景"}</span>
        {project!==null && !prefs.inherited && <button onClick={() => change(null)}>跟随全局</button>}
        <small aria-live="polite">{prefs.error?"未保存":prefs.saving?"保存中…":"仅自己可见"}</small>
      </div>
      <div className="scene-presets" role="group" aria-label="选择场景">
        {(Object.keys(sceneNames) as SceneName[]).map(name => {
          const Icon = icons[name]
          return <button key={name} data-preset={name} aria-pressed={scene.scene===name && layout.mode!=="focus"}
            onClick={() => preset(name)}>
            <span><Icon size={22} strokeWidth={1.55}/></span>{sceneNames[name]}
          </button>
        })}
      </div>
      <div className="scene-modes" role="group" aria-label="显示方式">
        {(Object.keys(modes) as Placement[]).map(mode => {
          const Icon = modes[mode]
          return <button key={mode} aria-pressed={layout.mode===mode} onClick={() => change(undefined,{...layout,mode})}>
            <Icon size={14}/>{placements[mode]}
          </button>
        })}
      </div>
      {layout.mode==="background" ? <div className="scene-transparency">
        <Slider name="底色透明度" value={layout.transparency} disabled={layout.margins}
          edit={(value,replace) => change(undefined,{...layout,transparency:value},replace)}/>
        <label><input type="checkbox" checked={layout.margins} onChange={e => change(undefined,{...layout,margins:e.target.checked})}/>
          仅在留白处显示</label>
      </div> : <p className="scene-description">{layout.mode==="focus" ? "专注模式下暂停渲染。选择任一场景即可开启背景。" :
        layout.mode==="rail" ? "侧窗靠右显示，小屏幕上收进页首。" : "在导航下方显示横幅。"}</p>}
      <section className="scene-precipitation" aria-label="雨雪强度">
        <div className="scene-weather-title">
          <span>天气</span>
          <button type="button" onClick={()=>command(rain && snow ? "雨雪都停" : "雨夹雪")}>
            {rain && snow ? "雨雪都停" : "雨夹雪"}
          </button>
        </div>
        {(["rain","snow"] as const).map(kind=>{
          const layer = kind==="rain" ? rain : snow
          const Icon = kind==="rain" ? CloudRain : CloudSnow
          const name = weatherNames[kind]
          return <div key={kind} className="scene-intensity" role="group" aria-label={name+"量"}>
            <Icon size={16} aria-hidden="true"/>
            <button aria-label={"停"+name} aria-pressed={!layer} onClick={()=>command("停"+name)}>关</button>
            {intensityNames[kind].map((label,i)=>
              <button key={label} aria-label={label} aria-pressed={!!layer && intensityOf(layer.amount)===i}
                onClick={()=>command("叠加"+label)}>{label==="零星飘雪" ? "零星" : label}</button>)}
          </div>
        })}
      </section>
      <details className="scene-adjust">
        <summary><span>调整场景</span><small>{describeScene(scene)}</small><ChevronDown size={15}/></summary>
        {scene.fish && <>
          <Slider name="鱼群数量" value={scene.count} min={1} max={40} unit=" 尾" edit={(count,replace) => adjust({count},replace)}/>
          <label><input type="checkbox" checked={scene.gold} onChange={e => adjust({gold:e.target.checked})}/>金色鱼群</label>
          <label><input type="checkbox" checked={scene.paths} onChange={e => adjust({paths:e.target.checked})}/>游动轨迹</label>
        </>}
        {scene.scene==="sky" && <label><input type="checkbox" checked={scene.meteors} onChange={e => adjust({meteors:e.target.checked})}/>流星</label>}
        {scene.scene==="glow" && <label><input type="checkbox" checked={scene.classic} onChange={e => adjust({classic:e.target.checked})}/>经典萤火</label>}
        {scene.scene==="lake" && <label><input type="checkbox" checked={scene.sunset} onChange={e => adjust({sunset:e.target.checked})}/>日落</label>}
        <Slider name="播放速度" min={20} max={250} value={Math.round(scene.pace*100)}
          edit={(value,replace) => adjust({pace:value/100},replace)}/>
        <Slider name="画面亮度" min={48} max={145} value={Math.round(scene.light*100)}
          edit={(value,replace) => adjust({light:value/100},replace)}/>
        <div className="scene-weather" role="group" aria-label="叠加效果，最多四种">
          {(Object.keys(weatherNames) as WeatherKind[]).filter(k=>k!=="rain"&&k!=="snow").map(kind =>
            <button key={kind} aria-pressed={scene.weather.some(v=>v.kind===kind)} onClick={()=>weather(kind)}>{weatherNames[kind]}</button>)}
        </div>
        {!!(scene.motif || scene.weather.length) && <button className="scene-clear" onClick={() => adjust({motif:null,weather:[],wind:0})}>清除叠加效果</button>}
      </details>
      <form onSubmit={e => {e.preventDefault();if(text.trim()){command(text);write("")}}}>
        <input value={text} onChange={e=>write(e.target.value)} maxLength={200} aria-label="描述场景"
          placeholder={rain && snow ? "试试「雨小点，雪大点」" : "试试「大雨加小雪」"}
          onKeyDown={e=>{if(e.key==="Enter"&&e.nativeEvent.isComposing)e.preventDefault()}}/>
        <button aria-label="应用场景指令" type="submit" disabled={!text.trim()}><ArrowUp size={17}/></button>
      </form>
      {prefs.error ? <p role="alert">{prefs.error} <button onClick={()=>void prefs.flush()}>重试</button></p> :
        <p className="scene-caption" role="status">{notice || (project===null ? "也可以直接对全局精灵说出想要的效果。" : "场景仅用于这个创意，显示方式在各页共用。")}</p>}
      <footer>
        <button className="il-btn" disabled={layout.mode==="focus"} onClick={toggle}>
          {scene.paused ? <><Play size={15}/>继续播放</> : <><Pause size={15}/>暂停动效</>}
        </button>
        <button className="il-btn il-primary" onClick={desktop}><Monitor size={16}/>显示桌面</button>
      </footer>
    </>}
  </aside>
}
