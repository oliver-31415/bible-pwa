# Round 2 Review — Bible PWA (iOS)

Reviewed commit `3866166`, all 53 screenshots in `review/shots-2/` (dark and light), the full source in `src/`, and parity against the Android app (`/home/oliver/Projects/bible-app`, rounds 1–8). `npx vitest run` and `npm run build` both pass.

## What's Done Well

Round 1's biggest swings landed cleanly:
- **Menu portal (`Menu.svelte`):** Portalling `.veil` and `.menu` to `document.body` fixed the clipping under `<header>`'s backdrop-filter stacking context; `d-08-menu.png` and `l-02-menu.png` look sharp.
- **Tinted selection capsule & typography:** The dark Plum tint lift (tone 62) reads effortlessly on dark pages (`6.28:1` on `#121214`), `t-title1` and `16px` inputs are in place, and the paper page (`l-08-paper.png`) looks genuinely like a printed page.
- **Undimmed study sheet with live verse stepping (`d-16-study-notes.png`, `l-07-study-notes.png`):** Seeing Romans 8:6 highlighted above its study notes while stepping with `<` / `>` is a huge UX upgrade for daily study.
- **Edge-swipe back & grouped Settings (`d-30-settings.png`, `l-06-settings.png`):** The overall iOS hierarchy feels calm, restrained, and cohesive.

The items below focus on (1) regressions and rough edges introduced by Round 1's fixes, (2) daily-study parity gaps with the Android app, and (3) UIKit & VoiceOver polish a demanding iPhone user will catch.

---

## Findings (15 items, best first)

### 1. Undimmed `StudySheet` leaves the reader live underneath (chapter swipe, pushed screens behind the sheet, buried bottom verses, stale `maxHeight`, and VoiceOver trap)
- **File:** `src/lib/sheets/StudySheet.svelte:173-193`, `src/lib/reader/Reader.svelte:56-85,228-241`, `src/lib/reader/ChapterView.svelte:419,428`, `src/lib/ui/Sheet.svelte:146,178`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:** Round 1's `.scrim.clear { pointer-events: none }` makes the exposed top third of the reader fully interactive while `StudySheet` stays pinned at `z-index: 41`:
  1. Swiping sideways on the exposed verses turns to the next chapter while `StudySheet` remains open showing the *previous* chapter's notes.
  2. Tapping `Search`, `Notes and topics`, or `Settings` in the exposed top bar pushes a full screen *underneath* `StudySheet`.
  3. Opening `StudySheet` (64% height) on the last verses of a chapter (e.g. Romans 8:38–39) buries them behind the sheet because `ChapterView.svelte:428` only pads `120px` + `.end` (`40px`), so `scrollIntoView({ block: 'start' })` hits bottom.
  4. `StudySheet.svelte:180` reads `innerHeight > innerWidth` once on render (non-reactive), so rotating portrait → landscape leaves the sheet stuck at `64%`.
  5. With `.scrim.clear` having `pointer-events: none` and `aria-hidden="true"`, tapping blank space above cannot dismiss the sheet and there is no visible Close button — VoiceOver users have no reachable dismiss control (nor on `Navigator`, `ReadingSheet`, or `CompareSheet`).
- **Exact change:**
  1. In `Reader.svelte:57`, bail out of `down()` when `nav.sheet` is open (`if (animating || nav.sheet || ...)`). When any header action (`Search`, `Library`, `Navigator`, `Settings`) runs while a sheet is open, call `nav.closeSheet()` first (or do it inside `nav.push()`).
  2. In `ChapterView.svelte:428`, add extra bottom padding while an undimmed study sheet is open (e.g. `padding-bottom: calc(var(--safe-bottom) + 120px + var(--kb, 0px) + var(--study-pad, 0px))` where `--study-pad` is `64dvh` while `nav.sheet?.kind === 'study' && !nav.sheet.place?.article`).
  3. In `StudySheet.svelte:180`, bind `innerHeight` and `innerWidth` on `<svelte:window>` (or use CSS `@media (orientation: portrait)`) so `maxHeight` reacts to rotation.
  4. Add an iOS circular `×` close button (`aria-label="Close"`) in the header trailing slot of `StudySheet` (and `Navigator`, `ReadingSheet`, `CompareSheet`), matching Apple Maps / Books sheets so tapping or VoiceOver can always dismiss cleanly.

