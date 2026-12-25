import {
  AddEquation, BufferAttribute, Color, CustomBlending, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, OneFactor,
  OneMinusSrcAlphaFactor, PlaneGeometry, Quaternion, ShaderMaterial, Vector3,
} from 'three';
import { clamp } from '../core/math';
import type { Effects } from '../core/Services';
import { HAZE_PARS, shared } from './materials';
import { canvasTexture } from './textures';

const _v = new Vector3();
const _n = new Vector3();
const _u = new Vector3();
const _q = new Quaternion();
const _m = new Matrix4();
const _s = new Vector3();
const _c = new Color();
const Z = new Vector3(0, 0, 1);
const SPLATS = 72;

interface Emit { size: number; grow?: number; life: number; color: Color; alpha: number; add?: number; grav?: number; drag?: number; stretch?: number }

/** Частицы, ударные кольца и следы шёлка. Всё из заранее выделенных пулов. */
export class FxSystem implements Effects {
  readonly group = new Group();
  onShake: ((p: number) => void) | null = null;
  onHitStop: ((s: number) => void) | null = null;
  onSlowmo: ((s: number, k: number) => void) | null = null;

  private max: number;
  private cap: number;
  private head = 0;
  private P: Float32Array;
  private V: Float32Array;
  private C: Float32Array;
  private X: Float32Array;
  /** life, maxLife, size0, grow, grav, drag, alpha0. */
  private S: Float32Array;
  private mesh: Mesh;
  private rings: { mesh: Mesh; t: number; dur: number; r: number }[] = [];
  private splats: InstancedMesh;
  private splatHead = 0;
  private splatAge = new Float32Array(SPLATS).fill(1e3);
  private splatM = Array.from({ length: SPLATS }, () => ({ p: new Vector3(), q: new Quaternion(), s: 0 }));

