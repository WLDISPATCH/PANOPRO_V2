# Review 004: Camera elevation from DJI metadata (A − B = C) and datum check

**Verdict: pass with notes.** All acceptance criteria are met, with nothing blocking. The vertical datum still has to be confirmed against the site DEM; that's Will's field step, not a code issue.

Brief: `docs/briefs/004-auto-camera-elevation.md`. Baseline snapshot: `before-004-codex`.

## What I ran (2026-12-06)
- Snapshot compare. Codex's code changes:
  - Changed: `index.html`, `README.md`, `src/metadata.ts`, `src/geo/ground.ts`, `src/geo/ground.test.ts`, `src/ground.ts`, `src/main.ts`, `src/exportSettings.test.ts`
  - The other changes are PM docs.
  - No new files, and no `package.json` change.
- `npm test`: **75/75 pass** (+12; `src/geo/ground.test.ts` grew from 9 to 21 tests).
- `npm run build`: passes.
- Read the new code in `src/geo/ground.ts`, `src/ground.ts` and `src/metadata.ts`, and the updated tests.
- Not re-run: Codex's Edge check with `261101_OPTA_002.jpg`, which reported 440.08 m aircraft and 377.67 m takeoff. Those numbers match my own metadata read of the file.

## Acceptance criteria
| # | Criterion | Result | Notes |
|---|---|---|---|
| 1 | Tests and build pass; changed tests listed | ✅ | The original 9 ground tests are unchanged. Only the locked JSON test was updated, as the brief allowed. |
| 2 | Fixture in flat mode: A = 440.079, takeoff = 377.674, source DJI | ✅ | Test "uses DJI heights in flat mode without a takeoff input" |
| 3 | Override and typed takeoff beat DJI | ✅ | Two tests |
| 4 | Files without AbsoluteAltitude behave as before | ✅ | The original 9 precedence tests pass unchanged |
| 5 | Offset +18 → 458.079 / 375.400 | ✅ | |
| 6 | Datum check: +0.5 no warning, +18 warns, unavailable outside, needs LRFStatus Normal | ✅ | Four tests. Nothing is corrected automatically. |
| 7 | Missing RelativeAltitude: A from DJI, takeoff unavailable, never 0 | ✅ | Specific warning text. The flat fallback plane is now NaN instead of 0. |
| 8 | Non-RTK warning | ✅ | Shows the actual GpsStatus |
| 9 | `src/geo/ground.ts` pure, exports tested | ✅ | `resolveGround` and `checkLrfDatum` are both tested and only import a type |
| 10 | No new dependencies | ✅ | |
| 11 | A − B = C fixture (372.0 → 68.079); B and C unavailable without a sample | ✅ | Diagnostics labels match the brief exactly |

## Blocking issues
None.

## Non-blocking notes
1. **DEM mode with RelativeAltitude missing draws nothing.** The camera still needs a takeoff elevation, even though A (DJI) and B (DEM) are both available. It's an edge case, since every M4E file seen so far has RelativeAltitude. Fix only if it shows up in the field.
2. **The non-RTK warning appears even when DJI altitude isn't being used** (for example, when a camera override is typed). It's minor and could confuse. Candidate for a later small fix.
3. **No in-memory metadata parsing test.** The brief allowed this. Codex reports checking the parsing in Edge; I confirmed separately, with a script, that the file contains every field the app reads.
4. The fallback height for an unavailable takeoff changed from 0 to NaN. That's correct under the "never 0" rule. In that case no camera exists, so nothing draws anyway.

## Follow-up for Codex
None needed. Brief 005 (radius display limit) is next, once Will approves its AGENTS.md line.
