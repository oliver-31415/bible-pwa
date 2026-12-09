# Claude agent: round 1 review of the iOS web app

I read the brief, every screenshot in `shots-1/` (dark 01–34, light 01–09), all of `src/` apart from the fonts, the
built `dist/` service worker (`npm run build` passes), and the Android round 5–8 responses.

**A caveat about the screenshots.** They come from WebKit on Linux, which does not draw `backdrop-filter`. That is why
the verses show sharply through the top bar, the menu and the capsule (d-05, d-12, l-01). The CSS asks for blur in
every one of those places (`Reader.svelte:273`, `Menu.svelte:76`, `Overlays.svelte:66`), so on an iPhone they will be
frosted. I have not counted that as a fault. For the same reason, nothing in these shots tests touch, the keyboard,
the status bar or storage, and that is where most of the items below are.

---

## 1. Sheets can't be pulled down from their content on an iPhone, and two other gestures break on touch
- **Where:**
  - `src/lib/ui/Sheet.svelte:56-91`, `:110`
  - `src/App.svelte:50-78`, `:105`, `:120-123`
  - `src/lib/reader/ChapterView.svelte:230-243`, `:361-363`
- **Verdict:** Fix.
- **Why:** UIKit sheets close when you pull down from scrolled-to-top content. The same goes for the edge swipe on
  `UINavigationController` and for a long press.
  - **Sheet.** Here the content is a native `overflow:auto` scroller with `touch-action:auto`. On iOS, once WebKit hands
    the pan to that scroll view it fires `pointercancel`, and `up()` then ends the drag. A pull-down on the Study,
    Maps or Articles content will move the sheet a few points and snap back, while the content rubber-bands. With a
    desktop mouse nothing cancels, which is why it works in testing.
  - **Edge swipe.** The pushed screens have no `touch-action`, so iOS can claim the swipe as well. `pointercancel` is
    wired to `up` (`App.svelte:105`), so a cancelled swipe is treated as a release. A cancel event's `clientX` can
    read 0, which gives a nonsense velocity.
  - **Long press.** `pointerDown` starts a 480 ms timer, and only `pointermove` beyond 8 px clears it. After a fast
    flick iOS cancels the pointer without sending more moves, so the timer can fire mid-scroll and select a verse.
- **Change:**
  - **Sheet:**
    - Drive the content pull with `touchstart`/`touchmove` listeners on `.body`, attached with `{ passive: false }`.
    - When `scroller.scrollTop <= 0` and the finger moves down, call `e.preventDefault()`. Native scrolling then never
      starts, so there is no cancel, and you can feed `drag` from the touch.
    - Add `overscroll-behavior-y: none` on `.body` so the top bounce doesn't fight the drag.
    - Keep the pointer path for the header (it is already `touch-action:none`).
  - **Edge swipe:**
    - Add `touch-action: pan-y` to `.layer.pushed`.
    - Give `onpointercancel` its own handler that snaps back (`swipe = 0`) and never pops.
  - **Long press:**
    - Add `onpointerup` and `onpointercancel={() => clearTimeout(pressTimer)}` to the verse.
    - Clear the timer in `onScroll` too.
- **Priority:** Must.
- **Dark mode only?** No.

## 2. The keyboard: nothing handles it, and the Save buttons sit under the field
- **Where:**
  - `src/lib/ui/Sheet.svelte:124-140`
  - `src/lib/sheets/AnnotateSheet.svelte:81-87`, `:118-126`
  - `src/lib/ui/NoteEditor.svelte:59`, `:80-85`
  - `src/app.css:150-162`
