# Claude agent: round 2 review of the iOS web app

## What I checked
- The round-1 brief, my predecessor's review, the response, and the round-2 brief.
- Every shot in `shots-2/`.
- All of `src/` at `3866166`.
- The Android app's review responses (rounds 1–8), `DESIGN.md`, and the parts of its source that settle parity
  questions: `ReaderScreen.kt`, `Sheets.kt`, `LibraryScreen.kt` and `SearchScreen.kt`.
- `npx vitest run` passes (34 passed, 3 skipped) and `npm run build` passes.

As in round 1, WebKit on Linux doesn't draw `backdrop-filter`, so text showing sharply through the bar and capsule
isn't counted. Two shots don't show what their names say:
- `d-02-navigator` is the reader, so the book grid is only covered by `l-09-paper-navigator`.
- `d-20-annotate` shows a selection, so no shot shows the Annotate sheet.

---

## 1. The undimmed Study sheet leaks onto other screens and can only be closed by dragging
- **Where:**
  - `src/lib/sheets/StudySheet.svelte:179`, `:184-193`
  - `src/lib/nav.svelte.ts:62-65`
  - `src/lib/reader/Reader.svelte:87-104`, `:121-128`, `:238-239`
  - `src/lib/reader/ChapterView.svelte:382`
  - `src/lib/screens/SearchScreen.svelte:209`
  - `src/lib/ui/Sheet.svelte:146`, `:153-154`
- **Verdict:** Fix.
- **Why:** Round 1's undimmed detent lets taps through to the page, but nothing else was adjusted to match.
  - **It covers pushed screens.**
    - The reader's top bar stays tappable above the 64% sheet.
    - Search, the notes button, More › Settings and the topic names under a passage all call `nav.push`. None of them
      closes the sheet, and the sheet (`z-index: 41`, fixed, rendered after the layers) stays on top of the new
      screen.
  - **It opens over Search, undimmed.** A "Study note" search result opens the sheet with a `ref`, so `dim` is false
    and it sits over the Search screen with Search still live. Tapping another result jumps and pops home, but the
    sheet stays open on the old note.
  - **Paging leaves it behind.** Swiping to the next chapter leaves the sheet on Romans 8:6. A tap on the new chapter
    then misses the `open.ref` check in `tap()`, so it starts a selection whose toolbar is hidden under the sheet.
  - **No way to close it except dragging.** Tapping outside no longer dismisses it and it has no close button. UIKit
    sheets presented undimmed, as in Maps and Find My, always carry a close button.
  - **VoiceOver.** The sheet is still `aria-modal="true"`, so VoiceOver can't reach the verses it was undimmed to
    expose.
- **Change:**
  - **`nav.push`:** close any open sheet first (`this.sheet = null`).
    - `StudySheet`'s "Make a Topic" already dismisses before it pushes.
  - **`dim`:** `dim={anchor != null || !ref || nav.stack.length > 1}`. The sheet is undimmed only over the reader.
  - **Paging:** in `turn()`, when `nav.sheet?.kind === 'study'` and it has a `ref`, re-point it:
    `nav.open({ kind: 'study', ref: chapters[next], start: 1, end: 1 })`. Maps re-points its card in the same way.
  - **Close button:** add an `xmark.circle.fill`-style button (30 pt, `--fill-3` disc, `--label-2` glyph) at the
    right of the title row, after the ‹ › arrows. Use it on every non-full sheet that has no Cancel.
  - **Modal attribute:** in `Sheet`, set `aria-modal={dim}`.
- **Priority:** Must.
- **Dark mode only?** No.

## 2. Search opens without a keyboard on an iPhone
- **Where:**
  - `src/lib/reader/Reader.svelte:238`
  - `src/lib/screens/SearchScreen.svelte:41-44`
- **Verdict:** Fix.
- **Why:** Search is the commonest place you type, and the only text entry that round 1's keyboard primer missed.
  - **The focus comes too late.** The reader's Search button just pushes the screen. `SearchScreen` then focuses its
    field from a 350 ms `setTimeout`, long after the tap.
  - **iOS won't raise the keyboard for that.** It shows the caret, but you have to tap the field again.
  - **Desktop WebKit hides it.** It focuses happily, so the shots can't show the problem.
