import { BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, IcosahedronGeometry, Matrix4, Vector3 } from 'three';
import { RNG } from '../core/math';
import type { PropType } from './CityPlan';

/** Коды свечения деталей (читает шейдер реквизита). */
export const EMI = { NONE: 0, LAMP: 1, RED: 2, YELLOW: 3, GREEN: 4, WINDOW: 5, HEAD: 6, TAIL: 7, BEACON: 8, SIREN: 9 } as const;

interface Part {
  g: BufferGeometry;
  c: string;
  /** Деталь красится цветом экземпляра. */
  tint?: boolean;
  e?: number;
  r?: number;
  m?: number;
}
type Opt = Omit<Part, 'g' | 'c'>;

const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, o: Opt = {}): Part => ({ g: new BoxGeometry(w, h, d).translate(x, y, z), c, ...o });
const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, c: string, seg = 8, o: Opt = {}): Part => ({ g: new CylinderGeometry(r1, r0, h, seg).translate(x, y, z), c, ...o });
const cylX = (r: number, w: number, x: number, y: number, z: number, c: string, seg = 12, o: Opt = {}): Part => ({ g: new CylinderGeometry(r, r, w, seg).rotateZ(Math.PI / 2).translate(x, y, z), c, ...o });

const _c = new Color();

/** Собирает детали в один меш с атрибутами цвета и материала. */
export function assemble(parts: Part[]): BufferGeometry {
  let nv = 0, ni = 0;
  for (const p of parts) {
    nv += p.g.attributes.position.count;
    ni += p.g.index ? p.g.index.count : p.g.attributes.position.count;
  }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), mat = new Float32Array(nv * 4);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0, i = 0;
  for (const p of parts) {
    const n = p.g.attributes.position.count;
    pos.set(p.g.attributes.position.array, v * 3);
    nor.set(p.g.attributes.normal.array, v * 3);
    _c.set(p.c);
    for (let k = 0; k < n; k++) {
      col.set([_c.r, _c.g, _c.b], (v + k) * 3);
      mat.set([p.tint ? 1 : 0, p.e ?? 0, p.r ?? 0.75, p.m ?? 0.05], (v + k) * 4);
    }
    if (p.g.index) for (let k = 0; k < p.g.index.count; k++) idx[i++] = p.g.index.getX(k) + v;
    else for (let k = 0; k < n; k++) idx[i++] = v + k;
    v += n;
    p.g.dispose();
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('aCol', new BufferAttribute(col, 3));
  g.setAttribute('aMat', new BufferAttribute(mat, 4));
  g.setIndex(new BufferAttribute(idx, 1));
  return g;
}

