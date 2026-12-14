// Unsaved note text, kept on the device as it's typed. iOS ends a home-screen app in the background whenever it
// likes, and a note being written lives only in memory until Save; this keeps it until it's saved, cancelled, or a
// month old. The newest draft with a place is offered back when the app starts again.

const PREFIX = 'bible.draft.'
const MONTH = 30 * 24 * 3600 * 1000

/** Where a note belongs: an existing passage, or verses for a new one. */
export interface DraftPlace {
  book: number
  chapter: number
  start: number
  end: number
  passageId?: number
}

export interface Draft {
  key: string
  /** Lets the app reopen the note after a restart; without one (a free note), it waits for its editor to open. */
  where?: DraftPlace
}

/** The same note has the same key from every editor: the passage's id, else its verses. */
export const draftFor = (where: DraftPlace): Draft => ({
  key: where.passageId ? `passage:${where.passageId}` : `verses:${where.book}:${where.chapter}:${where.start}:${where.end}`,
  // A free note (no verses) can't be reopened by place; it waits for its editor.
  where: where.book > 0 ? where : undefined,
})

interface Stored {
  text: string
  at: number
  where?: DraftPlace
}

function read(key: string): Stored | null {
  try {
    const s = JSON.parse(localStorage.getItem(PREFIX + key) ?? 'null') as Stored | null
    if (!s || typeof s.text !== 'string') return null
    if (Date.now() - s.at > MONTH) {
      localStorage.removeItem(PREFIX + key)
      return null
    }
    return s
  } catch {
    return null
  }
}

export function loadDraft(key: string): string | null {
  return read(key)?.text ?? null
}

export function saveDraft(d: Draft, text: string) {
  try {
    localStorage.setItem(PREFIX + d.key, JSON.stringify({ text, at: Date.now(), where: d.where } satisfies Stored))
  } catch {
    // Full or private: the note is still in the editor.
  }
}

export function clearDraft(key: string) {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    // Nothing kept.
  }
}

/** The newest draft that can be reopened by its place, if any. */
export function latestDraft(): (Stored & { key: string; where: DraftPlace }) | null {
  let best: (Stored & { key: string; where: DraftPlace }) | null = null
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (!k?.startsWith(PREFIX)) continue
    const s = read(k.slice(PREFIX.length))
    if (s?.where && s.text.trim() && (!best || s.at > best.at)) best = { ...s, key: k.slice(PREFIX.length), where: s.where }
  }
  return best
}
