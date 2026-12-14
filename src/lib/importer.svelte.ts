// Importing a Bible the owner has on their phone: read the file, parse it here in the browser (nothing leaves the
// device), stream its rows to the database worker in batches, then join each map's detail quarters into one sharp
// image. Runs app-wide, so closing the sheet doesn't stop it.

import JSZip from 'jszip'
import { parseEpub, epubTitle, BibleFormatError } from './data/epub'
import { parseZefania } from './data/zefania'
import { place, MAX_ERROR, type Gray } from './data/mapStitcher'
import { db } from './db/client.svelte'
import type { ParsedBible } from './types'

const KNOWN: [string, RegExp][] = [
  ['NKJV', /\bNKJV\b|New King James/i],
  ['ESV', /\bESV\b|English Standard Version/i],
  ['NIV', /\bNIV\b|New International Version/i],
  ['NASB', /\bNASB\b|New American Standard/i],
  ['NLT', /\bNLT\b|New Living Translation/i],
  ['CSB', /\bH?CSB\b|Christian Standard/i],
  ['NRSV', /\bNRSVU?\b|New Revised Standard/i],
  ['KJV', /\bKJV\b|King James/i],
  ['BSB', /\bBSB\b|Berean Standard/i],
  ['WEB', /\bWEB\b|World English Bible/i],
  ['MSG', /\bMSG\b|The Message/i],
]

export const FULL_NAMES: Record<string, string> = {
  ESV: 'English Standard Version', NIV: 'New International Version', KJV: 'King James Version',
  NKJV: 'New King James Version', NASB: 'New American Standard Bible', NLT: 'New Living Translation',
  CSB: 'Christian Standard Bible', NRSV: 'New Revised Standard Version', WEB: 'World English Bible',
  BSB: 'Berean Standard Bible', MSG: 'The Message',
}

function guessAbbreviation(hint: string) {
  return KNOWN.find(([, re]) => re.test(hint))?.[0] ??
    (hint.split(/[^A-Za-z]+/).filter(Boolean).slice(0, 4).map((w) => w[0].toUpperCase()).join('') || 'BIBLE')
}

/** Drops download-site suffixes like "(z-library…)" or "-- Publisher -- 2015 -- …". */
function cleanTitle(raw: string) {
  return raw.replace(/\s*\(([^)]*(library|lib\.|archive)[^)]*)\)/gi, '').split(' -- ')[0].replace(/_/g, ' ').replace(/\s+/g, ' ').trim() || 'Bible'
}

const parseHtml = (html: string) => new DOMParser().parseFromString(html, 'text/html')

type Kind = 'epub' | 'zip' | 'xml'

/** EPUB and plain zip both start with "PK"; an EPUB's first entry is its "mimetype" file. */
function sniff(bytes: Uint8Array): Kind {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return 'xml'
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 64))
  return head.includes('mimetype') || head.includes('epub') ? 'epub' : 'zip'
}

/** A suggested short and full name for a picked file. */
export async function suggestNames(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let title: string | null = null
  if (sniff(bytes) === 'epub') title = await epubTitle(bytes, { parseHtml }).catch(() => null)
  const fileName = file.name.replace(/\.[^.]+$/, '')
  const abbreviation = guessAbbreviation([title, fileName].filter(Boolean).join(' '))
  // A known translation gets its proper name, not the edition's ("NIV Zondervan Study Bible").
  return { abbreviation, name: FULL_NAMES[abbreviation] ?? cleanTitle(title ?? fileName) }
}

export type ImportState =
  | { stage: 'idle' }
  | { stage: 'running'; abbreviation: string; step: string; progress: number }
  | { stage: 'done'; abbreviation: string }
  | { stage: 'failed'; message: string }

/** One Bible in a batch: picked several at once, they import one after another. */
export type ImportItem = {
  file: File
  abbreviation: string
  name: string
  status: 'waiting' | 'running' | 'done' | 'failed'
  message?: string
}

class Importer {
  state = $state<ImportState>({ stage: 'idle' })
  items = $state<ImportItem[]>([])

  /** Imports each Bible in turn. One that can't be read is marked and skipped; the rest still import. */
  async runAll(jobs: { file: File; abbreviation: string; name: string }[]) {
    if (this.state.stage === 'running' || jobs.length === 0) return
    this.items = jobs.map((j) => ({ ...j, status: 'waiting' }))
    let failed: string | null = null
    for (const item of this.items) {
      item.status = 'running'
      try {
        await this.one(item.file, item.abbreviation, item.name)
        item.status = 'done'
      } catch (e) {
        console.error(e)
        item.status = 'failed'
        item.message = e instanceof BibleFormatError ? e.message : `Import failed: ${(e as Error)?.message ?? e}`
        failed = item.message
      }
    }
    const done = this.items.filter((i) => i.status === 'done')
    this.state = done.length > 0
      ? { stage: 'done', abbreviation: done.map((i) => i.abbreviation).join(', ') }
      : { stage: 'failed', message: failed ?? 'Import failed.' }
  }

  async run(file: File, abbreviation: string, name: string) {
    return this.runAll([{ file, abbreviation, name }])
  }

  private async one(file: File, abbreviation: string, name: string) {
    const set = (step: string, progress: number) => (this.state = { stage: 'running', abbreviation, step, progress })
    set('Reading', 0)
    let id: number | null = null
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const parsed = await parse(bytes, (p) => set('Reading', p * 0.6), file.name)
      if (parsed.verses.length === 0) throw new BibleFormatError('No verses found in that file.')
      id = await db.beginImport(abbreviation, name)
      await store(id, parsed, (p) => set('Saving', 0.6 + p * 0.3))
      await stitchMaps(id, bytes, parsed, (p) => set('Drawing maps', 0.9 + p * 0.1))
      set('Building search', 1)
      await db.finishImport()
    } catch (e) {
      // Nothing half-imported stays behind to block trying again under the same name.
      if (id != null) await db.deleteTranslation(id).catch(() => {})
      throw e
    }
  }

  reset() {
    if (this.state.stage !== 'running') {
      this.state = { stage: 'idle' }
      this.items = []
    }
  }
}

