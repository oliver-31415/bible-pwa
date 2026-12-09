// The main thread's handle on the database worker: `db.someMethod(...)` posts the call and resolves with its result,
// typed from the worker's `api`. `live()` gives a Svelte-readable value that re-runs its query whenever one of the
// tables it reads changes, the way Room's Flows refresh the Android screens.

import type { Api } from './worker'

type Promisified = { [K in keyof Api]: Api[K] }

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
const listeners = new Set<(tables: string[]) => void>()
let next = 1

worker.addEventListener('message', (e: MessageEvent) => {
  const msg = e.data
  if (msg.type === 'changed') {
    for (const l of listeners) l(msg.tables)
    return
  }
  const p = pending.get(msg.id)
  if (!p) return
  pending.delete(msg.id)
  if ('error' in msg) p.reject(new Error(msg.error))
  else p.resolve(msg.result)
})

export const db = new Proxy({} as Promisified, {
  get: (_, method: string) =>
    (...args: unknown[]) =>
      new Promise((resolve, reject) => {
        const id = next++
        pending.set(id, { resolve, reject })
        worker.postMessage({ id, method, args })
      }),
})

/** Calls `fn` whenever any of `tables` changes. Returns the unsubscribe function. */
export function onChange(tables: string[], fn: () => void): () => void {
  const l = (changed: string[]) => {
    if (changed.some((t) => tables.includes(t))) fn()
  }
  listeners.add(l)
  return () => listeners.delete(l)
}

/**
 * A query that stays current: `value` is undefined until the first result, then refreshes when `tables` change.
 * Use inside a component with `$effect` cleanup, or read `.current` from a rune-based class.
 */
export function live<T>(query: () => Promise<T>, tables: string[]) {
  let current = $state<T | undefined>(undefined)
  let version = 0
  const load = () => {
    const mine = ++version
    query().then((v) => {
      if (mine === version) current = v
    })
  }
  load()
  const stop = onChange(tables, load)
  return {
    get current() {
      return current
    },
    reload: load,
    stop,
  }
}
