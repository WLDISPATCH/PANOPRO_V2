# Pano Overlay

A local, browser-based GIS overlay viewer for DJI Matrice 4 spherical panoramas. Phase 2 adds local DEM terrain heights, KMZ and shapefile imports, partial GPano images, and JPG exports with settings sidecars.

## Pano Pro integration

The **Pano Overlays** tab mounts this viewer into the Pano Pro page on first use and keeps it mounted when switching tabs. From this directory, run `npm.cmd ci` and `npm.cmd run build:panopro` to write the JavaScript, CSS, DEM worker and sample project into `../pano_namer/static/pano-overlays/`. Commit the rebuilt bundle with source changes.

## Run locally

Install Node.js 22 and npm, then run these commands from the project folder.

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite, usually `http://127.0.0.1:5173`. Select **Load sample project** to open a synthetic panorama with two survey targets, a road, a lease boundary and a seam-crossing exclusion zone. The sample panorama is generated as SVG and the matching GIS file is standard WGS84 GeoJSON. Regenerate both with `npm run sample`.

```sh
npm test
npm run build
npm run preview
```

Dependency installation uses the npm registry. The running app serves code and the sample from localhost. It reads field files directly in the browser and uses no uploads, external APIs or telemetry. The only data saved automatically in browser storage are aircraft offsets you explicitly save.

## Work with a DJI panorama

1. Open an original stitched equirectangular DJI JPG. Confirm the camera latitude, longitude and DJI altitude fields in the metadata panel. The app uses DJI AbsoluteAltitude automatically when no camera override or typed takeoff plus RelativeAltitude is available. You can enter any missing values you know. The panel also shows available GPS status, laser rangefinder, yaw and GPano fields.
2. Open WGS84 GeoJSON, KML, KMZ, or a zipped shapefile with its matching `.prj`. KMZ uses the root `doc.kml` when available. A shapefile ZIP can contain multiple layers and use a matching `.dbf` for feature names and `.cpg` for its encoding. Use the visibility checkbox and color picker for each layer. Hover over a feature for its name.
3. Use the 360 view to pan and zoom, or switch to Flat view for the compass grid, level horizon and seam inspection. The base heading is true north, with a default offset of 0°. Offset and nudge both shift the heading of the panorama centre and update the overlays live. Edge spacing defaults to 5 m.
4. For a heading check, enter a known feature's latitude and longitude or choose a layer vertex. Select **Pick in panorama**, then click the corresponding feature in either view. Repeat for targets at different bearings. The app shows a circular mean and individual signed residuals. A measured offset over 3° is flagged as likely compass error, while a residual over 3° is flagged as inconsistent. To check the sample accurately, hide the sample layer first and click the centres of the north and east crosshairs.
5. Apply the mean to set the offset and reset the temporary nudge. Save the offset under an aircraft name for later flights. JSON export contains saved profiles. Import merges profiles and replaces matching names.
6. Use **Export JPG + JSON** to render visible layers and feature names at the source JPG resolution. The export retains original EXIF GPS and writes fresh equirectangular GPano XMP. The matching JSON records the camera and ground settings, heading, fallback count and layer list. Both downloads share a filename stem. If the browser prompts to allow multiple downloads, allow them or use the two links below the viewer.

## Test with a real DEM

