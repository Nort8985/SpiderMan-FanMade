import { Vector3 } from 'three';
import { easeIn, easeInOut, easeOut, lerp, smoothstep, TAU } from '../core/math';
import { BI, Pose, type PoseSpec, type Rig } from './Rig';

// ─────────────────────────────── Циклические анимации ───────────────────────────────

export function poseIdle(p: Pose, t: number, amp = 1) {
  const b = Math.sin(t * 1.7) * amp;
  const s = Math.sin(t * 0.6) * amp;
  p.reset().spec({
    hip: [0.012 * s, -0.018 + 0.004 * b, 0],
    hips: [2, -4, 1.2 * s],
    spine: [1.5 + b * 0.6, 2, -0.8 * s],
    chest: [-3 + b * 1.4, 2, -0.5 * s],
    neck: [3, 0, 0],
    head: [-2 - b * 0.6, 3 * s, 0],
    uaL: [3 - b, 0, 11 + b * 0.8], faL: [-17, 0, 0], hdL: [-4, 0, 0],
    uaR: [3 - b, 0, -11 - b * 0.8], faR: [-17, 0, 0], hdR: [-4, 0, 0],
    thL: [-5, 6, 6], knL: [9, 0, 0], ftL: [-5, 0, -5],
    thR: [1, -8, -6], knR: [7, 0, 0], ftR: [-8, 0, 5],
  });
}

/** Ходьба → бег → спринт: одна функция с непрерывным параметром скорости. */
export function poseLocomotion(p: Pose, ph: number, speed: number) {
  const run = smoothstep(2.4, 5.6, speed);
  const spr = smoothstep(7.5, 11.5, speed);
  const w = smoothstep(0.2, 1.4, speed);
  const thA = lerp(lerp(24, 40, run), 55, spr) * w;
  const thB = lerp(lerp(-3, -15, run), -26, spr) * w;
  const kBase = lerp(lerp(6, 17, run), 20, spr);
  const kLift = lerp(lerp(44, 86, run), 112, spr) * w;
  const armA = lerp(lerp(20, 38, run), 54, spr) * w;
  const elbow = lerp(lerp(14, 76, run), 92, spr);
  const s = Math.sin(ph), c = Math.cos(ph), c2 = Math.cos(ph * 2);
  const lean = lerp(lerp(2, 9, run), 17, spr);
  const yaw = lerp(5, 11, run) * w;
  p.reset();
  p.hip.set(0.012 * c * (1 - run), -0.02 - 0.045 * run - 0.03 * spr + c2 * lerp(0.014, -0.036, run) * w, 0);
  p.set('hips', lean * 0.55, -yaw * s, 2.5 * c * w);
  p.set('spine', lean * 0.7, yaw * 0.9 * s, -1.6 * c * w);
  p.set('chest', lean * 0.35, yaw * 1.3 * s, -1 * c * w);
  p.set('neck', -lean * 0.35, -yaw * 0.5 * s, 0);
  p.set('head', -lean * 0.95, -yaw * 0.7 * s, 0);
  const leg = (side: 'L' | 'R', sn: number, phase: number) => {
    const lift = Math.pow(Math.max(0, Math.cos(phase + 0.6)), 1.3);
    const k = side === 'L' ? 1 : -1;
    p.set(side === 'L' ? 'thL' : 'thR', thB - thA * sn, 2 * k, lerp(3, 1, run) * k);
    p.set(side === 'L' ? 'knL' : 'knR', kBase + kLift * lift);
    p.set(side === 'L' ? 'ftL' : 'ftR', lerp(-2, 8, run) - lerp(12, 20, run) * sn * w);
    p.set(side === 'L' ? 'toL' : 'toR', -22 * Math.max(0, -sn) * w * (1 - lift));
  };
  leg('L', s, ph);
  leg('R', -s, ph + Math.PI);
  const arm = (side: 'L' | 'R', sn: number) => {
    const k = side === 'L' ? 1 : -1;
    p.set(side === 'L' ? 'uaL' : 'uaR', 6 * run + armA * sn, 0, lerp(9, 13, run) * k);
    p.set(side === 'L' ? 'faL' : 'faR', -(elbow - 20 * sn * run));
    p.set(side === 'L' ? 'hdL' : 'hdR', -6);
  };
  arm('L', s);
  arm('R', -s);
}

/** Длина полного цикла шага для данной скорости, м. */
export const strideLength = (speed: number) => 0.95 + 0.33 * speed;

export function poseFall(p: Pose, t: number, wind: number) {
  const f = wind * Math.sin(t * 9) * 3;
  const g = wind * Math.sin(t * 7.3 + 1) * 3;
  p.reset().spec({
    hips: [10, 0, 0], spine: [-6, 0, 0], chest: [-9, 0, 0], neck: [-4, 0, 0], head: [-10, 0, 0],
    uaL: [-22 + f, 0, 72 + g], faL: [-34 + g, 0, 0], hdL: [-10, 0, 0],
    uaR: [-22 + g, 0, -72 + f], faR: [-34 + f, 0, 0], hdR: [-10, 0, 0],
    thL: [-34 + g, 0, 12], knL: [58 + f, 0, 0], ftL: [22, 0, 0],
    thR: [4 + f, 0, -11], knR: [44 + g, 0, 0], ftR: [26, 0, 0],
  });
}

