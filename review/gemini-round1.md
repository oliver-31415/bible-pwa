# Round 1 Review — `bible-pwa` (iOS Web App)

> **Scope & method:** Full peer review of `src/`, `index.html`, `vite.config.ts`, generated `dist/sw.js`, and all 37 screenshots in `review/shots-1/` (inspected programmatically via pixel/color/hairline measurements and OCR, as this agent harness reads PNGs as bytes rather than multimodal images), checked against the Android round 5–8 decisions and `src/lib/data/`. Note that the review also accounts for the in-progress edits landed in `src/lib/keyboard.ts`, `src/lib/ui/Sheet.svelte`, `src/lib/reader/ChapterView.svelte`, `src/App.svelte`, `src/lib/db/worker.ts`, and `src/lib/screens/SettingsScreen.svelte`.

---

## Findings (15 items, highest impact first)

### 1. Switching translations leaves the current chapter stuck on the old Bible
- **Where:** `src/lib/reader/Reader.svelte:182-186`, `src/lib/reader/ChapterView.svelte:159-165`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:** `Reader.svelte` keys the pager's `{#each pages}` loop solely by book and chapter (`p.ref!.book * 1000 + p.ref!.chapter`), omitting `t.id`. Meanwhile, `ChapterView.svelte` only calls `loadText()` and `loadStudy()` inside `onMount()`. When the owner picks another translation from the top-bar menu (`reader.selectTranslation(id)`), the top bar switches to the new abbreviation (e.g. `ESV`), `ChapterView` is reused without remounting, and the scripture text, headings, and footnotes stay frozen on the previous translation until the user swipes to another chapter. (On Android, `ReaderScreen.kt:217` wrapped the pager in `key(translation.id)`.)
- **Exact change:** Include `t?.id` in the `{#each}` key at `src/lib/reader/Reader.svelte:182` (e.g. `` `${t?.id}:${p.ref!.book}:${p.ref!.chapter}` ``), or replace the `onMount` calls in `src/lib/reader/ChapterView.svelte:159-165` with an `$effect` that tracks `translationId`, resets `loaded = false`, and reloads verses, headings, and footnotes before `reader.target` scrolls back to `visibleVerse`.

### 2. Backup Restore is unusable on iPhone because `ImportButton` filters out `.json`
- **Where:** `src/lib/ui/ImportButton.svelte:9-13`, `src/lib/screens/SettingsScreen.svelte:94-96`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:** `SettingsScreen.svelte:41` exports study backups as `bible-study-YYYY-MM-DD.json` (`type: 'application/json'`), then uses `<ImportButton onpick={restore}>` to pick them back. `ImportButton.svelte:13` hardcodes `accept=".epub,.xml,.zip,application/epub+zip,application/xml,text/xml,application/zip"`. iOS's `UIDocumentPickerViewController` strictly enforces `accept`, so every `.json` backup file is greyed out and unselectable on a real iPhone. (The comment at `ImportButton.svelte:2` already notes that iOS cannot reliably filter EPUBs by `accept` anyway.)
- **Exact change:** Add an optional `accept?: string` prop to `src/lib/ui/ImportButton.svelte` (omit `accept` by default so iOS Files allows EPUBs reliably, and pass `accept=".json,application/json"` from `src/lib/screens/SettingsScreen.svelte:94`).

