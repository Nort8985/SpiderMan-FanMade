import { Euler } from 'three';
import { DEG, lerp, saturate, easeInOut } from '../core/math';
import { BI, BONE_NAMES, Pose, type BoneName, type V3 } from './Rig';

// Общий для игры и редактора формат. Время — тысячные доли клипа,
// смещение таза — мм, локальные углы — градусы XYZ, кисти — проценты.
export interface MotionKey {
  at: number;
  mm: V3;
  rot: Partial<Record<BoneName, V3>>;
  pivot: V3;
  hands: [number, number, number, number]; // хват Л, П; жест паутины Л, П
}
export interface MotionData {
  format: 'SpiderMotion/1';
  target: string;
  name: string;
  durationMs: number;
  loop: boolean;
  ease: 'linear' | 'smooth' | 'hold';
  keys: MotionKey[];
}

const e = new Euler();
const degrees = (v: number) => Math.round(v / DEG * 10) / 10;
export function angles(p: Pick<Pose, 'q'>, bone: BoneName): V3 {
  e.setFromQuaternion(p.q[BI[bone]], 'XYZ');
  return [degrees(e.x), degrees(e.y), degrees(e.z)];
}
export function makeKey(at: number, p: Pose): MotionKey {
  const rot: MotionKey['rot'] = {};
  for (const name of BONE_NAMES) {
    const v = angles(p, name);
    if (v.some(Boolean)) rot[name] = v;
  }
  return { at, mm: p.hip.toArray().map(x => Math.round(x * 1000)) as V3, rot, pivot: [0, 0, 0], hands: [0, 0, 0, 0] };
}

function readPose(out: Pose, k: MotionKey) {
  out.reset().spec(k.rot);
  out.hip.set(...k.mm).multiplyScalar(0.001);
}

/** Один и тот же проигрыватель для экспортированного текста и вида в редакторе. */
export class MotionSample {
  readonly pose = new Pose();
  readonly pivot: V3 = [0, 0, 0];
  readonly hands = [0, 0, 0, 0];
  private end = new Pose();

  sample(data: MotionData, fraction: number) {
    const u = saturate(fraction) * 1000;
    const keys = data.keys;
    let i = 0;
    while (i + 1 < keys.length && keys[i + 1].at <= u) i++;
    const a = keys[i], b = keys[i + 1] ?? (data.loop ? keys[0] : a);
    const s = a === b ? 0 : (u - a.at) / ((keys[i + 1]?.at ?? 1000) - a.at);
    const w = data.ease === 'hold' ? Math.floor(s) : data.ease === 'smooth' ? easeInOut(s) : s;
    readPose(this.pose, a);
    if (w) {
      readPose(this.end, b);
      this.pose.mix(this.pose, this.end, w);
    }
    for (let j = 0; j < 3; j++) this.pivot[j] = lerp(a.pivot[j], b.pivot[j], w);
    for (let j = 0; j < 4; j++) this.hands[j] = lerp(a.hands[j], b.hands[j], w);
    return this;
  }

  key(at: number): MotionKey {
    const k = makeKey(at, this.pose);
    k.pivot = this.pivot.map(Math.round) as V3;
    k.hands = this.hands.map(Math.round) as MotionKey['hands'];
    return k;
  }
}

export function exportMotion(data: MotionData) {
  return `Перенеси эту анимацию в игру для обоих костюмов. Используй MotionSample из src/game/character/MotionClip.ts, сохрани позы, длительность и интерполяцию.\n${JSON.stringify(data)}`;
}

export function parseMotion(text: string): MotionData {
  if (text.length > 200000) throw Error('Слишком большой текст');
  const d: MotionData = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  const invalid = () => { throw Error('Неверные данные SpiderMotion/1'); };
  const limits = (v: number[], max: number, count = 3, min = -max) =>
    Array.isArray(v) && v.length === count && v.every(x => Number.isFinite(x) && x >= min && x <= max);
  if (d?.format !== 'SpiderMotion/1' || !Array.isArray(d.keys) || !d.keys.length || d.keys.length > 128 ||
    typeof d.name !== 'string' || d.name.length > 64 || typeof d.target !== 'string' || !/^[a-zA-Z0-9_-]{1,40}$/.test(d.target) ||
    !Number.isInteger(d.durationMs) || d.durationMs < 100 || d.durationMs > 30000 || typeof d.loop !== 'boolean' ||
    !['linear', 'smooth', 'hold'].includes(d.ease) || d.keys[0].at !== 0) invalid();
  let last = -1;
  for (const k of d.keys) {
    if (!Number.isInteger(k.at) || k.at <= last || k.at > 1000 || !limits(k.mm, 3000) || !limits(k.pivot, 1440) ||
      !limits(k.hands, 100, 4, 0) || !k.rot || typeof k.rot !== 'object' || Array.isArray(k.rot)) invalid();
    for (const [bone, v] of Object.entries(k.rot)) if (!BONE_NAMES.includes(bone as BoneName) || !limits(v, 180)) invalid();
    last = k.at;
  }
  return d;
}
