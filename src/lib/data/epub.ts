import JSZip from 'jszip'
import {
  CROSS_REFERENCE,
  FOOTNOTE,
  type Article,
  type Heading,
  type ParsedBible,
  type StudyNote,
  type Verse,
  type VerseMark,
} from '../types'
import { SINGLE_CHAPTER_BOOKS } from './books'

export class BibleFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BibleFormatError'
  }
}

export interface ParseEpubOptions {
  parseHtml: (html: string) => Document
  onProgress?: (fraction: number) => void
}

const VERSE_ID = /^v(\d{2})(\d{3})(\d{3})$/

/** Cross-references, footnote calls, chapter labels, parallel-passage lines, TOCs, photo links. */
const DROP_SIMPLE_SELECTOR = [
  'a.enref',
  'a.enref1',
  'a.fnref',
  'sup.calibre10',
  'sup.comma',
  'span.idx',
  'img',
  'p.cn',
  'p.tocfm',
  'p.ch',
  'p.bk1',
  'p.cs',
  'p.left',
  'h1.book',
  'p.sl5s', // NIV "---" separators before the manuscript notes
].join(', ')

const HEADING_CLASSES = new Set([
  // ESV
  'ahead-title',
  'aahead-title',
  // NIV
  'ah',
  'ah1',
  'ahaft1',
  'bh',
  'bhaft',
  'hdn',
  'sh',
  'pn',
  'pn1',
  'sl6s',
])

const BLOCK_TAGS = new Set([
  'p',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'blockquote',
  'tr',
])

const MANUSCRIPT_NOTE = /^\[.*\]$/s

const CROSS_REF_KEY = /^x\d{8}[a-z]+$/
const NIV_FOOTNOTE_KEY = /^fn\d{8}[a-z]+$/
const ESV_FOOTNOTE_KEY = /^f\d+-\d+$/

const ARTICLE_ID = /^art\d+$/
const SECTION_INTRO_FILE = /id="(otintro|pentintro|histintro|wisintro|prophintro|timeintro|ntintro|gospintro|lettintro|weights)"/
/** The study Bible's introductions to the testaments and their parts, and its table of weights and measures. */
const SECTION_INTRO = /^(otintro|pentintro|histintro|wisintro|prophintro|timeintro|ntintro|gospintro|lettintro|weights)$/
const MAP_OR_INTRO = /^(map\d+|bk\d+|otintro|pentintro|histintro|wisintro|prophintro|timeintro|ntintro|gospintro|lettintro|weights)$/
const CHAPTER_ANCHOR = /^ch\d{5}$/
const NOTE_ID = /^com(\d{2})(\d{3})(\d{3})(?:-\d+)?$/

const SPACES = /[ \t\u00a0]+/g
const SOURCE_WHITESPACE = /[\r\n\t\u00a0]+/g
const AROUND_NEWLINE = / *\n */g
const MANY_NEWLINES = /\n{2,}/g
// A removed footnote call can leave "word ," behind.
const SPACE_BEFORE_PUNCT = / +([,.;:!?])/g

const VERSE_RANGE = /^(\d+):(\d+)[a-z]?(?:\s*[–—-]\s*(?:(\d+):)?(\d+)[a-z]?)?/
const PSALM_RANGE = /^Pss?\s+(\d+)(?:\s*[–—-]\s*(\d+))?/
const BARE_RANGE = /^(\d+)(?:\s*[–—-]\s*(\d+))?/

const MINOR_WORDS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'by',
  'for',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
])

const LINK_TAGS = new Set(['b', 'strong', 'i', 'em', 'a', 'br'])
const ARTICLE_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'a',
  'br',
  'p',
  'ul',
  'ol',
  'li',
  'table',
  'tr',
  'td',
  'th',
])

const yieldToEventLoop = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

// --- Exported helpers ---

/**
 * The verses a note covers, as `chapter * 1000 + verse`, from its lead: "3:16", "3:16–21", "20:1—23:33",
 * "24:4b–8", "Ps 23", "Pss 1–2". It starts where the note's id says; the lead says where it ends.
 */
