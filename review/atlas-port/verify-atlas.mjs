import { webkit } from 'playwright'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const OUT_DIR = resolve(process.cwd(), 'review/atlas-port')
mkdirSync(OUT_DIR, { recursive: true })
const URL = 'http://127.0.0.1:5199/'

async function wait(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function sampleCanvas(page) {
  return page.evaluate(() => {
    const c = document.querySelector('canvas.map-canvas')
    if (!c) return { ok: false, reason: 'no canvas' }
    const ctx = c.getContext('2d')
    const w = c.width
    const h = c.height
    if (!w || !h) return { ok: false, reason: 'zero size' }
    const data = ctx.getImageData(0, 0, w, h).data
    // Sample a grid across the canvas to verify rendered map features (not a uniform blank frame).
    const colors = new Set()
    let checksum = 0
    for (let gy = 2; gy < 22; gy++) {
      for (let gx = 2; gx < 22; gx++) {
        const px = Math.floor((gx / 24) * w)
        const py = Math.floor((gy / 24) * h)
        const idx = (py * w + px) * 4
        const r = data[idx]
        const g = data[idx + 1]
        const b = data[idx + 2]
        const a = data[idx + 3]
        colors.add(`${r >> 1},${g >> 1},${b >> 1},${a >> 1}`)
        checksum = (checksum * 31 + r + g * 3 + b * 7) >>> 0
      }
    }
    return { ok: colors.size >= 4, distinctBuckets: colors.size, width: w, height: h, checksum }
  })
}

async function waitForMapReady(page) {
  await page.waitForSelector('canvas.map-canvas', { state: 'visible' })
  for (let i = 0; i < 40; i++) {
    const s = await sampleCanvas(page)
    if (s.ok) return s
    await wait(150)
  }
  const final = await sampleCanvas(page)
  throw new Error(`Map canvas remained blank: ${JSON.stringify(final)}`)
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`)
}

async function runTheme(browser, theme) {
  console.log(`\n=== Testing theme: ${theme} ===`)
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
    colorScheme: theme,
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`)
  })

  await page.goto(URL, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => typeof window.__atlas === 'function')

  // Headless WebKit has no OPFS; wait for the storage notice if it appears and dismiss it.
  const okBtn = page.getByRole('button', { name: 'OK' })
  try {
    await okBtn.waitFor({ state: 'visible', timeout: 2500 })
    await okBtn.click()
    await wait(250)
  } catch {
    // Persistent storage was available; no alert shown.
  }

  // 1. World view
  await page.evaluate(() => window.__atlas())
  await wait(700)
  const worldSample = await waitForMapReady(page)
  assert(worldSample.width === 390 * 3 && worldSample.height === 844 * 3, `Expected 3x canvas backing store, got ${worldSample.width}x${worldSample.height}`)
  const hasBetween = await page.locator('.chip', { hasText: 'Between the Testaments' }).count()
  assert(hasBetween === 0, 'Between the Testaments chip must be omitted')
  await page.screenshot({ path: resolve(OUT_DIR, `01-world-${theme}.png`) })
  console.log(`  [ok] World view (${worldSample.width}x${worldSample.height}, ${worldSample.distinctBuckets} color buckets)`)

  // 2. Era filter (Life of Jesus -> triggers Levant fine detail!)
  await page.locator('.chip', { hasText: 'Life of Jesus' }).click()
  await wait(700)
  const eraSample = await sampleCanvas(page)
  assert(eraSample.ok, 'Era view blank')
  assert(eraSample.checksum !== worldSample.checksum, 'Camera did not change for Life of Jesus era')
  await page.screenshot({ path: resolve(OUT_DIR, `02-era-jesus-${theme}.png`) })
  console.log(`  [ok] Era filter: Life of Jesus`)

  // 3. Search
  await page.getByRole('button', { name: 'Search places' }).click()
  await wait(200)
  await page.locator('input[placeholder="Search places"]').fill('Jerusalem')
  await wait(250)
  const jerusalemResult = page.locator('.result-row', { hasText: 'Jerusalem' }).first()
  assert((await jerusalemResult.count()) === 1, 'Expected Jerusalem in search results')
  await page.screenshot({ path: resolve(OUT_DIR, `03-search-${theme}.png`) })
  console.log(`  [ok] Search: Jerusalem`)

  // 4. Place sheet
  await jerusalemResult.click()
  await wait(650)
  const sheetTitle = await page.locator('.sheet-head h2').textContent()
  assert(sheetTitle?.trim() === 'Jerusalem', `Expected PlaceSheet for Jerusalem, got ${sheetTitle}`)
  // Tap first event to verify inline peek
  const firstEvent = page.locator('.event-row').first()
  if ((await firstEvent.count()) > 0) {
    await firstEvent.click()
    await wait(200)
  }
  await page.screenshot({ path: resolve(OUT_DIR, `04-place-sheet-${theme}.png`) })
  console.log(`  [ok] Place sheet: Jerusalem`)

  // Close place sheet & return to All
  await page.locator('.sheet-head .close-btn').click()
  await wait(400)
  await page.locator('.chip', { hasText: /^All$/ }).click()
  await wait(650)

  // 5. Pinch zoom followed by pan — verify no blank frame during or after!
  const beforePinch = await sampleCanvas(page)
  const pinchCheck = await page.evaluate(async () => {
    const canvas = document.querySelector('canvas.map-canvas')
    const fire = (type, id, x, y) => {
      canvas.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: id,
          pointerType: 'touch',
          clientX: x,
          clientY: y,
          isPrimary: id === 1,
        }),
      )
    }
    const nonBlank = () => {
      const ctx = canvas.getContext('2d')
      const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const set = new Set()
      for (let i = 0; i < d.length; i += 4 * 97) {
        set.add(`${d[i] >> 1},${d[i + 1] >> 1},${d[i + 2] >> 1}`)
        if (set.size >= 4) return true
      }
      return false
    }
    const raf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))

    const states = []
    fire('pointerdown', 1, 165, 420)
    fire('pointerdown', 2, 225, 420)
    for (let step = 1; step <= 6; step++) {
      fire('pointermove', 1, 165 - step * 14, 420 - step * 4)
      fire('pointermove', 2, 225 + step * 14, 420 + step * 4)
      await raf()
      states.push({ phase: `pinch-${step}`, ok: nonBlank() })
    }
    // Release one finger, then the other (this was where Android blanked!)
    fire('pointerup', 2, 225 + 6 * 14, 420 + 6 * 4)
    await raf()
    states.push({ phase: 'after-first-up', ok: nonBlank() })

    fire('pointerup', 1, 165 - 6 * 14, 420 - 6 * 4)
    await raf()
    states.push({ phase: 'after-both-up', ok: nonBlank() })

    return states
  })
  for (const st of pinchCheck) assert(st.ok, `Canvas went blank at ${st.phase}`)
  await wait(120)
  const afterPinch = await sampleCanvas(page)
  assert(afterPinch.ok, 'Canvas blank after pinch settle')
  assert(afterPinch.checksum !== beforePinch.checksum, 'Pinch zoom did not change view')

  // Now single-finger pan right after pinch!
  const panCheck = await page.evaluate(async () => {
    const canvas = document.querySelector('canvas.map-canvas')
    const fire = (type, id, x, y) => {
      canvas.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: id,
          pointerType: 'touch',
          clientX: x,
          clientY: y,
          isPrimary: true,
        }),
      )
    }
    const raf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    fire('pointerdown', 3, 180, 440)
    for (let s = 1; s <= 5; s++) {
      fire('pointermove', 3, 180 + s * 18, 440 - s * 10)
      await raf()
    }
    fire('pointerup', 3, 180 + 5 * 18, 440 - 5 * 10)
    await raf()
    return true
  })
  assert(panCheck, 'Pan did not complete')
  await wait(250)
  const afterPan = await sampleCanvas(page)
  assert(afterPan.ok, 'Canvas blank after pan')
  assert(afterPan.checksum !== afterPinch.checksum, 'Pan did not move view')
  await page.screenshot({ path: resolve(OUT_DIR, `05-pinch-pan-${theme}.png`) })
  console.log(`  [ok] Pinch zoom + pan with 0 blank frames`)

  // 6. Journeys list
  await page.getByRole('button', { name: 'Journeys' }).click()
  await wait(450)
  const journeysText = await page.locator('.journeys-body').textContent()
  assert(journeysText && !journeysText.includes('Between the Testaments'), 'Journeys list must omit Between the Testaments')
  assert(!journeysText.includes('Judas Maccabeus'), 'Journeys list must omit Apocrypha journeys')
  await page.screenshot({ path: resolve(OUT_DIR, `06-journeys-list-${theme}.png`) })
  console.log(`  [ok] Journeys list`)

  // 7. Paul's First Journey: overview & stepping through stops
  await page.getByRole('button', { name: /Paul.*first journey/i }).first().click()
  await wait(700)
  const overviewStep = await page.locator('.step-label').textContent()
  assert(overviewStep?.includes('15 stops'), `Expected 15 stops, got ${overviewStep}`)
  await page.screenshot({ path: resolve(OUT_DIR, `07-paul1-overview-${theme}.png`) })

  await page.getByRole('button', { name: 'Start' }).click()
  await wait(550)
  await page.getByRole('button', { name: 'Next stop' }).click()
  await wait(550)
  await page.getByRole('button', { name: 'Next stop' }).click()
  await wait(650)
  const step3Label = await page.locator('.step-label').textContent()
  assert(step3Label?.trim() === 'Stop 3 of 15', `Expected Stop 3 of 15, got ${step3Label}`)
  const readBtnCount = await page.locator('.read-btn', { hasText: 'Read' }).count()
  assert(readBtnCount === 1, 'Expected Read button on journey stop')
  await page.screenshot({ path: resolve(OUT_DIR, `08-paul1-step3-${theme}.png`) })
  console.log(`  [ok] Paul's First Journey (overview + Stop 3 of 15)`)

  // Close Paul's First Journey
  await page.getByRole('button', { name: 'Close the journey' }).click()
  await wait(500)

  // 8. The Exodus dashed route
  await page.getByRole('button', { name: 'Journeys' }).click()
  await wait(450)
  await page.getByRole('button', { name: /The Exodus from Egypt/i }).first().click()
  await wait(750)
  const exodusMeta = await page.locator('.journey-meta').textContent()
  assert(exodusMeta?.includes('Route uncertain'), `Expected Route uncertain on Exodus, got ${exodusMeta}`)
  await page.screenshot({ path: resolve(OUT_DIR, `09-exodus-dashed-${theme}.png`) })
  console.log(`  [ok] The Exodus (dashed uncertain route)`)

  // 9. Chapter mode: Acts 13 (book 44, chapter 13)
  await page.evaluate(() => window.__atlas({ book: 44, chapter: 13 }))
  await wait(800)
  const actsChip = await page.locator('.chip', { hasText: 'Acts 13' }).count()
  assert(actsChip >= 1, 'Expected Acts 13 chapter chip')
  const paulChip = await page.locator('.chip.journey-chip', { hasText: /Paul.*First/i }).count()
  assert(paulChip >= 1, 'Expected Paul First Journey chip in Acts 13 chapter mode')
  await page.screenshot({ path: resolve(OUT_DIR, `10-acts13-chapter-${theme}.png`) })
  console.log(`  [ok] Chapter mode: Acts 13 (places + chapter journey chip)`)

  assert(errors.length === 0, `Page/console errors in ${theme}: ${errors.join('; ')}`)
  await context.close()
}

const browser = await webkit.launch()
try {
  await runTheme(browser, 'light')
  await runTheme(browser, 'dark')
  console.log('\nALL PLAYWRIGHT WEBKIT CHECKS PASSED!')
} finally {
  await browser.close()
}