- **Change:**
  - **Reader:** make the Search button run `primeKeyboard(); nav.push({ kind: 'search' })`.
  - **SearchScreen:** in `onMount`, call `field.focus({ preventScroll: true })` straight away instead of in the
    timeout. The keyboard is already up, so moving focus is allowed.
- **Priority:** Must.
- **Dark mode only?** No.

## 3. The keyboard: iOS's own scroll adds to the `--kb` lift, and the in-place editor's buttons end up under it
- **Where:**
  - `src/lib/keyboard.ts:9-18`
  - `src/lib/ui/NoteEditor.svelte:59-64`, `:83-88`
  - `src/lib/sheets/AnnotateSheet.svelte:158`, `:163`
- **Verdict:** Fix.
- **Why:**
  - **The window scrolls as well.** When a field gains focus, iOS scrolls the window to show the caret, so
    `scrollY` is above 0 while the keyboard is up. `keyboard.ts` only undoes that on `focusout`.
    - Sheets are already lifted by `--kb`, so the two shifts add up.
    - A full sheet's header, where round 1 moved Cancel and Save, slides up by `scrollY`, and a gap opens above the
      keyboard.
    - The reader's top bar slides off as well.
    - I can't run a device, so check this on the phone. Nothing in the code prevents it.
  - **Buttons under the keyboard.** Notes are shown on the page by default (`marginNotes: true`), so the in-place
    editor is the usual way to write a note.
    - Its Topics, Cancel and Save sit under the field.
    - Nothing scrolls them clear of the keyboard; the focus uses `preventScroll`.
    - When the verse is in the lower half of the page, Save is hidden until you scroll by hand.
  - **One field still zooms.** The New Topic chip field inherits `.chip`'s 15 px. That breaks round 1's 16 px rule,
    so iOS zooms into it when it gains focus.
- **Change:**
  - **`keyboard.ts`, in `update()`:**
    - When `kb > 0`, call `window.scrollTo(0, 0)`.
    - Then run `document.activeElement?.closest('.editor, .field, .chip')?.scrollIntoView({ block: 'nearest' })`.
      Each scroller already pads by `--kb`, so the field and its buttons scroll into view inside their own scroller
      and the layout itself never moves.
  - **NoteEditor:** add `.editor { scroll-margin-bottom: 12px; }` so the Save row clears the keyboard.
  - **AnnotateSheet:** set `.chip.input` to `font-size: 16px`.
- **Priority:** Should.
- **Dark mode only?** No.

## 4. A note being written is lost when you drag or tap outside the sheet, and when an update installs
- **Where:**
  - `src/lib/ui/Sheet.svelte:49-54`, `:79-85`, `:146`
  - `src/lib/sheets/AnnotateSheet.svelte:85`
  - `src/lib/ui/FormSheet.svelte:24`
  - `src/lib/updates.ts:18-19`
- **Verdict:** Fix.
- **Why:**
  - **Sheets close without asking.** Annotate, New Topic and Add Verse all close on a pull-down or a scrim tap with
    nothing asked, so a half-written note is gone.
  - **What UIKit does.** A form sheet with changes sets `isModalInPresentation`. The pull springs back and an action
    sheet offers Discard Changes or Keep Editing, as Notes, Reminders and Mail do.
  - **Updates have the same gap.** `busy()` only protects a note whose field still has focus. If you type, tap
    elsewhere and switch apps, a waiting update reloads the page and drops the text.
- **Change:**
  - **Sheet:**
    - Add a `dirty?: () => boolean` prop.
    - In `dismiss()` (from a drag or the scrim), when `dirty?.()` is true, snap back (`drag = 0`).
    - Then call `nav.confirm` with "Discard Changes" (destructive, which really dismisses) and "Keep Editing"
      (cancel).
    - Cancel in the bar keeps dismissing without asking, as UIKit's does.
  - **Dirty checks:**
    - **AnnotateSheet:** `note.trim() !== (passage?.passage.note ?? '').trim()` or the topics changed.
    - **FormSheet:** pass one through from TopicDialog and the Add Verse form.
  - **Updates:**
    - `NoteEditor` sets `data-dirty` on `.editor` when `text !== initial`.
    - `busy()` also returns true when `document.querySelector('[data-dirty]')` finds one.
- **Priority:** Should.
- **Dark mode only?** No.

