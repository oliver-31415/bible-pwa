/**
 * Pure Canvas 2D renderer for the biblical atlas: Web Mercator projection, base vectors (world + fine Levant),
 * hillshade relief, Catmull-Rom journey routes with direction arrows, and collision-free place labels.
 * All coordinates in `renderMap` are in CSS pixels; the backing canvas is scaled by `devicePixelRatio`.
 */

import { atlasAssetUrl, type Area, type AtlasGeo, type GeoLayer, type Journey, type Place } from './atlas'
import type { Land } from './lands'

export const UNITS = 4096
export const WEST = -10
export const EAST = 60
export const NORTH = 48
export const SOUTH = 10
/** Finer coastlines, lakes and rivers of the land of Israel (west, south, east, north). */
export const LEVANT: readonly [number, number, number, number] = [33.0, 29.0, 37.5, 34.5]

function mx(lon: number): number {
  return (lon + 180) / 360
}

function my(lat: number): number {
  return 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)
}

const OX = mx(WEST)
const OY = my(NORTH)

export function u(lon: number): number {
  return (mx(lon) - OX) * UNITS
}

export function v(lat: number): number {
  return (my(lat) - OY) * UNITS
}

/** How many kilometres one map unit is, across the map at height `y` in it: fewer the further north. */
export function kmAcross(y: number): number {
  const lat = Math.atan(Math.sinh(2 * Math.PI * (0.5 - OY - y / UNITS)))
  return (360 / UNITS) * 111.32 * Math.cos(lat)
}

export const MAP_LEFT = u(WEST)
export const MAP_RIGHT = u(EAST)
export const MAP_TOP = v(NORTH)
export const MAP_BOTTOM = v(SOUTH)
export const MAP_WIDTH = MAP_RIGHT - MAP_LEFT
export const MAP_HEIGHT = MAP_BOTTOM - MAP_TOP

export interface Camera {
  readonly x: number
  readonly y: number
  readonly scale: number
}

export interface Rect {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

export interface HitTarget {
  readonly place: Place
  readonly rect: Rect
}

export interface MapColors {
  readonly sea: string
  readonly land: string
  readonly coast: string
  readonly river: string
  readonly marker: string
  readonly label: string
  readonly quiet: string
  readonly halo: string
  readonly shade: number
  /** Six colours for the lands of a map, no two neighbours alike. */
  readonly tones: readonly string[]
  readonly uiFont: string
  readonly readingFont: string
}

function parseRgb(input: string): [number, number, number] | null {
  const s = input.trim()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s)?.[1]
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)]
  }
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(s)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]
  return null
}

export function mixColor(a: string, b: string, t: number): string {
  const ca = parseRgb(a) ?? [128, 128, 128]
  const cb = parseRgb(b) ?? [128, 128, 128]
  const r = Math.round(ca[0] + (cb[0] - ca[0]) * t)
  const g = Math.round(ca[1] + (cb[1] - ca[1]) * t)
  const bl = Math.round(ca[2] + (cb[2] - ca[2]) * t)
  return `rgb(${r}, ${g}, ${bl})`
}

