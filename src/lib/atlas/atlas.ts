/**
 * The atlas: biblical places with where they're mentioned, events at them, journeys, and the eras they belong to.
 * Port of Android's Atlas.kt (OpenBible.info geocoding + Theographic events; no scripture text; see public/licenses/atlas.txt).
 * Verse references are packed `book * 1_000_000 + chapter * 1000 + verse`.
 * The PWA has no Apocrypha, so the "Between the Testaments" era, Apocrypha references (books > 66), and journeys in
 * that era are left out when parsing.
 */

const CANONICAL_MAX_BOOK = 66
const BETWEEN_ID = 'between'

/** An era of the story, and the part of the map it happens in (degrees: west, south, east, north). */
export interface Period {
  readonly id: string
  readonly title: string
  readonly bounds: readonly [number, number, number, number]
}

export interface Alternative {
  readonly name: string
  readonly lon: number
  readonly lat: number
}

/** The shape of a place that isn't a point: a region's borders, an island's or lake's shore, a river's course. */
export interface Area {
  /** Where its name sits when it's chosen: [longitude, latitude]. */
  readonly at: readonly [number, number]
  /** Outlines, and holes in them; or a river's or road's lines. Degrees × 10,000, longitude then latitude. */
  readonly rings: readonly number[][]
  readonly lines: readonly number[][]
  /** Its borders are approximate: a land's, rather than a shore. */
  readonly rough: boolean
  /** The place's own point is outside it, so its name always goes at `at`. */
  readonly off: boolean
  /** Degrees: west, south, east, north. */
  readonly bounds: readonly [number, number, number, number]
}

export interface Place {
  readonly id: string
  readonly name: string
  readonly aka: readonly string[]
  /** settlement, water, region, mountain or other. */
  readonly kind: string
  /** Null for a place whose site is unknown (Eden, Ophir). */
  readonly lon: number | null
  readonly lat: number | null
  /** high, medium, low or unknown: how sure the identification of its site is. */
  readonly confidence: string
  readonly modern: string
  readonly alternatives: readonly Alternative[]
  /** 0–100: how prominent it is, so the most important labels win where they crowd. */
  readonly rank: number
  readonly refs: readonly number[]
  /** For each ref, the era it belongs to, or -1 for a mention looking back (a psalm, Stephen's speech). */
  readonly refPeriods: readonly number[]
  readonly located: boolean
  readonly uncertain: boolean
  /** The eras it's part of the story in. */
  readonly periods: ReadonlySet<number>
  /** Its shape, for one that isn't a point. */
  readonly area: Area | null
}

export interface AtlasEvent {
  readonly id: string
  readonly title: string
  readonly period: number
  readonly places: readonly string[]
  readonly refs: readonly number[]
  readonly order: number
}

export interface Stop {
  readonly place: Place | null
  readonly lon: number
  readonly lat: number
  readonly refs: readonly number[]
}

export interface NamedStop extends Stop {
  readonly place: Place
}

/**
 * A journey traced on the map: a person's, a people's or an army's. Its stops are places, each with the verses
 * that bring the journey there, and unnamed points between them that bend the route (round a coast, along a river).
 */
export interface Journey {
  readonly id: string
  readonly title: string
  readonly who: string
  /** person, group or army. */
  readonly kind: string
  readonly period: number
  readonly summary: string
  /** Where the route itself is a reconstruction (the Exodus, Abraham's road). */
  readonly uncertain: boolean
  readonly stops: readonly Stop[]
  /** The stops that are places, in order; a place visited twice is here twice. */
  readonly named: readonly NamedStop[]
  /** Where each of `named` is among `stops`. */
  readonly namedAt: readonly number[]
  /** Every verse it goes by, in order. */
  readonly refs: readonly number[]
}

/** A place named in a verse's text, from `start` up to `end`. */
export interface Mention {
  readonly start: number
  readonly end: number
  readonly place: Place
}

export interface GeoLayer {
  readonly land: readonly number[][]
  readonly holes: readonly number[][]
  readonly lakes: readonly number[][]
  readonly rivers: readonly number[][]
}

export interface GeoLabel {
  readonly name: string
  readonly lon: number
  readonly lat: number
  readonly kind: string
}

/**
 * The atlas's base map: coastlines, lakes and rivers for the whole biblical world, finer ones for the land of Israel,
 * and labels for seas and regions. Coordinates are degrees × 1000, as pairs of longitude and latitude.
 */
export interface AtlasGeo {
  readonly world: GeoLayer
  readonly levant: GeoLayer
  readonly labels: readonly GeoLabel[]
}