---

### 2. `StudySheet` navigation parity regressions: `‹ Study notes` breadcrumb doesn't jump back, `articleScroll` isn't restored, and verse links from `Library`/`Search` leave you stuck on the pushed screen
- **File:** `src/lib/reader/Reader.svelte:245`, `src/lib/sheets/StudySheet.svelte:63-67,114-126`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:** Comparing against Android (`ReaderScreen.kt:252-256`, `LibraryScreen.kt:175`, `StudyNotesSheet.kt`):
  1. Following a link from Romans 8:6 Study notes to Galatians 5:16 and tapping `‹ Study notes` (`Reader.svelte:245`) reopens Romans 8:6's undimmed sheet *on top of Galatians 5* because it never calls `reader.jumpTo(...)` back to `last.ref`.
  2. Opening an Index article from `Library` or a study note from `Search` and tapping a verse link (`StudySheet.svelte:124-125`) jumps the reader in the background and dismisses the sheet, but never calls `nav.home()` — leaving the user stranded on `Library` or `Search`.
  3. `StudyPlace` defines `articleScroll` (`nav.svelte.ts:26`), yet `StudySheet.svelte:115` hardcodes `notesScroll: anchor ? 0 : scroller?.scrollTop ?? 0` and never saves or restores `articleScroll`. Leaving a long Introduction or Essay via a verse link and tapping `‹ Study notes` drops you back at the top of the article.
- **Exact change:**
  1. In `Reader.svelte:245`, before `nav.open(last)`, if `last.kind === 'study' && last.ref`, call `reader.jumpTo(last.ref.book, last.ref.chapter, last.place?.verse ?? last.start, false)`.
  2. In `StudySheet.svelte:124-125`, call `nav.home()` alongside `reader.jumpTo(...)` and `sheet.dismiss()` (and in `StudySheet.svelte:218`, the mention click handler, call `nav.home()` too if opened from a pushed screen).
  3. In `StudySheet.svelte:115`, save `articleScroll: anchor ? scroller?.scrollTop ?? 0 : 0`, and restore `place.articleScroll` in an `$effect` once `article` finishes loading and renders.

---

### 3. Round 1 keyboard fixes have four regressions (`Add Verse` trapped in `#keyboard-primer`, `Search` not primed, `AnnotateSheet` inline topic input doesn't focus and auto-zooms at `15px`, inline `NoteEditor` opens behind `--kb`)
- **File:** `src/lib/screens/TopicScreen.svelte:114,153`, `src/lib/reader/Reader.svelte:238`, `src/lib/screens/SearchScreen.svelte:41-44`, `src/lib/sheets/AnnotateSheet.svelte:109-119,158,163`, `src/lib/ui/NoteEditor.svelte:59-64`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:**
  1. `TopicScreen.svelte:114` calls `primeKeyboard()`, then mounts `<input autofocus>` (`L153`). iOS Safari ignores HTML `autofocus` on dynamically mounted nodes, so focus stays stuck on the hidden `#keyboard-primer` and everything the user types vanishes into thin air.
  2. `Reader.svelte:238` pushes `SearchScreen` without `primeKeyboard()`, and `SearchScreen.svelte:42` runs `setTimeout(() => field?.focus(), 350)` outside the tap's user activation — iOS Safari refuses to open the keyboard.
  3. `AnnotateSheet.svelte:109-119` swaps `+ New Topic` for `<input class="chip input">` without focusing it, and `.chip` (`L158`) was missed in Round 1's `16px` pass — at `15px`, tapping it triggers iOS viewport auto-zoom.
  4. `NoteEditor.svelte:62` calls `area.focus({ preventScroll: true })` and never scrolls the inline editor above `--kb`, so tapping the note FAB on a lower verse in `ChapterView` opens the inline editor behind the iOS keyboard.
