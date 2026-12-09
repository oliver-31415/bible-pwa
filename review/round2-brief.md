# Round 2 brief: the iOS web app

Same app, same rules and output format as `round1-brief.md`; read that first.

## What changed since round 1
Both round-1 reviews have been applied. `claude-response-round1.md` lists what was done and what was declined; don't
re-raise declined items unless you have a new argument.

## Material
- **Screenshots:** `review/shots-2/`, same size and naming as round 1, all freshly taken.
  - `d-` is dark, `l-` is light; `l-07` to `l-09` are paper.
  - `d-20` to `d-34` cover search, the Study library, topics, settings and maps.
  - Test topics such as "Life in the Spirit 426" are left over from repeated test runs. They are not a bug.
- **Source:** `src/`, at commit `3866166`.

## Focus this round
1. **Do round 1's fixes hold together?** Look for regressions and inconsistencies they introduced, especially in:
   - the menu portal;
   - Back labels;
   - sheet drags;
   - the keyboard;
   - the undimmed study sheet.
2. **Feature parity with the Android app:** what does the Android app do (see `bible-app/review/` and its source) that
   this one is missing, or does worse? Only count what matters to someone reading and studying daily.
3. **Polish a demanding iPhone user would notice:**
   - spacing and alignment against UIKit metrics;
   - type weights;
   - animation curves and durations;
   - press states;
   - empty states;
   - VoiceOver labels.

Review only. Write your findings to the output file named in your task, at most 15 items, best first.
