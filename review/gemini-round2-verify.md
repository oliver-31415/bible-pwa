# Round 2 Verification — Bible PWA (iOS)

Verified `git diff 3866166..0e33073 -- src vite.config.ts` against `review/gemini-round2.md`, `review/claude-agent-round2.md`, and `review/claude-response-round2.md`. `npx vitest run` and `npm run build` both pass (23 precache entries, duplicates gone).

Checked and clean: `nav.push` / `nav.home` closing sheets (including `Sheet`'s timer/dimmed cleanup on unmount), `Menu`'s synchronous `item.run()` across all 6 callers, `Row`'s `.hit` button eliminating the nested `<button>` in Settings, `--tint-fill` contrast (`4.82:1`), `Navigator` / `StudySheet` back labels, and `Empty`.

---

## Findings (10 items, worst first)

### 1. `keyboard.ts` breaks `--kb` and scroll-into-view on iOS Safari
- **Location:** `src/lib/keyboard.ts:11-20`
- **Priority:** Must
- **Bug:**
  1. `const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)` subtracts `vv.offsetTop`: when iOS pans the visual viewport (`vv.offsetTop > 0`), `--kb` shrinks (all the way to `0px` if iOS pans the full keyboard height), dropping sheets behind the keyboard and disabling both `if (kb > 0 ...)` guards.
  2. Because `html, body { height: 100%; overflow: hidden }`, iOS pans `vv.offsetTop` while `window.scrollY` stays `0`, so `if (kb > 0 && window.scrollY > 0) window.scrollTo(0, 0)` never runs. Conversely, calling `field.scrollIntoView()` right after `scrollTo(0, 0)` pans the visual viewport *again* on iOS Safari.
  3. When `primeKeyboard()` runs (`Reader` Search/Annotate, `TopicScreen` Add Verse, `Library` New Note), `#keyboard-primer` (an `<input>`) is focused as the keyboard rises. `if (kb > 0 && !up)` matches `#keyboard-primer`, sets `up = true`, and never runs again once the real `<textarea>` / `<input>` mounts (e.g. after `AnnotateSheet`'s async DB load) or when switching fields while the keyboard stays up.
- **Exact fix:**
  1. Compute `const kb = Math.max(0, window.innerHeight - vv.height)`.
  2. Reset pan when `kb > 0 && (window.scrollY > 0 || vv.offsetTop > 0)` via `window.scrollTo(0, 0)`.
  3. Ignore `#keyboard-primer`, and instead of `scrollIntoView()` (which pans the window), scroll only `field.closest('.scroll')`'s `scrollTop` so `field.getBoundingClientRect().bottom` clears `vv.height - 12` — both when `kb` grows/settles and on `focusin` while `kb > 0`.

### 2. Tall top-bar menus flip upward with negative `max-height` and render off-screen
- **Location:** `src/lib/ui/Menu.svelte:30-33`
- **Priority:** Must
- **Bug:** `const up = r.bottom + 6 + items.length * 45 > innerHeight - 16` flips the menu upward whenever it doesn't fit below, without checking whether there is actually more room above than below. For a top-bar menu in landscape (`r.top ≈ 2–4px`, `innerHeight ≈ 375–390px`, e.g. 8+ Bibles or a slightly scrolled `SearchScreen` scope menu), `up` becomes `true`, `bottom` places the menu above the top edge of the viewport, and `room = r.top - 22` is negative (`-18px`), making the menu invisible and unreachable.
- **Exact fix:**
  ```ts
  const below = innerHeight - r.bottom
  const above = r.top
  const up = below < items.length * 45 + 22 && above > below
  const room = Math.max(120, (up ? above : below) - 22)
  pos = {
    top: r.bottom + 6,
    bottom: innerHeight - r.top + 6,
    left: Math.max(12, Math.min(r.left, innerWidth - 262)),
    right: Math.max(12, Math.min(innerWidth - r.right, innerWidth - 262)),
    up,
    room,
  }
  ```

### 3. Decline #2 is wrong: `aria-modal="true"` hides the sibling Dismiss scrim from VoiceOver (plus missed dialog/alert a11y)
- **Location:** `src/lib/ui/Sheet.svelte:181-190`, `src/lib/ui/Overlays.svelte:25-39`
- **Priority:** Must
- **Bug:** Declining close buttons on `Navigator`, `ReadingSheet`, and `CompareSheet` relied on `.scrim` acting as VoiceOver's `"Dismiss"` button (`Sheet.svelte:181`). Because `.scrim` is a sibling *outside* `<div class="sheet" role="dialog" aria-modal="true">`, WebKit / iOS VoiceOver hides `.scrim` from the accessibility tree whenever `dim` is true — trapping VoiceOver users inside `Navigator`, `ReadingSheet`, `CompareSheet`, and full-screen `StudySheet` articles (whose `full` height also leaves only a 12 px scrim strip under the status bar). In addition, two explicit Opus #9 items were missed: `Sheet` has `role="dialog"` with no `aria-labelledby`, and `Overlays.svelte` never focuses a button when `nav.alert` opens.
- **Exact fix:**
  1. Add the 30 pt circular `×` close button (`aria-label="Close"`, matching `StudySheet.svelte:197`) inside the header of `Navigator`, `ReadingSheet`, `CompareSheet`, and full-screen `StudySheet` articles.
  2. Wire an `id` on each sheet header's `<h2>` to `aria-labelledby` on `.sheet`.
  3. In `Overlays.svelte`, focus the cancel button (or first action button) in an `$effect` when `nav.alert` mounts.

### 4. Three `Sheet` gesture and dismiss-guard regressions (`closing`, zero-deadzone touch lock, `0ms` flick velocity)
- **Location:** `src/lib/ui/Sheet.svelte:67-76, 118-122, 152-158, 181`
- **Priority:** Must
- **Bug:**
  1. `leave()` does not guard `if (closing) return`, and `.scrim` remains clickable while fading out for 320 ms. After tapping `Save` or `Cancel` on a dirty `AnnotateSheet` / `FormSheet` (`AnnotateSheet.save()` doesn't update `passage` before `sheet.dismiss()`), tapping the fading scrim or pressing `Escape` during the 320 ms close animation pops `"Discard changes?"` over the reader.
  2. `touchMove` (`L153`) checks `Math.abs(e.touches[0].clientX - touchStartX) > Math.abs(y - touchStartY)` with **no deadzone**: a 1 px horizontal micro-jitter on the first `touchmove` (`dx = 1, dy = 0`) immediately sets `touching = false` and kills pull-to-dismiss for the whole gesture.
  3. Both `move` (`L119-122`) and `touchMove` (`L155-158`) call `begin(startY, e.timeStamp)` and immediately call `follow(y, e.timeStamp)` with the *same* `e.timeStamp`. `t - lastT` is `0` (clamped to `1ms`), producing a huge fake velocity (e.g. `21 px/ms` vs the `0.6 px/ms` threshold) that flick-dismisses gentle pulls.
- **Exact fix:**
  1. Add `if (closing) return` at the top of `leave()`, and add `.scrim:not(.shown) { pointer-events: none; }`.
  2. In `touchMove` (`L151-155`), wait for a 6 px deadzone before locking direction:
     ```ts
     const dx = Math.abs(e.touches[0].clientX - touchStartX)
     const dy = y - touchStartY
     if (dx < 6 && Math.abs(dy) < 6) return
     if (dx > Math.abs(dy)) return void (touching = false)
     if (!atTop || dy < 6 || (scroller?.scrollTop ?? 0) > 0) return
     ```
  3. Store `pendingT` in `down()` and `touchStartT` in `touchStart()`, and pass them to `begin(pending, pendingT)` / `begin(touchStartY, touchStartT)` so `follow()` measures real elapsed time.

### 5. `StudySheet` races stale fetches on `Reader.turn`, and linked-note chapter jumps leave it stranded
- **Location:** `src/lib/sheets/StudySheet.svelte:57-82`, `src/lib/reader/Reader.svelte:45-48`
- **Priority:** Must
- **Bug:**
  1. In `StudySheet.svelte`, the data-loading `$effect` (`L57-65`) runs *before* the `shownRef` `$effect` (`L74-82`) that resets `stepped = null`. When `Reader.turn` mutates `open.ref` to the next chapter after the user had stepped to e.g. verse 28, `L57` fires a bogus DB fetch for `nextChapter:28`, then `L74` resets `stepped = null` and `L57` fires a second fetch for `nextChapter:1`. Neither effect (`L57`, `L76`) has a stale-response guard, so the slower `nextChapter:28` query (or rapid stepping) can resolve last and overwrite `data` with the wrong verse's notes. (`let shownRef = ref` on `L73` also emits a Svelte `state_referenced_locally` warning.)
  2. When `StudySheet` is open (undimmed) and the user taps a verse link inside one of their own margin notes in the exposed top third of `ChapterView`, `Reader.svelte:45-48` jumps to the new chapter without closing or re-pointing `nav.sheet`, leaving `StudySheet` stuck on the previous chapter.
- **Exact fix:**
  1. Move the `shownRef` reset effect *above* the data-loading effect, initialize `let shownRef = untrack(() => request.ref)`, and add `let stale = false; ... if (!stale) ...; return () => { stale = true }` to both async effects (`L57-65` and `L74-82`).
  2. In `Reader.svelte:45-48`, when `chapters[i] !== current`, check `const open = nav.sheet; if (open?.kind === 'study' && open.ref && (open.ref.book !== chapters[i].book || open.ref.chapter !== chapters[i].chapter)) nav.close()` (comparing against `chapters[i]` ensures `backToStudy()`'s newly opened sheet is kept).

### 6. `setStatusBar` misses system light/dark switches and re-introduces landscape banding on scroll (breaks Decline #1's workaround)
- **Location:** `src/App.svelte:19-26`, `src/lib/settings.svelte.ts:163-176`, `src/lib/ui/Page.svelte:39-42`
- **Priority:** Should
- **Bug:**
  1. `App.svelte:20` reads `void settings.value` but not `settings.dark` (`settings.systemIsDark`). In default `themeMode: 'system'`, when iOS switches between Light and Dark, `setStatusBar` never re-runs — leaving both `meta[name="theme-color"]` and the inline `document.body.style.background` (which overrides `var(--bg)` in CSS) stuck on the old theme's colours.
  2. `setStatusBar` (`settings.svelte.ts:167`) sets `body.style.background` from `tone === 'grouped' ? '--bg-grouped' : '--bg'`. As soon as any grouped screen (`Study`, `Topic`, `Settings`) scrolls past 44 px, `Page.svelte:40` changes `tone` from `'grouped'` to `'bar'`, flipping `body.style.background` to `--bg` and bringing back vertical letterbox banding in landscape.
  3. On **Decline #1** (full-bleed `#app`): deferring full-bleed `#app` is a reasonable scope cut *only* once these two bugs are fixed (note that nav bars and push-slide transitions will still clip 59 pt short of the screen edges in landscape, but body banding will actually be gone).
- **Exact fix:** Read `void settings.dark` in `App.svelte:20`; store `{ bar: StatusTone; grouped: boolean }` in `nav.tones[depth]` (or a separate `nav.grouped[depth]`) so `setStatusBar` always sets `document.body.style.background` from `grouped` rather than `tone === 'grouped'`.

### 7. `AnnotateSheet.show()` clips switched notes in `NoteEditor`, and "Note on … only" can create duplicate passages
- **Location:** `src/lib/sheets/AnnotateSheet.svelte:47-60, 123, 144`, `src/lib/ui/NoteEditor.svelte:47-55`
- **Priority:** Should
- **Bug:**
  1. `NoteEditor` only calls `grow()` in `onMount` and `oninput`. When `AnnotateSheet.show()` switches `note` programmatically (tapping `"Edit"` under `"Also on these verses"`, or `"Note on … only"`), the textarea height never updates — switching from an empty note to a multi-line note clips lines past 76 px inside `.mirror` (`overflow: hidden`), and switching from a long note to `"only"` leaves a huge blank box.
  2. `adopted` (`AnnotateSheet.svelte:60`) is `!!passage && !r.passageId && (start !== r.start || end !== r.end)`. If the sheet opened (without `passageId`, e.g. with `marginNotes: false`) on a verse that *already* has an exact passage and the user taps `"Edit"` on a wider overlapping passage in `others`, `adopted` falsely turns `true`. Tapping `"Note on … only"` calls `show(null, r.start, r.end)` and saving calls `savePassageRow` with `id: undefined`, inserting a duplicate passage row on the same verse range in SQLite.
  3. `.other` (`L144`) is missing `.row-press` (no tap feedback), and `+ New Topic` (`L123`) omits `primeKeyboard()`.
- **Exact fix:**
  1. In `NoteEditor.svelte`, add `$effect(() => { void text; if (area) grow() })`.
  2. In `AnnotateSheet.svelte:60`, guard `adopted` with `!others.some((o) => o.passage.verseStart === r.start && o.passage.verseEnd === r.end)` (or resolve `await db.findPassage(r.book, r.chapter, r.start, r.end)` in the `"only"` handler instead of passing `null`).
  3. Add `row-press` to `.other` and call `primeKeyboard()` in `+ New Topic`'s `onclick`.

### 8. `ChapterView`'s `followChrome` treats programmatic scrolls after a tap as user scrolling
- **Location:** `src/lib/reader/ChapterView.svelte:305-315`
- **Priority:** Should
- **Bug:** Tapping any verse, inline note, or linked reference inside `ChapterView` updates `touchedAt = performance.now()`. Any programmatic downward scroll within the next 2 seconds (`scrollToVerse` revealing a tapped verse above `StudySheet`, jumping to a later verse via a linked margin note, or `keyboard.ts` scrolling an inline editor into view) runs `followChrome()` with `performance.now() - touchedAt < 2000` and sets `reader.chromeHidden = true`. On a same-chapter linked-note jump the top bar hides immediately; with `StudySheet` or an inline editor open, `chromeHidden` flips silently behind `!nav.sheet`/`!draft` and the top bar suddenly disappears the moment you close the sheet or finish the note.
- **Exact fix:** In `followChrome()`, when `nav.sheet || selection.size > 0 || draft || editingId != null`, reset `lastTop = top; travel = 0; return`. In `scrollToVerse()`, reset `touchedAt = -Infinity; travel = 0` before calling `scroller.scrollTo(...)`.

### 9. `Row.svelte`'s `.trail { margin-right: -12px }` pushes Settings switches to 4 px from the card edge
- **Location:** `src/lib/ui/Row.svelte:53`, `src/lib/screens/SettingsScreen.svelte:119-120`
- **Priority:** Should
- **Bug:** `.cell` has `padding: 10px 16px`, and the new `.trail { margin-right: -12px }` rule pulls trailing content 12 px past that padding. That works for a 44 px icon button (`<Menu>`), but `<Toggle>` (51 px wide with no horizontal padding) in `Paper Page` and `Pure Black in Dark Mode` is also rendered inside `.trail`, pushing both switches out to **4 px** from the card's right edge — misaligned with `Segmented`, the accent swatches, and `Reading`'s chevron (all at 16 px).
- **Exact fix:** Remove `margin-right: -12px` from `.trail` (or apply `-12px` only when `.trail` holds an icon/menu column, e.g. `:global(.more)` / `:global(.check)` rather than `<Toggle>`), and scope `.trail > :global(*)` `min-width: 44px` so switches keep their natural 16 px right inset.

### 10. `Page.svelte` small title still collides with Back and Topic actions; incomplete dirty/SW-update coverage
- **Location:** `src/lib/ui/Page.svelte:108-112`, `src/lib/ui/TopicDialog.svelte:39`, `src/lib/screens/TopicScreen.svelte:158`, `src/lib/updates.ts:22`
- **Priority:** Should
- **Bug:**
  1. `Page.svelte:108-112` sets `.back span { max-width: 112px }` and `.small { left: 120px; right: 120px }`. A 112 px Back label plus its 30 px chevron reaches `~136 px` on the left, and `TopicScreen`'s 3 trailing icons (`40 + 4 + 40 + 4 + 44 + 8 = 140 px`) reach `140 px` on the right — both still overlap `.small` by 16–20 px when scrolled.
  2. `TopicDialog.svelte:39` omits `color` from `dirty`, so changing only a topic's colour on edit is discarded without prompting; `TopicScreen.svelte:158` never clears `refText`/`note` in `onclose`, so cancelling/discarding `Add Verse` leaves the old text and marks the form `dirty` on next open; and `updates.ts:22` only sees `data-dirty` on `NoteEditor`, not on `TopicDialog` or `Add Verse`'s reference field, so backgrounding the app mid-edit there still allows a service-worker reload to wipe the form.
- **Exact fix:**
  1. In `Page.svelte`, cap `.back span` at `max-width: 88px` (or shorten back labels >10 chars / when `actions` has >1 control) and widen `.small` to `left: 140px; right: 140px` (or measure left/right widths with `bind:clientWidth`).
  2. Add `|| (!!tag && color !== tag.color)` to `TopicDialog`'s `dirty`, clear `refText = ''; note = ''` in `TopicScreen`'s `Add Verse` `onclose`, and put `data-dirty={dirty?.() || undefined}` on `Sheet.svelte`'s `.sheet` so `updates.ts` protects *every* dirty form sheet automatically.

---

**Verdict:** Needs one short fix-up pass for the five Must regressions (`keyboard.ts` on iOS, top-bar `Menu` flipping off-screen, VoiceOver trapped by `aria-modal` hiding the sibling scrim, `Sheet` drag/close guards, and `StudySheet` turn races) before shipping to the iPhone.
