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
