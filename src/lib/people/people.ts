// The people of the Bible and their families, from public/people/people.json (built by bible-app/tools/people). The
// plain tree holds what the passages say. Where they can be read more than one way, a question holds the main answers,
// and choosing one changes the links between people.

import { findNames } from '../atlas/atlas'

/** How a child is linked to a parent. */
export const BIRTH = 0
/** A forefather, with names left out between them. */
export const ANCESTOR = 1
export const LAW = 2
export const MAYBE = 3
/** Not in the Bible: known from Josephus. */
export const OUTSIDE = 4

export interface Person {
  id: number
  /** Stable across rebuilds of the data, for links and history. */
  key: string
  name: string
  also: string[]
  sex: 'M' | 'F' | 'G' | 'U'
  era: number
  tribe: string
  about: string
  /** Packed verses: book × 1,000,000 + chapter × 1,000 + verse. */
  refs: number[]
  /** The names to look for in the text of those verses. */
  match: string[]
  /** One of them that's only theirs in some verses: a tribe's name, which is mostly the tribe. */
  only: [string, Set<number>] | null
}

/** Someone named in a verse's text, from `start` up to `end`. */
export interface PersonMention {
  start: number
  end: number
  person: Person
}

export interface Link {
  id: number
  kind: number
}

export interface View {
  title: string
  who: string
  text: string
  refs: [number, number][]
  add: [number, number, number][]
  cut: [number, number][]
  same: [number, number][]
  wed: [number, number][]
  sib: [number, number][]
}

export interface Question {
  id: string
  title: string
  about: string
  people: number[]
  refs: [number, number][]
  views: View[]
}

export interface Chart {
  id: string
  title: string
  text: string
  people: number[]
  focus: number
}

/** The answer chosen for each question, by its place in the list. */
export type Choices = Record<string, number>

interface RawPerson {
  k: string
  n: string
  r: number[]
  s?: 'F' | 'G' | 'U'
  e?: number
  t?: string
  d?: string
  a?: string[]
  m?: string[]
  l?: [string, number[]]
  p?: (number | [number, number])[]
  w?: number[]
  c?: number[]
}

export interface RawPeople {
  eras: string[]
  people: RawPerson[]
  same: [number, number][]
  questions: (Pick<Question, 'id' | 'title' | 'about' | 'people' | 'refs'> & { views: (Pick<View, 'title' | 'who' | 'text'> & Partial<View>)[] })[]
  charts: Chart[]
}

