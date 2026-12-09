# Round 2: response

## Opus review: applied (347262c)
All 15 items were applied.

1. **The undimmed Study sheet:**
   - `nav.push` and `nav.home` close the open sheet.
   - It dims whenever a screen is pushed, and is `aria-modal` only when dimmed.
   - It has a close button at the right of the title row.
   - Turning the page re-points the open request in place (so `{#key}` doesn't replay the slide), to the new
     chapter's first verse. The sheet's `ref` is now derived.
2. **Search:** the Search button primes the keyboard, and the field focuses at once.
3. **Keyboard:**
   - While the keyboard is up, `keyboard.ts` undoes the window scroll.
   - When it first rises, it scrolls the focused editor into view.
   - Chapter editors carry `scroll-margin-bottom: --kb + 12px`, and Page pads by `--kb`.
   - The New Topic chip field is 16 px.
4. **Unsaved work:**
   - `Sheet` takes a `dirty` prop. A pull, a scrim tap or Escape then asks "Discard Changes / Keep Editing"; Cancel
     still closes straight away.
   - It is wired to Annotate, New/Edit Topic and Add Verse.
   - `NoteEditor` marks `data-dirty`, and updates wait for it.
5. **Index:** every subject is shown (`content-visibility: auto`), with a touch-and-drag A–Z strip when not filtering.
6. **Reading chrome:**
   - The bar tucks under the status bar after 24 px of downward travel, and returns on 8 px up, near the top or at the
     end.
   - The capsule shrinks to its label.
   - Only the reader's own scrolling counts (touch or wheel within 2 s), so restoring a place doesn't hide it.
   - Selections, drafts and sheets keep the chrome shown.
7. **Single-verse notes:**
   - A draft inside a wider passage opens the Annotate sheet.
   - The sheet offers "Note on 8:10 only" and lists "Also on these verses" with Edit.
8. **Status bar:**
   - `theme-color` follows the top screen: the bar, the background or the grouped background, by its scroll edge.
   - It is darkened by the scrim alpha while a dimmed sheet is open.
9. **VoiceOver:**
   - Highlight and topic colours are named.
   - Verses carry `aria-pressed`; footnote markers and empty notes are labelled.
   - The alert is `aria-modal`.
10. **Back labels in sheets:**
    - The Navigator says "‹ Books" or "‹ Romans".
    - The Study sheet's nested pages use "‹ Maps / Articles / Index / Romans 8:6" with a centred headline title.
11. **Rows:** rows share a `row-press` class: `--cell-pressed` after 90 ms, fading out over 0.25 s.
12. **Settings:**
    - `Row` is a div with a full-cell hit button, so the ⋯ menu isn't nested in a button.
    - Trailing marks share a 44 pt column.
    - The stray Appearance hairline is gone.
13. **Red:** a `--red` token, `#ff453a` in dark mode.
14. **Topic cards:**
    - Verse numbers are small superscripts.
    - An empty topic has no "0 passages" subtitle, and its empty state says "No passages yet".
15. **Search scope:** one segmented control. The scope is a pull-down on the results line, which says "in Romans" when
    narrowed.

Also fixed: the size slider's track was invisible, because `--fill` was the slider's percentage and not a colour.

## Verified
- **In WebKit, dark and light:** tours 1–3, plus a new tour 4 covering tucking, the sheet following a turn, Note on …
  only, the discard prompt, and theme-color on the reader, sheets and grouped screens.
- **Needs the iPhone:** keyboard behaviour, and whether iOS honours a changing `theme-color` in standalone mode.

## Gemini review: applied
Items Opus also raised, which were already fixed: 1 (most), 3.2, 3.4, 5.3, 6.1, 6.2, 12.1, 12.5 and 15.2.

New in this pass:
1. **Study sheet:**
   - While it's open on verses, the chapter pads by `64vh`, so the last verses can scroll above it.
   - Its 64% cap follows rotation, via a bound `innerWidth` and `innerHeight`.
   - A dimmed sheet's scrim is a VoiceOver "Dismiss" button.
2. **Navigation:**
   - The "‹ Study notes" breadcrumb jumps back to the verses the sheet was on.
   - Links in a sheet opened over Search or Study go home to the reader.
   - Articles reopen at their scroll position (`articleScroll`).
3. **Keyboard:**
   - Add Verse focuses its field explicitly, so the text no longer goes to the primer.
   - The New Topic chip field takes focus as it appears.
4. **Sheet drag:**
   - A pointer becomes a drag only after 6 px.
   - A sideways touch is left to what's under it (recents, maps).
   - `touchcancel` snaps back.
5. **Titles and Back:**
   - Popped screens forget their title and tone.
   - Search names itself "Search".
   - Back labels are capped at 112 px, and the small title's insets are 120 px.
6. **Settings:** Add Bible and Restore are real `Row`s that open their pickers through `ImportButton.pick()`, so they
   inset and press like their neighbours.
7. **Menus:**
   - An item runs inside the tap (no 120 ms delay).
   - A tall menu scrolls within the room it has.
   - Escape closes it, and the veil blocks scrolling.
8. **Landscape:** the body takes the top screen's background, so the safe-area margins match it instead of banding.
9. **Add Verse:**
   - A backwards range is clamped.
   - The note uses `NoteEditor`, so links show as you type.
10. **Parity:**
    - Search has no Study tab without a study Bible.
    - Sheet headers get a hairline once their content scrolls.
    - The menu says "Introduction to Romans".
    - Settings marks a study Bible "· Study notes".
    - `turn()` ignores taps while turning.
11. **Motion:**
    - Pops wait the full 380 ms slide.
    - Dismissing a sheet takes 0.3 s, finishing before it unmounts.
    - Reduce Motion is honoured.
12. **VoiceOver:**
    - Book tiles have full names and `aria-current`.
    - The slider is labelled, with its value as a percentage.
    - The font cards carry `aria-pressed`.
    - The note button has `aria-disabled`.
13. **Tables:**
    - The Reading and Import sheets use inset separators.
    - Study list rows press full-bleed like table cells.
14. **Empty states:** one `Empty` view (symbol, title, help) for Search, the Library tabs, a topic, an Index filter and
    a Navigator filter.
15. **Contrast and caching:**
    - White sits on `--tint-fill` (tone 48 in dark mode) on the note button, Go to and Add Bible.
    - The duplicate `includeAssets` is removed.

## Declined
- **8, full-bleed `#app` with per-container safe padding:** it would touch every bar and scroller. Matching the body
  colour removes the visible banding; the translucent bars still end at the inset, which only shows in landscape.
- **1.4, close buttons on Navigator, Reading and Compare:** these sheets are dimmed, so a tap outside, a pull or the
  scrim's VoiceOver "Dismiss" closes them. Only the undimmed Study sheet needs a visible ×.

## Gemini's check of the round-2 fixes (gemini-round2-verify.md): all 10 applied
1. **Keyboard:**
   - The window or visual-viewport pan is undone whenever the keyboard is up.
   - The focused field is scrolled clear inside its own `.scroll`, never with `scrollIntoView`; that runs when the
     keyboard rises and on `focusin`, and skips the primer.
2. **Menu:** it opens upward only with more room above, and its room is at least 120 px.
3. **VoiceOver in modal sheets** (Gemini was right that `aria-modal` hid the scrim, so decline 2's premise was wrong):
   - A modal sheet carries a visually hidden "Close" button inside it, rather than a visible × on every sheet.
   - Sheets are labelled by their header `h2`.
   - An alert focuses its cancel button.
4. **Sheet:**
   - `leave()` ignores a sheet that's already closing, and a fading scrim takes no taps.
   - The touch path waits 6 px before choosing a direction.
   - Drags measure velocity from the press.
5. **Study sheet:**
   - The reset effect comes before the loads, and the loads drop stale results.
   - A jump to another chapter from the page closes notes left open on the old one.
6. **Status bar:**
   - `theme-color` follows a system light/dark switch.
   - The body background follows the screen's grouped flag rather than its scroll tone.
7. **Annotate:**
   - The editor grows when its text is replaced.
   - "only" reopens an exact passage if there is one, so it never duplicates.
   - Rows press.
   - New Topic primes the keyboard.
8. **Chrome:** sheets, drafts and editors pause the tucking; the app's own `scrollToVerse` never counts as reading.
9. **Settings:** switches keep the 16 pt inset; only the check and ⋯ column sits 12 pt in.
10. **Smaller fixes:**
    - The Back label is capped at 96 px, and the small title's insets are 136 px.
    - Changing a topic's colour counts as an edit.
    - Add Verse clears when closed.
    - Dirty sheets set `data-dirty`, so updates wait for every form.
