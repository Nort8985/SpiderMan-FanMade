import {
  BufferAttribute, type BufferGeometry, Color, CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, SkinnedMesh, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { after, enhance } from '../render/materials';
import { mirrored, pair, type Prim, sculpt } from './BodySculptor';
import { BI, type BoneName, HERO_RIG, Rig } from './Rig';
import { ImportedSuit, type SuitId } from './ImportedSuit';
import { SilkRibbons } from './SilkRibbons';
import { addMaskLenses } from './SpiderDetails';

export interface SuitPalette {
  id: SuitId;
  name: string;
  base: string;
  dark: string;
  light: string;
  glow: string;
  /** Уровень, на котором костюм открывается. */
  level: number;
}

/** Два стартовых костюма. Идентификаторы прежних сохранений не меняются. */
export const SUITS: SuitPalette[] = [
  { id: 'classic', name: 'Классический', base: '#a80f24', dark: '#102c78', light: '#f4f7ff', glow: '#111114', level: 1 },
  { id: 'miles', name: 'Майлз Моралес', base: '#191c28', dark: '#bb1022', light: '#f5f7ff', glow: '#e32a36', level: 1 },
];

/** Мышцы героя. Координаты — в локальном пространстве костей, метры. */
const BODY: Prim[] = [
  { b: 'hips', ell: [0, -0.005, 0], r: [0.145, 0.092, 0.096] },
  ...pair('hips', [0.066, -0.056, -0.044], [0.074, 0.08, 0.068]),
  ...pair('hips', [0.074, -0.022, 0.012], [0.07, 0.076, 0.072]),
  { b: 'spine', ell: [0, 0.02, 0.002], r: [0.11, 0.12, 0.082] },
  { b: 'spine', ell: [0, 0.115, 0], r: [0.119, 0.12, 0.084] },
  // Косые мышцы и три сужающиеся пары прямой мышцы живота.
  ...pair('spine', [0.087, 0.085, 0.021], [0.038, 0.118, 0.054], [0, 0, -9]),
  ...pair('spine', [0.033, 0.034, 0.067], [0.031, 0.055, 0.022]),
  ...pair('spine', [0.036, 0.105, 0.073], [0.034, 0.037, 0.024]),
  ...pair('spine', [0.039, 0.163, 0.076], [0.036, 0.032, 0.025]),
  { b: 'chest', ell: [0, 0.055, -0.004], r: [0.162, 0.155, 0.103] },
  { b: 'chest', ell: [0, 0.145, -0.012], r: [0.166, 0.085, 0.091] },
  ...pair('chest', [0.081, 0.108, 0.068], [0.083, 0.068, 0.051], [0, -9, 9]),
  ...pair('chest', [0.111, 0.035, -0.036], [0.058, 0.144, 0.064], [0, 0, -17]),
  // Лопатки и продольные мышцы по обе стороны позвоночника.
  ...pair('chest', [0.091, 0.122, -0.073], [0.075, 0.079, 0.037], [0, 12, -18]),
  ...pair('spine', [0.034, 0.128, -0.064], [0.033, 0.161, 0.029]),
  ...pair('chest', [0.14, 0.14, -0.01], [0.075, 0.08, 0.075]),
  { b: 'chest', cone: [[0.03, 0.222, -0.02], [0.15, 0.186, -0.014]], r: [0.04, 0.047] },
  { b: 'chest', cone: [[-0.03, 0.222, -0.02], [-0.15, 0.186, -0.014]], r: [0.04, 0.047] },
  { b: 'neck', cone: [[0, -0.03, 0], [0, 0.075, 0.008]], r: [0.05, 0.047] },
  ...mirrored([
    { b: 'uaL', ell: [0.009, -0.024, 0], r: [0.061, 0.089, 0.061], rot: [0, 0, -10] },
    { b: 'uaL', cone: [[0, -0.04, 0], [0, -0.265, 0]], r: [0.045, 0.035] },
    { b: 'uaL', ell: [0.002, -0.152, 0.021], r: [0.043, 0.098, 0.039], rot: [-5, 0, 0] },
    { b: 'uaL', ell: [0.005, -0.126, -0.022], r: [0.045, 0.111, 0.037] },
    { b: 'faL', cone: [[0, 0, 0], [0, -0.245, 0]], r: [0.038, 0.027] },
    { b: 'faL', ell: [0.008, -0.074, 0.008], r: [0.042, 0.094, 0.04], rot: [0, 0, 6] },
    { b: 'faL', ell: [-0.014, -0.095, -0.01], r: [0.029, 0.106, 0.031], rot: [0, 0, -6] },
    { b: 'thL', cone: [[0, -0.03, 0], [0, -0.41, 0.002]], r: [0.078, 0.047] },
    { b: 'thL', ell: [0.006, -0.17, 0.022], r: [0.075, 0.17, 0.065] },
    { b: 'thL', ell: [0, -0.18, -0.024], r: [0.062, 0.16, 0.055] },
    { b: 'thL', ell: [-0.023, -0.33, 0.029], r: [0.037, 0.082, 0.035], rot: [0, 0, -8] },
    { b: 'thL', ell: [0.039, -0.224, 0.009], r: [0.041, 0.139, 0.052], rot: [0, 0, -6] },
    { b: 'knL', ell: [0, -0.004, 0.012], r: [0.048, 0.06, 0.048] },
    { b: 'knL', cone: [[0, -0.02, 0], [0, -0.37, -0.002]], r: [0.047, 0.035] },
    { b: 'knL', ell: [-0.014, -0.128, -0.029], r: [0.045, 0.116, 0.049], rot: [5, 0, 5] },
    { b: 'knL', ell: [0.022, -0.104, -0.024], r: [0.036, 0.099, 0.042], rot: [3, 0, -6] },
    { b: 'knL', ell: [0.016, -0.168, 0.019], r: [0.027, 0.139, 0.025], rot: [0, 0, -4] },
    { b: 'ftL', cone: [[0, 0.02, 0], [0, -0.034, -0.022]], r: [0.038, 0.034] },
    { b: 'ftL', cone: [[0, -0.04, 0], [0, -0.044, 0.1]], r: [0.034, 0.03] },
    { b: 'toL', cone: [[0.012, 0.002, 0], [0.012, -0.004, 0.056]], r: [0.026, 0.021] },
    { b: 'toL', cone: [[-0.014, 0.002, 0], [-0.013, -0.004, 0.05]], r: [0.026, 0.021] },
  ] as Prim[]),
];

const HEAD: Prim[] = [
  { b: 'head', ell: [0, 0.135, -0.012], r: [0.068, 0.078, 0.082] },
  { b: 'head', ell: [0, 0.108, 0.032], r: [0.064, 0.065, 0.062] },
  { b: 'head', ell: [0, 0.058, 0.038], r: [0.05, 0.05, 0.055] },
  { b: 'head', ell: [0, 0.025, 0.052], r: [0.028, 0.024, 0.03] },
  { b: 'head', cone: [[0, 0.015, -0.01], [0, 0.06, -0.004]], r: [0.043, 0.048] },
];

function handPrims(side: 1 | -1, fist: boolean): Prim[] {
  const b: BoneName = 'head'; // жёсткая геометрия в локальном пространстве кости кисти
  const x = (v: number) => -v * side; // ладонь обращена к бедру
  const out: Prim[] = [{ b, cone: [[0, 0.02, 0], [0, -0.03, 0]], r: [0.024, 0.022] }];
  if (fist) {
    out.push({ b, box: [x(0.006), -0.052, 0], h: [0.012, 0.028, 0.028], round: 0.012 });
    for (let i = 0; i < 4; i++) {
      const z = 0.03 - i * 0.02;
      out.push({ b, cone: [[x(0.004), -0.082, z], [x(0.032), -0.076, z]], r: [0.0115, 0.0105] });
      out.push({ b, cone: [[x(0.032), -0.076, z], [x(0.03), -0.052, z]], r: [0.0105, 0.009] });
    }
    out.push({ b, cone: [[x(0.012), -0.036, 0.036], [x(0.04), -0.062, 0.022]], r: [0.012, 0.0095] });
  } else {
    out.push({ b, box: [x(0.002), -0.052, 0], h: [0.012, 0.032, 0.03], round: 0.012 });
    for (let i = 0; i < 4; i++) {
      const z = 0.029 - i * 0.019;
      const len = [0.044, 0.052, 0.048, 0.04][i];
      const spread = (1.5 - i) * 0.004;
      out.push({ b, cone: [[x(0.002), -0.084, z], [x(0.008), -0.084 - len * 0.55, z + spread * 0.6]], r: [0.0125, 0.0115] });
      out.push({ b, cone: [[x(0.008), -0.084 - len * 0.55, z + spread * 0.6], [x(0.018), -0.084 - len, z + spread]], r: [0.011, 0.009] });
    }
    out.push({ b, cone: [[x(0.004), -0.03, 0.03], [x(0.012), -0.058, 0.052]], r: [0.014, 0.011] });
    out.push({ b, cone: [[x(0.012), -0.058, 0.052], [x(0.018), -0.078, 0.058]], r: [0.0105, 0.0085] });
  }
  return out;
}

const SUIT_GLSL = /* glsl */ `
varying vec3 vRest;
varying vec3 vPart;
uniform vec3 uBase;
uniform vec3 uDark;
uniform vec3 uLight;
uniform vec3 uGlow;
uniform float uHurt;
float suitGlow = 0.0;
float suitRough = 0.6;
vec2 suitBump = vec2(0.0);
float suitPx = 0.001;
float fillD(float d) { return 1.0 - smoothstep(-suitPx, suitPx, d); }
float lineD(float d, float w) { return fillD(abs(d) - w); }
float suitLine(float x, float width) {
  float aa = max(fwidth(x) * 1.35, 0.002);
  return 1.0 - smoothstep(width, width + aa, abs(fract(x + 0.5) - 0.5));
}
float suitWeb(vec2 q) {
  float a = suitLine((q.x + q.y) * 0.5, 0.005);
  float b = suitLine((q.x - q.y) * 0.5, 0.005);
  return max(a, b);
}
float headWeb(vec3 dir) {
  float az = atan(dir.x, dir.z);
  float el = asin(clamp(dir.y, -1.0, 1.0));
  vec2 q = vec2(az * 1.8, el * 2.2) - vec2(0.0, 0.15);
  float r = max(length(q), 0.01);
  float a = atan(q.y, q.x);
  float spoke = abs(fract(a / 0.5236 + 0.5) - 0.5) * 0.3927 * r;
  float ring = abs(fract(r * 4.5 + 0.5) - 0.5) / 4.5;
  float d = min(spoke, ring);
  float aa = max(fwidth(d), 0.0004);
  return 1.0 - smoothstep(0.0015, 0.0015 + aa, d);
}
float spiderMark(vec2 q) {
  float x = abs(q.x);
  float y = q.y;
  float abdomen = length(vec2(x * 0.92, (y + 0.012) * 1.35)) - 0.052;
  float head = length(vec2(x * 1.45, (y - 0.05) * 1.15)) - 0.028;
  float s = min(abdomen, head);
  vec2 a0 = vec2(0.01, 0.02);
  vec2 b0 = vec2(0.075, 0.052);
  vec2 b1 = vec2(0.085, 0.024);
  vec2 b2 = vec2(0.08, -0.01);
  vec2 b3 = vec2(0.065, -0.042);
  vec2 pa = vec2(x, y) - a0;
  vec2 d0 = b0 - a0; float h0 = clamp(dot(pa, d0) / dot(d0, d0), 0.0, 1.0);
  vec2 d1 = b1 - a0; float h1 = clamp(dot(pa, d1) / dot(d1, d1), 0.0, 1.0);
  vec2 d2 = b2 - vec2(0.012, 0.0); vec2 pa2 = vec2(x, y) - vec2(0.012, 0.0); float h2 = clamp(dot(pa2, d2) / dot(d2, d2), 0.0, 1.0);
  vec2 d3 = b3 - vec2(0.01, -0.01); vec2 pa3 = vec2(x, y) - vec2(0.01, -0.01); float h3 = clamp(dot(pa3, d3) / dot(d3, d3), 0.0, 1.0);
  s = min(s, length(pa - d0 * h0) - 0.008);
  s = min(s, length(pa - d1 * h1) - 0.0075);
  s = min(s, length(pa2 - d2 * h2) - 0.007);
  s = min(s, length(pa3 - d3 * h3) - 0.0065);
  return s;
}
vec3 suitColor() {
  vec3 p = vRest;
  vec3 fw = fwidth(p);
  suitPx = clamp(max(fw.x, max(fw.y, fw.z)) * 0.8, 0.0003, 0.02);
  float arm = vPart.x, leg = vPart.y;
  vec3 red = uBase;
  vec3 blue = uDark;
  vec3 col = red;
  vec2 webQ = vec2((p.x + p.z * 0.65) * 30.0, p.y * 34.0);
  float emblemMask = 0.0;
  if (arm > 0.55) {
    float ang = atan(p.z + 0.012, abs(p.x) - 0.17);
    float glove = p.y - (1.02 - 0.02 * max(cos(ang), 0.0));
    col = mix(blue, red, fillD(glove));
    col = mix(col, vec3(0.012), lineD(glove, 0.003));
    webQ = vec2(ang * 2.4, p.y * 27.0);
    suitRough = 0.44;
  } else if (leg > 0.5) {
    float ang = atan(p.z, abs(p.x) - 0.09);
    float boot = p.y - (0.33 + 0.04 * max(sin(ang), 0.0));
    col = mix(blue, red, fillD(boot));
    col = mix(col, vec3(0.012), lineD(boot, 0.004));
    webQ = vec2(ang * 2.2, p.y * 27.0);
    suitRough = 0.46;
  } else {
    float side = smoothstep(0.105, 0.155, abs(p.x) + max(0.0, 1.05 - p.y) * 0.05);
    float upper = smoothstep(1.34, 1.43, p.y);
    col = mix(red, blue, side * (1.0 - upper * 0.75));
    if (p.y > 1.43) col = red;
    vec2 mark = vec2(p.x, p.y - 1.25);
    float emblem = spiderMark(mark * 1.12);
    if (p.z < -0.015) emblem = spiderMark(vec2(p.x * 0.85, p.y - 1.28) * 1.12);
    if (abs(p.z) < 0.015) emblem = 1.0;
    emblemMask = fillD(emblem);
    col = mix(col, vec3(0.012, 0.01, 0.016), emblemMask);
    suitRough = 0.42;
  }
  float web = suitWeb(webQ) * (1.0 - emblemMask);
  vec3 ink = mix(col * 0.16, vec3(0.012), 0.35);
  col = mix(col, ink, web * 0.58);
  vec2 w = vec2(p.x + p.z * 0.7, p.y) * 180.0;
  float fade = 1.0 - smoothstep(0.4, 1.2, max(fwidth(w.x), fwidth(w.y)));
  suitBump = vec2(sin(w.x), sin(w.y)) * 0.035 * fade;
  return mix(col, vec3(1.0, 0.16, 0.08), uHurt * 0.55);
}
`;

const HEAD_GLSL = /* glsl */ `
varying vec3 vRest;
uniform vec3 uBase;
uniform vec3 uDark;
uniform vec3 uLight;
uniform vec3 uGlow;
uniform float uHurt;
float suitGlow = 0.0;
float suitRough = 0.42;
float suitPx = 0.002;
vec2 suitBump = vec2(0.0);
float fillD(float d) { return 1.0 - smoothstep(-suitPx, suitPx, d); }
float headWeb(vec3 dir) {
  float az = atan(dir.x, dir.z);
  float el = asin(clamp(dir.y, -1.0, 1.0));
  vec2 q = vec2(az * 1.8, el * 2.2) - vec2(0.0, 0.15);
  float r = max(length(q), 0.01);
  float a = atan(q.y, q.x);
  float spoke = abs(fract(a / 0.5236 + 0.5) - 0.5) * 0.3927 * r;
  float ring = abs(fract(r * 4.5 + 0.5) - 0.5) / 4.5;
  float d = min(spoke, ring);
  float aa = max(fwidth(d), 0.0004);
  return 1.0 - smoothstep(0.0015, 0.0015 + aa, d);
}
vec3 headColor() {
  vec3 p = vRest;
  vec3 fw = fwidth(p);
  suitPx = clamp(max(fw.x, max(fw.y, fw.z)) * 7.0, 0.002, 0.2);
  vec3 dir = normalize(p - vec3(0.0, 0.12, 0.0));
  vec3 col = uBase;
  float web = headWeb(dir);
  col = mix(vec3(0.09, 0.004, 0.012), col, 1.0 - web * 0.65);
  suitRough = 0.38;
  suitBump = vec2(sin(p.x * 420.0), sin(p.y * 420.0)) * 0.018;
  return mix(col, vec3(1.0, 0.16, 0.08), uHurt * 0.5);
}
`;

/** Превращает жёсткую деталь в часть общего скиннед-меша (вес 1 на одну кость). */
function attachRigid(geo: BufferGeometry, bone: number, bind: Matrix4, color: Color, glow: number): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.applyMatrix4(bind);
  const n = g.attributes.position.count;
  if (!g.attributes.color) {
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3);
    g.setAttribute('color', new BufferAttribute(c, 3));
  }
  const si = new Uint8Array(n * 4), sw = new Float32Array(n * 4), gl = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    si[i * 4] = bone;
    sw[i * 4] = 1;
    gl[i] = glow;
  }
  g.setAttribute('skinIndex', new BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new BufferAttribute(sw, 4));
  g.setAttribute('aGlow', new BufferAttribute(gl, 1));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'skinIndex', 'skinWeight', 'aGlow'].includes(k)) g.deleteAttribute(k);
  return g;
}