- **Verdict:** Fix.
- **Why:**
  - **The layout moves.** In a home-screen app iOS doesn't resize the layout viewport when the keyboard opens.
    Instead it pans the visual viewport to reveal the caret. Everything here is `position:fixed`, so:
    - the top bar and the sheet header slide off the top;
    - a full sheet's bottom stays behind the keyboard.
  - **It can stay moved.** After the keyboard closes, iOS often leaves `window.scrollY` non-zero. The fixed layout is
    then shifted and taps land a few points off until something scrolls.
  - **Hidden actions.** The Annotate sheet puts Cancel and Save under the note (the Android layout). On a three-verse
    passage with a few topics, they end up under the keyboard.
  - **Wrong place.** On iOS a form sheet's Cancel and Save live in its navigation bar, which never moves.
  - **Focus zoom.** `focus({ preventScroll: true })` does not stop iOS from panning.
- **Change:**
  - **Track the keyboard.** Add a small `keyboard.ts`. On `visualViewport` `resize` and `scroll`, set:
    - `--kb = innerHeight - visualViewport.height - visualViewport.offsetTop` on `<html>`;
    - `window.scrollTo(0, 0)` on `focusout`.
  - **Use it:**
    - Sheet: `bottom: var(--kb, 0px)`, and `max-height` and `.full` height minus `var(--kb)`.
    - The chapter scroller's `padding-bottom` also adds `var(--kb)`, so an in-place note can scroll above the keyboard.
  - **AnnotateSheet header:** a UIKit form-sheet bar.
    - Cancel on the left, the reference centred in 17 pt semibold, and Save in bold on the right.
    - Drop the editor's own buttons there (`NoteEditor` already makes them optional through props).
    - Move **Delete** to a red "Delete Note" row at the bottom of the content, as in Contacts and Reminders.
  - **Viewport:** keep `user-scalable=no` in `index.html:6`. It is what stops iOS zooming into the 15 px note fields
    on focus. Or raise those fields to 16 px.
- **Priority:** Must.
- **Dark mode only?** No.

## 3. Storage can silently fall back to memory, and nothing says so
- **Where:**
  - `src/lib/db/worker.ts:20-28` and `:145-148` (`status()` is never called)
  - `src/App.svelte:22`
  - `src/lib/reader.svelte.ts:94-99`
- **Verdict:** Fix.
- **Why:**
  - **Silent fallback.** If `installOpfsSAHPoolVfs` throws, the database runs in memory. The owner can import a
    Bible, write notes for an evening, and lose everything when iOS kills the app. The causes include:
    - a private tab;
    - an old iOS;
    - the SAH pool still being locked by a worker that hasn't released its handles yet. That happens on a reload
      after a service-worker update, or with a second instance.
  - **Nothing checks.** `persist()` is fire-and-forget, and its result is ignored.
  - **Eviction.** On iOS, home-screen apps are spared Safari's 7-day script-storage cap but can still be evicted
    under storage pressure. The owner's notes exist nowhere else.
  - **Position.** The reading position is written 400 ms after scrolling stops. iOS often suspends a backgrounded
    web app inside that window, so the place is lost.
- **Change:**
  - **Retry the lock.** In `open()`, retry `installOpfsSAHPoolVfs` 3 times with about 300 ms between tries before
    falling back.
  - **Say so when it isn't durable:**
    - At start, `await db.status()`. If `!persistent`, show a persistent alert: "Storage isn't available, so nothing
      you add will be kept."
    - Record whether `navigator.storage.persist()` returned true.
  - **Backup reminder.**
    - Settings' Backup footer gains "Last backed up 3 Dec". Store it in localStorage when the share resolves.
    - After about 30 days with changes and no backup, show one quiet toast with a Back Up action.
  - **Position.** Write it immediately on `visibilitychange` → hidden and on `pagehide`, as well as on the debounce.
- **Priority:** Must.
- **Dark mode only?** No.

## 4. Dark mode: grouped cells inside sheets are invisible
- **Where:**
  - `src/app.css:76-77`
  - `src/lib/sheets/ReadingSheet.svelte:100`, `:105`
