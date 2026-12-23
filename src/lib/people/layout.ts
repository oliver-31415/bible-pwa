// Lays a family tree out for a phone: generations run down the screen, a run of children with no children of their own
// stacks in a column, and wives sit beside their husband, or between him and their own children when there are several.
// A child with two fathers named hangs from the first, with a second line to the other. Kept in step with Android's
// ui/people/FamilyLayout.kt.

import { BIRTH, MAYBE, type Family } from './people'

export const NODE_H = 36
const GAP_Y = 36
const GAP_X = 16
const LINK = 14
const STACK_STEP = 44
/** Room for the buttons that show more children. */
const STACK_WIDE = 56
const SPINE = 16

export interface TreeNode {
  id: number
  x: number
  y: number
  w: number
  /** Children not shown. */
  more: number
  /** A parent not shown, over the top of the tree. */
  up: boolean
  /** Shown beside a husband or wife, not as someone's child. */
  spouse: boolean
}

export interface TreeLine {
  points: [number, number][]
  dashed: boolean
}

export interface Tree {
  nodes: TreeNode[]
  lines: TreeLine[]
  /** Pairs that are, or may be, the same person. */
  same: [TreeNode, TreeNode][]
  width: number
  height: number
}

interface Unit {
  id: number
  joined: number | null
  groups: { spouse: number | null; kids: number[] }[]
}

interface Block {
  w: number
  /** The middle of its top, from its left edge. */
  cx: number
  unit?: Unit
  /** A wife between her husband and her children. */
  wife?: number
  stack?: number[]
  cols?: number
  cellW?: number
  kids: { block: Block; dx: number }[]
}

