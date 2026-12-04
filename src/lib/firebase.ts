import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics'
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app'
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  linkWithCredential,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth'
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore'
import { getDownloadURL, getStorage, ref, uploadBytes, type FirebaseStorage } from 'firebase/storage'
import type { ProjectAsset, VeyraProject } from '../types'

export type FirebaseClient = {
  app: FirebaseApp
  auth: Auth
  firestore: Firestore
  storage: FirebaseStorage
}

const env = import.meta.env

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: env.VITE_FIREBASE_DATABASE_URL,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
}

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.storageBucket &&
    firebaseConfig.appId,
  )
}

let client: FirebaseClient | undefined

export function getFirebaseClient(): FirebaseClient | undefined {
  if (!isFirebaseConfigured()) return undefined
  if (client) return client

  const app = getApps().length ? getApp() : initializeApp(firebaseConfig)
  if (firebaseConfig.measurementId) {
    void isAnalyticsSupported().then((supported) => {
      if (supported) getAnalytics(app)
    }).catch((error: unknown) => {
      console.error('Firebase Analytics could not be initialized', error)
    })
  }
  client = {
    app,
    auth: getAuth(app),
    firestore: getFirestore(app),
    storage: getStorage(app),
  }
  return client
}

export async function signInFirebaseGuest(): Promise<User | undefined> {
  const firebase = getFirebaseClient()
  if (!firebase) return undefined
  const credential = await signInAnonymously(firebase.auth)
  return credential.user
}

export async function signInFirebaseAccount(email: string, password: string): Promise<User> {
  const firebase = getFirebaseClient()
  if (!firebase) throw new Error('Firebase is not configured')
  const credential = await signInWithEmailAndPassword(firebase.auth, email.trim(), password)
  return credential.user
}

export async function createFirebaseAccount(email: string, password: string): Promise<User> {
  const firebase = getFirebaseClient()
  if (!firebase) throw new Error('Firebase is not configured')

  const emailCredential = EmailAuthProvider.credential(email.trim(), password)
  const currentUser = firebase.auth.currentUser
  if (currentUser?.isAnonymous) {
    const credential = await linkWithCredential(currentUser, emailCredential)
    return credential.user
  }

  const credential = await createUserWithEmailAndPassword(firebase.auth, email.trim(), password)
  return credential.user
}

export async function signOutFirebase(): Promise<void> {
  const firebase = getFirebaseClient()
  if (firebase) await signOut(firebase.auth)
}

export function subscribeToFirebaseAuth(callback: (user: User | null) => void): () => void {
  const firebase = getFirebaseClient()
  if (!firebase) {
    callback(null)
    return () => undefined
  }
  return firebase.auth.onAuthStateChanged(callback)
}

function fromFirebaseProject(data: DocumentData): VeyraProject {
  const updatedAt = data.updatedAt instanceof Timestamp
    ? data.updatedAt.toDate().toISOString()
    : typeof data.updatedAt === 'string'
      ? data.updatedAt
      : new Date(0).toISOString()
  return { ...data, updatedAt } as VeyraProject
}

export async function loadFirebaseProject(id: string): Promise<VeyraProject | undefined> {
  const firebase = getFirebaseClient()
  if (!firebase) return undefined
  const snapshot = await getDoc(doc(firebase.firestore, 'projects', id))
  return snapshot.exists() ? hydrateProjectAssets(fromFirebaseProject(snapshot.data()), firebase.storage) : undefined
}

