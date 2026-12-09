import JSZip from 'jszip'
import type { Heading, ParsedBible, Verse } from '../types'
import { findBook } from './books'
import { BibleFormatError } from './epub'

export { BibleFormatError }

const SKIPPED = new Set(['NOTE', 'REMARK', 'XREF', 'MEDIA', 'PROLOG'])

function leadingInt(s: string | undefined): number | null {
  if (!s) return null
  const m = /\d+/.exec(s)
  if (!m) return null
  const n = Number.parseInt(m[0], 10)
  return Number.isSafeInteger(n) ? n : null
}

function decodeEntities(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (full, body: string) => {
    switch (body) {
      case 'amp':
        return '&'
      case 'lt':
        return '<'
      case 'gt':
        return '>'
      case 'quot':
        return '"'
      case 'apos':
        return "'"
      default:
        if (body.startsWith('#x') || body.startsWith('#X')) {
          const cp = Number.parseInt(body.slice(2), 16)
          return Number.isFinite(cp) ? String.fromCodePoint(cp) : full
        }
        if (body.startsWith('#')) {
          const cp = Number.parseInt(body.slice(1), 10)
          return Number.isFinite(cp) ? String.fromCodePoint(cp) : full
        }
        return full
    }
  })
}

function parseAttributes(raw: string): Map<string, string> {
  const attrs = new Map<string, string>()
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw)) !== null) {
    attrs.set(m[1].toLowerCase(), decodeEntities(m[2] ?? m[3] ?? ''))
  }
  return attrs
}

function decodeBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes)
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes)
  }
  // Peek at the XML declaration for non-UTF-8 encodings (e.g. ISO-8859-1).
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200))
  const enc = /<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(head)?.[1]
  if (enc && enc.toLowerCase() !== 'utf-8' && enc.toLowerCase() !== 'utf8') {
    try {
      return new TextDecoder(enc).decode(bytes)
    } catch {
      // Fall back to UTF-8 if the browser doesn't know the declared label.
    }
  }
  return new TextDecoder('utf-8').decode(bytes)
}

/**
 * Streams a Zefania XML bible (XMLBIBLE > BIBLEBOOK > CHAPTER > VERS). Inline markup such as
 * STYLE and gr keeps its text; NOTE, REMARK and XREF are dropped. CAPTION becomes a heading.
 */
