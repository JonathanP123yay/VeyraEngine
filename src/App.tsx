import { useCallback, useEffect, useRef, useState } from 'react'
import GameViewport from './components/GameViewport'
import { downloadStandaloneGame } from './lib/export'
import { loadProject, saveProject } from './lib/storage'
import type { EditorMode, RunState, SceneObject, VeyraProject } from './types'
import {
  isFirebaseConfigured,
  signInFirebaseGuest,
  signOutFirebase,
  subscribeToFirebaseAuth,
  uploadFirebaseAsset,
} from './lib/firebase'

const initialObjects: SceneObject[] = [
  { id: 'camera', name: 'Main Camera', kind: 'Camera', position: [0, 2, 16], visible: true },
  { id: 'player', name: 'Signal Scout', kind: 'Sprite', position: [0, 0, 0], visible: true, color: '#19d3f0', role: 'player' },
  { id: 'light', name: 'Sun Light', kind: 'Light', position: [-4, 8, 8], visible: true },
  { id: 'controller', name: 'Player Controller', kind: 'Script', position: [0, 0, 0], visible: true },
  { id: 'crystal-1', name: 'Crystal 1', kind: 'Sprite', position: [-5.8, 1.6, 0], visible: true, color: '#f7e04b', role: 'collectible' },
  { id: 'crystal-2', name: 'Crystal 2', kind: 'Sprite', position: [-3.2, -1.8, 0], visible: true, color: '#f7e04b', role: 'collectible' },
  { id: 'crystal-3', name: 'Crystal 3', kind: 'Sprite', position: [0.4, 2.4, 0], visible: true, color: '#f7e04b', role: 'collectible' },
  { id: 'crystal-4', name: 'Crystal 4', kind: 'Sprite', position: [3.7, -1.2, 0], visible: true, color: '#f7e04b', role: 'collectible' },
  { id: 'crystal-5', name: 'Crystal 5', kind: 'Sprite', position: [6.0, 1.8, 0], visible: true, color: '#f7e04b', role: 'collectible' },
]