- **Exact change:**
  1. In `TopicScreen.svelte:153`, bind the reference input (`bind:this={refField}`) and call `refField?.focus()` inside a `$effect` when `adding` turns true (after `tick()`), matching `TopicDialog.svelte`.
  2. In `Reader.svelte:238`, call `primeKeyboard()` before `nav.push({ kind: 'search' })`, and focus `field?.focus()` in `SearchScreen`'s `onMount` immediately (synchronously after mount, not after a `350ms` timeout).
  3. In `AnnotateSheet.svelte:109-119,158,163`, add `font-size: 16px` to `.chip.input` and focus the input via an action/effect when `newTag != null`.
  4. In `NoteEditor.svelte:62-64`, after focusing (and when `visualViewport` settles), call `area.scrollIntoView({ block: 'nearest', behavior: 'smooth' })` when `buttons` is true (inline mode).

---

### 4. Sheet drag regressions: `touchcancel` can dismiss instead of snapping back, horizontal swipes on Navigator's recents drag the sheet down, and tapping header buttons jitters the sheet
- **File:** `src/lib/ui/Sheet.svelte:87-140`, `src/lib/sheets/Navigator.svelte:130`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:** Round 1's touch rewrite solved scroll-vs-drag, but left three bugs in `Sheet.svelte`:
  1. `L134` wires `touchcancel` to `touchEnd`, which calls `release()` (`L124-126`). If iOS cancels the touch (notification banner, edge gesture, system alert) after a downward pull, `release()` can **dismiss** the sheet instead of cancelling and snapping `drag = 0` (unlike `cancel()` on `L96-100`).
  2. `touchMove` (`L114-123`) only checks `y - touchStartY >= 6` with no `dx` comparison. Swiping `.recents` (`Navigator.svelte:130`) horizontally at `scrollTop === 0` with slight downward drift hits `e.preventDefault()`, kills the horizontal scroll, and pulls the sheet down.
  3. `ownsDrag` (`L106`) only excludes `input, textarea, [data-no-sheet-drag]`, not `button`. Pressing `Cancel`, `Save`, `Back`, tabs, or `<`/`>` inside `.head` triggers `down(e, false)` → `dragging = true` immediately on pointerdown, disabling transitions and dragging the sheet by 1–4 px under a normal tap.
- **Exact change:**
  1. Add `touchCancel() { touching = false; dragging = false; drag = 0 }` and bind `el.addEventListener('touchcancel', touchCancel)` at `Sheet.svelte:134`.
  2. Track `touchStartX` in `touchStart` and add a direction lock in `touchMove`: if `Math.abs(x - touchStartX) > Math.abs(y - touchStartY)`, set `touching = false` and return so horizontal scrollers (`.recents`, segmented controls) keep the gesture.
  3. In `Sheet.svelte:106`, exclude `button, a` from `ownsDrag` (or require a 6 px vertical threshold in `down(e, false)` before setting `dragging = true`, matching `touchMove`).

---

### 5. Back-button label regressions: stale titles leak across pushes (showing `‹ Study`/`‹ Settings` when returning to `Search`), scrolled small titles collide with long Back labels and Topic's 3-icon toolbar, and `Navigator` still hardcodes `‹ Back`
- **File:** `src/lib/nav.svelte.ts:51-95`, `src/lib/ui/Page.svelte:34-39,107-115`, `src/lib/screens/SearchScreen.svelte:122`, `src/lib/screens/TopicScreen.svelte:111-122`, `src/lib/sheets/Navigator.svelte:88`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:**
  1. `nav.pop()` and `nav.home()` never clear `nav.titles[depth]`, and `SearchScreen` doesn't use `<Page>` so it never writes `nav.titles[depth]`. If you open `Library` (`nav.titles[1] = 'Study'`) or `Settings` (`nav.titles[1] = 'Settings'`), go back, open `Search` (depth 1), and tap a Topic (depth 2), `TopicScreen`'s Back button says **`‹ Study`** or **`‹ Settings`** instead of `‹ Search`.
  2. `Page.svelte:108-110` pins `.small` with fixed `left: 90px; right: 90px`. A Back label like `‹ Revelation 22` or `‹ Philippians 4` is ~138 px wide, and `TopicScreen`'s 3 trailing icons (`Share` + `Plus` + `Menu`, `TopicScreen.svelte:113-121`) take ~132 px — directly overlapping the centered small title when scrolled.
  3. `Navigator.svelte:88` (visible in `d-03-romans.png`) still says `‹ Back` instead of `‹ Books` (on chapters) and `‹ {book.short}` (on verses).