export function poseDive(p: Pose, t: number) {
  const flutter = Math.sin(t * 11), bank = Math.sin(t * 2.8);
  p.reset().set('hips', 4, 4 * bank, 3 * bank).set('spine', -9, -4 * bank).set('chest', -8, 0, -6 * bank);
  p.set('neck', -10).set('head', -26, 4 * bank);
  p.set('uaL', 34 + 3 * flutter, -16, 23 + 6 * bank).set('faL', -13).set('hdL', 14 + 5 * flutter);
  p.set('uaR', 31 - 3 * flutter, 16, -23 + 6 * bank).set('faR', -10).set('hdR', 14 - 5 * flutter);
  p.set('thL', 2 + 5 * bank, 0, 5).set('knL', 12 + 6 * bank).set('ftL', 38);
  p.set('thR', -4 - 5 * bank, 0, -4).set('knR', 17 - 6 * bank).set('ftR', 39);
}

/** Вход в дугу, поджимание ног под нагрузкой, выброс ног на подъёме. */
export function poseSwing(p: Pose, u: number, t: number, hold: 'L' | 'R', tension: number) {
  const right = hold === 'R', sign = right ? 1 : -1;
  const entry = smoothstep(0, -1, u), rise = smoothstep(0, 1, u);
  const mid = 1 - entry - rise, load = mid * tension, sway = Math.sin(3 * t);
  p.reset().set('hips', -16 * entry + 11 * rise, sign * (15 - 29 * rise), 7 * sign);
  p.set('spine', -9 * entry + 14 * load + 16 * rise, -sign * 8, sign * 5);
  p.set('chest', -14 * entry - 8 * mid + 8 * rise, sign * (-22 + 37 * rise), -4 * sign);
  p.set('neck', 6 * entry - 9 * rise, sign * 6).set('head', 8 * entry - 14 * mid - 24 * rise, sign * 7, -5 * sign);
  p.set(right ? 'clR' : 'clL', 0, sign * 10, -sign * 15);
  p.set(right ? 'uaR' : 'uaL', -153 + 24 * entry - 20 * rise, 0, -sign * 14);
  p.set(right ? 'faR' : 'faL', -28 + 20 * tension).set(right ? 'hdR' : 'hdL', -6, 12 * sign);
  p.set(right ? 'uaL' : 'uaR', 52 * entry + 22 * mid - 86 * rise, -sign * 12, sign * (42 + 19 * mid + 4 * sway));
  p.set(right ? 'faL' : 'faR', -18 - 30 * mid - 12 * rise).set(right ? 'hdL' : 'hdR', 18 - 33 * rise);
  p.set(right ? 'thL' : 'thR', 15 * entry - 65 * mid - 109 * rise - 11 * load + 4 * sway, 6 * sign, 16 * sign);
  p.set(right ? 'knL' : 'knR', 48 * entry + 89 * mid + 16 * load + 24 * rise).set(right ? 'ftL' : 'ftR', 29 - 23 * rise);
  p.set(right ? 'thR' : 'thL', 23 * entry - 6 * mid - 59 * rise - 4 * sway, -8 * sign, -sign * 9);
  p.set(right ? 'knR' : 'knL', 22 * entry + 56 * mid + 81 * rise).set(right ? 'ftR' : 'ftL', 36);
}

export function poseZip(p: Pose, t: number) {
  const launch = smoothstep(0.02, 0.26, t), ripple = Math.sin(15 * t) * 3;
  p.reset().set('hips', 15 - 17 * launch, 6).set('spine', 10 - 19 * launch).set('chest', -12, -9);
  p.set('neck', -14).set('head', -21 - launch * 10);
  p.set('uaL', -116 - 51 * launch, 0, 14).set('faL', -27 + launch * 19).set('hdL', -18);
  p.set('uaR', -123 - 44 * launch, 0, -18).set('faR', -25 + launch * 17).set('hdR', -18);
  p.set('thL', -92 + 68 * launch + ripple, 0, 13).set('knL', 114 - 58 * launch).set('ftL', 31);
  p.set('thR', -32 + 40 * launch - ripple, 0, -6).set('knR', 71 - 59 * launch).set('ftR', 38);
}

export function posePerch(p: Pose, t: number) {
  const b = Math.sin(t * 1.6), shift = Math.sin(t * 0.78);
  p.reset().spec({
    hip: [0.024 * shift, -0.55 + b * 0.009, -0.05], hips: [30, -8, shift * 3], spine: [20 + b, 6, 2], chest: [10 + b, 8 * shift, -4], neck: [-14, 0, 0], head: [-38, Math.sin(t * 0.5) * 14, 0],
    uaL: [-58, 0, 2], faL: [-14, 0, 0], hdL: [30, 0, 0], uaR: [-38 + 4 * shift, 8, -31], faR: [-69 - 4 * shift, 0, 0], hdR: [-10, 0, 0],
    thL: [-128, 26, 34], knL: [138, 0, 0], ftL: [-24, 0, -10], thR: [-120, -28, -38], knR: [142, 0, 0], ftR: [-24, 0, 10],
  });
}

/** Заставка: герой сидит на гребне парапета, свесив ноги к улице. */
export function poseSeated(p: Pose, t: number) {
  const b = Math.sin(t * 1.6), shift = Math.sin(t * 0.78);
  p.reset().spec({
    hip: [0.012 * shift, -0.54, -0.10], hips: [6, -3, shift * 2], spine: [3 + b, 3, 1], chest: [1 + b, 4 * shift, -1],
    neck: [-3, 0, 0], head: [-5 - b * 0.5, Math.sin(t * 0.5) * 9, 0],
    clL: [0, -2, 2], uaL: [12, 0, 18], faL: [-12, 0, 0], hdL: [-82, -80, 0],
    clR: [0, 2, -2], uaR: [12, 0, -18], faR: [-12, 0, 0], hdR: [-82, 80, 0],
    thL: [-94, 5, 10], knL: [88, 0, 0], ftL: [12, 0, -4], thR: [-94, -5, -10], knR: [88, 0, 0], ftR: [14, 0, 4],
  });
}

