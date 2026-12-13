# Round 3 Review — Word Selection, Original Languages & Place Links

Reviewed commit working tree in `/home/oliver/Projects/bible-pwa` against the Android reference in `/home/oliver/Projects/bible-app` (excluding `src/lib/atlas` and `src/lib/screens/AtlasScreen.svelte`). Behavioral findings were reproduced against `npm run dev` in Playwright WebKit (`390×844`, iPhone 14 touch profile) using the ESV EPUB at runtime.

---

## Part 1: Problems Found (Ranked by Severity)

### Critical / High

#### 1. Long-press word selection races with the horizontal chapter pager and turns the page
- **Where:** [ChapterView.svelte:292-304](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:292-304), [Reader.svelte:61-90](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:61-90), [Reader.svelte:290](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:290)
- **Failure scenario (reproduced in Playwright WebKit):**
  1. Touching a verse triggers `ChapterView.pointerDown` (starts 480 ms `pressTimer`) and bubbles to `.strip`'s `Reader.down` (starts pager `tracking`).
  2. After 480 ms, `pressTimer` selects the word and shows the word toolbar, **but `Reader`'s `tracking` is never cancelled**.
  3. Any horizontal movement while lifting the thumb—or trying to drag across the line to extend the selection—hits `Reader.move` (`|mx| > 10 && |mx| > |my| * 1.2`), drags `.strip` (`translateX(125px)` in WebKit), and flips the chapter on release (John 1 → Luke 24), destroying the word selection.
- **Android parity gap:** On Android ([ChapterPage.kt:305-336](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/ChapterPage.kt:305-336)), holding a word consumes subsequent pointer events so the user can immediately drag-select across words and verses (with haptic feedback and edge auto-scroll), blocking both pager swipes and vertical scroll. In the PWA, moving vertically after 480 ms also triggers native scroll (`touch-action: pan-y`) instead of extending the selection.
- **Fix:** Cancel pager `tracking` whenever `words` becomes active (or ignore pager drag while a long-press is active), and ideally switch to touch/pointer-captured drag-extend once the 480 ms timer fires.

#### 2. Switching translation while words are selected highlights stale character offsets in the new translation
- **Where:** [Reader.svelte:134-139](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:134-139), [Reader.svelte:281-283](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:281-283)
- **Failure scenario:**
  1. Long-press a word in ESV (e.g., `start: 7, end: 16`).
  2. Open the translation menu in the top bar and switch to NIV.
  3. `current.book` and `current.chapter` do not change, so the `$effect` on lines 135–139 never clears `words`. The newly mounted `ChapterView` applies ESV's `[7, 16)` offsets to NIV's text, drawing tints and handles across arbitrary mid-word slices and sending mangled substrings to Original / Copy / Search / Share.
- **Android parity:** Android explicitly clears both on translation switch ([ReaderScreen.kt:247](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/ReaderScreen.kt:247): `LaunchedEffect(translation.id) { words = null; original = null }`).

