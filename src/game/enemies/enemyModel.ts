import { BoxGeometry, type BufferGeometry, Color, CylinderGeometry, LatheGeometry, Mesh, MeshStandardMaterial, SkinnedMesh, Matrix4, Vector2, Group } from 'three';
import { mirrored, type Prim, sculpt } from '../character/BodySculptor';
import { BI, HERO_RIG, Rig, type RigSpec } from '../character/Rig';
import { after, enhance } from '../render/materials';

export type EnemyType = 'thug' | 'bat' | 'gunner' | 'agile' | 'brute' | 'boss';

export interface EnemySpec {
  name: string;
  hp: number;
  speed: number;
  damage: number;
  reach: number;
  /** Длительность замаха, с. */
  wind: number;
  cool: number;
  mass: number;
  halfH: number;
  radius: number;
  scale: number;
  /** Сколько нитей нужно, чтобы обездвижить. */
  snare: number;
  xp: number;
  heavy: boolean;
}

export const SPECS: Record<EnemyType, EnemySpec> = {
  thug: { name: 'Короед', hp: 42, speed: 5.2, damage: 9, reach: 1.75, wind: 0.62, cool: 1.5, mass: 82, halfH: 0.5, radius: 0.36, scale: 1, snare: 3, xp: 12, heavy: false },
  bat: { name: 'Долбила', hp: 52, speed: 4.9, damage: 14, reach: 2.1, wind: 0.74, cool: 1.9, mass: 88, halfH: 0.5, radius: 0.36, scale: 1.03, snare: 3, xp: 15, heavy: false },
  gunner: { name: 'Гвоздарь', hp: 34, speed: 4.6, damage: 11, reach: 24, wind: 0.95, cool: 2.4, mass: 74, halfH: 0.5, radius: 0.34, scale: 0.98, snare: 2, xp: 16, heavy: false },
  agile: { name: 'Блоха', hp: 38, speed: 7.6, damage: 9, reach: 2, wind: 0.46, cool: 1.2, mass: 66, halfH: 0.48, radius: 0.33, scale: 0.95, snare: 3, xp: 18, heavy: false },
  brute: { name: 'Кувалда', hp: 135, speed: 3.7, damage: 24, reach: 2.6, wind: 0.95, cool: 2.4, mass: 190, halfH: 0.62, radius: 0.52, scale: 1.24, snare: 6, xp: 40, heavy: true },
  boss: { name: 'Жернов', hp: 520, speed: 4.9, damage: 27, reach: 3.1, wind: 0.85, cool: 1.7, mass: 260, halfH: 0.72, radius: 0.58, scale: 1.4, snare: 8, xp: 220, heavy: true },
};

interface Style { top: string; bottom: string; mask: string; accent: string; eye: string }
const STYLE: Record<EnemyType, Style> = {
  thug: { top: '#4a4640', bottom: '#2c2d31', mask: '#b06a34', accent: '#c4773a', eye: '#e9ff9a' },
  bat: { top: '#6b3a26', bottom: '#33302d', mask: '#cdb48a', accent: '#d9b173', eye: '#ffe06a' },
  gunner: { top: '#39484c', bottom: '#24282c', mask: '#8f9aa0', accent: '#c4773a', eye: '#ff5a3a' },
  agile: { top: '#2a2b30', bottom: '#23242a', mask: '#c4773a', accent: '#e08a3e', eye: '#a8f0ff' },
  brute: { top: '#5b4632', bottom: '#2f2c2a', mask: '#77604a', accent: '#c4773a', eye: '#ffb03a' },
  boss: { top: '#3a2f2a', bottom: '#211f1f', mask: '#c9a15a', accent: '#d9852f', eye: '#ff4326' },
};

const BIG: RigSpec = { ...HERO_RIG, hipW: 0.115, chest: 0.2, neck: 0.215, head: 0.05, shoulderW: 0.255, upperArm: 0.3, foreArm: 0.29, thigh: 0.41, shin: 0.38, clavY: 0.17, hipY: 0.9 };