export function noteRange(
  book: number,
  chapter: number,
  verse: number,
  lead: string,
): { start: number; end: number } {
  const start = chapter * 1000 + verse
  const t = lead.trim()
  const vm = VERSE_RANGE.exec(t)
  if (vm) {
    if (vm[4] === undefined) return { start, end: start }
    const endVerse = Number.parseInt(vm[4], 10)
    const endChapter = vm[3] !== undefined ? Number.parseInt(vm[3], 10) : Number.parseInt(vm[1], 10)
    return { start, end: Math.max(start, endChapter * 1000 + endVerse) }
  }
  const pm = PSALM_RANGE.exec(t)
  if (pm) {
    const last = Number.parseInt(pm[2] ?? pm[1], 10)
    return { start, end: last * 1000 + 999 }
  }
  if (!t.includes('title')) {
    const bm = BARE_RANGE.exec(t)
    if (bm) {
      const last = Number.parseInt(bm[2] ?? bm[1], 10)
      // In a one-chapter book the numbers are verses; elsewhere they're whole chapters.
      return SINGLE_CHAPTER_BOOKS.has(book)
        ? { start, end: Math.max(start, chapter * 1000 + last) }
        : { start, end: last * 1000 + 999 }
    }
  }
  return { start, end: start }
}

/** "BELIEVERS AND UNBELIEVERS" → "Believers and Unbelievers". */
export function titleCase(s: string): string {
  if (/\p{Ll}/u.test(s)) return s.trim()
  return s
    .trim()
    .toLowerCase()
    .split(' ')
    .map((w, i) => {
      if (i > 0 && MINOR_WORDS.has(w)) return w
      // The first letter, after any opening quote ("“Signs and Wonders”").
      return w.replace(/\p{L}/u, (c) => c.toUpperCase())
    })
    .join(' ')
}

/** An index entry's title as printed, "Grace* (gracious)", split into its subject and related forms. */
export function indexSubject(raw: string): { subject: string; also: string | null } {
  const paren = raw.indexOf(' (')
  const head = paren >= 0 ? raw.slice(0, paren) : raw
  const subject = head.replace(/\*/g, '').trim()
  const m = /\(([^)]*)\)/.exec(raw)
  const trimmed = m?.[1]?.trim() ?? ''
  return { subject, also: trimmed.length > 0 ? trimmed : null }
}

function clean(raw: string, poetry: boolean): string {
  let t = raw
    .replace(SPACES, ' ')
    .replace(SPACE_BEFORE_PUNCT, '$1')
    .replace(AROUND_NEWLINE, '\n')
    .replace(MANY_NEWLINES, '\n')
    .trim()
  if (!poetry) t = t.replace(/\n/g, ' ').replace(SPACES, ' ')
  return t
}

// --- DOM helpers ---

function tagName(el: Element): string {
  return el.tagName.toLowerCase()
}

function classListOf(el: Element): string[] {
  const cls = el.getAttribute('class')
  if (!cls) return []
  return cls.trim().split(/\s+/).filter(Boolean)
}

function hasClass(el: Element, name: string): boolean {
  const cls = el.getAttribute('class')
  if (!cls) return false
  return cls.trim().split(/\s+/).includes(name)
}

/** Matches Jsoup's `Element.text()`: collapses ASCII whitespace runs and trims. */
function elText(el: Element | null): string {
  if (!el) return ''
  return (el.textContent ?? '').replace(/[ \t\r\n\f]+/g, ' ').trim()
}

function substringAfter(s: string, delimiter: string): string {
  const idx = s.indexOf(delimiter)
  return idx >= 0 ? s.slice(idx + delimiter.length) : ''
}

function unwrap(el: Element): void {
  const parent = el.parentNode
  if (!parent) return
  while (el.firstChild) {
    parent.insertBefore(el.firstChild, el)
  }
  parent.removeChild(el)
}

