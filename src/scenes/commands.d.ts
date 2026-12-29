import type { Scene, SceneLayout, SceneAction } from './settings'

export type SceneRequest = {
  settings?: Scene | null
  layout?: SceneLayout
  action?: SceneAction
  desktop?: boolean
  panel?: boolean
  undo?: boolean
}

export function parseScene(raw: string, current: Scene, layout: SceneLayout, project?: boolean): SceneRequest | null
