# 005: Hide GIS features beyond the window radius

## Goal
In DEM mode, the **window radius** setting (default 3 km) controls which part of the DEM is read. Will wants it to also limit what's drawn: any part of a GIS layer farther than the radius from the aircraft should not appear in the panorama. At present those parts are still drawn, at the flat takeoff height (counted as "flat fallback points").

Do this after brief 004 is finished and reviewed.

## Rules
- **Distance** is the horizontal ground distance from the aircraft position (DJI lat/lon) to each GIS vertex: `hypot(east, north)` from `localFrame`. Height is ignored.
- **Lines and outlines** are cut exactly at the radius. The part inside is drawn; the part outside isn't. A line that leaves and comes back becomes separate pieces. Interpolate the cut point between the two densified vertices on either side (they're at most 5 m apart by default).
- **Polygons** fully inside are drawn as now, with fill. A polygon that crosses the radius is drawn as its clipped outline only, with no fill. That matches how polygons crossing the seam are drawn now.
- **Points** beyond the radius are hidden.
- A feature with nothing inside the radius produces no overlay at all: nothing in the 360 view, the flat view, the hover list or the export.
- **DEM mode only.** In Flat mode nothing changes, because the radius setting isn't shown there.
- The radius used is the value in the window radius box, even while the DEM is still loading.

## In scope
1. A pure function in `src/geo/` (for example `src/geo/radius.ts`). It takes a densified path of `Vec`s, the camera's `localFrame` and a radius in metres, and returns the inside pieces. A ring version, or a flag, should report whether a polygon ring was cut.
2. Apply it in the projection step (`project()` in `src/render.ts`, or just before it in `src/main.ts`) when ground mode is DEM. Apply it before heights are looked up, so vertices beyond the radius are never sampled and never counted as flat fallbacks.
3. A status line in the ground diagnostics: `Hidden beyond radius: N features (M partly)`. N is fully hidden and M is clipped.
4. Export JSON: add `displayRadius` (metres, or `null` in flat mode), `featuresHiddenBeyondRadius` and `featuresClippedAtRadius`. Update the locked JSON test.
5. README: one or two sentences in the DEM workflow explaining that the window radius also limits which features are drawn.

## Out of scope
Flat-mode distance limits. Fading or styling by distance. Distance labels (Phase 3). Any change to the DEM window reading. New dependencies.

## Files likely touched
`src/geo/radius.ts` + `src/geo/radius.test.ts` (new), `src/render.ts`, `src/main.ts`, `src/ground.ts` (diagnostics row), `src/exportSettings.ts` + its test, `src/phase2.test.ts` (fallback test may need updating), `README.md`.

## Acceptance criteria
1. `npm test` and `npm run build` pass. List every existing test you changed, and why.
2. Radius function, tested with synthetic points around a camera:
   - a path fully inside comes back unchanged
   - fully outside gives nothing
   - a path crossing the radius is cut with the end point within 0.01 m of the radius
   - out → in → out gives one piece; in → out → in gives two pieces
   - a polygon ring crossing the radius is reported as cut
3. In DEM mode, a feature entirely beyond the radius produces no overlay. A polygon crossing the radius has no fill. Tested through `project()` or the function that calls it.
4. Vertices beyond the radius aren't looked up in the DEM and don't add to the fallback count. Tested with a counting stub sampler.
5. Flat mode output is identical to before. Tested: the same feature with the radius set gives the same pixels in flat mode.
6. `src/geo/radius.ts` is pure and every export is tested. No new dependencies.

## How Will verifies it
Open `261101_OPTA_002.jpg` with a GIS layer that runs well beyond 3 km. In Flat mode it's drawn to the horizon. Switch to DEM: the parts beyond 3 km disappear, and the diagnostics say how many features were hidden or cut. Change the radius to 1 km; more disappears.