function parseFragment(parseHtml: (html: string) => Document, fragment: string): Element {
  const doc = parseHtml(`<!DOCTYPE html><html><body>${fragment}</body></html>`)
  return doc.body
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

/**
 * Serializes `root`'s children keeping only `allowedTags` and `bible:` hrefs on `<a>`,
 * matching Jsoup's `Cleaner` with `linkSafelist` / `articleSafelist`.
 */
function sanitizeChildren(
  root: Node,
  allowedTags: ReadonlySet<string>,
  normalizeSourceWs: boolean,
): string {
  let out = ''
  const children = root.childNodes
  for (let i = 0; i < children.length; i++) {
    const child = children[i]
    if (child.nodeType === 3) {
      let text = child.nodeValue ?? ''
      if (normalizeSourceWs) text = text.replace(SOURCE_WHITESPACE, ' ')
      out += escapeText(text)
    } else if (child.nodeType === 1) {
      const el = child as Element
      const tag = tagName(el)
      if (tag === 'script' || tag === 'style') continue
      if (allowedTags.has(tag)) {
        if (tag === 'br') {
          out += '<br>'
        } else if (tag === 'a') {
          const href = el.getAttribute('href')
          const inner = sanitizeChildren(el, allowedTags, normalizeSourceWs)
          if (href && /^bible:/i.test(href.trim())) {
            out += `<a href="${escapeAttr(href)}">${inner}</a>`
          } else {
            out += `<a>${inner}</a>`
          }
        } else {
          out += `<${tag}>${sanitizeChildren(el, allowedTags, normalizeSourceWs)}</${tag}>`
        }
      } else {
        out += sanitizeChildren(el, allowedTags, normalizeSourceWs)
      }
    }
  }
  return out
}

function findOpfMetadata(doc: Document): { title: string | null; identifier: string | null } {
  let title: string | null = null
  let identifier: string | null = null
  const all = doc.querySelectorAll('*')
  for (let i = 0; i < all.length; i++) {
    const el = all[i]
    const t = tagName(el)
    if (title === null && (t === 'dc:title' || t === 'title')) {
      const text = elText(el)
      if (text.length > 0) title = text
    } else if (identifier === null && (t === 'dc:identifier' || t === 'identifier')) {
      const text = elText(el)
      if (text.length > 0) identifier = text
    }
    if (title !== null && identifier !== null) break
  }
  return { title, identifier }
}

/** An image path relative to an EPUB entry, as a path inside the zip. */
function resolvePath(entry: string, src: string): string {
  const slash = entry.lastIndexOf('/')
  const dir = slash >= 0 ? entry.slice(0, slash) : ''
  const parts = dir.split('/').filter((s) => s.length > 0)
  for (const seg of src.split('/')) {
    if (seg === '..') parts.pop()
    else if (seg !== '.' && seg !== '') parts.push(seg)
  }
  return parts.join('/')
}

// --- Per-document walk ---

interface PendingHeading {
  text: string
  offsetInVerse: number
}

interface PendingMark {
  kind: number
  key: string
  label: string
  rawOffset: number
}

interface VerseBuf {
  book: number
  chapter: number
  verse: number
  paragraph: boolean
  poetry: boolean
  text: string
  marks: PendingMark[]
}

interface Accumulator {
  verses: Map<string, Verse>
  headings: Heading[]
  notes: StudyNote[]
  articles: Article[]
  /** Cross-reference and footnote marks, with their body's key in `html` until bodies are joined. */
  marks: VerseMark[]
  bodies: Map<string, string>
}

function createAccumulator(): Accumulator {
  return {
    verses: new Map(),
    headings: [],
    notes: [],
    articles: [],
    marks: [],
    bodies: new Map(),
  }
}

function addVerse(acc: Accumulator, b: VerseBuf): void {
  const text = clean(b.text, b.poetry)
  if (text.length === 0) return // omitted verses, e.g. "[21]" placeholders
  const key = `${b.book}:${b.chapter}:${b.verse}`
  const existing = acc.verses.get(key)
  // A verse continued from an earlier file is joined with a space, so its marks shift along.
  const shift = existing ? existing.text.length + 1 : 0
  let previous = 0
  for (const m of b.marks) {
    const before = clean(b.text.slice(0, Math.min(m.rawOffset, b.text.length)), b.poetry)
    const slice = before.slice(Math.min(previous, before.length)).trim()
    const words = slice.split(/[ \n]/).filter((w) => w.trim().length > 0)
    const phrase = words
      .slice(-5)
      .join(' ')
      .replace(/^[,;:.“”‘’]+|[,;:.“”‘’]+$/g, '')
    acc.marks.push({
      translationId: 0,
      book: b.book,
      pos: b.chapter * 1000 + b.verse,
      kind: m.kind,
      label: m.label,
      offset: shift + before.length,
      phrase,
      html: m.key,
    })
    previous = before.length
  }
  acc.verses.set(
    key,
    existing
      ? { ...existing, text: `${existing.text} ${text}` }
      : {
          translationId: 0,
          book: b.book,
          chapter: b.chapter,
          verse: b.verse,
          text,
          paragraph: b.paragraph,
          poetry: b.poetry,
        },
  )
}

function isPoetryLine(el: Element): boolean {
  const cls = (el.getAttribute('class') ?? '').trim()
  if (cls.startsWith('sl') || cls.startsWith('ul')) return true
  const parent = el.parentElement
  return parent !== null && hasClass(parent, 'senseline')
}

function isPoetry(marker: Element): boolean {
  let cur = marker.parentElement
  while (cur && !BLOCK_TAGS.has(tagName(cur))) {
    cur = cur.parentElement
  }
  if (!cur) return false
  if (isPoetryLine(cur)) return true
  // ESV poetry: line breaks inside the paragraph.
  return (
    tagName(cur) === 'p' &&
    cur.querySelector('br') !== null &&
    (cur.getAttribute('class') ?? '').trim().length === 0
  )
}

/** Returns heading text if `el` is a heading in either edition, else null. */
function headingText(el: Element, tag: string): string | null {
  const classes = classListOf(el)
  const isHeading =
    classes.some((c) => HEADING_CLASSES.has(c)) ||
    // ESV manuscript notes: a bare paragraph like "[Some of the earliest manuscripts do not include 16:9–20.]"
    (tag === 'p' &&
      classes.length === 0 &&
      el.querySelector('b') === null &&
      MANUSCRIPT_NOTE.test(elText(el)))
  if (!isHeading) return null
  if (el.querySelector('span.ver, b[id]') !== null) return null // a styled paragraph that actually holds verses
  return clean(elText(el), false)
}

/** ESV footnotes: "[1] <a id="f31-1">1:2</a> Or …" entries, one per line, after a "Footnotes" heading. */
function collectEsvFootnotes(
  doc: Document,
  parseHtml: (html: string) => Document,
  acc: Accumulator,
): void {
  const paragraphs = doc.querySelectorAll('p')
  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i]
    if (p.querySelector('a[id^="f"]') === null) continue
    for (const part of p.innerHTML.split(/<br\s*\/?>/i)) {
      const frag = parseFragment(parseHtml, part)
      const a = frag.querySelector('a[id]')
      const key = a?.getAttribute('id') ?? ''
      if (!a || !ESV_FOOTNOTE_KEY.test(key)) continue
      a.remove()
      const stripped = frag.innerHTML.replace(/^\s*\[\d+]\s*/, '')
      const cleaned = sanitizeChildren(parseFragment(parseHtml, stripped), LINK_TAGS, false)
        .replace(/\s*\n\s*/g, ' ')
        .trim()
      if (cleaned.length > 0) acc.bodies.set(key, cleaned)
    }
  }
}

