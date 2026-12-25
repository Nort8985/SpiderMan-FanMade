import { createRequire } from 'node:module';
import fs from 'node:fs';
const puppeteer = createRequire('/tmp/e2e/')('puppeteer-core');
const [,, q='high', views='0,1,2,3'] = process.argv;
const browser = await (puppeteer.default ?? puppeteer).launch({ executablePath: '/tmp/chromium', headless: 'shell', protocolTimeout: 280000,
  args: ['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--mute-audio'],
  defaultViewport: { width: 960, height: 540 } });
const page = await browser.newPage();
page.on('console', m => { const t = m.text(); if (!/\[vite\]|DevTools/.test(t)) console.log(`[${m.type()}]`, t.slice(0, 1800)); });
page.on('pageerror', e => console.log('[pageerror]', e.message, (e.stack||'').slice(0,500)));
await page.goto(`http://127.0.0.1:5199/city.html?q=${q}`, { waitUntil: 'load' });
try { await page.waitForFunction(() => document.title === 'ready', { timeout: 120000 }); } catch { console.log('TIMEOUT'); await browser.close(); process.exit(1); }
const R = await page.evaluate(() => window.__roads);
const V = [
  ['street', R.x[5]-3, 2.4, R.z[4]+20, R.x[5]+3, 14, R.z[2], 9.5, 'clear'],
  ['roof', R.x[5]+22, 74, R.z[5]+30, R.lm.x, 90, R.lm.z, 17.6, 'clear'],
  ['bird', -330, 210, 330, 0, 30, -60, 11, 'clouds'],
  ['night', R.x[6]-4, 9, R.z[5]-6, R.x[6]+4, 20, R.z[2], 22, 'clear'],
  ['park', R.park.x0+10, 12, R.park.z1-6, (R.park.x0+R.park.x1)/2, 9, (R.park.z0+R.park.z1)/2, 16, 'clear'],
  ['river', R.river.x0-6, 14, R.bridges[1].z+90, R.river.x1, 10, R.bridges[1].z-40, 18.9, 'clouds'],
  ['wall', R.x[5]-10.6, 26, R.z[4]+30, R.x[5]-13, 27, R.z[4]+10, 15, 'clear'],
  ['rain', R.x[4]-4, 3, R.z[6]+20, R.x[4], 8, R.z[4], 14, 'rain'],
];
fs.mkdirSync('shots', { recursive: true });
for (const i of views.split(',').map(Number)) {
  const [n, ...a] = V[i];
  const r = await page.evaluate((a) => window.__view(...a), a);
  await page.screenshot({ path: `shots/${n}.jpg`, type: 'jpeg', quality: 88 });
  console.log(n, r);
}
await browser.close();
