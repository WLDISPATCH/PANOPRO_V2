# 003: Phase 2 hardening: import, clip.ts test, DEM ground mode, export

## Goal
The Phase 2 features are built and their main paths are tested (see `docs/reviews/002-phase-2.md`). This brief closes the remaining gaps in Will's priority order: (A) shapefile/KMZ import, plus the missing `src/geo/clip.ts` test as item 5, (B) DEM ground mode, (C) export. Add tests. Where logic is tied up in DOM code, move it into small pure functions so it can be tested. **Don't change behaviour.** If a test exposes a bug, stop and report it instead of fixing it.

Work in order A → B → C. If you run out of room, finish the section you're on and stop. Don't start the next one half-done.

## In scope

### A. Shapefile and KMZ import (`src/archive.ts`, `src/layers.ts`), and the clip.ts geometry test (item 5)
Import fixtures are in-memory ZIPs built with `fflate` `zipSync`, as in the existing EPSG:3400 test.
1. `kmzKml` picks the root `doc.kml` even when another `.kml` comes first in the archive.
2. `kmzKml` falls back to the first `.kml` when there's no root `doc.kml`.
3. `kmzKml` throws "The KMZ has no KML document." when the archive has no `.kml`.
4. A shapefile ZIP with two layers (each with `.shp` and `.prj`) returns two layers, named after their `.shp` files.
5. **`cropClip` in `src/geo/clip.ts`, synthetic inputs only (new `src/geo/clip.test.ts`).** Use a crop such as `{ fullWidth: 4000, fullHeight: 2000, croppedX: 300, croppedY: 250, croppedWidth: 2000, croppedHeight: 900 }`. Test:
   - `contains`: a point inside, a point outside, and points exactly on each edge (edges count as inside).
   - `line`: a path fully inside comes back unchanged as one piece. A path fully outside gives `[]`. A path crossing one edge is cut with its new endpoint exactly on that edge. A path entering and leaving gives one piece with both endpoints on the crop border. An in → out → in path gives two pieces. Several consecutive inside segments merge into one piece rather than one piece per segment.
   - `ring`: a polygon fully inside comes back unchanged. A polygon covering the whole crop comes back as the crop rectangle. A polygon partly overlapping has every output vertex inside or on the crop, including the edge intersection points. A polygon fully outside gives `[]`.
6. A `.dbf` supplies feature names/attributes, and a `.cpg` sets its encoding. Use a non-ASCII name, for example `Lac Ste. Anne – Fosse`, in a non-UTF-8 code page that shpjs supports.
7. Uppercase extensions (`.SHP`, `.PRJ`) are found.
8. A layer missing its `.prj` throws an error that names the `.shp` path.

### B. DEM ground mode (`src/ground.ts`, `src/render.ts`)
9. Move the camera and takeoff elevation logic out of `state()` in `src/ground.ts` (around lines 104–138) into a pure function in a new file, `src/geo/ground.ts`. It takes plain numbers and an optional terrain sampler, and returns camera elevation, takeoff elevation and source, DEM under camera, height above ground, and warnings. `src/ground.ts` keeps its DOM reads and calls this function. Output must be identical.
10. Unit test that function's precedence rules:
    - a typed takeoff elevation beats a DEM sample at the takeoff coordinates
    - a DEM sample at takeoff is used when nothing is typed
    - with a camera override and no takeoff, takeoff = override − relative altitude, with the "inferred" warning
    - flat mode with nothing entered uses a local zero
    - DEM mode with no takeoff and no override gives no camera, and the "No valid DEM elevation at takeoff" warning when takeoff coordinates are valid
    - height above ground = camera elevation − DEM under camera
    - a missing relative altitude (NaN) with no override gives no camera elevation. It must never be assumed to be 0.
11. `project()` in `src/render.ts` reports `fallback` equal to the number of densified vertices outside the DEM window, for a line that runs off the edge of a small test DEM.

### C. Export (`src/main.ts`, `src/jpeg.ts`)
12. Move into pure functions (in a new `src/exportSettings.ts`):
    - the filename stem: `name.jpg` → `name-overlay`, case-insensitive for `.JPG`/`.jpeg`, and `synthetic-panorama-overlay` when there's no file
    - the export size check (more than 32,767 px on a side, or more than 160,000,000 px, is rejected with the current message)
    - the settings object built in `el('export-pano').onclick` (about lines 437–446), taking its inputs as arguments.
    `main.ts` calls these. The JSON text written must be byte-for-byte the same for the same inputs.
13. Test the stem cases, the size limits (just under, exactly at, and just over each limit), and that the settings JSON has `sourcePanorama`, `crop`, `cameraPosition`, `relativeAltitude`, `headingCenter`, `headingOffset`, `headingNudge`, `gpanoHeadingEnabled`, `gpanoHeadingApplied`, `edgeSpacing`, the ground settings fields, `fallbackPoints` and `layers`.
14. Test that a missing DJI RelativeAltitude comes out as `null` in the JSON, not `0` or any invented value.

## Out of scope
- **GPano crop and pose feature decisions.** Any change to how GPano tags are read, trusted or applied (crop handling, pose heading/pitch/roll) waits until Will's field tests show whether Matrice 4 files carry GPano tags. Item 5 only tests the existing `cropClip` code with synthetic inputs, and must not change it.
- Any behaviour, UI or maths change. Phase 3. New dependencies. Changes to README unless a refactor changes a documented file name.

## Files likely touched
`src/geo/clip.test.ts` (new), `src/phase2.test.ts` (or new `src/import.test.ts`, `src/geo/ground.test.ts`, `src/exportSettings.test.ts`), `src/geo/ground.ts` (new), `src/ground.ts`, `src/exportSettings.ts` (new), `src/main.ts`.

## Acceptance criteria
1. `npm test` passes, with at least 15 more tests than the current 18. Every In-scope item except the refactors (9 and 12) has at least one test, and item 5 has at least three (`contains`, `line`, `ring`).
2. `npm run build` passes.
3. `src/geo/ground.ts` imports nothing from the DOM, the UI or `src/` outside `src/geo/`. Every function exported from `src/geo/clip.ts` and `src/geo/ground.ts` is tested.
4. The KMZ test fails if `kmzKml` is changed to always take the first `.kml` file. (Say in your summary that you checked this.)
5. No behaviour change, and `src/geo/clip.ts` is not modified. The DEM diagnostics, warnings and the downloaded JSON are identical for the same inputs. Say how you checked this.
6. No new dependencies. Files changed are only those listed above.

## How Will verifies it
Nothing new to try. Optionally, load the sample project, switch Ground mode to DEM and back, and export once. The JPG and JSON should still download.