export function layoutTree(f: Family, shown: Iterable<number>, measure: (name: string, id: number) => number): Tree {
  const order = [...new Set(shown)]
  const S = new Set(order)
  const at = new Map(order.map((id, i) => [id, i]))
  const sex = (id: number) => f.people.list[id].sex
  const inS = (id: number) => f.parents[id].filter((p) => S.has(p.id))

  // Someone with no parents here who is married to (or has a child with) someone who is here goes beside them.
  const host = new Map<number, number>()
  for (const x of order) {
    if (inS(x).length) continue
    const mates = new Set(f.partners[x])
    for (const c of f.children[x]) if (S.has(c)) for (const p of f.parents[c]) if (p.id !== x && sex(p.id) !== sex(x)) mates.add(p.id)
    // Between two with no parents here, she goes beside him.
    const first = (m: number) => (sex(m) === 'F') === (sex(x) === 'F') ? at.get(m)! < at.get(x)! : sex(x) === 'F'
    const y = [...mates].filter((m) => S.has(m) && !host.has(m) && (inS(m).length > 0 || first(m))).sort((a, b) => at.get(a)! - at.get(b)!)[0]
    if (y !== undefined) host.set(x, y)
  }

  // Which parent each child hangs from, and any second line.
  const main = new Map<number, number>()
  const cross: { child: number; parent: number }[] = []
  const wifeOf = new Map<number, number | null>()
  for (const x of order) {
    if (host.has(x)) continue
    const ps = inS(x)
    if (!ps.length) continue
    const own = ps.find((p) => !host.has(p.id) && sex(p.id) !== 'F') ?? ps.find((p) => !host.has(p.id))
    const from = own ? own.id : host.get(ps[0].id)!
    main.set(x, from)
    let wife: number | null = own ? null : ps[0].id
    for (const p of f.parents[x]) {
      if (p.id === from || p.id === wife) continue
      if (host.has(p.id)) {
        if (host.get(p.id) === from) wife ??= p.id
        else cross.push({ child: x, parent: p.id })
      } else if (S.has(p.id)) {
        const shared = f.children[p.id].filter((c) => S.has(c) && f.parents[c].some((q) => q.id === from)).length
        if (sex(p.id) === 'M' || sex(p.id) === 'U' || sex(from) === 'F' || shared === 1) cross.push({ child: x, parent: p.id })
        else wife ??= p.id
      } else if (sex(p.id) !== sex(from) && p.kind !== MAYBE) wife ??= p.id
    }
    wifeOf.set(x, wife)
  }

  const kidsOf = new Map<number, number[]>()
  for (const [c, p] of main) kidsOf.set(p, [...(kidsOf.get(p) ?? []), c])
  const units = new Map<number, Unit>()
  for (const x of order) {
    if (host.has(x)) continue
    const rank = new Map(f.children[x].map((c, i) => [c, i]))
    const kids = (kidsOf.get(x) ?? []).sort((a, b) => (rank.get(a) ?? 999) - (rank.get(b) ?? 999) || at.get(a)! - at.get(b)!)
    const groups = new Map<number | null, number[]>()
    for (const c of kids) groups.set(wifeOf.get(c)!, [...(groups.get(wifeOf.get(c)!) ?? []), c])
    for (const [w, h] of host) if (h === x && !groups.has(w)) groups.set(w, [])
    const wives = [...groups.keys()].filter((w) => w !== null)
    const joined = wives.length === 1 && (!groups.has(null) || !groups.get(wives[0])!.length) ? wives[0] : null
    units.set(x, {
      id: x,
      joined,
      groups: joined !== null ? [{ spouse: null, kids }] : [...groups].map(([spouse, k]) => ({ spouse, kids: k })),
    })
  }

  const crossed = new Set(cross.flatMap((c) => [c.child, c.parent]))
  // A child who is one parent's in a different way from the other's (Jesus, with Joseph and Mary) has a line from each.
  const split = new Map<number, number>()
  for (const [x, from] of main) {
    const wife = wifeOf.get(x)!
    if (wife === null || units.get(from)!.joined !== wife) continue
    const known = f.parents[x].filter((p) => p.id === from || p.id === wife)
    if (known.length === 2 && known[0].kind !== known[1].kind) split.set(x, wife)
  }
  const width = (id: number) => measure(f.people.list[id].name, id)
  const unitW = (u: Unit) => width(u.id) + (u.joined !== null ? LINK + width(u.joined) : 0)
  /** Lines meet someone's own middle, not the couple's, so that a long line runs straight. */
  const unitCx = (u: Unit) => width(u.id) / 2
  const isLeaf = (id: number) => {
    const u = units.get(id)!
    return u.joined === null && !u.groups.some((g) => g.kids.length || g.spouse !== null) && !crossed.has(id) && !split.has(id)
  }

  function row(top: { w: number; cx: number }, blocks: Block[]): Omit<Block, 'unit' | 'wife'> {
    if (!blocks.length) return { w: top.w, cx: top.cx, kids: [] }
    let x = 0
    const kids = blocks.map((block) => {
      const k = { block, dx: x }
      x += block.w + GAP_X
      return k
    })
    const last = kids[kids.length - 1]
    const mid = (kids[0].block.cx + last.dx + last.block.cx) / 2
    // Centred over the children, unless that would push it past the left edge.
    const shift = Math.max(0, top.cx - mid)
    for (const k of kids) k.dx += shift
    const cx = mid + shift
    return { w: Math.max(x - GAP_X + shift, cx - top.cx + top.w), cx, kids }
  }

  function under(ids: number[]): Block[] {
    const leaves = ids.filter(isLeaf)
    if (leaves.length < 3) return ids.map(block)
    const cols = leaves.length <= 7 ? 1 : leaves.length <= 16 ? 2 : 3
    const cellW = Math.max(...leaves.map(width)) + SPINE
    const w = cols * cellW + (cols - 1) * GAP_X
    const stack: Block = { w, cx: cols === 1 ? 4 : w / 2, stack: leaves, cols, cellW, kids: [] }
    const out: Block[] = []
    for (const id of ids) {
      if (!isLeaf(id)) out.push(block(id))
      else if (id === leaves[0]) out.push(stack)
    }
    return out
  }

  const seen = new Set<number>()
  function block(id: number): Block {
    seen.add(id)
    const u = units.get(id)!
    const kids: Block[] = []
    for (const g of u.groups) {
      if (g.spouse === null) kids.push(...under(g.kids))
      else {
        const w = width(g.spouse)
        kids.push({ ...row({ w, cx: w / 2 }, under(g.kids)), wife: g.spouse })
      }
    }
    return { ...row({ w: unitW(u), cx: unitCx(u) }, kids), unit: u }
  }

  const roots = order.filter((x) => !host.has(x) && !main.has(x))
  const placed: { block: Block; x: number; parent: { x: number; key: string } | null; depthKey: string }[] = []
  // Heights: a child sits below every parent it has a line to.
  const above = new Map<string, string[]>()
  const crossTo = new Map<number, number[]>()
  for (const c of cross) crossTo.set(c.child, [...(crossTo.get(c.child) ?? []), c.parent])
  const unitKey = (id: number) => `u${host.get(id) ?? id}`
  function walk(b: Block, x: number, parent: { x: number; key: string } | null) {
    const key = b.unit ? `u${b.unit.id}` : b.wife !== undefined ? `w${b.wife}-${parent!.key}` : `s${b.stack![0]}`
    const ups = parent ? [parent.key] : []
    if (b.unit) for (const p of crossTo.get(b.unit.id) ?? []) ups.push(unitKey(p))
    above.set(key, ups)
    placed.push({ block: b, x, parent, depthKey: key })
    for (const k of b.kids) walk(k.block, x + k.dx, { x: x + b.cx, key })
  }
  let left = 0
  for (const r of roots) {
    const b = block(r)
    walk(b, left, null)
    left += b.w + GAP_X * 3
  }
  const tops = new Map<string, number>()
  const top = (key: string, path: string[] = []): number => {
    const known = tops.get(key)
    if (known !== undefined) return known
    if (path.includes(key)) return 0
    const ys = (above.get(key) ?? []).map((k) => (above.has(k) ? top(k, [...path, key]) + NODE_H + GAP_Y : 0))
    const y = Math.max(0, ...ys)
    tops.set(key, y)
    return y
  }

  const nodes: TreeNode[] = []
  const lines: TreeLine[] = []
  const byId = new Map<number, TreeNode>()
  const visible = new Set<number>()
  const put = (id: number, x: number, y: number, spouse: boolean) => {
    const n: TreeNode = { id, x, y, w: width(id), more: 0, up: false, spouse }
    nodes.push(n)
    if (!byId.has(id) || !spouse) byId.set(id, n)
    visible.add(id)
  }
  const dashed = (child: number, parent: number) => f.kind(child, parent) !== BIRTH
  for (const { block: b, x, parent, depthKey } of placed) {
    const y = top(depthKey)
    const px = parent ? parent.x : 0
    const py = parent ? top(parent.key) + NODE_H : 0
    const bus = y - GAP_Y / 2
    if (b.unit) {
      const u = b.unit
      const ux = x + b.cx - unitCx(u)
      put(u.id, ux, y, false)
      if (u.joined !== null) {
        put(u.joined, ux + width(u.id) + LINK, y, true)
        lines.push({ points: [[ux + width(u.id), y + NODE_H / 2], [ux + width(u.id) + LINK, y + NODE_H / 2]], dashed: false })
      }
      if (parent) {
        const cx = ux + width(u.id) / 2
        const father = main.get(u.id)!
        lines.push({ points: [[px, py], [px, bus], [cx, bus], [cx, y]], dashed: dashed(u.id, f.parents[u.id].some((p) => p.id === father) ? father : wifeOf.get(u.id)!) })
        const mother = split.get(u.id)
        if (mother !== undefined) {
          const mx = px + width(father) / 2 + LINK + width(mother) / 2
          lines.push({ points: [[mx, py], [mx, bus], [cx + 10, bus], [cx + 10, y]], dashed: dashed(u.id, mother) })
        }
      }
    } else if (b.wife !== undefined) {
      put(b.wife, x + b.cx - width(b.wife) / 2, y, true)
      lines.push({ points: [[px, py], [px, bus], [x + b.cx, bus], [x + b.cx, y]], dashed: false })
    } else {
      const rows = Math.ceil(b.stack!.length / b.cols!)
      const step = b.stack!.some((id) => f.children[id].some((c) => !S.has(c))) ? STACK_WIDE : STACK_STEP
      b.stack!.forEach((id, i) => {
        const col = Math.floor(i / rows)
        const cy = y + (i % rows) * step
        const sx = x + col * (b.cellW! + GAP_X) + 4
        put(id, sx + SPINE - 4, cy, false)
        const father = main.get(id)!
        lines.push({
          points: [[px, py], [px, bus], [sx, bus], [sx, cy + NODE_H / 2], [sx + SPINE - 4, cy + NODE_H / 2]],
          dashed: dashed(id, f.parents[id].some((p) => p.id === father) ? father : wifeOf.get(id)!),
        })
      })
    }
  }
  for (const { child, parent } of cross) {
    const c = byId.get(child)
    const p = byId.get(parent)
    if (!c || !p) continue
    const px = p.x + p.w / 2
    // Beside the first line, so that both can be seen arriving.
    const cx = c.x + c.w / 2 + (px > c.x + c.w / 2 ? 10 : -10)
    const bus = c.y - GAP_Y / 2
    lines.push({ points: [[px, p.y + NODE_H], [px, bus], [cx, bus], [cx, c.y]], dashed: dashed(child, parent) })
  }
  for (const n of nodes) {
    if (byId.get(n.id) !== n) continue
    n.more = f.children[n.id].filter((c) => !visible.has(c)).length
    n.up = !n.spouse && !main.has(n.id) && f.parents[n.id].length > 0
  }
  const same = f.same.flatMap(([a, b]) => (byId.has(a) && byId.has(b) ? [[byId.get(a)!, byId.get(b)!] as [TreeNode, TreeNode]] : []))
  return {
    nodes,
    lines,
    same,
    width: Math.max(0, ...nodes.map((n) => n.x + n.w)),
    height: Math.max(0, ...nodes.map((n) => n.y + NODE_H)),
  }
}