export async function listFirebaseProjects(ownerId: string): Promise<VeyraProject[]> {
  const firebase = getFirebaseClient()
  if (!firebase) return []
  if (firebase.auth.currentUser?.uid !== ownerId) {
    throw new Error('Sign in to the account that owns these projects')
  }

  const snapshot = await getDocs(query(
    collection(firebase.firestore, 'projects'),
    where('ownerId', '==', ownerId),
  ))
  return snapshot.docs.map((project) => fromFirebaseProject(project.data()))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function saveFirebaseProject(project: VeyraProject): Promise<void> {
  const firebase = getFirebaseClient()
  if (!firebase) throw new Error('Firebase is not configured')

  const ownerId = firebase.auth.currentUser?.uid
  if (!ownerId) throw new Error('Sign in before saving cloud projects')
  const assets = await Promise.all((project.assets ?? []).map(async (asset) => {
    if (!asset.dataUrl) {
      if (asset.storagePath?.startsWith(`projects/${project.id}/${ownerId}/`)) return asset
      throw new Error(`Asset "${asset.name}" has no file data to save`)
    }
    if (!asset.dataUrl.startsWith('data:')) throw new Error(`Asset "${asset.name}" has an invalid data URL`)

    const response = await fetch(asset.dataUrl)
    if (!response.ok) throw new Error(`Could not read asset "${asset.name}"`)
    const blob = await response.blob()
    const safeName = asset.name.replace(/[^a-zA-Z0-9._-]/g, '-')
    const safeId = asset.id.replace(/[^a-zA-Z0-9_-]/g, '-')
    const storagePath = `projects/${project.id}/${ownerId}/asset-${safeId}-${safeName}`
    await uploadBytes(ref(firebase.storage, storagePath), blob, {
      contentType: asset.type || 'application/octet-stream',
    })
    const metadata = { ...asset }
    delete metadata.dataUrl
    return { ...metadata, storagePath }
  }))
  await setDoc(doc(firebase.firestore, 'projects', project.id), {
    ...project,
    assets,
    ownerId,
    updatedAt: serverTimestamp(),
  }, { merge: true })
}

async function hydrateProjectAssets(project: VeyraProject, storage: FirebaseStorage): Promise<VeyraProject> {
  if (project.assets === undefined) return project
  if (!Array.isArray(project.assets)) throw new Error('The saved project contains invalid asset metadata')
  if (!project.assets.length) return project
  if (project.assets.some((asset) =>
    !asset || typeof asset.id !== 'string' || typeof asset.name !== 'string' ||
    typeof asset.type !== 'string' || typeof asset.size !== 'number' || !Number.isFinite(asset.size) || asset.size < 0 ||
    (asset.dataUrl !== undefined && typeof asset.dataUrl !== 'string') ||
    (asset.storagePath !== undefined && typeof asset.storagePath !== 'string'))) {
    throw new Error('The saved project contains invalid asset metadata')
  }
  const assets = await Promise.all(project.assets.map(async (asset: ProjectAsset) => {
    if (asset.dataUrl) {
      if (!asset.dataUrl.startsWith('data:')) throw new Error(`Asset "${asset.name}" has an invalid data URL`)
      return asset
    }
    const ownerPath = typeof project.ownerId === 'string'
      ? `projects/${project.id}/${project.ownerId}/`
      : ''
    if (!ownerPath || !asset.storagePath?.startsWith(ownerPath)) {
      throw new Error(`Asset "${asset.name}" is missing a valid Firebase Storage path`)
    }
    const downloadUrl = await getDownloadURL(ref(storage, asset.storagePath))
    const response = await fetch(downloadUrl)
    if (!response.ok) throw new Error(`Could not download asset "${asset.name}" (${response.status})`)
    const blob = await response.blob()
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error(`Could not read asset "${asset.name}"`))
      reader.onerror = () => reject(reader.error ?? new Error(`Could not read asset "${asset.name}"`))
      reader.readAsDataURL(blob)
    })
    return { ...asset, dataUrl }
  }))
  return { ...project, assets }
}

export async function publishFirebaseProject(project: VeyraProject): Promise<string> {
  const firebase = getFirebaseClient()
  if (!firebase) throw new Error('Firebase is not configured')

  const ownerId = firebase.auth.currentUser?.uid
  if (!ownerId) throw new Error('Sign in to Firebase before publishing')
  if (!/^[a-zA-Z0-9_-]+$/.test(project.id)) {
    throw new Error('Project ID must contain only letters, numbers, hyphens, and underscores')
  }

  const publishedRef = doc(firebase.firestore, 'publishedGames', project.id)
  const existing = await getDoc(publishedRef)
  if (existing.exists() && existing.data().ownerId !== ownerId) {
    throw new Error('A different Firebase account already owns this project ID')
  }

  const publishableProject = await hydrateProjectAssets(project, firebase.storage)
  const projectFile = new Blob([JSON.stringify(publishableProject)], { type: 'application/json' })
  const projectRef = ref(firebase.storage, `published-games/${project.id}/${ownerId}/project.json`)
  await uploadBytes(projectRef, projectFile, {
    contentType: 'application/json',
    cacheControl: 'no-store',
  })
  const projectUrl = await getDownloadURL(projectRef)
  await setDoc(publishedRef, {
    id: project.id,
    name: project.name,
    title: project.title ?? project.name,
    projectUrl,
    ownerId,
    publishedAt: serverTimestamp(),
  })

  const shareUrl = new URL(window.location.href)
  shareUrl.search = ''
  shareUrl.searchParams.set('play', project.id)
  shareUrl.hash = ''
  return shareUrl.toString()
}

