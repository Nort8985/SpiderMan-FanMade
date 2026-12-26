import { Bone, Euler, Group, Matrix4, Quaternion, Skeleton, Vector3 } from 'three';
import { clamp, DEG, quatFromBasis } from '../core/math';

/**
 * Скелет: 21 кость. Соглашения: персонаж смотрит вдоль +Z, левая сторона = +X.
 * Нейтральная поза — руки вдоль тела, конечности направлены вдоль -Y кости.
 * Отрицательный X поднимает руку/бедро вперёд; положительный X сгибает колено; отрицательный X сгибает локоть.
 */
export const BONE_NAMES = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'clL', 'uaL', 'faL', 'hdL',
  'clR', 'uaR', 'faR', 'hdR',
  'thL', 'knL', 'ftL', 'toL',
  'thR', 'knR', 'ftR', 'toR',
] as const;
export type BoneName = (typeof BONE_NAMES)[number];
export const BONE_COUNT = BONE_NAMES.length;

export const BI = {} as Record<BoneName, number>;
BONE_NAMES.forEach((n, i) => (BI[n] = i));

const PARENT_OF: Record<BoneName, BoneName | null> = {
  hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
  clL: 'chest', uaL: 'clL', faL: 'uaL', hdL: 'faL',
  clR: 'chest', uaR: 'clR', faR: 'uaR', hdR: 'faR',
  thL: 'hips', knL: 'thL', ftL: 'knL', toL: 'ftL',
  thR: 'hips', knR: 'thR', ftR: 'knR', toR: 'ftR',
};
export const PARENT: number[] = BONE_NAMES.map((n) => (PARENT_OF[n] ? BI[PARENT_OF[n]!] : -1));

export interface RigSpec {
  hipY: number;
  hipW: number;
  spine: number;
  chest: number;
  neck: number;
  head: number;
  clavY: number;
  shoulderW: number;
  upperArm: number;
  foreArm: number;
  thigh: number;
  shin: number;
  foot: number;
}

export const HERO_RIG: RigSpec = {
  hipY: 0.95, hipW: 0.098, spine: 0.1, chest: 0.19, neck: 0.222, head: 0.07,
  clavY: 0.185, shoulderW: 0.205, upperArm: 0.285, foreArm: 0.25, thigh: 0.435, shin: 0.405, foot: 0.125,
};

export type V3 = [number, number, number];
export type PoseSpec = Partial<Record<BoneName, V3>> & { hip?: V3 };

const _e = new Euler();
const _q = new Quaternion();
const _qa = new Quaternion();

/** Поза: локальные вращения костей и смещение таза. */
export class Pose {
  q = BONE_NAMES.map(() => new Quaternion());
  hip = new Vector3();

  reset(): this {
    for (const q of this.q) q.identity();
    this.hip.set(0, 0, 0);
    return this;
  }
  copy(p: Pose): this {
    for (let i = 0; i < BONE_COUNT; i++) this.q[i].copy(p.q[i]);
    this.hip.copy(p.hip);
    return this;
  }
  mix(a: Pose, b: Pose, t: number): this {
    // slerpQuaternions сначала копирует a, поэтому при записи в b меняем порядок.
    if (a === b) return this.copy(a);
    if (this === b) return this.mix(b, a, 1 - t);
    for (let i = 0; i < BONE_COUNT; i++) this.q[i].slerpQuaternions(a.q[i], b.q[i], t);
    this.hip.lerpVectors(a.hip, b.hip, t);
    return this;
  }
  /** Углы в градусах. */
  set(bone: BoneName, x: number, y = 0, z = 0): this {
    this.q[BI[bone]].setFromEuler(_e.set(x * DEG, y * DEG, z * DEG, 'XYZ'));
    return this;
  }
  add(bone: BoneName, x: number, y = 0, z = 0): this {
    this.q[BI[bone]].multiply(_q.setFromEuler(_e.set(x * DEG, y * DEG, z * DEG, 'XYZ')));
    return this;
  }
  spec(s: PoseSpec): this {
    for (const k in s) {
      if (k === 'hip') this.hip.set(...(s.hip as V3));
      else {
        const v = s[k as BoneName]!;
        this.set(k as BoneName, v[0], v[1], v[2]);
      }
    }
    return this;
  }
}

