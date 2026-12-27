<script lang="ts">
  // Selected words or whole verses in the original, as an interlinear: each Hebrew, Aramaic or Greek word with how it
  // sounds and what it means underneath, in the original's own order (right to left for Hebrew), then the verse in
  // the translation being read. Tapping a word opens it: its dictionary form, grammar, the lexicon's entry, how the
  // BSB translates it, Copy / Add to note, and every verse it's used in (filterable by book and BSB rendering).
  // Two or more chosen words can be looked up together, as a phrase: every verse where the original has the same words,
  // in the same order, close together or anywhere in the verse. Pressing and holding on the original itself, here or in
  // a list's verses, chooses words there to look up or copy.
  // Also opens directly in word mode (from Search) straight onto the Every-use list with the lexicon entry above it.
  import { onDestroy, onMount, tick, untrack } from 'svelte'
  import { fade } from 'svelte/transition'
  import { ChevronDown, ChevronLeft, Copy, X, TextSearch } from '@lucide/svelte'
  import Sheet from '../ui/Sheet.svelte'
  import Menu, { type MenuItem } from '../ui/Menu.svelte'
  import { db } from '../db/client.svelte'
  import { nav, type OriginalUsesState, type SheetRequest } from '../nav.svelte'
  import { reader } from '../reader.svelte'
  import { settings } from '../settings.svelte'
  import { primeKeyboard } from '../keyboard'
  import { reference } from '../labels'
  import { sanitize } from '../rich'
  import { getBook } from '../data/books'
  import { original, ensureOriginal, download } from '../original/client.svelte'
  import { englishWords, esvWords, isAramaic, likely, plainGloss, stem, stopWords, within } from '../original/match'
  import {
    filterableRenderings,
    formatWordNote,
    groupGloss,
    markedNever,
    matchesRendering,
    mergeRenderings,
  } from '../original/study'
  import { closestMarks, gap, joined, lookUp, meaning, phraseOf, withPrepositions, type Phrase, type Together } from '../original/phrase'
  import { holdToChoose } from '../original/hold'
  import type { Entry, Use, Word } from '../original/worker'

  let { request, onclose }: { request: Extract<SheetRequest, { kind: 'original' }>; onclose: () => void } = $props()
  const r = request
  const wordMode = !r.span
  const hebrew = wordMode
    ? ((r.uses?.strongs[0] ?? r.strongs?.[0] ?? '').startsWith('H'))
    : (r.book ?? 0) <= 39
  const font = hebrew ? "'Ezra SIL', serif" : "'Gentium Plus', serif"
  const t = reader.translation
  const esv = t?.abbreviation.toUpperCase() === 'ESV'
  /** For VoiceOver, so the words are read in their own language rather than spelled out in English. */
  const lang = hebrew ? 'he' : 'el'

  interface VerseOriginal {
    verse: number
    words: Word[]
    /** Word number → how it was matched: true by the ESV's own tagging, false a likely guess. */
    matched: Map<number, boolean>
    /** The verse in the translation being read, on one line. */
    text: string
    /** The part of `text` selected, or null when the whole verse is. */
    selected: [number, number] | null
    /** The chosen words as a phrase to look for, when they're more than one in the original. */
    phrase: Phrase | null
  }
  interface UsesView {
    strongs: string[]
    lemma: string
    translit: string
    gloss: string
    /** First sense's definition, shown above the list in word mode only. */
    definition?: string
    /** A phrase rather than one word. */
    phrase?: Phrase
    /** The list this one was opened from, by choosing words in one of its verses. */
    from?: OriginalUsesState
  }
  type Load =
    | { kind: 'loading' }
    | { kind: 'unavailable'; why: string }
    | { kind: 'word' }
    | { kind: 'ready'; verses: VerseOriginal[]; lexicon: Record<string, Entry>; morph: Record<string, string>; renderings: Record<string, [string, number][]> }

  let load = $state<Load>({ kind: 'loading' })
  /** The open word, as `verse:n`: unset to begin with, when it's the first the selection translates. */
  let picked = $state<string | null>(null)
  let chosen = $state(false)
  /** Active Every-use view (from a word card, Search word mode, or a trail breadcrumb return). */
  let uses = $state<UsesView | null>(null)
  let scroller = $state<HTMLDivElement>()
  let sheet = $state<Sheet>()

  // Closed mid-download, the download goes on for next time, but nothing more is read for this sheet.
  let alive = true
  onDestroy(() => (alive = false))
  onMount(async () => {
    try {
      await ensureOriginal()
      if (!alive) return
      if (wordMode) {
        const keys = [...new Set(r.uses?.strongs ?? r.strongs ?? [])].sort()
        if (!keys.length) {
          load = { kind: 'unavailable', why: 'The original word isn’t available.' }
          return
        }
        const [lexicon, renderings] = await Promise.all([original.lexicon(keys), original.renderings(keys)])
        if (!alive) return
        const first = lexicon[keys[0]]
        const glosses = keys.map((k) => lexicon[k]?.gloss ?? '').filter(Boolean)
        const view: UsesView = {
          strongs: keys,
          lemma: r.uses?.lemma || first?.lemma || keys[0],
          translit: (r.uses?.translit || first?.translit || '').replace(/\./g, ''),
          gloss: r.uses?.gloss || groupGloss(glosses),
          definition: first?.definition || '',
        }
        load = { kind: 'word' }
        await openUses(view, mergeRenderings(renderings, keys), glosses, r.uses)
        return
      }
      const built = await build()
      if (!alive) return
      load = built
      if (built.kind === 'ready' && r.uses) {
        if (r.uses.picked !== undefined) {
          picked = r.uses.picked
          chosen = true
        }
        if (r.uses.phrase) return void (await openPhrase(r.uses.phrase, r.uses))
        const glosses = r.uses.strongs.map((k) => built.lexicon[k]?.gloss ?? '').filter(Boolean)
        await openUses(
          { strongs: r.uses.strongs, lemma: r.uses.lemma, translit: r.uses.translit, gloss: r.uses.gloss, from: r.uses.from },
          mergeRenderings(built.renderings, r.uses.strongs),
          glosses,
          r.uses,
        )
      }
    } catch (e) {
      if (alive) load = { kind: 'unavailable', why: e instanceof Error ? e.message : 'The original words couldn’t be opened.' }
    }
  })

  async function build(): Promise<Load> {
    if (!t || r.book == null || r.chapter == null || !r.span) return { kind: 'unavailable', why: 'There’s no Bible open.' }
    const texts = await db.range(t.id, r.book, r.chapter, r.span.startVerse, r.span.endVerse)
    const wordsBy = await original.words(r.book, r.chapter, texts.map((v) => v.verse))
    // One lookup for all the words of every verse, used to match and to show them.
    const strongs = [...new Set(Object.values(wordsBy).flat().map((w) => w.strong))]
    const [lexicon, renderings] = await Promise.all([original.lexicon(strongs), original.renderings(strongs)])
    const verses: VerseOriginal[] = []
    for (const v of texts) {
      const words = wordsBy[v.verse] ?? []
      const line = v.text.replace(/\n/g, ' ')
      const range = within(r.span, v.verse, v.text.length)
      // A whole verse chosen has no words to match: every word is in it.
      const firstChar = line.search(/\S/)
      const lastChar = line.length - 1 - (line.match(/\s*$/)?.[0].length ?? 0)
      const whole = !range || !line.trim() || (range[0] <= firstChar && range[1] - 1 >= lastChar)
      if (whole || !words.length) {
        verses.push({ verse: v.verse, words, matched: new Map(), text: line, selected: null, phrase: null })
        continue
      }
      const matched = new Map<number, boolean>()
      if (esv) {
        // The ESV words the selection touches, as its tagging counts them. A Strong's number that comes more than
        // once in the verse goes to the same occurrence in the original: the second "God" to the second θεός.
        const tags = await original.esv(r.book, r.chapter, v.verse)
        const seen = new Map<string, number>()
        const missing: [number, number][] = []
        esvWords(v.text).forEach(([a, b], i) => {
          const touched = a < range[1] && b > range[0]
          if (touched && tags[i + 1]?.length && !tags[i + 1].some((s) => words.some((w) => w.strong === s))) missing.push([a, b])
          for (const strong of tags[i + 1] ?? []) {
            const nth = seen.get(strong) ?? 0
            seen.set(strong, nth + 1)
            if (!touched) continue
            const same = words.filter((w) => w.strong === strong)
            const w = same[nth] ?? same[0]
            if (w) matched.set(w.n, true)
          }
        })
        // Tagged with a word this verse hasn't got (another Hebrew "not"): the likely one, by its meaning.
        for (const [a, b] of missing) {
          const word = v.text.slice(a, b)
          if (stopWords.has(word.toLowerCase())) continue
          for (const n of likely(englishWords(word, a / v.text.length, b / v.text.length), words, lexicon, renderings).keys()) {
            if (!matched.has(n)) matched.set(n, false)
          }
        }
      }
      // Where the tagging is silent, or for other translations, the likely words.
      const chosenText = v.text.slice(range[0], range[1])
      let together: Set<number> | null = null
      if (!matched.size) {
        const english = englishWords(chosenText, range[0] / v.text.length, range[1] / v.text.length)
        for (const n of likely(english, words, lexicon, renderings).keys()) matched.set(n, false)
        together = withPrepositions(chosenText, words, matched.keys())
      }
      const phrase = phraseOf(words, together ?? new Set(matched.keys()), chosenText)
      verses.push({ verse: v.verse, words, matched, text: line, selected: range, phrase })
    }
    if (verses.every((v) => !v.words.length)) return { kind: 'unavailable', why: 'The original words for this verse aren’t available.' }
    const morph = await original.morph([...new Set(verses.flatMap((v) => v.words.map((w) => w.morph)))])
    return { kind: 'ready', verses, lexicon, morph, renderings }
  }

  const open = $derived.by(() => {
    if (chosen) return picked
    if (load.kind !== 'ready') return null
    for (const v of load.verses) {
      const w = v.words.find((w) => v.matched.has(w.n))
      if (w) return `${v.verse}:${w.n}`
    }
    return null
  })

  async function tapWord(verse: number, n: number) {
    const key = `${verse}:${n}`
    picked = open === key ? null : key
    chosen = true
    if (picked == null) return
    // Its card's top brought into view, so the verse above stays in sight for the next word.
    await tick()
    await new Promise(requestAnimationFrame)
    const card = scroller?.querySelector<HTMLElement>('.card')
    if (!card || !scroller) return
    const box = scroller.getBoundingClientRect()
    const top = card.getBoundingClientRect().top
    const below = top + Math.min(card.offsetHeight, 180) - box.bottom
    const above = box.top + 8 - top
    if (below > 0) scroller.scrollBy({ top: below + 12, behavior: 'smooth' })
    else if (above > 0) scroller.scrollBy({ top: -above - 12, behavior: 'smooth' })
  }

  // --- words of the original chosen by pressing and holding ---

  /** Words `anchor` to `to` of `line`: a verse's, or the part of it a list shows. */
  interface Held { book: number; chapter: number; verse: number; line: { n: number; text: string }[]; anchor: number; to: number }
  let held = $state.raw<Held | null>(null)
  const heldFrom = $derived(held ? Math.min(held.anchor, held.to) : -1)
  const heldTo = $derived(held ? Math.max(held.anchor, held.to) : -2)
  const heldWords = $derived(held ? held.line.slice(heldFrom, heldTo + 1) : [])
  const isHeld = (u: { book?: number; chapter?: number; verse: number }, i: number) =>
    !!held && held.verse === u.verse && held.chapter === u.chapter && held.book === u.book && i >= heldFrom && i <= heldTo
  /** The whole verse the held words are from, for what they mean and what to look for. */
  let heldVerse = $state.raw<{ key: string; words: Word[] } | null>(null)
  $effect(() => {
    const h = held
    if (!h) return
    const key = keyOf(h)
    if (untrack(() => heldVerse)?.key === key) return
    original.words(h.book, h.chapter, [h.verse]).then((by) => {
      if (alive && held && keyOf(held) === key) heldVerse = { key, words: by[h.verse] ?? [] }
    }, () => {})
  })
  const heldFound = $derived.by(() => {
    if (!held || heldVerse?.key !== keyOf(held)) return null
    const numbers = new Set(heldWords.map((w) => w.n))
    return { meaning: meaning(heldVerse.words.filter((w) => numbers.has(w.n))), ...lookUp(heldVerse.words, numbers) }
  })
  const verseLine = (v: VerseOriginal) => v.words.map((w) => ({ n: w.n, text: w.text }))

  /** A tap on word `i` with words held: taken in if it's outside, let go if it's at an end, or the new end. */
  function tapHeld(i: number) {
    if (!held) return
    if (i < heldFrom || i > heldTo) held = { ...held, anchor: Math.min(heldFrom, i), to: Math.max(heldTo, i) }
    else if (heldFrom === heldTo) held = null
    else if (i === heldFrom) held = { ...held, anchor: i + 1, to: heldTo }
    else held = { ...held, anchor: heldFrom, to: i === heldTo ? i - 1 : i }
  }

  async function copyHeld() {
    try {
      await navigator.clipboard.writeText(joined(heldWords))
      nav.say('Copied')
    } catch {
      nav.say('Couldn’t copy')
    }
  }

  async function usesOfHeld() {
    const found = heldFound
    if (!found) return
    const from = uses ? listState() : undefined
    if (found.phrase) return void openPhrase(found.phrase, undefined, from)
    if (!found.word) return
    const strongs = [found.word.strong]
    const [lexicon, renderings] = await Promise.all([original.lexicon(strongs), original.renderings(strongs)])
    const e = lexicon[strongs[0]]
    if (alive) openUses(
      { strongs, lemma: e?.lemma || found.word.text, translit: (e?.translit || found.word.translit).replace(/\./g, ''), gloss: e?.gloss || '', from },
      mergeRenderings(renderings, strongs),
      e?.gloss ? [e.gloss] : [],
    )
  }

  const language = (v: VerseOriginal) => (!hebrew ? 'Greek' : isAramaic(v.words) ? 'Aramaic' : 'Hebrew')
  const selecting = $derived(load.kind === 'ready' && load.verses.some((v) => v.selected))

  async function copyWord(w: Word, e?: Entry) {
    const text = formatWordNote(w, e)
    try {
      await navigator.clipboard.writeText(text)
      nav.say('Copied')
    } catch {
      nav.say('Couldn’t copy')
    }
  }

  function addWordToNote(verse: number, w: Word, e?: Entry) {
    if (r.book == null || r.chapter == null) return
    const text = formatWordNote(w, e)
    primeKeyboard()
    nav.close()
    if (reader.current.book !== r.book || reader.current.chapter !== r.chapter) {
      reader.jumpTo(r.book, r.chapter, verse, false)
    }
    if (settings.value.marginNotes) {
      nav.noteDraft = { book: r.book, chapter: r.chapter, start: verse, end: verse, seed: text }
    } else {
      nav.open({ kind: 'annotate', book: r.book, chapter: r.chapter, start: verse, end: verse, focusNote: true, seed: text })
    }
  }

  // --- every use ---
  const PAGE = 40
  let useList = $state<Use[] | null>(null)
  let useTexts = $state<Record<string, string | null>>({})
  let useMarks = $state<Record<string, [number, number][]>>({})
  let useRenderings = $state<[string, number][]>([])
  let useGlosses = $state<string[]>([])
  let askedKeys = new Set<string>()
  /** Rows on the page so far: a common word is in thousands of verses, so more come as the list nears its end. */
  let shown = $state(PAGE * 2)
  /** A phrase's verses for each way of asking, how it's being asked now, and for each of its words the Strong's numbers and English stems that show where it is in a verse. */
  let phraseUses = $state.raw<Record<Together, Use[]> | null>(null)
  let together = $state<Together>('order')
  let phraseWords: { strongs: Set<string>; stems: Set<string> }[] = []
  /** Filters active on the Every-use list. */
  let bookFilter = $state<number | null>(null)
  let renderingFilter = $state<string | null>(null)
  let allTextsLoaded = $state(false)
  let loadingAll = $state(false)
  /** Counts each list opened, so an answer for one left behind (Back, then the same word again) is dropped. */
  let generation = 0
  const keyOf = (u: { book: number; chapter: number; verse: number }) => `${u.book}:${u.chapter}:${u.verse}`

  async function openUses(
    view: UsesView,
    renderings: [string, number][],
    glosses: string[],
    restore?: OriginalUsesState,
  ) {
    const g = ++generation
    uses = view
    held = null
    useRenderings = renderings
    useGlosses = glosses
    useList = null
    useTexts = {}
    useMarks = {}
    askedKeys = new Set()
    phraseUses = null
    phraseWords = []
    together = restore?.together ?? 'order'
    bookFilter = restore?.bookFilter ?? null
    renderingFilter = restore?.renderingFilter ?? null
    allTextsLoaded = false
    loadingAll = false
    shown = restore?.shown ?? PAGE * 2
    wordFullEntry = false
    wordLongEntry = false
    if (!restore) scroller?.scrollTo({ top: 0 })
    if (view.phrase) {
      const found = await original.phrase(view.phrase)
      const strongs = found.strongs.flat()
      const [lexicon, english] = await Promise.all([original.lexicon(strongs), original.renderings(strongs)])
      if (g !== generation || !alive) return
      phraseWords = found.strongs.map((keys) => ({
        strongs: new Set(keys),
        stems: englishStems(keys.map((k) => lexicon[k]?.gloss ?? ''), mergeRenderings(english, keys)),
      }))
      phraseUses = found.uses
      useList = found.uses[together]
    } else {
      const list = await original.uses(view.strongs)
      if (g !== generation || !alive) return
      useList = list
    }
    if (renderingFilter != null) {
      await loadAllUses(g)
      if (g !== generation || !alive) return
    }
    if (restore && restore.scrollTop > 0) {
      await tick()
      await new Promise(requestAnimationFrame)
      if (g === generation && alive && scroller) scroller.scrollTop = restore.scrollTop
    }
  }

  function showUses(w: Word) {
    if (load.kind !== 'ready') return
    const e = load.lexicon[w.strong]
    const strongs = [w.strong]
    openUses(
      {
        strongs,
        lemma: e?.lemma || w.text,
        translit: (e?.translit || w.translit).replace(/\./g, ''),
        gloss: e?.gloss || '',
      },
      mergeRenderings(load.renderings, strongs),
      e?.gloss ? [e.gloss] : [],
    )
  }

  /** Every verse with the phrase the chosen words make. */
  function openPhrase(chosen: Phrase, restore?: OriginalUsesState, from = restore?.from) {
    // A plain copy: the reactive one can't be sent to the worker.
    const phrase = $state.snapshot(chosen)
    return openUses({ strongs: phrase.keys, lemma: phrase.text, translit: '', gloss: '', phrase, from }, [], [], restore)
  }

  const togetherLabels: Record<Together, [chip: string, item: string]> = {
    order: ['As a phrase', 'As a phrase'],
    near: ['Any order', 'Close together, any order'],
    verse: ['Same verse', 'Anywhere in the verse'],
  }
  function setTogether(how: Together) {
    if (!phraseUses || how === together) return
    together = how
    useList = phraseUses[how]
    if (bookFilter != null && !useList.some((u) => u.book === bookFilter)) bookFilter = null
    // The texts already read stay; which of their words are marked depends on how the phrase was asked for.
    askedKeys = new Set()
    shown = PAGE * 2
    scroller?.scrollTo({ top: 0 })
  }
  const togetherMenuItems = $derived.by<MenuItem[]>(() => {
    const found = phraseUses
    return found
      ? (['order', 'near', 'verse'] as const).map((how) => ({
          label: `${togetherLabels[how][1]} · ${found[how].length}`,
          checked: together === how,
          run: () => setTogether(how),
        }))
      : []
  })
  /** Worth asking only when it changes what's found. */
  const showTogether = $derived(!!phraseUses && phraseUses.verse.length > phraseUses.order.length)

  /** A list left for another, as it was. */
  async function reopen(s: OriginalUsesState) {
    if (s.phrase) return openPhrase(s.phrase, s)
    const [lexicon, renderings] = await Promise.all([original.lexicon(s.strongs), original.renderings(s.strongs)])
    if (!alive) return
    const glosses = s.strongs.map((k) => lexicon[k]?.gloss ?? '').filter(Boolean)
    return openUses({ strongs: s.strongs, lemma: s.lemma, translit: s.translit, gloss: s.gloss, from: s.from }, mergeRenderings(renderings, s.strongs), glosses, s)
  }

  function closeUses() {
    generation++
    held = null
    const from = uses?.from
    if (from) return void reopen($state.snapshot(from) as OriginalUsesState)
    if (wordMode) {
      if (sheet) sheet.dismiss()
      else onclose()
      return
    }
    uses = null
    bookFilter = null
    renderingFilter = null
    loadingAll = false
  }

  /** How the word is usually put into English, for finding it in a translation without the ESV's tagging. */
  function englishStems(glosses: string[], renderings: [string, number][]) {
    const total = Math.max(renderings.reduce((a, x) => a + x[1], 0), 1)
    const phrases = [...renderings.filter((x) => x[1] * 50 >= total).map((x) => x[0]), ...glosses]
    return new Set(
      phrases.flatMap((p) => [...p.matchAll(/\p{L}+/gu)].map((m) => m[0].toLowerCase()))
        .filter((x) => !stopWords.has(x) && !markedNever.has(x)).map(stem).filter((x) => x.length > 2),
    )
  }

  /** Reads verse texts and highlights for any verses in `slice` not yet requested. */
  async function wantVerses(slice: Use[], g = generation) {
    const view = uses
    if (!view || !t || !slice.length) return
    const needed = slice.filter((u) => {
      const k = keyOf(u)
      if (askedKeys.has(k)) return false
      askedKeys.add(k)
      return true
    })
    if (!needed.length) return
    const strongSet = new Set(view.strongs)
    const stems = esv ? null : englishStems(useGlosses, useRenderings)
    const groups = new Map<string, Use[]>()
    for (const u of needed) {
      const ck = `${u.book}:${u.chapter}`
      const arr = groups.get(ck)
      if (arr) arr.push(u)
      else groups.set(ck, [u])
    }
    const texts: Record<string, string | null> = {}
    const marks: Record<string, [number, number][]> = {}
    await Promise.all([...groups.values()].map(async (group) => {
      const verses = await db.range(t.id, group[0].book, group[0].chapter, Math.min(...group.map((u) => u.verse)), Math.max(...group.map((u) => u.verse)))
      const by = new Map(verses.map((v) => [v.verse, v.text]))
      await Promise.all(group.map(async (u) => {
        const text = by.get(u.verse)
        const k = keyOf(u)
        if (text == null) return void (texts[k] = null)
        texts[k] = text.replace(/\n/g, ' ')
        if (esv) {
          const tags = await original.esv(u.book, u.chapter, u.verse)
          const words = esvWords(text)
          marks[k] = phraseWords.length
            ? closestMarks(text, phraseWords.map((p) => words.filter((_, i) => tags[i + 1]?.some((s) => p.strongs.has(s)))), u.times)
            : words.filter((_, i) => tags[i + 1]?.some((s) => strongSet.has(s)))
        } else if (phraseWords.length) {
          const words = [...text.matchAll(/\p{L}+/gu)].map((m): [number, number, string] => [m.index!, m.index! + m[0].length, stem(m[0])])
          marks[k] = closestMarks(text, phraseWords.map((p) => words.filter((w) => p.stems.has(w[2])).map((w): [number, number] => [w[0], w[1]])), u.times)
        } else {
          marks[k] = [...text.matchAll(/\p{L}+/gu)].filter((m) => stems!.has(stem(m[0]))).map((m) => [m.index!, m.index! + m[0].length])
        }
      }))
    }))
    if (g !== generation || !alive) return
    useTexts = { ...useTexts, ...texts }
    useMarks = { ...useMarks, ...marks }
  }

  /** Loads every listed verse's text (in pages) the first time the Translated filter is used. */
  async function loadAllUses(g = generation) {
    const list = useList
    if (!list || allTextsLoaded || loadingAll) return
    loadingAll = true
    try {
      for (let i = 0; i < list.length; i += PAGE) {
        if (g !== generation || !alive) return
        await wantVerses(list.slice(i, i + PAGE), g)
      }
      if (g === generation && alive) allTextsLoaded = true
    } finally {
      if (g === generation && alive) loadingAll = false
    }
  }

  const perBookAll = $derived.by(() => {
    const m = new Map<number, number>()
    for (const u of useList ?? []) m.set(u.book, (m.get(u.book) ?? 0) + 1)
    return m
  })

  const qualifyingRenderings = $derived(useList ? filterableRenderings(useRenderings, useList.length) : [])

  const filteredList = $derived.by<Use[] | null>(() => {
    if (!useList) return null
    let list = useList
    if (bookFilter != null) list = list.filter((u) => u.book === bookFilter)
    if (renderingFilter != null) {
      if (!allTextsLoaded) return []
      const target = renderingFilter
      list = list.filter((u) => {
        const k = keyOf(u)
        return matchesRendering(useTexts[k] ?? null, useMarks[k], esv, target)
      })
    }
    return list
  })

  const perBook = $derived.by(() => {
    const m = new Map<number, number>()
    for (const u of filteredList ?? []) m.set(u.book, (m.get(u.book) ?? 0) + 1)
    return m
  })

  const isFiltered = $derived(bookFilter != null || renderingFilter != null)

  function setBookFilter(b: number | null) {
    bookFilter = b
    shown = PAGE * 2
    scroller?.scrollTo({ top: 0 })
  }

  function setRenderingFilter(eng: string | null) {
    renderingFilter = eng
    shown = PAGE * 2
    scroller?.scrollTo({ top: 0 })
    if (eng != null && !allTextsLoaded) loadAllUses(generation)
  }

  const bookMenuItems = $derived.by<MenuItem[]>(() => {
    const items: MenuItem[] = [
      { label: 'All books', checked: bookFilter === null, run: () => setBookFilter(null) },
    ]
    const fromBook = !wordMode && r.book && perBookAll.has(r.book) ? r.book : null
    if (fromBook != null) {
      items.push({
        label: `This book (${getBook(fromBook).name}) · ${perBookAll.get(fromBook)}`,
        checked: bookFilter === fromBook,
        run: () => setBookFilter(fromBook),
      })
    }
    for (const [b, n] of perBookAll) {
      if (b === fromBook) continue
      items.push({
        label: `${getBook(b).name} · ${n}`,
        checked: bookFilter === b,
        run: () => setBookFilter(b),
      })
    }
    return items
  })

  const translatedMenuItems = $derived.by<MenuItem[]>(() => [
    { label: 'Any', checked: renderingFilter === null, run: () => setRenderingFilter(null) },
    ...qualifyingRenderings.map(([eng, count]) => ({
      label: `${eng} · ${count}`,
      checked: renderingFilter === eng,
      run: () => setRenderingFilter(eng),
    })),
  ])

  const showFilters = $derived(!!uses && !!useList && (perBookAll.size >= 2 || qualifyingRenderings.length >= 2 || showTogether))

  // The visible rows have their verses read; one marker at the end brings the next rows as it nears the screen.
  $effect(() => {
    if (!filteredList || loadingAll) return
    const visible = filteredList.slice(0, shown)
    for (let i = 0; i < visible.length; i += PAGE) {
      wantVerses(visible.slice(i, i + PAGE))
    }
  })

  let end = $state<HTMLElement>()
  $effect(() => {
    const el = end
    if (!el || !scroller) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) shown += PAGE * 2
    }, { root: scroller, rootMargin: '600px 0px' })
    observer.observe(el)
    return () => observer.disconnect()
  })

  function timesIn(list: Use[]) {
    const times = list.reduce((a, u) => a + u.times, 0)
    const verses = list.length
    return times === verses ? `${times} ${times === 1 ? 'verse' : 'verses'}` : `${times} times in ${verses} verses`
  }

  const usesSubtitle = $derived.by(() => {
    if (!uses) return ''
    const chosen = uses.phrase ? `“${uses.phrase.english}”` : uses.gloss
    if (!useList) return chosen
    if (isFiltered && !loadingAll && filteredList) {
      const total = useList.length
      const countText = `${filteredList.length} of ${total} ${total === 1 ? 'verse' : 'verses'}`
      return [chosen, countText].filter(Boolean).join(' · ')
    }
    return [chosen, timesIn(useList)].filter(Boolean).join(' · ')
  })

  /** Text split around marked ranges, for marking without HTML. */
  function pieces(text: string, ranges: [number, number][]) {
    const out: { text: string; on: boolean }[] = []
    let at = 0
    for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
      if (a < at) continue
      if (a > at) out.push({ text: text.slice(at, a), on: false })
      out.push({ text: text.slice(a, b), on: true })
      at = b
    }
    if (at < text.length) out.push({ text: text.slice(at), on: false })
    return out
  }

  /** The list as it is now, to come back to. */
  function listState(): OriginalUsesState | undefined {
    return uses
      ? {
          strongs: uses.strongs,
          lemma: uses.lemma,
          translit: uses.translit,
          gloss: uses.gloss,
          phrase: uses.phrase && $state.snapshot(uses.phrase),
          together: uses.phrase && together,
          from: uses.from && ($state.snapshot(uses.from) as OriginalUsesState),
          bookFilter,
          renderingFilter,
          scrollTop: scroller?.scrollTop ?? 0,
          shown,
          picked: wordMode ? undefined : open,
        }
      : undefined
  }

  function openUse(u: Use) {
    const state = listState()
    if (state) nav.trail = [...nav.trail, { ...r, uses: state }]
    reader.jumpTo(u.book, u.chapter, u.verse, false)
    if (nav.stack.length > 1) nav.home()
    else if (sheet) sheet.dismiss()
    else onclose()
  }

  // A long dictionary entry starts short, with a way to the rest (word card: 5 lines; word mode: 3 lines).
  let fullEntry = $state(false)
  let longEntry = $state(false)
  $effect(() => {
    void open
    fullEntry = false
    longEntry = false
  })
  function measure(el: HTMLElement) {
    const check = () => (longEntry = fullEntry || el.scrollHeight > el.clientHeight + 1)
    const ro = new ResizeObserver(() => requestAnimationFrame(check))
    ro.observe(el)
    requestAnimationFrame(check)
    return { destroy: () => ro.disconnect() }
  }

  let wordFullEntry = $state(false)
  let wordLongEntry = $state(false)
  function measureWord(el: HTMLElement) {
    const check = () => (wordLongEntry = wordFullEntry || el.scrollHeight > el.clientHeight + 1)
    const ro = new ResizeObserver(() => requestAnimationFrame(check))
    ro.observe(el)
    requestAnimationFrame(check)
    return { destroy: () => ro.disconnect() }
  }
