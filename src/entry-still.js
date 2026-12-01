const images = import.meta.glob('./entry-stills/*.webp', { eager: true, query: '?url', import: 'default' });
export const entryStill = document.querySelector('#entry-still');
const stage = document.querySelector('#stage');
let handoff;

entryStill.addEventListener('load', () => {
  if (!entryStill.isConnected || handoff || !entryStill.complete || !entryStill.naturalWidth) return;
  entryStill.hidden = false;
  stage.classList.add('art-ready');
});

export function showEntryStill(scene) {
  const layout = innerWidth > 600 ? 'desktop' : innerWidth / innerHeight > 600 / 844 ? 'compact' : 'portrait';
  const url = images['./entry-stills/' + scene + '-' + layout + '.webp'];
  if (entryStill.getAttribute('src') === url) return;
  entryStill.hidden = true;
  entryStill.src = url;
}

export function finishEntry() {
  entryStill.remove();
  handoff?.cancel();
  handoff = undefined;
}

export function revealEntry(reducedMotion) {
  stage.classList.add('art-ready');
  if (!entryStill.isConnected) return;
  if (reducedMotion || entryStill.hidden) {
    finishEntry();
    return;
  }
  handoff = entryStill.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 320, easing: 'ease-in-out', fill: 'both',
  });
  // Let a new gesture take over the live artwork immediately.
  const inputs = new AbortController();
  for (const type of ['pointerdown', 'wheel', 'keydown']) {
    window.addEventListener(type, finishEntry, { capture: true, passive: true, signal: inputs.signal });
  }
  handoff.oncancel = () => inputs.abort();
  handoff.onfinish = finishEntry;
}
