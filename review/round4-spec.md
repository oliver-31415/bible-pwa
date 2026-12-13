# Round 4: word study, map and offline features (spec for both apps)

The owner picked these six features (2026-12-13). Claude builds Android (`/home/oliver/Projects/bible-app`); Gemini builds the
PWA (`/home/oliver/Projects/bible-pwa`) to this same design; then each reviews the other's. Calm, native style: nothing new
shows unless it's useful right there. No scripture in either repo (tests use synthetic text). Test in light and dark.

Data: `original.db` tables `words(book, chapter, verse, n, text, translit, strong, morph, gloss)`,
`lexicon(strong, lemma, translit, gloss, definition)` (17,237 rows), `renderings(strong, english, count)`, `esv(book, chapter, verse, word, strong)`, `morph`, `info`.
Strong's keys are a letter, four digits and sometimes a sense letter: `G0026`, `H0853`, `H2617A`, `H2617B`, `H5315G`…`H5315M`
(STEP splits some words by sense; senses share a lemma and translit). Translits have syllable dots: `che.sed`, `ne.phesh`, `agapē`.

---

## 1. Look up a Hebrew or Greek word in Search

Where: the Search screen, above the Bible results, only when the original data is available (PWA: installed; never
download from Search). Up to 3 rows under a small section label **Hebrew & Greek**. Nothing shows for ordinary English
queries.

When a query (trimmed) counts:
- A Strong's code: `/^([GgHh])0*(\d{1,4})([A-Za-z])?$/`, normalised to letter + 4 digits (+ upper-case sense letter).
  Without a sense letter it matches every sense of that number (`H2617` → `H2617A`, `H2617B`).
- Greek or Hebrew script (any char in U+0370–03FF, U+1F00–1FFF, U+0590–05FF): compared with `fold(lemma)`.
- A transliteration of at least 4 letters, one or two words: `fold(query) == fold(translit)`, or for 5+ letters a prefix of it.

`fold(s)`: NFD; drop combining marks (accents, vowel points, cantillation); lower-case; Greek final ς → σ; drop anything that isn't a letter
(dots, hyphens, apostrophes, ʼ ʾ ʿ, spaces); then `ch`→`h`, `kh`→`h`, `ph`→`f`. So "hesed", "chesed", "ḥesed" all meet `che.sed`;
"nefesh" meets `ne.phesh`; "agape" meets `agapē`; "ruach" meets `ru.ach`.

Grouping and order: entries with the same base number (letter + 4 digits) and the same folded lemma make one row (the senses of a
word). Exact matches first, then prefix matches; within each, most uses first. Uses come from
`SELECT strong, COUNT(*) FROM words WHERE strong IN (…) GROUP BY strong` for the candidates only (the `words_strong` index is created
lazily, as `uses()` already does). Rows with 0 uses are dropped. Keep the lexicon (strong, lemma, translit, gloss, plus folded keys)
in memory after the first search; it's small.

Row: `ἀγάπη` (in Gentium Plus / Ezra SIL, 20px-ish) · *agapē* (italic, translit dots removed) on the first line; second line:
gloss · `116 times` (for several senses, the first sense's gloss with any text after a colon dropped, e.g. `soul`). Tap → the original
sheet in **word mode** (below) for that row's Strong's numbers.

Word mode of the original sheet (no verse): opens straight onto the Every-use list (section 2) for the given Strong's numbers (all senses
merged: `strong IN (…)`), with, above the list, the lexicon entry: the definition of the first sense, clamped to 3 lines with
"Full entry"/"Shorter". Its back button closes the sheet (there are no words to go back to).

## 2. Every use: filter by book, and a way back after jumping to a verse

### Filters
Under the Every-use header, one row of up to two small filter chips/buttons, each opening a menu (Android: `FilterChip` +
`DropdownMenu`; PWA: capsule button + existing `Menu`). Only shown when they'd do something:
- **Book**: shown when the word is in 2+ books. Label `All books ▾` or the chosen book's name. Menu: "All books", then every book it's in,
  in Bible order, with its verse count (`Romans · 9`). The book the sheet was opened from (if any, and if the word is in it) is listed
  first under "All books" as "This book (Romans) · 9".
- **Translated** (section 3).
Choosing filters the list (book headers and counts follow it) and scrolls it to the top. Header subtitle: `gloss · 23 of 186 verses`
while filtered, else as now.

### Back after a jump
Tapping a verse in the list still jumps to it and closes the sheet, but now the list can be returned to, as it was (same word, filters
and scroll position):
- Android: a snackbar `Every use of ἀγάπη` with action **Back** (replacing the usual "From John 3 · Back", so pass `offerBack = false`);
  and the system Back gesture also returns while that trail entry exists (like `notesTrail`). Returning reopens the sheet on the list.
