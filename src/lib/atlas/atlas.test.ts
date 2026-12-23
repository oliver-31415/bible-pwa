import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  namePattern,
  parseAtlas,
  parseJourneys,
  plainName,
  unpackRef,
  type RawAreas,
  type RawAtlas,
  type RawJourneys,
} from './atlas'
import { fitArea, inArea, namePoint, placeSubtitle, u, v } from './mapRender'

const atlasDir = resolve(process.cwd(), 'public/atlas')
const rawAtlas = JSON.parse(readFileSync(resolve(atlasDir, 'atlas.json'), 'utf8')) as RawAtlas
const rawJourneys = JSON.parse(readFileSync(resolve(atlasDir, 'journeys.json'), 'utf8')) as RawJourneys
const rawAreas = JSON.parse(readFileSync(resolve(atlasDir, 'areas.json'), 'utf8')) as RawAreas
const atlas = parseAtlas(rawAtlas, rawJourneys, rawAreas)

function mentionNames(book: number, chapter: number, verse: number, text: string) {
  return atlas.mentions(book, chapter, verse, text).map((m) => [text.slice(m.start, m.end), m.place.name])
}

describe('atlas place mentions', () => {
  it('matches flexible hyphen, space, apostrophe and letter boundaries', () => {
    const beth = namePattern('Beth-shemesh')
    expect(beth.test('went up to Beth Shemesh.')).toBe(true)
    expect(beth.test('to Beth-shemesh')).toBe(true)
    expect(beth.test('to Beth\u2010shemesh')).toBe(true)
    expect(beth.test('to Beth\u2011shemesh')).toBe(true)
    expect(beth.test('Bethshemeshite')).toBe(false)

    expect(namePattern('Egypt').test('Egypt’s army')).toBe(true)
    expect(namePattern('Egypt').test("Egypt's army")).toBe(true)
    expect(namePattern('Egypt').test('Egyptians')).toBe(false)

    expect(namePattern("Baal-peor")).toBeDefined()
    expect(namePattern("Kadesh-barnea").test('from Kadesh Barnea')).toBe(true)
    expect(namePattern("Ezion-geber").test('near Ezion-geber.')).toBe(true)
    expect(namePattern("Be'er").test('at Be’er.')).toBe(true)
    expect(namePattern("Be’er").test("at Be'er.")).toBe(true)

    expect(plainName('Antioch (Pisidia)')).toBe('Antioch')
    expect(plainName('Jerusalem')).toBe('Jerusalem')
  })

  it('finds capitalized mentions for a verse and ignores lowercase or unmapped verses', () => {
    const found = mentionNames(40, 4, 13, 'Leaving Nazareth they travelled toward Capernaum near the coast.')
    expect(found.map(([text]) => text)).toEqual(['Nazareth', 'Capernaum'])

    expect(mentionNames(40, 4, 13, 'leaving nazareth for capernaum')).toEqual([])
    expect(mentionNames(1, 1, 1, 'Nazareth and Capernaum')).toEqual([])
  })

  it('prefers longest name without overlaps and ignores lowercase common words', () => {
    const synthetic = parseAtlas({
      periods: [{ id: 'test', title: 'Test', bounds: [34, 31, 36, 34] }],
      places: [
        {
          id: 'galilee',
          name: 'Galilee',
          kind: 'region',
          lon: 35.5,
          lat: 32.8,
          rank: 80,
          refs: [1_001_001],
          refPeriods: [0],
        },
        {
          id: 'sea-of-galilee',
          name: 'Sea of Galilee',
          kind: 'water',
          lon: 35.6,
          lat: 32.8,
          rank: 75,
          refs: [1_001_001],
          refPeriods: [0],
        },
        {
          id: 'sin',
          name: 'Sin',
          aka: ['Wilderness of Sin'],
          kind: 'region',
          lon: 33.4,
          lat: 29.0,
          rank: 40,
          refs: [1_001_001],
          refPeriods: [0],
        },
      ],
      events: [],
    })

    const text = 'They crossed Galilee to the Sea of Galilee, avoiding sin near the Wilderness of Sin.'
    const found = synthetic.mentions(1, 1, 1, text).map((m) => ({
      matched: text.slice(m.start, m.end),
      id: m.place.id,
      start: m.start,
      end: m.end,
    }))
    expect(found.map((f) => [f.matched, f.id])).toEqual([
      ['Galilee', 'galilee'],
      ['Sea of Galilee', 'sea-of-galilee'],
      ['Wilderness of Sin', 'sin'],
    ])
    for (let i = 1; i < found.length; i++) {
      expect(found[i].start).toBeGreaterThanOrEqual(found[i - 1].end)
    }
  })

  it('lists chapter places, chapter journeys, and searches places', () => {
    const places = atlas.placesIn(44, 13)
    expect(places.length).toBeGreaterThan(5)
    expect(places.some((p) => p.name === 'Paphos')).toBe(true)
    expect(places.some((p) => p.name === 'Antioch (Pisidia)')).toBe(true)

    const journeys = atlas.journeysIn(44, 13)
    expect(journeys.map((j) => j.id)).toContain('paul-1')

    const hits = atlas.search('beth shemesh')
    expect(hits.some((p) => p.name === 'Beth-shemesh')).toBe(true)
  })
})

