import type { Vector3 } from 'three';
import { clamp, damp, dampAngle, distXZ, RNG } from '../core/math';
import { shared } from '../render/materials';
import { type Block, type CityPlan, CURB, type Rect } from '../world/CityPlan';
import { signalOffset, SIGNAL_CYCLE } from '../world/Props';
import { type CivAnim, CLIP_ROWS, CrowdMesh, packLook } from './crowdModel';

const TOPS = ['#3f4c63', '#7b3f34', '#8d8a80', '#2f5650', '#b08a4e', '#5a4668', '#c9c2b2', '#46505a', '#9c5a3c', '#6b7a52', '#d6d2c6', '#2b2f38'];
const BOTS = ['#262b36', '#3b4a63', '#4a4038', '#5b5f66', '#2e2a2c', '#6e6355'];
const SKINS = ['#e8bfa0', '#d6a37e', '#b77f58', '#8a5a3c', '#5f3d2a', '#f0cdb2'];
const HAIRS = ['#2a1d17', '#4b3222', '#1a1615', '#7a5230', '#a88a5a', '#7d7a76', '#5c2a1c'];

export type CivState = 'walk' | 'idle' | 'phone' | 'wave' | 'flee' | 'cower' | 'cross' | 'script';

/** Горожанин. Сценарные персонажи миссий используют ту же структуру со state = 'script'. */
export interface Civ {
  x: number; y: number; z: number; yaw: number;
  kind: 0 | 1;
  look: [number, number, number, number];
  scale: number;
  anim: CivAnim;
  phase: number;
  /** Скорость для расчёта шага. */
  speed: number;
  state: CivState;
  timer: number;
  block: Block | null;
  s: number;
  dir: 1 | -1;
  off: number;
  walk: number;
  cool: number;
  cross: { ax: number; az: number; bx: number; bz: number; t: number; len: number; block: Block; s: number } | null;
  hidden: boolean;
}

const loopLen = (r: Rect, o: number) => 2 * (r.x1 - r.x0 + r.z1 - r.z0 - 4 * o);

/** Точка контура квартала с отступом o: 0 — север (+X), 1 — восток (+Z), 2 — юг (−X), 3 — запад (−Z). */
function loopAt(r: Rect, o: number, s: number, out: { x: number; z: number; side: number; k: number; len: number }) {
  const w = r.x1 - r.x0 - 2 * o, d = r.z1 - r.z0 - 2 * o, L = 2 * (w + d);
  s = ((s % L) + L) % L;
  if (s < w) Object.assign(out, { x: r.x0 + o + s, z: r.z0 + o, side: 0, k: s, len: w });
  else if (s < w + d) Object.assign(out, { x: r.x1 - o, z: r.z0 + o + s - w, side: 1, k: s - w, len: d });
  else if (s < 2 * w + d) Object.assign(out, { x: r.x1 - o - (s - w - d), z: r.z1 - o, side: 2, k: s - w - d, len: w });
  else Object.assign(out, { x: r.x0 + o, z: r.z1 - o - (s - 2 * w - d), side: 3, k: s - 2 * w - d, len: d });
  return out;
}
const SIDE_YAW = [Math.PI / 2, 0, -Math.PI / 2, Math.PI];
const _p = { x: 0, z: 0, side: 0, k: 0, len: 0 };

export class Crowd {
  readonly mesh: CrowdMesh;
  readonly list: Civ[] = [];
  readonly actors: Civ[] = [];
  private plan: CityPlan;
  private rng = new RNG(4242);
  private blocks: Block[];
  private grid = new Map<string, Block>();
  private target = 0;

  constructor(plan: CityPlan, max: number) {
    this.plan = plan;
    this.mesh = new CrowdMesh(72);
    this.blocks = plan.blocks.filter((b) => b.district !== 'river');
    for (const b of plan.blocks) this.grid.set(b.i + ',' + b.j, b);
    this.setCount(max);
  }

  setCount(n: number) {
    this.target = Math.min(60, n);
    while (this.list.length < this.target) this.list.push(this.make());
    this.list.length = this.target;
  }

  private make(): Civ {
    const r = this.rng, kind = r.chance(0.5) ? 1 : 0;
    return {
      x: 0, y: -100, z: 0, yaw: 0, kind, look: packLook(r.pick(TOPS), r.pick(BOTS), r.pick(SKINS), r.pick(HAIRS)), scale: r.range(0.93, 1.05) * (kind ? 0.95 : 1),
      anim: 'walk', phase: r.next(), speed: 0, state: 'walk', timer: 0, block: null, s: 0, dir: 1, off: 3, walk: r.range(1.2, 1.9), cool: 0, cross: null, hidden: false,
    };
  }