  constructor(max: number) {
    this.max = 700;
    this.cap = max;
    const n = this.max;
    this.P = new Float32Array(n * 4);
    this.V = new Float32Array(n * 4);
    this.C = new Float32Array(n * 4);
    this.X = new Float32Array(n);
    this.S = new Float32Array(n * 7);
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const at = (a: Float32Array, k: number) => new InstancedBufferAttribute(a, k).setUsage(DynamicDrawUsage);
    g.setAttribute('aP', at(this.P, 4));
    g.setAttribute('aV', at(this.V, 4));
    g.setAttribute('aC', at(this.C, 4));
    g.setAttribute('aX', at(this.X, 1));
    g.instanceCount = n;
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      uniforms: { ...shared },
      vertexShader: /* glsl */ `
        attribute vec4 aP, aV, aC;
        attribute float aX;
        varying vec2 vU;
        varying vec4 vC;
        varying float vX;
        varying vec3 vW;
        void main() {
          vU = position.xy;
          vC = aC;
          vX = aX;
          vec3 cr = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 cu = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 w = aP.xyz;
          if (aV.w > 0.0) {
            vec3 d = aV.xyz * aV.w;
            float l = length(d) + 1e-4;
            vec3 dn = d / l;
            vec3 sd = normalize(cross(dn, w - cameraPosition) + 1e-5);
            w += dn * position.y * (aP.w + l * 0.5) + sd * position.x * aP.w;
          } else w += (cr * position.x + cu * position.y) * aP.w;
          vW = w;
          gl_Position = aC.a <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vU;
        varying vec4 vC;
        varying float vX;
        varying vec3 vW;
        ${HAZE_PARS}
        void main() {
          float r = dot(vU, vU);
          if (r > 1.0) discard;
          float a = (1.0 - r);
          a = a * a * vC.a;
          vec3 c = mix(applyHaze(vC.rgb, vW), vC.rgb, vX);
          gl_FragColor = vec4(c * a, a * (1.0 - vX));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 58;
    this.group.add(this.mesh);

    const rg = new PlaneGeometry(2, 2);
    for (let i = 0; i < 8; i++) {
      const m = new Mesh(rg, new ShaderMaterial({
        transparent: true, depthWrite: false, side: 2, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
        uniforms: { uT: { value: 0 }, uC: { value: new Color() } },
        vertexShader: 'varying vec2 vU; void main() { vU = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          varying vec2 vU; uniform float uT; uniform vec3 uC;
          void main() {
            float r = length(vU), e = 1.0 - pow(1.0 - uT, 2.4);
            float a = smoothstep(e - 0.3, e - 0.02, r) * smoothstep(e, e - 0.03, r) * (1.0 - uT);
            float sp = 0.7 + 0.3 * sin(atan(vU.y, vU.x) * 22.0);
            gl_FragColor = vec4(uC * a * sp * 1.4, a * 0.3);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }));
      m.visible = false;
      m.renderOrder = 57;
      this.rings.push({ mesh: m, t: 1, dur: 1, r: 1 });
      this.group.add(m);
    }

    const tex = canvasTexture(128, 128, (x) => {
      x.clearRect(0, 0, 128, 128);
      x.translate(64, 64);
      x.strokeStyle = '#fff';
      x.lineCap = 'round';
      const N = 11;
      const pts: [number, number][] = [];
      for (let i = 0; i < N; i++) {
        const a = (i / N) * 6.283 + Math.sin(i * 7.3) * 0.2, r = 40 + Math.abs(Math.sin(i * 3.1)) * 22;
        pts.push([a, r]);
        x.lineWidth = 3.4;
        x.beginPath();
        x.moveTo(0, 0);
        x.quadraticCurveTo(Math.cos(a + 0.12) * r * 0.5, Math.sin(a + 0.12) * r * 0.5, Math.cos(a) * r, Math.sin(a) * r);
        x.stroke();
        x.beginPath();
        x.arc(Math.cos(a) * r, Math.sin(a) * r, 3.2, 0, 7);
        x.fillStyle = '#fff';
        x.fill();
      }
      x.lineWidth = 2;
      for (const k of [0.36, 0.62]) {
        x.beginPath();
        pts.forEach(([a, r], i) => {
          const [b, q] = pts[(i + 1) % N];
          x.moveTo(Math.cos(a) * r * k, Math.sin(a) * r * k);
          const mid = (a + b + (i === N - 1 ? 6.283 : 0)) / 2;
          x.quadraticCurveTo(Math.cos(mid) * r * k * 0.8, Math.sin(mid) * r * k * 0.8, Math.cos(b) * q * k, Math.sin(b) * q * k);
        });
        x.stroke();
      }
      x.beginPath();
      x.arc(0, 0, 9, 0, 7);
      x.fill();
    });
    this.splats = new InstancedMesh(new PlaneGeometry(1, 1), new MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, depthWrite: false, roughness: 0.4, emissive: '#fff0d0', emissiveIntensity: 0.12, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: 2 }), SPLATS);
    this.splats.frustumCulled = false;
    for (let i = 0; i < SPLATS; i++) this.splats.setMatrixAt(i, _m.makeScale(0, 0, 0));
    this.group.add(this.splats);
  }

  setMax(n: number) {
    this.cap = Math.min(this.max, n);
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = this.cap;
  }

  private emit(p: Vector3, v: Vector3, e: Emit) {
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    this.P.set([p.x, p.y, p.z, e.size], i * 4);
    this.V.set([v.x, v.y, v.z, e.stretch ?? 0], i * 4);
    this.C.set([e.color.r, e.color.g, e.color.b, e.alpha], i * 4);
    this.X[i] = e.add ?? 0;
    this.S.set([e.life, e.life, e.size, e.grow ?? 0, e.grav ?? 0, e.drag ?? 0, e.alpha], i * 7);
  }

  private rnd(k: number) {
    return (Math.random() - 0.5) * 2 * k;
  }

  dust(at: Vector3, normal: Vector3, power: number) {
    const n = Math.round(clamp(power * 14, 2, 26));
    const wet = shared.uWet.value;
    _c.copy(shared.uHazeColor.value).multiplyScalar(0.62).lerp(new Color(0.42, 0.38, 0.33), 0.55);
    for (let i = 0; i < n; i++) {
      _v.set(this.rnd(1), this.rnd(1), this.rnd(1)).addScaledVector(normal, -_v.dot(normal)).normalize().multiplyScalar((1 + Math.random() * 3) * (0.6 + power)).addScaledVector(normal, 0.5 + Math.random() * 1.6 * power);
      _n.copy(at).addScaledVector(normal, 0.08);
      this.emit(_n, _v, { size: 0.12 + Math.random() * 0.2 * (0.6 + power), grow: 0.9 + power * 0.9, life: 0.45 + Math.random() * 0.7, color: _c, alpha: (0.18 + 0.16 * Math.min(1, power)) * (1 - wet * 0.6), drag: 3.4, grav: 0.4 });
    }
  }

  sparks(at: Vector3, dir: Vector3, power: number, color = '#ffc46b') {
    const n = Math.round(clamp(power * 14, 4, 30));
    _c.set(color).multiplyScalar(2.6);
    for (let i = 0; i < n; i++) {
      _v.set(this.rnd(1), this.rnd(1) + 0.4, this.rnd(1)).normalize().multiplyScalar(3 + Math.random() * 7 * power).addScaledVector(dir, 3 * power);
      this.emit(at, _v, { size: 0.018 + Math.random() * 0.016, life: 0.18 + Math.random() * 0.3, color: _c, alpha: 1, add: 1, grav: 12, drag: 2.5, stretch: 0.035 });
    }
    this.emit(at, _s.set(0, 0, 0), { size: 0.25 + power * 0.25, grow: 2, life: 0.12, color: _c, alpha: 0.6, add: 1 });
  }

  ring(at: Vector3, normal: Vector3, radius: number, color = '#ffd9a0') {
    const r = this.rings.find((q) => q.t >= 1) ?? this.rings[0];
    r.t = 0;
    r.dur = 0.35 + radius * 0.035;
    r.r = radius;
    r.mesh.visible = true;
    r.mesh.position.copy(at).addScaledVector(normal, 0.06);
    r.mesh.quaternion.setFromUnitVectors(Z, normal);
    ((r.mesh.material as ShaderMaterial).uniforms.uC.value as Color).set(color);
  }

  splat(at: Vector3, normal: Vector3, size: number) {
    const i = this.splatHead;
    this.splatHead = (i + 1) % SPLATS;
    const m = this.splatM[i];
    m.p.copy(at).addScaledVector(normal, 0.03);
    m.q.setFromUnitVectors(Z, normal).multiply(_q.setFromAxisAngle(Z, Math.random() * 6.28));
    m.s = size * (0.85 + Math.random() * 0.4);
    this.splatAge[i] = 0;
    _c.set('#fff3d8').multiplyScalar(0.8);
    for (let k = 0; k < 5; k++) {
      _v.copy(normal).multiplyScalar(1.4).add(_s.set(this.rnd(2), this.rnd(2), this.rnd(2)));
      this.emit(at, _v, { size: 0.02, life: 0.35, color: _c, alpha: 0.8, grav: 6, drag: 2, stretch: 0.05 });
    }
  }

  splash(at: Vector3, power: number) {
    _c.set('#cfe3e8').multiplyScalar(0.75);
    const n = Math.round(12 + power * 16);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, s = (1 + Math.random() * 3) * (0.5 + power * 0.6);
      _v.set(Math.cos(a) * s, 2.5 + Math.random() * 5 * (0.5 + power * 0.5), Math.sin(a) * s);
      this.emit(at, _v, { size: 0.05 + Math.random() * 0.1, grow: 0.25, life: 0.6 + Math.random() * 0.5, color: _c, alpha: 0.55, grav: 13, drag: 0.6 });
    }
    this.ring(_u.copy(at), _n.set(0, 1, 0), 2 + power * 2, '#bcd7de');
  }

  /** Клуб дыма: пожар, выхлоп. */
  smoke(at: Vector3, k: number) {
    _c.setRGB(0.05, 0.048, 0.05);
    _u.set(at.x + this.rnd(1.4), at.y, at.z + this.rnd(1.4));
    this.emit(_u, _v.set(this.rnd(0.5) + 0.8, 2.6 + Math.random() * 1.6, this.rnd(0.5)), { size: 0.7 * k, grow: 1.5 * k, life: 2.6 + Math.random() * 1.6, color: _c, alpha: 0.5, drag: 0.25 });
    if (Math.random() < 0.4) this.emit(_u, _v.set(this.rnd(0.6), 2 + Math.random() * 2, this.rnd(0.6)), { size: 0.35 * k, grow: -0.2, life: 0.5, color: _c.setRGB(2.4, 0.9, 0.2), alpha: 0.8, add: 1 });
  }

  /** Струи воздуха мимо камеры на большой скорости. */
  wind(cam: Vector3, vel: Vector3, k: number) {
    if (Math.random() > k) return;
    _n.copy(vel).normalize();
    _v.set(this.rnd(1), this.rnd(1), this.rnd(1));
    _v.addScaledVector(_n, -_v.dot(_n)).normalize().multiplyScalar(2.4 + Math.random() * 4);
    _u.copy(cam).add(_v).addScaledVector(_n, 14 + Math.random() * 12);
    _c.copy(shared.uHazeColor.value).lerp(new Color(1, 1, 1), 0.4);
    this.emit(_u, _v.copy(_n).multiplyScalar(-1.5), { size: 0.012, life: 0.42, color: _c, alpha: 0.22 * k, add: 0.6, stretch: 1.6 });
  }

  glow(at: Vector3, color: string, size: number, life: number) {
    _c.set(color).multiplyScalar(1.8);
    this.emit(at, _s.set(0, 0.4, 0), { size, grow: size * 1.5, life, color: _c, alpha: 0.7, add: 1 });
  }

  shake(p: number) {
    this.onShake?.(p);
  }
  hitStop(s: number) {
    this.onHitStop?.(s);
  }
  slowmo(s: number, k: number) {
    this.onSlowmo?.(s, k);
  }

  update(dt: number) {
    const { P, V, C, S } = this;
    for (let i = 0; i < this.cap; i++) {
      const s = i * 7, o = i * 4;
      if (S[s] <= 0) continue;
      S[s] -= dt;
      if (S[s] <= 0) {
        C[o + 3] = 0;
        continue;
      }
      const f = Math.exp(-S[s + 5] * dt);
      V[o] *= f;
      V[o + 1] = V[o + 1] * f - S[s + 4] * dt;
      V[o + 2] *= f;
      P[o] += V[o] * dt;
      P[o + 1] += V[o + 1] * dt;
      P[o + 2] += V[o + 2] * dt;
      P[o + 3] += S[s + 3] * dt * f;
      const t = S[s] / S[s + 1];
      C[o + 3] = S[s + 6] * Math.min(1, t * 1.6) * Math.min(1, (1 - t) * 12 + 0.25);
    }
    const a = this.mesh.geometry.attributes;
    a.aP.needsUpdate = a.aV.needsUpdate = a.aC.needsUpdate = a.aX.needsUpdate = true;
    for (const r of this.rings) {
      if (r.t >= 1) continue;
      r.t = Math.min(1, r.t + dt / r.dur);
      r.mesh.scale.setScalar(r.r);
      (r.mesh.material as ShaderMaterial).uniforms.uT.value = r.t;
      if (r.t >= 1) r.mesh.visible = false;
    }
    let dirty = false;
    for (let i = 0; i < SPLATS; i++) {
      const age = this.splatAge[i];
      if (age > 30) continue;
      this.splatAge[i] = age + dt;
      if (age > 0.2 && age < 28) continue;
      const m = this.splatM[i];
      const k = age < 0.2 ? Math.min(1, age * 7 + 0.3) : Math.max(0, 1 - (age - 28) / 2);
      this.splats.setMatrixAt(i, _m.compose(m.p, m.q, _s.setScalar(m.s * k)));
      dirty = true;
    }
    if (dirty) this.splats.instanceMatrix.needsUpdate = true;
  }
}