export function withAlpha(color: string, alpha: number): string {
  const c = parseRgb(color)
  if (!c) return color
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`
}

/** Reads the app's current CSS variables to build a cohesive light/dark/paper map palette. */
export function readMapColors(dark: boolean): MapColors {
  const css = getComputedStyle(document.documentElement)
  const get = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback

  const bg = get('--bg', dark ? '#121214' : '#ffffff')
  const bgGrouped = get('--bg-grouped', dark ? '#000000' : '#f2f2f7')
  const bgElevated = get('--bg-elevated', dark ? '#1c1c1e' : '#ffffff')
  const tint = get('--tint', dark ? '#9f85d4' : '#6b4e9b')
  const label = get('--label', dark ? '#ffffff' : '#000000')
  const quiet = get('--label-2', dark ? 'rgba(235, 235, 245, 0.6)' : 'rgba(60, 60, 67, 0.6)')
  const coast = get('--separator-opaque', dark ? '#38383a' : '#c6c6c8')
  const uiFont = get('--font-ui', '-apple-system, BlinkMacSystemFont, system-ui, sans-serif')
  const readingFont = get('--font-reading', "'Literata', Georgia, serif")

  const land = dark ? bgElevated : bg
  const sea = dark ? mixColor(bgElevated, tint, 0.22) : mixColor(bgGrouped, tint, 0.16)
  const river = dark ? mixColor(bgElevated, tint, 0.55) : mixColor(bgGrouped, tint, 0.45)

  return {
    sea,
    land,
    coast,
    river,
    marker: tint,
    label,
    quiet,
    halo: land,
    shade: dark ? 0.72 : 0.48,
    tones: landTones(dark),
    uiFont,
    readingFont,
  }
}

/** The colours of a map's lands: strong enough to name them in, light or dark. */
export function landTones(dark: boolean): readonly string[] {
  return dark
    ? ['#b9a0ee', '#7db8ec', '#86c98d', '#e3b75c', '#ee8fa4', '#63c7c2']
    : ['#7a55b5', '#2a76b5', '#3a8542', '#a8700a', '#bb4560', '#1a837e']
}

export interface LayerPaths {
  readonly land: Path2D
  readonly lakes: Path2D
  readonly rivers: Path2D
}

export class MapPaths {
  readonly world: LayerPaths
  readonly levant: LayerPaths
  readonly hasLevant: boolean

  constructor(geo: AtlasGeo) {
    this.world = buildLayerPaths(geo.world)
    this.levant = buildLayerPaths(geo.levant)
    this.hasLevant = geo.levant.land.length > 0
  }
}

function addRing(path: Path2D, ring: readonly number[], close: boolean, scale = 1000) {
  if (ring.length < 4) return
  path.moveTo(u(ring[0] / scale), v(ring[1] / scale))
  for (let i = 2; i + 1 < ring.length; i += 2) {
    path.lineTo(u(ring[i] / scale), v(ring[i + 1] / scale))
  }
  if (close) path.closePath()
}

function buildLayerPaths(layer: GeoLayer): LayerPaths {
  const land = new Path2D()
  for (const r of layer.land) addRing(land, r, true)
  for (const r of layer.holes) addRing(land, r, true)

  const lakes = new Path2D()
  for (const r of layer.lakes) addRing(lakes, r, true)

  const rivers = new Path2D()
  for (const r of layer.rivers) addRing(rivers, r, false)

  return { land, lakes, rivers }
}

const areaPaths = new WeakMap<Area, Path2D>()

/** An area's outline, or a river's course, in map units; built once. */
function areaPath(a: Area): Path2D {
  let path = areaPaths.get(a)
  if (!path) {
    path = new Path2D()
    for (const r of a.rings) addRing(path, r, true, 10_000)
    for (const l of a.lines) addRing(path, l, false, 10_000)
    areaPaths.set(a, path)
  }
  return path
}

/** Whether a point in map units is inside an area. */
export function inArea(a: Area, x: number, y: number): boolean {
  let inside = false
  for (const r of a.rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const yi = v(r[i + 1] / 10_000)
      const yj = v(r[j + 1] / 10_000)
      if (yi > y === yj > y) continue
      const xi = u(r[i] / 10_000)
      if (x < ((u(r[j] / 10_000) - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
    }
  }
  return inside
}

/** Where a place's name goes when it isn't chosen: its point, unless that's outside its own borders. */
export function namePoint(p: Place): { lon: number; lat: number } {
  return p.area?.off ? { lon: p.area.at[0], lat: p.area.at[1] } : { lon: p.lon!, lat: p.lat! }
}

/** Whether the chosen place is drawn as its area at this zoom: too small to make out, it keeps its mark. */
function showsArea(p: Place, c: Camera): boolean {
  if (!p.area) return false
  const [w, s, e, n] = p.area.bounds
  return Math.max(u(e) - u(w), v(s) - v(n)) * c.scale >= 18
}

interface Vec2 {
  readonly x: number
  readonly y: number
}

/**
 * A journey's route in map units: Catmull-Rom cubic Bézier curve through its stops and unnamed waypoints,
 * the portion travelled up to `step`, and midpoint/tangent sampling for leg direction arrows.
 */
export class JourneyRoute {
  readonly journey: Journey
  readonly step: number
  readonly points: readonly Vec2[]
  readonly at: readonly number[]
  private readonly c1: readonly Vec2[]
  private readonly c2: readonly Vec2[]
  private readonly samples: readonly (readonly Vec2[])[]
  readonly whole: Path2D
  readonly travelled: Path2D | null

  constructor(journey: Journey, step: number) {
    this.journey = journey
    this.step = step
    this.points = journey.stops.map((s) => ({ x: u(s.lon), y: v(s.lat) }))
    this.at = journey.namedAt

    const n = this.points.length - 1
    const c1: Vec2[] = new Array(n)
    const c2: Vec2[] = new Array(n)
    for (let i = 0; i < n; i++) {
      const pPrev = this.points[i - 1] ?? this.points[i]
      const p0 = this.points[i]
      const p1 = this.points[i + 1]
      const pNext = this.points[i + 2] ?? this.points[i + 1]
      const span = Math.hypot(p1.x - p0.x, p1.y - p0.y)
      const h1 = clampHandle((p1.x - pPrev.x) / 6, (p1.y - pPrev.y) / 6, span)
      const h2 = clampHandle((pNext.x - p0.x) / 6, (pNext.y - p0.y) / 6, span)
      c1[i] = { x: p0.x + h1.x, y: p0.y + h1.y }
      c2[i] = { x: p1.x - h2.x, y: p1.y - h2.y }
    }
    this.c1 = c1
    this.c2 = c2

    const samples: Vec2[][] = new Array(n)
    for (let i = 0; i < n; i++) {
      const seg: Vec2[] = new Array(9)
      for (let k = 0; k <= 8; k++) seg[k] = this.point(i, k / 8)
      samples[i] = seg
    }
    this.samples = samples

    this.whole = this.buildPath(n)
    this.travelled = step > 0 ? this.buildPath(this.at[step]) : null
  }

  private buildPath(segments: number): Path2D {
    const path = new Path2D()
    if (this.points.length === 0) return path
    path.moveTo(this.points[0].x, this.points[0].y)
    for (let i = 0; i < segments; i++) {
      path.bezierCurveTo(
        this.c1[i].x,
        this.c1[i].y,
        this.c2[i].x,
        this.c2[i].y,
        this.points[i + 1].x,
        this.points[i + 1].y,
      )
    }
    return path
  }

  point(i: number, t: number): Vec2 {
    const m = 1 - t
    const p0 = this.points[i]
    const p1 = this.points[i + 1]
    const a = this.c1[i]
    const b = this.c2[i]
    return {
      x: p0.x * m * m * m + a.x * 3 * m * m * t + b.x * 3 * m * t * t + p1.x * t * t * t,
      y: p0.y * m * m * m + a.y * 3 * m * m * t + b.y * 3 * m * t * t + p1.y * t * t * t,
    }
  }

  direction(i: number, t: number): Vec2 {
    const m = 1 - t
    const p0 = this.points[i]
    const p1 = this.points[i + 1]
    const a = this.c1[i]
    const b = this.c2[i]
    const dx = (a.x - p0.x) * 3 * m * m + (b.x - a.x) * 6 * m * t + (p1.x - b.x) * 3 * t * t
    const dy = (a.y - p0.y) * 3 * m * m + (b.y - a.y) * 6 * m * t + (p1.y - b.y) * 3 * t * t
    const len = Math.hypot(dx, dy)
    return len === 0 ? { x: 1, y: 0 } : { x: dx / len, y: dy / len }
  }

  /** Segment index, parameter `t`, and leg length in map units halfway between stop indices `a` and `b`. */
  middle(a: number, b: number): [number, number, number] {
    let total = 0
    for (let i = a; i < b; i++) {
      const seg = this.samples[i]
      for (let k = 1; k <= 8; k++) {
        total += Math.hypot(seg[k].x - seg[k - 1].x, seg[k].y - seg[k - 1].y)
      }
    }
    let left = total / 2
    for (let i = a; i < b; i++) {
      const seg = this.samples[i]
      for (let k = 1; k <= 8; k++) {
        const piece = Math.hypot(seg[k].x - seg[k - 1].x, seg[k].y - seg[k - 1].y)
        if (piece >= left && piece > 0) return [i, (k - 1 + left / piece) / 8, total]
        left -= piece
      }
    }
    return [b - 1, 1, total]
  }
}

function clampHandle(dx: number, dy: number, span: number): Vec2 {
  const len = Math.hypot(dx, dy)
  const most = span * 0.4
  if (len <= most || len === 0) return { x: dx, y: dy }
  const k = most / len
  return { x: dx * k, y: dy * k }
}

/** Module-level cache for decoded hillshade images, so reopening Atlas is instant. */
const reliefCache = new Map<string, HTMLImageElement>()

export function loadRelief(assetPath: string, onReady: () => void): HTMLImageElement | null {
  const cached = reliefCache.get(assetPath)
  if (cached) {
    if (cached.complete && cached.naturalWidth > 0) return cached
    cached.addEventListener('load', onReady, { once: true })
    return null
  }
  const img = new Image()
  img.decoding = 'async'
  img.addEventListener('load', onReady, { once: true })
  img.src = atlasAssetUrl(assetPath)
  reliefCache.set(assetPath, img)
  return img.complete && img.naturalWidth > 0 ? img : null
}

/** "Mountain · Today Jebel Musa · Uncertain site", from what the atlas knows of a place. */
export function placeSubtitle(p: Place): string {
  const parts: string[] = []
  if (p.kind === 'water') parts.push('Water')
  else if (p.kind === 'region') parts.push('Region')
  else if (p.kind === 'mountain') parts.push('Mountain')

  if (p.modern.trim() && p.modern !== p.name && p.kind !== 'region' && p.kind !== 'water') {
    parts.push(`Today ${p.modern}`)
  }
  if (!p.located) parts.push('Site unknown')
  else if (p.uncertain) parts.push('Uncertain site')
  else if (p.area?.rough) parts.push('Approximate borders')
  return parts.join(' · ')
}

export function clampScale(scale: number, width: number, height: number): number {
  if (width <= 0 || height <= 0) return scale
  const fill = Math.max(width / MAP_WIDTH, height / MAP_HEIGHT)
  return Math.min(fill * 400, Math.max(fill, scale))
}

/** Keeps the view strictly inside the atlas bounds and guards against any non-finite camera values. */
export function clampCamera(
  x: number,
  y: number,
  scale: number,
  width: number,
  height: number,
  fallback: Camera | null,
): Camera {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(scale) || scale <= 0) {
    return fallback ?? { x: u(30), y: v(32), scale: 1 }
  }
  if (width <= 0 || height <= 0) return { x, y, scale }
  const s = clampScale(scale, width, height)
  const halfW = width / 2 / s
  const halfH = height / 2 / s
  const inside = (c: number, lo: number, hi: number, half: number) =>
    hi - lo <= half * 2 ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, c))
  return {
    x: inside(x, MAP_LEFT, MAP_RIGHT, halfW),
    y: inside(y, MAP_TOP, MAP_BOTTOM, halfH),
    scale: s,
  }
}

export function fitBounds(
  west: number,
  south: number,
  east: number,
  north: number,
  width: number,
  height: number,
  topInset: number,
  bottomInset = 0,
  fallback: Camera | null = null,
  /** The most of the height `bottomInset` may take. */
  mostBelow = 0.45,
): Camera {
  const w = Math.max(u(east) - u(west), 0.02)
  const h = Math.max(v(south) - v(north), 0.02)
  const inset = Math.min(topInset, height * 0.35)
  const below = Math.min(bottomInset, height * mostBelow)
  const availH = Math.max(1, height - inset - below)
  const s = clampScale(Math.min(width / w, availH / h) * 0.86, width, height)
  return clampCamera(
    (u(west) + u(east)) / 2,
    (v(north) + v(south)) / 2 - inset / 2 / s + below / 2 / s,
    s,
    width,
    height,
    fallback,
  )
}

/** The view of a chosen area: all of it, in the part of the map the sheet leaves free. */
export function fitArea(a: Area, width: number, height: number, topInset: number, sheet: number, fallback: Camera | null = null): Camera {
  const [w, s, e, n] = a.bounds
  // A small valley still has some country round it.
  const padX = Math.max((e - w) * 0.06, (0.05 - (e - w)) / 2)
  const padY = Math.max((n - s) * 0.06, (0.05 - (n - s)) / 2)
  const all = fitBounds(w - padX, s - padY, e + padX, n + padY, width, height, topInset, sheet, fallback, 0.62)
  const free = height - Math.min(sheet, height * 0.62)
  if (toScreenY(all, height, v(a.at[1])) < free - 16) return all
  // The map's edge stops it coming clear of the sheet (Arabia, the Nile): in closer, down from its northern border.
  const north = topInset + 28
  const scale = Math.max(all.scale, (height - north) / (MAP_BOTTOM - v(n)))
  return clampCamera(u(a.at[0]), v(n) + (height / 2 - north) / scale, scale, width, height, fallback)
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

export interface RenderInput {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  dpr: number
  camera: Camera
  paths: MapPaths
  geo: AtlasGeo
  colors: MapColors
  relief: HTMLImageElement | null
  reliefLevant: HTMLImageElement | null
  orderedPlaces: readonly Place[]
  projected: ReadonlyMap<string, Vec2>
  selected: Place | null
  /** Every place in `orderedPlaces` matters (a chapter's places): mark each even where its name has no room. */
  focused?: boolean
  /** Height of the translucent header and chips over the top of the map, kept clear of labels. */
  topInset?: number
  /** Height of the place sheet over the bottom of it, which a chosen region's name keeps above. */
  bottomInset?: number
  eventPlaces: ReadonlySet<string>
  alternatives: boolean
  route: JourneyRoute | null
  /** The lands of a chosen map, under the places. */
  lands?: readonly Land[]
  chosenLand?: Land | null
  /** Two places a distance is measured between; `label` goes on the line. */
  span?: { from: Place; to: Place; label: string } | null
  scale?: ScaleBar | null
  measureCache: Map<string, { w: number; h: number }>
  drawn: HitTarget[]
}

export interface ScaleBar {
  readonly px: number
  readonly label: string
  /** Its left end, and the line it stands on. */
  readonly x: number
  readonly y: number
}

export function renderMap(input: RenderInput): void {
  const {
    ctx,
    width,
    height,
    dpr,
    camera: c,
    paths,
    geo,
    colors,
    relief,
    reliefLevant,
    orderedPlaces,
    projected,
    selected,
    focused = false,
    topInset = 0,
    bottomInset = 0,
    eventPlaces,
    alternatives,
    route,
    lands = [],
    chosenLand = null,
    span = null,
    scale = null,
    measureCache,
    drawn,
  } = input

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.globalAlpha = 1
  ctx.setLineDash([])
  ctx.fillStyle = colors.sea
  ctx.fillRect(0, 0, width, height)

  drawBase(ctx, width, height, c, paths, colors, relief, reliefLevant)

  for (const l of lands) if (l !== chosenLand) drawLand(ctx, width, height, c, l, false, colors)
  if (chosenLand) drawLand(ctx, width, height, c, chosenLand, true, colors)

  // The chosen region, sea or river itself, under every name.
  const area = !route && selected && showsArea(selected, c) ? selected.area! : null
  if (area) drawArea(ctx, width, height, c, area, colors)

  drawn.length = 0
  if (route) drawJourney(ctx, width, height, c, route, colors, drawn)
  if (span) drawSpan(ctx, width, height, c, span, colors)

  drawLabels(
    ctx,
    width,
    height,
    c,
    geo,
    orderedPlaces,
    projected,
    selected,
    area,
    eventPlaces,
    alternatives && !route,
    colors,
    measureCache,
    drawn,
    route !== null,
    focused,
    topInset,
    bottomInset,
    lands,
    chosenLand,
    span,
    scale,
  )
  if (scale) drawScale(ctx, scale, colors)
}

/** The colour of a land: its tone, or a quiet grey for a neighbour. */
export function landColor(l: Land, colors: MapColors): string {
  return l.tone < 0 ? mixColor(colors.halo, colors.label, 0.5) : colors.tones[l.tone % colors.tones.length]
}

function drawLand(ctx: CanvasRenderingContext2D, width: number, height: number, c: Camera, l: Land, chosen: boolean, colors: MapColors) {
  const path = areaPath(l.area)
  const color = landColor(l, colors)
  const px = 1 / c.scale
  ctx.save()
  ctx.translate(width / 2 - c.x * c.scale, height / 2 - c.y * c.scale)
  ctx.scale(c.scale, c.scale)
  ctx.lineJoin = 'round'
  ctx.fillStyle = withAlpha(color, chosen ? 0.42 : l.tone < 0 ? 0.12 : l.faint ? 0.13 : 0.24)
  ctx.fill(path, 'evenodd')
  if (chosen) {
    ctx.strokeStyle = withAlpha(colors.halo, 0.7)
    ctx.lineWidth = 4.5 * px
    ctx.stroke(path)
  }
  ctx.strokeStyle = withAlpha(color, chosen ? 1 : l.tone < 0 || l.faint ? 0.45 : 0.75)
  ctx.lineWidth = (chosen ? 2.2 : 1.2) * px
  ctx.stroke(path)
  ctx.restore()
}

/** The line a distance is measured along, with its length on it. */
function drawSpan(ctx: CanvasRenderingContext2D, width: number, height: number, c: Camera, s: NonNullable<RenderInput['span']>, colors: MapColors) {
  const a = { x: toScreenX(c, width, u(s.from.lon!)), y: toScreenY(c, height, v(s.from.lat!)) }
  const b = { x: toScreenX(c, width, u(s.to.lon!)), y: toScreenY(c, height, v(s.to.lat!)) }
  ctx.save()
  ctx.lineCap = 'round'
  const line = (color: string, w: number, dash: number[]) => {
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.setLineDash(dash)
    ctx.strokeStyle = color
    ctx.lineWidth = w
    ctx.stroke()
  }
  line(withAlpha(colors.halo, 0.85), 6, [])
  line(colors.marker, 2.5, [7, 6])
  ctx.setLineDash([])
  for (const p of [a, b]) {
    ctx.beginPath()
    ctx.arc(p.x, p.y, 6.5, 0, Math.PI * 2)
    ctx.fillStyle = colors.halo
    ctx.fill()
    ctx.beginPath()
    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2)
    ctx.fillStyle = colors.marker
    ctx.fill()
  }
  ctx.restore()
}

/** Where the length goes on the line, when the line is long enough on screen to hold it. */
function spanLabelRect(ctx: CanvasRenderingContext2D, width: number, height: number, c: Camera, s: NonNullable<RenderInput['span']>, colors: MapColors): Rect | null {
  const ax = toScreenX(c, width, u(s.from.lon!))
  const ay = toScreenY(c, height, v(s.from.lat!))
  const bx = toScreenX(c, width, u(s.to.lon!))
  const by = toScreenY(c, height, v(s.to.lat!))
  ctx.font = `600 13px ${colors.uiFont}`
  const w = ctx.measureText(s.label).width + 18
  if (Math.hypot(bx - ax, by - ay) < Math.max(70, Math.abs(bx - ax) > Math.abs(by - ay) ? w + 30 : 56)) return null
  const x = (ax + bx) / 2
  const y = (ay + by) / 2
  return { left: x - w / 2, top: y - 13, right: x + w / 2, bottom: y + 13 }
}

function drawScale(ctx: CanvasRenderingContext2D, s: ScaleBar, colors: MapColors) {
  ctx.save()
  const line = (color: string, w: number) => {
    ctx.beginPath()
    ctx.moveTo(s.x, s.y - 5)
    ctx.lineTo(s.x, s.y)
    ctx.lineTo(s.x + s.px, s.y)
    ctx.lineTo(s.x + s.px, s.y - 5)
    ctx.strokeStyle = color
    ctx.lineWidth = w
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.stroke()
  }
  line(withAlpha(colors.halo, 0.85), 4)
  line(colors.quiet, 1.5)
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px'
  ctx.font = `500 11px ${colors.uiFont}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.strokeStyle = colors.halo
  ctx.lineWidth = 3
  ctx.lineJoin = 'round'
  ctx.strokeText(s.label, s.x + 5, s.y - 6)
  ctx.fillStyle = colors.quiet
  ctx.fillText(s.label, s.x + 5, s.y - 6)
  ctx.restore()
}

