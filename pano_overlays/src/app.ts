import { EquirectangularAdapter, Viewer } from '@photo-sphere-viewer/core';
import { MarkersPlugin } from '@photo-sphere-viewer/markers-plugin';
import { angles, localFrame, calibration, signedDegrees, sphere, summarizeChecks, type Vec, rad } from './geo/core';
import { parseShapes, readShapes, sampleFeatures, type Layer } from './layers';
import { details, readMetadata, type Metadata } from './metadata';
import { limitFeature, markers, overlayLabel, project, renderFlat, trace, type Overlay } from './render';
import { gpanoHeading, imageCrop, type Crop } from './geo/pano';
import { setupGround } from './ground';
import { hasWebGL } from './graphics';
import { waitForImage } from './imageLoad';
import { originalExif, writePanoramaJpeg } from './jpeg';
import { buildExportSettings, checkExportSize, exportStem } from './exportSettings';

import { panoOverlayTemplate } from './template';

let mounted = false;

/** One instance per page. Call unmount() before mounting another root. */
export function mountPanoOverlay(root: HTMLElement): { unmount(): void } {
  if (mounted) throw new Error('Pano Overlays is already mounted. Unmount it before mounting again.');
  root.classList.add('pano-overlay');
  root.innerHTML = panoOverlayTemplate;
  const el = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#po-' + id)!;
  const input = (id: string) => el<HTMLInputElement>(id);
  const value = (id: string) => input(id).value;
  const set = (id: string, n: string | number) => { input(id).value = String(n); };
  const num = (s?: string) => s?.trim() ? Number(s) : NaN;
  const status = (message: string) => { el('status').textContent = message; };
  const message = (error: unknown) => error instanceof Error ? error.message : String(error);
  const canvas = el<HTMLCanvasElement>('canvas');
  const ctx = canvas.getContext('2d')!;
  const colors = ['#61e6cf', '#ffd471', '#ed9ddb', '#91befd'];
  const storageKey = 'pano-overlay.aircraft-profiles';
  let profiles: Record<string, number> = Object.create(null);
  let metadata: Metadata = {};
  let layers: Layer[] = [];
  let image: HTMLImageElement | undefined;
  let sourceFile: File | undefined;
  let crop: Crop | undefined;
  let cropWarning: string | undefined;
  let viewerWarning: string | undefined;
  let viewerRevision = 0;
  let viewer: Viewer | undefined;
  let webglAvailable: boolean | undefined;
  function useFlatGraphics() {
    webglAvailable = false;
    viewerWarning = '360 view needs graphics acceleration, which is off on this PC. Flat view and export still work.';
    if (new URLSearchParams(location.search).get('render') === 'software') viewerWarning += ' Turn it on in View ▸ Graphics.';
    const button = el<HTMLButtonElement>('sphere');
    button.disabled = true;
    button.title = viewerWarning;
    chooseView('flat');
  }
  let viewerReady = false;
  let view: 'sphere' | 'flat' = 'sphere';
  let overlays: Overlay[] = [];
  let featuresHiddenBeyondRadius = 0;
  let featuresClippedAtRadius = 0;
  let vertices: Vec[] = [];
  let checks: { target: Vec; x: number }[] = [];
  let pending: Vec | undefined;
  let photoWarnings: string[] = [];
  let loadTicket = 0;
  let isSample = false;
  let redrawId = 0;
  let exporting = false;
  let exportUrls: string[] = [];
  let sampleCache = new WeakMap<Layer, { spacing: number; features: Layer['features'] }>();
  const objectUrls = new Set<string>();
  const timers = new Set<number>();
  const frames = new Set<number>();
  const requests = new AbortController();
  let disposed = false;

  function createUrl(blob: Blob) {
    const url = URL.createObjectURL(blob);
    objectUrls.add(url);
    return url;
  }

  function releaseUrl(url: string) {
    if (objectUrls.delete(url)) URL.revokeObjectURL(url);
  }

  const ground = setupGround(root, cameraPosition, redraw);
  const groundState = () => ground.state(metadata);

  function cameraPosition(): [number, number] | undefined {
    const lat = num(metadata.lat), lon = num(metadata.lon);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return [lon, lat];
  }

  const baseHeading = () => gpanoHeading(metadata, input('use-gpano-heading').checked);
  function heading() {
    return signedDegrees(baseHeading() + (num(value('offset')) || 0) + Number(value('nudge')));
  }

  function showMetadata() {
    const fields = Object.keys({ ...details, ...metadata });
    el('metadata').replaceChildren(...fields.map(key => {
      const label = document.createElement('label');
      label.textContent = details[key] ?? key;
      const field = document.createElement('input');
      field.value = metadata[key] ?? '';
      field.placeholder = 'Missing';
      const cropField = /^GPano\.(FullPano|CroppedArea)/.test(key);
      field.addEventListener(cropField ? 'change' : 'input', () => {
        metadata[key] = field.value;
        if (cropField && image) {
          updateCrop(image);
          pending = undefined;
          checks = [];
          void loadSphere(image, crop!);
        }
        if (key === 'lat' || key === 'lon') ground.refresh();
        redraw();
      }, { signal: requests.signal });
      label.append(field);
      return label;
    }));
  }

  function showLayers() {
    el('layers').replaceChildren(...layers.map(layer => {
      const row = document.createElement('div');
      row.className = 'layer';
      const visible = document.createElement('input');
      visible.type = 'checkbox';
      visible.checked = layer.visible;
      visible.setAttribute('aria-label', 'Show ' + layer.name);
      visible.onchange = () => { layer.visible = visible.checked; redraw(); };
      const name = document.createElement('span');
      name.textContent = layer.name;
      const color = document.createElement('input');
      color.type = 'color';
      color.value = layer.color;
      color.setAttribute('aria-label', 'Color for ' + layer.name);
      color.oninput = () => { layer.color = color.value; redraw(); };
      row.append(visible, name, color);
      return row;
    }));
    const select = el<HTMLSelectElement>('vertex');
    select.options.length = 1;
    vertices = [];
    for (const layer of layers) for (const feature of layer.features) {
      feature.paths.forEach((path, ring) => {
        const closed = path.at(-1) === path[0] ||
          (feature.kind === 'polygon' && path.at(-1)![0] === path[0][0] && path.at(-1)![1] === path[0][1]);
        path.slice(0, closed && feature.kind === 'polygon' ? -1 : path.length).forEach((point, index) => {
          select.add(new Option(layer.name + ' / ' + feature.name + (feature.kind === 'point' ? '' :
            ' / path ' + (ring + 1) + ', vertex ' + (index + 1)), String(vertices.length)));
          vertices.push(point);
        });
      });
    }
  }

  function drawChecks(state: ReturnType<typeof groundState>) {
    const box = el('checks');
    const apply = el('apply');
    box.replaceChildren();
    apply.hidden = true;
    el('arm').textContent = pending ? 'Cancel pick' : 'Pick in panorama';
    if (pending) box.append('Click the matching feature in the panorama.');
    const origin = state.camera;
    if (!checks.length || !origin || !crop) return;
    const frame = localFrame(origin);
    const samples = checks.map(({ target, x }) => {
      const [az] = angles(frame([target[0], target[1], state.resolve(target).z]));
      return signedDegrees(calibration(az, x, crop!.fullWidth) - baseHeading());
    });
    const summary = summarizeChecks(samples);
    if (!summary) { box.append('These headings disagree too widely to average.'); return; }
    const result = document.createElement('div');
    result.textContent = 'Average offset ' + summary.mean.toFixed(2) + '°';
    if (Math.abs(summary.mean) > 3) {
      result.className = 'warning';
      result.append(' · likely compass error');
    }
    const list = document.createElement('ol');
    samples.forEach((sample, i) => {
      const item = document.createElement('li');
      item.textContent = sample.toFixed(2) + '° · residual ' + summary.residuals[i].toFixed(2) + '°';
      if (Math.abs(sample) > 3 || Math.abs(summary.residuals[i]) > 3) item.className = 'warning';
      if (Math.abs(sample) > 3) item.append(' · likely compass error');
      if (Math.abs(summary.residuals[i]) > 3) item.append(' · inconsistent');
      list.append(item);
    });
    box.append(result, list);
    apply.hidden = false;
    apply.onclick = () => { set('offset', summary.mean.toFixed(4)); set('nudge', 0); redraw(); };
  }

  function redraw() {
    if (disposed) return;
    cancelAnimationFrame(redrawId);
    redrawId = requestAnimationFrame(render);
  }

  function render() {
      const state = groundState();
      el('nudge-value').textContent = Number(value('nudge')).toFixed(1) + '°';
      drawChecks(state);
      if (!image || !crop) { ground.showDiagnostics(state, 0); return; }
      const { naturalWidth: w, naturalHeight: h } = image;
      const origin = state.camera;
      const spacing = num(value('spacing'));
      const validSpacing = spacing >= 0.1 && Number.isFinite(spacing);
      const warnings = [...photoWarnings, ...state.warnings];
      if (cropWarning) warnings.push(cropWarning);
      if (viewerWarning) warnings.push(viewerWarning);
      if (!validSpacing) warnings.push('Enter an edge spacing of at least 0.1 m.');
      overlays = [];
      featuresHiddenBeyondRadius = 0;
      featuresClippedAtRadius = 0;
      let incomplete = false;
      const coordinates = cameraPosition();
      const radiusFrame = coordinates && localFrame([...coordinates, 0]);
      const frame = origin && localFrame(origin);
      const radius = state.displayRadius;
      const canLimit = state.settings.groundMode === 'flat' || radius !== null;
      if (canLimit && radiusFrame && validSpacing && (frame || radius !== null)) {
        const bearing = heading();
        for (const layer of layers.filter(layer => layer.visible)) {
          try {
            let cache = sampleCache.get(layer);
            if (cache?.spacing !== spacing) {
              cache = { spacing, features: sampleFeatures(layer.features, spacing) };
              sampleCache.set(layer, cache);
            }
            for (const feature of cache.features) {
              const limited = limitFeature(feature, radiusFrame, radius);
              if (!limited.feature) { featuresHiddenBeyondRadius++; continue; }
              if (limited.clipped) featuresClippedAtRadius++;
              if (frame) overlays.push(project(limited.feature, layer.color, frame, bearing, crop.fullWidth, crop.fullHeight, state.resolve));
            }
          } catch (error) { incomplete = true; warnings.push(layer.name + ' · ' + message(error)); }
        }
      }
      if (view === 'flat') {
        const viewport = el('viewport');
        const scale = Math.min(viewport.clientWidth / w, viewport.clientHeight / h);
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        renderFlat(ctx, image, overlays, heading(), crop);
      }
      if (view === 'sphere' && viewerReady && viewer) {
        const configs = markers(overlays, crop);
        if (isSample) configs.push({ id: 'orientation-test', position: sphere(90, 15, 0),
          circle: 6, svgStyle: { fill: 'none', stroke: '#fff', strokeWidth: '2' }, tooltip: 'Orientation test · 90° right, 15° up' });
        try { viewer.getPlugin<MarkersPlugin>(MarkersPlugin)?.setMarkers(configs); }
        catch (error) { warnings.push('360 markers · ' + message(error)); }
      }
      ground.showDiagnostics(state, overlays.reduce((sum, overlay) => sum + overlay.fallback, 0),
        featuresHiddenBeyondRadius, featuresClippedAtRadius);
      el<HTMLButtonElement>('export-pano').disabled = !state.ready || !validSpacing || !canLimit || incomplete ||
        exporting || crop.fullWidth !== 2 * crop.fullHeight;
      status(warnings.join(' '));
  }

  function chooseView(next: typeof view) {
    view = next;
    for (const id of ['sphere', 'flat']) el(id).setAttribute('aria-pressed', String(id === next));
    el('viewer').hidden = !image || next !== 'sphere';
    el('flat-view').hidden = !image || next !== 'flat';
    viewer?.autoSize();
    redraw();
  }

  async function openPano(url: string, name: string, ticket: number, data: Metadata,
      warnings: string[], sample = false, features?: Layer['features'], file?: File) {
    if (ticket !== loadTicket) return;
    const next = new Image();
    next.src = url;
    await waitForImage(next);
    if (ticket !== loadTicket) return;
    if (image?.src.startsWith('blob:')) releaseUrl(image.src);
    image = next;
    sourceFile = file;
    metadata = data;
    input('use-gpano-heading').checked = false;
    isSample = sample;
    pending = undefined;
    checks = [];
    photoWarnings = [...warnings];
    updateCrop(next);
    if (features) {
      layers = [{ name: 'Sample GeoJSON', features, visible: true, color: colors[0] }];
      sampleCache = new WeakMap();
      set('offset', 0);
      set('nudge', 0);
      set('ground-mode', 'flat');
      set('takeoff-elevation', '');
      set('camera-elevation', '');
      set('vertical-offset', 0);
      input('shape-z').checked = false;
      showLayers();
    }
    showMetadata();
    el('empty').hidden = true;
    el('filename').textContent = name;
    el('dimensions').textContent = next.naturalWidth + ' × ' + next.naturalHeight;
    ground.refresh();
    await loadSphere(next, crop!);
  }

  function updateCrop(next: HTMLImageElement) {
    const result = imageCrop(metadata, next.naturalWidth, next.naturalHeight);
    crop = result.crop;
    cropWarning = result.warning;
  }

  async function loadSphere(next: HTMLImageElement, geometry: Crop) {
    const revision = ++viewerRevision;
    const url = next.src;
    viewer?.destroy();
    viewer = undefined;
    viewerReady = false;
    viewerWarning = undefined;
    webglAvailable ??= hasWebGL(document.createElement('canvas'));
    if (!webglAvailable) return useFlatGraphics();
    chooseView(view);
    try {
      // Explicit crop metadata keeps PSV aligned with the full virtual equirectangular canvas.
      const [az, pitch] = [(geometry.croppedX + geometry.croppedWidth / 2) / geometry.fullWidth * 360 - 180,
        90 - (geometry.croppedY + geometry.croppedHeight / 2) / geometry.fullHeight * 180];
      const instance = new Viewer({ container: el('viewer'), adapter: EquirectangularAdapter.withConfig({ useXmpData: false }),
        plugins: [MarkersPlugin.withConfig({ clickEventOnMarker: true })], navbar: ['zoom', 'fullscreen'],
        defaultYaw: az * rad, defaultPitch: pitch * rad });
      if (!instance.renderer) {
        el('viewer').replaceChildren();
        return useFlatGraphics();
      }
      viewer = instance;
      instance.addEventListener('click', event => {
        if (event.data.rightclick || instance !== viewer) return;
        const turns = signedDegrees(event.data.yaw * 180 / Math.PI) / 360;
        const x = (turns + 0.5) * geometry.fullWidth;
        const y = (0.5 - event.data.pitch / Math.PI) * geometry.fullHeight;
        if (x >= geometry.croppedX && x <= geometry.croppedX + geometry.croppedWidth &&
            y >= geometry.croppedY && y <= geometry.croppedY + geometry.croppedHeight) recordPick(x);
      });
      const w = next.naturalWidth, h = next.naturalHeight;
      let textureUrl = url;
      if (isSample) {
        // PSV's blob loader relies on image sniffing. Rasterize the SVG grid to a PNG texture.
        const raster = document.createElement('canvas');
        raster.width = w;
        raster.height = h;
        raster.getContext('2d')!.drawImage(next, 0, 0);
        const blob = await new Promise<Blob | null>(resolve => raster.toBlob(resolve));
        if (!blob) throw new Error('Could not rasterize the sample panorama.');
        if (instance !== viewer) return;
        textureUrl = createUrl(blob);
      }
      let ready: boolean;
      try {
        ready = await instance.setPanorama(textureUrl, { panoData: geometry });
      } finally {
        if (textureUrl !== url) releaseUrl(textureUrl);
      }
      if (instance !== viewer) return;
      viewerReady = ready;
      if (!viewerReady) throw new Error('Panorama did not finish loading.');
      if (isSample) {
        const test = instance.dataHelper.textureCoordsToSphericalCoords({ textureX: w * 0.75, textureY: h * (0.5 - 15 / 180) });
        const expected = sphere(90, 15, 0);
        if (Math.abs(test.yaw - expected.yaw) > 1e-8 || Math.abs(test.pitch - expected.pitch) > 1e-8) {
          viewerWarning = 'Orientation test failed. Check 360 marker alignment.';
        }
      }
      instance.autoSize();
    } catch (error) {
      if (revision !== viewerRevision) return;
      viewerWarning = '360 view unavailable · ' + message(error);
      chooseView('flat');
    }
    redraw();
  }

  function recordPick(x: number) {
    if (!pending || !image || !groundState().camera) return;
    checks.push({ target: pending, x });
    pending = undefined;
    redraw();
  }

  function canvasPosition(event: MouseEvent) {
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
  }

  canvas.onclick = event => { if (crop) recordPick(crop.croppedX + canvasPosition(event).x * crop.croppedWidth); };
  canvas.onmousemove = event => {
    if (!crop) return;
    const { x, y } = canvasPosition(event);
    const tip = el('tooltip');
    const hit = overlays.findLast(overlay => {
      trace(ctx, overlay, canvas.width / image!.naturalWidth, canvas.height / image!.naturalHeight, crop!);
      ctx.lineWidth = 9;
      return ctx.isPointInStroke(x * canvas.width, y * canvas.height) ||
        (overlay.kind !== 'line' && ctx.isPointInPath(x * canvas.width, y * canvas.height, 'evenodd'));
    });
    tip.hidden = !hit;
    if (hit) {
      const rect = el('flat-view').getBoundingClientRect();
      tip.textContent = overlayLabel(hit);
      tip.style.left = Math.min(event.clientX - rect.left + 12, rect.width - tip.offsetWidth - 5) + 'px';
      tip.style.top = Math.min(event.clientY - rect.top + 12, rect.height - tip.offsetHeight - 5) + 'px';
    }
  };
  canvas.onmouseleave = () => { el('tooltip').hidden = true; };

  input('pano').onchange = async () => {
    const file = input('pano').files?.[0];
    input('pano').value = '';
    if (!file) return;
    const ticket = ++loadTicket;
    const url = createUrl(file);
    status('Reading panorama…');
    try {
      const { values, warnings } = await readMetadata(file);
      await openPano(url, file.name, ticket, values, warnings, false, undefined, file);
    } catch (error) { if (ticket === loadTicket) status(message(error)); }
    finally { if (image?.src !== url) releaseUrl(url); }
  };

  input('shapes').onchange = async () => {
    const files = [...(input('shapes').files ?? [])];
    input('shapes').value = '';
    const errors: string[] = [];
    for (const file of files) {
      try {
        const imported = await readShapes(file);
        if (disposed) return;
        for (const layer of imported) {
          layers.push({ ...layer, visible: true, color: colors[layers.length % colors.length] });
        }
      } catch (error) { errors.push(file.name + ' · ' + message(error)); }
    }
    if (disposed) return;
    showLayers();
    redraw();
    if (errors.length) {
      const frame = requestAnimationFrame(() => {
        frames.delete(frame);
        status(errors.join(' '));
      });
      frames.add(frame);
    }
  };

  el('sample').onclick = async () => {
    const ticket = ++loadTicket;
    status('Loading sample…');
    try {
      const base = import.meta.env.BASE_URL + 'sample/';
      const read = async (file: string) => {
        const response = await fetch(base + file, { signal: requests.signal });
        if (!response.ok) throw new Error('Could not load sample ' + file);
        return response.json();
      };
      const [data, shapes] = await Promise.all([read('camera.json'), read('shapes.geojson')]);
      const fields = Object.fromEntries(Object.entries(data).map(([key, entry]) => [key, String(entry)]));
      await openPano(base + 'panorama.svg', 'Synthetic panorama', ticket, fields, [], true, parseShapes(shapes));
    } catch (error) { if (ticket === loadTicket) status(message(error)); }
  };

  el('sphere').onclick = () => chooseView('sphere');
  el('flat').onclick = () => chooseView('flat');
  for (const id of ['offset', 'spacing', 'nudge']) input(id).oninput = redraw;
  input('use-gpano-heading').onchange = redraw;
  el<HTMLSelectElement>('vertex').onchange = () => {
    const selected = value('vertex');
    if (selected === '') return;
    const [lon, lat] = vertices[Number(selected)];
    set('check-lon', lon);
    set('check-lat', lat);
  };
  el('arm').onclick = () => {
    if (pending) { pending = undefined; redraw(); return; }
    if (!image || !groundState().camera) { status('Load a panorama and complete its ground and camera settings.'); return; }
    const lon = num(value('check-lon')), lat = num(value('check-lat'));
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
      status('Enter valid target coordinates or choose a layer vertex.');
      return;
    }
    const selected = value('vertex');
    const vertex = selected === '' ? undefined : vertices[Number(selected)];
    pending = [lon, lat, vertex?.[0] === lon && vertex[1] === lat ? vertex[2] : NaN];
    redraw();
  };
  el('clear').onclick = () => { checks = []; pending = undefined; redraw(); };

  el('export-pano').onclick = async () => {
    cancelAnimationFrame(redrawId);
    render();
    const button = el<HTMLButtonElement>('export-pano');
    if (button.disabled || !image || !crop) return;
    const raster = image, geometry = crop, file = sourceFile, bearing = heading();
    const stem = exportStem(file?.name);
    const settings = buildExportSettings({
      filename: file?.name, crop: geometry,
      cameraPosition: cameraPosition(), relativeAltitude: num(metadata.RelativeAltitude),
      headingCenter: bearing, headingOffset: num(value('offset')) || 0,
      headingNudge: Number(value('nudge')), gpanoHeadingEnabled: input('use-gpano-heading').checked,
      gpanoHeadingApplied: baseHeading(), edgeSpacing: num(value('spacing')),
      ground: groundState().settings,
      displayRadius: groundState().displayRadius, featuresHiddenBeyondRadius, featuresClippedAtRadius,
      fallbackPoints: overlays.reduce((sum, overlay) => sum + overlay.fallback, 0),
      layers,
    });
    exporting = true;
    button.disabled = true;
    const result = el('export-result');
    result.textContent = 'Rendering full-resolution JPG…';
    for (const url of exportUrls) releaseUrl(url);
    exportUrls = [];
    try {
      const full = document.createElement('canvas');
      full.width = raster.naturalWidth;
      full.height = raster.naturalHeight;
      checkExportSize(full.width, full.height);
      const drawing = full.getContext('2d', { alpha: false });
      if (!drawing) throw new Error('Could not allocate the full-resolution canvas.');
      renderFlat(drawing, raster, overlays, bearing, geometry, true);
      const encoded = await new Promise<Blob | null>(resolve => full.toBlob(resolve, 'image/jpeg', 0.94));
      full.width = full.height = 0;
      if (!encoded) throw new Error('The browser could not encode the full-resolution JPG.');
      const exif = file ? originalExif(new Uint8Array(await file.arrayBuffer())) : [];
      const jpg = writePanoramaJpeg(new Uint8Array(await encoded.arrayBuffer()), geometry, bearing, exif);
      if (disposed) return;
      const outputs: [Blob, string, string][] = [
        [new Blob([jpg], { type: 'image/jpeg' }), stem + '.jpg', 'Download JPG'],
        [new Blob([JSON.stringify(settings, null, 2) + '\n'], { type: 'application/json' }), stem + '.json', 'Download JSON sidecar'],
      ];
      const links = outputs.map(([blob, name, label]) => {
        const link = document.createElement('a');
        link.href = createUrl(blob);
        exportUrls.push(link.href);
        link.download = name;
        link.textContent = label;
        return link;
      });
      result.replaceChildren(...links);
      for (const link of links) link.click();
    } catch (error) { result.textContent = message(error); }
    finally { exporting = false; redraw(); }
  };

  function profileOptions() {
    el('profiles').replaceChildren(...Object.keys(profiles).map(name => new Option(name)));
  }

  function settings(data: unknown) {
    if (!data || typeof data !== 'object' || !('profiles' in data) ||
        !data.profiles || typeof data.profiles !== 'object' || Array.isArray(data.profiles)) {
      throw new Error('Expected a JSON object with an aircraft profiles object.');
    }
    const next: Record<string, number> = Object.create(null);
    for (const [name, offset] of Object.entries(data.profiles)) {
      if (!name.trim() || typeof offset !== 'number' || !Number.isFinite(offset)) throw new Error('Invalid profile name or offset.');
      next[name] = signedDegrees(offset);
    }
    return next;
  }

  function saveProfiles(next: Record<string, number>) {
    localStorage.setItem(storageKey, JSON.stringify({ profiles: next }));
    profiles = next;
    profileOptions();
  }

  el('save-profile').onclick = () => {
    try {
      const name = value('profile').trim(), offset = num(value('offset'));
      if (!name || !Number.isFinite(offset)) throw new Error('Enter a profile name and numeric offset.');
      saveProfiles(Object.assign(Object.create(null), profiles, { [name]: signedDegrees(offset) }));
      status('Saved offset for ' + name + '.');
    } catch (error) { status(message(error)); }
  };
  el('load-profile').onclick = () => {
    const name = value('profile').trim();
    if (!Object.hasOwn(profiles, name)) { status('No saved profile with that name.'); return; }
    set('offset', profiles[name]);
    set('nudge', 0);
    redraw();
  };
  el('export-settings').onclick = () => {
    const url = createUrl(new Blob([JSON.stringify({ profiles }, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'pano-overlay-settings.json';
    link.click();
    const timer = window.setTimeout(() => {
      releaseUrl(url);
      timers.delete(timer);
    }, 1000);
    timers.add(timer);
  };
  input('import-settings').onchange = async () => {
    const file = input('import-settings').files?.[0];
    input('import-settings').value = '';
    if (!file) return;
    try {
      const imported = settings(JSON.parse(await file.text()));
      if (disposed) return;
      saveProfiles(Object.assign(Object.create(null), profiles, imported));
      status('Imported aircraft profiles.');
    } catch (error) { if (!disposed) status(message(error)); }
  };

  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) profiles = settings(JSON.parse(saved));
    if (Object.hasOwn(profiles, 'Default')) set('offset', profiles.Default);
  } catch (error) { status(message(error)); }
  profileOptions();
  showMetadata();
  redraw();
  const observer = new ResizeObserver(() => { if (image) redraw(); });
  observer.observe(el('viewport'));
  mounted = true;

  return {
    unmount() {
      if (disposed) return;
      disposed = true;
      ++loadTicket;
      ++viewerRevision;
      requests.abort();
      observer.disconnect();
      cancelAnimationFrame(redrawId);
      for (const frame of frames) cancelAnimationFrame(frame);
      for (const timer of timers) clearTimeout(timer);
      ground.dispose();
      viewer?.destroy();
      viewer = undefined;
      for (const url of objectUrls) releaseUrl(url);
      for (const node of root.querySelectorAll<HTMLElement>('*')) {
        node.onclick = node.onchange = node.oninput = node.onmousemove = node.onmouseleave = null;
      }
      root.replaceChildren();
      root.classList.remove('pano-overlay');
      mounted = false;
    },
  };
}
