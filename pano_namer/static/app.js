const state = {
  appInfo: null,
  projects: [],
  currentProjectId: null,
  archiveFolders: [],
  archivePhotos: [],
  collections: [],
  collectionDetail: null,
  tags: [],
  savedFilters: [],
  duplicatePairs: [],
  auditEvents: [],
  areas: [],
  photos: [],
  overlay: null,
  overlays: [],
  runs: [],
  mapData: null,
  mapDataSerialized: null,
  selectedOverlayId: null,
  overlayHidden: false,
  overlayMenuOpen: false,
  mapDataLoading: false,
  mapDataError: null,
  mapDataRequestKey: null,
  hoveredPhotoId: null,
  selectedPhotoId: null,
  mapAreaDraftPhotoId: null,
  mapAreaDraftId: null,
  mapAreaMenuOpen: false,
  mapDetailInfoOpen: false,
  pendingAreaMenuPhotoId: null,
  pendingAreaMenuScope: null,
  selectedPhotoIds: new Set(),
  collapsedProcessedGroups: new Set(),
  seenProcessedGroups: new Set(),
  leaflet: null,
  mapDataVersion: 0,
  cloudPanos: [],
  cloudPanosVersion: 0,
  cloudPanosLoading: false,
  cloudPanosError: null,
  showCloudPanos: false,
  sharedNamingSettings: null,
  smartSettings: null,
  smartBusy: false,
  areaSyncInFlight: false,
  areaSyncRefreshing: false,
  collectionMapTransform: null,
  busyDepth: 0,
  suppressHover: false,
  openCustomSelectId: null,
  currentArchiveFolderId: null,
  currentCollectionId: null,
  viewerPayload: null,
  viewerContext: { source: "viewer", collectionId: null },
  // Photo Sphere Viewer handles (lazily mounted), and a pending click-to-place
  // request armed by Add Annotation/Issue/Hotspot until the next pano click.
  viewer360: { viewer: null, collection: null },
  placementMode: null,
  pendingView: {
    sortBy: "date_desc",
    search: "",
    showOriginal: true,
    showDate: true,
    showProposed: true,
  },
  mapVisibility: {
    showProcessed: false,
  },
  // Recent-only map filter (issue #33): by default hide panos older than
  // `days` days. From/To override the rolling window with an explicit range.
  mapDateFilter: {
    enabled: true,
    days: 7,
    from: "",
    to: "",
  },
  mapLabels: {
    enabled: false,
    showOriginal: false,
    showProposed: true,
  },
  drawArea: {
    active: false,
    points: [],
    name: "",
    color: "#175c4c",
  },
  // Map area geometry editor (issue #29). `picking` waits for an area click;
  // once editing, `rings` holds the editable exterior rings as {x,y} points.
  areaEdit: {
    active: false,
    picking: false,
    areaId: null,
    name: "",
    color: "#175c4c",
    rings: [],
    selected: null,
  },
  bridge: null,
  modalResolver: null,
};

const DEG2RAD = Math.PI / 180;
const TWO_PI = Math.PI * 2;

const elements = {
  projectForm: document.getElementById("project-form"),
  projectName: document.getElementById("project-name"),
  projectSelect: document.getElementById("project-select"),
  refreshButton: document.getElementById("refresh-button"),
  deleteProjectButton: document.getElementById("delete-project-button"),
  overlayImportButton: document.getElementById("overlay-import-button"),
  overlayWorkspace: document.getElementById("overlay-workspace"),
  overlayLibraryCard: document.getElementById("overlay-library-card"),
  overlayCardTitle: document.getElementById("overlay-card-title"),
  overlayCardNote: document.getElementById("overlay-card-note"),
  overlayCardStatus: document.getElementById("overlay-card-status"),
  overlayTable: document.getElementById("overlay-table"),
  renameButton: document.getElementById("rename-button"),
  rollbackButton: document.getElementById("rollback-button"),
  sharedNamingEnabled: document.getElementById("shared-naming-enabled"),
  sharedNamingUrl: document.getElementById("shared-naming-url"),
  sharedNamingKey: document.getElementById("shared-naming-key"),
  sharedNamingComputer: document.getElementById("shared-naming-computer"),
  sharedNamingSaveButton: document.getElementById("shared-naming-save-button"),
  sharedNamingTestButton: document.getElementById("shared-naming-test-button"),
  sharedNamingStatus: document.getElementById("shared-naming-status"),
  sharedNamingBackfillButton: document.getElementById("shared-naming-backfill-button"),
  sharedNamingBackfillResult: document.getElementById("shared-naming-backfill-result"),
  sharedNamingSyncAreas: document.getElementById("shared-naming-sync-areas"),
  areaSyncNowButton: document.getElementById("area-sync-now-button"),
  areaSyncResult: document.getElementById("area-sync-result"),
  modeToggleButton: document.getElementById("mode-toggle-button"),
  smartActionbar: document.getElementById("smart-actionbar"),
  smartImportButton: document.getElementById("smart-import-button"),
  smartExportButton: document.getElementById("smart-export-button"),
  reviewEyebrow: document.getElementById("review-eyebrow"),
  reviewTitle: document.getElementById("review-title"),
  reviewDescription: document.getElementById("review-description"),
  smartImportBase: document.getElementById("smart-import-base"),
  smartArchiveBase: document.getElementById("smart-archive-base"),
  smartIgnoreFolders: document.getElementById("smart-ignore-folders"),
  smartFtpHost: document.getElementById("smart-ftp-host"),
  smartFtpPort: document.getElementById("smart-ftp-port"),
  smartFtpUsername: document.getElementById("smart-ftp-username"),
  smartFtpPassword: document.getElementById("smart-ftp-password"),
  smartFtpRemotePath: document.getElementById("smart-ftp-remote-path"),
  smartFtpProtocol: document.getElementById("smart-ftp-protocol"),
  smartFtpEnabled: document.getElementById("smart-ftp-enabled"),
  smartSettingsSaveButton: document.getElementById("smart-settings-save-button"),
  smartFtpTestButton: document.getElementById("smart-ftp-test-button"),
  smartSettingsStatus: document.getElementById("smart-settings-status"),
  smartProgressModal: document.getElementById("smart-progress-modal"),
  smartProgressTitle: document.getElementById("smart-progress-title"),
  smartProgressSummary: document.getElementById("smart-progress-summary"),
  smartProgressSteps: document.getElementById("smart-progress-steps"),
  smartProgressLive: document.getElementById("smart-progress-live"),
  smartProgressLiveText: document.getElementById("smart-progress-live-text"),
  smartProgressCloseButton: document.getElementById("smart-progress-close-button"),
  appVersionBadge: document.getElementById("app-version-badge"),
  statusPill: document.getElementById("status-pill"),
  tabs: [...document.querySelectorAll(".tab")],
  panels: [...document.querySelectorAll(".panel")],
  areasTable: document.getElementById("areas-table"),
  addAreaButton: document.getElementById("add-area-button"),
  addBlankAreaButton: document.getElementById("add-blank-area-button"),
  areaFileInput: document.getElementById("area-file-input"),
  overlayFileInput: document.getElementById("overlay-file-input"),
  photoFileInput: document.getElementById("photo-file-input"),
  photoFolderInput: document.getElementById("photo-folder-input"),
  photosTable: document.getElementById("photos-table"),
  completedTree: document.getElementById("completed-tree"),
  completedMeta: document.getElementById("completed-meta"),
  cloudRefreshButton: document.getElementById("cloud-refresh-button"),
  mapShowCloudToggle: document.getElementById("map-show-cloud-toggle"),
  pendingCount: document.getElementById("pending-count"),
  pendingGuidance: document.getElementById("pending-guidance"),
  pendingTotalCount: document.getElementById("pending-total-count"),
  pendingReadyCount: document.getElementById("pending-ready-count"),
  pendingAttentionCount: document.getElementById("pending-attention-count"),
  pendingNearestCount: document.getElementById("pending-nearest-count"),
  pendingMetadataCount: document.getElementById("pending-metadata-count"),
  photosHeaderRow: document.getElementById("photos-header-row"),
  importPhotosButton: document.getElementById("import-photos-button"),
  importFolderButton: document.getElementById("import-folder-button"),
  selectAllPendingButton: document.getElementById("select-all-pending-button"),
  removeSelectedPendingButton: document.getElementById("remove-selected-pending-button"),
  selectAllProcessedButton: document.getElementById("select-all-processed-button"),
  removeSelectedProcessedButton: document.getElementById("remove-selected-processed-button"),
  archiveFolderName: document.getElementById("archive-folder-name"),
  createArchiveFolderButton: document.getElementById("create-archive-folder-button"),
  archiveSelectedButton: document.getElementById("archive-selected-button"),
  archiveFoldersList: document.getElementById("archive-folders-list"),
  archivePhotosTable: document.getElementById("archive-photos-table"),
  collectionName: document.getElementById("collection-name"),
  createCollectionButton: document.getElementById("create-collection-button"),
  addSelectedToCollectionButton: document.getElementById("add-selected-to-collection-button"),
  exportCollectionCsvButton: document.getElementById("export-collection-csv-button"),
  exportCollectionPdfButton: document.getElementById("export-collection-pdf-button"),
  collectionsList: document.getElementById("collections-list"),
  collectionMapSvg: document.getElementById("collection-map-svg"),
  collectionPhotosTable: document.getElementById("collection-photos-table"),
  viewer360Container: document.getElementById("viewer-360"),
  collectionViewer360Container: document.getElementById("collection-viewer-360"),
  viewerSelectedName: document.getElementById("viewer-selected-name"),
  viewerSelectedState: document.getElementById("viewer-selected-state"),
  viewerAreaName: document.getElementById("viewer-area-name"),
  viewerMatchMode: document.getElementById("viewer-match-mode"),
  viewerCaptureDate: document.getElementById("viewer-capture-date"),
  viewerReviewStatus: document.getElementById("viewer-review-status"),
  viewerArchiveStatus: document.getElementById("viewer-archive-status"),
  viewerStageTitle: document.getElementById("viewer-stage-title"),
  viewerStageBadge: document.getElementById("viewer-stage-badge"),
  viewerEmptyState: document.getElementById("viewer-empty-state"),
  viewerDetailsBody: document.getElementById("viewer-details-body"),
  viewerDetailStatus: document.getElementById("viewer-detail-status"),
  viewerOpenMapButton: document.getElementById("viewer-open-map-button"),
  viewerFullscreenButton: document.getElementById("viewer-fullscreen-button"),
  viewerPrevButton: document.getElementById("viewer-prev-button"),
  viewerNextButton: document.getElementById("viewer-next-button"),
  viewerSidebar: document.getElementById("viewer-sidebar"),
  viewerSidebarToggle: document.getElementById("viewer-sidebar-toggle"),
  addHotspotButton: document.getElementById("add-hotspot-button"),
  viewerHotspotsList: document.getElementById("viewer-hotspots-list"),
  viewerHotspotsBadge: document.getElementById("viewer-hotspots-badge"),
  auditTable: document.getElementById("audit-table"),
  dropzone: document.getElementById("dropzone"),
  mapCanvas: document.getElementById("map-canvas"),
  leafletMap: document.getElementById("leaflet-map"),
  mapStateOverlay: document.getElementById("map-state-overlay"),
  mapDetail: document.getElementById("map-detail-body"),
  mapAreaCount: document.getElementById("map-area-count"),
  mapPendingCount: document.getElementById("map-pending-count"),
  mapProcessedCount: document.getElementById("map-processed-count"),
  mapSelectedLabel: document.getElementById("map-selected-label"),
  mapSelectedStatus: document.getElementById("map-selected-status"),
  mapOverlayStatus: document.getElementById("map-overlay-status"),
  mapOverlayChip: document.getElementById("map-overlay-chip"),
  mapOverlayOptions: document.getElementById("map-overlay-options"),
  mapDataStatus: document.getElementById("map-data-status"),
  mapDataDetail: document.getElementById("map-data-detail"),
  drawAreaButton: document.getElementById("draw-area-button"),
  editAreaButton: document.getElementById("edit-area-button"),
  mapShowProcessedToggle: document.getElementById("map-show-processed-toggle"),
  mapRecentToggle: document.getElementById("map-recent-toggle"),
  mapDateFrom: document.getElementById("map-date-from"),
  mapDateTo: document.getElementById("map-date-to"),
  mapDateClear: document.getElementById("map-date-clear"),
  mapLabelsToggle: document.getElementById("map-labels-toggle"),
  mapOriginalLabelToggle: document.getElementById("map-original-label-toggle"),
  mapProposedLabelToggle: document.getElementById("map-proposed-label-toggle"),
  zoomResetButton: document.getElementById("zoom-reset-button"),
  runsTable: document.getElementById("runs-table"),
  busyOverlay: document.getElementById("busy-overlay"),
  busyMessage: document.getElementById("busy-message"),
  busyDetail: document.getElementById("busy-detail"),
  appModal: document.getElementById("app-modal"),
  appModalForm: document.getElementById("app-modal-form"),
  appModalKicker: document.getElementById("app-modal-kicker"),
  appModalTitle: document.getElementById("app-modal-title"),
  appModalDescription: document.getElementById("app-modal-description"),
  appModalFields: document.getElementById("app-modal-fields"),
  appModalTextWrap: document.getElementById("app-modal-text-wrap"),
  appModalTextLabel: document.getElementById("app-modal-text-label"),
  appModalTextInput: document.getElementById("app-modal-text-input"),
  appModalColorWrap: document.getElementById("app-modal-color-wrap"),
  appModalColorInput: document.getElementById("app-modal-color-input"),
  appModalCancelButton: document.getElementById("app-modal-cancel-button"),
  appModalPrimaryButton: document.getElementById("app-modal-primary-button"),
};

function fmtDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function shortPath(value) {
  if (!value) return "-";
  const bits = value.split(/[/\\]/);
  return bits.slice(-2).join("\\");
}

function baseName(value) {
  if (!value) return "";
  const bits = value.split(/[/\\]/);
  return bits[bits.length - 1] || value;
}

function fileExtension(value) {
  const name = baseName(value);
  const match = name.match(/\.([^.]+)$/);
  return match ? match[1].toUpperCase() : "-";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stemName(value) {
  return baseName(value).replace(/\.[^.]+$/, "").trim();
}

function closeAppModal(result = null) {
  if (!elements.appModal || elements.appModal.hidden) return;
  elements.appModal.hidden = true;
  document.body.classList.remove("is-modal-open");
  elements.appModalForm.classList.remove("danger");
  const resolver = state.modalResolver;
  state.modalResolver = null;
  if (resolver) resolver(result);
}

function showAppModal(options = {}) {
  const {
    title = "Action Required",
    description = "Complete this action to continue.",
    kicker = "PANO PRO",
    primaryLabel = "Continue",
    textLabel = "Name",
    textValue = "",
    textPlaceholder = "",
    showText = true,
    showColor = false,
    colorValue = "#175c4c",
    danger = false,
  } = options;

  if (state.modalResolver) {
    closeAppModal(null);
  }

  elements.appModalKicker.textContent = kicker;
  elements.appModalTitle.textContent = title;
  elements.appModalDescription.textContent = description;
  elements.appModalPrimaryButton.textContent = primaryLabel;
  elements.appModalTextLabel.textContent = textLabel;
  elements.appModalTextInput.value = textValue || "";
  elements.appModalTextInput.placeholder = textPlaceholder || "";
  elements.appModalColorInput.value = colorValue || "#175c4c";
  elements.appModalTextWrap.hidden = !showText;
  elements.appModalColorWrap.hidden = !showColor;
  elements.appModalFields.hidden = !showText && !showColor;
  elements.appModalForm.classList.toggle("danger", Boolean(danger));
  elements.appModal.hidden = false;
  document.body.classList.add("is-modal-open");
  requestAnimationFrame(() => (showText ? elements.appModalTextInput : elements.appModalPrimaryButton).focus());

  return new Promise((resolve) => {
    state.modalResolver = resolve;
  });
}

function showTextModal(options = {}) {
  return showAppModal({ ...options, showText: true }).then((result) => result?.text || "");
}

function showAreaModal(options = {}) {
  return showAppModal({ ...options, showText: true, showColor: true }).then((result) => result);
}

function showDecisionModal(options = {}) {
  return showAppModal({ ...options, showText: false, showColor: false }).then((result) => Boolean(result?.accepted));
}

function compareText(left, right) {
  return (left || "").localeCompare(right || "", undefined, { sensitivity: "base", numeric: true });
}

function badge(label, kind = "") {
  return `<span class="badge ${kind}">${label}</span>`;
}

function rgbaFromHex(hex, alpha) {
  const normalized = (hex || "#175c4c").replace("#", "");
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function resetDrawArea() {
  state.drawArea = {
    active: false,
    points: [],
    name: "",
    color: "#175c4c",
  };
}

function pendingPhotos() {
  return state.photos.filter((photo) => !photo.applied);
}

function processedPhotos() {
  return state.photos.filter((photo) => photo.applied);
}

function photoHasMetadataIssue(photo) {
  return Boolean(photo.error || !photo.capture_ts || photo.projected_x == null || photo.projected_y == null);
}

function photoReadyToRename(photo) {
  return Boolean(!photo.error && photo.matched_area_id && photo.proposed_filename && photo.capture_ts);
}

function photoNeedsAttention(photo) {
  return !photoReadyToRename(photo) || photo.match_mode === "nearest" || photoHasMetadataIssue(photo);
}

function matchBadgeForPhoto(photo) {
  if (photo.error) return badge("Error", "error");
  if (!photo.capture_ts) return badge("Missing Date", "warn");
  if (photo.projected_x == null || photo.projected_y == null) return badge("Missing GPS", "warn");
  if (photo.match_mode === "manual") return badge("Manual");
  if (photo.match_mode === "nearest") return badge("Nearest", "warn");
  if (!photo.matched_area_id) return badge("Unmatched", "warn");
  return badge("Inside");
}

async function api(path, options = {}) {
  const { timeoutMs = 15000, ...fetchOptions } = options;
  const controller = new AbortController();
  const timeoutId = timeoutMs > 0
    ? window.setTimeout(() => controller.abort(), timeoutMs)
    : null;
  let response;
  try {
    const headers = fetchOptions.body instanceof FormData
      ? { ...(fetchOptions.headers || {}) }
      : { "Content-Type": "application/json", ...(fetchOptions.headers || {}) };
    response = await fetch(path, {
      signal: controller.signal,
      ...fetchOptions,
      headers,
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("Request timed out while loading project data.");
    }
    throw error;
  } finally {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId);
    }
  }
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const payload = await response.json();
      detail = payload.detail || detail;
    } catch (_error) {
      // Ignore JSON parse failures.
    }
    throw new Error(detail);
  }
  if (response.status === 204) return null;
  return response.json();
}

function setStatus(message, isError = false) {
  elements.statusPill.textContent = message;
  elements.statusPill.style.background = isError ? "rgba(143, 45, 45, 0.14)" : "";
  elements.statusPill.style.color = isError ? "#8f2d2d" : "";
}

function requireCurrentProject(actionLabel) {
  if (state.currentProjectId) return true;
  setStatus(`Select a template before you ${actionLabel}.`, true);
  return false;
}

function customSelectNodes(select) {
  const shell = select?.nextElementSibling;
  if (!shell || !shell.classList.contains("app-select")) return null;
  return {
    shell,
    trigger: shell.querySelector(".app-select-trigger"),
    label: shell.querySelector(".app-select-label"),
    menu: shell.querySelector(".app-select-menu"),
  };
}

function closeCustomSelect(selectId = null) {
  const targets = [elements.projectSelect];
  for (const select of targets) {
    if (!select) continue;
    const id = select.dataset.customSelectId;
    if (selectId && id !== selectId) continue;
    const nodes = customSelectNodes(select);
    if (!nodes) continue;
    nodes.shell.classList.remove("is-open");
    nodes.trigger?.setAttribute("aria-expanded", "false");
  }
  if (!selectId || state.openCustomSelectId === selectId) {
    state.openCustomSelectId = null;
  }
}

function syncCustomSelect(select) {
  const nodes = customSelectNodes(select);
  if (!nodes) return;
  const selectedOption = select.options[select.selectedIndex] || select.options[0] || null;
  nodes.label.textContent = selectedOption?.textContent || "Select";
  nodes.menu.innerHTML = [...select.options].map((option) => `
    <button
      class="app-select-option ${option.value === select.value ? "is-active" : ""}"
      type="button"
      data-select-option-value="${option.value.replace(/"/g, "&quot;")}"
    >
      ${option.textContent}
    </button>
  `).join("");
}

function ensureCustomSelect(select) {
  if (!select) return;
  if (!select.dataset.customSelectId) {
    select.dataset.customSelectId = `${select.id || "select"}-${Math.random().toString(16).slice(2)}`;
  }
  if (!customSelectNodes(select)) {
    const shell = document.createElement("div");
    shell.className = "app-select";
    shell.dataset.customSelectId = select.dataset.customSelectId;
    shell.innerHTML = `
      <button class="app-select-trigger secondary" type="button" aria-expanded="false">
        <span class="app-select-label"></span>
        <span class="app-select-caret">▾</span>
      </button>
      <div class="app-select-menu"></div>
    `;
    select.classList.add("native-select-hidden");
    select.setAttribute("tabindex", "-1");
    select.insertAdjacentElement("afterend", shell);
  }
  syncCustomSelect(select);
}

function setBusy(active, message = "Working…", detail = "Please wait while the app finishes the current task.") {
  if (active) {
    state.busyDepth += 1;
    elements.busyMessage.textContent = message;
    elements.busyDetail.textContent = detail;
    elements.busyOverlay.hidden = false;
    document.body.classList.add("is-busy");
    return;
  }

  state.busyDepth = Math.max(0, state.busyDepth - 1);
  if (state.busyDepth > 0) {
    return;
  }
  elements.busyOverlay.hidden = true;
  document.body.classList.remove("is-busy");
}

