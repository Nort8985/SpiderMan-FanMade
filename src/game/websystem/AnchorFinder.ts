import { Vector3 } from 'three';
import { clamp, DEG } from '../core/math';
import { capsule, Layer, makeHit, type PhysicsWorld, type Surface } from '../physics/PhysicsWorld';
import type { CityPlan } from '../world/CityPlan';

export type Hand = 'L' | 'R';

export interface SwingAnchor {
  point: Vector3;
  normal: Vector3;
  surface: Surface;
  score: number;
}

export interface ZipTarget {
  kind: 'perch' | 'wall';
  /** Точка на краю крыши или на стене. */
  point: Vector3;
  normal: Vector3;
}

const ELEV = [24, 34, 44, 54, 64, 74];
const AZIM = [0, 13, -13, 27, -27, 43, -43, 60, -60, 80, -80];
const WIDE = [105, -105, 135, -135, 165];

const _o = new Vector3();
const _d = new Vector3();
const _r = new Vector3();
const _s = new Vector3();
const _hit = makeHit();
const webOnly = (s: Surface) => s.web;

/** Ищет настоящие точки крепления: каждая — результат попадания луча в геометрию города. */
export class AnchorFinder {
  private phys: PhysicsWorld;
  private plan: CityPlan;
  private body = capsule(0.45, 0.32);
  private best: SwingAnchor = { point: new Vector3(), normal: new Vector3(), surface: null as unknown as Surface, score: -1 };

  constructor(phys: PhysicsWorld, plan: CityPlan) {
    this.phys = phys;
    this.plan = plan;
  }

  /**
   * Веер лучей вверх и вперёд. Лучшая точка — на удобной длине и высоте,
   * со стороны выпускающей руки и не «в лоб» на стену.
   */
  swing(pos: Vector3, heading: Vector3, speed: number, hand: Hand, pitchUp: number, maxLen: number): SwingAnchor | null {
    const b = this.best;
    b.score = -1;
    _o.copy(pos);
    _o.y += 0.5;
    _r.set(-heading.z, 0, heading.x); // «вправо» относительно курса
    const ideal = clamp(23 + speed * 0.36, 23, 40);
    const idealEl = clamp(48 + pitchUp * 26, 36, 68);
    const scan = (azims: number[], bias: number) => {
      for (const az of azims) {
        const ca = Math.cos(az * DEG), sa = Math.sin(az * DEG);
        for (const el of ELEV) {
          const ce = Math.cos(el * DEG);
          _d.copy(heading).multiplyScalar(ca * ce).addScaledVector(_r, sa * ce);
          _d.y = Math.sin(el * DEG);
          if (!this.phys.ray(_o, _d, maxLen, Layer.STATIC, _hit, webOnly)) continue;
          const L = _hit.dist, h = _hit.point.y - pos.y;
          if (h < 4.5 || L < 7) continue;
          let s = 1.1 * (1 - Math.min(1.4, Math.abs(L - ideal) / ideal));
          s += 0.75 * (1 - Math.abs(el - idealEl) / 48);
          s += 1.0 * (1 - Math.abs(az) / 100);
          if (az !== 0 && az > 0 === (hand === 'R')) s += 0.22;
          // Стена прямо по курсу — плохая опора: герой влетит в неё.
          if (_hit.normal.dot(heading) < -0.8 && Math.abs(az) < 32) s -= 0.55 * clamp(1.4 - L / 60, 0.2, 1);
          // Слишком низкая дуга потребует подмотки.
          s -= clamp((L - _hit.point.y + 2.5) / 60, 0, 0.4);
          if (_hit.surface.kind === 'lamp' || _hit.surface.kind === 'tree') s -= 0.25;
          s += bias;
          if (s > b.score) {
            b.score = s;
            b.point.copy(_hit.point);
            b.normal.copy(_hit.normal);
            b.surface = _hit.surface;
          }
        }
      }
    };
    scan(AZIM, 0);
    if (b.score < 0) scan(WIDE, 0);
    return b.score > -0.8 && b.surface ? b : null;
  }