## 5. The Study Index stops after 400 of about 4,000 subjects
- **Where:** `src/lib/screens/Library.svelte:154`.
- **Verdict:** Fix.
- **Why:**
  - **The list is cut short.** `shownIndex.slice(0, 400)` ends the unfiltered list somewhere in the Bs (d-25 starts
    at Aaron), with no sign that more exists.
  - **Android shows them all.** Its Index tab is a lazy list over "4,000-odd subjects" (`LibraryScreen.kt:521`).
  - **Browsing breaks.** On the iPhone, scrolling to "Grace" is impossible; you have to know to type it.
- **Change:**
  - **Render the whole list.** Give each `.entry` `content-visibility: auto; contain-intrinsic-size: auto 48px`, so
    the off-screen rows cost nothing.
  - **Add a section index.** UITableView's A–Z strip:
    - Show it only on the Index tab with no query.
    - A vertical column of 11 pt semibold tint letters, fixed at the right inset.
    - Touching or dragging over a letter scrolls to the first entry with that initial (`scrollIntoView`).
- **Priority:** Should.
- **Dark mode only?** No.

## 6. The bar and capsule never get out of the way while you read
- **Where:**
  - `src/lib/reader/Reader.svelte:228-241`, `:250-256`, `:286-301`
  - `src/lib/reader/ChapterView.svelte:301-315`
- **Verdict:** Restyle.
- **Why:**
  - **Android hides its chrome.** Its top bar scrolls away as you read down (`enterAlwaysScrollBehavior`), and the
    floating toolbar collapses to just its label (`DESIGN.md`, round-2 response).
  - **Here nothing moves.** The 48 pt bar and the capsule stay over the text all the time. In d-01 and d-31 the
    capsule sits on top of the verse.
  - **iOS does the same as Android.** Books and Safari hide their bars as you read down and bring them back on an
    upward scroll or a tap.
  - **Owner's rule.** "Anything that takes space on the reading page" should be able to go.
- **Change:**
  - **ChapterView:** in `onScroll`, report the direction to the reader (`reader.chromeHidden`). Hide after 24 px of
    downward travel below 80 px from the top; show on any 8 px of upward travel, at the top, or near the end.
  - **The bar:** `transform: translateY(calc(-100% - 1px))` with `transition: transform 0.3s var(--ease-ios)`.
    - Leave the chapter's `padding-top` alone, so the text doesn't jump.
    - With the bar hidden, the status-bar strip is enough chrome.
  - **The capsule:** collapse to the "Romans 8" label alone (`min-width` 110 → auto, arrows faded out). Fade it with a
    10 px drop rather than removing it, so the navigator stays one tap away.
  - **Always show both** while a selection, sheet or draft is open.
- **Priority:** Should.
- **Dark mode only?** No.

## 7. Notes on verses inside an existing passage always edit that passage
- **Where:**
  - `src/lib/sheets/AnnotateSheet.svelte:31-36`, `:86-91`
  - `src/lib/reader/ChapterView.svelte:169-180`
- **Verdict:** Fix.
- **Why:** Both the sheet and the in-place editor quietly switch to the one passage around the selection.
  - **No single-verse note.** Selecting v10 inside a v9–11 passage and tapping the pencil edits the v9–11 note. You
    can't note v10 alone.
  - **Overlaps are invisible.** Passages that only overlap the selection aren't shown.
  - **Android handles both** (`Sheets.kt:201-258`):
    - a "Note on 10 only" button under the title when it has switched;
    - an "Also on these verses" list (bar colour, reference, topics, a one-line note, Edit) so notes don't fragment.
- **Change:**
  - **AnnotateSheet:**
    - Keep `r.start`/`r.end` beside the adopted range.
    - When they differ, show a tint subhead button under the title: "Note on 8:10 only". It clears `passage`, resets
      `start`/`end` to the request and empties `note`.
    - Below the verses, list `db.overlapping(...)` minus the current passage as grouped rows: a 4 pt bar, the
      reference in headline, topics and a one-line note in subhead `--label-2`, and a trailing "Edit" that switches
      to that passage.
  - **ChapterView:** when the draft was adopted (`matched` is the only one around it), open the sheet instead of
    editing in place, so the choice is offered.
- **Priority:** Should.
- **Dark mode only?** No.

