const tabs = [...document.querySelectorAll('.app-switcher [role="tab"]')];
const host = document.getElementById('app-pano-overlays');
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

// System settings can switch Pano Overlays off (pano-overlays-setting.js puts
// pano-overlays-off on <html>). While it is off nothing may open the section or
// load its bundle: tab clicks, arrow keys and the desktop View menu all end here.
function panoOverlaysBlocked(tab) {
  return tab.dataset.app === 'pano-overlays'
    && document.documentElement.classList.contains('pano-overlays-off');
}

function selectApp(selected) {
  if (panoOverlaysBlocked(selected)) return;
  for (const tab of tabs) {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
  }
  if (!host.hidden) panoOverlayLoad ??= loadPanoOverlays();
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

// PANO PRO always opens on Pano Pro. Earlier builds saved the last section; drop that key.
try {
  localStorage.removeItem('panopro.activeApp');
} catch {
  // Browser storage may be unavailable.
}
selectApp(tabs.find(tab => tab.dataset.app === 'panopro') ?? tabs[0]);