  /** Сценарный персонаж миссии: управляется извне, рисуется вместе с толпой. */
  addActor(x: number, y: number, z: number, yaw: number, anim: CivAnim): Civ {
    const c = this.make();
    Object.assign(c, { x, y, z, yaw, anim, state: 'script' });
    this.actors.push(c);
    return c;
  }
  removeActor(c: Civ) {
    const i = this.actors.indexOf(c);
    if (i >= 0) this.actors.splice(i, 1);
  }

  private place(c: Civ, hero: Vector3, camDir: Vector3, first: boolean) {
    const r = this.rng;
    for (let k = 0; k < 14; k++) {
      const b = r.pick(this.blocks);
      const o = r.range(2.8, 3.4), s = r.next() * loopLen(b.rect, o);
      loopAt(b.rect, o, s, _p);
      const dx = _p.x - hero.x, dz = _p.z - hero.z, d = Math.hypot(dx, dz);
      if (d > 90 || d < (first ? 6 : 26)) continue;
      // Не появляемся прямо перед камерой.
      if (!first && d < 62 && (dx * camDir.x + dz * camDir.z) / d > 0.5) continue;
      Object.assign(c, { block: b, off: o, s, dir: r.chance(0.5) ? 1 : -1, state: 'walk', cross: null, x: _p.x, z: _p.z, y: CURB, timer: r.range(6, 22) });
      return true;
    }
    return false;
  }

  /** Испуг: прохожие в радиусе убегают прочь. */
  scare(x: number, z: number, r: number) {
    for (const c of this.list) {
      if (c.state === 'cross' || distXZ(c, { x, z }) > r) continue;
      loopAt(c.block!.rect, c.off, c.s, _p);
      const a = _p.side * 1;
      const fx = [1, 0, -1, 0][a], fz = [0, 1, 0, -1][a];
      c.dir = (_p.x - x) * fx + (_p.z - z) * fz > 0 ? 1 : -1;
      if (c.state !== 'flee') c.timer = this.rng.range(4, 8);
      c.state = this.rng.chance(0.2) ? 'cower' : 'flee';
    }
  }

  /** Есть ли пешеход на переходе перед точкой — машины уступают. */
  crossingNear(x: number, z: number, r: number): boolean {
    for (const c of this.list) if (c.state === 'cross' && Math.abs(c.x - x) < r && Math.abs(c.z - z) < r) return true;
    return false;
  }

  update(dt: number, hero: Vector3, heroSpeed: number, heroGround: boolean, cam: Vector3, camDir: Vector3) {
    const t = shared.uTime.value;
    let budget = 3;
    this.mesh.begin();
    for (const c of this.list) {
      const d = distXZ(c, hero);
      if (d > 112 || c.y < -50) {
        if (budget-- <= 0 || !this.place(c, hero, camDir, c.y < -50)) continue;
      }
      this.think(c, dt, hero, d, heroSpeed, heroGround, t);
      this.draw(c, dt, cam, camDir);
    }
    for (const a of this.actors) if (!a.hidden) this.draw(a, dt, cam, camDir);
    this.mesh.end();
  }

  private think(c: Civ, dt: number, hero: Vector3, d: number, heroSpeed: number, heroGround: boolean, t: number) {
    const r = this.rng;
    c.timer -= dt;
    c.cool = Math.max(0, c.cool - dt);
    if (c.state === 'cross' && c.cross) {
      const q = c.cross;
      c.speed = damp(c.speed, 2.3, 4, dt);
      q.t += (c.speed * dt) / q.len;
      const e = Math.min(1, q.t);
      c.x = q.ax + (q.bx - q.ax) * e;
      c.z = q.az + (q.bz - q.az) * e;
      c.y = CURB * clamp(Math.abs(e - 0.5) * 20 - 8, 0, 1);
      c.yaw = dampAngle(c.yaw, Math.atan2(q.bx - q.ax, q.bz - q.az), 8, dt);
      if (q.t >= 1) {
        c.block = q.block;
        c.s = q.s;
        c.state = 'walk';
        c.y = CURB;
        c.cross = null;
      }
      return;
    }
    const low = Math.abs(hero.y - c.y) < 3;
    if (c.state === 'walk' || c.state === 'flee') {
      const run = c.state === 'flee';
      c.speed = damp(c.speed, run ? 5.2 : c.walk, 5, dt);
      loopAt(c.block!.rect, c.off, c.s, _p);
      const side = _p.side;
      c.s += c.speed * dt * c.dir;
      const L = loopLen(c.block!.rect, c.off);
      c.s = ((c.s % L) + L) % L;
      loopAt(c.block!.rect, c.off, c.s, _p);
      if (_p.side !== side && !run && c.cool <= 0) this.tryCross(c, side, t);
      if ((c.state as CivState) === 'cross') return;
      // Сглаженный обход углов и уступание дороги герою.
      let gx = _p.x, gz = _p.z;
      if (low && d < 1.5 && d > 0.01) {
        const k = (1.5 - d) * 0.9;
        gx += ((c.x - hero.x) / d) * k;
        gz += ((c.z - hero.z) / d) * k;
      }
      c.x = damp(c.x, gx, 7, dt);
      c.z = damp(c.z, gz, 7, dt);
      c.y = CURB;
      c.yaw = dampAngle(c.yaw, SIDE_YAW[_p.side] + (c.dir < 0 ? Math.PI : 0), 7, dt);
      if (run) {
        if (c.timer <= 0) {
          c.state = 'walk';
          c.timer = r.range(8, 20);
        }
      } else if (c.timer <= 0 && _p.k > 6 && _p.k < _p.len - 6) {
        c.state = r.chance(0.6) ? 'phone' : 'idle';
        c.timer = r.range(4, 11);
      }
    } else {
      c.speed = damp(c.speed, 0, 8, dt);
      if (c.state === 'wave') c.yaw = dampAngle(c.yaw, Math.atan2(hero.x - c.x, hero.z - c.z), 6, dt);
      if (c.timer <= 0) {
        c.state = 'walk';
        c.timer = r.range(8, 26);
      }
    }
    // Реакция на героя: помахать, если он рядом и спокоен; отшатнуться, если пронёсся мимо.
    if (low && c.cool <= 0 && c.state !== 'flee' && c.state !== 'cower') {
      if (d < 8 && heroSpeed < 4 && heroGround) {
        c.cool = r.range(16, 40);
        if (r.chance(0.6)) {
          c.state = 'wave';
          c.timer = r.range(2, 3.4);
        }
      } else if (d < 2.6 && heroSpeed > 11) {
        c.cool = 8;
        c.state = 'cower';
        c.timer = 1.6;
      }
    }
  }