- **Exact change:**
  1. In `nav.svelte.ts`, delete `this.titles[d]` for popped depths in `pop()` and `home()`, and have `SearchScreen` set `nav.titles[depth] = 'Search'` on mount.
  2. In `Page.svelte`, measure or clamp `.back` (e.g. `max-width: 110px; overflow: hidden; text-overflow: ellipsis`) and reserve symmetric insets based on the actual left/right slot widths (or fall back `.back` to `'Back'` when `title.length > 10` or when `actions` has >1 button, and widen `.small` inset to `124px` when needed).
  3. In `Navigator.svelte:88`, change `<span>Back</span>` to `<span>{stage.kind === 'verses' ? getBook(stage.book).short : 'Books'}</span>`.

---

### 6. `SettingsScreen` nests `<button>` inside `<button>` (breaks VoiceOver), still has a stray top hairline on Appearance, misaligns the Backup divider at 16 pt, and fades `ImportButton` rows on press
- **File:** `src/lib/screens/SettingsScreen.svelte:95-118,142`, `src/lib/ui/ImportButton.svelte:15`, `src/lib/ui/Group.svelte:22`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:** Verified in both code and `d-30-settings.png` / `l-06-settings.png`:
  1. `SettingsScreen.svelte:95-102` renders `<Menu>` (a `<button class="anchor">`) inside `<Row onclick={...}>` (a `<button class="cell">`). Nested interactive `<button>` elements are invalid HTML and cause VoiceOver on iOS to swallow the `⋯` Remove button.
  2. Round 1 fixed `Group.svelte` to remove the stray first-row hairline on `Row`, but `SettingsScreen.svelte:142` **kept** `.padded::before, .colours::before`, leaving a visible stray top hairline across the top of the `Appearance` card (`d-30-settings.png`, pixel row `y=1819`).
  3. In `d-30-settings.png` and `l-06-settings.png`, the divider between `Back Up` and `Restore` starts at `16pt` instead of `58pt` (misaligned with the leading icon) because `ImportButton.svelte:15` wraps `<Row>` in `<button class="picker cell pressable">` without `--inset: 58px`. That `.pressable` class also applies `opacity: 0.4` on tap instead of `Row`'s UIKit `--fill-3` highlight (while `Back Up` directly above it uses `--fill-3`).
- **Exact change:**
  1. In `Row.svelte`, when trailing interactive controls are present (or via a `role="button"` container / split hit target where the leading+body area is the `<button>` and `trailing` sits as a sibling inside the flex row), ensure `<Menu>` is never nested inside a `<button>`.
  2. In `SettingsScreen.svelte:142`, delete `.padded::before, .colours::before` — `Group.svelte:22` (`:global(> :not(:first-child))::before`) already draws the hairline between `.cell` children and cleanly skips the first child.
  3. In `ImportButton.svelte:15`, remove `class="pressable"` when `row` is true, apply `background: var(--fill-3)` on `:active` (matching `Row.svelte`), and forward `--inset: 58px` (or let `ImportButton` expose `pick()` so `SettingsScreen` uses `<Row title="Restore" tinted onclick={() => restorePicker.pick()}>` directly — eliminating the double-wrapper completely).

---

### 7. Menu portal edge cases: `setTimeout(item.run, 120)` breaks iOS user activation, `.veil` doesn't block touch scroll, tall menus clip without scrolling, and `Escape` doesn't close it
- **File:** `src/lib/ui/Menu.svelte:20-49,56-93`
- **Verdict:** Fix
- **Priority:** Should
- **Dark mode only:** No
- **Why:**
  1. `Menu.svelte:48` delays `item.run` by `120ms`. On iOS Safari, `120ms` inside `setTimeout` is outside synchronous user activation — any menu item that calls `primeKeyboard()`, `navigator.share()`, or `<input type="file">.click()` will be blocked or feel sluggish.
  2. `.veil` (`L57,80`) has no `touch-action: none` or `ontouchmove` prevention, so dragging while a menu is open scrolls the page behind it.
  3. `.menu` (`L81-87`) has `overflow: hidden` with no `max-height` or `overflow-y: auto` and no viewport edge clamping. In landscape (or with 6+ installed translations), the menu clips off-screen with unreachable items.
  4. Unlike `Sheet.svelte:144`, `Menu.svelte` has no `Escape` key handler for hardware keyboards.
