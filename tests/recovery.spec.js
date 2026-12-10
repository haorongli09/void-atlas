import { test, expect } from '@playwright/test';

const rendererURL = /\/(?:src|assets)\/webgl-renderer(?:-[\w-]+)?\.js(?:\?.*)?$/;

async function holdRenderer(page) {
  let release, intercepted;
  const gate = new Promise(resolve => { release = resolve; });
  const arrived = new Promise(resolve => { intercepted = resolve; });
  await page.route(rendererURL, async route => {
    intercepted();
    if (await gate) await route.continue();
    else await route.abort('failed');
  }, { times: 1 });
  await page.goto('/#nebula', { waitUntil: 'domcontentloaded' });
  await arrived;
  return release;
}

for (const entry of [
  { url: '/?renderer=canvas#horizon', count: '#telemetry', wide: '3,800', narrow: '1,800' },
  { url: '/prototype.html', count: '#count', wide: '5,700', narrow: '2,100' },
]) {
  test('Canvas updates its particle count across orientation changes at ' + entry.url, async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto(entry.url);
    const count = page.locator(entry.count);
    await expect(count).toContainText(entry.wide);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(count).toContainText(entry.narrow);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(count).toContainText(entry.wide);
  });
}

test('a failed retired download preserves explicit lightweight mode and the retry control', async ({ page }) => {
  const release = await holdRenderer(page);
  await page.locator('#about-open').click();
  await page.locator('#lightweight').click();
  const usableBeforeCompletion = await page.locator('#retry').isEnabled();
  const failed = page.waitForEvent('requestfailed', request => rendererURL.test(request.url()));
  release(false);
  await failed;
  await page.waitForLoadState('networkidle');
  expect(usableBeforeCompletion).toBe(true);
  await expect(page.locator('#render-status')).toHaveText('Lightweight edition');
  await expect(page.locator('#retry')).toBeEnabled();
});

test('unsupported WebGL keeps Canvas usable without starting the volume worker', async ({ page }) => {
  let workers = 0;
  page.on('worker', () => { workers++; });
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === 'webgl2' ? null : getContext.call(this, type, ...args);
    };
  });
  await page.goto('/#nebula');
  await expect(page.locator('#render-status')).toContainText('WebGL is unavailable');
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'nebula');
  expect(workers).toBe(0);
});

test('selecting lightweight releases a WebGL context held during volume preparation', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      const result = getContext.call(this, type, ...args);
      if (type === 'webgl2' && result) window.pendingTestContext = result;
      return result;
    };
  });
  let release, requested;
  const gate = new Promise(resolve => { release = resolve; });
  const waiting = new Promise(resolve => { requested = resolve; });
  await page.route('**/*scene-data-worker*', async route => { requested(); await gate; await route.continue(); });
  await page.goto('/');
  await waiting;
  try {
    await page.locator('#about-open').click();
    await page.locator('#lightweight').click();
    expect(await page.evaluate(() => !window.pendingTestContext || window.pendingTestContext.isContextLost())).toBe(true);
    await expect(page.locator('#retry')).toBeEnabled();
  } finally {
    release();
  }
});

test('the focused artwork survives renderer changes and a keyboard retry', async ({ page }) => {
  const release = await holdRenderer(page);
  await page.locator('#universe').focus();
  release(true);
  await expect(page.locator('body')).toHaveAttribute('data-renderer', 'webgl');
  await expect(page.locator('#universe')).toBeFocused();
  await page.locator('#universe').evaluate(c => c.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await expect(page.locator('body')).toHaveAttribute('data-renderer', 'canvas');
  await expect(page.locator('#universe')).toBeFocused();
  await page.locator('#retry').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-renderer', 'webgl');
  await expect(page.locator('#universe')).toBeFocused();
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'nebula');
});

test('the compact landscape controls leave the scene description readable', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto('/?renderer=canvas');
  const description = await page.locator('#description').boundingBox();
  const pause = await page.locator('#pause').boundingBox();
  const overlaps = description.x < pause.x + pause.width && description.x + description.width > pause.x
    && description.y < pause.y + pause.height && description.y + description.height > pause.y;
  expect(overlaps).toBe(false);
});

test('the short landscape prototype keeps each scene description above the chapters', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto('/prototype.html');
  for (const chapter of await page.locator('.chapter').all()) {
    await chapter.click();
    const description = await page.locator('#desc').boundingBox();
    const navigation = await page.locator('.chapters').boundingBox();
    expect(description.y + description.height).toBeLessThan(navigation.y);
  }
});

test('the prototype tab icon loads when the HTML is the only available file', async ({ page }) => {
  await page.route('**/favicon.svg', route => route.abort());
  await page.goto('/prototype.html');
  const size = await page.locator('link[rel="icon"]').evaluate(async link => {
    const image = new Image();
    image.src = link.href;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  });
  expect(size).toEqual([100, 100]);
});

test('prototype export paints a scene selected in the same frame', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/prototype.html');
  const captured = await page.evaluate(async () => {
    const canvas = document.querySelector('#universe');
    const afterPaint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await afterPaint();
    const previous = canvas.toDataURL();
    let exported;
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { exported = this.href; };
    try {
      document.querySelector('.chapter[data-scene="1"]').click();
      document.querySelector('#shot').click();
    } finally {
      HTMLAnchorElement.prototype.click = click;
    }
    await afterPaint();
    const current = canvas.toDataURL();
    return { sceneChanged: previous !== current, matchesCurrent: exported === current };
  });
  expect(captured).toEqual({ sceneChanged: true, matchesCurrent: true });
});
