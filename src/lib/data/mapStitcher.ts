/**
 * The study Bible prints each map as a small overview plus four detail pictures, one per quarter, at about twice
 * the resolution. Joined up they give a map sharp enough to read. This finds where each quarter sits on the
 * overview; drawing them is left to the caller.
 */

/** A greyscale picture, row by row. */
export interface Gray {
  width: number
  height: number
  px: Float32Array
}

/** Tile pixel (u, v) lands on overview pixel (x + scaleX·u, y + scaleY·v). `error` is the mean squared difference. */
export interface Placement {
  scaleX: number
  scaleY: number
  x: number
  y: number
  error: number
}

/** Above this the quarter isn't the overview's own, so the overview is kept there. Good fits score under 70. */
export const MAX_ERROR = 150

const NONE: Placement = { scaleX: 0, scaleY: 0, x: 0, y: 0, error: Number.MAX_VALUE }

interface Fit {
  scale: number
  mx: number
  my: number
  error: number
}

/**
 * Places `tile`, which is quarter `corner` (0 top left, 1 top right, 2 bottom left, 3 bottom right). Each quarter
 * keeps its own corner of the map, a few pixels in, so only its scale is really unknown. Both pictures are blurred
 * first: the overview is soft, and comparing sharp relief against soft relief hides the true fit.
 */
export function place(overview: Gray, tile: Gray, corner: 0 | 1 | 2 | 3): Placement {
  // Rough at half size over every plausible scale and margin, then close in at full size.
  const half = blur(resize(overview, Math.floor(overview.width / 2), Math.floor(overview.height / 2)))
  const roughScales: number[] = []
  for (let i = 0; i <= 40; i++) roughScales.push(0.34 + i * 0.008)
  const rough = search(half, tile, corner, 0.5, roughScales, 0, 5, 0, 5)
  if (!rough) return NONE

  const o = blur(overview)
  const fineScales: number[] = []
  for (let i = -4; i <= 4; i++) fineScales.push(rough.scale + i * 0.002)
  const mxLo = Math.max(0, rough.mx * 2 - 2)
  const mxHi = rough.mx * 2 + 2
  const myLo = Math.max(0, rough.my * 2 - 2)
  const myHi = rough.my * 2 + 2
  const fine = search(o, tile, corner, 1, fineScales, mxLo, mxHi, myLo, myHi)
  if (!fine) return NONE

  const w = Math.round(tile.width * fine.scale)
  const h = Math.round(tile.height * fine.scale)
  const x = corner % 2 === 0 ? fine.mx : o.width - w - fine.mx
  const y = corner < 2 ? fine.my : o.height - h - fine.my
  return refine(o, tile, { scaleX: fine.scale, scaleY: fine.scale, x, y, error: fine.error })
}

/** Tries `tile` at each scale (times `size`, the size of `o` against the overview) and margin from its corner. */
function search(
  o: Gray,
  tile: Gray,
  corner: number,
  size: number,
  scales: readonly number[],
  mxLo: number,
  mxHi: number,
  myLo: number,
  myHi: number,
): Fit | null {
  let best: Fit | null = null
  for (const s of scales) {
    const w = Math.round(tile.width * s * size)
    const h = Math.round(tile.height * s * size)
    if (w > o.width || h > o.height) continue
    const t = blur(resize(tile, w, h))
    for (let my = myLo; my <= myHi; my++) {
      for (let mx = mxLo; mx <= mxHi; mx++) {
        const x = corner % 2 === 0 ? mx : o.width - w - mx
        const y = corner < 2 ? my : o.height - h - my
        if (x < 0 || y < 0 || x + w > o.width || y + h > o.height) continue
        const limit = best ? best.error : Number.MAX_VALUE
        const e = difference(o, t, x, y, limit)
        if (e < limit) best = { scale: s, mx, my, error: e }
      }
    }
  }
  return best
}

/** Lets width and height scale separately and moves in sub-pixel steps, halving the steps until nothing improves. */
function refine(o: Gray, tile: Gray, start: Placement): Placement {
  const base = start.scaleX
  const t = blur(resize(tile, Math.round(tile.width * base), Math.round(tile.height * base)))
  const p = new Float32Array([start.scaleX, start.scaleY, start.x, start.y])
  const q = new Float32Array(4)
  let cost = warpedDifference(o, t, base, p)
  const steps = new Float32Array([0.004, 0.004, 1, 1])
  while (steps[2] >= 0.05) {
    let improved = false
    for (let i = 0; i < 4; i++) {
      for (const sign of [-1, 1] as const) {
        q.set(p)
        q[i] += sign * steps[i]
        const c = warpedDifference(o, t, base, q)
        if (c < cost) {
          p.set(q)
          cost = c
          improved = true
        }
      }
    }
    if (!improved) {
      for (let i = 0; i < 4; i++) steps[i] /= 2
    }
  }
  return { scaleX: p[0], scaleY: p[1], x: p[2], y: p[3], error: cost }
}