function prims(t: EnemyType): Prim[] {
  const big = t === 'brute' || t === 'boss';
  const slim = t === 'agile' ? 0.86 : t === 'gunner' ? 0.95 : 1;
  const w = big ? 1.5 : slim;
  const arm = big ? 1.7 : slim;
  const out: Prim[] = [
    { b: 'hips', ell: [0, -0.01, 0], r: [0.15 * (big ? 1.25 : slim), 0.11, 0.115 * (big ? 1.25 : 1)] },
    { b: 'spine', ell: [0, 0.06, big ? 0.03 : 0], r: [0.145 * w, 0.16, 0.115 * w] },
    { b: 'chest', ell: [0, 0.08, 0], r: [0.172 * w, 0.175, 0.125 * w] },
    { b: 'chest', cone: [[0.02, 0.2, -0.03], [0.14 * w, 0.17, -0.015]], r: [0.066 * (big ? 1.5 : 1), 0.06 * arm] },
    { b: 'chest', cone: [[-0.02, 0.2, -0.03], [-0.14 * w, 0.17, -0.015]], r: [0.066 * (big ? 1.5 : 1), 0.06 * arm] },
    { b: 'neck', cone: [[0, -0.04, 0], [0, 0.08, 0.01]], r: [0.06 * (big ? 1.5 : 1), 0.055 * (big ? 1.3 : 1)] },
    // Капюшон и маска-панцирь жука.
    { b: 'head', ell: [0, 0.108, -0.008], r: [0.096, 0.122, 0.112] },
    { b: 'head', ell: [0, 0.07, 0.05], r: [0.062, 0.076, 0.055] },
    ...mirrored([
      { b: 'uaL', ell: [0.004, -0.03, 0], r: [0.066 * arm, 0.085, 0.066 * arm] },
      { b: 'uaL', cone: [[0, -0.04, 0], [0, -0.27, 0]], r: [0.054 * arm, 0.047 * arm] },
      { b: 'faL', cone: [[0, 0, 0], [0, -0.235, 0]], r: [0.048 * arm, 0.042 * arm] },
      { b: 'hdL', ell: [-0.004, -0.05, 0.004], r: [0.038 * (big ? 1.7 : 1), 0.056 * (big ? 1.5 : 1), 0.044 * (big ? 1.7 : 1)] },
      { b: 'thL', cone: [[0, -0.02, 0], [0, -0.4, 0]], r: [0.094 * (big ? 1.25 : slim), 0.068 * (big ? 1.2 : slim)] },
      { b: 'knL', cone: [[0, 0, 0], [0, -0.36, 0]], r: [0.066 * (big ? 1.2 : slim), 0.056 * (big ? 1.25 : 1)] },
      { b: 'ftL', cone: [[0, -0.02, -0.03], [0, -0.042, 0.09]], r: [0.056, 0.048] },
      { b: 'toL', ell: [0, 0, 0.034], r: [0.046, 0.036, 0.054] },
    ] as Prim[]),
  ];
  if (t === 'gunner') out.push({ b: 'chest', box: [0, 0.05, -0.16], h: [0.09, 0.12, 0.035], round: 0.02 });
  if (big) {
    out.push(...mirrored([
      { b: 'uaL', ell: [0.03, 0.03, 0], r: [0.12, 0.075, 0.125], rot: [0, 0, -14] },
      { b: 'faL', cone: [[0, -0.09, 0], [0, -0.24, 0]], r: [0.076, 0.1] },
      { b: 'knL', ell: [0, -0.01, 0.05], r: [0.072, 0.085, 0.045] },
    ] as Prim[]));
    if (t === 'boss') out.push({ b: 'chest', ell: [0, 0.14, -0.12], r: [0.2, 0.17, 0.1] });
  }
  return out;
}

