# Review 002: Phase 2, terrain and interchange

**Verdict: pass with notes.** All automated checks pass, and nothing breaks the rules in AGENTS.md. Four criteria are checked only by reading the code and still need a browser run. Real-world (field) validation hasn't started yet.

Checked against the reconstructed brief `docs/briefs/002-phase-2.md`, because the original Phase 2 prompt wasn't available.

## What I ran (2026-12-06)
- `npm test` (Node v22.16.0, portable copy): **18/18 pass**, 11 in `src/geo/core.test.ts` and 7 in `src/phase2.test.ts`.
- `npm run build`: **passes**. The only message is a large-file warning (main bundle 922 kB). Not blocking.
- Searched the code for network use: the only `fetch` is the sample loader reading `public/sample/` on localhost (`src/main.ts:394`). No other network calls, no CDN scripts, no telemetry.
- Dependencies: package.json matches the approved list.
- Geometry purity: `src/geo/` imports only `proj4`, `geotiff`, other geo modules, and one type from `../metadata`. No DOM or UI code.
- Not re-run: the headless Edge test Codex reported. Nothing in the project repeats it.

## Acceptance criteria
| # | Criterion | Result | How checked |
|---|---|---|---|
| 1 | Tests and build pass | ✅ | Ran both |
| 2 | GeoTIFF read, bilinear sampling, nodata | ✅ | Unit test |
| 3 | Constant DEM = flat mode | ✅ | Unit test |
| 4 | Pit 20 m below takeoff corrected | ✅ | Unit test |
| 5 | Fallback to takeoff plane, count shown | ⚠️ code only | `src/geo/dem.ts:51`, `src/ground.ts:146`; not run in the browser |
| 6 | EPSG:3400 shapefile within 0.1 m | ✅ | Unit test |
| 7 | KMZ uses the root `doc.kml` | ⚠️ code only | `src/archive.ts:20`; no unit test |
| 8 | KML Z only when enabled, interpolated | ✅ | Unit test |
| 9 | Partial GPano placement | ✅ | Unit test |
| 10 | JPG keeps EXIF GPS and has GPano XMP; JSON file | ⚠️ partial | JPG part has a unit test. JSON contents read in `src/main.ts:441-470`, not tested |
| 11 | GPano heading off by default | ⚠️ code only | `src/main.ts:232` resets it on each open |
| 12 | No new dependencies, no network use | ✅ | Inspection |
| 13 | README covers DEM workflow and limits | ✅ | Read |

**9 of 13 verified, 4 checked only by reading the code.**

## Blocking issues
None.

## Non-blocking notes
1. `src/geo/clip.ts` (`cropClip`) has no direct unit test. AGENTS.md requires one for every exported function in `src/geo/`.
2. No unit test for KMZ import or for the JSON file's contents.
3. Node.js isn't installed on the machine. Tests run from a portable copy at `%LOCALAPPDATA%\Temp\pano-node`, which a temp cleanup could delete.
4. The main bundle is 922 kB. Fine for a local tool. Revisit only if load time becomes a problem.

## Follow-up for Codex
Brief `docs/briefs/003-phase-2-test-gaps.md` covers notes 1 (clip.ts, item 5) and 2, plus wider import, DEM and export gaps.