async function withBusy(message, detail, action) {
  setBusy(true, message, detail);
  try {
    return await action();
  } finally {
    setBusy(false);
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function currentProject() {
  let project = state.projects.find((item) => item.id === state.currentProjectId) || null;
  const selectedProjectId = Number(elements.projectSelect.value) || null;
  if (!project && selectedProjectId) {
    project = state.projects.find((item) => item.id === selectedProjectId) || null;
    if (project) {
      state.currentProjectId = project.id;
    }
  }
  return project;
}

// Routes legacy tab names (still used throughout the code and in deep links
// between features) onto the six navigation destinations, optionally landing
// on a specific mode inside a composite destination.
const TAB_ROUTES = {
  home: { tab: "setup" },
  dashboard: { tab: "setup" },
  setup: { tab: "setup" },
  areas: { tab: "setup" },
  overlay: { tab: "setup" },
  process: { tab: "process" },
  photos: { tab: "process" },
  completed: { tab: "completed" },
  processed: { tab: "completed" },
  runs: { tab: "process", expand: "runs" },
  map: { tab: "review", mode: "map" },
  viewer: { tab: "review", mode: "viewer" },
  review: { tab: "review" },
  library: { tab: "library" },
  archive: { tab: "library", mode: "archive" },
  collections: { tab: "library", mode: "collections" },
  system: { tab: "system" },
  settings: { tab: "system", mode: "settings" },
  audit: { tab: "system", mode: "audit" },
};

function setModeSections(kind, mode) {
  document.querySelectorAll(`[data-${kind}-mode]`).forEach((button) => {
    button.classList.toggle("active", button.dataset[`${kind}Mode`] === mode);
  });
  document.querySelectorAll(`[data-${kind}-section]`).forEach((section) => {
    section.classList.toggle("active", section.dataset[`${kind}Section`] === mode);
  });
}

function setReviewMode(mode) {
  state.reviewMode = mode;
  setModeSections("review", mode);
  if (mode === "map") {
    maybeRefreshMapForTab("map");
    // Leaflet measures a hidden container as 0x0; re-measure now that the
    // section is visible (class toggles above force a synchronous layout)
    // and complete any fit that was deferred while the map was hidden.
    const leaf = state.leaflet;
    if (leaf) {
      leaf.map.invalidateSize();
      if (!leaf.fitted) {
        fitMapToData(leaf);
      }
    }
  }
}

function setLibraryMode(mode) {
  state.libraryMode = mode;
  setModeSections("library", mode);
}

function setSystemMode(mode) {
  state.systemMode = mode;
  setModeSections("system", mode);
  if (mode === "settings") {
    maybeLoadSettingsForTab("settings");
  }
}

function setProcessSection(name, open) {
  const section = document.querySelector(`[data-process-section="${name}"]`);
  if (!section) return;
  section.hidden = !open;
  const toggle = document.getElementById(`process-${name}-toggle`);
  if (toggle) {
    const label = name === "runs" ? "Recent Runs" : "Processed";
    toggle.textContent = `${label} ${open ? "▴" : "▾"}`;
  }
}

function setTab(tabName) {
  const route = TAB_ROUTES[tabName] || { tab: tabName };
  elements.tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.tab === route.tab));
  elements.panels.forEach((panel) => panel.classList.toggle("active", panel.dataset.panel === route.tab));
  if (route.tab === "review") {
    setReviewMode(route.mode || state.reviewMode || "map");
  } else if (route.tab === "library") {
    setLibraryMode(route.mode || state.libraryMode || "archive");
  } else if (route.tab === "system") {
    setSystemMode(route.mode || state.systemMode || "settings");
  }
  if (route.expand) {
    setProcessSection(route.expand, true);
  }
  // Separate modules (pano_overlay.js) react to tab changes through this.
  document.dispatchEvent(new CustomEvent("panopro:tab", { detail: { tab: route.tab } }));
}

function maybeRefreshMapForTab(tabName) {
  if (tabName === "map" && state.currentProjectId && !state.mapData && !state.mapDataLoading) {
    refreshMapData().catch(() => {
      // Error state is handled inside refreshMapData.
    });
  }
}

function ensureBridge() {
  if (!window.QWebChannel || !window.qt || state.bridge) return;
  new QWebChannel(qt.webChannelTransport, (channel) => {
    state.bridge = channel.objects.desktopBridge || null;
  });
}

function pickPathsFallback(kind) {
  setStatus(`File path selection is only available in the desktop app. Use the ${kind} file picker in the web app.`, true);
  return [];
}

function pickPaths(kind) {
  ensureBridge();
  if (!state.bridge) {
    return Promise.resolve(pickPathsFallback(kind));
  }
  return new Promise((resolve) => {
    const requestId = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const handler = (replyId, payload) => {
      if (replyId !== requestId) return;
      state.bridge.selectionReady.disconnect(handler);
      resolve(JSON.parse(payload));
    };
    state.bridge.selectionReady.connect(handler);
    state.bridge.openDialog(requestId, kind);
  });
}

function usingDesktopBridge() {
  ensureBridge();
  return Boolean(state.bridge);
}

function chooseBrowserFiles(input) {
  return new Promise((resolve) => {
    const handler = () => resolve([...input.files]);
    input.value = "";
    input.addEventListener("change", handler, { once: true });
    input.click();
  });
}

function buildUploadFormData(files) {
  const formData = new FormData();
  for (const file of files) {
    formData.append("files", file, file.webkitRelativePath || file.name);
  }
  return formData;
}

async function loadProjects() {
  state.projects = await api("/api/projects");
  elements.projectSelect.innerHTML = "";
  if (!state.projects.length) {
    elements.projectSelect.innerHTML = `<option value="">Create a template to begin</option>`;
    syncCustomSelect(elements.projectSelect);
    state.currentProjectId = null;
    state.areas = [];
    state.photos = [];
    state.overlay = null;
    state.overlays = [];
    state.runs = [];
    state.archiveFolders = [];
    state.archivePhotos = [];
    state.collections = [];
    state.collectionDetail = null;
    state.tags = [];
    state.savedFilters = [];
    state.duplicatePairs = [];
    state.auditEvents = [];
    state.mapData = null;
    state.mapDataLoading = false;
    state.mapDataError = null;
    state.mapDataRequestKey = null;
    resetDrawArea();
    state.collapsedProcessedGroups = new Set();
    state.seenProcessedGroups = new Set();
    renderAll();
    return;
  }

  for (const project of state.projects) {
    const option = document.createElement("option");
    option.value = project.id;
    option.textContent = `${project.name}${project.crs ? ` (${project.crs})` : ""}`;
    elements.projectSelect.appendChild(option);
  }

  if (!state.currentProjectId || !state.projects.some((project) => project.id === state.currentProjectId)) {
    state.currentProjectId = state.projects[0].id;
  }
  elements.projectSelect.value = String(state.currentProjectId);
  syncCustomSelect(elements.projectSelect);
  await refreshProjectData();
}

async function loadAppInfo() {
  state.appInfo = await api("/api/app-info");
}

async function refreshProjectData() {
  const selectedProjectId = Number(elements.projectSelect.value) || null;
  if (!state.currentProjectId && selectedProjectId) {
    state.currentProjectId = selectedProjectId;
  }
  if (!state.currentProjectId) {
    state.areas = [];
    state.photos = [];
    state.overlay = null;
    state.overlays = [];
    state.runs = [];
    state.archiveFolders = [];
    state.archivePhotos = [];
    state.collections = [];
    state.collectionDetail = null;
    state.tags = [];
    state.savedFilters = [];
    state.duplicatePairs = [];
    state.auditEvents = [];
    state.mapData = null;
    state.mapDataLoading = false;
    state.mapDataError = null;
    state.mapDataRequestKey = null;
    renderAll();
    return;
  }
  const projectId = state.currentProjectId;
  const [areas, photos, overlay, overlays, runs, archiveLibrary, collections, tags, savedFilters, duplicatePairs, auditEvents] = await Promise.all([
    api(`/api/projects/${projectId}/areas`),
    api(`/api/projects/${projectId}/photos`),
    api(`/api/projects/${projectId}/overlay`),
    api(`/api/projects/${projectId}/overlays`),
    api(`/api/projects/${projectId}/rename-runs`),
    api(`/api/archive/library`),
    api(`/api/collections`),
    api(`/api/tags`),
    api(`/api/saved-filters`),
    api(`/api/projects/${projectId}/duplicates`),
    api(`/api/audit-events`),
  ]);
  state.areas = areas;
  state.photos = photos;
  state.overlay = overlay;
  state.overlays = overlays;
  state.runs = runs;
  state.archiveFolders = archiveLibrary.folders || [];
  state.archivePhotos = archiveLibrary.photos || [];
  state.collections = collections;
  state.tags = tags;
  state.savedFilters = savedFilters;
  state.duplicatePairs = duplicatePairs;
  state.auditEvents = auditEvents;
  // A failed collection-detail fetch must never abort the refresh — that
  // would leave the whole UI unrendered (empty tables, "v-" badge).
  try {
    if (!state.currentCollectionId || !state.collections.some((item) => item.id === state.currentCollectionId)) {
      state.currentCollectionId = state.collections[0]?.id || null;
    }
    state.collectionDetail = state.currentCollectionId
      ? await api(`/api/collections/${state.currentCollectionId}/detail`)
      : null;
  } catch (_error) {
    state.collectionDetail = null;
  }
  state.mapData = null;
  state.mapDataLoading = true;
  state.mapDataError = null;
  const validIds = new Set(state.photos.map((photo) => photo.id));
  state.selectedPhotoIds = new Set([...state.selectedPhotoIds].filter((photoId) => validIds.has(photoId)));
  if (state.selectedPhotoId && !validIds.has(state.selectedPhotoId)) {
    state.selectedPhotoId = null;
  }
  renderAll();
  refreshMapData(projectId).catch(() => {
    // Error state is handled inside refreshMapData.
  });
  maybeRunAreaSync(projectId);
  loadCloudPanos().catch(() => {
    // Error is surfaced via state.cloudPanosError in the cloud section.
  });
}

// Pull the org-wide cloud pano list (names + projected locations) for the map
// and the Completed "Organization (Cloud)" section. Passive: an offline or
// unconfigured Supabase just leaves the list empty with a note.
async function loadCloudPanos() {
  if (state.cloudPanosLoading) return;
  state.cloudPanosLoading = true;
  renderCloudPanos();
  try {
    const result = await api("/api/cloud-panos", { timeoutMs: 30000 });
    if (result.ok) {
      state.cloudPanos = result.panos || [];
      state.cloudPanosError = null;
    } else {
      state.cloudPanos = [];
      state.cloudPanosError = result.error || "Cloud data unavailable.";
    }
  } catch (error) {
    state.cloudPanos = [];
    state.cloudPanosError = error.message;
  } finally {
    state.cloudPanosLoading = false;
    state.cloudPanosVersion += 1;
    renderCloudPanos();
    renderMap();
  }
}

// Fire-and-forget area sync: runs after each project refresh when enabled.
// A second refresh is triggered only when the sync pulled changes, and the
// in-flight/again guards keep that from looping.
async function maybeRunAreaSync(projectId) {
  if (!projectId || state.areaSyncInFlight) return;
  state.areaSyncInFlight = true;
  try {
    if (!state.sharedNamingSettings) {
      state.sharedNamingSettings = await api("/api/settings/shared-naming");
    }
    if (!state.sharedNamingSettings.sync_areas) return;
    const summary = await api(`/api/projects/${projectId}/area-sync/run`, {
      method: "POST",
      body: JSON.stringify({}),
      timeoutMs: 60000,
    });
    reportAreaSync(summary);
    const pulledChanges = summary.ok
      && (summary.pulled_new + summary.pulled_updated + summary.deactivated) > 0;
    if (pulledChanges && state.currentProjectId === projectId && !state.areaSyncRefreshing) {
      state.areaSyncRefreshing = true;
      try {
        await refreshProjectData();
      } finally {
        state.areaSyncRefreshing = false;
      }
    }
  } catch (error) {
    if (elements.areaSyncResult) {
      elements.areaSyncResult.textContent = `Area sync failed: ${error.message}`;
    }
  } finally {
    state.areaSyncInFlight = false;
  }
}

// New-computer bootstrap: with no local templates, pull everything the
// network knows about (templates are auto-created server-side) so a fresh
// session starts with the same parameters as everyone else.
async function maybeBootstrapFromNetwork() {
  if (state.projects.length || state.areaSyncInFlight) return;
  state.areaSyncInFlight = true;
  try {
    if (!state.sharedNamingSettings) {
      state.sharedNamingSettings = await api("/api/settings/shared-naming");
    }
    const settings = state.sharedNamingSettings;
    if (!settings.sync_areas || !settings.supabase_url || !settings.supabase_anon_key) return;
    setStatus("Checking the shared network for templates…");
    const summary = await api("/api/area-sync/run", {
      method: "POST",
      body: JSON.stringify({ project_id: null }),
      timeoutMs: 120000,
    });
    reportAreaSync(summary);
    if (summary.ok && summary.templates_created > 0) {
      state.areaSyncInFlight = false;
      await loadProjects();
    }
  } catch (error) {
    if (elements.areaSyncResult) {
      elements.areaSyncResult.textContent = `Network bootstrap failed: ${error.message}`;
    }
  } finally {
    state.areaSyncInFlight = false;
  }
}

function reportAreaSync(summary) {
  if (!elements.areaSyncResult) return;
  if (!summary.ok) {
    elements.areaSyncResult.textContent = `Area sync unavailable: ${summary.error || "unknown error"}`;
    return;
  }
  const parts = [];
  if (summary.templates_created) {
    parts.push(`${summary.templates_created} template${summary.templates_created === 1 ? "" : "s"} created (${(summary.created_names || []).join(", ")})`);
  }
  if (summary.pulled_new) parts.push(`${summary.pulled_new} pulled`);
  if (summary.pulled_updated) parts.push(`${summary.pulled_updated} updated`);
  if (summary.pushed_new) parts.push(`${summary.pushed_new} pushed`);
  if (summary.pushed_updated) parts.push(`${summary.pushed_updated} re-pushed`);
  if (summary.deactivated) parts.push(`${summary.deactivated} removed`);
  if (summary.tombstoned) parts.push(`${summary.tombstoned} deletions pushed`);
  if (summary.skipped) parts.push(`${summary.skipped} skipped`);
  let text = parts.length ? `Areas synced: ${parts.join(", ")}.` : "Areas are in sync.";
  if (summary.errors && summary.errors.length) {
    text += ` Problems: ${summary.errors.join(" ")}`;
  }
  elements.areaSyncResult.textContent = text;
  if (parts.length) {
    setStatus(`Areas synced: ${parts.join(", ")}.`);
  }
}

async function refreshMapData(projectId = state.currentProjectId) {
  if (!projectId) {
    state.mapData = null;
    state.mapDataLoading = false;
    state.mapDataError = null;
    state.mapDataRequestKey = null;
    renderMap();
    return;
  }
  const requestKey = `${projectId}:${Date.now()}:${Math.random().toString(16).slice(2)}`;
  state.mapDataRequestKey = requestKey;
  state.mapDataLoading = true;
  state.mapDataError = null;
  renderMap();
  try {
    const mapData = await api(`/api/projects/${projectId}/map-data`, { timeoutMs: 30000 });
    if (state.currentProjectId !== projectId || state.mapDataRequestKey !== requestKey) {
      return;
    }
    // Only bump the version when the payload actually changed; the version
    // invalidates the Leaflet layer cache, and rebuilding every polygon and
    // marker after each refresh is what made deletes/tab switches laggy.
    const serialized = JSON.stringify(mapData);
    if (state.mapDataSerialized !== serialized) {
      state.mapDataSerialized = serialized;
      state.mapDataVersion += 1;
    }
    state.mapData = mapData;
    state.mapDataError = null;
  } catch (error) {
    if (state.currentProjectId !== projectId || state.mapDataRequestKey !== requestKey) {
      return;
    }
    state.mapData = null;
    state.mapDataError = error.message || "Map data failed to load.";
  } finally {
    if (state.currentProjectId === projectId && state.mapDataRequestKey === requestKey) {
      state.mapDataLoading = false;
      renderMap();
      document.dispatchEvent(new CustomEvent("panopro:mapdata", { detail: { projectId } }));
    }
  }
}

function renderAll() {
  const project = currentProject();
  setStatus(project ? `${project.name}${project.crs ? ` | ${project.crs}` : ""}` : "No template selected");
  const hasTemplate = Boolean(project);
  elements.renameButton.disabled = !hasTemplate;
  elements.deleteProjectButton.disabled = !hasTemplate;
  renderAppInfo();
  renderAreas();
  renderOverlayLibrary();
  renderPhotos();
  renderCompleted();
  renderArchive();
  renderCollections();
  renderViewer();
  renderRuns();
  renderAudit();
  renderMap();
}

function renderAppInfo() {
  const version = state.appInfo?.version || "-";
  elements.appVersionBadge.textContent = `v${version}`;
}

function queueMapRefit() {
  if (state.leaflet) {
    state.leaflet.fitted = false;
  }
}

