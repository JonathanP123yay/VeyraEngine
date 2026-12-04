import { useState, type FormEvent } from 'react'
import type { ProjectDimension, VeyraProject } from '../types'

const logoUrl = `${import.meta.env.BASE_URL}veyra-logo.png`

type Props = {
  localProjects: VeyraProject[]
  cloudProjects: VeyraProject[]
  firebaseConfigured: boolean
  firebaseUser: { uid: string; email: string | null; isAnonymous: boolean } | null
  localProjectsLoading: boolean
  cloudProjectsLoading: boolean
  localError: string
  cloudError: string
  actionError: string
  onNew: (dimension: ProjectDimension) => void
  onOpen: (id: string) => void
  onSignInAccount: (email: string, password: string) => Promise<boolean>
  onCreateAccount: (email: string, password: string) => Promise<boolean>
  onSignInGuest: () => void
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
  localProjects, cloudProjects, firebaseConfigured, firebaseUser, localProjectsLoading, cloudProjectsLoading,
  localError, cloudError, actionError, onNew, onOpen, onSignInAccount, onCreateAccount, onSignInGuest, onSignOut,
}: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authMode, setAuthMode] = useState<'signIn' | 'create'>('signIn')
  const [authSubmitting, setAuthSubmitting] = useState(false)

  const submitAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAuthSubmitting(true)
    try {
      const succeeded = firebaseUser?.isAnonymous || authMode === 'create'
        ? await onCreateAccount(email, password)
        : await onSignInAccount(email, password)
      if (succeeded) setPassword('')
    } finally {
      setAuthSubmitting(false)
    }
  }

  return (
    <main className="hub-page">
      <header className="hub-header">
        <a className="back-link" href="../index.html">← Back</a>
        <div className="brand"><img className="brand-mark" src={logoUrl} alt="" /><strong>VEYRA</strong></div>
        {firebaseConfigured && (
          <button className="cloud-button" onClick={firebaseUser ? onSignOut : () => document.getElementById('firebase-account-email')?.focus()}>
            {firebaseUser ? 'Sign out' : 'Firebase account'}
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
              <h2>Your Firebase games</h2>
              <span>{firebaseUser ? cloudProjects.length : 'Sign in'}</span>
            </div>
            {firebaseUser && (
              <p className="hub-auth-identity">
                Signed in as {firebaseUser.email ?? `guest ${firebaseUser.uid.slice(0, 8)}`}
                {firebaseUser.isAnonymous && ' · Link an email and password to keep this same account across devices.'}
              </p>
            )}
            {cloudError && <p className="hub-empty hub-error" role="alert">{cloudError}</p>}
            {!firebaseUser || firebaseUser.isAnonymous ? (
              <form className="hub-auth-form" onSubmit={(event) => void submitAuth(event)}>
                {!firebaseUser?.isAnonymous && (
                  <div className="hub-auth-tabs">
                    <button type="button" className={authMode === 'signIn' ? 'active' : ''} onClick={() => setAuthMode('signIn')}>Sign in</button>
                    <button type="button" className={authMode === 'create' ? 'active' : ''} onClick={() => setAuthMode('create')}>Create account</button>
                  </div>
                )}
                <label>
                  Email
                  <input id="firebase-account-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
                </label>
                <label>
                  Password
                  <input type="password" autoComplete={!firebaseUser?.isAnonymous && authMode === 'signIn' ? 'current-password' : 'new-password'} minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} />
                </label>
                <button className="hub-auth-submit" type="submit" disabled={authSubmitting}>
                  {authSubmitting ? 'Working…' : firebaseUser?.isAnonymous ? 'Link account and keep games' : authMode === 'create' ? 'Create account' : 'Sign in'}
                </button>
                {!firebaseUser && (
                  <button className="hub-auth-guest" type="button" disabled={authSubmitting} onClick={onSignInGuest}>Continue as guest</button>
                )}
                <small>
                  {firebaseUser?.isAnonymous
                    ? 'Linking keeps this guest account’s games under the same Firebase owner.'
                    : 'Your Firebase account UID determines which cloud games you own.'}
                </small>
              </form>
            ) : cloudProjectsLoading ? (
              <p className="hub-empty">Loading private cloud projects…</p>
            ) : cloudProjects.length ? (
              <div className="hub-project-list">
                {cloudProjects.map((project) => (
                  <ProjectCard key={`cloud-${project.id}`} project={project} source="Firebase" onOpen={onOpen} />
                ))}
              </div>
            ) : (
              <p className="hub-empty">No cloud games belong to this account yet. Save or publish a project while signed in to add it here.</p>
            )}
          </section>
        )}
      </section>
      <footer className="hub-footer">Projects are saved locally first. Firebase cloud sync is optional.</footer>
    </main>
  )
}
