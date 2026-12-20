// System settings > Pano Overlays: the "Show Pano Overlays" switch.
// Off puts pano-overlays-off on <html>: app-switcher.css hides the top bar so
// Pano Pro gets the whole window, and app-switcher.js refuses to open the
// section or load its bundle. The '/' route puts the saved choice on <html>
// before the first paint (pano-overlays-off, or no class for on), so neither
// case jumps. index.html itself starts with pano-overlays-pending, which keeps
// the bar's space but hides its tabs, for when the server could not say.
const endpoint = '/api/settings/pano-overlays';
const root = document.documentElement;
const toggle = document.getElementById('pano-overlays-enabled');
const status = document.getElementById('pano-overlays-setting-status');

function applyPanoOverlaysEnabled(enabled) {
  const wasOff = root.classList.contains('pano-overlays-off');
  root.classList.toggle('pano-overlays-off', !enabled);
  root.classList.remove('pano-overlays-pending');
  toggle.checked = enabled;
  if (!enabled && !document.getElementById('app-pano-overlays').hidden) {
    document.getElementById('app-switcher-panopro').click();
  }
  // The shell height follows the bar; let the map and viewer re-measure.
  if (wasOff === enabled) window.dispatchEvent(new Event('resize'));
}

async function requestPanoOverlaysSetting(init) {
  const response = await fetch(endpoint, init);
  if (!response.ok) throw new Error(`the server answered ${response.status}`);
  const body = await response.json();
  return body.enabled !== false;
}

async function loadPanoOverlaysSetting() {
  // Keep what the server rendered if the read fails; pending (unknown) means
  // on, so the section stays reachable.
  let enabled = !root.classList.contains('pano-overlays-off');
  try {
    enabled = await requestPanoOverlaysSetting();
  } catch {
    // Keep the rendered state.
  }
  applyPanoOverlaysEnabled(enabled);
}

// The switch is marked busy, not disabled, while a save runs: disabling the
// focused switch would drop keyboard focus to the page. A flip made while a
// save runs is undone, so the switch keeps showing the choice being saved.
// The status line stays on the page (it is a live region) and only its text
// changes.
let saving = false;

async function savePanoOverlaysSetting() {
  if (saving) {
    toggle.checked = !toggle.checked;
    return;
  }
  saving = true;
  toggle.setAttribute('aria-busy', 'true');
  status.textContent = '';
  try {
    applyPanoOverlaysEnabled(await requestPanoOverlaysSetting({
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: toggle.checked }),
    }));
  } catch (error) {
    toggle.checked = !root.classList.contains('pano-overlays-off');
    status.textContent = `Could not save this setting: ${error.message}.`;
  } finally {
    saving = false;
    toggle.removeAttribute('aria-busy');
  }
}

toggle.addEventListener('change', savePanoOverlaysSetting);
loadPanoOverlaysSetting();