// Areas sorted alphabetically by name for every list/picker (case-insensitive,
// natural numeric order so Area 2 sorts before Area 10).
function areasByName() {
  return [...state.areas].sort((a, b) =>
    (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base", numeric: true }),
  );
}

function renderAreas() {
  if (!state.currentProjectId) {
    elements.areasTable.innerHTML = `<tr><td colspan="6">Create a template first.</td></tr>`;
    return;
  }
  if (!state.areas.length) {
    elements.areasTable.innerHTML = `<tr><td colspan="6">No areas loaded yet.</td></tr>`;
    return;
  }
  elements.areasTable.innerHTML = areasByName().map((area) => `
    <tr>
      <td>${area.name}</td>
      <td>${area.dxf_original_path ? shortPath(area.dxf_original_path) : "Manual only"}</td>
      <td>
        <input
          type="color"
          value="${area.display_color}"
          data-action="color-area"
          data-id="${area.id}"
          title="Area color"
        >
      </td>
      <td>${area.source_crs}</td>
      <td>${area.footprint_bbox.map((value) => Number(value).toFixed(2)).join(", ")}</td>
      <td>
        <div class="inline-actions">
          <button class="secondary" type="button" data-action="rename-area" data-id="${area.id}">Rename</button>
          <button class="secondary" type="button" data-action="replace-area" data-id="${area.id}">Replace File</button>
          <button class="danger" type="button" data-action="delete-area" data-id="${area.id}">Delete</button>
        </div>
      </td>
    </tr>
  `).join("");
}


function overlayStatus() {
  if (!state.currentProjectId) return { label: "No template", kind: "warn" };
  if (!state.overlay) return { label: "Not loaded", kind: "warn" };
  if (state.overlay.error) return { label: "Needs review", kind: "error" };
  if (!state.overlay.bounds) return { label: "Loaded", kind: "warn" };
  return { label: "Map ready", kind: "" };
}

function overlayDisplayName(overlay) {
  if (!overlay) return "";
  const sourcePath = overlay.jpg_original_path || overlay.jpg_managed_path || "";
  return overlay.display_name || stemName(sourcePath) || `Overlay ${overlay.id || ""}`.trim();
}

function overlayRowStatus(overlay) {
  if (!overlay) return { label: "Not loaded", kind: "warn" };
  if (overlay.error) return { label: "Needs review", kind: "error" };
  if (!overlay.bounds) return { label: "Loaded", kind: "warn" };
  return { label: "Map ready", kind: "" };
}

function renderOverlayLibrary() {
  if (!elements.overlayWorkspace) return;
  const hasTemplate = Boolean(state.currentProjectId);
  const overlays = state.overlays?.length ? state.overlays : (state.overlay ? [state.overlay] : []);
  const overlay = state.overlay || overlays[0] || null;
  const hasOverlay = overlays.length > 0;
  const status = overlayStatus();

  elements.overlayImportButton.disabled = !hasTemplate;
  elements.overlayLibraryCard.hidden = !hasOverlay;
  if (!hasTemplate || !hasOverlay) {
    return;
  }

  const sourcePath = overlay?.jpg_original_path || overlay?.jpg_managed_path || "";
  const overlayName = overlayDisplayName(overlay);
  const uploadedDate = overlay.updated_at || overlay.created_at || "";
  elements.overlayCardTitle.textContent = `${overlays.length} Overlay${overlays.length === 1 ? "" : "s"}`;
  elements.overlayCardNote.textContent = overlay.error
    ? "This overlay is loaded, but PanoPro could not read all map registration metadata."
    : `${overlayName} is the newest overlay and is used in the Map workspace for site context.`;
  elements.overlayCardStatus.textContent = status.label;
  elements.overlayCardStatus.className = `overlay-status-pill ${status.kind}`.trim();
  elements.overlayTable.innerHTML = overlays.map((item) => {
    const rowSourcePath = item.jpg_original_path || item.jpg_managed_path || "";
    const rowStatus = overlayRowStatus(item);
    const rowName = overlayDisplayName(item);
    const isMapOverlay = overlay && item.id === overlay.id;
    return `
      <tr>
        <td><strong>${escapeHtml(rowName)}</strong>${isMapOverlay ? `<div class="muted">Map overlay</div>` : ""}</td>
        <td title="${escapeHtml(rowSourcePath)}">${escapeHtml(shortPath(rowSourcePath))}</td>
        <td>${escapeHtml(fileExtension(rowSourcePath))}</td>
        <td>${escapeHtml(fmtDate(item.updated_at || item.created_at || ""))}</td>
        <td>${badge(escapeHtml(rowStatus.label), rowStatus.kind)}${item.error ? `<div class="overlay-warning">${escapeHtml(item.error)}</div>` : ""}</td>
        <td>
          <div class="inline-actions">
            <button class="secondary" type="button" data-overlay-action="rename" data-overlay-id="${item.id}">Rename</button>
            <button class="secondary" type="button" data-overlay-action="open-map" data-overlay-id="${item.id}">Open Map</button>
            <button class="danger" type="button" data-overlay-action="delete" data-overlay-id="${item.id}">Delete</button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

function filteredPhotos() {
  return pendingPhotos();
}

function sortedPendingPhotos(rows) {
  const sortBy = state.pendingView.sortBy;
  const sorted = [...rows];
  sorted.sort((left, right) => {
    let comparison = 0;
    if (sortBy === "date_asc" || sortBy === "date_desc") {
      comparison = (Date.parse(left.capture_ts || "") || 0) - (Date.parse(right.capture_ts || "") || 0);
    } else if (sortBy === "original_asc" || sortBy === "original_desc") {
      comparison = compareText(baseName(left.original_path), baseName(right.original_path));
    } else if (sortBy === "proposed_asc" || sortBy === "proposed_desc") {
      comparison = compareText(left.proposed_filename || "", right.proposed_filename || "");
    }
    if (comparison === 0) {
      comparison = compareText(baseName(left.original_path), baseName(right.original_path));
    }
    return sortBy.endsWith("_desc") ? -comparison : comparison;
  });
  return sorted;
}

function pendingColumnCount() {
  return 5
    + (state.pendingView.showOriginal ? 1 : 0)
    + (state.pendingView.showDate ? 1 : 0)
    + (state.pendingView.showProposed ? 1 : 0);
}

function renderPendingHeader() {
  const headers = [`<th>Select</th>`];
  if (state.pendingView.showOriginal) headers.push(`<th>Original File</th>`);
  if (state.pendingView.showDate) headers.push(`<th>Capture Date</th>`);
  headers.push(`<th>Matched Area</th>`);
  headers.push(`<th>Match Status</th>`);
  if (state.pendingView.showProposed) headers.push(`<th>Proposed Filename</th>`);
  headers.push(`<th>Review State</th>`);
  headers.push(`<th>Actions</th>`);
  elements.photosHeaderRow.innerHTML = headers.join("");
}

function pendingSummary() {
  const rows = pendingPhotos();
  return {
    total: rows.length,
    ready: rows.filter(photoReadyToRename).length,
    attention: rows.filter(photoNeedsAttention).length,
    nearest: rows.filter((photo) => photo.match_mode === "nearest").length,
    metadata: rows.filter(photoHasMetadataIssue).length,
  };
}

function pendingGuidance(summary) {
  if (!state.currentProjectId) return "Create or select a template first.";
  if (!state.areas.length) return "Add DXF/KML areas before importing photos so PANO PRO can match locations.";
  if (!summary.total) return "Import DJI pano photos to start a review queue.";
  if (summary.attention) return "Fix photos needing attention before renaming.";
  return "Review matches, then run Rename Eligible Photos.";
}

function renderPendingSummary(rows) {
  const summary = pendingSummary();
  const shownSuffix = rows.length !== summary.total ? ` | ${rows.length} shown` : "";
  elements.pendingCount.textContent = state.currentProjectId
    ? `${summary.total} file${summary.total === 1 ? "" : "s"} pending${shownSuffix}`
    : "Create a template first";
  elements.pendingTotalCount.textContent = summary.total;
  elements.pendingReadyCount.textContent = summary.ready;
  elements.pendingAttentionCount.textContent = summary.attention;
  elements.pendingNearestCount.textContent = summary.nearest;
  elements.pendingMetadataCount.textContent = summary.metadata;
  elements.pendingGuidance.textContent = pendingGuidance(summary);
}

// The queue's area picker deliberately avoids a native <select>: QtWebEngine
// renders native option popups outside the page (OS-styled, and glitchy with
// display scaling), so this reuses the map panel's fully in-page picker.
function pendingAreaPickerHtml(photo, scope) {
  const open =
    state.pendingAreaMenuPhotoId === photo.id && state.pendingAreaMenuScope === scope;
  const options = [
    `<button class="area-option${photo.matched_area_id ? "" : " is-active"}" type="button" data-assign-area-photo-id="${photo.id}" data-assign-area-id="">Unassigned</button>`,
    ...areasByName().map(
      (area) =>
        `<button class="area-option${area.id === photo.matched_area_id ? " is-active" : ""}" type="button" data-assign-area-photo-id="${photo.id}" data-assign-area-id="${area.id}">${area.name}</button>`,
    ),
  ].join("");
  return `
    <div class="area-picker queue-area-picker">
      <button class="area-picker-trigger secondary queue-area-trigger" type="button" data-area-menu-photo-id="${photo.id}" data-area-menu-scope="${scope}" aria-expanded="${open ? "true" : "false"}">
        <span>${photo.area_name || "Unassigned"}</span>
        <span>${open ? "▴" : "▾"}</span>
      </button>
      <div class="area-option-list${open ? " is-open" : ""}">${options}</div>
    </div>
  `;
}

function positionPendingAreaMenu() {
  const openList = document.querySelector(
    ".queue-area-picker .area-option-list.is-open",
  );
  if (!openList) return;
  const trigger = openList.parentElement.querySelector(".area-picker-trigger");
  if (!trigger) return;
  // Fixed positioning escapes the table's overflow clipping; clamp to the
  // viewport so the menu never opens off-screen.
  const rect = trigger.getBoundingClientRect();
  const width = Math.max(rect.width, 200);
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  openList.style.position = "fixed";
  openList.style.left = `${left}px`;
  openList.style.right = "auto";
  openList.style.width = `${width}px`;
  openList.style.top = `${rect.bottom + 6}px`;
  const height = openList.offsetHeight;
  let top = rect.bottom + 6;
  if (top + height > window.innerHeight - 8) {
    top =
      rect.top - 6 - height >= 8
        ? rect.top - 6 - height
        : Math.max(8, window.innerHeight - height - 8);
  }
  openList.style.top = `${top}px`;
}

function closePendingAreaMenu() {
  if (state.pendingAreaMenuPhotoId == null) return false;
  state.pendingAreaMenuPhotoId = null;
  state.pendingAreaMenuScope = null;
  return true;
}

function renderPhotos() {
  renderPendingHeader();
  const rows = sortedPendingPhotos(filteredPhotos());
  renderPendingSummary(rows);
  if (!state.currentProjectId) {
    elements.photosTable.innerHTML = `<tr><td colspan="${pendingColumnCount()}"><div class="pending-empty-state"><strong>Create or select a template first.</strong><span>Templates hold area definitions, photo batches, rename runs, and review outputs.</span></div></td></tr>`;
    return;
  }
  if (!state.areas.length) {
    elements.photosTable.innerHTML = `<tr><td colspan="${pendingColumnCount()}"><div class="pending-empty-state"><strong>No areas loaded yet.</strong><span>Add DXF/KML areas before importing photos so PANO PRO can match locations.</span></div></td></tr>`;
    return;
  }
  if (!rows.length) {
    const hasPending = pendingPhotos().length > 0;
    elements.photosTable.innerHTML = `<tr><td colspan="${pendingColumnCount()}"><div class="pending-empty-state"><strong>${hasPending ? "No photos match the current filters." : "No pending photos yet."}</strong><span>${hasPending ? "Adjust filters or search terms to review the queue." : "Import DJI pano photos to start a review queue."}</span></div></td></tr>`;
    return;
  }
  elements.photosTable.innerHTML = rows.map((photo) => {
    const selected = photo.id === state.selectedPhotoId ? "is-selected" : "";
    const checked = state.selectedPhotoIds.has(photo.id) ? "checked" : "";
    const status = photoReadyToRename(photo)
      ? badge("Ready")
      : photo.error
        ? badge("Needs Attention", "error")
        : badge("Review", "warn");
    const cells = [`<td class="selection-cell"><input type="checkbox" data-select-photo-id="${photo.id}" ${checked}></td>`];
    if (state.pendingView.showOriginal) {
      cells.push(`<td><strong>${baseName(photo.original_path)}</strong><small class="queue-subtext">${shortPath(photo.original_path)}</small></td>`);
    }
    if (state.pendingView.showDate) {
      cells.push(`<td>${fmtDate(photo.capture_ts)}</td>`);
    }
    cells.push(`<td>${pendingAreaPickerHtml(photo, "queue")}</td>`);
    cells.push(`<td>${matchBadgeForPhoto(photo)}</td>`);
    if (state.pendingView.showProposed) {
      cells.push(`<td><strong>${photo.proposed_filename || "Not ready"}</strong></td>`);
    }
    cells.push(`<td>${photo.error ? `<span class="queue-error">${photo.error}</span>` : status}</td>`);
    cells.push(`
      <td>
        <div class="inline-actions queue-actions">
          <button class="secondary" type="button" data-action="view-360" data-photo-id="${photo.id}">View 360</button>
          <button class="secondary" type="button" data-action="view-map" data-photo-id="${photo.id}">View on Map</button>
          <button class="danger subtle-danger" type="button" data-action="remove-photo" data-photo-id="${photo.id}">Remove</button>
        </div>
      </td>
    `);
    return `
      <tr class="pending-row ${selected}" data-photo-id="${photo.id}">
        ${cells.join("")}
      </tr>
    `;
  }).join("");
  positionPendingAreaMenu();
}

// Unified Completed model: Week -> Day, and each day carries a Local list (this
// PC's processed panos, per-template) and a Cloud list (other computers, org-wide
// from the registry). Both are keyed off capture_ts so the same day lines up.
function completedTree() {
  const weeks = new Map();

  function dayBucket(captureTs) {
    const date = captureTs ? new Date(captureTs) : null;
    const valid = date && !Number.isNaN(date.getTime());
    const { year, week } = valid ? isoWeek(date) : { year: 0, week: 0 };
    const weekKey = valid ? `cmp-week-${year}-W${String(week).padStart(2, "0")}` : "cmp-week-unknown";
    const weekLabel = valid ? `${year} · Week ${String(week).padStart(2, "0")}` : "Undated";
    const weekSort = valid ? year * 100 + week : -1;
    const stamp = valid
      ? `${String(year).slice(2)}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`
      : "------";
    const dayKey = `${weekKey}-day-${stamp}`;
    const daySort = valid ? Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) : -1;
    let weekEntry = weeks.get(weekKey);
    if (!weekEntry) {
      weekEntry = { key: weekKey, label: weekLabel, sort: weekSort, days: new Map() };
      weeks.set(weekKey, weekEntry);
    }
    let dayEntry = weekEntry.days.get(dayKey);
    if (!dayEntry) {
      dayEntry = { key: dayKey, label: stamp, sort: daySort, local: [], cloud: [] };
      weekEntry.days.set(dayKey, dayEntry);
    }
    return dayEntry;
  }

  for (const photo of processedPhotos()) {
    dayBucket(photo.capture_ts).local.push(photo);
  }
  for (const pano of state.cloudPanos) {
    dayBucket(pano.capture_ts).cloud.push(pano);
  }

  const weekList = [...weeks.values()].sort((a, b) => b.sort - a.sort);
  for (const w of weekList) {
    w.dayList = [...w.days.values()].sort((a, b) => b.sort - a.sort);
    w.localCount = 0;
    w.cloudCount = 0;
    for (const day of w.dayList) {
      day.local.sort((a, b) => (a.proposed_filename || "").localeCompare(b.proposed_filename || ""));
      day.cloud.sort((a, b) => (a.final_name || "").localeCompare(b.final_name || ""));
      w.localCount += day.local.length;
      w.cloudCount += day.cloud.length;
    }
  }
  return weekList;
}

function renderCompleted() {
  if (!elements.completedTree) return;
  const weeks = completedTree();
  const localTotal = processedPhotos().length;
  const cloudTotal = state.cloudPanos.length;

  // Collect every collapse key and prune stale ones. New keys start collapsed
  // except the newest week + its newest day + that day's Local/Cloud, so the
  // most recent work is visible on open.
  const allKeys = new Set();
  const defaultOpen = new Set();
  for (const week of weeks) {
    allKeys.add(week.key);
    for (const day of week.dayList) {
      allKeys.add(day.key);
      allKeys.add(`${day.key}-local`);
      allKeys.add(`${day.key}-cloud`);
    }
  }
  if (weeks.length) {
    const w0 = weeks[0];
    defaultOpen.add(w0.key);
    if (w0.dayList.length) {
      const d0 = w0.dayList[0];
      defaultOpen.add(d0.key);
      defaultOpen.add(`${d0.key}-local`);
      defaultOpen.add(`${d0.key}-cloud`);
    }
  }
  state.collapsedProcessedGroups = new Set(
    [...state.collapsedProcessedGroups].filter((key) => allKeys.has(key)),
  );
  state.seenProcessedGroups = new Set(
    [...state.seenProcessedGroups].filter((key) => allKeys.has(key)),
  );
  for (const key of allKeys) {
    if (!state.seenProcessedGroups.has(key)) {
      state.seenProcessedGroups.add(key);
      if (!defaultOpen.has(key)) state.collapsedProcessedGroups.add(key);
    }
  }
  const isOpen = (key) => !state.collapsedProcessedGroups.has(key);

  if (elements.completedMeta) {
    if (weeks.length) {
      const note = state.cloudPanosLoading
        ? " · refreshing cloud…"
        : state.cloudPanosError
          ? ` · cloud unavailable: ${state.cloudPanosError}`
          : "";
      elements.completedMeta.textContent = `${localTotal} local · ${cloudTotal} cloud${note}`;
    } else {
      elements.completedMeta.textContent = "";
    }
  }

  if (!weeks.length) {
    let msg;
    if (state.cloudPanosLoading) msg = "Loading…";
    else if (!state.currentProjectId && !cloudTotal) msg = "Create a template to start processing panos.";
    else msg = "No processed or cloud panos yet.";
    elements.completedTree.innerHTML = `<p class="muted">${escapeHtml(msg)}</p>`;
    return;
  }

  const caret = (open) => `<span class="ctree-caret">${open ? "▾" : "▸"}</span>`;
  const subGroup = (kind, label, items, key, rowsHtml) => {
    if (!items.length) return "";
    const open = isOpen(key);
    let html = `
      <div class="ctree-sub ctree-sub-${kind}">
        <button class="ctree-node ctree-sub-node" type="button" data-group-key="${key}">
          ${caret(open)}<span class="ctree-sub-label">${label}</span>
          <span class="ctree-count ${kind}">${items.length}</span>
        </button>`;
    if (open) html += `<ul class="ctree-list">${rowsHtml}</ul>`;
    return html + `</div>`;
  };

  elements.completedTree.innerHTML = weeks.map((week) => {
    const wOpen = isOpen(week.key);
    let block = `
      <div class="ctree-week">
        <button class="ctree-node ctree-week-node" type="button" data-group-key="${week.key}">
          ${caret(wOpen)}<strong>${escapeHtml(week.label)}</strong>
          <span class="ctree-counts">
            <span class="ctree-count local">${week.localCount} local</span>
            <span class="ctree-count cloud">${week.cloudCount} cloud</span>
          </span>
        </button>`;
    if (wOpen) {
      block += week.dayList.map((day) => {
        const dOpen = isOpen(day.key);
        let dblock = `
          <div class="ctree-day">
            <button class="ctree-node ctree-day-node" type="button" data-group-key="${day.key}">
              ${caret(dOpen)}<span class="ctree-day-label">${escapeHtml(day.label)}</span>
              <span class="ctree-counts">
                <span class="ctree-count local">${day.local.length}</span>
                <span class="ctree-count cloud">${day.cloud.length}</span>
              </span>
            </button>`;
        if (dOpen) {
          const localRows = day.local.map((photo) => {
            const selected = photo.id === state.selectedPhotoId ? "is-selected" : "";
            const checked = state.selectedPhotoIds.has(photo.id) ? "checked" : "";
            return `
              <li class="ctree-row local ${selected}" data-photo-id="${photo.id}">
                <input type="checkbox" data-select-photo-id="${photo.id}" ${checked}>
                <span class="mono ctree-name">${escapeHtml(photo.proposed_filename || shortPath(photo.original_path) || "-")}</span>
                <span class="ctree-area">${escapeHtml(photo.area_name || "-")}</span>
              </li>`;
          }).join("");
          const cloudRows = day.cloud.map((pano) => `
            <li class="ctree-row cloud">
              <span class="mono ctree-name">${escapeHtml(pano.final_name || "-")}</span>
              <span class="badge cloud-badge">${escapeHtml(pano.computer_name || "Cloud")}</span>
            </li>`).join("");
          dblock += subGroup("local", "Local", day.local, `${day.key}-local`, localRows);
          dblock += subGroup("cloud", "Cloud", day.cloud, `${day.key}-cloud`, cloudRows);
        }
        return dblock + `</div>`;
      }).join("");
    }
    return block + `</div>`;
  }).join("");
}

// Legacy call sites render the processed list or the cloud list independently;
// both now feed the one unified Completed tree.
function renderProcessed() {
  renderCompleted();
}

// ISO-8601 week (Monday-start), per the issue's "Monday-Sunday calendar week".
function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7; // Mon=1..Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - day); // shift to the Thursday of this week
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return { year: d.getUTCFullYear(), week };
}

function renderCloudPanos() {
  renderCompleted();
}

function archiveSelectedPhotos() {
  const targetFolderId = state.currentArchiveFolderId;
  const photoIds = [...state.selectedPhotoIds];
  if (!photoIds.length) {
    throw new Error("Select one or more photos first.");
  }
  return api("/api/archive/assign", {
    method: "POST",
    body: JSON.stringify({ photo_ids: photoIds, folder_id: targetFolderId }),
  });
}

function renderArchive() {
  const folders = [{ id: null, name: "Unfiled" }, ...state.archiveFolders];
  elements.archiveFoldersList.innerHTML = folders.map((folder) => {
    const active = folder.id === state.currentArchiveFolderId || (!folder.id && state.currentArchiveFolderId == null);
    return `<button class="stack-item ${active ? "is-active" : ""}" type="button" data-archive-folder-id="${folder.id ?? ""}">${folder.name}</button>`;
  }).join("");
  const visiblePhotos = state.currentArchiveFolderId == null
    ? state.archivePhotos.filter((photo) => photo.archive_folder_id == null)
    : state.archivePhotos.filter((photo) => photo.archive_folder_id === state.currentArchiveFolderId);
  if (!visiblePhotos.length) {
    elements.archivePhotosTable.innerHTML = `<tr><td colspan="6">No archived panos in this folder.</td></tr>`;
    return;
  }
  elements.archivePhotosTable.innerHTML = visiblePhotos.map((photo) => `
    <tr data-photo-id="${photo.id}">
      <td>${photo.thumbnail_url ? `<img class="thumb" src="${photo.thumbnail_url}" alt="">` : "-"}</td>
      <td>${baseName(photo.original_path)}</td>
      <td>${photo.archive_folder_name || "-"}</td>
      <td>${(photo.tags || []).map((tag) => `<span class="mini-pill">${tag.name}</span>`).join("") || "-"}</td>
      <td>${photo.reviewed ? badge("Reviewed") : badge("Pending", "warn")}</td>
      <td>
        <div class="inline-actions">
          <button class="secondary" type="button" data-view-photo-id="${photo.id}">View</button>
          <button class="secondary" type="button" data-open-file-photo-id="${photo.id}">File</button>
          <button class="secondary" type="button" data-open-folder-photo-id="${photo.id}">Folder</button>
        </div>
      </td>
    </tr>
  `).join("");
}

function viewerSequence() {
  if (state.viewerContext.source === "collection" && state.collectionDetail?.photos?.length) {
    return state.collectionDetail.photos;
  }
  if (state.viewerContext.source === "archive") {
    return state.currentArchiveFolderId == null
      ? state.archivePhotos.filter((photo) => photo.archive_folder_id == null)
      : state.archivePhotos.filter((photo) => photo.archive_folder_id === state.currentArchiveFolderId);
  }
  return state.photos;
}

function currentViewerIndex() {
  const photo = viewerPhoto();
  if (!photo) return -1;
  return viewerSequence().findIndex((item) => item.id === photo.id);
}

function renderCollections() {
  elements.collectionsList.innerHTML = state.collections.map((collection) => `
    <button class="stack-item ${collection.id === state.currentCollectionId ? "is-active" : ""}" type="button" data-collection-id="${collection.id}">
      <strong>${collection.name}</strong><span class="muted">${collection.item_count || 0} panos</span>
    </button>
  `).join("") || `<div class="muted">No collections yet.</div>`;
  const detail = state.collectionDetail;
  if (!detail) {
    elements.collectionPhotosTable.innerHTML = `<tr><td colspan="4">Select or create a collection.</td></tr>`;
    elements.collectionMapSvg.innerHTML = "";
    return;
  }
  elements.collectionPhotosTable.innerHTML = detail.photos.map((photo) => `
    <tr data-photo-id="${photo.id}">
      <td>${photo.thumbnail_url ? `<img class="thumb" src="${photo.thumbnail_url}" alt="">` : "-"}</td>
      <td>${baseName(photo.original_path)}</td>
      <td>${photo.area_name || "-"}</td>
      <td>${(photo.tags || []).map((tag) => `<span class="mini-pill">${tag.name}</span>`).join("") || "-"}</td>
    </tr>
  `).join("") || `<tr><td colspan="4">No panos in this collection.</td></tr>`;
  renderCollectionMap();
  renderCollectionViewer();
}

function renderCollectionMap() {
  const detail = state.collectionDetail;
  if (!detail || !detail.photos.length) {
    elements.collectionMapSvg.innerHTML = "";
    return;
  }
  const points = detail.photos.filter((photo) => photo.projected_x != null && photo.projected_y != null);
  if (!points.length) {
    elements.collectionMapSvg.innerHTML = `<text x="40" y="60" fill="#dfe7eb">No mapped panos.</text>`;
    return;
  }
  const minX = Math.min(...points.map((item) => item.projected_x));
  const maxX = Math.max(...points.map((item) => item.projected_x));
  const minY = Math.min(...points.map((item) => item.projected_y));
  const maxY = Math.max(...points.map((item) => item.projected_y));
  const scaleX = (value) => 80 + (((value - minX) / Math.max(maxX - minX, 1)) * 840);
  const scaleY = (value) => 80 + (((maxY - value) / Math.max(maxY - minY, 1)) * 540);
  elements.collectionMapSvg.innerHTML = detail.photos.map((photo) => {
    if (photo.projected_x == null || photo.projected_y == null) return "";
    return `
      <g data-view-photo-id="${photo.id}" class="collection-point">
        <circle cx="${scaleX(photo.projected_x)}" cy="${scaleY(photo.projected_y)}" r="12" fill="#7a9f84"></circle>
        <text x="${scaleX(photo.projected_x) + 18}" y="${scaleY(photo.projected_y) + 4}" fill="#edf2f4">${baseName(photo.original_path)}</text>
      </g>
    `;
  }).join("");
}

function viewerPhoto() {
  return state.viewerPayload?.photo || null;
}

function poseDefaults(photo) {
  if (!photo) return { yaw: 0, pitch: 0, fov: 75, northOffset: 0 };
  return {
    yaw: Number(photo.viewer_state?.default_yaw || 0),
    pitch: Number(photo.viewer_state?.default_pitch || 0),
    fov: Number(photo.viewer_state?.default_fov || 75),
    northOffset: Number(photo.viewer_state?.north_offset || 0),
  };
}

// Build the Photo Sphere Viewer marker list from the payload. Hotspots carry
// their target photo id so a marker click navigates pano-to-pano; annotations
// and issues are review call-outs.
function markersForPayload(payload) {
  const markers = [];
  for (const hotspot of payload.hotspots || []) {
    if (hotspot.disabled) continue;
    markers.push({
      id: `hotspot-${hotspot.id}`,
      kind: "hotspot",
      yaw: hotspot.yaw,
      pitch: hotspot.pitch,
      tooltip: hotspot.label || `Pano ${hotspot.target_photo_id}`,
      targetPhotoId: hotspot.target_photo_id,
      refId: hotspot.id,
    });
  }
  for (const annotation of payload.annotations || []) {
    markers.push({
      id: `annotation-${annotation.id}`,
      kind: "annotation",
      yaw: annotation.yaw,
      pitch: annotation.pitch,
      tooltip: annotation.label || "Annotation",
      color: annotation.style?.color,
      refId: annotation.id,
    });
  }
  for (const issue of payload.issues || []) {
    if (issue.yaw == null || issue.pitch == null) continue;
    markers.push({
      id: `issue-${issue.id}`,
      kind: "issue",
      yaw: issue.yaw,
      pitch: issue.pitch,
      tooltip: `${issue.title} · ${issue.status || "open"}/${issue.severity || "medium"}`,
      refId: issue.id,
    });
  }
  return markers;
}

// Each viewer container holds two persistent children: the PSV mount host and
// a flat-image overlay. We never tear the PSV WebGL context down — repeatedly
// creating/destroying WebGL contexts crashes QtWebEngine (Qt6WebEngineCore
// access violation on the field machines). Raw frames just show the overlay
// on top of the (idle) 360 viewer instead of destroying it.
function viewerSlotNodes(container) {
  let psvHost = container.querySelector(".viewer-360-psv");
  if (!psvHost) {
    container.innerHTML = "";
    psvHost = document.createElement("div");
    psvHost.className = "viewer-360-psv";
    const flat = document.createElement("div");
    flat.className = "viewer-360-flat";
    flat.hidden = true;
    container.appendChild(psvHost);
    container.appendChild(flat);
  }
  return {
    psvHost,
    flat: container.querySelector(".viewer-360-flat"),
  };
}

// Lazily mount a PSV instance in a container and wire its events once. The
// bridge module (viewer360.js) may still be loading when app.js first runs,
// so callers go through ensureViewer360Ready().
function ensureViewer360(slot, container) {
  if (state.viewer360[slot]) return state.viewer360[slot];
  if (!window.PanoViewer360 || !container) return null;
  const { psvHost } = viewerSlotNodes(container);
  const handle = window.PanoViewer360.mount(psvHost, {});
  if (!handle) return null;
  handle.on("select-marker", ({ data }) => {
    if (data.kind === "hotspot" && data.targetPhotoId) {
      loadViewer(data.targetPhotoId, state.viewerContext.source, state.viewerContext.collectionId)
        .catch((error) => setStatus(error.message, true));
    }
  });
  handle.on("click", ({ yaw, pitch }) => {
    handleViewerClick(slot, yaw, pitch);
  });
  state.viewer360[slot] = handle;
  return handle;
}

let viewer360ReadyPromise = null;
function ensureViewer360Ready() {
  if (window.PanoViewer360) return Promise.resolve();
  if (!viewer360ReadyPromise) {
    viewer360ReadyPromise = new Promise((resolve) => {
      window.addEventListener("panoviewer360ready", () => resolve(), { once: true });
    });
  }
  return viewer360ReadyPromise;
}

// A true equirectangular pano is ~2:1. Raw DJI stitch frames (the 4:3 source
// tiles in PANORAMA subfolders) sometimes get imported by mistake; mapping one
// onto a full sphere produces a mangled "tiny planet". Probe the image once and
// let the viewer fall back to a flat display for anything that isn't ~2:1.
const panoRatioCache = {};
function probeIsPanorama(url) {
  if (url in panoRatioCache) return Promise.resolve(panoRatioCache[url]);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ratio = img.naturalHeight ? img.naturalWidth / img.naturalHeight : 0;
      const isPano = ratio >= 1.9;
      panoRatioCache[url] = isPano;
      resolve(isPano);
    };
    img.onerror = () => {
      // Don't block a real pano on a transient load error.
      panoRatioCache[url] = true;
      resolve(true);
    };
    img.src = url;
  });
}

// Show a raw frame as a flat overlay. The PSV instance underneath is left
// mounted (its WebGL context stays alive); we never destroy it.
function showViewerFlat(slot, container, photo) {
  const { flat } = viewerSlotNodes(container);
  flat.innerHTML = `
    <div class="viewer-flat">
      <img src="${photo.viewer_image_url}" alt="">
      <p>This image is not a 360° panorama — it looks like a raw camera frame.
      Remove it from Process or Completed if it was imported by mistake.</p>
    </div>`;
  flat.hidden = false;
}

function hideViewerFlat(container) {
  const flat = container.querySelector(".viewer-360-flat");
  if (flat) {
    flat.hidden = true;
    flat.innerHTML = "";
  }
}

function archiveRecordForPhoto(photo) {
  if (!photo) return null;
  return state.archivePhotos.find((item) => item.id === photo.id) || null;
}

function gpsTextForPhoto(photo) {
  if (!photo) return "-";
  const gpsLat = photo.gps_lat ?? photo.latitude;
  const gpsLon = photo.gps_lon ?? photo.longitude;
  if (gpsLat != null && gpsLon != null) {
    return `${Number(gpsLat).toFixed(6)}, ${Number(gpsLon).toFixed(6)}`;
  }
  return "GPS unavailable";
}

function projectedTextForPhoto(photo) {
  if (!photo) return "-";
  if (photo.projected_x != null && photo.projected_y != null) {
    return `${Number(photo.projected_x).toFixed(2)}, ${Number(photo.projected_y).toFixed(2)}`;
  }
  return "Projected coordinates unavailable";
}

function viewerStatusLabel(photo) {
  if (!photo) return "No selection";
  if (photo.error) return "Error";
  if (photo.reviewed) return "Reviewed";
  if (photo.applied) return "Processed";
  return "Pending";
}

function setViewerCounts(payload = state.viewerPayload) {
  const hotspotCount = payload?.hotspots?.length || 0;
  elements.viewerHotspotsBadge.textContent = String(hotspotCount);
}

function renderViewerEmptyState() {
  elements.viewerSelectedName.textContent = "None";
  elements.viewerSelectedState.textContent = "Select a pano to begin";
  elements.viewerAreaName.textContent = "-";
  elements.viewerMatchMode.textContent = "No match loaded";
  elements.viewerCaptureDate.textContent = "-";
  elements.viewerReviewStatus.textContent = "-";
  elements.viewerArchiveStatus.textContent = processedPhotos().length ? "Processed panos available" : "No processed panos available";
  elements.viewerStageTitle.textContent = "No pano selected";
  elements.viewerStageBadge.textContent = "Waiting";
  elements.viewerStageBadge.className = "badge warn";
  elements.viewerDetailStatus.textContent = "No selection";
  elements.viewerDetailStatus.className = "badge warn";
  elements.viewerDetailsBody.innerHTML = `
    <div><span>Next step</span><strong>Select a pano from Processed, Archive, Collections, Review, or Map.</strong></div>
  `;
  elements.viewerEmptyState.hidden = false;
  setViewerCounts(null);
}

function renderViewerDetails(payload) {
  const photo = payload.photo;
  const archiveRecord = archiveRecordForPhoto(photo);
  elements.viewerSelectedName.textContent = baseName(photo.final_filename || photo.proposed_filename || photo.original_path);
  elements.viewerSelectedState.textContent = viewerStatusLabel(photo);
  elements.viewerAreaName.textContent = photo.area_name || "Unassigned";
  elements.viewerMatchMode.textContent = photo.match_mode || "No match mode";
  elements.viewerCaptureDate.textContent = fmtDate(photo.capture_ts);
  elements.viewerReviewStatus.textContent = photo.reviewed ? "Reviewed" : photo.error ? "Error" : "Open";
  elements.viewerArchiveStatus.textContent = archiveRecord?.archive_folder_name || (photo.applied ? "Processed output" : "Pending input");
  elements.viewerStageTitle.textContent = baseName(photo.final_filename || photo.proposed_filename || photo.original_path);
  elements.viewerStageBadge.textContent = viewerStatusLabel(photo);
  elements.viewerStageBadge.className = photo.error ? "badge error" : photo.reviewed ? "badge" : "badge warn";
  elements.viewerDetailStatus.textContent = viewerStatusLabel(photo);
  elements.viewerDetailStatus.className = photo.error ? "badge error" : photo.reviewed ? "badge" : "badge warn";
  elements.viewerDetailsBody.innerHTML = `
    <div><span>Original</span><strong>${shortPath(photo.original_path)}</strong></div>
    <div><span>Proposed / Final</span><strong>${photo.final_filename || photo.proposed_filename || "-"}</strong></div>
    <div><span>Capture Date</span><strong>${fmtDate(photo.capture_ts)}</strong></div>
    <div><span>Matched Area</span><strong>${photo.area_name || "Unassigned"}</strong><small>${photo.match_mode || "No match mode"}</small></div>
    <div><span>Status</span><strong>${photo.error || viewerStatusLabel(photo)}</strong></div>
    <div><span>GPS</span><strong>${gpsTextForPhoto(photo)}</strong><small>${projectedTextForPhoto(photo)}</small></div>
    <div><span>Archive / Review</span><strong>${archiveRecord?.archive_folder_name || "Not archived"}</strong><small>${photo.reviewed ? "Reviewed" : "Not reviewed"}</small></div>
  `;
  elements.viewerEmptyState.hidden = true;
  setViewerCounts(payload);
}

function renderViewerLists(payload) {
  elements.viewerHotspotsList.innerHTML = payload.hotspots.map((item) => `
    <div class="stack-item compact review-item"><strong>${item.label || `Pano ${item.target_photo_id}`}</strong><span>Target pano #${item.target_photo_id}${item.disabled ? " · disabled" : ""}</span></div>
  `).join("") || `<div class="muted">No hotspots yet. Add pano-to-pano navigation links.</div>`;
}

// Load the panorama + markers into a PSV slot, only re-loading the image when
// the photo actually changes (marker-only refreshes are cheap). If the bridge
// module hasn't finished loading yet, retry once it signals ready.
function syncViewer360(slot, container, payload) {
  if (payload.photo.isPanorama === false) {
    showViewerFlat(slot, container, payload.photo);
    return;
  }
  hideViewerFlat(container);
  const handle = ensureViewer360(slot, container);
  if (!handle) {
    ensureViewer360Ready().then(() => renderViewer());
    return;
  }
  state.viewer360Loaded = state.viewer360Loaded || {};
  const key = `${payload.photo.id}:${payload.photo.viewer_image_url}`;
  if (state.viewer360Loaded[slot] !== key) {
    state.viewer360Loaded[slot] = key;
    handle
      .setPanorama(payload.photo.viewer_image_url, poseDefaults(payload.photo))
      .then(() => handle.setMarkers(markersForPayload(payload)));
  } else {
    handle.setMarkers(markersForPayload(payload));
  }
}

function renderViewer() {
  const payload = state.viewerPayload;
  if (!payload) {
    renderViewerEmptyState();
    elements.viewerHotspotsList.innerHTML = `<div class="muted">No pano selected.</div>`;
    elements.viewerPrevButton.disabled = true;
    elements.viewerNextButton.disabled = true;
    elements.viewerOpenMapButton.disabled = true;
    if (elements.viewerFullscreenButton) {
      elements.viewerFullscreenButton.disabled = true;
    }
    return;
  }
  syncViewer360("viewer", elements.viewer360Container, payload);
  renderViewerDetails(payload);
  renderViewerLists(payload);
  const index = currentViewerIndex();
  const sequence = viewerSequence();
  elements.viewerPrevButton.disabled = index <= 0;
  elements.viewerNextButton.disabled = index < 0 || index >= sequence.length - 1;
  elements.viewerOpenMapButton.disabled = false;
  if (elements.viewerFullscreenButton) {
    elements.viewerFullscreenButton.disabled = false;
    elements.viewerFullscreenButton.textContent = "Full Screen";
  }
}

function renderCollectionViewer() {
  if (!state.viewerPayload || state.viewerContext.source !== "collection") {
    return;
  }
  syncViewer360("collection", elements.collectionViewer360Container, state.viewerPayload);
}

function renderAudit() {
  elements.auditTable.innerHTML = state.auditEvents.map((event) => `
    <tr>
      <td>${fmtDate(event.created_at)}</td>
      <td>${event.action_type}</td>
      <td>${event.entity_type}${event.entity_id ? ` #${event.entity_id}` : ""}</td>
      <td>${JSON.stringify(event.payload || {})}</td>
    </tr>
  `).join("") || `<tr><td colspan="4">No audit events yet.</td></tr>`;
}

function renderRuns() {
  const latestRun = state.runs[0] || null;
  elements.rollbackButton.disabled =
    !state.currentProjectId || !latestRun || Boolean(latestRun.rollback_completed_at);
  if (!state.runs.length) {
    elements.runsTable.innerHTML = `<tr><td colspan="5">No rename runs yet.</td></tr>`;
    return;
  }
  elements.runsTable.innerHTML = state.runs.map((run, index) => {
    const canRollback = index === 0 && !run.rollback_completed_at;
    const summary = run.summary || {};
    return `
      <tr>
        <td>${fmtDate(run.started_at)}</td>
        <td>${fmtDate(run.completed_at)}</td>
        <td>${run.batch_id}</td>
        <td>${summary.renamed || 0} renamed, ${summary.unchanged || 0} unchanged, ${summary.errors || 0} errors</td>
        <td>${run.rollback_completed_at
          ? badge("Rolled Back", "warn")
          : canRollback
            ? badge("Rollback Ready")
            : badge("Locked")}</td>
      </tr>
    `;
  }).join("");
}

function labelLinesForPhoto(photo) {
  if (!state.mapLabels.enabled) return [];
  const lines = [];
  if (state.mapLabels.showOriginal) {
    lines.push(baseName(photo.original_path));
  }
  if (state.mapLabels.showProposed && photo.proposed_filename) {
    lines.push(photo.proposed_filename);
  }
  return lines.filter(Boolean);
}

function syncMapAreaDraft(selectedPhoto) {
  if (!selectedPhoto) {
    state.mapAreaDraftPhotoId = null;
    state.mapAreaDraftId = null;
    state.mapAreaMenuOpen = false;
    return;
  }
  if (state.mapAreaDraftPhotoId !== selectedPhoto.id) {
    state.mapAreaDraftPhotoId = selectedPhoto.id;
    state.mapAreaDraftId = selectedPhoto.matched_area_id ?? null;
    state.mapAreaMenuOpen = false;
  }
}

// Resolve the active capture-date window, or null when date filtering is off.
// An explicit From/To range wins; otherwise it's a rolling "last N days".
function mapDateBounds() {
  const filter = state.mapDateFilter;
  if (!filter.enabled) return null;
  let start = null;
  let end = null;
  if (filter.from) start = new Date(`${filter.from}T00:00:00`);
  if (filter.to) end = new Date(`${filter.to}T23:59:59.999`);
  if (!start && !end) {
    start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - filter.days);
  }
  return { start, end };
}

function visibleMapPhotos() {
  const bounds = mapDateBounds();
  return (state.mapData?.photos || []).filter((photo) => {
    if (!(state.mapVisibility.showProcessed || !photo.applied)) return false;
    // Undated panos are never hidden by the date filter (don't lose unknowns).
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

function boundsFromMapData() {
  const candidates = [];
  if (state.mapData?.overlay?.bounds) {
    candidates.push(state.mapData.overlay.bounds);
  }
  for (const area of state.mapData?.areas || []) {
    candidates.push(area.bbox);
  }
  for (const photo of visibleMapPhotos()) {
    if (photo.projected_x != null && photo.projected_y != null) {
      candidates.push([photo.projected_x, photo.projected_y, photo.projected_x, photo.projected_y]);
    }
  }
  // Cloud panos can be the only geometry on a fresh machine — let them boot and
  // fit the map even with no local areas/photos yet.
  if (state.showCloudPanos) {
    for (const pano of state.cloudPanos) {
      if (pano.projected_x != null && pano.projected_y != null) {
        candidates.push([pano.projected_x, pano.projected_y, pano.projected_x, pano.projected_y]);
      }
    }
  }
  if (!candidates.length) return null;
  return [
    Math.min(...candidates.map((item) => item[0])),
    Math.min(...candidates.map((item) => item[1])),
    Math.max(...candidates.map((item) => item[2])),
    Math.max(...candidates.map((item) => item[3])),
  ];
}

function selectedMapPhoto() {
  return state.photos.find((photo) => photo.id === state.selectedPhotoId) || null;
}

function mapDataStatusText() {
  if (!state.currentProjectId) return { label: "No Template", detail: "Select or create a template" };
  if (state.mapDataLoading) return { label: "Loading", detail: "Fetching map layers" };
  if (state.mapDataError) return { label: "Error", detail: state.mapDataError };
  if (!state.mapData) return { label: "Waiting", detail: "Map data not loaded" };
  return { label: "Ready", detail: `${visibleMapPhotos().length} visible point${visibleMapPhotos().length === 1 ? "" : "s"}` };
}

function mapOverlayStatusText() {
  if (state.overlay?.error) return "Warning";
  const choices = overlayChoices();
  if (!choices.length) return "None";
  if (state.overlayHidden) return "Hidden";
  if (choices.length > 1) {
    const active = activeMapOverlay();
    if (active) return overlayDisplayName(active);
  }
  return "Loaded";
}

function photoMapStatus(photo) {
  if (!photo) return "No selection";
  if (photo.error) return "Error";
  if (photo.applied) return "Processed";
  if (photo.match_mode === "nearest") return "Nearest match";
  if (photo.match_mode === "manual") return "Manual match";
  if (!photo.matched_area_id) return "Unmatched";
  return "Pending review";
}

function renderMapSummary() {
  const selected = selectedMapPhoto();
  const dataStatus = mapDataStatusText();
  elements.mapAreaCount.textContent = String(state.areas.length);
  elements.mapPendingCount.textContent = String(pendingPhotos().filter((photo) => photo.projected_x != null && photo.projected_y != null).length);
  elements.mapProcessedCount.textContent = String(processedPhotos().filter((photo) => photo.projected_x != null && photo.projected_y != null).length);
  elements.mapSelectedLabel.textContent = selected ? baseName(selected.proposed_filename || selected.final_filename || selected.original_path) : "None";
  elements.mapSelectedStatus.textContent = selected ? photoMapStatus(selected) : "Select a pano point";
  elements.mapOverlayStatus.textContent = mapOverlayStatusText();
  renderOverlaySwitch();
  elements.mapDataStatus.textContent = dataStatus.label;
  elements.mapDataDetail.textContent = dataStatus.detail;
}

function setMapStateOverlay(title, detail = "", kind = "") {
  if (!elements.mapStateOverlay) return;
  if (!title) {
    elements.mapStateOverlay.hidden = true;
    elements.mapCanvas.classList.remove("has-map-state", "has-map-error");
    elements.mapStateOverlay.innerHTML = "";
    return;
  }
  elements.mapStateOverlay.hidden = false;
  elements.mapCanvas.classList.add("has-map-state");
  elements.mapCanvas.classList.toggle("has-map-error", kind === "error");
  elements.mapStateOverlay.innerHTML = `
    <div class="map-state-card ${kind === "error" ? "error" : ""}">
      <strong>${title}</strong>
      ${detail ? `<span>${detail}</span>` : ""}
    </div>
  `;
}

function coordinatesForPhoto(photo) {
  const gpsLat = photo.gps_lat ?? photo.latitude;
  const gpsLon = photo.gps_lon ?? photo.longitude;
  const gps = gpsLat != null && gpsLon != null
    ? `${Number(gpsLat).toFixed(6)}, ${Number(gpsLon).toFixed(6)}`
    : "GPS unavailable";
  const projected = photo.projected_x != null && photo.projected_y != null
    ? `${Number(photo.projected_x).toFixed(2)}, ${Number(photo.projected_y).toFixed(2)}`
    : "Projected coordinates unavailable";
  return { gps, projected };
}

function renderMapDrawDetail() {
  const canSave = state.drawArea.points.length >= 3 && state.drawArea.name.trim();
  elements.mapDetail.innerHTML = `
    <div class="map-guidance-card draw-active">
      <strong>Draw Area Mode Active</strong>
      <span>Click the map to place vertices. Drag to pan and use the wheel to zoom while tracing the footprint.</span>
    </div>
    <div class="detail-form map-draw-form">
      <label>
        <span>Area name</span>
        <input id="draw-area-name" type="text" value="${state.drawArea.name.replace(/"/g, "&quot;")}" placeholder="Custom area name">
      </label>
      <label>
        <span>Color</span>
        <input id="draw-area-color" type="color" value="${state.drawArea.color}">
      </label>
      <div class="muted">${state.drawArea.points.length} point${state.drawArea.points.length === 1 ? "" : "s"} placed</div>
      <div class="detail-actions">
        <button id="draw-area-save-button" type="button" ${canSave ? "" : "disabled"}>Save Area</button>
        <button id="draw-area-undo-button" class="secondary" type="button" ${state.drawArea.points.length ? "" : "disabled"}>Undo</button>
        <button id="draw-area-cancel-button" class="secondary" type="button">Cancel</button>
      </div>
    </div>
    ${state.overlay?.error ? `<div class="map-warning">Overlay: ${state.overlay.error}</div>` : ""}
  `;
}

function renderMapSelectedDetail(selectedPhoto) {
  syncMapAreaDraft(selectedPhoto);
  const draftAreaId = state.mapAreaDraftId;
  const draftArea = state.areas.find((area) => area.id === draftAreaId) || null;
  const draftAreaLabel = draftArea ? draftArea.name : "Unassigned";
  const coordinates = coordinatesForPhoto(selectedPhoto);
  const isArchived = state.archivePhotos.some((photo) => photo.id === selectedPhoto.id);
  const areaOptions = [
    `
      <button class="area-option ${draftAreaId == null ? "is-active" : ""}" type="button" data-area-option-id="">
        Unassigned
      </button>
    `,
    ...areasByName().map((area) => `
      <button
        class="area-option ${draftAreaId === area.id ? "is-active" : ""}"
        type="button"
        data-area-option-id="${area.id}"
      >
        ${area.name}
      </button>
    `),
  ].join("");
  const areaEditor = selectedPhoto.applied
    ? `<div class="map-guidance-card">
         <strong>Renamed</strong>
         <span>This pano has been renamed. Roll back to undo the rename, restore the original filename, and return it to pending so it can be re-assigned.</span>
         <button data-map-action="rollback-photo" class="secondary" type="button">Roll Back Rename</button>
       </div>`
    : `
      <div class="detail-form map-area-editor">
        <div>
          <span>Change Area</span>
          <div class="area-picker">
            <button id="map-area-trigger" class="area-picker-trigger secondary" type="button" aria-expanded="${state.mapAreaMenuOpen ? "true" : "false"}">
              <span>${draftAreaLabel}</span>
              <span>${state.mapAreaMenuOpen ? "▴" : "▾"}</span>
            </button>
            <div class="area-option-list ${state.mapAreaMenuOpen ? "is-open" : ""}">
              ${areaOptions}
            </div>
          </div>
        </div>
      </div>
    `;
  const infoOpen = state.mapDetailInfoOpen;
  elements.mapDetail.innerHTML = `
    <div class="map-selected-title">
      <strong>${baseName(selectedPhoto.proposed_filename || selectedPhoto.final_filename || selectedPhoto.original_path)}</strong>
      <span>${photoMapStatus(selectedPhoto)}</span>
    </div>
    ${areaEditor}
    <div class="detail-actions map-detail-actions">
      <button data-map-action="open-viewer" type="button">Open Viewer</button>
      <button data-map-action="open-source" class="secondary" type="button">Open ${selectedPhoto.applied ? "Processed" : "Pending"}</button>
    </div>
    <div class="map-info-dropdown">
      <button class="map-info-toggle secondary" type="button" data-map-action="toggle-info" aria-expanded="${infoOpen ? "true" : "false"}">
        <span>Details</span><span>${infoOpen ? "▴" : "▾"}</span>
      </button>
      <div class="map-detail-stack ${infoOpen ? "is-open" : ""}">
        <div><span>Original</span><strong>${shortPath(selectedPhoto.original_path)}</strong></div>
        <div><span>Proposed / Final</span><strong>${selectedPhoto.proposed_filename || selectedPhoto.final_filename || "-"}</strong></div>
        <div><span>Capture Date</span><strong>${fmtDate(selectedPhoto.capture_ts)}</strong></div>
        <div><span>Matched Area</span><strong>${selectedPhoto.area_name || "Unassigned"}</strong><small>${selectedPhoto.match_mode || "No match mode"}</small></div>
        <div><span>Coordinates</span><strong>${coordinates.gps}</strong><small>${coordinates.projected}</small></div>
        ${selectedPhoto.error ? `<div class="map-detail-error"><span>Error</span><strong>${selectedPhoto.error}</strong></div>` : ""}
      </div>
    </div>
    ${selectedPhoto.applied ? "" : `<div class="detail-actions"><button data-map-action="remove-photo" class="secondary danger map-remove-action" type="button">Remove Photo</button></div>`}
    ${state.overlay?.error ? `<div class="map-warning">Overlay: ${state.overlay.error}</div>` : ""}
  `;
}

function renderMapEmptyDetail(message = "Select a pano point on the map or a photo row to inspect details.") {
  elements.mapDetail.innerHTML = `
    <div class="map-guidance-card">
      <strong>No pano selected</strong>
      <span>${message}</span>
    </div>
    <div class="map-detail-stack">
      <div><span>Tip</span><strong>Use the Pending queue or Processed list to focus a photo on this map.</strong></div>
      <div><span>Layers</span><strong>Enable processed panos and labels from the command bar when validating renamed outputs.</strong></div>
    </div>
    ${state.overlay?.error ? `<div class="map-warning">Overlay warning: ${state.overlay.error}</div>` : ""}
  `;
}

// ---- Leaflet map engine ----
// The map runs on Leaflet with L.CRS.Simple: latLng pairs are
// [northing, easting] in the project's EPSG:26912 meters, so geometry from
// the backend is used as-is. Layers rebuild only when map data or display
// options change; hover and selection restyle individual markers, which is
// what makes pan/zoom/hover smooth compared to the old full-SVG rebuilds.

function leafletBoundsFrom(bounds) {
  const [minx, miny, maxx, maxy] = bounds;
  return L.latLngBounds([miny, minx], [maxy, maxx]);
}

function photoMarkerStyle(photo) {
  const isSelected = photo.id === state.selectedPhotoId;
  const isHovered = photo.id === state.hoveredPhotoId;
  const fill = photo.error
    ? "#d06a6a"
    : photo.applied
      ? "#4da1dc"
      : photo.match_mode === "nearest" || photo.match_mode === "manual"
        ? "#d88d51"
        : "#7a9f84";
  return {
    radius: isSelected ? 9 : isHovered ? 7.5 : 5.5,
    fillColor: fill,
    fillOpacity: 0.95,
    color: isSelected || isHovered ? "#b8db66" : "rgba(255, 255, 255, 0.86)",
    weight: isSelected || isHovered ? 3 : 1.5,
  };
}

function applyMarkerStyle(entry) {
  const style = photoMarkerStyle(entry.photo);
  entry.marker.setStyle(style);
  entry.marker.setRadius(style.radius);
}

function setMapHover(photoId) {
  const nextHovered = state.suppressHover ? null : photoId;
  if (state.hoveredPhotoId === nextHovered) return;
  const previous = state.hoveredPhotoId;
  state.hoveredPhotoId = nextHovered;
  const leaf = state.leaflet;
  if (!leaf) return;
  for (const id of [previous, nextHovered]) {
    const entry = id != null ? leaf.markers[id] : null;
    if (entry) applyMarkerStyle(entry);
  }
}

function selectMapPhoto(photoId) {
  state.selectedPhotoId = photoId;
  renderPhotos();
  renderProcessed();
  renderMap();
}

function ensureLeafletMap() {
  if (state.leaflet) return state.leaflet;
  const map = L.map(elements.leafletMap, {
    crs: L.CRS.Simple,
    minZoom: -12,
    maxZoom: 12,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    wheelPxPerZoomLevel: 90,
    attributionControl: false,
    zoomControl: false,
  });
  // Leaflet's invalidateSize/fitBounds are inert until the map has a view,
  // so load it immediately; the real fit happens once data and layout exist.
  map.setView([0, 0], 0);
  map.on("click", (event) => {
    if (!state.drawArea.active) return;
    state.drawArea.points.push({ x: event.latlng.lng, y: event.latlng.lat });
    renderMap();
  });
  state.leaflet = {
    map,
    overlayLayer: null,
    overlayKey: null,
    areaLayer: L.layerGroup().addTo(map),
    photoLayer: L.layerGroup().addTo(map),
    drawLayer: L.layerGroup().addTo(map),
    areaEditLayer: L.layerGroup().addTo(map),
    areaEditPolys: [],
    cloudLayer: L.layerGroup().addTo(map),
    markers: {},
    dataKey: null,
    fitted: false,
    fitZoom: 0,
  };
  return state.leaflet;
}

function leafletDataKey() {
  return [
    state.mapDataVersion,
    state.mapVisibility.showProcessed,
    state.mapLabels.enabled,
    state.mapLabels.showOriginal,
    state.mapLabels.showProposed,
    state.mapDateFilter.enabled,
    state.mapDateFilter.days,
    state.mapDateFilter.from,
    state.mapDateFilter.to,
    state.showCloudPanos,
    state.cloudPanosVersion,
  ].join("|");
}

function activeMapOverlay() {
  if (state.overlayHidden) return null;
  if (state.selectedOverlayId) {
    const chosen = (state.overlays || []).find((item) => item.id === state.selectedOverlayId);
    if (chosen) return chosen;
  }
  return state.mapData?.overlay || null;
}

// The overlays available to cycle through on the map.
function overlayChoices() {
  if (state.overlays && state.overlays.length) return state.overlays;
  return state.mapData?.overlay ? [state.mapData.overlay] : [];
}

// The overlay chip opens an in-page dropdown (native <select> popups render
// badly in QtWebEngine) to switch between overlays or hide the overlay.
function renderOverlaySwitch() {
  const list = elements.mapOverlayOptions;
  if (!list || !elements.mapOverlayChip) return;
  const choices = overlayChoices();
  elements.mapOverlayChip.disabled = choices.length === 0;
  if (!choices.length) state.overlayMenuOpen = false;
  elements.mapOverlayChip.setAttribute(
    "aria-expanded",
    state.overlayMenuOpen ? "true" : "false",
  );
  list.classList.toggle("is-open", state.overlayMenuOpen && choices.length > 0);
  if (!state.overlayMenuOpen || !choices.length) {
    list.innerHTML = "";
    return;
  }
  const active = activeMapOverlay();
  const options = choices.map((item) => {
    const isActive = !state.overlayHidden && active && active.id === item.id;
    return `<button class="area-option${isActive ? " is-active" : ""}" type="button" data-overlay-choice="${item.id}">${escapeHtml(overlayDisplayName(item))}</button>`;
  });
  options.push(
    `<button class="area-option${state.overlayHidden ? " is-active" : ""}" type="button" data-overlay-choice="hidden">Hide overlay</button>`,
  );
  list.innerHTML = options.join("");
}

function toggleOverlayMenu() {
  if (!overlayChoices().length) return;
  state.overlayMenuOpen = !state.overlayMenuOpen;
  renderOverlaySwitch();
}

function closeOverlayMenu() {
  if (!state.overlayMenuOpen) return;
  state.overlayMenuOpen = false;
  renderOverlaySwitch();
}

function chooseOverlay(value) {
  if (value === "hidden") {
    state.overlayHidden = true;
  } else {
    state.overlayHidden = false;
    state.selectedOverlayId = Number(value) || null;
  }
  state.overlayMenuOpen = false;
  renderMap();
}

function renderMapOverlayPicker() {
  const picker = document.getElementById("map-overlay-picker");
  const select = document.getElementById("map-overlay-select");
  if (!picker || !select) return;
  const overlays = state.overlays || [];
  picker.hidden = overlays.length < 2;
  if (overlays.length < 2) return;
  const active = activeMapOverlay();
  select.innerHTML = overlays
    .map((item) => `<option value="${item.id}">${overlayDisplayName(item)}</option>`)
    .join("");
  if (active) {
    select.value = String(active.id);
  }
}

function syncOverlayLayer(leaf) {
  // The overlay layer has its own identity key: rebuilding it is expensive
  // (tile refetches, or a giant PNG re-decode on the imageOverlay fallback)
  // and only necessary when a different overlay/source is shown.
  const overlay = activeMapOverlay();
  const usable = overlay?.bounds && (overlay.tile_url || overlay.image_url);
  const key = usable
    ? `${overlay.id}|${overlay.tile_url || overlay.image_url}|${JSON.stringify(overlay.bounds)}`
    : null;
  if (leaf.overlayKey === key) return;
  leaf.overlayKey = key;

  if (leaf.overlayLayer) {
    leaf.map.removeLayer(leaf.overlayLayer);
    leaf.overlayLayer = null;
  }
  if (!usable) return;
  leaf.overlayLayer = createOverlayRasterLayer(overlay).addTo(leaf.map);
  leaf.overlayLayer.bringToBack();
}

// The map background raster for an overlay. Shared by the Review map and the
// Pano Overlay tab so both show the same site context.
function createOverlayRasterLayer(overlay) {
  const [ox1, oy1, ox2, oy2] = overlay.bounds;
  const overlayBounds = L.latLngBounds([oy1, ox1], [oy2, ox2]);
  if (overlay.tile_url) {
    // Tile pyramid (PMTiles-backed): the GPU only holds visible tiles,
    // which avoids the oversized-texture compositor corruption that a
    // single full-resolution imageOverlay causes in the desktop shell.
    return L.tileLayer(overlay.tile_url, {
      bounds: overlayBounds,
      minNativeZoom: overlay.tile_min_zoom,
      maxNativeZoom: overlay.tile_max_zoom,
      minZoom: -12,
      maxZoom: 12,
      tileSize: 256,
      opacity: 0.72,
      updateWhenZooming: false,
    });
  }
  return L.imageOverlay(overlay.image_url, overlayBounds, { opacity: 0.72 });
}

function syncLeafletLayers(leaf) {
  syncOverlayLayer(leaf);
  const key = leafletDataKey();
  if (leaf.dataKey === key) return;
  leaf.dataKey = key;

  leaf.areaLayer.clearLayers();
  for (const area of state.mapData?.areas || []) {
    const color = area.display_color || "#175c4c";
    for (const part of area.parts || []) {
      const polygon = L.polygon(part.map(([x, y]) => [y, x]), {
        color,
        weight: 2,
        fillColor: color,
        fillOpacity: 0.18,
      }).addTo(leaf.areaLayer);
      // In "Edit Area" pick mode, clicking an area starts the vertex editor.
      polygon.on("click", () => {
        if (state.areaEdit.picking) beginAreaEdit(area);
      });
    }
    if (area.label_anchor?.length === 2) {
      L.tooltip({
        permanent: true,
        direction: "right",
        offset: [8, 0],
        className: "map-area-tooltip",
      })
        .setLatLng([area.label_anchor[1], area.label_anchor[0]])
        .setContent(area.name)
        .addTo(leaf.areaLayer);
    }
  }

  leaf.photoLayer.clearLayers();
  leaf.markers = {};
  for (const photo of visibleMapPhotos()) {
    if (photo.projected_x == null || photo.projected_y == null) continue;
    const marker = L.circleMarker([photo.projected_y, photo.projected_x], photoMarkerStyle(photo));
    const labelLines = labelLinesForPhoto(photo);
    if (labelLines.length) {
      marker.bindTooltip(labelLines.map(escapeHtml).join("<br>"), {
        permanent: true,
        direction: "right",
        offset: [9, 0],
        className: "map-photo-tooltip",
      });
    }
    marker.on("click", (event) => {
      if (state.drawArea.active) {
        state.drawArea.points.push({ x: event.latlng.lng, y: event.latlng.lat });
        renderMap();
        return;
      }
      selectMapPhoto(photo.id);
    });
    marker.on("mouseover", () => setMapHover(photo.id));
    marker.on("mouseout", () => setMapHover(null));
    marker.addTo(leaf.photoLayer);
    leaf.markers[photo.id] = { marker, photo };
  }

  syncCloudLayer(leaf);
}

// Cloud panos: the org's exported panos from every computer (no image data),
// plotted at their real GPS (projected server-side). Purple so they read
// distinctly from local processed (blue); hollow when they came from another
// machine, solid for this computer's own exports.
function cloudMarkerStyle(pano) {
  return {
    radius: 5,
    fillColor: pano.is_own ? "#9b7fd4" : "#241b3a",
    fillOpacity: pano.is_own ? 0.95 : 0.25,
    color: "#b79cf0",
    weight: pano.is_own ? 1.5 : 2,
    dashArray: pano.is_own ? null : "3 3",
  };
}

function syncCloudLayer(leaf) {
  leaf.cloudLayer.clearLayers();
  if (!state.showCloudPanos) return;
  for (const pano of state.cloudPanos) {
    if (pano.projected_x == null || pano.projected_y == null) continue;
    const marker = L.circleMarker([pano.projected_y, pano.projected_x], cloudMarkerStyle(pano));
    const who = pano.computer_name ? ` · ${escapeHtml(pano.computer_name)}` : "";
    marker.bindTooltip(`${escapeHtml(pano.final_name)}${who}`, {
      direction: "right",
      offset: [8, 0],
      className: "map-cloud-tooltip",
    });
    marker.addTo(leaf.cloudLayer);
  }
}

function syncDrawLayer(leaf) {
  leaf.drawLayer.clearLayers();
  if (!state.drawArea.points.length) return;
  const latlngs = state.drawArea.points.map((point) => [point.y, point.x]);
  const shapeOptions = {
    color: state.drawArea.color,
    weight: 2,
    dashArray: "8 6",
    fillColor: state.drawArea.color,
    fillOpacity: 0.2,
  };
  if (latlngs.length >= 3) {
    L.polygon(latlngs, shapeOptions).addTo(leaf.drawLayer);
  } else if (latlngs.length === 2) {
    L.polyline(latlngs, { ...shapeOptions, fill: false }).addTo(leaf.drawLayer);
  }
  for (const point of state.drawArea.points) {
    L.circleMarker([point.y, point.x], {
      radius: 4,
      color: "#ffffff",
      weight: 1.2,
      fillColor: state.drawArea.color,
      fillOpacity: 1,
    }).addTo(leaf.drawLayer);
  }
}

// ---- Area geometry editor (issue #29) ----

function areaVertexIcon(selected) {
  return L.divIcon({
    className: `area-vertex-handle${selected ? " is-selected" : ""}`,
    iconSize: selected ? [16, 16] : [13, 13],
  });
}

function areaMidpointIcon() {
  return L.divIcon({ className: "area-vertex-add", iconSize: [11, 11] });
}

// Strip a polygon's repeated closing coordinate so editing handles don't stack.
function ringPointsFromPart(part) {
  const points = part.map(([x, y]) => ({ x, y }));
  if (points.length > 1) {
    const first = points[0];
    const last = points[points.length - 1];
    if (Math.abs(first.x - last.x) < 1e-6 && Math.abs(first.y - last.y) < 1e-6) {
      points.pop();
    }
  }
  return points;
}

function beginAreaEdit(area) {
  if (!area) return;
  state.selectedPhotoId = null;
  resetDrawArea();
  state.areaEdit = {
    active: true,
    picking: false,
    areaId: area.id,
    name: area.name,
    color: area.display_color || "#175c4c",
    rings: (area.parts || []).map(ringPointsFromPart).filter((ring) => ring.length >= 3),
    selected: null,
  };
  renderMap();
}

function cancelAreaEdit() {
  state.areaEdit = {
    active: false,
    picking: false,
    areaId: null,
    name: "",
    color: "#175c4c",
    rings: [],
    selected: null,
  };
  setHoverSuppressed(false);
  renderMap();
}

function toggleAreaEditPick() {
  if (state.areaEdit.active || state.areaEdit.picking) {
    cancelAreaEdit();
    return;
  }
  if (state.drawArea.active) resetDrawArea();
  state.selectedPhotoId = null;
  state.areaEdit.picking = true;
  setHoverSuppressed(true);
  renderMap();
}

function insertAreaVertex(ringIndex, insertAt, point) {
  const ring = state.areaEdit.rings[ringIndex];
  if (!ring) return;
  ring.splice(insertAt, 0, { x: point.x, y: point.y });
  state.areaEdit.selected = { ring: ringIndex, idx: insertAt };
  renderMap();
}

function deleteSelectedAreaVertex() {
  const selected = state.areaEdit.selected;
  if (!selected) return;
  const ring = state.areaEdit.rings[selected.ring];
  if (!ring || ring.length <= 3) {
    setStatus("Each area part needs at least 3 points.", true);
    return;
  }
  ring.splice(selected.idx, 1);
  state.areaEdit.selected = null;
  renderMap();
}

function syncAreaEditLayer(leaf) {
  leaf.areaEditLayer.clearLayers();
  leaf.areaEditPolys = [];
  if (!state.areaEdit.active) return;
  const color = state.areaEdit.color || "#175c4c";
  state.areaEdit.rings.forEach((ring, ringIndex) => {
    const latlngs = ring.map((point) => [point.y, point.x]);
    const outline = L.polygon(latlngs, {
      color,
      weight: 2,
      dashArray: "6 5",
      fillColor: color,
      fillOpacity: 0.12,
    }).addTo(leaf.areaEditLayer);
    leaf.areaEditPolys[ringIndex] = outline;

    // Midpoint "add" handles sit on each edge; clicking one inserts a vertex.
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      L.marker([mid.y, mid.x], { icon: areaMidpointIcon(), keyboard: false })
        .on("click", () => insertAreaVertex(ringIndex, i + 1, mid))
        .addTo(leaf.areaEditLayer);
    }

    // Draggable vertex handles.
    ring.forEach((point, idx) => {
      const selected =
        state.areaEdit.selected &&
        state.areaEdit.selected.ring === ringIndex &&
        state.areaEdit.selected.idx === idx;
      const handle = L.marker([point.y, point.x], {
        draggable: true,
        icon: areaVertexIcon(selected),
        keyboard: false,
      });
      handle.on("drag", (event) => {
        const ll = event.target.getLatLng();
        ring[idx] = { x: ll.lng, y: ll.lat };
        outline.setLatLngs(ring.map((pt) => [pt.y, pt.x]));
      });
      handle.on("dragend", () => syncAreaEditLayer(leaf));
      handle.on("click", () => {
        state.areaEdit.selected = selected ? null : { ring: ringIndex, idx };
        renderMap();
      });
      handle.addTo(leaf.areaEditLayer);
    });
  });
}

function renderAreaEditPickDetail() {
  elements.mapDetail.innerHTML = `
    <div class="map-guidance-card draw-active">
      <strong>Edit Area Mode</strong>
      <span>Click an area footprint on the map to edit its shape. Click "Edit Area" again to cancel.</span>
    </div>
  `;
}

function renderAreaEditDetail() {
  const vertexCount = state.areaEdit.rings.reduce((sum, ring) => sum + ring.length, 0);
  const partCount = state.areaEdit.rings.length;
  const hasSelection = Boolean(state.areaEdit.selected);
  elements.mapDetail.innerHTML = `
    <div class="map-guidance-card draw-active">
      <strong>Editing: ${escapeHtml(state.areaEdit.name)}</strong>
      <span>Drag the round handles to move vertices. Click a small + on an edge to add one. Select a handle, then Delete Vertex to remove it. Save syncs the new shape.</span>
    </div>
    <div class="detail-form">
      <div class="muted">${partCount} part${partCount === 1 ? "" : "s"}, ${vertexCount} vertices${hasSelection ? " · 1 selected" : ""}</div>
      <div class="detail-actions">
        <button id="area-edit-save" type="button">Save Geometry</button>
        <button id="area-edit-delete-vertex" class="secondary" type="button" ${hasSelection ? "" : "disabled"}>Delete Vertex</button>
        <button id="area-edit-cancel" class="secondary" type="button">Cancel</button>
      </div>
    </div>
  `;
}

async function saveAreaEdit() {
  if (!state.currentProjectId || !state.areaEdit.areaId) return;
  const parts = state.areaEdit.rings
    .filter((ring) => ring.length >= 3)
    .map((ring) => ring.map((point) => [point.x, point.y]));
  if (!parts.length) {
    setStatus("Each area part needs at least 3 points.", true);
    return;
  }
  const name = state.areaEdit.name;
  const areaId = state.areaEdit.areaId;
  await api(`/api/projects/${state.currentProjectId}/areas/${areaId}/geometry`, {
    method: "PUT",
    body: JSON.stringify({ parts }),
  });
  cancelAreaEdit();
  await refreshProjectData();
  setStatus(`Updated geometry for "${name}".`);
}

function refreshMarkerStyles(leaf) {
  for (const entry of Object.values(leaf.markers)) {
    applyMarkerStyle(entry);
  }
}

function fitMapToData(leaf) {
  const bounds = boundsFromMapData();
  if (!bounds) return false;
  if (!elements.leafletMap.clientWidth || !elements.leafletMap.clientHeight) {
    // Container not laid out yet (map mode may have just become visible);
    // do not lock in a fit computed against a zero-sized map.
    return false;
  }
  leaf.map.invalidateSize();
  leaf.map.fitBounds(leafletBoundsFrom(bounds), { padding: [30, 30] });
  leaf.fitZoom = leaf.map.getZoom();
  leaf.fitted = true;
  return true;
}

function resetMapView() {
  if (!state.leaflet) return;
  fitMapToData(state.leaflet);
}

function centerMapOnPhoto(photoId, zoomIn = false) {
  const leaf = state.leaflet;
  const photo = state.photos.find((item) => item.id === photoId);
  if (!leaf || !photo || photo.projected_x == null || photo.projected_y == null) return;
  const zoom = zoomIn
    ? Math.max(leaf.map.getZoom(), leaf.fitZoom + 1.25)
    : leaf.map.getZoom();
  leaf.map.setView([photo.projected_y, photo.projected_x], zoom);
}

function renderMap() {
  elements.mapCanvas.classList.toggle("is-draw-mode", state.drawArea.active);
  elements.drawAreaButton.classList.toggle("is-active", state.drawArea.active);
  const editing = state.areaEdit.active || state.areaEdit.picking;
  elements.mapCanvas.classList.toggle("is-area-edit-mode", editing);
  if (elements.editAreaButton) elements.editAreaButton.classList.toggle("is-active", editing);
  renderMapSummary();
  renderMapOverlayPicker();

  if (!state.currentProjectId) {
    setMapStateOverlay("No template selected", "Create or select a template before reviewing site map data.");
    renderMapEmptyDetail("Create or select a template to load areas, overlays, and pano points.");
    return;
  }
  if (state.mapDataLoading) {
    setMapStateOverlay("Loading map data", "Preparing area footprints, overlay context, and pano points.");
    renderMapEmptyDetail("Map data is loading. The selection panel will update after the workspace is ready.");
    return;
  }
  if (!state.mapData) {
    setMapStateOverlay("Map data failed to load", state.mapDataError || "Refresh the project and try again.", "error");
    renderMapEmptyDetail(state.mapDataError || "Map data is not available yet.");
    return;
  }

  const bounds = boundsFromMapData();
  if (!bounds) {
    const message = !state.areas.length
      ? "Add DXF/KML areas or import an overlay to establish site context."
      : "Import DJI pano photos to populate the map review workspace.";
    setMapStateOverlay("No map geometry yet", state.overlay?.error || message);
    renderMapEmptyDetail(message);
    return;
  }

  setMapStateOverlay("", "");
  const leaf = ensureLeafletMap();
  syncLeafletLayers(leaf);
  refreshMarkerStyles(leaf);
  syncDrawLayer(leaf);
  syncAreaEditLayer(leaf);
  if (!leaf.fitted && !fitMapToData(leaf)) {
    // Deferred fit: the container had no size yet (hidden section). The fit
    // completes from setReviewMode when the map mode becomes visible.
    window.setTimeout(() => {
      if (state.leaflet === leaf && !leaf.fitted) {
        fitMapToData(leaf);
      }
    }, 120);
  }

  if (state.drawArea.active) {
    renderMapDrawDetail();
    return;
  }

  if (state.areaEdit.active) {
    renderAreaEditDetail();
    return;
  }
  if (state.areaEdit.picking) {
    renderAreaEditPickDetail();
    return;
  }

  const selectedPhoto = selectedMapPhoto();
  if (selectedPhoto) {
    renderMapSelectedDetail(selectedPhoto);
    return;
  }

  renderMapEmptyDetail();
}

function focusPhotoOnMap(photoId) {
  const targetPhoto = state.photos.find((photo) => photo.id === photoId);
  if (!targetPhoto) return;
  state.selectedPhotoId = photoId;
  setTab("map");
  if (!state.mapData && !state.mapDataLoading) {
    refreshMapData().then(() => {
      focusPhotoOnMap(photoId);
    }).catch(() => {
      renderPhotos();
      renderProcessed();
      renderMap();
    });
    renderPhotos();
    renderProcessed();
    return;
  }
  renderPhotos();
  renderProcessed();
  renderMap();
  centerMapOnPhoto(photoId, true);
}

function handleArchiveClick(event) {
  const folderButton = event.target.closest("[data-archive-folder-id]");
  if (folderButton) {
    const raw = folderButton.dataset.archiveFolderId;
    state.currentArchiveFolderId = raw ? Number(raw) : null;
    renderArchive();
    return;
  }
  const viewButton = event.target.closest("[data-view-photo-id]");
  if (viewButton) {
    loadViewer(Number(viewButton.dataset.viewPhotoId), "viewer", state.currentCollectionId).catch((error) => setStatus(error.message, true));
    return;
  }
  const fileButton = event.target.closest("[data-open-file-photo-id]");
  if (fileButton) {
    const photo = state.archivePhotos.find((item) => item.id === Number(fileButton.dataset.openFilePhotoId));
    if (photo) {
      openDesktopPath(photo.original_path, "open").catch((error) => setStatus(error.message, true));
    }
    return;
  }
  const folderOpenButton = event.target.closest("[data-open-folder-photo-id]");
  if (folderOpenButton) {
    const photo = state.archivePhotos.find((item) => item.id === Number(folderOpenButton.dataset.openFolderPhotoId));
    if (photo) {
      openDesktopPath(photo.original_path, "folder").catch((error) => setStatus(error.message, true));
    }
  }
}

function handleCollectionsClick(event) {
  const collectionButton = event.target.closest("[data-collection-id]");
  if (collectionButton) {
    loadCollection(Number(collectionButton.dataset.collectionId)).catch((error) => setStatus(error.message, true));
    return;
  }
  const viewButton = event.target.closest("[data-view-photo-id]");
  if (viewButton && state.currentCollectionId) {
    loadViewer(Number(viewButton.dataset.viewPhotoId), "collection", state.currentCollectionId).catch((error) => setStatus(error.message, true));
    return;
  }
  const row = event.target.closest("#collection-photos-table tr[data-photo-id]");
  if (row && state.currentCollectionId) {
    loadViewer(Number(row.dataset.photoId), "collection", state.currentCollectionId).catch((error) => setStatus(error.message, true));
  }
}

async function createProject(event) {
  event.preventDefault();
  const name = elements.projectName.value.trim();
  if (!name) return;
  await api("/api/projects", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  elements.projectName.value = "";
  await loadProjects();
  setStatus(`Created template "${name}".`);
}

async function deleteCurrentProject() {
  if (!state.currentProjectId) return;
  const current = state.projects.find((project) => project.id === state.currentProjectId);
  if (!current) return;
  const accepted = await showDecisionModal({
    title: "Delete Template",
    description: `Delete template "${current.name}"? This removes it from the app.`,
    primaryLabel: "Delete Template",
    danger: true,
  });
  if (!accepted) return;
  await api(`/api/projects/${state.currentProjectId}`, {
    method: "DELETE",
  });
  state.currentProjectId = null;
  await loadProjects();
  setStatus(`Deleted template "${current.name}".`);
}

async function addArea() {
  if (!state.currentProjectId) return;
  let name = "";
  if (usingDesktopBridge()) {
    const [path] = await pickPaths("dxf");
    if (!path) return;
    name = stemName(path) || "Imported Area";
    await api(`/api/projects/${state.currentProjectId}/areas`, {
      method: "POST",
      body: JSON.stringify({ name, source_path: path }),
    });
  } else {
    const [file] = await chooseBrowserFiles(elements.areaFileInput);
    if (!file) return;
    name = stemName(file.name) || "Imported Area";
    const formData = new FormData();
    formData.append("name", name);
    formData.append("file", file, file.webkitRelativePath || file.name);
    await api(`/api/projects/${state.currentProjectId}/areas/upload`, {
      method: "POST",
      body: formData,
      timeoutMs: 0,
    });
  }
  await refreshProjectData();
  setStatus(`Imported area "${name}".`);
}

async function addBlankArea() {
  if (!requireCurrentProject("add a blank area")) return;
  const result = await showAreaModal({
    title: "Add Blank Area",
    description: "Create a manual area record without importing a DXF/KML file.",
    primaryLabel: "Create Area",
    textLabel: "Area name",
    textPlaceholder: "Area name",
    colorValue: "#175c4c",
  });
  const name = result?.text?.trim();
  if (!name) return;
  await api(`/api/projects/${state.currentProjectId}/areas`, {
    method: "POST",
    body: JSON.stringify({ name, display_color: result.color }),
  });
  await refreshProjectData();
  setStatus(`Created blank area "${name}".`);
}

function startDrawArea() {
  if (!state.currentProjectId) {
    setStatus("Create or select a template first.", true);
    return;
  }
  if (!boundsFromMapData()) {
    setStatus("Load an overlay, area file, or photos before drawing.", true);
    return;
  }
  resetDrawArea();
  state.selectedPhotoId = null;
  state.drawArea.active = true;
  renderPhotos();
  renderProcessed();
  renderMap();
}

async function saveDrawArea() {
  if (!state.currentProjectId) return;
  const name = state.drawArea.name.trim();
  if (!name) {
    setStatus("Drawn area needs a name before saving.", true);
    return;
  }
  if (state.drawArea.points.length < 3) {
    setStatus("Drawn area needs at least 3 points.", true);
    return;
  }
  await api(`/api/projects/${state.currentProjectId}/areas`, {
    method: "POST",
    body: JSON.stringify({
      name,
      display_color: state.drawArea.color,
      coordinates: state.drawArea.points.map((point) => [point.x, point.y]),
    }),
  });
  resetDrawArea();
  await refreshProjectData();
  setStatus(`Saved area "${name}".`);
}

async function importOverlay() {
  if (!state.currentProjectId) {
    setStatus("Create or select a template before importing an overlay.", true);
    return;
  }
  let sourceLabels = [];
  if (usingDesktopBridge()) {
    const paths = await pickPaths("overlay");
    if (!paths.length) return;
    sourceLabels = paths.map(shortPath);
    for (const path of paths) {
      await api(`/api/projects/${state.currentProjectId}/overlay`, {
        method: "POST",
        body: JSON.stringify({ source_path: path }),
      });
    }
  } else {
    const files = await chooseBrowserFiles(elements.overlayFileInput);
    if (!files.length) return;
    sourceLabels = files.map((file) => file.name);
    for (const file of files) {
      const formData = new FormData();
      formData.append("file", file, file.webkitRelativePath || file.name);
      await api(`/api/projects/${state.currentProjectId}/overlay/upload`, {
        method: "POST",
        body: formData,
        timeoutMs: 0,
      });
    }
  }
  await refreshProjectData();
  setStatus(sourceLabels.length === 1
    ? `Imported overlay from ${sourceLabels[0]}.`
    : `Imported ${sourceLabels.length} overlays.`);
  setTab("overlay");
}

async function renameOverlay(overlayId) {
  const overlay = (state.overlays || []).find((item) => item.id === overlayId);
  if (!state.currentProjectId || !overlay) return;
  const currentName = overlayDisplayName(overlay);
  const name = await showTextModal({
    title: "Rename Overlay",
    description: "Update the overlay name shown in the setup library.",
    primaryLabel: "Rename Overlay",
    textLabel: "Overlay name",
    textValue: currentName,
    textPlaceholder: "Overlay name",
  });
  if (!name.trim() || name.trim() === currentName) return;
  await api(`/api/projects/${state.currentProjectId}/overlays/${overlayId}`, {
    method: "PATCH",
    body: JSON.stringify({ display_name: name.trim() }),
  });
  await refreshProjectData();
  setStatus(`Renamed overlay to "${name.trim()}".`);
}

async function deleteOverlay(overlayId) {
  const overlay = (state.overlays || []).find((item) => item.id === overlayId);
  if (!state.currentProjectId || !overlay) return;
  const name = overlayDisplayName(overlay);
  const accepted = await showDecisionModal({
    title: "Delete Overlay",
    description: `Remove "${name}" from this template? The source file will stay on disk.`,
    primaryLabel: "Delete Overlay",
    danger: true,
  });
  if (!accepted) return;
  await api(`/api/projects/${state.currentProjectId}/overlays/${overlayId}`, {
    method: "DELETE",
  });
  await refreshProjectData();
  setStatus(`Deleted overlay "${name}".`);
}

async function importPhotos(paths) {
  if (!requireCurrentProject("import photos") || !paths.length) return;
  const payload = await withBusy(
    "Importing photos…",
    "Scanning the selected files and folders…",
    async () => {
      const response = await fetch(`/api/projects/${state.currentProjectId}/photos/import/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paths }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.detail || `Import failed (HTTP ${response.status}).`);
      }
      let summary = null;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const handleEvent = (event) => {
        if (event.stage === "scan") {
          elements.busyDetail.textContent = `Scanning folders: ${event.scanned} of ${event.total} files checked — ${event.accepted} pano${event.accepted === 1 ? "" : "s"} accepted`;
        } else if (event.stage === "import") {
          elements.busyDetail.textContent = `Importing: ${event.processed} of ${event.total} photos processed`;
        } else if (event.stage === "error") {
          throw new Error(event.detail || "Import failed.");
        } else if (event.stage === "done") {
          summary = event.summary;
        }
      };
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (line) handleEvent(JSON.parse(line));
        }
      }
      if (!summary) {
        throw new Error("Import ended without a result — check the server log.");
      }
      elements.busyDetail.textContent = "Matching areas and refreshing the workspace…";
      await refreshProjectData();
      return { summary };
    },
  );
  const summary = payload?.summary || {};
  const nonPano = summary.non_pano_skipped
    ? ` ${summary.non_pano_skipped} raw/non-pano file${summary.non_pano_skipped === 1 ? "" : "s"} ignored.`
    : "";
  setStatus(`Import complete. ${summary.imported || 0} imported, ${summary.duplicates || 0} duplicates skipped, ${summary.errors || 0} errors.${nonPano}`);
  setTab("photos");
}