export interface RawAtlas {
  periods: { id: string; title: string; bounds: number[] }[]
  places: {
    id: string
    name: string
    aka?: string[]
    kind?: string
    lon?: number
    lat?: number
    confidence?: string
    modern?: string
    alternatives?: { name?: string; lon: number; lat: number }[]
    rank?: number
    refs?: number[]
    refPeriods?: number[]
  }[]
  events: {
    id: string
    title: string
    period: number
    places?: string[]
    refs?: number[]
    order?: number
  }[]
}

export interface RawJourneys {
  journeys: {
    id: string
    title: string
    who?: string
    kind?: string
    period?: string
    summary?: string
    uncertain?: boolean
    stops: ({ place: string; refs?: number[] } | { lon: number; lat: number })[]
  }[]
}

export interface RawAreas {
  areas: Record<string, { at: number[]; rings?: number[][]; lines?: number[][]; rough?: boolean; off?: boolean }>
}

export interface RawGeo {
  world?: Partial<GeoLayer>
  levant?: Partial<GeoLayer>
  labels?: { name: string; lon: number; lat: number; kind?: string }[]
}

const NAME_BREAK = /[\s\-\u2010\u2011]+/
const UPPER = /^\p{Lu}/u

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** "Antioch (Pisidia)" is named "Antioch" in the text. */
export function plainName(name: string): string {
  const i = name.indexOf(' (')
  return (i >= 0 ? name.slice(0, i) : name).trim()
}