- **Verdict:** Fix.
- **Why:**
  - **The colours collide.** In dark mode `--bg-sheet` and `--cell` are both `#1c1c1e`.
  - **What it looks like.** In d-13 the "Show" switches float on the sheet with no group behind them. The font cards
    are invisible except for the chosen one's outline.
  - **What UIKit does.** In an elevated (sheet) context it uses `systemGroupedBackground` `#1c1c1e` with
    `secondarySystemGroupedBackground` `#2c2c2e` cells.
  - **Light mode.** It already works (`#f2f2f7` behind `#fff`).
  - **Paper dark.** It is nearly as flat (`#221e18` and `#27221b`).
- **Change:** Inside sheets, lift the cell tone:
  - `:root[data-theme='dark'] .sheet { --cell: #2c2c2e; }`
  - `:root[data-theme='dark'][data-paper] .sheet { --cell: #322b21; }`

  Then:
  - The Reading sheet's `.list` and `.font` cards show as groups.
  - The Segmented dark thumb `#636366` still sits above `#2c2c2e`.

  While you're there:
  - Plain-text sheets in light mode (Study, Compare) should use `--bg-elevated` (white) rather than grouped grey
    `#f2f2f7`. UIKit uses grouped grey only behind grouped tables.
  - Align the row separators with the label (`ReadingSheet.svelte:107`) rather than the cell edge.
- **Priority:** Must.
- **Dark mode only?** Yes (light only needs the Study/Compare surface tweak).

## 5. The Study sheet dims the verse it was opened to keep in view
- **Where:**
  - `src/lib/ui/Sheet.svelte:93`, `:116-123`
  - `src/app.css:89`
  - `src/lib/sheets/StudySheet.svelte:164-170`
- **Verdict:** Restyle.
- **Why:**
  - **The verse turns grey.** The app works hard to keep the verse visible above the 64% sheet (Android rounds 6–8),
    then lays a 48% black scrim over it. In d-06–d-10 the verse being studied is mid-grey.
  - **What UIKit does.** A sheet at the medium detent is usually presented undimmed
    (`largestUndimmedDetentIdentifier = .medium`, as in Maps, Find My and Stocks).
  - **Interaction.** You can still read and touch what's behind it.
- **Change:**
  - **Sheet prop.** Add a `dim = true` prop to `Sheet`. `StudySheet` passes `dim={anchor != null}`: dimmed when it
    grows to full for an article, undimmed on verses.
  - **Undimmed scrim.** Keep the scrim as a transparent tap target that dismisses, or better, let taps through.
    - Tapping a verse above then re-points the sheet to that verse through `nav.studyVerse`, as Maps re-points its
      card.
  - **Separation.** Give the undimmed sheet a slightly stronger top shadow so it still separates in dark mode.
- **Priority:** Should.
- **Dark mode only?** No, but much worse in dark (scrim 0.48 against 0.2 in light).

## 6. Adding a verse to a topic appends the same note again
- **Where:** `src/lib/screens/TopicScreen.svelte:97`.
- **Verdict:** Fix.
- **Why:**
  - **The code.** `[existing?.passage.note.trim(), note.trim()].filter(Boolean).join('\n')` appends the typed note to
    the existing passage's note every time.
  - **What results.** Adding Romans 8:9–11 with "Compare Gal 5:16" to three topics produces the note three times. You
    can see it in d-29, l-05 and l-07, in the reader's margin note as well.
- **Change:**
  - Append only when the existing note doesn't already contain it:
    `const add = note.trim(); const text = !add || existing?.passage.note.includes(add) ? existing?.passage.note ?? add : [existing.passage.note.trim(), add].join('\n')`.
  - Add a vitest for it.
  - The test database also has the duplicates, so clean it or re-seed it before the next shots.
- **Priority:** Should.
- **Dark mode only?** No.

## 7. Long-pressing a link in a study note shows Safari's link menu for a `bible:` URL
- **Where:**
  - `src/lib/rich.ts:15-17`
  - `src/app.css:194`
  - `src/lib/sheets/StudySheet.svelte:213`, `:224`, `:236`