function toScreenX(c: Camera, width: number, x: number): number {
  return (x - c.x) * c.scale + width / 2
}

function toScreenY(c: Camera, height: number, y: number): number {
  return (y - c.y) * c.scale + height / 2
}

function drawBase(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  c: Camera,
  p: MapPaths,
  colors: MapColors,
  relief: HTMLImageElement | null,
  reliefLevant: HTMLImageElement | null,
) {
  const lLeft = toScreenX(c, width, u(LEVANT[0]))
  const lTop = toScreenY(c, height, v(LEVANT[3]))
  const lRight = toScreenX(c, width, u(LEVANT[2]))
  const lBottom = toScreenY(c, height, v(LEVANT[1]))

  const degAcross = (width / c.scale / MAP_WIDTH) * (EAST - WEST)
  const fine =
    p.hasLevant && degAcross < 7.0 && lRight > 0 && lLeft < width && lBottom > 0 && lTop < height

  const drawLayer = (
    l: LayerPaths,
    img: HTMLImageElement | null,
    west: number,
    south: number,
    east: number,
    north: number,
    edge?: Rect,
  ) => {
    const tx = width / 2 - c.x * c.scale
    const ty = height / 2 - c.y * c.scale

    ctx.save()
    ctx.translate(tx, ty)
    ctx.scale(c.scale, c.scale)
    ctx.fillStyle = colors.land
    ctx.fill(l.land, 'evenodd')
    ctx.restore()

    if (img && img.complete && img.naturalWidth > 0) {
      drawRelief(ctx, width, height, c, img, west, south, east, north, colors.shade)
    }

    ctx.save()
    ctx.translate(tx, ty)
    ctx.scale(c.scale, c.scale)
    ctx.fillStyle = colors.sea
    ctx.fill(l.lakes)
    ctx.strokeStyle = colors.river
    ctx.lineWidth = 0.8 / c.scale
    ctx.stroke(l.lakes)
    ctx.lineWidth = 1.1 / c.scale
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke(l.rivers)
    ctx.restore()

    ctx.save()
    if (edge) {
      ctx.beginPath()
      ctx.rect(edge.left + 2, edge.top + 2, Math.max(0, edge.right - edge.left - 4), Math.max(0, edge.bottom - edge.top - 4))
      ctx.clip()
    }
    ctx.translate(tx, ty)
    ctx.scale(c.scale, c.scale)
    ctx.strokeStyle = colors.coast
    ctx.lineWidth = 0.7 / c.scale
    ctx.stroke(l.land)
    ctx.restore()
  }

  if (fine) {
    if (!(lLeft <= 0 && lTop <= 0 && lRight >= width && lBottom >= height)) {
      drawLayer(p.world, relief, WEST, SOUTH, EAST, NORTH)
    }
    const levantRect: Rect = { left: lLeft, top: lTop, right: lRight, bottom: lBottom }
    ctx.save()
    ctx.beginPath()
    ctx.rect(lLeft, lTop, lRight - lLeft, lBottom - lTop)
    ctx.clip()
    ctx.fillStyle = colors.sea
    ctx.fillRect(lLeft, lTop, lRight - lLeft, lBottom - lTop)
    if (reliefLevant && reliefLevant.complete && reliefLevant.naturalWidth > 0) {
      drawLayer(p.levant, reliefLevant, LEVANT[0], LEVANT[1], LEVANT[2], LEVANT[3], levantRect)
    } else {
      drawLayer(p.levant, relief, WEST, SOUTH, EAST, NORTH, levantRect)
    }
    ctx.restore()
  } else {
    drawLayer(p.world, relief, WEST, SOUTH, EAST, NORTH)
  }
}

