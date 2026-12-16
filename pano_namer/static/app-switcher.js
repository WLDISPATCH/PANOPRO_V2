const tabs = [...document.querySelectorAll('.app-switcher [role="tab"]')];
const host = document.getElementById('app-pano-overlays');
const storageKey = 'panopro.activeApp';
let panoOverlayLoad;

async function loadPanoOverlays() {
  const stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = '/static/pano-overlays/pano-overlay.css';
  const styled = new Promise((resolve, reject) => {
    stylesheet.onload = resolve;
    stylesheet.onerror = reject;
  });
  document.head.append(stylesheet);
  try {
    const [{ mountPanoOverlay }] = await Promise.all([
      import('/static/pano-overlays/pano-overlay.js'), styled,
    ]);
    mountPanoOverlay(host);
  } catch {
    stylesheet.remove();
    host.textContent = 'Pano Overlays could not load. If the bundle is missing, run scripts\\build_pano_overlays.ps1 and reload.';
    panoOverlayLoad = undefined;
  }
}

function selectApp(selected) {
  for (const tab of tabs) {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
  }
  if (!host.hidden) panoOverlayLoad ??= loadPanoOverlays();
  try {
    localStorage.setItem(storageKey, selected.dataset.app);
  } catch {
    // Switching still works when browser storage is unavailable.
  }
  window.dispatchEvent(new Event('resize'));
}

for (const [index, tab] of tabs.entries()) {
  tab.addEventListener('click', () => selectApp(tab));
  tab.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.key === 'ArrowLeft' ? -1 : 1;
    const next = tabs[(index + step + tabs.length) % tabs.length];
    selectApp(next);
    next.focus();
  });
}

let initialTab;
try {
  const saved = localStorage.getItem(storageKey);
  initialTab = tabs.find(tab => tab.dataset.app === saved);
} catch {
  // Use the default section.
}
selectApp(initialTab ?? tabs[0]);