- **Verdict:** Fix.
- **Why:**
  - **Taps are fine.** `sanitize` keeps `<a href="bible:v/…">`, and `linkClick` prevents the default on tap.
  - **Long press isn't.** iOS shows its link callout (a preview attempt, plus Open, Copy Link and Share) for
    `bible:v/45008007`.
    - Open fails, because no app handles the scheme.
    - Copy Link copies junk.
  - **Desktop.** Desktop WebKit has no long-press, so this can't show in testing.
  - **Android parity.** Android round 6 made sure "nothing reaches the system as a `bible:` URL".
- **Change:** Either:
  - add `-webkit-touch-callout: none` to `.prose a, .article a, .refs a, .footnote a`; or, cleaner,
  - have `sanitize` emit `<span class="link" data-href="bible:…" role="link">` and make `linkClick` match
    `[data-href^="bible:"]`.

  Long-pressing a link would then do what long-pressing a word does. `LinkedNote` already uses buttons, so it is
  fine.
- **Priority:** Should.
- **Dark mode only?** No.

## 8. Service-worker updates: no reload, no prompt, and the old page loses its lazy files
- **Where:**
  - `vite.config.ts:13-14`
  - `dist/registerSW.js` (registers only)
  - `dist/sw.js` (`skipWaiting`, `clientsClaim`, `cleanupOutdatedCaches`)
- **Verdict:** Fix.
- **Why:**
  - **What a deploy does.** With `autoUpdate` and the injected register script, a new deploy:
    - installs;
    - takes over the running page straight away;
    - deletes the old precache.
  - **The page doesn't change.** The page keeps running the old JS until a cold start. iOS keeps standalone apps
    alive for days, and resuming from the background isn't a navigation, so no update check runs.
  - **Lazy files break.** Anything the old page loads lazily afterwards is gone from the cache. The clearest case is
    EB Garamond or Literata italic, picked in the Reading sheet while offline. Those requests miss, and the text
    falls back to Georgia.
- **Change:**
  - **Registration.** Set `registerType: 'prompt'` and register from the app with `virtual:pwa-register`.
  - **When an update is waiting,** apply it invisibly:
    - Call `updateSW(true)` on the next `visibilitychange` → hidden, but only when no note editor is open and no
      import is running.
    - The reload then happens while the app is in the background, and the reading position (item 3) is restored on
      return.
  - **Check on resume.** On `visibilitychange` → visible, call `registration.update()` (throttled to once an hour), so
    resumes check for updates.
  - **No `skipWaiting` mid-session.**
- **Priority:** Should.
- **Dark mode only?** No.

## 9. Dark mode's pastel tint and the glowing FAB read as Material, not iOS
- **Where:**
  - `src/lib/settings.svelte.ts:119-122`
  - `src/lib/reader/Reader.svelte:251`, `:331-344`
  - `src/lib/screens/Welcome.svelte:38`
  - `src/lib/ui/Toggle.svelte:20`
- **Verdict:** Restyle.
- **Why:**
  - **The tint.** Tone 78 is Material's dark `primary`. It gives the pastel lavender in every dark shot:
    - links;
    - the chapter numeral;
    - the switches (d-13), where a white knob sits on near-white lilac.
  - **iOS dark tints are vivid, not pastel.** For example `systemIndigo` `#5E5CE6` and `systemPurple` `#BF5AF2` sit
    around tone 55–65 at high chroma.
  - **The FAB.** It is a Material FAB:
    - a tint-filled circle;
    - a tinted glow (`box-shadow … var(--tint) 40%`);
    - in dark mode, a **black** glyph (`onPrimary`).
  - **iOS has no FABs.** iOS 26 does pair a floating toolbar capsule with a separate circular button (Notes'
    compose), but that button is the same glass as the capsule and carries a tinted glyph.
- **Change:**
  - **Tint.** In dark mode use `Hct.from(hue, Math.max(chroma, 48), 62)`, and check that link text on `#121214` still
    passes 4.5:1. At tone 62 it is about 6:1.
  - **Note button.** Draw it with the capsule's own surface, border and neutral shadow and a `var(--tint)` glyph. Or,
    if you want it prominent, a tint fill with a **white** glyph in both themes. Either way, no coloured glow.
  - **On-tint text.** Remove the `color:#000` overrides at `Reader.svelte:343` and `Welcome.svelte:38`.