- **Exact change:**
  1. Call `item.run()` synchronously in `choose(item)` right after `open = false` (drop the `120ms` `setTimeout`).
  2. Add `touch-action: none` and `ontouchmove={(e) => e.preventDefault()}` on `.veil`, and close on `Escape` via `<svelte:window onkeydown={(e) => open && e.key === 'Escape' && (open = false)} />`.
  3. On `.menu`, set `max-height: calc(100dvh - 32px); overflow-y: auto;` and clamp `top`/`bottom`/`left`/`right` in `toggle()` to keep at least `12px` inside the viewport.

---

### 8. Landscape `#app` safe-area inset creates mismatched vertical letterbox bars
- **File:** `src/app.css:165`, `src/lib/ui/Sheet.svelte:180-182`
- **Verdict:** Fix
- **Priority:** Should
- **Dark mode only:** No
- **Why:** `app.css:165` shrinks `#app` with `left: var(--safe-left); right: var(--safe-right)`. In landscape on any Dynamic Island iPhone (`59pt` horizontal inset), `body`'s `--bg` (`#ffffff` / `#121214`) bleeds through as two vertical strips on either side of grouped screens (`Library`, `TopicScreen`, `SettingsScreen` use `--bg-grouped`: `#f2f2f7` / `#000`), translucent navigation bars stop abruptly before the screen edges, and `position: fixed` sheets (`Sheet.svelte:180-182`) span `left: 0; right: 0` wider than `#app`. On native iOS, every background and navigation bar fills edge-to-edge while inner content and bar controls respect `safe-area-inset-left/right`.
- **Exact change:** Change `#app` in `src/app.css:165` to `position: fixed; inset: 0;` and apply `padding-left: var(--safe-left); padding-right: var(--safe-right);` to the inner horizontal containers (`.bar`, `.content`, `.chapter`, `.dock`, `.sheet .head`, `.sheet .body`, `SearchScreen` header/results).

---

### 9. `TopicScreen` Add Verse parity gaps: inverted ranges (`rom 8:10-5`) save `verseStart > verseEnd`, and the note field lacks live link highlighting
- **File:** `src/lib/screens/TopicScreen.svelte:97-98,155-156`
- **Verdict:** Fix
- **Priority:** Should
- **Dark mode only:** No
- **Why:**
  1. Typing `rom 8:10-5` parses `verse: 10, verseEnd: 5`. `TopicScreen.svelte:98` sets `const end = r.verseEnd ?? start` without clamping `Math.max(start, r.verseEnd)`, saving a broken inverted passage (`10..5`) that won't match verses in `ChapterView`.
  2. Android Round 7 #5 replaced the plain note textarea in Add Verse with live reference link colouring (the same editor as inline notes) because the static `"References in the note will link."` hint doesn't show *which* typed references actually parsed. The PWA already has `<NoteEditor buttons={false}>` ready to drop in (`d-28-add-verse.png`).
- **Exact change:**
  1. In `TopicScreen.svelte:98` (and the preview hint on `L154`), compute `const end = r.verseEnd != null ? Math.max(start, r.verseEnd) : start` (or disable `canConfirm` when `r.verseEnd != null && r.verseEnd < start`).
  2. Replace the `<textarea>` + static hint at `TopicScreen.svelte:155-156` with `<NoteEditor bind:text={note} buttons={false} autofocus={false} highlightLinks={settings.value.noteLinks} placeholder="Note (optional)" oncancel={() => {}} onsave={() => {}} />`.

---

