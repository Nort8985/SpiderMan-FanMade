import {
  type BufferGeometry, DataTexture, DynamicDrawUsage, FloatType, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshDepthMaterial, MeshStandardMaterial, NearestFilter, RGBAFormat, Vector3,
} from 'three';
import { TAU } from '../core/math';
import { mirrored, type Prim, sculpt } from '../character/BodySculptor';
import { poseCower, poseIdle, poseLocomotion, posePhone, poseTied, poseWave } from '../character/Poses';
import { BONE_COUNT, HERO_RIG, Pose, Rig } from '../character/Rig';
import { after, enhance } from '../render/materials';

export type CivAnim = 'walk' | 'run' | 'idle' | 'phone' | 'wave' | 'cower' | 'tied';
interface Baked { start: number; n: number; dur: number }

const DEFS: [CivAnim, number, number, (p: Pose, x: number, dur: number) => void][] = [
  ['walk', 24, 1, (p, x) => poseLocomotion(p, x * TAU, 1.7)],
  ['run', 20, 1, (p, x) => poseLocomotion(p, x * TAU, 5.4)],
  ['idle', 20, 3.7, (p, x) => poseIdle(p, x * 3.696)],
  ['phone', 20, 3.7, (p, x) => posePhone(p, x * 3.696)],
  ['wave', 20, 1.4, (p, x) => poseWave(p, x * 1.396)],
  ['cower', 10, 0.57, (p, x) => poseCower(p, x * 0.571)],
  ['tied', 16, 1.05, (p, x) => poseTied(p, x * 1.047)],
];
export const CLIP_ROWS = {} as Record<CivAnim, Baked>;

/** Телосложение прохожего: 0 — куртка и брюки, 1 — пальто и длинные волосы. */
function body(kind: 0 | 1): Prim[] {
  const f = kind === 1;
  const k = f ? 0.88 : 1;
  return [
    { b: 'hips', ell: [0, -0.02, 0], r: [f ? 0.158 : 0.148, 0.11, 0.115] },
    { b: 'spine', ell: [0, 0.06, 0], r: [0.142 * k, 0.16, 0.105 * k] },
    { b: 'chest', ell: [0, 0.07, 0], r: [0.168 * k, 0.17, 0.118 * k] },
    { b: 'chest', cone: [[0, 0.19, -0.01], [0.13 * k, 0.17, -0.01]], r: [0.05, 0.056] },
    { b: 'chest', cone: [[0, 0.19, -0.01], [-0.13 * k, 0.17, -0.01]], r: [0.05, 0.056] },
    { b: 'neck', cone: [[0, -0.03, 0], [0, 0.08, 0.006]], r: [0.052, 0.046] },
    { b: 'head', ell: [0, 0.098, 0.012], r: [0.072, 0.102, 0.086] },
    { b: 'head', ell: [0, 0.056, 0.036], r: [0.05, 0.056, 0.052] },
    { b: 'head', ell: [0, 0.146, -0.016], r: [0.088, 0.082, 0.1] },
    ...(f ? ([
      { b: 'head', cone: [[0, 0.1, -0.06], [0, -0.1, -0.08]], r: [0.078, 0.052] },
      { b: 'head', cone: [[0.05, 0.1, -0.03], [0.062, -0.06, -0.035]], r: [0.045, 0.034] },
      { b: 'head', cone: [[-0.05, 0.1, -0.03], [-0.062, -0.06, -0.035]], r: [0.045, 0.034] },
      { b: 'hips', cone: [[0, -0.02, 0], [0, -0.16, 0]], r: [0.15, 0.17] },
    ] as Prim[]) : []),
    ...mirrored([
      { b: 'uaL', cone: [[-0.012 * (f ? 1 : 0), -0.02, 0], [0, -0.27, 0]], r: [0.058 * k, 0.047 * k] },
      { b: 'faL', cone: [[0, 0, 0], [0, -0.225, 0]], r: [0.047 * k, 0.039 * k] },
      { b: 'hdL', ell: [0, -0.052, 0.004], r: [0.024, 0.06, 0.036] },
      { b: 'thL', cone: [[0, -0.02, 0], [0, -0.42, 0]], r: [f ? 0.115 : 0.09, f ? 0.088 : 0.064] },
      { b: 'knL', cone: [[0, 0, 0], [0, -0.38, 0]], r: [f ? 0.056 : 0.062, f ? 0.038 : 0.052] },
      { b: 'ftL', cone: [[0, -0.03, -0.03], [0, -0.046, 0.09]], r: [0.045, 0.04] },
      { b: 'toL', ell: [0, -0.002, 0.03], r: [0.038, 0.03, 0.05] },
    ] as Prim[]),
  ];
}

