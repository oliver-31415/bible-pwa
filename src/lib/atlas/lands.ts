/**
 * Lands and borders: the tribes of Israel, its kingdoms, and the empires round it, each at one or more times.
 * Drawn for the app (tools/atlas/lands.py in the Android repo); port of Android's Lands.kt.
 */
import { atlasAssetUrl, type Area } from './atlas'

/** A people's or ruler's land at one time. */
export interface Land {
  readonly name: string
  /** Which of the six land colours it has, or -1 for a neighbour in grey. */
  readonly tone: number
  /** Under another's power, or only claimed: a lighter tint. */
  readonly faint: boolean
  readonly about: string
  readonly refs: readonly number[]
  /** The tribe's ancestor, in the family trees. */
  readonly person: string | null
  readonly area: Area
}

/** The lands at one time: "About 930 BC · The kingdom divided". */
export interface LandStage {
  readonly date: string
  readonly name: string
  readonly text: string
  readonly refs: readonly number[]
  readonly lands: readonly Land[]
  /** The part of the map it's shown in: degrees west, south, east, north. */
  readonly view: readonly [number, number, number, number]
}

export type LandKind = 'tribes' | 'kingdom' | 'empire'

export interface LandMap {
  readonly id: string
  readonly title: string
  readonly kind: LandKind
  /** The atlas era it belongs to, by id; the app may not show that era (between the testaments). */
  readonly period: string
  readonly text: string
  readonly stages: readonly LandStage[]
}

export interface RawLands {
  maps: {
    id: string
    title: string
    kind: string
    period: string
    text?: string
    stages: {
      date?: string
      name: string
      text?: string
      refs?: number[]
      view?: number[]
      lands: { name: string; at: number[]; tone: number; rings: number[][]; about?: string; refs?: number[]; person?: string; faint?: boolean }[]
    }[]
  }[]
}

type Bounds = [number, number, number, number]

function around(boxes: readonly (readonly [number, number, number, number])[]): Bounds {
  return [
    Math.min(...boxes.map((b) => b[0])),
    Math.min(...boxes.map((b) => b[1])),
    Math.max(...boxes.map((b) => b[2])),
    Math.max(...boxes.map((b) => b[3])),
  ]
}

export function parseLands(raw: RawLands): LandMap[] {
  return raw.maps.map((m) => ({
    id: m.id,
    title: m.title,
    kind: m.kind as LandKind,
    period: m.period,
    text: m.text ?? '',
    stages: m.stages.map((s) => {
      const lands: Land[] = s.lands.map((l) => {
        const [w, so, e, n] = [Infinity, Infinity, -Infinity, -Infinity]
        const b: Bounds = [w, so, e, n]
        for (const r of l.rings) {
          for (let i = 0; i + 1 < r.length; i += 2) {
            b[0] = Math.min(b[0], r[i] / 10_000)
            b[1] = Math.min(b[1], r[i + 1] / 10_000)
            b[2] = Math.max(b[2], r[i] / 10_000)
            b[3] = Math.max(b[3], r[i + 1] / 10_000)
          }
        }
        return {
          name: l.name,
          tone: l.tone,
          faint: l.faint === true,
          about: l.about ?? '',
          refs: l.refs ?? [],
          person: l.person ?? null,
          area: { at: [l.at[0], l.at[1]], rings: l.rings, lines: [], rough: true, off: false, bounds: b },
        }
      })
      // Framed on the lands it's about, not the neighbours in grey.
      const main = lands.filter((l) => l.tone >= 0)
      return {
        date: s.date ?? '',
        name: s.name,
        text: s.text ?? '',
        refs: s.refs ?? [],
        lands,
        view: (s.view as Bounds | undefined) ?? around((main.length ? main : lands).map((l) => l.area.bounds)),
      }
    }),
  }))
}

/** Every verse a stage goes by: its own, and its lands'. */
function stageRefs(s: LandStage): number[] {
  return [...s.refs, ...s.lands.flatMap((l) => l.refs)]
}

/** The maps with a verse in `book` `chapter`, each with its first stage that has one. */
export function landsIn(maps: readonly LandMap[], book: number, chapter: number): { map: LandMap; stage: number }[] {
  const key = book * 1000 + chapter
  return maps.flatMap((map) => {
    const stage = map.stages.findIndex((s) => stageRefs(s).some((r) => Math.floor(r / 1000) === key))
    return stage >= 0 ? [{ map, stage }] : []
  })
}

export interface LandHit {
  readonly map: LandMap
  readonly stage: number
  /** The land found, among the stage's; -1 when it's the map itself. */
  readonly land: number
}

/** Lands and maps with a word starting with `query`, the lands of a tribe or kingdom first. */
export function searchLands(maps: readonly LandMap[], query: string): LandHit[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  const starts = (name: string) => {
    const n = name.toLowerCase()
    return n.startsWith(q) || n.split(/[\s()]+/).some((w) => w.startsWith(q))
  }
  const lands: LandHit[] = []
  const whole: LandHit[] = []
  const stagesWith = (map: LandMap, name: string) => map.stages.filter((s) => s.lands.some((l) => l.tone >= 0 && l.name === name)).length
  // An empire's map may show Judah or Persia too, but one land's name leads to the map that's most about it.
  const best = (map: LandMap, name: string) =>
    map.kind !== 'empire' || !maps.some((m) => m !== map && (m.kind === 'empire' ? stagesWith(m, name) > stagesWith(map, name) : stagesWith(m, name) > 0))
  for (const map of maps) {
    const seen = new Set<string>()
    map.stages.forEach((s, stage) =>
      s.lands.forEach((l, land) => {
        if (l.tone < 0 || seen.has(l.name) || !starts(l.name)) return
        seen.add(l.name)
        if (best(map, l.name)) lands.push({ map, stage, land })
      }),
    )
    // "The Assyrian Empire" adds nothing to "Assyria" found in it.
    if (seen.size === 0 && starts(map.title)) whole.push({ map, stage: 0, land: -1 })
  }
  return [...lands, ...whole].slice(0, 6)
}

let landsPromise: Promise<LandMap[]> | null = null

/** Loads `lands.json` once; none when it can't be had, and the atlas works without them. */
export function loadLands(): Promise<LandMap[]> {
  landsPromise ??= fetch(atlasAssetUrl('atlas/lands.json'))
    .then((r) => (r.ok ? (r.json() as Promise<RawLands>).then(parseLands) : Promise.reject(new Error(String(r.status)))))
    .catch(() => {
      landsPromise = null
      return []
    })
  return landsPromise
}