### 10. Daily-study parity with Android: dead `"Study"` search tab without a study Bible, missing `StudySheet` scrolled header hairline, generic `"Introduction"` menu item, missing `"· Study notes"` badge in Settings, and unguarded `Reader.turn()`
- **File:** `src/lib/screens/SearchScreen.svelte:143`, `src/lib/sheets/StudySheet.svelte:183,299`, `src/lib/reader/Reader.svelte:87-104,186`, `src/lib/screens/SettingsScreen.svelte:95`
- **Verdict:** Fix
- **Priority:** Should
- **Dark mode only:** No
- **Why:** Five small parity gaps that Android settled across Rounds 5–8 and that matter every day:
  1. `SearchScreen.svelte:143` always renders the `Study` tab even when no study Bible is installed, giving users a permanently empty tab.
  2. `StudySheet.svelte:183` never adds a `0.5px` bottom hairline under `.head` when `.body` scrolls (`d-16-study-notes.png`, `d-18-book-intro.png`), so scrolling text clips abruptly against the sticky header (compare `Page.svelte:43`).
  3. `Reader.svelte:186` labels the overflow item `"Introduction"` instead of `"Introduction to ${chapterName(current.book)}"` (Android `ReaderScreen.kt`), which is ambiguous alongside `"Articles"` and `"Reading"`.
  4. `SettingsScreen.svelte:95` shows only `t.name` without indicating which installed Bible carries study notes (Android `SettingsScreen.kt` appends `· Study notes`), which matters once you have 2+ translations.
  5. `Reader.svelte:87` (`turn(dir)`) doesn't guard `if (animating) return`, so a quick double-tap on the bottom capsule's `<`/`>` buttons overlaps two 300 ms timers and skips/glitches chapters.
- **Exact change:**
  1. In `SearchScreen.svelte:143`, compute `const sources: Source[] = $derived(reader.hasStudy ? ['bible', 'mine', 'study'] : ['bible', 'mine'])`.
  2. In `StudySheet.svelte`, track `let scrolled = $state(false)` from `scroller`'s `onscroll` and apply `box-shadow: 0 0.5px 0 var(--separator)` on `.head.scrolled`.
  3. In `Reader.svelte:186`, change `label: 'Introduction'` to `label: \`Introduction to ${chapterName(current.book)}\``.
  4. In `SettingsScreen.svelte:95`, pass `subtitle={t.hasStudy ? \`${t.name} · Study notes\` : t.name}` (exposing `hasStudy` on translation metadata or checking `reader.studyTranslationId`).
  5. In `Reader.svelte:87`, add `if (animating) return` at the top of `turn(dir)`.

---

### 11. Animation duration mismatches cut off transitions early, and `prefers-reduced-motion` is unsupported
- **File:** `src/lib/nav.svelte.ts:90`, `src/App.svelte:163`, `src/lib/ui/Sheet.svelte:53,192`, `src/app.css`
- **Verdict:** Fix
- **Priority:** Should
- **Dark mode only:** No
- **Why:**
  1. `nav.pop()` (`nav.svelte.ts:90`) removes the pushed screen after `340ms`, while `App.svelte:163` animates `.layer` for `380ms` — the screen snaps out of existence 40 ms before finishing its slide.
  2. `Sheet.dismiss()` (`Sheet.svelte:53`) unmounts the sheet after `320ms`, while `.sheet` (`L192`) animates for `420ms` — cutting off the final 100 ms of the iOS spring deceleration and making every sheet disappear with a visible snap.
  3. Neither `app.css` nor any component respects `@media (prefers-reduced-motion: reduce)`, which iOS exposes directly from *Settings → Accessibility → Motion → Reduce Motion*.
- **Exact change:**
  1. Align `nav.pop()`'s timeout to `380ms` (or listen for `transitionend` with a `400ms` fallback), and align `Sheet.dismiss()` to `420ms` (or shorten `.sheet` exit transition to `0.32s` when `.closing` is true, matching UIKit's snappier dismiss curve).
  2. Add a `@media (prefers-reduced-motion: reduce)` block in `src/app.css` that collapses transition/animation durations to `0.01ms` and guards `behavior: 'smooth'` scrolls.

---

