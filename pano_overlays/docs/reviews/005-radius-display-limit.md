# Review 005: Hide GIS features beyond the window radius

**Verdict: pass.** Brief: `docs/briefs/005-radius-display-limit.md`.

Baseline note: Codex started 005 while I was taking `after-004`, so `src/geo/radius.ts` already existed in that snapshot. Codex's 005 changes are therefore `before-004-codex` → now, minus the brief 004 files.

## What I ran (2026-12-06)
- `npm test`: **86/86 pass** (+11 in new `src/geo/radius.test.ts`). The build passed earlier the same session, and the tests compile under the same `tsc` config.
- Read `src/geo/radius.ts` and the wiring in `src/main.ts` (lines 179–220, 458).
- Field use: Will's issue-001 screenshot shows "Hidden beyond radius: 854 features (3 partly)" at a 0.75 km radius in DEM mode.

## Acceptance criteria
| # | Criterion | Result |
|---|---|---|
| 1 | Tests and build pass; changed tests listed | ✅ Locked JSON test updated for the new fields |
| 2 | Radius function: inside, outside, cut within 0.01 m, out-in-out, in-out-in, ring cut | ✅ Plus a test for a segment whose ends are both outside but whose middle passes inside |
| 3 | Fully beyond = no overlay; crossing polygon = outline only | ✅ |
| 4 | Vertices beyond the radius aren't looked up or counted as fallback | ✅ "looks up only retained vertices" |
| 5 | Flat mode unchanged | ✅ Pixel-identical test |
| 6 | Pure, tested, no new dependencies | ✅ Imports only from `./core` |

## Notes (non-blocking)
1. A ring cut by the radius is rejoined across its closing vertex, so outlines don't show a false break. Good.
2. The radius rule isn't in AGENTS.md yet. It's waiting for Will's explicit approval of the wording.