/** The chosen area: tinted, with an outline that reads over the coast and relief. A river: its course, thickened. */
function drawArea(ctx: CanvasRenderingContext2D, width: number, height: number, c: Camera, a: Area, colors: MapColors) {
  const path = areaPath(a)
  const px = 1 / c.scale
  ctx.save()
  ctx.translate(width / 2 - c.x * c.scale, height / 2 - c.y * c.scale)
  ctx.scale(c.scale, c.scale)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  if (a.lines.length > 0) {
    ctx.strokeStyle = withAlpha(colors.marker, 0.25)
    ctx.lineWidth = 9 * px
    ctx.stroke(path)
    ctx.strokeStyle = colors.marker
    ctx.lineWidth = 2.5 * px
    ctx.stroke(path)
  } else {
    ctx.fillStyle = withAlpha(colors.marker, 0.2)
    ctx.fill(path, 'evenodd')
    ctx.strokeStyle = withAlpha(colors.halo, 0.7)
    ctx.lineWidth = 4 * px
    ctx.stroke(path)
    ctx.strokeStyle = colors.marker
    ctx.lineWidth = 2 * px
    ctx.stroke(path)
  }
  ctx.restore()
}

function drawRelief(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  c: Camera,
  img: HTMLImageElement,
  west: number,
  south: number,
  east: number,
  north: number,
  alpha: number,
) {
  const tlX = toScreenX(c, width, u(west))
  const tlY = toScreenY(c, height, v(north))
  const brX = toScreenX(c, width, u(east))
  const brY = toScreenY(c, height, v(south))

  const dstL = Math.max(0, tlX)
  const dstT = Math.max(0, tlY)
  const dstR = Math.min(width, brX)
  const dstB = Math.min(height, brY)
  if (dstR <= dstL || dstB <= dstT) return

  const spanX = brX - tlX
  const spanY = brY - tlY
  if (spanX <= 0 || spanY <= 0) return

  const sx = img.naturalWidth / spanX
  const sy = img.naturalHeight / spanY
  const x0 = Math.max(0, Math.min(img.naturalWidth - 1, Math.floor((dstL - tlX) * sx)))
  const y0 = Math.max(0, Math.min(img.naturalHeight - 1, Math.floor((dstT - tlY) * sy)))
  const x1 = Math.max(x0 + 1, Math.min(img.naturalWidth, Math.ceil((dstR - tlX) * sx)))
  const y1 = Math.max(y0 + 1, Math.min(img.naturalHeight, Math.ceil((dstB - tlY) * sy)))

  const left = tlX + x0 / sx
  const top = tlY + y0 / sy
  const dw = (x1 - x0) / sx
  const dh = (y1 - y0) / sy

  ctx.save()
  ctx.beginPath()
  ctx.rect(dstL, dstT, dstR - dstL, dstB - dstT)
  ctx.clip()
  ctx.globalAlpha = alpha
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'medium'
  ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0, left, top, dw, dh)
  ctx.restore()
}

