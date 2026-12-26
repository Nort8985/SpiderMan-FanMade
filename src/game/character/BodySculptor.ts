import { BufferAttribute, BufferGeometry, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { DEG } from '../core/math';
import { BI, BONE_COUNT, BONE_NAMES, type BoneName, type Rig, type V3 } from './Rig';

/**
 * «Скульптор» тела: мышцы описываются эллипсоидами и конусами, объединяются гладким
 * минимумом в единое поле расстояний, а затем полигонизируются (surface nets).
 * Так получается цельная кожа с мягкими суставами вместо набора отдельных капсул.
 */
export type Prim =
  | { b: BoneName; cone: [V3, V3]; r: [number, number] }
  | { b: BoneName; ell: V3; r: V3; rot?: V3 }
  | { b: BoneName; box: V3; h: V3; round: number; rot?: V3 };

/** Отражает набор левых примитивов в правые. */
export function mirrored(prims: Prim[]): Prim[] {
  const out: Prim[] = [];
  const m = (v: V3): V3 => [-v[0], v[1], v[2]];
  for (const p of prims) {
    out.push(p);
    if (!p.b.endsWith('L')) continue;
    const b = (p.b.slice(0, -1) + 'R') as BoneName;
    if ('cone' in p) out.push({ b, cone: [m(p.cone[0]), m(p.cone[1])], r: p.r });
    else if ('ell' in p) out.push({ b, ell: m(p.ell), r: p.r, rot: p.rot && [p.rot[0], -p.rot[1], -p.rot[2]] });
    else out.push({ b, box: m(p.box), h: p.h, round: p.round, rot: p.rot && [p.rot[0], -p.rot[1], -p.rot[2]] });
  }
  return out;
}

/** Парные примитивы на осевых костях (грудь, таз): зеркало по X. */
export function pair(b: BoneName, ell: V3, r: V3, rot?: V3): Prim[] {
  return [
    { b, ell, r, rot },
    { b, ell: [-ell[0], ell[1], ell[2]], r, rot: rot && [rot[0], -rot[1], -rot[2]] },
  ];
}

interface Compiled {
  bone: number;
  kind: 0 | 1 | 2;
  a: Float32Array;
  inv: Float32Array;
  r: number[];
  min: V3;
  max: V3;
}

function compile(prims: Prim[], mats: Matrix4[], margin: number): Compiled[] {
  const v = new Vector3();
  const v2 = new Vector3();
  const m = new Matrix4();
  const q = new Quaternion();
  const e = new Euler();
  const one = new Vector3(1, 1, 1);
  return prims.map((p) => {
    const bm = mats[BI[p.b]];
    if ('cone' in p) {
      v.set(...p.cone[0]).applyMatrix4(bm);
      v2.set(...p.cone[1]).applyMatrix4(bm);
      const R = Math.max(p.r[0], p.r[1]) + margin;
      return {
        bone: BI[p.b], kind: 0 as const, a: new Float32Array([v.x, v.y, v.z, v2.x - v.x, v2.y - v.y, v2.z - v.z]), inv: new Float32Array(0), r: [p.r[0], p.r[1]],
        min: [Math.min(v.x, v2.x) - R, Math.min(v.y, v2.y) - R, Math.min(v.z, v2.z) - R] as V3,
        max: [Math.max(v.x, v2.x) + R, Math.max(v.y, v2.y) + R, Math.max(v.z, v2.z) + R] as V3,
      };
    }
    const c = 'ell' in p ? p.ell : p.box;
    const rot = p.rot ?? [0, 0, 0];
    m.compose(v.set(...c), q.setFromEuler(e.set(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG)), one).premultiply(bm);
    const cx = m.elements[12], cy = m.elements[13], cz = m.elements[14];
    const r = 'ell' in p ? p.r : ([p.h[0] + p.round, p.h[1] + p.round, p.h[2] + p.round] as V3);
    // Габарит повёрнутого эллипсоида.
    const el = m.elements;
    const ext = [0, 1, 2].map((i) => Math.hypot(el[i] * r[0], el[4 + i] * r[1], el[8 + i] * r[2]) + margin);
    const ext2 = 'ell' in p ? ext : [0, 1, 2].map((i) => Math.abs(el[i] * r[0]) + Math.abs(el[4 + i] * r[1]) + Math.abs(el[8 + i] * r[2]) + margin);
    m.invert();
    return {
      bone: BI[p.b], kind: ('ell' in p ? 1 : 2) as 1 | 2, a: new Float32Array(0), inv: new Float32Array(m.elements),
      r: 'ell' in p ? [...p.r] : [...p.h, p.round],
      min: [cx - ext2[0], cy - ext2[1], cz - ext2[2]] as V3, max: [cx + ext2[0], cy + ext2[1], cz + ext2[2]] as V3,
    };
  });
}

function dist(p: Compiled, x: number, y: number, z: number): number {
  if (p.kind === 0) {
    const a = p.a;
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const bb = a[3] * a[3] + a[4] * a[4] + a[5] * a[5];
    let h = bb > 1e-9 ? (px * a[3] + py * a[4] + pz * a[5]) / bb : 0;
    h = h < 0 ? 0 : h > 1 ? 1 : h;
    const dx = px - a[3] * h, dy = py - a[4] * h, dz = pz - a[5] * h;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - (p.r[0] + (p.r[1] - p.r[0]) * h);
  }
  const m = p.inv;
  const lx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const ly = m[1] * x + m[5] * y + m[9] * z + m[13];
  const lz = m[2] * x + m[6] * y + m[10] * z + m[14];
  if (p.kind === 1) {
    const ax = lx / p.r[0], ay = ly / p.r[1], az = lz / p.r[2];
    const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
    const bx = ax / p.r[0], by = ay / p.r[1], bz = az / p.r[2];
    const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
    return k1 < 1e-6 ? -Math.min(p.r[0], p.r[1], p.r[2]) : (k0 * (k0 - 1)) / k1;
  }
  const qx = Math.abs(lx) - p.r[0], qy = Math.abs(ly) - p.r[1], qz = Math.abs(lz) - p.r[2];
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - p.r[3];
}

export interface SculptOptions {
  /** Размер ячейки сетки, м. */
  cell: number;
  /** Мягкость слияния форм, м. */
  blend: number;
  /** true — геометрия в локальном пространстве одной кости, без весов. */
  rigid?: boolean;
}

export function sculpt(rig: Rig | null, prims: Prim[], opts: SculptOptions): BufferGeometry {
  const { cell, blend } = opts;
  const mats: Matrix4[] = [];
  const neutral: Matrix4[] = [];
  const one = new Vector3(1, 1, 1);
  if (rig) {
    rig.setBindPose();
    for (let i = 0; i < BONE_COUNT; i++) mats.push(new Matrix4().compose(rig.wp[i], rig.wq[i], one));
    for (const q of rig.q) q.identity();
    rig.fk();
    for (let i = 0; i < BONE_COUNT; i++) neutral.push(new Matrix4().compose(rig.wp[i], rig.wq[i], one).multiply(new Matrix4().copy(mats[i]).invert()));
  } else {
    for (let i = 0; i < BONE_COUNT; i++) mats.push(new Matrix4());
  }
  const margin = blend * 5;
  const list = compile(prims, mats, margin);

  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of list) for (let i = 0; i < 3; i++) {
    lo[i] = Math.min(lo[i], p.min[i]);
    hi[i] = Math.max(hi[i], p.max[i]);
  }
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 2;
  const ny = Math.ceil((hi[1] - lo[1]) / cell) + 2;
  const nz = Math.ceil((hi[2] - lo[2]) / cell) + 2;
  const f = new Float32Array(nx * ny * nz);
  const sxy = nx * ny;

  // Каждый примитив пишет только в свою область — сборка тела занимает десятки миллисекунд.
  for (const p of list) {
    const i0 = Math.max(0, Math.floor((p.min[0] - lo[0]) / cell)), i1 = Math.min(nx - 1, Math.ceil((p.max[0] - lo[0]) / cell));
    const j0 = Math.max(0, Math.floor((p.min[1] - lo[1]) / cell)), j1 = Math.min(ny - 1, Math.ceil((p.max[1] - lo[1]) / cell));
    const k0 = Math.max(0, Math.floor((p.min[2] - lo[2]) / cell)), k1 = Math.min(nz - 1, Math.ceil((p.max[2] - lo[2]) / cell));
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = dist(p, lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
      if (d < margin) f[k * sxy + j * nx + i] += Math.exp(-d / blend);
    }
  }
  for (let i = 0; i < f.length; i++) f[i] = f[i] > 1e-12 ? -blend * Math.log(f[i]) : margin;

  const pos: number[] = [];
  const nor: number[] = [];
  const index: number[] = [];
  const vert = new Int32Array(f.length).fill(-1);
  const c = new Float32Array(8);
  const edges = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = k * sxy + j * nx + i;
    let mask = 0;
    for (let n = 0; n < 8; n++) {
      const v = f[o + (n & 1) + ((n >> 1) & 1) * nx + (n >> 2) * sxy];
      c[n] = v;
      if (v < 0) mask |= 1 << n;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (let n = 0; n < 24; n += 2) {
      const a = edges[n], b = edges[n + 1];
      const va = c[a], vb = c[b];
      if (va < 0 === vb < 0) continue;
      const t = va / (va - vb);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t;
      sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
      cnt++;
    }
    vert[o] = pos.length / 3;
    pos.push(lo[0] + (i + sx / cnt) * cell, lo[1] + (j + sy / cnt) * cell, lo[2] + (k + sz / cnt) * cell);
    const gx = c[1] - c[0] + c[3] - c[2] + c[5] - c[4] + c[7] - c[6];
    const gy = c[2] - c[0] + c[3] - c[1] + c[6] - c[4] + c[7] - c[5];
    const gz = c[4] - c[0] + c[5] - c[1] + c[6] - c[2] + c[7] - c[3];
    const gl = Math.hypot(gx, gy, gz) || 1;
    nor.push(gx / gl, gy / gl, gz / gl);
  }
  // Усредняем нормали по рёбрам четырёхугольников без смещения силуэта.
  // Диагонали триангуляции не должны менять направление блика.
  const smooth = new Float32Array(nor);
  const blendEdge = (a: number, b: number) => {
    a *= 3; b *= 3;
    const dot = nor[a] * nor[b] + nor[a + 1] * nor[b + 1] + nor[a + 2] * nor[b + 2];
    if (dot <= 0.5) return;
    const weight = (dot - 0.5) * 0.5; // каждое ребро встречается дважды
    for (let j = 0; j < 3; j++) {
      smooth[a + j] += nor[b + j] * weight;
      smooth[b + j] += nor[a + j] * weight;
    }
  };
  const quad = (a: number, b: number, d: number, e: number, flip: boolean) => {
    if (a < 0 || b < 0 || d < 0 || e < 0) return;
    blendEdge(a, b); blendEdge(b, d); blendEdge(d, e); blendEdge(e, a);
    if (flip) index.push(a, d, b, a, e, d);
    else index.push(a, b, d, a, d, e);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = k * sxy + j * nx + i;
    const v = f[o] < 0;
    if (v !== f[o + 1] < 0) quad(vert[o - nx - sxy], vert[o - sxy], vert[o], vert[o - nx], !v);
    if (v !== f[o + nx] < 0) quad(vert[o - 1 - sxy], vert[o - 1], vert[o], vert[o - sxy], !v);
    if (v !== f[o + sxy] < 0) quad(vert[o - 1 - nx], vert[o - nx], vert[o], vert[o - 1], !v);
  }

  const geo = new BufferGeometry();
  const n = pos.length / 3;
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new BufferAttribute(smooth, 3));
  geo.normalizeNormals();
  geo.setIndex(n > 65535 ? new BufferAttribute(new Uint32Array(index), 1) : new BufferAttribute(new Uint16Array(index), 1));

  if (rig && !opts.rigid) {
    const si = new Uint8Array(n * 4);
    const sw = new Float32Array(n * 4);
    const rest = new Float32Array(n * 3);
    const part = new Float32Array(n * 3);
    const w = new Float32Array(BONE_COUNT);
    const kw = Math.max(0.013, blend * 0.9);
    const isArm = BONE_NAMES.map((b) => /^(ua|fa|hd)/.test(b));
    const isLeg = BONE_NAMES.map((b) => /^(th|kn|ft|to)/.test(b));
    const isHead = BONE_NAMES.map((b) => b === 'head');
    const v = new Vector3();
    const acc = new Vector3();
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      w.fill(0);
      for (const p of list) {
        if (x < p.min[0] || y < p.min[1] || z < p.min[2] || x > p.max[0] || y > p.max[1] || z > p.max[2]) continue;
        const d = dist(p, x, y, z);
        // Плавное затухание влияния кости вместо обрыва на границе бокса.
        const t = Math.min(1, Math.max(0, (margin - d) / kw));
        w[p.bone] += Math.exp(-Math.max(d, -0.01) / kw) * t * t * (3 - 2 * t);
      }
      let arm = 0, leg = 0, head = 0, sum = 0;
      for (let s = 0; s < 4; s++) {
        let best = 0, bi = 0;
        for (let b = 0; b < BONE_COUNT; b++) if (w[b] > best) { best = w[b]; bi = b; }
        si[i * 4 + s] = bi;
        sw[i * 4 + s] = best;
        sum += best;
        w[bi] = 0;
      }
      acc.set(0, 0, 0);
      for (let s = 0; s < 4; s++) {
        const ww = sum > 0 ? sw[i * 4 + s] / sum : s === 0 ? 1 : 0;
        sw[i * 4 + s] = ww;
        const b = si[i * 4 + s];
        if (isArm[b]) arm += ww;
        if (isLeg[b]) leg += ww;
        if (isHead[b]) head += ww;
        acc.addScaledVector(v.set(x, y, z).applyMatrix4(neutral[b]), ww);
      }
      rest.set([acc.x, acc.y, acc.z], i * 3);
      part.set([arm, leg, head], i * 3);
    }
    geo.setAttribute('skinIndex', new BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new BufferAttribute(sw, 4));
    geo.setAttribute('aRest', new BufferAttribute(rest, 3));
    geo.setAttribute('aPart', new BufferAttribute(part, 3));
  }
  return geo;
}
