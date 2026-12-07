# 004: Camera elevation from DJI metadata, with a datum check

## Goal
When comparing a DJI panorama against a DEM, the app works out height above ground with Will's formula:

> **A − B = C**
> **A** = Aircraft ASL: DJI `AbsoluteAltitude`, read automatically from the file
> **B** = Ground ASL: DEM height directly under the aircraft
> **C** = Height above ground = A − B

Today the app already computes C as camera elevation minus DEM under camera, but A has to be typed by hand. This brief fills A from the file and labels A, B and C clearly. That way Will doesn't type a takeoff elevation or takeoff coordinates. It also adds a vertical-datum check using the laser rangefinder (LRF) point DJI writes. A and B are only comparable if both really are heights above sea level, and that check catches the case where they aren't.

## Background (from field file `261101_OPTA_002.jpg`, DJI Matrice 4E, 2026-11-01)
These are the actual XMP values. Use them as the test fixture:
```
drone-dji:GpsStatus="RTK"            drone-dji:AltitudeType="RtkAlt"
drone-dji:GpsLatitude="+57.382188120" drone-dji:GpsLongitude="-111.519412007"
drone-dji:AbsoluteAltitude="+440.079" drone-dji:RelativeAltitude="+62.405"
drone-dji:LRFStatus="Normal"         drone-dji:LRFTargetDistance="277.388"
drone-dji:LRFTargetLat="57.3845667"  drone-dji:LRFTargetLon="-111.5194127"
drone-dji:LRFTargetAbsAlt="357.400"  drone-dji:LRFTargetAlt="-20.275"
```
- Camera X/Y (lat/lon) are already read automatically. No change is needed there.
- Implied takeoff elevation = 440.079 − 62.405 = 377.674. This matches the LRF values: 357.400 − (−20.275) = 377.675.
- **Which height system DJI uses for AbsoluteAltitude isn't confirmed yet.** Will treats it as ASL. If it's actually ellipsoid height, A would be about 18 m too high near Fort McMurray, and so would C. Label A as "Aircraft ASL (DJI AbsoluteAltitude)" so the source is always visible. The datum check below confirms it.

## In scope
1. **Read more DJI fields** in `src/metadata.ts`: `GpsStatus`, `AltitudeType`, `LRFStatus`, `LRFTargetDistance`, `LRFTargetLat`, `LRFTargetLon`, `LRFTargetAbsAlt`, `LRFTargetAlt`. Show them in the metadata panel like the existing fields. Read only what's in the file; missing fields show as missing.
2. **New camera elevation rules** in `resolveGround` (`src/geo/ground.ts`). Highest priority first:
   1. Camera override (typed). Unchanged.
   2. Typed takeoff elevation + RelativeAltitude. Unchanged.
   3. **New:** DJI AbsoluteAltitude + vertical offset (see 3). Takeoff = AbsoluteAltitude + offset − RelativeAltitude, and takeoff source = `'DJI AbsoluteAltitude'`. RelativeAltitude isn't needed for the camera elevation here. If it's missing, takeoff is unavailable, and in flat mode the flat reference becomes undefined with a warning. Never assume 0.
   4. DEM sample at the typed takeoff coordinates + RelativeAltitude. Unchanged, but now below DJI.
   5. Flat mode: local zero. Unchanged.
3. **Vertical offset (m)** input in the ground panel, default 0. It's added to every DJI absolute height (AbsoluteAltitude and LRFTargetAbsAlt) before use. It's there so Will can correct a known datum difference. Record it in the export JSON.
4. **A − B = C diagnostics.** In the ground diagnostics, rename and reorder the existing rows. The values are the existing `elevation`, `under` and `agl`; no new maths.
   - `A · Aircraft ASL` and the source in brackets, for example `(DJI AbsoluteAltitude)`, `(camera override)`, `(takeoff + relative altitude)`
   - `B · Ground ASL (DEM under aircraft)`. In flat mode: `B · Ground (flat reference)`.
   - `C · Height above ground (A − B)`
   - Then the existing `Flat fallback points` row.
   - Show "Unavailable" for any value that can't be calculated. Never 0.
