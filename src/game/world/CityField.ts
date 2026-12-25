import {
  DataTexture, FloatType, HalfFloatType, LinearFilter, NearestFilter, RedFormat, RGBAFormat, ShaderMaterial, type Texture, UnsignedByteType, Vector2, type Vector3, type WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { clamp } from '../core/math';
import { SHADOW_MAX_H, shared } from '../render/materials';
import { type CityPlan, F } from './CityPlan';

const SIZE = 1200;
const PASSES = 9;

/**
 * Поле высот города. Из него считаются дальние тени от солнца (логарифмическим
 * «удвоением» луча за 9 дешёвых проходов, по одному на кадр), открытость неба
 * в каньонах улиц и карта света ночных фонарей.
 */
export class CityField {
  readonly heights: Float32Array;
  readonly N: number;
  private base: DataTexture;
  private rt: WebGLRenderTarget[] = [];
  private quad: FullScreenQuad;
  private mat: ShaderMaterial;
  private pass = -1;
  private src = 0;
  private shown = 2;
  private dir = new Vector2();
  private drop = 0;

  constructor(plan: CityPlan, N: number) {
    this.N = N;
    const texel = SIZE / N;
    const H = (this.heights = new Float32Array(N * N));
    const fill = (x: number, z: number, w: number, d: number, top: number) => {
      const i0 = clamp(Math.round((x - w / 2 + SIZE / 2) / texel), 0, N - 1), i1 = clamp(Math.round((x + w / 2 + SIZE / 2) / texel), 0, N);
      const j0 = clamp(Math.round((z - d / 2 + SIZE / 2) / texel), 0, N - 1), j1 = clamp(Math.round((z + d / 2 + SIZE / 2) / texel), 0, N);
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const k = j * N + i;
        if (H[k] < top) H[k] = top;
      }
    };
    for (const v of plan.volumes) fill(v.x, v.z, v.w, v.d, v.y + v.h);
    const enc = new Float32Array(N * N);
    for (let i = 0; i < enc.length; i++) enc[i] = Math.sqrt(H[i] / SHADOW_MAX_H);
    this.base = new DataTexture(enc, N, N, RedFormat, FloatType);
    this.base.minFilter = this.base.magFilter = NearestFilter;
    this.base.needsUpdate = true;

    for (let i = 0; i < 3; i++) {
      this.rt.push(new WebGLRenderTarget(N, N, { format: RedFormat, type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: false }));
    }
    this.mat = new ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { tPrev: { value: null }, uOff: { value: new Vector2() }, uDrop: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform highp sampler2D tPrev;
        uniform vec2 uOff;
        uniform float uDrop;
        void main() {
          float a = texture2D(tPrev, vUv).r;
          vec2 q = vUv + uOff;
          float b = texture2D(tPrev, q).r;
          float hb = (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) ? 0.0 : b * b * ${SHADOW_MAX_H.toFixed(1)} - uDrop;
          float h = max(a * a * ${SHADOW_MAX_H.toFixed(1)}, hb);
          gl_FragColor = vec4(sqrt(clamp(h / ${SHADOW_MAX_H.toFixed(1)}, 0.0, 1.0)));
        }`,
    });
    this.quad = new FullScreenQuad(this.mat);
    shared.uCityRect.value.set(-SIZE / 2, -SIZE / 2, 1 / SIZE, texel);
    shared.uCityField.value = this.openness();
    shared.uCityLight.value = this.lights(plan);
  }

  heightAt(x: number, z: number): number {
    const i = Math.floor(((x + SIZE / 2) / SIZE) * this.N), j = Math.floor(((z + SIZE / 2) / SIZE) * this.N);
    if (i < 0 || j < 0 || i >= this.N || j >= this.N) return 0;
    const h = this.heights[j * this.N + i];
    // Пустая клетка или поле другого размера не должны протащить NaN в физику.
    return Number.isFinite(h) ? h : 0;
  }

  /** Доля видимого неба на уровне земли. */
  private openness(): Texture {
    const M = 256, st = SIZE / M;
    const data = new Uint8Array(M * M);
    const dirs = Array.from({ length: 8 }, (_, i) => [Math.cos((i / 8) * Math.PI * 2), Math.sin((i / 8) * Math.PI * 2)]);
    const ds = [5, 11, 20, 34, 55, 85];
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const x = (i + 0.5) * st - SIZE / 2, z = (j + 0.5) * st - SIZE / 2;
      let sum = 0;
      for (const [cx, cz] of dirs) {
        let sl = 0;
        for (const d of ds) sl = Math.max(sl, this.heightAt(x + cx * d, z + cz * d) / d);
        sum += 1 / (1 + sl * sl * 0.6);
      }
      data[j * M + i] = clamp(0.34 + 0.72 * (sum / 8), 0, 1) * 255;
    }
    const t = new DataTexture(data, M, M, RedFormat, UnsignedByteType);
    t.minFilter = t.magFilter = LinearFilter;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  }

  private lights(plan: CityPlan): Texture {
    const M = 512, st = SIZE / M;
    const acc = new Float32Array(M * M * 3);
    const splat = (x: number, z: number, r: number, cr: number, cg: number, cb: number) => {
      const cx = (x + SIZE / 2) / st - 0.5, cz = (z + SIZE / 2) / st - 0.5, R = Math.ceil((r * 2.4) / st);
      for (let j = Math.max(0, Math.floor(cz - R)); j <= Math.min(M - 1, cz + R); j++) for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(M - 1, cx + R); i++) {
        const d2 = ((i - cx) ** 2 + (j - cz) ** 2) * st * st;
        const w = Math.exp(-d2 / (r * r * 0.9));
        const k = (j * M + i) * 3;
        acc[k] += cr * w;
        acc[k + 1] += cg * w;
        acc[k + 2] += cb * w;
      }
    };
    for (const p of plan.props) {
      if (p.t === 'lamp') splat(p.x + Math.sin(p.ry) * 1.6 * p.s, p.z + Math.cos(p.ry) * 1.6 * p.s, 8.2, 0.5, 0.34, 0.17);
      else if (p.t === 'kiosk' || p.t === 'busStop') splat(p.x, p.z, 4, 0.3, 0.32, 0.34);
      else if (p.t === 'billboard') splat(p.x, p.z, 6, 0.2, 0.18, 0.15);
    }
    for (const s of plan.signs) splat(s.x, s.z, 3.4, 0.2, 0.13, 0.11);
    for (const v of plan.volumes) {
      if (v.y > 0 || (v.style !== F.SHOP && v.style !== F.LOBBY)) continue;
      for (let t = -0.5; t <= 0.5; t += 5 / Math.max(5, v.w)) for (const s of [-1, 1]) splat(v.x + t * v.w, v.z + s * (v.d / 2 + 1), 3.6, 0.16, 0.12, 0.075);
      for (let t = -0.5; t <= 0.5; t += 5 / Math.max(5, v.d)) for (const s of [-1, 1]) splat(v.x + s * (v.w / 2 + 1), v.z + t * v.d, 3.6, 0.16, 0.12, 0.075);
    }
    const data = new Uint8Array(M * M * 4);
    for (let i = 0; i < M * M; i++) {
      for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.sqrt(clamp(acc[i * 3 + c], 0, 1)) * 255;
      data[i * 4 + 3] = 255;
    }
    const t = new DataTexture(data, M, M, RGBAFormat, UnsignedByteType);
    t.minFilter = t.magFilter = LinearFilter;
    t.needsUpdate = true;
    return t;
  }

  /** Один проход за кадр; при `full` — всё сразу (загрузка, смена времени). */
  tick(renderer: WebGLRenderer, sun: Vector3, full = false) {
    const prev = renderer.getRenderTarget();
    let steps = full ? PASSES + 1 : 1;
    if (full) this.pass = -1;
    while (steps-- > 0) {
      if (this.pass < 0) {
        const h = Math.max(0.02, Math.hypot(sun.x, sun.z));
        this.dir.set(sun.x / h, sun.z / h);
        this.drop = Math.max(0.12, sun.y / h);
        this.pass = 0;
      }
      const free = [0, 1, 2].filter((i) => i !== this.shown);
      const dst = this.pass === 0 ? free[0] : free.find((i) => i !== this.src)!;
      const k = 2 ** this.pass / this.N;
      this.mat.uniforms.tPrev.value = this.pass === 0 ? this.base : this.rt[this.src].texture;
      this.mat.uniforms.uOff.value.set(this.dir.x * k, this.dir.y * k);
      this.mat.uniforms.uDrop.value = this.drop * k * SIZE;
      renderer.setRenderTarget(this.rt[dst]);
      this.quad.render(renderer);
      this.src = dst;
      if (++this.pass >= PASSES) {
        this.shown = dst;
        shared.uCityShadow.value = this.rt[dst].texture;
        this.pass = -1;
        if (full) break;
      }
    }
    renderer.setRenderTarget(prev);
  }
}
