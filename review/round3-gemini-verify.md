# Round 3 Verification — Word Selection, Original Languages & Atlas

Verified the uncommitted working tree in `/home/oliver/Projects/bible-pwa` via code review, static/unit/build checks, and live Playwright runs in Docker (`mcr.microsoft.com/playwright:v1.65.2-noble`, `--network host`, `390×844` mobile profile) against a dedicated Vite dev server on both **Chromium** (OPFS enabled) and **WebKit** (memory fallback), using the owner's ESV EPUB and a synthetic Zefania translation at runtime only.

---

## 1. Build, Typecheck & Tests

- `npm run check` — **PASS** (0 errors; only pre-existing Svelte a11y warnings).
- `npx vitest run` — **PASS** (12 test files, 49 passed, 3 skipped).
- `npm run build` — **PASS** (`dist/sw.js` precaches 37 entries; verified `original.db.gz` is excluded via `globIgnores: ['**/original/**']`).
- Runtime console/page errors across both Chromium and WebKit suites — **0 uncaught `pageerror`s**.

---

## 2. Verification of Original Findings & Regressions

| Item | Verdict | Evidence (Chromium + WebKit) |
|---|---|---|
| **#1 Pager race & hold-and-slide** | **PARTIAL / REGRESSION** | Pager race is fixed (`maxShift = 0`, chapter stays on John 3). Real touch cross-verse hold-and-slide works in Chromium CDP (`tints: 7` kept on `touchEnd`). **However, two new High bugs were introduced** (see #1 and #2 below): (a) mouse/trackpad hold-and-slide *and* stationary long-presses on short words (≤ ~42 px) are wiped on release by `Reader.offVerses`, and (b) stationary long-press near the top/bottom edge auto-scrolls the page away under an unmoving finger. |
| **#2 Translation switch** | **PASS** | Switching from ESV to a second translation immediately clears `words`, tints, handles, and word toolbar (`tints: 0, handles: 0, toolbar: false`). |
| **#3 Worker streaming, validation & recovery** | **PARTIAL** | OPFS streaming via `pool.importDb(FILE, nextChunk)` works in Chromium and persists across page reload without re-fetching (`fetchedAgain: false`). Truncated 4 KB-aligned SQLite, truncated gzip, and captive-portal HTML are all rejected and unlinked cleanly — retry succeeds in both Chromium OPFS and WebKit memory (`recovered: true`). **Remaining issue:** raw `DecompressionStream` / `sqlite-wasm` exceptions leak into the sheet UI instead of friendly errors (see #3 below). |
| **#4 "Every use" incremental rendering** | **PASS** | `G3588` (6,964 verses) opened in **838 ms** (WebKit) / **1,355 ms** (Chromium, including first-time index creation) with **80** initial `.use` rows (down from 6,964) and grew to **160** on scrolling to the sentinel. |
| **#5 Selection handles** | **PASS** (with edge-scroll caveat in #2) | End handle extends selection cleanly, clamps at the anchor without crossing (`startBefore: 149, startAfter: 149, endAfter: 199`), rAF-throttled on `window`, and edge auto-scrolls during handle drag (`+420 px` Chromium / `+195 px` WebKit) while surviving cross-verse release thanks to `setPointerCapture`. |
| **#6 Sheet races & progress persistence** | **PASS** | Rapid Back + re-open on the same word kept a single clean 80-row list. Throttled stream test confirmed closing `OriginalSheet` at **30%** and reopening mid-download resumed at **57%** without resetting to 0%, then completed cleanly. |
| **#7 Dark-mode WCAG AA contrast** | **PASS** | Measured in WebKit across all **7 accents × {Dark, Dark Paper}** using `settings.update`: `.every` **5.09–5.37:1**, `.sure` & `.more` **6.31–6.83:1**, `.cell.matched .orig` **5.65–6.00:1**, `h3` **5.57–5.77:1**. All pass WCAG AA (4.5:1). |
| **#8 ARIA & accessibility** | **PASS** (for changed items) | `lang="el"` / `lang="he"` present on Greek/Hebrew spans; `role="status"` on spinners; `role="progressbar"` + `aria-valuenow` on download bar; `aria-labelledby="original-title"` stays valid when switching to "Every use"; handles use `aria-hidden="true"` with no `role="slider"`. |
| **#9 WebKit zero-width `ClientRect`s** | **PASS** | Verified on Psalm 23:2 in WebKit: raw `Range` starting at `\n` still produces `{t: 295, w: 0}` before `{t: 326, w: 31}`, and `drawWords()` now places `.handle.start` and `.handle.end` cleanly on line 2 (`t: 326`, `aligned: true`). |
| **#10 Keyboard priming, Copy & Share** | **PASS** | Mocked `navigator.share` confirmed synchronous invocation inside the click turn (`sync: true`) and cleared `words` on resolve (`cleared: true`). "Search for these words" cleared `words` and opened Search with the exact phrase. |
| **#11 Same-chapter jump & tucked bar** | **PASS** | Jumping Genesis 1:1 → Genesis 1:21 from "Every use" dismissed the sheet via `sheet.dismiss()` and cleared `words`. Scrolling down to tuck `header.bar` then long-pressing a word immediately untucked the bar and kept it visible while scrolling. |
| **#12 `isPrimary`/button, `pressed` timeout, off-verse tap** | **PASS** (for tap-to-clear; see High #1) | Tapping the left margin outside `.verse` cleared `words`. (See High #1 for the unintended interaction between `offVerses` and `follow()`.) |
| **#13 Minor polish** | **PASS** | `ResizeObserver` revealed "Full entry" dynamically when resizing a 900 px landscape sheet to 320 px portrait (`wideHasBtn: false → narrowHasBtn: true`). Multi-verse `tapWord` on Genesis 1:1–3 scrolled **up** (`403 → 320`). `.chapter` has zero horizontal overflow (`scrollW: 390, clientW: 390`). |
| **Atlas updates** | **PASS** (one low visual overlap) | Labels stay clear of the top translucent header/chip band (`topInset`). John 3 `⋮ Maps` frames Salim & Aenon side-by-side cleanly (`Salim` left, `Aenon` right). Psalm 1 `⋮ Maps` (no located places/journeys) falls back cleanly to the whole atlas (`All` chip, 1,136 places). One low label-dot collision noted in #5 below. |
| **Regressions** | **PASS** | Horizontal pager swipe when nothing is chosen flips John 3 → John 4 cleanly. Verse tap selection, footnote tap (opens study sheet), place-link tap (opens Atlas on that place), and Greek + Hebrew `OriginalSheet` all work without regression. |

