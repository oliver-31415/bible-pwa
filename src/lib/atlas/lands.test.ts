import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseAtlas, parseGeo } from './atlas'
import { apartLabel, distanceAlong, distanceLabel, journeyLabel, kmBetween, legLabel, legs, onLand, scaleBar, unitsFor, walkLabel } from './distance'
import { landsIn, parseLands, searchLands } from './lands'
import { inArea, kmAcross, u, v } from './mapRender'

const read = (name: string) => JSON.parse(readFileSync(`public/atlas/${name}.json`, 'utf8'))
const maps = parseLands(read('lands'))
const geo = parseGeo(read('geo'))
const atlas = parseAtlas(read('atlas'), read('journeys'), read('areas'))
const town = (name: string) => atlas.places.filter((p) => p.name === name && p.located).sort((a, b) => b.rank - a.rank)[0]
const landOf = (map: string, stage: number, name: string) => {
  const p = town(name)
  return maps.find((m) => m.id === map)!.stages[stage].lands.filter((l) => inArea(l.area, u(p.lon!), v(p.lat!))).map((l) => l.name)
}

describe('lands', () => {
  it('has the tribes, the kingdoms and five empires', () => {
    expect(maps.map((m) => m.id)).toEqual(['tribes', 'kingdoms', 'assyria', 'babylon', 'persia', 'greece', 'rome'])
    expect(new Set(maps[0].stages[0].lands.map((l) => l.name)).size).toBe(12)
    for (const m of maps) for (const s of m.stages) for (const l of s.lands) expect(l.area.rings.length, `${m.id} ${s.name} ${l.name}`).toBeGreaterThan(0)
  })

  it('puts towns in the right land', () => {
    expect(landOf('tribes', 0, 'Bethlehem')).toEqual(['Judah'])
    expect(landOf('tribes', 0, 'Jericho')).toEqual(['Benjamin'])
    expect(landOf('tribes', 0, 'Beersheba')).toEqual(['Simeon'])
    expect(landOf('kingdoms', 2, 'Samaria')).toEqual(['Israel'])
    expect(landOf('kingdoms', 2, 'Hebron')).toEqual(['Judah'])
    expect(landOf('persia', 2, 'Memphis')).toEqual(['Persia'])
    expect(landOf('rome', 2, 'Ephesus')).toEqual(['Rome'])
  })

  it('finds maps for a chapter, and lands by name', () => {
    expect(landsIn(maps, 6, 18).map((x) => x.map.id)).toContain('tribes')
    expect(landsIn(maps, 19, 23)).toEqual([])
    expect(searchLands(maps, 'jud').map((h) => h.map.id)).toEqual(expect.arrayContaining(['tribes', 'kingdoms']))
    expect(searchLands(maps, 'Persia').some((h) => h.map.id === 'persia' && h.land >= 0)).toBe(true)
    expect(searchLands(maps, 'tribes').map((h) => [h.map.id, h.land])).toEqual([['tribes', -1]])
    expect(searchLands(maps, 'j')).toEqual([])
  })
})

describe('distance', () => {
  const between = (a: string, b: string) => distanceAlong(geo, [a, b].map((n) => ({ lon: town(n).lon!, lat: town(n).lat! })))

  it('measures over the ground', () => {
    expect(kmBetween(0, 0, 1, 0)).toBeCloseTo(111.19, 1)
    const d = between('Jerusalem', 'Damascus')
    expect(d.km).toBeGreaterThan(205)
    expect(d.km).toBeLessThan(230)
    expect(d.sea).toBe(0)
    expect(apartLabel(d, 'km').note).toContain('At least 7 days on foot')
  })

  it('knows the sea', () => {
    expect(onLand(geo, 35.2, 31.8)).toBe(true)
    expect(onLand(geo, 30, 34)).toBe(false)
    expect(between('Tyre', 'Paphos').sea).toBeGreaterThan(100)
    // The coast road isn't a voyage.
    expect(between('Joppa', 'Caesarea').sea).toBe(0)
    expect(between('Tyre', 'Sidon').sea).toBe(0)
    expect(legLabel(between('Tyre', 'Paphos'), 'Tyre', 'km')).toMatch(/by sea$/)
  })

  it('has a leg between every two stops of every journey', () => {
    for (const j of atlas.journeys) {
      const all = legs(geo, j)
      expect(all).toHaveLength(j.named.length - 1)
      expect(journeyLabel(all, 'km')).toMatch(/^About [\d,]+ km/)
    }
  })

  it('words distances no more exactly than they are known', () => {
    expect(distanceLabel(1337, 'km')).toBe('1,350 km')
    expect(distanceLabel(84, 'km')).toBe('85 km')
    expect(distanceLabel(1.7, 'miles')).toBe('1 mile')
    expect(walkLabel(9)).toBe('a few hours on foot')
    expect(walkLabel(31)).toBe('about a day on foot')
    expect(walkLabel(118)).toBe('about 4 days on foot')
    expect(unitsFor('en-US')).toBe('miles')
    expect(unitsFor('en-AU')).toBe('km')
  })

  it('has a round scale bar', () => {
    expect(scaleBar(2, 100, 'km')).toEqual({ px: 100, label: '50 km' })
    expect(scaleBar(0.05, 100, 'km').label).toBe('2,000 km')
    expect(kmAcross(v(0.01))).toBeCloseTo(9.784, 2)
    expect(kmAcross(v(60))).toBeCloseTo(4.892, 2)
  })
})