const pair = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`)

export class People {
  readonly eras: string[]
  readonly list: Person[]
  readonly questions: Question[]
  readonly charts: Chart[]
  private readonly byKey = new Map<string, Person>()
  private readonly parents: Link[][]
  private readonly children: number[][]
  private readonly partners: number[][]
  private readonly same: [number, number][]
  private byVerse: Map<number, Person[]> | null = null

  constructor(raw: RawPeople) {
    this.eras = raw.eras
    this.charts = raw.charts
    this.same = raw.same
    this.list = raw.people.map((p, id) => ({
      id, key: p.k, name: p.n, also: p.a ?? [], sex: p.s ?? 'M', era: p.e ?? -1, tribe: p.t ?? '', about: p.d ?? '', refs: p.r,
      match: p.m ?? [p.n, ...(p.a ?? [])], only: p.l ? [p.l[0], new Set(p.l[1])] : null,
    }))
    for (const p of this.list) this.byKey.set(p.key, p)
    this.parents = raw.people.map((p) => (p.p ?? []).map((x) => (typeof x === 'number' ? { id: x, kind: BIRTH } : { id: x[0], kind: x[1] })))
    this.children = raw.people.map((p) => p.c ?? [])
    this.partners = raw.people.map((p) => p.w ?? [])
    this.questions = raw.questions.map((q) => ({
      ...q,
      views: q.views.map((v) => ({ ...v, refs: v.refs ?? [], add: v.add ?? [], cut: v.cut ?? [], same: v.same ?? [], wed: v.wed ?? [], sib: v.sib ?? [] })),
    }))
  }

  find(key: string | undefined) {
    return key ? (this.byKey.get(key) ?? null) : null
  }

  question(id: string | undefined) {
    return this.questions.find((q) => q.id === id) ?? null
  }

  questionsAbout(id: number) {
    return this.questions.filter((q) => q.people.includes(id))
  }

  /** The families as the passages give them, changed by the readings chosen. */
  family(choices: Choices = {}): Family {
    const parents = this.parents.map((x) => [...x])
    const children = this.children.map((x) => [...x])
    const partners = this.partners.map((x) => [...x])
    const same = new Map(this.same.map((x) => [pair(...x), x]))
    const siblings: [number, number][] = []
    for (const q of this.questions) {
      const v = q.views[choices[q.id] ?? -1]
      if (!v) continue
      for (const [c, p] of v.cut) {
        parents[c] = parents[c].filter((x) => x.id !== p)
        children[p] = children[p].filter((x) => x !== c)
        same.delete(pair(c, p))
      }
      for (const [c, p, kind] of v.add) {
        const i = parents[c].findIndex((x) => x.id === p)
        if (i >= 0) parents[c][i] = { id: p, kind }
        else parents[c].push({ id: p, kind })
        if (!children[p].includes(c)) children[p].push(c)
      }
      for (const [a, b] of v.wed) {
        if (!partners[a].includes(b)) partners[a].push(b)
        if (!partners[b].includes(a)) partners[b].push(a)
      }
      for (const x of v.same) same.set(pair(...x), x)
      siblings.push(...v.sib)
    }
    return new Family(this, parents, children, partners, [...same.values()], siblings)
  }

  /** People in a verse range who have a family on record, most mentioned first. */
  inVerses(book: number, chapter: number, start = 0, end = 999): Person[] {
    const a = book * 1_000_000 + chapter * 1000 + start
    const b = book * 1_000_000 + chapter * 1000 + end
    const count = new Map<Person, number>()
    for (const p of this.list) {
      if (p.sex === 'G' || !(this.parents[p.id].length || this.children[p.id].length || this.partners[p.id].length)) continue
      const n = p.refs.reduce((t, r) => t + (r >= a && r <= b ? 1 : 0), 0)
      if (n) count.set(p, n)
    }
    return [...count.keys()].sort((x, y) => count.get(y)! - count.get(x)! || y.refs.length - x.refs.length)
  }

  /**
   * Who is named where in `text`, one of the verses TIPNR lists for them, in any translation. A name two people in the
   * verse share isn't linked to either, and none are found in the `taken` stretches (the places named).
   */
  mentions(book: number, chapter: number, verse: number, text: string, taken: readonly { start: number; end: number }[] = []): PersonMention[] {
    if (!this.byVerse) {
      this.byVerse = new Map()
      for (const p of this.list) {
        if (p.sex === 'G') continue
        for (const r of new Set(p.refs)) {
          const at = this.byVerse.get(r)
          if (at) at.push(p)
          else this.byVerse.set(r, [p])
        }
      }
    }
    const ref = book * 1_000_000 + chapter * 1000 + verse
    const names = new Map<string, Person | null>()
    for (const p of this.byVerse.get(ref) ?? []) {
      for (const n of p.match) {
        if (n.length < 2 || (p.only?.[0] === n && !p.only[1].has(ref))) continue
        names.set(n, names.has(n) && names.get(n) !== p ? null : p)
      }
    }
    if (!names.size) return []
    const longest = [...names].map(([name, of]) => ({ name, of })).sort((a, b) => b.name.length - a.name.length || (a.name < b.name ? -1 : 1))
    return findNames(text, longest, taken).flatMap(({ start, end, of }) => (of ? [{ start, end, person: of }] : []))
  }

  search(query: string): Person[] {
    const q = plain(query.trim())
    if (!q) return []
    const rank = (p: Person) => {
      const names = [p.name, ...p.also].map(plain)
      return names[0] === q ? 0 : names.includes(q) ? 1 : names[0].startsWith(q) ? 2 : names.some((n) => n.startsWith(q)) ? 3 : names.some((n) => n.includes(` ${q}`)) ? 4 : 9
    }
    return this.list
      .map((p) => ({ p, r: rank(p) }))
      .filter((x) => x.r < 9)
      .sort((a, b) => a.r - b.r || b.p.refs.length - a.p.refs.length || a.p.id - b.p.id)
      .slice(0, 80)
      .map((x) => x.p)
  }

  /** What a chart opened on one person holds: up to four fathers back, brothers and sisters, and children. */
  around(id: number, f: Family): number[] {
    const out = new Set<number>()
    const line = [id]
    for (let x = id, n = 0; n < 4; n++) {
      const up = f.father(x)
      if (up === null || line.includes(up)) break
      line.unshift(up)
      x = up
    }
    for (const x of line) out.add(x)
    for (const x of f.siblings(id)) if (line.length > 1 && f.parents[x].some((p) => out.has(p.id))) out.add(x)
    for (const x of f.partners[id]) if (!f.children[x].length) out.add(x)
    for (const x of f.children[id]) out.add(x)
    return [...out]
  }

  /** What a question's own chart holds: its people, whoever its answers link them to, and the lines between them. */
  forQuestion(q: Question): number[] {
    const base = this.family()
    const out = new Set<number>(q.people)
    for (const v of q.views) for (const x of [...v.add, ...v.cut, ...v.same, ...v.wed, ...v.sib]) { out.add(x[0]); out.add(x[1]) }
    const core = [...out]
    // Someone with no link to the rest gets their parents, for a place to stand.
    const linked = (x: number) => core.some((y) => y !== x && (base.parents[x].some((p) => p.id === y) || base.parents[y].some((p) => p.id === x) || base.partners[x].includes(y)))
    for (const x of core) if (!linked(x)) for (const p of base.parents[x]) out.add(p.id)
    for (const x of core) {
      const path: number[] = []
      for (let y = base.father(x), n = 0; y !== null && n < 14; y = base.father(y), n++) {
        if (core.includes(y)) { path.forEach((z) => out.add(z)); break }
        path.push(y)
      }
    }
    return [...out]
  }
}

export class Family {
  constructor(
    readonly people: People,
    readonly parents: Link[][],
    readonly children: number[][],
    readonly partners: number[][],
    readonly same: [number, number][],
    readonly alsoSiblings: [number, number][],
  ) {}

  /** The first parent who isn't a woman. */
  father(id: number): number | null {
    return this.parents[id].find((p) => this.people.list[p.id].sex !== 'F')?.id ?? null
  }

  kind(child: number, parent: number) {
    return this.parents[child].find((p) => p.id === parent)?.kind ?? BIRTH
  }

  siblings(id: number): number[] {
    const out = new Set<number>()
    // Forefathers don't make brothers of their descendants.
    for (const p of this.parents[id]) {
      if (p.kind === ANCESTOR) continue
      for (const c of this.children[p.id]) if (c !== id && this.kind(c, p.id) !== ANCESTOR) out.add(c)
    }
    for (const [a, b] of this.alsoSiblings) {
      if (a === id) out.add(b)
      if (b === id) out.add(a)
    }
    return [...out]
  }
}

export function plain(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'").toLowerCase()
}

let loading: Promise<People> | null = null
export function loadPeople(): Promise<People> {
  loading ??= fetch('people/people.json')
    .then((r) => {
      if (!r.ok) throw new Error('Couldn’t load the family trees.')
      return r.json()
    })
    .then((raw: RawPeople) => new People(raw))
    .catch((e) => {
      loading = null
      throw e
    })
  return loading
}
