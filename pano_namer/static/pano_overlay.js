// Pano Overlay tab: a second map, on the same background as the PANO PRO
// map, that shows the project's GIS layers (instead of area footprints) and
// the Smart-imported panos that can get those layers drawn onto them.
//
// Kept out of app.js on purpose. It relies on app.js globals that are shared
// across classic scripts (state, api, escapeHtml, setStatus, pickPaths, ...)
// and listens for two events app.js dispatches:
//   panopro:tab      - a tab became active ({ tab })
//   panopro:mapdata  - map data for the current project finished loading
(() => {
  const STAGED_COLOR = "#e8a33d";
  const EXPORTED_COLOR = "#4da1dc";
  const SELECTED_RING = "#b8db66";
  const MAX_MAP_LABELS = 2000;
  const MAX_FEATURE_ROWS = 500;
  const KIND_LABELS = { point: "Point", line: "Line", polygon: "Shape", text: "Label" };

  const el = (id) => document.getElementById(id);
  const dom = {
    canvas: el("po-map-canvas"),
    host: el("po-leaflet-map"),
    mapState: el("po-map-state"),
    stagedCount: el("po-staged-count"),
    exportedCount: el("po-exported-count"),
    selectedCount: el("po-selected-count"),
    layerCount: el("po-layer-count"),
    showExported: el("po-show-exported-toggle"),
    gisLabels: el("po-gis-labels-toggle"),
    recent: el("po-recent-toggle"),
    dateFrom: el("po-date-from"),
    dateTo: el("po-date-to"),
    dateClear: el("po-date-clear"),
    selectVisible: el("po-select-visible-button"),
    clearSelection: el("po-clear-selection-button"),
    resetView: el("po-reset-view-button"),
    addLayer: el("po-add-layer-button"),
    layerList: el("po-layer-list"),
    selectionList: el("po-selection-list"),
    selectedBadge: el("po-selected-badge"),
    fileInput: el("gis-file-input"),
  };
  if (!dom.host) return;

  const po = {
    active: false,
    leaf: null,
    layers: [],
    layersProjectId: null,
    layersLoading: false,
    layersError: null,
    gisVersion: 0,
    selected: new Set(),
    showExported: true,
    showLabels: true,
    dateFilter: { enabled: true, days: 7, from: "", to: "" },
    openLayers: new Set(),
    openGroups: new Set(),
  };

  // ---------------------------------------------------------------- panos

  function candidatePanos() {
    return (state.mapData?.photos || []).filter(
      (photo) => photo.is_smart && photo.projected_x != null && photo.projected_y != null,
    );
  }

  function isExported(photo) {
    return photo.upload_status === "archived";
  }

  function panoName(photo) {
    return photo.proposed_filename || baseName(photo.path);
  }

  function dateBounds() {
    const filter = po.dateFilter;
    if (!filter.enabled && !filter.from && !filter.to) return null;
    let start = filter.from ? new Date(`${filter.from}T00:00:00`) : null;
    const end = filter.to ? new Date(`${filter.to}T23:59:59.999`) : null;
    if (!start && !end && filter.enabled) {
      start = new Date();
      start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - filter.days);
    }
    return { start, end };
  }

  function visiblePanos() {
    const bounds = dateBounds();
    return candidatePanos().filter((photo) => {
      if (!po.showExported && isExported(photo)) return false;
      // Undated panos are never hidden by the date filter.
      if (bounds && photo.capture_ts) {
        const captured = new Date(photo.capture_ts);
        if (!Number.isNaN(captured.getTime())) {
          if (bounds.start && captured < bounds.start) return false;
          if (bounds.end && captured > bounds.end) return false;
        }
      }
      return true;
    });
  }

  function panoStyle(photo) {
    const selected = po.selected.has(photo.id);
    return {
      radius: selected ? 8.5 : 5.5,
      fillColor: isExported(photo) ? EXPORTED_COLOR : STAGED_COLOR,
      fillOpacity: 0.95,
      color: selected ? SELECTED_RING : "rgba(255, 255, 255, 0.86)",
      weight: selected ? 3.5 : 1.5,
    };
  }

  function pruneSelection() {
    const valid = new Set(candidatePanos().map((photo) => photo.id));
    for (const id of [...po.selected]) {
      if (!valid.has(id)) po.selected.delete(id);
    }
  }

  function toggleSelected(photoId) {
    if (po.selected.has(photoId)) po.selected.delete(photoId);
    else po.selected.add(photoId);
    refreshPanoStyles();
    renderPanels();
  }

  // ---------------------------------------------------------------- map

  function ensureMap() {
    if (po.leaf) return po.leaf;
    const map = L.map(dom.host, {
      crs: L.CRS.Simple,
      minZoom: -12,
      maxZoom: 12,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 90,
      attributionControl: false,
      zoomControl: false,
      boxZoom: false, // Shift+drag is box-select here
    });
    map.setView([0, 0], 0);
    po.leaf = {
      map,
      rasterLayer: null,
      rasterKey: null,
      // GIS layers can be tens of thousands of shapes: draw them on canvas.
      gisRenderer: L.canvas({ padding: 0.5 }),
      gisLayer: L.layerGroup().addTo(map),
      gisKey: null,
      panoLayer: L.layerGroup().addTo(map),
      panoKey: null,
      markers: {},
      fitted: false,
    };
    installBoxSelect(map);
    return po.leaf;
  }

  function installBoxSelect(map) {
    map.on("mousedown", (event) => {
      if (!event.originalEvent?.shiftKey) return;
      event.originalEvent.preventDefault();
      map.dragging.disable();
      const start = event.latlng;
      let last = start;
      const box = L.rectangle(L.latLngBounds(start, start), {
        color: SELECTED_RING,
        weight: 1.5,
        dashArray: "5 4",
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(map);
      const onMove = (moveEvent) => {
        last = moveEvent.latlng;
        box.setBounds(L.latLngBounds(start, last));
      };
      const finish = () => {
        map.off("mousemove", onMove);
        map.dragging.enable();
        map.removeLayer(box);
        const bounds = L.latLngBounds(start, last);
        let added = 0;
        for (const photo of visiblePanos()) {
          if (bounds.contains([photo.projected_y, photo.projected_x]) && !po.selected.has(photo.id)) {
            po.selected.add(photo.id);
            added += 1;
          }
        }
        refreshPanoStyles();
        renderPanels();
        if (added) setStatus(`Selected ${added} more pano${added === 1 ? "" : "s"}.`);
      };
      map.on("mousemove", onMove);
      // Released anywhere, even outside the map.
      document.addEventListener("mouseup", finish, { once: true });
    });
  }

  function setMapState(title, detail = "", kind = "") {
    if (!title) {
      dom.mapState.hidden = true;
      dom.mapState.innerHTML = "";
      return;
    }
    dom.mapState.hidden = false;
    dom.mapState.innerHTML = `
      <div class="map-state-card ${kind === "error" ? "error" : ""}">
        <strong>${escapeHtml(title)}</strong>
        ${detail ? `<span>${escapeHtml(detail)}</span>` : ""}
      </div>`;
  }

  function syncRaster(leaf) {
    const overlay = activeMapOverlay();
    const usable = overlay?.bounds && (overlay.tile_url || overlay.image_url);
    const key = usable
      ? `${overlay.id}|${overlay.tile_url || overlay.image_url}|${JSON.stringify(overlay.bounds)}`
      : null;
    if (leaf.rasterKey === key) return;
    leaf.rasterKey = key;
    if (leaf.rasterLayer) {
      leaf.map.removeLayer(leaf.rasterLayer);
      leaf.rasterLayer = null;
    }
    if (!usable) return;
    leaf.rasterLayer = createOverlayRasterLayer(overlay).addTo(leaf.map);
    leaf.rasterLayer.bringToBack();
  }

  function labelAnchor(geometry) {
    const coords = geometry.coordinates;
    switch (geometry.type) {
      case "Point":
        return coords;
      case "MultiPoint":
        return coords[0];
      case "LineString":
        return coords[Math.floor(coords.length / 2)];
      case "MultiLineString":
        return coords[0][Math.floor(coords[0].length / 2)];
      case "Polygon":
      case "MultiPolygon": {
        const ring = geometry.type === "Polygon" ? coords[0] : coords[0][0];
        const points = ring.slice(0, -1);
        const x = points.reduce((sum, point) => sum + point[0], 0) / points.length;
        const y = points.reduce((sum, point) => sum + point[1], 0) / points.length;
        return [x, y];
      }
      default:
        return null;
    }
  }

  function labelMarker(point, text, color) {
    return L.marker([point[1], point[0]], {
      icon: L.divIcon({
        className: "po-gis-label",
        html: `<span style="color:${escapeHtml(color)}">${escapeHtml(text)}</span>`,
        iconSize: null,
      }),
      interactive: false,
      keyboard: false,
    });
  }

  function syncGis(leaf) {
    const key = `${po.gisVersion}|${po.showLabels}`;
    if (leaf.gisKey === key) return;
    leaf.gisKey = key;
    leaf.gisLayer.clearLayers();
    let labels = 0;
    let labelsCapped = false;
    const toLatLng = (coords) => L.latLng(coords[1], coords[0]);
    for (const layer of po.layers) {
      if (!layer.visible) continue;
      const color = layer.display_color;
      for (const feature of layer.features) {
        if (!feature.visible) continue;
        const wantsLabel = po.showLabels && feature.name;
        if (feature.kind !== "text") {
          L.geoJSON(feature.geometry, {
            coordsToLatLng: toLatLng,
            // Constructor-level options reach each vector; style() does not
            // carry the renderer.
            renderer: leaf.gisRenderer,
            interactive: false,
            style: () => ({
              color,
              weight: 2,
              opacity: 0.95,
              fillColor: color,
              fillOpacity: feature.kind === "polygon" ? 0.08 : 0,
            }),
            pointToLayer: (_geo, latlng) => L.circleMarker(latlng, {
              renderer: leaf.gisRenderer,
              radius: 4,
              color,
              weight: 1.5,
              fillColor: color,
              fillOpacity: 0.9,
              interactive: false,
            }),
          }).addTo(leaf.gisLayer);
        }
        if (feature.kind === "text" || wantsLabel) {
          if (!po.showLabels) continue;
          if (labels >= MAX_MAP_LABELS) {
            labelsCapped = true;
            continue;
          }
          const anchor = labelAnchor(feature.geometry);
          if (anchor && feature.name) {
            labelMarker(anchor, feature.name, color).addTo(leaf.gisLayer);
            labels += 1;
          }
        }
      }
    }
    if (labelsCapped) {
      setStatus(`Showing the first ${MAX_MAP_LABELS.toLocaleString()} GIS labels on the map. Turn off pieces you don't need to see the rest.`);
    }
  }

  function syncPanos(leaf) {
    const key = [
      state.mapDataVersion,
      po.showExported,
      po.dateFilter.enabled,
      po.dateFilter.from,
      po.dateFilter.to,
    ].join("|");
    if (leaf.panoKey === key) return;
    leaf.panoKey = key;
    leaf.panoLayer.clearLayers();
    leaf.markers = {};
    for (const photo of visiblePanos()) {
      const marker = L.circleMarker([photo.projected_y, photo.projected_x], panoStyle(photo));
      const date = photo.capture_ts ? fmtDate(photo.capture_ts) : "Undated";
      marker.bindTooltip(
        `${escapeHtml(panoName(photo))}<br><small>${escapeHtml(date)} · ${isExported(photo) ? "Exported" : "Staged"}</small>`,
        { direction: "right", offset: [9, 0], className: "map-photo-tooltip" },
      );
      marker.on("click", (event) => {
        if (event.originalEvent?.shiftKey) return; // part of a box-select
        toggleSelected(photo.id);
      });
      marker.addTo(leaf.panoLayer);
      leaf.markers[photo.id] = { marker, photo };
    }
  }

  function refreshPanoStyles() {
    if (!po.leaf) return;
    for (const entry of Object.values(po.leaf.markers)) {
      const style = panoStyle(entry.photo);
      entry.marker.setStyle(style);
      entry.marker.setRadius(style.radius);
      if (po.selected.has(entry.photo.id)) entry.marker.bringToFront();
    }
  }

  function contentBounds(includePanos = true) {
    const boxes = [];
    const overlay = activeMapOverlay();
    if (overlay?.bounds) boxes.push(overlay.bounds);
    for (const layer of po.layers) {
      if (layer.visible && layer.bbox) boxes.push(layer.bbox);
    }
    if (includePanos) {
      for (const photo of visiblePanos()) {
        boxes.push([photo.projected_x, photo.projected_y, photo.projected_x, photo.projected_y]);
      }
    }
    if (!boxes.length) return null;
    return [
      Math.min(...boxes.map((box) => box[0])),
      Math.min(...boxes.map((box) => box[1])),
      Math.max(...boxes.map((box) => box[2])),
      Math.max(...boxes.map((box) => box[3])),
    ];
  }

  function fitTo(bbox) {
    if (!po.leaf || !bbox) return false;
    const size = po.leaf.map.getSize();
    if (!size.x || !size.y) return false;
    const [x1, y1, x2, y2] = bbox;
    const pad = Math.max(x2 - x1, y2 - y1, 40) * 0.08;
    po.leaf.map.fitBounds(L.latLngBounds([y1 - pad, x1 - pad], [y2 + pad, x2 + pad]), { animate: false });
    return true;
  }

  function renderMap() {
    if (!state.currentProjectId) {
      setMapState("No template selected", "Create or select a template first.");
      return;
    }
    if (state.mapDataLoading && !state.mapData) {
      setMapState("Loading map data", "Preparing panos and GIS layers.");
      return;
    }
    if (!state.mapData) {
      setMapState("Map data failed to load", state.mapDataError || "Refresh the project and try again.", "error");
      return;
    }
    const leaf = ensureMap();
    leaf.map.invalidateSize({ animate: false });
    syncRaster(leaf);
    syncGis(leaf);
    syncPanos(leaf);
    const bounds = contentBounds();
    if (!bounds) {
      setMapState(
        "Nothing to show yet",
        "Smart Import panos or add a GIS layer to start.",
      );
      return;
    }
    setMapState("");
    if (!leaf.fitted) leaf.fitted = fitTo(bounds);
  }

  // ---------------------------------------------------------------- panels

  function groupsFor(layer) {
    const groups = new Map();
    for (const feature of layer.features) {
      const key = feature.group || "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(feature);
    }
    return groups;
  }

  function checkState(features) {
    const on = features.filter((feature) => feature.visible).length;
    return { checked: on === features.length, indeterminate: on > 0 && on < features.length };
  }

  function featureLabel(feature) {
    return feature.name || `${KIND_LABELS[feature.kind] || "Feature"} ${feature.position + 1}`;
  }

  function featureRows(layer, features) {
    const shown = features.slice(0, MAX_FEATURE_ROWS);
    const rows = shown.map((feature) => `
      <label class="po-feature-row">
        <input type="checkbox" data-po-action="toggle-feature" data-layer-id="${layer.id}" data-feature-id="${feature.id}" ${feature.visible ? "checked" : ""}>
        <span class="po-kind po-kind-${escapeHtml(feature.kind)}" aria-hidden="true"></span>
        <span class="po-feature-name">${escapeHtml(featureLabel(feature))}</span>
      </label>`);
    if (features.length > shown.length) {
      rows.push(`<p class="po-help">Showing the first ${MAX_FEATURE_ROWS} of ${features.length.toLocaleString()}. Use the group checkbox for the rest.</p>`);
    }
    return rows.join("");
  }

  function layerBody(layer) {
    const groups = groupsFor(layer);
    if (groups.size === 1 && groups.has("")) {
      return `<div class="po-feature-list">${featureRows(layer, groups.get(""))}</div>`;
    }
    return [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }))
      .map(([group, features]) => {
        const groupKey = `${layer.id}|${group}`;
        const open = po.openGroups.has(groupKey);
        const check = checkState(features);
        return `
          <div class="po-group">
            <div class="po-group-row">
              <input type="checkbox" data-po-action="toggle-group" data-layer-id="${layer.id}" data-group="${escapeHtml(group)}" ${check.checked ? "checked" : ""} ${check.indeterminate ? "data-indeterminate=\"1\"" : ""}>
              <button type="button" class="po-expander" data-po-action="expand-group" data-group-key="${escapeHtml(groupKey)}" aria-expanded="${open}">
                <span class="po-caret">${open ? "▾" : "▸"}</span>${escapeHtml(group || "Ungrouped")}
              </button>
              <span class="po-count">${features.length.toLocaleString()}</span>
            </div>
            ${open ? `<div class="po-feature-list">${featureRows(layer, features)}</div>` : ""}
          </div>`;
      })
      .join("");
  }

  function renderLayerList() {
    if (!state.currentProjectId) {
      dom.layerList.innerHTML = `<p class="po-empty">Select a template to manage its GIS layers.</p>`;
      return;
    }
    if (po.layersLoading && !po.layers.length) {
      dom.layerList.innerHTML = `<p class="po-empty">Loading GIS layers…</p>`;
      return;
    }
    if (po.layersError) {
      dom.layerList.innerHTML = `<p class="po-empty po-error">${escapeHtml(po.layersError)}</p>`;
      return;
    }
    if (!po.layers.length) {
      dom.layerList.innerHTML = `<p class="po-empty">No GIS layers yet. Add one to draw it on the map.</p>`;
      return;
    }
    dom.layerList.innerHTML = po.layers.map((layer) => {
      const open = po.openLayers.has(layer.id);
      const visibleCount = layer.features.filter((feature) => feature.visible).length;
      const meta = `${layer.source_format.toUpperCase()} · ${visibleCount.toLocaleString()}/${layer.feature_count.toLocaleString()} on`;
      return `
        <div class="po-layer${layer.visible ? "" : " is-hidden"}" data-layer-id="${layer.id}">
          <div class="po-layer-row">
            <input type="checkbox" title="Show or hide this layer" data-po-action="toggle-layer" data-layer-id="${layer.id}" ${layer.visible ? "checked" : ""}>
            <input type="color" title="Layer color" value="${escapeHtml(layer.display_color)}" data-po-action="color-layer" data-layer-id="${layer.id}">
            <button type="button" class="po-expander po-layer-name" data-po-action="expand-layer" data-layer-id="${layer.id}" aria-expanded="${open}" title="${escapeHtml(layer.original_path)}">
              <span class="po-caret">${open ? "▾" : "▸"}</span>${escapeHtml(layer.name)}
            </button>
          </div>
          <div class="po-layer-meta">
            <span>${escapeHtml(meta)}</span>
            <span class="po-layer-actions">
              <button type="button" class="link-button" data-po-action="zoom-layer" data-layer-id="${layer.id}">Zoom</button>
              <button type="button" class="link-button" data-po-action="rename-layer" data-layer-id="${layer.id}">Rename</button>
              <button type="button" class="link-button danger-link" data-po-action="delete-layer" data-layer-id="${layer.id}">Delete</button>
            </span>
          </div>
          ${layer.crs_assumed ? `<p class="po-warning">No coordinate system in the file; assumed ${escapeHtml(layer.source_crs)}. Check it lines up.</p>` : ""}
          ${layer.skipped_count ? `<p class="po-help">${layer.skipped_count.toLocaleString()} item${layer.skipped_count === 1 ? "" : "s"} in the file had nothing drawable and were skipped.</p>` : ""}
          ${open ? `<div class="po-layer-body">${layerBody(layer)}</div>` : ""}
        </div>`;
    }).join("");
    for (const box of dom.layerList.querySelectorAll("[data-indeterminate]")) {
      box.indeterminate = true;
    }
  }

  function renderSelectionList() {
    const byId = new Map(candidatePanos().map((photo) => [photo.id, photo]));
    const selected = [...po.selected].map((id) => byId.get(id)).filter(Boolean);
    selected.sort((a, b) => String(b.capture_ts || "").localeCompare(String(a.capture_ts || "")));
    dom.selectedBadge.textContent = String(selected.length);
    if (!selected.length) {
      dom.selectionList.innerHTML = `<p class="po-empty">Click panos on the map, or Shift+drag a box, to pick the ones that get overlays.</p>`;
      return;
    }
    dom.selectionList.innerHTML = selected.map((photo) => `
      <div class="po-selection-row">
        <button type="button" class="po-selection-name" data-po-action="focus-pano" data-photo-id="${photo.id}" title="Show on map">
          <i class="legend-dot ${isExported(photo) ? "processed" : "po-staged"}"></i>${escapeHtml(panoName(photo))}
        </button>
        <span class="po-selection-date">${escapeHtml(photo.capture_ts ? fmtDate(photo.capture_ts) : "Undated")}</span>
        <button type="button" class="po-remove" data-po-action="unselect-pano" data-photo-id="${photo.id}" aria-label="Remove from selection">×</button>
      </div>`).join("");
  }

  function renderCounts() {
    const panos = candidatePanos();
    const exported = panos.filter(isExported).length;
    dom.stagedCount.textContent = String(panos.length - exported);
    dom.exportedCount.textContent = String(exported);
    dom.selectedCount.textContent = String(po.selected.size);
    dom.layerCount.textContent = String(po.layers.length);
  }

  function renderPanels() {
    renderCounts();
    renderLayerList();
    renderSelectionList();
  }

  function render() {
    renderPanels();
    if (po.active) renderMap();
  }

  // ---------------------------------------------------------------- data

  async function loadLayers() {
    const projectId = state.currentProjectId;
    po.layersProjectId = projectId;
    po.layersError = null;
    if (!projectId) {
      po.layers = [];
      po.gisVersion += 1;
      render();
      return;
    }
    po.layersLoading = true;
    renderPanels();
    try {
      const layers = await api(`/api/projects/${projectId}/gis-layers`, { timeoutMs: 60000 });
      if (state.currentProjectId !== projectId) return;
      po.layers = layers;
    } catch (error) {
      if (state.currentProjectId !== projectId) return;
      po.layers = [];
      po.layersError = `GIS layers failed to load: ${error.message}`;
    } finally {
      if (state.currentProjectId === projectId) {
        po.layersLoading = false;
        po.gisVersion += 1;
        render();
      }
    }
  }

  function replaceLayer(updated) {
    po.layers = po.layers.map((layer) => (layer.id === updated.id ? updated : layer));
    po.gisVersion += 1;
    render();
  }

  function findLayer(layerId) {
    return po.layers.find((layer) => layer.id === layerId) || null;
  }

  async function addLayers() {
    if (!requireCurrentProject("add a GIS layer")) return;
    const projectId = state.currentProjectId;
    const added = [];
    const failed = [];
    if (usingDesktopBridge()) {
      const paths = await pickPaths("gis");
      if (!paths.length) return;
      await withBusy("Importing GIS layers…", "Reading features and converting coordinates.", async () => {
        for (const path of paths) {
          try {
            added.push(await api(`/api/projects/${projectId}/gis-layers`, {
              method: "POST",
              body: JSON.stringify({ source_path: path }),
              timeoutMs: 0,
            }));
          } catch (error) {
            failed.push(`${baseName(path)}: ${error.message}`);
          }
        }
      });
    } else {
      const files = await chooseBrowserFiles(dom.fileInput);
      if (!files.length) return;
      await withBusy("Importing GIS layers…", "Reading features and converting coordinates.", async () => {
        for (const file of files) {
          const formData = new FormData();
          formData.append("file", file, file.name);
          try {
            added.push(await api(`/api/projects/${projectId}/gis-layers/upload`, {
              method: "POST",
              body: formData,
              timeoutMs: 0,
            }));
          } catch (error) {
            failed.push(`${file.name}: ${error.message}`);
          }
        }
      });
    }
    if (state.currentProjectId !== projectId) return;
    if (added.length) {
      po.layers = [...po.layers, ...added];
      po.gisVersion += 1;
      render();
      if (po.active && added.length === 1) fitTo(added[0].bbox);
    }
    if (failed.length) {
      setStatus(`Could not import ${failed.join(" | ")}`, true);
    } else if (added.length) {
      setStatus(added.length === 1
        ? `Added GIS layer "${added[0].name}" (${added[0].feature_count.toLocaleString()} features).`
        : `Added ${added.length} GIS layers.`);
    }
  }

  async function patchLayer(layerId, body) {
    const updated = await api(`/api/projects/${state.currentProjectId}/gis-layers/${layerId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    replaceLayer(updated);
    return updated;
  }

  async function setFeatureVisibility(layerId, featureIds, visible) {
    const updated = await api(
      `/api/projects/${state.currentProjectId}/gis-layers/${layerId}/features/visibility`,
      { method: "PUT", body: JSON.stringify({ feature_ids: featureIds, visible }) },
    );
    replaceLayer(updated);
  }

  async function renameLayer(layerId) {
    const layer = findLayer(layerId);
    if (!layer) return;
    const name = await showTextModal({
      title: "Rename GIS Layer",
      description: "The name shown in the layer list.",
      primaryLabel: "Rename Layer",
      textLabel: "Layer name",
      textValue: layer.name,
      textPlaceholder: "Layer name",
    });
    const trimmed = (name || "").trim();
    if (!trimmed || trimmed === layer.name) return;
    await patchLayer(layerId, { name: trimmed });
    setStatus(`Renamed GIS layer to "${trimmed}".`);
  }

  async function deleteLayer(layerId) {
    const layer = findLayer(layerId);
    if (!layer) return;
    const accepted = await showDecisionModal({
      title: "Delete GIS Layer",
      description: `Remove "${layer.name}" from this template? Its file stays on disk; panos already exported keep their overlays.`,
      primaryLabel: "Delete Layer",
      danger: true,
    });
    if (!accepted) return;
    await api(`/api/projects/${state.currentProjectId}/gis-layers/${layerId}`, { method: "DELETE" });
    po.layers = po.layers.filter((item) => item.id !== layerId);
    po.openLayers.delete(layerId);
    po.gisVersion += 1;
    render();
    setStatus(`Deleted GIS layer "${layer.name}".`);
  }

  // ---------------------------------------------------------------- events

  async function handleLayerAction(event) {
    const target = event.target.closest("[data-po-action]");
    if (!target || !dom.layerList.contains(target)) return;
    const action = target.dataset.poAction;
    const isChange = event.type === "change";
    // Checkboxes/colors act on change; buttons act on click.
    if (isChange !== (target.tagName === "INPUT")) return;
    const layerId = Number(target.dataset.layerId) || null;
    try {
      if (action === "toggle-layer") {
        await patchLayer(layerId, { visible: target.checked });
      } else if (action === "color-layer") {
        await patchLayer(layerId, { display_color: target.value });
      } else if (action === "toggle-group") {
        const layer = findLayer(layerId);
        const ids = layer.features
          .filter((feature) => (feature.group || "") === target.dataset.group)
          .map((feature) => feature.id);
        await setFeatureVisibility(layerId, ids, target.checked);
      } else if (action === "toggle-feature") {
        await setFeatureVisibility(layerId, [Number(target.dataset.featureId)], target.checked);
      } else if (action === "expand-layer") {
        if (po.openLayers.has(layerId)) po.openLayers.delete(layerId);
        else po.openLayers.add(layerId);
        renderLayerList();
      } else if (action === "expand-group") {
        const key = target.dataset.groupKey;
        if (po.openGroups.has(key)) po.openGroups.delete(key);
        else po.openGroups.add(key);
        renderLayerList();
      } else if (action === "zoom-layer") {
        fitTo(findLayer(layerId)?.bbox);
      } else if (action === "rename-layer") {
        await renameLayer(layerId);
      } else if (action === "delete-layer") {
        await deleteLayer(layerId);
      }
    } catch (error) {
      setStatus(error.message, true);
      loadLayers(); // resync the checkboxes with what the server has
    }
  }

  function handleSelectionAction(event) {
    const target = event.target.closest("[data-po-action]");
    if (!target) return;
    const photoId = Number(target.dataset.photoId);
    if (target.dataset.poAction === "unselect-pano") {
      po.selected.delete(photoId);
      refreshPanoStyles();
      renderPanels();
    } else if (target.dataset.poAction === "focus-pano") {
      const photo = candidatePanos().find((item) => item.id === photoId);
      if (photo && po.leaf) {
        po.leaf.map.setView([photo.projected_y, photo.projected_x], Math.max(po.leaf.map.getZoom(), 2));
        po.leaf.markers[photoId]?.marker.openTooltip();
      }
    }
  }

  function syncDateInputs() {
    const explicit = Boolean(po.dateFilter.from || po.dateFilter.to);
    dom.recent.disabled = explicit;
  }

  function applyFilterChange() {
    syncDateInputs();
    render();
  }

  dom.layerList.addEventListener("click", handleLayerAction);
  dom.layerList.addEventListener("change", handleLayerAction);
  dom.selectionList.addEventListener("click", handleSelectionAction);
  dom.addLayer.addEventListener("click", () => {
    addLayers().catch((error) => setStatus(error.message, true));
  });
  dom.showExported.addEventListener("change", () => {
    po.showExported = dom.showExported.checked;
    applyFilterChange();
  });
  dom.gisLabels.addEventListener("change", () => {
    po.showLabels = dom.gisLabels.checked;
    render();
  });
  dom.recent.addEventListener("change", () => {
    po.dateFilter.enabled = dom.recent.checked;
    applyFilterChange();
  });
  dom.dateFrom.addEventListener("change", () => {
    po.dateFilter.from = dom.dateFrom.value;
    applyFilterChange();
  });
  dom.dateTo.addEventListener("change", () => {
    po.dateFilter.to = dom.dateTo.value;
    applyFilterChange();
  });
  dom.dateClear.addEventListener("click", () => {
    po.dateFilter.from = "";
    po.dateFilter.to = "";
    dom.dateFrom.value = "";
    dom.dateTo.value = "";
    applyFilterChange();
  });
  dom.selectVisible.addEventListener("click", () => {
    const panos = visiblePanos();
    for (const photo of panos) po.selected.add(photo.id);
    refreshPanoStyles();
    renderPanels();
    setStatus(`Selected ${panos.length} visible pano${panos.length === 1 ? "" : "s"}.`);
  });
  dom.clearSelection.addEventListener("click", () => {
    po.selected.clear();
    refreshPanoStyles();
    renderPanels();
  });
  dom.resetView.addEventListener("click", () => {
    if (po.leaf) po.leaf.fitted = fitTo(contentBounds());
  });

  document.addEventListener("panopro:tab", (event) => {
    po.active = event.detail?.tab === "pano-overlay";
    if (!po.active) return;
    if (po.layersProjectId !== state.currentProjectId) loadLayers();
    // The map is created/sized only while its panel is visible.
    window.requestAnimationFrame(() => render());
  });

  document.addEventListener("panopro:mapdata", () => {
    if (po.layersProjectId !== state.currentProjectId) {
      po.selected.clear();
      po.openLayers.clear();
      po.openGroups.clear();
      if (po.leaf) po.leaf.fitted = false;
      loadLayers();
      return;
    }
    pruneSelection();
    render();
  });

  syncDateInputs();

  // Exposed for the overlay preview/export steps and for debugging.
  window.PanoOverlay = {
    selectedPhotoIds: () => [...po.selected],
    layers: () => po.layers,
    reloadLayers: loadLayers,
  };
})();
