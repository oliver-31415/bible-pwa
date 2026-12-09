# Round 1 brief: the iOS web app

This is a PWA copy of the owner's Android Bible app (`/home/oliver/Projects/bible-app`), rebuilt for iPhone.
- It keeps the Android app's layout ("reader-first": it opens into the text with a slim top bar), its features, and
  everything learnt across eight review rounds (see `/home/oliver/Projects/bible-app/review/`).
- Material Expressive is replaced with iOS idioms: SF type scale, sheets with grabbers, UISegmentedControl,
  UISwitch, UIMenu pull-downs, grouped tables, large titles, translucent bars, edge-swipe back.

It is live at https://oliver-31415.github.io/bible-pwa/ and is used installed to the home screen. The owner imports
their own EPUBs; no scripture is bundled.

## The owner's standing rules (unchanged from Android)
- **Calm, beautiful and native:** no slop and no superfluous parts.
- **Dark mode first:** they read in dark mode. Light and paper must still look right.
- **Space on the reading page:** anything that takes space there is switchable.
- **Navigator:** book buttons stay big.
- **Motion:** soft corners, and back gestures that move like pages.

## Material
- **Screenshots:** `review/shots-1/`, taken in WebKit at iPhone 15 Pro size (1179×2556 at 3x, 393×852 pt). `d-` is
  dark, `l-` is light; 07–09 in light are paper.
- **Source:** `src/`.
  - `App.svelte` is the shell: screen stack, edge swipe, sheet host.
  - `lib/reader/` holds the reader and chapter view.
  - `lib/sheets/`, `lib/screens/` and `lib/ui/` hold the sheets, screens and components.
  - `lib/db/` is SQLite in a worker.
  - `lib/data/` is the ported parsing and search.
  - `app.css` holds the design tokens.
- **The Android app's final design** is in `bible-app/review/claude-response-round8.md` and its earlier files.

## What to produce
Review only. Do not edit anything except your output file, and do not run adb or emulators. Running `npm run build`
or `npx vitest run` is fine.

At most 15 items, best first. For each item:
- `file:line`;
- verdict: Delete, Simplify, Restyle or Fix;
- why;
- the exact change;
- priority: Must, Should or Could;
- whether it only shows in dark mode.

Judge two things:
1. **iOS fidelity:** where does it still look like Android or like a web page, rather than an iPhone app? Name the
   specific UIKit behaviour it should match.
2. **Correctness:** bugs, edge cases, and anything that will behave differently on a real iPhone than in desktop
   WebKit. Consider:
   - safe areas and the home indicator;
   - the keyboard pushing content;
   - text selection and the long-press callout;
   - scroll bounce;
   - storage eviction;
   - the service worker updating.

Say what's done well. End with a one-line verdict.