  private cand: { i: number; s: number }[] = [];

  /** Цель рывка: ближайший к центру экрана край крыши, столб или участок стены. */
  zip(eye: Vector3, dir: Vector3, from: Vector3, range: number, out: ZipTarget): boolean {
    const P = this.plan.perches;
    const c = this.cand;
    c.length = 0;
    const r2 = range * range;
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      const dx = p.x - from.x, dy = p.y - from.y, dz = p.z - from.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2 || d2 < 49) continue;
      const ex = p.x - eye.x, ey = p.y - eye.y, ez = p.z - eye.z;
      const el = Math.sqrt(ex * ex + ey * ey + ez * ez);
      const cos = (ex * dir.x + ey * dir.y + ez * dir.z) / el;
      if (cos < 0.952) continue;
      const d = Math.sqrt(d2);
      // Край, обращённый к герою, удобнее дальнего.
      const face = -(p.nx * dx + p.nz * dz) / d;
      if (dy > 0 && face < -0.05) continue;
      const s = (1 - cos) * 21 + d / 260 - face * 0.14;
      if (c.length < 6) c.push({ i, s });
      else {
        let w = 0;
        for (let k = 1; k < c.length; k++) if (c[k].s > c[w].s) w = k;
        if (s < c[w].s) c[w] = { i, s };
      }
    }
    c.sort((a, b) => a.s - b.s);
    for (const k of c) {
      const p = P[k.i];
      if (!this.clearPath(from, _o.set(p.x + p.nx * 0.62, p.y + 1.23, p.z + p.nz * 0.62))) continue;
      out.kind = 'perch';
      out.point.set(p.x, p.y, p.z);
      out.normal.set(p.nx, 0, p.nz);
      return true;
    }
    // Стена в центре экрана.
    if (this.phys.ray(eye, dir, range + 8, Layer.STATIC, _hit) && _hit.surface.web && _hit.surface.cling && Math.abs(_hit.normal.y) < 0.4) {
      const d = _hit.point.distanceTo(from);
      if (d > 7 && d < range) {
        _o.copy(_hit.point).addScaledVector(_hit.normal, 0.5);
        if (this.clearPath(from, _o)) {
          out.kind = 'wall';
          out.point.copy(_hit.point);
          out.normal.copy(_hit.normal);
          return true;
        }
      }
    }
    return false;
  }

  /** Пролезет ли тело по прямой (с учётом подскока на старте). */
  private clearPath(from: Vector3, to: Vector3): boolean {
    _s.copy(from);
    _s.y += 1.1;
    _d.subVectors(to, _s);
    const l = _d.length();
    if (l < 1) return true;
    _d.multiplyScalar(1 / l);
    return !this.phys.sweep(this.body, _s, _d, l - 0.9, 0.01, Layer.STATIC, _hit);
  }

  /** Две боковые опоры впереди для рывка вперёд. Возвращает число найденных. */
  dash(from: Vector3, dir: Vector3, range: number, left: Vector3, right: Vector3): number {
    let n = 0;
    _r.set(-dir.z, 0, dir.x);
    if (_r.lengthSq() < 1e-4) return 0;
    _r.normalize();
    for (const side of [-1, 1]) {
      const out = side < 0 ? left : right;
      let found = false;
      for (const a of [14, 24, 36, 50]) {
        for (const e of [6, 20, 38]) {
          _d.copy(dir).setY(0).normalize().multiplyScalar(Math.cos(a * DEG) * Math.cos(e * DEG)).addScaledVector(_r, side * Math.sin(a * DEG) * Math.cos(e * DEG));
          _d.y = Math.sin(e * DEG) + dir.y * 0.4;
          _d.normalize();
          if (this.phys.ray(from, _d, range, Layer.STATIC, _hit, webOnly) && _hit.dist > 9) {
            out.copy(_hit.point);
            found = true;
            break;
          }
        }
        if (found) break;
      }
      if (found) n++;
      else out.set(NaN, 0, 0);
    }
    return n;
  }
}
