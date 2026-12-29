import type { Scene, SceneLayout, SceneAction, Precipitation } from './settings'

export type SceneRequest = {
  settings?: Scene | null
  weatherFocus?: Precipitation[]
  layout?: SceneLayout
  action?: SceneAction
  desktop?: boolean
  panel?: boolean
  undo?: boolean
}

export function parseScene(raw: string, current: Scene, layout: SceneLayout, project?: boolean, focus?: Precipitation[]): SceneRequest | null
