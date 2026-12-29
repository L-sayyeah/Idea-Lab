import {useEffect, useRef, useState} from "react"
import {api} from "../client"
import {
  defaultScene, sanitizeLayout, sanitizeScene,
  type Scene, type SceneLayout, type ScenePreferences
} from "./settings"

type Patch = {idea: number | null, settings?: Scene | null, layout?: SceneLayout}
type Entry = {layout: SceneLayout, settings: Scene | null}

export function usePreferences(project: number | null) {
  const [prefs, render] = useState<ScenePreferences>(() => ({layout:sanitizeLayout(null), global:defaultScene(), projects:{}}))
  const current = useRef(prefs)
  const [status, setStatus] = useState<"loading" | "failed" | "ready">("loading")
  const [retry, refresh] = useState(0)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const history = useRef(new Map<number | null, Entry[]>())
  const pending = useRef(new Map<number | null, Patch>())
  const writing = useRef(false)
  const alive = useRef(false)
  const [revision, revise] = useState(0)
  useEffect(() => {
    let ignore = false
    alive.current = true
    setStatus("loading")
    api<ScenePreferences>("/api/scenes").then(data => {
      if (ignore) return
      current.current = data
      render(data)
      setStatus("ready")
    }).catch(() => { if (!ignore) setStatus("failed") })
    return () => { ignore = true; alive.current = false }
  }, [retry])

  // Coalesce changes while a range input is dragged. Never let a response for an
  // earlier project replace the live scene, or send a queued edit after logout.
  async function flush() {
    if (writing.current || !alive.current) return
    writing.current = true
    setSaving(true)
    setError("")
    try {
      while (alive.current && pending.current.size) {
        const changes = pending.current.values().next().value!
        pending.current.delete(changes.idea)
        try {
          await api("/api/scenes", changes)
        } catch {
          if (!alive.current) return
          pending.current.set(changes.idea, {...changes, ...pending.current.get(changes.idea)})
          setError("背景已在本页生效，未能保存到账户。")
          return
        }
      }
    } finally {
      writing.current = false
      if (alive.current) setSaving(false)
    }
  }

  function queue(patch: Patch) {
    pending.current.set(patch.idea, {...pending.current.get(patch.idea), ...patch})
  }
  function apply(settings?: Scene | null, layout?: SceneLayout, operation: "add" | "replace" | "undo" = "add") {
    if (status !== "ready" || !alive.current) return
    const before = current.current
    const previous = project === null ? before.global : before.projects[project] ?? null
    const next = settings === undefined ? previous : settings === null && project !== null ? null : sanitizeScene(settings)
    const nextLayout = layout ? sanitizeLayout(layout) : before.layout
    const layoutChange = JSON.stringify(nextLayout) !== JSON.stringify(before.layout)
    const sceneChange = JSON.stringify(next) !== JSON.stringify(previous)
    if (!sceneChange && !layoutChange) return
    if (operation === "add") {
      const undo = history.current.get(project) || []
      undo.push({settings:previous, layout:before.layout})
      history.current.set(project, undo.slice(-12))
    }
    const updated = {...before, layout:nextLayout}
    if (layoutChange) queue({idea:null, layout:nextLayout})
    if (sceneChange) {
      if (project === null) updated.global = next!
      else {
        updated.projects = {...before.projects}
        if (next) updated.projects[project] = next
        else delete updated.projects[project]
      }
      queue({idea:project, settings:next})
    }
    current.current = updated
    render(updated)
    void flush()
  }
  function undo() {
    const old = history.current.get(project)?.pop()
    if (!old) return false
    apply(old.settings, old.layout, "undo")
    revise(revision + 1)
    return true
  }
  const local = project === null ? undefined : prefs.projects[project]
  return {
    scene: local || prefs.global, layout: prefs.layout, inherited: project !== null && !local,
    apply, undo, canUndo: !!history.current.get(project)?.length, status, saving, error,
    reload: () => refresh(v => v + 1), flush
  }
}