/** Зеркалит описание позы: левая сторона становится правой. */
export function mirrorSpec(s: PoseSpec): PoseSpec {
  const out: PoseSpec = {};
  for (const k in s) {
    if (k === 'hip') {
      out.hip = [-s.hip![0], s.hip![1], s.hip![2]];
      continue;
    }
    const v = s[k as BoneName]!;
    let n = k;
    if (k.endsWith('L')) n = k.slice(0, -1) + 'R';
    else if (k.endsWith('R')) n = k.slice(0, -1) + 'L';
    out[n as BoneName] = [v[0], -v[1], -v[2]];
  }
  return out;
}

const _d = new Vector3();
const _p = new Vector3();
const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();
const _m = new Vector3();
const _w = new Quaternion();

export class Rig {
  readonly root = new Group();
  readonly bones: Bone[];
  readonly offsets: Vector3[];
  readonly spec: RigSpec;
  /** Локальные вращения текущего кадра. */
  readonly q: Quaternion[] = BONE_NAMES.map(() => new Quaternion());
  readonly hip = new Vector3();
  /** Позиции и вращения костей в пространстве модели. */
  readonly wp: Vector3[] = BONE_NAMES.map(() => new Vector3());
  readonly wq: Quaternion[] = BONE_NAMES.map(() => new Quaternion());
  skeleton!: Skeleton;

  constructor(spec: RigSpec = HERO_RIG) {
    this.spec = spec;
    const s = spec;
    const off: Record<BoneName, V3> = {
      hips: [0, s.hipY, 0],
      spine: [0, s.spine, 0],
      chest: [0, s.chest, 0],
      neck: [0, s.neck, -0.012],
      head: [0, s.head, 0.012],
      clL: [0.035, s.clavY, 0],
      uaL: [s.shoulderW - 0.035, 0.005, -0.012],
      faL: [0, -s.upperArm, 0],
      hdL: [0, -s.foreArm, 0],
      clR: [-0.035, s.clavY, 0],
      uaR: [-(s.shoulderW - 0.035), 0.005, -0.012],
      faR: [0, -s.upperArm, 0],
      hdR: [0, -s.foreArm, 0],
      thL: [s.hipW, -0.03, 0],
      knL: [0, -s.thigh, 0],
      ftL: [0, -s.shin, 0],
      toL: [0, -0.045, s.foot],
      thR: [-s.hipW, -0.03, 0],
      knR: [0, -s.thigh, 0],
      ftR: [0, -s.shin, 0],
      toR: [0, -0.045, s.foot],
    };
    this.offsets = BONE_NAMES.map((n) => new Vector3(...off[n]));
    this.bones = BONE_NAMES.map((n, i) => {
      const b = new Bone();
      b.name = n;
      b.position.copy(this.offsets[i]);
      return b;
    });
    this.bones.forEach((b, i) => (PARENT[i] >= 0 ? this.bones[PARENT[i]].add(b) : this.root.add(b)));
  }

  /** Поза привязки: руки и ноги разведены, чтобы поверхности не слипались. */
  setBindPose() {
    for (const q of this.q) q.identity();
    this.hip.set(0, 0, 0);
    this.q[BI.uaL].setFromEuler(_e.set(0, 0, 52 * DEG));
    this.q[BI.uaR].setFromEuler(_e.set(0, 0, -52 * DEG));
    this.q[BI.thL].setFromEuler(_e.set(0, 0, 8 * DEG));
    this.q[BI.thR].setFromEuler(_e.set(0, 0, -8 * DEG));
    this.fk();
  }