describe('atlas journeys and Apocrypha exclusion', () => {
  it('omits the Between the Testaments era, its journeys, and Apocrypha-only places', () => {
    expect(atlas.periods.some((p) => p.id === 'between')).toBe(false)
    expect(atlas.periods.length).toBe(rawAtlas.periods.length - 1)
    for (const p of atlas.places) {
      for (const r of p.refs) {
        expect(unpackRef(r).book).toBeLessThanOrEqual(66)
      }
      for (const rp of p.refPeriods) {
        expect(rp).toBeLessThan(atlas.periods.length)
      }
    }
    for (const e of atlas.events) {
      expect(e.period).toBeGreaterThanOrEqual(0)
      expect(e.period).toBeLessThan(atlas.periods.length)
      for (const r of e.refs) {
        expect(unpackRef(r).book).toBeLessThanOrEqual(66)
      }
    }
    expect(atlas.search('Modein')).toEqual([])
    expect(atlas.search('Bethulia')).toEqual([])
  })

  it('loads every canonical journey cleanly', () => {
    const expectedCount = rawJourneys.journeys.filter((j) => j.period !== 'between').length
    const journeys = parseJourneys(rawJourneys, atlas)
    expect(journeys.length).toBe(expectedCount)
    expect(journeys.some((j) => j.id === 'judas-maccabeus' || j.id === 'tobias-media')).toBe(false)

    const ids = new Set<string>()
    for (const j of journeys) {
      ids.add(j.id)
      expect(j.named.length, j.id).toBeGreaterThanOrEqual(2)
      expect(j.named.every((s) => s.refs.length > 0), j.id).toBe(true)
      expect(['person', 'group', 'army']).toContain(j.kind)
      expect(j.period).toBeGreaterThanOrEqual(0)
      expect(j.period).toBeLessThan(atlas.periods.length)
      for (const r of j.refs) {
        const { book, chapter, verse } = unpackRef(r)
        expect(book, j.id).toBeGreaterThanOrEqual(1)
        expect(book, j.id).toBeLessThanOrEqual(66)
        expect(chapter, j.id).toBeGreaterThanOrEqual(0)
        expect(verse, j.id).toBeGreaterThan(0)
      }
    }
    expect(ids.size).toBe(journeys.length)
  })
})

