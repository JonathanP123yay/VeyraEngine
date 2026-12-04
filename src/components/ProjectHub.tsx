import type { ProjectDimension, VeyraProject } from '../types'

type Props = {
  localProjects: VeyraProject[]
  cloudProjects: VeyraProject[]
  firebaseConfigured: boolean
  firebaseUserId: string | null
  localProjectsLoading: boolean
  cloudProjectsLoading: boolean
  localError: string
  cloudError: string
  actionError: string
  onNew: (dimension: ProjectDimension) => void
  onOpen: (id: string) => void
  onSignIn: () => void
  onSignOut: () => void
}

function ProjectCard({ project, source, onOpen }: {
  project: VeyraProject
  source: string
  onOpen: (id: string) => void
}) {
  return (
    <article className="hub-project-card">
      <div className="hub-project-icon">{project.dimension === '3D' ? '3D' : '2D'}</div>
      <div className="hub-project-copy">
        <strong>{project.name}</strong>
        <span>{project.title ?? project.name}</span>
        <small>{source} · Updated {new Date(project.updatedAt).toLocaleDateString()}</small>
      </div>
      <button onClick={() => onOpen(project.id)}>Open</button>
    </article>
  )
}

export default function ProjectHub({
  localProjects, cloudProjects, firebaseConfigured, firebaseUserId, localProjectsLoading, cloudProjectsLoading,
  localError, cloudError, actionError, onNew, onOpen, onSignIn, onSignOut,
}: Props) {
  return (
    <main className="hub-page">
      <header className="hub-header">
        <a className="back-link" href="../index.html">← Back</a>
        <div className="brand"><img className="brand-mark" src="./veyra-logo.png" alt="" /><strong>VEYRA</strong></div>
        {firebaseConfigured && (
          <button className="cloud-button" onClick={firebaseUserId ? onSignOut : onSignIn}>
            {firebaseUserId ? `Cloud ✓ ${firebaseUserId.slice(0, 8)}` : 'Sign in to Firebase'}
          </button>
        )}
      </header>

      <section className="hub-content">
        <div className="hub-intro">
          <span className="screen-kicker">Your creative workspace</span>
          <h1>Make a game.</h1>
          <p>Start from a blank canvas, build it with code, and shape the world yourself.</p>
        </div>
        {actionError && <p className="hub-empty hub-error" role="alert">{actionError}</p>}

        <div className="hub-create-grid">
          <button className="hub-create-card" onClick={() => onNew('2D')}>
            <span className="hub-create-icon">2D</span>
            <strong>New 2D Game</strong>
            <small>Build with code or design a scene</small>
          </button>
          <button className="hub-create-card" onClick={() => onNew('3D')}>
            <span className="hub-create-icon">3D</span>
            <strong>New 3D Game</strong>
            <small>Create a perspective 3D scene</small>
          </button>
        </div>

        <section className="hub-project-section">
          <div className="hub-section-heading">
            <h2>On this device</h2>
            <span>{localProjects.length}</span>
          </div>
          {localProjectsLoading ? (
            <p className="hub-empty">Loading your projects…</p>
          ) : localError ? (
            <p className="hub-empty hub-error">{localError}</p>
          ) : localProjects.length ? (
            <div className="hub-project-list">
              {localProjects.map((project) => (
                <ProjectCard key={`local-${project.id}`} project={project} source="This device" onOpen={onOpen} />
              ))}
            </div>
          ) : (
            <p className="hub-empty">Your saved games will appear here.</p>
          )}
        </section>

        {firebaseConfigured && (
          <section className="hub-project-section">
            <div className="hub-section-heading">
              <h2>Private cloud projects</h2>
              <span>{firebaseUserId ? cloudProjects.length : 'Private'}</span>
            </div>
            {cloudError ? (
              <p className="hub-empty hub-error">{cloudError}</p>
            ) : !firebaseUserId ? (
              <p className="hub-empty">Sign in anonymously to save privately to Firebase. Guest accounts are tied to this browser.</p>
            ) : cloudProjectsLoading ? (
              <p className="hub-empty">Loading private cloud projects…</p>
            ) : cloudProjects.length ? (
              <div className="hub-project-list">
                {cloudProjects.map((project) => (
                  <ProjectCard key={`cloud-${project.id}`} project={project} source="Firebase" onOpen={onOpen} />
                ))}
              </div>
            ) : (
              <p className="hub-empty">Your private Firebase projects will appear here.</p>
            )}
          </section>
        )}
      </section>
      <footer className="hub-footer">Projects are saved locally first. Firebase cloud sync is optional.</footer>
    </main>
  )
}