/** Лофт вдоль Z: сечения-скруглённые прямоугольники [z, полуширина, низ, верх, скругление]. */
function loft(secs: number[][]): BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const ring = (s: number[]) => {
    const [z, w, y0, y1, r] = s;
    const k = Math.min(r, w * 0.9, (y1 - y0) * 0.45);
    const pts: [number, number][] = [
      [w, y0 + k * 0.6], [w, y1 - k], [w - k * 0.3, y1 - k * 0.3], [w - k, y1], [-w + k, y1], [-w + k * 0.3, y1 - k * 0.3], [-w, y1 - k], [-w, y0 + k * 0.6], [-w + k, y0], [w - k, y0],
    ];
    for (const [x, y] of pts) pos.push(x, y, z);
  };
  secs.forEach(ring);
  const N = 10;
  for (let s = 0; s < secs.length - 1; s++) for (let i = 0; i < N; i++) {
    const a = s * N + i, b = s * N + ((i + 1) % N), c = a + N, d = b + N;
    idx.push(a, b, c, b, d, c);
  }
  for (const [s, flip] of [[0, false], [secs.length - 1, true]] as const) {
    const base = pos.length / 3;
    ring(secs[s]);
    for (let i = 1; i < N - 1; i++) {
      if (flip) idx.push(base, base + i, base + i + 1);
      else idx.push(base, base + i + 1, base + i);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export type CarKind = 0 | 1 | 2 | 3;
/** 0 — седан, 1 — кроссовер, 2 — фургон, 3 — такси. */
export const CAR_SIZE: [number, number, number][] = [[0.92, 0.72, 2.25], [0.95, 0.86, 2.2], [1.0, 1.08, 2.5], [0.92, 0.72, 2.25]];

export function carGeometry(kind: CarKind, detail = true): BufferGeometry {
  const parts: Part[] = [];
  const paint: Opt = { tint: true, r: 0.26, m: 0.35 };
  const glass: Opt = { r: 0.06, m: 0.55 };
  const dark = '#101114';
  if (kind === 2) {
    parts.push({ g: loft([[-2.5, 0.92, 0.4, 2.02, 0.1], [-2.4, 0.98, 0.32, 2.1, 0.12], [1.0, 0.98, 0.3, 2.1, 0.12], [1.5, 0.97, 0.3, 1.94, 0.14], [2.05, 0.94, 0.3, 1.12, 0.14], [2.42, 0.88, 0.32, 0.98, 0.12], [2.5, 0.8, 0.4, 0.86, 0.1]]), c: '#fff', ...paint });
    parts.push({ g: loft([[1.08, 0.86, 1.18, 1.92, 0.06], [1.56, 0.86, 1.16, 1.86, 0.06], [2.09, 0.8, 1.1, 1.16, 0.03]]), c: '#1b242b', ...glass });
    for (const s of [-1, 1]) parts.push(box(0.02, 0.5, 0.78, s * 0.978, 1.48, 1.0, '#1b242b', glass), box(0.02, 0.2, 3.1, s * 0.985, 1.02, -0.9, '#e2ddd0', { r: 0.5 }));
  } else if (kind === 1) {
    parts.push({ g: loft([[-2.2, 0.78, 0.5, 0.9, 0.1], [-2.12, 0.88, 0.38, 1.06, 0.14], [-1.4, 0.94, 0.32, 1.1, 0.14], [0.2, 0.95, 0.3, 1.08, 0.12], [1.1, 0.94, 0.3, 1.04, 0.14], [1.85, 0.9, 0.33, 0.94, 0.16], [2.14, 0.82, 0.4, 0.8, 0.14], [2.2, 0.72, 0.46, 0.72, 0.1]]), c: '#fff', ...paint });
    parts.push({ g: loft([[-2.06, 0.76, 1.02, 1.12, 0.05], [-1.74, 0.74, 1.02, 1.64, 0.1], [-0.6, 0.75, 1.02, 1.71, 0.1], [0.35, 0.74, 1.02, 1.66, 0.1], [1.12, 0.76, 1.0, 1.07, 0.04]]), c: '#161c22', ...glass });
    parts.push({ g: loft([[-1.74, 0.66, 1.6, 1.68, 0.03], [-0.6, 0.69, 1.68, 1.745, 0.03], [0.3, 0.65, 1.62, 1.7, 0.03]]), c: '#fff', ...paint });
  } else {
    parts.push({ g: loft([[-2.25, 0.74, 0.44, 0.8, 0.1], [-2.16, 0.84, 0.34, 0.92, 0.12], [-1.4, 0.91, 0.27, 0.97, 0.14], [0.1, 0.92, 0.25, 0.95, 0.12], [1.05, 0.92, 0.25, 0.92, 0.14], [1.85, 0.87, 0.28, 0.8, 0.16], [2.18, 0.78, 0.34, 0.68, 0.12], [2.25, 0.66, 0.4, 0.6, 0.1]]), c: '#fff', ...paint });
    parts.push({ g: loft([[-1.72, 0.7, 0.9, 0.96, 0.03], [-1.0, 0.68, 0.9, 1.34, 0.1], [-0.2, 0.69, 0.9, 1.42, 0.1], [0.36, 0.68, 0.9, 1.37, 0.1], [1.2, 0.71, 0.86, 0.93, 0.03]]), c: '#161c22', ...glass });
    parts.push({ g: loft([[-1.02, 0.6, 1.3, 1.37, 0.03], [-0.2, 0.63, 1.39, 1.452, 0.03], [0.32, 0.6, 1.34, 1.405, 0.03]]), c: '#fff', ...paint });
    if (kind === 3) parts.push(box(0.6, 0.18, 0.26, 0, 1.55, -0.25, '#ffe9b0', { e: EMI.WINDOW }), box(1.86, 0.1, 1.5, 0, 0.72, -0.2, '#1d1d1f', { r: 0.5 }));
  }
  const L = kind === 2 ? 2.5 : kind === 1 ? 2.2 : 2.25;
  const hy = kind === 2 ? 0.76 : kind === 1 ? 0.78 : 0.64;
  for (const s of [-1, 1]) {
    parts.push(box(0.34, 0.13, 0.12, s * 0.6, hy, L - 0.09, '#f4f1e6', { e: EMI.HEAD, r: 0.1 }));
    parts.push(box(0.3, 0.14, 0.08, s * 0.62, hy + 0.08, -L + 0.07, '#8c1712', { e: EMI.TAIL, r: 0.2 }));
  }
  if (detail) {
    parts.push(box(1.1, 0.16, 0.08, 0, hy - 0.2, L - 0.05, dark), box(0.46, 0.1, 0.03, 0, hy - 0.16, -L + 0.02, '#d8d6cc'));
    const wr = kind === 0 || kind === 3 ? 0.33 : 0.38, wz = kind === 2 ? 1.6 : 1.38;
    for (const s of [-1, 1]) for (const z of [-wz, wz]) {
      parts.push(cylX(wr, 0.24, s * 0.82, wr, z, dark, 14, { r: 0.9 }), cylX(wr * 0.6, 0.26, s * 0.82, wr, z, '#9a9da2', 10, { r: 0.35, m: 0.7 }));
      if (kind !== 2) parts.push(box(0.16, 0.12, 0.08, s * 0.98, 1.0, 0.72, '#fff', paint));
    }
  } else parts.push(box(1.7, 0.4, 3.6, 0, 0.24, 0, dark));
  return assemble(parts);
}

const blob = (r: number, x: number, y: number, z: number, c: string, rng: RNG, det = 1, sy = 1): Part => {
  const g = new IcosahedronGeometry(r, det);
  const p = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + 0.16 * Math.sin(v.x * 5.1 + v.y * 3.7) * Math.cos(v.z * 4.3 + r * 9);
    p.setXYZ(i, v.x * k, v.y * k * sy, v.z * k);
  }
  g.computeVertexNormals();
  // Нормали от центра кроны дают мягкий объёмный свет.
  const n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  g.translate(x, y, z);
  void rng;
  return { g, c, tint: true, r: 0.9 };
};

export function treeFar(): BufferGeometry {
  const rng = new RNG(4);
  return assemble([cyl(0.2, 0.12, 3, 0, 1.5, 0, '#4b3a2c', 5), blob(1.75, 0, 4.4, 0, '#9fb06a', rng, 1, 0.95), blob(1.25, 0.85, 3.7, 0.3, '#8a9c5c', rng, 0), blob(1.2, -0.7, 3.8, -0.5, '#93a662', rng, 0)]);
}
export function treeTrunk(): BufferGeometry {
  const rng = new RNG(5);
  const parts = [cyl(0.24, 0.13, 3.4, 0, 1.7, 0, '#4b3a2c', 8)];
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26 + 0.4;
    const g = new CylinderGeometry(0.04, 0.09, 1.7, 5).translate(0, 0.85, 0);
    g.applyMatrix4(new Matrix4().makeRotationX(0.72)).applyMatrix4(new Matrix4().makeRotationY(a)).translate(0, 2.4 + i * 0.16, 0);
    parts.push({ g, c: '#4b3a2c' });
  }
  parts.push(blob(1.15, 0, 4.3, 0, '#46522c', rng, 1));
  return assemble(parts);
}
/** Листва: карточки с альфа-текстурой вокруг кроны, нормали — от центра. */
export function treeLeaves(): BufferGeometry {
  const rng = new RNG(11);
  const N = 62;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const c = new Vector3(0, 4.2, 0), p = new Vector3(), n = new Vector3(), a = new Vector3(), b = new Vector3();
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), t = i * 2.39996;
    n.set(Math.cos(t) * r, y, Math.sin(t) * r);
    const lob = 1 + 0.22 * Math.sin(t * 2.3) * r;
    p.copy(n).multiply(new Vector3(1.75 * lob, 1.5, 1.75 * lob)).multiplyScalar(rng.range(0.72, 1.06)).add(c);
    a.set(rng.range(-1, 1), rng.range(-0.4, 0.4), rng.range(-1, 1)).cross(n).normalize();
    b.crossVectors(n, a).addScaledVector(n, rng.range(-0.5, 0.5)).normalize();
    const s = rng.range(0.72, 1.1), k = pos.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(p.x + (a.x * u + b.x * v) * s, p.y + (a.y * u + b.y * v) * s, p.z + (a.z * u + b.z * v) * s);
      nor.push(n.x, n.y * 0.8 + 0.25, n.z);
      uv.push(u * 0.5 + 0.5, v * 0.5 + 0.5);
    }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  return g;
}