  private tryCross(c: Civ, side: number, t: number) {
    const b = c.block!, r = this.rng;
    if (!r.chance(0.4)) {
      c.cool = 1;
      return;
    }
    // Продолжаем идти прямо — через дорогу в соседний квартал той же стороной.
    const di = [c.dir, 0, -c.dir, 0][side], dj = [0, c.dir, 0, -c.dir][side];
    const nb = this.grid.get(b.i + di + ',' + (b.j + dj));
    if (!nb || nb.district === 'river') return;
    let ok = true, ci = b.i, cj = b.j;
    if (di !== 0) {
      ci = di > 0 ? b.i + 1 : b.i;
      cj = side === 0 ? b.j : b.j + 1;
      ok = this.plan.roadXExists(ci, b.j);
    } else {
      cj = dj > 0 ? b.j + 1 : b.j;
      ci = side === 1 ? b.i + 1 : b.i;
      ok = this.plan.roadZExists(cj, b.i);
    }
    const p = (t + signalOffset(ci, cj) + (di !== 0 ? 1 : 0) * (SIGNAL_CYCLE / 2)) % SIGNAL_CYCLE;
    if (ok && (p < 12.4 || p > 18.5)) {
      c.cool = 1.5;
      return;
    }
    const L = loopLen(nb.rect, c.off);
    const w = nb.rect.x1 - nb.rect.x0 - 2 * c.off, d = nb.rect.z1 - nb.rect.z0 - 2 * c.off;
    const starts = [0, w, w + d, 2 * w + d], ends = [w, w + d, 2 * w + d, L];
    const s = c.dir > 0 ? starts[side] + 0.2 : ends[side] - 0.2;
    const q = loopAt(nb.rect, c.off, s, { x: 0, z: 0, side: 0, k: 0, len: 0 });
    c.cross = { ax: c.x, az: c.z, bx: q.x, bz: q.z, t: 0, len: Math.max(1, Math.hypot(q.x - c.x, q.z - c.z)), block: nb, s };
    c.state = 'cross';
  }

  private draw(c: Civ, dt: number, cam: Vector3, camDir: Vector3) {
    if (c.state !== 'script') {
      c.anim = c.state === 'walk' || c.state === 'cross' ? 'walk' : c.state === 'flee' ? 'run' : c.state === 'phone' ? 'phone' : c.state === 'wave' ? 'wave' : c.state === 'cower' ? 'cower' : 'idle';
      if (c.anim === 'walk' && c.speed < 0.3) c.anim = 'idle';
    }
    const moving = c.anim === 'walk' || c.anim === 'run';
    c.phase += moving ? (c.speed * dt) / (0.95 + 0.33 * c.speed) / c.scale : dt / CLIP_ROWS[c.anim].dur;
    const x = c.x - cam.x, z = c.z - cam.z, d = Math.hypot(x, z);
    if (d > 170 || (d > 14 && (x * camDir.x + z * camDir.z) / d < 0.1 && Math.abs(camDir.y) < 0.7)) return;
    this.mesh.add(c.kind, c.x, c.y, c.z, c.yaw, c.scale, c.anim, c.phase, c.look);
  }
}