export function parseZefaniaXml(xml: string): ParsedBible {
  let title: string | null = null
  let identifier: string | null = null
  let bibleName: string | null = null
  let inInformation = false
  let sawRoot = false

  let book = 0
  let chapter = 0
  let lastVerse = 0
  const verses = new Map<string, { book: number; chapter: number; verse: number; text: string }>()
  const headings: Heading[] = []

  // Streaming capture state for elements whose text we collect (TITLE, IDENTIFIER, VERS, CAPTION).
  type CaptureKind = 'TITLE' | 'IDENTIFIER' | 'VERS' | 'CAPTION'
  let skipDepth = 0
  let captureKind: CaptureKind | null = null
  let captureDepth = 0
  let captureText = ''
  let captureNumber = 0

  function onStartTag(rawName: string, attrsRaw: string): void {
    const name = rawName.toUpperCase()
    if (skipDepth > 0) {
      skipDepth++
      return
    }
    if (captureKind !== null) {
      if (SKIPPED.has(name)) {
        skipDepth = 1
      } else {
        if (name === 'BR') captureText += ' '
        captureDepth++
      }
      return
    }
    if (SKIPPED.has(name)) {
      skipDepth = 1
      return
    }

    switch (name) {
      case 'XMLBIBLE': {
        sawRoot = true
        const attrs = parseAttributes(attrsRaw)
        bibleName = attrs.get('biblename') ?? null
        break
      }
      case 'INFORMATION':
        inInformation = true
        break
      case 'TITLE':
        if (inInformation) {
          captureKind = 'TITLE'
          captureDepth = 1
          captureText = ''
        }
        break
      case 'IDENTIFIER':
        if (inInformation) {
          captureKind = 'IDENTIFIER'
          captureDepth = 1
          captureText = ''
        }
        break
      case 'BIBLEBOOK': {
        const attrs = parseAttributes(attrsRaw)
        const bnum = leadingInt(attrs.get('bnumber'))
        const bname = attrs.get('bname')
        const fromName = bname ? findBook(bname)?.number : undefined
        book = bnum ?? fromName ?? book + 1
        chapter = 0
        break
      }
      case 'CHAPTER': {
        const attrs = parseAttributes(attrsRaw)
        chapter = leadingInt(attrs.get('cnumber')) ?? chapter + 1
        lastVerse = 0
        break
      }
      case 'VERS':
      case 'VERSE': {
        const attrs = parseAttributes(attrsRaw)
        captureKind = 'VERS'
        captureDepth = 1
        captureText = ''
        captureNumber = leadingInt(attrs.get('vnumber')) ?? lastVerse + 1
        break
      }
      case 'CAPTION': {
        const attrs = parseAttributes(attrsRaw)
        captureKind = 'CAPTION'
        captureDepth = 1
        captureText = ''
        captureNumber = leadingInt(attrs.get('vref')) ?? lastVerse + 1
        break
      }
    }
  }

  function onEndTag(rawName: string): void {
    const name = rawName.toUpperCase()
    if (skipDepth > 0) {
      skipDepth--
      return
    }
    if (captureKind !== null) {
      captureDepth--
      if (captureDepth === 0) {
        const text = captureText.replace(/\s+/g, ' ').trim()
        const kind = captureKind
        captureKind = null
        captureText = ''
        if (kind === 'TITLE') {
          title = text.length > 0 ? text : null
        } else if (kind === 'IDENTIFIER') {
          identifier = text.length > 0 ? text : null
        } else if (kind === 'VERS') {
          lastVerse = captureNumber
          if (book > 0 && chapter > 0 && text.length > 0) {
            const key = `${book}:${chapter}:${captureNumber}`
            const prev = verses.get(key)
            verses.set(
              key,
              prev
                ? { ...prev, text: `${prev.text} ${text}` }
                : { book, chapter, verse: captureNumber, text },
            )
          }
        } else if (kind === 'CAPTION') {
          if (book > 0 && chapter > 0 && text.length > 0) {
            headings.push({
              translationId: 0,
              book,
              chapter,
              beforeVerse: captureNumber,
              text,
              offset: -1,
            })
          }
        }
      }
      return
    }
    if (name === 'INFORMATION') inInformation = false
  }

  function onText(raw: string, decode: boolean): void {
    if (skipDepth > 0 || captureKind === null) return
    captureText += decode ? decodeEntities(raw) : raw
  }

  // Minimal streaming XML scan: avoids HTML5 self-closing quirks and keeps memory flat.
  const len = xml.length
  let pos = 0
  while (pos < len) {
    const lt = xml.indexOf('<', pos)
    if (lt < 0) {
      onText(xml.slice(pos), true)
      break
    }
    if (lt > pos) {
      onText(xml.slice(pos, lt), true)
    }
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4)
      pos = end >= 0 ? end + 3 : len
    } else if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9)
      if (end >= 0) {
        onText(xml.slice(lt + 9, end), false)
        pos = end + 3
      } else {
        pos = len
      }
    } else if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2)
      pos = end >= 0 ? end + 2 : len
    } else if (xml.startsWith('<!', lt)) {
      // DOCTYPE (with optional internal [...] subset) or declaration.
      let i = lt + 2
      let bracketDepth = 0
      while (i < len) {
        const ch = xml[i]
        if (ch === '[') bracketDepth++
        else if (ch === ']' && bracketDepth > 0) bracketDepth--
        else if (ch === '>' && bracketDepth === 0) break
        i++
      }
      pos = i < len ? i + 1 : len
    } else if (xml[lt + 1] === '/') {
      const gt = xml.indexOf('>', lt + 2)
      if (gt < 0) break
      const name = xml.slice(lt + 2, gt).trim()
      onEndTag(name)
      pos = gt + 1
    } else {
      // Start or self-closing tag; respect quotes so '>' inside attribute values doesn't terminate it.
      let i = lt + 1
      let quote = ''
      while (i < len) {
        const ch = xml[i]
        if (quote) {
          if (ch === quote) quote = ''
        } else if (ch === '"' || ch === "'") {
          quote = ch
        } else if (ch === '>') {
          break
        }
        i++
      }
      if (i >= len) break
      let inner = xml.slice(lt + 1, i)
      const selfClosing = inner.endsWith('/')
      if (selfClosing) inner = inner.slice(0, -1)
      const nameMatch = /^([^\s/]+)([\s\S]*)$/.exec(inner.trim())
      if (nameMatch) {
        onStartTag(nameMatch[1], nameMatch[2])
        if (selfClosing) onEndTag(nameMatch[1])
      }
      pos = i + 1
    }
  }

  if (!sawRoot) {
    throw new BibleFormatError("This isn't a Zefania XML bible (no <XMLBIBLE> element).")
  }
  if (verses.size === 0) {
    throw new BibleFormatError('No verses were found in this file.')
  }

  const verseList: Verse[] = []
  for (const v of verses.values()) {
    verseList.push({
      translationId: 0,
      book: v.book,
      chapter: v.chapter,
      verse: v.verse,
      text: v.text,
      paragraph: false,
      poetry: false,
    })
  }

  return {
    title: title ?? bibleName,
    identifier,
    verses: verseList,
    headings,
    notes: [],
    articles: [],
    marks: [],
  }
}

/**
 * Parses a Zefania XML Bible from raw XML text, XML bytes, or a `.zip` archive holding a `.xml` file.
 */
export async function parseZefania(data: string | ArrayBuffer | Uint8Array): Promise<ParsedBible> {
  if (typeof data === 'string') return parseZefaniaXml(data)
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  // Plain zip starts with "PK".
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const zip = await JSZip.loadAsync(bytes)
    for (const entry of Object.values(zip.files)) {
      const name = entry.name.toLowerCase()
      if (name.endsWith('.opf') || name.endsWith('.xhtml') || name.endsWith('.html')) {
        throw new BibleFormatError(
          "This looks like an EPUB, but it's missing the 'mimetype' entry EPUBs start with.",
        )
      }
      if (!entry.dir && name.endsWith('.xml') && !name.startsWith('meta-inf/')) {
        const xmlBytes = await entry.async('uint8array')
        return parseZefaniaXml(decodeBytes(xmlBytes))
      }
    }
    throw new BibleFormatError('No Bible file found inside that zip.')
  }
  return parseZefaniaXml(decodeBytes(bytes))
}