#### 3. ~100–120 MB memory spike, silent corruption on truncated downloads, and stuck worker on failure in `original/worker.ts`
- **Where:** [worker.ts:25-36](/home/oliver/Projects/bible-pwa/src/lib/original/worker.ts:25-36), [worker.ts:66-104](/home/oliver/Projects/bible-pwa/src/lib/original/worker.ts:66-104), [client.svelte.ts:18-34](/home/oliver/Projects/bible-pwa/src/lib/original/client.svelte.ts:18-34)
- **Concrete failure scenarios:**
  - **OOM / iOS Jetsam spike on older iPhones:** `install()` buffers all compressed chunks in `parts` (~13.8 MB), copies them into `join(parts, got)` (+13.8 MB while `parts` stays in scope), wraps `bytes` in `new Blob([bytes])` (+13.8 MB), and decompresses via `new Response(unpacked).arrayBuffer()` (+38.7 MB plus stream intermediates)—peaking around **100–120 MB** in JS heap before `pool.importDb` (or +38.7 MB more inside WASM linear memory via `allocFromTypedArray` in the memory fallback). Yet `@sqlite.org/sqlite-wasm`'s `OpfsSAHPool.importDb(FILE, callback)` already supports streaming chunk-by-chunk (`importDbChunked`), which would reduce peak OPFS install memory to a single chunk (~64 KB).
  - **Truncated download saved permanently to OPFS:** Line 83 anticipates servers sending `Content-Encoding: gzip` (where `bytes` arrives decompressed and bypasses `DecompressionStream`). Neither `worker.ts` nor `sqlite-wasm`'s `affirmIsDb` checks `got === total`, SQLite header `page_size * page_count`, or `PRAGMA quick_check`. If a mobile drop or proxy timeout truncates a transparently-decompressed response on any 512-byte boundary (e.g., 4 KB / 16 KB HTTP chunks), `pool.importDb` commits a half-written `/original-1.db` to OPFS permanently. Subsequent launches open it at line 35 and fail every query with `SQLITE_CORRUPT`, with no recovery path. In the memory fallback ([worker.ts:94-101](/home/oliver/Projects/bible-pwa/src/lib/original/worker.ts:94-101)), `sqlite3_deserialize` does not even validate the SQLite magic header (it returns `rc === 0` on HTML error pages or truncated data).
  - **Worker crash hangs the UI forever:** [client.svelte.ts:18-34](/home/oliver/Projects/bible-pwa/src/lib/original/client.svelte.ts:18-34) has no `error` or `messageerror` listener on `worker`. If iOS jetsams the worker during the 100 MB spike, all `pending` promises hang forever and `installing` never clears, leaving `OriginalSheet` permanently stuck on a spinner even if closed and reopened.
  - **Missing OPFS lock retry & unprotected startup open:** Unlike [db/worker.ts:24-39](/home/oliver/Projects/bible-pwa/src/lib/db/worker.ts:24-39), [original/worker.ts:28](/home/oliver/Projects/bible-pwa/src/lib/original/worker.ts:28) does not retry transient SAH pool locks (immediately dropping to memory and re-downloading 14 MB), and line 35 (`new pool.OpfsSAHPoolDb(FILE)`) is outside `try/catch`, so a corrupted file rejects `started` permanently.
  - **iOS < 16.4:** Unchecked `new DecompressionStream('gzip')` throws a raw `ReferenceError` straight into the sheet message.

#### 4. "Every use in the Bible" mounts up to 6,964 DOM rows and `IntersectionObserver` targets at once
- **Where:** [OriginalSheet.svelte:200-218](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:200-218), [OriginalSheet.svelte:285-300](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:285-300)
- **Failure scenario (reproduced in Playwright WebKit):** Tapping "Every use in the Bible" on a frequent word—e.g. `G3588` (ὁ, **6,964** verses), `H0853` (**6,752** verses), or `H3068G` (LORD, **5,522** verses)—creates all 6,964 `<button class="use">` elements (~21,000 DOM nodes) in one synchronous render and calls `observer.observe(el)` 6,964 times. In Playwright WebKit on desktop this took **3,935 ms**; on an older iPhone it risks freezing or crashing the tab. Additionally, every page fetch does `useTexts = { ...useTexts, ...texts }` (lines 200–201), invalidating `{#if k in useTexts}` across all 6,964 rows on every 40-verse batch. (`content-visibility: auto` is unsupported on iOS Safari < 18 and does not avoid DOM creation or observer registration.)
- **Android parity:** Android virtualizes the list with `LazyColumn` ([OriginalWords.kt:527-543](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/OriginalWords.kt:527-543)). Even incremental pagination ("render `shown` items, growing by 80 as a single sentinel intersects") or a simple virtual window would drop initial DOM nodes from ~21,000 to ~240 and eliminate the 4 s freeze.

#### 5. Dragging one selection handle past the other detaches the dragged handle from the finger
- **Where:** [ChapterView.svelte:427-458](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:427-458), [ChapterView.svelte:670-671](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:670-671), [ChapterView.svelte:788-810](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:788-810)
- **Failure scenario (reproduced in Playwright WebKit):**
  1. Long-press a word (`start` at `left: 90`, `end` at `left: 184`).
  2. Drag `.handle.end` left past `.handle.start`. `spanBetween(anchor, word)` flips the span so `start` becomes the dragged word (`left: 32`) while `end` stays pinned at the anchor (`left: 184`).
  3. Because `.handle.end` is still the element capturing the pointer, the knob under the user's finger stops moving while `.handle.start` flies across the screen, and `lift` (`-22` vs `+22`) points to the wrong side of the line. Android prevents handles from crossing ([ChapterPage.kt:445-446](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/ChapterPage.kt:445-446)).
