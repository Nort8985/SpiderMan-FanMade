import { createRequire } from 'node:module';
import fs from 'node:fs';
const pp = createRequire('/tmp/e2e/')('puppeteer-core');
export const puppeteer = pp.default ?? pp;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const errors = [];
export async function open({ url = 'http://127.0.0.1:5199/', w = 960, h = 540, touch = false, q = null, dpr = 1 } = {}) {
  const browser = await puppeteer.launch({ executablePath: '/tmp/chromium', headless: 'shell', protocolTimeout: 290000,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'],
    defaultViewport: { width: w, height: h, hasTouch: touch, isMobile: touch, deviceScaleFactor: dpr } });
  const page = await browser.newPage();
  page.on('console', (m) => { const t = m.text(); if (/\[vite\]|DevTools|GPU stall|GL Driver Message/.test(t)) return; if (m.type() === 'error' || m.type() === 'warn') errors.push(t); console.log(`[${m.type()}]`, t.slice(0, 1500)); });
  page.on('pageerror', (e) => { errors.push(e.message); console.log('[pageerror]', e.message, (e.stack || '').slice(0, 700)); });
  page.on('requestfailed', (r) => console.log('[reqfail]', r.url().slice(0, 120)));
  if (q) await page.evaluateOnNewDocument((q) => { const o = indexedDB.open('shelkopryad', 1); o.onupgradeneeded = () => o.result.createObjectStore('kv'); o.onsuccess = () => { const t = o.result.transaction('kv', 'readwrite'); if (!window.__qset) { window.__qset = 1; t.objectStore('kv').put({ graphics: { quality: q, dynamicResolution: false } }, 'settings'); } t.oncomplete = () => o.result.close(); }; }, q);
  const t0 = Date.now();
  await page.goto(url + (touch ? '?touch=1' : '?touch=0'), { waitUntil: 'load' });
  await page.waitForFunction(() => window.__game || document.body.innerText.includes('ОБОРВАЛАСЬ'), { timeout: 200000 });
  console.log('ready in', Date.now() - t0, 'ms');
  fs.mkdirSync('shots', { recursive: true });
  // Ручной ход времени: rAF останавливаем, кадры считаем сами.
  await page.evaluate(() => {
    const g = window.__game; cancelAnimationFrame(g.raf);
    window.__sim = (n, dt = 1 / 60, fn) => { for (let i = 0; i < n; i++) { fn?.(i); if (g.mode !== 'pause') g.simulate(dt); g.input.end(); } };
    window.__draw = () => { g.world.prerender(g.pipe.renderer, g.scene, true); g.pipe.render(g.scene, g.cam.camera); g.hud.mapT = 0; g.hud.frame(0.016); const i = g.pipe.renderer.info; return `calls ${i.render.calls} tris ${i.render.triangles} geo ${i.memory.geometries} tex ${i.memory.textures} prog ${i.programs?.length}`; };
    window.__key = (a, d) => (d ? g.input.press(a, 'bot') : g.input.release(a, 'bot'));
  });
  const shot = async (name) => { const s = await page.evaluate(() => window.__draw()); await page.screenshot({ path: `shots/${name}.jpg`, type: 'jpeg', quality: 86 }); console.log(name, s); };
  return { browser, page, shot };
}
