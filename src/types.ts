export type SceneObject = {
  id: string
  name: string
  kind: 'Camera' | 'Sprite' | 'Light' | 'Script' | 'Empty'
  position: [number, number, number]
  rotation?: [number, number, number]
  scale?: [number, number, number]
  visible: boolean
  color?: string
  role?: 'player' | 'collectible' | 'decor'
  imageData?: string
  behavior?: string
}

export type EditorMode = 'edit' | 'play' | 'paused'
export type RunState = 'Title' | 'Running' | 'Paused' | 'Won' | 'Lost'

export type VeyraProject = {
  id: string
  name: string
  objects: SceneObject[]
  script: string
  updatedAt: string
  ownerId?: string
  title?: string
  duration?: number
  goalCount?: number
  gameCode?: string
}
