/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { parseHTML } from 'linkedom'
import { describe, expect, it } from 'vitest'
import { CROSS_REFERENCE, FOOTNOTE, type ParsedBible } from '../types'
import {
  BibleFormatError,
  epubTitle,
  indexSubject,
  noteRange,
  parseEpub,
  titleCase,
} from './epub'

const parseHtml = (html: string): Document => parseHTML(html).document as unknown as Document

const esvPath = process.env.BIBLE_ESV ?? ''
const nivPath = process.env.BIBLE_NIV ?? ''
const hasEsv = esvPath.length > 0 && existsSync(esvPath)
const hasNiv = nivPath.length > 0 && existsSync(nivPath)

describe('epub helpers', () => {
  it('computes note ranges from leads', () => {
    expect(noteRange(43, 3, 16, '3:16')).toEqual({ start: 3016, end: 3016 })
    expect(noteRange(43, 3, 16, '3:16–21')).toEqual({ start: 3016, end: 3021 })
    expect(noteRange(2, 20, 1, '20:1—23:33')).toEqual({ start: 20001, end: 23033 })
    expect(noteRange(2, 24, 4, '24:4b–8')).toEqual({ start: 24004, end: 24008 })
    expect(noteRange(19, 23, 1, 'Ps 23')).toEqual({ start: 23001, end: 23999 })
    expect(noteRange(19, 1, 1, 'Pss 1–2')).toEqual({ start: 1001, end: 2999 })
    expect(noteRange(65, 1, 24, '24–25')).toEqual({ start: 1024, end: 1025 })
    expect(noteRange(1, 1, 1, '1–2')).toEqual({ start: 1001, end: 2999 })
    expect(noteRange(19, 3, 1, '3 title')).toEqual({ start: 3001, end: 3001 })
  })

  it('title-cases all-caps headings and preserves mixed case', () => {
    expect(titleCase('BELIEVERS AND UNBELIEVERS')).toBe('Believers and Unbelievers')
    expect(titleCase('A MATTER OF THE HEART')).toBe('A Matter of the Heart')
    expect(titleCase('Already Mixed Case ')).toBe('Already Mixed Case')
    expect(titleCase('STRUCTURAL FEATURES OF THE “SIGNS AND WONDERS” NARRATIVE')).toBe('Structural Features of the “Signs and Wonders” Narrative')
  })

  it('splits topical index subjects and related forms', () => {
    expect(indexSubject('Grace* (gracious)')).toEqual({ subject: 'Grace', also: 'gracious' })
    expect(indexSubject('Faith*')).toEqual({ subject: 'Faith', also: null })
    expect(indexSubject('Love ()')).toEqual({ subject: 'Love', also: null })
  })

  it('parses a synthetic EPUB with verses, headings, marks, notes, articles, and maps', async () => {
    const zip = new JSZip()
    zip.file(
      'OEBPS/content.opf',
      `<?xml version="1.0"?><package><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
        <dc:title>Synthetic Study Bible</dc:title>
        <dc:identifier>syn-001</dc:identifier>
      </metadata></package>`,
    )
    zip.file(
      'OEBPS/text/ch01.xhtml',
      `<html><body>
        <p class="ah">Opening Heading</p>
        <p><span class="ver" id="v01001001">1</span>Alpha beta<sup><a href="notes.xhtml#x01001001a">a</a></sup> gamma.</p>
        <p><span class="ver" id="v01001002">2</span>Before mid.<span class="ah">Mid Heading</span>After mid.<sup><a href="notes.xhtml#fn01001002a">1</a></sup></p>
        <p class="sl"><span class="ver" id="v19001001">1</span>Line one<br/>Line two.</p>
      </body></html>`,
    )
    zip.file(
      'OEBPS/text/notes.xhtml',
      `<html><body>
        <p class="en" id="x01001001a"><span class="ennum">a</span> <a href="ch01.xhtml#v01001002">Gen 1:2</a></p>
        <p class="en" id="fn01001002a"><span class="ennum">1</span> Or <i>alternate</i></p>
        <p class="com" id="com01001001"><strong>1:1–2</strong> Study note linking <a href="ch01.xhtml#v19001001">Ps 1:1</a> and <a href="#sb01">sidebar</a>.</p>
        <p class="com">Continuation paragraph.</p>
        <div class="sidebar" id="sb01"><p class="sbh">ALL CAPS SIDEBAR</p><p>Body text.</p><p class="sbo">Go to index</p></div>
        <div class="figure2" id="map01ah"><p class="figh1">Map One</p><img src="../img/m0.jpg"/><img src="../img/m1.jpg"/></div>
        <p class="inh1" id="conc1">GRACE* (GRACIOUS)</p><ul class="index"><li><a href="ch01.xhtml#v01001001">Gen 1:1</a></li></ul>
      </body></html>`,
    )
    const bytes = await zip.generateAsync({ type: 'uint8array' })

    expect(await epubTitle(bytes, { parseHtml })).toBe('Synthetic Study Bible')

    const progress: number[] = []
    const parsed = await parseEpub(bytes, {
      parseHtml,
      onProgress: (p) => progress.push(p),
    })

    expect(progress.length).toBeGreaterThan(0)
    expect(progress[progress.length - 1]).toBe(1)
    expect(parsed.title).toBe('Synthetic Study Bible')
    expect(parsed.identifier).toBe('syn-001')
    expect(parsed.verses).toHaveLength(3)
    expect(parsed.verses[0]).toMatchObject({
      book: 1,
      chapter: 1,
      verse: 1,
      text: 'Alpha beta gamma.',
      paragraph: true,
      poetry: false,
    })
    expect(parsed.verses[2]).toMatchObject({
      book: 19,
      chapter: 1,
      verse: 1,
      text: 'Line one\nLine two.',
      poetry: true,
    })
    expect(parsed.headings).toEqual([
      { translationId: 0, book: 1, chapter: 1, beforeVerse: 1, text: 'Opening Heading', offset: -1 },
      { translationId: 0, book: 1, chapter: 1, beforeVerse: 2, text: 'Mid Heading', offset: 11 },
    ])
    expect(parsed.marks).toEqual([
      {
        translationId: 0,
        book: 1,
        pos: 1001,
        kind: CROSS_REFERENCE,
        label: 'a',
        offset: 10,
        phrase: 'Alpha beta',
        html: '<a href="bible:v/01001002">Gen 1:2</a>',
      },
      {
        translationId: 0,
        book: 1,
        pos: 1002,
        kind: FOOTNOTE,
        label: '1',
        offset: 21,
        phrase: 'Before mid.After mid',
        html: 'Or <i>alternate</i>',
      },
    ])
    expect(parsed.notes).toHaveLength(1)
    expect(parsed.notes[0]).toMatchObject({
      book: 1,
      start: 1001,
      end: 1002,
      title: '1:1–2',
    })
    expect(parsed.notes[0].html).toContain('bible:v/19001001')
    expect(parsed.notes[0].html).toContain('bible:a/sb01')
    expect(parsed.notes[0].html).toContain('<br><br>Continuation paragraph.')

    const map = parsed.articles.find((a) => a.anchor === 'map01')
    expect(map).toEqual({
      translationId: 0,
      anchor: 'map01',
      title: 'Map One',
      html: 'img:OEBPS/img/m0.jpg|OEBPS/img/m1.jpg',
    })
    const sidebar = parsed.articles.find((a) => a.anchor === 'sb01')
    expect(sidebar?.title).toBe('All Caps Sidebar')
    expect(sidebar?.html).not.toContain('Go to index')
  })

  it('throws BibleFormatError when an EPUB has no verse markers', async () => {
    const zip = new JSZip()
    zip.file('index.xhtml', '<html><body><p>Not a Bible.</p></body></html>')
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    await expect(parseEpub(bytes, { parseHtml })).rejects.toThrow(BibleFormatError)
  })
})

