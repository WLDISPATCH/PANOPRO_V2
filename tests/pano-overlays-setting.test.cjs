const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const source = name => readFileSync(join(__dirname, '../pano_namer/static', name), 'utf8');

// focus is the page's { activeElement, body }. Like a browser, disabling the
// focused control sends focus back to <body>.
function element(focus, props = {}) {
  const listeners = {};
  let disabled = false;
  return Object.defineProperty({
    hidden: false, checked: false, textContent: '', dataset: {}, attrs: {},
    addEventListener(type, listener) { (listeners[type] ??= []).push(listener); },
    dispatch(type, event = { key: '', preventDefault() {} }) {
      for (const listener of listeners[type] ?? []) listener(event);
    },
    click() { this.dispatch('click'); },
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) { return this.attrs[name] ?? null; },
    removeAttribute(name) { delete this.attrs[name]; },
    focus() { focus.activeElement = this; },
    remove() {},
    ...props,
  }, 'disabled', {
    get: () => disabled,
    set(value) {
      disabled = Boolean(value);
      if (disabled && focus.activeElement === this) focus.activeElement = focus.body;
    },
  });
}

// Runs app-switcher.js and pano-overlays-setting.js against a small fake page.
// rendered is the class the '/' route put on <html>; stored is what is already
// in localStorage (null: storage is unavailable).
async function loadPage(answer, { rendered = ['pano-overlays-pending'], stored = {} } = {}) {
  const classes = new Set(rendered);
  const root = {
    classList: {
      contains: name => classes.has(name),
      remove: name => classes.delete(name),
      toggle: (name, on) => (on ? classes.add(name) : classes.delete(name), on),
    },
  };
  const focus = { body: { tagName: 'BODY' } };
  focus.activeElement = focus.body;
  const panopro = element(focus, {
    dataset: { app: 'panopro' }, attrs: { 'aria-controls': 'app-panopro' },
  });
  const panoOverlays = element(focus, {
    dataset: { app: 'pano-overlays' }, attrs: { 'aria-controls': 'app-pano-overlays' },
  });
  // Mirrors the markup in index.html: the status line is always on the page.
  const byId = {
    'app-panopro': element(focus),
    'app-pano-overlays': element(focus, { hidden: true }),
    'app-switcher-panopro': panopro,
    'pano-overlays-enabled': element(focus, { checked: true }),
    'pano-overlays-setting-status': element(focus),
  };
  const requests = [];
  const bundleRequests = [];
  const resizes = [];
  const storageCalls = [];
  const store = new Map(Object.entries(stored ?? {}));
  const document = {
    documentElement: root,
    body: focus.body,
    get activeElement() { return focus.activeElement; },
    head: { append: node => bundleRequests.push(node) },
    querySelectorAll: () => [panopro, panoOverlays],
    getElementById: id => byId[id],
    createElement: () => element(focus),
  };
  const globals = {
    document,
    window: { dispatchEvent: event => resizes.push(event.type) },
    Event: class { constructor(type) { this.type = type; } },
    fetch: async (url, init = {}) => {
      requests.push({ url, ...init });
      return answer(init);
    },
  };
  Object.defineProperty(globals, 'localStorage', {
    get() {
      if (stored === null) throw new Error('SecurityError: storage is disabled');
      return {
        getItem: key => (storageCalls.push(['getItem', key]), store.get(key) ?? null),
        setItem: (key, value) => { storageCalls.push(['setItem', key, value]); store.set(key, String(value)); },
        removeItem: key => { storageCalls.push(['removeItem', key]); store.delete(key); },
      };
    },
  });
  const context = vm.createContext(globals);
  for (const name of ['app-switcher.js', 'pano-overlays-setting.js']) {
    vm.runInContext(`(() => {\n${source(name)}\n})()`, context);
  }
  const resizesBeforeSetting = resizes.length;
  await settle();
  return {
    classes, panopro, panoOverlays, requests, bundleRequests, store, storageCalls, document,
    settingResizes: resizes.slice(resizesBeforeSetting),
    panoProSection: byId['app-panopro'],
    host: byId['app-pano-overlays'],
    toggle: byId['pano-overlays-enabled'],
    status: byId['pano-overlays-setting-status'],
  };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const reply = enabled => ({ ok: true, status: 200, json: async () => ({ enabled }) });

// Flips the switch the way a click or the Space key does.
function flip(page) {
  page.toggle.checked = !page.toggle.checked;
  page.toggle.dispatch('change');
}

test('opens on Pano Pro and clears the section earlier builds saved', async () => {
  const page = await loadPage(() => reply(true), {
    rendered: [], stored: { 'panopro.activeApp': 'pano-overlays' },
  });
  assert.deepEqual(page.storageCalls, [['removeItem', 'panopro.activeApp']]);
  assert.equal(page.store.size, 0);
  assert.equal(page.panopro.attrs['aria-selected'], 'true');
  assert.equal(page.panoOverlays.attrs['aria-selected'], 'false');
  assert.equal(page.panoProSection.hidden, false);
  assert.equal(page.host.hidden, true);
  assert.equal(page.bundleRequests.length, 0);
});

test('opens on Pano Pro when browser storage is unavailable', async () => {
  const page = await loadPage(() => reply(true), { rendered: [], stored: null });
  assert.equal(page.panopro.attrs['aria-selected'], 'true');
  assert.equal(page.host.hidden, true);
});

test('switching sections never touches browser storage', async () => {
  const page = await loadPage(() => reply(true), { rendered: [] });
  page.panoOverlays.click();
  page.panopro.click();
  assert.deepEqual(page.storageCalls, [['removeItem', 'panopro.activeApp']]);
});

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

  flip(page);
  await settle();
  assert.equal(page.requests.at(-1).method, 'PUT');
  assert.equal(page.requests.at(-1).body, '{"enabled":false}');
  assert.ok(page.classes.has('pano-overlays-off'));
  assert.equal(page.host.hidden, true);
  assert.equal(page.panopro.attrs['aria-selected'], 'true');

  flip(page);
  await settle();
  assert.equal(page.classes.has('pano-overlays-off'), false);
  page.panoOverlays.click();
  assert.equal(page.host.hidden, false);
});