- **Related handle-drag failures in the same block:**
  - **No edge auto-scrolling & bar/dock occlusion:** Unlike Android ([ChapterPage.kt:272-288](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/ChapterPage.kt:272-288)), dragging a handle near the top or bottom edge does not scroll `.chapter`, so selections cannot be extended off-screen. Worse, `.handle` sits at `z-index: 3` beneath `.bar` (`z-index: 5`) and `.dock` (`z-index: 6`), so the `.handle.end` knob on the lowest visible line is hidden and untappable behind the word toolbar, and `.handle.start` on the top visible line is trapped behind `.bar`.
  - **Broken fallback when `setPointerCapture` fails:** Line 435 catches capture failures, but lines 455–457 still attach `pointermove`/`pointerup` to the 2 px-wide `el` instead of `window`, so the drag dies the moment the finger moves 2 px off the stem.

---

### Medium

#### 6. Races in `OriginalSheet` (`IntersectionObserver`, stale `useTexts`, uncancelled `onMount`) and progress-bar reset in `client.svelte.ts`
- **Where:** [OriginalSheet.svelte:52-59](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:52-59), [OriginalSheet.svelte:149-218](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:149-218), [client.svelte.ts:49-58](/home/oliver/Projects/bible-pwa/src/lib/original/client.svelte.ts:49-58), [worker.ts:71-80](/home/oliver/Projects/bible-pwa/src/lib/original/worker.ts:71-80)
- **Failure scenarios:**
  - **`IntersectionObserver` cleanup race:** `let observer` (line 205) is shared across `$effect` runs and `tick().then(() => ... observer?.observe(el))` (line 216) has no `cancelled` guard. Tapping Back or switching words before `tick()` resolves disconnects the observer, then `tick().then(...)` re-observes elements on the dead (or newly created) observer.
  - **Same-object `uses === w` race:** `showUses(w)` guards async completions with `if (uses === w)` (lines 157, 199). Because `w` is the exact same `Word` object reference from `load.verses`, tapping Back and re-tapping the same word while an earlier `original.uses` or `want()` is still in flight passes `uses === w`, overwriting `useList` twice and re-triggering the observer effect. Use a monotonically incrementing generation counter.
  - **Progress bar resets to 0% on reopen:** [client.svelte.ts:56](/home/oliver/Projects/bible-pwa/src/lib/original/client.svelte.ts:56) runs `download.value = 0` unconditionally even when `installing` is already in flight. Closing the sheet at 70% (or during decompression/OPFS import after the last network chunk) and reopening it resets the bar to `0%`—and if the fetch already finished and is now decompressing/importing, it sits frozen at `0%`. Additionally, if `Content-Length` is absent (`total === 0`), no progress event is ever sent (`0%` throughout); if the server sends `Content-Encoding: gzip` with compressed `Content-Length`, `got / total` hits 100% at ~35% downloaded.
  - **Uncancelled `onMount`:** Closing `OriginalSheet` while `ensureOriginal()` is downloading still executes `build()` (4–5 worker queries) after unmount.

#### 7. Dark-mode WCAG AA contrast failures across all 7 accents in `OriginalSheet`
- **Where:** [OriginalSheet.svelte:410-411](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:410-411), [OriginalSheet.svelte:427-467](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:427-467), [settings.svelte.ts:125-128](/home/oliver/Projects/bible-pwa/src/lib/settings.svelte.ts:125-128)
- **Measured contrast in Playwright WebKit (dark mode, all 7 accents):**
  Dark `--tint` (HCT tone 62) passes AA on `--bg-sheet` (`#1c1c1e`: **5.72–5.77:1**), but fails WCAG AA (4.5:1) on every elevated or tinted surface inside `OriginalSheet`:
  - `.every` ("Every use in the Bible", 15 px 600, `--tint` on 16% `--tint` over `--fill-3`): **3.42–3.51:1** (Plum 3.42, Blue 3.43, Teal 3.51, Green 3.42, Rose 3.44, Amber 3.43, Slate 3.43).
  - `.cell.matched .orig` (23 px regular, `--tint` on `--fill-2`): **3.84–3.87:1** across all 7 accents.
  - `.sure` (13 px 500) and `.more` ("Full entry", 15 px 600, `--tint` on `--fill-3`): **4.31–4.35:1** across all 7 accents.