export function poseTuck(p: Pose, k = 1) {
  p.reset().spec({
    hips: [4, 0, 0], spine: [26 * k, 0, 0], chest: [20 * k, 0, 0], neck: [10 * k, 0, 0], head: [16 * k, 0, 0],
    uaL: [-76 * k, -18, 19], faL: [-64 * k, 0, 0], uaR: [-56 * k, 18, -16], faR: [-94 * k, 0, 0],
    thL: [-116 * k, 0, 7], knL: [126 * k, 0, 0], ftL: [24, 0, 0], thR: [-106 * k, 0, -7], knR: [120 * k, 0, 0], ftR: [24, 0, 0],
  });
}

/** Фаза гребка накапливается в аниматоре, а не умножается на текущую скорость. */
export function poseSwim(p: Pose, phase: number, move: number) {
  const s = Math.sin(phase), c = Math.cos(phase), kick = Math.sin(phase * 2 + 0.6);
  const tilt = lerp(11, 68, move), roll = 24 * move * s;
  p.reset().hip.set(0, -0.25 + 0.026 * c, 0);
  p.set('hips', tilt, roll * 0.35).set('spine', -7, roll * 0.45).set('chest', -9, roll * 0.2);
  p.set('neck', -tilt * 0.3, -roll * 0.4).set('head', -tilt * 0.42, -roll * 0.4 + 16 * Math.max(0, s) * move);
  p.set('uaL', -38 - move * (29 + 98 * s), -18, 47 - 17 * move + 22 * c).set('faL', -42 - 34 * c).set('hdL', 13 * s);
  p.set('uaR', -38 - move * (29 - 98 * s), 18, -47 + 17 * move + 22 * c).set('faR', -42 + 34 * c).set('hdR', -13 * s);
  p.set('thL', -9 + 21 * kick, 0, 9).set('knL', 23 + 15 * c).set('ftL', 35);
  p.set('thR', -9 - 21 * kick, 0, -9).set('knR', 23 - 15 * c).set('ftR', 35);
}

/** Гражданские: испуг, помахать рукой, телефон. */
export function poseCower(p: Pose, t: number) {
  const s = Math.sin(t * 22) * 1.4;
  p.reset().spec({
    hip: [0, -0.42, -0.04], hips: [26, 0, 0], spine: [24, 0, s], chest: [18, 0, 0], neck: [14, 0, 0], head: [12, s * 2, 0],
    uaL: [-120, -20, 30], faL: [-118, 0, 0], uaR: [-120, 20, -30], faR: [-118, 0, 0],
    thL: [-106, 8, 12], knL: [118, 0, 0], ftL: [-16, 0, 0], thR: [-96, -8, -12], knR: [118, 0, 0], ftR: [-20, 0, 0],
  });
}
export function poseWave(p: Pose, t: number) {
  poseIdle(p, t);
  p.set('uaR', -172, 0, -24 - Math.sin(t * 9) * 14).set('faR', -18, 0, -Math.sin(t * 9) * 16);
  p.set('chest', -5, 0, 4);
}
export function posePhone(p: Pose, t: number) {
  poseIdle(p, t);
  p.set('uaR', -34, -14, -8).set('faR', -92, 0, 0).set('head', 24, 0, 0).set('neck', 10, 0, 0);
  p.set('uaL', -28, 10, 10).set('faL', -84, 0, 0);
}
export function poseTied(p: Pose, t: number) {
  const s = Math.sin(t * 6) * 2;
  p.reset().spec({
    hip: [0, -0.02, 0], hips: [4, 0, 0], spine: [6, s, 0], chest: [6, s, 0], head: [16, -s * 3, 0],
    uaL: [16, 0, 4], faL: [-60, -70, 0], uaR: [16, 0, -4], faR: [-60, 70, 0],
    thL: [-3, 0, 1], knL: [6, 0, 0], thR: [-3, 0, -1], knR: [6, 0, 0],
  });
}

// ─────────────────────────────── Ползание (с ИК) ───────────────────────────────

const _t = new Vector3();
const _pole = new Vector3();