## 8. The status-bar colour is set once for the reader, so it shows as a band on grouped screens and over sheets
- **Where:**
  - `src/lib/settings.svelte.ts:146-147`
  - `src/lib/ui/Page.svelte:73`
  - `src/App.svelte:116`
- **Verdict:** Fix.
- **Why:** Round 1 switched to `status-bar-style="default"`, which means iOS paints the status bar with `theme-color`.
  That is set once, to the reader bar's `--bar-solid`, and it's wrong for the rest of the app.
  - **Grouped screens** (Study, Topic, Settings) have a `#000` page in dark mode, so the status bar becomes a
    `#161618` band above a black screen (d-24 to d-30). In light mode it's `#f9f9f9` over `#f2f2f7`.
  - **Dimmed sheets** leave the status bar bright above the dimmed page.
- **Change:**
  - **Derive `theme-color` in an `$effect` in `App`.**
    - When the top screen is grouped and not scrolled: `--bg-grouped`.
    - Once a pushed page's bar shows its edge: `--bar-solid`.
    - On the reader: `--bar-solid`.
    - While a dimmed, non-full sheet is open: `--bar-solid` mixed with the scrim, as
      `color-mix(in srgb, var(--bar-solid), #000 48%)` in dark and 20% in light.
  - **Page:** publish its `edge` state, for example through `nav.titles`'s neighbour `nav.barEdge[depth]`.
- **Priority:** Should.
- **Dark mode only?** Mostly. The band is plain in dark mode and faint in light.

## 9. VoiceOver: selection, colours, footnotes and empty notes aren't labelled
- **Where:**
  - `src/lib/reader/ChapterView.svelte:350-366`, `:369`, `:399`
  - `src/lib/reader/Reader.svelte:261`
  - `src/lib/ui/TopicDialog.svelte:44`
  - `src/lib/screens/Library.svelte:129`
  - `src/lib/screens/SettingsScreen.svelte:124`
  - `src/lib/ui/Sheet.svelte:153`
  - `src/lib/ui/Overlays.svelte:25`
  - `src/lib/settings.svelte.ts:159`, `:162`
- **Verdict:** Fix.
- **Why:**
  - **Verses** are `role="button"` with no state, so a selected verse sounds the same as any other.
  - **Footnote markers** read as "a, button".
  - **Swatches all sound the same:**
    - the five highlight swatches all say "Highlight";
    - the eight topic colours all say "Colour";
    - the Highlights filter dots all say "Filter colour".
    - None of them says which one is chosen.
  - **An empty note** is still a `role="button"` with no text, so a passage that has only topics reads as an unnamed
    button.
  - **Sheets** have no accessible name.
  - **The alert** isn't modal, and focus doesn't move into it.
- **Change:**
  - **Verses:** add `aria-pressed={selection.has(v)}` to the verse.
  - **Footnote markers:** `aria-label="Footnote {bit.text}"`.
  - **Highlight colours:** add `name` to `HIGHLIGHTS` (Yellow, Green, Blue, Pink, Orange, Purple). Use
    `aria-label="Highlight {name}"`.
  - **Topic colours:** name `TAG_COLORS` the same way. Use `aria-label={name}` with `aria-pressed` on TopicDialog's
    swatches, Settings' accents and the Library filter.
  - **Empty notes:** `aria-label="Add a note"` when `note.trim()` is empty.
  - **Sheets:** `aria-labelledby` on the sheet, pointing at its header's `h2`.
  - **Alert:**
    - Add `aria-modal="true"`.
    - Focus the cancel button on mount.
- **Priority:** Should.
- **Dark mode only?** No.

## 10. Back buttons inside sheets don't follow round 1's naming rule
- **Where:**
  - `src/lib/sheets/Navigator.svelte:76-78`, `:88`
  - `src/lib/sheets/StudySheet.svelte:185-188`, `:301`
- **Verdict:** Restyle.
- **Why:** Pushed pages now say "‹ Romans 8" and "‹ Study", but the sheets don't.
  - **Navigator:** says "‹ Back".
  - **Study sheet:** shows a bare chevron beside a 22 pt bold title. In d-33 it reads "‹ Holy Land in the Time of
    Jesus", which looks like the back button's own label.
  - **What UIKit does.** A navigation stack inside a sheet uses the same bar as a pushed screen: "‹ Maps" on the left
    and the title in 17 pt semibold, centred.
