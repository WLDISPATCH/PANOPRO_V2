# PROJECT_STATUS: pano-overlay

Last updated: 2026-12-06 by Claude Code (PM)

## Current phase
**Phase 2, terrain and interchange: code work done. Two browser checks and field validation remain.**
- **Phase 2 features (brief 002): 85% (11 of 13 criteria verified).** Still checked only by reading the code: the fallback count *showing* in the UI (criterion 5) and GPano heading being off by default (criterion 11). Both need a browser run.
- **Brief 003 (hardening): pass (100%).** All 14 items and 6 criteria are met. See `docs/reviews/003-phase-2-hardening.md`.

Phase 3 hasn't started, and its scope isn't agreed yet.

## Done (verified)
- Phase 1: geometry core, DJI metadata, GeoJSON/KML, 360 and flat views, heading calibration, sample project.
- Phase 2 features: GeoTIFF DEM sampling, flat/DEM agreement, pit correction, EPSG:3400 shapefile reprojection, KML Z handling, partial GPano placement, and the JPG export keeping EXIF GPS with GPano XMP.
- Brief 003, all items:
  - `cropClip` (partial-pano clipping) has 13 synthetic tests. Every exported function in `src/geo/` is now tested.
  - KMZ `doc.kml` choice; multi-layer, `.dbf`/`.cpg`, uppercase and missing-`.prj` shapefile cases.
  - Camera/takeoff elevation rules moved into `src/geo/ground.ts` and tested, plus the fallback count.
  - Export filename, size limits and JSON settings file moved into `src/exportSettings.ts` and tested. A missing relative altitude comes out as `null`.
- Brief 005 (pass): features beyond the window radius are hidden in DEM mode. 86/86 tests.
- Field issue 001 (non-RTK pano, Difference +14.4 m): a vertical offset of 14.4 aligns the near field. A small far-field drift that changes with direction is left (likely tilt). Accepted for now.
- Brief 004 (pass with notes): A − B = C. Aircraft ASL from DJI AbsoluteAltitude automatically, ground from the DEM, plus the LRF datum check, a vertical offset and a non-RTK warning. Codex's Edge run showed 440.08 m / 377.67 m for `261101_OPTA_002.jpg`.
- `npm test` **75/75** and `npm run build` pass (2026-12-06, 15:58).
- No network use at runtime and no unapproved dependencies. `package.json` hasn't changed.
- PM setup: AGENTS.md (approved), CLAUDE.md, `tools/snapshot.ps1`.

## In progress
- **Phase 3 started 2026-12-06.** Backup: `C:\Users\FH-UAV-II\Desktop\backups\pano-overlay-phase3.zip` (58 files, checked).
- Brief 008: laser offset button. With Codex.
- Brief 007: terrain occlusion (hide what berms and hills block). Approved; goes to Codex after 008 is reviewed.
- Brief 006: pitch/roll correction. **Parked by Will** ("good enough for now").
- Waiting on Will: the two browser checks, field validation and the Phase 3 scope.

## Blocked
- Field validation: needs Will's real Matrice 4 panoramas and a production DEM.
- GPano crop/pose feature decisions: the first M4E file has GPano projection and full-image crop tags, but **no pose heading**. More files are needed to confirm, but GPano pose work looks unnecessary.
- Phase 3 briefs: need Will to agree the scope.

## Open questions for Will
1. Phase 3 scope and order: the README lists terrain occlusion, distance labels and saved layer styles. Is that right, and which comes first?
2. Do you have the original Phase 2 prompt? Brief 002 was rebuilt from Codex's summary.
3. Which DEM and CRS will field tests use? If it's EPSG:3401, you'll need the Alberta datum grid file locally.
5. What height system is your site DEM in? Most Alberta LiDAR uses CGVD2013 heights above the geoid. If DJI's RTK altitude turns out to be ellipsoid height, the two will differ by about 18 m.
## Field validation log
| Date | Pano file | What was checked | Result |
|---|---|---|---|
| 2026-11-01 (inspected 2026-12-06) | `261101_OPTA_002.jpg` (Matrice 4E, 14400×7200) | Metadata only, read by script; not yet opened in the app | **Present:** GpsLatitude/Longitude, AbsoluteAltitude 440.079, RelativeAltitude 62.405, GpsStatus RTK, AltitudeType RtkAlt, gimbal and flight yaw/pitch/roll (FlightYaw 0.1°, GimbalYaw 0.00°), LRF target lat/lon/abs-alt (357.400, 277 m north). **GPano:** projection and full-image crop tags present (0,0 / 14400×7200). **No PoseHeadingDegrees.** EXIF GPS present (WGS-84, GPSAltitude 440.08). Heading residuals, flat fit, pit error: not tested yet. |

Record for each test: the metadata fields present, heading residuals, flat-ground fit, and pit/dump error (Flat vs DEM).

## Top 3 risks
1. **No real-world validation.** Alignment has been shown only on synthetic data. Real Matrice 4 stitching, compass error or DEM quality could reveal problems.
2. **Node.js isn't installed.** It only exists as a portable copy in a temp folder. If that's cleaned up, nobody can run tests, builds or the dev server.
3. **Vertical datum mismatch.** If the DEM and the DJI altitudes use different height references (likely about 18 m here), DEM mode will be wrong by a constant amount. Brief 004 adds a check using the DJI laser target, so the app can detect it.

## Next 3 briefs
1. **008: "Use laser check as offset" button + non-RTK warning fix** (written; ready for Codex now; run before 007 because both touch the same files).
2. **007: Terrain occlusion** (approved; send after 008 is reviewed).
3. **006: Pitch/roll correction** (written, parked).

## Snapshots
- `pm-start`: Phase 2 code plus AGENTS.md, CLAUDE.md, brief 002 and the snapshot tool.
- `before-003`: end of the setup session.
- `before-003-codex`: baseline before Codex ran brief 003.
- `after-003-run1`: Codex's first brief 003 delivery (without item 5).
- `after-003`: brief 003 complete and reviewed.
- `before-004` / `before-004-codex`: before brief 004.
- `after-004`: brief 004 complete and reviewed. **Current baseline.**
