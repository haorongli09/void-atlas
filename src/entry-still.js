const images = import.meta.glob('./entry-stills/*.webp', { eager: true, query: '?url', import: 'default' });
const template = document.querySelector('#entry-still');
export let entryStill = template;
export let stillReady = Promise.resolve();
const stage = document.querySelector('#stage');
let handoff, pending, resolveReady, requestedURL;

function showArtwork() {
  document.querySelector('#story').hidden = false;
  stage.classList.add('art-ready');
}

function settle() {
  pending = undefined;
  resolveReady?.();
  resolveReady = undefined;
}

export function showEntryStill(scene, presentScene) {
  const layout = innerWidth > 600 ? 'desktop' : innerWidth / innerHeight > 600 / 844 ? 'compact' : 'portrait';
  const url = images['./entry-stills/' + scene + '-' + layout + '.webp'];
  requestedURL = url;
  if (pending?.getAttribute('src') === url) return;
  if (entryStill.getAttribute('src') === url) {
    settle();
    presentScene();
    return;
  }
  if (!pending) stillReady = new Promise(resolve => { resolveReady = resolve; });
  const next = template.cloneNode(false);
  pending = next;
  next.src = url;
  next.decode().then(() => {
    if (pending !== next) return;
    next.hidden = false;
    entryStill.replaceWith(next);
    entryStill = next;
    presentScene();
    showArtwork();
    // Give the decoded still and its title one paint before a warm WebGL engine takes over.
    requestAnimationFrame(() => requestAnimationFrame(() => { if (pending === next) settle(); }));
  }, () => { if (pending === next) settle(); });
}

export function finishEntry() {
  settle();
  entryStill.remove();
  handoff?.cancel();
  handoff = undefined;
}

export function revealEntry(reducedMotion) {
  showArtwork();
  if (!entryStill.isConnected) return;
  if (reducedMotion || entryStill.hidden || entryStill.getAttribute('src') !== requestedURL) {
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
