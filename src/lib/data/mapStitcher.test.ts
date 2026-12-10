/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs'
import jpeg from 'jpeg-js'
import JSZip from 'jszip'
import { parseHTML } from 'linkedom'
import { describe, expect, it } from 'vitest'
import { parseEpub } from './epub'
import { MAX_ERROR, blur, place, resize, type Gray } from './mapStitcher'

const parseHtml = (html: string): Document => parseHTML(html).document as unknown as Document

const nivPath = process.env.BIBLE_NIV ?? ''
const hasNiv = nivPath.length > 0 && existsSync(nivPath)

function decodeGray(bytes: Uint8Array): Gray {
  const img = jpeg.decode(bytes, { useTArray: true })
  const px = new Float32Array(img.width * img.height)
  const data = img.data
  for (let i = 0; i < px.length; i++) {
    const p = i * 4
    px[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
  }
  return { width: img.width, height: img.height, px }
}

describe('mapStitcher', () => {
  it('resizes and blurs greyscale images', () => {
    const g: Gray = {
      width: 4,
      height: 4,
      px: new Float32Array([
        0, 0, 100, 100,
        0, 0, 100, 100,
        200, 200, 250, 250,
        200, 200, 250, 250,
      ]),
    }
    const shrunk = resize(g, 2, 2)
    expect(shrunk.width).toBe(2)
    expect(shrunk.height).toBe(2)
    expect(Array.from(shrunk.px)).toEqual([0, 100, 200, 250])

    const flat: Gray = { width: 8, height: 8, px: new Float32Array(64).fill(128) }
    const blurred = blur(flat)
    for (const v of blurred.px) expect(v).toBeCloseTo(128, 4)
  })

  it('recovers synthetic quarter placements on all four corners', () => {
    // Rich 2D pattern so correlation has a sharp unique minimum.
    const ow = 200
    const oh = 160
    const opx = new Float32Array(ow * oh)
    const pattern = (x: number, y: number): number =>
      128 +
      50 * Math.sin(x * 0.09 + y * 0.03) +
      40 * Math.cos(y * 0.11 - x * 0.04) +
      30 * Math.sin((x + y) * 0.05)
    for (let y = 0; y < oh; y++) {
      for (let x = 0; x < ow; x++) opx[y * ow + x] = pattern(x, y)
    }
    const overview: Gray = { width: ow, height: oh, px: opx }

    const scale = 0.5
    const tw = 220
    const th = 170
    const margin = 4
    const corners: Array<0 | 1 | 2 | 3> = [0, 1, 2, 3]
    for (const corner of corners) {
      const expectedX = corner % 2 === 0 ? margin : ow - tw * scale - margin
      const expectedY = corner < 2 ? margin : oh - th * scale - margin
      const tpx = new Float32Array(tw * th)
      for (let v = 0; v < th; v++) {
        for (let u = 0; u < tw; u++) {
          tpx[v * tw + u] = pattern(expectedX + u * scale, expectedY + v * scale)
        }
      }
      const p = place(overview, { width: tw, height: th, px: tpx }, corner)
      expect(p.error).toBeLessThan(5)
      expect(p.scaleX).toBeCloseTo(scale, 2)
      expect(p.scaleY).toBeCloseTo(scale, 2)
      expect(Math.abs(p.x - expectedX)).toBeLessThan(1.5)
      expect(Math.abs(p.y - expectedY)).toBeLessThan(1.5)
    }
  })

  /** Every quarter of all 14 NIV maps fits its overview. */
  it.skipIf(!hasNiv)('places all 14 NIV maps (56 quarters) under MAX_ERROR', async () => {
    const bytes = readFileSync(nivPath)
    const parsed = await parseEpub(bytes, { parseHtml })
    const maps = parsed.articles.filter((a) => a.anchor.startsWith('map') && a.html.startsWith('img:'))
    expect(maps).toHaveLength(14)

    const zip = await JSZip.loadAsync(bytes)
    const started = performance.now()
    for (const m of maps) {
      const paths = m.html.slice('img:'.length).split('|')
      expect(paths).toHaveLength(5)
      const images: Gray[] = []
      for (const path of paths) {
        const entry = zip.file(path)
        expect(entry, `missing zip entry ${path}`).not.toBeNull()
        images.push(decodeGray(await entry!.async('uint8array')))
      }
      const placed = ([0, 1, 2, 3] as const).map((corner) => place(images[0], images[corner + 1], corner))
      console.log(
        `${m.anchor}: ` +
          placed
            .map(
              (p) =>
                `${p.scaleX.toFixed(3)}/${p.scaleY.toFixed(3)} @${p.x.toFixed(1)},${p.y.toFixed(1)} e=${Math.round(p.error)}`,
            )
            .join(', '),
      )
      for (const p of placed) {
        expect(p.error, `${m.anchor} fit ${p.error}`).toBeLessThan(MAX_ERROR)
      }
    }
    const elapsed = Math.round(performance.now() - started)
    console.log(`placed ${maps.length * 4} quarters in ${elapsed} ms`)
  })
})