- **Priority:** Should.
- **Dark mode only?** Yes for the tint and the black glyph. The glow shows in both.

## 10. New Topic and Add Verse are oversized fake alerts, and the keyboard doesn't come up
- **Where:**
  - `src/lib/ui/TopicDialog.svelte:18-24`, `:61-73`
  - `src/lib/screens/TopicScreen.svelte:147-161`, `:170-176`
- **Verdict:** Restyle.
- **Why:**
  - **Not an alert.** These are 330 pt cards, not the 270 pt `UIAlertController` they imitate (d-26, d-28). An alert
    can't hold:
    - colour swatches;
    - a multi-line summary;
    - a live reference preview.
  - **What iOS uses.** The pattern is Reminders' "New List": a page sheet with Cancel · New List · Done in its bar, the
    name field, then the colour grid.
  - **Duplicated code.** `TopicScreen` re-implements the same dialog CSS.
  - **No keyboard.** `field.focus()` runs after `await db.tagsWithCounts()`, a worker round trip. iOS only raises the
    keyboard for a focus made while handling a user gesture, so on an iPhone New Topic opens with no keyboard. In
    desktop WebKit it focuses fine.
- **Change:**
  - **Both become `Sheet`s** (not full):
    - a bar with Cancel, the title in 17 pt semibold, and Save/Add in bold;
    - fields on `--cell` in a grouped section;
    - the colour row as a grouped cell.
  - **Remove the duplicate `.dim`/`.dialog` CSS** from `TopicScreen`.
  - **Raise the keyboard:**
    - Call `field.focus()` synchronously in `onMount`, before the `await`.
    - More robust: in the tap handler that opens the sheet, focus a hidden off-screen `<input>` straight away. Then
      move focus to the real field once it mounts, which iOS allows while the keyboard is already up.
    - Use the same trick for `AnnotateSheet` with `focusNote`: its `NoteEditor` mounts only after `loaded`, which
      also comes after worker awaits.
- **Priority:** Should.
- **Dark mode only?** No.

## 11. Settings: misaligned icons, short separators, and red "Remove" buttons nested in rows
- **Where:**
  - `src/lib/screens/SettingsScreen.svelte:78-96`, `:116-125`
  - `src/lib/ui/ImportButton.svelte:9`
  - `src/lib/ui/Row.svelte:30-37`
- **Verdict:** Fix.
- **Why:** In d-30 and l-06:
  - **Short hairlines.** The separators above "Add Bible" and "Restore" stop short, at about 150 pt. `ImportButton`'s
    `<button>` is inline-size, so the `.cell` inside it, and its `::before` hairline, are only as wide as their
    content.
  - **Labels don't line up.**
    - "Back Up" starts at 74 pt because `Row`'s `.lead` is 30 px plus a 12 px gap.
    - "Restore" starts at 64 pt because its bare 20 px icon is followed by a 12 px gap.
  - **Nested buttons.** "Remove" is a `<button>` inside the row's `<button>` (Row turns into a button when the Bible is
    choosable). That is invalid nesting, and VoiceOver reads it as one control.
  - **Not iOS.** The red trailing text buttons on every row are a web pattern. iOS uses swipe-to-delete or an Edit
    mode.
- **Change:**
  - **ImportButton.** Make it `display:block; width:100%` and let it render a `Row` (pass `leading` and `title`
    through), so Add Bible and Restore share Row's insets and Group's `.cell + .cell` hairline. Then delete
    `SettingsScreen`'s `::before` and `:first-child` workarounds.
  - **Remove.** Replace it with a trailing `Menu` (Ellipsis) holding "Remove ESV…" (destructive). A left swipe
    revealing a red Delete would be more iOS-like still. The confirm alert stays.
- **Priority:** Should.
- **Dark mode only?** No.