export async function loadPublishedFirebaseProject(id: string): Promise<VeyraProject> {
  const firebase = getFirebaseClient()
  if (!firebase) throw new Error('Firebase is not configured')
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('The published game link is invalid')

  const snapshot = await getDoc(doc(firebase.firestore, 'publishedGames', id))
  if (!snapshot.exists()) throw new Error('This game is not published or the link is invalid')
  const projectUrl = snapshot.data().projectUrl
  if (typeof projectUrl !== 'string' || !projectUrl) {
    throw new Error('The published game data is unavailable')
  }
  const parsedUrl = new URL(projectUrl)
  const storagePath = decodeURIComponent(parsedUrl.pathname)
  if (
    parsedUrl.hostname !== 'firebasestorage.googleapis.com' ||
    !storagePath.includes(`/published-games/${id}/`)
  ) {
    throw new Error('The published game data URL is invalid')
  }

  const response = await fetch(projectUrl)
  if (!response.ok) throw new Error(`Could not load published game data (${response.status})`)
  const project: unknown = await response.json()
  if (!isPublishedProject(project, id)) throw new Error('The published game data is invalid')
  return project as VeyraProject
}

function isPublishedProject(project: unknown, expectedId: string): boolean {
  if (
    typeof project !== 'object' || project === null ||
    !('id' in project) || project.id !== expectedId ||
    !('name' in project) || typeof project.name !== 'string' ||
    !('objects' in project) || !Array.isArray(project.objects) ||
    !project.objects.every(isPublishedSceneObject) ||
    !('script' in project) || typeof project.script !== 'string'
  ) return false

  if ('dimension' in project && project.dimension !== undefined && project.dimension !== '2D' && project.dimension !== '3D') {
    return false
  }
  if ('gameCode' in project && project.gameCode !== undefined && typeof project.gameCode !== 'string') {
    return false
  }
  return true
}

function isPublishedSceneObject(object: unknown): boolean {
  if (typeof object !== 'object' || object === null) return false
  const candidate = object as Record<string, unknown>
  const validKinds = ['Camera', 'Sprite', 'Light', 'Script', 'Empty', 'Cube', 'Sphere', 'Cylinder']
  const isVector = (value: unknown) =>
    Array.isArray(value) && value.length === 3 && value.every((part) => typeof part === 'number' && Number.isFinite(part))

  return typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.kind === 'string' && validKinds.includes(candidate.kind) &&
    isVector(candidate.position) &&
    typeof candidate.visible === 'boolean' &&
    (candidate.rotation === undefined || isVector(candidate.rotation)) &&
    (candidate.scale === undefined || isVector(candidate.scale)) &&
    (candidate.color === undefined || typeof candidate.color === 'string') &&
    (candidate.imageData === undefined || typeof candidate.imageData === 'string') &&
    (candidate.behavior === undefined || typeof candidate.behavior === 'string')
}

export async function uploadFirebaseAsset(
  projectId: string,
  file: File,
): Promise<{ name: string; url: string }> {
  const firebase = getFirebaseClient()
  if (!firebase) throw new Error('Firebase is not configured')

  const ownerId = firebase.auth.currentUser?.uid
  if (!ownerId) throw new Error('Sign in before uploading assets')

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-')
  const storageRef = ref(firebase.storage, `projects/${projectId}/${ownerId}/${safeName}`)
  await uploadBytes(storageRef, file, {
    contentType: file.type || 'application/octet-stream',
  })
  return {
    name: file.name,
    url: await getDownloadURL(storageRef),
  }
}
