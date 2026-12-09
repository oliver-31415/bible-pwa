# Bible

An iOS-style web app (installable PWA) for reading and studying Bibles you own: the iPhone companion to the Android
app in `../bible-app`. Import your own EPUB (an ESV, or the NIV Zondervan Study Bible with its notes, cross-references,
footnotes, introductions, maps, essays and topical index). Everything stays on your device; no scripture is included.

- Svelte 5 + Vite + TypeScript, SQLite (WebAssembly, FTS5) in a worker, stored in the browser's private file system.
- `src/lib/data/` ports the Android data layer: EPUB/Zefania parsing, references, fuzzy search, map stitching, backup.
- Backups use the Android app's JSON format, so study data moves between the two.

```
npm install
npm run dev      # http://127.0.0.1:5199
npx vitest run   # BIBLE_ESV=… BIBLE_NIV=… to run the tests against your own EPUBs
```

On iPhone: open the site in Safari, then Share › Add to Home Screen.