/** Ползание по любой поверхности: плоскость опоры — y = 0 модели, голова вдоль +Z. */
export function applyCrawl(rig: Rig, p: Pose, ph: number, move: number, turn: number) {
  const s = Math.sin(ph);
  p.reset();
  p.hip.set(0.048 * s * move, -0.615 + 0.021 * Math.cos(ph * 2) * move, -0.065);
  p.set('hips', 73, 0, 9 * s * move + turn * 10);
  p.set('spine', 6, 0, -8 * s * move);
  p.set('chest', 3, 10 * turn, -11 * s * move);
  p.set('clL', 0, 7 * s * move).set('clR', 0, 7 * s * move);
  p.set('neck', -20, 0, 0).set('head', -44, turn * 20, 4 * s * move);
  // Абсолютные ориентации опор: ладони к стене, носки разведены.
  p.set('ftL', 3, 32).set('ftR', 3, -32);
  p.set('hdL', -74, -90).set('hdR', -74, 90);
  rig.apply(p);
  const limb = (upper: number, side: 1 | -1, phase: number, hand: boolean) => {
    const x = (phase / TAU) % 1;
    const reach = smoothstep(0, 0.43, x);
    const lift = Math.sin(Math.PI * reach) * (hand ? 0.105 : 0.075) * move;
    const step = (x < 0.43 ? 2 * reach - 1 : 1 - 2 * (x - 0.43) / 0.57) * (hand ? 0.235 : 0.21) * move;
    if (hand) {
      _t.set(side * 0.31 + turn * 0.08, 0.055 + lift, 0.57 + step);
      _pole.set(side * 0.9, 0.8, -0.25);
      rig.ik(upper, _t, _pole, -1);
    } else {
      _t.set(side * 0.32 - turn * 0.045, 0.09 + lift, -0.32 + step);
      _pole.set(side * 1, 0.55, 0.5);
      rig.ik(upper, _t, _pole, 1);
    }
    rig.q[upper + 2].copy(rig.wq[upper + 1]).invert().multiply(p.q[upper + 2]);
  };
  limb(BI.uaL, 1, ph, true);
  limb(BI.thR, -1, ph + 0.35, false);
  limb(BI.uaR, -1, ph + Math.PI, true);
  limb(BI.thL, 1, ph + Math.PI + 0.35, false);
  rig.fk();
}

// ─────────────────────────────── Ключевые клипы ───────────────────────────────

export interface Key {
  /** Доля длительности 0..1. */
  t: number;
  p: PoseSpec;
  e?: (t: number) => number;
}

export class Clip {
  readonly dur: number;
  private keys: { t: number; pose: Pose; e: (t: number) => number }[];
  constructor(dur: number, base: PoseSpec, keys: Key[]) {
    this.dur = dur;
    this.keys = keys.map((k) => ({ t: k.t, pose: new Pose().spec({ ...base, ...k.p }), e: k.e ?? easeInOut }));
  }
  /** x — нормализованное время 0..1. */
  sample(out: Pose, x: number) {
    const ks = this.keys;
    if (x <= ks[0].t) return out.copy(ks[0].pose);
    for (let i = 1; i < ks.length; i++) {
      if (x <= ks[i].t) {
        const k = ks[i];
        return out.mix(ks[i - 1].pose, k.pose, k.e((x - ks[i - 1].t) / Math.max(1e-4, k.t - ks[i - 1].t)));
      }
    }
    return out.copy(ks[ks.length - 1].pose);
  }
}

export const GUARD: PoseSpec = {
  hip: [0, -0.09, 0], hips: [6, -18, 0], spine: [6, 5, 0], chest: [6, 7, 0], neck: [-4, 2, 0], head: [-9, 4, 0],
  uaL: [-46, 0, 14], faL: [-92, 0, 0], uaR: [-24, 0, -20], faR: [-112, 0, 0],
  thL: [-34, 4, 9], knL: [42, 0, 0], ftL: [-10, 0, -6], thR: [10, -14, -10], knR: [36, 0, 0], ftR: [-20, 0, 6],
};

export function poseGuard(p: Pose, t: number) {
  p.reset().spec(GUARD);
  const b = Math.sin(t * 4.2);
  p.hip.y += b * 0.012;
  p.add('uaL', b * 2).add('uaR', -b * 2).add('chest', b);
}