### 12. VoiceOver accessibility gaps across controls (unnamed swatches, abbreviated book tiles, unlabelled slider, un-disabled FAB, nested footnote button)
- **File:** `src/lib/reader/Reader.svelte:261,276`, `src/lib/ui/TopicDialog.svelte:44`, `src/lib/screens/Library.svelte:129`, `src/lib/sheets/ReadingSheet.svelte:46,55`, `src/lib/sheets/Navigator.svelte:144,153`, `src/lib/reader/ChapterView.svelte:350-370`
- **Verdict:** Fix
- **Priority:** Should
- **Dark mode only:** No
- **Why:** A VoiceOver pass across the interactive elements turns up six concrete issues:
  1. All 6 highlight swatches (`Reader.svelte:261`) read `"Highlight"`, all 8 topic swatches (`TopicDialog.svelte:44`) read `"Colour"`, and all filter swatches (`Library.svelte:129`) read `"Filter colour"` with no colour name or `aria-pressed` state.
  2. `Navigator.svelte:144` renders `{b.short}` (`"Exod"`, `"Phlm"`, `"1 Thess"`) with no `aria-label={b.name}` and no `aria-current="page"` on the active book/chapter tile (`L144,153`).
  3. `ReadingSheet.svelte:46` has `<input type="range">` with no `aria-label="Text size"` or `aria-valuetext="{Math.round(s.textScale * 100)}%"`, and the font cards (`L55`) lack `aria-pressed={s.font === f.id}`.
  4. `Reader.svelte:276` dims the note FAB with `class:off={!contiguous}` without setting `disabled={!contiguous}` (unlike `Compare translations` on `L272`), so VoiceOver announces it as active and tapping it silently does nothing.
  5. `ChapterView.svelte:358,369` places `<button class="fn">` inside a `role="button"` `.verse` container (nested interactive elements) and gives footnote markers no accessible label (VoiceOver just reads `"a"` or `"1"`).
- **Exact change:** Add colour names to `HIGHLIGHTS` / `TAG_COLORS` and set `aria-label` + `aria-pressed` on all swatches, filter pills, and font cards; set `aria-label={b.name}` and `aria-current={... ? 'page' : undefined}` on Navigator tiles; add `aria-label="Text size"` and `aria-valuetext` on the Reading slider; add `disabled={!contiguous}` on `.fab`; and add `aria-label="Footnote {bit.text}"` on `.fn` (avoiding `role="button"` wrapping interactive children, or marking verses cleanly with `aria-selected={selection.has(v)}`).

---

### 13. UIKit separator & press-state consistency: full-bleed hairlines in `ReadingSheet`/`ImportSheet`, missing `:active` states on pills/swatches/summary, and opacity-fading list rows in `StudySheet`
- **File:** `src/lib/sheets/ReadingSheet.svelte:128`, `src/lib/sheets/ImportSheet.svelte:75`, `src/lib/screens/Library.svelte:127-130`, `src/lib/screens/TopicScreen.svelte:126`, `src/lib/sheets/StudySheet.svelte:253,272,325`
- **Verdict:** Restyle
- **Priority:** Should
- **Dark mode only:** No
- **Why:**
  1. `ReadingSheet.svelte:128` (`d-13-reading-sheet.png`, Show switches card) and `ImportSheet.svelte:75` draw row separators with `box-shadow: 0 -0.5px 0 var(--separator)`, which runs edge-to-edge across the entire card width instead of UIKit's `16px`-inset separator used everywhere else (`Group.svelte`, `Library.svelte`).
  2. Highlight filter pills (`Library.svelte:127-130`), topic/accent colour swatches (`SettingsScreen.svelte:124`, `TopicDialog.svelte:44`), and the tappable topic summary (`TopicScreen.svelte:126`) have zero `:active` press feedback.
  3. `StudySheet.svelte:253,272` (`Maps` and `Articles` list rows) use `.pressable` (`opacity: 0.4`), whereas native iOS table rows (and `Row.svelte` / `Library.svelte` cells) highlight their background to `--fill-3` on press.
- **Exact change:**
  1. Replace `box-shadow: 0 -0.5px 0 var(--separator)` in `ReadingSheet.svelte:128` and `ImportSheet.svelte:75` with `position: relative` + `::before { content: ''; position: absolute; top: 0; left: 16px; right: 0; height: 0.5px; background: var(--separator); }` (or reuse `<Group>`).
  2. Add `.pressable` (or subtle `transform: scale(0.94)` on swatches, `background: var(--fill-3)` on `.summary:active` and `.pill:active`).
  3. On `StudySheet.svelte`'s `.item` and `.mention` rows, swap `.pressable` for full-bleed `--fill-3` active highlighting (`margin: 0 -20px; padding: 12px 20px; &:active { background: var(--fill-3); }`).

