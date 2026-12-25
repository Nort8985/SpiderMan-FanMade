import {
  BoxGeometry, type BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import { RNG } from '../core/math';
import { after, enhance } from '../render/materials';
import type { Preset } from '../render/Quality';
import { type CityPlan, type DetailBox, F, type Volume } from '../world/CityPlan';
import { buildFacadeTextures, type FacadeTextures } from './facades';

const CHUNK = 270;

const VERT = /* glsl */ `
attribute vec4 aA;
attribute vec3 aTintC;
attribute vec3 aGlassC;
flat varying vec4 vA;
flat varying vec3 vTintC;
flat varying vec3 vGlassC;
flat varying vec3 vFN;
flat varying vec2 vSize;
varying vec2 vFace;
varying vec3 vWPos;
`;

const FRAG = /* glsl */ `
flat varying vec4 vA;
flat varying vec3 vTintC;
flat varying vec3 vGlassC;
flat varying vec3 vFN;
flat varying vec2 vSize;
varying vec2 vFace;
varying vec3 vWPos;
uniform mediump sampler2DArray uFacA;
uniform mediump sampler2DArray uFacB;
uniform vec4 uFacDim[12];
vec3 bEmis = vec3(0.0);
vec3 bN = vec3(0.0, 1.0, 0.0);
float bRough = 0.9;
float bMetal = 0.0;
float bAO = 1.0;
float bRefl = 0.0;
vec3 h23(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
vec3 buildingColor() {
  bN = vFN;
  if (vFN.y > 0.5) {
    vec4 n0 = texture2D(uNoise, vWPos.xz * 0.045);
    vec4 n1 = texture2D(uNoise, vWPos.xz * 0.6);
    vec3 roof = mix(vec3(0.15, 0.152, 0.158), vTintC * 0.55, 0.3) * (0.62 + 0.6 * n0.r) * (0.82 + 0.36 * n1.a);
    vec2 jd = abs(fract(vFace / 6.0) - 0.5);
    roof *= 1.0 - 0.3 * smoothstep(0.488, 0.496, max(jd.x, jd.y));
    float pud = smoothstep(0.5, 0.62, n0.g) * uWet;
    bRough = mix(0.95, 0.07, pud);
    return roof * (1.0 - 0.45 * uWet);
  }
  vec4 dim = uFacDim[int(vA.x + 0.5)];
  vec2 cnt = max(vec2(1.0), floor(vSize / dim.xy + 0.5));
  vec2 c = vFace / vSize * cnt;
  vec2 fw = fwidth(c);
  float lod = smoothstep(0.22, 0.85, max(fw.x, fw.y));
  vec4 ta = texture(uFacA, vec3(c, vA.x));
  vec4 tb = texture(uFacB, vec3(c, vA.x));
  float al = ta.r * 1.25;
  vec3 T = cross(vec3(0.0, 1.0, 0.0), vFN);
  vec3 wall = mix(vec3(al), vTintC * al, ta.b);
  vec4 g0 = texture2D(uNoise, vec2(vFace.x * 0.024 + vA.y * 7.0, vFace.y * 0.006 + vA.y * 3.0));
  vec4 g1 = texture2D(uNoise, vFace * 0.1 + vA.y);
  wall *= (0.76 + 0.36 * g0.r) * (0.88 + 0.24 * g1.g);
  wall *= mix(0.7, 1.0, smoothstep(0.0, 3.2, vWPos.y)) * (1.0 - 0.22 * uWet);
  vec2 nt = (tb.rg * 2.0 - 1.0) * (1.0 - lod * 0.8);
  bN = normalize(vFN + T * nt.x + vec3(0.0, nt.y, 0.0));
  bAO = tb.b;
  bRough = mix(ta.a, ta.a * 0.5, uWet * 0.6);
  bRefl = smoothstep(0.2, 0.45, ta.g);
  if (bRefl < 0.01) return wall;

  float room = smoothstep(0.55, 0.95, ta.g);
  vec2 cr = vec2(c.x * dim.z, c.y);
  vec2 id = floor(cr);
  vec3 rnd = h23(id + floor(vA.y * 977.0));
  vec3 pane = h23(floor(c * vec2(dim.z, 1.0)) + 31.7 + floor(vA.y * 613.0));
  float p = vA.z * mix(0.05, 1.0, uNight);
  float on = mix(step(rnd.x, p), p, lod);
  vec3 lc = rnd.y < 0.62 ? vec3(1.0, 0.70, 0.38) : (rnd.y < 0.88 ? vec3(1.0, 0.88, 0.7) : vec3(0.6, 0.82, 1.0));
  float br = 0.45 + 1.0 * rnd.z * rnd.z;
  vec3 inside = vec3(0.34, 0.3, 0.26);
#ifdef INTERIOR
  if (lod < 0.97 && room > 0.01) {
    vec3 V = normalize(vWPos - cameraPosition);
    vec2 q = cr - id;
    vec2 rs = vec2(vSize.x / (cnt.x * dim.z), vSize.y / cnt.y);
    vec3 r = vec3(dot(V, T) / rs.x, V.y / rs.y, max(-dot(V, vFN), 0.001) / (rs.y * (1.1 + pane.z)));
    r.xy += step(abs(r.xy), vec2(1e-4)) * 1e-4;
    vec3 t3 = vec3((step(0.0, r.x) - q.x) / r.x, (step(0.0, r.y) - q.y) / r.y, 1.0 / r.z);
    float t = min(t3.x, min(t3.y, t3.z));
    vec3 h = vec3(q, 0.0) + r * t;
    vec3 wc = mix(vec3(0.62, 0.52, 0.4), vec3(0.4, 0.5, 0.55), pane.y) * (0.65 + 0.5 * pane.x);
    vec3 ic = wc * 0.82;
    if (t >= t3.y) ic = r.y > 0.0 ? vec3(0.8) + 1.6 * step(abs(h.x - 0.5), 0.14) * step(abs(h.z - 0.45), 0.16) : vec3(0.26, 0.18, 0.12);
    else if (t >= t3.z) {
      vec2 b = abs(h.xy - vec2(0.28 + 0.44 * pane.x, 0.56));
      ic = mix(wc, pane.zxy * 0.8, step(b.x, 0.12) * step(b.y, 0.13));
      ic = mix(ic, vec3(0.13, 0.09, 0.07), step(h.y, 0.2 + 0.16 * step(0.5, fract(h.x * 2.3 + pane.y))));
    }
    ic *= 1.0 - 0.5 * h.z;
    // Жалюзи опущены на случайную высоту.
    float bl = pane.z > 0.5 ? smoothstep(1.02 - pane.x * 0.62, 1.03 - pane.x * 0.62, q.y) : 0.0;
    ic = mix(ic, vec3(0.62, 0.58, 0.5) * (0.82 + 0.18 * step(0.5, fract(q.y * 26.0))), bl * 0.92);
    inside = mix(ic, inside, lod);
  }
#endif
  bEmis = inside * room * (on * lc * br * mix(0.5, 2.6, uNight) + uHazeColor * 0.1) * (1.0 - 0.3 * vA.w);
  bMetal = bRefl * vA.w;
  bRough = mix(bRough, 0.04 + 0.05 * pane.z, bRefl);
  vec3 tilt = vFN + (T * (pane.x - 0.5) + vec3(0.0, pane.y - 0.5, 0.0)) * 0.03 * (1.0 - lod);
  bN = normalize(mix(bN, tilt, bRefl));
  return mix(wall, vGlassC * mix(0.12, 0.8, vA.w), bRefl);
}
`;

const REFLECT = /* glsl */ `
reflectedLight.indirectDiffuse *= bAO;
reflectedLight.directDiffuse *= mix(0.6, 1.0, bAO);
#ifdef INTERIOR
if (bRefl > 0.01) {
  // В стёклах отражается условный силуэт квартала, а не только небо.
  vec3 Rw = reflect(normalize(cityWP - cameraPosition), cityWN);
  float az = atan(Rw.z, Rw.x);
  float sk = texture2D(uNoise, vec2(az * 0.33 + cityWP.x * 0.0009, cityWP.z * 0.0007 + az * 0.05)).r;
  float hz = 0.02 + 0.62 * floor(sk * 9.0) / 9.0 - cityWP.y * 0.0036;
  float open = smoothstep(hz, hz + 0.02, Rw.y);
  reflectedLight.indirectSpecular *= mix(1.0, mix(0.32, 1.0, open), bRefl);
}
#endif
`;

export function boxMaterial(): MeshStandardMaterial {
  return enhance(new MeshStandardMaterial({ roughness: 0.86, metalness: 0.02 }), 'box', (s) => {
    s.vertexShader = after('varying vec3 vBP;\nvarying vec3 vBN;\n' + s.vertexShader, 'begin_vertex', `
      vBP = (instanceMatrix * vec4(position, 1.0)).xyz;
      vBN = normalize(mat3(instanceMatrix) * normal);`);
    s.fragmentShader = 'varying vec3 vBP;\nvarying vec3 vBN;\n' + after(after(s.fragmentShader, 'color_fragment', /* glsl */ `
      vec3 bxn = abs(vBN);
      vec2 bxp = bxn.y > 0.6 ? vBP.xz : (bxn.x > bxn.z ? vBP.zy : vBP.xy);
      vec4 bx0 = texture2D(uNoise, bxp * 0.06);
      vec4 bx1 = texture2D(uNoise, bxp * 0.45);
      diffuseColor.rgb *= (0.7 + 0.46 * bx0.r) * (0.86 + 0.28 * bx1.g) * (1.0 - 0.3 * uWet);`), 'roughnessmap_fragment', 'roughnessFactor = mix(roughnessFactor, 0.3, uWet * step(0.6, vBN.y) * smoothstep(0.4, 0.6, bx0.g));');
  });
}

const _m = new Matrix4();
const _c = new Color();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();

/** Единичный бокс: основание в y = 0, без нижней грани (её не видно). */
export function unitBox(bottom: boolean): BufferGeometry {
  const g = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  if (!bottom) {
    const idx = Array.from(g.index!.array);
    idx.splice(18, 6);
    g.setIndex(idx);
  }
  g.deleteAttribute('uv');
  return g;
}

export function boxBatch(boxes: DetailBox[], mat: MeshStandardMaterial): InstancedMesh {
  const mesh = new InstancedMesh(unitBox(true), mat, boxes.length);
  boxes.forEach((b, i) => {
    mesh.setMatrixAt(i, _m.compose(_p.set(b.x, b.y, b.z), _q.identity(), _s.set(b.w, b.h, b.d)));
    mesh.setColorAt(i, _c.set(b.color));
  });
  mesh.computeBoundingSphere();
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Все здания города: инстансинг по крупным кварталам, один материал на все фасады. */
export class BuildingRenderer {
  readonly group = new Group();
  readonly detailMat = boxMaterial();
  private mat: MeshStandardMaterial;
  private tex: FacadeTextures;
  private u: Record<string, { value: unknown }>;
  private details: { mesh: InstancedMesh; x: number; z: number }[] = [];
  private range = 500;

  constructor(plan: CityPlan, q: Preset) {
    this.tex = buildFacadeTextures(q.tex, q.aniso);
    this.u = { uFacA: { value: this.tex.a }, uFacB: { value: this.tex.b }, uFacDim: { value: this.tex.dims } };
    this.mat = enhance(new MeshStandardMaterial({ roughness: 0.9, metalness: 0 }), 'building', (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = after(VERT + s.vertexShader, 'begin_vertex', /* glsl */ `
        vec3 bsz = vec3(instanceMatrix[0].x, instanceMatrix[1].y, instanceMatrix[2].z);
        vec3 bT = cross(vec3(0.0, 1.0, 0.0), normal);
        vA = aA; vTintC = aTintC; vGlassC = aGlassC; vFN = normal;
        if (abs(normal.y) > 0.5) { vSize = bsz.xz; vFace = (position.xz + 0.5) * bsz.xz; }
        else { vSize = vec2(abs(dot(bT, bsz)), bsz.y); vFace = vec2((dot(position, bT) + 0.5) * vSize.x, position.y * bsz.y); }
        vWPos = (instanceMatrix * vec4(position, 1.0)).xyz;`);
      let f = s.fragmentShader.replace('void main() {', FRAG + '\nvoid main() {');
      f = after(f, 'map_fragment', 'diffuseColor.rgb = buildingColor();');
      f = after(f, 'roughnessmap_fragment', 'roughnessFactor = bRough;');
      f = after(f, 'metalnessmap_fragment', 'metalnessFactor = bMetal;');
      f = after(f, 'normal_fragment_maps', 'normal = normalize((viewMatrix * vec4(bN, 0.0)).xyz);');
      f = after(f, 'emissivemap_fragment', 'totalEmissiveRadiance += bEmis;');
      s.fragmentShader = after(f, 'aomap_fragment', REFLECT);
    });
    this.setQuality(q);

    const vols = new Map<string, Volume[]>();
    const boxes = new Map<string, DetailBox[]>();
    const key = (x: number, z: number) => `${Math.floor((x - plan.bounds.x0) / CHUNK)},${Math.floor((z - plan.bounds.z0) / CHUNK)}`;
    const put = <T>(m: Map<string, T[]>, k: string, v: T) => (m.get(k) ?? m.set(k, []).get(k)!).push(v);
    for (const v of plan.volumes) put(vols, key(v.x, v.z), v);
    for (const b of plan.boxes) put(boxes, key(b.x, b.z), b);
    for (const list of vols.values()) this.addVolumes(list, true);
    this.addVolumes(this.skyline(), false);
    for (const list of boxes.values()) {
      const mesh = boxBatch(list, this.detailMat);
      this.group.add(mesh);
      this.details.push({ mesh, x: mesh.boundingSphere!.center.x, z: mesh.boundingSphere!.center.z });
    }
  }

  private addVolumes(list: Volume[], shadow: boolean) {
    const n = list.length;
    const geo = unitBox(false);
    const a = new Float32Array(n * 4), t = new Float32Array(n * 3), g = new Float32Array(n * 3);
    const mesh = new InstancedMesh(geo, this.mat, n);
    list.forEach((v, i) => {
      a.set([v.style, v.seed, v.lit, v.metal], i * 4);
      _c.set(v.tint).toArray(t, i * 3);
      _c.set(v.glass).toArray(g, i * 3);
      mesh.setMatrixAt(i, _m.compose(_p.set(v.x, v.y, v.z), _q.identity(), _s.set(v.w, v.h, v.d)));
    });
    geo.setAttribute('aA', new InstancedBufferAttribute(a, 4));
    geo.setAttribute('aTintC', new InstancedBufferAttribute(t, 3));
    geo.setAttribute('aGlassC', new InstancedBufferAttribute(g, 3));
    mesh.computeBoundingSphere();
    mesh.castShadow = mesh.receiveShadow = shadow;
    this.group.add(mesh);
  }

  /** Далёкий берег: силуэты домов за водой, до которых не добраться. */
  private skyline(): Volume[] {
    const rng = new RNG(551);
    const out: Volume[] = [];
    for (let i = 0; i < 230; i++) {
      const a = (i / 230) * Math.PI * 2 + rng.range(-0.02, 0.02);
      const r = rng.range(1050, 1650) + Math.abs(Math.cos(a)) * 120;
      const near = Math.sin(a * 3 + 1) * 0.5 + 0.5;
      const w = rng.range(26, 70);
      out.push({
        x: Math.sin(a) * r, y: -4, z: Math.cos(a) * r, w, d: rng.range(26, 60), h: rng.range(18, 60) + near * near * rng.range(20, 170),
        style: rng.pick([F.STRIP, F.STONE, F.DECO, F.PANEL, F.GLASS_A]), seed: rng.next(), lit: 0.45, tint: rng.pick(['#8c8a86', '#77777a', '#9a917f']), glass: '#7b96a6', metal: 0.4, b: -1,
      });
    }
    // Низкая полоса берега под силуэтами.
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      out.push({ x: Math.sin(a) * 1420, y: -4, z: Math.cos(a) * 1420, w: 330, d: 330, h: 9 + (i % 3) * 3, style: F.BLIND, seed: 0.3, lit: 0, tint: '#4c5a48', glass: '#000', metal: 0, b: -1 });
    }
    return out;
  }

  setQuality(q: Preset) {
    this.range = q.detailRange;
    const d = (this.mat.defines ??= {});
    if (q.interior !== 'INTERIOR' in d) {
      if (q.interior) d.INTERIOR = '';
      else delete d.INTERIOR;
      this.mat.needsUpdate = true;
    }
  }

  update(cam: Vector3) {
    for (const d of this.details) d.mesh.visible = Math.hypot(d.x - cam.x, d.z - cam.z) < this.range + CHUNK * 0.7;
  }
}