- **Change:**
  - **Navigator:**
    - Title the first stage "Books".
    - The back label is "Books" on the chapter stage and the book name ("Romans") on the verse stage.
  - **Study sheet, when `back` is true:**
    - The left button is "‹ {previous title}": Maps, Articles, Index, or the verse reference when the sheet came from
      verses. Shorten to "Back" past 14 characters, as `Page` does.
    - The title becomes `--t-headline`, centred and single-line with an ellipsis.
    - Keep the large left-aligned `--t-title2` title only at the root (verses, Maps, Articles).
- **Priority:** Should.
- **Dark mode only?** No.

## 11. Rows barely react to a press, and the press shows at the start of every scroll
- **Where:**
  - `src/lib/screens/Library.svelte:174`
  - `src/lib/ui/Row.svelte:60`
  - `src/lib/screens/SearchScreen.svelte:243`
  - `src/lib/sheets/StudySheet.svelte:325`
  - `src/app.css:184-185`
- **Verdict:** Restyle.
- **Why:**
  - **Too faint.** A pressed row is `--fill-3`, which is 8% grey in light and barely visible on a white cell.
    UITableViewCell highlights in `systemGray4` (`#d1d1d6` light, `#3a3a3c` dark) and fades out over about 0.25 s
    on release.
  - **No delay.** The highlight appears the moment a finger lands. UIScrollView holds it back for about 100 ms, so a
    scroll that starts on a row never highlights it. Here every scroll that starts on a topic, search result or
    Settings row flashes it.
- **Change:**
  - **Tokens:**
    - `--cell-pressed: #d1d1d6` (light);
    - `#3a3a3c` (dark);
    - paper: `#e6dcc8` and `#3a3328`.
  - **One shared rule** for `.cell.tap`, the Library `.cell`, `.hit` and `.item`:
    - `transition: background 0.25s;`
    - `:active { background: var(--cell-pressed); transition: background 0s 0.09s; }`

    The `:active` state sets in after 90 ms, so a touch that turns into a scroll never shows it; release fades it out.
  - **Leave `.pressable` alone.** Its opacity dip is right for bar buttons.
- **Priority:** Could.
- **Dark mode only?** No.

## 12. Settings: a stray hairline, a button inside a button, and trailing icons out of line
- **Where:**
  - `src/lib/screens/SettingsScreen.svelte:95-103`, `:142`
  - `src/lib/ui/Row.svelte:30-37`
- **Verdict:** Fix.
- **Why:**
  - **Stray hairline.** `.padded::before` draws a separator on the *first* cell of Appearance. In d-30 it's the line
    across the top of the group, under the header.
  - **Nested button.** The ⋯ `Menu` anchor is a `<button>` inside the Row's `<button>`, which round 1 item 11 set out
    to remove. Pressing ⋯ also dims the whole row, and VoiceOver reads the two as one control.
  - **Trailing column.** The ⋯ sits about 12 pt left of the "Last read" checkmark.
- **Change:**
  - **Hairline:** delete `.padded::before` and keep the rule only on `.colours::before`.
  - **Row:**
    - Add a `onselect` mode that renders the cell as a `div` containing a full-cell `<button class="hit-area">`
      (absolute, `inset: 0`) for choosing.
    - Put trailing content above it with `position: relative; z-index: 1`.
  - **Trailing column:** give trailing a fixed 44 pt column, with the check and the ⋯ both centred in it.
- **Priority:** Could.
- **Dark mode only?** No.

## 13. Destructive red is the light-mode value everywhere
- **Where:**
  - `src/lib/ui/Menu.svelte:111`
  - `src/lib/ui/Overlays.svelte:82`
  - `src/lib/ui/Row.svelte:70`
  - `src/lib/sheets/AnnotateSheet.svelte:144`
  - `src/lib/ui/TopicDialog.svelte:51`
  - `src/lib/sheets/ImportSheet.svelte:78`
- **Verdict:** Restyle.
- **Why:**
  - **The wrong red in dark mode.** All six use `#ff3b30`. UIKit's `systemRed` is `#ff453a` in dark mode, brighter so
    it reads on black.
  - **Where it shows.** Delete Topic, Remove ESV…, Delete Note and Topics, and the alert's Delete button all use the
    light value on a dark sheet.