</script>

<Sheet bind:this={sheet} {onclose} keepHeight bind:scroller>
  {#snippet header()}
    {#if uses}
      <div class="uses-head">
        <button class="back pressable" aria-label={wordMode ? 'Close' : 'Back to the words'} onclick={closeUses}>{#if wordMode}<X size={24} strokeWidth={2.2} />{:else}<ChevronLeft size={26} strokeWidth={2.2} />{/if}</button>
        <div>
          <h2 id="original-title" class:phrase-title={!!uses.phrase} dir={uses.phrase && hebrew ? 'rtl' : 'ltr'}><span style:font-family={font} {lang}>{uses.lemma}</span>{#if uses.translit}{' '}<i>{uses.translit}</i>{/if}</h2>
          <p class="sub">{usesSubtitle}</p>
        </div>
      </div>
      {#if showFilters}
        <div class="filters" role="presentation" onpointerdown={(e) => e.stopPropagation()}>
          {#if showTogether}
            <Menu align="left" label="How close together" header="The words come" items={togetherMenuItems}>
              <span class="chip" class:on={together !== 'order'}>
                <span>{togetherLabels[together][0]}</span>
                <ChevronDown size={14} strokeWidth={2.4} />
              </span>
            </Menu>
          {/if}
          {#if perBookAll.size >= 2}
            <Menu align="left" label="Filter by book" items={bookMenuItems}>
              <span class="chip" class:on={bookFilter != null}>
                <span>{bookFilter != null ? getBook(bookFilter).name : 'All books'}</span>
                <ChevronDown size={14} strokeWidth={2.4} />
              </span>
            </Menu>
          {/if}
          {#if qualifyingRenderings.length >= 2}
            <Menu align="left" label="Filter by translation" header="As the BSB translates it" items={translatedMenuItems}>
              <span class="chip" class:on={renderingFilter != null}>
                <span>{renderingFilter ?? 'Translated'}</span>
                <ChevronDown size={14} strokeWidth={2.4} />
              </span>
            </Menu>
          {/if}
        </div>
      {/if}
    {:else if !wordMode && r.book != null && r.chapter != null && r.span}
      <h2 id="original-title">Original text</h2>
      <p class="sub head-sub">{reference(r.book, r.chapter, r.span.startVerse, r.span.endVerse)} · tap or hold a word</p>
    {:else}
      <h2 id="original-title">Original text</h2>
    {/if}
  {/snippet}

  {#if uses}
    <div class="uses">
      {#if wordMode && uses.definition}
        <div class="word-entry">
          <div class="definition word-def reading" class:full={wordFullEntry} use:measureWord>{@html sanitize(uses.definition)}</div>
          {#if wordLongEntry || wordFullEntry}
            <button class="more pressable" onclick={() => (wordFullEntry = !wordFullEntry)}>{wordFullEntry ? 'Shorter' : 'Full entry'}</button>
          {/if}
        </div>
      {/if}
      {#if !useList || loadingAll}
        <div class="spin" role="status" aria-label="Loading"></div>
      {:else if filteredList && filteredList.length === 0}
        <p class="empty-uses">
          {#if renderingFilter}
            No verses where the {t?.abbreviation ?? 'translation'} has “{renderingFilter}”.
          {:else}
            {uses.phrase ? 'No verses have these words as a phrase.' : 'No verses match this filter.'}
          {/if}
        </p>
      {:else if filteredList}
        {#each filteredList.slice(0, shown) as u, i (keyOf(u))}
          {#if i === 0 || filteredList[i - 1].book !== u.book}
            {@const n = perBook.get(u.book) ?? 0}
            <div class="book-head" class:first={i === 0}><span>{getBook(u.book).name}</span><span class="count">{n} {n === 1 ? 'verse' : 'verses'}</span></div>
          {/if}
          {@const k = keyOf(u)}
          <button class="use pressable" onclick={() => openUse(u)}>
            <span class="ref">{reference(u.book, u.chapter, u.verse, u.verse)}{u.times > 1 ? ` · ${u.times} times` : ''}</span>
            {#if u.line}
              {@const line = u.line}
              <span class="use-orig" dir={hebrew ? 'rtl' : 'ltr'} style:font-family={font} {lang}
                use:holdToChoose={{ choose: (anchor, to) => (held = { book: u.book, chapter: u.chapter, verse: u.verse, line, anchor, to }) }}
              >{#each line as w, i (w.n)}{#if i}<span class:held={isHeld(u, i) && isHeld(u, i - 1)}>{gap(line[i - 1], w)}</span>{/if}<span data-w={i} class:held={isHeld(u, i)}>{w.text}</span>{/each}</span>
            {/if}
            <span class="use-text reading">
              {#if k in useTexts}
                {#if useTexts[k] == null}<span class="none">Not in this translation.</span>
                {:else}{#each pieces(useTexts[k]!, useMarks[k] ?? []) as p}{#if p.on}<b>{p.text}</b>{:else}{p.text}{/if}{/each}{/if}
              {/if}
            </span>
          </button>
        {/each}
        {#if shown < filteredList.length}<div class="spin" role="status" aria-label="Loading more" bind:this={end}></div>{/if}
      {/if}
    </div>
  {:else}
    <div class="body">
      {#if load.kind === 'loading'}
        {#if download.value != null}
          <div class="download">
            <p>Downloading the Hebrew and Greek, once. It’s kept on this phone for next time.</p>
            <div class="bar" role="progressbar" aria-label="Download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(download.value * 100)}><span style:width="{Math.round(download.value * 100)}%"></span></div>
          </div>
        {:else}
          <div class="spin" role="status" aria-label="Loading"></div>
        {/if}
      {:else if load.kind === 'unavailable'}
        <p class="sub">{load.why}</p>
      {:else if load.kind === 'ready'}
        {@const l = load}
        {#if selecting && l.verses.every((v) => !v.matched.size)}
          <p class="sub">No word here could be matched with confidence to the words you chose.</p>
        {/if}
        {#each l.verses as v (v.verse)}
          <section>
            <h3>{l.verses.length === 1 ? language(v) : `Verse ${v.verse} · ${language(v)}`}</h3>
            {#if !v.words.length}
              <p class="sub">This verse isn’t in the original text the app has.</p>
            {:else}
              {#if v.phrase}
                {@const p = v.phrase}
                <button class="phrase pressable" onclick={() => openPhrase(p)}>
                  <TextSearch size={20} strokeWidth={2.2} />
                  <span>
                    <span class="phrase-text" dir={hebrew ? 'rtl' : 'ltr'} style:font-family={font} {lang}>{p.text}</span>
                    <span class="phrase-label">Every use of this phrase</span>
                  </span>
                </button>
              {/if}
              {@const at = { book: r.book!, chapter: r.chapter!, verse: v.verse }}
              {@const holding = !!held && held.verse === v.verse}
              <div class="interlinear" dir={hebrew ? 'rtl' : 'ltr'} use:holdToChoose={{ choose: (anchor, to) => (held = { ...at, line: verseLine(v), anchor, to }) }}>
                {#each v.words as w, i (w.n)}
                  {@const on = held ? isHeld(at, i) : open === `${v.verse}:${w.n}`}
                  <button class="cell" class:on class:matched={!held && v.matched.has(w.n)} data-w={i} aria-pressed={on} onclick={() => (holding ? tapHeld(i) : tapWord(v.verse, w.n))}>
                    <span class="orig" style:font-family={font} {lang}>{w.text}</span>
                    <span class="tl" dir="ltr">{w.translit}</span>
                    <span class="gl" dir="ltr">{plainGloss(w.gloss)}</span>
                  </button>
                {/each}
              </div>
            {/if}
            <!-- The verse as the translation has it, the chosen words standing out. -->
            <p class="english">
              {#if v.selected}{v.text.slice(0, v.selected[0])}<b>{v.text.slice(v.selected[0], v.selected[1])}</b>{v.text.slice(v.selected[1])}{:else}{v.text}{/if}
              <span class="abbr">{t?.abbreviation}</span>
            </p>
            {#if open?.startsWith(`${v.verse}:`)}
              {@const w = v.words.find((x) => `${v.verse}:${x.n}` === open)}
              {#if w}
                {@const e = l.lexicon[w.strong]}
                {@const sure = v.matched.get(w.n)}
                {@const lemma = e?.lemma && e.lemma !== w.text ? e.lemma : null}
                {@const meaning = e?.gloss || null}
                {@const renderings = l.renderings[w.strong] ?? []}
                {#key open}
                  <div class="card" in:fade={{ duration: 200, delay: 40 }}>
                    <div class="card-head">
                      <p class="word" dir="ltr" data-w="0" use:holdToChoose={{ choose: () => { const i = v.words.indexOf(w); held = { book: r.book!, chapter: r.chapter!, verse: v.verse, line: verseLine(v), anchor: i, to: i } } }}><span style:font-family={font} {lang}>{w.text}</span> <i>{w.translit}</i></p>
                      <button class="close pressable" aria-label="Close" onclick={() => { picked = null; chosen = true }}><X size={20} strokeWidth={2.2} /></button>
                    </div>
                    <p class="gloss">{plainGloss(w.gloss)}</p>
                    {#if sure != null}
                      <p class="sure">{sure ? 'Behind the words you chose, by the ESV’s own tagging' : 'Likely behind the words you chose'}</p>
                    {/if}
                    {#if lemma || meaning}
                      <p class="lemma" dir="ltr">
                        {#if lemma}From <span style:font-family={font} {lang} class="lemma-word">{lemma}</span>{#if meaning}{` · ${meaning}`}{/if}{:else}Dictionary meaning: {meaning}{/if}
                      </p>
                    {/if}
                    {#if l.morph[w.morph]}<p class="morph">{l.morph[w.morph]}</p>{/if}
                    {#if e?.definition}
                      <div class="definition reading" class:full={fullEntry} use:measure>{@html sanitize(e.definition)}</div>
                      {#if longEntry || fullEntry}
                        <button class="more pressable" onclick={() => (fullEntry = !fullEntry)}>{fullEntry ? 'Shorter' : 'Full entry'}</button>
                      {/if}
                    {/if}
                    {#if renderings.length}
                      <p class="morph">Translated in the BSB as {renderings.slice(0, 6).map(([x, n]) => `${x} (${n})`).join(', ')}</p>
                    {/if}
                    {#if w.strong}
                      <button class="every pressable" onclick={() => showUses(w)}><TextSearch size={18} strokeWidth={2.2} />Every use of this word</button>
                    {/if}
                    <div class="card-actions">
                      <button class="quiet pressable" onclick={() => copyWord(w, e)}>Copy</button>
                      <button class="quiet pressable" onclick={() => addWordToNote(v.verse, w, e)}>Add to note</button>
                    </div>
                  </div>
                {/key}
              {/if}
            {/if}
          </section>
        {/each}
      {/if}
    </div>
  {/if}
  {#if held}
    <div class="held-bar" transition:fade={{ duration: 140 }}>
      <button class="bar-icon pressable" aria-label="Clear selection" onclick={() => (held = null)}><X size={21} strokeWidth={2.2} /></button>
      <div class="held-text">
        <span class="held-orig" dir={hebrew ? 'rtl' : 'ltr'} style:font-family={font} {lang}>{joined(heldWords)}</span>
        <span class="held-gloss">{heldFound?.meaning ?? ''}&nbsp;</span>
      </div>
      <button class="bar-icon pressable" aria-label="Copy" onclick={copyHeld}><Copy size={19} strokeWidth={2.2} /></button>
      <button class="held-uses pressable" disabled={!heldFound} onclick={usesOfHeld}>Every use</button>
    </div>
  {/if}
</Sheet>

<style>
  /* Accent text on the sheet's raised fills: in dark it's lifted towards white to stay readable (WCAG AA). */
  .body, .uses, .filters { --ink: var(--tint); }
  :global([data-theme='dark']) .body,
  :global([data-theme='dark']) .uses,
  :global([data-theme='dark']) .filters { --ink: color-mix(in srgb, var(--tint) 65%, white); }
  h2 { font: var(--t-title2); margin: 0; padding: 0 20px; }
  .head-sub { padding: 2px 20px 10px; }
  .sub { font: var(--t-subhead); color: var(--label-2); margin: 0; }
  .body { padding: 6px 16px 32px; display: flex; flex-direction: column; gap: 22px; }
  section { display: flex; flex-direction: column; gap: 10px; }
  h3 { font: 600 13px/18px var(--font-ui); letter-spacing: 0.06em; text-transform: uppercase; color: var(--tint); margin: 0 4px; }
  .interlinear { display: flex; flex-wrap: wrap; gap: 6px 2px; }
  .cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 40px;
    max-width: 168px;
    padding: 6px 8px;
    border-radius: 12px;
    color: var(--label);
    transition: background 0.2s, color 0.2s;
    -webkit-tap-highlight-color: transparent;
  }
  .cell.matched { background: var(--fill-2); }
  .cell.matched .orig { color: var(--ink); }
  .cell.on { background: var(--tint-fill); color: #fff; }
  .cell.on .orig, .cell.on .tl { color: #fff; }
  .orig { font-size: 23px; line-height: 34px; white-space: nowrap; }
  .tl { font: italic 500 11px/15px var(--font-ui); color: var(--label-2); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gl {
    font: 400 13px/17px var(--font-ui);
    text-align: center;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .phrase {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    padding: 10px 16px;
    border-radius: 16px;
    background: color-mix(in srgb, var(--tint) 16%, transparent);
    color: var(--ink);
    text-align: left;
  }
  .phrase > span { min-width: 0; flex: 1; display: flex; flex-direction: column; align-items: flex-start; }
  .phrase-text {
    font-size: 20px;
    line-height: 30px;
    color: var(--label);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .phrase-label { font: 600 14px/19px var(--font-ui); }
  .english { margin: 0 4px; font: var(--t-subhead); color: var(--label-2); }
  .english b { color: var(--label); font-weight: 600; }
  .abbr { font: 600 11px/1 var(--font-ui); margin-left: 4px; }
  .card {
    background: var(--fill-3);
    border-radius: 20px;
    padding: 10px 8px 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .card > :not(.card-head) { margin-right: 8px; }
  .card-head { display: flex; align-items: center; }
  .word { flex: 1; margin: 4px 0 0; font: 400 17px/1.3 var(--font-ui); }
  .word span { font-size: 30px; line-height: 40px; }
  .word i { color: var(--label-2); }
  .close { display: grid; place-items: center; width: 44px; height: 44px; color: var(--label-2); }
  .gloss { margin: 0; font: var(--t-headline); }
  .sure { margin: 0; font: 500 13px/18px var(--font-ui); color: var(--ink); }
  .lemma { margin: 0; font: var(--t-body); }
  .lemma-word { font-size: 19px; }
  .morph { margin: 0; font: var(--t-subhead); color: var(--label-2); }
  .definition {
    font-size: 16px;
    line-height: 1.5;
    display: -webkit-box;
    -webkit-line-clamp: 5;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .word-def { -webkit-line-clamp: 3; }
  .definition.full { display: block; }
  .more { align-self: flex-start; font: 600 15px/20px var(--font-ui); color: var(--ink); padding: 2px 0; }
  .every {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-top: 4px;
    padding: 10px 16px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--tint) 16%, transparent);
    color: var(--ink);
    font: 600 15px/20px var(--font-ui);
  }
  .card-actions { display: flex; align-items: center; gap: 20px; padding-top: 2px; }
  .quiet { font: 500 15px/20px var(--font-ui); color: var(--ink); padding: 4px 0; }
  .download { display: flex; flex-direction: column; gap: 12px; padding: 8px 4px; }
  .download p { margin: 0; font: var(--t-subhead); color: var(--label-2); }
  .bar { height: 4px; border-radius: 2px; background: var(--fill-2); overflow: hidden; }
  .bar span { display: block; height: 100%; background: var(--tint); transition: width 0.2s; }
  .spin {
    width: 28px;
    height: 28px;
    margin: 40px auto;
    border-radius: 50%;
    border: 3px solid var(--fill-2);
    border-top-color: var(--tint);
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  .uses-head { display: flex; align-items: flex-start; padding: 0 20px 8px 4px; }
  .uses-head h2 { padding: 4px 0 0; }
  .uses-head h2 i { font: italic 400 17px/1 var(--font-ui); color: var(--label-2); }
  .uses-head > div { min-width: 0; }
  .phrase-title {
    width: fit-content;
    max-width: 100%;
    line-height: 34px;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .back { display: grid; place-items: center; width: 40px; height: 44px; color: var(--tint); flex: none; }
  .filters {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 0 20px 10px;
  }
  .filters :global(.anchor) { min-width: 0; min-height: 36px; color: inherit; }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 32px;
    padding: 0 12px;
    border-radius: 999px;
    background: var(--fill-2);
    color: var(--label);
    font: 500 14px/18px var(--font-ui);
    white-space: nowrap;
  }
  .chip.on {
    background: color-mix(in srgb, var(--tint) 16%, transparent);
    color: var(--ink);
  }
  .uses { padding: 0 20px 32px; }
  .word-entry {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 4px 0 14px;
    border-bottom: 0.5px solid var(--separator);
    margin-bottom: 8px;
  }
  .empty-uses {
    margin: 24px 0;
    font: var(--t-subhead);
    color: var(--label-2);
    text-align: center;
  }
  .book-head { display: flex; align-items: baseline; justify-content: space-between; padding: 20px 0 4px; font: 600 15px/20px var(--font-ui); color: var(--tint); }
  .book-head.first { padding-top: 4px; }
  .count { font: 500 12px/16px var(--font-ui); color: var(--label-2); }
  .use {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    text-align: left;
    padding: 8px 0;
    content-visibility: auto;
    contain-intrinsic-size: auto 92px;
  }
  .ref { font: 600 13px/18px var(--font-ui); color: var(--label-2); }
  /* Held rather than selected by iOS, whose own loupe and menu would come up instead. */
  .interlinear, .use-orig, .word { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
  .use-orig .held { background: var(--tint-fill); color: #fff; }
  .use-orig [data-w].held { border-radius: 3px; }
  .held-bar {
    position: sticky;
    bottom: 12px;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 2px;
    margin: 0 12px 12px;
    padding: 8px 12px 8px 4px;
    border-radius: 26px;
    background: var(--bg-sheet);
    box-shadow: 0 0 0 0.5px var(--separator), 0 6px 24px rgb(0 0 0 / 0.22);
  }
  :global([data-theme='dark']) .held-bar { background: var(--cell); }
  .bar-icon { display: grid; place-items: center; width: 40px; height: 44px; flex: none; color: var(--label-2); }
  .held-text { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; }
  .held-orig, .held-gloss { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .held-orig { font-size: 19px; line-height: 27px; }
  .held-gloss { font: 400 13px/17px var(--font-ui); color: var(--label-2); }
  .held-uses { flex: none; padding: 9px 15px; border-radius: 999px; background: var(--tint-fill); color: #fff; font: 600 15px/20px var(--font-ui); }
  .use-orig { align-self: flex-start; font-size: 18px; line-height: 27px; color: var(--label); }
  .use-text {
    font-size: 16px;
    line-height: 1.45;
    min-height: 2.9em;
    color: var(--label);
    display: -webkit-box;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .use-text b { color: var(--tint); font-weight: 600; }
  .none { color: var(--label-2); }
</style>
