# 007: Terrain occlusion: hide GIS features the camera can't see

## Goal
Phase 3, first feature. In DEM mode, any part of a GIS feature hidden from the aircraft by terrain (a berm, a hill, a pit wall, a stockpile) should be cropped out of the overlay, the same way the window radius crops distant parts. That way the overlay only shows what someone at the aircraft position could actually see.

## How visibility is decided
- A GIS vertex is **visible** if the straight line from the aircraft (A, including the vertical offset) to the vertex's 3D position (the same height used for projection) clears the DEM all the way.
- **Self-occlusion tolerance:** ignore the DEM within 2 cells of the target, and allow 0.5 m of vertical clearance. That stops a point on the ground being hidden by the ground it sits on, or by DEM noise.
- **Unknown** (the line of sight leaves the DEM window, or crosses nodata before reaching the target): treat as visible and count it as `unknown`. Don't hide things we can't check.
- Visibility doesn't depend on heading, nudge or the image. Only recompute it when the aircraft position or elevation, vertical offset, DEM, radius, layers, edge spacing or shape-Z setting changes. Not on every redraw.

## Suggested method (Codex may choose another, but it must meet the speed and test criteria)
Build a **horizon table** once per aircraft position. For azimuth bins of at most 0.1°, step outward at the DEM cell size up to the radius, and store the running maximum terrain elevation angle seen from the aircraft. A vertex at azimuth α, horizontal distance d and elevation angle e is hidden if `e < maxAngle(α, d − 2 cells) − tolerance`. Use the more permissive (lower) value of the two neighbouring bins. Use `localFrame` (ENU) angles for both terrain samples and vertices, so earth curvature and grid convergence are handled the same way for both.

## In scope
1. Pure geometry in a new `src/geo/occlusion.ts`: build the table from a terrain sampler, the camera position and elevation, the radius and the cell size; query visibility for a `Vec`; and split a path into visible pieces (with a `cut` flag), mirroring `clipRadius`.
2. Apply it in DEM mode after the radius clip and before projection, using the same rules as radius:
   - lines are cut into visible pieces
   - polygons that are partly hidden are drawn as outline only, with no fill
   - points that are hidden disappear
   - features that are fully hidden produce no overlay anywhere (360 view, flat view, hover, export)
3. A **Hide features behind terrain** checkbox in the ground panel, default **on**, visible only in DEM mode. Off means output identical to before.
4. Diagnostics row: `Hidden behind terrain: N features (M partly) · U unknown points`.
5. Export JSON: `terrainOcclusion` (true/false), `featuresHiddenByTerrain`, `featuresClippedByTerrain`, `occlusionUnknownPoints`. Update the locked JSON test.
6. README: a short section on what occlusion does and doesn't do. It uses the DEM only, so buildings, equipment and trees not in the DEM won't block anything. Mention the tolerance, and that a wrong vertical offset makes occlusion wrong too.

## Out of scope
Occlusion by buildings or vegetation not in the DEM. Dashed or faded display of hidden parts (possible later option). Running it in a worker, unless needed to meet the speed criterion. Pitch/roll correction (brief 006, parked). New dependencies.

## Files likely touched
`src/geo/occlusion.ts` + `src/geo/occlusion.test.ts` (new), `src/main.ts`, `src/ground.ts`, `index.html`, `src/exportSettings.ts` + test, `README.md`.

## Acceptance criteria
1. `npm test` and `npm run build` pass. With the checkbox off, or in flat mode, every existing test passes unchanged and output is pixel-identical.
2. **Berm test**, with a synthetic DEM: flat ground at 300 m, a 10 m-high, 4 m-deep berm (top 310 m) running east–west 200 m north of the aircraft, and the aircraft at 350 m directly above the origin. Expected:
   - a ground point 230 m north is **hidden** (the shadow runs from about 202 to 250 m)
   - a ground point 270 m north is **visible**
   - a point on top of the berm is **visible**
   - a ground point 230 m east (no berm in that direction) is **visible**
   - a point 230 m north but with shape Z = 320 m is **visible**
3. A north–south line from 150 m to 300 m north splits into two visible pieces, with the gap within one cell of 202–250 m.
4. A polygon straddling the shadow is outline only. A polygon fully inside the shadow produces no overlay.
5. Self-occlusion: on a uniformly sloping DEM with no berm, ground points at every distance are visible.
6. A line of sight crossing nodata or leaving the window is counted as unknown and kept visible.
7. Speed: on a synthetic 1500 × 1500 grid at 1 m cells with a 750 m radius, building the table plus querying 50,000 vertices takes under 1 s in Node. Report the measured time in your summary, but don't make it a strict timing test.
8. Visibility isn't recomputed when only heading or nudge changes. Say how you checked this.
9. `src/geo/occlusion.ts` is pure and every export is tested. No new dependencies.

## How Will verifies it
Open the issue-001 pano with the 14.4 m offset in DEM mode. Overlays behind berms and pit walls should disappear. Untick **Hide features behind terrain** to compare. Check the "Hidden behind terrain" count. Report any feature that is visible in the photo but hidden by the app, or the reverse, with a screenshot.
