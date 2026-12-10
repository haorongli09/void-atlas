import { test, expect } from '@playwright/test';

test('prototype respects reduced motion, paints interaction while paused, and follows preference changes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const fill = CanvasRenderingContext2D.prototype.fillRect;
    window.paints = 0;
    CanvasRenderingContext2D.prototype.fillRect = function (...args) {
      if (this.canvas.id === 'universe') window.paints++;
      return fill.apply(this, args);
    };
  });
  await page.goto('/prototype.html');
  const pause = page.locator('#pause');
  const paints = () => page.evaluate(() => window.paints);
  await expect(pause).toHaveText('RESUME');
  await expect.poll(paints).toBeGreaterThan(0);
  const first = await paints();
  await page.waitForTimeout(180);
  expect(await paints()).toBe(first);
  await page.locator('[data-scene="2"]').click();
  await expect.poll(paints).toBeGreaterThan(first);
  await pause.click();
  await expect(pause).toHaveText('PAUSE');
  const moving = await paints();
  await expect.poll(paints).toBeGreaterThan(moving);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(pause).toHaveText('RESUME');
});

test('prototype keeps the one-finger orbit until the finger is lifted', async ({ page, context, isMobile }) => {
  test.skip(!isMobile, 'Requires native touch dispatch.');
  await page.goto('/prototype.html');
  await page.locator('canvas').evaluate(canvas => {
    window.pointerLog = [];
    for (const type of ['pointermove', 'pointerup', 'pointercancel']) {
      canvas.addEventListener(type, e => window.pointerLog.push([e.type, e.clientX]));
    }
  });
  const session = await context.newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 230, y: 490 }] });
  for (let i = 1; i <= 8; i++) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 230 + i * 9, y: 490 + i * 7 }] });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const log = await page.evaluate(() => window.pointerLog);
  expect(log).toContainEqual(['pointermove', 302]);
  expect(log.at(-1)).toEqual(['pointerup', 302]);
});
