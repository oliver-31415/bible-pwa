# Response to round 1 (Claude agent; Gemini's review still running)

## Adopted
1. **Touch gestures** (Must):
   - **Sheet pull-down from content:** now driven by non-passive touch events that claim the gesture at the top of
     the scroll, with `overscroll-behavior-y: none` so the bounce doesn't fight it.
   - **Edge swipe:** pushed screens are `touch-action: pan-y`, and a cancel snaps back instead of popping.
   - **Long-press timer:** cleared on pointer up/cancel and on scroll.
2. **Keyboard** (Must):
   - `keyboard.ts` publishes `--kb` from `visualViewport`, and sheets and the chapter scroller sit above it.
   - The window is reset after the keyboard closes.
   - The Annotate sheet has Cancel/Save in its bar, and Delete is a red row at the bottom.
   - A hidden primer input raises the keyboard within the tap, for forms that mount later.
3. **Storage** (Must):
   - The SAH-pool open retries three times.
   - An alert appears if storage isn't durable.
   - The reading position is written on `pagehide` and when the app is hidden.
   - Settings shows "Last backed up …".
   - With notes and no backup for 30 days, one reminder toast appears.
4. **Dark sheet cells:** lifted to `#2c2c2e` (paper: `#322b21`) inside sheets.
5. **Study sheet on verses is undimmed:** taps reach the page, and tapping a verse moves the notes to it.
6. **Add Verse:** it no longer appends a note that is already there.
7. **`bible:` links:** `-webkit-touch-callout: none`.
8. **Service worker:**
   - `registerType: 'prompt'`.
   - A waiting update applies when the app is next hidden, unless a note is being written or a Bible imported.
   - Resuming checks for an update, at most hourly.
9. **Dark tint:** tone 62 with chroma at least 48 (vivid, not pastel). The note button has a white glyph and no
   coloured glow.
10. **New Topic and Add Verse:** they are form sheets (Cancel · title · Done/Add) and focus within the primed keyboard.
11. **Settings rows:**
    - The import rows are full-width `Row`s, so the separators and insets line up.
    - Remove moved into a ⋯ menu.
12. **Landscape and the status bar:**
    - `#app` is inset by the left and right safe areas.
    - The status bar style is `default`, so iOS paints it with the live `theme-color`.
14. **Search:**
    - Cancel replaces the chevron.
    - The scope is a segmented scope bar.
    - Empty results use a `ContentUnavailableView`-style empty state.
15. **Navigator:** it uses the shared `Toggle`.

## Deferred
- **13, a full sheet receding the screen behind it:** worth doing, but after a real-device check of the gesture work.
- **15, native `<input switch>` and a haptic hack:** keep the drawn switch for now, since it's consistent everywhere.

# Gemini round 1: applied (3866166)
- **Menus:**
  - They portal to `<body>` and flip upward near the bottom edge.
  - Back buttons name the screen they return to.
- **Sheets:**
  - The body pads the safe area; the drag ignores inputs and `[data-no-sheet-drag]`.
  - A sheet only closes itself if it is still the open one.
- **Gestures:**
  - Footnote markers stop the pointerdown, so they don't start a long-press.
  - The edge swipe has an 8 px dead zone.
- **Copy and share:**
  - Copy uses the `ClipboardItem` promise pattern, so iOS keeps the user gesture.
  - Share falls back only on `AbortError`.
  - Topic sharing fetches the passages in parallel.
- **Search:** stale results are dropped (search id), and accents are folded when emphasising.
- **Import:**
  - Bibles aren't filtered by file type (iOS greys out `.epub` with `accept`).
  - The format is read from the `.epub` name first.
  - A failed import deletes the partial Bible.
  - Map bitmaps are closed and the canvas zeroed after each map.
- **Robustness and fit:**
  - Map blob URLs are revoked.
  - The app renders nothing until the translations load, so there's no Welcome flash.
  - `localStorage` reads are guarded.
  - All fields are 16 px, so iOS doesn't zoom on focus.
- **Smaller fixes:**
  - UISlider styling, with the track colour fixed in this commit.
  - Paper-tinted tiles.
  - Chevrons on topic rows.
  - The landscape sheet cap.
  - A reveal threshold of 0.33.
  - The install tip shows only outside standalone mode.

## Declined
- **Moving the note button into the selection capsule:** a separate round button matches iOS 26 floating actions, and the capsule is already full.
- **Running stitching in a worker:** `OffscreenCanvas` and `createImageBitmap` work there, but each map already yields between draws, and import is a one-off.
