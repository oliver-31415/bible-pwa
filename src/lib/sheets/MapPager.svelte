<script lang="ts">
  // The study Bible's maps, one per page: swipe or use the arrows, "9 of 14" between them. Pinch or double-tap to
  // zoom; zoomed in, one finger pans (only as far as the map's edges) instead of changing map. In dark mode a slight
  // warm dim keeps a bright printed map from glaring.
  import { ChevronLeft, ChevronRight } from '@lucide/svelte'
  import { db } from '../db/client.svelte'
  import type { Article } from '../types'

  let { maps, index = $bindable(0) }: { maps: Article[]; index?: number } = $props()

  let urls = $state<Record<string, string>>({})
  // Maps are several megabytes each once decoded; let them go with the sheet.
  $effect(() => () => Object.values(urls).forEach((u) => URL.revokeObjectURL(u)))
  $effect(() => {
    for (const i of [index - 1, index, index + 1]) {
      const m = maps[i]
      if (!m || urls[m.anchor]) continue
      db.mapImage(m.anchor).then((img) => {
        if (img) urls = { ...urls, [m.anchor]: URL.createObjectURL(new Blob([img.data as BlobPart], { type: img.type })) }
      })
    }
  })

  let box = $state({ w: 0, h: 0 })
  let scale = $state(1)
  let ox = $state(0)
  let oy = $state(0)
  let swipe = $state(0)
  let settling = $state(false)

  const pointers = new Map<number, { x: number; y: number }>()
  let pinch: { d: number; scale: number } | null = null
  let lastTap = 0

  function clamp() {
    const mx = (box.w * (scale - 1)) / 2
    const my = (box.h * (scale - 1)) / 2
    ox = Math.max(-mx, Math.min(mx, ox))
    oy = Math.max(-my, Math.min(my, oy))
  }

  function down(e: PointerEvent) {
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), scale }
    }
    if (pointers.size === 1) {
      const now = e.timeStamp
      if (now - lastTap < 300) {
        scale = scale > 1 ? 1 : 2.5
        ox = oy = 0
      }
      lastTap = now
    }
  }

  function move(e: PointerEvent) {
    const prev = pointers.get(e.pointerId)
    if (!prev) return
    const p = { x: e.clientX, y: e.clientY }
    pointers.set(e.pointerId, p)
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      scale = Math.max(1, Math.min(5, (pinch.scale * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d))
      clamp()
    } else if (pointers.size === 1) {
      if (scale > 1) {
        ox += p.x - prev.x
        oy += p.y - prev.y
        clamp()
      } else swipe += p.x - prev.x
    }
  }

  function up(e: PointerEvent) {
    pointers.delete(e.pointerId)
    if (pointers.size < 2) pinch = null
    if (scale <= 1.02) {
      scale = 1
      ox = oy = 0
    }
    if (pointers.size === 0 && swipe !== 0) {
      const dir = swipe < -box.w * 0.2 ? 1 : swipe > box.w * 0.2 ? -1 : 0
      go(dir)
    }
  }

  function go(dir: number) {
    const next = index + dir
    settling = true
    if (dir !== 0 && next >= 0 && next < maps.length) {
      swipe = -dir * box.w
      setTimeout(() => {
        settling = false
        swipe = 0
        index = next
        scale = 1
        ox = oy = 0
      }, 280)
    } else {
      swipe = 0
      setTimeout(() => (settling = false), 280)
    }
  }
</script>

<div class="pager" data-no-sheet-drag bind:clientWidth={box.w} bind:clientHeight={box.h}>
  <div class="strip" class:settling style:transform="translateX({swipe}px)">
    {#each [index - 1, index, index + 1] as i (i)}
      {#if maps[i]}
        <div class="page" style:transform="translateX({(i - index) * 100}%)">
          {#if urls[maps[i].anchor]}
            <img
              src={urls[maps[i].anchor]}
              alt={maps[i].title}
              draggable="false"
              style:transform={i === index ? `translate(${ox}px, ${oy}px) scale(${scale})` : undefined}
              onpointerdown={i === index ? down : undefined}
              onpointermove={i === index ? move : undefined}
              onpointerup={i === index ? up : undefined}
              onpointercancel={i === index ? up : undefined}
            />
          {/if}
        </div>
      {/if}
    {/each}
  </div>
</div>
<div class="controls">
  <button class="pressable" aria-label="Previous map" disabled={index === 0} onclick={() => go(-1)}><ChevronLeft size={24} strokeWidth={2.2} /></button>
  <span>{index + 1} of {maps.length}</span>
  <button class="pressable" aria-label="Next map" disabled={index >= maps.length - 1} onclick={() => go(1)}><ChevronRight size={24} strokeWidth={2.2} /></button>
</div>

<style>
  /* As tall as a portrait map at the sheet's full width, within the screen. */
  .pager { position: relative; overflow: hidden; border-radius: 12px; width: 100%; height: min(70vh, calc((100vw - 40px) * 1.5)); }
  /* Landscape: leave room for the title and the "9 of 14" row. */
  @media (orientation: landscape) { .pager { height: calc(100vh - 170px); } }
  .strip { position: absolute; inset: 0; }
  .strip.settling { transition: transform 0.28s var(--ease-ios); }
  .page { position: absolute; inset: 0; display: grid; place-items: center; overflow: hidden; border-radius: 12px; }
  img { width: 100%; height: 100%; object-fit: contain; touch-action: none; user-select: none; -webkit-user-select: none; transform-origin: center; }
  :global([data-theme='dark']) img { filter: brightness(0.84) sepia(0.06); }
  .controls { display: flex; align-items: center; justify-content: center; gap: 12px; margin-top: 10px; color: var(--label-2); font: var(--t-subhead); }
  .controls button { display: grid; place-items: center; width: 44px; height: 44px; color: var(--tint); }
</style>
