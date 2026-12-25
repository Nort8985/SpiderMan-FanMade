import { open, errors } from './lib.mjs';
const { browser, page, shot } = await open({ q: 'low' });
await page.evaluate(() => {
  const g = __game, p = g.player; g.start(true); __sim(20);
  window.__ends = []; g.events.on('missionEnd', (e) => __ends.push(`${e.title}:${e.success ? 'OK' : 'FAIL'}+${e.xp}`)); window.__outs = {}; g.events.on('enemyDown', (e) => { const k = e.type + ':' + e.method; __outs[k] = (__outs[k] ?? 0) + 1; });
  const tap = (a) => { __key(a, true); window.__rel = a; };
  // Универсальный бот: смотрит на текущий этап и действует через те же кнопки, что и игрок.
  window.__auto = (def, maxSec) => {
    g.missions.stop(); for (const e of g.enemies.list) e.despawn(); p.hp = p.mods.maxHp; p.teleport(def.start.x, def.start.y + 1.2, def.start.z); __sim(30); if (g.missions.offers.includes(def)) { if (!g.prompt) __sim(5); }
    g.missions.start(def); let t = 0, stage = ''; const log = []; const T = p.pos.clone();
    const face = (q) => { g.cam.yaw = Math.atan2(q.x - p.pos.x, q.z - p.pos.z); const d = Math.hypot(q.x - p.pos.x, q.z - p.pos.z); g.cam.pitch = Math.max(-1, Math.min(0.6, Math.atan2(q.y - p.pos.y - 0.4, d + 3))); };
    let minHp = 999, deaths = 0; const off = g.events.on('playerDown', () => deaths++);
    __sim(maxSec * 60, 1 / 60, (i) => {
      const a = g.missions.active; if (!a) return; t = i / 60; if (window.__rel) { __key(window.__rel, false); window.__rel = null; }
      const s = a.stages[a.i], n = s.constructor.name; if (n !== stage) { stage = n; log.push(`${n}@${t.toFixed(0)}s`); } minHp = Math.min(minHp, p.hp);
      const foes = g.enemies.list.filter((e) => e.active && !e.out);
      if (n === 'LearnStage') { p.flags.add(s.steps[s.i]?.flag); return; }
      if (n === 'ReachStage') { if (i % 40 === 0) p.teleport(s.pos.x, s.pos.y + 1.2, s.pos.z); return; }
      if (n === 'RingsStage') { const q = s.pts[s.i]; if (q && i % 20 === 0) { p.teleport(q.x, q.y, q.z); } return; }
      if (n === 'RescueStage') { if (g.prompt && i % 10 === 0) return tap('interact'); if (i % 30 === 0) { const q = s.held ? s.safe : s.civs.find((c) => !c.safe)?.c; if (q) p.teleport(q.x + 0.5, q.y + 1.1, q.z); } return; }
      if (n === 'SearchStage') { if (g.prompt && i % 10 === 0) return tap('interact'); if (i % 40 === 0 && s.hot.length) { const q = s.spots[s.hot[0]]; p.teleport(q.x, q.y + 1.2, q.z); } return; }
      if (n === 'ChaseStage' && !s.halted) { const c = s.car; if (i % 25 === 0) { p.teleport(c.x - Math.sin(c.yaw) * 9, c.y + 5, c.z - Math.cos(c.yaw) * 9); p.vel.set(Math.sin(c.yaw) * c.v, 2, Math.cos(c.yaw) * c.v); } face({ x: c.x, y: c.y, z: c.z }); if (i % 25 === 12) tap('special'); return; }
      if (foes.length) { const e = foes.sort((x, y) => x.pos.distanceTo(p.pos) - y.pos.distanceTo(p.pos))[0]; const d = e.pos.distanceTo(p.pos); face(e.pos); g.input.setStick(0, d > 3 ? 1 : 0.2); if (d > 40 && i % 60 === 0) p.teleport(e.pos.x + 4, e.pos.y + 1, e.pos.z);
        const th = foes.find((q) => q.state === 'windup' && q.pos.distanceTo(p.pos) < q.spec.reach + 1.5); if (th && th.heavy && th.windLeft < 0.18) return tap('dodge'); if (g.combat.canFinish() && i % 6 === 0) return tap('interact'); if (i % 90 === 45 && g.web.silk > 2) return tap('special'); if (i % 9 === 0 && d < 9) tap('attack'); } else g.input.setStick(0, 0);
    });
    off(); g.input.setStick(0, 0); for (const k of ['attack', 'special', 'dodge', 'interact']) __key(k, false);
    return `${def.id} ${def.title} -> ${g.missions.active ? 'STUCK in ' + stage + ' ' + g.missions.tracker()?.detail : 'done'} t=${t.toFixed(0)}s minHp=${minHp.toFixed(0)} deaths=${deaths} [${log.join(' ')}] lvl ${g.progress.profile.level}`;
  };
});
for (let i = 0; i < 7; i++) { const t0 = Date.now(); console.log(await page.evaluate((i) => __auto(__game.missions.story[i], i === 6 ? 240 : 170), i), `(${Date.now() - t0}ms)`); }
for (let k = 0; k < 7; k++) console.log(await page.evaluate((k) => { const g = __game; const d = g.missions.side[k % g.missions.side.length]; return __auto(d, 150); }, k));
console.log(await page.evaluate(() => JSON.stringify({ ends: __ends, outs: __outs, story: __game.progress.profile.story, side: __game.progress.profile.side, points: __game.progress.profile.points, actors: __game.crowd.actors.length, runner: !!__game.traffic.runner, cars: __game.traffic.cars.length, foes: __game.enemies.list.length })));
console.log('errors', errors.length, errors.slice(0, 5));
await browser.close();