function drawJourney(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  c: Camera,
  r: JourneyRoute,
  colors: MapColors,
  drawn: HitTarget[],
) {
  const px = 1 / c.scale
  const dash = r.journey.uncertain ? [8 * px, 6 * px] : []
  const faint = withAlpha(colors.marker, 0.4)

  ctx.save()
  ctx.translate(width / 2 - c.x * c.scale, height / 2 - c.y * c.scale)
  ctx.scale(c.scale, c.scale)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (r.step < 0) {
    ctx.setLineDash([])
    ctx.strokeStyle = colors.halo
    ctx.lineWidth = 7 * px
    ctx.stroke(r.whole)

    ctx.setLineDash(dash)
    ctx.strokeStyle = colors.marker
    ctx.lineWidth = 3 * px
    ctx.stroke(r.whole)
  } else {
    ctx.setLineDash(dash)
    ctx.strokeStyle = faint
    ctx.lineWidth = 2.5 * px
    ctx.stroke(r.whole)

    if (r.travelled) {
      ctx.setLineDash([])
      ctx.strokeStyle = colors.halo
      ctx.lineWidth = 7 * px
      ctx.stroke(r.travelled)

      ctx.setLineDash(dash)
      ctx.strokeStyle = colors.marker
      ctx.lineWidth = 3 * px
      ctx.stroke(r.travelled)
    }
  }
  ctx.restore()

  // Direction arrow partway along each leg long enough on screen.
  const head = 6
  const upcomingArrow = mixColor(colors.halo, colors.marker, 0.5)
  ctx.save()
  ctx.lineJoin = 'round'
  for (let leg = 0; leg < r.at.length - 1; leg++) {
    const a = r.at[leg]
    const b = r.at[leg + 1]
    if (b <= a) continue
    const [seg, t, length] = r.middle(a, b)
    if (length * c.scale < 56) continue
    const pt = r.point(seg, t)
    const ox = toScreenX(c, width, pt.x)
    const oy = toScreenY(c, height, pt.y)
    const d = r.direction(seg, t)
    const sx = -d.y
    const sy = d.x

    ctx.beginPath()
    ctx.moveTo(ox + d.x * head, oy + d.y * head)
    ctx.lineTo(ox - d.x * head * 0.7 + sx * head * 0.8, oy - d.y * head * 0.7 + sy * head * 0.8)
    ctx.lineTo(ox - d.x * head * 0.7 - sx * head * 0.8, oy - d.y * head * 0.7 - sy * head * 0.8)
    ctx.closePath()

    const done = r.step < 0 || leg < r.step
    ctx.strokeStyle = colors.halo
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.fillStyle = done ? colors.marker : upcomingArrow
    ctx.fill()
  }
  ctx.restore()

  // Every stop is marked and tappable, even if its name had no room.
  const dot = 3.5
  for (let n = 0; n < r.at.length; n++) {
    const pt = r.points[r.at[n]]
    const ox = toScreenX(c, width, pt.x)
    const oy = toScreenY(c, height, pt.y)
    ctx.beginPath()
    ctx.arc(ox, oy, dot + 1.5, 0, Math.PI * 2)
    ctx.fillStyle = colors.halo
    ctx.fill()

    ctx.beginPath()
    ctx.arc(ox, oy, dot, 0, Math.PI * 2)
    ctx.fillStyle = colors.marker
    ctx.fill()

    drawn.push({
      place: r.journey.named[n].place,
      rect: { left: ox - 10, top: oy - 10, right: ox + 10, bottom: oy + 10 },
    })
  }
}