function checkCommon(label: string, bible: ParsedBible, elapsedMs: number): void {
  const books = new Set(bible.verses.map((v) => v.book))
  const chapters = new Set(bible.verses.map((v) => `${v.book}:${v.chapter}`))
  console.log(
    `== ${label} (${elapsedMs} ms): title=${bible.title} books=${books.size} chapters=${chapters.size} ` +
      `verses=${bible.verses.length} headings=${bible.headings.length} ` +
      `midVerseHeadings=${bible.headings.filter((h) => h.offset >= 0).length} ` +
      `poetry=${bible.verses.filter((v) => v.poetry).length} ` +
      `paragraphs=${bible.verses.filter((v) => v.paragraph).length} ` +
      `notes=${bible.notes.length} articles=${bible.articles.length} marks=${bible.marks.length}`,
  )
  expect(books.size).toBe(66)
  expect(chapters.size).toBe(1189)
  expect(bible.verses.length).toBeGreaterThanOrEqual(31_000)
  expect(bible.verses.length).toBeLessThanOrEqual(31_110)

  // Check leak patterns from EpubParserTest.kt (printed for inspection, matching Kotlin).
  const leaks: Array<[string, RegExp]> = [
    ['footnote [n]', /\[\d+]/],
    ['parallel pp', /\dpp\b/],
    ['Footnotes', /Footnotes/],
    ['nbsp', /\u00a0/],
    ['glued xref letter', /[a-z][.,;:!?”][a-z]\b/],
    ['space before punct', / [,.;:!?]/],
    ['double space', /  /],
    ['Photo link', /\bPhoto\b|Illustration:/],
  ]
  const summary = leaks
    .map(([name, re]) => `${name}=${bible.verses.filter((v) => re.test(v.text)).length}`)
    .join(' ')
  console.log(`  leaks: ${summary}`)
}