/** `name` as whole words, its parts joined by spaces or hyphens of any kind and either apostrophe. */
export function namePattern(name: string): RegExp {
  const words = name.split(NAME_BREAK).filter((w) => w.length > 0)
  if (words.length === 0) return /(?!)/u
  const body = words
    .map((w) => w.split(/['’]/).map(escapeRegex).join("['’]"))
    .join('[\\s\\-\\u2010\\u2011]+')
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'iu')
}

const namePatterns = new Map<string, RegExp>()

/**
 * Where `names` are in `text`, as whole words starting with a capital, in order. An earlier name keeps its words from
 * a later one, and none are found in the `taken` stretches.
 */
export function findNames<T>(text: string, names: readonly { name: string; of: T }[], taken: readonly { start: number; end: number }[] = []) {
  const used = new Uint8Array(text.length)
  for (const t of taken) used.fill(1, t.start, t.end)
  const found: { start: number; end: number; of: T }[] = []
  for (const { name, of } of names) {
    let pattern = namePatterns.get(name)
    if (!pattern) {
      pattern = new RegExp(namePattern(name).source, 'giu')
      namePatterns.set(name, pattern)
    }
    for (const m of text.matchAll(pattern)) {
      const start = m.index
      const end = start + m[0].length
      if (!UPPER.test(text[start]) || used.subarray(start, end).includes(1)) continue
      used.fill(1, start, end)
      found.push({ start, end, of })
    }
  }
  return found.sort((a, b) => a.start - b.start)
}

/** The book, chapter and verse of a packed reference. */
export function unpackRef(ref: number): { book: number; chapter: number; verse: number } {
  return {
    book: Math.floor(ref / 1_000_000),
    chapter: Math.floor(ref / 1000) % 1000,
    verse: ref % 1000,
  }
}

export class Atlas {
  readonly periods: readonly Period[]
  readonly places: readonly Place[]
  readonly events: readonly AtlasEvent[]
  journeys: readonly Journey[]
  readonly placeById: ReadonlyMap<string, Place>
  readonly eventsAt: ReadonlyMap<string, readonly AtlasEvent[]>

  private readonly byChapter = new Map<number, { pos: number; place: Place }[]>()
  private readonly byVerse = new Map<number, Place[]>()

  constructor(periods: Period[], places: Place[], events: AtlasEvent[], journeys: Journey[] = []) {
    this.periods = periods
    this.places = places
    this.events = events
    this.journeys = journeys

    const placeById = new Map<string, Place>()
    for (const p of places) placeById.set(p.id, p)
    this.placeById = placeById

    const eventsByPlace = new Map<string, AtlasEvent[]>()
    for (const e of events) {
      for (const pid of e.places) {
        let list = eventsByPlace.get(pid)
        if (!list) {
          list = []
          eventsByPlace.set(pid, list)
        }
        list.push(e)
      }
    }
    for (const [pid, list] of eventsByPlace) {
      list.sort((a, b) => a.period - b.period || a.order - b.order)
      // An event makes its places part of its era, even where the verses alone wouldn't.
      const place = placeById.get(pid)
      if (place) {
        const merged = new Set(place.periods)
        for (const e of list) merged.add(e.period)
        ;(place as { periods: ReadonlySet<number> }).periods = merged
      }
    }
    this.eventsAt = eventsByPlace

    for (const p of places) {
      if (!p.located) continue
      const seen = new Set<number>()
      for (const r of p.refs) {
        if (seen.has(r)) continue
        seen.add(r)
        const chKey = Math.floor(r / 1000)
        let chList = this.byChapter.get(chKey)
        if (!chList) {
          chList = []
          this.byChapter.set(chKey, chList)
        }
        chList.push({ pos: r % 1_000_000, place: p })

        let vList = this.byVerse.get(r)
        if (!vList) {
          vList = []
          this.byVerse.set(r, vList)
        }
        vList.push(p)
      }
    }
  }

  /** Located places mentioned in `book` `chapter`, verses `from`..`to`, most prominent first. */
  placesIn(book: number, chapter: number, from = 1, to = 999): Place[] {
    const list = this.byChapter.get(book * 1000 + chapter)
    if (!list) return []
    const unique = new Set<Place>()
    for (const { pos, place } of list) {
      const v = pos % 1000
      if (v >= from && v <= to) unique.add(place)
    }
    return [...unique].sort((a, b) => b.rank - a.rank)
  }

  /** Located places mentioned in `book` `chapter`:`verse`. */
  placesAt(book: number, chapter: number, verse: number): Place[] {
    return this.byVerse.get(book * 1_000_000 + chapter * 1000 + verse) ?? []
  }

  /** Journeys that pass through a verse in `book` `chapter`. */
  journeysIn(book: number, chapter: number): Journey[] {
    const chKey = book * 1000 + chapter
    return this.journeys.filter((j) => j.refs.some((r) => Math.floor(r / 1000) === chKey))
  }

  /** Journeys that stop at `placeId`, each with the index of its first stop there among `named`. */
  journeysAt(placeId: string): { journey: Journey; stopIndex: number }[] {
    const out: { journey: Journey; stopIndex: number }[] = []
    for (const journey of this.journeys) {
      const stopIndex = journey.named.findIndex((s) => s.place.id === placeId)
      if (stopIndex >= 0) out.push({ journey, stopIndex })
    }
    return out
  }

  /**
   * Where the located places the atlas has `book` `chapter`:`verse` mentioning are named in `text`, that verse in
   * any translation. A name is found as whole words, however its parts are joined ("Beth-shemesh", "Beth Shemesh")
   * and starting with a capital, so "sin" isn't the Wilderness of Sin; the longest name wins where two overlap
   * ("Sea of Galilee" over "Galilee"). A place the translation calls something the atlas doesn't know isn't found.
   */
  mentions(book: number, chapter: number, verse: number, text: string): Mention[] {
    const here = this.placesAt(book, chapter, verse)
    if (here.length === 0) return []
    const names: { name: string; place: Place }[] = []
    for (const p of here) {
      for (const raw of [p.name, ...p.aka]) {
        const plain = plainName(raw)
        if (plain.length >= 2) names.push({ name: plain, place: p })
      }
    }
    names.sort((a, b) => b.name.length - a.name.length || b.place.rank - a.place.rank)
    return findNames(text, names.map((n) => ({ name: n.name, of: n.place }))).map(({ start, end, of }) => ({ start, end, place: of }))
  }

  /** Places whose name, other names or modern name start a word with `query`. */
  search(query: string): Place[] {
    const fold = (s: string) => s.toLowerCase().replace(/’/g, "'").replace(/-/g, ' ').trim()
    const q = fold(query)
    if (!q) return []
    const score = (p: Place): number | null => {
      const names = [p.name, ...p.aka].map(fold)
      if (names.some((n) => n === q)) return 0
      if (names.some((n) => n.startsWith(q))) return 1
      if (names.some((n) => n.split(' ').some((w) => w.startsWith(q)))) return 2
      if (fold(p.modern).split(' ').some((w) => w.startsWith(q))) return 3
      return null
    }
    const scored: { s: number; p: Place }[] = []
    for (const p of this.places) {
      const s = score(p)
      if (s !== null) scored.push({ s, p })
    }
    scored.sort((a, b) => a.s - b.s || b.p.rank - a.p.rank)
    return scored.slice(0, 30).map((x) => x.p)
  }
}

/** Parses `atlas.json` (and optionally `journeys.json`), omitting the "Between the Testaments" era and Apocrypha refs. */
function parseArea(raw: RawAreas['areas'][string] | undefined): Area | null {
  const shapes = raw?.rings ?? raw?.lines
  if (!raw || !shapes?.length) return null
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const r of shapes) {
    for (let i = 0; i + 1 < r.length; i += 2) {
      w = Math.min(w, r[i])
      e = Math.max(e, r[i])
      s = Math.min(s, r[i + 1])
      n = Math.max(n, r[i + 1])
    }
  }
  return {
    at: [raw.at[0], raw.at[1]],
    rings: raw.rings ?? [],
    lines: raw.lines ?? [],
    rough: raw.rough === true,
    off: raw.off === true,
    bounds: [w / 10_000, s / 10_000, e / 10_000, n / 10_000],
  }
}

