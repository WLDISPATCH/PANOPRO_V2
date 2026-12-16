function hiddenByMapDate(photo, bounds) {
  if (!bounds || !photo.capture_ts) return false;
  const date = new Date(photo.capture_ts);
  return Boolean((bounds.start && date < bounds.start) || (bounds.end && date > bounds.end));
}

function hasMapPoint(photo) {
  return photo.projected_x != null && photo.projected_y != null;
}

function disableMapDateFilter() {
  state.mapDateFilter.enabled = false;
  elements.mapRecentToggle.checked = false;
  clearMapDateRange();
}

function updateMapDateNotice() {
  const notice = document.getElementById("map-date-notice");
  const bounds = mapDateBounds();
  const count = (state.mapData?.photos || []).filter(photo =>
    hasMapPoint(photo) && (state.mapVisibility.showProcessed || !photo.applied) && hiddenByMapDate(photo, bounds)).length;
  notice.hidden = !count;
  notice.textContent = count === 1 ? "1 pano hidden by the date filter · Show all"
    : `${count} panos hidden by the date filter · Show all`;
  notice.onclick = disableMapDateFilter;
}

function revealImportedPanos(previousIds) {
  const bounds = mapDateBounds();
  const points = state.photos.filter(photo => !previousIds.has(photo.id) && hasMapPoint(photo));
  if (!points.length || !points.every(photo => hiddenByMapDate(photo, bounds))) return "";
  disableMapDateFilter();
  return points.length === 1 ? " Date filter turned off so your new pano shows on the map."
    : ` Date filter turned off so your ${points.length} new panos show on the map.`;
}