const SKIN = /* glsl */ `
attribute vec4 skinIndex;
attribute vec4 skinWeight;
attribute vec4 aAnim;
uniform highp sampler2D uBones;
mat4 cBone(float b, float row) {
  int x = int(b + 0.5) * 3, y = int(row + 0.5);
  vec4 a = texelFetch(uBones, ivec2(x, y), 0), c = texelFetch(uBones, ivec2(x + 1, y), 0), d = texelFetch(uBones, ivec2(x + 2, y), 0);
  return mat4(a.x, c.x, d.x, 0.0, a.y, c.y, d.y, 0.0, a.z, c.z, d.z, 0.0, a.w, c.w, d.w, 1.0);
}
mat4 cSkin() {
  float s = skinWeight.x + skinWeight.y + 1e-5;
  mat4 a = cBone(skinIndex.x, aAnim.x) * skinWeight.x + cBone(skinIndex.y, aAnim.x) * skinWeight.y;
  mat4 b = cBone(skinIndex.x, aAnim.y) * skinWeight.x + cBone(skinIndex.y, aAnim.y) * skinWeight.y;
  return (a * (1.0 - aAnim.z) + b * aAnim.z) / s;
}
`;

const COLOR = /* glsl */ `
varying vec3 vRest;
varying vec3 vPart;
flat varying vec3 vTop;
flat varying vec3 vBot;
flat varying vec3 vSkn;
flat varying vec3 vHair;
flat varying float vSty;
vec3 civColor() {
  vec3 p = vRest;
  float ax = abs(p.x);
  if (vPart.z > 0.5) {
    float hair = max(step(1.672 - p.z * 0.42, p.y), step(p.z, -0.012) * step(1.5 - vSty * 0.2, p.y));
    hair = max(hair, vSty * step(0.056, ax) * step(p.z, 0.03));
    vec3 c = mix(vSkn, vHair, hair);
    // Глаза и тень бровей.
    vec2 e = vec2(ax - 0.03, p.y - 1.628);
    c = mix(c, vec3(0.03), (1.0 - hair) * step(0.05, p.z) * smoothstep(0.013, 0.009, length(e * vec2(0.8, 1.3))));
    c *= 1.0 - 0.2 * (1.0 - hair) * step(0.05, p.z) * smoothstep(0.012, 0.0, abs(p.y - 1.57)) * step(ax, 0.02);
    return c;
  }
  if (vPart.x > 0.55) return p.y < 0.905 ? vSkn : vTop * (0.94 + 0.12 * step(0.93, p.y));
  if (vPart.y > 0.5) return p.y < 0.085 ? vHair * 0.5 + 0.03 : (vSty > 0.5 && p.y < 0.5 ? mix(vSkn, vBot, 0.55) : (vSty > 0.5 ? vTop : vBot));
  if (p.y > 1.45) return vSkn;
  float open = step(ax, 0.026 + max(0.0, p.y - 1.2) * 0.2) * step(0.0, p.z) * (1.0 - vSty);
  vec3 c = mix(vTop, vec3(0.62, 0.6, 0.55), open);
  c *= 1.0 - 0.35 * smoothstep(0.006, 0.0, abs(ax - 0.03 - max(0.0, p.y - 1.2) * 0.2)) * step(0.0, p.z);
  if (vSty > 0.5) c = mix(c, vBot * 0.7, step(abs(p.y - 1.03), 0.018));
  return p.y < 0.93 && vSty < 0.5 ? vBot : c;
}
`;

const pack = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) + ((n >> 8) & 255) * 256 + (n & 255) * 65536;
};
export const packLook = (top: string, bottom: string, skin: string, hair: string): [number, number, number, number] => [pack(top), pack(bottom), pack(skin), pack(hair)];

/** Толпа: один вызов отрисовки на телосложение, скелетная анимация читается шейдером из текстуры. */
export class CrowdMesh {
  readonly meshes: InstancedMesh[] = [];
  private anim: InstancedBufferAttribute[] = [];
  private look: InstancedBufferAttribute[] = [];
  private n = [0, 0];