### 3. `Menu` inside `backdrop-filter` headers traps its dismiss veil to 48 px and clips off-screen
- **Where:** `src/lib/ui/Menu.svelte:28-56`, `src/lib/reader/Reader.svelte:203-216,273-274`, `src/lib/ui/Page.svelte:79-80`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:** `<Menu>` renders `.veil` (`position: fixed; inset: 0`) and `.menu` (`position: fixed; z-index: 61`) directly inside its parent DOM node. In `Reader.svelte`, both the translation picker and `⋯` menu live inside `<header class="bar">`, which has `backdrop-filter: saturate(180%) blur(20px)` and `z-index: 5` (same for `Page.svelte`'s `.bar.edge` once scrolled). Under CSS Filter Effects Level 2 and WebKit, `backdrop-filter` establishes both a stacking context and a containing block for `position: fixed` descendants:
  1. `.veil` is clamped to the 48 px header height, so tapping scripture outside the menu fails to dismiss it and instead selects a verse underneath.
  2. `.menu` is trapped at `z-index: 5`, underneath `.dock` (`z-index: 6`), so tall menus or landscape menus slide behind the bottom capsule.
  3. `Menu.svelte:29` always places the menu downward (`top: r.bottom + 6`), clipping menus on lower `PassageCard`s off the bottom of the screen instead of flipping upward like `UIMenu`.
- **Exact change:** Portal `.veil` and `.menu` to `document.body` (e.g. a small Svelte `use:portal` action) so ancestor `backdrop-filter`/`transform` layers never trap them. Measure menu height (or estimate `items.length * 44`) and flip upward (`bottom: innerHeight - r.top + 6`, `transform-origin: bottom right/left`) when `r.bottom + estHeight > innerHeight - 16`.

### 4. `black-translucent` hides status bar ink in light/paper modes, sheets clip 34 pt above the home indicator, and landscape ignores side safe areas
- **Where:** `index.html:7,10`, `src/lib/ui/Sheet.svelte:189-201`, `src/app.css:42-43`, `src/lib/reader/Reader.svelte:270-271`, `src/lib/ui/Page.svelte:83-120`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No (status-bar legibility fails in light & light-paper; cold-launch `theme-color` flash fails in dark)
- **Why:**
  1. `index.html:10` sets `apple-mobile-web-app-status-bar-style="black-translucent"`, which locks the iOS standalone status bar glyphs (clock, signal, battery) to **white** permanently—invisible against `#f9f9f9` light bars and `#f6efe1` paper bars (`l-01-reader.png`, `l-07-paper.png`). Meanwhile `index.html:7` defaults `theme-color` to `#ffffff`, flashing white on dark-mode launch before `applyTheme()` runs.
  2. `Sheet.svelte:189` applies `padding-bottom: var(--safe-bottom)` on `.sheet` itself rather than inside `.body.scroll`. On iPhone 15 Pro, this leaves a solid 34 pt dead bar that abruptly clips scrolling lists above the home indicator (and adds 34 pt of empty gap above the keyboard when `--kb > 0`), instead of matching UIKit's `UIScrollView` content inset where rows glide smoothly behind the home indicator.
  3. `--safe-left` and `--safe-right` are defined in `src/app.css:42-43` and used nowhere in `src/`. In landscape on an iPhone with Dynamic Island, the top bar, back button, scripture margins, and grouped settings cells collide with the 59 pt cutout.
- **Exact change:** Change `index.html:10` to `content="default"` (allowing iOS to pick black or white status bar ink from `theme-color`) and provide dark/light `theme-color` meta defaults (`#161618` / `#f9f9f9`) before JS runs. Remove `padding-bottom: var(--safe-bottom)` from `.sheet` in `Sheet.svelte:189` and put `padding-bottom: max(0px, calc(var(--safe-bottom) - var(--kb, 0px)))` on `.body` instead. Add `var(--safe-left)` / `var(--safe-right)` to horizontal padding in `Reader.svelte`, `ChapterView.svelte`, `Page.svelte`, `SearchScreen.svelte`, and `Sheet.svelte`.

### 5. Touch & scroll-bounce conflicts: zoomed maps and the font-size slider drag the sheet, and footnote taps bubble to verse long-press
- **Where:** `src/lib/ui/Sheet.svelte:105-120`, `src/lib/sheets/MapPager.svelte:40-44`, `src/lib/sheets/ReadingSheet.svelte:46`, `src/lib/reader/ChapterView.svelte:370,476-478`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:**
  1. Even with `Sheet.svelte`'s new `touchstart`/`touchmove` handler, `touchStart` (`Sheet.svelte:107`) accepts touches from *any* descendant of `.body.scroll` when `scrollTop <= 0`. In `MapPager.svelte`, panning a zoomed-in map downward triggers `Sheet.svelte`'s `touchMove` (`y - touchStartY >= 6`), calling `e.preventDefault()` and dragging the entire `StudySheet` down to dismiss the map. The same happens when scrubbing `<input type="range">` in `ReadingSheet.svelte:46` with slight downward drift.
  2. In `ChapterView.svelte:370`, `<button class="fn">` stops `click` propagation (`e.stopPropagation()`), **not** `pointerdown`. Pressing and holding a footnote marker bubbles `pointerdown` to `.verse`, arming `pressTimer` and triggering `onlongpress(v)` after 480 ms.
  3. Only `.verse` sets `-webkit-user-select: none; -webkit-touch-callout: none;` (`ChapterView.svelte:476-478`). Headings, footnote markers, top-bar buttons, navigator tiles, and search rows omit them, so long-pressing interactive UI chrome on iPhone can invoke Safari's text-selection handles and callout bar.
- **Exact change:** In `Sheet.svelte:107` (and `down`), return early if `(e.target as Element | null)?.closest('input, textarea, [data-no-sheet-drag]')`, and add `data-no-sheet-drag` to `.pager` in `MapPager.svelte:106`. Add `onpointerdown={(e) => e.stopPropagation()}` to `.fn` in `ChapterView.svelte:370`, and set `-webkit-touch-callout: none; -webkit-user-select: none; user-select: none;` on `button, header, .heading` in `src/app.css`.

### 6. Keyboard still covers `TopicDialog` & `Add Verse`, `<16 px` inputs zoom Safari, and `NoteEditor`'s caret drifts by 2 px
- **Where:** `src/lib/ui/TopicDialog.svelte:60-68`, `src/lib/screens/TopicScreen.svelte:168`, `src/lib/ui/NoteEditor.svelte:57,91-120`, `src/lib/sheets/AnnotateSheet.svelte:153`, `src/app.css:174`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:**
  1. `keyboard.ts` now exposes `--kb` for `Sheet.svelte` and `ChapterView.svelte`, but the fixed modal dialogs in `TopicDialog.svelte:64` (`top: 30%`) and `TopicScreen.svelte:168` (`top: 24%`) do not use `--kb` and are not scrollable. On a 393×852 pt iPhone with a ~336–380 pt keyboard open, their lower textarea and `Cancel | Save/Add` buttons sit directly behind the keyboard.
  2. `NoteEditor.svelte:92` (inline mode, `font: var(--t-subhead)` = 15 px) and `AnnotateSheet.svelte:153` (`.chip.input`, 15 px) are both below 16 px. iOS Safari ignores `user-scalable=no` and auto-zooms the visual viewport whenever an input `< 16 px` receives focus.
  3. Neither `src/app.css:174` nor `NoteEditor.svelte:108` resets `margin: 0` on `<textarea>`. WebKit's UA stylesheet gives `<textarea>` `margin: 2px`, shifting the invisible textarea 2 px right/down relative to `.mirror` (`inset: 0`) so the caret sits off every character.
  4. When opening an inline `NoteEditor` near the bottom of a chapter (`ChapterView.svelte`), `NoteEditor.svelte:57` calls `area.focus({ preventScroll: true })` without scrolling the editor above the keyboard once `--kb` updates.
- **Exact change:** Move `TopicDialog` and `Add Verse` into `<Sheet>` (item #8) so they inherit `--kb` automatically. Set `margin: 0` on `input, textarea` in `src/app.css:174`. Raise non-large `NoteEditor` and `.chip.input` to `16px` (`--t-callout`). On `NoteEditor` focus, call `area.scrollIntoView({ block: 'nearest', behavior: 'smooth' })` after the keyboard settles.

### 7. Service worker `autoUpdate` replaces caches mid-session without reload or resume checks
- **Where:** `vite.config.ts:13-36`, `src/main.ts`, `dist/sw.js`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:** `VitePWA` is configured with `registerType: 'autoUpdate'` and `injectRegister: 'auto'`. The generated `dist/sw.js` immediately runs `self.skipWaiting()`, `clientsClaim()`, and `cleanupOutdatedCaches()`, while `dist/registerSW.js` only registers once on `window.load`. On an iPhone home-screen PWA that stays suspended across days:
  - Returning to the app never triggers `registration.update()`, delaying bug fixes.
  - When a new SW does activate, `cleanupOutdatedCaches()` immediately deletes previous hashed assets while the open tab continues running stale JS without a `controllerchange` reload (risking broken worker/asset loads), yet a blind reload would kill an active 2-minute Bible import (`importer.state.stage === 'running'`) or an unsaved note.
  - Additionally, `includeAssets` (`vite.config.ts:15`) and `workbox.globPatterns` (`vite.config.ts:33`) overlap, precaching 7 icon/license files twice in `dist/sw.js`.
- **Exact change:** Switch to `registerType: 'prompt'` using `virtual:pwa-register` in `src/main.ts`. Call `registration.update()` on `visibilitychange` when becoming visible, and in `onNeedRefresh` either offer a toast (`"Update ready"` → `"Reload"`) or reload automatically only when `importer.state.stage !== 'running'` and no `<textarea>`/`<input>` is focused. Deduplicate `includeAssets` vs `globPatterns` in `vite.config.ts`.

### 8. Replace `AlertDialog`-style form modals (`TopicDialog`, `Add Verse`) with iOS `pageSheet` modals
- **Where:** `src/lib/ui/TopicDialog.svelte:41-77`, `src/lib/screens/TopicScreen.svelte:145-177` (`d-26-new-topic.png`, `d-28-add-verse.png`)
- **Verdict:** Restyle
- **Priority:** Must
- **Dark mode only:** No
- **Why:** Both New/Edit Topic and Add Verse are rendered as centered 330 px cards containing colour swatches, multi-line textareas, and split `Cancel | Save` alert footers. That is an Android Material `AlertDialog` with iOS separators. UIKit's `UIAlertController` never hosts multi-field forms, colour pickers, or textareas; iOS (Notes, Reminders, Contacts) presents them in a `UIModalPresentationStyle.pageSheet` with a navigation bar (`Cancel` left, bold title center, bold tinted `Save`/`Add` right—exactly like `ImportSheet.svelte` already does) and inset grouped cells. Converting them to `<Sheet>` also resolves their keyboard occlusion (#6) and restores two Android Round 7 details missing here: live note-link colouring on Add Verse and guarding inverted ranges (`TopicScreen.svelte:94` saves `verseStart > verseEnd` for inputs like `"rom 8:10-5"`).
- **Exact change:** Rebuild `TopicDialog.svelte` and the Add Verse modal in `TopicScreen.svelte` on top of `<Sheet>` using `ImportSheet.svelte`'s header/grouped-field layout. Clamp `const end = Math.max(start, r.verseEnd ?? start)` at `src/lib/screens/TopicScreen.svelte:94`, and use `NoteEditor` (or its mirror styling) for the Add Verse note box.

### 9. Interrupted imports leave corrupt Bibles behind, `stitch()` leaks decoded bitmaps on the main thread, and Safari eviction isn't surfaced
- **Where:** `src/lib/importer.svelte.ts:82-96,168-190`, `src/lib/screens/SettingsScreen.svelte:58-63,111`, `src/App.svelte:23`
- **Verdict:** Fix
- **Priority:** Must
- **Dark mode only:** No
- **Why:**
  1. In `importer.svelte.ts:82-96`, `db.beginImport()` inserts the `translations` row before `store()`, `stitchMaps()`, and `finishImport()`. If any later step throws (or iOS kills the app mid-import), the `catch` block never calls `db.deleteTranslation(id)`, leaving a half-imported Bible that also blocks re-importing under the same abbreviation (`ImportSheet.svelte:23`).
  2. `stitch()` (`importer.svelte.ts:168-190`) creates 5 `ImageBitmap`s and a full-resolution `OffscreenCanvas` for every map (14+ maps in NIV Study Bible) without calling `img.close()` or resetting canvas size (`width = height = 0`), risking an iOS WebContent OOM kill during import—and runs our CPU-heavy `mapStitcher.place()` synchronously on the main UI thread, freezing progress animations.
  3. `App.svelte:23` ignores the boolean returned by `navigator.storage?.persist?.()`, and `SettingsScreen.svelte:111` always shows `"To keep the app, use Share › Add to Home Screen in Safari"` even when already installed standalone—while users browsing inside Safari (not standalone) get no clear warning about WebKit's 7-day ITP eviction of OPFS + `localStorage`. Also `SettingsScreen.svelte:60` writes `localStorage.setItem('bible.lastBackup', ...)` without `try/catch` (unlike `settings.svelte.ts` and `reader.svelte.ts`).
- **Exact change:** Track `let importedId: number | null = null` in `importer.svelte.ts:82` and call `await db.deleteTranslation(importedId)` in `catch` if set; close every `ImageBitmap` in a `finally` block, zero the `OffscreenCanvas` after `convertToBlob()`, and run `place()`/stitching inside a worker. Detect standalone mode (`matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone`) in `SettingsScreen.svelte:111` to warn Safari-tab users about 7-day eviction and hide the install tip once installed; wrap `localStorage.setItem` at `SettingsScreen.svelte:60` in `try/catch`.

### 10. Settings `ImportButton` rows are shrink-wrapped with truncated hairlines, misaligned by 10 px, and Appearance has a stray top hairline
- **Where:** `src/lib/ui/ImportButton.svelte:9`, `src/lib/screens/SettingsScreen.svelte:85-124` (`l-06-settings.png`, `d-30-settings.png`)
- **Verdict:** Fix
- **Priority:** Should
- **Dark mode only:** No
- **Why:** Confirmed directly in `l-06-settings.png` pixel measurements:
  1. `ImportButton.svelte:9` renders `<button class="pressable">` with default `inline-block` width, shrinking the button to the label text. Tapping the right half of `Add Bible` or `Restore` does nothing, and `.add::before` stops partway across the card (`l-06-settings.png` at `y=912` and `y=1332`: hairline stops on the left half, pure white on the right).
  2. In `Backup`, `Back Up` (`SettingsScreen.svelte:91`) uses `<Row>` (16 px padding + 30 px `.lead` + 12 px gap = text at 58 px, separator inset 58 px), while `Restore` (`SettingsScreen.svelte:94`) uses `.cell.add` (16 px + 20 px icon + 12 px gap = text at 48 px, separator inset 16 px), misaligning the two labels by 10 px.
  3. `.padded::before` (`SettingsScreen.svelte:119`) draws an unwanted hairline across the very top edge of the `Appearance` card (`y=1800` in `l-06-settings.png`) even though `.padded` is the group's first child.
- **Exact change:** Style `ImportButton.svelte`'s `<button>` with `display: block; width: 100%; text-align: left;` (keeping `Welcome.svelte` centered by styling its wrapper or passing a prop). Match `Row.svelte`'s 30 px icon slot and `58px` separator inset for `Add Bible` and `Restore`. Remove `.padded::before` and `.colours::before` from `SettingsScreen.svelte:119` so `Group.svelte`'s `.cell + .cell::before` handles internal dividers cleanly.

### 11. Replace the Material 3 detached selection FAB with an iOS-native bar button
- **Where:** `src/lib/reader/Reader.svelte:240-251,331-344` (`d-05-selected.png`, `l-02-selected.png`, `l-08-paper-selected.png`)
- **Verdict:** Restyle
- **Priority:** Should
- **Dark mode only:** No
- **Why:** The detached 50 px circular `.fab` with a coloured drop shadow floating beside the selection capsule is a direct carry-over of Material 3 Expressive's `HorizontalFloatingToolbar` + `VibrantFloatingActionButton` (`ReaderScreen.kt:653`). UIKit has no detached circular FAB beside a toolbar; iOS floating bars (`UIToolbar` / iOS action capsules) keep all actions inside a single pill, emphasizing the primary action with a compact tinted button inside the capsule (or separated by a subtle hairline).
- **Exact change:** Move the Write Note button inside `.capsule.tools` at the trailing end as a compact `36px`-tall tinted pill/circle button (optionally preceded by a `0.5px` vertical hairline `height: 22px`), and remove `.fab` and its coloured drop shadow.

### 12. Style Reading's Size slider as `UISlider` and replace Navigator's undersized `.mini-switch` with `<Toggle>`
- **Where:** `src/lib/sheets/ReadingSheet.svelte:46,98` (`d-13-reading-sheet.png`), `src/lib/sheets/Navigator.svelte:115,190-193` (`d-03-romans.png`)
- **Verdict:** Restyle
- **Priority:** Should
- **Dark mode only:** No
- **Why:**
  1. `ReadingSheet.svelte:46` uses a raw `<input type="range">` with only `accent-color: var(--tint)`. In WebKit that renders a generic web range slider rather than UIKit's `UISlider` (4 pt track, tinted active fill on the left, 28 pt white circular thumb with the crisp shadow already used by `Toggle.svelte`).
  2. `Navigator.svelte:115` hand-rolls a `42×26 px` `.mini-switch` instead of reusing `<Toggle>` (`51×31 px`). `UISwitch` has one invariant size across iOS, and a 26 px switch violates Apple HIG's 44 pt minimum tap target.
- **Exact change:** Style `input[type='range']` in `ReadingSheet.svelte` with `-webkit-appearance: none`, a 4 px rounded track filled with `--tint` up to `((s.textScale - 0.8) / 0.8) * 100%`, and a `28×28 px` `#fff` `::-webkit-slider-thumb` matching `Toggle.svelte`'s `.knob` shadow. Replace `.mini-switch` in `Navigator.svelte:115` with `<Toggle>` in a `min-height: 44px` row.

### 13. UIKit polish: parent-named Back buttons, disclosure chevrons on Topics, undimmed Study sheet + landscape cap, and paper Navigator tiles
- **Where:** `src/lib/ui/Page.svelte:12`, `src/lib/screens/TopicScreen.svelte:102`, `src/lib/screens/Library.svelte:93-102`, `src/lib/sheets/StudySheet.svelte:166-172`, `src/lib/reader/ChapterView.svelte:298`, `src/lib/sheets/Navigator.svelte:225` (`d-24-library.png`, `d-27-topic-page.png`, `d-06-study.png`, `l-09-paper-navigator.png`)
- **Verdict:** Restyle
- **Priority:** Should
- **Dark mode only:** Partly (the heavy scrim dimming the revealed verse hits dark mode hardest; sunken Navigator tiles show only in light paper mode; Back titles and chevrons apply to all themes)
- **Why:**
  1. Every pushed screen shows generic `‹ Back` (`Page.svelte:12`) instead of the parent view's title (`‹ Study` on `TopicScreen` in `d-27-topic-page.png`), breaking `UINavigationController` convention.
  2. `Library.svelte`'s `Topics` cells push `TopicScreen` (`d-24-library.png`, `l-04-library.png`) without `UITableViewCell.AccessoryType.disclosureIndicator` (`ChevronRight`), even though `Row.svelte` already implements it.
  3. `Sheet.svelte` now supports `dim={false}` for UIKit's `largestUndimmedDetentIdentifier`, but `StudySheet.svelte:166-172` doesn't pass it yet! In `d-06-study.png`, `--scrim: rgba(0,0,0,0.48)` dims the revealed white scripture above the sheet down to `rgb(133,133,133)`. Also, `StudySheet.svelte:171` still caps `maxHeight="64%"` in landscape (Android Round 8 #4 removed the landscape cap), and `ChapterView.svelte:298` uses `0.3` instead of matching `1 - 0.64 = 0.36`.
  4. `Navigator.svelte:225` restricts lifted tiles to `:not([data-paper])`, leaving light-paper book tiles (`l-09-paper-navigator.png`) as darker sunken `--fill-3` (`#e5dcca`) on `#efe7d6` instead of crisp warm `--cell` (`#fbf6ec`).
- **Exact change:** Pass `back` from the previous screen in `nav.stack` (e.g. `back="Study"` on `TopicScreen` when pushed from `Library`). Add `<ChevronRight size={18} strokeWidth={2.4} class="chev" />` to topic rows in `Library.svelte:99`. Pass `dim={anchor != null || !ref}` on `StudySheet.svelte:166`, lift `maxHeight` in landscape, and align `ChapterView.svelte:298` to `0.36`. Change `Navigator.svelte:225` to `:global([data-theme='light']) .tile { background: var(--cell); box-shadow: 0 0.5px 0 var(--separator); }`.

### 14. Async clipboard/share drops iOS user activation, Search has stale-response races & misses `fold()`, MapPager leaks Blob URLs, and Sheet dismiss timer isn't cancelled
- **Where:** `src/lib/reader/Reader.svelte:136-148`, `src/lib/screens/TopicScreen.svelte:46-61`, `src/lib/screens/SettingsScreen.svelte:43-55`, `src/lib/screens/SearchScreen.svelte:61-80`, `src/lib/sheets/MapPager.svelte:11-20`, `src/lib/ui/Sheet.svelte:42-47`, `src/lib/sheets/Sheets.svelte:11`
- **Verdict:** Fix
- **Priority:** Should
- **Dark mode only:** No
- **Why:**
  1. `Reader.svelte:137` awaits worker RPC (`selectedText()`) before calling `navigator.clipboard.writeText(...)` with no `try/catch`; on iOS Safari, awaiting across a Worker boundary frequently expires transient user activation and throws `NotAllowedError`. Similarly, `TopicScreen.svelte:48` loops `await db.range(...)` sequentially before `navigator.share()`, and `SettingsScreen.svelte:48` catches *all* share errors instead of only `AbortError`, skipping the download fallback if `share()` throws `NotAllowedError`.
  2. `SearchScreen.svelte:61-68` has no request-counter guard: switching `source` (`Bible` → `Study` / `Mine`) or `scope` while a query is in flight lets the older response overwrite `results`. Also `emphasise()` (`SearchScreen.svelte:79`) uses `m[0].toLowerCase()` instead of `fold()` from `src/lib/data/vocabulary.ts`, so accented words matched by FTS5 `remove_diacritics 2` are not bolded.
  3. `MapPager.svelte:17` creates multi-MB Blob URLs for stitched map JPEGs and never calls `URL.revokeObjectURL()` on unmount (same in `SettingsScreen.svelte:52`).
  4. `Sheet.svelte:46` never cancels `setTimeout(onclose, 320)` on unmount, and `Sheets.svelte:11` calls `nav.close()` unconditionally—opening a new sheet within 320 ms of `sheet.dismiss()` (e.g. tapping `‹ Study notes` or `Make a Topic`) causes the previous sheet's timer to close the newly opened sheet.
- **Exact change:** Pass a Promise-backed `ClipboardItem` (`navigator.clipboard.write([new ClipboardItem({ 'text/plain': selectedText().then((t) => new Blob([t], { type: 'text/plain' })) })])`) with `try/catch` in `Reader.svelte:137`; parallelize `db.range` in `TopicScreen.svelte:48`; only return on `AbortError` in `SettingsScreen.svelte:48`; add a monotonic `reqId` guard + `fold()` in `SearchScreen.svelte`; revoke all Blob URLs on destroy in `MapPager.svelte` (and after download in `SettingsScreen.svelte`); clear the dismiss timer in `Sheet.svelte` cleanup and guard `if (nav.sheet === s) nav.close()` in `Sheets.svelte:11`.

### 15. Edge-swipe deadzone, first-run Reader flash, `MapPager` landscape overflow, and minor `lib/data/` integration nits
- **Where:** `src/App.svelte:50-58,77`, `src/lib/sheets/MapPager.svelte:137`, `src/lib/importer.svelte.ts:48-52`, `src/lib/reader/ChapterView.svelte:170-180`, `src/lib/sheets/StudySheet.svelte:234`
- **Verdict:** Fix
- **Priority:** Could
- **Dark mode only:** No
- **Why:**
  1. `App.svelte:50-58` starts translating the pushed screen on the very first 1 px of horizontal movement without an ~8 px deadzone, so a slightly angled vertical scroll near the left edge twitches the screen sideways before cancelling. Also `App.svelte:77` treats `reader.translations == null` as `hasBibles = true`, briefly flashing an empty `"John 1"` reader chrome before `<Welcome />` appears on first run.
  2. `MapPager.svelte:137` fixes `.pager` height to `min(70vh, calc((100vw - 40px) * 1.5))`; in landscape (`393 pt` tall), `70vh` + header + controls overflows the sheet and clips `9 of 14`.
  3. Small `lib/data/` integration nits: `importer.svelte.ts:50` sniffs only the first 64 bytes for `mimetype`/`epub`, misrouting re-packed EPUBs (where `META-INF/container.xml` precedes `mimetype`) to `parseZefania`; `ChapterView.svelte:177` omits the exact-match check from `draftRange` (`L170`), opening the outer passage instead of an inner exact match when passages overlap; `StudySheet.svelte:234` manually regex-replaces `Psalms` → `Psalm` instead of reusing `reference(v.book, v.chapter, v.verse, v.verse)` from `src/lib/labels.ts`.
- **Exact change:** Require `Math.abs(dx) >= 8` before setting `swipe` in `App.svelte:52` and render an empty `var(--bg)` surface while `reader.translations == null`; let `MapPager.svelte` size with flex (`flex: 1; min-height: 0`) inside the sheet; check `file.name.toLowerCase().endsWith('.epub')` (or ZIP entries) in `importer.svelte.ts:48`; share one `matchedPassage` `$derived` in `ChapterView.svelte:170-180`; and call `reference(v.book, v.chapter, v.verse, v.verse)` in `StudySheet.svelte:234`.

---

## What's Done Well

- **SQLite-in-a-worker + `live()` architecture (`src/lib/db/worker.ts`, `client.svelte.ts`, `schema.ts`):** Clean, zero-boilerplate RPC proxy over OPFS SAH Pool with table-level invalidation mirroring Android Room Flows, FTS5 external-content indexing with `remove_diacritics 2`, and `fts5vocab` feeding `data/vocabulary.ts` directly. All 97 Vitest tests and `svelte-check` (0 errors) pass cleanly.
- **Faithful data-layer integration:** Every ported module (`books`, `epub`, `zefania`, `headings`, `mapStitcher`, `noteLinks`, `reference`, `vocabulary`, `backup`) is wired with the right semantics—especially `repeatsOpening`, `findNoteLinks` indexing into `note_refs` for reverse mentions, `buildQuery`'s spelling suggestions ("also searched shepherd" in `d-21-search-bible.png`), Study search ranking ("Grace" Index → study notes → mentions in `d-22-search-study.png`), and exact Android backup JSON compatibility.
- **Calm visual hierarchy and iOS typography (`src/app.css`, `Page.svelte`, `Segmented.svelte`, `Toggle.svelte`, `Group.svelte`):** The SF type scale, large-title handover, translucent blurred bars, grouped `#000`/`#1c1c1e` dark surfaces, warm paper palette, lifted HCT dark-mode tint/tag colours, and big 4-column Navigator book tiles honour the owner's standing rules well.
- **Thoughtful carry-over of Android Rounds 5–8:** Cross-reference peek, verse-by-verse stepping in `StudySheet`, `‹ Study notes` return breadcrumb, footnotes inside `CompareSheet`, in-place `NoteEditor` with live link colouring, em-dash gluing, and dark-mode map dimming are all already in place.

---

## Verdict

Strong architecture and surprisingly crisp iOS visual foundation, but fix the translation-switch bug, broken `.json` Restore picker, `backdrop-filter` menu veil trap, status-bar/safe-area/keyboard issues, and SW update lifecycle before trusting it as a daily iPhone home-screen app.