async function importPhotoFiles(files) {
  const uploadableFiles = [...files].filter((file) => /\.(jpe?g|png)$/i.test(file.name));
  if (!state.currentProjectId || !uploadableFiles.length) return;
  const payload = await withBusy(
    "Uploading photos…",
    "Uploading the selected files to the server, reading metadata, and matching areas.",
    async () => {
      const response = await api(`/api/projects/${state.currentProjectId}/photos/upload`, {
        method: "POST",
        body: buildUploadFormData(uploadableFiles),
        timeoutMs: 0,
      });
      await refreshProjectData();
      return response;
    },
  );
  const summary = payload?.summary || {};
  setStatus(`Import complete. ${summary.imported || 0} imported, ${summary.duplicates || 0} duplicates skipped, ${summary.errors || 0} errors.`);
  setTab("photos");
}

function sharedNamingStatusText(settings) {
  if (!settings.enabled) return "Shared naming is off.";
  if (!settings.supabase_url || !settings.supabase_anon_key) {
    return "Shared naming is on, but the Supabase URL or anon key is missing.";
  }
  return "Shared naming is on.";
}

async function loadSharedNamingSettings() {
  const settings = await api("/api/settings/shared-naming");
  state.sharedNamingSettings = settings;
  elements.sharedNamingEnabled.checked = Boolean(settings.enabled);
  elements.sharedNamingUrl.value = settings.supabase_url || "";
  elements.sharedNamingKey.value = settings.supabase_anon_key || "";
  elements.sharedNamingComputer.value = settings.computer_name || "";
  elements.sharedNamingComputer.placeholder = settings.default_computer_name || "This computer";
  elements.sharedNamingSyncAreas.checked = Boolean(settings.sync_areas);
  elements.sharedNamingStatus.textContent = sharedNamingStatusText(settings);
}

