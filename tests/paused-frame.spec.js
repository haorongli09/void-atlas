import { test, expect } from '@playwright/test';

const settle = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));

test('one reset restores the displayed paused pixels without another scene draw', async ({ page, context, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    window.drawsSinceReset = null;
    for (const name of ['drawElements', 'drawArrays']) {
      const draw = proto[name];
      proto[name] = function (...args) {
        if (window.drawsSinceReset !== null) window.drawsSinceReset++;
        return draw.apply(this, args);
      };
    }
    const observeReset = event => {
      if (event.key?.toLowerCase() === 'r' || event.target.closest?.('#reset')) window.drawsSinceReset = 0;
    };
    addEventListener('keydown', observeReset, true);
    addEventListener('click', observeReset, true);
  });
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-renderer', 'webgl');
  await page.locator('#quality').selectOption('balanced');
  const canvas = page.locator('#universe');
  const finger = isMobile ? await context.newCDPSession(page) : null;
  for (const scene of ['Spiral Galaxy', 'Event Horizon', 'Cosmic Nebula']) {
    await page.getByRole('button', { name: new RegExp(scene) }).click();
    await settle(page);
    await canvas.evaluate(c => { window.beforeOrbit = c.toDataURL(); });
    if (finger) {
      await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 225, y: 400 }] });
      await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 325, y: 368 }] });
      await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.mouse.move(970, 440); await page.mouse.down();
      await page.mouse.move(1200, 370, { steps: 4 }); await page.mouse.up();
    }
    await expect.poll(() => canvas.evaluate(c => c.toDataURL() !== window.beforeOrbit)).toBe(true);
    if (finger) await page.locator('#reset').tap();
    else await page.keyboard.press('r');
    await settle(page);
    expect(await canvas.evaluate(c => c.toDataURL() === window.beforeOrbit)).toBe(true);
    expect(await page.evaluate(() => window.drawsSinceReset)).toBe(0);
  }
  await finger?.detach();
});