test('saving from the keyboard keeps focus on the switch and marks it busy', async () => {
  let answerSave;
  const page = await loadPage(init => (init.method === 'PUT'
    ? new Promise(resolve => { answerSave = () => resolve(reply(JSON.parse(init.body).enabled)); })
    : reply(true)));
  page.toggle.focus();

  flip(page);
  await settle();
  assert.equal(page.document.activeElement, page.toggle);
  assert.equal(page.toggle.disabled, false);
  assert.equal(page.toggle.getAttribute('aria-busy'), 'true');

  // A second flip while the save runs is undone; the running save decides.
  flip(page);
  assert.equal(page.toggle.checked, false);
  assert.equal(page.requests.filter(request => request.method === 'PUT').length, 1);

  answerSave();
  await settle();
  assert.equal(page.document.activeElement, page.toggle);
  assert.equal(page.toggle.getAttribute('aria-busy'), null);
  assert.equal(page.toggle.checked, false);
  assert.ok(page.classes.has('pano-overlays-off'));

  // Not stuck busy: the next flip saves again.
  flip(page);
  answerSave();
  await settle();
  assert.equal(page.requests.at(-1).body, '{"enabled":true}');
  assert.equal(page.classes.has('pano-overlays-off'), false);
  assert.equal(page.document.activeElement, page.toggle);
});

test('a failed save keeps the current state and says why', async () => {
  let saveWorks = false;
  const page = await loadPage(init => {
    if (init.method !== 'PUT') return reply(true);
    return saveWorks ? reply(JSON.parse(init.body).enabled) : { ok: false, status: 500 };
  });
  page.toggle.focus();
  assert.equal(page.status.hidden, false);
  assert.equal(page.status.textContent, '');

  flip(page);
  await settle();
  assert.equal(page.toggle.checked, true);
  assert.equal(page.toggle.disabled, false);
  assert.equal(page.toggle.getAttribute('aria-busy'), null);
  assert.equal(page.document.activeElement, page.toggle);
  assert.equal(page.classes.has('pano-overlays-off'), false);
  assert.equal(page.status.hidden, false);
  assert.match(page.status.textContent, /500/);

  // The status line stays on the page; the next save only clears its text.
  saveWorks = true;
  flip(page);
  assert.equal(page.status.hidden, false);
  assert.equal(page.status.textContent, '');
  await settle();
  assert.ok(page.classes.has('pano-overlays-off'));
  assert.equal(page.status.hidden, false);
  assert.equal(page.status.textContent, '');
});

test('rendered off: the bar never shows and Pano Overlays never loads', async () => {
  const page = await loadPage(() => reply(false), { rendered: ['pano-overlays-off'] });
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
