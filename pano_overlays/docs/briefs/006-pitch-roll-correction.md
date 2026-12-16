# 006: Pitch and roll (tilt) correction, solved from heading-check points

## Goal
Field issue 001: after the vertical offset fixed the height, overlays still drift, and a heading change aligns one side of the panorama but not the other. That's the sign of a stitched panorama that isn't perfectly level: an error that changes with direction. Add a pitch and roll correction to the projection. Let Will set it by hand, against a drawn horizon line, or solve it from picked points.

## Conventions (state them in code comments and README)
All angles are in degrees and default to 0. They're corrections applied to the scene before projection, after heading/offset/nudge:
- **Heading**: unchanged.
- **Pitch** (+ = the pano centre direction is drawn higher): rotation about the axis through azimuths heading+90 and heading−90. With pitch = +1°, a horizon point at the pano centre projects to elevation +1°, one directly behind to −1°, and points at ±90° stay at 0.
- **Roll** (+ = the right side is drawn lower): rotation about the pano-centre axis. With roll = +1°, a horizon point at heading+90° projects to elevation −1°, one at heading−90° to +1°, and points at the centre and behind stay at 0.

## In scope
1. **Pure geometry** in a new `src/geo/attitude.ts`:
   - `orient(enu, heading, pitch, roll)` returns the corrected azimuth and elevation
   - its inverse, for turning picked pixels back into world directions
   - `solveAttitude(points)`: given 3 or more checks (each with the target's true azimuth and elevation and its picked azimuth and elevation), returns the best-fit heading offset, pitch and roll (least squares) plus per-point azimuth and elevation residuals. With 1–2 points, it returns heading only (as now), with pitch and roll unchanged.
2. **One projection path.** The flat view, the 360 markers, picking, the export render and the heading check all use `orient`. No duplicated maths in `src/render.ts` or `src/main.ts`.
3. **UI (Alignment section):**
   - **Pitch (°)** and **Roll (°)** number inputs, step 0.05, default 0.
   - A **Show level horizon** checkbox: the flat view and the 360 view draw the corrected true horizon (elevation 0 after correction) as a thin line, so Will can match it to the real horizon by eye.
   - Pitch and roll reset to 0 when a new panorama opens. They're per image, not saved in aircraft profiles.
4. **Heading check upgrade:** keep the picked y (elevation) as well as x. With 3+ points, show the solved heading, pitch and roll, the azimuth and elevation residuals per point, and an **Apply** button that sets offset, pitch and roll (and resets nudge). Flag residuals over 0.3° after the fit as inconsistent. The existing 3° heading flag stays.
5. **Export JSON:** add `pitchCorrection` and `rollCorrection`. Keep the exported GPano `PosePitchDegrees` and `PoseRollDegrees` at 0; changing GPano pose output is out of scope.
6. **README:** a short "Level the panorama" section: when to use it (one side aligns but not the other), the horizon line, and the 3-point solve.

## Out of scope
Automatic horizon detection from image pixels. Lens or stitching distortion models. Writing pitch and roll into GPano pose tags. New dependencies.

## Files likely touched
`src/geo/attitude.ts` + `src/geo/attitude.test.ts` (new), `src/geo/core.ts` (only if a shared helper moves), `src/render.ts`, `src/main.ts`, `index.html`, `src/exportSettings.ts` + test, `README.md`.

## Acceptance criteria
1. `npm test` and `npm run build` pass. With pitch = roll = 0, every existing test passes unchanged, and output is pixel-identical to before.
2. The convention examples above (pitch +1°, roll +1° at 0°, 90°, 180° and 270° relative to heading) are unit tests.
3. `orient` followed by its inverse returns the input within 1e-9° for random directions and angles up to ±10°.
4. `solveAttitude` recovers a synthetic heading 0.7°, pitch −0.4° and roll 0.6° from 4 points spread around 360° at elevations from −5° to −40°, within 0.01°, with residuals under 0.01°. With added noise (±0.05°), it recovers within 0.1°. With 2 points, only heading is solved.
5. The flat view, the 360 view and the export all draw a feature at the same corrected position. Tested through the shared projection function.
6. Pitch and roll reset to 0 on opening a new panorama, and appear in the export JSON.
7. `src/geo/attitude.ts` is pure, and every export is tested. No new dependencies.

## How Will verifies it
Open the issue-001 panorama with the 14.4 m offset. Tick **Show level horizon** and adjust pitch and roll until the line sits on the real horizon all the way round. Overlays on both sides should line up. Then clear them, pick 3–4 features in different directions in Heading check and click **Apply**. The result should be close to the hand-set values, and the residuals small.
