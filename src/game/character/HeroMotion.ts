import { Vector3 } from 'three';
import { clamp, DEG, lerp, saturate, smoothstep, TAU } from '../core/math';
import { CLIPS, type ClipName, poseGuard, poseTuck, strideLength } from './Poses';
import { BI, HERO_RIG, Rig, type Pose } from './Rig';

// Только игрок: у толпы и противников остаются собственные циклы из Poses.
export function poseReady(p: Pose, time: number) {
  const breath = Math.sin(time * 2.45), shift = Math.sin(time * 0.95);
  const glance = Math.sin(time * 0.73) * smoothstep(0.25, 0.9, Math.sin(time * 1.24));
  p.reset().hip.set(0.014 + 0.012 * shift, -0.024 + 0.003 * breath, -0.012);
  p.set('hips', 4, -9, -1.5 * shift).set('spine', 4 - breath, 5, shift);
  p.set('chest', -5 - 1.5 * breath, 7 + shift * 2, 1).set('neck', -3, -2).set('head', 1 + breath, -1 + 12 * glance, -2);
  p.set('clL', 0, -4, 2 * breath).set('clR', 0, 4, -2 * breath);
  p.set('uaL', 3 + shift, -7, 14).set('faL', -23 - 3 * shift).set('hdL', 3, 5, -4);
  p.set('uaR', 8 - shift, 8, -13).set('faR', -20 + shift * 2).set('hdR', 5, -6, 4);
  p.set('thL', -18, 12, 6).set('knL', 18).set('ftL', -4, 0, -5);
  p.set('thR', -3, -4, -10).set('knR', 11).set('ftR', -12, 0, 9);
}

export function poseFightIdle(p: Pose, time: number) {
  poseGuard(p, time);
  const rock = Math.sin(4.6 * time), bounce = Math.sin(9.2 * time + 0.4);
  p.hip.set(-0.02 + 0.033 * rock, -0.125 + 0.014 * bounce, 0.025 * rock);
  p.add('spine', 3, -5 * rock, 4 * rock).add('head', -3, 4 * rock, -4 * rock);
  p.set('thL', -48 - 4 * rock, 12, 14).set('knL', 54 - 5 * bounce).set('ftL', -12, 0, -12);
  p.set('thR', -11 - 4 * rock, -9, -14).set('knR', 43 - 4 * bounce).set('ftR', -35, 0, 10);
  p.set('uaL', -54 + 6 * rock, -15, 13).set('faL', -76 - 8 * rock);
  p.set('uaR', -20 + 4 * rock, 16, -14).set('faR', -121 + 3 * bounce);
}

// Фаза ноль — звук касания земли в GroundState. Во время опоры стопа
// движется назад на пройденное расстояние, при переносе пятка догоняет бедро.
const { thigh, shin } = HERO_RIG;
function step(p: Pose, left: boolean, phase: number, stride: number, duty: number, run: number, sprint: number, wall: number) {
  const sign = left ? 1 : -1;
  const swing = saturate((phase - duty) / (1 - duty));
  const lift = Math.sin(Math.PI * swing) ** 2;
  const drive = Math.cos(TAU * phase + 0.08);
  const behind = Math.sin(TAU * swing) * lift;
  const reach = 0.5 * stride * duty;
  const track = phase < duty ? reach - phase * stride : -reach * Math.cos(Math.PI * swing) - behind * (0.09 + 0.22 * run);
  // В спринте растягиваем отвод ноги на часть полётной фазы. Носок
  // начинает уходить назад ещё до касания, пятка плавно меняет направление.
  const groundSprint = sprint * (1 - wall);
  const angle = TAU * (phase + 0.16);
  const sweep = 0.45 * Math.cos(angle) - 0.035 * Math.cos(3 * angle);
  const z = lerp(track, sweep, groundSprint);
  const push = smoothstep(0.55 * duty, duty, phase) * (1 - smoothstep(0.08, 0.78, swing));
  // Подъём пятки раньше выноса бедра: к моменту прохода колено уже опускается.
  const heel = lift * (1 + 0.33 * Math.sin(TAU * swing));
  const groundLift = lerp(lift, heel, run) * (0.085 + 0.105 * run + 0.095 * sprint);
  const wallLift = lift * (0.13 + 0.245 * run + 0.105 * sprint);
  const clearance = lerp(groundLift, wallLift, wall) + 0.075 * push;
  const y = Math.max(0.18, HERO_RIG.hipY - 0.03 + p.hip.y - 0.083 - clearance);
  const dist = clamp(Math.hypot(z, y), 0.16, thigh + shin - 0.001);
  const knee = Math.acos(clamp((dist * dist - thigh * thigh - shin * shin) / (2 * thigh * shin), -1, 1));
  const hip = -Math.atan2(z, y) - Math.atan2(shin * Math.sin(knee), thigh + shin * Math.cos(knee));
  const ankle = (hip + knee) / DEG;
  const toe = (26 + 19 * run) * push + 15 * lift - 7 * (1 - run) * Math.cos(TAU * phase);
  p.set(left ? 'thL' : 'thR', hip / DEG, sign * 2, sign * (2 + 5 * wall + 3 * lift));
  p.set(left ? 'knL' : 'knR', knee / DEG);
  p.set(left ? 'ftL' : 'ftR', clamp(toe - ankle, -42, 44), 0, -sign * 2);
  p.set(left ? 'toL' : 'toR', -22 * push * (1 - lift));
  const pump = Math.cos(TAU * phase - 0.18);
  p.set(left ? 'clL' : 'clR', 0, sign * (5 + run * 7) * pump, sign * (3 - 4 * drive));
  p.set(left ? 'uaL' : 'uaR', (23 + 26 * run + 12 * sprint) * pump + 4 * run - wall * 18, -sign * 12 * run, sign * (10 + 7 * run + wall * 18));
  p.set(left ? 'faL' : 'faR', -23 - 55 * run + drive * (7 + 20 * run) - sprint * 6);
  p.set(left ? 'hdL' : 'hdR', 5 * Math.sin(TAU * phase), -sign * 6, -sign * 4);
}