export function parseAtlas(raw: RawAtlas, rawJourneys?: RawJourneys | null, rawAreas?: RawAreas | null): Atlas {
  const periods: Period[] = []
  const periodMap = new Map<number, number>()
  raw.periods.forEach((p, oldIdx) => {
    if (p.id === BETWEEN_ID) return
    periodMap.set(oldIdx, periods.length)
    periods.push({
      id: p.id,
      title: p.title,
      bounds: [p.bounds[0], p.bounds[1], p.bounds[2], p.bounds[3]],
    })
  })

  const places: Place[] = []
  for (const p of raw.places) {
    const rawRefs = p.refs ?? []
    const rawRefPeriods = p.refPeriods ?? []
    const refs: number[] = []
    const refPeriods: number[] = []
    for (let i = 0; i < rawRefs.length; i++) {
      const r = rawRefs[i]
      if (Math.floor(r / 1_000_000) > CANONICAL_MAX_BOOK) continue
      const oldRp = rawRefPeriods[i] ?? -1
      let mapped = -1
      if (oldRp >= 0) {
        const next = periodMap.get(oldRp)
        if (next === undefined) continue
        mapped = next
      }
      refs.push(r)
      refPeriods.push(mapped)
    }
    // Drop places that exist only in the Apocrypha.
    if (rawRefs.length > 0 && refs.length === 0) continue

    const lon = typeof p.lon === 'number' ? p.lon : null
    const lat = typeof p.lat === 'number' ? p.lat : null
    const confidence = p.confidence ?? 'unknown'
    const periodSet = new Set<number>()
    for (const rp of refPeriods) if (rp >= 0) periodSet.add(rp)

    places.push({
      id: p.id,
      name: p.name,
      aka: p.aka ?? [],
      kind: p.kind ?? 'other',
      lon,
      lat,
      confidence,
      modern: p.modern ?? '',
      alternatives: (p.alternatives ?? []).map((a) => ({ name: a.name ?? '', lon: a.lon, lat: a.lat })),
      rank: p.rank ?? 0,
      area: lon !== null && lat !== null ? parseArea(rawAreas?.areas[p.id]) : null,
      refs,
      refPeriods,
      located: lon !== null && lat !== null,
      uncertain: confidence === 'low' || confidence === 'unknown',
      periods: periodSet,
    })
  }

  const events: AtlasEvent[] = []
  for (const e of raw.events) {
    const mapped = periodMap.get(e.period)
    if (mapped === undefined) continue
    const refs = (e.refs ?? []).filter((r) => Math.floor(r / 1_000_000) <= CANONICAL_MAX_BOOK)
    events.push({
      id: e.id,
      title: e.title,
      period: mapped,
      places: e.places ?? [],
      refs,
      order: e.order ?? 0,
    })
  }

  const atlas = new Atlas(periods, places, events)
  if (rawJourneys) atlas.journeys = parseJourneys(rawJourneys, atlas)
  return atlas
}

/** Journeys whose places and era are all in `atlas`; any in an omitted era or naming an unknown place are dropped. */
export function parseJourneys(raw: RawJourneys, atlas: Atlas): Journey[] {
  const out: Journey[] = []
  for (const j of raw.journeys) {
    const period = atlas.periods.findIndex((p) => p.id === (j.period ?? ''))
    if (period < 0) continue
    const stops: Stop[] = []
    let valid = true
    for (const s of j.stops) {
      if ('place' in s && typeof s.place === 'string') {
        const p = atlas.placeById.get(s.place)
        if (!p || !p.located) {
          valid = false
          break
        }
        const refs = (s.refs ?? []).filter((r) => Math.floor(r / 1_000_000) <= CANONICAL_MAX_BOOK)
        stops.push({ place: p, lon: p.lon!, lat: p.lat!, refs })
      } else if ('lon' in s && 'lat' in s) {
        stops.push({ place: null, lon: s.lon, lat: s.lat, refs: [] })
      }
    }
    if (!valid) continue
    const named: NamedStop[] = []
    const namedAt: number[] = []
    const refs: number[] = []
    stops.forEach((s, idx) => {
      if (s.place) {
        named.push(s as NamedStop)
        namedAt.push(idx)
        for (const r of s.refs) refs.push(r)
      }
    })
    if (named.length < 2) continue
    out.push({
      id: j.id,
      title: j.title,
      who: j.who ?? '',
      kind: j.kind ?? 'person',
      period,
      summary: j.summary ?? '',
      uncertain: Boolean(j.uncertain),
      stops,
      named,
      namedAt,
      refs,
    })
  }
  return out
}