/** Mean squared difference of `t` laid at (x, y), on every other pixel; gives up once past `limit`. */
function difference(o: Gray, t: Gray, x: number, y: number, limit: number): number {
  let sum = 0
  let n = 0
  const stop = limit * (Math.floor(t.width / 2) + 1) * (Math.floor(t.height / 2) + 1)
  const opx = o.px
  const tpx = t.px
  const ow = o.width
  const tw = t.width
  const th = t.height
  for (let v = 0; v < th; v += 2) {
    const row = (y + v) * ow + x
    const trow = v * tw
    for (let u = 0; u < tw; u += 2) {
      const d = opx[row + u] - tpx[trow + u]
      sum += d * d
      n++
    }
    if (sum > stop) return Number.MAX_VALUE
  }
  return sum / n
}

/** Mean squared difference over every other overview pixel `t` covers, sampling `t` (made at scale `base`) bilinearly. */
function warpedDifference(o: Gray, t: Gray, base: number, p: Float32Array): number {
  const sx = p[0]
  const sy = p[1]
  const tx = p[2]
  const ty = p[3]
  const x0 = Math.max(0, Math.floor(tx) + 2)
  const y0 = Math.max(0, Math.floor(ty) + 2)
  const x1 = Math.min(o.width, Math.trunc(tx + (sx * t.width) / base) - 2)
  const y1 = Math.min(o.height, Math.trunc(ty + (sy * t.height) / base) - 2)
  if (x1 - x0 < 20 || y1 - y0 < 20) return Number.MAX_VALUE

  let sum = 0
  let n = 0
  const opx = o.px
  const tpx = t.px
  const ow = o.width
  const tw = t.width
  const maxU = tw - 1.001
  const maxV = t.height - 1.001
  const invSx = base / sx
  const invSy = base / sy

  for (let y = y0; y < y1; y += 2) {
    let v = (y - ty) * invSy
    if (v < 0) v = 0
    else if (v > maxV) v = maxV
    const vi = v | 0
    const fv = v - vi
    const orow = y * ow
    const trow = vi * tw
    for (let x = x0; x < x1; x += 2) {
      let u = (x - tx) * invSx
      if (u < 0) u = 0
      else if (u > maxU) u = maxU
      const ui = u | 0
      const fu = u - ui
      const i = trow + ui
      const top = tpx[i] + (tpx[i + 1] - tpx[i]) * fu
      const bottom = tpx[i + tw] + (tpx[i + tw + 1] - tpx[i + tw]) * fu
      const d = opx[orow + x] - (top + (bottom - top) * fv)
      sum += d * d
      n++
    }
  }
  return sum / n
}

/** Area-averaging resize, for shrinking. */
export function resize(g: Gray, w: number, h: number): Gray {
  const out = new Float32Array(w * h)
  const fx = g.width / w
  const fy = g.height / h
  const gpx = g.px
  const gw = g.width
  const gh = g.height
  for (let y = 0; y < h; y++) {
    const ya = y * fy
    const yb = ya + fy
    const sy0 = Math.floor(ya)
    for (let x = 0; x < w; x++) {
      const xa = x * fx
      const xb = xa + fx
      const sx0 = Math.floor(xa)
      let sum = 0
      let area = 0
      for (let sy = sy0; sy < yb && sy < gh; sy++) {
        const hy = Math.min(yb, sy + 1) - Math.max(ya, sy)
        const row = sy * gw
        for (let sx = sx0; sx < xb && sx < gw; sx++) {
          const a = hy * (Math.min(xb, sx + 1) - Math.max(xa, sx))
          sum += gpx[row + sx] * a
          area += a
        }
      }
      out[y * w + x] = sum / area
    }
  }
  return { width: w, height: h, px: out }
}

/** Two radius-2 box passes each way: close to a Gaussian of sigma 2. */
export function blur(g: Gray): Gray {
  const a = new Float32Array(g.px)
  const b = new Float32Array(a.length)
  for (let pass = 0; pass < 2; pass++) {
    box(a, b, g.width, g.height, 1, g.width)
    box(b, a, g.height, g.width, g.width, 1)
  }
  return { width: g.width, height: g.height, px: a }
}

/** Radius-2 box along lines of `len` pixels `step` apart; `lines` lines, each starting `stride` after the last. */
function box(
  src: Float32Array,
  dst: Float32Array,
  len: number,
  lines: number,
  step: number,
  stride: number,
): void {
  for (let l = 0; l < lines; l++) {
    const start = l * stride
    for (let i = 0; i < len; i++) {
      const lo = i > 2 ? i - 2 : 0
      const hi = i + 2 < len ? i + 2 : len - 1
      let sum = 0
      for (let k = lo; k <= hi; k++) sum += src[start + k * step]
      dst[start + i * step] = sum / (hi - lo + 1)
    }
  }
}