export function poseStride(p: Pose, ph: number, speed: number, wall = 0) {
  const run = smoothstep(2.4, 5.8, speed), sprint = smoothstep(7, 13, speed);
  const stride = strideLength(Math.min(16, speed));
  const phase = ((ph + 1.2) / TAU % 1 + 1) % 1;
  const duty = Math.min(lerp(0.59, 0.34, run), (0.62 + 0.19 * run) / stride);
  const cycle = TAU * phase, twist = Math.cos(cycle), support = Math.sin(cycle);
  const bounce = Math.cos(2 * (cycle - Math.PI * duty));
  const lean = 6 + run * 11 + sprint * 9 + wall * 12;
  p.reset().hip.set((0.027 - run * 0.013) * support, -0.056 - 0.035 * run - (0.038 * run - 0.022) * bounce, 0);
  p.set('hips', 0, (5 + run * 4) * twist, 0);
  p.set('spine', lean * 0.65, -(6 + 6 * run) * twist, -3 * support);
  p.set('chest', lean * 0.35 - 2 * bounce, -(7 + 5 * run) * twist, 1.5 * support);
  p.set('neck', -lean * 0.4, 4 * twist).set('head', -lean * 0.48 + bounce, (4 + 7 * run) * twist, support);
  step(p, true, (phase + 0.5) % 1, stride, duty, run, sprint, wall);
  step(p, false, phase, stride, duty, run, sprint, wall);
}

export function poseGlide(p: Pose, t: number, wind: number) {
  const ripple = Math.sin(6.7 * t) * wind, rock = Math.sin(2.2 * t);
  p.reset().set('hips', 11 + wind * 18, -14, 5 * rock).set('spine', -9, 6, 3 * rock);
  p.set('chest', -12 + ripple * 2, 14, -4 * rock).set('neck', -4, -3).set('head', -2 - wind * 12, -3, -3 * rock);
  p.set('uaL', -39 + 36 * wind, -12, 68 + 21 * wind + 5 * ripple).set('faL', -38 + 22 * wind).set('hdL', 18 + ripple * 7);
  p.set('uaR', 14 + 14 * wind, 8, -57 - 28 * wind + 4 * rock).set('faR', -25 + 12 * wind).set('hdR', 13 - ripple * 9);
  p.set('thL', -76 + 42 * wind, 9, 23 + 5 * rock).set('knL', 93 - 49 * wind).set('ftL', 23);
  p.set('thR', 6 - 20 * wind, -7, -13 + 4 * ripple).set('knR', 41 - 20 * wind).set('ftR', 34);
}

export function poseRoll(p: Pose, x: number) {
  const fold = smoothstep(0, 0.23, x) * smoothstep(1, 0.72, x);
  poseTuck(p, 0.63 + 0.37 * fold);
  p.add('hips', 8, -9, -13 * fold).add('chest', 6, 12, 9 * fold).add('head', 7, 19, 8);
  p.add('uaR', -34 * (1 - fold), 0, -16).add('faR', 38 * (1 - fold));
  p.add('thL', -14 * (1 - fold)).add('knR', -32 * smoothstep(0.7, 1, x));
}

// Дополнительное решение рук в пространстве героя. Не меняет хитбоксы или физику.
const solver = new Rig();
const target = new Vector3(), pole = new Vector3();
function strike(p: Pose, clip: ClipName, phase: number) {
  const left = clip === 'jab' || clip === 'hook';
  const arm = left ? BI.uaL : BI.uaR;
  const side = left ? 1 : -1;
  const hook = clip === 'hook', uppercut = clip === 'uppercut';
  const power = smoothstep(-0.2, 0, phase) * smoothstep(0.34, 0.07, phase);
  if (!power) return;
  solver.apply(p);
  const shoulder = solver.wp[arm];
  if (hook) {
    target.set(-0.035 - phase * 1.1, 1.43, 0.73);
    pole.set(1, 0.05, -0.4);
  } else if (uppercut) {
    target.set(-0.05, 1.67 + 1.1 * phase, 0.52);
    pole.set(-0.4, -1, 0.45);
  } else {
    target.set(side * 0.045, 1.42, shoulder.z + 0.52);
    pole.set(side * 0.5, -1, 0);
  }
  solver.ik(arm, target, pole, -1, power);
  p.q[arm].copy(solver.q[arm]);
  p.q[arm + 1].copy(solver.q[arm + 1]);
}