1. Open a panorama and GIS layers with a known feature near the camera and a second feature on the floor or wall of a pit. Take note of where the overlays sit in **Flat** mode.
2. Set **Ground mode** to **DEM** and select a local north-up GeoTIFF elevation raster. Check the reported horizontal CRS. If the GeoKeys are missing or unrecognized, enter the EPSG code. The menu includes `2956`, `26912`, and `3400`–`3403`. For EPSG:3401, supply the Alberta datum grid as a local file. [PROJ datum grid distribution](https://cdn.proj.org/ca_nrc_ABCSRSV4.tif)
3. Leave the takeoff fields empty when the JPG has DJI AbsoluteAltitude. The ground diagnostics show **A · Aircraft ASL**, sourced from DJI, **B · Ground ASL**, sampled from the DEM under the aircraft, and **C · Height above ground**, calculated as A − B. A camera override takes precedence, followed by a typed takeoff elevation plus DJI RelativeAltitude. If the JPG lacks AbsoluteAltitude, the app can use a DEM sample at entered takeoff coordinates. Flat mode uses the inferred takeoff elevation when available and uses a local zero for files without absolute heights or an entered reference.
4. Check the datum before relying on A − B. When the image contains a normal laser rangefinder (LRF) target and the DEM is loaded, **Difference** shows DEM minus DJI elevation at that target. A difference near zero indicates agreement at the target. A difference over 2 m triggers a warning. Check the DEM datum and whether the laser hit the ground. For a known vertical datum difference, enter the signed **Vertical offset (m)** to add it to both DJI absolute heights. The app applies only the offset you enter and records it in the export JSON. If the DEM has no sample at the target, its elevation and the difference are unavailable.
5. Leave the camera window at its defaults of a 3 km radius and a 1 m cell size for the first pass. In DEM mode, the window radius also limits what appears in the panorama and export. Lines stop at the radius and polygons crossing it display as clipped outlines. The reader uses a square bounding window clipped to the raster, chooses a suitable internal overview where available, and samples a regular grid in a worker. Raster samples are resampled to the working grid using nearest source cells to preserve nodata sentinels. Vertex heights are then interpolated bilinearly on that grid. For a heavy raster, increase the cell size, reduce the radius, or use a tiled GeoTIFF with overviews.
6. **Use shape Z where present** gives supplied coordinate heights priority. Interpolated samples on edges use file heights when both ends have Z. Remaining samples use the selected ground mode. Convert relative KML altitudes to the shared project datum before using this toggle.

The flat fallback count shows how many points used the takeoff plane because a DEM sample was unavailable. Hover over a feature for its count. When DJI AbsoluteAltitude is used and RelativeAltitude is missing, the app still displays aircraft elevation. Enter the known RelativeAltitude to derive the takeoff reference and draw overlays.

## Projection and Photo Sphere Viewer conventions

The geometry module converts WGS84 geodetic coordinates to ECEF, then rotates the camera-relative vector into east, north and up. Azimuth is clockwise from true north using atan2(east, north). Elevation is positive above the horizon. Densification follows each geographic edge before projection. A seam crossing splits the stroke at the two full-panorama edges and suppresses the polygon fill. Flat mode defaults to a shared local zero at takeoff. DEM and absolute shape heights require compatible vertical datums.

In the full equirectangular image, the middle pixel column is yaw 0 and the horizon is pitch 0. In a partial panorama those coordinates refer to the virtual full image. GPano crop fields position the real pixels within that virtual image. **Use GPano heading** adds PoseHeadingDegrees to the base before offset and nudge. It is off each time a panorama opens, preserving the true-north default. PosePitchDegrees and PoseRollDegrees are displayed for inspection. Yaw increases to the right, pitch increases up, and the app supplies the angles in radians. PSV represents a negative yaw as the equivalent wrapped positive angle internally. The sample includes an outlined **Orientation test** marker at yaw +90° and pitch +15°, one quarter of the panorama width right of centre and one twelfth of the height above the horizon. The unit test checks those coordinates against PSV's equirectangular adapter. The sample also checks that mapping after the viewer loads. [Photo Sphere Viewer marker coordinates](https://photo-sphere-viewer.js.org/plugins/markers)

## Phase 2 limits

- Validation uses synthetic imagery and rasters. A real DJI capture, survey controls and production DEM are needed to confirm field alignment and performance.
- Partial images require valid GPano crop and full-image dimensions. Export requires a 2:1 full panorama, either directly or via the virtual GPano dimensions. Pitch and roll are inspection fields.
- DEM support is for north-up rasters and uses the first band. The app caps the working grid at 40 million cells and rejects oversized source tiles or strips. Dense rasters without suitable overviews can take longer to read. The app performs horizontal CRS conversion with its bundled EPSG definitions and uses elevation values in metres in the supplied vertical datum.
- KML imports embedded geometries. External resources stay offline. Compressed GIS imports use a 96 MiB cap for the archive and selected decoded entries. Large GIS paths can hit the per-path densification limit.
- Export is limited by the browser's canvas, with an application cap of 160 megapixels and 32,767 pixels per side. Exported pose heading is the applied full-panorama centre heading normalized to 0–360°.
- Terrain occlusion, distance labels, and saved layer styles remain Phase 3 work.
- The 360 view requires WebGL. The flat canvas remains available when the viewer cannot initialize.


When WebGL 2 is unavailable, panoramas open in Flat view and JPG export stays available. In PANO PRO, choose **View ▸ Graphics ▸ Try GPU graphics on next start** and restart to retry the 360 view.