---

### 14. Empty states: blank dead-ends when Index or Navigator filtering finds nothing, and inconsistent empty views vs `SearchScreen`
- **File:** `src/lib/screens/Library.svelte:90,114,122,153-161`, `src/lib/sheets/Navigator.svelte:139-148`, `src/lib/screens/TopicScreen.svelte:132`, `src/lib/sheets/StudySheet.svelte:210`
- **Verdict:** Restyle
- **Priority:** Should
- **Dark mode only:** No
- **Why:**
  1. Typing a non-matching query in `Library → Index` (`Library.svelte:153-161`) or `Navigator` (`Navigator.svelte:139-148`) renders an empty white/black void with no feedback — the user can't tell whether it's still loading or nothing matched.
  2. `SearchScreen.svelte:152-156` follows iOS 17 `ContentUnavailableView` (48 px muted icon, title, subtitle), while `Library` (`Topics`, `Notes`, `Highlights`), `TopicScreen`, and `StudySheet` render plain text with no icon and inconsistent spacing (`StudySheet.svelte:210` is left-aligned plain text `"Nothing on these verses."`).
- **Exact change:** Add `"No matching subjects"` / `"No matching books"` empty states when `query.trim()` yields zero results in `Library` Index and `Navigator`, and extract a small `<Empty icon={...} title={...} detail={...} />` component (matching `SearchScreen`'s `ContentUnavailableView` geometry) used across `Library`, `TopicScreen`, `Navigator`, and `StudySheet`.

---

### 15. Dark-mode white-on-tint contrast (`2.98:1`) on filled buttons, plus two minor background-housekeeping bugs (SW reload during idle note draft & duplicate precache entries)
- **File:** `src/lib/settings.svelte.ts:122-125`, `src/lib/reader/Reader.svelte:363-364`, `src/lib/sheets/Navigator.svelte:201-202`, `src/lib/screens/Welcome.svelte:34-35`, `src/lib/updates.ts:18-19`, `vite.config.ts:16,34`
- **Verdict:** Restyle (and Fix)
- **Priority:** Could
- **Dark mode only:** Yes (contrast part); No (`updates.ts` / `vite.config.ts`)
- **Why:**
  1. **Dark mode only:** Raising dark `--tint` to HCT tone 62 (`rgb(167, 133, 222)` in `d-01-reader.png`) made text/icons on dark backgrounds crisp (`6.28:1`), but dropped `#fff` labels/icons *on top of* `--tint` (`.fab`, Navigator's `.goto` `"Go to John 3:16"`, Welcome's `"Add Bible"`) to **`2.98:1`** (below WCAG AA `4.5:1` for normal/headline text).
  2. `updates.ts:19` only treats the user as `busy()` while an `<input>`/`<textarea>` is actively focused. If you open `AnnotateSheet`, `TopicDialog`, or `Add Verse`, dismiss the keyboard, and switch apps to copy a quote, `visibilitychange -> hidden` triggers `update(true)` and reloads the app, discarding your unsaved draft.
  3. `vite.config.ts:16` (`includeAssets`) and `L34` (`workbox.globPatterns`) still overlap, so `dist/sw.js` precaches 7 icon/font-license files twice (verified in `npm run build`).
- **Exact change:**
  1. Export a second CSS custom property `--tint-fill` (same as `--tint` in light mode; HCT tone `46`–`48` in dark mode, giving `≥ 4.6:1` against `#fff`) and use `background: var(--tint-fill)` on `.fab`, `.goto`, and Welcome's `.button`.
  2. In `updates.ts:19`, also treat any open form/editor sheet (`nav.sheet?.kind === 'annotate' || nav.sheet?.kind === 'topicEdit' || nav.sheet?.kind === 'import'`, or any mounted `<textarea>` / `[data-editing]`) as `busy()`.
  3. In `vite.config.ts:16`, remove `includeAssets` (since `workbox.globPatterns` on `L34` already includes `png,svg,txt`).

---

## Verdict

Round 1 solved the big structural blockers and the app already feels genuinely iOS-native, so fixing the `StudySheet` interaction/navigation regressions, keyboard priming edge cases, and sheet-drag bugs in this round will make it ready for daily iPhone reading.