export class HeroModel {
  /** Корень в центре тела; сальто вращают `pivot`, а не корень. */
  readonly root = new Group();
  readonly pivot = new Group();
  readonly rig = new Rig(HERO_RIG);
  readonly ribbons = new SilkRibbons();
  private readonly models = new Map<SuitId, ImportedSuit>();
  private active?: ImportedSuit;
  private suit = SUITS[0];
  private readonly procedural: Mesh[] = [];
  private readonly grip = { L: 0, R: 0 };
  private readonly shot = { L: 0, R: 0 };
  private uniforms = {
    uBase: { value: new Color() }, uDark: { value: new Color() }, uLight: { value: new Color() }, uGlow: { value: new Color() }, uHurt: { value: 0 },
  };
  private hands: Record<'L' | 'R', { open: Mesh; fist: Mesh }>;
  private accMat: MeshStandardMaterial;
  private accTint = { uAccLight: { value: new Color() }, uAccGlow: { value: new Color() }, uAccDark: { value: new Color() } };
  /** Расстояние от центра тела до плоскости опоры. */
  footOffset = 0.88;

  constructor(detail: 'low' | 'high' = 'high') {
    const { rig } = this;
    this.root.add(this.pivot);
    this.pivot.add(rig.root);

    const cell = detail === 'high' ? 0.009 : 0.0145;
    const bodyGeo = sculpt(rig, BODY, { cell, blend: 0.009 });
    rig.createSkeleton();

    const bodyMat = enhance(new MeshStandardMaterial({ roughness: 0.6, metalness: 0.05 }), 'hero-body', (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = after('attribute vec3 aRest;\nattribute vec3 aPart;\nvarying vec3 vRest;\nvarying vec3 vPart;\n' + s.vertexShader, 'begin_vertex', 'vRest = aRest; vPart = aPart;');
      s.fragmentShader = s.fragmentShader.replace('void main() {', SUIT_GLSL + '\nvoid main() {');
      s.fragmentShader = after(s.fragmentShader, 'color_fragment', 'diffuseColor.rgb = suitColor();');
      s.fragmentShader = after(s.fragmentShader, 'roughnessmap_fragment', 'roughnessFactor = mix(suitRough, 0.25, uWet * 0.6);');
      s.fragmentShader = after(s.fragmentShader, 'normal_fragment_maps', 'normal = normalize(normal + vec3(suitBump, 0.0) * 0.5);');
      s.fragmentShader = after(s.fragmentShader, 'emissivemap_fragment', RIM + 'totalEmissiveRadiance += uGlow * suitGlow * (0.35 + 1.9 * uNight);');
    });
    const body = new SkinnedMesh(bodyGeo, bodyMat);
    this.addSkin(body);

    const headGeo = sculpt(null, HEAD, { cell: detail === 'high' ? 0.0062 : 0.009, blend: 0.011, rigid: true });
    const headMat = enhance(new MeshStandardMaterial({ roughness: 0.4, metalness: 0.08 }), 'hero-head', (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = after('varying vec3 vRest;\n' + s.vertexShader, 'begin_vertex', 'vRest = position;');
      s.fragmentShader = s.fragmentShader.replace('void main() {', HEAD_GLSL + '\nvoid main() {');
      s.fragmentShader = after(s.fragmentShader, 'color_fragment', 'diffuseColor.rgb = headColor();');
      s.fragmentShader = after(s.fragmentShader, 'roughnessmap_fragment', 'roughnessFactor = suitRough;');
      s.fragmentShader = after(s.fragmentShader, 'emissivemap_fragment', RIM + 'totalEmissiveRadiance += uGlow * suitGlow * (0.55 + 1.5 * uNight);');
    });
    const head = new Mesh(headGeo, headMat);
    head.name = 'spider-head';
    this.setup(head);
    head.scale.setScalar(1.04);
    addMaskLenses(head);
    rig.bones[BI.head].add(head);

    this.accMat = enhance(new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }), 'hero-acc', (s) => {
      Object.assign(s.uniforms, this.accTint, { uHurt: this.uniforms.uHurt });
      // Цвет вершин хранит веса палитры: R — светлый, G — светящийся, B — тёмный.
      s.vertexShader = after('attribute float aGlow;\nvarying float vGlow;\n' + s.vertexShader, 'begin_vertex', 'vGlow = aGlow;');
      s.fragmentShader = 'varying float vGlow;\nuniform vec3 uAccLight;\nuniform vec3 uAccGlow;\nuniform vec3 uAccDark;\nuniform float uHurt;\n' +
        s.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb = uAccLight * vColor.r + uAccGlow * vColor.g + uAccDark * vColor.b;');
      s.fragmentShader = after(s.fragmentShader, 'emissivemap_fragment', RIM + 'totalEmissiveRadiance += uAccGlow * vGlow * (0.6 + 2.0 * uNight);');
    });
    const acc = new SkinnedMesh(this.buildAccessories(), this.accMat);
    this.addSkin(acc);
    this.procedural.push(body, head, acc);

    const handMat = this.accMat;
    const handGeo = (side: 1 | -1, fist: boolean) => {
      const g = sculpt(null, handPrims(side, fist), { cell: detail === 'high' ? 0.0052 : 0.0075, blend: 0.0042, rigid: true });
      const n = g.attributes.position.count;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c[i * 3] = 1;
      g.setAttribute('color', new BufferAttribute(c, 3));
      g.setAttribute('aGlow', new BufferAttribute(new Float32Array(n), 1));
      return g;
    };
    const mk = (side: 'L' | 'R', fist: boolean) => {
      const m = new Mesh(handGeo(side === 'L' ? 1 : -1, fist), handMat);
      this.setup(m);
      m.visible = !fist;
      rig.bones[side === 'L' ? BI.hdL : BI.hdR].add(m);
      return m;
    };
    this.hands = { L: { open: mk('L', false), fist: mk('L', true) }, R: { open: mk('R', false), fist: mk('R', true) } };

    this.setSuit(SUITS[0]);
    rig.apply(IDLE_POSE);
    rig.commit();
  }

  private setup(m: Mesh) {
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
  }

  private addSkin(m: SkinnedMesh) {
    this.setup(m);
    this.rig.root.add(m);
    m.bind(this.rig.skeleton, new Matrix4());
  }

  private buildAccessories(): BufferGeometry {
    const { rig } = this;
    rig.setBindPose();
    const one = new Vector3(1, 1, 1);
    const bind = (b: BoneName) => new Matrix4().compose(rig.wp[BI[b]], rig.wq[BI[b]], one);
    const LIGHT = new Color(1, 0, 0), DARK = new Color(0, 0, 1);
    const parts: BufferGeometry[] = [];
    // Веб-шутеры на внутренней стороне запястий.
    for (const s of ['L', 'R'] as const) {
      const fore = bind(s === 'L' ? 'faL' : 'faR');
      const fb = s === 'L' ? BI.faL : BI.faR;
      const x = s === 'L' ? -0.04 : 0.04;
      const body = new CylinderGeometry(0.012, 0.014, 0.055, 8);
      body.translate(x, -0.2, 0.01);
      parts.push(attachRigid(body, fb, fore, DARK, 0));
      const cap = new CylinderGeometry(0.007, 0.009, 0.028, 8);
      cap.translate(x, -0.232, 0.012);
      parts.push(attachRigid(cap, fb, fore, LIGHT, 0));
    }
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    return merged;
  }

  async loadSuit(id: SuitId) {
    if (this.models.has(id)) return;
    const model = await ImportedSuit.load(this.rig, id);
    this.models.set(id, model);
    this.rig.root.add(model.root);
    this.setSuit(this.suit);
  }

  hasSuit(id: SuitId) { return this.models.has(id); }

  setSuit(p: SuitPalette) {
    this.suit = p;
    this.active = this.models.get(p.id);
    for (const model of this.models.values()) model.root.visible = model === this.active;
    for (const mesh of this.procedural) mesh.visible = !this.active;
    this.setGrip('L', this.grip.L, this.shot.L);
    this.setGrip('R', this.grip.R, this.shot.R);
    // Запасная геометрия нужна только при ошибке загрузки GLB.
    if (this.active) return;
    p = SUITS[0];
    this.uniforms.uBase.value.set(p.base);
    this.uniforms.uDark.value.set(p.dark);
    this.uniforms.uLight.value.set(p.light);
    this.uniforms.uGlow.value.set(p.glow);
    this.accTint.uAccDark.value.set('#1a1c20');
    this.accTint.uAccGlow.value.set('#9aa3ad');
    this.accTint.uAccLight.value.set(p.base);
    this.ribbons.mesh.visible = false;
  }

  setHurt(v: number) {
    this.uniforms.uHurt.value = v;
    this.active?.setHurt(v);
  }

  setFist(side: 'L' | 'R', fist: boolean) {
    this.setGrip(side, fist ? 1 : 0);
  }

  setGrip(side: 'L' | 'R', amount: number, shot = 0) {
    const h = this.hands[side];
    this.grip[side] = amount;
    this.shot[side] = shot;
    h.open.visible = !this.active && amount < 0.6;
    h.fist.visible = !this.active && amount >= 0.6;
    this.active?.setGrip(side, amount, shot);
  }

  /** Смещает модель так, чтобы плоскость ступней совпала с опорой. */
  setFootOffset(v: number) {
    this.footOffset = v;
    this.rig.root.position.y = -v;
  }

  /** Мировое положение ладони (точка выхода нити). Требует актуальных матриц. */
  handWorld(side: 'L' | 'R', out: Vector3): Vector3 {
    const b = this.rig.bones[side === 'L' ? BI.hdL : BI.hdR];
    return out.set(0, -0.055, 0).applyMatrix4(b.matrixWorld);
  }

  boneWorld(name: BoneName, out: Vector3): Vector3 {
    return out.setFromMatrixPosition(this.rig.bones[BI[name]].matrixWorld);
  }

  private aL = new Vector3();
  private aR = new Vector3();
  private back = new Vector3();
  private right = new Vector3();
  private core = new Vector3();

  updateRibbons(dt: number, wind: Vector3) {
    const m = this.rig.bones[BI.chest].matrixWorld;
    this.aL.set(0.075, 0.13, -0.102).applyMatrix4(m);
    this.aR.set(-0.075, 0.13, -0.102).applyMatrix4(m);
    this.back.set(0, 0, -1).transformDirection(m);
    this.right.set(1, 0, 0).transformDirection(m);
    this.core.set(0, 0, 0).applyMatrix4(m);
    this.ribbons.update(dt, [this.aL, this.aR], this.right, this.back, this.core, wind);
  }

  dispose() {
    for (const model of this.models.values()) model.dispose();
    this.root.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
  }
}

const RIM = /* glsl */ `
{
  float rimK = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
  totalEmissiveRadiance += mix(uHazeColor, vec3(1.0), 0.2) * rimK * 0.16;
}
`;
import { poseReady } from './HeroMotion';
import { Pose } from './Rig';
const IDLE_POSE = new Pose();
poseReady(IDLE_POSE, 0);
