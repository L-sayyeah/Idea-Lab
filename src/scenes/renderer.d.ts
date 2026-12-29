import type { Scene, SceneAction } from "./settings"

export type SceneRenderer = {
  update(scene: Scene): void
  interact(action: SceneAction): void
  destroy(): void
}

export function mountScene(world: HTMLElement, canvas: HTMLCanvasElement, initial: Scene): SceneRenderer
