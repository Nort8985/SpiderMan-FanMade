import { makeSim } from './simkit';
const s = await makeSim(); const { p, input, view, plan } = s;
// Прямой полёт вдоль проспекта: бот только держит W, цепляется на спуске и отпускает на взлёте
for (const [road, assist, relArc] of [[6, 0.75, 0.6], [5, 0.75, 0.45], [2, 0.75, 0.6], [4, 0.75, 0.6], [9, 0.75, 0.6], [1, 0.75, 0.5], [6, 0, 0.6]] as const) {
  s.settings.controls.swingAssist = assist; for (const a of ['web', 'sprint'] as const) input.set(a, false); s.step();
  p.teleport(plan.roadsX[road].c, 45, -480, 0); p.vel.set(0, 0, 10); view.set(0, 0.05); input.moveY = 1; let release = 0; const rows: string[] = []; let sum = 0, n = 0, dev = 0, last = -1; const hist: number[] = []; let att = 0; const off = s.events.on('webAttach', () => att++); let lmin = 99, lmax = 0;
  for (let f = 0; f < 60 * 28 && p.pos.z < 500; f++) {
    const nm = p.state.name; const sw = p.state as unknown as { arc: number };
    if (nm === 'air') { release -= 1 / 60; if (!input.held('web') && p.vel.y < -4 && release <= 0) input.set('web', true); }
    if (nm === 'swing') { if (sw.arc > relArc && p.vel.y > 3) { input.set('web', false); release = 0.3; } lmin = Math.min(lmin, p.web.rope.length); lmax = Math.max(lmax, p.web.rope.length); }
    if (nm === 'ground') { input.set('web', false); if (p.stateT > 0.2) input.set('web', true); }
    if (nm === 'crawl') { input.set('web', false); if (p.stateT > .4) input.tap('jump'); }
    s.step(); sum += p.speed; n++; dev = Math.max(dev, Math.abs(p.pos.x - plan.roadsX[road].c)); hist.push(p.pos.y);
    if (Math.floor(f / 24) !== last && f < 60 * 14) { last = Math.floor(f / 24); rows.push(`${(f / 60).toFixed(1)}s ${nm.slice(0, 5)} x${(p.pos.x - plan.roadsX[road].c).toFixed(0)} y${p.pos.y.toFixed(0)} v${p.speed.toFixed(0)}${nm === 'swing' ? ` L${p.web.rope.length.toFixed(0)} a${sw.arc.toFixed(1)}` : ''}`); }
  }
  off(); console.log(`road${road} assist${assist} rel${relArc}: avg ${(sum / n).toFixed(1)} m/s, dist ${(p.pos.z + 480).toFixed(0)}m, attaches ${att}, y ${Math.min(...hist).toFixed(0)}..${Math.max(...hist).toFixed(0)}, lateral ${dev.toFixed(1)}, L ${lmin.toFixed(0)}..${lmax.toFixed(0)}`); if (road === 2 || road === 6) console.log('  ' + rows.join(' | '));
}
