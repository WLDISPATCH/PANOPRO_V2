import { type Vec } from './geo/core';
import { registerGrid, resolveHeight, sampler, type DemRequest, type Grid } from './geo/dem';
import { checkLrfDatum, resolveGround } from './geo/ground';
import type { Metadata } from './metadata';

const numeric = (value?: string) => value?.trim() ? Number(value) : NaN;

export function setupGround(root: HTMLElement, cameraPosition: () => [number, number] | undefined, change: () => void) {
  const field = (id: string) => root.querySelector<HTMLInputElement>('#po-' + id)!;
  const number = (id: string) => numeric(field(id).value);
  let file: File | undefined;
  let read: ReturnType<typeof sampler> | undefined;
  let loaded: Omit<DemRequest, 'file' | 'gridFile'> & { crs: string } | undefined;
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let version = 0;
  let loading = false;
  let registered: File | undefined;
  const mode = () => field('ground-mode').value === 'dem' ? 'dem' : 'flat';
  const tell = (text: string, warning = false) => {
    field('dem-status').textContent = text;
    field('dem-status').classList.toggle('warning', warning);
  };
  function refresh() {
    const ticket = ++version;
    clearTimeout(timer);
    worker?.terminate();
    worker = undefined;
    read = undefined;
    loaded = undefined;
    loading = false;
    field('dem-controls').hidden = mode() !== 'dem';
    const center = cameraPosition();
    const override = field('dem-crs').value.trim();
    field('datum-grid-label').hidden = !/^(EPSG:\s*)?3401$/i.test(override);
    change();
    if (mode() === 'flat') return;
    if (!file || !center) {
      tell(file ? 'Enter the camera latitude and longitude to read the DEM window.' : 'Choose a GeoTIFF DEM.');
      return;
    }
    const radius = number('dem-radius') * 1000, cell = number('dem-cell');
    const gridFile = field('datum-grid').files?.[0];
    const request = { file, center, radius, cell, override, gridFile };
    loading = true;
    tell('Preparing ' + file.name + '…');
    timer = setTimeout(() => {
      try {
        const instance = new Worker(new URL('./dem.worker.ts', import.meta.url), { type: 'module' });
        worker = instance;
        instance.onerror = event => {
          if (ticket !== version) return;
          loading = false;
          instance.terminate();
          tell(event.message || 'The DEM worker could not load the raster.', true);
          change();
        };
        instance.onmessage = async (event: MessageEvent<{ text?: string; error?: string; crs?: boolean; grid?: Grid }>) => {
          if (ticket !== version) return;
          const { text, error, grid, crs } = event.data;
          if (text) { tell(text, true); return; }
          instance.terminate();
          worker = undefined;
          if (error) {
            if (crs && /3401 requires/.test(error)) field('datum-grid-label').hidden = false;
            loading = false;
            tell(error, true);
            change();
            return;
          }
          if (!grid) return;
          try {
            if (grid.crs === 'EPSG:3401' && gridFile && gridFile !== registered) {
              await registerGrid(gridFile);
              registered = gridFile;
            }
            if (ticket !== version) return;
            read = sampler(grid);
            loaded = { center, radius, cell, crs: grid.crs };
            tell(request.file.name + ' · ' + grid.crs + ' · ' + grid.width + ' × ' + grid.height + ' cells');
          } catch (error) {
            if (ticket !== version) return;
            tell(error instanceof Error ? error.message : String(error), true);
          }
          loading = false;
          change();
        };
        instance.postMessage(request);
      } catch (error) {
        loading = false;
        tell(error instanceof Error ? error.message : String(error), true);
        change();
      }
    }, 250);
  }

  field('dem-file').onchange = () => {
    file = field('dem-file').files?.[0];
    field('dem-crs').value = '';
    refresh();
  };
  for (const id of ['ground-mode', 'dem-crs', 'datum-grid', 'dem-radius', 'dem-cell']) field(id).onchange = refresh;
  field('dem-radius').oninput = change;
  for (const id of ['takeoff-lat', 'takeoff-lon', 'takeoff-elevation', 'camera-elevation', 'vertical-offset', 'shape-z']) field(id).oninput = change;

  function state(metadata: Metadata) {
    const groundMode = mode();
    const useFileZ = field('shape-z').checked;
    const coords = cameraPosition();
    const lat = number('takeoff-lat'), lon = number('takeoff-lon');
    const terrain = groundMode === 'dem' ? read : undefined;
    const radius = number('dem-radius') * 1000;
    const displayRadius = groundMode === 'dem' && Number.isFinite(radius) && radius > 0 ? radius : null;
    const offset = number('vertical-offset');
    const verticalOffset = Number.isFinite(offset) ? offset : 0;
    const { takeoffElevation, takeoffSource, takeoffCoordinates, ...diagnostics } = resolveGround({
      groundMode, relative: numeric(metadata.RelativeAltitude), cameraPosition: coords, takeoffLat: lat, takeoffLon: lon,
      typedTakeoff: number('takeoff-elevation'), cameraOverride: number('camera-elevation'), loading, terrain,
      absoluteAltitude: numeric(metadata.AbsoluteAltitude), verticalOffset, gpsStatus: metadata.GpsStatus,
    });
    const datum = checkLrfDatum({
      status: metadata.LRFStatus, lat: numeric(metadata.LRFTargetLat), lon: numeric(metadata.LRFTargetLon),
      absoluteAltitude: numeric(metadata.LRFTargetAbsAlt), verticalOffset, terrain,
    });
    if (datum?.warning) diagnostics.warnings.push(datum.warning);
    if (groundMode === 'dem' && displayRadius === null) diagnostics.warnings.push('Enter a positive DEM window radius.');
    return {
      ...diagnostics, datum, displayRadius,
      resolve: (vertex: Vec) => resolveHeight(vertex, takeoffElevation ?? NaN, useFileZ, terrain),
      settings: { groundMode, cameraElevation: diagnostics.elevation, takeoffElevation, takeoffSource, takeoffCoordinates,
        demFile: groundMode === 'dem' ? file?.name ?? null : null, demCellSize: loaded?.cell ?? null,
        demRadius: loaded?.radius ?? null, demCrs: loaded?.crs ?? null, useShapeZ: useFileZ,
        aircraftAsl: diagnostics.elevation ?? null, groundAsl: diagnostics.groundUnderCamera ?? null,
        heightAboveGround: diagnostics.agl ?? null, cameraElevationSource: diagnostics.cameraElevationSource ?? null,
        verticalOffset, gpsStatus: metadata.GpsStatus || null, altitudeType: metadata.AltitudeType || null,
        demAtLrfTarget: datum?.demAtLrfTarget ?? null, djiLrfTargetElevation: datum?.djiLrfTargetElevation ?? null,
        datumDifference: datum?.datumDifference ?? null },
    };
  }
  function showDiagnostics(result: ReturnType<typeof state>, fallback: number,
      hidden = 0, clipped = 0) {
    const meters = (n?: number) => n === undefined ? 'Unavailable' : n.toFixed(2) + ' m';
    const source = result.cameraElevationSource;
    const rows = [
      ['A · Aircraft ASL' + (source ? ' (' + source + ')' : ''), meters(result.elevation)],
      [result.settings.groundMode === 'flat' ? 'B · Ground (flat reference)' : 'B · Ground ASL (DEM under aircraft)',
        meters(result.groundUnderCamera)],
      ['C · Height above ground (A − B)', meters(result.agl)],
      ['Flat fallback points', String(fallback)],
    ];
    if (result.datum) rows.push(
      ['DEM at LRF target', meters(result.datum.demAtLrfTarget)],
      ['DJI LRF target elevation', meters(result.datum.djiLrfTargetElevation)],
      ['Difference', meters(result.datum.datumDifference)],
    );
    const nodes = rows.flatMap(([label, value]) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = label;
      dd.textContent = value;
      return [dt, dd];
    });
    if (result.settings.groundMode === 'dem') {
      const radiusStatus = document.createElement('dt');
      radiusStatus.style.gridColumn = '1 / -1';
      radiusStatus.textContent = 'Hidden beyond radius: ' + hidden + ' features (' + clipped + ' partly)';
      nodes.push(radiusStatus);
    }
    field('ground-diagnostics').replaceChildren(...nodes);
  }

  function dispose() {
    ++version;
    clearTimeout(timer);
    worker?.terminate();
  }
  return { refresh, state, showDiagnostics, dispose };
}
