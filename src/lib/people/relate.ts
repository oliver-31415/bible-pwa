// How two people are related: the shortest line between them, by blood where there is one, and otherwise through a
// marriage. Kept in step with Android's data/Relate.kt; the same pairs are tested in both (relate.fixture.json).

import { ANCESTOR, LAW, MAYBE, OUTSIDE, type Family } from './people'

type How = 'up' | 'down' | 'sibling' | 'wed' | 'child' | 'same'

interface Step {
  how: How
  to: number
  kind: number
}

export interface Tie {
  /** "Lot was Abraham’s nephew." */
  text: string
  /** What else they were: a wife who was also a cousin. */
  also: string
  notes: string[]
  /** From the first person to the second: who each is to the one before. */
  steps: { id: number; how: string }[]
  /** Who a tree of it shows. */
  members: number[]
}

const COST: Record<How, number> = { up: 2, down: 2, sibling: 4, wed: 24, child: 26, same: 14 }
const EXTRA = { [ANCESTOR]: 1, [LAW]: 1, [MAYBE]: 3 } as Record<number, number>

const isKin = (h: How) => h === 'up' || h === 'down' || h === 'sibling'

function stepsFrom(f: Family, x: number, blood: boolean): Step[] {
  const out: Step[] = []
  for (const p of f.parents[x]) out.push({ how: 'up', to: p.id, kind: p.kind })
  for (const c of f.children[x]) out.push({ how: 'down', to: c, kind: f.kind(c, x) })
  for (const [a, b] of f.alsoSiblings) {
    if (a === x) out.push({ how: 'sibling', to: b, kind: 0 })
    if (b === x) out.push({ how: 'sibling', to: a, kind: 0 })
  }
  if (blood) return out
  for (const m of f.partners[x]) out.push({ how: 'wed', to: m, kind: 0 })
  for (const c of f.children[x]) {
    if (f.kind(c, x) === ANCESTOR) continue
    for (const p of f.parents[c]) if (p.id !== x && p.kind !== ANCESTOR && !f.partners[x].includes(p.id)) out.push({ how: 'child', to: p.id, kind: 0 })
  }
  for (const [a, b] of f.same) {
    if (a === x) out.push({ how: 'same', to: b, kind: 0 })
    if (b === x) out.push({ how: 'same', to: a, kind: 0 })
  }
  return out
}

/** The cheapest way from `a` to `b`. Having turned down from a forefather, it only goes back up after a marriage. */
function path(f: Family, a: number, b: number, blood: boolean): Step[] | null {
  const n = f.parents.length
  const best = new Array<number>(n * 2).fill(Infinity)
  const from = new Array<{ state: number; step: Step } | null>(n * 2).fill(null)
  const queue: number[][] = []
  const put = (state: number, cost: number) => (queue[cost] ??= []).push(state)
  best[a * 2] = 0
  put(a * 2, 0)
  for (let cost = 0; cost < queue.length; cost++) {
    const at = queue[cost]
    if (!at) continue
    for (let i = 0; i < at.length; i++) {
      const state = at[i]
      if (best[state] !== cost) continue
      const x = state >> 1
      if (x === b) {
        const out: Step[] = []
        for (let s = state; from[s]; s = from[s]!.state) out.unshift(from[s]!.step)
        return out
      }
      const down = state & 1
      for (const step of stepsFrom(f, x, blood)) {
        if (down && (step.how === 'up' || step.how === 'sibling')) continue
        const phase = step.how === 'down' || step.how === 'sibling' ? 1 : step.how === 'up' ? 0 : step.how === 'same' ? down : 0
        const next = step.to * 2 + phase
        const c = cost + COST[step.how] + (step.how === 'up' || step.how === 'down' ? (EXTRA[step.kind] ?? 0) : 0)
        if (c >= best[next]) continue
        best[next] = c
        from[next] = { state, step }
        put(next, c)
      }
    }
  }
  return null
}

export const possessive = (name: string) => (/s$/.test(name) ? `${name}’` : `${name}’s`)
const greats = (n: number) => 'great-'.repeat(n)
const ORDINAL = ['', 'first', 'second', 'third']
const TIMES = ['', 'once', 'twice', 'three times']

/** What someone `up` generations above and `down` below again is called, when there's a word for it. */
function kinWord(up: number, down: number, sex: string, half: boolean): string | null {
  const word = (m: string, f: string, u: string) => (sex === 'F' ? f : sex === 'M' ? m : u)
  if (down === 0) {
    if (up === 1) return word('father', 'mother', 'parent')
    return up <= 5 ? greats(up - 2) + word('grandfather', 'grandmother', 'grandparent') : null
  }
  if (up === 0) {
    if (down === 1) return word('son', 'daughter', 'child')
    return down <= 5 ? greats(down - 2) + word('grandson', 'granddaughter', 'grandchild') : null
  }
  if (up === 1 && down === 1) return (half ? 'half-' : '') + word('brother', 'sister', 'brother or sister')
  if (down === 1) return up <= 5 ? greats(up - 2) + word('uncle', 'aunt', 'uncle or aunt') : null
  if (up === 1) return down <= 5 ? greats(down - 2) + word('nephew', 'niece', 'nephew or niece') : null
  const degree = Math.min(up, down) - 1
  const removed = Math.abs(up - down)
  return degree <= 3 && removed <= 3 ? `${ORDINAL[degree]} cousin${removed ? `, ${TIMES[removed]} removed` : ''}` : null
}

