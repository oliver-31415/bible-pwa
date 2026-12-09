// Study-Bible HTML (notes, essays, charts, index entries) shown safely: only the tags the importer keeps survive,
// links only as bible: links, and every other attribute goes. Taps on links are handled by the caller.

const KEEP = new Set(['b', 'strong', 'i', 'em', 'a', 'br', 'p', 'span', 'sup', 'sub', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'small'])

function clean(node: Node, doc: Document): Node[] {
  if (node.nodeType === Node.TEXT_NODE) return [doc.createTextNode(node.textContent ?? '')]
  if (node.nodeType !== Node.ELEMENT_NODE) return []
  const el = node as Element
  const tag = el.tagName.toLowerCase()
  const children = [...el.childNodes].flatMap((c) => clean(c, doc))
  if (!KEEP.has(tag)) return children
  const out = doc.createElement(tag)
  if (tag === 'a') {
    const href = el.getAttribute('href') ?? ''
    if (!href.startsWith('bible:')) return children
    out.setAttribute('href', href)
  }
  out.append(...children)
  return [out]
}

export function sanitize(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const box = doc.createElement('div')
  box.append(...[...doc.body.childNodes].flatMap((n) => clean(n, doc)))
  return box.innerHTML
}

/** Calls `onlink` for a tapped bible: link inside `e`'s target, and stops the browser following it. */
export function linkClick(e: MouseEvent, onlink: (href: string) => void) {
  const a = (e.target as Element | null)?.closest?.('a[href^="bible:"]')
  if (!a) return
  e.preventDefault()
  e.stopPropagation()
  onlink(a.getAttribute('href')!)
}

/** "bible:v/BBCCCVVV" → book, chapter, verse. */
export function verseLink(href: string) {
  const id = href.replace('bible:v/', '')
  if (id.length !== 8) return null
  return { book: Number(id.slice(0, 2)), chapter: Number(id.slice(2, 5)), verse: Number(id.slice(5)) }
}

/** The NIV's margin shorthand: "S" before references means "see also those at", and "ver" means verse. */
export function crossRefCodes(html: string) {
  return html.replace(/(^|[;,]\s)S\s+(?=<a)/g, '$1<i>see</i> ').replace(/(^|[;,]\s)ver\s+(?=<a)/g, '$1v. ')
}

/** A footnote's own "8:10" at its start, which the sheet's title already gives. */
export const footnoteLead = /^\s*(<(em|i)>)?\d+:\d+[a-z]?\s*(<\/(em|i)>)?\s*/

/** A note's own verse label ("1:2") is a label, not a link back to the verse already being read. */
export function unlinkLead(html: string) {
  return html.replace(/^(\s*<strong>\s*)<a [^>]*>(.*?)<\/a>/, '$1$2')
}

/** An index entry's title as printed, "Grace* (gracious)", split into its subject and related forms. */
export function indexSubject(raw: string) {
  const subject = raw.split(' (')[0].replace(/\*/g, '').trim()
  const also = /\(([^)]*)\)/.exec(raw)?.[1]?.trim() || null
  return { subject, also }
}