// На контакте правая нога направлена вперёд. Завершаем вращение целым
// числом оборотов, чтобы после «вихря» не было скачка на 180 градусов.
export function attackRotation(clip: ClipName, progress: number, hitAt: number, turns: number) {
  const x = saturate(progress / 0.8);
  if (clip !== 'spinKick') return TAU * Math.round(turns) * smoothstep(0, 1, x);
  const hit = hitAt / 0.8;
  const contactTurn = Math.floor(turns / 2) + 0.266;
  return TAU * (x < hit ? contactTurn * (x / hit) ** 2
    : turns - (turns - contactTurn) * ((1 - x) / (1 - hit)) ** 2);
}

// Синхронизация кадра полного разгибания с hitAt конкретного приёма.
const contact: Partial<Record<ClipName, number>> = {
  jab: 0.44, cross: 0.45, hook: 0.48, uppercut: 0.5, kick: 0.44, spinKick: 0.45, airKick: 0.3, whirl: 0.3,
};
export function sampleAction(p: Pose, clip: ClipName, progress: number, hitAt?: number) {
  const t = saturate(progress), mark = contact[clip];
  let x = t;
  if (mark && hitAt && hitAt < 1) {
    x = t < hitAt ? mark * t / hitAt : mark + (1 - mark) * (t - hitAt) / (1 - hitAt);
  }
  CLIPS[clip].sample(p, x);
  const envelope = Math.sin(Math.PI * x);
  if (mark) {
    const wind = Math.sin(Math.PI * saturate(x / mark));
    const follow = Math.sin(Math.PI * saturate((x - mark) / (1 - mark)));
    const left = clip === 'jab' || clip === 'hook';
    const side = left ? 1 : -1;
    p.hip.x += side * (0.033 * wind - 0.052 * follow);
    p.hip.y -= 0.042 * wind + 0.025 * follow;
    p.add('spine', 5 * wind, side * (9 * wind - 8 * follow), -side * 6 * envelope);
    p.add('neck', -3 * wind, -side * (11 * wind - 6 * follow));
    if (clip === 'kick' || clip === 'spinKick' || clip === 'airKick') {
      p.add('knR', 23 * wind + 39 * follow).add('thR', -14 * wind - 12 * follow);
      p.add('uaL', 16 * follow, -15 * envelope, 14 * wind).add('uaR', -19 * follow, 8 * wind, -14 * envelope);
      p.add('ftL', 8 * envelope, 21 * envelope);
    } else {
      p.add(left ? 'clL' : 'clR', 0, -side * 16 * envelope, side * 8 * envelope);
      p.add(left ? 'faL' : 'faR', -12 * wind - 24 * follow);
      p.add(left ? 'hdL' : 'hdR', -6 * envelope, side * 16 * envelope);
      p.add(left ? 'uaR' : 'uaL', -14 * envelope, 0, side * 6 * follow);
      if (clip !== 'whirl') strike(p, clip, x - mark);
    }
  } else if (clip === 'jump') {
    p.add('chest', -5 * envelope, 18 * envelope).add('head', 4 * envelope, -12 * envelope);
    p.add('uaR', 47 * envelope, 8 * envelope, -10 * envelope).add('thL', -15 * envelope, 0, 12 * envelope);
  } else if (clip === 'landHero' || clip === 'landSoft') {
    const deep = clip === 'landHero';
    const brace = smoothstep(0, 0.14, x) * smoothstep(0.86, 0.47, x);
    const lift = smoothstep(0.22, 0.63, x) * smoothstep(1, 0.68, x);
    p.hip.y += 0.04 * lift + (deep ? 0.02 : -0.004) * brace;
    p.add('spine', -8 * lift, 4 * brace, 4 * brace).add('head', (deep ? -26 : -12) * lift, 12 * lift);
    p.add('uaL', -24 * lift, 0, 11 * brace).add('hdR', 35 * brace);
  } else if (clip === 'vault' || clip === 'mantle') {
    const vault = clip === 'vault';
    p.add('chest', -8 * envelope, (vault ? 18 : -10) * envelope).add('head', 3 * envelope, -8 * envelope);
    p.add('thL', -13 * envelope, 0, 15 * envelope).add('knR', 22 * envelope);
    p.add('uaL', 19 * envelope, 0, (vault ? 24 : 9) * envelope).add('hdR', 46 * envelope);
  } else if (clip === 'webShotR' || clip === 'yank') {
    p.add('clR', 0, 16 * envelope, -6 * envelope).add('chest', 0, 8 * envelope, -6 * envelope).add('head', 0, -8 * envelope);
  } else if (clip === 'hit' || clip === 'slam') {
    p.add('hips', 0, -8 * envelope, 9 * envelope).add('head', 9 * envelope, -16 * envelope).add('uaL', 22 * envelope);
  }
}