export const importer = new Importer()

async function parse(bytes: Uint8Array, onProgress: (p: number) => void, fileName = ''): Promise<ParsedBible> {
  // A re-packed EPUB may not start with its "mimetype" entry; its name still says what it is.
  if (fileName.toLowerCase().endsWith('.epub')) return parseEpub(bytes, { parseHtml, onProgress })
  switch (sniff(bytes)) {
    case 'epub':
      return parseEpub(bytes, { parseHtml, onProgress })
    case 'xml':
      // Not a zip and not XML at all: a stray document, not a Bible.
      if (!/^\s*</.test(new TextDecoder().decode(bytes.subarray(0, 512)).replace(/^\uFEFF/, '')))
        throw new BibleFormatError('This isn’t a Bible file. Pick an EPUB or a Zefania XML Bible.')
      return parseZefania(bytes)
    case 'zip':
      return parseZefania(bytes)
  }
}

/** Rows go over to the worker in batches, so neither side holds up the screen for long. */
async function store(id: number, b: ParsedBible, onProgress: (p: number) => void) {
  const sets: [Parameters<typeof db.insertRows>[0], Record<string, unknown>[]][] = [
    ['verses', b.verses as never],
    ['headings', b.headings as never],
    ['study_notes', b.notes as never],
    ['verse_marks', b.marks as never],
    ['articles', b.articles.map((a) => (a.html.startsWith('img:') ? { ...a, html: `map:${a.anchor}` } : a)) as never],
  ]
  const total = sets.reduce((n, [, rows]) => n + rows.length, 0) || 1
  let done = 0
  for (const [table, rows] of sets) {
    for (let i = 0; i < rows.length; i += 2000) {
      const chunk = rows.slice(i, i + 2000)
      await db.insertRows(table, id, chunk as never)
      done += chunk.length
      onProgress(done / total)
    }
  }
}

/** Each map is a small overview plus four detail quarters; joined they make one sharp map (see mapStitcher). Charts
 * drawn as pictures are stored the same way, as they are. */
async function stitchMaps(id: number, bytes: Uint8Array, b: ParsedBible, onProgress: (p: number) => void) {
  const maps = b.articles.filter((a) => a.html.startsWith('img:'))
  if (maps.length === 0) return
  const zip = await JSZip.loadAsync(bytes)
  for (const [i, m] of maps.entries()) {
    const paths = m.html.slice(4).split('|')
    const parts = await Promise.all(paths.map((p) => zip.file(p)?.async('uint8array')))
    if (parts.every(Boolean)) {
      // A chart drawn as a picture is a single image; only maps come in quarters to stitch.
      const out = parts.length > 1 ? await stitch(parts as Uint8Array[]).catch(() => null) : null
      if (out) await db.saveMapImage(id, m.anchor, out.type, out.data)
      else await db.saveMapImage(id, m.anchor, /\.png$/i.test(paths[0]) ? 'image/png' : 'image/jpeg', parts[0]!)
    }
    onProgress((i + 1) / maps.length)
    // A breath between maps, so the progress bar moves and the screen stays responsive.
    await new Promise((r) => setTimeout(r, 0))
  }
}

async function bitmap(data: Uint8Array) {
  return createImageBitmap(new Blob([data as BlobPart], { type: 'image/jpeg' }))
}

function gray(img: ImageBitmap): Gray {
  const c = new OffscreenCanvas(img.width, img.height)
  const g = c.getContext('2d')!
  g.drawImage(img, 0, 0)
  const px = g.getImageData(0, 0, img.width, img.height).data
  const out = new Float32Array(img.width * img.height)
  for (let i = 0; i < out.length; i++) out[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]
  return { width: img.width, height: img.height, px: out }
}

/** Draws the overview, then the quarters that fit it, at the sharpest quarter's resolution. */
async function stitch(parts: Uint8Array[]) {
  const images = await Promise.all(parts.map(bitmap))
  try {
    return await draw(images)
  } finally {
    // Decoded maps are large; free them now rather than waiting on the collector, or iOS may end the import.
    images.forEach((i) => i.close())
  }
}

async function draw(images: ImageBitmap[]) {
  const [overview, ...tiles] = images
  if (tiles.length !== 4) return null
  const o = gray(overview)
  const placed = tiles
    .map((tile, i) => ({ tile, p: place(o, gray(tile), i as 0 | 1 | 2 | 3) }))
    .filter((x) => x.p.error < MAX_ERROR)
  if (placed.length === 0) return null
  const k = 1 / Math.min(...placed.map((x) => Math.min(x.p.scaleX, x.p.scaleY)))
  const canvas = new OffscreenCanvas(Math.round(overview.width * k), Math.round(overview.height * k))
  const g = canvas.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(overview, 0, 0, canvas.width, canvas.height)
  // Sharper quarters go on top where they overlap.
  for (const { tile, p } of placed.sort((a, b) => Math.min(b.p.scaleX, b.p.scaleY) - Math.min(a.p.scaleX, a.p.scaleY))) {
    g.drawImage(tile, p.x * k, p.y * k, p.scaleX * tile.width * k, p.scaleY * tile.height * k)
  }
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
  canvas.width = canvas.height = 0
  return { type: 'image/jpeg', data: new Uint8Array(await blob.arrayBuffer()) }
}
