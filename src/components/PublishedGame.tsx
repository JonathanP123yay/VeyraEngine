import { useCallback, useEffect, useState } from 'react'
import GameViewport from './GameViewport'
import { createSandboxedGameDocument } from '../lib/game-code'
import { loadPublishedFirebaseProject } from '../lib/firebase'
import type { VeyraProject } from '../types'

export default function PublishedGame({
  id,
  embedded = false,
  onHome,
}: {
  id: string
  embedded?: boolean
  onHome: () => void
}) {
  const [project, setProject] = useState<VeyraProject | null>(null)
  const [error, setError] = useState('')
  const pageClass = embedded ? 'published-page published-page-embedded' : 'published-page'

  useEffect(() => {
    let active = true
    loadPublishedFirebaseProject(id)
      .then((loaded) => { if (active) setProject(loaded) })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load this game')
      })
    return () => { active = false }
  }, [id])

  const noOp = useCallback(() => undefined, [])
  const reportError = useCallback((message: string) => setError(message), [])

  if (error) {
    return (
      <main className={pageClass}>
        {!embedded && <button className="published-home" onClick={onHome}>← Veyra Hub</button>}
        <section className="published-message">
          <span className="screen-kicker">Published game</span>
          <h1>Could not load game</h1>
          <p>{error}</p>
        </section>
      </main>
    )
  }

  if (!project) {
    return (
      <main className={pageClass}>
        {!embedded && <button className="published-home" onClick={onHome}>← Veyra Hub</button>}
        <section className="published-message"><p>Loading published game…</p></section>
      </main>
    )
  }

  if (typeof project.gameCode === 'string') {
    return (
      <main className={pageClass}>
        {!embedded && (
          <header className="published-toolbar">
            <button className="published-home" onClick={onHome}>← Veyra Hub</button>
            <strong>{project.title ?? project.name}</strong>
            <span>Made with Veyra</span>
          </header>
        )}
        <iframe
          className="published-code-frame"
          title={project.title ?? project.name}
          sandbox="allow-scripts"
          srcDoc={createSandboxedGameDocument(project.gameCode)}
        />
      </main>
    )
  }

  return (
    <main className={pageClass}>
      {!embedded && (
        <header className="published-toolbar">
          <button className="published-home" onClick={onHome}>← Veyra Hub</button>
          <strong>{project.title ?? project.name}</strong>
          <span>Made with Veyra</span>
        </header>
      )}
      <div className="published-scene">
        <GameViewport
          runState="Running"
          onCollect={noOp}
          onTime={noOp}
          onEnd={noOp}
          onScriptError={reportError}
          restartKey={0}
          objects={project.objects}
          duration={project.duration ?? 0}
          goalCount={project.goalCount ?? 0}
          script={project.script}
          selectedId=""
          viewMode="Game"
          dimension={project.dimension ?? '2D'}
          activeTool="Move"
          onSelect={noOp}
          onTransform={noOp}
          showGrid={false}
        />
      </div>
      {error && <div className="published-error">{error}</div>}
    </main>
  )
}