const JAB: Key[] = [
  { t: 0, p: {} },
  { t: 0.24, p: { hips: [6, 2, 0], chest: [6, 24, 0], uaL: [12, 0, 22], faL: [-122, 0, 0], hip: [0, -0.1, -0.03] } },
  { t: 0.44, e: easeIn, p: { hips: [8, -28, 0], spine: [8, -10, 0], chest: [8, -30, 0], head: [-8, 38, 0], uaL: [-92, 0, 62], faL: [-4, 0, 0], uaR: [-20, 0, -26], faR: [-122, 0, 0], hip: [0, -0.1, 0.1], thR: [24, -14, -10], knR: [22, 0, 0], thL: [-44, 4, 9], knL: [48, 0, 0] } },
  { t: 0.58, p: { hips: [8, -26, 0], spine: [8, -8, 0], chest: [8, -26, 0], head: [-8, 34, 0], uaL: [-90, 0, 56], faL: [-10, 0, 0], hip: [0, -0.1, 0.09], thR: [22, -14, -10], knR: [24, 0, 0], thL: [-42, 4, 9], knL: [48, 0, 0] } },
  { t: 1, p: {} },
];
const CROSS: Key[] = [
  { t: 0, p: {} },
  { t: 0.24, p: { hips: [6, -26, 0], chest: [6, -20, 0], uaR: [22, 0, -26], faR: [-124, 0, 0], hip: [0, -0.1, -0.04] } },
  { t: 0.45, e: easeIn, p: { hips: [8, 22, 0], spine: [8, 12, 0], chest: [10, 30, 0], head: [-10, -38, 0], uaR: [-92, 0, -60], faR: [-4, 0, 0], uaL: [-30, 0, 20], faL: [-118, 0, 0], hip: [0, -0.11, 0.13], thR: [30, 6, -8], knR: [20, 0, 0], ftR: [10, 0, 0], thL: [-52, 4, 9], knL: [54, 0, 0] } },
  { t: 0.6, p: { hips: [8, 20, 0], spine: [8, 10, 0], chest: [10, 26, 0], head: [-10, -34, 0], uaR: [-90, 0, -54], faR: [-12, 0, 0], hip: [0, -0.11, 0.12], thR: [28, 6, -8], knR: [22, 0, 0], thL: [-50, 4, 9], knL: [54, 0, 0] } },
  { t: 1, p: {} },
];
const HOOK: Key[] = [
  { t: 0, p: {} },
  { t: 0.28, p: { hips: [6, 18, 0], chest: [6, 34, -4], uaL: [-30, -30, 60], faL: [-92, 0, 0], hip: [0, -0.13, 0] } },
  { t: 0.48, e: easeIn, p: { hips: [6, -34, 0], spine: [6, -16, 0], chest: [6, -36, 6], head: [-6, 46, 0], uaL: [-84, -76, 20], faL: [-82, 0, 0], uaR: [-18, 0, -28], faR: [-118, 0, 0], hip: [0, -0.12, 0.08] } },
  { t: 0.62, p: { hips: [6, -40, 0], spine: [6, -18, 0], chest: [6, -42, 6], head: [-6, 52, 0], uaL: [-84, -88, 10], faL: [-86, 0, 0], hip: [0, -0.12, 0.08] } },
  { t: 1, p: {} },
];
const KICK: Key[] = [
  { t: 0, p: {} },
  { t: 0.26, p: { hips: [-4, 10, 0], spine: [4, 0, 0], thR: [-104, 0, -12], knR: [118, 0, 0], ftR: [16, 0, 0], thL: [-8, 0, 4], knL: [16, 0, 0], ftL: [-8, 0, 0], uaL: [-50, 0, 30], uaR: [10, 0, -34], hip: [0, -0.03, 0] } },
  { t: 0.44, e: easeIn, p: { hips: [-22, 16, 0], spine: [-10, 0, 0], chest: [-4, 0, 0], head: [22, -10, 0], thR: [-84, 0, -8], knR: [4, 0, 0], ftR: [-14, 0, 0], thL: [14, 0, 4], knL: [8, 0, 0], ftL: [0, 0, 0], uaL: [-20, 0, 58], faL: [-50, 0, 0], uaR: [26, 0, -52], faR: [-40, 0, 0], hip: [0, -0.02, 0.08] } },
  { t: 0.58, p: { hips: [-20, 14, 0], spine: [-8, 0, 0], head: [20, -10, 0], thR: [-82, 0, -8], knR: [10, 0, 0], thL: [12, 0, 4], knL: [10, 0, 0], uaL: [-20, 0, 54], uaR: [22, 0, -50], hip: [0, -0.02, 0.07] } },
  { t: 1, p: {} },
];
const SPIN_KICK: Key[] = [
  { t: 0, p: {} },
  { t: 0.2, p: { hip: [0, -0.2, 0], hips: [14, 30, 0], spine: [16, 10, 0], chest: [8, 26, 0], thL: [-50, 0, 8], knL: [70, 0, 0], thR: [-30, 0, -8], knR: [70, 0, 0], uaL: [-30, 0, 40], uaR: [-30, 0, -40] } },
  { t: 0.45, p: { hip: [0, 0.02, 0], hips: [0, 0, 26], spine: [0, 0, 12], chest: [0, 0, 6], head: [0, -30, -20], thR: [-8, 0, -104], knR: [8, 0, 0], ftR: [-6, 0, 0], thL: [4, 0, -10], knL: [10, 0, 0], uaL: [0, 0, 70], faL: [-30, 0, 0], uaR: [10, 0, -30], faR: [-70, 0, 0] } },
  { t: 0.66, p: { hip: [0, 0.0, 0], hips: [0, 0, 24], spine: [0, 0, 10], head: [0, -24, -18], thR: [-14, 0, -96], knR: [16, 0, 0], thL: [4, 0, -8], knL: [12, 0, 0], uaL: [0, 0, 64], uaR: [10, 0, -36], faR: [-70, 0, 0] } },
  { t: 1, p: {} },
];
const UPPERCUT: Key[] = [
  { t: 0, p: {} },
  { t: 0.3, p: { hip: [0, -0.36, 0], hips: [22, -24, 0], spine: [20, -8, 0], chest: [10, -20, 0], uaR: [26, 0, -20], faR: [-96, 0, 0], thL: [-84, 4, 12], knL: [104, 0, 0], ftL: [-22, 0, 0], thR: [-40, -10, -12], knR: [96, 0, 0], ftR: [-20, 0, 0] } },
  { t: 0.5, e: easeIn, p: { hip: [0, 0.06, 0.08], hips: [-10, 20, 0], spine: [-12, 10, 0], chest: [-14, 26, 0], head: [-6, -30, 0], uaR: [-158, 0, -26], faR: [-34, 0, 0], uaL: [10, 0, 30], faL: [-90, 0, 0], thL: [-26, 0, 6], knL: [22, 0, 0], thR: [18, 0, -6], knR: [12, 0, 0], ftR: [26, 0, 0], ftL: [16, 0, 0] } },
  { t: 0.68, p: { hip: [0, 0.05, 0.07], hips: [-10, 18, 0], spine: [-12, 8, 0], chest: [-14, 22, 0], head: [-6, -26, 0], uaR: [-160, 0, -22], faR: [-40, 0, 0], thL: [-26, 0, 6], knL: [26, 0, 0], thR: [18, 0, -6], knR: [14, 0, 0], ftR: [24, 0, 0] } },
  { t: 1, p: {} },
];
const AIR_KICK: Key[] = [
  { t: 0, p: { hips: [-10, 0, 0], thR: [-100, 0, -4], knR: [110, 0, 0], thL: [-90, 0, 4], knL: [110, 0, 0] } },
  { t: 0.3, e: easeIn, p: { hip: [0, 0, 0], hips: [-46, 0, 0], spine: [-8, 0, 0], chest: [4, 0, 0], head: [42, 0, 0], thR: [-50, 0, -3], knR: [2, 0, 0], ftR: [0, 0, 0], thL: [-66, 0, 6], knL: [96, 0, 0], uaL: [24, 0, 60], faL: [-30, 0, 0], uaR: [24, 0, -60], faR: [-30, 0, 0] } },
  { t: 0.8, p: { hip: [0, 0, 0], hips: [-44, 0, 0], spine: [-8, 0, 0], chest: [4, 0, 0], head: [40, 0, 0], thR: [-50, 0, -3], knR: [4, 0, 0], thL: [-64, 0, 6], knL: [100, 0, 0], uaL: [24, 0, 64], uaR: [24, 0, -64] } },
  { t: 1, p: { hips: [-10, 0, 0], thR: [-60, 0, -4], knR: [70, 0, 0], thL: [-60, 0, 4], knL: [80, 0, 0] } },
];
const SLAM_FALL: PoseSpec = {
  hip: [0, 0, 0], hips: [26, 0, 0], spine: [22, 0, 0], chest: [16, 0, 0], head: [-30, 0, 0],
  uaL: [44, 0, 58], faL: [-34, 0, 0], uaR: [-176, 0, -14], faR: [-58, 0, 0],
  thL: [-112, 0, 14], knL: [116, 0, 0], ftL: [10, 0, 0], thR: [-20, 0, -10], knR: [104, 0, 0], ftR: [30, 0, 0],
};
const LAND_HERO: PoseSpec = {
  hip: [0, -0.6, 0.02], hips: [34, -8, 0], spine: [24, -6, 0], chest: [12, -6, 0], neck: [-8, 0, 0], head: [-18, 6, 0],
  uaR: [-64, 0, 8], faR: [-14, 0, 0], hdR: [0, 0, 0], uaL: [58, 0, 62], faL: [-12, 0, 0],
  thL: [-134, 10, 20], knL: [122, 0, 0], ftL: [-20, 0, -10], thR: [-62, -10, -26], knR: [150, 0, 0], ftR: [38, 0, 0], toR: [-38, 0, 0],
};

