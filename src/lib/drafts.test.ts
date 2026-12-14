import { beforeEach, describe, expect, it } from 'vitest'

const store = new Map<string, string>()
;(globalThis as { localStorage?: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size },
  clear: () => store.clear(),
} as Storage

describe('note drafts', async () => {
  const { draftFor, saveDraft, loadDraft, clearDraft, latestDraft } = await import('./drafts')
  beforeEach(() => store.clear())

  it('keys a note the same way from every editor', () => {
    expect(draftFor({ book: 43, chapter: 3, start: 16, end: 16, passageId: 7 }).key).toBe('passage:7')
    expect(draftFor({ book: 43, chapter: 3, start: 16, end: 18 }).key).toBe('verses:43:3:16:18')
  })

  it('keeps text until cleared, and offers the newest with a place', () => {
    const a = draftFor({ book: 1, chapter: 1, start: 1, end: 1 })
    saveDraft(a, 'made-up words')
    saveDraft({ key: 'free' }, 'a free note')
    expect(loadDraft(a.key)).toBe('made-up words')
    expect(latestDraft()?.key).toBe(a.key)
    clearDraft(a.key)
    expect(loadDraft(a.key)).toBeNull()
    expect(latestDraft()).toBeNull()
  })

  it('forgets drafts after a month', () => {
    store.set('bible.draft.old', JSON.stringify({ text: 'x', at: Date.now() - 31 * 24 * 3600 * 1000, where: { book: 1, chapter: 1, start: 1, end: 1 } }))
    expect(loadDraft('old')).toBeNull()
  })
})