## 12. Landscape insets are never used, and the status bar ignores the in-app theme
- **Where:**
  - `src/app.css:42-43`
  - `src/lib/reader/Reader.svelte:270`
  - `src/lib/reader/ChapterView.svelte:433`, `:465`
  - `src/lib/ui/Page.svelte:88`
  - `src/lib/ui/Sheet.svelte:126-128`
  - `index.html:10`
  - `src/lib/settings.svelte.ts:142-143`
- **Verdict:** Fix.
- **Why:**
  - **Landscape.** The manifest allows any orientation, and iOS ignores manifest orientation locks anyway.
    `--safe-left` and `--safe-right` are defined but never read. In landscape on a 15 Pro the Dynamic Island side has
    a 59 pt inset, so:
    - the bar title;
    - the verses (22 px margin);
    - the back button;

    all run under the island and round corners.
  - **Status bar.**
    - **Text colour.** With `black-translucent`, iOS chooses the status-bar text colour itself. It does not follow
      the page.
    - **Dead code.** It also ignores `theme-color`, so the code that updates `theme-color` per theme does nothing in
      standalone.
    - **Result.** If the owner sets Light or Paper while the phone is in dark mode (or the reverse), the clock and
      battery can disappear against the bar. Check this on the owner's iOS version.
- **Change:**
  - **Horizontal padding.** Use `max(<current>, var(--safe-left))` and `max(<current>, var(--safe-right))` for:
    - `.bar`;
    - `.verse-row`, `.opening`, `.notes`, `.heading`;
    - Page `.row`;
    - Group `section`;
    - sheet content.
  - **Status bar.** Either:
    - switch to `apple-mobile-web-app-status-bar-style="default"`, so iOS paints the status bar with the live
      `theme-color` you already set and picks the text colour for contrast (`--safe-top` becomes 0, and the layout
      already copes); or
    - keep translucent mode and disable the theme override in standalone. The first is simpler.
- **Priority:** Should.
- **Dark mode only?** No. The landscape part shows in both; the status-bar part only when the app's theme differs from
  the system's.

## 13. Full-height sheets don't push the screen behind them back
- **Where:**
  - `src/App.svelte:108`, `:120`
  - `src/lib/ui/Sheet.svelte:93`, `:140`
  - `src/lib/sheets/Sheets.svelte:14`
- **Verdict:** Restyle.
- **Why:**
  - **What UIKit does.** On iPhone, a page sheet at the large detent scales the presenting view down to a rounded
    card. The card peeks out behind the sheet's top edge on black, and grows back as you drag the sheet down.
  - **What the app does.** The Navigator, Reading, Annotate, Maps and Articles sheets (d-03, d-13, d-32, l-09) leave
    the reader full-size and dim it, with a flat strip of dimmed text above the grabber. That strip is the most
    "web" moment in the app.
- **Change:**
  - **Sheet.** When a `full` sheet is shown, have `Sheet` set `nav.sheetDepth = 1` (minus drag progress).
  - **App.** Give `.layer.base` and the top `.layer.pushed`:
    - `transform: translateY(calc(var(--safe-top) * .5)) scale(calc(1 - .07 * var(--depth)))`;
    - `border-radius: calc(12px * var(--depth))`;
    - `overflow: hidden`;
    - a transition on `--ease-ios`.

    `.app` is already `#000` behind.
  - **Medium sheets.** Leave medium-height sheets (Study on verses, Compare) as they are, as UIKit does.
- **Priority:** Could.
- **Dark mode only?** No (in light mode the recede reads more strongly).