export const CLIPS = {
  jab: new Clip(0.34, GUARD, JAB),
  cross: new Clip(0.36, GUARD, CROSS),
  hook: new Clip(0.38, GUARD, HOOK),
  kick: new Clip(0.42, GUARD, KICK),
  spinKick: new Clip(0.52, GUARD, SPIN_KICK),
  uppercut: new Clip(0.5, GUARD, UPPERCUT),
  airKick: new Clip(0.42, {}, AIR_KICK),
  slam: new Clip(0.3, {}, [
    { t: 0, p: { thL: [-100, 0, 7], knL: [120, 0, 0], thR: [-100, 0, -7], knR: [120, 0, 0], uaR: [-150, 0, -20], faR: [-70, 0, 0], uaL: [20, 0, 50] } },
    { t: 1, p: SLAM_FALL, e: easeOut },
  ]),
  landHero: new Clip(0.62, {}, [
    { t: 0, p: SLAM_FALL },
    { t: 0.12, p: LAND_HERO, e: easeOut },
    { t: 0.62, p: LAND_HERO },
    { t: 1, p: { hip: [0, -0.06, 0], hips: [8, 0, 0], spine: [6, 0, 0], thL: [-26, 0, 7], knL: [36, 0, 0], ftL: [-10, 0, 0], thR: [-8, 0, -7], knR: [30, 0, 0], ftR: [-18, 0, 0], uaL: [6, 0, 16], faL: [-24, 0, 0], uaR: [6, 0, -16], faR: [-24, 0, 0] } },
  ]),
  landSoft: new Clip(0.26, {}, [
    { t: 0, p: { hips: [8, 0, 0], thL: [-40, 0, 8], knL: [50, 0, 0], thR: [-20, 0, -8], knR: [44, 0, 0], uaL: [-20, 0, 60], faL: [-30, 0, 0], uaR: [-20, 0, -60], faR: [-30, 0, 0] } },
    { t: 0.35, e: easeOut, p: { hip: [0, -0.28, 0], hips: [20, 0, 0], spine: [16, 0, 0], chest: [6, 0, 0], head: [-18, 0, 0], thL: [-78, 0, 10], knL: [98, 0, 0], ftL: [-26, 0, 0], thR: [-58, 0, -10], knR: [92, 0, 0], ftR: [-30, 0, 0], uaL: [18, 0, 32], faL: [-34, 0, 0], uaR: [18, 0, -32], faR: [-34, 0, 0] } },
    { t: 1, p: { hip: [0, -0.03, 0], hips: [3, 0, 0], thL: [-8, 0, 6], knL: [14, 0, 0], ftL: [-6, 0, 0], thR: [-2, 0, -6], knR: [12, 0, 0], ftR: [-10, 0, 0], uaL: [3, 0, 12], faL: [-18, 0, 0], uaR: [3, 0, -12], faR: [-18, 0, 0] } },
  ]),
  jump: new Clip(0.34, {}, [
    { t: 0, p: { hip: [0, -0.12, 0], hips: [16, 0, 0], thL: [-46, 0, 5], knL: [66, 0, 0], thR: [-20, 0, -5], knR: [60, 0, 0], uaL: [34, 0, 16], faL: [-30, 0, 0], uaR: [34, 0, -16], faR: [-30, 0, 0] } },
    { t: 0.4, e: easeOut, p: { hips: [2, 0, 0], spine: [-6, 0, 0], chest: [-8, 0, 0], head: [-14, 0, 0], uaL: [-150, 0, 24], faL: [-24, 0, 0], uaR: [-40, 0, -40], faR: [-60, 0, 0], thL: [-88, 0, 4], knL: [92, 0, 0], ftL: [18, 0, 0], thR: [12, 0, -4], knR: [14, 0, 0], ftR: [36, 0, 0] } },
    { t: 1, p: { hips: [4, 0, 0], spine: [-4, 0, 0], chest: [-8, 0, 0], head: [-10, 0, 0], uaL: [-96, 0, 48], faL: [-34, 0, 0], uaR: [-34, 0, -58], faR: [-40, 0, 0], thL: [-66, 0, 7], knL: [84, 0, 0], ftL: [22, 0, 0], thR: [2, 0, -7], knR: [34, 0, 0], ftR: [30, 0, 0] } },
  ]),
  webShotR: new Clip(0.34, GUARD, [
    { t: 0, p: {} },
    { t: 0.25, e: easeOut, p: { hips: [4, 14, 0], chest: [2, 26, 0], head: [-6, -30, 0], uaR: [-94, 0, -40], faR: [-4, 0, 0], hdR: [-40, 0, 0], uaL: [-10, 0, 34], faL: [-90, 0, 0] } },
    { t: 0.55, p: { hips: [4, 14, 0], chest: [2, 24, 0], head: [-6, -28, 0], uaR: [-98, 0, -38], faR: [-8, 0, 0], hdR: [-50, 0, 0], uaL: [-10, 0, 34], faL: [-90, 0, 0] } },
    { t: 1, p: {} },
  ]),
  yank: new Clip(0.5, GUARD, [
    { t: 0, p: { uaL: [-90, 0, 6], faL: [-4, 0, 0], uaR: [-90, 0, -6], faR: [-4, 0, 0], hips: [4, 0, 0], spine: [8, 0, 0], chest: [8, 0, 0] } },
    { t: 0.3, p: { uaL: [-92, 0, 4], faL: [-8, 0, 0], uaR: [-92, 0, -4], faR: [-8, 0, 0], hips: [8, 0, 0], spine: [12, 0, 0], chest: [10, 0, 0], hip: [0, -0.12, 0.06] } },
    { t: 0.55, e: easeIn, p: { uaL: [36, 0, 24], faL: [-108, 0, 0], uaR: [36, 0, -24], faR: [-108, 0, 0], hips: [-8, 0, 0], spine: [-10, 0, 0], chest: [-12, 0, 0], hip: [0, -0.2, -0.1], thL: [-58, 0, 9], knL: [56, 0, 0], thR: [-10, 0, -9], knR: [64, 0, 0] } },
    { t: 1, p: {} },
  ]),
  whirl: new Clip(0.7, GUARD, [
    { t: 0, p: { hip: [0, -0.3, 0], spine: [22, 0, 0], uaL: [-70, 0, -20], faL: [-70, 0, 0], uaR: [-70, 0, 20], faR: [-70, 0, 0], thL: [-70, 0, 9], knL: [90, 0, 0], thR: [-60, 0, -9], knR: [90, 0, 0] } },
    { t: 0.3, e: easeOut, p: { hip: [0, 0.02, 0], spine: [-10, 0, 0], chest: [-14, 0, 0], head: [-10, 0, 0], uaL: [-30, 0, 104], faL: [-4, 0, 0], hdL: [-40, 0, 0], uaR: [-30, 0, -104], faR: [-4, 0, 0], hdR: [-40, 0, 0], thL: [-16, 0, 14], knL: [12, 0, 0], thR: [8, 0, -14], knR: [10, 0, 0] } },
    { t: 0.75, p: { hip: [0, 0.0, 0], spine: [-10, 0, 0], chest: [-12, 0, 0], uaL: [-20, 0, 98], faL: [-6, 0, 0], uaR: [-20, 0, -98], faR: [-6, 0, 0], thL: [-16, 0, 14], knL: [16, 0, 0], thR: [8, 0, -14], knR: [14, 0, 0] } },
    { t: 1, p: {} },
  ]),
  hit: new Clip(0.36, GUARD, [
    { t: 0, p: {} },
    { t: 0.2, e: easeOut, p: { hip: [0, -0.1, -0.1], hips: [-10, 12, 0], spine: [-14, 8, 4], chest: [-16, 10, 6], head: [-22, 14, 0], uaL: [-30, 0, 50], faL: [-50, 0, 0], uaR: [-10, 0, -56], faR: [-40, 0, 0], thL: [-20, 0, 8], knL: [30, 0, 0], thR: [22, 0, -8], knR: [26, 0, 0] } },
    { t: 1, p: {} },
  ]),
  mantle: new Clip(0.42, {}, [
    { t: 0, p: { hips: [4, 0, 0], spine: [-4, 0, 0], head: [-20, 0, 0], uaL: [-168, 0, 8], faL: [-16, 0, 0], uaR: [-168, 0, -8], faR: [-16, 0, 0], thL: [-40, 0, 5], knL: [70, 0, 0], thR: [-10, 0, -5], knR: [40, 0, 0] } },
    { t: 0.45, p: { hip: [0, -0.1, 0], hips: [38, 0, 0], spine: [22, 0, 0], chest: [6, 0, 0], head: [-40, 0, 0], uaL: [-30, 0, 16], faL: [-40, 0, 0], uaR: [-30, 0, -16], faR: [-40, 0, 0], thL: [-116, 0, 14], knL: [120, 0, 0], thR: [-20, 0, -8], knR: [50, 0, 0] } },
    { t: 1, p: { hip: [0, -0.2, 0], hips: [16, 0, 0], spine: [14, 0, 0], head: [-18, 0, 0], uaL: [6, 0, 20], faL: [-36, 0, 0], uaR: [6, 0, -20], faR: [-36, 0, 0], thL: [-66, 0, 9], knL: [80, 0, 0], ftL: [-20, 0, 0], thR: [-40, 0, -9], knR: [74, 0, 0], ftR: [-26, 0, 0] } },
  ]),
  vault: new Clip(0.44, {}, [
    { t: 0, p: { hips: [16, 0, 0], spine: [12, 0, 0], uaL: [-60, 0, 10], faL: [-30, 0, 0], uaR: [-60, 0, -10], faR: [-30, 0, 0], thL: [-60, 0, 6], knL: [80, 0, 0], thR: [16, 0, -6], knR: [40, 0, 0] } },
    { t: 0.45, p: { hip: [0, 0.02, 0], hips: [24, 14, -26], spine: [10, 0, -8], head: [-20, 0, 20], uaL: [-20, 0, 60], faL: [-30, 0, 0], uaR: [-10, 0, -8], faR: [-6, 0, 0], thL: [-104, 0, 24], knL: [70, 0, 0], thR: [-96, 0, 20], knR: [84, 0, 0] } },
    { t: 1, p: { hips: [10, 0, 0], spine: [8, 0, 0], uaL: [10, 0, 24], faL: [-50, 0, 0], uaR: [-20, 0, -24], faR: [-60, 0, 0], thL: [-50, 0, 6], knL: [40, 0, 0], thR: [10, 0, -6], knR: [40, 0, 0] } },
  ]),
  // Враги.
  batSwing: new Clip(0.5, GUARD, [
    { t: 0, p: { chest: [0, -40, 0], uaR: [-60, 0, -70], faR: [-90, 0, 0], uaL: [-70, 0, -10], faL: [-90, 0, 0] } },
    { t: 0.42, e: easeIn, p: { hips: [8, 26, 0], chest: [10, 44, 0], head: [-8, -40, 0], uaR: [-78, 0, -10], faR: [-10, 0, 0], uaL: [-40, 0, 10], faL: [-90, 0, 0], hip: [0, -0.12, 0.1] } },
    { t: 1, p: {} },
  ]),
  aim: new Clip(0.4, GUARD, [
    { t: 0, p: {} },
    { t: 1, e: easeOut, p: { hips: [2, -30, 0], chest: [2, -14, 0], head: [-4, 40, 0], uaR: [-86, 0, 40], faR: [-8, 0, 0], uaL: [-78, 0, 60], faL: [-44, 0, 0] } },
  ]),
  smash: new Clip(0.7, GUARD, [
    { t: 0, p: { spine: [-16, 0, 0], chest: [-16, 0, 0], uaL: [-168, 0, 10], faL: [-50, 0, 0], uaR: [-168, 0, -10], faR: [-50, 0, 0], hip: [0, 0.02, -0.06] } },
    { t: 0.35, e: easeIn, p: { hip: [0, -0.34, 0.1], hips: [36, 0, 0], spine: [30, 0, 0], chest: [16, 0, 0], head: [-30, 0, 0], uaL: [-60, 0, 8], faL: [-14, 0, 0], uaR: [-60, 0, -8], faR: [-14, 0, 0], thL: [-90, 0, 14], knL: [92, 0, 0], thR: [-50, 0, -14], knR: [84, 0, 0] } },
    { t: 0.65, p: { hip: [0, -0.32, 0.1], hips: [34, 0, 0], spine: [28, 0, 0], chest: [16, 0, 0], head: [-28, 0, 0], uaL: [-58, 0, 8], faL: [-14, 0, 0], uaR: [-58, 0, -8], faR: [-14, 0, 0], thL: [-88, 0, 14], knL: [92, 0, 0], thR: [-48, 0, -14], knR: [84, 0, 0] } },
    { t: 1, p: {} },
  ]),
  getUp: new Clip(0.7, GUARD, [
    { t: 0, p: { hip: [0, -0.78, -0.1], hips: [-60, 0, 0], spine: [10, 0, 0], thL: [-30, 0, 10], knL: [60, 0, 0], thR: [-10, 0, -10], knR: [40, 0, 0], uaL: [20, 0, 40], uaR: [20, 0, -40] } },
    { t: 0.5, p: { hip: [0, -0.46, 0], hips: [30, 0, 0], spine: [26, 0, 0], thL: [-110, 0, 12], knL: [110, 0, 0], thR: [-20, 0, -12], knR: [100, 0, 0], uaL: [-50, 0, 14], uaR: [0, 0, -30] } },
    { t: 1, p: {} },
  ]),
} as const;
export type ClipName = keyof typeof CLIPS;

export const phaseWrap = (ph: number) => (ph > TAU ? ph - TAU : ph);