function parseDocument(
  html: string,
  parseHtml: (html: string) => Document,
  acc: Accumulator,
): void {
  const doc = parseHtml(html)
  // Cross-reference and footnote calls become placeholders the walk records, then add nothing to the text.
  const links = Array.from(doc.querySelectorAll('a[href]'))
  for (const a of links) {
    const key = substringAfter(a.getAttribute('href') ?? '', '#')
    let kind: number
    if (CROSS_REF_KEY.test(key)) kind = CROSS_REFERENCE
    else if (NIV_FOOTNOTE_KEY.test(key) || ESV_FOOTNOTE_KEY.test(key)) kind = FOOTNOTE
    else continue

    let holder: Element = a
    let p = a.parentElement
    while (p) {
      if (tagName(p) === 'sup') {
        holder = p
        break
      }
      p = p.parentElement
    }
    if (!holder.parentNode) continue
    const mark = doc.createElement('mark')
    mark.setAttribute('key', key)
    mark.setAttribute('kind', String(kind))
    mark.setAttribute('label', elText(a).replace(/^[[\] ]+|[[\] ]+$/g, ''))
    holder.parentNode.replaceChild(mark, holder)
  }

  if (/id="f\d+-\d+"/.test(html)) {
    collectEsvFootnotes(doc, parseHtml, acc)
  }

  // Match Jsoup's `doc.select("sup:has(a), a.enref, ...").remove()` by removing `sup` containing `a` before bare `a`.
  const supsToDrop: Element[] = []
  for (const sup of Array.from(doc.querySelectorAll('sup'))) {
    if (sup.querySelector('a') !== null) supsToDrop.push(sup)
  }
  for (const sup of supsToDrop) sup.remove()
  for (const el of Array.from(doc.querySelectorAll(DROP_SIMPLE_SELECTOR))) el.remove()

  const body = doc.body
  if (!body) return

  let book = 0
  let chapter = 0
  let current: VerseBuf | null = null
  let pending: PendingHeading[] = []
  let blockFresh = true
  let stopped = false

  function flush(): void {
    if (current) addVerse(acc, current)
    current = null
  }

  function startVerse(b: number, c: number, v: number, marker: Element): void {
    flush()
    book = b
    chapter = c
    const poetry = isPoetry(marker)
    current = { book: b, chapter: c, verse: v, paragraph: blockFresh, poetry, text: '', marks: [] }
    // Headings collected since the last verse's text sit before this verse.
    for (const h of pending) {
      acc.headings.push({
        translationId: 0,
        book: b,
        chapter: c,
        beforeVerse: v,
        text: h.text,
        offset: -1,
      })
    }
    pending = []
  }

  function onText(text: string): void {
    if (!current) return
    if (text.trim().length === 0) {
      if (text.length > 0 && current.text.length > 0) current.text += ' '
      return
    }
    if (pending.length > 0) {
      // Text after a heading but before the next marker: the heading falls inside this verse.
      for (const h of pending) {
        acc.headings.push({
          translationId: 0,
          book: current.book,
          chapter: current.chapter,
          beforeVerse: current.verse,
          text: h.text,
          offset: clean(current.text.slice(0, h.offsetInVerse), current.poetry).length,
        })
      }
      pending = []
    }
    // Newlines in the HTML source are just formatting; real breaks come from <br> and blocks.
    current.text += text.replace(SOURCE_WHITESPACE, ' ')
    blockFresh = false
  }

  function walk(node: Node): void {
    if (stopped) return
    if (node.nodeType === 3) {
      onText(node.nodeValue ?? '')
      return
    }
    if (node.nodeType !== 1) return
    const el = node as Element
    const tag = tagName(el)
    const id = el.getAttribute('id') ?? ''
    const idMatch = id.length > 0 ? VERSE_ID.exec(id) : null

    if (tag === 'mark') {
      if (current) {
        current.marks.push({
          kind: Number.parseInt(el.getAttribute('kind') ?? '0', 10),
          key: el.getAttribute('key') ?? '',
          label: el.getAttribute('label') ?? '',
          rawOffset: current.text.length,
        })
      }
      return
    }

    // Verse markers
    if (idMatch !== null && ((tag === 'span' && hasClass(el, 'ver')) || tag === 'b')) {
      const b = Number.parseInt(idMatch[1], 10)
      const c = Number.parseInt(idMatch[2], 10)
      const v = Number.parseInt(idMatch[3], 10)
      if (v > 0) startVerse(b, c, v, el)
      return
    }
    if (tag === 'b' && chapter > 0 && id.length === 0) {
      const n = elText(el)
      if (n.length > 0 && /^\d+$/.test(n) && el.querySelector('sup') !== null) {
        startVerse(book, chapter, Number.parseInt(n, 10), el)
        return
      }
    }

    // Headings
    const hText = headingText(el, tag)
    if (hText !== null) {
      const lowerH = hText.toLowerCase()
      if (lowerH === 'footnotes' || lowerH === 'notes') {
        flush()
        stopped = true
        return
      }
      if (hText.length > 0) {
        pending.push({ text: hText, offsetInVerse: current ? current.text.length : 0 })
      }
      blockFresh = true
      return
    }

    const isBlock = BLOCK_TAGS.has(tag)
    if (tag === 'br') {
      if (current && current.text.trim().length > 0) current.text += '\n'
      return
    }
    if (isBlock) {
      if (current && current.text.trim().length > 0) {
        current.text += isPoetryLine(el) ? '\n' : ' '
      }
      blockFresh = true
    }
    const children = el.childNodes
    for (let i = 0; i < children.length; i++) walk(children[i])
    if (isBlock) blockFresh = true
  }

  const top = body.childNodes
  for (let i = 0; i < top.length; i++) walk(top[i])
  flush()
  // Headings with no verse after them in this file (e.g. trailing dividers) are dropped.
}