async function saveSharedNamingSettings() {
  const settings = await api("/api/settings/shared-naming", {
    method: "PUT",
    body: JSON.stringify({
      enabled: elements.sharedNamingEnabled.checked,
      supabase_url: elements.sharedNamingUrl.value.trim(),
      supabase_anon_key: elements.sharedNamingKey.value.trim(),
      computer_name: elements.sharedNamingComputer.value.trim(),
      sync_areas: elements.sharedNamingSyncAreas.checked,
    }),
  });
  state.sharedNamingSettings = settings;
  elements.sharedNamingStatus.textContent = sharedNamingStatusText(settings);
  setStatus("Shared naming settings saved.");
}

async function runAreaSyncNow() {
  await saveSharedNamingSettings();
  elements.areaSyncResult.textContent = "Syncing areas...";
  const summary = await api("/api/area-sync/run", {
    method: "POST",
    body: JSON.stringify({ project_id: state.currentProjectId }),
    timeoutMs: 120000,
  });
  reportAreaSync(summary);
  const pulledChanges = summary.pulled_new + summary.pulled_updated + summary.deactivated > 0;
  if (summary.ok && (summary.templates_created > 0 || pulledChanges)) {
    await loadProjects();
    await refreshProjectData();
  }
}

async function testSharedNamingConnection() {
  await saveSharedNamingSettings();
  elements.sharedNamingStatus.textContent = "Testing Supabase connection...";
  const result = await api("/api/settings/shared-naming/test", {
    method: "POST",
    body: JSON.stringify({}),
  });
  if (result.ok) {
    elements.sharedNamingStatus.textContent = "Connected. Shared naming is ready.";
    setStatus("Supabase connection succeeded.");
  } else {
    elements.sharedNamingStatus.textContent = result.error || "Connection failed.";
    setStatus(result.error || "Supabase connection failed.", true);
  }
}