  constructor(max: number) {
    const rig = new Rig(HERO_RIG);
    const pose = new Pose();
    rig.createSkeleton();
    const inv = rig.skeleton.boneInverses;
    const rows = DEFS.reduce((a, d) => a + d[1], 0), W = 64;
    const data = new Float32Array(W * rows * 4);
    const m = new Matrix4(), one = new Vector3(1, 1, 1);
    let row = 0;
    for (const [name, n, dur, fn] of DEFS) {
      CLIP_ROWS[name] = { start: row, n, dur };
      for (let f = 0; f < n; f++, row++) {
        fn(pose, f / n, dur);
        rig.apply(pose);
        for (let b = 0; b < BONE_COUNT; b++) {
          m.compose(rig.wp[b], rig.wq[b], one).multiply(inv[b]);
          const e = m.elements, o = (row * W + b * 3) * 4;
          for (let r = 0; r < 3; r++) data.set([e[r], e[4 + r], e[8 + r], e[12 + r]], o + r * 4);
        }
      }
    }
    const tex = new DataTexture(data, W, rows, RGBAFormat, FloatType);
    tex.minFilter = tex.magFilter = NearestFilter;
    tex.needsUpdate = true;
    const uBones = { value: tex };

    const mat = enhance(new MeshStandardMaterial({ roughness: 0.82 }), 'crowd', (s) => {
      s.uniforms.uBones = uBones;
      s.vertexShader = SKIN + `
        attribute vec3 aRest; attribute vec3 aPart; attribute vec4 aLook;
        varying vec3 vRest; varying vec3 vPart;
        flat varying vec3 vTop; flat varying vec3 vBot; flat varying vec3 vSkn; flat varying vec3 vHair; flat varying float vSty;
        vec3 unp(float v) { vec3 c = vec3(mod(v, 256.0), mod(floor(v / 256.0), 256.0), floor(v / 65536.0)) / 255.0; return c * c * (c * 0.305 + 0.695); }
      ` + s.vertexShader;
      s.vertexShader = after(s.vertexShader, 'beginnormal_vertex', 'mat4 cM = cSkin();\nobjectNormal = mat3(cM) * objectNormal;');
      s.vertexShader = after(s.vertexShader, 'begin_vertex', 'transformed = (cM * vec4(transformed, 1.0)).xyz;\nvRest = aRest; vPart = aPart; vSty = aAnim.w;\nvTop = unp(aLook.x); vBot = unp(aLook.y); vSkn = unp(aLook.z); vHair = unp(aLook.w);');
      s.fragmentShader = after(COLOR + s.fragmentShader, 'color_fragment', 'diffuseColor.rgb = civColor();');
    });
    const depth = new MeshDepthMaterial();
    depth.onBeforeCompile = (s) => {
      s.uniforms.uBones = uBones;
      s.vertexShader = after(SKIN + s.vertexShader, 'begin_vertex', 'transformed = (cSkin() * vec4(transformed, 1.0)).xyz;');
    };
    for (const kind of [0, 1] as const) {
      const geo: BufferGeometry = sculpt(rig, body(kind), { cell: 0.034, blend: 0.013 });
      const mesh = new InstancedMesh(geo, mat, max);
      mesh.customDepthMaterial = depth;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      const a = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
      const l = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
      geo.setAttribute('aAnim', a);
      geo.setAttribute('aLook', l);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.count = 0;
      this.anim.push(a);
      this.look.push(l);
      this.meshes.push(mesh);
    }
  }

  begin() {
    this.n[0] = this.n[1] = 0;
  }

  /** phase — нормализованное время клипа. */
  add(kind: 0 | 1, x: number, y: number, z: number, yaw: number, scale: number, anim: CivAnim, phase: number, look: ArrayLike<number>) {
    const mesh = this.meshes[kind], i = this.n[kind];
    if (i >= mesh.instanceMatrix.count) return;
    this.n[kind]++;
    const c = Math.cos(yaw) * scale, s = Math.sin(yaw) * scale;
    (mesh.instanceMatrix.array as Float32Array).set([c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, x, y, z, 1], i * 16);
    const r = CLIP_ROWS[anim];
    const f = (((phase % 1) + 1) % 1) * r.n, a = Math.floor(f) % r.n;
    (this.anim[kind].array as Float32Array).set([r.start + a, r.start + ((a + 1) % r.n), f - Math.floor(f), kind], i * 4);
    (this.look[kind].array as Float32Array).set(look, i * 4);
  }

  end() {
    this.meshes.forEach((m, k) => {
      m.count = this.n[k];
      m.visible = m.count > 0;
      m.instanceMatrix.needsUpdate = this.anim[k].needsUpdate = this.look[k].needsUpdate = true;
    });
  }
}
