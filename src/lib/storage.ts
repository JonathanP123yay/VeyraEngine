const DB_NAME = 'veyra-engine'
const STORE_NAME = 'projects'
import type { VeyraProject } from '../types'
import {
  getFirebaseClient,
  loadFirebaseProject,
  saveFirebaseProject,
} from './firebase'

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function saveProject(project: VeyraProject): Promise<void> {
  const db = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(project)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()

  if (getFirebaseClient()?.auth.currentUser) {
    await saveFirebaseProject(project)
  }
}

export async function loadProject(id: string): Promise<VeyraProject | undefined> {
  if (getFirebaseClient()?.auth.currentUser) {
    const cloudProject = await loadFirebaseProject(id)
    if (cloudProject) return cloudProject
  }

  const db = await openDatabase()
  const project = await new Promise<VeyraProject | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const request = tx.objectStore(STORE_NAME).get(id)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  db.close()
  if (project) return project

  return loadFirebaseProject(id)
}

export async function listLocalProjects(): Promise<VeyraProject[]> {
  const db = await openDatabase()
  const projects = await new Promise<VeyraProject[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const request = tx.objectStore(STORE_NAME).getAll()
    request.onsuccess = () => resolve(request.result as VeyraProject[])
    request.onerror = () => reject(request.error)
  })
  db.close()
  return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}
