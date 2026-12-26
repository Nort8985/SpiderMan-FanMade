import { Pose, Rig } from '../../game/character/Rig';
import { type MotionData, makeKey } from '../../game/character/MotionClip';
import { poseReady, poseRoll, poseFightIdle, poseStride, poseGlide, sampleAction, attackRotation } from '../../game/character/HeroMotion';
import { applyCrawl, CLIPS, type ClipName, poseDive, posePerch, poseSwim, poseSwing, poseZip, strideLength } from '../../game/character/Poses';
import { smoothstep, TAU } from '../../game/core/math';

const moves = {
  run: 'Бег', sprint: 'Спринт', walk: 'Ходьба', idle: 'Стойка', guard: 'Боевая стойка', swing: 'Раскачивание',
  fall: 'Падение', dive: 'Пикирование', zip: 'Рывок', wallrun: 'Бег по стене', crawl: 'Лазание', perch: 'На краю', swim: 'Плавание', roll: 'Перекат',
};
const clips = {
  jump: 'Прыжок', landSoft: 'Мягкая посадка', landHero: 'Сильная посадка', mantle: 'Подъём на крышу', vault: 'Через препятствие',
  webShotR: 'Выстрел паутиной', yank: 'Притягивание', jab: 'Джеб', cross: 'Кросс', hook: 'Хук', uppercut: 'Апперкот', kick: 'Удар ногой',
  spinKick: 'С разворота', airKick: 'Удар в воздухе', slam: 'Удар о землю', whirl: 'Вращение', hit: 'Получение удара',
} satisfies Partial<Record<ClipName, string>>;
export const names: Record<string, string> = { ...moves, ...clips, custom: 'Новая анимация' };
const speed: Record<string, number> = { run: 6.8, sprint: 12.8, walk: 1.7, wallrun: 9 };
const duration: Record<string, number> = { idle: 2.56, guard: 1.36, swing: 2.3, fall: 1.8, dive: 2, zip: 0.45, crawl: 1.25, perch: 3.9, swim: TAU / 7, roll: 0.52 };
const impacts: Partial<Record<ClipName, number>> = { jab: 0.42, cross: 0.44, hook: 0.46, kick: 0.42, spinKick: 0.45, uppercut: 0.48, airKick: 0.55, whirl: 0.3 };

export function preset(target: string): MotionData {
  const p = new Pose(), rig = new Rig(), v = speed[target], clip = target as ClipName;
  const seconds = v ? strideLength(v) / v : duration[target] ?? CLIPS[clip]?.dur ?? 1;
  const loop = target in moves && !['zip', 'roll', 'swing'].includes(target);
  const data: MotionData = { format: 'SpiderMotion/1', target, name: names[target], durationMs: Math.round(seconds * 1000), loop, ease: 'linear', keys: [] };
  const count = target === 'custom' ? 1 : 12;
  const times = Array.from({ length: count + (loop ? 0 : 1) }, (_, i) => Math.round(i * 1000 / count));
  const hit = impacts[clip];
  if (hit && !times.includes(hit * 1000)) times.push(hit * 1000);
  for (const at of times.sort((a, b) => a - b)) {
    const x = at / 1000, t = x * seconds, ph = TAU * x;
    let grip = 0;
    if (v) {
      poseStride(p, ph, v, target === 'wallrun' ? 1 : 0);
      grip = Math.round(17 + 38 * smoothstep(1, 8, v));
    } else switch (target) {
      case 'custom': case 'idle': poseReady(p, t); grip = 17; break;
      case 'guard': poseFightIdle(p, t); grip = 100; break;
      case 'fall': poseGlide(p, t, 0.6); break;
      case 'dive': poseDive(p, t); break;
      case 'zip': poseZip(p, t); grip = 100; break;
      case 'roll': poseRoll(p, x); p.hip.y -= 0.29 + 0.18 * Math.sin(Math.PI * x); break;
      case 'swim': poseSwim(p, ph, 1); break;
      case 'perch': posePerch(p, t); break;
      case 'swing': poseSwing(p, 2 * x - 1, t, 'R', Math.sin(Math.PI * x)); break;
      case 'crawl': applyCrawl(rig, p, ph, 1, 0); p.q.forEach((q, i) => q.copy(rig.q[i])); break;
      default: sampleAction(p, clip, x, hit); if (hit || clip === 'yank' || clip === 'slam') grip = 100;
    }
    const k = makeKey(at, p);
    k.hands[0] = k.hands[1] = grip;
    if (target === 'swing') k.hands[1] = 100;
    if (target === 'webShotR') k.hands[3] = Math.round(100 * smoothstep(0, 0.16, x) * smoothstep(0.8, 0.6, x));
    if (target === 'roll') k.pivot[0] = Math.round(360 * smoothstep(0, 1, x));
    if (target === 'spinKick' || target === 'whirl') k.pivot[1] = Math.round(360 * attackRotation(clip, x, hit!, target === 'spinKick' ? 1 : 1.5) / TAU);
    data.keys.push(k);
  }
  return data;
}