5. **Datum check** (DEM mode, DEM loaded, `LRFStatus` = `Normal`, LRF lat/lon/abs-alt all present):
   - Show `DEM at LRF target`, `DJI LRF target elevation` (LRFTargetAbsAlt + offset) and `Difference` (DEM − DJI) in the ground diagnostics.
   - If |Difference| > 2 m, add a warning along the lines of "DEM and DJI heights differ by X m at the laser target. Check the vertical datum or set a vertical offset." Don't apply any correction automatically.
   - If the LRF target is outside the DEM window or on nodata, show "Unavailable".
   - Put this calculation in a pure function in `src/geo/ground.ts`.
6. **Status text.** When `GpsStatus` exists and isn't `RTK`, show a warning that the DJI absolute altitude is not RTK-corrected and may be off by metres. Use the actual GpsStatus value in the message.
7. **Export JSON:** add `aircraftAsl` (A), `groundAsl` (B), `heightAboveGround` (C), `cameraElevationSource`, `verticalOffset`, `gpsStatus`, `altitudeType` and the datum-check values (`demAtLrfTarget`, `djiLrfTargetElevation`, `datumDifference`, using `null` when unavailable). Update the locked JSON test to match.
8. **README:** update the DEM workflow. Explain A − B = C, that A comes from DJI AbsoluteAltitude automatically, the vertical offset, the datum check, and what to do about a difference.

## Out of scope
Using the LRF point for heading calibration (a possible later brief). Automatic datum conversion or geoid models. GPano changes. New dependencies.

## Files likely touched
`src/metadata.ts`, `src/geo/ground.ts`, `src/geo/ground.test.ts`, `src/ground.ts`, `src/main.ts`, `index.html`, `src/exportSettings.ts`, `src/exportSettings.test.ts`, `README.md`.

## Acceptance criteria
1. `npm test` and `npm run build` pass. All 63 existing tests still pass, except where a test checks one of the precedence rules or the JSON layout that this brief changes on purpose. List each such test in your summary.
2. Using the fixture values above with offset 0, no typed values and flat mode: camera elevation = 440.079, takeoff = 377.674, source = `DJI AbsoluteAltitude`. No takeoff coordinates or typed elevations needed.
3. Typed camera override and typed takeoff elevation still beat DJI AbsoluteAltitude. Tested.
4. A file without AbsoluteAltitude behaves exactly as before (DEM at takeoff, then local zero). Tested.
5. Vertical offset +18 gives camera elevation 458.079 and LRF target elevation 375.400. Tested.
6. Datum check, tested with a stub DEM sampler: DEM = 357.9 at the LRF target gives difference +0.5 and no warning; DEM = 375.4 gives +18.0 and a warning; outside the window gives "Unavailable"; `LRFStatus` other than `Normal` means no check.
7. With RelativeAltitude missing and no override, the camera elevation still comes from AbsoluteAltitude, takeoff is unavailable, and nothing is set to 0. Tested.
8. A non-RTK `GpsStatus` shows the warning. Tested.
9. `src/geo/ground.ts` stays pure, and its new functions are tested.
10. No new dependencies.
11. A − B = C with the fixture: A = 440.079 and a stub DEM of 372.0 under the aircraft gives B = 372.0 and C = 68.079. Without a DEM sample under the aircraft in DEM mode, B and C are unavailable, not 0. Tested. The diagnostics labels match In-scope item 4.

## Tests to add
Precedence and datum-check tests in `src/geo/ground.test.ts`, using the fixture values above. Export JSON test updated. If it's feasible without new dependencies, add a metadata test that runs `readMetadata` on an in-memory JPEG with the fixture XMP. Otherwise, say in your summary that metadata parsing is covered only by the browser run.

## How Will verifies it
1. Run `npm run dev` and open `261101_OPTA_002.jpg` (in the project folder). Leave takeoff fields empty. **A · Aircraft ASL** should show **440.08 m**, and the overlays should draw without typing anything.
2. Switch to DEM and load the site's DEM. **B** shows the DEM ground under the aircraft, and **C** = A − B. Then read **Difference** in the datum check:
   - **about 0 m:** the DEM and DJI use the same height system. Done.
   - **about ±18 m:** different height systems (ellipsoid vs geoid). Tell Claude the number. Set the vertical offset to it for now, and a default will be decided.
   - **anything else:** tell Claude the number. It may be the DEM, the LRF hitting something above the ground, or a different datum.