// --- Study notes ---

/**
 * Subheadings in essays and introductions: the main level bold, the level under it italic. Taking only their text
 * drops the occasional reference link a heading carries ("Genesis 1–3"), so no heading reads as a link.
 */
function markHeadings(el: Element, doc: Document): void {
  for (const h of Array.from(el.querySelectorAll('p.ah, p.ahaft, p.ah1, p.ahaft1'))) {
    const b = doc.createElement('b')
    b.textContent = elText(h)
    while (h.firstChild) h.removeChild(h.firstChild)
    h.appendChild(b)
  }
  for (const h of Array.from(el.querySelectorAll('p.bh, p.bhaft, p.bh1, p.bhaft1'))) {
    const i = doc.createElement('i')
    i.textContent = elText(h)
    while (h.firstChild) h.removeChild(h.firstChild)
    h.appendChild(i)
  }
}

function noteHtml(el: Element, article: boolean): string {
  for (const a of Array.from(el.querySelectorAll('a'))) {
    const target = substringAfter(a.getAttribute('href') ?? '', '#')
    if (VERSE_ID.test(target)) {
      a.setAttribute('href', `bible:v/${target.slice(1)}`)
    } else if (
      target.startsWith('sb') ||
      ARTICLE_ID.test(target) ||
      MAP_OR_INTRO.test(target)
    ) {
      a.setAttribute('href', `bible:a/${target}`)
    } else if (CHAPTER_ANCHOR.test(target)) {
      a.setAttribute('href', `bible:v/${target.slice(2)}001`)
    } else {
      unwrap(a)
    }
  }
  return sanitizeChildren(el, article ? ARTICLE_TAGS : LINK_TAGS, true)
    .replace(/\s*\n\s*/g, ' ')
    .trim()
}

