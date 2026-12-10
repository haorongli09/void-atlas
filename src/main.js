import './style.css';
import './brand.css';
import { initBrand } from './brand.js';
import { entryStill, stillReady, showEntryStill, revealEntry, finishEntry } from './entry-still.js';
import { scenes, sceneFromHash } from './scenes.js';
import { createCanvasRenderer } from './canvas-renderer.js';
import { initialQuality, profiles, QualityGovernor } from './quality.js';
import { t, initI18n, setLanguage, currentLang } from './i18n.js';

const $ = selector => document.querySelector(selector);
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const governor = new QualityGovernor();
const qualitySelect = $('#quality');
let preferredQuality = qualitySelect.value;
let scene = sceneFromHash(location.hash), paused = reduce.matches, elapsed = 0, previous = 0, engine;
let requestedScene = scene;
let currentQuality = initialQuality({ mobile: matchMedia('(max-width:600px)').matches, memory: navigator.deviceMemory ?? 8, cores: navigator.hardwareConcurrency ?? 4 });
const weights = [0, 0, 0]; weights[scene] = 1;
let target = [...weights], startWeights = [...weights], transition = 1, toastTimer, currentStatusKey = '';

function toast(message) {
  $('#toast').textContent = message; $('#toast').classList.add('visible'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 3200);
}
function updateMotion() {
  $('#pause').setAttribute('aria-pressed', String(paused));
  $('#pause').setAttribute('aria-label', paused ? t('resume.aria') : t('pause.aria'));
  $('#motion-label').textContent = paused ? t('resume') : t('pause');
  $('#motion-icon').setAttribute('d', paused ? 'M5 3l11 7-11 7Z' : 'M7 4v12M13 4v12');
  document.body.dataset.paused = String(paused);
}
function renderSceneCopy() {
  const data = scenes[scene];
  const id = data.id;
  $('#headline').innerHTML = t(`scene.${id}.title`);
  $('#description').innerHTML = t(`scene.${id}.description`);
}
function setScene(index, announce = true) {
  requestedScene = (index + scenes.length) % scenes.length;
  const id = scenes[requestedScene].id;
  history.replaceState(null, '', `#${id}`);
  if (!engine) {
    showEntryStill(id, () => presentScene(requestedScene, announce));
    return;
  }
  if (announce && entryStill.isConnected) finishEntry();
  presentScene(requestedScene, announce);
}
function presentScene(index, announce, immediate = false) {
  scene = index;
  const data = scenes[scene];
  startWeights = [...weights]; target = [0, 0, 0]; target[scene] = 1; transition = immediate || reduce.matches || !engine ? 1 : 0;
  if (transition === 1) weights.splice(0, 3, ...target);
  renderSceneCopy();
  document.querySelectorAll('.chapter').forEach((button, i) => { button.classList.toggle('active', i === scene); button.setAttribute('aria-pressed', String(i === scene)); });
  if (announce) $('#scene-announcement').textContent = t('scene.announce', { name: t(`scene.${data.id}.name`) });
  if (announce && engine && !reduce.matches) {
    $('#story').getAnimations().forEach(animation => animation.cancel());
    $('#story').animate([{ opacity: .6, transform: 'translateY(5px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 500, easing: 'ease-out' });
  }
  document.body.dataset.scene = data.id;
}
function setStatus(key) {
  currentStatusKey = key;
  $('#render-status').textContent = key ? t(key) : '';
}
function updateTelemetry() {
  $('#reset').disabled = !engine;
  $('#shot').disabled = !engine;
  if (!engine) return;
  const labelKey = engine.mode === 'webgl' ? currentQuality : 'low';
  const quality = t(`quality.${labelKey}`);
  $('#telemetry').textContent = `${engine.mode === 'webgl' ? 'WebGL' : 'Canvas'} / ${quality} / ${engine.count.toLocaleString('en-US')} ${t('telemetry.particles')}`;
  document.body.dataset.renderer = engine.mode; document.body.dataset.quality = labelKey;
  qualitySelect.disabled = engine.mode === 'canvas';
  qualitySelect.value = qualitySelect.disabled ? 'low' : preferredQuality;
}
function applyLanguage() {
  renderSceneCopy();
  updateMotion();
  updateTelemetry();
  setStatus(currentStatusKey);
  $('#lang-toggle').setAttribute('aria-label', t('lang.aria'));
}
function replaceCanvas(previous, canvas) {
  const focused = previous === document.activeElement;
  previous.replaceWith(canvas);
  if (focused) canvas.focus({ preventScroll: true });
}
function activateCanvas(statusKey = 'status.canvas') {
  if (scene !== requestedScene || !document.body.dataset.scene) presentScene(requestedScene, false, true);
  const previous = $('#universe'), canvas = previous.cloneNode(false);
  engine?.dispose(); replaceCanvas(previous, canvas);
  engine = createCanvasRenderer(canvas);
  engine.render(elapsed, weights);
  setStatus(statusKey); updateTelemetry();
  revealEntry(true);
}
let rendererGeneration = 0;
let pendingContext = null;
function releasePendingContext() {
  if (pendingContext && !pendingContext.isContextLost()) pendingContext.getExtension('WEBGL_lose_context')?.loseContext();
  pendingContext = null;
}
async function activateWebGL() {
  const generation = ++rendererGeneration;
  releasePendingContext();
  const retry = $('#retry'), retryFocused = retry === document.activeElement;
  retry.disabled = true;
  try {
    const { createWebGLRenderer, getWebGLContext, loadSceneData } = await import('./webgl-renderer.js');
    if (generation !== rendererGeneration) return;
    const canvas = $('#universe').cloneNode(false);
    const context = getWebGLContext(canvas);
    pendingContext = context;
    const data = await loadSceneData();
    await stillReady;
    if (generation !== rendererGeneration) return;
    if (scene !== requestedScene || !document.body.dataset.scene) presentScene(requestedScene, false, true);
    const previousCanvas = $('#universe');
    const nextEngine = createWebGLRenderer(canvas, currentQuality, data, context);
    pendingContext = null;
    engine?.dispose(); replaceCanvas(previousCanvas, canvas); engine = nextEngine;
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      if (canvas !== $('#universe')) return;
      activateCanvas('status.webglInterrupted');
      $('#retry').hidden = false;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (generation === rendererGeneration && engine.mode === 'canvas') activateWebGL();
    }, { once: true });
    engine.render(elapsed, weights);
    setStatus('');
    $('#retry').hidden = true;
    governor.reset(); updateTelemetry();
    revealEntry(reduce.matches);
  } catch (error) {
    if (generation !== rendererGeneration) return;
    console.warn('VOID ATLAS: using the Canvas edition.', error.message);
    activateCanvas('status.webglUnavailable');
    $('#retry').hidden = false;
  } finally {
    if (generation === rendererGeneration) {
      releasePendingContext();
      retry.disabled = false;
      if (retryFocused && document.activeElement === document.body) {
        (retry.hidden ? $('#universe') : retry).focus({ preventScroll: true });
      }
    }
  }
}
initI18n(applyLanguage);
if (new URLSearchParams(location.search).get('renderer') === 'canvas') {
  activateCanvas();
  $('#retry').hidden = false;
} else {
  setStatus('status.preparingWebGL');
  activateWebGL();
}
$('#retry').addEventListener('click', activateWebGL);

document.querySelectorAll('.chapter').forEach(button => button.addEventListener('click', () => setScene(Number(button.dataset.scene))));
$('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  $('.chapter.active').focus();
});
$('.wordmark').addEventListener('click', e => { e.preventDefault(); setScene(0); });
initBrand($('.wordmark'));
addEventListener('hashchange', () => setScene(sceneFromHash(location.hash)));
// The artwork handles dragging itself. A native fling can consume the next tool tap.
$('#stage').addEventListener('touchmove', event => {
  if (event.cancelable) event.preventDefault();
}, { passive: false });
$('#pause').addEventListener('click', () => { paused = !paused; updateMotion(); });
$('#reset').addEventListener('click', () => { engine.reset(); toast(t('toast.reset')); });
qualitySelect.addEventListener('change', () => {
  preferredQuality = qualitySelect.value;
  currentQuality = preferredQuality === 'auto' ? initialQuality({ mobile: innerWidth <= 600, memory: navigator.deviceMemory ?? 8, cores: navigator.hardwareConcurrency ?? 4 }) : preferredQuality;
  engine?.setQuality(currentQuality); governor.reset(); updateTelemetry();
});
for (const id of ['about', 'contact']) {
  const opener = $('#' + id + '-open');
  opener.addEventListener('click', () => {
    opener.focus({ preventScroll: true });
    $('#' + id).showModal();
  });
}
$('#lang-toggle').addEventListener('click', () => setLanguage(currentLang() === 'zh' ? 'en' : 'zh', applyLanguage));
$('#lightweight').addEventListener('click', () => {
  rendererGeneration++;
  releasePendingContext();
  activateCanvas('status.lightweight');
  $('#retry').disabled = false;
  $('#retry').hidden = false;
  $('#about').close();
});
$('#about').addEventListener('click', event => {
  if (event.target !== $('#about')) return;
  const r = event.target.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) event.target.close();
});
$('#contact').addEventListener('click', event => {
  if (event.target !== $('#contact')) return;
  const r = event.target.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) event.target.close();
});
$('#shot').addEventListener('click', () => {
  const filename = `void-atlas-${scenes[scene].id}.png`;
  engine.render(elapsed, weights);
  $('#universe').toBlob(blob => {
    if (!blob) { toast(t('toast.frameUnavailable')); return; }
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = filename; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000); toast(t('toast.frameSaved'));
  }, 'image/png');
});
addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || $('#about').open || $('#contact').open || ['SELECT', 'INPUT', 'TEXTAREA'].includes(event.target.tagName)) return;
  if (['1', '2', '3'].includes(event.key)) { event.preventDefault(); setScene(Number(event.key) - 1); }
  else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); setScene(requestedScene + (event.key === 'ArrowRight' ? 1 : -1)); }
  else if (event.code === 'Space' && !['BUTTON', 'A'].includes(event.target.tagName)) { event.preventDefault(); paused = !paused; updateMotion(); }
  else if (engine && event.key.toLowerCase() === 'r') { engine.reset(); toast(t('toast.viewReset')); }
  else if (engine && ['+', '=', '-', '_'].includes(event.key)) { event.preventDefault(); engine.zoom(['+', '='].includes(event.key) ? 1.15 : 1 / 1.15); }
});
reduce.addEventListener('change', () => { if (reduce.matches) { paused = true; transition = 1; weights.splice(0, 3, ...target); if (engine) finishEntry(); } updateMotion(); });
addEventListener('resize', () => {
  if (!engine) { setScene(requestedScene, false); return; }
  const before = engine.count;
  engine.resize();
  if (engine.count !== before) updateTelemetry();
});
document.addEventListener('visibilitychange', () => { previous = 0; governor.reset(); });
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = previous ? (now - previous) / 1000 : 0;
  const dt = Math.min(rawDt, .1); previous = now;
  if (document.hidden || !engine) return;
  if (!paused && !entryStill.isConnected) elapsed += dt;
  if (transition < 1) {
    transition = Math.min(1, transition + dt / .95);
    const ease = transition * transition * (3 - 2 * transition);
    for (let i = 0; i < 3; i++) weights[i] = startWeights[i] + (target[i] - startWeights[i]) * ease;
  }
  engine.render(elapsed, weights, dt);
  if (engine.mode === 'webgl' && !paused && qualitySelect.value === 'auto') {
    const lower = governor.sample(rawDt, currentQuality);
    if (lower) { currentQuality = lower; engine.setQuality(lower); updateTelemetry(); toast(t('toast.detailAdjusted', { q: t(`quality.${lower}`) })); }
  }
}
setScene(scene, false); updateMotion(); requestAnimationFrame(frame);
