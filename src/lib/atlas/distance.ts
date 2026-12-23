/**
 * How far apart places are, and how long that took on foot. Port of Android's Distance.kt.
 * Straight lines between stops, so the road was longer; a day's walk is taken as 30 km.
 */
import type { AtlasGeo, Journey } from './atlas'

export const KM_A_DAY = 30
const KM_A_MILE = 1.609344

export type Units = 'km' | 'miles'

/** Miles where the roads are signed in them. */
export function unitsFor(locale: string): Units {
  return /[-_](US|GB|LR|MM)\b/i.test(locale) ? 'miles' : 'km'
}

/** Kilometres between two points in degrees, over the ground. */
export function kmBetween(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const rad = Math.PI / 180
  const h =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

function insideRing(r: readonly number[], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside
  }
  return inside
}

/** Whether a point in degrees is on land. Lakes count as land: they were walked round. */
export function onLand(geo: AtlasGeo, lon: number, lat: number): boolean {
  const x = lon * 1000
  const y = lat * 1000
  return geo.world.land.some((r) => insideRing(r, x, y)) && !geo.world.holes.some((r) => insideRing(r, x, y))
}

/** Offsets of about 12 km each way round a point, in degrees. */
const NEARBY = [[0, 0], [0.13, 0], [-0.13, 0], [0, 0.11], [0, -0.11], [0.09, 0.08], [-0.09, 0.08], [0.09, -0.08], [-0.09, -0.08]]

/** Which mainland or island a point is on, or just off; -1 at sea. */
function landmass(geo: AtlasGeo, lon: number, lat: number): number {
  for (const [dx, dy] of NEARBY) {
    const at = geo.world.land.findIndex((r) => insideRing(r, (lon + dx) * 1000, (lat + dy) * 1000))
    if (at >= 0) return at
  }
  return -1
}

export interface Distance {
  readonly km: number
  /** How much of it is over the sea; a line that only clips a bay counts as land. */
  readonly sea: number
}

type Point = { readonly lon: number; readonly lat: number }

/** Along straight lines through `points`. */
export function distanceAlong(geo: AtlasGeo, points: readonly Point[]): Distance {
  let km = 0
  let wet = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const piece = kmBetween(a.lon, a.lat, b.lon, b.lat)
    km += piece
    const n = Math.max(4, Math.min(24, Math.round(piece / 10)))
    // Between places on one shore, a line just off the coast is the coast road; from an island, it was sailed.
    const mass = landmass(geo, a.lon, a.lat)
    const shore = mass >= 0 && mass === landmass(geo, b.lon, b.lat)
    let sea = 0
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n
      const [x, y] = [a.lon + (b.lon - a.lon) * t, a.lat + (b.lat - a.lat) * t]
      if (!onLand(geo, x, y) && !(shore && landmass(geo, x, y) === mass)) sea++
    }
    wet += (piece * sea) / n
  }
  return { km, sea: wet > km * 0.25 ? wet : 0 }
}

const legsOf = new WeakMap<Journey, Distance[]>()

/** Each leg of a journey, between one named stop and the next. */
export function legs(geo: AtlasGeo, j: Journey): Distance[] {
  let out = legsOf.get(j)
  if (!out) {
    out = j.namedAt.slice(1).map((to, i) => distanceAlong(geo, j.stops.slice(j.namedAt[i], to + 1)))
    legsOf.set(j, out)
  }
  return out
}

/** "9 km", "85 km", "1,350 km": no more exact than it's known. */
export function distanceLabel(km: number, units: Units): string {
  const d = units === 'miles' ? km / KM_A_MILE : km
  const step = d < 20 ? 1 : d < 200 ? 5 : d < 1000 ? 10 : 50
  const n = Math.max(1, Math.round(d / step) * step)
  const digits = String(n).replace(/\B(?=(\d{3})+$)/g, ',')
  return units === 'miles' ? `${digits} ${n === 1 ? 'mile' : 'miles'}` : `${digits} km`
}

/** "a few hours on foot", "about 4 days on foot". */
export function walkLabel(km: number): string {
  const days = km / KM_A_DAY
  if (days < 0.6) return 'a few hours on foot'
  const n = Math.round(days)
  return n <= 1 ? 'about a day on foot' : `about ${n} days on foot`
}

/** One leg, from the stop before: "About 85 km from Shechem, about 3 days on foot". */
export function legLabel(d: Distance, from: string, units: Units): string {
  if (d.km < 1) return ''
  const by = d.sea === 0 ? walkLabel(d.km) : d.sea > d.km * 0.7 ? 'by sea' : 'partly by sea'
  return `About ${distanceLabel(d.km, units)} from ${from}, ${by}`
}

/** A whole journey: "About 1,350 km", "About 2,100 km, much of it by sea". */
export function journeyLabel(all: readonly Distance[], units: Units): string {
  const km = all.reduce((s, d) => s + d.km, 0)
  const sea = all.reduce((s, d) => s + d.sea, 0)
  return `About ${distanceLabel(km, units)}${sea > km * 0.5 ? ', mostly by sea' : sea > 0 ? ', partly by sea' : ''}`
}

/** Two places, in a straight line; the road between them was longer. */
export function apartLabel(d: Distance, units: Units): { line: string; note: string } {
  const line = `${distanceLabel(d.km, units)} in a straight line`
  if (d.sea > 0) return { line, note: 'The line crosses the sea, so it was sailed or a longer way round by land.' }
  const days = Math.max(1, Math.round(d.km / KM_A_DAY))
  const walk = d.km < KM_A_DAY * 0.6 ? 'A few hours on foot.' : `At least ${days === 1 ? 'a day' : `${days} days`} on foot, at ${units === 'miles' ? '20 miles' : '30 km'} a day. Roads were longer.`
  return { line, note: walk }
}

/** A round length for the scale bar that fits in `most` pixels, given how many pixels a kilometre is. */
export function scaleBar(pxPerKm: number, most: number, units: Units): { px: number; label: string } {
  const unit = units === 'miles' ? pxPerKm * KM_A_MILE : pxPerKm
  let best = 1
  for (let e = 0; e < 5; e++) for (const m of [1, 2, 5]) if (m * 10 ** e * unit <= most) best = m * 10 ** e
  return { px: best * unit, label: `${String(best).replace(/\B(?=(\d{3})+$)/g, ',')} ${units === 'miles' ? (best === 1 ? 'mile' : 'miles') : 'km'}` }
}