/** How `b` is related to `a`; null when no line between them is on record. */
export function relate(f: Family, a: number, b: number): Tie | null {
  const list = f.people.list
  const [A, B] = [list[a], list[b]]
  // A husband or wife is that first, whatever else they were.
  const steps: Step[] | null = f.partners[a].includes(b) ? [{ how: 'wed', to: b, kind: 0 }] : path(f, a, b, false)
  if (!steps || a === b) return null
  const word = (sex: string, m: string, w: string, u: string) => (sex === 'F' ? w : sex === 'M' ? m : u)
  const was = (term: string) => `${B.name} was ${possessive(A.name)} ${term}.`

  /** The sentence for a line by blood alone, and who both come from when neither comes from the other. */
  const blood = (path: Step[], married = false) => {
    const ups = path.filter((s) => s.how === 'up').length + path.filter((s) => s.how === 'sibling').length
    const downs = path.filter((s) => s.how === 'down').length + path.filter((s) => s.how === 'sibling').length
    const loose = path.some((s) => s.kind === ANCESTOR)
    const turn = path.findLastIndex((s) => s.how === 'up')
    const top = path.some((s) => s.how === 'sibling') ? null : turn >= 0 ? path[turn].to : a
    const parents = (x: number) => f.parents[x].filter((p) => p.kind !== ANCESTOR).map((p) => p.id)
    const shared = parents(a).filter((p) => parents(b).includes(p))
    const half = ups === 1 && downs === 1 && shared.length === 1 && (married || (parents(a).length > 1 && parents(b).length > 1))
    const term = loose ? null : kinWord(ups, downs, B.sex, half)
    if (term) return { term, top: ups > 1 && downs > 1 ? top : null, shared }
    if (downs === 0) return { term: loose ? 'ancestor' : `ancestor, ${ups} generations back`, top: null, shared }
    if (ups === 0) return { term: loose ? 'descendant' : `descendant, ${downs} generations on`, top: null, shared }
    return { term: null, top, shared }
  }

  const kin = steps.every((s) => isKin(s.how))
  const notes: string[] = []
  let text = ''
  let also = ''
  let members = [a, ...steps.map((s) => s.to)]
  const both = (top: number | null) => (top === null ? '' : `Both came from ${list[top].name}.`)
  if (kin) {
    const r = blood(steps)
    text = r.term ? was(r.term) : `${A.name} and ${B.name} were distant relatives.`
    if (r.top !== null) notes.push(both(r.top))
    if (steps.length === 2 && steps[0].how === 'up' && steps[1].how === 'down') members = [...members, ...r.shared]
  } else {
    const hows = steps.map((s) => s.how).join(' ')
    const sibling = (h: string) => h.replace(/\bup down\b/g, 'sibling')
    const inLaw: Record<string, string> = {
      wed: word(B.sex, 'husband', 'wife', 'partner'),
      'wed up': word(B.sex, 'father-in-law', 'mother-in-law', 'parent-in-law'),
      'down wed': word(B.sex, 'son-in-law', 'daughter-in-law', 'child’s partner'),
      'up wed': word(B.sex, 'mother’s husband', 'father’s wife', 'parent’s partner'),
      'wed down': word(B.sex, 'stepson', 'stepdaughter', 'stepchild'),
      'wed sibling': word(B.sex, 'brother-in-law', 'sister-in-law', 'relative by marriage'),
      'sibling wed': word(B.sex, 'brother-in-law', 'sister-in-law', 'relative by marriage'),
    }
    const term = steps.some((s) => s.kind === ANCESTOR) ? undefined : inLaw[sibling(hows)]
    if (hows === 'same') text = `${A.name} and ${B.name} may be the same person.`
    else if (hows === 'child') text = `${A.name} and ${B.name} had a child together.`
    else if (term) text = was(term)
    else text = `${A.name} and ${B.name} were connected${steps.some((s) => s.how === 'wed' || s.how === 'child') ? ' by marriage' : ''}.`
    if (hows === 'wed') {
      // Sarah was Abraham's half-sister too, and Rebekah Isaac's cousin.
      const line = path(f, a, b, true)
      const r = line && line.length <= 8 ? blood(line, true) : null
      if (r?.term) {
        also = `${word(B.sex, 'He', 'She', 'They')} ${B.sex === 'U' ? 'were' : 'was'} also ${word(A.sex, 'his', 'her', 'their')} ${r.term}.`
        if (r.top !== null) notes.push(both(r.top))
        members = [...members, ...line!.map((s) => s.to)]
      }
    }
  }
  if (steps.some((s) => s.kind === ANCESTOR)) notes.push('Names are left out between some of them, so the generations can’t be counted.')
  if (steps.some((s) => s.kind === LAW)) notes.push('One link is in law and not by birth.')
  if (steps.some((s) => s.kind === MAYBE || s.how === 'same')) notes.push('One link is uncertain.')
  if (steps.some((s) => s.kind === OUTSIDE)) notes.push('One link is known from Josephus and not from the Bible.')

  const NOTE = { [LAW]: ', in law', [MAYBE]: ', perhaps', [OUTSIDE]: ', from Josephus' } as Record<number, string>
  let before = A
  const said = steps.map((s) => {
    const p = list[s.to]
    const whose = possessive(before.name)
    const how =
      s.how === 'child' ? `had a child with ${before.name}`
      : s.how === 'same' ? `perhaps the same person as ${before.name}`
      : `${whose} ${
          s.how === 'wed' ? word(p.sex, 'husband', 'wife', 'partner')
          : s.how === 'sibling' ? word(p.sex, 'brother', 'sister', 'brother or sister')
          : s.kind === ANCESTOR ? (s.how === 'up' ? 'ancestor' : 'descendant')
          : s.how === 'up' ? word(p.sex, 'father', 'mother', 'parent')
          : word(p.sex, 'son', 'daughter', 'child')
        }${NOTE[s.kind] ?? ''}`
    before = p
    return { id: p.id, how }
  })
  return { text, also, notes, steps: said, members: [...new Set(members)] }
}
