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

async function holdResource(page, url) {
  let resume, requested;
  const gate = new Promise(resolve => { resume = resolve; });
  const seen = new Promise(resolve => { requested = resolve; });
  await page.route(url, async route => { requested(); await gate; await route.continue(); });
  return { seen, resume };
}

test('cold entry presents the title only with its decoded artwork', async ({ page }) => {
  const image = await holdResource(page, /\/galaxy-[\w-]+\.webp$/);
  const renderer = await holdResource(page, /\/webgl-renderer-[\w-]+\.js$/);
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await image.seen;
    await expect(page.locator('#story')).toBeHidden();
    await expect(page.locator('#entry-still')).toBeHidden();
    image.resume();
    await expect(page.locator('#entry-still')).toBeVisible();
    await expect(page.locator('#headline')).toContainText('infinity');
    await expect(page.locator('#story')).toBeVisible();
  } finally { image.resume(); renderer.resume(); }
  await expect(page.locator('body')).toHaveAttribute('data-renderer', 'webgl');
});

test('rapid requests keep the displayed title and still together until the latest choice decodes', async ({ page }) => {
  const renderer = await holdResource(page, /\/webgl-renderer-[\w-]+\.js$/);
  const horizon = await holdResource(page, /\/horizon-[\w-]+\.webp$/);
  const nebula = await holdResource(page, /\/nebula-[\w-]+\.webp$/);
  const still = page.locator('#entry-still'), title = page.locator('#headline');
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(still).toBeVisible();
    await page.keyboard.press('2');
    await horizon.seen;
    await expect(still).toHaveAttribute('src', /galaxy-/);
    await expect(title).toContainText('infinity');
    await page.keyboard.press('ArrowRight');
    await nebula.seen;
    horizon.resume();
    await expect(page).toHaveURL(/#nebula$/);
    await expect(still).toBeVisible();
    await expect(still).toHaveAttribute('src', /galaxy-/);
    await expect(page.locator('.chapter[aria-pressed=true]')).toContainText('Galaxy');
    nebula.resume();
    await expect(still).toHaveAttribute('src', /nebula-/);
    await expect(title).toContainText('beginnings');
    await expect(page.locator('.chapter[aria-pressed=true]')).toContainText('Nebula');
  } finally { horizon.resume(); nebula.resume(); renderer.resume(); }
  await expect(page.locator('body')).toHaveAttribute('data-renderer', 'webgl');
});

test('a missing requested still keeps the current scene until the live edition can present the request', async ({ page }) => {
  const renderer = await holdResource(page, /\/webgl-renderer-[\w-]+\.js$/);
  await page.route(/\/nebula-[\w-]+\.webp$/, route => route.abort());
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#entry-still')).toBeVisible();
    await page.keyboard.press('3');
    await expect(page.locator('#entry-still')).toHaveAttribute('src', /galaxy-/);
    await expect(page.locator('#headline')).toContainText('infinity');
  } finally { renderer.resume(); }
  await expect(page.locator('#entry-still')).toHaveCount(0);
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'nebula');
  await expect(page.locator('#headline')).toContainText('beginnings');
});