async function runSharedNamingBackfill() {
  if (!state.currentProjectId) {
    setStatus("Select a template before scanning for existing names.", true);
    return;
  }
  elements.sharedNamingBackfillResult.textContent = "Scanning photos...";
  try {
    const result = await api(`/api/projects/${state.currentProjectId}/shared-naming/backfill`, {
      method: "POST",
      body: JSON.stringify({}),
      timeoutMs: 60000,
    });
    elements.sharedNamingBackfillResult.textContent =
      `Scanned ${result.scanned} photo${result.scanned === 1 ? "" : "s"}, recognized ${result.matched} name${result.matched === 1 ? "" : "s"}, added ${result.added} to the shared registry.`;
    setStatus(`Shared registry scan complete. ${result.added} name${result.added === 1 ? "" : "s"} added.`);
  } catch (error) {
    elements.sharedNamingBackfillResult.textContent = error.message;
    setStatus(error.message, true);
    return;
  }
}

function maybeLoadSettingsForTab(tabName) {
  if (tabName !== "settings") return;
  loadSharedNamingSettings().catch((error) => {
    elements.sharedNamingStatus.textContent = error.message;
  });
  loadSmartSettings().catch((error) => {
    elements.smartSettingsStatus.textContent = error.message;
  });
}

function smartSettingsStatusText(settings) {
  const missing = [];
  if (!settings.import_base_path) missing.push("import folder");
  if (!settings.archive_base_path) missing.push("archive folder");
  if (settings.ftp_enabled && (!settings.ftp_host || !settings.ftp_username)) {
    missing.push("FTP server (or turn upload off)");
  }
  if (missing.length) return `Smart Mode needs: ${missing.join(", ")}.`;
  return settings.ftp_enabled
    ? "Smart Mode is fully configured."
    : "Smart Mode is configured. Server upload is off — exports stay local.";
}

// Smart Mode presents a stripped-down map: current (pending) panos only, with
// their proposed-name labels always on, and no advanced command-bar controls.
function applySmartMapDefaults() {
  if (state.areaEdit.active || state.areaEdit.picking) cancelAreaEdit();
  if (state.drawArea.active) resetDrawArea();

  state.mapVisibility.showProcessed = false;
  elements.mapShowProcessedToggle.checked = false;

  state.mapLabels.enabled = true;
  state.mapLabels.showOriginal = false;
  state.mapLabels.showProposed = true;
  elements.mapLabelsToggle.checked = true;
  elements.mapOriginalLabelToggle.checked = false;
  elements.mapProposedLabelToggle.checked = true;
  elements.mapOriginalLabelToggle.disabled = false;
  elements.mapProposedLabelToggle.disabled = false;

  state.mapDateFilter.enabled = false;
  state.mapDateFilter.from = "";
  state.mapDateFilter.to = "";
  if (elements.mapRecentToggle) elements.mapRecentToggle.checked = false;
  if (elements.mapDateFrom) elements.mapDateFrom.value = "";
  if (elements.mapDateTo) elements.mapDateTo.value = "";
}

function applyUiMode(mode) {
  const smart = mode === "smart";
  document.body.classList.toggle("smart-mode", smart);
  const reviewTab = elements.tabs.find((tab) => tab.dataset.tab === "review");
  if (reviewTab) reviewTab.textContent = smart ? "Smart View" : "Review";
  elements.reviewEyebrow.textContent = smart ? "Smart Mode" : "Review Workspace";
  elements.reviewTitle.textContent = smart ? "Smart View" : "Review";
  elements.reviewDescription.textContent = smart
    ? "Insert the SD card and press Smart Import. Smart Export renames, uploads, and archives."
    : "One workspace for spatial review and 360 inspection.";
  elements.modeToggleButton.textContent = smart ? "Switch to Advanced" : "Switch to Smart Mode";
  if (smart) {
    applySmartMapDefaults();
    setTab("map");
    maybeRefreshMapForTab("map");
  }
}

async function loadSmartSettings() {
  const settings = await api("/api/smart/settings");
  state.smartSettings = settings;
  elements.smartImportBase.value = settings.import_base_path || "";
  elements.smartArchiveBase.value = settings.archive_base_path || "";
  elements.smartIgnoreFolders.value = (settings.ignore_folders || []).join("\n");
  elements.smartFtpHost.value = settings.ftp_host || "";
  elements.smartFtpPort.value = settings.ftp_port > 0 ? settings.ftp_port : "";
  elements.smartFtpUsername.value = settings.ftp_username || "";
  elements.smartFtpPassword.value = settings.ftp_password || "";
  elements.smartFtpRemotePath.value = settings.ftp_remote_path || "";
  elements.smartFtpProtocol.value = settings.ftp_protocol || "ftp";
  elements.smartFtpEnabled.checked = Boolean(settings.ftp_enabled);
  elements.smartSettingsStatus.textContent = smartSettingsStatusText(settings);
  applyUiMode(settings.ui_mode);
  // Best-effort pull of the shared ignore list; only reflects if it changed.
  syncIgnoreFolders();
}

// Two-way sync of the shared ignore-folders list. Silent if Supabase is not
// configured; updates the textarea when the network copy wins.
async function syncIgnoreFolders() {
  try {
    const result = await api("/api/smart/ignore-folders/sync", { method: "POST" });
    if (result && result.ok && Array.isArray(result.ignore_folders)) {
      const joined = result.ignore_folders.join("\n");
      if (elements.smartIgnoreFolders.value.trim() !== joined.trim()) {
        elements.smartIgnoreFolders.value = joined;
      }
      if (state.smartSettings) state.smartSettings.ignore_folders = result.ignore_folders;
    }
  } catch (error) {
    // Sync is best-effort; ignore offline/unconfigured errors.
  }
}

