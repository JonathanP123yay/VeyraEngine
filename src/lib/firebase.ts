import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics'
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app'
import { getAuth, signInAnonymously, signOut, type Auth, type User } from 'firebase/auth'
import {
  doc,
  getDoc,
  getFirestore,
  serverTimestamp,
  setDoc,
  type Firestore,
} from 'firebase/firestore'
import { getDownloadURL, getStorage, ref, uploadBytes, type FirebaseStorage } from 'firebase/storage'
import type { VeyraProject } from '../types'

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

export async function loadFirebaseProject(id: string): Promise<VeyraProject | undefined> {
  const firebase = getFirebaseClient()
  if (!firebase) return undefined
  const snapshot = await getDoc(doc(firebase.firestore, 'projects', id))
  return snapshot.exists() ? snapshot.data() as VeyraProject : undefined
}

export async function saveFirebaseProject(project: VeyraProject): Promise<void> {
  const firebase = getFirebaseClient()
  if (!firebase) throw new Error('Firebase is not configured')

  const ownerId = firebase.auth.currentUser?.uid
  await setDoc(doc(firebase.firestore, 'projects', project.id), {
    ...project,
    ownerId,
    updatedAt: serverTimestamp(),
  }, { merge: true })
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