export default function App() {
  const [objects, setObjects] = useState(initialObjects)
  const [selectedId, setSelectedId] = useState('player')
  const [editorMode, setEditorMode] = useState<EditorMode>('edit')
  const [runState, setRunState] = useState<RunState>('Title')
  const [count, setCount] = useState(0)
  const [time, setTime] = useState(45)
  const [restartKey, setRestartKey] = useState(0)
  const [bottomTab, setBottomTab] = useState<'Project' | 'Console'>('Project')
  const [script, setScript] = useState(`class Player extends Script {
  speed = 7;

  update(deltaTime) {
    this.move(Input.axis("Horizontal"), deltaTime);
  }
}`)
  const [consoleLines, setConsoleLines] = useState([
    'Veyra runtime initialized',
    'Renderer: WebGL2',
    'Physics: Rapier WASM',
  ])
  const [projectName, setProjectName] = useState('Signal Scout')
  const [gameTitle, setGameTitle] = useState('Signal Scout')
  const [goalCount, setGoalCount] = useState(5)
  const [duration, setDuration] = useState(45)
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [firebaseUserId, setFirebaseUserId] = useState<string | null>(null)
  const [cloudStatus, setCloudStatus] = useState(isFirebaseConfigured() ? 'Not signed in' : 'Local only')
  const [uploadedAssets, setUploadedAssets] = useState<{ name: string; url: string }[]>([])
  const assetInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    loadProject('signal-scout').then((project) => {
      if (project) {
        setProjectName(project.name)
        setObjects(project.objects ?? initialObjects)
        setGameTitle(project.title ?? project.name)
        setDuration(project.duration ?? 45)
        setGoalCount(project.goalCount ?? 5)
        setScript(project.script ?? script)
      }
    })
  }, [])

  useEffect(() => subscribeToFirebaseAuth((user) => {
    setFirebaseUserId(user?.uid ?? null)
    setCloudStatus(user ? `Cloud: ${user.uid.slice(0, 8)}…` : isFirebaseConfigured() ? 'Not signed in' : 'Local only')
  }), [])

  const selected = objects.find((object) => object.id === selectedId) ?? objects[0]

  const addLine = useCallback((line: string) => {
    setConsoleLines((lines) => [...lines.slice(-49), `${new Date().toLocaleTimeString()}  ${line}`])
  }, [])

  const save = useCallback(async () => {
    setSaving(true)
    const project: VeyraProject = {
      id: 'signal-scout',
      name: projectName,
      objects,
      script,
      updatedAt: new Date().toISOString(),
      ownerId: firebaseUserId ?? undefined,
      title: gameTitle,
      duration,
      goalCount,
    }
    await saveProject(project)
    addLine(firebaseUserId ? 'Project saved locally and to Firebase' : 'Project saved to IndexedDB')
    setTimeout(() => setSaving(false), 350)
  }, [addLine, firebaseUserId, objects, projectName, script, gameTitle, duration, goalCount])

  const startRun = () => {
    setRestartKey((key) => key + 1)
    setCount(0)
    setTime(duration)
    setRunState('Running')
    setEditorMode('play')
    addLine('Play mode started')
  }

  const stopRun = () => {
    setEditorMode('edit')
    setRunState('Title')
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

  const createObject = (kind: SceneObject['kind'] = 'Empty', role?: SceneObject['role']) => {
    const id = `object-${objects.length + 1}`
    const index = objects.length
    setObjects((current) => [
      ...current,
      {
        id,
        name: kind === 'Sprite' ? (role === 'player' ? 'Player' : role === 'collectible' ? 'Collectible' : 'Sprite') : `New ${kind}`,
        kind,
        position: [((index % 4) - 1.5) * 2, (index % 3 - 1) * 2, 0],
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
  }

  const exportGame = async () => {
    const project: VeyraProject = {
      id: 'signal-scout',
      name: projectName,
      objects,
      script,
      updatedAt: new Date().toISOString(),
      ownerId: firebaseUserId ?? undefined,
      title: gameTitle,
      duration,
      goalCount,
    }
    await downloadStandaloneGame(project)
    addLine('Standalone HTML5 export downloaded')
  }

  const signIn = async () => {
    const user = await signInFirebaseGuest()
    if (user) addLine(`Signed in to Firebase as guest ${user.uid.slice(0, 8)}…`)
  }

  const signOut = async () => {
    await signOutFirebase()
    addLine('Signed out of Firebase')
  }

  const uploadAsset = async (file: File) => {
    try {
      const uploaded = await uploadFirebaseAsset('signal-scout', file)
      setUploadedAssets((current) => [...current, uploaded])
      addLine(`Uploaded ${uploaded.name} to Firebase Storage`)
    } catch (error) {
      addLine(error instanceof Error ? error.message : 'Asset upload failed')
    }
  }

  const newProject = () => {
    setProjectName('Untitled Game')
    setGameTitle('Untitled Game')
    setObjects([
      { id: 'camera', name: 'Main Camera', kind: 'Camera', position: [0, 2, 16], visible: true },
      { id: 'player', name: 'Player', kind: 'Sprite', position: [0, 0, 0], visible: true, color: '#19d3f0', role: 'player' },
    ])
    setSelectedId('player')
    setDuration(45)
    setGoalCount(5)
    setScript(`class Player extends Script {
  speed = 7;

  update(deltaTime) {
    this.move(Input.axis("Horizontal"), deltaTime);
  }
}`)
    stopRun()
    addLine('Created a new blank project')
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">V</span><strong>VEYRA</strong></div>
        <nav className="menu">
          <button onClick={newProject}>File</button>
          <button>Edit</button>
          <button>View</button>
          <button onClick={() => setCreateMenuOpen((open) => !open)}>GameObject</button>
          <button>Assets</button>
          <button>Tools</button>
        </nav>
        <div className="top-actions">
          <button className="icon-button" title="Pause" onClick={togglePause} disabled={editorMode === 'edit'}>
            {editorMode === 'paused' ? '▶' : 'Ⅱ'}
          </button>
          <button className="play-button" onClick={editorMode === 'edit' ? startRun : stopRun}>
            {editorMode === 'edit' ? '▶  Play' : '■  Stop'}
          </button>
          <button className="icon-button" title="Save" onClick={save}>{saving ? '…' : '◎'}</button>
          {isFirebaseConfigured() ? (
            <button
              className="cloud-button"
              title={cloudStatus}
              onClick={firebaseUserId ? signOut : signIn}
            >
              {firebaseUserId ? 'Cloud ✓' : 'Cloud'}
            </button>
          ) : null}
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
            <div className="mode-tabs"><button className="active">Scene</button><button>Game</button></div>
            <div className="viewport-tools"><button>↖</button><button>✥</button><button>⟳</button><button>□</button></div>
          </div>
          <div className="viewport">
            <GameViewport
              runState={runState}
              onCollect={collect}
              onTime={updateTime}
              onEnd={endRun}
              restartKey={restartKey}
              objects={objects}
              duration={duration}
              goalCount={goalCount}
            />

            {runState === 'Title' && (
              <div className="game-screen title-screen">
                <div className="screen-kicker">Veyra Play Mode</div>
                <h1>{gameTitle}</h1>
                <p>Collect {goalCount} objects before time runs out.</p>
                <button onClick={startRun}>Start run</button>
              </div>
            )}
            {(runState === 'Won' || runState === 'Lost') && (
              <div className="game-screen end-screen">
                <div className="screen-kicker">{runState === 'Won' ? 'Mission complete' : 'Mission failed'}</div>
                <h1>{runState === 'Won' ? 'Signal Restored' : 'Signal Lost'}</h1>
                <p>{count} / {goalCount} objects · {Math.max(0, time).toFixed(1)} seconds remaining</p>
                <button onClick={startRun}>Restart</button>
              </div>
            )}
            {runState === 'Paused' && (
              <div className="game-screen pause-screen">
                <h1>Paused</h1>
                <button onClick={resume}>Resume</button>
                <button className="secondary" onClick={startRun}>Restart</button>
                <button className="secondary" onClick={stopRun}>Quit to editor</button>
              </div>
            )}
            {runState === 'Running' && (
              <div className="game-hud">
                <div><span>Objects</span><strong>{count} / {goalCount}</strong></div>
                <div><span>Time</span><strong>{Math.max(0, time).toFixed(1)}</strong></div>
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
                <button className="asset-folder" onClick={() => assetInputRef.current?.click()} disabled={!firebaseUserId}>
                  📁 Assets
                </button>
                <input
                  ref={assetInputRef}
                  type="file"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) void uploadAsset(file)
                    event.target.value = ''
                  }}
                />
                {uploadedAssets.map((asset) => (
                  <a className="asset-card" key={asset.url} href={asset.url} target="_blank" rel="noreferrer">
                    <span>FX</span><b>{asset.name}</b>
                  </a>
                ))}
                <label className="asset-card"><span>TS</span><b>Player.ts</b></label>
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
            <label>Title <input value={gameTitle} onChange={(event) => setGameTitle(event.target.value)} /></label>
            <label>Duration <input type="number" min="5" max="600" value={duration} onChange={(event) => setDuration(Math.max(5, Number(event.target.value) || 5))} /></label>
            <label>Goal <input type="number" min="1" max="100" value={goalCount} onChange={(event) => setGoalCount(Math.max(1, Number(event.target.value) || 1))} /></label>
          </section>
          {selected && (
            <>
              <div className="inspector-name">
                <span className="enabled-dot" />
                <input value={selected.name} onChange={(event) => setObjects((current) => current.map((object) => object.id === selected.id ? { ...object, name: event.target.value } : object))} />
              </div>
              <section className="inspector-section">
                <h3>Transform <span>⌃</span></h3>
                <div className="vector-row">
                  {(['X', 'Y', 'Z'] as const).map((axis, axisIndex) => (
                    [
                      <b key={`axis-${axis}`}>{axis}</b>,
                      <input
                        key={`value-${axis}`}
                        type="number"
                        value={selected.position[axisIndex]}
                        onChange={(event) => {
                          const value = Number(event.target.value) || 0
                          setObjects((current) => current.map((object) => {
                            if (object.id !== selected.id) return object
                            const position: [number, number, number] = [...object.position]
                            position[axisIndex] = value
                            return { ...object, position }
                          }))
                        }}
                      />,
                    ]
                  ))}
                </div>
              </section>
              <section className="inspector-section">
                <h3>{selected.kind === 'Script' ? 'Script Component' : 'Renderer'} <span>⌃</span></h3>
                {selected.kind === 'Script' ? (
                  <textarea className="script-editor" value={script} onChange={(event) => setScript(event.target.value)} spellCheck={false} />
                ) : (
                  <>
                    <label>Color <input type="color" value={selected.color ?? '#19d3f0'} onChange={(event) => setObjects((current) => current.map((object) => object.id === selected.id ? { ...object, color: event.target.value } : object))} /></label>
                    <label>Visible <input type="checkbox" checked={selected.visible} onChange={(event) => setObjects((current) => current.map((object) => object.id === selected.id ? { ...object, visible: event.target.checked } : object))} /></label>
                  </>
                )}
              </section>
            </>
          )}
        </aside>
      </main>

      <footer className="statusbar">
            <div><span className="status-dot" /> WebGL2 ready · Rapier WASM ready · {cloudStatus}</div>
        <div>{projectName} · 2D project · <button onClick={exportGame}>Export HTML5</button></div>
      </footer>
    </div>
  )
}
