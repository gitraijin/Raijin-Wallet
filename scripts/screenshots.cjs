// Screenshots of the demo build (made-up data, see src/lib/demo.ts) at phone
// size, for the website and Zapstore:
//
//   EXPO_PUBLIC_DEMO=1 npx expo export --platform web --output-dir dist/demo-web
//   for r in home receive send settings nodes; do mkdir -p dist/demo-web/$r && cp dist/demo-web/index.html dist/demo-web/$r/; done
//   (cd dist/demo-web && python3 -m http.server 8768 --bind 127.0.0.1) &
//   PUPPETEER_CORE=/path/to/node_modules/puppeteer-core node scripts/screenshots.cjs dist/shots
//
// Needs Chromium at /usr/bin/chromium-browser.
const puppeteer = require(process.env.PUPPETEER_CORE || 'puppeteer-core');
const BASE = 'http://127.0.0.1:8768';
const OUT = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function page(b, style, theme) {
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await p.evaluateOnNewDocument((style, theme) => {
    localStorage.setItem('raijin.theme.v2', JSON.stringify({ mode: 'manual', name: theme, dark: theme, light: 'paper', accent: null, darkFrom: 20, darkUntil: 7, uiStyle: style }));
    localStorage.setItem('raijin.prefs.v1', JSON.stringify({ unit: 'sat', fiat: 'eur', lang: 'en' }));
  }, style, theme);
  return p;
}
async function clickText(p, text) {
  const ok = await p.evaluate((text) => {
    const els = [...document.querySelectorAll('div,span')].filter((e) => e.textContent.trim() === text);
    const el = els[els.length - 1];
    if (!el) return false;
    el.click();
    return true;
  }, text);
  if (!ok) throw new Error('not found: ' + text);
}
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', args: ['--no-sandbox'] });
  const shots = [];
  const shot = async (p, name) => { await sleep(1200); await p.screenshot({ path: `${OUT}/${name}.png` }); shots.push(name); };
  for (const [style, theme] of [['kumo', 'nostr'], ['fujin', 'nostr'], ['terminal', 'terminal']]) {
    const p = await page(b, style, theme);
    await p.goto(BASE + '/', { waitUntil: 'networkidle0' });
    await sleep(2500);
    await shot(p, `${style}-home`);
    if (style === 'kumo') {
      await p.click('[aria-label="Open menu"]'); await shot(p, 'kumo-menu');
      await p.goto(BASE + '/nodes', { waitUntil: 'networkidle0' }); await sleep(1500); await shot(p, 'kumo-nodes');
      await p.goto(BASE + '/settings', { waitUntil: 'networkidle0' }); await sleep(1500);
      await clickText(p, 'Theme'); await sleep(800); await shot(p, 'kumo-settings-theme');
      const uri = encodeURIComponent('bitcoin:bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh?amount=0.0007999&pj=https://pay.example.com/pj');
      await p.goto(BASE + '/send?value=' + uri, { waitUntil: 'networkidle0' }); await sleep(2500);
      await clickText(p, 'Review'); await sleep(1500); await shot(p, 'kumo-send-confirm');
      const hold = await p.evaluateHandle(() => [...document.querySelectorAll('div')].filter((e) => e.textContent.trim() === 'Send now').pop());
      const box = await hold.asElement().boundingBox();
      await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await p.mouse.down(); await sleep(2600); await p.mouse.up();
      await sleep(2500); await shot(p, 'kumo-payjoin');
      await p.goto(BASE + '/receive', { waitUntil: 'networkidle0' }); await sleep(1500);
      await clickText(p, '₿ On-chain'); await shot(p, 'kumo-receive-address');
      await clickText(p, 'Silent payment'); await shot(p, 'kumo-receive-sp');
    }
    await p.close();
  }
  console.log(shots.join(' '));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
