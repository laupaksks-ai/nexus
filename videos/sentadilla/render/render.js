// Uso: node render.js <inicio> <fin> <carpeta> [calidad]
// Renderiza los fotogramas [inicio, fin) del lienzo a JPEG 2160x3840.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
(async () => {
  const [a, b, out, q] = [+process.argv[2], +process.argv[3], process.argv[4], +(process.argv[5] || 0.93)];
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--disable-gpu-vsync'] });
  const page = await browser.newPage();
  page.on('pageerror', e => { console.error('PAGEERROR', e); process.exit(1); });
  page.on('console', m => console.log('console:', m.text()));
  await page.goto('file://' + path.resolve(__dirname, 'index.html'));
  await page.evaluate(() => window.ready);
  for (let f = a; f < b; f++) {
    const data = await page.evaluate(([f, q]) => { window.renderFrame(f); return document.getElementById('c').toDataURL('image/jpeg', q); }, [f, q]);
    fs.writeFileSync(path.join(out, `f${String(f).padStart(5, '0')}.jpg`), Buffer.from(data.split(',')[1], 'base64'));
    if (f % 60 === 0) console.log('frame', f);
  }
  await browser.close();
})();