const GLSL = /* glsl */ `
varying vec3 vRest;
varying vec3 vPart;
uniform vec3 uTopC, uBotC, uMaskC, uAccC, uEyeC;
uniform float uHeadY, uHurt, uSilk, uShY;
float eGlow = 0.0;
vec3 enemyColor() {
  vec3 p = vRest;
  float ax = abs(p.x);
  vec3 col = uTopC;
  if (vPart.z > 0.5) {
    vec3 q = p - vec3(0.0, uHeadY + 0.1, 0.0);
    float face = smoothstep(0.034, 0.04, q.z + 0.01 * cos(q.y * 30.0));
    col = mix(uTopC * 0.72, uMaskC, face);
    // Сегменты панциря.
    col *= 1.0 - 0.45 * face * smoothstep(0.0035, 0.0, abs(fract((q.y + ax * 0.4) / 0.034) - 0.5) * 0.034 - 0.0135) * step(q.y, 0.012);
    vec2 e = vec2(ax - 0.037, q.y - 0.03);
    float eye = smoothstep(0.0265, 0.024, length(e)) * face;
    col = mix(col, vec3(0.015), smoothstep(0.034, 0.031, length(e)) * face);
    col = mix(col, uEyeC, eye);
    eGlow += eye;
  } else if (vPart.x > 0.55) {
    float g = uShY - 0.33;
    col = mix(uTopC, uBotC * 0.6, step(p.y, g));
    float band = smoothstep(0.013, 0.01, abs(p.y - g - 0.075));
    col = mix(col, uAccC, band);
  } else if (vPart.y > 0.5) {
    col = mix(uBotC, vec3(0.03, 0.028, 0.026), step(p.y, 0.24));
    col = mix(col, uAccC * 0.7, smoothstep(0.012, 0.009, abs(p.y - 0.235)));
  } else {
    // Ходы короеда — знак банды на груди и спине.
    float t = sin(p.y * 74.0 + sin(ax * 52.0) * 2.4) ;
    float area = smoothstep(0.128, 0.12, length(vec2(ax, (p.y - 1.27) * 0.8)));
    float line = smoothstep(0.28, 0.16, abs(t)) * area * step(0.016, ax);
    line = max(line, smoothstep(0.009, 0.006, ax) * area);
    col = mix(col, uAccC, line * 0.85);
    col = mix(col, uBotC, step(p.y, 0.955));
    col = mix(col, vec3(0.05, 0.04, 0.035), step(abs(p.y - 0.97), 0.02));
  }
  // Нити оплетают тело слоями.
  if (uSilk > 0.01) {
    float s1 = abs(fract((p.y + p.x * 0.7 + p.z * 0.4) * 9.0) - 0.5), s2 = abs(fract((p.y * 1.1 - p.x * 0.8 + p.z * 0.3) * 7.0) - 0.5);
    float s = max(smoothstep(0.02 + uSilk * 0.42, uSilk * 0.42, s1), smoothstep(0.02 + uSilk * 0.38, uSilk * 0.38, s2)) * step(0.02, uSilk);
    col = mix(col, vec3(0.86, 0.82, 0.72), s * 0.95);
    eGlow *= 1.0 - s;
  }
  return mix(col, vec3(1.0, 0.86, 0.7), uHurt * 0.7);
}
`;

const geoCache = new Map<EnemyType, BufferGeometry>();

/** Тело противника: общая геометрия типа, свой скелет и своё оружие. */
export class EnemyModel {
  readonly root = new Group();
  readonly rig: Rig;
  readonly uniforms: Record<string, { value: unknown }>;
  readonly uHurt = { value: 0 };
  readonly uSilk = { value: 0 };
  readonly muzzle: Mesh | null = null;

