import { test, expect } from '@playwright/test';

test('the default entry draws directly in WebGL, including after a slow renderer download', async ({ page }) => {
  await page.addInitScript(() => {
    window.artworkContexts = [];
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      const context = get.call(this, type, ...args);
      if (this.id === 'universe' && context) window.artworkContexts.push(type);
      return context;
    };
  });
  let release, requested;
  const gate = new Promise(resolve => { release = resolve; });
  const fetching = new Promise(resolve => { requested = resolve; });
  await page.route(/\/(?:src|assets)\/webgl-renderer(?:-[\w-]+)?\.js(?:\?.*)?$/, async route => {
    requested(); await gate; await route.continue();
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await fetching;
  try {
    expect(await page.evaluate(() => window.artworkContexts)).not.toContain('2d');
    await expect(page.locator('#shot')).toBeDisabled();
    await expect(page.locator('#reset')).toBeDisabled();
    const still = page.locator('#entry-still');
    await expect(still).toBeVisible();
    await expect(still).toHaveAttribute('src', /galaxy-/);
    await page.keyboard.press('3');
    await page.keyboard.press('r');
    await page.keyboard.press('+');
    await page.locator('#quality').selectOption('balanced');
    await expect(page.locator('body')).toHaveAttribute('data-scene', 'nebula');
    await expect(still).toHaveAttribute('src', /nebula-/);
    await expect(still).toBeVisible();
  } finally {
    release();
  }
  await expect(page.locator('body')).toHaveAttribute('data-renderer', 'webgl');
  await expect(page.locator('#entry-still')).toHaveCount(0);
  await expect(page.locator('#shot')).toBeEnabled();
  await expect(page.locator('#reset')).toBeEnabled();
  await expect(page.locator('body')).toHaveAttribute('data-quality', 'balanced');
  await expect(page.locator('body')).toHaveAttribute('data-paused', 'true');
  expect(await page.evaluate(() => [...new Set(window.artworkContexts)])).toEqual(['webgl2']);
  expect(errors).toEqual([]);
});
