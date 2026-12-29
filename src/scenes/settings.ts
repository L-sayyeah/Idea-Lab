// Shared by the preferences endpoint, the scene controls and the local command parser.
// Rebuild from known data fields. No HTML, executable code or remote asset URLs.
export const sceneNames = { pond: "锦鲤", sky: "星空", glow: "萤火", lake: "山湖" }
export const weatherNames = {
  hail: "冰雹", rain: "雨", snow: "雪", petal: "花瓣", leaf: "落叶", bubble: "气泡", star: "星芒", glow: "光点"
}
export const motions = { orbit: "环绕", rise: "上升", fall: "飘落", bounce: "弹跳", sweep: "横移" }
export const placements = { background: "背景", banner: "页首", rail: "侧窗", focus: "专注" }

export type SceneName = keyof typeof sceneNames
export type Placement = keyof typeof placements
export type WeatherKind = keyof typeof weatherNames
export type Weather = { kind: WeatherKind, amount: number, size: number, flow: number, tint: string }
export type Precipitation = "rain" | "snow"

// Existing preferences store physical values, including older custom amounts.
// Derive labels without rewriting those values on load.
export const intensityNames = {
  rain: ["毛毛雨", "小雨", "中雨", "大雨", "暴雨"],
  snow: ["零星飘雪", "小雪", "中雪", "大雪", "暴雪"]
} as const
const amounts = [.24, .56, 1, 1.62, 2.32]
const sizes = [.64, .83, 1, 1.15, 1.31]

export function intensityOf(amount: number) {
  return amounts.reduce((best, value, i) =>
    Math.abs(value - amount) < Math.abs(amounts[best] - amount) ? i : best, 0)
}

export function intensity(level: number) {
  const i = Math.max(0, Math.min(amounts.length - 1, Math.round(level)))
  return {amount: amounts[i], size: sizes[i]}
}

export function describeLayer({kind, amount}: Weather) {
  return kind === "rain" || kind === "snow" ? intensityNames[kind][intensityOf(amount)] : weatherNames[kind]
}

type Motif = {
  shape: "star" | "polygon" | "text", glyph: string, tips: number, tone: string,
  motion: keyof typeof motions, rate: number, size: number, count: number, reverse: boolean
}
export type Scene = {
  scene: SceneName, fish: boolean, count: number, gold: boolean, pace: number, light: number,
  density: number, meteors: boolean, paused: boolean, agility: number, weather: Weather[],
  wind: number, drift: number, sunset: boolean, winter: boolean, paths: boolean, classic: boolean, motif: Motif | null
}
export type SceneLayout = { mode: Placement, transparency: number, margins: boolean }
export type ScenePreferences = { layout: SceneLayout, global: Scene, projects: Record<number, Scene> }
export type SceneAction = "feed" | "shower" | "gather"

export function defaultScene(scene: SceneName = "pond"): Scene {
  return {
    scene, fish: scene === "pond", count: 16, gold: false, pace: 1, light: 1, density: 1,
    meteors: true, paused: false, agility: 1, weather: [], wind: 0, drift: 1, sunset: false,
    winter: false, paths: false, classic: false, motif: null
  }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function keyOf<T extends Record<string, string>>(dict: T, key: unknown): key is keyof T & string {
  return typeof key === "string" && Object.hasOwn(dict, key)
}

function bounded(value: unknown, low: number, high: number, fallback = 1) {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(high, Math.max(value, low)) : fallback
}

function color(value: unknown, fallback: string) {
  return typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value) ? value : fallback
}

export function sanitizeMotif(obj: unknown): Motif | null {
  if (!isObject(obj) || !keyOf(motions, obj.motion)) return null
  const shape = obj.shape === "star" || obj.shape === "polygon" ? obj.shape : "text"
  const glyph = typeof obj.glyph === "string" && shape === "text"
    ? Array.from(obj.glyph.replace(/[\p{Cc}\p{Cf}\p{Cs}<>]/gu, "").trim()).slice(0, 6).join("") : ""
  if (shape === "text" && !glyph) return null
  return {
    shape, glyph, tips: Math.round(bounded(obj.tips, 3, 16, 5)), tone: color(obj.tone, "#ffe99c"),
    motion: obj.motion, rate: bounded(obj.rate, .2, 2.6), size: bounded(obj.size, .5, 2.25),
    count: Math.round(bounded(obj.count, 2, 70, 20)), reverse: obj.reverse === true
  }
}

export function sanitizeScene(value: unknown): Scene {
  if (!isObject(value)) return defaultScene()
  const scene = defaultScene(keyOf(sceneNames, value.scene) ? value.scene : "pond")
  for (const key of ["fish", "gold", "meteors", "paused", "sunset", "winter", "classic", "paths"] as const) {
    if (typeof value[key] === "boolean") scene[key] = value[key]
  }
  scene.count = Math.round(bounded(value.count, 1, 40, 16))
  scene.pace = Number(bounded(value.pace, .2, 2.5).toFixed(2))
  scene.light = bounded(value.light, .48, 1.45)
  scene.density = bounded(value.density, .4, 2.4)
  scene.agility = bounded(value.agility, .45, 1.75)
  scene.wind = bounded(value.wind, -2, 2, 0)
  scene.drift = bounded(value.drift, .22, 2.5)
  if (Array.isArray(value.weather)) {
    for (const layer of value.weather.slice(0, 4)) {
      if (!isObject(layer) || !keyOf(weatherNames, layer.kind) || scene.weather.some(w => w.kind === layer.kind)) continue
      const kind = layer.kind
      const flow = bounded(layer.flow, -2.45, 2.45)
      const direction = kind === "rain" || kind === "hail" || flow >= 0 ? 1 : -1
      scene.weather.push({
        kind, amount: bounded(layer.amount, .15, 2.4), size: bounded(layer.size, .45, 2.6),
        flow: direction * Math.max(.22, Math.abs(flow)), tint: color(layer.tint, "")
      })
    }
  }
  scene.motif = sanitizeMotif(value.motif)
  return scene
}

export function sanitizeLayout(value: unknown): SceneLayout {
  const v = isObject(value) ? value : {}
  return {
    mode: keyOf(placements, v.mode) ? v.mode : "focus",
    transparency: Math.round(bounded(v.transparency, 0, 100, 65)),
    margins: v.margins === true
  }
}

export function describeScene(scene: Scene) {
  const name = scene.scene === "lake" ? scene.sunset ? "暮色" : scene.winter ? "雪湖" : "山湖"
    : scene.scene === "pond" ? scene.fish ? scene.gold ? "金鱼" : "锦鲤" : "清池"
    : scene.scene === "glow" && scene.classic ? "经典萤火" : sceneNames[scene.scene]
  return [
    name, scene.fish ? scene.count + " 尾" : "", ...scene.weather.map(describeLayer),
    scene.motif && motions[scene.motif.motion], scene.paused && "已暂停"
  ].filter(Boolean).join(" · ")
}
