# AGENTS.md: pano-overlay spec

> Approved by Will on 2026-12-06. Written from README.md and the code as they stood after Phase 2.

## What this is
This project ships as the Pano Overlays section of Pano Pro. Its source lives in `PANOPRO-main-clean\pano_overlays`.

Pano Overlay is a local, browser-based viewer that draws GIS features on DJI Matrice 4 spherical panoramas. A user opens an original stitched equirectangular DJI JPG and one or more GIS layers. The app projects each feature into the panorama using the camera position from the image metadata and a heading. The heading is true north plus a user offset. The user checks alignment in the 360 view or the flat view, and exports an annotated JPG.

Owner: Will. He makes the decisions and does field testing with real Matrice 4 panoramas.

## Hard rules
1. **Everything stays in the browser.** The app makes no uploads, calls no external APIs, sends no telemetry and loads nothing from a CDN at runtime. Field files are read with the File API. The only network requests allowed are for the app's own files on localhost, such as `public/sample/`. Links in docs and code comments are fine.
2. **No new dependencies without Will's approval.** Approved packages are the ones in package.json: `@photo-sphere-viewer/core`, `@photo-sphere-viewer/markers-plugin`, `@tmcw/togeojson`, `exifr`, `fflate`, `geotiff`, `proj4`, `shpjs`, and the dev packages `typescript`, `vite` and `vitest`. If you need another package, stop and ask. Do not upgrade a package's major version without asking.
3. **Geometry stays pure.** Code in `src/geo/` has no DOM, viewer or UI imports, and no side effects. It may import approved maths and GIS libraries (`proj4`, `geotiff`) and types. Every exported function in `src/geo/` has unit tests.
4. **Never invent DJI metadata.** Read only fields that exist in the file. If a field is missing, show it as missing in the metadata panel and let the user type the value. Don't fill it with a guess or a default.
5. **True north by default.** The Matrice 4 panorama centre faces true north. The heading offset defaults to 0°, with no magnetic declination correction. **Use GPano heading** is off each time a panorama opens. The calibration tool is a QA check: flag a measured offset or a residual over ±3°.
6. **Windows environment.** Will's machine runs Windows, PowerShell and Node.js 22. Use Git in the Pano Pro repository and PowerShell for shell commands. Paths can contain spaces, so quote them.

## Commands
```powershell
npm ci          # install exact locked versions
npm run dev     # local dev server at http://127.0.0.1:5173
npm test        # Vitest unit tests
npm run build   # type check (tsc --noEmit), then production build
npm run sample  # regenerate the synthetic sample panorama and GeoJSON
```
A change is finished only when `npm test` and `npm run build` both pass.

## Code layout
| Path | Purpose |
|---|---|
| `src/geo/core.ts` | WGS84 to ECEF to local east/north/up, azimuth and elevation, pixel mapping, densification, seam splitting, calibration maths |
| `src/geo/crs.ts` | Bundled EPSG definitions (2956, 26912, 3400–3403) and transforms to WGS84 |
| `src/geo/dem.ts` | GeoTIFF window reading, working grid, bilinear height sampling, flat fallback |
| `src/geo/pano.ts` | GPano crop, heading and export pose |
| `src/geo/clip.ts` | Clipping overlays to a partial panorama crop |
| `src/metadata.ts` | Reads DJI XMP and EXIF fields |
| `src/layers.ts`, `src/archive.ts` | GeoJSON, KML, KMZ and zipped shapefile import |
| `src/ground.ts`, `src/dem.worker.ts` | Ground mode UI and the DEM worker |
| `src/render.ts` | Projection to Photo Sphere Viewer markers and the flat canvas |
| `src/jpeg.ts` | JPG export with original EXIF GPS and GPano XMP |
| `src/main.ts` | UI wiring |
| `public/sample/` | Synthetic sample panorama, camera data and GeoJSON |

## Geometry conventions (don't change without approval)
- Azimuth is clockwise from true north: `atan2(east, north)`. Elevation is positive above the horizon.
- In the full equirectangular image, the middle pixel column is yaw 0 and the horizon row is pitch 0. Yaw increases to the right and pitch increases upward. Photo Sphere Viewer receives angles in radians.
- In a partial panorama, coordinates refer to the virtual full image. The GPano crop fields place the real pixels within it.
- Edges are densified along the geographic edge before projection, with 5 m spacing by default. A path stroke crossing the seam is split at both image edges, and its polygon fill is suppressed.
- Camera elevation (A), highest priority first: typed camera override → typed takeoff elevation + RelativeAltitude → DJI AbsoluteAltitude + vertical offset (default 0) → DEM at typed takeoff coordinates + RelativeAltitude → local zero (flat mode). Height above ground C = A − B, where B is the DEM under the aircraft (the flat reference in flat mode). All heights must share one vertical datum, in metres. The LRF datum check warns when DEM and DJI differ by more than 2 m. Values that can't be calculated are shown as unavailable, never 0.
- A DEM sample outside the loaded window, or with nodata in its bilinear footprint, falls back to the takeoff plane and is counted in the fallback count.
- In DEM mode, the window radius also limits display: feature parts farther than the radius (horizontal distance from the aircraft) are not drawn; lines are cut at the radius; crossing polygons are outline only; fully hidden features are hidden everywhere, including the export. Flat mode isn't limited.
- In DEM mode, with "Hide features behind terrain" on, feature parts whose line of sight from the aircraft is blocked by the DEM (with 0.5 m and 2-cell tolerance) are not drawn, using the same cut rules as the radius. Unknown lines of sight are kept visible and counted. Only terrain in the DEM blocks the view.

## Limits and caps (current)
- Working DEM grid: up to 40 million cells. The default camera window is a 3 km radius at 1 m cell size. Rasters must be north-up. Only the first band is used.
- Compressed GIS imports: 96 MiB per archive and per decoded entry. Each densified path: up to 250,000 samples.
- Export: up to 160 megapixels and 32,767 pixels per side. The output must be a 2:1 full panorama, either directly or through the virtual GPano dimensions.
- EPSG:3401 needs the Alberta datum grid, which the user supplies as a local file.

## Phases
- **Phase 1, done:** core geometry, DJI metadata, GeoJSON/KML layers, 360 and flat views, heading offset and calibration, sample project.
- **Phase 2, delivered and awaiting review:** local GeoTIFF DEM heights, KMZ and zipped shapefile import, partial GPano images, full-resolution JPG and JSON export.
- **Phase 3, started 2026-12-06:** terrain occlusion first (brief 007). The README also lists distance labels and saved layer styles, which are not scheduled yet.

## How to work
- Work only on the task brief you're given (`docs/briefs/NNN-name.md`). If something outside the brief looks wrong, mention it in your summary but don't fix it.
- Add or update tests for every behaviour you change. Geometry changes need unit tests in `src/geo/`.
- Update README.md when the user workflow, limits or caps change.
- When you finish, stop and summarize: what changed (files), the test and build results, how Will can check it, and anything you couldn't verify.