- **Fix:** Lift dark `--tint` (e.g. tone 70–74) on elevated sheet fills, or use a darker fill/higher-contrast label colour for `.every` and `.cell.matched` in dark mode.

#### 8. VoiceOver & ARIA accessibility defects in `ChapterView` and `OriginalSheet`
- **Where:** [ChapterView.svelte:604-616](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:604-616), [ChapterView.svelte:670-671](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:670-671), [OriginalSheet.svelte:265-277](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:265-277), [OriginalSheet.svelte:283](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:283), [OriginalSheet.svelte:309](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:309), [OriginalSheet.svelte:312](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:312), [OriginalSheet.svelte:330-334](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:330-334), [Sheet.svelte:47-52](/home/oliver/Projects/bible-pwa/src/lib/ui/Sheet.svelte:47-52)
- **Concrete failures (verified in Playwright WebKit):**
  - **Interactive `.place` links and `.fn` buttons nested inside `role="button"`:** `.verse` has `role="button"`, which makes descendants presentational in ARIA and iOS VoiceOver (`insideRoleButton: true` for every place link). VoiceOver users cannot focus or activate place links or footnote markers independently; moreover `.place` has `tabindex="-1"`, a no-op `onkeydown={() => {}}`, and no accessible description indicating it opens the map.
  - **Non-functional `role="slider"` on selection handles:** `.handle.start`/`.handle.end` expose `role="slider"` with `aria-valuenow` set to a raw character offset (e.g. `7`), no `aria-valuemin`/`aria-valuemax`/`aria-valuetext`, and no keyboard/adjustable handler—VoiceOver announces "adjustable" and ignores swipe up/down.
  - **Broken `aria-labelledby` in "Every use":** `Sheet.svelte` sets `aria-labelledby` to the `id` of `.head h2` once in `onMount`. Switching to "Every use" replaces the `<h2>` with a new `<h2>` with no `id` (confirmed `brokenAriaLabelledBy: true`).
  - **Silent spinners/progress bar and missing `lang` attributes:** `<div class="spin" aria-label="Loading">` lacks `role="status"`; the download progress `.bar` lacks `role="progressbar"` and `aria-valuenow`; Hebrew/Aramaic/Greek spans lack `lang="he"` / `lang="el"`, so VoiceOver reads them with the English synthesizer.

#### 9. Selection handles misplace on WebKit zero-width `ClientRect`s at poetry line breaks
- **Where:** [ChapterView.svelte:391-410](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:391-410)
- **Failure scenario (reproduced in Playwright WebKit on Psalm 23:2):** WebKit's `Range.getClientRects()` emits zero-width rects (`w: 0`) for `\n` characters positioned on the *preceding* line (measured on Psalm 23:2: `startAtNlRects[0]` = `{l: 128, t: 295, w: 0, h: 28}` before `{l: 45, t: 326, w: 279, h: 28}`). While `tints` (line 402) filters `.filter((r) => r.width > 0)`, `first` (line 392) and `last` (line 394) take `[0]` and `[length - 1]` unfiltered. Whenever a selected span starts or ends on a `\n` (e.g., a footnote splitting a poetry verse at a line break, or cross-verse selection touching a break), the start or end handle jumps to the wrong line/X coordinate.
- **Fix:** Compute `const rects = ranges.flatMap((r) => [...r.getClientRects()]).filter((r) => r.width > 0)` once, and derive `first = rects[0]`, `last = rects[rects.length - 1]`, and `tints` from that filtered array.

#### 10. iOS keyboard priming fails in `searchWords()` because `primeKeyboard()` runs after `await quoted()`
- **Where:** [Reader.svelte:175-188](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:175-188), [keyboard.ts:42-58](/home/oliver/Projects/bible-pwa/src/lib/keyboard.ts:42-58)
- **Failure scenario:** `searchWords()` awaits a SQLite worker round-trip (`await quoted()`) before calling `primeKeyboard()`. On iOS Safari, `.focus()` only opens the keyboard during the synchronous tap turn (as `keyboard.ts` itself documents), so `primeKeyboard()` silently fails. Similarly, `shareWords()` awaits `quoted()` before calling `navigator.share()` (risking transient user-activation expiry on slow devices) and forgets to clear `words = null` after sharing (unlike `copyWords` at line 169 and Android [ReaderScreen.kt:478](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/ReaderScreen.kt:478)).

