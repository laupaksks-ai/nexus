// Uso: node preview.js <seg1> <seg2> ... -> PNG reducidos en ./preview
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
(async () => {
  const out = path.resolve(__dirname, '../preview'); fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
  page.on('pageerror', e => { console.error('PAGEERROR', e); });
  await page.goto('file://' + path.resolve(__dirname, 'index.html'));
  await page.evaluate(() => window.ready);
  for (const s of process.argv.slice(2)) {
    const t0 = Date.now();
    await page.evaluate(f => window.renderFrame(f), Math.round(+s * 30));
    const ms = Date.now() - t0;
    await page.locator('canvas').screenshot({ path: path.join(out, `t${s}.png`) });
    console.log(s, ms + 'ms');
  }
  await browser.close();
})();