async function saveSmartSettings() {
  const settings = await api("/api/smart/settings", {
    method: "PUT",
    body: JSON.stringify({
      import_base_path: elements.smartImportBase.value.trim(),
      archive_base_path: elements.smartArchiveBase.value.trim(),
      ignore_folders: elements.smartIgnoreFolders.value
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
      ftp_host: elements.smartFtpHost.value.trim(),
      ftp_port: Number(elements.smartFtpPort.value) || 0,
      ftp_username: elements.smartFtpUsername.value.trim(),
      ftp_password: elements.smartFtpPassword.value,
      ftp_remote_path: elements.smartFtpRemotePath.value.trim(),
      ftp_protocol: elements.smartFtpProtocol.value,
      ftp_enabled: elements.smartFtpEnabled.checked,
    }),
  });
  state.smartSettings = settings;
  elements.smartSettingsStatus.textContent = smartSettingsStatusText(settings);
  setStatus("Smart Mode settings saved.");
  // Push the (possibly updated) ignore list to the shared registry.
  syncIgnoreFolders();
}

async function toggleUiMode() {
  const current = state.smartSettings?.ui_mode || "advanced";
  const next = current === "smart" ? "advanced" : "smart";
  const settings = await api("/api/smart/settings", {
    method: "PUT",
    body: JSON.stringify({ ui_mode: next }),
  });
  state.smartSettings = settings;
  applyUiMode(settings.ui_mode);
}

async function testSmartFtp() {
  await saveSmartSettings();
  elements.smartSettingsStatus.textContent = "Testing FTP connection...";
  const result = await api("/api/smart/ftp-test", {
    method: "POST",
    body: JSON.stringify({}),
    timeoutMs: 60000,
  });
  if (result.ok) {
    elements.smartSettingsStatus.textContent = "FTP connection succeeded.";
    setStatus("FTP connection succeeded.");
  } else {
    elements.smartSettingsStatus.textContent = result.error || "FTP connection failed.";
    setStatus(result.error || "FTP connection failed.", true);
  }
}

function openSmartProgress(title, steps) {
  elements.smartProgressTitle.textContent = title;
  elements.smartProgressSummary.textContent = "Working…";
  elements.smartProgressSteps.innerHTML = "";
  steps.forEach((label, index) => {
    const item = document.createElement("li");
    item.textContent = label;
    if (index === 0) item.classList.add("active");
    elements.smartProgressSteps.appendChild(item);
  });
  elements.smartProgressLive.hidden = false;
  elements.smartProgressLiveText.textContent = "Starting…";
  elements.smartProgressCloseButton.disabled = true;
  elements.smartProgressModal.hidden = false;
}

function setSmartProgressStep(activeIndex, liveText) {
  [...elements.smartProgressSteps.children].forEach((item, index) => {
    item.classList.toggle("done", index < activeIndex);
    item.classList.toggle("active", index === activeIndex);
    item.classList.remove("error");
  });
  if (liveText) {
    elements.smartProgressLiveText.textContent = liveText;
  }
}

function finishSmartProgress(summaryText, failed) {
  [...elements.smartProgressSteps.children].forEach((item) => {
    item.classList.remove("active");
    item.classList.add(failed ? "error" : "done");
  });
  elements.smartProgressLive.hidden = true;
  elements.smartProgressSummary.textContent = summaryText;
  elements.smartProgressCloseButton.disabled = false;
}

function smartGuardFail(title, message) {
  openSmartProgress(title, []);
  finishSmartProgress(message, true);
  setStatus(message, true);
}

async function runSmartImport() {
  if (!state.currentProjectId) {
    smartGuardFail("Smart Import", "No template selected. Switch to Advanced mode and pick one under System → Settings.");
    return;
  }
  if (state.smartBusy) return;
  state.smartBusy = true;
  openSmartProgress("Smart Import", [
    "Find SD card",
    "Scan for 360 panos",
    "Check shared registry for duplicates",
    "Copy new panos to dated folder",
    "Stage panos on the map",
  ]);
  try {
    const response = await fetch("/api/smart/import/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project_id: state.currentProjectId }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(body?.detail || `Smart Import failed (HTTP ${response.status}).`);
    }
    let result = null;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const handleEvent = (event) => {
      if (event.stage === "detect") {
        setSmartProgressStep(1, `Card found: ${event.source_path}`);
      } else if (event.stage === "scan") {
        setSmartProgressStep(1, `Scanned ${event.scanned} of ${event.total} files — ${event.panos} pano${event.panos === 1 ? "" : "s"} found`);
      } else if (event.stage === "dedupe") {
        setSmartProgressStep(2, `Checking ${event.checking} pano${event.checking === 1 ? "" : "s"} against the shared registry…`);
      } else if (event.stage === "copy") {
        setSmartProgressStep(3, `Accepted ${event.copied} of ${event.processed} checked (${event.duplicates} duplicate${event.duplicates === 1 ? "" : "s"} skipped)`);
      } else if (event.stage === "stage") {
        setSmartProgressStep(4, `Staging ${event.total} pano${event.total === 1 ? "" : "s"} on the map…`);
      } else if (event.stage === "error") {
        throw new Error(event.detail || "Smart Import failed.");
      } else if (event.stage === "done") {
        result = event.result;
      }
    };
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) handleEvent(JSON.parse(line));
      }
    }
    if (!result) {
      throw new Error("Smart Import ended without a result — check the server log.");
    }
    const parts = [
      `Found ${result.panos_found} pano${result.panos_found === 1 ? "" : "s"} (${result.normal_skipped} other photos ignored).`,
      `${result.duplicates_skipped} duplicate${result.duplicates_skipped === 1 ? "" : "s"} skipped.`,
      `${result.copied} copied, ${result.staged} staged on the map.`,
    ];
    if (!result.registry_checked) {
      parts.push("Shared registry was not checked (Supabase not configured).");
    }
    finishSmartProgress(parts.join(" "), false);
    setStatus(`Smart Import complete. ${result.staged} pano${result.staged === 1 ? "" : "s"} staged.`);
    await refreshProjectData();
    setTab("map");
  } catch (error) {
    finishSmartProgress(error.message, true);
    setStatus(error.message, true);
  } finally {
    state.smartBusy = false;
  }
}

async function runSmartExport() {
  if (!state.currentProjectId) {
    smartGuardFail("Smart Export", "No template selected. Switch to Advanced mode and pick one under System → Settings.");
    return;
  }
  if (state.smartBusy) return;
  state.smartBusy = true;
  openSmartProgress("Smart Export", [
    "Rename staged panos",
    "Register in shared registry",
    "Upload to FTP",
    "Archive locally",
  ]);
  elements.smartProgressLiveText.textContent = "Renaming, registering, uploading…";
  try {
    const result = await api("/api/smart/export", {
      method: "POST",
      body: JSON.stringify({ project_id: state.currentProjectId }),
      timeoutMs: 600000,
    });
    const parts = [
      `${result.renamed} renamed, ${result.registered} registered, ${result.uploaded} uploaded, ${result.archived} archived.`,
    ];
    if (result.failed) {
      parts.push(`${result.failed} failed.`);
    }
    if (result.errors.length) {
      parts.push(result.errors.slice(0, 5).join(" "));
    }
    finishSmartProgress(parts.join(" "), Boolean(result.failed || result.errors.length));
    setStatus(
      `Smart Export complete. ${result.uploaded} uploaded, ${result.archived} archived${result.failed ? `, ${result.failed} failed` : ""}.`,
      Boolean(result.failed),
    );
    await refreshProjectData();
  } catch (error) {
    finishSmartProgress(error.message, true);
    setStatus(error.message, true);
  } finally {
    state.smartBusy = false;
  }
}

