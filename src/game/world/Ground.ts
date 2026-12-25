import { BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { unitBox } from '../buildings/BuildingRenderer';
import { after, enhance } from '../render/materials';
import { bridgeArc } from './CityColliders';
import type { CityPlan, Patch } from './CityPlan';

const ROAD = /* glsl */ `
varying vec2 vRu;
varying vec3 vRp;
flat varying vec4 vSeg;
float rdRough = 0.93;
float band(float x, float w) { float f = fwidth(x) + 1e-4; return 1.0 - smoothstep(w - f * 0.5, w + f * 0.5, abs(x)); }
vec3 roadColor() {
  vec4 n0 = texture2D(uNoise, vRp.xz * 0.018);
  vec4 n1 = texture2D(uNoise, vRp.xz * 0.12);
  vec4 n2 = texture2D(uNoise, vRp.xz * 0.9);
  vec3 col = vec3(0.058, 0.06, 0.066) * (0.72 + 0.55 * n0.r) * (0.82 + 0.36 * n2.a);
  // Заплаты и трещины.
  col *= 1.0 - 0.28 * smoothstep(0.62, 0.66, n1.r);
  col *= 1.0 - 0.3 * smoothstep(0.86, 0.97, n1.b) * smoothstep(0.45, 0.7, n0.g);
  float u = vRu.x, v = vRu.y, L = vSeg.x, hw = vSeg.y, lanes = vSeg.z, type = vSeg.w;
  if (type < 0.5 || type > 1.5) {
    float laneW = (hw - 2.2) / lanes;
    float au = abs(u);
    // Колеи темнее оси полосы.
    float lu = fract(max(au, 0.0) / laneW);
    col *= 1.0 - 0.12 * (band(lu - 0.27, 0.1) + band(lu - 0.73, 0.1)) * step(au, lanes * laneW);
    float ends = min(v, L - v);
    float body = type > 1.5 ? 1.0 : smoothstep(6.0, 6.1, ends);
    float m = 0.0;
    if (lanes > 1.5) {
      m += band(au - 0.16, 0.06) * body;
      m += band(au - laneW, 0.07) * step(fract(v / 9.0), 0.36) * body;
    } else m += band(u, 0.07) * step(fract(v / 7.0), 0.42) * body;
    m += band(au - lanes * laneW - 0.05, 0.05) * body * 0.7;
    if (type < 0.5) {
      float cw = smoothstep(1.3, 1.36, ends) * (1.0 - smoothstep(4.3, 4.36, ends));
      m += cw * band(fract(u / 1.05) - 0.5, 0.26) * step(au, hw - 0.5);
      float inc = (L - v < v) ? step(u, -0.2) : step(0.2, u);
      m += inc * band(ends - 5.3, 0.22) * step(au, lanes * laneW);
    }
    m = clamp(m, 0.0, 1.0) * (0.5 + 0.5 * smoothstep(0.25, 0.6, n1.g)) * (0.8 + 0.2 * n2.g);
    col = mix(col, vec3(0.62, 0.61, 0.57), m * 0.88);
  }
  float pud = smoothstep(0.5, 0.64, n0.r * 0.6 + n1.g * 0.4) * uWet;
  rdRough = mix(mix(0.93, 0.5, uWet), 0.05, pud);
  return col * (1.0 - 0.42 * uWet);
}
`;

const PATCH = /* glsl */ `
varying vec3 vRp;
flat varying float vKind;
flat varying vec3 vPN;
flat varying vec2 vHalf;
varying vec2 vEdge;
float pvRough = 0.9;
float ph(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float grid(vec2 p, float w) { vec2 f = abs(fract(p) - 0.5); vec2 a = fwidth(p) + 1e-4; vec2 g = smoothstep(0.5 - w - a, 0.5 - w + a * 0.5, f); return max(g.x, g.y) * (1.0 - smoothstep(0.25, 0.7, max(a.x, a.y))); }
vec3 patchColor() {
  vec4 n0 = texture2D(uNoise, vRp.xz * 0.03);
  vec4 n1 = texture2D(uNoise, vRp.xz * 0.24);
  vec4 n2 = texture2D(uNoise, vRp.xz * 1.4);
  float edge = min(vHalf.x - abs(vEdge.x), vHalf.y - abs(vEdge.y));
  vec3 stone = vec3(0.34, 0.335, 0.32) * (0.8 + 0.3 * n0.r) * (0.85 + 0.3 * n2.a);
  if (vPN.y < 0.5) return stone * 0.8;
  vec3 col;
  if (vKind < 0.5) {
    vec2 p = vRp.xz / 0.9;
    col = vec3(0.265, 0.26, 0.25) * (0.86 + 0.22 * ph(floor(p))) * (0.76 + 0.42 * n0.r) * (0.88 + 0.24 * n2.a);
    col *= 1.0 - 0.38 * grid(p, 0.018);
    // Следы и жвачка.
    col *= 1.0 - 0.3 * smoothstep(0.74, 0.8, n1.g);
    col = mix(col, stone, 1.0 - smoothstep(0.24, 0.27, edge));
  } else if (vKind < 1.5) {
    vec2 p = vRp.xz / 1.8;
    float chk = mod(floor(p.x) + floor(p.y), 2.0);
    col = mix(vec3(0.36, 0.34, 0.3), vec3(0.25, 0.245, 0.24), chk) * (0.82 + 0.34 * n0.r) * (0.92 + 0.14 * n2.a);
    col *= 1.0 - 0.4 * grid(p, 0.01);
    pvRough = 0.55;
  } else if (vKind < 2.5) {
    col = mix(vec3(0.075, 0.12, 0.032), vec3(0.15, 0.19, 0.055), n0.r) * (0.66 + 0.68 * n1.g) * (0.7 + 0.6 * n2.a);
    col = mix(col, vec3(0.17, 0.13, 0.08), smoothstep(0.7, 0.86, n0.g) * 0.6);
    pvRough = 0.97;
  } else if (vKind < 3.5) {
    col = vec3(0.36, 0.31, 0.235) * (0.75 + 0.4 * n0.r) * (0.72 + 0.55 * n2.a);
  } else {
    col = vec3(0.23, 0.18, 0.13) * (0.62 + 0.7 * n0.r) * (0.7 + 0.6 * n2.a);
  }
  float pud = smoothstep(0.52, 0.66, n0.g * 0.55 + n1.r * 0.45) * uWet * step(vKind, 1.5);
  pvRough = mix(mix(pvRough, 0.55, uWet), 0.05, pud);
  return col * (1.0 - 0.38 * uWet);
}
`;

/** Дороги с разметкой, тротуары, газоны и дорожки парка. */
export class Ground {
  readonly group = new Group();

  constructor(plan: CityPlan) {
    this.group.add(this.roads(plan), this.patches(plan));
  }

  private roads(plan: CityPlan): Mesh {
    const pos: number[] = [], uv: number[] = [], seg: number[] = [], idx: number[] = [];
    const vert = (x: number, y: number, z: number, u: number, v: number, s: number[]) => {
      pos.push(x, y, z);
      uv.push(u, v);
      seg.push(...s);
      return pos.length / 3 - 1;
    };
    const X = plan.roadsX, Z = plan.roadsZ;
    for (let i = 0; i < X.length; i++) for (let j = 0; j < Z.length - 1; j++) {
      if (!plan.roadXExists(i, j)) continue;
      const { c, hw, lanes } = X[i];
      const a = Z[j].c + Z[j].hw, b = Z[j + 1].c - Z[j + 1].hw, s = [b - a, hw, lanes, 0];
      const q = [vert(c - hw, 0, a, -hw, 0, s), vert(c - hw, 0, b, -hw, b - a, s), vert(c + hw, 0, b, hw, b - a, s), vert(c + hw, 0, a, hw, 0, s)];
      idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
    for (let j = 0; j < Z.length; j++) for (let i = 0; i < X.length - 1; i++) {
      if (!plan.roadZExists(j, i)) continue;
      const { c, hw, lanes } = Z[j];
      const a = X[i].c + X[i].hw, b = X[i + 1].c - X[i + 1].hw;
      const strip = (x0: number, x1: number, type: number, n: number, y: (x: number) => number) => {
        const s = [x1 - x0, hw, lanes, type];
        let p0 = -1, p1 = -1;
        for (let k = 0; k <= n; k++) {
          const x = x0 + ((x1 - x0) * k) / n;
          const v0 = vert(x, y(x), c - hw, hw, x - x0, s), v1 = vert(x, y(x), c + hw, -hw, x - x0, s);
          if (k > 0) idx.push(p0, p1, v1, p0, v1, v0);
          p0 = v0;
          p1 = v1;
        }
      };
      const br = plan.bridges.find((q) => Math.abs(q.z - c) < 1 && a < q.x1 && b > q.x0);
      if (!br) strip(a, b, 0, 1, () => 0);
      else {
        strip(a, br.x0, 2, 1, () => 0);
        strip(br.x0, br.x1, 2, 28, (x) => bridgeArc(br, (x - br.x0) / (br.x1 - br.x0)).y + 0.012);
        strip(br.x1, b, 2, 1, () => 0);
      }
    }
    for (let i = 0; i < X.length; i++) for (let j = 0; j < Z.length; j++) {
      if (!plan.roadXExists(i, j) && !plan.roadXExists(i, j - 1) && !plan.roadZExists(j, i) && !plan.roadZExists(j, i - 1)) continue;
      const x0 = X[i].c - X[i].hw, x1 = X[i].c + X[i].hw, z0 = Z[j].c - Z[j].hw, z1 = Z[j].c + Z[j].hw, s = [1, 1, 1, 1];
      const q = [vert(x0, 0, z0, 0, 0, s), vert(x0, 0, z1, 0, 0, s), vert(x1, 0, z1, 0, 0, s), vert(x1, 0, z0, 0, 0, s)];
      idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    const nor = new Float32Array(pos.length);
    for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setAttribute('aRu', new BufferAttribute(new Float32Array(uv), 2));
    g.setAttribute('aSeg', new BufferAttribute(new Float32Array(seg), 4));
    g.setIndex(idx);
    const mat = enhance(new MeshStandardMaterial({ roughness: 0.93 }), 'road', (s) => {
      s.vertexShader = after('attribute vec2 aRu;\nattribute vec4 aSeg;\nvarying vec2 vRu;\nvarying vec3 vRp;\nflat varying vec4 vSeg;\n' + s.vertexShader, 'begin_vertex', 'vRu = aRu; vSeg = aSeg; vRp = position;');
      let f = s.fragmentShader.replace('void main() {', ROAD + '\nvoid main() {');
      f = after(f, 'map_fragment', 'diffuseColor.rgb = roadColor();');
      s.fragmentShader = after(f, 'roughnessmap_fragment', 'roughnessFactor = rdRough;');
    });
    const m = new Mesh(g, mat);
    m.receiveShadow = true;
    return m;
  }

  private patches(plan: CityPlan): InstancedMesh {
    const list: Patch[] = [...plan.patches];
    const b = plan.bounds, r = plan.river, X = plan.roadsX, Z = plan.roadsZ;
    const fill = (x0: number, z0: number, x1: number, z1: number) => list.push({ x: (x0 + x1) / 2, y: 0.03, z: (z0 + z1) / 2, w: x1 - x0, h: 0.6, d: z1 - z0, kind: 'pave' });
    const xl = X[0].c - X[0].hw, xr = X[X.length - 1].c + X[X.length - 1].hw, zt = Z[0].c - Z[0].hw, zb = Z[Z.length - 1].c + Z[Z.length - 1].hw;
    fill(b.x0, b.z0, xl, b.z1);
    fill(xr, b.z0, b.x1, b.z1);
    for (const [z0, z1] of [[b.z0, zt], [zb, b.z1]]) {
      fill(xl, z0, r.x0, z1);
      fill(r.x1, z0, xr, z1);
    }
    // Набережные: сплошные, кроме въездов на мосты.
    const x7 = X[7].c + X[7].hw, x8 = X[8].c - X[8].hw;
    let z = zt;
    for (const br of [...plan.bridges, null]) {
      const e = br ? br.z - br.hw : zb;
      fill(x7, z, r.x0, e);
      fill(r.x1, z, x8, e);
      if (br) z = br.z + br.hw;
    }
    const geo = unitBox(false);
    const kinds = { pave: 0, plaza: 1, grass: 2, path: 3, dirt: 4 };
    const kind = new Float32Array(list.length);
    const mat = enhance(new MeshStandardMaterial({ roughness: 0.9 }), 'patch', (s) => {
      s.vertexShader = after('attribute float aKind;\nvarying vec3 vRp;\nvarying vec2 vEdge;\nflat varying float vKind;\nflat varying vec3 vPN;\nflat varying vec2 vHalf;\n' + s.vertexShader, 'begin_vertex', `
        vRp = (instanceMatrix * vec4(position, 1.0)).xyz;
        vKind = aKind;
        vPN = normal;
        vHalf = vec2(instanceMatrix[0].x, instanceMatrix[2].z) * 0.5;
        vEdge = position.xz * vHalf * 2.0;`);
      let f = s.fragmentShader.replace('void main() {', PATCH + '\nvoid main() {');
      f = after(f, 'map_fragment', 'diffuseColor.rgb = patchColor();');
      s.fragmentShader = after(f, 'roughnessmap_fragment', 'roughnessFactor = pvRough;');
    });
    const mesh = new InstancedMesh(geo, mat, list.length);
    const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), sc = new Vector3();
    list.forEach((t, i) => {
      mesh.setMatrixAt(i, m.compose(p.set(t.x, t.y - t.h, t.z), q, sc.set(t.w, t.h, t.d)));
      kind[i] = kinds[t.kind];
    });
    geo.setAttribute('aKind', new InstancedBufferAttribute(kind, 1));
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    return mesh;
  }
}
