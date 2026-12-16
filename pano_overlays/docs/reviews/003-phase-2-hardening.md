# Review 003: Phase 2 hardening

**Final verdict (re-review, 2026-12-06): pass.** Item 5 arrived in a follow-up run, and all six acceptance criteria are now met. The first-run review below is kept as the record.

## Re-review: item 5
- Snapshot compare against `after-003-run1`: only `src/geo/clip.test.ts` was added. Nothing else changed, including `src/geo/clip.ts`.
- `npm test`: **63/63 pass** (+13 in `src/geo/clip.test.ts`). `npm run build` passes, with the same bundle-size warning as before.
- Every case listed in the brief is tested with exact expected values:
  - `contains`: a point inside, a point outside, and all four edges (inclusive).
  - `line`: inside path unchanged; outside path gives `[]`; one-edge cut lands exactly on x=300; entering and leaving gives one piece ending on both borders; in → out → in gives two pieces; consecutive inside segments merge into one piece.
  - `ring`: inside polygon unchanged; a covering polygon comes back as the 4 crop corners; partial overlap gives exact intersections, all inside the crop; outside polygon gives `[]`.
- No bug found in `cropClip`.
- Criteria 1 and 3 are now ✅. Every exported function in `src/geo/` has a test.

---

## First-run review

**Verdict at the time: fail, because one item was missing.** Item 5 (the synthetic-input `cropClip` test in `src/geo/clip.test.ts`) wasn't delivered. Everything else in the brief passed.

Brief: `docs/briefs/003-phase-2-test-gaps.md`. Baseline snapshot: `before-003-codex`.

## What I ran (2026-12-06)
- Snapshot compare against `before-003-codex`. Codex's code changes:
  - Added: `src/geo/ground.ts`, `src/geo/ground.test.ts`, `src/exportSettings.ts`, `src/exportSettings.test.ts`
  - Changed: `src/ground.ts`, `src/main.ts`, `src/phase2.test.ts`
  - The other changed files are PM docs.
  - `src/geo/clip.ts`, `package.json` and `package-lock.json` are unchanged.
- `npm test`: **50/50 pass** (18 → 50, +32). That's 11 in core, 15 in phase2, 9 in geo/ground and 15 in exportSettings.
- `npm run build`: **passes**. Same bundle-size warning as before (923 kB).
- Not re-run: Codex's before/after Edge comparison. Nothing in the project repeats it.

## Acceptance criteria
| # | Criterion | Result | Notes |
|---|---|---|---|
| 1 | +15 tests; every non-refactor item tested; item 5 has ≥3 | ❌ | +32 tests, and items 1–4, 6–8, 10, 11, 13 and 14 are all covered. **Item 5 has 0 tests.** |
| 2 | Build passes | ✅ | |
| 3 | `src/geo/ground.ts` is pure; every export from clip.ts and ground.ts is tested | ⚠️ partial | `ground.ts` imports only a type from `./core` and `resolveGround` has 9 tests. **`cropClip` is untested.** |
| 4 | KMZ test catches the "always first `.kml`" regression | ✅ | Codex reports checking it. Confirmed by reading: the archive puts `nested/doc.kml` and `first.kml` before root `doc.kml`, so a first-entry importer would fail the test. |
| 5 | No behaviour change; clip.ts not modified | ✅ | clip.ts is unchanged. I compared `resolveGround` with the old `state()` logic line by line: same precedence, warnings, camera/ready rules, AGL and settings order. The export settings keep the same key order, and a test locks the JSON text exactly. |
| 6 | No new dependencies; only the listed files changed | ✅ | |

## Item-by-item
- **A. Import (1–4, 6–8):** ✅ All seven tested. The `.cpg` test also proves the name decodes *wrongly* without the `.cpg`, which is a good negative check.
- **Item 5 (clip.ts):** ❌ Missing.
- **B. DEM ground mode (9–11):** ✅ The refactor is equivalent. All seven precedence rules are tested, including that a missing relative altitude gives no camera elevation (never 0). The fallback count test expects 3 of 6 vertices off the DEM.
- **C. Export (12–14):** ✅ The stem cases include `.JPG`/`.JPEG` and no file. The size limits are tested at exactly 32,767 px and exactly 160,000,000 px (accepted), and at 32,768 px and 160,000,001 px (rejected). The full JSON text is locked, and a missing RelativeAltitude comes out as `null`.

## Blocking issues
1. Item 5 not done: there's no `src/geo/clip.test.ts`. Either the follow-up prompt wasn't sent, or Codex didn't act on it.

## Non-blocking notes
1. `src/exportSettings.ts` gets its settings type from `src/ground.ts` (a type-only import). That's fine. If it ever causes a circular import, move the type into `src/geo/ground.ts`.
2. Phase 2 review criteria now confirmed by tests: 7 (KMZ `doc.kml`) and 10 (JSON settings file). The fallback count calculation is now tested too, but showing it in the UI is still checked only by reading the code.

## Follow-up for Codex
See the prompt at the end of the PM reply: item 5 only.