async function runRename() {
  if (!state.currentProjectId) return;
  const readyCount = pendingPhotos().filter(photoReadyToRename).length;
  const attentionCount = pendingPhotos().filter(photoNeedsAttention).length;
  if (!readyCount) {
    setStatus("No eligible pending photos are ready to rename.", true);
    setTab("photos");
    return;
  }
  let description = `Rename ${readyCount} eligible photo${readyCount === 1 ? "" : "s"}${attentionCount ? ` and leave ${attentionCount} needing attention in Pending` : ""}?`;
  let primaryLabel = "Rename Eligible Photos";
  const preview = await api(`/api/projects/${state.currentProjectId}/shared-naming/preview`, { timeoutMs: 30000 });
  if (preview.enabled) {
    if (!preview.connected) {
      setStatus(preview.error || "Cannot create shared pano names while offline. Reconnect to Supabase or disable Shared Pano Naming for this export.", true);
      return;
    }
    const groupLines = (preview.groups || []).map(
      (group) => `${group.prefix}: ${group.photos} photo${group.photos === 1 ? "" : "s"}, names begin at ${String(group.starts_at).padStart(3, "0")}.`,
    );
    description = `Shared naming: Connected. ${groupLines.join(" ")} ${description}`;
    primaryLabel = "Reserve Names and Export";
  }
  const accepted = await showDecisionModal({
    title: "Rename Eligible Photos",
    description,
    primaryLabel,
  });
  if (!accepted) return;
  const run = await api(`/api/projects/${state.currentProjectId}/rename-runs`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  await refreshProjectData();
  const summary = run?.summary || {};
  setStatus(
    `Rename complete. ${summary.renamed || 0} renamed, ${summary.unchanged || 0} unchanged, ${summary.errors || 0} errors.`,
    false,
  );
  setTab("processed");
}

async function rollbackLastRun() {
  if (!state.currentProjectId || !state.runs.length) return;
  const latestRun = state.runs[0];
  if (!latestRun || latestRun.rollback_completed_at) return;
  const accepted = await showDecisionModal({
    title: "Rollback Last Run",
    description: "Rollback the most recent rename run for this template?",
    primaryLabel: "Rollback Run",
    danger: true,
  });
  if (!accepted) return;
  const run = await api(`/api/projects/${state.currentProjectId}/rename-runs/${latestRun.id}/rollback`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  await refreshProjectData();
  const rollbackResults = run?.rollback_results || [];
  const restored = rollbackResults.filter((result) => ["rolled_back", "restored_pending"].includes(result.status)).length;
  const errors = rollbackResults.length - restored;
  setStatus(`Rollback complete. ${restored} restored, ${errors} errors.`);
  setTab("photos");
}

async function createArchiveFolder() {
  const name = elements.archiveFolderName.value.trim();
  if (!name) return;
  const folder = await api("/api/archive-folders", {
    method: "POST",
    body: JSON.stringify({ name, parent_id: null }),
  });
  elements.archiveFolderName.value = "";
  state.currentArchiveFolderId = folder.id;
  await refreshProjectData();
  setStatus(`Created archive folder "${name}".`);
}

async function archiveSelected() {
  await archiveSelectedPhotos();
  await refreshProjectData();
  setStatus("Archived selected panos.");
}

async function createCollection() {
  const name = elements.collectionName.value.trim();
  if (!name) return;
  const collection = await api("/api/collections", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  elements.collectionName.value = "";
  state.currentCollectionId = collection.id;
  await refreshProjectData();
  setStatus(`Created collection "${name}".`);
}

async function addSelectedToCollection() {
  if (!state.currentCollectionId) {
    throw new Error("Create or select a collection first.");
  }
  const photoIds = [...state.selectedPhotoIds];
  if (!photoIds.length) {
    throw new Error("Select one or more photos first.");
  }
  await api(`/api/collections/${state.currentCollectionId}/items`, {
    method: "POST",
    body: JSON.stringify({ photo_ids: photoIds }),
  });
  await refreshProjectData();
  setStatus("Added selected panos to the collection.");
}

async function loadCollection(collectionId) {
  state.currentCollectionId = Number(collectionId) || null;
  state.collectionDetail = state.currentCollectionId ? await api(`/api/collections/${state.currentCollectionId}/detail`) : null;
  if (state.viewerContext.source === "collection" && state.viewerPayload) {
    const suffix = state.currentCollectionId ? `?collection_id=${state.currentCollectionId}` : "";
    state.viewerPayload = state.currentCollectionId
      ? await api(`/api/photos/${state.viewerPayload.photo.id}/viewer${suffix}`, { timeoutMs: 30000 })
      : null;
  }
  renderCollections();
}

async function loadViewer(photoId, source = "viewer", collectionId = null) {
  state.selectedPhotoId = Number(photoId);
  state.viewerContext = { source, collectionId };
  const suffix = collectionId ? `?collection_id=${collectionId}` : "";
  state.viewerPayload = await api(`/api/photos/${photoId}/viewer${suffix}`, { timeoutMs: 30000 });
  // Classify pano vs raw frame before rendering so the viewer picks 360 or
  // flat display. The probe uses the same image the viewer loads (cached).
  state.viewerPayload.photo.isPanorama = await probeIsPanorama(
    state.viewerPayload.photo.viewer_image_url,
  );
  renderViewer();
  renderCollections();
  if (source === "viewer" || source === "archive") {
    setTab("viewer");
  }
}

async function stepViewer(delta, source = state.viewerContext.source) {
  const sequence = viewerSequence();
  const index = currentViewerIndex();
  if (index < 0) return;
  const next = sequence[index + delta];
  if (!next) return;
  await loadViewer(next.id, source, state.viewerContext.collectionId);
}

// Arm a placement: the next click on the pano supplies the exact yaw/pitch
// for the new hotspot (handleViewerClick below).
function armPlacement(kind, payload) {
  state.placementMode = { kind, payload };
  setStatus("Click the spot on the pano to place it. Press Esc to cancel.");
}

function cancelPlacement() {
  if (!state.placementMode) return;
  state.placementMode = null;
  setStatus("Placement cancelled.");
}

async function handleViewerClick(slot, yaw, pitch) {
  const placement = state.placementMode;
  const photo = viewerPhoto();
  if (!placement || !photo || placement.kind !== "hotspot") return;
  state.placementMode = null;
  try {
    await api(`/api/photos/${photo.id}/hotspots`, {
      method: "POST",
      body: JSON.stringify({
        target_photo_id: placement.payload.targetPhotoId,
        yaw,
        pitch,
        label: placement.payload.label,
      }),
    });
    setStatus("Added hotspot.");
    await loadViewer(photo.id, state.viewerContext.source, state.viewerContext.collectionId);
    await refreshProjectData();
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function addHotspot() {
  const photo = viewerPhoto();
  if (!photo) return;
  const targetRaw = await showTextModal({
    title: "Add Hotspot",
    description: "Enter the target pano/photo ID for this navigation hotspot.",
    primaryLabel: "Add Hotspot",
    textLabel: "Target photo ID",
    textPlaceholder: "Photo ID",
  });
  if (!targetRaw) return;
  const targetPhotoId = Number(targetRaw);
  if (!Number.isFinite(targetPhotoId)) return;
  armPlacement("hotspot", { targetPhotoId, label: `Pano ${targetPhotoId}` });
}

async function openDesktopPath(pathValue, mode = "open") {
  ensureBridge();
  if (state.bridge?.openPath) {
    state.bridge.openPath(pathValue, mode);
    return;
  }
  if (mode === "folder") {
    window.open(`file:///${pathValue.replace(/\\/g, "/")}`);
    return;
  }
  window.open(`file:///${pathValue.replace(/\\/g, "/")}`);
}

function openViewerPhotoOnMap() {
  const photo = viewerPhoto();
  if (!photo) return;
  focusPhotoOnMap(photo.id);
}


async function exportCollection(kind) {
  if (!state.currentCollectionId) return;
  window.open(`/api/collections/${state.currentCollectionId}/report.${kind}`, "_blank");
}

async function updatePhotoArea(photoId, areaId) {
  if (!state.currentProjectId || !photoId) return;
  await api(`/api/projects/${state.currentProjectId}/photos/${photoId}`, {
    method: "PUT",
    body: JSON.stringify({ matched_area_id: areaId ? Number(areaId) : null }),
  });
  await refreshProjectData();
  setStatus("Updated manual area assignment.");
}

async function updateSelectedPhotoArea(areaId) {
  await updatePhotoArea(state.selectedPhotoId, areaId);
}

function selectedIdsFor(rows) {
  const ids = new Set(rows.map((photo) => photo.id));
  return [...state.selectedPhotoIds].filter((photoId) => ids.has(photoId));
}

function togglePhotoSelection(photoId, checked) {
  if (checked) {
    state.selectedPhotoIds.add(photoId);
  } else {
    state.selectedPhotoIds.delete(photoId);
  }
}

function selectAllRows(rows) {
  for (const photo of rows) {
    state.selectedPhotoIds.add(photo.id);
  }
  renderPhotos();
  renderProcessed();
}

async function removeSelected(rows) {
  const photoIds = selectedIdsFor(rows);
  if (!state.currentProjectId || !photoIds.length) {
    return;
  }
  const removed = await api(`/api/projects/${state.currentProjectId}/photos/remove`, {
    method: "POST",
    body: JSON.stringify({ photo_ids: photoIds }),
  });
  for (const photoId of photoIds) {
    state.selectedPhotoIds.delete(photoId);
  }
  if (state.selectedPhotoId && photoIds.includes(state.selectedPhotoId)) {
    state.selectedPhotoId = null;
  }
  await refreshProjectData();
  setStatus(`Removed ${removed.removed || 0} photo record${removed.removed === 1 ? "" : "s"} from the app.`);
}

async function removePhoto(photoId) {
  if (!state.currentProjectId || !photoId) return;
  const removed = await api(`/api/projects/${state.currentProjectId}/photos/remove`, {
    method: "POST",
    body: JSON.stringify({ photo_ids: [photoId] }),
  });
  state.selectedPhotoIds.delete(photoId);
  if (state.selectedPhotoId === photoId) {
    state.selectedPhotoId = null;
  }
  await refreshProjectData();
  setStatus(`Removed ${removed.removed || 0} photo record${removed.removed === 1 ? "" : "s"} from the app.`);
}

async function rollbackPhoto(photoId) {
  if (!state.currentProjectId || !photoId) return;
  const confirmed = window.confirm(
    "Roll back this pano's rename? The file will be renamed back to its original filename and the pano returned to pending.",
  );
  if (!confirmed) return;
  const photo = await api(
    `/api/projects/${state.currentProjectId}/photos/${photoId}/rollback`,
    { method: "POST" },
  );
  await refreshProjectData();
  setStatus(`Rolled back rename for ${baseName(photo.original_path)}.`);
}

function extractDroppedPaths(event) {
  const files = [...event.dataTransfer.files];
  const paths = files.map((file) => file.path || "").filter(Boolean);
  if (paths.length) return paths;
  const uriList = event.dataTransfer.getData("text/uri-list");
  if (!uriList) return [];
  return uriList
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("file:///"))
    .map((line) => decodeURIComponent(line.replace("file:///", "").replaceAll("/", "\\")));
}

async function uploadAreaReplacement(areaId, file) {
  const formData = new FormData();
  formData.append("file", file, file.webkitRelativePath || file.name);
  await api(`/api/projects/${state.currentProjectId}/areas/${areaId}/upload`, {
    method: "PUT",
    body: formData,
    timeoutMs: 0,
  });
}

async function handleAreaAction(event) {
  const actionTarget = event.target.closest("[data-action]");
  if (!actionTarget) return;
  const areaId = actionTarget.dataset.id;
  const action = actionTarget.dataset.action;
  if (action === "color-area" && event.type !== "change") return;
  if (action === "delete-area") {
    await api(`/api/projects/${state.currentProjectId}/areas/${areaId}`, { method: "DELETE" });
    await refreshProjectData();
  } else if (action === "rename-area") {
    const current = state.areas.find((area) => String(area.id) === areaId);
    const name = await showTextModal({
      title: "Rename Area",
      description: "Update the display name for this area.",
      primaryLabel: "Rename Area",
      textLabel: "Area name",
      textValue: current?.name || "",
    });
    if (!name) return;
    await api(`/api/projects/${state.currentProjectId}/areas/${areaId}`, {
      method: "PUT",
      body: JSON.stringify({ name }),
    });
    await refreshProjectData();
  } else if (action === "replace-area") {
    if (usingDesktopBridge()) {
      const [path] = await pickPaths("dxf");
      if (!path) return;
      await api(`/api/projects/${state.currentProjectId}/areas/${areaId}`, {
        method: "PUT",
        body: JSON.stringify({ source_path: path }),
      });
    } else {
      const [file] = await chooseBrowserFiles(elements.areaFileInput);
      if (!file) return;
      await uploadAreaReplacement(areaId, file);
    }
    await refreshProjectData();
    setStatus("Replaced area file.");
  } else if (action === "color-area") {
    await api(`/api/projects/${state.currentProjectId}/areas/${areaId}`, {
      method: "PUT",
      body: JSON.stringify({ display_color: actionTarget.value }),
    });
    await refreshProjectData();
  }
}

function handlePhotoSelection(event) {
  const areaTrigger = event.target.closest("[data-area-menu-photo-id]");
  if (areaTrigger) {
    const photoId = Number(areaTrigger.dataset.areaMenuPhotoId);
    const scope = areaTrigger.dataset.areaMenuScope;
    const alreadyOpen =
      state.pendingAreaMenuPhotoId === photoId && state.pendingAreaMenuScope === scope;
    closePendingAreaMenu();
    if (!alreadyOpen) {
      state.pendingAreaMenuPhotoId = photoId;
      state.pendingAreaMenuScope = scope;
    }
    renderPhotos();
    return;
  }
  const areaOption = event.target.closest("[data-assign-area-photo-id]");
  if (areaOption) {
    closePendingAreaMenu();
    updatePhotoArea(
      Number(areaOption.dataset.assignAreaPhotoId),
      areaOption.dataset.assignAreaId || null,
    ).catch((error) => setStatus(error.message, true));
    return;
  }
  if (closePendingAreaMenu()) {
    renderPhotos();
  }
  const actionButton = event.target.closest("[data-action]");
  if (actionButton?.dataset.action === "view-360") {
    loadViewer(Number(actionButton.dataset.photoId), "viewer", null).catch((error) => setStatus(error.message, true));
    return;
  }
  if (actionButton?.dataset.action === "view-map") {
    focusPhotoOnMap(Number(actionButton.dataset.photoId));
    return;
  }
  if (actionButton?.dataset.action === "remove-photo") {
    removePhoto(Number(actionButton.dataset.photoId)).catch((error) => setStatus(error.message, true));
    return;
  }
  const groupToggle = event.target.closest("[data-group-key]");
  if (groupToggle) {
    const key = groupToggle.dataset.groupKey;
    if (state.collapsedProcessedGroups.has(key)) {
      state.collapsedProcessedGroups.delete(key);
    } else {
      state.collapsedProcessedGroups.add(key);
    }
    renderProcessed();
    return;
  }
  const checkbox = event.target.closest("input[data-select-photo-id]");
  if (checkbox) {
    togglePhotoSelection(Number(checkbox.dataset.selectPhotoId), checkbox.checked);
    return;
  }
  const row = event.target.closest("[data-photo-id]");
  if (!row) return;
  state.selectedPhotoId = Number(row.dataset.photoId);
  renderPhotos();
  renderProcessed();
  renderMap();
  centerMapOnPhoto(state.selectedPhotoId);
}

function setHoverSuppressed(active) {
  state.suppressHover = active;
  document.body.classList.toggle("is-suspending-hover", active);
  if (active) {
    setMapHover(null);
  }
}

function handleMapLabelToggleChange() {
  state.mapLabels.enabled = elements.mapLabelsToggle.checked;
  state.mapLabels.showOriginal = elements.mapOriginalLabelToggle.checked;
  state.mapLabels.showProposed = elements.mapProposedLabelToggle.checked;
  elements.mapOriginalLabelToggle.disabled = !state.mapLabels.enabled;
  elements.mapProposedLabelToggle.disabled = !state.mapLabels.enabled;
  renderMap();
}

function handleMapDetailFocusIn(event) {
  if (event.target.closest(".area-picker")) {
    setHoverSuppressed(true);
  }
}

function handleMapDetailFocusOut(event) {
  if (!event.target.closest(".area-picker")) return;
  window.setTimeout(() => {
    if (!state.mapAreaMenuOpen && !document.activeElement?.closest?.(".area-picker")) {
      setHoverSuppressed(false);
    }
  }, 0);
}


function handleMapVisibilityChange() {
  state.mapVisibility.showProcessed = elements.mapShowProcessedToggle.checked;
  renderMap();
}

function handleCloudVisibilityChange() {
  state.showCloudPanos = elements.mapShowCloudToggle.checked;
  // Update the cloud layer directly so toggling off clears it even when there
  // is no local geometry (renderMap early-returns on "no bounds" in that case).
  if (state.leaflet) syncCloudLayer(state.leaflet);
  renderMap();
}

function handleMapDateFilterChange() {
  state.mapDateFilter.enabled = elements.mapRecentToggle.checked;
  state.mapDateFilter.from = elements.mapDateFrom.value || "";
  state.mapDateFilter.to = elements.mapDateTo.value || "";
  // Picking an explicit range implies filtering is on.
  if (state.mapDateFilter.from || state.mapDateFilter.to) {
    state.mapDateFilter.enabled = true;
    elements.mapRecentToggle.checked = true;
  }
  syncMapDateControls();
  renderMap();
}

function clearMapDateRange() {
  state.mapDateFilter.from = "";
  state.mapDateFilter.to = "";
  elements.mapDateFrom.value = "";
  elements.mapDateTo.value = "";
  syncMapDateControls();
  renderMap();
}

// Reflect state in the date inputs and show whether the rolling default or an
// explicit range is active.
function syncMapDateControls() {
  const filter = state.mapDateFilter;
  const usingRange = Boolean(filter.from || filter.to);
  elements.mapRecentToggle.parentElement.querySelector("span:last-child").textContent =
    usingRange ? "Custom range" : `Last ${filter.days} days only`;
  elements.mapDateFrom.disabled = !filter.enabled;
  elements.mapDateTo.disabled = !filter.enabled;
}

function handleMapDetailClick(event) {
  const mapAction = event.target.closest("[data-map-action]");
  if (mapAction) {
    const selectedPhoto = selectedMapPhoto();
    if (!selectedPhoto) return;
    const action = mapAction.dataset.mapAction;
    if (action === "open-viewer") {
      loadViewer(selectedPhoto.id, "viewer", null).catch((error) => setStatus(error.message, true));
      return;
    }
    if (action === "open-source") {
      setTab(selectedPhoto.applied ? "processed" : "photos");
      renderPhotos();
      renderProcessed();
      return;
    }
    if (action === "remove-photo" && !selectedPhoto.applied) {
      removePhoto(selectedPhoto.id).catch((error) => setStatus(error.message, true));
      return;
    }
    if (action === "rollback-photo" && selectedPhoto.applied) {
      rollbackPhoto(selectedPhoto.id).catch((error) => setStatus(error.message, true));
      return;
    }
    if (action === "toggle-info") {
      state.mapDetailInfoOpen = !state.mapDetailInfoOpen;
      renderMap();
      return;
    }
  }

  const drawSave = event.target.closest("#draw-area-save-button");
  if (drawSave) {
    saveDrawArea().catch((error) => setStatus(error.message, true));
    return;
  }
  const drawUndo = event.target.closest("#draw-area-undo-button");
  if (drawUndo) {
    state.drawArea.points.pop();
    renderMap();
    return;
  }
  const drawCancel = event.target.closest("#draw-area-cancel-button");
  if (drawCancel) {
    resetDrawArea();
    renderMap();
    return;
  }
  if (event.target.closest("#area-edit-save")) {
    saveAreaEdit().catch((error) => setStatus(error.message, true));
    return;
  }
  if (event.target.closest("#area-edit-delete-vertex")) {
    deleteSelectedAreaVertex();
    return;
  }
  if (event.target.closest("#area-edit-cancel")) {
    cancelAreaEdit();
    return;
  }
  const areaTrigger = event.target.closest("#map-area-trigger");
  if (areaTrigger) {
    state.mapAreaMenuOpen = !state.mapAreaMenuOpen;
    setHoverSuppressed(state.mapAreaMenuOpen);
    renderMap();
    return;
  }
  const areaOption = event.target.closest("[data-area-option-id]");
  if (areaOption) {
    const raw = areaOption.dataset.areaOptionId;
    state.mapAreaDraftId = raw ? Number(raw) : null;
    state.mapAreaMenuOpen = false;
    setHoverSuppressed(false);
    // Picking an area applies immediately and closes the list (no Save button).
    updateSelectedPhotoArea(state.mapAreaDraftId).catch((error) => setStatus(error.message, true));
    return;
  }
}

function handleMapDetailInput(event) {
  const nameInput = event.target.closest("#draw-area-name");
  if (nameInput) {
    state.drawArea.name = nameInput.value;
    const saveButton = document.getElementById("draw-area-save-button");
    if (saveButton) {
      saveButton.disabled = !(state.drawArea.points.length >= 3 && state.drawArea.name.trim());
    }
    return;
  }
  const colorInput = event.target.closest("#draw-area-color");
  if (colorInput) {
    state.drawArea.color = colorInput.value;
    renderMap();
  }
}

function handleArchiveClick(event) {
  const folderButton = event.target.closest("[data-archive-folder-id]");
  if (folderButton) {
    const raw = folderButton.dataset.archiveFolderId;
    state.currentArchiveFolderId = raw ? Number(raw) : null;
    renderArchive();
    return;
  }
  const viewButton = event.target.closest("[data-view-photo-id]");
  if (viewButton) {
    loadViewer(Number(viewButton.dataset.viewPhotoId), "archive", null).catch((error) => setStatus(error.message, true));
    return;
  }
  const openFileButton = event.target.closest("[data-open-file-photo-id]");
  if (openFileButton) {
    const photo = state.archivePhotos.find((item) => item.id === Number(openFileButton.dataset.openFilePhotoId));
    if (photo) {
      openDesktopPath(photo.original_path, "open").catch((error) => setStatus(error.message, true));
    }
    return;
  }
  const openFolderButton = event.target.closest("[data-open-folder-photo-id]");
  if (openFolderButton) {
    const photo = state.archivePhotos.find((item) => item.id === Number(openFolderButton.dataset.openFolderPhotoId));
    if (photo) {
      openDesktopPath(photo.original_path, "folder").catch((error) => setStatus(error.message, true));
    }
    return;
  }
  const row = event.target.closest("tr[data-photo-id]");
  if (!row) return;
  state.selectedPhotoId = Number(row.dataset.photoId);
  renderArchive();
}

function handleCollectionsClick(event) {
  const collectionButton = event.target.closest("[data-collection-id]");
  if (collectionButton) {
    loadCollection(Number(collectionButton.dataset.collectionId)).catch((error) => setStatus(error.message, true));
    return;
  }
  const photoTarget = event.target.closest("[data-view-photo-id], tr[data-photo-id]");
  if (!photoTarget) return;
  const photoId = Number(photoTarget.dataset.viewPhotoId || photoTarget.dataset.photoId);
  if (!photoId) return;
  loadViewer(photoId, "collection", state.currentCollectionId).catch((error) => setStatus(error.message, true));
}

function toggleViewerFullscreen() {
  const handle = state.viewer360.viewer;
  if (!handle) return;
  if (handle.toggleFullscreen) handle.toggleFullscreen();
  else handle.enterFullscreen();
}

function handleDocumentClick(event) {
  if (!event.target.closest(".app-select")) {
    closeCustomSelect();
  }
  if (state.overlayMenuOpen && !event.target.closest(".overlay-switch")) {
    closeOverlayMenu();
  }
  if (
    state.pendingAreaMenuPhotoId != null &&
    !event.target.closest(".queue-area-picker")
  ) {
    closePendingAreaMenu();
    renderPhotos();
  }
  if (!state.mapAreaMenuOpen) return;
  if (event.target.closest(".area-picker")) return;
  state.mapAreaMenuOpen = false;
  setHoverSuppressed(false);
  renderMap();
}

function handleCustomSelectClick(event) {
  const trigger = event.target.closest(".app-select-trigger");
  if (trigger) {
    const shell = trigger.closest(".app-select");
    if (!shell) return;
    const selectId = shell.dataset.customSelectId;
    const nextOpen = state.openCustomSelectId !== selectId;
    closeCustomSelect();
    if (nextOpen) {
      shell.classList.add("is-open");
      trigger.setAttribute("aria-expanded", "true");
      state.openCustomSelectId = selectId;
    }
    return;
  }

  const option = event.target.closest(".app-select-option");
  if (!option) return;
  const shell = option.closest(".app-select");
  const select = [...document.querySelectorAll("select.native-select-hidden")].find(
    (item) => item.dataset.customSelectId === shell?.dataset.customSelectId,
  );
  if (!select) return;
  const nextValue = option.dataset.selectOptionValue || "";
  if (select.value !== nextValue) {
    select.value = nextValue;
    syncCustomSelect(select);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  } else {
    syncCustomSelect(select);
  }
  closeCustomSelect(select.dataset.customSelectId);
}

async function bootstrap() {
  try {
    elements.busyOverlay.hidden = true;
    document.body.classList.remove("is-busy");
    state.busyDepth = 0;
    setHoverSuppressed(false);
    ensureCustomSelect(elements.projectSelect);
    renderPendingHeader();
    renderPhotos();
    handleMapVisibilityChange();
    handleMapLabelToggleChange();
    ensureBridge();
    try {
      await loadAppInfo();
    } catch (_error) {
      state.appInfo = null;
    }
    try {
      await loadSmartSettings();
    } catch (_error) {
      state.smartSettings = null;
    }
    await loadProjects();
    await maybeBootstrapFromNetwork();
  } catch (error) {
    setStatus(error.message, true);
  }
}


elements.appModalForm.addEventListener("submit", (event) => {
  event.preventDefault();
  closeAppModal({
    accepted: true,
    text: elements.appModalTextInput.value.trim(),
    color: elements.appModalColorInput.value,
  });
});
elements.appModal.querySelectorAll("[data-modal-cancel]").forEach((item) => {
  item.addEventListener("click", () => closeAppModal(null));
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !elements.appModal.hidden) {
    closeAppModal(null);
  }
});

elements.projectForm.addEventListener("submit", (event) => {
  createProject(event).catch((error) => setStatus(error.message, true));
});
elements.projectSelect.addEventListener("change", () => {
  syncCustomSelect(elements.projectSelect);
  state.currentProjectId = Number(elements.projectSelect.value) || null;
  state.selectedOverlayId = null;
  state.overlayHidden = false;
  queueMapRefit();
  resetDrawArea();
  state.collapsedProcessedGroups = new Set();
  state.seenProcessedGroups = new Set();
  refreshProjectData().catch((error) => setStatus(error.message, true));
});
elements.refreshButton.addEventListener("click", () => {
  refreshProjectData().catch((error) => setStatus(error.message, true));
});
elements.deleteProjectButton.addEventListener("click", () => {
  deleteCurrentProject().catch((error) => setStatus(error.message, true));
});
elements.overlayImportButton.addEventListener("click", () => {
  importOverlay().catch((error) => setStatus(error.message, true));
});
document.getElementById("map-overlay-select").addEventListener("change", (event) => {
  state.selectedOverlayId = Number(event.target.value) || null;
  state.overlayHidden = false;
  renderMap();
});
if (elements.mapOverlayChip) {
  elements.mapOverlayChip.addEventListener("click", toggleOverlayMenu);
}
if (elements.mapOverlayOptions) {
  elements.mapOverlayOptions.addEventListener("click", (event) => {
    const option = event.target.closest("[data-overlay-choice]");
    if (option) chooseOverlay(option.dataset.overlayChoice);
  });
}
elements.overlayWorkspace.addEventListener("click", (event) => {
  const button = event.target.closest("[data-overlay-action]");
  const action = button?.dataset.overlayAction;
  if (!action) return;
  if (action === "replace" || action === "reimport") {
    importOverlay().catch((error) => setStatus(error.message, true));
    return;
  }
  const overlayId = Number(button.dataset.overlayId) || null;
  if (action === "rename" && overlayId) {
    renameOverlay(overlayId).catch((error) => setStatus(error.message, true));
    return;
  }
  if (action === "delete" && overlayId) {
    deleteOverlay(overlayId).catch((error) => setStatus(error.message, true));
    return;
  }
  if (action === "open-map") {
    setTab("map");
    maybeRefreshMapForTab("map");
  }
});
elements.renameButton.addEventListener("click", () => {
  runRename().catch((error) => setStatus(error.message, true));
});
elements.rollbackButton.addEventListener("click", () => {
  rollbackLastRun().catch((error) => setStatus(error.message, true));
});
elements.sharedNamingSaveButton.addEventListener("click", () => {
  saveSharedNamingSettings().catch((error) => setStatus(error.message, true));
});
elements.sharedNamingTestButton.addEventListener("click", () => {
  testSharedNamingConnection().catch((error) => setStatus(error.message, true));
});
elements.sharedNamingBackfillButton.addEventListener("click", () => {
  runSharedNamingBackfill().catch((error) => setStatus(error.message, true));
});
elements.areaSyncNowButton.addEventListener("click", () => {
  runAreaSyncNow().catch((error) => setStatus(error.message, true));
});
elements.modeToggleButton.addEventListener("click", () => {
  toggleUiMode().catch((error) => setStatus(error.message, true));
});
elements.smartImportButton.addEventListener("click", () => {
  runSmartImport().catch((error) => setStatus(error.message, true));
});
elements.smartExportButton.addEventListener("click", () => {
  runSmartExport().catch((error) => setStatus(error.message, true));
});
elements.smartSettingsSaveButton.addEventListener("click", () => {
  saveSmartSettings().catch((error) => setStatus(error.message, true));
});
elements.smartFtpTestButton.addEventListener("click", () => {
  testSmartFtp().catch((error) => setStatus(error.message, true));
});
elements.smartProgressCloseButton.addEventListener("click", () => {
  elements.smartProgressModal.hidden = true;
});
elements.drawAreaButton.addEventListener("click", startDrawArea);
elements.editAreaButton.addEventListener("click", toggleAreaEditPick);
elements.addAreaButton.addEventListener("click", () => {
  addArea().catch((error) => setStatus(error.message, true));
});
elements.addBlankAreaButton.addEventListener("click", () => {
  addBlankArea().catch((error) => setStatus(error.message, true));
});
elements.importPhotosButton.addEventListener("click", async () => {
  try {
    if (usingDesktopBridge()) {
      const paths = await pickPaths("photos");
      await importPhotos(paths);
    } else {
      const files = await chooseBrowserFiles(elements.photoFileInput);
      await importPhotoFiles(files);
    }
  } catch (error) {
    setStatus(error.message, true);
  }
});
elements.importFolderButton.addEventListener("click", async () => {
  try {
    if (usingDesktopBridge()) {
      const paths = await pickPaths("photo-folder");
      await importPhotos(paths);
    } else {
      const files = await chooseBrowserFiles(elements.photoFolderInput);
      await importPhotoFiles(files);
    }
  } catch (error) {
    setStatus(error.message, true);
  }
});
elements.createArchiveFolderButton.addEventListener("click", () => {
  createArchiveFolder().catch((error) => setStatus(error.message, true));
});
elements.archiveSelectedButton.addEventListener("click", () => {
  archiveSelected().catch((error) => setStatus(error.message, true));
});
elements.createCollectionButton.addEventListener("click", () => {
  createCollection().catch((error) => setStatus(error.message, true));
});
elements.addSelectedToCollectionButton.addEventListener("click", () => {
  addSelectedToCollection().catch((error) => setStatus(error.message, true));
});
elements.exportCollectionCsvButton.addEventListener("click", () => {
  exportCollection("csv").catch((error) => setStatus(error.message, true));
});
elements.exportCollectionPdfButton.addEventListener("click", () => {
  exportCollection("pdf").catch((error) => setStatus(error.message, true));
});
elements.addHotspotButton.addEventListener("click", () => {
  addHotspot().catch((error) => setStatus(error.message, true));
});
elements.viewerFullscreenButton.addEventListener("click", () => {
  toggleViewerFullscreen();
});
elements.viewerSidebarToggle.addEventListener("click", () => {
  const collapsed = elements.viewerSidebar.classList.toggle("is-collapsed");
  elements.viewerSidebarToggle.textContent = collapsed ? "Show Panel" : "Hide Panel";
  elements.viewerSidebarToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
});
elements.viewerOpenMapButton.addEventListener("click", openViewerPhotoOnMap);
elements.viewerPrevButton.addEventListener("click", () => {
  stepViewer(-1).catch((error) => setStatus(error.message, true));
});
elements.viewerNextButton.addEventListener("click", () => {
  stepViewer(1).catch((error) => setStatus(error.message, true));
});
elements.selectAllPendingButton.addEventListener("click", () => {
  selectAllRows(filteredPhotos());
});
elements.removeSelectedPendingButton.addEventListener("click", () => {
  removeSelected(pendingPhotos()).catch((error) => setStatus(error.message, true));
});
elements.selectAllProcessedButton.addEventListener("click", () => {
  selectAllRows(processedPhotos());
});
elements.removeSelectedProcessedButton.addEventListener("click", () => {
  removeSelected(processedPhotos()).catch((error) => setStatus(error.message, true));
});
elements.areasTable.addEventListener("click", (event) => {
  handleAreaAction(event).catch((error) => setStatus(error.message, true));
});
elements.areasTable.addEventListener("change", (event) => {
  handleAreaAction(event).catch((error) => setStatus(error.message, true));
});
elements.photosTable.addEventListener("click", handlePhotoSelection);
elements.completedTree.addEventListener("click", handlePhotoSelection);
elements.archiveFoldersList.addEventListener("click", handleArchiveClick);
elements.archivePhotosTable.addEventListener("click", handleArchiveClick);
elements.collectionsList.addEventListener("click", handleCollectionsClick);
elements.collectionPhotosTable.addEventListener("click", handleCollectionsClick);
elements.collectionMapSvg.addEventListener("click", handleCollectionsClick);
elements.mapDetail.addEventListener("click", handleMapDetailClick);
elements.mapDetail.addEventListener("input", handleMapDetailInput);
elements.mapDetail.addEventListener("change", handleMapDetailInput);
elements.mapDetail.addEventListener("focusin", handleMapDetailFocusIn);
elements.mapDetail.addEventListener("focusout", handleMapDetailFocusOut);
document.addEventListener("click", handleDocumentClick);
document.addEventListener("click", handleCustomSelectClick);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && state.placementMode) cancelPlacement();
});
elements.mapLabelsToggle.addEventListener("change", handleMapLabelToggleChange);
elements.mapOriginalLabelToggle.addEventListener("change", handleMapLabelToggleChange);
elements.mapProposedLabelToggle.addEventListener("change", handleMapLabelToggleChange);
elements.mapShowProcessedToggle.addEventListener("change", handleMapVisibilityChange);
if (elements.mapShowCloudToggle) {
  elements.mapShowCloudToggle.addEventListener("change", handleCloudVisibilityChange);
}
if (elements.cloudRefreshButton) {
  elements.cloudRefreshButton.addEventListener("click", () => {
    loadCloudPanos().catch((error) => setStatus(error.message, true));
  });
}
elements.mapRecentToggle.addEventListener("change", handleMapDateFilterChange);
elements.mapDateFrom.addEventListener("change", handleMapDateFilterChange);
elements.mapDateTo.addEventListener("change", handleMapDateFilterChange);
elements.mapDateClear.addEventListener("click", clearMapDateRange);
syncMapDateControls();
elements.zoomResetButton.addEventListener("click", () => {
  resetMapView();
});

elements.tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    setTab(tab.dataset.tab);
  });
});

document.querySelectorAll("[data-review-mode]").forEach((button) => {
  button.addEventListener("click", () => setReviewMode(button.dataset.reviewMode));
});
document.querySelectorAll("[data-library-mode]").forEach((button) => {
  button.addEventListener("click", () => setLibraryMode(button.dataset.libraryMode));
});
document.querySelectorAll("[data-system-mode]").forEach((button) => {
  button.addEventListener("click", () => setSystemMode(button.dataset.systemMode));
});
["runs"].forEach((name) => {
  const toggle = document.getElementById(`process-${name}-toggle`);
  if (toggle) {
    toggle.addEventListener("click", () => {
      const section = document.querySelector(`[data-process-section="${name}"]`);
      setProcessSection(name, section ? section.hidden : true);
    });
  }
});

if (elements.dropzone) {
  ["dragenter", "dragover"].forEach((eventName) => {
    elements.dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      elements.dropzone.classList.add("is-over");
    });
  });
  ["dragleave", "drop"].forEach((eventName) => {
    elements.dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      elements.dropzone.classList.remove("is-over");
    });
  });
  elements.dropzone.addEventListener("drop", (event) => {
    if (usingDesktopBridge()) {
      const paths = extractDroppedPaths(event);
      importPhotos(paths).catch((error) => setStatus(error.message, true));
      return;
    }
    importPhotoFiles([...event.dataTransfer.files]).catch((error) => setStatus(error.message, true));
  });
}

bootstrap();