/** Геометрия реквизита. Размеры согласованы с коллайдерами. */
export function propGeometry(t: PropType): BufferGeometry {
  const steel = '#3c4246', wood = '#7a5534';
  const metal: Opt = { r: 0.45, m: 0.6 };
  switch (t) {
    case 'lamp':
      return assemble([cyl(0.15, 0.13, 0.7, 0, 0.35, 0, steel, 8, metal), cyl(0.09, 0.06, 6.6, 0, 3.9, 0, steel, 7, metal), box(0.08, 0.08, 1.9, 0, 7.15, 0.86, steel, metal), box(0.05, 0.05, 1.0, 0, 6.82, 0.42, steel, metal), box(0.3, 0.12, 0.72, 0, 7.12, 1.6, steel, metal), box(0.24, 0.05, 0.6, 0, 7.04, 1.6, '#fff2d6', { e: EMI.LAMP })]);
    case 'signal':
      return assemble([cyl(0.09, 0.08, 5.2, 0, 2.6, 0, steel, 7, metal), box(0.4, 1.16, 0.26, 0, 4.7, 0.1, '#1d2023'), ...([[5.06, '#ff4433', EMI.RED], [4.7, '#ffb52e', EMI.YELLOW], [4.34, '#3fe08a', EMI.GREEN]] as const).map(([y, c, e]) => ({ g: new CylinderGeometry(0.13, 0.13, 0.05, 12).rotateX(Math.PI / 2).translate(0, y, 0.25), c, e })), box(0.34, 0.04, 0.2, 0, 5.24, 0.3, '#1d2023')]);
    case 'bench':
      return assemble([box(1.7, 0.06, 0.16, 0, 0.45, -0.14, wood), box(1.7, 0.06, 0.16, 0, 0.45, 0.05, wood), box(1.7, 0.06, 0.16, 0, 0.45, 0.24, wood), box(1.7, 0.15, 0.05, 0, 0.7, -0.26, wood), box(1.7, 0.12, 0.05, 0, 0.9, -0.3, wood), box(0.06, 0.95, 0.5, -0.7, 0.42, 0, steel, metal), box(0.06, 0.95, 0.5, 0.7, 0.42, 0, steel, metal)]);
    case 'bin':
      return assemble([cyl(0.24, 0.27, 0.82, 0, 0.43, 0, '#3d5549', 10, metal), cyl(0.29, 0.2, 0.1, 0, 0.88, 0, steel, 10, metal)]);
    case 'hydrant':
      return assemble([cyl(0.14, 0.12, 0.56, 0, 0.28, 0, '#a83a28', 9), cyl(0.15, 0.03, 0.16, 0, 0.64, 0, '#a83a28', 9), cylX(0.06, 0.42, 0, 0.42, 0, '#8e8b82', 7, metal)]);
    case 'bollard':
      return assemble([cyl(0.09, 0.08, 0.8, 0, 0.4, 0, steel, 8, metal), cyl(0.1, 0.1, 0.1, 0, 0.68, 0, '#e8e0cc', 8)]);
    case 'ac':
      return assemble([box(1.9, 1.06, 1.4, 0, 0.69, 0, '#a7aaa8', { r: 0.55, m: 0.3 }), box(1.94, 0.1, 1.44, 0, 0.1, 0, steel), cyl(0.5, 0.5, 0.1, -0.38, 1.26, 0, '#26292c', 14), cyl(0.12, 0.12, 0.14, -0.38, 1.28, 0, '#8b8e8c', 8), box(0.5, 0.7, 0.04, 0.55, 0.7, 0.71, '#3a3e41'), box(0.18, 0.18, 0.9, 1.0, 0.36, -0.9, '#8f9391', metal)]);
    case 'tank': {
      const p = [cyl(1.24, 1.24, 3.2, 0, 3.5, 0, '#7d5c40', 16), cyl(1.36, 0.05, 1.0, 0, 5.6, 0, '#5b4a3c', 16), cyl(1.3, 1.3, 0.12, 0, 1.86, 0, steel, 16, metal)];
      for (const y of [2.3, 3.2, 4.1, 4.9]) p.push(cyl(1.27, 1.27, 0.07, 0, y, 0, '#33302c', 16, metal));
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) p.push(box(0.14, 1.8, 0.14, x * 0.9, 0.9, z * 0.9, steel, metal));
      return assemble([...p, box(0.05, 4.4, 0.4, 0, 2.6, 1.3, steel, metal)]);
    }
    case 'vent':
      return assemble([cyl(0.28, 0.28, 0.9, 0, 0.45, 0, '#9b9f9e', 10, metal), cyl(0.42, 0.1, 0.3, 0, 1.14, 0, '#8a8e8d', 10, metal), box(0.7, 0.12, 0.7, 0, 0.06, 0, steel)]);
    case 'dish': {
      const g = new ConeGeometry(0.72, 0.3, 16, 1, true).rotateX(-Math.PI / 2 - 0.6).translate(0, 1.05, 0.15);
      return assemble([cyl(0.06, 0.05, 1.0, 0, 0.5, 0, steel, 6, metal), { g, c: '#c9cbc8', r: 0.5 }, { g: g.clone().scale(0.995, 1, 0.995).translate(0, 0, 0.004), c: '#b3b5b2', r: 0.5 }, box(0.5, 0.1, 0.5, 0, 0.05, 0, '#77736b')]);
    }
    case 'mast':
      return assemble([cyl(0.16, 0.05, 10, 0, 5, 0, '#b9b4a8', 6, metal), box(1.6, 0.06, 0.06, 0, 4, 0, steel, metal), box(1.1, 0.06, 0.06, 0, 6.4, 0, steel, metal), box(0.06, 0.06, 1.2, 0, 5.2, 0, steel, metal), cyl(0.12, 0.12, 0.26, 0, 10.1, 0, '#ff3b2a', 8, { e: EMI.BEACON })]);
    case 'solar': {
      const g = new BoxGeometry(2, 0.05, 1.5).rotateX(-0.42).translate(0, 0.5, 0);
      return assemble([{ g, c: '#1c2f4e', r: 0.12, m: 0.4 }, box(0.06, 0.8, 0.06, -0.8, 0.4, -0.52, steel, metal), box(0.06, 0.8, 0.06, 0.8, 0.4, -0.52, steel, metal), box(0.06, 0.24, 0.06, -0.8, 0.12, 0.55, steel, metal), box(0.06, 0.24, 0.06, 0.8, 0.12, 0.55, steel, metal)]);
    }
    case 'planter': {
      const rng = new RNG(8);
      return assemble([box(1.8, 0.62, 1.8, 0, 0.31, 0, '#8f897c'), box(1.6, 0.06, 1.6, 0, 0.64, 0, '#3b2c20'), { ...blob(0.62, 0.2, 1.0, 0.1, '#7d9252', rng), tint: false }, { ...blob(0.48, -0.4, 0.92, -0.3, '#8fa35c', rng), tint: false }, { ...blob(0.4, -0.3, 0.86, 0.45, '#c98a5c', rng), tint: false }]);
    }
    case 'hatch':
      return assemble([box(3, 2.6, 3.2, 0, 1.3, 0, '#8d887d'), box(3.3, 0.14, 3.5, 0, 2.66, 0, '#5d5a54'), box(1, 2.05, 0.08, 0.4, 1.05, 1.62, '#4b5b5e', metal), box(0.5, 0.16, 0.16, 0.4, 2.3, 1.68, '#ffe7b8', { e: EMI.LAMP })]);
    case 'busStop':
      return assemble([box(4.2, 0.1, 1.7, 0, 2.46, 0, steel, metal), box(4.0, 2.0, 0.04, 0, 1.3, -0.75, '#5f7a84', { r: 0.08, m: 0.4 }), box(0.08, 2.4, 0.08, -2, 1.2, -0.75, steel, metal), box(0.08, 2.4, 0.08, 2, 1.2, -0.75, steel, metal), box(0.08, 2.4, 0.08, -2, 1.2, 0.7, steel, metal), box(2.2, 0.08, 0.42, -0.5, 0.48, -0.45, wood), box(0.1, 1.8, 1.1, 1.96, 1.25, -0.05, '#e8c25c', { e: EMI.WINDOW }), box(3.6, 0.05, 0.1, 0, 2.38, 0.4, '#fff2d6', { e: EMI.LAMP })]);
    case 'umbrella':
      return assemble([cyl(0.04, 0.03, 2.3, 0, 1.15, 0, '#d8d2c4', 6), cyl(1.35, 0.06, 0.5, 0, 2.35, 0, '#ffffff', 8, { tint: true, r: 0.85 }), cyl(0.42, 0.42, 0.05, 0, 0.74, 0, '#cfc8b8', 12), box(0.36, 0.44, 0.36, 0.75, 0.22, 0, wood), box(0.36, 0.44, 0.36, -0.72, 0.22, 0.12, wood)]);
    case 'crate':
      return assemble([box(1, 1, 1, 0, 0.5, 0, '#96713f'), box(1.03, 0.12, 1.03, 0, 0.08, 0, '#6f5230'), box(1.03, 0.12, 1.03, 0, 0.92, 0, '#6f5230'), box(0.12, 1.02, 1.03, -0.46, 0.5, 0, '#6f5230'), box(0.12, 1.02, 1.03, 0.46, 0.5, 0, '#6f5230')]);
    case 'dumpster':
      return assemble([box(2.1, 1.05, 1.3, 0, 0.66, 0, '#3f6a55', { r: 0.6, m: 0.2 }), box(2.2, 0.12, 1.4, 0, 1.24, 0, '#26322d'), box(0.1, 0.9, 1.32, -0.6, 0.66, 0, '#35594a'), box(0.1, 0.9, 1.32, 0.6, 0.66, 0, '#35594a')]);
    case 'kiosk':
      return assemble([box(2.8, 2.6, 2, 0, 1.3, 0, '#ffffff', { tint: true, r: 0.6 }), box(3.2, 0.16, 2.5, 0, 2.72, 0.1, '#4a4540'), box(2.3, 1.05, 0.06, 0, 1.62, 1.0, '#ffe2ae', { e: EMI.WINDOW }), box(2.6, 0.08, 0.5, 0, 1.02, 1.2, wood), box(2.5, 0.34, 0.08, 0, 2.42, 1.04, '#2b2622')]);
    case 'container': {
      const p: Part[] = [box(12.1, 2.6, 2.44, 0, 1.3, 0, '#ffffff', { tint: true, r: 0.7, m: 0.2 })];
      for (let i = 0; i < 24; i++) for (const s of [-1, 1]) p.push(box(0.2, 2.3, 0.06, -5.75 + i * 0.5, 1.3, s * 1.23, '#d9d9d9', { tint: true, r: 0.7, m: 0.2 }));
      return assemble([...p, box(0.05, 2.2, 0.08, 6.08, 1.3, 0.3, '#c8c4ba', metal), box(0.05, 2.2, 0.08, 6.08, 1.3, -0.3, '#c8c4ba', metal)]);
    }
    case 'awning': {
      const g = new BoxGeometry(3.5, 0.05, 1.32).rotateX(0.34).translate(0, 0.16, 0);
      return assemble([{ g, c: '#ffffff', tint: true, r: 0.9 }, box(3.5, 0.2, 0.03, 0, -0.14, 0.62, '#efe8d8')]);
    }
    case 'billboard':
      return assemble([box(10.4, 4.8, 0.36, 0, 4.6, 0, '#2c2f33'), box(0.28, 2.3, 0.28, -3.6, 1.15, 0, steel, metal), box(0.28, 2.3, 0.28, 3.6, 1.15, 0, steel, metal), box(10.4, 0.08, 0.9, 0, 2.12, 0.5, steel, metal), box(0.5, 0.1, 0.24, -2.6, 2.3, 0.9, '#fff2d6', { e: EMI.LAMP }), box(0.5, 0.1, 0.24, 2.6, 2.3, 0.9, '#fff2d6', { e: EMI.LAMP })]);
    default:
      return assemble([box(1, 1, 1, 0, 0.5, 0, '#888')]);
  }
}