#### 11. Same-chapter jump from "Every use" leaves word selection stuck; tucked top bar stays hidden while words are selected
- **Where:** [Reader.svelte:131](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:131), [Reader.svelte:135-139](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:135-139), [ChapterView.svelte:534](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:534), [OriginalSheet.svelte:244-247](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:244-247)
- **Failure scenarios (both reproduced in Playwright WebKit):**
  - Tapping a verse in the **same chapter** inside "Every use" (e.g., John 1:1 → John 1:2) does not change `current.book`/`current.chapter`, so `words` is never cleared and the word toolbar + old tints remain stuck on verse 1 (Android clears `words` on every `target` jump in [ReaderScreen.kt:260](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/ReaderScreen.kt:260)). Also, `openUse` calls `onclose()` directly instead of `sheet.dismiss()`, skipping the slide-down transition.
  - Neither `tucked` (`Reader.svelte:131`) nor `followChrome` (`ChapterView.svelte:534`) checks `words`. Long-pressing a word after scrolling down leaves the top bar hidden (`barTuckedWithWords: true`), and scrolling while words are selected tucks the top bar away.

---

### Low / Edge Cases

#### 12. Long-press interaction edge cases (`pointerDown`, sticky `pressed`, undimmed `StudySheet`, non-verse taps)
- **Where:** [ChapterView.svelte:280-304](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:280-304), [ChapterView.svelte:462-466](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:462-466), [Reader.svelte:214-223](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:214-223)
- **Issues:**
  - `pointerDown` does not check `e.isPrimary` or `e.button === 0` (right-click or a second finger starts/resets the long-press timer).
  - `pressed` is only cleared on the next `pointerDown`, not on `pointerup`/`click`. If iOS Safari suppresses `click` after a 480 ms hold and the next activation is synthetic (e.g. VoiceOver), that tap is dropped.
  - Long-pressing a verse visible above an open undimmed `StudySheet` activates `words` behind the sheet (hiding the word toolbar at `z-index: 6` under `Sheet` at `z-index: 41`) and intercepts the next verse tap meant to step `StudySheet`.
  - Tapping a heading, chapter header, margin note, or bottom spacer does not clear `words`, despite the comment at [Reader.svelte:215](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:215) (*"a tap anywhere lets them go"*).

