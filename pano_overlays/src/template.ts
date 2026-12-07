export const panoOverlayTemplate = `
<header><div class="brand"><span class="brand-icon" aria-hidden="true">◎</span><div><h1>Pano Overlay</h1><p>Georeferenced panorama viewer</p></div></div><button id="po-sample">Load sample project</button></header>
<main>
<section class="workbench" aria-label="Panorama">
  <div class="po-toolbar"><div class="po-tabs" aria-label="Panorama view"><button id="po-sphere" aria-pressed="true">360 view</button><button id="po-flat" aria-pressed="false">Flat view</button></div><span id="po-filename">No panorama loaded</span><button id="po-export-pano" disabled>Export JPG + JSON</button></div>
  <div id="po-viewport"><div id="po-viewer" hidden></div><div id="po-flat-view" hidden><canvas id="po-canvas" aria-label="Flat equirectangular panorama"></canvas><div id="po-tooltip" hidden></div></div>
  <div id="po-empty"><strong>Open a panorama to begin</strong><p>Choose a DJI JPG or load the sample project.</p><label class="button primary" for="po-pano">Open panorama</label></div></div>
  <div class="view-footer"><span id="po-dimensions"></span><span id="po-status" role="status"></span><span id="po-export-result" aria-live="polite"></span></div>
</section>
<aside>
  <section><h2>Source files</h2><label class="file">Panorama JPG<input id="po-pano" type="file" accept=".jpg,.jpeg,image/jpeg"></label><label class="file">GIS layers<input id="po-shapes" type="file" accept=".geojson,.json,.kml,.kmz,.zip" multiple></label><div id="po-layers"></div></section>
  <section><h2>Ground</h2>
    <label>Ground mode<select id="po-ground-mode"><option value="flat">Flat</option><option value="dem">DEM</option></select></label>
    <div id="po-dem-controls" hidden>
      <label class="file">GeoTIFF DEM<input id="po-dem-file" type="file" accept=".tif,.tiff"></label>
      <label>Horizontal CRS<input id="po-dem-crs" list="po-epsg-presets" placeholder="Read from GeoKeys"></label>
      <datalist id="po-epsg-presets"><option value="2956">NAD83(CSRS) / UTM 12N</option><option value="26912">NAD83 / UTM 12N</option><option value="3400">NAD83 Alberta 10-TM Forest</option><option value="3401">NAD83 Alberta 10-TM Resource</option><option value="3402">NAD83(CSRS) Alberta 10-TM Forest</option><option value="3403">NAD83(CSRS) Alberta 10-TM Resource</option></datalist>
      <label id="po-datum-grid-label" hidden>EPSG:3401 datum grid<input id="po-datum-grid" type="file" accept=".tif,.tiff"></label>
      <div class="pair"><label>Window radius (km)<input id="po-dem-radius" type="number" min="0.001" step="any" value="3"></label><label>Cell size (m)<input id="po-dem-cell" type="number" min="0.001" step="any" value="1"></label></div>
      <div class="pair"><label>Takeoff latitude<input id="po-takeoff-lat" type="number" step="any"></label><label>Takeoff longitude<input id="po-takeoff-lon" type="number" step="any"></label></div>
      <p id="po-dem-status" role="status"></p>
    </div>
    <div class="pair"><label>Takeoff elevation (m)<input id="po-takeoff-elevation" type="number" step="any"></label><label>Camera override (m)<input id="po-camera-elevation" type="number" step="any"></label></div>
    <label>Vertical offset (m)<input id="po-vertical-offset" type="number" value="0" step="any"></label>
    <label class="check"><input id="po-shape-z" type="checkbox"> Use shape Z where present</label>
    <p>Use the same vertical datum for DEM, takeoff, camera and shape heights.</p>
    <dl id="po-ground-diagnostics"></dl>
  </section>
  <section><h2>Alignment</h2><div class="pair"><label>Offset (°)<input id="po-offset" type="number" value="0" step="any"></label><label>Edge spacing (m)<input id="po-spacing" type="number" value="5" min="0.1" step="any"></label></div>
  <label class="range-label">Nudge <output id="po-nudge-value">0.0°</output><input id="po-nudge" type="range" min="-20" max="20" step="0.1" value="0"></label>
  <div class="pair"><label>Aircraft profile<input id="po-profile" list="po-profiles" value="Default"></label><datalist id="po-profiles"></datalist><button id="po-load-profile">Load profile</button></div>
  <div class="actions"><button id="po-save-profile">Save offset</button><button id="po-export-settings">Export JSON</button><label class="button">Import JSON<input id="po-import-settings" type="file" accept=".json" hidden></label></div>
  </section>
  <section><h2>Heading check</h2><label>Layer vertex<select id="po-vertex"><option value="">Enter coordinates manually</option></select></label>
  <div class="pair"><label>Latitude<input id="po-check-lat" type="number" step="any"></label><label>Longitude<input id="po-check-lon" type="number" step="any"></label></div>
  <div class="actions"><button id="po-arm" class="primary">Pick in panorama</button><button id="po-clear">Clear checks</button></div>
  <div id="po-checks"></div><button id="po-apply" hidden>Apply average offset</button></section>
  <section><h2>Panorama metadata</h2><label class="check"><input id="po-use-gpano-heading" type="checkbox"> Use GPano heading</label><div class="metadata" id="po-metadata"></div></section>
</aside>
</main>
`;
