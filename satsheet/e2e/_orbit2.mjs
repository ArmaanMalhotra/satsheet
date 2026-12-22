import { chromium } from '@playwright/test';
const S = '/private/tmp/claude-501/s/082561129034/scratchpad/';
const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
await page.goto('http://localhost:5199/');
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('satsheet.bannerDismissed','1'); });
await page.goto('http://localhost:5199/#/orbit'); await page.reload(); await page.waitForTimeout(2000);
for (const t of ['chicago', 'nairobi', 'são']) {
  await page.getByTestId('targets-card').getByRole('button', { name: /Presets/ }).click();
  await page.getByTestId(`target-preset-${t}`).click();
}
await page.waitForTimeout(2500);
await page.getByTestId('target-row').first().locator('.orb-caret').click();
await page.getByTestId('altitude-trade-run').click();
await page.getByTestId('altitude-trade-chart').waitFor({ timeout: 60000 });
await page.waitForTimeout(300);
await page.getByTestId('altitude-trade-chart').hover({ position: { x: 300, y: 80 } });
await page.waitForTimeout(300);
await page.getByTestId('altitude-trade').screenshot({ path: S + 'trade-crop.png' });
await page.getByTestId('targets-card').screenshot({ path: S + 'targets-crop.png' });
await page.getByTestId('ground-track').screenshot({ path: S + 'map-crop.png' });
// tall viewport for a "full page" capture of the scroll container
const h = await page.evaluate(() => document.getElementById('main').scrollHeight + 80);
await page.setViewportSize({ width: 1440, height: Math.min(h, 6000) });
await page.waitForTimeout(500);
await page.screenshot({ path: 'e2e/screenshots/orbit-targets-trade-1440x900.png' });
console.log('errs', errs);
await b.close();
