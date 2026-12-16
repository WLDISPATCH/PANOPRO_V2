const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

test('date notice counts mapped photos and reveals old imports', () => {
  const photos = Array.from({ length: 10 }, (_, id) => ({
    id, capture_ts: '2020-01-01', projected_x: 1, projected_y: 2,
  }));
  const notice = {};
  const state = { photos, mapData: { photos }, mapVisibility: {}, mapDateFilter: { enabled: true } };
  const context = vm.createContext({
    state, document: { getElementById: () => notice }, elements: { mapRecentToggle: {} },
    mapDateBounds: () => state.mapDateFilter.enabled ? { start: new Date('2026-12-08') } : null,
    clearMapDateRange: () => context.updateMapDateNotice(),
  });
  vm.runInContext(readFileSync(join(__dirname, '../pano_namer/static/map-date-notice.js'), 'utf8'), context);
  photos.push({ ...photos[0], id: 10, projected_x: null });
  context.updateMapDateNotice();
  assert.match(notice.textContent, /^10 panos hidden/);
  notice.onclick();
  assert.equal(notice.hidden, true);
  state.mapDateFilter.enabled = true;
  assert.match(context.revealImportedPanos(new Set()), /10 new panos/);
  assert.equal(state.mapDateFilter.enabled, false);
  state.mapDateFilter.enabled = true;
  photos.push({ ...photos[0], id: 11, capture_ts: null });
  assert.equal(context.revealImportedPanos(new Set()), '');
  assert.equal(state.mapDateFilter.enabled, true);
});
