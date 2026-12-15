// How long the app took to start, step by step, for the last few launches: a slow start on a phone can then be
// measured rather than guessed at. Times are milliseconds since the page began loading. Shown in Settings.

const KEY = 'bible.launches'

export interface Launch {
  /** When this launch began (epoch ms). */
  at: number
  /** Step name → ms after the page began loading. */
  steps: Record<string, number>
}

const current: Launch = { at: Math.round(performance.timeOrigin), steps: {} }
const waiting = new Map<string, (() => void)[]>()

/** Notes when a step was reached (the first time only). */
export function mark(step: string, at = performance.now()) {
  if (step in current.steps) return
  // Start-up ends at the first screen of content, the chapter or Welcome; a chapter after an import isn't part of it.
  const end = (k: string) => k === 'text' || k === 'welcome'
  if (end(step) && Object.keys(current.steps).some(end)) {
    for (const run of waiting.get(step) ?? []) run()
    waiting.delete(step)
    return
  }
  current.steps[step] = Math.round(at)
  save()
  for (const run of waiting.get(step) ?? []) run()
  waiting.delete(step)
}

/** Steps timed in the database worker, on its own clock (epoch ms), put on this page's. */
export function markWorker(steps: Record<string, number>) {
  for (const [k, v] of Object.entries(steps)) {
    if (k === 'tries') current.steps.tries = v
    else mark(k, v - performance.timeOrigin)
  }
}

/** Runs once a step has been reached (now, if it already has). */
export function after(step: string, run: () => void) {
  if (step in current.steps) run()
  else waiting.set(step, [...(waiting.get(step) ?? []), run])
}

export function launches(): Launch[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Launch[]
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function save() {
  try {
    const rest = launches().filter((l) => l.at !== current.at)
    localStorage.setItem(KEY, JSON.stringify([current, ...rest].slice(0, 6)))
  } catch {
    // Storage full or private: timings are only a help.
  }
}

/** "1.2 s" */
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

/** The time to the first chapter on screen (or Welcome), if this launch got there. */
export const total = (l: Launch) => l.steps.text ?? l.steps.welcome
