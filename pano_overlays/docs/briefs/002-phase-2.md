# 002: Phase 2, terrain and interchange

> Reconstructed record. Will's original Phase 2 prompt wasn't available when this file was created on 2026-12-06. This brief is put together from Codex's Phase 2 summary and README.md, after the work was delivered. Use it for review and tracking, and replace it if the original prompt turns up.

## Goal
Improve overlay accuracy on uneven ground by using a local DEM. Accept the GIS formats used in the field, and produce an annotated export that keeps the original geotags.

## In scope
- Read a bounded window of a local north-up GeoTIFF DEM in a web worker, and sample terrain heights for densified GIS vertices.
- Fall back to the takeoff plane when a sample is outside the window or touches nodata, and report the fallback count.
- Camera elevation = takeoff elevation (typed, or sampled from takeoff coordinates) + DJI RelativeAltitude, unless the user enters a camera override.
- Horizontal CRS handling: GeoKeys, or a manual EPSG choice of 2956, 26912 or 3400–3403.
- Import KMZ and zipped shapefiles with `.prj`, `.dbf` and `.cpg` files.
- A **Use shape Z where present** option.
- Partial GPano panoramas (crop fields).
- Export a full-resolution JPG with visible layers and labels, the original EXIF GPS and fresh GPano XMP, plus a matching JSON settings file.
- **Use GPano heading**: off by default, and off again each time a panorama opens.

## Out of scope
Terrain occlusion, distance labels and saved layer styles (Phase 3). Real field validation, which Will does.

## Files likely touched
`src/geo/dem.ts`, `src/geo/crs.ts`, `src/geo/pano.ts`, `src/geo/clip.ts`, `src/dem.worker.ts`, `src/ground.ts`, `src/archive.ts`, `src/layers.ts`, `src/jpeg.ts`, `src/render.ts`, `src/main.ts`, `README.md`.

## Acceptance criteria
1. `npm test` and `npm run build` pass.
2. A tiny GeoTIFF is read and sampled bilinearly, with nodata handled. (unit test)
3. A constant DEM at takeoff elevation gives the same pixels as flat mode. (unit test)
4. A pit 20 m below takeoff is corrected in DEM mode. (unit test)
5. DEM samples outside the window or touching nodata fall back to the takeoff plane, and the fallback count is shown in the UI.
6. An EPSG:3400 zipped shapefile with a `.prj` reprojects to within 0.1 m. (unit test)
7. KMZ imports from the root `doc.kml`.
8. KML Z is used only when the option is on, and is interpolated along densified edges. (unit test)
9. GPano crop placement is correct for partial panoramas and doesn't depend on the true-north default. (unit test)
10. The exported JPG keeps the original EXIF GPS and has GPano XMP. (unit test) The JSON file records camera and ground settings, heading, fallback count and layers, and shares the JPG's filename stem.
11. GPano heading is off by default.
12. No new dependencies beyond the approved shpjs and fflate. No network use at runtime.
13. README documents the DEM workflow and the Phase 2 limits.

## Tests to add
Unit tests for criteria 2–4, 6 and 8–10 (in `src/phase2.test.ts`).

## How Will verifies it
Open a real DJI JPG, a GIS layer with a known feature, and a local GeoTIFF DEM. Set the takeoff elevation, check the diagnostics and fallback count, and compare Flat with DEM. Export, then check the JPG's GPS and the JSON file.