  constructor(readonly type: EnemyType) {
    const big = type === 'brute' || type === 'boss';
    const spec = big ? BIG : HERO_RIG;
    this.rig = new Rig(spec);
    let geo = geoCache.get(type);
    if (!geo) {
      geo = sculpt(this.rig, prims(type), { cell: big ? 0.026 : 0.0205, blend: 0.0135 });
      geoCache.set(type, geo);
    }
    this.rig.createSkeleton();
    const st = STYLE[type];
    const headY = spec.hipY + spec.spine + spec.chest + spec.neck + spec.head;
    this.uniforms = {
      uTopC: { value: new Color(st.top) }, uBotC: { value: new Color(st.bottom) }, uMaskC: { value: new Color(st.mask) }, uAccC: { value: new Color(st.accent) }, uEyeC: { value: new Color(st.eye) },
      uHeadY: { value: headY }, uShY: { value: spec.hipY + spec.spine + spec.chest + spec.clavY }, uHurt: this.uHurt, uSilk: this.uSilk,
    };
    const mat = enhance(new MeshStandardMaterial({ roughness: 0.74, metalness: 0.06 }), 'enemy', (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = after('attribute vec3 aRest;\nattribute vec3 aPart;\nvarying vec3 vRest;\nvarying vec3 vPart;\n' + s.vertexShader, 'begin_vertex', 'vRest = aRest; vPart = aPart;');
      s.fragmentShader = after(after(GLSL + s.fragmentShader, 'color_fragment', 'diffuseColor.rgb = enemyColor();'), 'emissivemap_fragment', 'totalEmissiveRadiance += uEyeC * eGlow * (0.8 + 1.8 * uNight);');
    });
    const body = new SkinnedMesh(geo, mat);
    body.castShadow = body.receiveShadow = true;
    body.frustumCulled = false;
    this.rig.root.add(body);
    body.bind(this.rig.skeleton, new Matrix4());
    this.root.add(this.rig.root);
    this.root.scale.setScalar(SPECS[type].scale);
    this.weapon();
  }

  private weapon() {
    const steel = new MeshStandardMaterial({ color: '#5a5f63', roughness: 0.4, metalness: 0.7 });
    const wood = new MeshStandardMaterial({ color: '#8a5d34', roughness: 0.7 });
    const hold = (m: Mesh) => {
      m.castShadow = true;
      this.rig.bones[BI.hdR].add(m);
      return m;
    };
    if (this.type === 'bat') {
      const g = new LatheGeometry([[0, -0.06], [0.026, -0.05], [0.017, 0], [0.018, 0.2], [0.032, 0.5], [0.038, 0.74], [0.026, 0.8], [0, 0.81]].map(([x, y]) => new Vector2(x, y)), 10);
      hold(new Mesh(g.rotateX(Math.PI / 2).translate(0, -0.06, -0.04), wood));
    } else if (this.type === 'gunner') {
      const gun = hold(new Mesh(new BoxGeometry(0.05, 0.42, 0.075).translate(0, -0.2, 0.02), steel));
      gun.add(new Mesh(new CylinderGeometry(0.045, 0.045, 0.16, 10).translate(0, -0.15, 0.075), wood));
      const tip = new Mesh(new CylinderGeometry(0.02, 0.02, 0.14, 8).translate(0, -0.46, 0.02), steel);
      gun.add(tip);
      (this as { muzzle: Mesh | null }).muzzle = tip;
    } else if (this.type === 'boss') {
      const shaft = hold(new Mesh(new CylinderGeometry(0.024, 0.024, 1.15, 8).rotateX(Math.PI / 2).translate(0, -0.08, 0.36), wood));
      const drum = new Mesh(new CylinderGeometry(0.19, 0.19, 0.3, 18).translate(0, -0.08, 0.95), new MeshStandardMaterial({ color: '#8d877c', roughness: 0.85 }));
      const rim = new Mesh(new CylinderGeometry(0.2, 0.2, 0.07, 18).translate(0, -0.08, 0.95), steel);
      drum.castShadow = true;
      shaft.add(drum, rim);
    }
  }
}