#### 13. Minor layout, offset, performance, and build polish
- **Em dash right after a footnote marker isn't glued:** [ChapterView.svelte:106](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:106) and [113](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:113) check `i >= 1` / `a > 0` inside each post-footnote `Bit`, so `"word[a]—next"` loses its `\u2060` glue (Android [ChapterPage.kt:799](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/ChapterPage.kt:799) checks `part[k - 1]` prior to footnote splitting).
- **"Full entry" never re-measures on rotation or font swap:** [OriginalSheet.svelte:257-260](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:257-260) checks `scrollHeight > clientHeight + 1` in a single `requestAnimationFrame` on mount. Rotating from landscape to portrait—or a reading webfont swapping in after frame 1—can clip a definition to 5 lines with no "Full entry" button. Use a `ResizeObserver` on the definition element.
- **`tapWord` only scrolls down, never up:** [OriginalSheet.svelte:132-134](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:132-134) ignores `top < box.top`. In a multi-verse interlinear, tapping a word in an earlier verse while scrolled down opens the card off-screen above. (Android's `BringIntoViewRequester` scrolls both ways.)
- **Unthrottled O(verses + chars) layout thrashing during handle drag:** [ChapterView.svelte:323-351](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:323-351) queries `getBoundingClientRect()` on every verse in the chapter (176 in Psalm 119) and `range.getClientRects()` on every character of the hit span (~500 in Esther 8:9) on every `pointermove`. Throttling to `requestAnimationFrame` and binary-searching the row/character offset eliminates jank.
- **Horizontal overflow slack on right-edge handles:** `.chapter` has `overflow-y: auto` (implying `overflow-x: auto`). When a word ends within 23 px of the right viewport edge on narrow margins, `.handle::after` (`width: 44px; left: -21px`) can push `scrollWidth > clientWidth`; adding `overflow-x: hidden` on `.chapter` prevents horizontal drift.
- **Stale Workbox ignore pattern:** [vite.config.ts:34](/home/oliver/Projects/bible-pwa/vite.config.ts:34) has `globIgnores: ['**/original.db']`, which does not match `original.db.gz` (it is only excluded because `.gz` is absent from `globPatterns`); `**/original/**` is safer.

---

## Part 2: Features & Improvements (Android & PWA, Ranked)

Ranked from the perspective of a keen Bible reader who loves the atlas and original-language features and wants a calm, native-feeling UI.

### 1. Return breadcrumb & scope filter for "Every use in the Bible"
- **Why it matters:** Word study is back-and-forth—you tap a verse in "Every use" (e.g. checking how Paul uses *dikaiosynē* or how *hesed* shifts in the Psalms), read two verses of context, and immediately want to jump back to the list at the same scroll position. Today, jumping out of "Every use" destroys the list ([OriginalSheet.svelte:244-247](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:244-247), [OriginalWords.kt:209-212](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/OriginalWords.kt:209-212)), and for 200+ use words you have to scroll through dozens of books to reach the NT or the current book.
- **Where it lives calmly:**
  - Reuse the exact existing study-notes return pattern: push the open word-use state onto `nav.trail` (PWA's `‹ ἀγάπη` top-left breadcrumb in [Reader.svelte:330-335](/home/oliver/Projects/bible-pwa/src/lib/reader/Reader.svelte:330-335)) and `notesTrail` (Android Back gesture in [ReaderScreen.kt:267-272](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/ReaderScreen.kt:267-272)).
  - Under the `uses` header, show a quiet scope strip (`All · OT · NT · This book`, or book-jump pills) *only* when a word appears in more than 2–3 books.
- **Rough cost:** Small–Medium (1–2 days across both apps).

### 2. Direct lookup of Greek/Hebrew words & Strong's numbers in Search
- **Why it matters:** `original.db` already ships all 17,237 `lexicon` entries (`strong`, `lemma`, `translit`, `gloss`), yet you can't look up a word you heard in a sermon or commentary (*hesed*, *paraklētos*, `G26`, `H2617`) without first finding a verse that contains it and long-pressing.
- **Where it lives calmly:** No new tab or search mode. In `SearchScreen` ([SearchScreen.svelte](/home/oliver/Projects/bible-pwa/src/lib/screens/SearchScreen.svelte), [SearchScreen.kt](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/search/SearchScreen.kt)), when `original.db` is installed and the query matches a Strong's code (`G26`, `H2617A`), lemma, or transliteration (e.g. `agape`, `hesed`), render 1–3 compact lexicon result rows above the Bible hits (`ἀγάπη · agapē · love — 116 times`) that open `OriginalSheet` straight on that word's entry and uses. Completely invisible for normal English queries.
- **Rough cost:** Small–Medium (1–2 days across both apps).

### 3. Inline translation comparison inside `OriginalSheet`
- **Why it matters:** A big reason to open the original languages is seeing *why* ESV, NIV, and NASB diverge on a phrase. Right now you have to dismiss `OriginalSheet`, re-select the verse, and open `CompareSheet` separately, losing the interlinear above it.
- **Where it lives calmly:** Make the small translation tag (`ESV`) at the end of the English verse line ([OriginalSheet.svelte:341](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:341), [OriginalWords.kt:261](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/OriginalWords.kt:261)) tappable whenever >1 translation is imported (with a subtle chevron). Tapping expands the other imported translations inline right beneath the active verse, bolding the corresponding word stems for the currently selected original word. Zero extra UI for single-translation users.
- **Rough cost:** Small (0.5–1 day across both apps).

### 4. "Note this word" & copy from the Original word detail card
- **Why it matters:** Currently nothing in the word detail card can be copied or sent to your margin notes—after discovering a great Hebrew/Greek nuance, you have to close the sheet, tap the verse, tap Write a Note, and manually retype the transliteration and meaning from memory.
- **Where it lives calmly:** Next to the `Every use in the Bible` pill ([OriginalSheet.svelte:377](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:377), [OriginalWords.kt:424](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/OriginalWords.kt:424)), add a quiet icon button (`PencilLine` / `EditNote`, "Add to note") that opens the verse's note editor with `λόγος (logos) — word: ` pre-filled or appended, and allow tapping the header word/transliteration to copy `λόγος (logos)` with a toast.
- **Rough cost:** Small (0.5–1 day across both apps).

### 5. Connect Topics and PWA Study Notes to the Atlas
- **Why it matters:** The atlas (`atlas.placesIn` / `atlas.mentions`) is great in the reader, but disconnected from personal topics (e.g., a "Paul's Journeys" or "Exile" topic with 20 passages) and from PWA's `StudySheet` (Android's `StudyNotesSheet` already has `onPlace` links in [ReaderScreen.kt:588](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/ReaderScreen.kt:588), while PWA's `StudySheet.svelte` does not yet link place names).
- **Where it lives calmly:**
  - In `TopicScreen` (both apps): show a single `Map` icon button in the top bar *only* when the topic's passages mention at least one located place, opening the Atlas focused on those places.
  - In PWA `StudySheet.svelte`: wire place links inside study notes/articles to open `AtlasScreen` (matching Android).
- **Rough cost:** Small (1 day across both apps).

### 6. Make Psalm superscriptions tappable for Original Text (`verse = 0` is already in `original.db`)
- **Why it matters:** `original.db` already bundles all **116 Hebrew Psalm superscriptions** at `verse = 0` (plus 41 ESV-tagged titles), packed with musical and historical terms (*Maskil*, *Miktam*, *Shir HaMa'alot*, *Lamnatzeach*). Both apps already detect superscriptions via `isSuperscription()` ([ChapterView.svelte:13](/home/oliver/Projects/bible-pwa/src/lib/reader/ChapterView.svelte:13), [ChapterPage.kt:562](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/ChapterPage.kt:562)), yet render them as inert headings so that bundled data is unreachable.
- **Where it lives calmly:** Either allow long-pressing a Psalm superscription row (treating it as verse `0`), or automatically include `verse = 0` as a "Superscription · Hebrew" section at the top when opening Original Text on Psalm verse 1. Zero visual clutter.
- **Rough cost:** Small (0.5 day across both apps).

### 7. Filter "Every use in the Bible" by English rendering (tap a BSB rendering pill)
- **Why it matters:** For polysemous biblical words (*ruach* = spirit / wind / breath; *nephesh* = soul / life / person; *sarx* = flesh / body / sinful nature), seeing `Translated in the BSB as spirit (232), wind (92), breath (27)` immediately makes you want to see *just* the "wind" or "breath" occurrences.
- **Where it lives calmly:** Turn the existing static rendering line ([OriginalSheet.svelte:374](/home/oliver/Projects/bible-pwa/src/lib/sheets/OriginalSheet.svelte:374), [OriginalWords.kt:421](/home/oliver/Projects/bible-app/app/src/main/java/com/oliver/bible/ui/reader/OriginalWords.kt:421)) into tappable inline links/chips (or add them as optional filter chips at the top of the "Every use" list) that filter the loaded verses by matching `stem()` in the active translation. No new sections added to the card.
- **Rough cost:** Medium (1–2 days across both apps; requires filtering across the active translation's verse texts in a worker/IO batch).

### 8. Offline Original Text control in PWA Settings + smoother Android ↔ iPhone study sync
- **Why it matters:** Because `original.db.gz` (14 MB compressed, ~54 MB with index) downloads lazily in the PWA, opening Original Text for the first time on a flight or retreat fails, and there is no way to inspect or clear/re-download it if corrupted. Meanwhile, a reader using both Android and iPhone PWA has to manually export JSON → transfer → import every time they take notes on one device (and reading position/recents aren't carried over).
- **Where it lives calmly:**
  - In PWA [SettingsScreen.svelte](/home/oliver/Projects/bible-pwa/src/lib/screens/SettingsScreen.svelte), add one row under Bibles (or Backup): `Original text (Hebrew & Greek)` showing `Download (14 MB)` or `On this phone · 54 MB` (with `Remove` / `Re-download` in its `⋯` menu).
  - For cross-device sync (optional phase 2): add an optional folder/WebDAV/Gist sync target behind the existing Backup group so both apps merge the exact same JSON schema without adding accounts or cloud lock-in.
- **Rough cost:** Small (0.5 day) for the PWA Settings offline download/manage row; Medium–Large (3–5 days) for automated sync.
