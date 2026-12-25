import { Vector3 } from 'three';
import { makeSim } from './simkit';
import { RNG, wrapAngle } from '../game/core/math';
const s = await makeSim(); const { p, input, view, plan } = s;
// --- 1. Полёт по улицам: бот держит W, цепляется на спуске, отпускает на взлёте, меняет улицы
const run = (assist: number, secs: number, seed: number) => {
  s.settings.controls.swingAssist = assist; const r = new RNG(seed);
  const X = plan.roadsX, Z = plan.roadsZ;
  let gx = 5, gz = 1; p.teleport(X[gx].c, 60, Z[gz].c, 0); p.vel.set(0, -5, 14); p.pos.y = 60;
  let tx = gx, tz = gz + 2; let attaches = 0, inWall = 0, maxA = 0, maxAFree = 0, ground = 0, sum = 0, n = 0, max = 0, minY = 999, swingT = 0, airT = 0, spikes = 0; const st: Record<string, number> = {};
  const off = s.events.on('webAttach', () => attaches++); const v0 = new Vector3(); let release = 0;
  const speeds: number[] = [];
  for (let f = 0; f < secs * 60; f++) {
    const dx = X[tx].c - p.pos.x, dz = Z[tz].c - p.pos.z;
    if (Math.hypot(dx, dz) < 34) { const o: [number, number][] = [[tx + 1, tz], [tx - 1, tz], [tx, tz + 1], [tx, tz - 1], [tx, tz + 2], [tx, tz - 2]]; const ok = o.filter(([a, b]) => a >= 4 && a <= 6 && b >= 1 && b <= 7 && !(a === gx && b === gz)); gx = tx; gz = tz; [tx, tz] = r.pick(ok); }
    const want = Math.atan2(X[tx].c - p.pos.x, Z[tz].c - p.pos.z); const cur = Math.atan2(view.flat.x, view.flat.z);
    view.set(cur + Math.max(-0.05, Math.min(0.05, wrapAngle(want - cur))), 0.05); input.moveY = 1;
    const name = p.state.name; st[name] = (st[name] ?? 0) + 1;
    if (name === 'air') { if (!input.held('web') && p.vel.y < -3 && release <= 0) input.set('web', true); release -= 1 / 60; }
    if (name === 'swing') { const sw = p.state as unknown as { arc: number }; if (sw.arc > 0.62 && p.vel.y > 3) { input.set('web', false); release = 0.35; } if (p.stateT > 4) { input.set('web', false); release = .2; } }
    if (name === 'ground' && p.stateT > 0.3) { ground++; input.set('web', false); if (p.stateT > 0.4) input.set('web', true); }
    if (name === 'crawl' || name === 'wallrun') { input.set('web', false); if (p.stateT > 0.3) input.tap('jump'); }
    v0.copy(p.vel); s.step();
    const a = v0.distanceTo(p.vel) * 60; if (p.state.name === 'swing' && name === 'swing') { maxA = Math.max(maxA, p.web.rope.tension); if (a > 140) spikes++; }
    if (name === 'air' && p.state.name === 'air' && p.mover.count === 0) maxAFree = Math.max(maxAFree, a);
    if (s.inside(p.pos)) inWall++;
    if (name === 'swing') swingT++; if (name === 'air') airT++;
    sum += p.speed; n++; max = Math.max(max, p.speed); minY = Math.min(minY, p.pos.y); if (f % 30 === 0) speeds.push(p.speed);
  }
  off();
  console.log(`assist=${assist} avg ${(sum / n).toFixed(1)} m/s max ${max.toFixed(1)} minY ${minY.toFixed(1)} attaches ${attaches} inWall ${inWall} tensionMax ${maxA.toFixed(0)} airAccMax ${maxAFree.toFixed(0)} spikes>14g ${spikes} groundFrames ${ground} states ${JSON.stringify(st)}`);
};
run(0.75, 90, 1); run(0.75, 90, 2); run(0, 90, 1); run(1, 90, 4);
// --- 2. Чистый маятник: сохранение энергии без ввода
{
  s.settings.controls.swingAssist = 0; input.moveY = 0; input.set('web', false); s.step();
  p.teleport(plan.roadsX[5].c, 70, plan.roadsZ[4].c - 30, 0); view.set(0, 0.2); p.vel.set(0, 0, 12); input.set('web', true);
  for (let i = 0; i < 90 && p.state.name !== 'swing'; i++) s.step();
  const e = () => 0.5 * p.vel.lengthSq() + 23 * 0.98 * p.pos.y; let e0 = 0; const log: string[] = [];
  for (let i = 0; i < 360 && p.state.name === 'swing'; i++) { s.step(); if (i === 40) e0 = e(); if (i > 40 && i % 40 === 0) log.push(`${(e() / e0 * 100).toFixed(1)}%/v${p.speed.toFixed(0)}/y${p.pos.y.toFixed(0)}/st${p.web.rope.stretch.toFixed(2)}`); }
  console.log('energy', p.state.name, log.join(' ')); input.set('web', false); s.step();
}