/**
 * Reads study notes (`p.com`, id `comBBCCCVVV`, continued by following `p.com` without an id) and articles
 * (`div.sidebar`). Links to verses and articles are kept as `bible:` links; every other link becomes text.
 */
function parseNotes(
  html: string,
  entry: string,
  parseHtml: (html: string) => Document,
  acc: Accumulator,
): void {
  const doc = parseHtml(html)

  // Maps keep their images' paths inside the EPUB, read again later; other images are dropped.
  if (html.includes('id="map')) {
    for (const fig of Array.from(doc.querySelectorAll('div.figure2[id^="map"]'))) {
      // The overview comes first, then (when present) its four quarters in detail.
      const srcs = Array.from(fig.querySelectorAll('img')).map((img) =>
        resolvePath(entry, img.getAttribute('src') ?? ''),
      )
      if (srcs.length === 0) continue
      const rawId = fig.getAttribute('id') ?? ''
      const anchor = rawId.endsWith('ah') ? rawId.slice(0, -2) : rawId
      acc.articles.push({
        translationId: 0,
        anchor,
        title: elText(fig.querySelector('p.figh1')),
        html: `img:${srcs.join('|')}`,
      })
    }
  }

  // Cross-reference and footnote bodies: "a  Ps 102:25; Pr 8:23" keyed by the call they answer.
  if (html.includes('class="en"')) {
    for (const p of Array.from(doc.querySelectorAll('p.en[id]'))) {
      const key = p.getAttribute('id') ?? ''
      if (!CROSS_REF_KEY.test(key) && !NIV_FOOTNOTE_KEY.test(key)) continue
      for (const num of Array.from(p.querySelectorAll('span.ennum'))) num.remove()
      acc.bodies.set(key, noteHtml(p, false))
    }
  }

  // The topical index: an entry's heading, then its sub-entries with their references.
  if (html.includes('id="conc')) {
    for (const h of Array.from(doc.querySelectorAll('p.inh1[id^="conc"]'))) {
      const list = h.nextElementSibling
      if (!list || !hasClass(list, 'index')) continue
      acc.articles.push({
        translationId: 0,
        anchor: h.getAttribute('id') ?? '',
        title: titleCase(elText(h)),
        html: noteHtml(list, true),
      })
    }
  }

  const hasIntro = html.includes('id="bk')
  const hasSectionIntro = SECTION_INTRO_FILE.test(html)
  const hasNotesOrArticles =
    html.includes('class="com"') || html.includes('class="sidebar"') || html.includes('id="art')
  if (!hasIntro && !hasSectionIntro && !hasNotesOrArticles) return

  // Drop images and endnote calls (removing enclosing `sup` before `a.enref`).
  if (html.includes('enref')) {
    for (const sup of Array.from(doc.querySelectorAll('sup'))) {
      if (sup.querySelector('a.enref') !== null) sup.remove()
    }
  }
  // A few charts are drawn as a picture; it's kept like a map's, by its path inside the EPUB.
  const chartImages = new Map<string, string>()
  for (const img of Array.from(doc.querySelectorAll('div.sidebar[id^="sbcht"] img'))) {
    const id = img.closest('div.sidebar')?.getAttribute('id') ?? ''
    if (!chartImages.has(id)) chartImages.set(id, resolvePath(entry, img.getAttribute('src') ?? ''))
  }
  for (const drop of Array.from(doc.querySelectorAll('img, a.enref, a.enref1'))) drop.remove()

  // Book introductions.
  if (hasIntro) {
    for (const intro of Array.from(doc.querySelectorAll('div.chapter[id^="bk"]'))) {
      const cs1 = intro.querySelector('p.cs1')
      const ct = intro.querySelector('p.ct')
      const titleParts: string[] = []
      if (cs1) titleParts.push(elText(cs1))
      if (ct) titleParts.push(elText(ct))
      const title = titleParts.join(' ')
      for (const drop of Array.from(intro.querySelectorAll('p.cs1, p.ct, div.figure'))) drop.remove()
      markHeadings(intro, doc)
      acc.articles.push({
        translationId: 0,
        anchor: intro.getAttribute('id') ?? '',
        title,
        html: noteHtml(intro, true),
      })
    }
  }

  // Introductions to the testaments and their parts ("Introduction to the Old Testament", "The Pentateuch"):
  // a title, the author, then sections like a book introduction's.
  if (hasSectionIntro) {
    for (const intro of Array.from(doc.querySelectorAll('div.chapter[id]'))) {
      const anchor = intro.getAttribute('id') ?? ''
      if (!SECTION_INTRO.test(anchor)) continue
      const title = Array.from(intro.querySelectorAll('p.cs, p.cs1, p.ct, p.ctfm')).map(elText).join(' ')
      for (const drop of Array.from(intro.querySelectorAll('p.cs, p.cs1, p.ct, p.ctfm, div.figure, div.figure1'))) drop.remove()
      for (const au of Array.from(intro.querySelectorAll('p.au, p.au1'))) {
        const ital = doc.createElement('i')
        while (au.firstChild) ital.appendChild(au.firstChild)
        au.appendChild(ital)
      }
      markHeadings(intro, doc)
      acc.articles.push({ translationId: 0, anchor, title, html: noteHtml(intro, true) })
    }
  }

  if (!hasNotesOrArticles) return

  for (const el of Array.from(doc.querySelectorAll('p.com, div.sidebar, div.chapter[id^="art"]'))) {
    if (hasClass(el, 'chapter')) {
      // A theological essay: title, author, then paragraphs with subheadings.
      const title = elText(el.querySelector('p.ctfm'))
      for (const drop of Array.from(el.querySelectorAll('p.ctfm'))) drop.remove()
      for (const au of Array.from(el.querySelectorAll('p.au1'))) {
        const ital = doc.createElement('i')
        while (au.firstChild) ital.appendChild(au.firstChild)
        au.appendChild(ital)
      }
      markHeadings(el, doc)
      acc.articles.push({
        translationId: 0,
        anchor: el.getAttribute('id') ?? '',
        title,
        html: noteHtml(el, true),
      })
      continue
    }

    if (tagName(el) === 'div') {
      const anchor = el.getAttribute('id') ?? ''
      if (anchor.length === 0) continue
      const sbh = el.querySelector('p.sbh')
      const title = sbh ? titleCase(elText(sbh)) : ''
      for (const drop of Array.from(el.querySelectorAll('p.sbh'))) drop.remove()
      for (const sbo of Array.from(el.querySelectorAll('p.sbo'))) {
        if (elText(sbo).startsWith('Go to ')) sbo.remove()
      }
      const body = noteHtml(el, true)
      const picture = chartImages.get(anchor)
      acc.articles.push({
        translationId: 0,
        anchor,
        title,
        html: picture && !body.replace(/<[^>]*>/g, '').trim() ? `img:${picture}` : body,
      })
      continue
    }

    const id = NOTE_ID.exec(el.getAttribute('id') ?? '')
    if (!id) {
      // A further paragraph of the note before it.
      const last = acc.notes.pop()
      if (!last) continue
      acc.notes.push({ ...last, html: `${last.html}<br><br>${noteHtml(el, false)}` })
      continue
    }
    const b = Number.parseInt(id[1], 10)
    const c = Number.parseInt(id[2], 10)
    const v = Number.parseInt(id[3], 10)
    const lead = el.querySelector('strong')
    const leadLink = lead?.querySelector('a') ?? null
    const range = noteRange(b, c, v, leadLink ? elText(leadLink) : elText(lead))
    acc.notes.push({
      translationId: 0,
      book: b,
      start: range.start,
      end: range.end,
      title: elText(lead),
      html: noteHtml(el, false),
    })
  }
}

