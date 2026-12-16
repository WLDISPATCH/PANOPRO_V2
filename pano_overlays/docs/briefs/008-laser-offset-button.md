# 008: "Use laser check as offset" button, plus a warning fix

## Goal
Field issue 001: Will had to read the datum check's **Difference** (+14.40 m) and type it into **Vertical offset** by hand. Add a one-click button that does this. It's still a deliberate user action; nothing is corrected automatically. Also fix a small issue from review 004: the non-RTK warning showed even when the DJI altitude wasn't being used.

## In scope
1. **Button** `Use laser check as offset` in the ground panel, next to **Vertical offset (m)**.
   - New offset = **current offset + Difference**. Difference is measured with the current offset already applied, so clicking twice must not double it. Round to 0.01 m.
   - Enabled only when the datum check has a numeric Difference (DEM mode, DEM loaded, LRFStatus Normal, LRF target inside the window). Otherwise disabled, with a tooltip saying why, for example "No laser check available: load a DEM covering the laser target."
   - After clicking, show a short note under the offset: `Set from laser check (+14.40 m).` Typing in the offset box by hand clears that note.
   - The overlays, A/B/C and the datum check update straight away, so after one click the Difference reads about 0.00 m.
2. **Pure function** in `src/geo/ground.ts`: `offsetFromLaser(currentOffset, datumDifference)` returns the new offset, or `undefined` when the difference isn't a finite number.
3. **Export JSON:** add `verticalOffsetSource`: `"manual"` or `"laser check"` (whichever set the current value; `"manual"` when it's 0 and untouched). Update the locked JSON test.
4. **Warning fix:** show the non-RTK warning (`DJI AbsoluteAltitude is not RTK-corrected…`) only when the camera elevation source is actually `DJI AbsoluteAltitude`.
5. **Opening a new panorama** resets the offset to 0 and the source to `"manual"`, as the offset does now.
6. **README:** in the DEM workflow, replace "type the Difference into Vertical offset" with the button. Say it should be clicked once per panorama, because each flight's altitude error can differ, especially without RTK.

## Out of scope
Applying the laser offset automatically. Saving offsets per aircraft or per flight. Pitch/roll (brief 006). Terrain occlusion (brief 007). New dependencies.

## Files likely touched
`src/geo/ground.ts`, `src/geo/ground.test.ts`, `src/ground.ts`, `src/main.ts`, `index.html`, `src/exportSettings.ts`, `src/exportSettings.test.ts`, `README.md`.

## Acceptance criteria
1. `npm test` and `npm run build` pass. List every existing test you changed, and why.
2. `offsetFromLaser`, tested:
   - (0, +14.4) → 14.4
   - (14.4, 0) → 14.4, so a second click changes nothing
   - (10, +4.4) → 14.4
   - (0, −3.25) → −3.25
   - (5, undefined) and (5, NaN) → undefined
3. With the issue-001 values (A 374.422, LRF abs 309.000, DEM at target 323.40), applying the result makes A = 388.822, the DJI LRF target elevation 323.40 and the Difference 0.00. Tested through `resolveGround` and `checkLrfDatum`.
4. The non-RTK warning appears when the source is DJI and GpsStatus isn't RTK, and doesn't appear with a camera override or a typed takeoff. Tested.
5. `verticalOffsetSource` is in the export JSON with the right value in both cases. Tested.
6. No new dependencies. `src/geo/ground.ts` stays pure.

## How Will verifies it
Open the issue-001 pano in DEM mode with HOLYDEM.tif and the vertical offset at 0. Click **Use laser check as offset**. The offset becomes 14.40, the Difference reads about 0.00 m and the yellow lines drop onto the road. Click it again: nothing changes.
