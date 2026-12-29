'use client'

import {createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type CSSProperties, type ReactNode} from "react"
import {Check, X} from "lucide-react"
import type {PageStyle} from "../appearance"
import {SceneStage} from "./SceneStage"
import {usePreferences} from "./preferences"
import {isSceneCommand} from "./intent"
import {describeScene, placements, type Scene, type SceneAction, type SceneLayout} from "./settings"
import "./scenes.css"

const Controls = lazy(() => import("./SceneControls"))
type Actions = {scene: Scene, layout: SceneLayout, open: () => void, desktop: () => void, command: (raw: string) => boolean}
const SceneContext = createContext<Actions | null>(null)
export function useScenes() {
  const value = useContext(SceneContext)
  if (!value) throw new Error("Missing workspace scene provider")
  return value
}
type Props = {style: PageStyle, project: number | null, header: ReactNode, children: ReactNode}

export function SceneWorkspace({style,project,header,children}:Props) {
  const prefs = usePreferences(project)
  const {layout,scene} = prefs
  const [panel, setPanel] = useState(false)
  const [desktop, setDesktop] = useState(false)
  const [notice, setNotice] = useState("")
  const [stop, setStop] = useState(false)
  const [failed, setFailed] = useState(false)
  const [signal, send] = useState<{action: SceneAction, id: number}>()
  const seq = useRef(0)
  const lastCommand = useRef(0)
  const live = useRef(true)
  const visible = desktop || layout.mode !== "focus"
  const effective = useMemo(() => stop && !scene.paused ? {...scene, paused:true} : scene, [scene,stop])
  const consume = useCallback((id: number) => send(old => old?.id === id ? undefined : old), [])
  useEffect(() => {
    live.current = true
    const motion = matchMedia("(prefers-reduced-motion: reduce)")
    const change = () => setStop(motion.matches)
    change()
    motion.addEventListener("change", change)
    function leave(event: HashChangeEvent) {
      // The project spirit appends /chat while typing and removes it on send.
      // Closing it is not navigation, including while the parser is loading.
      const page = (url: string) => new URL(url).hash.replace(/\/(chat|reply)$/, "")
      if (page(event.oldURL) === page(event.newURL)) return
      ++seq.current
      lastCommand.current = 0
      setDesktop(false)
      setPanel(false)
      setNotice("")
      send(undefined)
    }
    window.addEventListener("hashchange", leave)
    return () => {
      live.current = false
      motion.removeEventListener("change", change)
      window.removeEventListener("hashchange", leave)
    }
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(""), 3100)
    return () => clearTimeout(timer)
  }, [notice])

  function change(value?: Scene | null, nextLayout?: SceneLayout, replacing = false) {
    setFailed(false)
    const mode = !nextLayout && value && !visible ? {...layout, mode:"background" as const} : nextLayout
    prefs.apply(value, mode, replacing ? "replace" : "add")
  }
  function toggle() {
    setStop(false)
    change({...scene, paused:!effective.paused}, layout)
  }
  function open() {
    setNotice("")
    setPanel(true)
  }
  function enterDesktop() {
    setFailed(false)
    setPanel(false)
    setNotice("")
    setDesktop(true)
  }
  function interact(action: SceneAction) {
    send({action, id:++seq.current})
  }
  function undo() {
    setNotice(prefs.undo() ? "已撤销上一次背景调整" : "当前没有可撤销的背景调整")
  }
  function command(raw: string, fromPanel = false) {
    if (!fromPanel && !isSceneCommand(raw,Date.now()-lastCommand.current < 90000)) return false
    if (prefs.status !== "ready") {
      open()
      setNotice("正在读取背景设置，请稍后重试。")
      return true
    }
    const request = ++seq.current
    const destination = location.hash.replace(/\/(chat|reply)$/, "")
    void import("./commands").then(({parseScene}) => {
      if (!live.current || request !== seq.current || location.hash.replace(/\/(chat|reply)$/, "") !== destination) return
      const result = parseScene(raw,scene,layout,project !== null)
      if (!result) {
        setNotice("暂时无法组合这个效果。试试「雪夜小屋，风向右吹」。")
        return
      }
      lastCommand.current = Date.now()
      if (result.panel) return open()
      if (result.undo) return undo()
      if (/继续播放|恢复动效|动起来|继续动效/.test(raw)) setStop(false)
      if (result.settings !== undefined || result.layout) {
        change(result.settings, result.layout ?? (result.desktop ? layout : undefined))
      }
      if (result.action && !result.settings?.paused) interact(result.action)
      if (result.desktop) return enterDesktop()
      const message = result.settings === null ? "已跟随全局场景" :
        result.settings ? describeScene(result.settings) :
        result.layout?.mode === "background" ? result.layout.margins ? "仅在留白处显示" :
        "底色透明度 " + result.layout.transparency + "%" : placements[result.layout?.mode || layout.mode] + "模式"
      setNotice(message)
    }).catch(() => setNotice("未能载入场景指令，请刷新后重试。"))
    return true
  }

  const mode = failed ? "focus" : layout.mode
  const paint = layout.margins ? 0 : layout.transparency / 100
  const dark = scene.scene !== "pond"
  return <SceneContext.Provider value={{open,desktop:enterDesktop,command,scene,layout}}>
    <div className="il" data-style={style} data-placement={mode} data-desktop={desktop || undefined}
      data-solid={paint===0 || undefined} data-scene={scene.scene} data-night={dark || undefined}
      style={{"--scene-tint":paint} as CSSProperties}>
      {header}
      {visible && !failed && <SceneStage scene={effective} desktop={desktop} back={() => setDesktop(false)}
        signal={signal} consumed={consume} toggle={toggle} onFailure={() => {
          setFailed(true)
          setDesktop(false)
          setNotice("当前无法绘制场景，已恢复原页面。")
        }}/>}
      {children}
      {panel && <Suspense fallback={<div className="scene-notice" role="status">正在打开动态背景…</div>}>
        <Controls project={project} scene={effective} layout={layout} prefs={prefs} close={() => setPanel(false)}
          change={change} toggle={toggle} desktop={enterDesktop} undo={undo}
          command={text => command(text,true)} notice={notice}/>
      </Suspense>}
      {!panel && !desktop && (prefs.error || notice) && <div className="scene-notice" role="status">
        {!prefs.error && <Check size={16}/>}<span>{prefs.error || notice}</span>
        {prefs.error ? <button onClick={() => void prefs.flush()}>重试</button> :
          <button aria-label="关闭背景提示" onClick={() => setNotice("")}><X size={15}/></button>}
      </div>}
    </div>
  </SceneContext.Provider>
}