// --- Public entry points ---

/**
 * Reads a Bible EPUB whose verses carry `vBBCCCVVV` ids (book, chapter, verse), as the Crossway ESV and
 * Zondervan NIV editions do. Location comes from the ids, so file order doesn't matter and study notes,
 * introductions and front matter (which have no verse markers) are ignored.
 *
 * Processes one zip entry at a time and yields between files so the UI stays responsive on mobile.
 */
export async function parseEpub(
  data: ArrayBuffer | Uint8Array,
  opts: ParseEpubOptions,
): Promise<ParsedBible> {
  const zip = await JSZip.loadAsync(data)
  const entries = Object.values(zip.files)
  const acc = createAccumulator()
  let title: string | null = null
  let identifier: string | null = null
  let lastYield = Date.now()

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    if (!entry.dir) {
      const lower = entry.name.toLowerCase()
      if (lower.endsWith('.opf')) {
        const text = await entry.async('string')
        const opf = opts.parseHtml(text)
        const meta = findOpfMetadata(opf)
        title = meta.title ?? title
        identifier = meta.identifier ?? identifier
      } else if (lower.endsWith('.html') || lower.endsWith('.xhtml') || lower.endsWith('.htm')) {
        const head = await entry.async('string')
        // Study Bibles keep their notes and articles in files of their own.
        if (
          head.includes('class="com"') ||
          head.includes('class="sidebar"') ||
          head.includes('id="art') ||
          head.includes('class="en"') ||
          head.includes('id="bk') ||
          SECTION_INTRO_FILE.test(head) ||
          head.includes('id="map') ||
          head.includes('id="conc')
        ) {
          parseNotes(head, entry.name, opts.parseHtml, acc)
        }
        // Cheap pre-check: skip the many files with no verse markers without building a DOM.
        if (head.includes('id="v') || head.includes("id='v")) {
          parseDocument(head, opts.parseHtml, acc)
        }
      }
    }
    opts.onProgress?.((i + 1) / entries.length)
    // Yield to the event loop between files whenever a frame slice (~8 ms) has elapsed,
    // keeping mobile UI responsive without hitting Safari's 4 ms clamp on every tiny file.
    if (Date.now() - lastYield >= 8) {
      await yieldToEventLoop()
      lastYield = Date.now()
    }
  }

  if (acc.verses.size === 0) {
    throw new BibleFormatError(
      "No verses found. This EPUB doesn't mark verses in a way the app understands.",
    )
  }

  // A mark without a body (or the reverse) is dropped: there's nothing to show.
  const marks: VerseMark[] = []
  for (const m of acc.marks) {
    const body = acc.bodies.get(m.html)
    if (body !== undefined) marks.push({ ...m, html: body })
  }

  return {
    title,
    identifier,
    verses: [...acc.verses.values()],
    headings: acc.headings,
    notes: acc.notes,
    articles: acc.articles,
    marks,
  }
}

/** Peeks at the OPF title only, without parsing scripture. */
export async function epubTitle(
  data: ArrayBuffer | Uint8Array,
  opts: { parseHtml: (html: string) => Document },
): Promise<string | null> {
  const zip = await JSZip.loadAsync(data)
  for (const entry of Object.values(zip.files)) {
    if (!entry.dir && entry.name.toLowerCase().endsWith('.opf')) {
      const text = await entry.async('string')
      const opf = opts.parseHtml(text)
      return findOpfMetadata(opf).title
    }
  }
  return null
}