- PWA: push the original request (with its Every-use state) onto `nav.trail`, so the reader shows the breadcrumb `‹ ἀγάπη`, as it does
  for study notes; no "From …" toast for this jump. Tapping the breadcrumb reopens the sheet on the list at the same scroll position.
Opening the sheet in some other way, or a later jump elsewhere, works as for study notes' trail now.

## 3. Every use: filter by how it's translated

**Translated ▾** chip next to Book. Shown when the word has 2+ BSB renderings each ≥ 2% of its total and the list has ≤ 1500 verses (the
article and the like are skipped). Menu: "Any", then up to 8 of those renderings, most common first, with the BSB count (`wind · 92`).
Choosing one keeps the verses where the translation being read has that rendering:
- ESV: the words the ESV's tagging links to this Strong's number (the marked words) contain every content stem of the rendering
  (`stem()`, without `stopWords` and `markedNever`).
- Any other translation: the verse text contains every content stem of the rendering.
This needs every listed verse's text: load them all (in pages, as now) when the filter is first used, with the loading indicator in place of
the list until done. The menu says what it is: a small header line in the menu, `As the BSB translates it` (Android: a disabled first item
or `DropdownMenu` header text; PWA: a menu section label). When filtered, the list's empty state says
`No verses where the ESV has “wind”.` (translation abbreviation and rendering filled in).

## 4. PWA only: Hebrew & Greek in Settings

Settings, in the group with Bibles/data (pick the natural spot), one row **Hebrew & Greek** with subtitle and a trailing control:
- Not on this phone: subtitle `For original text and word study · 14 MB`; trailing **Download** button. While downloading, the subtitle
  is a progress bar/percentage (shared `download.value`), and the original sheet shows the same progress if opened.
- On this phone (OPFS): subtitle `On this phone`; trailing **Remove** (confirm with the app's existing confirm/alert pattern:
  "Remove the Hebrew and Greek? You can download them again.").
- Without OPFS (private tab): subtitle `Downloaded for this visit only`.
Worker: add `remove()` (close db, `pool.unlink(FILE)`, reset `indexed`), and make `status()` cheap. The original sheet's first-use download
stays as it is.

## 5. (Not chosen: other translations in the sheet; Psalm titles)

## 6. Word card: Copy and Add to note

In the word card (verse mode only, not word mode), below "Every use in the Bible", two quiet text buttons: **Copy** and **Add to note**.
Text for both: `ἠγάπησεν (ēgapēsen) — loved; from ἀγαπάω, to love` — the word as written, its translit, its in-verse gloss
(`plainGloss`); then `; from {lemma}, {lexicon gloss}` when the lemma differs from the word (or `; {lexicon gloss}` when it's the same word
and the gloss differs). Translits without dots.
- Copy: to the clipboard, then the app's usual "Copied" toast/snackbar.
- Add to note: closes the sheet and opens the in-place note editor on that word's verse (as the verse toolbar's Write a note does), with the
  text already in it followed by a space, cursor at the end. If a note already covers that verse (same rules as Write a note: exact passage,
  else the single passage containing it), its editor opens with the text appended on a new line.

## 8. Maps from topics, and places in the PWA's study notes

- Topic screen (both apps): a map button in the top bar (Android: `Icons.Outlined.Map` IconButton before the ⋮; PWA: the same Map icon in
  the bar), only when the topic's passages mention at least one located place (`placesIn(book, chapter, verseStart, verseEnd)` over its
  passages). Opens the atlas in **topic mode**: a chip with the topic's name and ✕ in place of the chapter chip, showing exactly those
  places (deduplicated, by rank), framed like chapter mode (with the same fallback rules). ✕ returns to the whole atlas.
  Android: `AtlasStart(places = List<String>, title = String)`. PWA: screen `{ kind: 'atlas', places?: string[], title?: string }`.
- PWA study notes sheet: port Android's **Places** section of the Notes tab (`StudyNotesSheet.kt`, `Places(places, onPlace)`, fed by
  `atlas.placesIn(book, chapter, start, end)`): the located places these verses mention, each tappable to open the atlas on it. Same
  position and look as Android, adapted to the PWA sheet's style.

---

Acceptance (both): `check`/build/tests pass; light and dark screenshots of: a search for `hesed`, `G26` and `λογος`; word mode; Every use with
Book and Translated filters applied (e.g. ruach → wind); back to the list after a jump; word card Copy/Add to note → editor with seeded text;
topic with a map button and the atlas in topic mode; (PWA) Settings row in each state; (PWA) study notes Places.