---

## 3. Remaining & Newly Introduced Issues (Ranked by Severity)

### High

#### 1. `Reader.offVerses` wipes out word selection on release for short-word long-presses and mouse/trackpad hold-and-slide
- **Where:** [ChapterView.svelte:306-320](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:306-320), [ChapterView.svelte:467-511](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:467-511), [ChapterView.svelte:859-881](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:859-881), [Reader.svelte:209-211](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:209-211), [Reader.svelte:309](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:309)
- **Concrete failure scenarios (reproduced in both Playwright Chromium and WebKit):**
  1. **Stationary long-press on any short word (≤ ~42 px wide) with mouse/trackpad (desktop or iPad Magic Keyboard):**
     - Press and hold on a short word (e.g., a 38 px word in John 3:16 or a 31 px word in Psalm 23:2) without moving.
     - At 480 ms, `.handle.start` and `.handle.end` mount as siblings of `.verse-row` at `z-index: 3`. Their `44×44 px` `::after` hit targets (`left: -21px`, `top/bottom: -30px`) cover the entire center of any word narrower than ~42 px (`elementFromPoint` under the cursor becomes `.handle.end`).
     - On `pointerup`, `pointerdown` targeted `<span data-o>` inside `.verse` while `pointerup` targets `.handle.end` outside `.verse`. The browser therefore dispatches the synthesized `click` on their lowest common ancestor: `<div class="chapter scroll">`.
     - That `click` bubbles to `.strip`'s `onclick={offVerses}`, which checks `!(e.target as Element).closest('.verse, .handle, ...')` → **true** → sets `words = null` immediately (`during: 1 tint → after release: 0 tints, toolbar gone`).
  2. **Hold-and-slide within a verse or across two verses with mouse/trackpad:**
     - Hold a word in John 3:16 and slide to another word in John 3:16 (where `.handle.end` tracks under the pointer) or down into John 3:17 (`beforeUp: 7 tints, toolbar: true`).
     - On `pointerup`, the browser dispatches `click` on `<div class="chapter scroll">` (`clickTarget: DIV.chapter.scroll`), and `offVerses` immediately destroys the selection (`afterUp: 0 tints, toolbar: false`).
  - *(Note: Real touch hold-and-slide survived in Chromium CDP only because `touchmove`'s `e.preventDefault()` suppressed the synthetic `click`, and `dragHandle` survived because it calls `setPointerCapture` on `.handle`. Stationary touch presses on short words on browsers that still fire `click` on `.chapter` remain exposed too.)*
- **Fix:**
  1. Disable pointer events on `.handle` while `following` is true (`class:following` → `pointer-events: none`) so freshly mounted handles never steal `pointerup` from the word being long-pressed.
  2. Suppress the synthetic `click` on `.chapter`/`.strip` immediately after `follow()` ends (e.g., record `releasedAt` inside `follow()`'s `up` handler and handle/stopPropagation of the post-follow `click` in a capture listener on `scroller`, or have `offVerses` ignore clicks within ~500 ms of a `follow()` release).

#### 2. Stationary long-press near the top or bottom of the viewport immediately auto-scrolls the page away
- **Where:** [ChapterView.svelte:314](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:314), [ChapterView.svelte:482-492](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:482-492), [ChapterView.svelte:510](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:510)
- **Concrete failure scenario (reproduced on real Chromium CDP touch, Chromium mouse, and WebKit):**
  - Scroll so a verse sits comfortably visible above the bottom capsule at `y ≈ 763 px` on an `844 px` screen (the bottom dock begins at `y = 780 px`, or `800 px` when compact).
  - Long-press a word there and keep the thumb completely stationary for 850 ms (370 ms past the 480 ms trigger).
  - Because `pressTimer` calls `follow()` unconditionally and `scrollAtEdges()` starts immediately with `bottom = box.bottom - 120` (`724 px`), `by = 763 - 724 = +39` triggers `scroller.scrollTop += 13` on every animation frame.
  - **Observed result:** With **zero finger movement**, real CDP touch scrolled the chapter **+325 px** and selected **12 lines** of unintended text (`[CDP-TOUCH stationary near bottom y=763] {"scrollDelta":325,"tints":12}`); WebKit scrolled **+104 to +130 px** and selected **5 lines**. The same happens on the top visible line (`y < topInset() + 24 ≈ 76 px`), and whenever a user grabs `.handle.end` on a lower line whose knob sits below `box.bottom - 120`.
- **Fix:** Don't run `scrollAtEdges` until the pointer has actually moved past a small drag threshold (e.g. `> 10 px` from the starting `(x, y)` of `follow()`), or only enable edge auto-scroll once the user moves *toward* that edge.

---

### Medium

#### 3. Raw `DecompressionStream` and `sqlite-wasm` exceptions leak into `OriginalSheet` on corrupted or HTML responses
- **Where:** [worker.ts:154-175](/home/oliver/Projects/bible-pwa/src/lib/original/worker.ts:154-175)
- **Concrete failure scenarios (reproduced in Playwright Chromium OPFS and WebKit memory):**
  1. **Truncated gzip stream (first 300 KB of `original.db.gz`):** `plain.read()` inside `nextChunk()` throws a browser `TypeError` before `complete()` is reached. `OriginalSheet` displays the raw engine error `"Compressed input was truncated."` (Chromium) or `"Incomplete compressed input."` (WebKit) instead of `"The download was cut short. Try again on a steadier connection."`.
  2. **Captive-portal 200 OK HTML page on OPFS (Chromium):** `pool.importDb(FILE, nextChunk)` calls `util.affirmDbHeader(chunk)` on the first chunk and throws raw `"Input does not contain an SQLite3 database header."` straight into `OriginalSheet`. (Uncompressed streams truncated on a non-512-byte boundary similarly leak `"Input size N is not correct for an SQLite database."`.)
  - *(Note: Storage integrity is intact — `importDbChunked` clears the SAH handle on throw and retry succeeded in all cases.)*
- **Fix:** Wrap `pool.importDb(FILE, nextChunk)` (line 155) and the memory-fallback read loop (line 171) in `try/catch`, unlinking `FILE` if present and rethrowing the user-facing `"The download was cut short. Try again on a steadier connection."` (or `"The original text couldn’t be opened. Try again."` for non-SQLite payloads).

---

### Low

#### 4. `follow()` misses multi-touch check on `pointerup` and unmount cleanup
- **Where:** [ChapterView.svelte:467-511](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:467-511)
- **Concrete failure scenarios:**
  - `move` checks `if (!m.isPrimary) return` (line 494), but `up` (line 499) ignores `e.isPrimary`. Touching and lifting a second finger while dragging a handle or sliding a selection terminates the primary finger's drag prematurely.
  - `follow()` does not register its `up` cleanup with `onDestroy` (or track an active stop function). If `ChapterView` unmounts mid-drag (e.g., browser back navigation or keyboard shortcut), the `scrollAtEdges` `requestAnimationFrame` loop continues running and can throw on `scroller.getBoundingClientRect()` once `bind:this={scroller}` clears.

#### 5. Atlas fallback label placement can draw a town's dot on top of another town's name, and `topInset` changes don't re-trigger `scheduleDraw`
- **Where:** [mapRender.ts:825-837](/home/oliver/Projects/bible-pwa/src/lib/atlas/mapRender.ts:825-837), [AtlasScreen.svelte:380-395](/home/oliver/Projects/bible-pwa/src/lib/screens/AtlasScreen.svelte:380-395)
- **Concrete failure scenarios:**
  - In `placePoint()`, fallback positions (`left`, `above`, `below`) check `others.find((o) => fits(o.text))` without checking whether the dot `mark` itself overlaps an already-placed text label. Observed visually in the whole-atlas WebKit screenshot (`Psalm 1` fallback): Damascus's purple dot lands directly on top of the middle letters of `Tyre`. Keeping separate `takenLabels` vs `takenMarks` (or checking `fits(mark)` against existing text boxes while allowing close dots to coexist) prevents dots from stamping over city names.
  - `AtlasScreen.svelte:380-395` omits `void topInset` from the redraw `$effect`, so if `.chrome` changes height (e.g., opening/closing search results or chips without moving the camera), `renderMap` does not immediately repaint with the new `topInset`.

#### 6. Minor worker & reader edge cases
- **Indeterminate download progress stuck at 0%:** When a server/CDN serves `original.db.gz` with `Content-Encoding: gzip`, [worker.ts:109](/home/oliver/Projects/bible-pwa/src/lib/original/worker.ts:109) sets `total = 0` so no `progress` messages are ever posted; `OriginalSheet` displays a frozen 0% progress bar for the whole download (an indeterminate bar or spinner when `download.value === 0` or `null` would avoid looking hung). Also [worker.ts:133](/home/oliver/Projects/bible-pwa/src/lib/original/worker.ts:133) assumes `first.value.length >= 2` when checking gzip magic bytes.
- **Top bar snaps back off-screen after translation switch:** In [Reader.svelte:160](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:160), if `reader.chromeHidden` was `true` before long-pressing a word, switching translations clears `words` without clearing `reader.chromeHidden`, causing the top bar the user just interacted with to immediately slide back off-screen (`tuckedAfterTransSwitch: true`). Also [Reader.svelte:322](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:322) omits `words.translation === t.id` from the prop expression (benign in practice since `$effect` clears `words` on the same tick before async verses load, but worth aligning).

---

## 4. Assessment of "Not Done" Items

- **Handle knobs under `.bar`/`.dock` (stacking context of `.strip`):** **Agree** with leaving as-is. Lifting handles out of the scrolling `.chapter` into a viewport overlay adds scroll-sync complexity for an edge case that only occurs when resting a selection right against the chrome.
- **Interactive `.place` / `.fn` nested inside `role="button"` for VoiceOver:** **Disagree with leaving permanently unfixed.** In iOS VoiceOver, `role="button"` on `.verse` makes all descendants presentational, completely hiding place links and footnote buttons from VoiceOver navigation and activation. Fine to defer out of this verification pass if tracked, but it is a real accessibility bug rather than a pedantic warning.
- **Em-dash glue right after a footnote marker:** **Agree** with deferring — rare typography edge case.
- **Long-press behind an undimmed `StudySheet`:** **Mildly disagree** — guarding `pointerDown` with `if (nav.sheet) return` (or `if (nav.sheet?.kind === 'study') return`) is a 1-line fix and prevents activating hidden word-selection chrome behind the study sheet that then eats the next verse tap meant to step `StudySheet`.
- **Binary search in `hit()`:** **Agree** with deferring — rAF throttling already eliminates drag jank in practice.
