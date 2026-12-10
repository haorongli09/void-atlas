import { test, expect } from '@playwright/test';

test('keyboard skip moves focus to the selected chapter without navigating', async ({ page }) => {
  for (const search of ['', '?renderer=canvas']) {
    await page.goto('/' + search + '#nebula');
    await expect(page.locator('body')).toHaveAttribute('data-renderer', search ? 'canvas' : 'webgl');
    await page.keyboard.press('Tab');
    await expect(page.locator('.skip-link')).toBeFocused();
    const historySize = await page.evaluate(() => history.length);
    await page.keyboard.press('Enter');
    await expect(page.locator('.chapter[data-scene="2"]')).toBeFocused();
    await expect(page).toHaveURL(/#nebula$/);
    expect(await page.evaluate(() => history.length)).toBe(historySize);
  }
});

test('Canvas shows Light and restoring WebGL restores the previous quality selection', async ({ page }) => {
  await page.goto('/?renderer=canvas#horizon');
  const select = page.locator('#quality');
  for (const preference of ['auto', 'high']) {
    await expect(select).toBeDisabled();
    await expect(select).toHaveValue('low');
    await expect(page.locator('body')).toHaveAttribute('data-quality', 'low');
    await page.locator('#retry').click();
    await expect(select).toBeEnabled();
    await expect(select).toHaveValue('auto');
    await select.selectOption(preference);
    await page.locator('#about-open').click();
    await page.locator('#lightweight').click();
  }
  await expect(select).toHaveValue('low');
  await page.locator('#retry').click();
  await expect(select).toHaveValue('high');
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'horizon');
});

test('an export keeps its capture name when the user changes scenes during encoding', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?renderer=canvas#horizon');
  await page.locator('#universe').evaluate(canvas => {
    const encode = canvas.toBlob.bind(canvas);
    canvas.toBlob = (callback, ...args) => encode(blob => { window.finishExport = () => callback(blob); }, ...args);
  });
  await page.locator('#shot').click();
  await page.keyboard.press('3');
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'nebula');
  await page.waitForFunction(() => typeof window.finishExport === 'function');
  const download = page.waitForEvent('download');
  await page.evaluate(() => window.finishExport());
  expect((await download).suggestedFilename()).toBe('void-atlas-horizon.png');
});

test('language changes preserve the paused artwork and localize every quality tier', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('void-atlas-lang', 'zh'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#nebula');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('body')).toHaveAttribute('data-renderer', 'webgl');
  await page.locator('#quality').selectOption('low');
  await expect(page.locator('#telemetry')).toContainText('WebGL / Light / 18,000');
  await page.locator('#universe').focus();
  await page.keyboard.press('+');
  await page.evaluate(() => new Promise(resolve => {
    let n = 0; const tick = () => ++n >= 100 ? resolve() : requestAnimationFrame(tick); requestAnimationFrame(tick);
  }));
  await page.evaluate(() => { window.originalCanvas = document.querySelector('#universe'); window.originalFrame = window.originalCanvas.toDataURL(); });
  await page.locator('#lang-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('#telemetry')).toContainText('WebGL / 轻量 / 18,000');
  expect(await page.evaluate(() => document.querySelector('#universe') === window.originalCanvas && window.originalCanvas.toDataURL() === window.originalFrame)).toBe(true);
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'nebula');
  for (const [tier, label] of [['balanced', '均衡'], ['high', '高']]) {
    await page.locator('#quality').selectOption(tier);
    await expect(page.locator('#telemetry')).toContainText('WebGL / ' + label + ' /');
  }
  await page.locator('#lang-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#telemetry')).toContainText('WebGL / High / 76,000');
  await page.locator('#lang-toggle').click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'nebula');
});

test('Field Notes and Contact remain reachable in both languages on narrow screens', async ({ page }) => {
  await page.goto('/?renderer=canvas');
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const lang of ['en', 'zh-CN']) {
      if (await page.locator('html').getAttribute('lang') !== lang) await page.locator('#lang-toggle').click();
      const buttons = page.locator('.masthead button');
      let previousRight = 0;
      for (const button of await buttons.all()) {
        await expect(button).toBeVisible();
        const box = await button.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(previousRight);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        previousRight = box.x + box.width;
      }
      await page.locator('#about-open').click();
      await expect(page.locator('#about')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('#about-open')).toBeFocused();
      await page.locator('#contact-open').click();
      await expect(page.locator('#contact')).toBeVisible();
      await expect(page.locator('#contact a[href^="mailto:"]')).toHaveCount(2);
      const wechat = page.locator('#contact .contact-row').filter({ hasText: lang === 'en' ? 'WeChat' : '微信' });
      await expect(wechat).toContainText('haorongli09');
      await expect(wechat).toBeInViewport();
      await page.keyboard.press('Escape');
      await expect(page.locator('#contact-open')).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
});