export function parseGeo(raw: RawGeo): AtlasGeo {
  const layer = (l?: Partial<GeoLayer>): GeoLayer => ({
    land: l?.land ?? [],
    holes: l?.holes ?? [],
    lakes: l?.lakes ?? [],
    rivers: l?.rivers ?? [],
  })
  return {
    world: layer(raw.world),
    levant: layer(raw.levant),
    labels: (raw.labels ?? []).map((l) => ({ name: l.name, lon: l.lon, lat: l.lat, kind: l.kind ?? '' })),
  }
}

/** Resolves an asset path under `public/` relative to Vite's base (works under `/bible-pwa/` and `/`). */
export function atlasAssetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL ?? './'
  const joined = `${base.endsWith('/') ? base : `${base}/`}${relativePath.replace(/^\/+/, '')}`
  if (typeof document !== 'undefined') return new URL(joined, document.baseURI).href
  return joined
}

let atlasPromise: Promise<Atlas> | null = null
let geoPromise: Promise<AtlasGeo> | null = null

/** Loads `atlas.json`, `journeys.json` and `areas.json` once and caches the result. */
export function loadAtlas(): Promise<Atlas> {
  if (!atlasPromise) {
    atlasPromise = Promise.all([
      fetch(atlasAssetUrl('atlas/atlas.json')).then((r) => {
        if (!r.ok) throw new Error(`Failed to load atlas.json (${r.status})`)
        return r.json() as Promise<RawAtlas>
      }),
      fetch(atlasAssetUrl('atlas/journeys.json'))
        .then((r) => (r.ok ? (r.json() as Promise<RawJourneys>) : null))
        .catch(() => null),
      // Without it, regions are marked with a point.
      fetch(atlasAssetUrl('atlas/areas.json'))
        .then((r) => (r.ok ? (r.json() as Promise<RawAreas>) : null))
        .catch(() => null),
    ])
      .then(([rawAtlas, rawJourneys, rawAreas]) => parseAtlas(rawAtlas, rawJourneys, rawAreas))
      .catch((err) => {
        atlasPromise = null
        throw err
      })
  }
  return atlasPromise
}

/** Loads `geo.json` once and caches the result. */
export function loadGeo(): Promise<AtlasGeo> {
  if (!geoPromise) {
    geoPromise = fetch(atlasAssetUrl('atlas/geo.json'))
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to load geo.json (${r.status})`)
        return r.json() as Promise<RawGeo>
      })
      .then(parseGeo)
      .catch((err) => {
        geoPromise = null
        throw err
      })
  }
  return geoPromise
}

/** Which journeys the Journeys list shows: anyone's, one person's, a group's, or an army's. */
export type JourneyKind = 'any' | 'person' | 'group' | 'army'

/** How the Journeys list is ordered: by era (grouped, in the data's order within one), A–Z, or most stops first. */
export type JourneyOrder = 'era' | 'az' | 'stops'

/**
 * The journeys matching `query` (every word found in the title, who, summary or a stop's name, accents and case
 * ignored), in era `period` (-1 for all) and of `kind`, in `order`.
 */
export function findJourneys(
  journeys: readonly Journey[],
  { query = '', period = -1, kind = 'any', order = 'era' }: { query?: string; period?: number; kind?: JourneyKind; order?: JourneyOrder },
): Journey[] {
  const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/’/g, "'")
  const words = fold(query).match(/[\p{L}\p{N}']+/gu) ?? []
  const found = journeys
    .map((j, i) => ({ j, i }))
    .filter(({ j }) => (period < 0 || j.period === period) && (kind === 'any' || j.kind === kind))
    .filter(({ j }) => {
      if (words.length === 0) return true
      const text = fold([j.title, j.who, j.summary, ...j.named.map((s) => s.place.name)].join(' '))
      return words.every((w) => text.includes(w))
    })
  const title = (j: Journey) => j.title.replace(/^the\s+/i, '')
  found.sort((a, b) =>
    order === 'az' ? title(a.j).localeCompare(title(b.j))
    : order === 'stops' ? b.j.named.length - a.j.named.length || a.i - b.i
    : a.j.period - b.j.period || a.i - b.i,
  )
  return found.map((x) => x.j)
}
