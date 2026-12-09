# Brief: port the data layer (Gemini)

We're building an iOS PWA copy of the owner's Android Bible app. The Android app lives in
`/home/oliver/Projects/bible-app`, and its Kotlin data layer is in `app/src/main/java/com/oliver/bible/data/`. Your job:
port the pure logic, the parsing and the algorithms, to TypeScript in `/home/oliver/Projects/bible-pwa/src/lib/data/`.
Port it faithfully, then test it. Claude is building the database, the storage and the UI at the same time, so don't
touch anything outside `src/lib/data/`, plus `vitest.config.ts` if you need one.

The shared types are in `src/lib/types.ts`. Use them as they are. If one truly needs to change, say so in your final
reply instead of editing it.

## Rules
- **No scripture in the repo.** The owner's EPUBs are personal files, used only for tests:
  - ESV: `/home/oliver/.t3/userdata/attachments/e7e97605-164c-4037-9663-a9372ad4723f-c1a0aefc-*-epub.epub`
  - NIV: `/home/oliver/.t3/userdata/attachments/e7e97605-164c-4037-9663-a9372ad4723f-f00462b6-b3bf-4834-a62b-685cfa80f3a0-epub.epub`

  Read their paths from the environment variables `BIBLE_ESV` and `BIBLE_NIV`. Skip those tests when the variables are
  unset, as the Kotlin tests do with `assumeTrue`. Never copy text from them into code or fixtures.
- **Match the Kotlin behaviour exactly.** Every edge case in it came from a real bug: hidden repeated headings, NIV "S"
  and "ver" shorthand handled in the UI, footnote anchors, `<mark>` placeholders for offsets, the two heading levels in
  essays and introductions, `noteRange`, `titleCase`, and so on. Keep the explanatory comments, adapted.
- **Code style:**
  - TypeScript strict;
  - no classes where plain functions do;
  - small, readable modules;
  - the same comment density as the Kotlin.
- **Environment:**
  - The parser must run in the browser on an iPhone, so no Node-only APIs in `src/lib/data/`.
  - HTML parsing is injected as `parseHtml: (html: string) => Document`. The browser passes `DOMParser`; tests pass
    `linkedom`, which is already installed.
  - Unzipping uses `jszip`, also installed.
  - Image decoding is not your job: `mapStitcher` works on greyscale arrays.

## Modules to write (each with a `*.test.ts` beside it)
1. **`books.ts`:** from `Books.kt`. Names, short names, chapter counts and lookups.
2. **`reference.ts`:** from `ReferenceParser.kt`. Port `ReferenceParserTest.kt` too.
3. **`noteLinks.ts`:** from `NoteLinks.kt`. It returns `FoundReference[]`.
4. **`headings.ts`:** from `Headings.kt`.
5. **`vocabulary.ts`:** from `Vocabulary.kt`.
   - It covers fuzzy matching: Damerau/OSA distance, nearest tier only, and a two-edit guess keeps only its single best
     word.
   - Take the word list as input; Claude feeds it from the SQLite vocabulary.
   - Port `VocabularyTest.kt`, including the Headings and NoteLinks cases in it.
6. **`epub.ts`:** from `EpubParser.kt`.
   - Signature:
     `parseEpub(data: ArrayBuffer | Uint8Array, opts: { parseHtml, onProgress?: (fraction: number) => void }): Promise<ParsedBible>`
   - Also `epubTitle(data, opts): Promise<string | null>`, as in `peekTitle`.
   - It must stay responsive on a phone: process the zip entry by entry and `await` a yield (for example
     `await new Promise(r => setTimeout(r))`) between files. Never hold every file's DOM at once.
   - Maps keep `img:` plus their `|`-joined zip paths, as now.
   - Export `noteRange`, `titleCase` and `indexSubject` (from `Entities.kt`) for the tests.
   - Port `EpubParserTest.kt` and `StudyNotesTest.kt`. With the real EPUBs, assert the same counts the Kotlin tests
     print or assert:
     - 66 books;
     - notes, articles, marks and maps (14 maps, each with 5 image paths);
     - the Romans 1:2 cross-references and the Romans 8:10 footnote.
7. **`zefania.ts`:** from `ZefaniaParser.kt`, including the `.zip` holding an `.xml`.
8. **`mapStitcher.ts`:** from `MapStitcher.kt`.
   - Exports `place(overview: Gray, tile: Gray, corner: 0|1|2|3): Placement`, `MAX_ERROR`, `Gray`, `resize` and
     `blur`.
   - Use `Float32Array`.
   - Port `MapStitcherTest.kt`: decode the JPEGs with `jpeg-js` (installed) in the test only. All 14 NIV maps × 4
     quarters must place under `MAX_ERROR`, with values close to the Kotlin test's.
   - Report the timing.
9. **`backup.ts`:** from `Backup.kt`.
   - `exportBackup(data)` returns JSON text in exactly the Android format (`format: "bible-app-study"`, `version: 1`,
     the same field names).
   - `parseBackup(text)` validates it and returns `{ tags, passages (with tag ids), highlights }`.
   - Restoring into the database is Claude's job; just give the parsed shape.
   - Test a round trip.

## Done means
- `npx vitest run` passes with `BIBLE_ESV` and `BIBLE_NIV` set, and skips cleanly without them.
- `npx tsc --noEmit -p tsconfig.app.json` has no errors in `src/lib/data/`.
- Your final reply lists the modules and their exports, the test counts, and the parse time for each EPUB under Node.
  Flag anything you couldn't port exactly, and anything about the Kotlin that looked wrong to you.
