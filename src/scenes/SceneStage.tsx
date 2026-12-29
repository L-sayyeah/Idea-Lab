import {useEffect, useLayoutEffect, useRef, useState} from "react"
import {ArrowLeft, Pause, Play} from "lucide-react"
import {describeScene, type Scene, type SceneAction} from "./settings"
import type {SceneRenderer} from "./renderer"

type Signal = {action: SceneAction, id: number}
type Props = {
  scene: Scene, desktop: boolean, signal?: Signal, consumed: (id:number)=>void,
  back: () => void, toggle: () => void, onFailure: () => void
}

export function SceneStage({scene,desktop,signal,consumed,back,toggle,onFailure}:Props) {
  const host = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<SceneRenderer | null>(null)
  const latest = useRef(scene)
  const [loaded, ready] = useState(false)
  const [controls, show] = useState(false)
  const bar = useRef<HTMLDivElement>(null)
  const close = useRef(back)
  const fail = useRef(onFailure)
  useLayoutEffect(() => {
    latest.current = scene
    close.current = back
    fail.current = onFailure
  })

  useEffect(() => {
    let active = true
    void import("./renderer").then(({mountScene}) => {
      if (!active || !world.current || !canvas.current) return
      renderer.current = mountScene(world.current,canvas.current,latest.current)
      ready(true)
    }).catch(() => { if (active) fail.current() })
    return () => {
      active = false
      renderer.current?.destroy()
      renderer.current = null
    }
  }, [])
  useEffect(() => {
    renderer.current?.update(scene)
  }, [scene,desktop])
  useEffect(() => {
    if (!signal || !loaded) return
    const frame = requestAnimationFrame(() => {
      renderer.current?.interact(signal.action)
      consumed(signal.id)
    })
    return () => cancelAnimationFrame(frame)
  }, [signal,loaded,consumed])

  useLayoutEffect(() => {
    if (!desktop || !host.current) return
    const stage = host.current
    const root = stage.parentElement!
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const oldOverflow = document.documentElement.style.overflow
    const x = window.scrollX, y = window.scrollY
    const inactive = new Set<HTMLElement>()
    const isolate = () => {
      for (const node of root.children) {
        if (node !== stage && node instanceof HTMLElement && !node.inert) {
          inactive.add(node)
          node.inert = true
        }
      }
    }
    isolate()
    const observer = new MutationObserver(isolate)
    observer.observe(root,{childList:true})
    document.documentElement.style.overflow = "hidden"
    stage.focus({preventScroll:true})
    let timer = 0
    function reveal() {
      show(true)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (!stage.querySelector("button:focus-visible")) show(false)
      }, 2850)
    }
    function pointer(event: PointerEvent) {
      const near = event.clientY < (event.pointerType === "touch" ? 52 : 20)
      if (near || (event.target as HTMLElement)?.closest(".scene-bar")) {
        if (near && event.type === "pointerdown" && event.target === world.current) event.stopPropagation()
        reveal()
      }
    }
    function key(event: KeyboardEvent) {
      if (event.isComposing) return
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopImmediatePropagation()
        close.current()
      } else if (event.key === "Tab") {
        event.preventDefault()
        reveal()
        const buttons = Array.from(bar.current?.querySelectorAll("button") ?? [])
        const active = buttons.indexOf(document.activeElement as HTMLButtonElement)
        const next = active === -1 ? (event.shiftKey ? buttons.length - 1 : 0)
          : (active + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length
        requestAnimationFrame(() => buttons[next]?.focus({preventScroll:true}))
      } else if (!event.metaKey && !event.ctrlKey && !event.altKey && event.key !== "Enter" && event.key !== " ") {
        event.stopPropagation()
      }
    }
    reveal()
    document.addEventListener("keydown",key,true)
    stage.addEventListener("pointermove",pointer,true)
    stage.addEventListener("pointerdown",pointer,true)
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
      document.removeEventListener("keydown",key,true)
      stage.removeEventListener("pointermove",pointer,true)
      stage.removeEventListener("pointerdown",pointer,true)
      document.documentElement.style.overflow = oldOverflow
      for (const node of inactive) node.inert = false
      window.scrollTo(x,y)
      if (previous?.isConnected && previous !== document.body) previous.focus({preventScroll:true})
      else root.querySelector<HTMLButtonElement>(".il-account")?.focus({preventScroll:true})
    }
  }, [desktop])

  return <div ref={host} className="scene-stage" tabIndex={desktop ? -1 : undefined}
    role={desktop ? "dialog" : undefined} aria-modal={desktop || undefined}
    aria-label={desktop ? "桌面，按 Esc 或轻触屏幕顶部返回工作区" : undefined}>
    <div ref={world} className="scene-world" aria-hidden="true" data-ready={loaded}>
      <canvas ref={canvas}/>
    </div>
    {desktop && <div className="scene-bar" ref={bar} data-visible={controls}>
      <button onClick={back}><ArrowLeft size={16}/>返回工作区</button>
      <span>{describeScene(scene)}</span>
      <button onClick={toggle} aria-label={scene.paused ? "继续播放" : "暂停动效"}>
        {scene.paused ? <Play size={16}/> : <Pause size={16}/>}
      </button>
    </div>}
  </div>
}
