const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const source = name => readFileSync(join(__dirname, '../pano_namer/static', name), 'utf8');

function element(props = {}) {
  const listeners = {};
  return {
    hidden: false, checked: false, disabled: false, textContent: '', dataset: {}, attrs: {},
    addEventListener(type, listener) { (listeners[type] ??= []).push(listener); },
    dispatch(type, event = { key: '', preventDefault() {} }) {
      for (const listener of listeners[type] ?? []) listener(event);
    },
    click() { this.dispatch('click'); },
    setAttribute(name, value) { this.attrs[name] = value; },
    getAttribute(name) { return this.attrs[name]; },
    focus() {},
    remove() {},
    ...props,
  };
}

// Runs app-switcher.js and pano-overlays-setting.js against a small fake page.
// rendered is the class the '/' route put on <html>.
async function loadPage(answer, { rendered = ['pano-overlays-pending'], saved = null } = {}) {
  const classes = new Set(rendered);
  const root = {
    classList: {
      contains: name => classes.has(name),
      remove: name => classes.delete(name),
      toggle: (name, on) => (on ? classes.add(name) : classes.delete(name), on),
    },
  };
  const panopro = element({ dataset: { app: 'panopro' }, attrs: { 'aria-controls': 'app-panopro' } });
  const panoOverlays = element({
    dataset: { app: 'pano-overlays' }, attrs: { 'aria-controls': 'app-pano-overlays' },
  });
  const byId = {
    'app-panopro': element(),
    'app-pano-overlays': element({ hidden: true }),
    'app-switcher-panopro': panopro,
    'pano-overlays-enabled': element({ checked: true }),
    'pano-overlays-setting-status': element({ hidden: true }),
  };
  const requests = [];
  const bundleRequests = [];
  const resizes = [];
  const document = {
    documentElement: root,
    head: { append: node => bundleRequests.push(node) },
    querySelectorAll: () => [panopro, panoOverlays],
    getElementById: id => byId[id],
    createElement: () => element(),
  };
  const context = vm.createContext({
    document,
    window: { dispatchEvent: event => resizes.push(event.type) },
    Event: class { constructor(type) { this.type = type; } },
    localStorage: { getItem: () => saved, setItem() {} },
    fetch: async (url, init = {}) => {
      requests.push({ url, ...init });
      return answer(init);
    },
  });
  for (const name of ['app-switcher.js', 'pano-overlays-setting.js']) {
    vm.runInContext(`(() => {\n${source(name)}\n})()`, context);
  }
  const resizesBeforeSetting = resizes.length;
  await settle();
  return {
    classes, panopro, panoOverlays, requests, bundleRequests,
    settingResizes: resizes.slice(resizesBeforeSetting),
    host: byId['app-pano-overlays'],
    toggle: byId['pano-overlays-enabled'],
    status: byId['pano-overlays-setting-status'],
  };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const reply = enabled => ({ ok: true, status: 200, json: async () => ({ enabled }) });

test('switched off: the bar goes and nothing opens Pano Overlays', async () => {
  const page = await loadPage(() => reply(false));
  assert.equal(page.requests[0].url, '/api/settings/pano-overlays');
  assert.deepEqual([...page.classes], ['pano-overlays-off']);
  assert.equal(page.toggle.checked, false);

  page.panoOverlays.click();
  page.panopro.dispatch('keydown', { key: 'ArrowRight', preventDefault() {} });
  assert.equal(page.host.hidden, true);
  assert.equal(page.panopro.attrs['aria-selected'], 'true');
  assert.equal(page.bundleRequests.length, 0);
});

test('an unreadable setting counts as on', async () => {
  const page = await loadPage(() => { throw new TypeError('Failed to fetch'); });
  assert.deepEqual([...page.classes], []);
  assert.equal(page.toggle.checked, true);
  page.panoOverlays.click();
  assert.equal(page.host.hidden, false);
});

test('switching off while Pano Overlays is showing returns to Pano Pro', async () => {
  let enabled = true;
  const page = await loadPage(init => {
    if (init.method === 'PUT') enabled = JSON.parse(init.body).enabled;
    return reply(enabled);
  });
  page.panoOverlays.click();
  assert.equal(page.host.hidden, false);

  page.toggle.checked = false;
  page.toggle.dispatch('change');
  await settle();
  assert.equal(page.requests.at(-1).method, 'PUT');
  assert.equal(page.requests.at(-1).body, '{"enabled":false}');
  assert.ok(page.classes.has('pano-overlays-off'));
  assert.equal(page.host.hidden, true);
  assert.equal(page.panopro.attrs['aria-selected'], 'true');

  page.toggle.checked = true;
  page.toggle.dispatch('change');
  await settle();
  assert.equal(page.classes.has('pano-overlays-off'), false);
  page.panoOverlays.click();
  assert.equal(page.host.hidden, false);
});

test('a failed save keeps the current state and says why', async () => {
  const page = await loadPage(init => (
    init.method === 'PUT' ? { ok: false, status: 500 } : reply(true)
  ));
  page.toggle.checked = false;
  page.toggle.dispatch('change');
  await settle();
  assert.equal(page.toggle.checked, true);
  assert.equal(page.toggle.disabled, false);
  assert.equal(page.classes.has('pano-overlays-off'), false);
  assert.equal(page.status.hidden, false);
  assert.match(page.status.textContent, /500/);
});

test('rendered off: the bar never shows, even if the saved section was Pano Overlays', async () => {
  const page = await loadPage(() => reply(false), { rendered: ['pano-overlays-off'], saved: 'pano-overlays' });
  assert.deepEqual([...page.classes], ['pano-overlays-off']);
  assert.deepEqual(page.settingResizes, []);
  assert.equal(page.toggle.checked, false);
  assert.equal(page.host.hidden, true);
  assert.equal(page.bundleRequests.length, 0);
});

test('rendered off: a failed read keeps it off rather than bringing the bar back', async () => {
  const page = await loadPage(() => { throw new TypeError('Failed to fetch'); }, {
    rendered: ['pano-overlays-off'],
  });
  assert.deepEqual([...page.classes], ['pano-overlays-off']);
  assert.deepEqual(page.settingResizes, []);
  assert.equal(page.toggle.checked, false);
  page.panoOverlays.click();
  assert.equal(page.host.hidden, true);
});

test('rendered on: nothing moves when the read agrees', async () => {
  const page = await loadPage(() => reply(true), { rendered: [] });
  assert.deepEqual([...page.classes], []);
  assert.deepEqual(page.settingResizes, []);
  assert.equal(page.toggle.checked, true);
});