  createSkeleton(): Skeleton {
    this.setBindPose();
    this.commit();
    this.root.updateMatrixWorld(true);
    const inv = this.bones.map((_, i) => new Matrix4().compose(this.wp[i], this.wq[i], new Vector3(1, 1, 1)).invert());
    this.skeleton = new Skeleton(this.bones, inv);
    return this.skeleton;
  }

  apply(p: Pose) {
    for (let i = 0; i < BONE_COUNT; i++) this.q[i].copy(p.q[i]);
    this.hip.copy(p.hip);
    this.fk();
  }

  /** Прямая кинематика в пространстве модели. */
  fk() {
    for (let i = 0; i < BONE_COUNT; i++) {
      const par = PARENT[i];
      if (par < 0) {
        this.wp[i].copy(this.offsets[i]).add(this.hip);
        this.wq[i].copy(this.q[i]);
      } else {
        this.wp[i].copy(this.offsets[i]).applyQuaternion(this.wq[par]).add(this.wp[par]);
        this.wq[i].multiplyQuaternions(this.wq[par], this.q[i]);
      }
    }
  }

  /**
   * Двухзвенная ИК. `pole` — куда должен смотреть сустав (локоть/колено) в пространстве модели.
   * `sign` = +1 для ног (колено вперёд), -1 для рук (локоть назад).
   */
  ik(upper: number, target: Vector3, pole: Vector3, sign: 1 | -1, weight = 1) {
    if (weight <= 0.001) return;
    const mid = upper + 1;
    const end = upper + 2;
    const l1 = this.offsets[mid].length();
    const l2 = this.offsets[end].length();
    const a = this.wp[upper];
    _d.subVectors(target, a);
    const dist = clamp(_d.length(), Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.999);
    if (_d.lengthSq() < 1e-8) return;
    _d.normalize();
    _p.copy(pole).addScaledVector(_d, -pole.dot(_d));
    if (_p.lengthSq() < 1e-6) _p.set(_d.y, -_d.x, 0.01);
    _p.normalize();
    const cosA = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
    const sinA = Math.sqrt(1 - cosA * cosA);
    _m.copy(a).addScaledVector(_d, l1 * cosA).addScaledVector(_p, l1 * sinA);

    // Верхнее звено.
    _y.subVectors(a, _m).normalize();
    _z.copy(_p).multiplyScalar(sign).addScaledVector(_y, -_p.dot(_y) * sign).normalize();
    _x.crossVectors(_y, _z).normalize();
    quatFromBasis(_w, _x, _y, _z);
    _qa.copy(this.wq[PARENT[upper]]).invert().multiply(_w);
    if (weight >= 0.999) this.q[upper].copy(_qa);
    else this.q[upper].slerp(_qa, weight);

    // Нижнее звено: тот же шарнир X.
    _y.copy(_m).sub(a).addScaledVector(_d, -dist).normalize();
    _z.crossVectors(_x, _y).normalize();
    const wLow = _qb;
    quatFromBasis(wLow, _x, _y, _z);
    _qa.copy(_w).invert().multiply(wLow);
    if (weight >= 0.999) this.q[mid].copy(_qa);
    else this.q[mid].slerp(_qa, weight);
    this.fk();
  }

  /** Поворачивает кость так, чтобы её ось -Y смотрела в направлении `dir` (пространство модели). */
  aim(bone: number, dir: Vector3, weight = 1) {
    if (weight <= 0.001) return;
    _y.set(0, -1, 0).applyQuaternion(this.wq[bone]);
    _qa.setFromUnitVectors(_y, _d.copy(dir).normalize());
    _w.multiplyQuaternions(_qa, this.wq[bone]);
    const par = PARENT[bone];
    if (par >= 0) _qa.copy(this.wq[par]).invert().multiply(_w);
    else _qa.copy(_w);
    this.q[bone].slerp(_qa, weight);
    this.fk();
  }

  /** Записывает результат в кости three.js. */
  commit() {
    for (let i = 0; i < BONE_COUNT; i++) this.bones[i].quaternion.copy(this.q[i]);
    this.bones[0].position.copy(this.offsets[0]).add(this.hip);
  }
}
const _qb = new Quaternion();
