import { open, sleep, errors } from './lib.mjs';
const { browser, page, shot } = await open({ q: 'high' });
await page.evaluate(() => __sim(30)); await shot('menu');
await page.evaluate(() => { __game.start(true); __sim(60); }); await sleep(120); await shot('start');
// Полёт: бот летит вдоль улицы
await page.evaluate(() => {
  const g = __game, p = g.player; window.__fly = (sec, fn) => { let rel = 0; __key('forward', true); __sim(sec * 60, 1 / 60, (i) => { const s = p.state.name;
    if (s === 'ground') { __key('sprint', true); if (p.stateT > 0.35) __key('jump', true); } else __key('jump', false);
    if (s === 'air') { __key('sprint', false); rel -= 1 / 60; if (p.vel.y < -5 && rel <= 0) __key('web', true); }
    if (s === 'swing' && p.state.arc > 0.5 && p.vel.y > 3) { __key('web', false); rel = 0.3; }
    if (s === 'crawl') { __key('web', false); if (p.stateT > 0.3) __key('jump', true); }
    fn?.(i); }); };
  __fly(4.2);
});
const st = () => page.evaluate(() => { const g = __game, p = g.player; return `${p.state.name} v${p.speed.toFixed(1)} pos ${p.pos.toArray().map((v) => v.toFixed(0))} chain ${p.chain} T${p.web.rope.tension.toFixed(0)}`; });
console.log(await st()); await sleep(100); await shot('fly1');
await page.evaluate(() => __fly(2.3)); console.log(await st()); await sleep(100); await shot('fly2');
await page.evaluate(() => { __fly(3.1); }); console.log(await st()); await sleep(100); await shot('fly3');
// Улица с людьми
await page.evaluate(() => { const g = __game; for (const a of ['forward', 'web', 'sprint', 'jump']) __key(a, false); g.missions.stop(); const pl = g.missions.places, b = pl.block('old', 6), w = pl.walk(b, 0.05); g.player.teleport(w.x, 1.3, w.z, 1.57); g.cam.snap(g.player, 1.57); g.world.sky.hour = 16.5; __sim(420); g.cam.yaw = 1.45; g.cam.pitch = -0.08; __sim(40); });
await sleep(100); await shot('people');
// Бой
await page.evaluate(() => { const g = __game; g.missions.start(g.missions.story[1]); const s = g.missions.story[1].start; g.player.teleport(s.x - 6, 1.3, s.z, 1.57); g.cam.snap(g.player, 1.57); __sim(70); });
await sleep(100); await shot('fight0');
await page.evaluate(() => { const g = __game; window.__log = []; g.events.on('enemyDown', (e) => __log.push(e.type + ':' + e.method)); __sim(150, 1 / 60, (i) => { if (i % 14 === 0) { __key('attack', true); } if (i % 14 === 3) __key('attack', false); }); });
await sleep(100); await shot('fight1');
console.log('fight', await page.evaluate(() => { const g = __game; return JSON.stringify({ hp: g.player.hp, combo: g.combat.combo, focus: g.combat.focus, out: __log, foes: g.enemies.list.map((e) => `${e.type}/${e.state}/${e.hp.toFixed(0)}`) }); }));
await page.evaluate(() => { __sim(26, 1 / 60, (i) => { if (i === 2) __key('attack', true); if (i === 5) __key('attack', false); }); }); await sleep(80); await shot('fight2');
console.log('errors', errors.length, errors.slice(0, 5));
await browser.close();
