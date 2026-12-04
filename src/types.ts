export type SceneObject = {
  id: string
  name: string
  kind: 'Camera' | 'Sprite' | 'Light' | 'Script' | 'Empty'
  position: [number, number, number]
  visible: boolean
}

export type EditorMode = 'edit' | 'play' | 'paused'
export type RunState = 'Title' | 'Running' | 'Paused' | 'Won' | 'Lost'
