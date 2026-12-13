// The main thread's handle on the original-text worker, started the first time it's needed. `original.progress`
// follows a download, for the sheet to show.

import type { Api } from './worker'

type Promisified = { [K in keyof Api]: Api[K] }

let worker: Worker | null = null
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
let next = 1

class Progress {
  /** 0–1 while downloading, null otherwise. */
  value = $state<number | null>(null)
}
export const download = new Progress()

class Status {
  installed = $state(false)
  kept = $state(false)
  known = $state(false)
}
export const originalStatus = new Status()

/** Reads the worker's current installed/OPFS state without starting a download. */
export async function refreshOriginalStatus() {
  const s = await original.status()
  originalStatus.installed = s.installed
  originalStatus.kept = s.kept
  originalStatus.known = true
  return s
}

/** Removes the downloaded original database and refreshes status. */
export async function removeOriginal() {
  await original.remove()
  await refreshOriginalStatus()
}

function start() {
  if (worker) return worker
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  worker.addEventListener('message', (e: MessageEvent) => {
    const msg = e.data
    if (msg.type === 'progress') {
      download.value = msg.value
      return
    }
    const p = pending.get(msg.id)
    if (!p) return
    pending.delete(msg.id)
    if ('error' in msg) p.reject(new Error(msg.error))
    else p.resolve(msg.result)
  })
  // A worker that dies (iOS ends one that uses too much memory) fails what was asked of it, and the next ask starts
  // a fresh one, rather than leaving the sheet waiting forever.
  const died = (e: Event) => {
    console.warn('The original-text worker stopped', e)
    worker?.terminate()
    worker = null
    installing = null
    download.value = null
    for (const p of pending.values()) p.reject(new Error('The original text stopped loading. Try again.'))
    pending.clear()
  }
  worker.addEventListener('error', died)
  worker.addEventListener('messageerror', died)
  return worker
}

export const original = new Proxy({} as Promisified, {
  get: (_, method: string) =>
    (...args: unknown[]) =>
      new Promise((resolve, reject) => {
        const id = next++
        pending.set(id, { resolve, reject })
        start().postMessage({ id, method, args })
      }),
})

let installing: Promise<boolean> | null = null

/** Opens the original text, downloading it the first time. Rejects with a message to show if it can't. */
export async function ensureOriginal(): Promise<void> {
  const s = await refreshOriginalStatus()
  if (s.installed) return
  if (!installing) {
    // Reopening the sheet mid-download picks up the same download, its progress where it was.
    download.value = 0
    installing = original.install(new URL('original/original.db.gz', document.baseURI).href).finally(() => {
      installing = null
      download.value = null
    })
  }
  await installing
  await refreshOriginalStatus()
}