describe('finding journeys', async () => {
  const { findJourneys } = await import('./atlas')
  const titles = (js: { title: string }[]) => js.map((j) => j.title)

  it('searches titles, people and stops, and filters by era and kind', () => {
    expect(titles(findJourneys(atlas.journeys, { query: 'paul' }))).toContain('Paul’s voyage to Rome')
    // A stop's name finds the journeys through it.
    expect(findJourneys(atlas.journeys, { query: 'emmaus' }).map((j) => j.id).length).toBeGreaterThan(0)
    const armies = findJourneys(atlas.journeys, { kind: 'army' })
    expect(armies.length).toBeGreaterThan(0)
    expect(armies.every((j) => j.kind === 'army')).toBe(true)
    const church = atlas.periods.findIndex((p) => p.id === 'church')
    expect(findJourneys(atlas.journeys, { period: church }).every((j) => j.period === church)).toBe(true)
    expect(findJourneys(atlas.journeys, { query: 'zzzz' })).toEqual([])
  })

  it('orders by era, A–Z ignoring "The", or most stops', () => {
    const byEra = findJourneys(atlas.journeys, {})
    expect(byEra.map((j) => j.period)).toEqual([...byEra.map((j) => j.period)].sort((a, b) => a - b))
    const az = titles(findJourneys(atlas.journeys, { order: 'az' }))
    expect(az.indexOf('Abraham’s journey from Ur')).toBeLessThan(az.indexOf('The Exodus from Egypt'))
    expect(az.indexOf('The Exodus from Egypt')).toBeLessThan(az.indexOf('Jacob to Haran and back'))
    const stops = findJourneys(atlas.journeys, { order: 'stops' }).map((j) => j.named.length)
    expect(stops).toEqual([...stops].sort((a, b) => b - a))
  })
})

describe('atlas areas', () => {
  const place = (name: string, kind: string) =>
    atlas.places.filter((p) => p.name === name && p.kind === kind).sort((a, b) => b.rank - a.rank)[0]
  const holds = (name: string, lon: number, lat: number, kind = 'region') => inArea(place(name, kind).area!, u(lon), v(lat))

  it('gives the main regions borders round the towns in them', () => {
    expect(holds('Galilee', 35.3, 32.7)).toBe(true) // Nazareth
    expect(holds('Galilee', 35.23, 31.78)).toBe(false) // Jerusalem
    expect(holds('Moab', 35.78, 31.5)).toBe(true) // Dibon
    expect(holds('Philistia', 34.65, 31.75)).toBe(true) // Ashdod
    expect(holds('Asia', 27.34, 37.94)).toBe(true) // Ephesus
    expect(holds('Egypt', 31.25, 29.85)).toBe(true) // Memphis
  })

  it('stops a land at the shore, and a sea at its islands', () => {
    expect(holds('Philistia', 34.3, 31.75)).toBe(false)
    expect(holds('Moab', 35.48, 31.5)).toBe(false) // the Dead Sea
    expect(holds('Great Sea', 33.2, 35.0, 'water')).toBe(false) // Cyprus
    expect(holds('Great Sea', 30, 34, 'water')).toBe(true)
  })

  it('gives rivers lines, towns nothing, and only borders the word approximate', () => {
    expect(place('Jordan', 'water').area?.lines.length).toBeGreaterThan(0)
    expect(place('Jerusalem', 'settlement').area).toBeNull()
    expect(placeSubtitle(place('Moab', 'region'))).toBe('Region · Approximate borders')
    expect(placeSubtitle(place('Cyprus', 'region'))).toBe('Region')
  })

  it('names a region inside its borders', () => {
    for (const p of atlas.places) {
      if (!p.area?.rings.length) continue
      const at = namePoint(p)
      expect(inArea(p.area, u(at.lon), v(at.lat)), p.name).toBe(true)
    }
  })

  it('still opens without the areas file', () => {
    expect(parseAtlas(rawAtlas, rawJourneys).places.every((p) => p.area === null)).toBe(true)
  })

  it('shows some of the border of every area above the sheet', () => {
    const [w, h, top, sheet] = [393, 852, 100, 528]
    for (const p of atlas.places) {
      if (!p.area) continue
      const c = fitArea(p.area, w, h, top, sheet)
      const shown = [...p.area.rings, ...p.area.lines].some((r) =>
        r.some((_, i) => {
          if (i % 2) return false
          const x = (u(r[i] / 10_000) - c.x) * c.scale + w / 2
          const y = (v(r[i + 1] / 10_000) - c.y) * c.scale + h / 2
          return x > 0 && x < w && y > top && y < h - sheet
        }),
      )
      expect(shown, p.name).toBe(true)
    }
  })
})
