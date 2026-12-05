import { useCallback, useEffect, useRef, useState } from 'react'
import GameViewport from './components/GameViewport'
import GameCodeWorkspace from './components/GameCodeWorkspace'
import LocalAiAssistant from './components/LocalAiAssistant'
import ProjectHub from './components/ProjectHub'
import PublishedGame from './components/PublishedGame'
import type { AiEdit } from './lib/ai-edits'
import { downloadElectronProject, downloadStandaloneGame } from './lib/export'
import { blankGameCode, createGameScriptDocument, createSandboxedGameDocument } from './lib/game-code'
import { compileGameSource, compileScriptFiles, starterSource } from './lib/language-compiler'
import { createObjectScriptWorker, createPlayerScriptWorker } from './lib/script-runtime'
import { listLocalProjects, loadProject, saveProject } from './lib/storage'
import type { EditorMode, GameBlock, GameScriptFile, GameScriptLanguage, GameSourceLanguage, ProjectAsset, ProjectDimension, RunState, SceneObject, VeyraProject } from './types'
import { isRenderableObject } from './types'
import {
  isFirebaseConfigured,
  listFirebaseProjects,
  publishFirebaseProject,
  createFirebaseAccount,
  signInFirebaseAccount,
  signInFirebaseGuest,
  signOutFirebase,
  subscribeToFirebaseAuth,
  uploadFirebaseAsset,
} from './lib/firebase'

const initialObjects: SceneObject[] = [
  { id: 'camera', name: 'Main Camera', kind: 'Camera', position: [0, 2, 16], visible: true },
]

const starterScript = `class Player extends Script {
  speed = 7;

  update(deltaTime) {
    this.move(Input.axis("Horizontal"), Input.axis("Vertical"), deltaTime);
  }
}`

const starterJavaScriptSource = `export function update(game, deltaTime) {
  game.clear("#10162a");
  game.text("Edit src/main.js to start making your game", 24, 40, "#ffffff");
}`
const logoUrl = `${import.meta.env.BASE_URL}veyra-logo.png`

function normalizeSceneObjects(objects: SceneObject[]): SceneObject[] {
  const sprites = objects.filter((object) => object.kind === 'Sprite')
  if (!sprites.length || sprites.some((object) => object.role)) return objects

  const player = sprites.find((object) => object.id === 'player' || /player|scout/i.test(object.name)) ?? sprites[0]
  return objects.map((object) => {
    if (object.kind !== 'Sprite') return object
    const role: SceneObject['role'] = object.id === player.id ? 'player' : 'collectible'
    return { ...object, role }
  })
}

function isGameSourceLanguage(value: unknown): value is GameSourceLanguage {
  return value === 'JavaScript/HTML' || value === 'JavaScript' || value === 'Python' || value === 'C' ||
    value === 'C#' || value === 'C++' || value === 'Blocks'
}

function scriptFileExtension(language: GameScriptLanguage): string {
  switch (language) {
    case 'JavaScript': return 'js'
    case 'Python': return 'py'
    case 'C': return 'c'
    case 'C#': return 'cs'
    case 'C++': return 'cpp'
  }
}

function scriptLanguageForFileName(name: string): GameScriptLanguage | null {
  const extension = name.split('.').pop()?.toLowerCase()
  switch (extension) {
    case 'js':
    case 'mjs': return 'JavaScript'
    case 'py': return 'Python'
    case 'c': return 'C'
    case 'cs': return 'C#'
    case 'cc':
    case 'cpp':
    case 'cxx':
    case 'h':
    case 'hpp': return 'C++'
    default: return null
  }
}

function createFileId(prefix: string): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read file'))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'))
    reader.readAsDataURL(file)
  })
}

function formatAssetSize(size: number): string {
  return size < 1024 ? `${size} B` : `${(size / 1024).toFixed(1)} KB`
}

function createScriptFile(language: GameScriptLanguage, content?: string): GameScriptFile {
  const id = createFileId('source')
  const starter = language === 'JavaScript'
    ? starterJavaScriptSource
    : starterSource(language)
  return { id, path: `src/main.${scriptFileExtension(language)}`, language, content: content ?? starter, isEntry: true }
}

function isGameBlock(value: unknown): value is GameBlock {
  if (typeof value !== 'object' || value === null) return false
  const block = value as Record<string, unknown>
  return typeof block.id === 'string' &&
    ['clear', 'rectangle', 'circle', 'text', 'keyRectangle'].includes(String(block.kind)) &&
    ['x', 'y', 'width', 'height', 'radius'].every((key) =>
      typeof block[key] === 'number' && Number.isFinite(block[key])) &&
    typeof block.color === 'string' && typeof block.text === 'string' && typeof block.key === 'string'
}

function isGameScriptFile(value: unknown): value is GameScriptFile {
  if (typeof value !== 'object' || value === null) return false
  const file = value as Record<string, unknown>
  return typeof file.id === 'string' && typeof file.path === 'string' &&
    ['JavaScript', 'Python', 'C', 'C#', 'C++'].includes(String(file.language)) &&
    typeof file.content === 'string' &&
    (file.isEntry === undefined || typeof file.isEntry === 'boolean')
}

function isProjectAsset(value: unknown): value is ProjectAsset {
  if (typeof value !== 'object' || value === null) return false
  const asset = value as Record<string, unknown>
  return typeof asset.id === 'string' &&
    typeof asset.name === 'string' &&
    typeof asset.type === 'string' &&
    typeof asset.size === 'number' && Number.isFinite(asset.size) && asset.size >= 0 &&
    (asset.dataUrl === undefined || (typeof asset.dataUrl === 'string' && asset.dataUrl.startsWith('data:'))) &&
    (asset.storagePath === undefined || typeof asset.storagePath === 'string') &&
    (typeof asset.dataUrl === 'string' || typeof asset.storagePath === 'string')
}

function isLanguageSources(value: unknown): value is NonNullable<VeyraProject['languageSources']> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const sources = value as Record<string, unknown>
  return Object.entries(sources).every(([language, source]) =>
    ['JavaScript', 'Python', 'C', 'C#', 'C++'].includes(language) && typeof source === 'string')
}

function restoreScriptFiles(project: VeyraProject, language: GameSourceLanguage): GameScriptFile[] {
  if (project.scriptFiles?.length && project.scriptFiles.every(isGameScriptFile)) return project.scriptFiles
  if (language === 'JavaScript/HTML' || language === 'Blocks') return []
  const savedSource = project.languageSources?.[language]
  return [createScriptFile(language, savedSource)]
}

function getEntryScriptFileId(project: VeyraProject, files: GameScriptFile[], language: GameSourceLanguage): string | null {
  if (project.entryScriptFileId && files.some((file) => file.id === project.entryScriptFileId && file.language === language)) {
    return project.entryScriptFileId
  }
  return files.find((file) => file.language === language && file.isEntry)?.id ??
    files.find((file) => file.language === language)?.id ?? null
}

function createIframeEmbedCode(publishedLink: string): string {
  const embedUrl = new URL(publishedLink)
  embedUrl.searchParams.set('embed', '1')
  const escapedUrl = embedUrl.toString().replace(/&/g, '&amp;')
  return `<iframe src="${escapedUrl}" title="Veyra game" width="800" height="600" loading="lazy" allow="fullscreen; gamepad" allowfullscreen></iframe>`
}