describe('real EPUB integration', () => {
  it.skipIf(!hasEsv)('parses the ESV EPUB and its footnotes', async () => {
    const bytes = readFileSync(esvPath)
    const title = await epubTitle(bytes, { parseHtml })
    expect(title).toBeTruthy()

    const started = performance.now()
    const bible = await parseEpub(bytes, { parseHtml })
    const elapsed = Math.round(performance.now() - started)

    checkCommon('ESV', bible, elapsed)
    const footnotes = bible.marks.filter((m) => m.kind === FOOTNOTE)
    console.log(`  ESV marks: total=${bible.marks.length} footnotes=${footnotes.length}`)
    expect(bible.marks.length).toBe(footnotes.length)
    expect(footnotes.length).toBeGreaterThan(3000)

    const byPos = new Map(bible.verses.map((v) => [`${v.book}:${v.chapter * 1000 + v.verse}`, v]))
    for (const m of footnotes.slice(0, 50)) {
      const v = byPos.get(`${m.book}:${m.pos}`)
      expect(v).toBeDefined()
      expect(m.html.length).toBeGreaterThan(0)
      expect(m.offset).toBeGreaterThanOrEqual(0)
      expect(m.offset).toBeLessThanOrEqual(v!.text.length)
    }
  })

  it.skipIf(!hasNiv)('parses the NIV Study Bible EPUB with notes, articles, marks, and maps', async () => {
    const bytes = readFileSync(nivPath)
    const title = await epubTitle(bytes, { parseHtml })
    expect(title).toBeTruthy()

    const started = performance.now()
    const bible = await parseEpub(bytes, { parseHtml })
    const elapsed = Math.round(performance.now() - started)

    checkCommon('NIV', bible, elapsed)

    const xr = bible.marks.filter((m) => m.kind === CROSS_REFERENCE)
    const fn = bible.marks.filter((m) => m.kind === FOOTNOTE)
    const maps = bible.articles.filter((a) => a.anchor.startsWith('map') && a.html.startsWith('img:'))
    const noteBooks = new Set(bible.notes.map((n) => n.book))
    const byKind = new Map<string, number>()
    for (const a of bible.articles) {
      const prefix = /^[a-z]+/.exec(a.anchor)?.[0] ?? ''
      byKind.set(prefix, (byKind.get(prefix) ?? 0) + 1)
    }
    console.log(
      `  NIV noteBooks=${noteBooks.size} crossRefs=${xr.length} footnotes=${fn.length} maps=${maps.length} ` +
        `articlesByKind=${JSON.stringify(Object.fromEntries(byKind))}`,
    )

    expect(bible.notes.length).toBeGreaterThan(19_000)
    expect(noteBooks.size).toBe(66)
    expect(bible.articles.length).toBeGreaterThan(5000)
    expect(xr.length).toBeGreaterThan(50_000)
    expect(fn.length).toBeGreaterThan(3000)

    // 14 maps, each with an overview + 4 detail quarters (5 image paths).
    expect(maps).toHaveLength(14)
    for (const m of maps) {
      expect(m.html.slice('img:'.length).split('|')).toHaveLength(5)
    }

    // Key study Bible article anchors verified in StudyNotesTest.kt.
    expect(bible.articles.find((a) => a.anchor === 'sbcht43003016-2152')).toBeDefined()
    expect(bible.articles.find((a) => a.anchor === 'art2684')).toBeDefined()
    expect(bible.articles.find((a) => a.anchor === 'bk01')).toBeDefined()
    expect(bible.articles.find((a) => a.anchor === 'conc1')).toBeDefined()

    // Romans 1:2 cross-references and Romans 8:10 footnote.
    const rom12 = bible.marks.filter((m) => m.book === 45 && m.pos === 1002 && m.kind === CROSS_REFERENCE)
    const rom810 = bible.marks.filter((m) => m.book === 45 && m.pos === 8010 && m.kind === FOOTNOTE)
    const rom12Verse = bible.verses.find((v) => v.book === 45 && v.chapter === 1 && v.verse === 2)!
    const rom810Verse = bible.verses.find((v) => v.book === 45 && v.chapter === 8 && v.verse === 10)!
    console.log(
      `  NIV Rom 1:2 xrefs=${rom12.length} (${rom12.map((m) => `${m.label}@${m.offset}`).join(',')}) ` +
        `Rom 8:10 fn=${rom810.length} (${rom810.map((m) => `${m.label}@${m.offset}`).join(',')})`,
    )
    expect(rom12).toHaveLength(3)
    expect(rom12.map((m) => m.label)).toEqual(['d', 'e', 'f'])
    for (const m of rom12) {
      expect(m.html).toContain('bible:v/')
      expect(m.offset).toBeGreaterThan(0)
      expect(m.offset).toBeLessThanOrEqual(rom12Verse.text.length)
    }
    expect(rom810).toHaveLength(1)
    expect(rom810[0].label).toBe('4')
    expect(rom810[0].html.length).toBeGreaterThan(0)
    expect(rom810[0].offset).toBeGreaterThan(0)
    expect(rom810[0].offset).toBeLessThanOrEqual(rom810Verse.text.length)
  })
})
