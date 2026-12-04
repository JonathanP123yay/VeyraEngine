export type SceneObject = {
  id: string
  name: string
  kind: 'Camera' | 'Sprite' | 'Light' | 'Script' | 'Empty' | 'Cube' | 'Sphere' | 'Cylinder'
  position: [number, number, number]
  rotation?: [number, number, number]
  scale?: [number, number, number]
  visible: boolean
  color?: string
  role?: 'player' | 'collectible' | 'decor'
  imageData?: string
  behavior?: string
}

export type ProjectDimension = '2D' | '3D'

export type GameSourceLanguage = 'JavaScript/HTML' | 'JavaScript' | 'Python' | 'C' | 'C#' | 'C++' | 'Blocks'
export type GameScriptLanguage = Exclude<GameSourceLanguage, 'JavaScript/HTML' | 'Blocks'>
export type GameScriptFile = {
  id: string
  path: string
  language: GameScriptLanguage
  content: string
  isEntry?: boolean
}
export type ProjectAsset = {
  id: string
  name: string
  type: string
  size: number
  dataUrl?: string
  storagePath?: string
}
export type GameBlockKind = 'clear' | 'rectangle' | 'circle' | 'text' | 'keyRectangle'
export type GameBlock = {
  id: string
  kind: GameBlockKind
  x: number
  y: number
  width: number
  height: number
  radius: number
  color: string
  text: string
  key: string
}

export function isRenderableObject(object: Pick<SceneObject, 'kind'>): boolean {
  return object.kind === 'Sprite' || object.kind === 'Cube' || object.kind === 'Sphere' || object.kind === 'Cylinder'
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
  dimension?: ProjectDimension
  sourceLanguage?: GameSourceLanguage
  languageSources?: Partial<Record<Exclude<GameSourceLanguage, 'Blocks'>, string>>
  blocks?: GameBlock[]
  scriptFiles?: GameScriptFile[]
  entryScriptFileId?: string
  assets?: ProjectAsset[]
}