- **Change:**
  - **Token:** add `--red: #ff3b30` to the light block and `--red: #ff453a` to the dark one. The paper palettes
    inherit it.
  - **Use it:** replace the six literals with `var(--red)`.
- **Priority:** Could.
- **Dark mode only?** Yes.

## 14. Topic cards set verse numbers as full-size words, and an empty topic says the same thing twice
- **Where:**
  - `src/lib/ui/PassageCard.svelte:63`, `:80-82`
  - `src/lib/screens/TopicScreen.svelte:111`, `:131-133`
- **Verdict:** Restyle.
- **Why:**
  - **Verse numbers read as text.** d-29 and l-05 read "…belong to Christ. 10 But if Christ…": the number is set in
    the reading face at full size, mid-sentence.
    - Everywhere else uses a small superscript in the UI face: the reader, Compare, the Annotate sheet, and Android's
      round 3.
  - **The empty topic repeats itself** (d-27):
    - "0 passages" under the title;
    - then "No verses yet" under that.
    - The two use different words for the same thing.
- **Change:**
  - **PassageCard:** render `scripture` as `{#each verses as v}{#if verses.length > 1}<sup>{v.verse}</sup> {/if}{v.text} {/each}`,
    with `sup { font: 500 0.6em/1 var(--font-ui); color: var(--label-2); }`.
  - **TopicScreen:** pass `subtitle` only when `passages.length > 0`, and say "verse"/"verses" (or "passage"/
    "passages") in both places.
- **Priority:** Could.
- **Dark mode only?** No.

## 15. Search stacks two segmented controls
- **Where:** `src/lib/screens/SearchScreen.svelte:142-147`, `:166-172`.
- **Verdict:** Simplify.
- **Why:**
  - **Too much chrome.** Bible | Mine | Study, then All | OT | NT | Rom: two full-width segmented controls take about
    95 pt under the search field before any result (d-21).
  - **What iOS uses.** A `UISearchBar` has *one* scope bar.
  - **The second control is for rare cases.** Narrowing to a testament or a book is a refinement, and "Rom" is
    cryptic as a segment label.
- **Change:**
  - **Keep one segmented control** for the source.
  - **Move the Bible's scope into the results summary line** as a trailing pull-down: "2 verses · also searched
    shepherd" on the left, "All ▾" on the right (footnote size, tint).
    - It opens a `Menu` with checkmarks: All Books, Old Testament, New Testament, Romans.
  - **Show "in Romans"** in the summary when a scope other than All is set.
- **Priority:** Could.
- **Dark mode only?** No.

---

## Done well
- **Round 1 mostly landed:**
  - **Form sheets:** Add Verse and New Topic are now proper form sheets, with Cancel · title · Add in the bar
    (d-26, d-28).
  - **Dark sheet cells** read as groups (d-13).
  - **Search:** the empty state is a faithful `ContentUnavailableView` (d-23).
  - **Back labels on pushed screens** name the screen they return to (d-24, d-27).
- **Menu portal:**
  - It solves the containing-block trap.
  - It flips up near the bottom edge.
  - It's 250 pt wide with 44 pt rows (d-12), as UIMenu is.
- **Sheet drag:** the touch path is careful.
  - It claims the pull only at scroll-top.
  - It leaves fields and the map alone.
  - Header buttons still click after a small wobble.
- **Updates:** the service-worker update policy is right for a home-screen app: prompt mode, applied while hidden,
  and checked on resume.
- **Study sheet:**
  - The undimmed medium detent, with the stepped verse kept above it (d-06 to d-09), is the best reading moment in
    the app.
  - It only needs the fixes in item 1.
- **Android parity:** solid on the things used daily:
  - "From Romans 8 · Back" after jumps;
  - recents in the Navigator;
  - the cross-ref peek;
  - stepping through verses;
  - the Articles order;
  - mentions of your own notes;
  - fuzzy search across translations ("also searched shepherd", d-21).

**Verdict:** the round-1 fixes mostly hold. Before the owner relies on it daily, make the undimmed Study sheet behave
(item 1) and raise the keyboard for Search (2). Then do the keyboard and unsaved-note protection (3–4), and restore
two Android behaviours: the full Index (5) and reading chrome that gets out of the way (6).