## 14. Search uses Material filter chips for its scope, and its empty state is bare
- **Where:** `src/lib/screens/SearchScreen.svelte:119`, `:138-141`, `:171`, `:186`, `:225-227`.
- **Verdict:** Restyle.
- **Why:**
  - **Scope chips.** All · OT · NT · Rom (d-21) are tonal Material chips with a tinted "on" fill.
  - **What iOS uses.** A `UISearchBar` scope bar, which is a segmented control (Mail's "All Mailboxes | Current
    Mailbox").
  - **Cancel.** An active search on iOS has a trailing **Cancel**. Here there is only a bare chevron.
  - **Empty state.** "Nothing found" (d-23) is a lone grey line, where iOS uses `ContentUnavailableView.search`.
- **Change:**
  - **Scope.** Use the existing `Segmented` for scope, under the source control, shown only for Bible.
  - **Cancel.** Replace the chevron with a "Cancel" text button after the field: 17 pt, tint, and it pops.
  - **Empty state.** A centred block:
    - a 44 pt magnifying-glass glyph in `--label-3`;
    - "No Results for “grace”" in title3;
    - "Check the spelling or try a new search." in subhead, in `--label-2`.
- **Priority:** Could.
- **Dark mode only?** No.

## 15. Use Safari's native switch: the real UISwitch, with haptics
- **Where:**
  - `src/lib/ui/Toggle.svelte:6-8`
  - `src/lib/sheets/Navigator.svelte:115`, `:190-191`
  - `src/lib/reader/ChapterView.svelte:237`
- **Verdict:** Simplify.
- **Why:**
  - **Two hand-made switches.** `Toggle` is a 51×31 imitation. The Navigator has a second, smaller one (42×26, d-03)
    that doesn't match UISwitch or `Toggle`.
  - **The native switch.** Safari 17.4+ supports `<input type="checkbox" switch>`:
    - It renders as the system switch, follows `accent-color`, and gets VoiceOver semantics for free.
    - On iOS 18+ it plays the system haptic when toggled.
  - **No haptics today.** `navigator.vibrate` does not exist on iOS, so the long-press tick at `ChapterView:237` never
    fires.
- **Change:**
  - **Toggle.** Make it `<input type="checkbox" switch checked={checked} onchange=… style="accent-color: var(--tint)">`.
  - **Navigator.** Use `Toggle` there too and delete `.mini-switch`.
  - **Haptic tick.**
    - Optional: on long-press, toggle a visually hidden switch input to get the same haptic. This is a known iOS 18
      technique.
    - Feature-detect `'switch' in HTMLInputElement.prototype` and keep the current drawing as the fallback.
- **Priority:** Could.
- **Dark mode only?** No.

---

## Done well
- **Reader-first and calm.**
  - The slim bar, chapters that page sideways, and a single floating capsule that turns into the selection toolbar
    keep the reading page almost empty.
  - The verse margin bars and in-place notes carry over Android's hard-won layout intact.
- **Controls that match UIKit:**
  - **`Segmented`:** the dark thumb is `#636366` and the light one is white with UIKit's two-layer shadow
    (d-06, l-04).
  - **`Menu`:** the checkmark sits in a leading column and the icons trail, as UIMenu draws them (d-12).
  - **`Group`/`Row` and `Page`:**
    - inset grouped tables with uppercase headers and footers;
    - a large title that hands over to the inline title;
    - a hairline that appears only once content scrolls under the bar.
- **Edge swipe.** It has the right parallax (the screen beneath starts at −30%), and the stack mirrors into history.
- **Already right for touch:**
  - The pager's `touch-action: pan-y`.
  - Callout suppression on verses.
  - `overscroll-behavior: contain` on scrollers.
  - `--safe-top` and `--safe-bottom` used throughout.
  - `accept` left broad, because the iOS file picker can't filter EPUBs.
  - Backup through the share sheet, which gives "Save to Files".
- **Dark mode looks deliberate.**
  - The selection and highlight fills are opaque mixes, so there's no mud over black.
  - Paper has its own warm dark palette.
  - Maps are slightly dimmed.
- **SQLite in a worker on OPFS (SAH pool).** It is the right choice for a home-screen app, since it needs no COOP or
  COEP headers.

**Verdict:** close to an iPhone app in look and calm. Before the owner relies on it, fix the gestures, the keyboard
and silent storage on a real device (1–3), then the dark sheet cells (4).
