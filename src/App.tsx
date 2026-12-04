import { useCallback, useEffect, useState } from 'react'
import GameViewport from './components/GameViewport'
import { downloadStandaloneGame } from './lib/export'
import { loadProject, saveProject } from './lib/storage'
import type { EditorMode, RunState, SceneObject } from './types'

const initialObjects: SceneObject[] = [
  { id: 'camera', name: 'Main Camera', kind: 'Camera', position: [0, 2, 16], visible: true },
  { id: 'player', name: 'Signal Scout', kind: 'Sprite', position: [0, 0, 0], visible: true },
  { id: 'light', name: 'Sun Light', kind: 'Light', position: [-4, 8, 8], visible: true },
  { id: 'controller', name: 'Player Controller', kind: 'Script', position: [0, 0, 0], visible: true },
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
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    loadProject('signal-scout').then((project) => {
      if (project) {
        setProjectName(project.name)
        setObjects(project.objects ?? initialObjects)
      }
    })
  }, [])

  const selected = objects.find((object) => object.id === selectedId) ?? objects[0]

  const addLine = useCallback((line: string) => {
    setConsoleLines((lines) => [...lines.slice(-49), `${new Date().toLocaleTimeString()}  ${line}`])
  }, [])

  const save = useCallback(async () => {
    setSaving(true)
    await saveProject({ id: 'signal-scout', name: projectName, objects, script, updatedAt: new Date().toISOString() })
    addLine('Project saved to IndexedDB')
    setTimeout(() => setSaving(false), 350)
  }, [addLine, objects, projectName, script])

  const startRun = () => {
    setRestartKey((key) => key + 1)
    setCount(0)
    setTime(45)
    setRunState('Running')
    setEditorMode('play')
    addLine('Play mode started')
  }

  const stopRun = () => {
    setEditorMode('edit')
    setRunState('Title')
    setCount(0)
    setTime(45)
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

  const createObject = () => {
    const id = `object-${objects.length + 1}`
    setObjects((current) => [
      ...current,
      { id, name: 'New Empty', kind: 'Empty', position: [0, 0, 0], visible: true },
    ])
    setSelectedId(id)
  }

  const removeSelected = () => {
    if (objects.length === 1) return
    setObjects((current) => current.filter((object) => object.id !== selectedId))
    setSelectedId(objects.find((object) => object.id !== selectedId)?.id ?? 'camera')
  }

  const exportGame = async () => {
    await downloadStandaloneGame()
    addLine('Standalone HTML5 export downloaded')
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">V</span><strong>VEYRA</strong></div>
        <nav className="menu"><button>File</button><button>Edit</button><button>View</button><button>GameObject</button><button>Assets</button><button>Tools</button></nav>
        <div className="top-actions">
          <button className="icon-button" title="Pause" onClick={togglePause} disabled={editorMode === 'edit'}>
            {editorMode === 'paused' ? '▶' : 'Ⅱ'}
          </button>
          <button className="play-button" onClick={editorMode === 'edit' ? startRun : stopRun}>
            {editorMode === 'edit' ? '▶  Play' : '■  Stop'}
          </button>
          <button className="icon-button" title="Save" onClick={save}>{saving ? '…' : '◎'}</button>
        </div>
      </header>

      <main className="workspace">
        <aside className="panel hierarchy">
          <div className="panel-heading"><span>Hierarchy</span><button onClick={createObject}>+</button></div>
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
            />

            {runState === 'Title' && (
              <div className="game-screen title-screen">
                <div className="screen-kicker">Veyra Play Mode</div>
                <h1>Signal<br />Scout</h1>
                <p>Collect 5 signal crystals before time runs out.</p>
                <button onClick={startRun}>Start run</button>
              </div>
            )}
            {(runState === 'Won' || runState === 'Lost') && (
              <div className="game-screen end-screen">
                <div className="screen-kicker">{runState === 'Won' ? 'Mission complete' : 'Mission failed'}</div>
                <h1>{runState === 'Won' ? 'Signal Restored' : 'Signal Lost'}</h1>
                <p>{count} / 5 crystals · {Math.max(0, time).toFixed(1)} seconds remaining</p>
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
                <div><span>Crystals</span><strong>{count} / 5</strong></div>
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
                <label className="asset-folder">📁 Assets</label>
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
          {selected && (
            <>
              <div className="inspector-name">
                <span className="enabled-dot" />
                <input value={selected.name} onChange={(event) => setObjects((current) => current.map((object) => object.id === selected.id ? { ...object, name: event.target.value } : object))} />
              </div>
              <section className="inspector-section">
                <h3>Transform <span>⌃</span></h3>
                <div className="vector-row"><b>X</b><input type="number" value={selected.position[0]} readOnly /><b>Y</b><input type="number" value={selected.position[1]} readOnly /><b>Z</b><input type="number" value={selected.position[2]} readOnly /></div>
              </section>
              <section className="inspector-section">
                <h3>{selected.kind === 'Script' ? 'Script Component' : 'Renderer'} <span>⌃</span></h3>
                {selected.kind === 'Script' ? (
                  <textarea className="script-editor" value={script} onChange={(event) => setScript(event.target.value)} spellCheck={false} />
                ) : (
                  <>
                    <label>Color <input type="color" value="#19d3f0" readOnly /></label>
                    <label>Visible <input type="checkbox" checked={selected.visible} onChange={(event) => setObjects((current) => current.map((object) => object.id === selected.id ? { ...object, visible: event.target.checked } : object))} /></label>
                  </>
                )}
              </section>
            </>
          )}
        </aside>
      </main>

      <footer className="statusbar">
        <div><span className="status-dot" /> WebGL2 ready · Rapier WASM ready</div>
        <div>{projectName} · 2D project · <button onClick={exportGame}>Export HTML5</button></div>
      </footer>
    </div>
  )
}