export default function App() {
  const [publishedGameId] = useState(() => new URLSearchParams(window.location.search).get('play'))
  const [publishedGameEmbedded] = useState(() => new URLSearchParams(window.location.search).get('embed') === '1')
  const [appScreen, setAppScreen] = useState<'hub' | 'editor' | 'published'>(() => publishedGameId ? 'published' : 'hub')
  const [objects, setObjects] = useState(initialObjects)
  const [selectedId, setSelectedId] = useState('camera')
  const [editorMode, setEditorMode] = useState<EditorMode>('edit')
  const [runState, setRunState] = useState<RunState>('Title')
  const [count, setCount] = useState(0)
  const [time, setTime] = useState(0)
  const [restartKey, setRestartKey] = useState(0)
  const [bottomTab, setBottomTab] = useState<'Project' | 'Console'>('Project')
  const [script, setScript] = useState(starterScript)
  const [compiledScript, setCompiledScript] = useState(starterScript)
  const [scriptStatus, setScriptStatus] = useState('Compiled')
  const [behaviorStatus, setBehaviorStatus] = useState('')
  const [gameCode, setGameCode] = useState<string | null>(blankGameCode)
  const [htmlSource, setHtmlSource] = useState(blankGameCode)
  const [sourceLanguage, setSourceLanguage] = useState<GameSourceLanguage>('JavaScript/HTML')
  const [languageSources, setLanguageSources] = useState<NonNullable<VeyraProject['languageSources']>>({})
  const [scriptFiles, setScriptFiles] = useState<GameScriptFile[]>([])
  const [projectAssets, setProjectAssets] = useState<ProjectAsset[]>([])
  const [activeScriptFileId, setActiveScriptFileId] = useState<string | null>(null)
  const [entryScriptFileId, setEntryScriptFileId] = useState<string | null>(null)
  const [scriptFileError, setScriptFileError] = useState('')
  const [blocks, setBlocks] = useState<GameBlock[]>([])
  const [typescriptOutput, setTypescriptOutput] = useState('')
  const [compilerError, setCompilerError] = useState('')
  const [previewDocument, setPreviewDocument] = useState<string | null>(null)
  const [consoleLines, setConsoleLines] = useState([
    'Veyra runtime initialized',
    'Renderer: WebGL2',
    'Physics: Rapier WASM',
  ])
  const [projectName, setProjectName] = useState('Untitled Game')
  const [projectId, setProjectId] = useState('untitled-game')
  const [projectDimension, setProjectDimension] = useState<ProjectDimension>('2D')
  const [gameTitle, setGameTitle] = useState('Untitled Game')
  const [goalCount, setGoalCount] = useState(0)
  const [duration, setDuration] = useState(0)
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState<'File' | 'Edit' | 'View' | 'Tools' | null>(null)
  const [viewMode, setViewMode] = useState<'Scene' | 'Game' | 'Code'>('Code')
  const [activeTool, setActiveTool] = useState<'Move' | 'Rotate' | 'Scale'>('Move')
  const [showGrid, setShowGrid] = useState(true)
  const [localProjects, setLocalProjects] = useState<VeyraProject[]>([])
  const [cloudProjects, setCloudProjects] = useState<VeyraProject[]>([])
  const [localProjectsLoading, setLocalProjectsLoading] = useState(true)
  const [cloudProjectsLoading, setCloudProjectsLoading] = useState(false)
  const [localProjectsError, setLocalProjectsError] = useState('')
  const [cloudError, setCloudError] = useState('')
  const [hubError, setHubError] = useState('')
  const [saving, setSaving] = useState(false)
  const [firebaseUser, setFirebaseUser] = useState<{ uid: string; email: string | null; isAnonymous: boolean } | null>(null)
  const firebaseUserId = firebaseUser?.uid ?? null
  const [cloudStatus, setCloudStatus] = useState(isFirebaseConfigured() ? 'Not signed in' : 'Local only')
  const [uploadedAssets, setUploadedAssets] = useState<{ name: string; url: string }[]>([])
  const [publishedLink, setPublishedLink] = useState('')
  const [publishMessage, setPublishMessage] = useState('')
  const assetInputRef = useRef<HTMLInputElement>(null)
  const localAssetInputRef = useRef<HTMLInputElement>(null)
  const sourceInputRef = useRef<HTMLInputElement>(null)
  const projectInputRef = useRef<HTMLInputElement>(null)
  const spriteInputRef = useRef<HTMLInputElement>(null)
  const projectReadyRef = useRef(false)

  useEffect(() => {
    listLocalProjects()
      .then((projects) => {
        setLocalProjects(projects)
        setLocalProjectsLoading(false)
      })
      .catch((error: unknown) => {
        setLocalProjectsLoading(false)
        const message = error instanceof Error ? error.message : 'Project list failed'
        setLocalProjectsError(message)
        setConsoleLines((lines) => [...lines, `Project list failed: ${message}`])
      })
  }, [])

  useEffect(() => subscribeToFirebaseAuth((user) => {
    const account = user ? { uid: user.uid, email: user.email, isAnonymous: user.isAnonymous } : null
    setFirebaseUser(account)
    setCloudStatus(account
      ? `Cloud: ${account.email ?? `guest ${account.uid.slice(0, 8)}`}`
      : isFirebaseConfigured() ? 'Not signed in' : 'Local only')
  }), [])

  useEffect(() => {
    if (!firebaseUserId || !isFirebaseConfigured()) {
      setCloudProjects([])
      setCloudError('')
      setCloudProjectsLoading(false)
      return
    }

    let active = true
    setCloudProjectsLoading(true)
    setCloudError('')
    listFirebaseProjects(firebaseUserId)
      .then((projects) => { if (active) setCloudProjects(projects) })
      .catch((error: unknown) => {
        if (!active) return
        const message = error instanceof Error ? error.message : 'Firebase projects could not be loaded'
        setCloudError(message)
        setConsoleLines((lines) => [...lines, `Cloud project list failed: ${message}`])
      })
      .finally(() => { if (active) setCloudProjectsLoading(false) })

    return () => { active = false }
  }, [firebaseUser, appScreen])

  const selected = objects.find((object) => object.id === selectedId) ?? objects[0]
  const activeSource = sourceLanguage === 'JavaScript/HTML'
    ? htmlSource
    : sourceLanguage === 'Blocks'
      ? ''
      : scriptFiles.find((file) => file.id === activeScriptFileId)?.content ??
        (sourceLanguage === 'JavaScript' ? languageSources.JavaScript ?? starterJavaScriptSource : languageSources[sourceLanguage] ?? starterSource(sourceLanguage))

  const addLine = useCallback((line: string) => {
    setConsoleLines((lines) => [...lines.slice(-49), `${new Date().toLocaleTimeString()}  ${line}`])
  }, [])

  const changeSourceLanguage = (language: GameSourceLanguage) => {
    setSourceLanguage(language)
    if (language === 'JavaScript/HTML' && gameCode === null) {
      setHtmlSource(blankGameCode)
      setGameCode(blankGameCode)
    }
    if (language !== 'JavaScript/HTML' && language !== 'Blocks') {
      let files = scriptFiles.filter((file) => file.language === language)
      if (!files.length) {
        const content = languageSources[language]
        const file = createScriptFile(language, content)
        files = [file]
        setScriptFiles((current) => [...current, file])
      }
      const entry = files.find((file) => file.isEntry) ?? files[0]
      setEntryScriptFileId(entry.id)
      setActiveScriptFileId(entry.id)
      setScriptFileError('')
    }
    setPreviewDocument(null)
    setCompilerError('')
    setTypescriptOutput('')
  }

  const changeLanguageSource = (source: string) => {
    if (sourceLanguage === 'JavaScript/HTML') {
      setHtmlSource(source)
      setGameCode(source)
    } else if (sourceLanguage !== 'Blocks') {
      setScriptFiles((current) => current.map((file) =>
        file.id === activeScriptFileId ? { ...file, content: source } : file))
      if (sourceLanguage === 'JavaScript' || activeScriptFileId === entryScriptFileId) {
        setLanguageSources((current) => ({ ...current, [sourceLanguage]: source }))
      }
    }
    setPreviewDocument(null)
    setCompilerError('')
    setTypescriptOutput('')
  }

  const createScriptModule = () => {
    if (sourceLanguage === 'JavaScript/HTML' || sourceLanguage === 'Blocks') return
    const extension = scriptFileExtension(sourceLanguage)
    const existingPaths = new Set(scriptFiles.map((file) => file.path.toLocaleLowerCase()))
    const modulePrefix = sourceLanguage === 'Python' ? 'module_' : 'module-'
    let number = 1
    while (existingPaths.has(`src/${modulePrefix}${number}.${extension}`.toLocaleLowerCase())) number += 1
    const isJavaScript = sourceLanguage === 'JavaScript'
    const moduleFile: GameScriptFile = {
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `module-${Date.now()}`,
      path: `src/${modulePrefix}${number}.${extension}`,
      language: sourceLanguage,
      content: isJavaScript ? 'export function helper(value) {\n  return value;\n}\n' : '',
      isEntry: false,
    }
    setScriptFiles((current) => [...current, moduleFile])
    setActiveScriptFileId(moduleFile.id)
    setScriptFileError('')
    setPreviewDocument(null)
  }

  const renameScriptFile = (id: string, path: string) => {
    const normalizedPath = path.replace(/\\/g, '/').trim()
    if (!normalizedPath) {
      setScriptFileError('A source file needs a path.')
      return
    }
    if (scriptFiles.some((file) => file.id !== id && file.path.toLocaleLowerCase() === normalizedPath.toLocaleLowerCase())) {
      setScriptFileError(`A file named "${normalizedPath}" already exists.`)
      return
    }
    setScriptFiles((current) => current.map((file) => file.id === id ? { ...file, path: normalizedPath } : file))
    setScriptFileError('')
    setPreviewDocument(null)
  }

  const deleteScriptFile = (id: string) => {
    const languageFiles = scriptFiles.filter((file) => file.language === sourceLanguage)
    if (languageFiles.length <= 1) return
    const remaining = scriptFiles.filter((file) => file.id !== id)
    setScriptFiles(remaining)
    if (id === activeScriptFileId) {
      const next = languageFiles.find((file) => file.id !== id)
      setActiveScriptFileId(next?.id ?? null)
    }
    if (id === entryScriptFileId) {
      const nextEntry = languageFiles.find((file) => file.id !== id)
      setEntryScriptFileId(nextEntry?.id ?? null)
      setScriptFiles((current) => current.map((file) =>
        file.language === sourceLanguage ? { ...file, isEntry: file.id === nextEntry?.id } : file))
    }
    setPreviewDocument(null)
    setCompilerError('')
  }

  const setScriptEntry = (id: string) => {
    setEntryScriptFileId(id)
    setScriptFiles((current) => current.map((file) =>
      file.language === sourceLanguage ? { ...file, isEntry: file.id === id } : file))
    setScriptFileError('')
  }

  const selectScriptFile = (id: string) => {
    setActiveScriptFileId(id)
    setScriptFileError('')
  }

  const changeBlocks = (nextBlocks: GameBlock[]) => {
    setBlocks(nextBlocks)
    setPreviewDocument(null)
    setCompilerError('')
  }

  const buildCurrentGameSnapshot = useCallback(async (): Promise<string | null> => {
    if (sourceLanguage === 'JavaScript/HTML') return gameCode === null ? null : htmlSource
    try {
      const result = sourceLanguage === 'Blocks'
        ? await compileGameSource(sourceLanguage, '', blocks)
        : await compileScriptFiles(
          sourceLanguage,
          scriptFiles.filter((file) => file.language === sourceLanguage),
          entryScriptFileId,
        )
      setTypescriptOutput(result.typescript)
      setCompilerError('')
      return createGameScriptDocument(result.javascript)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Game source compilation failed'
      setCompilerError(message)
      throw error
    }
  }, [blocks, entryScriptFileId, gameCode, htmlSource, scriptFiles, sourceLanguage])

  const save = useCallback(async () => {
    setSaving(true)
    try {
      const snapshot = await buildCurrentGameSnapshot()
      if (snapshot !== null) setGameCode(snapshot)
      const project: VeyraProject = {
        id: projectId,
        name: projectName,
        objects,
        script,
        updatedAt: new Date().toISOString(),
        ownerId: firebaseUserId ?? undefined,
        title: gameTitle,
        duration,
        goalCount,
        dimension: projectDimension,
        sourceLanguage,
        languageSources,
        blocks,
        scriptFiles,
        assets: projectAssets,
        entryScriptFileId: entryScriptFileId ?? undefined,
        ...(snapshot !== null ? { gameCode: snapshot } : {}),
      }
      await saveProject(project)
      setLocalProjects(await listLocalProjects())
      addLine(firebaseUserId ? 'Project saved locally and to Firebase' : 'Project saved to IndexedDB')
    } catch (error) {
      addLine(error instanceof Error ? `Save failed: ${error.message}` : 'Save failed')
    } finally {
      setSaving(false)
    }
  }, [addLine, blocks, buildCurrentGameSnapshot, entryScriptFileId, firebaseUserId, languageSources, objects, projectName, projectAssets, script, scriptFiles, gameTitle, duration, goalCount, projectId, projectDimension, sourceLanguage])

  useEffect(() => {
    if (appScreen !== 'editor' || !projectReadyRef.current) return
    const timeout = window.setTimeout(() => { void save() }, 1200)
    return () => window.clearTimeout(timeout)
  }, [appScreen, save, objects, projectName, projectId, projectDimension, gameTitle, duration, goalCount,
    script, sourceLanguage, languageSources, blocks, scriptFiles, projectAssets, entryScriptFileId])

  const startRun = () => {
    const collectibleCount = objects.filter((object) => isRenderableObject(object) && object.role === 'collectible' && object.visible).length
    if (collectibleCount < goalCount) {
      addLine(`Cannot start: goal is ${goalCount}, but scene has ${collectibleCount} visible collectibles`)
      setBottomTab('Console')
      return
    }
    const hasVisiblePlayer = objects.some((object) =>
      isRenderableObject(object) && object.visible &&
      (object.role === 'player' || (projectDimension === '2D' && object.role !== 'collectible')))
    if (goalCount > 0 && !hasVisiblePlayer) {
      addLine('Cannot start: add a visible player sprite before setting a collection goal')
      setBottomTab('Console')
      return
    }
    setRestartKey((key) => key + 1)
    setCount(0)
    setTime(duration)
    setRunState('Running')
    setEditorMode('play')
    setViewMode('Game')
    addLine('Play mode started')
  }

  const stopRun = () => {
    setEditorMode('edit')
    setRunState('Title')
    setViewMode('Scene')
    setCount(0)
    setTime(duration)
    setRestartKey((key) => key + 1)
    addLine('Play mode stopped')
  }

  const togglePause = () => {
    if (editorMode === 'paused') {
      resume()
    } else if (editorMode === 'play') {
      setEditorMode('paused')
      setRunState('Paused')
    }
  }

  const resume = () => {
    setEditorMode('play')
    setRunState('Running')
  }

  const endRun = useCallback((state: 'Won' | 'Lost') => {
    setRunState(state)
    setEditorMode('play')
    addLine(state === 'Won' ? 'Objective complete' : 'Run timed out')
  }, [addLine])

  const collect = useCallback((nextCount: number) => setCount(nextCount), [])
  const updateTime = useCallback((nextTime: number) => setTime(nextTime), [])
  const reportScriptError = useCallback((message: string) => {
    addLine(`Script runtime error: ${message}`)
    setBottomTab('Console')
  }, [addLine])
  const selectObject = useCallback((id: string) => setSelectedId(id), [])
  const updateObject = useCallback((id: string, patch: Partial<Pick<SceneObject, 'position' | 'rotation' | 'scale'>>) => {
    setObjects((current) => current.map((object) => object.id === id ? { ...object, ...patch } : object))
  }, [])
  const applyAiEdits = useCallback(async (edits: AiEdit[]) => {
    if (editorMode !== 'edit') throw new Error('Stop Play mode before applying AI edits.')

    let nextObjects = objects.map((object) => ({ ...object }))
    let nextTitle = gameTitle
    let nextDuration = duration
    let nextGoal = goalCount
    let nextScript = script
    let scriptChanged = false
    let collectionCountChanged = false
    let playerCountChanged = false

    const resolveTarget = (target: string) => {
      const matches = nextObjects.filter((object) =>
        object.id === target || object.name.toLocaleLowerCase() === target.toLocaleLowerCase())
      if (matches.length !== 1) {
        throw new Error(matches.length ? `Object target "${target}" is ambiguous` : `Object "${target}" was not found`)
      }
      return matches[0]
    }

    for (const edit of edits) {
      switch (edit.action) {
        case 'set_game_title':
          nextTitle = edit.value
          break
        case 'set_duration':
          nextDuration = edit.value
          break
        case 'set_goal':
          nextGoal = edit.value
          collectionCountChanged = true
          break
        case 'add_sprite':
          nextObjects.push({
            id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `ai-${Date.now()}-${nextObjects.length}`,
            name: edit.name,
            kind: 'Sprite',
            position: edit.position,
            visible: true,
            color: edit.color,
            role: edit.role,
          })
          if (edit.role === 'collectible') collectionCountChanged = true
          if (edit.role === 'player') playerCountChanged = true
          break
        case 'move_object':
          resolveTarget(edit.target).position = edit.position
          break
        case 'rename_object':
          resolveTarget(edit.target).name = edit.value
          break
        case 'set_color': {
          const target = resolveTarget(edit.target)
          if (target.kind !== 'Sprite') throw new Error(`"${target.name}" is not a sprite`)
          target.color = edit.value
          break
        }
        case 'set_role': {
          const target = resolveTarget(edit.target)
          if (target.kind !== 'Sprite') throw new Error(`"${target.name}" is not a sprite`)
          if (target.role === 'collectible' || edit.value === 'collectible') collectionCountChanged = true
          if (target.role === 'player' || edit.value === 'player') playerCountChanged = true
          target.role = edit.value
          break
        }
        case 'set_visibility': {
          const target = resolveTarget(edit.target)
          if (target.role === 'collectible' && target.visible !== edit.value) collectionCountChanged = true
          target.visible = edit.value
          break
        }
        case 'rotate_object':
          resolveTarget(edit.target).rotation = edit.rotation
          break
        case 'scale_object':
          resolveTarget(edit.target).scale = edit.scale
          break
        case 'delete_object': {
          const target = resolveTarget(edit.target)
          if (target.role === 'collectible') collectionCountChanged = true
          if (target.role === 'player') playerCountChanged = true
          nextObjects = nextObjects.filter((object) => object.id !== target.id)
          break
        }
        case 'set_player_script':
          nextScript = edit.value
          scriptChanged = true
          break
      }
    }

    const players = nextObjects.filter((object) => isRenderableObject(object) && object.role === 'player')
    if (playerCountChanged && (players.length > 1 || objects.some((object) => object.role === 'player') && !players.length)) {
      throw new Error('The game must keep exactly one player sprite after these edits.')
    }
    const collectibleCount = nextObjects.filter((object) =>
      isRenderableObject(object) && object.role === 'collectible' && object.visible).length
    if (collectionCountChanged && nextGoal > collectibleCount) {
      throw new Error(`The goal is ${nextGoal}, but the edited scene has only ${collectibleCount} visible collectibles.`)
    }

    if (scriptChanged) {
      const worker = await createPlayerScriptWorker(nextScript, projectDimension)
      worker.terminate()
    }

    setObjects(nextObjects)
    setGameTitle(nextTitle)
    setDuration(nextDuration)
    setGoalCount(nextGoal)
    if (scriptChanged) {
      setScript(nextScript)
      setCompiledScript(nextScript)
      setScriptStatus('AI changes compiled successfully')
    }
    if (!nextObjects.some((object) => object.id === selectedId)) {
      setSelectedId(players[0]?.id ?? nextObjects[0]?.id ?? '')
    }
    addLine(`Applied ${edits.length} AI edit${edits.length === 1 ? '' : 's'}`)
  }, [addLine, duration, editorMode, gameTitle, goalCount, objects, projectDimension, script, selectedId])

  const createObject = (kind: SceneObject['kind'] = 'Empty', role?: SceneObject['role']) => {
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `object-${Date.now()}`
    const index = objects.length
    setObjects((current) => [
      ...current,
      {
        id,
        name: isRenderableObject({ kind })
          ? (role === 'player' ? 'Player' : role === 'collectible' ? 'Collectible' : kind)
          : `New ${kind}`,
        kind,
        position: projectDimension === '3D'
          ? [((index % 4) - 1.5) * 2, 0, Math.floor(index / 4) * 2]
          : [((index % 4) - 1.5) * 2, (index % 3 - 1) * 2, 0],
        visible: true,
        color: role === 'collectible' ? '#f7e04b' : role === 'player' ? '#19d3f0' : '#7a5cf0',
        role,
      },
    ])
    setSelectedId(id)
    setCreateMenuOpen(false)
    addLine(`Created ${kind === 'Sprite' ? role ?? 'Sprite' : kind}`)
  }

  const removeSelected = () => {
    if (objects.length === 1) return
    setObjects((current) => current.filter((object) => object.id !== selectedId))
    setSelectedId(objects.find((object) => object.id !== selectedId)?.id ?? 'camera')
    addLine(`Deleted ${selected?.name ?? 'object'}`)
  }

  const duplicateSelected = () => {
    if (!selected) return
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `object-${Date.now()}`
    setObjects((current) => [...current, {
      ...selected,
      id,
      name: `${selected.name} Copy`,
      position: [selected.position[0] + 0.75, selected.position[1] + 0.5, selected.position[2]],
    }])
    setSelectedId(id)
    setMenuOpen(null)
    addLine(`Duplicated ${selected.name}`)
  }

  const exportGame = async (format: 'html5' | 'electron' = 'html5') => {
    let snapshot: string | null
    try {
      snapshot = await buildCurrentGameSnapshot()
    } catch (error) {
      addLine(error instanceof Error ? `Game export failed: ${error.message}` : 'Game export failed')
      return
    }
    const project: VeyraProject = {
      id: projectId,
      name: projectName,
      objects,
      script,
      updatedAt: new Date().toISOString(),
      ownerId: firebaseUserId ?? undefined,
      title: gameTitle,
      duration,
      goalCount,
      dimension: projectDimension,
      sourceLanguage,
      languageSources,
      blocks,
      scriptFiles,
      assets: projectAssets,
      entryScriptFileId: entryScriptFileId ?? undefined,
      ...(snapshot !== null ? { gameCode: snapshot } : {}),
    }
    try {
      if (format === 'electron') {
        await downloadElectronProject(project)
        addLine('Electron project export downloaded')
      } else {
        await downloadStandaloneGame(project)
        addLine('Standalone HTML5 export downloaded')
      }
    } catch (error) {
      addLine(error instanceof Error ? `Game export failed: ${error.message}` : 'Game export failed')
    }
  }

  const signInGuest = async () => {
    try {
      const user = await signInFirebaseGuest()
      if (user) {
        setCloudError('')
        addLine(`Signed in to Firebase as guest ${user.uid.slice(0, 8)}…`)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Firebase sign-in failed'
      setCloudError(message)
      setPublishMessage(message)
      addLine(message)
    }
  }

  const signInAccount = async (email: string, password: string): Promise<boolean> => {
    try {
      const user = await signInFirebaseAccount(email, password)
      setCloudError('')
      addLine(`Signed in to Firebase as ${user.email ?? user.uid}`)
      return true
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
      const message = code === 'auth/operation-not-allowed'
        ? 'Email/password sign-in is disabled. Enable it in Firebase Authentication settings.'
        : error instanceof Error ? error.message : 'Firebase sign-in failed'
      setCloudError(message)
      addLine(message)
      return false
    }
  }

  const createAccount = async (email: string, password: string): Promise<boolean> => {
    try {
      const user = await createFirebaseAccount(email, password)
      setCloudError('')
      addLine(user.isAnonymous
        ? `Linked Firebase account ${user.email ?? email}`
        : `Created Firebase account ${user.email ?? email}`)
      return true
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
      const message = code === 'auth/operation-not-allowed'
        ? 'Email/password sign-in is disabled. Enable it in Firebase Authentication settings.'
        : code === 'auth/email-already-in-use' || code === 'auth/credential-already-in-use'
          ? 'This email already has a Firebase account. Sign out and sign in to that account; games from a separate guest account are not transferred automatically.'
          : error instanceof Error ? error.message : 'Firebase account creation failed'
      setCloudError(message)
      addLine(message)
      return false
    }
  }

  const signOut = async () => {
    try {
      await signOutFirebase()
      setCloudError('')
      addLine('Signed out of Firebase')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Firebase sign-out failed'
      setCloudError(message)
      setPublishMessage(message)
      addLine(message)
    }
  }

  const uploadAsset = async (file: File) => {
    try {
      const uploaded = await uploadFirebaseAsset(projectId, file)
      setUploadedAssets((current) => [...current, uploaded])
      addLine(`Uploaded ${uploaded.name} to Firebase Storage`)
    } catch (error) {
      addLine(error instanceof Error ? error.message : 'Asset upload failed')
    }
  }

  const importProjectAssets = async (files: File[]) => {
    try {
      const imported = await Promise.all(files.map(async (file): Promise<ProjectAsset> => ({
        id: createFileId('asset'),
        name: file.name,
        type: file.type || 'application/octet-stream',
        size: file.size,
        dataUrl: await readFileAsDataUrl(file),
      })))
      setProjectAssets((current) => [...current, ...imported])
      addLine(`Imported ${imported.length} file${imported.length === 1 ? '' : 's'} into project assets`)
    } catch (error) {
      addLine(error instanceof Error ? `File import failed: ${error.message}` : 'File import failed')
    }
  }

  const importSourceFiles = async (files: File[]) => {
    try {
      const imported: GameScriptFile[] = []
      const usedPaths = new Set(scriptFiles.map((file) => file.path.toLocaleLowerCase()))
      const hasEntry = new Set(scriptFiles.filter((file) => file.isEntry).map((file) => file.language))
      for (const file of files) {
        const language = scriptLanguageForFileName(file.name)
        if (!language) continue

        const baseName = file.name.replace(/[\\/]/g, '-').replace(/[^\w.-]/g, '-')
        const lastDot = baseName.lastIndexOf('.')
        const stem = lastDot > 0 ? baseName.slice(0, lastDot) : baseName
        const extension = lastDot > 0 ? baseName.slice(lastDot) : `.${scriptFileExtension(language)}`
        let path = `src/${stem}${extension}`
        let suffix = 2
        while (usedPaths.has(path.toLocaleLowerCase())) {
          path = `src/${stem}-${suffix}${extension}`
          suffix += 1
        }
        usedPaths.add(path.toLocaleLowerCase())
        const isEntry = !hasEntry.has(language)
        hasEntry.add(language)
        imported.push({
          id: createFileId('source'),
          path,
          language,
          content: await file.text(),
          isEntry,
        })
      }

      if (!imported.length) {
        addLine('No supported source files were selected. Use .js/.mjs, .py, .c, .cs, .cc/.cpp/.cxx, or .h/.hpp files.')
        return
      }

      setScriptFiles((current) => [...current, ...imported])
      setSourceLanguage(imported[0].language)
      setActiveScriptFileId(imported[0].id)
      const entryFile = imported.find((file) => file.language === imported[0].language && file.isEntry) ??
        scriptFiles.find((file) => file.language === imported[0].language && file.isEntry)
      if (entryFile) setEntryScriptFileId(entryFile.id)
      setScriptFileError('')
      setPreviewDocument(null)
      setViewMode('Code')
      addLine(`Imported ${imported.length} source file${imported.length === 1 ? '' : 's'} as editable modules`)
    } catch (error) {
      addLine(error instanceof Error ? `Source import failed: ${error.message}` : 'Source import failed')
    }
  }

  const newProject = (dimension: ProjectDimension = '2D') => {
    projectReadyRef.current = true
    const newId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `project-${Date.now()}`
    setProjectId(newId)
    setProjectDimension(dimension)
    setProjectName('Untitled Game')
    setGameTitle('Untitled Game')
    setObjects([{
      id: 'camera', name: 'Main Camera', kind: 'Camera',
      position: dimension === '3D' ? [0, 3, 10] : [0, 2, 16], visible: true,
    }])
    setSelectedId('camera')
    setDuration(0)
    setGoalCount(0)
    setScript(starterScript)
    setCompiledScript(starterScript)
    setScriptStatus('Compiled')
    setBehaviorStatus('')
    setGameCode(null)
    setHtmlSource(blankGameCode)
    setSourceLanguage('JavaScript')
    setLanguageSources({})
    setBlocks([])
    const starterFile = createScriptFile('JavaScript')
    setScriptFiles([starterFile])
    setProjectAssets([])
    setActiveScriptFileId(starterFile.id)
    setEntryScriptFileId(starterFile.id)
    setScriptFileError('')
    setTypescriptOutput('')
    setCompilerError('')
    setPreviewDocument(null)
    stopRun()
    setViewMode(dimension === '3D' ? 'Scene' : 'Code')
    addLine(`Created a new ${dimension} project`)
  }

  const openProject = async (id: string) => {
    try {
      const project = await loadProject(id)
      if (!project) {
        setHubError('Project could not be found')
        addLine('Project could not be found')
        return
      }
      if (project.assets !== undefined && (!Array.isArray(project.assets) || !project.assets.every(isProjectAsset))) {
        throw new Error('Project has invalid assets')
      }
      setProjectId(project.id)
      projectReadyRef.current = true
      setProjectName(project.name)
      setProjectDimension(project.dimension ?? '2D')
      setGameTitle(project.title ?? project.name)
      setObjects(normalizeSceneObjects(project.objects))
      setScript(project.script)
      setCompiledScript(project.script)
      setScriptStatus('Compiled')
      setDuration(project.duration ?? 45)
      setGoalCount(project.goalCount ?? 1)
      setGameCode(project.gameCode ?? null)
      const loadedLanguage = isGameSourceLanguage(project.sourceLanguage) ? project.sourceLanguage : 'JavaScript/HTML'
      setSourceLanguage(loadedLanguage)
      setHtmlSource(loadedLanguage === 'JavaScript/HTML' ? project.gameCode ?? blankGameCode : blankGameCode)
      setLanguageSources(project.languageSources ?? {})
      const loadedFiles = restoreScriptFiles(project, loadedLanguage)
      const entryFileId = getEntryScriptFileId(project, loadedFiles, loadedLanguage)
      setScriptFiles(loadedFiles)
      setProjectAssets(project.assets ?? [])
      setActiveScriptFileId(entryFileId)
      setEntryScriptFileId(entryFileId)
      setScriptFileError('')
      setBlocks(project.blocks ?? [])
      setTypescriptOutput('')
      setCompilerError('')
      setPreviewDocument(null)
      setSelectedId(project.objects[0]?.id ?? '')
      setMenuOpen(null)
      stopRun()
      setViewMode(project.gameCode !== undefined || loadedLanguage !== 'JavaScript/HTML' ? 'Code' : 'Scene')
      setHubError('')
      setAppScreen('editor')
      addLine(`Opened ${project.name}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Open failed'
      setHubError(message)
      addLine(`Open failed: ${message}`)
    }
  }

  const importProjectFile = async (file: File) => {
    try {
      const project = JSON.parse(await file.text()) as VeyraProject
      if (!project.id || !Array.isArray(project.objects) || typeof project.name !== 'string') {
        throw new Error('File is not a valid Veyra project')
      }
      if (project.sourceLanguage !== undefined && !isGameSourceLanguage(project.sourceLanguage)) {
        throw new Error('Project has an unsupported source language')
      }
      if (project.languageSources !== undefined && !isLanguageSources(project.languageSources)) {
        throw new Error('Project has invalid language source data')
      }
      if (project.scriptFiles !== undefined && (!Array.isArray(project.scriptFiles) || !project.scriptFiles.every(isGameScriptFile))) {
        throw new Error('Project has invalid source files')
      }
      if (project.assets !== undefined && (
        !Array.isArray(project.assets) ||
        !project.assets.every((asset) => isProjectAsset(asset) && typeof asset.dataUrl === 'string')
      )) {
        throw new Error('Project has invalid assets')
      }
      if (project.blocks !== undefined && (!Array.isArray(project.blocks) || !project.blocks.every(isGameBlock))) {
        throw new Error('Project has invalid block data')
      }
      setProjectId(project.id)
      projectReadyRef.current = true
      setProjectName(project.name)
      setProjectDimension(project.dimension ?? '2D')
      setGameTitle(project.title ?? project.name)
      setObjects(normalizeSceneObjects(project.objects))
      setScript(project.script ?? '')
      setCompiledScript(project.script ?? '')
      setScriptStatus('Imported')
      setDuration(project.duration ?? 45)
      setGoalCount(project.goalCount ?? 1)
      setGameCode(project.gameCode ?? null)
      const loadedLanguage = isGameSourceLanguage(project.sourceLanguage) ? project.sourceLanguage : 'JavaScript/HTML'
      setSourceLanguage(loadedLanguage)
      setHtmlSource(loadedLanguage === 'JavaScript/HTML' ? project.gameCode ?? blankGameCode : blankGameCode)
      setLanguageSources(project.languageSources ?? {})
      const loadedFiles = restoreScriptFiles(project, loadedLanguage)
      const entryFileId = getEntryScriptFileId(project, loadedFiles, loadedLanguage)
      setScriptFiles(loadedFiles)
      setProjectAssets(project.assets ?? [])
      setActiveScriptFileId(entryFileId)
      setEntryScriptFileId(entryFileId)
      setScriptFileError('')
      setBlocks(project.blocks ?? [])
      setTypescriptOutput('')
      setCompilerError('')
      setPreviewDocument(null)
      setSelectedId(project.objects[0]?.id ?? '')
      setViewMode(project.gameCode !== undefined || loadedLanguage !== 'JavaScript/HTML' ? 'Code' : 'Scene')
      setAppScreen('editor')
      setMenuOpen(null)
      addLine(`Imported ${project.name}`)
    } catch (error) {
      addLine(error instanceof Error ? `Import failed: ${error.message}` : 'Import failed')
    }
  }

  const exportProjectFile = async () => {
    let snapshot: string | null
    try {
      snapshot = await buildCurrentGameSnapshot()
    } catch (error) {
      addLine(error instanceof Error ? `Project export failed: ${error.message}` : 'Project export failed')
      return
    }
    const project: VeyraProject = {
      id: projectId, name: projectName, title: gameTitle, objects, script, assets: projectAssets,
      ...(snapshot !== null ? { gameCode: snapshot } : {}),
      sourceLanguage, languageSources, blocks, scriptFiles,
      entryScriptFileId: entryScriptFileId ?? undefined,
      duration, goalCount, dimension: projectDimension, updatedAt: new Date().toISOString(),
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${projectName.replace(/[^a-z0-9-_]/gi, '-')}.veyra.json`
    link.click()
    URL.revokeObjectURL(url)
    addLine('Project JSON exported')
  }

  const importSprite = async (file: File) => {
    try {
      if (!file.type.startsWith('image/')) {
        addLine('Choose an image file to import')
        return
      }

      const imageData = await readFileAsDataUrl(file)
      const id = createFileId('sprite')
      setObjects((current) => [...current, {
        id, name: file.name.replace(/\.[^.]+$/, ''), kind: 'Sprite',
        position: [0, 0, 0], visible: true, color: '#ffffff', role: 'decor', imageData,
      }])
      setSelectedId(id)
      addLine(`Imported image ${file.name}`)
    } catch (error) {
      addLine(error instanceof Error ? `Image import failed: ${error.message}` : 'Image import failed')
    }
  }

  const compileScript = async () => {
    try {
      const worker = await createPlayerScriptWorker(script, projectDimension)
      worker.terminate()
      setCompiledScript(script)
      setScriptStatus('Compiled successfully')
      addLine('Player script compiled in an isolated Web Worker')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Script compilation failed'
      setScriptStatus(`Error: ${message}`)
      addLine(`Script compile failed: ${message}`)
      setBottomTab('Console')
    }
  }

  const compileObjectBehavior = async () => {
    if (!selected?.behavior?.trim()) {
      setBehaviorStatus('Add a class that extends Script first')
      return
    }
    try {
      const worker = await createObjectScriptWorker(selected.behavior, {
        position: selected.position,
        rotation: selected.rotation ?? [0, 0, 0],
        scale: selected.scale ?? [1, 1, 1],
      }, projectDimension)
      worker.terminate()
      setBehaviorStatus('Compiled successfully')
      addLine(`${selected.name} behavior compiled in an isolated Web Worker`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Behavior compilation failed'
      setBehaviorStatus(`Error: ${message}`)
      addLine(`${selected.name} behavior compile failed: ${message}`)
      setBottomTab('Console')
    }
  }

  const runGameCode = async () => {
    try {
      const source = await buildCurrentGameSnapshot() ?? htmlSource
      setGameCode(source)
      setPreviewDocument(createSandboxedGameDocument(source))
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Game source compilation failed'
      setCompilerError(message)
      addLine(`Game source compilation failed: ${message}`)
      setBottomTab('Console')
    }
  }

  const publishCurrentProject = async () => {
    if (!firebaseUserId) {
      setPublishMessage('Sign in to Firebase before publishing.')
      return
    }
    setSaving(true)
    setPublishMessage('')
    try {
      const snapshot = await buildCurrentGameSnapshot()
      if (snapshot !== null) setGameCode(snapshot)
      const project: VeyraProject = {
        id: projectId,
        name: projectName,
        objects,
        script,
        updatedAt: new Date().toISOString(),
        ownerId: firebaseUserId,
        title: gameTitle,
        duration,
        goalCount,
        dimension: projectDimension,
        sourceLanguage,
        languageSources,
        blocks,
        scriptFiles,
        assets: projectAssets,
        entryScriptFileId: entryScriptFileId ?? undefined,
        ...(snapshot !== null ? { gameCode: snapshot } : {}),
      }
      await saveProject(project)
      setLocalProjects(await listLocalProjects())
      const link = await publishFirebaseProject(project)
      setPublishedLink(link)
      addLine('Project saved privately and published to Firebase')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Publishing failed'
      setPublishMessage(message)
      addLine(`Publish failed: ${message}`)
    } finally {
      setSaving(false)
    }
  }

  const copyPublishedLink = async () => {
    try {
      await navigator.clipboard.writeText(publishedLink)
      setPublishMessage('Share link copied')
    } catch (error) {
      setPublishMessage(error instanceof Error ? `Could not copy link: ${error.message}` : 'Could not copy link')
    }
  }

  const copyEmbedCode = async () => {
    try {
      await navigator.clipboard.writeText(createIframeEmbedCode(publishedLink))
      setPublishMessage('Embed code copied')
    } catch (error) {
      setPublishMessage(error instanceof Error ? `Could not copy embed code: ${error.message}` : 'Could not copy embed code')
    }
  }

  const goToHub = () => {
    if (publishedGameId) {
      window.history.replaceState(null, '', window.location.pathname)
    }
    setAppScreen('hub')
  }

  useEffect(() => {
    if (appScreen !== 'editor') return
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void save()
      } else if (event.key === 'Delete' && editorMode === 'edit') {
        removeSelected()
      } else if (event.code === 'Space' && editorMode !== 'edit' &&
        !(projectDimension === '3D' && runState === 'Running') &&
        !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) {
        event.preventDefault()
        togglePause()
      } else if (event.key === 'Escape') {
        setMenuOpen(null)
        setCreateMenuOpen(false)
        setAiOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [appScreen, editorMode, save, togglePause])

  if (appScreen === 'published' && publishedGameId) {
    return <PublishedGame id={publishedGameId} embedded={publishedGameEmbedded} onHome={goToHub} />
  }

  if (appScreen === 'hub') {
    return (
      <ProjectHub
        localProjects={localProjects}
        cloudProjects={cloudProjects}
        firebaseConfigured={isFirebaseConfigured()}
        firebaseUser={firebaseUser}
        localProjectsLoading={localProjectsLoading}
        cloudProjectsLoading={cloudProjectsLoading}
        localError={localProjectsError}
        cloudError={cloudError}
        actionError={hubError}
        onNew={(dimension) => {
          setHubError('')
          newProject(dimension)
          setAppScreen('editor')
        }}
        onOpen={(id) => {
          setHubError('')
          void openProject(id)
        }}
        onSignInAccount={signInAccount}
        onCreateAccount={createAccount}
        onSignInGuest={() => { void signInGuest() }}
        onSignOut={() => { void signOut() }}
      />
    )
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-group">
          <a className="back-link" href="../index.html" aria-label="Back to main site" title="Back to main site">← Back</a>
          <button className="back-link hub-link" onClick={goToHub}>Projects</button>
          <div className="brand"><img className="brand-mark" src={logoUrl} alt="" /><strong>VEYRA</strong></div>
        </div>
        <nav className="menu">
          <button onClick={() => setMenuOpen(menuOpen === 'File' ? null : 'File')}>File</button>
          <button onClick={() => setMenuOpen(menuOpen === 'Edit' ? null : 'Edit')}>Edit</button>
          <button onClick={() => setMenuOpen(menuOpen === 'View' ? null : 'View')}>View</button>
          <button onClick={() => setCreateMenuOpen((open) => !open)}>GameObject</button>
          <button onClick={() => localAssetInputRef.current?.click()}>Assets</button>
          <button onClick={() => setMenuOpen(menuOpen === 'Tools' ? null : 'Tools')}>Tools</button>
        </nav>
        {menuOpen && (
          <div className="top-menu">
            {menuOpen === 'File' && (
              <>
                <button onClick={() => { newProject(); setMenuOpen(null) }}>New project</button>
                <button onClick={() => { void save(); setMenuOpen(null) }}>Save project <kbd>Ctrl+S</kbd></button>
                <label className="menu-label">Open local project
                  <select value="" onChange={(event) => void openProject(event.target.value)}>
                    <option value="" disabled>{localProjects.length ? 'Select project…' : 'No saved projects'}</option>
                    {localProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                  </select>
                </label>
                <button onClick={() => projectInputRef.current?.click()}>Import project JSON</button>
                <button onClick={exportProjectFile}>Export project JSON</button>
                <button onClick={() => { void exportGame('electron'); setMenuOpen(null) }}>Export Electron app</button>
              </>
            )}
            {menuOpen === 'Edit' && (
              <>
                <button onClick={duplicateSelected} disabled={!selected}>Duplicate selected</button>
                <button onClick={() => { removeSelected(); setMenuOpen(null) }} disabled={objects.length <= 1}>Delete selected <kbd>Del</kbd></button>
              </>
            )}
            {menuOpen === 'View' && (
              <>
                <button onClick={() => { setViewMode('Scene'); setMenuOpen(null) }}>Scene view</button>
                <button onClick={() => { setViewMode('Game'); setMenuOpen(null) }}>Game preview</button>
                <button onClick={() => setShowGrid((value) => !value)}>{showGrid ? 'Hide grid' : 'Show grid'}</button>
              </>
            )}
            {menuOpen === 'Tools' && (['Move', 'Rotate', 'Scale'] as const).map((tool) => (
              <button key={tool} className={activeTool === tool ? 'chosen' : ''} onClick={() => { setActiveTool(tool); setMenuOpen(null) }}>{tool} tool</button>
            ))}
          </div>
        )}
        <div className="top-actions">
          <button className="icon-button" title="Pause" onClick={togglePause} disabled={editorMode === 'edit'}>
            {editorMode === 'paused' ? '▶' : 'Ⅱ'}
          </button>
          <button
            className="play-button"
            onClick={viewMode === 'Code'
              ? previewDocument ? () => setPreviewDocument(null) : runGameCode
              : editorMode === 'edit' ? startRun : stopRun}
          >
            {viewMode === 'Code'
              ? previewDocument ? '■  Stop Code' : '▶  Run Code'
              : editorMode === 'edit' ? '▶  Play' : '■  Stop'}
          </button>
          <button className="icon-button" title="Save" onClick={save}>{saving ? '…' : '◎'}</button>
          {isFirebaseConfigured() ? (
            <button
              className="cloud-button"
              title={cloudStatus}
              onClick={firebaseUserId ? signOut : signInGuest}
            >
              {firebaseUserId ? 'Cloud ✓' : 'Cloud'}
            </button>
          ) : null}
          <button
            className="publish-button"
            title={firebaseUserId ? 'Save privately and publish a public game link' : 'Sign in to Firebase to publish'}
            onClick={() => firebaseUserId ? void publishCurrentProject() : void signInGuest()}
            disabled={!isFirebaseConfigured() || saving}
          >
            {saving ? '…' : 'Publish'}
          </button>
          <button className="ai-button" onClick={() => { setMenuOpen(null); setAiOpen(true) }}>AI Helper</button>
        </div>
      </header>

      <main className="workspace">
        <aside className="panel hierarchy">
          <div className="panel-heading">
            <span>Hierarchy</span>
            <button onClick={() => setCreateMenuOpen((open) => !open)}>+</button>
          </div>
          {createMenuOpen && (
            <div className="create-menu">
              <button onClick={() => createObject('Sprite', 'player')}>Player</button>
              <button onClick={() => createObject('Sprite', 'collectible')}>Collectible</button>
              <button onClick={() => createObject('Sprite', 'decor')}>Sprite</button>
              {projectDimension === '3D' && (
                <>
                  <button onClick={() => createObject('Cube', 'player')}>Player Cube</button>
                  <button onClick={() => createObject('Cube', 'collectible')}>Collectible Cube</button>
                  <button onClick={() => createObject('Cube')}>Cube</button>
                  <button onClick={() => createObject('Sphere')}>Sphere</button>
                  <button onClick={() => createObject('Cylinder')}>Cylinder</button>
                </>
              )}
              <button onClick={() => createObject('Script')}>Script</button>
              <button onClick={() => createObject('Camera')}>Camera</button>
              <button onClick={() => createObject('Light')}>Light</button>
              <button onClick={() => createObject('Empty')}>Empty</button>
            </div>
          )}
          <div className="scene-label">▾  Scene</div>
          <div className="object-list">
            {objects.map((object) => (
              <button
                key={object.id}
                className={`object-row ${selectedId === object.id ? 'selected' : ''}`}
                onClick={() => setSelectedId(object.id)}
              >
                <span className={`object-icon ${object.kind.toLowerCase()}`}>{object.kind === 'Sprite' ? '◆' : object.kind === 'Camera' ? '◉' : object.kind === 'Light' ? '☀' : object.kind === 'Script' ? 'TS' : '○'}</span>
                {object.name}
              </button>
            ))}
          </div>
        </aside>

        <section className="center-column">
          <div className="viewport-toolbar">
            <div className="mode-tabs">
              {(['Scene', 'Game', 'Code'] as const).map((mode) => (
                <button
                  key={mode}
                  className={viewMode === mode ? 'active' : ''}
                  disabled={mode === 'Code' && editorMode !== 'edit'}
                  onClick={() => setViewMode(mode)}
                >
                  {mode}
                </button>
              ))}
            </div>
            {viewMode !== 'Code' && (
              <div className="viewport-tools">
                {(['Move', 'Rotate', 'Scale'] as const).map((tool) => (
                  <button key={tool} title={`${tool} tool`} className={activeTool === tool ? 'active' : ''} onClick={() => setActiveTool(tool)}>
                    {tool === 'Move' ? '✥' : tool === 'Rotate' ? '⟳' : '□'}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="viewport">
            {viewMode !== 'Code' && <GameViewport
              runState={runState}
              onCollect={collect}
              onTime={updateTime}
              onEnd={endRun}
              onScriptError={reportScriptError}
              restartKey={restartKey}
              objects={objects}
              duration={duration}
              goalCount={goalCount}
              script={compiledScript}
              selectedId={selectedId}
              viewMode={viewMode === 'Scene' ? 'Scene' : 'Game'}
              activeTool={activeTool}
              onSelect={selectObject}
              onTransform={updateObject}
              showGrid={showGrid}
              dimension={projectDimension}
            />
            }
            {viewMode === 'Code' && (
              <GameCodeWorkspace
                language={sourceLanguage}
                source={activeSource}
                typescriptOutput={typescriptOutput}
                compilerError={compilerError}
                blocks={blocks}
                scriptFiles={scriptFiles.filter((file) => file.language === sourceLanguage)}
                activeScriptFileId={activeScriptFileId}
                entryScriptFileId={entryScriptFileId}
                scriptFileError={scriptFileError}
                previewDocument={previewDocument}
                onChange={changeLanguageSource}
                onLanguageChange={changeSourceLanguage}
                onBlocksChange={changeBlocks}
                onScriptFileSelect={selectScriptFile}
                onScriptFileCreate={createScriptModule}
                onScriptFileDelete={deleteScriptFile}
                onScriptFileRename={renameScriptFile}
                onScriptFileEntry={setScriptEntry}
                onRun={runGameCode}
                onStop={() => setPreviewDocument(null)}
                onError={reportScriptError}
              />
            )}

            {runState === 'Title' && viewMode === 'Game' && (
              <div className="game-screen title-screen">
                <div className="screen-kicker">Veyra Play Mode</div>
                <h1>{gameTitle}</h1>
                <p>
                  {goalCount > 0
                    ? `Collect ${goalCount} objects${duration > 0 ? ' before time runs out.' : '.'}`
                    : duration > 0
                      ? `Play for up to ${duration} seconds.`
                      : 'Your code and object behaviors define the game.'}
                </p>
                <button onClick={startRun}>Start run</button>
              </div>
            )}
            {viewMode !== 'Code' && (runState === 'Won' || runState === 'Lost') && (
              <div className="game-screen end-screen">
                <div className="screen-kicker">{runState === 'Won' ? 'Objective complete' : 'Run ended'}</div>
                <h1>{runState === 'Won' ? 'You Win' : 'Time Expired'}</h1>
                {(goalCount > 0 || duration > 0) && (
                  <p>
                    {goalCount > 0 ? `${count} / ${goalCount} objects` : ''}
                    {goalCount > 0 && duration > 0 ? ' · ' : ''}
                    {duration > 0 ? `${Math.max(0, time).toFixed(1)} seconds remaining` : ''}
                  </p>
                )}
                <button onClick={startRun}>Restart</button>
              </div>
            )}
            {viewMode !== 'Code' && runState === 'Paused' && (
              <div className="game-screen pause-screen">
                <h1>Paused</h1>
                <button onClick={resume}>Resume</button>
                <button className="secondary" onClick={startRun}>Restart</button>
                <button className="secondary" onClick={stopRun}>Quit to editor</button>
              </div>
            )}
            {viewMode !== 'Code' && runState === 'Running' && (
              <div className="game-hud">
                {goalCount > 0 && <div><span>Objects</span><strong>{count} / {goalCount}</strong></div>}
                {duration > 0 && <div><span>Time</span><strong>{Math.max(0, time).toFixed(1)}</strong></div>}
              </div>
            )}
          </div>

          <div className="bottom-panel">
            <div className="bottom-tabs">
              {(['Project', 'Console'] as const).map((tab) => (
                <button key={tab} className={bottomTab === tab ? 'active' : ''} onClick={() => setBottomTab(tab)}>{tab}</button>
              ))}
            </div>
            {bottomTab === 'Project' ? (
              <div className="assets-grid">
                <label className="asset-folder">📁 Scenes</label>
                <label className="asset-folder">📁 Scripts</label>
                <label className="asset-folder">📁 Assets</label>
                <button className="asset-folder" onClick={() => localAssetInputRef.current?.click()}>
                  Import any file
                </button>
                <input
                  ref={localAssetInputRef}
                  type="file"
                  multiple
                  hidden
                  onChange={(event) => {
                    const files = Array.from(event.target.files ?? [])
                    if (files.length) void importProjectAssets(files)
                    event.target.value = ''
                  }}
                />
                <button className="asset-folder" onClick={() => sourceInputRef.current?.click()}>
                  Import source
                </button>
                <input
                  ref={sourceInputRef}
                  type="file"
                  accept=".js,.mjs,.py,.c,.cs,.cc,.cpp,.cxx,.h,.hpp"
                  multiple
                  hidden
                  onChange={(event) => {
                    const files = Array.from(event.target.files ?? [])
                    if (files.length) void importSourceFiles(files)
                    event.target.value = ''
                  }}
                />
                <button className="asset-folder" onClick={() => assetInputRef.current?.click()} disabled={!firebaseUserId}>
                  Upload to Firebase
                </button>
                <input
                  ref={assetInputRef}
                  type="file"
                  multiple
                  hidden
                  onChange={(event) => {
                    const files = Array.from(event.target.files ?? [])
                    for (const file of files) void uploadAsset(file)
                    event.target.value = ''
                  }}
                />
                <button className="asset-folder" onClick={() => spriteInputRef.current?.click()}>
                  Import image
                </button>
                <input
                  ref={spriteInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) void importSprite(file)
                    event.target.value = ''
                  }}
                />
                <input
                  ref={projectInputRef}
                  type="file"
                  accept=".json,.veyra.json,application/json"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) void importProjectFile(file)
                    event.target.value = ''
                  }}
                />
                {projectAssets.map((asset) => (
                  <a className="asset-card" key={asset.id} href={asset.dataUrl} download={asset.name}>
                    <span>{asset.name.split('.').pop()?.slice(0, 3).toUpperCase() ?? 'FILE'}</span>
                    <b title={asset.name}>{asset.name}</b>
                    <small>{formatAssetSize(asset.size)}</small>
                  </a>
                ))}
                {uploadedAssets.map((asset) => (
                  <a className="asset-card" key={asset.url} href={asset.url} target="_blank" rel="noreferrer">
                    <span>FX</span><b>{asset.name}</b>
                  </a>
                ))}
                <label className="asset-card"><span>JS</span><b>Game.html</b></label>
              </div>
            ) : (
              <div className="console-lines">
                {consoleLines.map((line, index) => <div key={index}>{line}</div>)}
              </div>
            )}
          </div>
        </section>

        <aside className="panel inspector">
          <div className="panel-heading"><span>Inspector</span><button onClick={removeSelected}>⋮</button></div>
          <section className="inspector-section project-settings">
            <h3>Game Settings <span>⌃</span></h3>
            <label>Project <input value={projectName} onChange={(event) => setProjectName(event.target.value)} /></label>
            <label>Title <input value={gameTitle} onChange={(event) => setGameTitle(event.target.value)} /></label>
            <label>Timer (0 = none) <input type="number" min="0" max="600" value={duration} onChange={(event) => setDuration(Math.max(0, Number(event.target.value) || 0))} /></label>
            <label>Goal (0 = none) <input type="number" min="0" max="100" value={goalCount} onChange={(event) => setGoalCount(Math.max(0, Number(event.target.value) || 0))} /></label>
          </section>
          {selected && (
            <>
              <div className="inspector-name">
                <span className="enabled-dot" />
                <input value={selected.name} onChange={(event) => setObjects((current) => current.map((object) => object.id === selected.id ? { ...object, name: event.target.value } : object))} />
              </div>
              <section className="inspector-section">
                <h3>Transform <span>⌃</span></h3>
                {(['position', 'rotation', 'scale'] as const).map((field) => {
                  const value = selected[field] ?? (field === 'scale' ? [1, 1, 1] : [0, 0, 0])
                  return (
                    <div className="transform-field" key={field}>
                      <span>{field}</span>
                      <div className="vector-row">
                        {(['X', 'Y', 'Z'] as const).map((axis, axisIndex) => (
                          [
                            <b key={`${field}-${axis}`}>{axis}</b>,
                            <input
                              key={`${field}-value-${axis}`}
                              type="number"
                              step={field === 'rotation' ? 5 : 0.1}
                              value={value[axisIndex]}
                              onChange={(event) => {
                                const next: [number, number, number] = [...value]
                                next[axisIndex] = Number(event.target.value) || 0
                                updateObject(selected.id, { [field]: next })
                              }}
                            />,
                          ]
                        ))}
                      </div>
                    </div>
                  )
                })}
              </section>
              <section className="inspector-section">
                <h3>{selected.kind === 'Script' ? 'Player Controller' : 'Renderer'} <span>⌃</span></h3>
                {selected.kind === 'Script' ? (
                  <div>
                    <textarea
                      className="script-editor"
                      value={script}
                      onChange={(event) => {
                        setScript(event.target.value)
                        setScriptStatus('Modified · compile to apply')
                      }}
                      spellCheck={false}
                    />
                    <button className="compile-button" onClick={compileScript}>Compile Script</button>
                    <div className={`script-status ${scriptStatus.startsWith('Error') ? 'error' : ''}`}>{scriptStatus}</div>
                  </div>
                ) : (
                  <>
                    <label>Color <input type="color" value={selected.color ?? '#19d3f0'} onChange={(event) => setObjects((current) => current.map((object) => object.id === selected.id ? { ...object, color: event.target.value } : object))} /></label>
                    <label>Visible <input type="checkbox" checked={selected.visible} onChange={(event) => setObjects((current) => current.map((object) => object.id === selected.id ? { ...object, visible: event.target.checked } : object))} /></label>
                  </>
                )}
              </section>
              {selected.kind !== 'Script' && (
                <section className="inspector-section">
                  <h3>Object Behavior <span>⌃</span></h3>
                  <p className="behavior-help">Use update(deltaTime) to change this object's position, rotation, or scale. Input.axis("Horizontal") and Input.axis("Vertical") read WASD or arrow keys; in 3D, Input.axis("Altitude") reads Space/Shift.</p>
                  <textarea
                    className="script-editor"
                    aria-label={`${selected.name} behavior code`}
                    value={selected.behavior ?? ''}
                    placeholder={`class Spin extends Script {
  update(deltaTime) {
    this.rotation.z += deltaTime;
  }
}`}
                    onChange={(event) => {
                      const behavior = event.target.value
                      setObjects((current) => current.map((object) => object.id === selected.id ? { ...object, behavior } : object))
                      setBehaviorStatus('Modified · compile to apply')
                    }}
                    spellCheck={false}
                  />
                  <button className="compile-button" onClick={() => void compileObjectBehavior()}>Compile Behavior</button>
                  {behaviorStatus && <div className={`script-status ${behaviorStatus.startsWith('Error') ? 'error' : ''}`}>{behaviorStatus}</div>}
                </section>
              )}
            </>
          )}
        </aside>
      </main>

      {aiOpen && (
        <div className="ai-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setAiOpen(false)
        }}>
          <LocalAiAssistant
            title={gameTitle}
            duration={duration}
            goalCount={goalCount}
            objects={objects}
            script={script}
            onApply={applyAiEdits}
            onClose={() => setAiOpen(false)}
          />
        </div>
      )}

      {publishedLink && (
        <div className="publish-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            setPublishedLink('')
            setPublishMessage('')
          }
        }}>
          <section className="publish-dialog" role="dialog" aria-modal="true" aria-labelledby="publish-title">
            <button className="publish-close" onClick={() => { setPublishedLink(''); setPublishMessage('') }} aria-label="Close">×</button>
            <span className="screen-kicker">Live on Veyra</span>
            <h2 id="publish-title">Your game is published</h2>
            <p>Anyone with this link can play your game. Use the embed code to add it to another website.</p>
            <input aria-label="Public game link" readOnly value={publishedLink} onFocus={(event) => event.currentTarget.select()} />
            <div className="publish-actions">
              <button onClick={() => void copyPublishedLink()}>Copy link</button>
              <a href={publishedLink} target="_blank" rel="noreferrer">Open game</a>
            </div>
            <label className="embed-code-field">
              <span>Embed code</span>
              <textarea
                aria-label="Game iframe embed code"
                readOnly
                rows={3}
                value={createIframeEmbedCode(publishedLink)}
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
            <div className="publish-actions">
              <button onClick={() => void copyEmbedCode()}>Copy embed code</button>
            </div>
            {publishMessage && <small>{publishMessage}</small>}
          </section>
        </div>
      )}

      {publishMessage && !publishedLink && (
        <div className="publish-toast" role="status">
          <span>{publishMessage}</span>
          <button onClick={() => setPublishMessage('')} aria-label="Dismiss">×</button>
        </div>
      )}

      <footer className="statusbar">
        <div><span className="status-dot" /> WebGL2 ready · Rapier WASM ready · {cloudStatus}</div>
        <div>{projectName} · {projectDimension} · {viewMode === 'Code' ? 'Code game' : 'Scene project'} · <button onClick={() => void exportGame()}>Export HTML5</button></div>
      </footer>
    </div>
  )
}
