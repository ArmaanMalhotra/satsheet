// Screenshot helper: node e2e/shots.mjs [page ...] [--w=1440 --h=900 --dark --prefix=x]
// Requires the dev server on :5199.
import { chromium } from '@playwright/test';
const args = process.argv.slice(2);
const opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? '1']; }));
const pages = args.filter((a) => !a.startsWith('--'));
const all = ['overview', 'tree', 'power', 'orbit', 'links', 'data', 'requirements', 'parameters', 'validation', 'export'];
const w = Number(opt.w ?? 1440), h = Number(opt.h ?? 900);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://localhost:5199/');
await page.evaluate((o) => { localStorage.clear(); if (o.keepBanner !== '1') localStorage.setItem('satsheet.bannerDismissed', '1'); if (o.dark) localStorage.setItem('satsheet.theme', 'dark'); if (o.sample) localStorage.setItem('satsheet.wantSample', o.sample); }, opt);
await page.reload();
if (opt.sample) { await page.click('[data-testid=file-menu]'); await page.click(`[data-testid=menu-sample-${opt.sample}]`); }
await page.waitForTimeout(1500);
for (const p of pages.length ? pages : all) {
  await page.evaluate((p) => (location.hash = '#/' + p), p);
  await page.waitForTimeout(Number(opt.wait ?? 900));
  const file = `e2e/screenshots/${opt.prefix ? opt.prefix + '-' : ''}${p}-${w}x${h}${opt.dark ? '-dark' : ''}.png`;
  await page.screenshot({ path: file, fullPage: opt.full === '1' });
  console.log('saved', file);
}
if (errors.length) console.log('ERRORS:\n' + [...new Set(errors)].join('\n'));
await browser.close();
