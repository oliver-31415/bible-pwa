# Round 5: search filters (both apps)

The owner asked: "add more search filters in a clean looking way just so you can do exact search, or just in one
book or a range of books or only one translation, or order by. Try make this clean and not overwhelming."

Both apps get the same design. Android: Kotlin/Compose (`/home/oliver/Projects/bible-app`). PWA: Svelte 5
(`/home/oliver/Projects/bible-pwa`). Claude builds Android; Gemini (Neon) builds the PWA; each reviews the other.

## Hard rules

- No scripture text in the repo, in tests either: tests use made-up sentences. References, book names are fine.
- Don't commit or push; the lead does after review.
- No UI testing on the owner's desktop. PWA: Playwright WebKit in Docker (see "Testing"). Light and dark mode both.

## The filter row

Under the Bible / Mine / Study tabs, **only on the Bible tab**, the current All / OT / NT / <book> segmented
control is replaced by one row of compact chips, scrolling sideways if it doesn't fit (no wrapping, no second row):

`[Books ▾] [Translation ▾] [Sort ▾] [Exact]`

- A chip at its default shows its category name, untinted. Once set, it shows the value and is tinted (the same
  look as the `Translated` / book chips in a word's every-use list, which already exist in each app; reuse them).
- Mine and Study tabs show no chips (as today they show no scope bar).
- Filters last for the app session: leaving Search and opening it again keeps them (Android: hold them in the
  `ReaderViewModel`; PWA: module-level `$state`). They don't persist across restarts.

### Books

Menu (header "Search in"): `All books` ✓, `Old Testament`, `New Testament`, `<the book being read>` (e.g. "John"),
`Apocrypha` (Android only, only when the Apocrypha setting is on), then `Choose books…`.

`Choose books…` opens a sheet titled **Books to search**:

- The books as a grid of short names (like the navigator's book grid), in sections with a header each:
  Law 1–5, History 6–17, Wisdom 18–22, Prophets 23–39, [Apocrypha 67–84, Android, setting on], Gospels & Acts 40–44,
  Letters & Revelation 45–66.
- Tapping a section header selects exactly that section.
- Tapping a book selects just that book. Tapping a second book then selects every book from the first to the second
  (in either order). A third tap starts again with just that book. If the two taps fall on different sides of the
  Apocrypha boundary (one in 67–84, one not), the second tap just starts again.
- Selected books are tinted; a line under the title says what's chosen ("Genesis – Deuteronomy", "Romans") or,
  with nothing yet chosen, "Tap a book, or two to search the books between".
- A `Done` button applies (disabled until something's chosen); dismissing discards.
- Opening it shows the current selection.

Chip label: `Books` (all), `Old Testament`, `New Testament`, `Apocrypha`, a section's name when it is exactly a
section, a single book's name (short form if longer than 12 characters), or a range as `Gen–Deut` (short names,
en dash).

The search itself is still one `book BETWEEN from AND to` range. Android's Apocrypha setting still clamps "All books"
as it does today.

### Translation (only with two or more translations)

Menu (header "Search in"): `All translations` ✓, then each translation by abbreviation (with its name if the
data has one). Chip label: `Translation`, or the abbreviation (`ESV`).

With a translation chosen, only verses that match **in that translation** are found, and they're shown **in that
translation's** wording (so the bold words line up). The search field's placeholder becomes "Search ESV".
Implementation: the search query gains an "only" translation (0/null = all): the inner `WHERE` adds
`AND translationId = :only` and the outer join shows the verse in `:only` instead of the reader's translation.

### Sort

Menu (header "Sort by"): `Bible order` ✓, `Best match`. Chip label: `Sort`, or `Best match`.

Best match reorders the hits (the same up-to-1000 the query already returns) with a pure, tested function, the same
in both apps (`SearchRank.kt` / `src/lib/data/searchRank.ts`):

- Fold the verse into words the way the search does (lowercase, accents off, letters and digits).
- The query words are the words typed (from quoted phrases and loose words, after the possessive / hyphen clean-up
  `buildQuery` already does), not the spelling alternatives.
- Score: for each query word, +3 if the verse has it as a whole word, else +1 if a verse word starts with it or
  equals one of the spelling alternatives. +1 for each further whole-word occurrence of any query word, at most +3
  in all. With two or more query words: +6 if they appear together in order (a phrase), else +2 if all of them
  appear within a window of (number of query words + 3) words.
- Higher score first; then fewer words in the verse; then Bible order.
- In Best match, results are one flat list (no per-book grouping if a view groups them).

### Exact

A toggle chip, `Exact`, tinted when on. When on, the whole query is one exact phrase of whole words:

- No spelling alternatives, no prefix match on the last word, quotes ignored. "love" finds "love" but not
  "loved"; "love one another" finds only that phrase.
- `buildQuery(input, alternatives, exact = true)`: match is `"w1 w2 …"` (one quoted phrase, no `*`), highlight is the
  words, shown (the "also searched" list) is empty.
- Bold in the results matches whole words only (not prefixes) when Exact is on.

## Not changing

- The Hebrew & Greek section above verse results ignores the filters.
- Mine and Study searches are untouched.
- Results still open as they do now (the reader lands on the verse and lights it).

## Testing

- Unit tests: `buildQuery` exact mode; the ranking function (made-up sentences); the books label function; the
  range-picking rule (tap one, tap two either order, third tap restarts, Apocrypha boundary).
- PWA in WebKit (Docker `mcr.microsoft.com/playwright:v1.65.2-noble`, `--network host`), light and dark,
  screenshots into `review/round5-pwa/` (git-ignored PNGs): the chip row at default; each menu open; the Books sheet
  with a range chosen; results with a range, a translation, Best match and Exact on ("love" exact vs not); the row
  scrolled when all chips are set.

## Revision after the owner's first look

- **Exact is gone**, the pill and the feature.
- **The pills fill the row**, each as wide as its label needs plus an even share of what's left.
- **Nicer dropdowns** (the owner wanted dropdowns, just better looking; an inline option row was tried and rejected):
  a solid rounded panel just under the pill, at least as wide as it, no header, compact rows, the current choice
  tinted with a tick on the right, and "Choose books…" set apart below a line with a chevron.
- **Books sheet:** tapping the one chosen book again unselects it. Done with nothing chosen means all books, so Done
  is always enabled.

## Second revision: order by date written, a Verses filter, and more settings

- **Date written** is a third order (Sort pill: Bible order · Best match · Date written; the pill reads "By date").
  It sorts by an approximate year per book, then Bible order. **Classical** dating is the traditional one: Job, then
  Moses' Law, through to John's writings. **Critical** dating follows modern scholarship: Amos and Hosea first, the
  Pentateuch's final form after the exile, Daniel in 165 BC, then 2 Peter last. The Apocrypha (Android) use their
  usual scholarly dates under either.
- **Default order in Settings** (Results Order): the Sort pill starts from it. Picking another order lasts until the
  app closes; picking the Settings order goes back to following Settings.
- **Verses pill**: All verses · Highlighted · In my notes & topics. It is applied after the text search, against
  the highlights and the note/topic passages.
- **The pills never truncate**: each pill is its label's width plus an even share of what's left. When four long
  labels don't fit, the row scrolls sideways. The Translation pill now reads "Version" so four fit at 390pt.
- **More settings**:
  - Search: Correct misspellings, and Hebrew & Greek words.
  - Date written: Classical or Critical.
  - Reader: Ask for a verse (the navigator's switch, also here), and Keep screen on. Keep screen on uses a wake lock
    on the web and keepScreenOn on Android.

## Third revision

- **No default order setting.** The owner didn't want it, so Sort always starts at Bible order.
- **Four datings** under Settings › Chronological Order. Sort's option is now "Chronological"; its pill still reads
  "By date".
  - Classical: when each book was written, by traditional dates.
  - Rabbinic: the Talmud's authors (Bava Batra 14b–15a), with Job beside the Law. The New Testament uses the
    classical dates.
  - Critical: when each book was written, by modern scholarship.
  - Events: when each book's story begins. Genesis starts at Creation, Luke and Matthew at the births, and the
    letters come when they were sent.

## Round 6: journeys, Back, and one dropdown style

- **Journeys list**:
  - Search across titles, people, stop names and summaries.
  - Pills: Era (starts at the map's era), Who (Individuals, Groups, Armies), and Sort (By era in groups, A–Z ignoring
    "The", Most stops).
  - When not sorted by era, each row names its era. "No journeys match." covers an empty result.
- **Stop verse** shows three lines, then "Show all" to unfold it in place, or tap the verse itself.
- **Back from a verse read in the atlas**:
  - PWA: the reader's breadcrumb ("‹ Paul's first journey" or "‹ Jerusalem") reopens the atlas at that journey and
    stop, or that place, in the same era.
  - Android: opening a verse from Search, Library, a topic, the atlas or Every use puts the reader over that screen,
    so Back returns to it as it was. Opening a screen already further down the stack trims it, so the stack stays
    short. The reader also remembers jumps made in it (the navigator, cross-references, links), and Back retraces
    them before leaving. Selections and sheets still take Back first.
- **One dropdown style everywhere**:
  - PWA: Menu.svelte now draws like FilterDropdown. It has a solid 16px panel, rounded 44px rows, the choice tinted
    with a tick on the right, icons on the right, and red for destructive items. An optional `detail` line holds a
    Bible's full name.
  - Android: a shared AppMenu and AppMenuItem replace every DropdownMenu.

## Storage safety (iOS)
- Note drafts are kept in localStorage while typing (400ms after a pause, immediately when the app is hidden), so iOS killing the app no longer loses them. On next start a toast offers to reopen the draft.
- The database worker retries the OPFS lock (another tab, or a reload after an update) before falling back, and tells the user instead of silently running in memory.
- Writes use synchronous=FULL; schema changes go through MIGRATIONS keyed by user_version.
- A weekly quick_check warns if the database is damaged and points to Back Up.
- Settings › Backup says how much is stored and whether the system may clear it.
- Fixed: every toast action button threw (it read nav.toast after clearing it).

## Multi-Bible import
- The Bible picker (Welcome, Settings › Add Bible) takes several files at once. The sheet names each one (suggested from its file), flags short names already taken or repeated within the batch, and lets a wrong pick be removed.
- They import one after another; one that can't be read is marked "Not added" with the reason and the rest carry on. Closing the sheet doesn't stop the batch.
- Fixed: the storage check called any OPFS failure "open somewhere else"; only a held lock does now (other failures say storage isn't available, after a brief retry instead of seconds).

## iPhone Simulator round (iOS 27, Savannah's MacBook)
- Start-up is timed step by step (launch.ts) and shown in Settings ("Last start", tap for the last six); a start over 0.8 s shows "Opening…" instead of an empty page.
- The unsaved-note offer waits until the chapter is on screen and the app is in front.
- A verse opened with a "‹ back" crumb lands below the crumb, not under it.
- Settings asks for storage protection again before saying whether the data is protected.
- The chapter pill steps aside while typing; scrolling pill rows fade at an edge with more; map names flip left near the right edge.
- theme-color tags are replaced rather than edited when the status-bar colour changes (iOS kept the launch colour).
- Status bar: switched to black-translucent after a lab test on iOS 27 showed it see-through with the clock's colour following the page beneath, live; "default" kept the launch colour (theme-color is read only on coming to the front).
- iOS saves a web app's status-bar style when it's added to the Home Screen, so the switch needs the app re-added. In that mode iOS 27 moves the web view up under the status bar without growing it: the bottom 62 pt shows the page's own background, which now continues an open sheet, or the dimmed page under an alert.

## Atlas: regions have borders (both apps)
- A chosen land, island, sea, lake or river shows its shape (tint and outline; a thickened line for rivers) with its name in italics in the middle, instead of a dot. Data: atlas/areas.json, from bible-app/tools/atlas/areas.py; keep the two copies identical.
- The map frames the whole shape in the space the sheet leaves. One that can't clear the sheet (the map ends to the south) is framed down from its northern border.
- Lands say "Approximate borders". A shape under 18 px on screen goes back to the dot; towns always have dots.
- Android: the place sheet no longer dims the map, and takes at most half the screen.

## Family trees (both apps)
- Menu › Family Trees: search, the people of the chapter being read, 15 ready-made lines, and 42 questions where the lines can be read more than one way. Study notes also offer the people a verse names.
- The plain tree holds what the passages say. Choosing an answer redraws every tree (setting `readings`); tapping it again goes back. Dashed lines are links that aren't plainly by birth; dotted ones join two people who may be the same.
- Data: people/people.json, from bible-app/tools/people; keep the two copies identical. The layout is written twice (lib/people/layout.ts and Android's ui/people/FamilyLayout.kt); change both together.

## Lands, distances, relations and names (both apps)
- Atlas › layers button: the twelve tribes, Israel and Judah, and five empires, each a map with one or more stages. Tapping a land chooses it. A chapter's maps and a chosen era's maps are offered among the chips, and lands come up in search. Data: atlas/lands.json, from bible-app/tools/atlas/lands.py; keep the two copies identical. Greece's map belongs to the era between the Testaments, which Android shows only with the Apocrypha.
- Distances: "Measure from here" on a place, the length of a journey and of each leg, and a scale bar. Miles where the device's region uses them. lib/atlas/distance.ts and Android's data/Distance.kt say the same.
- How two people are related: from Family Trees or anyone's sheet. lib/people/relate.ts and Android's data/Relate.kt, tested on the same pairs (relate.fixture.json).
- People's names in the text are underlined like places and open their family tree. Setting: "People's names linked to their family", on by default. A name two people in the verse share isn't linked, nor a tribe or nation called by its founder's name.
