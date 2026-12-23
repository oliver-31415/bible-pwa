<script lang="ts">
  // Interactive biblical atlas: Web Mercator canvas map with hillshade relief, fine Levant detail,
  // era & chapter filters, place search, place details sheet, and step-by-step biblical journeys.
  import { onMount, tick, untrack } from 'svelte'
  import {
    ArrowLeft,
    ArrowRight,
    ChevronLeft,
    ChevronRight,
    Crown,
    Landmark,
    Layers,
    Map as MapIcon,
    Route,
    Ruler,
    Search,
    Shield,
    User,
    Users,
    X,
  } from '@lucide/svelte'
  import Sheet from '../ui/Sheet.svelte'
  import Group from '../ui/Group.svelte'
  import Row from '../ui/Row.svelte'
  import FilterDropdown, { type FilterChoice } from '../ui/FilterDropdown.svelte'
  import { edgeFade } from '../ui/edgeFade'
  import { nav } from '../nav.svelte'
  import { reader } from '../reader.svelte'
  import { settings } from '../settings.svelte'
  import { db } from '../db/client.svelte'
  import { bookName } from '../data/books'
  import { label, reference } from '../labels'
  import {
    loadAtlas,
    loadGeo,
    unpackRef,
    type Atlas,
    type AtlasGeo,
    type Journey,
    type Place,
    findJourneys,
    type JourneyKind,
    type JourneyOrder,
  } from '../atlas/atlas'
  import { landsIn, loadLands, searchLands, type Land, type LandMap } from '../atlas/lands'
  import { apartLabel, distanceAlong, distanceLabel, journeyLabel, legLabel, legs, scaleBar, unitsFor } from '../atlas/distance'
  import {
    JourneyRoute,
    MapPaths,
    clampCamera,
    clampScale,
    fitArea,
    fitBounds,
    inArea,
    kmAcross,
    landColor,
    loadRelief,
    namePoint,
    placeSubtitle,
    readMapColors,
    renderMap,
    u,
    v,
    type Camera,
    type HitTarget,
    type MapColors,
  } from '../atlas/mapRender'

  let {
    book,
    chapter: startChapter,
    place: startPlace,
    places: startPlaces,
    title: startTitle,
    journey: startJourney,
    stop: startStop,
    era: startEra,
    lands: startLands,
    stage: startStage,
  }: { book?: number; chapter?: number; place?: string; places?: string[]; title?: string; journey?: string; stop?: number; era?: number; lands?: string; stage?: number } = $props()

  // Register navigation title and status bar tone for this pushed screen.
  const depth = nav.stack.length - 1
  const backLabel = $derived(nav.backTitle(depth))
  $effect(() => {
    untrack(() => {
      nav.titles[depth] = 'Atlas'
      nav.tones[depth] = 'bar'
      nav.grouped[depth] = false
    })
  })
  // The map's land runs to the bottom of the screen: elevated in dark, the page colour in light (as mapRender draws it).
  $effect(() => {
    const land = settings.dark ? '--bg-elevated' : '--bg'
    untrack(() => (nav.bottoms[depth] = land))
  })

  // --- Data ---
  let atlas = $state<Atlas | null>(null)
  let geo = $state<AtlasGeo | null>(null)
  let paths = $state<MapPaths | null>(null)
  let relief = $state<HTMLImageElement | null>(null)
  let reliefLevant = $state<HTMLImageElement | null>(null)
  let loadError = $state<string | null>(null)

  // --- Map UI state ---
  let period = $state(untrack(() => startEra ?? -1))
  let chapterKey = $state(untrack(() => (book && startChapter ? book * 1000 + startChapter : 0)))
  let topicIds = $state<string[] | null>(untrack(() => (startPlaces?.length ? [...new Set(startPlaces)] : null)))
  let topicTitle = $state(untrack(() => startTitle ?? ''))
  let selectedId = $state<string | null>(untrack(() => startPlace ?? null))
  let sheetOpen = $state(untrack(() => startPlace != null))
  let alternatives = $state(false)
  let query = $state<string | null>(null)
  // Back from reading one of its verses, a journey reopens at the stop it was on.
  let journeyId = $state<string | null>(untrack(() => startJourney ?? null))
  let step = $state(untrack(() => startStop ?? -1))
  let journeyListOpen = $state(false)
  // The lands of a time: which map, its stage, and the land chosen in it.
  let landMaps = $state.raw<LandMap[]>([])
  let landsId = $state<string | null>(untrack(() => startLands ?? null))
  let stageAt = $state(untrack(() => startStage ?? 0))
  let landAt = $state(-1)
  let landListOpen = $state(false)
  // Measuring from one place to another, picked by tapping or searching.
  let fromId = $state<string | null>(null)
  let toId = $state<string | null>(null)
  const units = unitsFor(navigator.language)
  // The Journeys list's search and filters; the era starts at the map's each time the list opens.
  let journeyEra = $state(-1)
  let journeyKind = $state<JourneyKind>('any')
  let journeyOrder = $state<JourneyOrder>('era')
  let journeyQuery = $state('')

  // Layout measurements used to keep framed bounds clear of overlays.
  let stageEl: HTMLDivElement
  let canvasEl: HTMLCanvasElement
  let searchInput = $state<HTMLInputElement>()
  let placeSheet = $state<Sheet>()
  let journeySheet = $state<Sheet>()
  let landSheet = $state<Sheet>()
  let width = $state(0)
  let height = $state(0)
  let topInset = $state(100)
  let panelHeight = $state(0)
  let safeBottom = $state(0)

  // --- Derived atlas views ---
  const journey = $derived(journeyId && atlas ? (atlas.journeys.find((j) => j.id === journeyId) ?? null) : null)
  const at = $derived(journey ? Math.max(-1, Math.min(journey.named.length - 1, step)) : -1)
  const selectedPlace = $derived(selectedId && atlas ? (atlas.placeById.get(selectedId) ?? null) : null)

  const landMap = $derived(landsId ? (landMaps.find((m) => m.id === landsId) ?? null) : null)
  const landStage = $derived(landMap ? landMap.stages[Math.max(0, Math.min(landMap.stages.length - 1, stageAt))] : null)
  const land = $derived<Land | null>(landStage?.lands[landAt] ?? null)
  const fromPlace = $derived(fromId && atlas ? (atlas.placeById.get(fromId) ?? null) : null)
  const toPlace = $derived(toId && atlas ? (atlas.placeById.get(toId) ?? null) : null)
  const apart = $derived(
    geo && fromPlace?.located && toPlace?.located
      ? distanceAlong(geo, [{ lon: fromPlace.lon!, lat: fromPlace.lat! }, { lon: toPlace.lon!, lat: toPlace.lat! }])
      : null,
  )

  const topicPlaces = $derived.by<Place[]>(() => {
    if (!atlas || !topicIds?.length) return []
    const seen = new Set<string>()
    const out: Place[] = []
    for (const id of topicIds) {
      if (seen.has(id)) continue
      const p = atlas.placeById.get(id)
      if (p?.located) {
        seen.add(id)
        out.push(p)
      }
    }
    return out.sort((a, b) => b.rank - a.rank)
  })

  const shown = $derived.by<Place[]>(() => {
    if (!atlas) return []
    if (journey) {
      const seen = new Set<string>()
      const out: Place[] = []
      for (const s of journey.named) {
        if (!seen.has(s.place.id)) {
          seen.add(s.place.id)
          out.push(s.place)
        }
      }
      return out
    }
    if (landMap && !fromPlace) {
      // The towns of that time; the lands have names of their own.
      const era = atlas.periods.findIndex((p) => p.id === landMap.period)
      return atlas.places.filter((p) => p.located && p.kind !== 'region' && p.kind !== 'water' && (era < 0 || p.periods.has(era)))
    }
    if (topicIds?.length && !fromPlace) return topicPlaces
    if (chapterKey > 0 && !fromPlace) return atlas.placesIn(Math.floor(chapterKey / 1000), chapterKey % 1000)
    if (period >= 0) return atlas.places.filter((p) => p.located && p.periods.has(period))
    return atlas.places.filter((p) => p.located)
  })

  const chapterJourneys = $derived.by<Journey[]>(() => {
    if (!atlas || chapterKey <= 0) return []
    return atlas.journeysIn(Math.floor(chapterKey / 1000), chapterKey % 1000)
  })

  const chapterLands = $derived(chapterKey > 0 ? landsIn(landMaps, Math.floor(chapterKey / 1000), chapterKey % 1000) : [])
  const eraLands = $derived(period >= 0 && atlas ? landMaps.filter((m) => m.period === atlas!.periods[period].id) : [])

  const eventPlaces = $derived.by<Set<string>>(() => {
    const out = new Set<string>()
    if (!atlas) return out
    for (const e of atlas.events) {
      if (period < 0 || e.period === period) {
        for (const pid of e.places) out.add(pid)
      }
    }
    return out
  })

  const projected = $derived.by(() => {
    const m = new Map<string, { x: number; y: number }>()
    if (!atlas) return m
    for (const p of atlas.places) {
      if (!p.located) continue
      const at = namePoint(p)
      m.set(p.id, { x: u(at.lon), y: v(at.lat) })
    }
    return m
  })

  const orderedPlaces = $derived.by(() => {
    const score = (p: Place) =>
      p.rank + (eventPlaces.has(p.id) ? 15 : 0) - (p.kind === 'region' || p.kind === 'water' ? 25 : 0)
    const ends = [fromPlace, toPlace].filter((p): p is Place => p !== null)
    return [...ends, ...[...shown].sort((a, b) => score(b) - score(a)).filter((p) => !ends.includes(p))]
  })

  const route = $derived(journey ? new JourneyRoute(journey, at) : null)

  const searchResults = $derived.by<Place[]>(() => {
    if (query === null || !atlas) return []
    const q = query.trim()
    if (!q) return [...shown].sort((a, b) => b.rank - a.rank)
    return atlas.search(q)
  })

  const landResults = $derived(query === null || fromPlace ? [] : searchLands(landMaps, query))

  // Theme colors refreshed whenever settings change.
  let colors = $state<MapColors | null>(null)
  const measureCache = new Map<string, { w: number; h: number }>()
  $effect(() => {
    void settings.value
    const dark = settings.dark
    // Run after applyTheme puts the new variables on <html>.
    requestAnimationFrame(() => {
      colors = readMapColors(dark)
      measureCache.clear()
      scheduleDraw()
    })
  })

  // --- Camera & animations (plain variables + draw scheduler so gestures stay at 60/120fps) ---
  let camera = $state<Camera | null>(null)
  let animRaf = 0
  let drawRaf = 0
  const drawn: HitTarget[] = []

  function cancelAnim() {
    if (animRaf) {
      cancelAnimationFrame(animRaf)
      animRaf = 0
    }
  }

  function prefersReducedMotion(): boolean {
    return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  function fly(target: Camera) {
    if (width <= 0 || height <= 0) return
    const to = clampCamera(target.x, target.y, clampScale(target.scale, width, height), width, height, camera)
    const from = camera
    cancelAnim()
    if (!from || prefersReducedMotion()) {
      camera = to
      scheduleDraw()
      return
    }
    const start = performance.now()
    const duration = 420
    const stepAnim = (now: number) => {
      const p = Math.min(1, (now - start) / duration)
      // Smooth critically-damped feel ease-out.
      const t = 1 - Math.pow(1 - p, 3)
      const scale = Math.pow(from.scale, 1 - t) * Math.pow(to.scale, t)
      camera = clampCamera(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, scale, width, height, camera)
      drawNow()
      if (p < 1) animRaf = requestAnimationFrame(stepAnim)
      else animRaf = 0
    }
    animRaf = requestAnimationFrame(stepAnim)
  }

  function flyToPlace(p: Place) {
    if (!p.located || width <= 0 || height <= 0) return
    if (p.area) {
      fly(fitArea(p.area, width, height, topInset, height * 0.62, camera))
      return
    }
    const lon = p.lon!
    const lat = p.lat!
    const s = Math.max(camera?.scale ?? 0, clampScale(width / (u(lon + 1.2) - u(lon - 1.2)), width, height))
    // Keep the chosen place slightly above center so the bottom place sheet doesn't cover it.
    fly({ x: u(lon), y: v(lat) + (height * 0.18) / s, scale: s })
  }

  function frame() {
    if (!atlas || width <= 0 || height <= 0) return
    if (topicIds?.length) {
      const ps = topicPlaces
      if (ps.length === 0) return
      const pad = 0.6
      const minLon = Math.min(...ps.map((p) => p.lon!))
      const maxLon = Math.max(...ps.map((p) => p.lon!))
      const minLat = Math.min(...ps.map((p) => p.lat!))
      const maxLat = Math.max(...ps.map((p) => p.lat!))
      fly(fitBounds(minLon - pad, minLat - pad, maxLon + pad, maxLat + pad, width, height, topInset, 0, camera))
    } else if (chapterKey > 0) {
      const ps = atlas.placesIn(Math.floor(chapterKey / 1000), chapterKey % 1000).filter((p) => p.located)
      if (ps.length === 0) return
      const pad = 0.6
      const minLon = Math.min(...ps.map((p) => p.lon!))
      const maxLon = Math.max(...ps.map((p) => p.lon!))
      const minLat = Math.min(...ps.map((p) => p.lat!))
      const maxLat = Math.max(...ps.map((p) => p.lat!))
      fly(fitBounds(minLon - pad, minLat - pad, maxLon + pad, maxLat + pad, width, height, topInset, 0, camera))
    } else if (period >= 0 && atlas.periods[period]) {
      const [w, s, e, n] = atlas.periods[period].bounds
      fly(fitBounds(w, s, e, n, width, height, topInset, 0, camera))
    } else {
      fly(fitBounds(24, 22, 52, 40, width, height, topInset, 0, camera))
    }
  }

  function frameJourney(j: Journey, stopAt: number) {
    if (width <= 0 || height <= 0) return
    const pts =
      stopAt < 0
        ? j.stops
        : j.stops.slice(j.namedAt[Math.max(stopAt - 1, 0)], j.namedAt[stopAt === 0 ? 1 : stopAt] + 1)
    if (pts.length === 0) return
    const pad = 0.45
    const minLon = Math.min(...pts.map((s) => s.lon))
    const maxLon = Math.max(...pts.map((s) => s.lon))
    const minLat = Math.min(...pts.map((s) => s.lat))
    const maxLat = Math.max(...pts.map((s) => s.lat))
    fly(fitBounds(minLon - pad, minLat - pad, maxLon + pad, maxLat + pad, width, height, topInset, panelHeight, camera))
  }

  function frameLands() {
    if (!landStage || width <= 0 || height <= 0) return
    const [w, s, e, n] = landStage.view
    fly(fitBounds(w, s, e, n, width, height, topInset, panelHeight, camera))
  }

  function selectPlace(p: Place) {
    if (p.id !== selectedId) alternatives = false
    selectedId = p.id
    sheetOpen = true
    flyToPlace(p)
  }

  function openJourney(j: Journey, startAt = -1) {
    query = null
    sheetOpen = false
    selectedId = null
    alternatives = false
    journeyListOpen = false
    landsId = null
    stopMeasuring()
    journeyId = j.id
    step = startAt
  }

  function openLands(m: LandMap, stage = 0, landIndex = -1) {
    query = null
    sheetOpen = false
    selectedId = null
    alternatives = false
    landListOpen = false
    journeyId = null
    step = -1
    stopMeasuring()
    landsId = m.id
    stageAt = stage
    landAt = landIndex
  }

  function closeLands() {
    landsId = null
    landAt = -1
    panelHeight = 0
    frame()
  }

  function toStage(i: number) {
    // The same people's land in the next stage stays chosen.
    const name = land?.name
    stageAt = i
    landAt = name ? (landMap?.stages[i].lands.findIndex((l) => l.name === name) ?? -1) : -1
  }

  function measureFrom(p: Place) {
    sheetOpen = false
    selectedId = null
    alternatives = false
    fromId = p.id
    toId = null
  }

  function measureTo(p: Place) {
    if (!p.located || p.id === fromId || !fromPlace) return
    toId = p.id
    const f = fromPlace
    const pad = Math.max(0.15, Math.hypot(p.lon! - f.lon!, p.lat! - f.lat!) * 0.12)
    tick().then(() =>
      fly(fitBounds(Math.min(f.lon!, p.lon!) - pad, Math.min(f.lat!, p.lat!) - pad, Math.max(f.lon!, p.lon!) + pad, Math.max(f.lat!, p.lat!) + pad, width, height, topInset, panelHeight, camera)),
    )
  }

  function stopMeasuring() {
    fromId = null
    toId = null
  }

  function closeJourney() {
    journeyId = null
    step = -1
    panelHeight = 0
    frame()
  }

  /** Reads a verse, leaving a way back to the journey or place it came from. */
  function openVerse(b: number, c: number, verse: number) {
    const here = { kind: 'atlas' as const, era: period, book: chapterKey ? Math.floor(chapterKey / 1000) : undefined, chapter: chapterKey ? chapterKey % 1000 : undefined }
    const back = journey
      ? { screen: { ...here, journey: journey.id, stop: at }, label: journey.title }
      : selectedPlace
        ? { screen: { ...here, place: selectedPlace.id, lands: landMap?.id, stage: stageAt }, label: selectedPlace.name }
        : landMap
          ? { screen: { ...here, lands: landMap.id, stage: stageAt }, label: landMap.title }
          : null
    reader.jumpTo(b, c, verse, back == null)
    nav.home()
    nav.back = back
  }

  function openSearch() {
    query = ''
    tick().then(() => searchInput?.focus({ preventScroll: true }))
  }

  function closeSearch() {
    query = null
  }

  function openJourneyList() {
    journeyEra = period
    journeyListOpen = true
  }

  // Initial camera once atlas and viewport dimensions are ready.
  let initializedCamera = false
  $effect(() => {
    const a = atlas
    const w = width
    const h = height
    if (!a || w <= 0 || h <= 0 || initializedCamera) return
    initializedCamera = true
    untrack(() => {
      camera = fitBounds(24, 22, 52, 40, w, h, topInset, 0, null)
      drawNow()
      // Once the chips that arrive with the atlas have been measured, so the view keeps clear of them.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const p = selectedId ? a.placeById.get(selectedId) : null
          if (p) flyToPlace(p)
          else if (landsId) return
          else if (topicIds?.length || chapterKey > 0 || period >= 0) frame()
        }),
      )
    })
  })

  // Frame journey whenever the journey, active stop, or panel height bucket changes.
  $effect(() => {
    const j = journey
    const curAt = at
    const bucket = Math.floor(panelHeight / 120)
    const hasCam = camera !== null
    if (!j || !hasCam || panelHeight === 0) return
    void bucket
    untrack(() => frameJourney(j, curAt))
  })

  // The lands' view, once its panel has been measured and whenever the stage changes.
  let framedStage = ''
  $effect(() => {
    const key = landStage ? `${landsId} ${stageAt}` : ''
    const ready = camera !== null && panelHeight > 0
    if (!key) framedStage = ''
    if (!key || !ready || key === framedStage) return
    framedStage = key
    untrack(() => {
      if (!sheetOpen) tick().then(frameLands)
    })
  })

  // --- Canvas painting ---
  function drawNow() {
    if (!canvasEl || !camera || !paths || !geo || !colors || width <= 0 || height <= 0) return
    const ctx = canvasEl.getContext('2d')
    if (!ctx) return
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    const targetW = Math.max(1, Math.round(width * dpr))
    const targetH = Math.max(1, Math.round(height * dpr))
    if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
      canvasEl.width = targetW
      canvasEl.height = targetH
    }
    const kmPx = camera.scale / kmAcross(camera.y)
    const bar = scaleBar(kmPx, Math.min(110, width * 0.28), units)
    const marked = journey ? (journey.named[at]?.place ?? null) : selectedPlace
    renderMap({
      ctx,
      width,
      height,
      dpr,
      camera,
      paths,
      geo,
      colors,
      relief,
      reliefLevant,
      orderedPlaces,
      projected,
      selected: marked,
      focused: (chapterKey > 0 || (topicIds?.length ?? 0) > 0) && !journey && !landMap && !fromPlace,
      topInset,
      bottomInset: sheetOpen && !journey ? height * 0.62 : panelHeight,
      eventPlaces,
      alternatives,
      route,
      lands: landStage?.lands ?? [],
      chosenLand: land,
      span: fromPlace?.located && toPlace?.located && apart ? { from: fromPlace, to: toPlace, label: distanceLabel(apart.km, units) } : null,
      scale: { ...bar, x: 16, y: height - Math.max(panelHeight, safeBottom + 6) - 6 },
      measureCache,
      drawn,
    })
  }

  function scheduleDraw() {
    if (drawRaf) return
    drawRaf = requestAnimationFrame(() => {
      drawRaf = 0
      drawNow()
    })
  }

  $effect(() => {
    void camera
    void paths
    void geo
    void colors
    void relief
    void reliefLevant
    void orderedPlaces
    void selectedPlace
    void alternatives
    void route
    void eventPlaces
    void width
    void height
    void topInset
    void sheetOpen
    void landStage
    void land
    void fromPlace
    void apart
    void panelHeight
    void safeBottom
    scheduleDraw()
  })

  // --- Multi-touch pointer gestures (pan, two-finger pinch zoom, fling, tap) ---
  const pointers = new Map<number, { x: number; y: number }>()
  let isMoving = false
  let hadMultiTouch = false
  let travelled = 0
  let downPos: { x: number; y: number } | null = null
  let prevCentroid: { x: number; y: number } | null = null
  let prevDist: number | null = null
  let samples: { x: number; y: number; t: number }[] = []

  function localPos(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const r = canvasEl.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function computeCentroidAndDist(): { centroid: { x: number; y: number } | null; dist: number | null } {
    const pts = [...pointers.values()]
    if (pts.length === 0) return { centroid: null, dist: null }
    let sx = 0
    let sy = 0
    for (const p of pts) {
      sx += p.x
      sy += p.y
    }
    const centroid = { x: sx / pts.length, y: sy / pts.length }
    const dist = pts.length >= 2 ? Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) : null
    return { centroid, dist }
  }

  function reanchor() {
    const { centroid, dist } = computeCentroidAndDist()
    prevCentroid = centroid
    prevDist = dist
  }

  function onPointerDown(e: PointerEvent) {
    // Keep App.svelte's left-edge swipe back from hijacking map pans.
    e.stopPropagation()
    if (e.pointerType === 'mouse' && e.button !== 0) return
    try {
      canvasEl.setPointerCapture(e.pointerId)
    } catch {
      // Synthetic PointerEvents in automated tests cannot be captured.
    }
    cancelAnim()
    const pos = localPos(e)
    if (pointers.size === 0) {
      isMoving = false
      hadMultiTouch = false
      travelled = 0
      downPos = pos
      samples = [{ x: pos.x, y: pos.y, t: e.timeStamp }]
    }
    pointers.set(e.pointerId, pos)
    if (pointers.size >= 2) {
      isMoving = true
      hadMultiTouch = true
      samples = []
    }
    reanchor()
  }

  function onPointerMove(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return
    const pos = localPos(e)
    pointers.set(e.pointerId, pos)

    const { centroid, dist } = computeCentroidAndDist()
    if (!centroid || !prevCentroid) {
      reanchor()
      return
    }

    const dx = centroid.x - prevCentroid.x
    const dy = centroid.y - prevCentroid.y
    let zoom = 1
    if (pointers.size >= 2 && prevDist !== null && prevDist > 4 && dist !== null && dist > 4) {
      const ratio = dist / prevDist
      if (Number.isFinite(ratio) && ratio > 0) zoom = ratio
    }
    travelled += Math.hypot(dx, dy)
    if (!isMoving && (zoom !== 1 || travelled > 8 || pointers.size > 1)) {
      isMoving = true
    }

    if (isMoving && camera && width > 0 && height > 0) {
      const c = camera
      const s = clampScale(c.scale * zoom, width, height)
      const focusX = c.x + (prevCentroid.x - width / 2) / c.scale
      const focusY = c.y + (prevCentroid.y - height / 2) / c.scale
      const nx = focusX - (centroid.x - width / 2) / s
      const ny = focusY - (centroid.y - height / 2) / s
      camera = clampCamera(nx, ny, s, width, height, c)
      scheduleDraw()
    }

    prevCentroid = centroid
    prevDist = pointers.size >= 2 ? dist : null

    if (pointers.size === 1 && !hadMultiTouch) {
      samples.push({ x: pos.x, y: pos.y, t: e.timeStamp })
      const cutoff = e.timeStamp - 120
      while (samples.length > 2 && samples[0].t < cutoff) samples.shift()
    }
  }

  function onPointerUpOrCancel(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return
    pointers.delete(e.pointerId)
    try {
      canvasEl.releasePointerCapture(e.pointerId)
    } catch {
      // Ignore if not captured.
    }

    if (pointers.size > 0) {
      // Transitioning from 2 fingers to 1: re-anchor cleanly so there is never a jump or NaN.
      reanchor()
      samples = []
      drawNow()
      return
    }

    prevCentroid = null
    prevDist = null
    // Guarantee the canvas shows the final frame with no blank flicker on release.
    drawNow()

    if (e.type === 'pointercancel') {
      downPos = null
      samples = []
      return
    }

    if (!isMoving && downPos) {
      handleTap(downPos.x, downPos.y)
    } else if (isMoving && !hadMultiTouch && samples.length >= 2 && !prefersReducedMotion()) {
      const first = samples[0]
      const last = samples[samples.length - 1]
      const dt = (last.t - first.t) / 1000
      if (dt > 0.004 && e.timeStamp - last.t < 80) {
        let vx = (last.x - first.x) / dt
        let vy = (last.y - first.y) / dt
        const speed = Math.hypot(vx, vy)
        if (speed > 260) {
          const cap = 2800
          if (speed > cap) {
            vx = (vx / speed) * cap
            vy = (vy / speed) * cap
          }
          startFling(vx, vy)
        }
      }
    }
    downPos = null
    samples = []
  }

  function startFling(vx0: number, vy0: number) {
    cancelAnim()
    let vx = vx0
    let vy = vy0
    let lastT = performance.now()
    const tickFling = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000))
      lastT = now
      const decay = Math.exp(-3.8 * dt)
      vx *= decay
      vy *= decay
      if (camera && width > 0 && height > 0) {
        camera = clampCamera(
          camera.x - (vx * dt) / camera.scale,
          camera.y - (vy * dt) / camera.scale,
          camera.scale,
          width,
          height,
          camera,
        )
        drawNow()
      }
      if (Math.hypot(vx, vy) > 24) animRaf = requestAnimationFrame(tickFling)
      else animRaf = 0
    }
    animRaf = requestAnimationFrame(tickFling)
  }

  function handleTap(x: number, y: number) {
    // With lands to tap between the towns, a town has to be hit more nearly.
    const slop = landMap && !fromPlace && !journey ? 5 : 12
    let hit: HitTarget | null = null
    for (let i = drawn.length - 1; i >= 0; i--) {
      const r = drawn[i].rect
      if (x >= r.left - slop && x <= r.right + slop && y >= r.top - slop && y <= r.bottom + slop) {
        hit = drawn[i]
        break
      }
    }
    if (journey) {
      if (hit) {
        const visits: number[] = []
        journey.named.forEach((s, idx) => {
          if (s.place.id === hit!.place.id) visits.push(idx)
        })
        const next = visits.find((idx) => idx > at) ?? visits[0]
        if (next !== undefined) step = next
      }
    } else if (fromPlace) {
      if (hit) measureTo(hit.place)
    } else if (hit) {
      selectPlace(hit.place)
    } else if (landStage && !sheetOpen && camera) {
      const mapX = (x - width / 2) / camera.scale + camera.x
      const mapY = (y - height / 2) / camera.scale + camera.y
      const under = landStage.lands.findLastIndex((l) => inArea(l.area, mapX, mapY))
      landAt = under === landAt ? -1 : under
    } else {
      selectedId = null
      sheetOpen = false
      alternatives = false
    }
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault()
    if (!camera || width <= 0 || height <= 0) return
    cancelAnim()
    const pos = localPos(e)
    const factor = Math.exp(-e.deltaY * 0.002)
    const c = camera
    const s = clampScale(c.scale * factor, width, height)
    const focusX = c.x + (pos.x - width / 2) / c.scale
    const focusY = c.y + (pos.y - height / 2) / c.scale
    camera = clampCamera(focusX - (pos.x - width / 2) / s, focusY - (pos.y - height / 2) / s, s, width, height, c)
    scheduleDraw()
  }

  onMount(() => {
    let alive = true
    colors = readMapColors(settings.dark)

    loadLands().then((m) => {
      if (alive) landMaps = m
    })
    Promise.all([loadAtlas(), loadGeo()])
      .then(([a, g]) => {
        if (!alive) return
        // A topic or chapter with no located place on the map opens the whole atlas instead of an empty view.
        if (topicIds?.length) {
          const located = topicIds.filter((id) => a.placeById.get(id)?.located)
          topicIds = located.length ? located : null
        }
        if (chapterKey > 0) {
          const bk = Math.floor(chapterKey / 1000)
          const ch = chapterKey % 1000
          if (!a.placesIn(bk, ch).some((p) => p.located) && a.journeysIn(bk, ch).length === 0) chapterKey = 0
        }
        atlas = a
        geo = g
        paths = new MapPaths(g)
        relief = loadRelief('atlas/relief.webp', () => {
          if (!alive) return
          relief = loadRelief('atlas/relief.webp', () => {})
          scheduleDraw()
        })
        reliefLevant = loadRelief('atlas/relief_levant.webp', () => {
          if (!alive) return
          reliefLevant = loadRelief('atlas/relief_levant.webp', () => {})
          scheduleDraw()
        })
      })
      .catch((err) => {
        if (alive) loadError = err instanceof Error ? err.message : 'Couldn’t load the atlas.'
      })

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect) return
      width = rect.width
      height = rect.height
      if (camera && width > 0 && height > 0) {
        camera = clampCamera(camera.x, camera.y, camera.scale, width, height, camera)
      }
      drawNow()
    })
    ro.observe(stageEl)

    // Block Safari's proprietary pinch-zoom gesture on the map canvas.
    const preventGesture = (e: Event) => e.preventDefault()
    canvasEl.addEventListener('wheel', onWheel, { passive: false })
    canvasEl.addEventListener('gesturestart', preventGesture, { passive: false })
    canvasEl.addEventListener('gesturechange', preventGesture, { passive: false })

    return () => {
      alive = false
      cancelAnim()
      if (drawRaf) cancelAnimationFrame(drawRaf)
      ro.disconnect()
      canvasEl.removeEventListener('wheel', onWheel)
      canvasEl.removeEventListener('gesturestart', preventGesture)
      canvasEl.removeEventListener('gesturechange', preventGesture)
    }
  })

  // --- Place sheet state ---
  let allEras = $state(false)
  let everyVerse = $state(false)
  let peek = $state<{ key: string; ref: number } | null>(null)
  let peekText = $state<string | null>(null)
  let peekLoaded = $state(false)

  $effect(() => {
    void selectedId
    void period
    allEras = false
    everyVerse = false
    peek = null
  })

  $effect(() => {
    const p = peek
    const tid = reader.translation?.id ?? null
    peekText = null
    peekLoaded = false
    if (!p) return
    if (!tid) {
      peekLoaded = true
      return
    }
    let stale = false
    const { book: b, chapter: c, verse: vs } = unpackRef(p.ref)
    db.range(tid, b, c, vs, vs).then((rows) => {
      if (stale) return
      peekText = rows[0]?.text.replace(/\n/g, ' ') ?? 'Not in this translation.'
      peekLoaded = true
    })
    return () => {
      stale = true
    }
  })

  const placeEras = $derived(selectedPlace ? [...selectedPlace.periods].sort((a, b) => a - b) : [])
  const placeEvents = $derived.by(() => {
    if (!atlas || !selectedPlace) return []
    return (atlas.eventsAt.get(selectedPlace.id) ?? []).filter((e) => period < 0 || allEras || e.period === period)
  })
  const placeJourneys = $derived(atlas && selectedPlace ? atlas.journeysAt(selectedPlace.id) : [])
  const placeRefs = $derived.by(() => {
    if (!selectedPlace) return []
    const seen = new Set<number>()
    const out: number[] = []
    for (let i = 0; i < selectedPlace.refs.length; i++) {
      const r = selectedPlace.refs[i]
      if (period >= 0 && !allEras && selectedPlace.refPeriods[i] !== period) continue
      if (seen.has(r)) continue
      seen.add(r)
      out.push(r)
    }
    return out
  })
  const otherEraRefCount = $derived.by(() => {
    if (!selectedPlace || period < 0 || allEras) return 0
    return Math.max(0, new Set(selectedPlace.refs).size - placeRefs.length)
  })
  const groupedPlaceRefs = $derived.by(() => {
    const limit = everyVerse ? placeRefs.length : 60
    const byBook = new Map<number, number[]>()
    for (const r of placeRefs.slice(0, limit)) {
      const b = Math.floor(r / 1_000_000)
      let list = byBook.get(b)
      if (!list) {
        list = []
        byBook.set(b, list)
      }
      list.push(r)
    }
    return [...byBook.entries()].sort((a, b) => a[0] - b[0])
  })

  // --- Journey panel verse state ---
  let stopRef = $state<number | null>(null)
  let stopText = $state<string | null>(null)

  $effect(() => {
    const j = journey
    const idx = at
    // A land's verses open one at a time, when tapped.
    void landStage
    void landAt
    stopRef = j && idx >= 0 ? (j.named[idx]?.refs[0] ?? null) : null
  })

  // The stop's verse folds to three lines; [stopCut] when that hides some of it.
  let stopOpen = $state(false)
  let stopCut = $state(false)
  let stopEl = $state<HTMLSpanElement>()
  $effect(() => {
    void stopText
    const el = stopEl
    stopOpen = false
    if (!el) return
    tick().then(() => (stopCut = el.scrollHeight > el.clientHeight + 1))
  })

  $effect(() => {
    const r = stopRef
    const tid = reader.translation?.id ?? null
    stopText = null
    if (!r || !tid) return
    let stale = false
    const { book: b, chapter: c, verse: vs } = unpackRef(r)
    db.range(tid, b, c, vs, vs).then((rows) => {
      if (stale) return
      stopText = rows[0]?.text.replace(/\n/g, ' ') ?? 'Not in this translation.'
    })
    return () => {
      stale = true
    }
  })

  // --- Journey list grouped by era ---
  const foundJourneys = $derived(atlas ? findJourneys(atlas.journeys, { query: journeyQuery, period: journeyEra, kind: journeyKind, order: journeyOrder }) : [])
  /** By era: a group per era. Otherwise one list, each journey naming its era. */
  const groupedJourneys = $derived.by(() => {
    if (!atlas) return []
    if (journeyOrder !== 'era') return foundJourneys.length ? [[-1, foundJourneys] as [number, Journey[]]] : []
    const map = new Map<number, Journey[]>()
    for (const j of foundJourneys) {
      let list = map.get(j.period)
      if (!list) {
        list = []
        map.set(j.period, list)
      }
      list.push(j)
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0])
  })
  const journeyPills = $derived.by(() => {
    if (!atlas) return []
    const eras = [...new Set(atlas.journeys.map((j) => j.period))].sort((a, b) => a - b)
    const kinds: [JourneyKind, string, string][] = [['any', 'Everyone', 'Who'], ['person', 'Individuals', 'Individuals'], ['group', 'Groups', 'Groups'], ['army', 'Armies', 'Armies']]
    const orders: [JourneyOrder, string, string][] = [['era', 'By era', 'Sort'], ['az', 'A–Z', 'A–Z'], ['stops', 'Most stops', 'Most stops']]
    return [
      {
        key: 'era', title: 'Era', label: journeyEra >= 0 ? atlas.periods[journeyEra].title : 'Era', on: journeyEra >= 0,
        items: [{ label: 'All eras', checked: journeyEra < 0, run: () => { journeyEra = -1 } }, ...eras.map((e) => ({ label: atlas!.periods[e].title, checked: journeyEra === e, run: () => { journeyEra = e } }))] as FilterChoice[],
      },
      { key: 'kind', title: 'Who', label: kinds.find((k) => k[0] === journeyKind)![2], on: journeyKind !== 'any', items: kinds.map(([k, name]) => ({ label: name, checked: journeyKind === k, run: () => { journeyKind = k } })) as FilterChoice[] },
      { key: 'order', title: 'Sort by', label: orders.find((o) => o[0] === journeyOrder)![2], on: journeyOrder !== 'era', items: orders.map(([o, name]) => ({ label: name, checked: journeyOrder === o, run: () => { journeyOrder = o } })) as FilterChoice[] },
    ]
  })

  const LAND_KINDS = { tribes: Users, kingdom: Crown, empire: Landmark }

  /** "1020–700 BC", "5 maps": what a map of lands covers. */
  function landSpan(m: LandMap): string {
    const dates = m.stages.map((s) => s.date.replace(/^About /, '')).filter(Boolean)
    if (dates.length < 2) return m.text
    const [a, b] = [dates[0], dates[dates.length - 1]]
    const both = a.replace(/ BC$/, '')
    return `${a.endsWith(' BC') && b.endsWith(' BC') ? `${both}–${b}` : `${a} – ${b}`} · ${m.stages.length} maps`
  }

  function refLabel(ref: number): string {
    const { book: b, chapter: c, verse: vs } = unpackRef(ref)
    return reference(b, c, vs, vs)
  }

  function showAlternatives() {
    const p = selectedPlace
    if (!p || p.alternatives.length === 0) return
    alternatives = true
    sheetOpen = false
    const pts = p.alternatives.map((a) => ({ lon: a.lon, lat: a.lat }))
    if (p.located) pts.push({ lon: p.lon!, lat: p.lat! })
    const pad = 0.5
    fly(
      fitBounds(
        Math.min(...pts.map((x) => x.lon)) - pad,
        Math.min(...pts.map((x) => x.lat)) - pad,
        Math.max(...pts.map((x) => x.lon)) + pad,
        Math.max(...pts.map((x) => x.lat)) + pad,
        width,
        height,
        topInset,
        0,
        camera,
      ),
    )
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return
    if (query !== null) closeSearch()
    else if (journeyListOpen) journeySheet?.dismiss()
    else if (landListOpen) landSheet?.dismiss()
    else if (sheetOpen) placeSheet?.dismiss()
    else if (journey) closeJourney()
    else if (fromPlace) stopMeasuring()
    else if (landAt >= 0) landAt = -1
    else if (landMap) closeLands()
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#snippet refPreview()}
  {#if stopRef !== null}
    {@const { book: sb, chapter: sc, verse: sv } = unpackRef(stopRef)}
    <div class="journey-verse">
      {#if stopText}
        <!-- Three lines at first; tapping shows the whole verse (and tapping again folds it). -->
        <div class="verse-col">
          <button class="verse-tap" aria-expanded={stopOpen} onclick={() => (stopOpen = !stopOpen)}><span class="verse-preview reading" class:open={stopOpen} bind:this={stopEl}>{stopText}</span></button>
          {#if stopCut || stopOpen}<button class="more-btn pressable" onclick={() => (stopOpen = !stopOpen)}>{stopOpen ? 'Show less' : 'Show all'}</button>{/if}
        </div>
      {:else}
        <p class="verse-preview muted">Open {refLabel(stopRef)} in the reader</p>
      {/if}
      <button class="read-btn pressable" onclick={() => openVerse(sb, sc, sv)}>Read</button>
    </div>
  {/if}
{/snippet}

<div class="atlas">
  <div class="stage" bind:this={stageEl}>
    <canvas
      bind:this={canvasEl}
      class="map-canvas"
      aria-label="Map, {shown.length} place{shown.length === 1 ? '' : 's'}. Search lists them."
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUpOrCancel}
      onpointercancel={onPointerUpOrCancel}
    ></canvas>

    {#if loadError}
      <div class="status">{loadError}</div>
    {:else if !atlas || !geo}
      <div class="status">Loading atlas…</div>
    {/if}
  </div>

  <!-- Top iOS translucent navigation header + filter chips / search overlay -->
  <div class="chrome" bind:clientHeight={topInset}>
    <header class="topbar">
      {#if query === null}
        <div class="navrow">
          <button class="back pressable" onclick={() => nav.pop()}>
            <ChevronLeft size={30} strokeWidth={2.2} />
            <span>{backLabel}</span>
          </button>
          <div class="title">Atlas</div>
          <div class="actions">
            <button class="icon-btn pressable" aria-label="Search places" onclick={openSearch}>
              <Search size={20} strokeWidth={2.1} />
            </button>
            {#if atlas?.journeys.length}
              <button class="icon-btn pressable" aria-label="Journeys" onclick={openJourneyList}>
                <Route size={20} strokeWidth={2.1} />
              </button>
            {/if}
            {#if landMaps.length}
              <button class="icon-btn pressable" aria-label="Tribes, kingdoms and empires" onclick={() => (landListOpen = true)}>
                <Layers size={20} strokeWidth={2.1} />
              </button>
            {/if}
            {#if reader.hasMaps}
              <button
                class="icon-btn pressable"
                aria-label="Study Bible maps"
                onclick={() => nav.open({ kind: 'study', ref: null, start: 0, end: 0, place: { article: 'maps' } })}
              >
                <MapIcon size={20} strokeWidth={2.1} />
              </button>
            {/if}
          </div>
        </div>
      {:else}
        <div class="searchrow">
          <div class="searchbar">
            <Search size={17} strokeWidth={2.2} />
            <input
              bind:this={searchInput}
              bind:value={query}
              type="search"
              enterkeyhint="search"
              autocomplete="off"
              autocapitalize="off"
              placeholder="Search places"
              onkeydown={(e) => e.key === 'Enter' && searchInput?.blur()}
            />
            {#if query}
              <button class="clear" aria-label="Clear" onclick={() => (query = '')}>
                <X size={14} strokeWidth={3} />
              </button>
            {/if}
          </div>
          <button class="cancel pressable" onclick={closeSearch}>Cancel</button>
        </div>
      {/if}
    </header>

    {#if query !== null}
      <div class="results-card scroll" role="presentation" onpointerdown={(e) => e.stopPropagation()}>
        {#each landResults as r (`${r.map.id} ${r.stage} ${r.land}`)}
          {@const l = r.land >= 0 ? r.map.stages[r.stage].lands[r.land] : null}
          <button class="result-row row-press" onclick={() => openLands(r.map, r.stage, r.land)}>
            <span class="result-name">{l?.name ?? r.map.title}</span>
            <span class="result-sub">{l ? `Borders · ${r.map.title}` : landSpan(r.map)}</span>
          </button>
        {/each}
        {#if searchResults.length === 0 && landResults.length > 0}<span hidden></span>
        {:else if searchResults.length === 0}
          <div class="empty-search">
            {query.trim() === '' ? 'No places here.' : `No places called “${query.trim()}”.`}
          </div>
        {:else}
          {#each searchResults as p (p.id)}
            {@const sub = placeSubtitle(p)}
            <button
              class="result-row row-press"
              onclick={() => {
                const wasJourney = journey !== null
                query = null
                if (fromPlace) {
                  measureTo(p)
                  return
                }
                if (landMap && !shown.includes(p)) landsId = null
                if (journeyId !== null) {
                  journeyId = null
                  step = -1
                  panelHeight = 0
                }
                if (!shown.includes(p) || wasJourney) {
                  topicIds = null
                  chapterKey = 0
                  if (period >= 0 && !p.periods.has(period)) period = -1
                }
                selectPlace(p)
              }}
            >
              <span class="result-name">{p.name}</span>
              {#if sub}<span class="result-sub">{sub}</span>{/if}
            </button>
          {/each}
        {/if}
      </div>
    {:else if journey}
      <div class="chips-bar" role="presentation" onpointerdown={(e) => e.stopPropagation()}>
        <button class="chip active" onclick={closeJourney} aria-label="Close {journey.title}">
          <span>{journey.title}</span>
          <X size={15} strokeWidth={2.4} />
        </button>
      </div>
    {:else if fromPlace}
      <div class="chips-bar" role="presentation" onpointerdown={(e) => e.stopPropagation()}>
        <button class="chip active" onclick={stopMeasuring} aria-label="Stop measuring">
          <span>From {fromPlace.name}</span>
          <X size={15} strokeWidth={2.4} />
        </button>
      </div>
    {:else if landMap}
      <div class="chips-bar" role="presentation" onpointerdown={(e) => e.stopPropagation()}>
        <button class="chip active" onclick={closeLands} aria-label="Close {landMap.title}">
          <span>{landMap.title}</span>
          <X size={15} strokeWidth={2.4} />
        </button>
      </div>
    {:else if atlas}
      <div class="chips-bar" role="presentation" onpointerdown={(e) => e.stopPropagation()}>
        {#if topicIds?.length}
          <button
            class="chip active"
            onclick={() => {
              topicIds = null
              frame()
            }}
            aria-label="Clear topic filter"
          >
            <span>{topicTitle || 'Topic'}</span>
            <X size={15} strokeWidth={2.4} />
          </button>
        {:else if chapterKey > 0}
          <button
            class="chip active"
            onclick={() => {
              chapterKey = 0
              frame()
            }}
            aria-label="Clear chapter filter"
          >
            <span>{label(Math.floor(chapterKey / 1000), chapterKey % 1000)}</span>
            <X size={15} strokeWidth={2.4} />
          </button>
        {/if}
        {#each chapterJourneys as j (j.id)}
          <button
            class="chip journey-chip"
            onclick={() => {
              const firstStop = j.named.findIndex((s) => s.refs.some((r) => Math.floor(r / 1000) === chapterKey))
              openJourney(j, firstStop)
            }}
          >
            <Route size={15} strokeWidth={2.1} />
            <span>{j.title}</span>
          </button>
        {/each}
        {#each chapterLands as l (l.map.id)}
          <button class="chip journey-chip" onclick={() => openLands(l.map, l.stage)}>
            <Layers size={15} strokeWidth={2.1} />
            <span>{l.map.title}</span>
          </button>
        {/each}
        <button
          class="chip"
          class:active={!topicIds?.length && chapterKey === 0 && period < 0}
          onclick={() => {
            topicIds = null
            chapterKey = 0
            period = -1
            frame()
          }}
        >
          All
        </button>
        {#each atlas.periods as pd, i (pd.id)}
          <button
            class="chip"
            class:active={!topicIds?.length && chapterKey === 0 && period === i}
            onclick={() => {
              topicIds = null
              chapterKey = 0
              period = period === i ? -1 : i
              frame()
            }}
          >
            {pd.title}
          </button>
          {#if period === i && !topicIds?.length && chapterKey === 0}
            {#each eraLands as m (m.id)}
              <button class="chip journey-chip" onclick={() => openLands(m)}>
                <Layers size={15} strokeWidth={2.1} />
                <span>{m.title}</span>
              </button>
            {/each}
          {/if}
        {/each}
      </div>
    {/if}
  </div>

  <!-- Journey bottom card with stepper -->
  {#if journey && query === null && atlas}
    {@const n = journey.named.length}
    {@const activeStop = at >= 0 ? journey.named[at] : null}
    <div class="journey-wrap" role="presentation" bind:clientHeight={panelHeight} onpointerdown={(e) => e.stopPropagation()}>
      <div class="journey-card">
        <div class="journey-head">
          <div class="journey-titles">
            <h2>{journey.title}</h2>
            <p class="journey-meta">
              {[journey.who || null, atlas.periods[journey.period]?.title ?? null, geo && at < 0 ? journeyLabel(legs(geo, journey), units) : null, journey.uncertain ? 'Route uncertain' : null]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <button class="close-btn pressable" aria-label="Close the journey" onclick={closeJourney}>
            <X size={18} strokeWidth={2.4} />
          </button>
        </div>

        <div class="journey-body">
          {#if at < 0}
            <p class="journey-summary">{journey.summary}</p>
          {:else if activeStop}
            <div class="stop-name">{activeStop.place.name}</div>
            {#if at > 0 && geo}
              {@const leg = legLabel(legs(geo, journey)[at - 1], journey.named[at - 1].place.name, units)}
              {#if leg}<p class="leg">{leg}</p>{/if}
            {/if}
            {#if activeStop.refs.length > 0}
              <div class="ref-pills">
                {#each activeStop.refs as r (r)}
                  <button
                    class="ref-pill"
                    class:on={r === stopRef}
                    disabled={activeStop.refs.length <= 1 && r === stopRef}
                    onclick={() => (stopRef = r)}
                  >
                    {refLabel(r)}
                  </button>
                {/each}
              </div>
            {/if}
            {@render refPreview()}
          {/if}
        </div>

        <div class="stepper">
          <button
            class="step-btn secondary-btn pressable"
            disabled={at < 0}
            aria-label={at === 0 ? 'The whole route' : 'Previous stop'}
            onclick={() => (step = at - 1)}
          >
            <ArrowLeft size={19} strokeWidth={2.2} />
          </button>
          <span class="step-label">{at < 0 ? `${n} stops` : `Stop ${at + 1} of ${n}`}</span>
          {#if at < n - 1}
            <button
              class="step-btn primary-btn pressable"
              aria-label={at < 0 ? 'Start' : 'Next stop'}
              onclick={() => (step = at + 1)}
            >
              <ArrowRight size={19} strokeWidth={2.2} />
            </button>
          {:else}
            <button
              class="step-btn secondary-btn pressable"
              aria-label="The whole route"
              onclick={() => (step = -1)}
            >
              <Route size={19} strokeWidth={2.2} />
            </button>
          {/if}
        </div>
      </div>
    </div>
  {:else if fromPlace && query === null}
    <div class="journey-wrap" role="presentation" bind:clientHeight={panelHeight} onpointerdown={(e) => e.stopPropagation()}>
      <div class="journey-card">
        <div class="journey-head">
          <div class="journey-titles">
            <h2>{toPlace ? `${fromPlace.name} to ${toPlace.name}` : `From ${fromPlace.name}`}</h2>
            {#if apart}
              {@const text = apartLabel(apart, units)}
              <p class="apart">{text.line}</p>
              <p class="journey-meta">{text.note}</p>
            {:else}
              <p class="journey-meta">Tap a place on the map, or search for one.</p>
            {/if}
          </div>
          <button class="close-btn pressable" aria-label="Stop measuring" onclick={stopMeasuring}>
            <X size={18} strokeWidth={2.4} />
          </button>
        </div>
        <button class="read-btn pressable wide" onclick={openSearch}>{toPlace ? 'Another place' : 'Search'}</button>
      </div>
    </div>
  {:else if landMap && landStage && query === null}
    {@const refs = land ? land.refs : landStage.refs}
    <div class="journey-wrap" role="presentation" bind:clientHeight={panelHeight} onpointerdown={(e) => e.stopPropagation()}>
      <div class="journey-card">
        <div class="journey-head">
          <div class="journey-titles">
            {#if land}
              <h2 style:color={colors ? landColor(land, colors) : undefined}>{land.name}</h2>
              <p class="journey-meta">{landMap.kind === 'tribes' ? landMap.title : [landStage.date, landStage.name].filter(Boolean).join(' · ')}</p>
            {:else}
              <h2>{landStage.name}</h2>
              <p class="journey-meta">{[landStage.date, 'Borders approximate'].filter(Boolean).join(' · ')}</p>
            {/if}
          </div>
          <button class="close-btn pressable" aria-label={land ? `Close ${land.name}` : `Close ${landMap.title}`} onclick={() => (land ? (landAt = -1) : closeLands())}>
            <X size={18} strokeWidth={2.4} />
          </button>
        </div>
        <div class="land-body">
          {#if !land || land.about}<p class="journey-summary">{land ? land.about : landStage.text}</p>{/if}
          {#if refs.length > 0}
            <div class="ref-pills">
              {#each refs as r (r)}
                <button class="ref-pill" class:on={r === stopRef} onclick={() => (stopRef = r === stopRef ? null : r)}>{refLabel(r)}</button>
              {/each}
            </div>
          {/if}
          {@render refPreview()}
          {#if land?.person}
            <button class="text-action pressable" onclick={() => nav.push({ kind: 'family', person: land!.person! })}>{land.name}’s family tree</button>
          {/if}
        </div>
        {#if landMap.stages.length > 1}
          {@const n = landMap.stages.length}
          <div class="stepper">
            <button class="step-btn secondary-btn pressable" disabled={stageAt <= 0} aria-label="Earlier" onclick={() => toStage(stageAt - 1)}>
              <ArrowLeft size={19} strokeWidth={2.2} />
            </button>
            <span class="step-label">{stageAt + 1} of {n}</span>
            <button class="step-btn pressable {stageAt < n - 1 ? 'primary-btn' : 'secondary-btn'}" disabled={stageAt >= n - 1} aria-label="Later" onclick={() => toStage(stageAt + 1)}>
              <ArrowRight size={19} strokeWidth={2.2} />
            </button>
          </div>
        {/if}
      </div>
    </div>
  {/if}
  <div class="safe-probe" bind:clientHeight={safeBottom}></div>
</div>

<!-- Place details sheet (undimmed so the selected pin stays bright above it) -->
{#if selectedPlace && atlas && sheetOpen && !journey}
  <Sheet bind:this={placeSheet} onclose={() => (sheetOpen = false)} dim={false} maxHeight="62vh">
    {#snippet header()}
      <div class="sheet-head">
        <h2>{selectedPlace.name}</h2>
        <button class="close-btn pressable" aria-label="Close" onclick={() => placeSheet?.dismiss()}>
          <X size={17} strokeWidth={2.5} />
        </button>
      </div>
    {/snippet}

    <div class="place-body">
      <div class="place-intro">
        {#if selectedPlace.aka.length > 0}
          <p class="sub-line">Also {selectedPlace.aka.join(', ')}</p>
        {/if}
        {#if placeSubtitle(selectedPlace)}
          <p class="sub-line">{placeSubtitle(selectedPlace)}</p>
        {/if}
        {#if selectedPlace.alternatives.length > 0}
          <button class="text-action pressable" onclick={showAlternatives}>
            Show {selectedPlace.alternatives.length} other proposed site{selectedPlace.alternatives.length > 1 ? 's' : ''}
          </button>
        {/if}
      </div>

      {#if selectedPlace.located}
        <button class="measure pressable" onclick={() => measureFrom(selectedPlace)}><Ruler size={17} strokeWidth={2.1} />Measure from here</button>
      {/if}

      {#if placeEras.length > 1}
        <div class="era-wrap">
          {#each placeEras as idx (idx)}
            <button
              class="era-pill"
              class:on={period === idx}
              onclick={() => {
                chapterKey = 0
                period = period === idx ? -1 : idx
                frame()
              }}
            >
              {atlas.periods[idx].title}
            </button>
          {/each}
        </div>
      {/if}

      {#if placeEvents.length > 0}
        <section class="section">
          <h3>Events</h3>
          <div class="card-group">
            {#each placeEvents as ev (ev.id)}
              {@const first = ev.refs[0]}
              {#if first}
                {@const isPeek = peek?.key === ev.id && peek.ref === first}
                <div class="event-item">
                  <button
                    class="event-row row-press"
                    onclick={() => (peek = isPeek ? null : { key: ev.id, ref: first })}
                  >
                    <span class="event-title">{ev.title}</span>
                    <span class="event-ref">{refLabel(first)}</span>
                  </button>
                  {#if isPeek && peekLoaded}
                    {@const { book: eb, chapter: ec, verse: evs } = unpackRef(first)}
                    <div class="peek-box">
                      {#if peekText}<p class="peek-text reading">{peekText}</p>{/if}
                      <button class="open-ref pressable" onclick={() => openVerse(eb, ec, evs)}>
                        Open {refLabel(first)}
                      </button>
                    </div>
                  {/if}
                </div>
              {/if}
            {/each}
          </div>
        </section>
      {/if}

      {#if placeJourneys.length > 0}
        <section class="section">
          <h3>Journeys</h3>
          <div class="card-group">
            {#each placeJourneys as item (item.journey.id)}
              <button class="j-row row-press" onclick={() => openJourney(item.journey, item.stopIndex)}>
                <span class="j-icon">
                  {#if item.journey.kind === 'person'}
                    <User size={19} strokeWidth={2} />
                  {:else if item.journey.kind === 'army'}
                    <Shield size={19} strokeWidth={2} />
                  {:else}
                    <Users size={19} strokeWidth={2} />
                  {/if}
                </span>
                <span class="j-title">{item.journey.title}</span>
                <span class="j-era">{atlas.periods[item.journey.period]?.title ?? ''}</span>
                <ChevronRight size={17} strokeWidth={2.3} class="chev" />
              </button>
            {/each}
          </div>
        </section>
      {/if}

      {#if placeRefs.length > 0}
        <section class="section">
          <h3>{placeRefs.length === 1 ? '1 verse' : `${placeRefs.length} verses`}</h3>
          <div class="verses-list">
            {#each groupedPlaceRefs as [b, list] (b)}
              {@const activePeek = list.find((r) => peek?.key === 'verse' && peek.ref === r)}
              <div class="book-block">
                <div class="book-title">{bookName(b)}</div>
                <div class="ref-pills">
                  {#each list as r (r)}
                    {@const { chapter: ch, verse: vs } = unpackRef(r)}
                    {@const on = peek?.key === 'verse' && peek.ref === r}
                    <button
                      class="ref-pill"
                      class:on
                      onclick={() => (peek = on ? null : { key: 'verse', ref: r })}
                    >
                      {ch === 0 ? `Prologue ${vs}` : `${ch}:${vs}`}
                    </button>
                  {/each}
                </div>
                {#if activePeek !== undefined && peekLoaded}
                  {@const { book: pb, chapter: pc, verse: pv } = unpackRef(activePeek)}
                  <div class="peek-box">
                    {#if peekText}<p class="peek-text reading">{peekText}</p>{/if}
                    <button class="open-ref pressable" onclick={() => openVerse(pb, pc, pv)}>
                      Open {refLabel(activePeek)}
                    </button>
                  </div>
                {/if}
              </div>
            {/each}
          </div>
          {#if !everyVerse && placeRefs.length > 60}
            <button class="text-action pressable" onclick={() => (everyVerse = true)}>
              Show all {placeRefs.length}
            </button>
          {/if}
        </section>
      {/if}

      {#if otherEraRefCount > 0}
        <button class="text-action pressable" onclick={() => (allEras = true)}>
          Show the other {otherEraRefCount} in every era
        </button>
      {/if}

      {#if placeRefs.length === 0 && placeEvents.length === 0}
        <p class="sub-line">Nothing mentions it in this era.</p>
      {/if}
    </div>
  </Sheet>
{/if}

<!-- Journeys list sheet -->
{#if journeyListOpen && atlas}
  <Sheet bind:this={journeySheet} onclose={() => (journeyListOpen = false)} maxHeight="84vh">
    {#snippet header()}
      <div class="sheet-head">
        <h2>Journeys</h2>
        <button class="close-btn pressable" aria-label="Close" onclick={() => journeySheet?.dismiss()}>
          <X size={17} strokeWidth={2.5} />
        </button>
      </div>
      <p class="sheet-sub">People, peoples and armies on the move, traced stop by stop.</p>
      <div class="jl-search">
        <div class="searchbar">
          <Search size={17} strokeWidth={2.2} />
          <input bind:value={journeyQuery} type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" placeholder="Journeys, people, places" onkeydown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
          {#if journeyQuery}<button class="clear" aria-label="Clear" onclick={() => (journeyQuery = '')}><X size={14} strokeWidth={3} /></button>{/if}
        </div>
      </div>
      <div class="jl-filters" role="group" aria-label="Journey filters" use:edgeFade>
        {#each journeyPills as p (p.key)}<FilterDropdown label={p.label} title={p.title} on={p.on} items={p.items} />{/each}
      </div>
    {/snippet}

    <div class="journeys-body">
      {#each groupedJourneys as [pIdx, list] (pIdx)}
        <Group header={pIdx >= 0 ? atlas.periods[pIdx].title : `${list.length} ${list.length === 1 ? 'journey' : 'journeys'}`}>
          {#each list as j (j.id)}
            <Row
              title={j.title}
              subtitle={[j.who || null, `${j.named.length} stops`, pIdx < 0 ? atlas.periods[j.period].title : null].filter(Boolean).join(' · ')}
              chevron
              onclick={() => openJourney(j)}
            >
              {#snippet leading()}
                {#if j.kind === 'person'}
                  <User size={20} strokeWidth={2} />
                {:else if j.kind === 'army'}
                  <Shield size={20} strokeWidth={2} />
                {:else}
                  <Users size={20} strokeWidth={2} />
                {/if}
              {/snippet}
            </Row>
          {/each}
        </Group>
      {:else}
        <p class="jl-none">No journeys match.</p>
      {/each}
    </div>
  </Sheet>
{/if}

<!-- Tribes, kingdoms and empires -->
{#if landListOpen}
  <Sheet bind:this={landSheet} onclose={() => (landListOpen = false)} maxHeight="84vh">
    {#snippet header()}
      <div class="sheet-head">
        <h2>Tribes, kingdoms, empires</h2>
        <button class="close-btn pressable" aria-label="Close" onclick={() => landSheet?.dismiss()}>
          <X size={17} strokeWidth={2.5} />
        </button>
      </div>
      <p class="sheet-sub">Who held which land, and when. Borders are approximate.</p>
    {/snippet}
    <div class="journeys-body">
      {#each [['Israel', landMaps.filter((m) => m.kind !== 'empire')], ['Empires', landMaps.filter((m) => m.kind === 'empire')]] as const as [name, list] (name)}
        <Group header={name}>
          {#each list as m (m.id)}
            {@const Icon = LAND_KINDS[m.kind]}
            <Row title={m.title} subtitle={landSpan(m)} chevron onclick={() => openLands(m)}>
              {#snippet leading()}<Icon size={20} strokeWidth={2} />{/snippet}
            </Row>
          {/each}
        </Group>
      {/each}
    </div>
  </Sheet>
{/if}

<style>
  .atlas {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: var(--bg);
    touch-action: none;
  }

  .stage {
    position: absolute;
    inset: 0;
    touch-action: none;
  }

  .map-canvas {
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }

  .status {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font: var(--t-subhead);
    color: var(--label-2);
    pointer-events: none;
  }

  .safe-probe { position: absolute; bottom: 0; left: 0; width: 0; height: var(--safe-bottom); visibility: hidden; }
  .leg, .apart { margin: -2px 0 2px; font: var(--t-footnote); color: var(--label-2); }
  .apart { margin: 4px 0 0; font: var(--t-body); color: var(--label); }
  .land-body { display: flex; flex-direction: column; align-items: stretch; gap: 8px; }
  .wide { width: 100%; }
  .measure {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 8px 14px;
    border-radius: 10px;
    background: var(--fill-3);
    color: var(--tint);
    font: 600 15px/20px var(--font-ui);
  }

  /* Top chrome */
  .chrome {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 15;
    pointer-events: none;
  }

  .topbar {
    pointer-events: auto;
    padding-top: var(--safe-top);
    background: var(--bar);
    -webkit-backdrop-filter: saturate(180%) blur(20px);
    backdrop-filter: saturate(180%) blur(20px);
    box-shadow: 0 0.5px 0 var(--separator);
  }

  .navrow {
    position: relative;
    display: flex;
    align-items: center;
    height: 44px;
    padding: 0 6px 0 2px;
  }

  .back {
    display: flex;
    align-items: center;
    color: var(--tint);
    font: var(--t-body);
    height: 44px;
    padding-right: 8px;
    margin-left: -4px;
  }

  .back span {
    margin-left: -4px;
    max-width: 96px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .title {
    position: absolute;
    left: 112px;
    right: 112px;
    text-align: center;
    font: var(--t-headline);
    pointer-events: none;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    color: var(--tint);
  }

  .icon-btn {
    display: grid;
    place-items: center;
    width: 40px;
    height: 44px;
    color: var(--tint);
  }

  /* Inline iOS search bar */
  .searchrow {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 3px 14px 6px;
  }

  .searchbar {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 10px;
    border-radius: 10px;
    background: var(--fill-3);
    color: var(--label-2);
  }

  .searchbar input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    font: var(--t-body);
    color: var(--label);
    -webkit-appearance: none;
    appearance: none;
  }

  .searchbar input::-webkit-search-cancel-button {
    display: none;
  }

  .clear {
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--label-3);
    color: var(--bg);
  }

  .cancel {
    font: var(--t-body);
    color: var(--tint);
    min-height: 36px;
  }

  .results-card {
    pointer-events: auto;
    margin: 8px 12px 0;
    max-height: min(400px, 54vh);
    background: var(--bg-elevated);
    border-radius: var(--r-card);
    box-shadow: 0 0 0 0.5px var(--separator), var(--shadow);
    touch-action: pan-y;
  }

  .empty-search {
    padding: 18px 16px;
    font: var(--t-subhead);
    color: var(--label-2);
  }

  .result-row {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    text-align: left;
    padding: 11px 16px;
  }

  .result-row + .result-row::before {
    content: '';
    position: absolute;
    top: 0;
    left: 16px;
    right: 0;
    height: 0.5px;
    background: var(--separator);
  }

  .result-name {
    font: var(--t-body);
    color: var(--label);
  }

  .result-sub {
    font: var(--t-footnote);
    color: var(--label-2);
  }

  /* Filter chips strip */
  .chips-bar {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 8px 12px;
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    touch-action: pan-x;
  }

  .chips-bar::-webkit-scrollbar {
    display: none;
  }

  .chip {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 32px;
    padding: 0 12px;
    border-radius: 16px;
    font: 500 13px/18px var(--font-ui);
    color: var(--label);
    background: var(--bar);
    -webkit-backdrop-filter: saturate(180%) blur(16px);
    backdrop-filter: saturate(180%) blur(16px);
    box-shadow: 0 0 0 0.5px var(--separator), 0 2px 8px rgba(0, 0, 0, 0.08);
    white-space: nowrap;
  }

  .chip.journey-chip {
    color: var(--tint);
  }

  .chip.active {
    background: var(--tint-fill);
    color: #ffffff;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.16);
  }

  /* Journey floating panel */
  .journey-wrap {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 20;
    padding: 0 12px calc(var(--safe-bottom) + 12px);
    pointer-events: none;
  }

  .journey-card {
    pointer-events: auto;
    max-width: 600px;
    margin: 0 auto;
    padding: 14px 16px 12px;
    border-radius: 20px;
    background: var(--bg-elevated);
    box-shadow: 0 0 0 0.5px var(--separator), var(--shadow);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .journey-head {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }

  .journey-titles {
    flex: 1;
    min-width: 0;
  }

  .journey-titles h2 {
    margin: 0;
    font: var(--t-title3);
  }

  .journey-meta {
    margin: 2px 0 0;
    font: var(--t-footnote);
    color: var(--label-2);
  }

  .close-btn {
    flex: none;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--fill-2);
    color: var(--label-2);
  }

  .journey-body {
    min-height: 68px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .journey-summary {
    margin: 0;
    font: var(--t-subhead);
    color: var(--label);
    display: -webkit-box;
    -webkit-line-clamp: 5;
    line-clamp: 5;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .stop-name {
    font: var(--t-headline);
  }

  .journey-verse {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 2px;
  }

  .verse-col {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
  }
  .verse-preview.open {
    display: block;
    -webkit-line-clamp: unset;
    line-clamp: unset;
    overflow: visible;
  }
  .verse-tap { display: block; width: 100%; padding: 0; text-align: left; color: inherit; }
  .more-btn {
    padding: 2px 0 2px 13px;
    font: 600 14px/18px var(--font-ui);
    color: var(--tint);
  }
  .verse-preview {
    flex: 1;
    margin: 0;
    padding-left: 11px;
    border-left: 2px solid var(--separator-opaque);
    font-size: 15px;
    line-height: 1.42;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .verse-preview.muted {
    font: var(--t-footnote);
    color: var(--label-2);
  }

  .read-btn {
    flex: none;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--fill-3);
    color: var(--tint);
    font: 600 15px/20px var(--font-ui);
  }

  .stepper {
    display: flex;
    align-items: center;
    gap: 12px;
    padding-top: 2px;
  }

  .step-label {
    flex: 1;
    text-align: center;
    font: 500 13px/18px var(--font-ui);
    color: var(--label-2);
  }

  .step-btn {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
  }

  .primary-btn {
    background: var(--tint-fill);
    color: #ffffff;
  }

  .secondary-btn {
    background: var(--fill-2);
    color: var(--label);
  }

  /* Sheets */
  .sheet-head {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 4px 16px 10px;
  }

  .sheet-head h2 {
    flex: 1;
    margin: 0;
    font: var(--t-title2);
    min-width: 0;
  }

  .sheet-sub {
    margin: -4px 16px 12px;
    font: var(--t-subhead);
    color: var(--label-2);
  }


  .place-body {
    padding: 0 16px 28px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .place-intro {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .sub-line {
    margin: 0;
    font: var(--t-subhead);
    color: var(--label-2);
  }

  .text-action {
    align-self: flex-start;
    margin-top: 4px;
    font: 500 15px/20px var(--font-ui);
    color: var(--tint);
    padding: 4px 0;
  }

  .era-wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }

  .era-pill {
    padding: 6px 12px;
    border-radius: 15px;
    font: 500 13px/18px var(--font-ui);
    background: var(--fill-3);
    color: var(--label);
  }

  .era-pill.on {
    background: var(--tint-fill);
    color: #ffffff;
  }

  .section {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .section h3 {
    margin: 0 4px;
    font: var(--t-footnote);
    text-transform: uppercase;
    letter-spacing: 0.02em;
    color: var(--tint);
  }

  .card-group {
    background: var(--cell);
    border-radius: var(--r-group);
    overflow: hidden;
  }

  .event-item {
    position: relative;
  }

  .event-item + .event-item::before,
  .j-row + .j-row::before {
    content: '';
    position: absolute;
    top: 0;
    left: 14px;
    right: 0;
    height: 0.5px;
    background: var(--separator);
  }

  .event-row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    text-align: left;
    padding: 11px 14px;
  }

  .event-title {
    flex: 1;
    font: var(--t-subhead);
    color: var(--label);
  }

  .event-ref {
    flex: none;
    font: 500 13px/18px var(--font-ui);
    color: var(--tint);
  }

  .j-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    text-align: left;
    padding: 11px 14px;
  }

  .j-icon {
    display: grid;
    place-items: center;
    color: var(--label-2);
    flex: none;
  }

  .j-title {
    flex: 1;
    font: var(--t-subhead);
    color: var(--label);
  }

  .j-era {
    font: var(--t-footnote);
    color: var(--label-2);
  }

  .verses-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 12px 14px;
    background: var(--cell);
    border-radius: var(--r-group);
  }

  .book-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .book-title {
    font: 600 14px/19px var(--font-ui);
    color: var(--label);
  }

  .ref-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .ref-pill {
    padding: 5px 9px;
    border-radius: 8px;
    font: 500 14px/18px var(--font-ui);
    color: var(--tint);
    background: var(--fill-3);
  }

  .ref-pill.on {
    background: var(--tint-fill);
    color: #ffffff;
  }

  .ref-pill:disabled {
    opacity: 1;
  }

  .peek-box {
    padding: 8px 14px 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .book-block .peek-box {
    padding: 6px 0 2px;
  }

  .peek-text {
    margin: 0;
    padding-left: 12px;
    border-left: 2px solid var(--separator-opaque);
    font-size: 16px;
    line-height: 1.45;
  }

  .open-ref {
    align-self: flex-end;
    font: 600 14px/18px var(--font-ui);
    color: var(--tint);
    padding: 4px 2px;
  }

  .journeys-body {
    padding: 4px 0 24px;
  }
  .jl-search { padding: 0 16px 10px; }
  .jl-filters { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; padding: 0 16px 12px; }
  .jl-filters::-webkit-scrollbar { display: none; }
  .jl-none { font: var(--t-subhead); color: var(--label-2); text-align: center; margin: 32px 16px; }
</style>