type StyleKey = 'chosen' | 'land' | 'landSmall' | 'town' | 'major' | 'region' | 'sea' | 'number'

function applyTextStyle(ctx: CanvasRenderingContext2D, key: StyleKey, colors: MapColors): { h: number; halo: boolean; color: string } {
  const supportsSpacing = 'letterSpacing' in ctx
  const setSpacing = (val: string) => {
    if (supportsSpacing) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = val
  }
  switch (key) {
    case 'town':
      ctx.font = `400 12px ${colors.uiFont}`
      setSpacing('0px')
      return { h: 15, halo: true, color: colors.label }
    case 'major':
      ctx.font = `600 14px ${colors.uiFont}`
      setSpacing('0px')
      return { h: 18, halo: true, color: colors.label }
    // A chosen land, sea or river, told apart from the towns in it.
    case 'chosen':
      ctx.font = `italic 600 17px ${colors.readingFont}`
      setSpacing('0.5px')
      return { h: 22, halo: true, color: colors.marker }
    case 'land':
      ctx.font = `italic 600 15px ${colors.readingFont}`
      setSpacing('0.4px')
      return { h: 19, halo: true, color: colors.marker }
    case 'landSmall':
      ctx.font = `italic 600 13px ${colors.readingFont}`
      setSpacing('0px')
      return { h: 15, halo: true, color: colors.marker }
    case 'region':
      ctx.font = `italic 400 13px ${colors.readingFont}`
      setSpacing('1px')
      return { h: 17, halo: true, color: colors.quiet }
    case 'sea':
      ctx.font = `italic 400 15px ${colors.readingFont}`
      setSpacing('2px')
      return { h: 19, halo: false, color: colors.river }
    case 'number':
      ctx.font = `500 11px ${colors.uiFont}`
      setSpacing('0px')
      return { h: 14, halo: false, color: colors.quiet }
  }
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  c: Camera,
  geo: AtlasGeo,
  places: readonly Place[],
  projected: ReadonlyMap<string, Vec2>,
  selected: Place | null,
  /** The chosen place's area when it's drawn: its name is centred in it, with no mark. */
  area: Area | null,
  eventPlaces: ReadonlySet<string>,
  alternatives: boolean,
  colors: MapColors,
  measureCache: Map<string, { w: number; h: number }>,
  drawn: HitTarget[],
  placesFirst: boolean,
  focused: boolean,
  topInset: number,
  bottomInset: number,
  lands: readonly Land[],
  chosenLand: Land | null,
  span: RenderInput['span'],
  scale: ScaleBar | null,
) {
  // The header and chips are translucent: a name drawn under them is hard to read, so that band counts as taken.
  const taken: Rect[] = topInset > 0 ? [{ left: -1e5, top: -1e5, right: 1e5, bottom: topInset }] : []
  if (scale) taken.push({ left: scale.x - 4, top: scale.y - 20, right: scale.x + scale.px + 4, bottom: scale.y + 4 })
  /** Just the names drawn, without their marks, so a neighbour's mark may touch a mark but never cover a name. */
  const names: Rect[] = []
  const dot = 3.5
  const gap = 5

  const fits = (r: Rect) => !taken.some((t) => rectsOverlap(t, r))
  const onScreen = (x: number, y: number) => x >= -40 && x <= width + 40 && y >= -40 && y <= height + 40

  const measure = (text: string, key: StyleKey) => {
    const cacheKey = `${key}\0${text}`
    let m = measureCache.get(cacheKey)
    if (!m) {
      const info = applyTextStyle(ctx, key, colors)
      m = { w: ctx.measureText(text).width, h: info.h }
      measureCache.set(cacheKey, m)
    }
    return m
  }

  const drawText = (text: string, key: StyleKey, x: number, yCenter: number, color?: string) => {
    const info = applyTextStyle(ctx, key, colors)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    if (info.halo) {
      ctx.strokeStyle = colors.halo
      ctx.lineWidth = 3
      ctx.lineJoin = 'round'
      ctx.strokeText(text, x, yCenter)
    }
    ctx.fillStyle = color ?? info.color
    ctx.fillText(text, x, yCenter)
  }

  type Placed = { rect: Rect; x: number; y: number; name?: Rect }
  const union = (a: Rect, b: Rect): Rect => ({
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  })

  // A town's name goes right of its mark, else left, above or below, whichever is free first. Only the right-hand
  // spot needs the mark itself clear too, so two places a few miles apart can both be named, one on each side.
  // A name is never cut by the screen's side: near the right edge it goes on the left instead.
  const inside = (r: Rect) => r.left >= 2 && r.right <= width - 2
  const placePoint = (ox: number, oy: number, m: { w: number; h: number }): Placed | null => {
    const mark: Rect = { left: ox - dot, top: oy - dot, right: ox + dot, bottom: oy + dot }
    const right: Rect = { left: ox - dot, top: oy - m.h / 2, right: ox + dot + gap + m.w, bottom: oy + m.h / 2 }
    if (fits(right) && inside(right)) return { rect: right, x: ox + dot + gap, y: oy, name: { ...right, left: ox + dot + gap } }
    const lift = dot + 1 + m.h / 2
    const others: { text: Rect; x: number; y: number }[] = [
      { text: { left: ox - dot - gap - m.w, top: oy - m.h / 2, right: ox - dot - 1, bottom: oy + m.h / 2 }, x: ox - dot - gap - m.w, y: oy },
      { text: { left: ox - m.w / 2, top: oy - lift - m.h / 2, right: ox + m.w / 2, bottom: oy - dot - 1 }, x: ox - m.w / 2, y: oy - lift },
      { text: { left: ox - m.w / 2, top: oy + dot + 1, right: ox + m.w / 2, bottom: oy + lift + m.h / 2 }, x: ox - m.w / 2, y: oy + lift },
    ]
    const clearOfNames = !names.some((t) => rectsOverlap(t, mark))
    const o = clearOfNames ? others.find((o) => fits(o.text) && inside(o.text)) : undefined
    return o ? { rect: union(mark, o.text), x: o.x, y: o.y, name: o.text } : null
  }

  // A region's name is centred on it, else just above or below.
  const placeArea = (ox: number, oy: number, m: { w: number; h: number }): Placed | null => {
    for (const dy of [0, -m.h, m.h]) {
      const rect: Rect = { left: ox - m.w / 2, top: oy + dy - m.h / 2, right: ox + m.w / 2, bottom: oy + dy + m.h / 2 }
      if (fits(rect)) return { rect, x: rect.left, y: oy + dy }
    }
    return null
  }

  ctx.save()

  // A chosen area's name sits in the middle of it, under one too small to hold it, or beside a river.
  const areaName = (): { x: number; y: number; rect: Rect } | null => {
    if (!selected || !area) return null
    const m = measure(selected.name, 'chosen')
    let ox = toScreenX(c, width, u(area.at[0]))
    let oy = toScreenY(c, height, v(area.at[1]))
    const [w, s, e, n] = area.bounds
    if (area.lines.length > 0) ox += 12 + m.w / 2
    else if ((v(s) - v(n)) * c.scale < m.h * 2 || (u(e) - u(w)) * c.scale < m.w * 0.6) {
      oy = toScreenY(c, height, v(s)) + m.h * 0.8
    }
    // Where its middle is out of sight but part of it isn't (an empire, or a map moved along), it goes there.
    const x = Math.max(8 + m.w / 2, Math.min(width - 8 - m.w / 2, ox))
    const y = Math.max(topInset + m.h, Math.min(height - bottomInset - m.h, oy))
    if ((x !== ox || y !== oy) && inArea(area, (x - width / 2) / c.scale + c.x, (y - height / 2) / c.scale + c.y)) {
      ox = x
      oy = y
    }
    return { x: ox - m.w / 2, y: oy, rect: { left: ox - m.w / 2 - 4, top: oy - m.h / 2, right: ox + m.w / 2 + 4, bottom: oy + m.h / 2 } }
  }

  const chosenName = areaName()
  if (chosenName) taken.push(chosenName.rect)
  else if (selected && selected.located) {
    const ox = toScreenX(c, width, u(selected.lon!))
    const oy = toScreenY(c, height, v(selected.lat!))
    const m = measure(selected.name, 'major')
    const flip = ox + dot * 1.6 + gap + m.w > width - 2
    taken.push({
      left: flip ? ox - dot * 1.6 - gap - m.w : ox - 16,
      top: oy - m.h / 2,
      right: flip ? ox + 16 : ox + dot * 1.6 + gap + m.w,
      bottom: oy + m.h / 2,
    })
  }

  if (span) {
    const r = spanLabelRect(ctx, width, height, c, span, colors)
    if (r) {
      ctx.beginPath()
      ctx.roundRect(r.left, r.top, r.right - r.left, r.bottom - r.top, 13)
      ctx.fillStyle = colors.halo
      ctx.fill()
      ctx.strokeStyle = colors.marker
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.font = `600 13px ${colors.uiFont}`
      if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = colors.marker
      ctx.fillText(span.label, r.left + 9, (r.top + r.bottom) / 2 + 0.5)
      taken.push(r)
      names.push(r)
    }
  }

  // Each land's name in the middle of it, the chosen one's first; a land too small for its name goes without.
  const named = [...lands].sort((a, b) => Number(b === chosenLand) - Number(a === chosenLand) || Number(b.tone >= 0) - Number(a.tone >= 0))
  for (const l of named) {
    const [w, s, e, n] = l.area.bounds
    const across = (u(e) - u(w)) * c.scale
    const roomy = across > measure(l.name, 'land').w * 1.35
    const key: StyleKey = l === chosenLand ? 'chosen' : roomy ? 'land' : 'landSmall'
    const m = measure(l.name, key)
    if (l !== chosenLand && (across < m.w * 0.7 || (v(s) - v(n)) * c.scale < m.h)) continue
    let ox = toScreenX(c, width, u(l.area.at[0]))
    let oy = toScreenY(c, height, v(l.area.at[1]))
    // Zoomed in past its middle, the name goes to the nearest spot in sight that's still in the land.
    const x = Math.max(8 + m.w / 2, Math.min(width - 8 - m.w / 2, ox))
    const y = Math.max(topInset + m.h, Math.min(height - bottomInset - m.h, oy))
    if ((x !== ox || y !== oy) && inArea(l.area, (x - width / 2) / c.scale + c.x, (y - height / 2) / c.scale + c.y)) {
      ox = x
      oy = y
    }
    if (!onScreen(ox, oy)) continue
    const spot = [0, -m.h / 2, m.h / 2, -m.h, m.h].map((dy): Rect => ({ left: ox - m.w / 2, top: oy + dy - m.h / 2, right: ox + m.w / 2, bottom: oy + dy + m.h / 2 })).find(fits)
    if (!spot) continue
    taken.push(spot)
    names.push(spot)
    drawText(l.name, key, spot.left, (spot.top + spot.bottom) / 2, landColor(l, colors))
  }

  // Other proposed sites (numbered rings).
  const ring = 9
  if (selected && alternatives) {
    selected.alternatives.forEach((a, i) => {
      const ax = toScreenX(c, width, u(a.lon))
      const ay = toScreenY(c, height, v(a.lat))
      const nm = measure(a.name, 'town')
      const full: Rect = { left: ax - ring, top: ay - ring, right: ax + ring + gap + nm.w, bottom: ay + ring }
      const named = fits(full)

      ctx.beginPath()
      ctx.arc(ax, ay, ring, 0, Math.PI * 2)
      ctx.fillStyle = colors.halo
      ctx.fill()
      ctx.strokeStyle = colors.quiet
      ctx.lineWidth = 1.5
      ctx.stroke()

      const numStr = `${i + 1}`
      const numM = measure(numStr, 'number')
      drawText(numStr, 'number', ax - numM.w / 2, ay + 0.5)
      if (named) drawText(a.name, 'town', ax + ring + gap, ay)

      const r: Rect = named ? full : { left: ax - ring, top: ay - ring, right: ax + ring, bottom: ay + ring }
      taken.push(r)
      names.push(r)
      drawn.push({ place: selected, rect: r })
    })
  }

  const drawAreas = () => {
    for (const l of geo.labels) {
      // The lands shown have names of their own.
      if (lands.length > 0 && l.kind !== 'sea') continue
      const ox = toScreenX(c, width, u(l.lon))
      const oy = toScreenY(c, height, v(l.lat))
      if (!onScreen(ox, oy)) continue
      const key: StyleKey = l.kind === 'sea' ? 'sea' : 'region'
      const m = measure(l.name, key)
      const r: Rect = { left: ox - m.w / 2, top: oy - m.h / 2, right: ox + m.w / 2, bottom: oy + m.h / 2 }
      if (!fits(r)) continue
      taken.push(r)
      names.push(r)
      drawText(l.name, key, r.left, oy)
    }
  }

  if (!placesFirst) drawAreas()

  for (const p of places) {
    if (p === selected) continue
    const pt = projected.get(p.id)
    if (!pt) continue
    const ox = toScreenX(c, width, pt.x)
    const oy = toScreenY(c, height, pt.y)
    if (!onScreen(ox, oy)) continue
    const area = p.kind === 'region' || p.kind === 'water'
    const key: StyleKey = area ? 'region' : p.rank >= 70 ? 'major' : 'town'
    const m = measure(p.name, key)
    const r = area ? placeArea(ox, oy, m) : placePoint(ox, oy, m)
    if (!r) {
      // A chapter's own place keeps its mark even when a neighbour took the room for its name.
      if (focused && !area && oy > topInset) {
        const mark: Rect = { left: ox - dot - 2, top: oy - dot - 2, right: ox + dot + 2, bottom: oy + dot + 2 }
        taken.push(mark)
        drawMarker(ctx, p, ox, oy, eventPlaces.has(p.id) ? dot * 1.3 : dot, colors)
        drawn.push({ place: p, rect: { left: ox - 10, top: oy - 10, right: ox + 10, bottom: oy + 10 } })
      }
      continue
    }
    taken.push(r.rect)
    names.push(r.name ?? r.rect)
    if (!area) drawMarker(ctx, p, ox, oy, eventPlaces.has(p.id) ? dot * 1.3 : dot, colors)
    drawText(p.name, key, r.x, r.y)
    drawn.push({ place: p, rect: r.rect })
  }

  if (placesFirst) drawAreas()

  if (selected && chosenName) {
    drawText(selected.name, 'chosen', chosenName.x, chosenName.y)
    drawn.push({ place: selected, rect: chosenName.rect })
  } else if (selected && selected.located) {
    const ox = toScreenX(c, width, u(selected.lon!))
    const oy = toScreenY(c, height, v(selected.lat!))
    ctx.beginPath()
    ctx.arc(ox, oy, 16, 0, Math.PI * 2)
    ctx.fillStyle = withAlpha(colors.marker, 0.18)
    ctx.fill()

    drawMarker(ctx, selected, ox, oy, dot * 1.6, colors)
    const m = measure(selected.name, 'major')
    // Its name on the left when the right would run off the screen.
    const flip = ox + dot * 1.6 + gap + m.w > width - 2
    const tx = flip ? ox - dot * 1.6 - gap - m.w : ox + dot * 1.6 + gap
    drawText(selected.name, 'major', tx, oy)
    drawn.push({
      place: selected,
      rect: { left: Math.min(tx, ox - 16), top: oy - m.h / 2, right: Math.max(tx + m.w, ox + 16), bottom: oy + m.h / 2 },
    })
  }

  ctx.restore()
}

function drawMarker(ctx: CanvasRenderingContext2D, p: Place, ox: number, oy: number, r: number, colors: MapColors) {
  if (p.kind === 'mountain') {
    ctx.beginPath()
    ctx.moveTo(ox, oy - r * 1.4)
    ctx.lineTo(ox + r * 1.3, oy + r)
    ctx.lineTo(ox - r * 1.3, oy + r)
    ctx.closePath()
    ctx.fillStyle = colors.marker
    ctx.fill()
  } else if (p.uncertain) {
    ctx.beginPath()
    ctx.arc(ox, oy, r, 0, Math.PI * 2)
    ctx.fillStyle = colors.halo
    ctx.fill()
    ctx.strokeStyle = colors.marker
    ctx.lineWidth = 1.5
    ctx.stroke()
  } else {
    ctx.beginPath()
    ctx.arc(ox, oy, r + 1.5, 0, Math.PI * 2)
    ctx.fillStyle = colors.halo
    ctx.fill()
    ctx.beginPath()
    ctx.arc(ox, oy, r, 0, Math.PI * 2)
    ctx.fillStyle = colors.marker
    ctx.fill()
  }
}
