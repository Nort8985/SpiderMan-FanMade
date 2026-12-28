import {
  ACESFilmicToneMapping, AdditiveBlending, type Camera, HalfFloatType, LinearFilter, NoBlending, PCFShadowMap, type Scene, ShaderMaterial, Vector2, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { Preset } from './Quality';

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Вывод кадра: HDR-буфер, свечение, эффект скорости, цветокоррекция и выбор разрешения. */
export class Pipeline {
  readonly renderer: WebGLRenderer;
  /** Ширина внутреннего буфера в физических пикселях; 0 — по размеру окна. */
  width = 0;
  /** Наибольшая ширина кадра, которую принимает эта видеокарта при текущих пропорциях окна. */
  capWidth = 7680;
  private ratio = 1;
  /** Эффекты кадра, 0..1. */
  readonly fx = { speed: 0, hurt: 0, focus: 0, fade: 0, flash: 0 };
  speedFx = true;
  bloomOn = true;
  private q: Preset;
  private hdr: WebGLRenderTarget | null = null;
  private mips: WebGLRenderTarget[] = [];
  private quad = new FullScreenQuad();
  private down: ShaderMaterial;
  private up: ShaderMaterial;
  private comp: ShaderMaterial;
  private w = 1;
  private h = 1;
  private frame = 0;

  constructor(canvas: HTMLCanvasElement, q: Preset) {
    this.q = q;
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false });
    const r = this.renderer;
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 1.02;
    r.shadowMap.type = PCFShadowMap;
    r.shadowMap.enabled = q.shadow > 0;
    r.info.autoReset = false;
    this.down = new ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false, blending: NoBlending,
      uniforms: { t: { value: null }, px: { value: new Vector2() }, uPre: { value: 0 } }, vertexShader: VS,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float uPre;
        vec3 S(vec2 o) { vec3 c = min(texture2D(t, vUv + o * px).rgb, vec3(14.0));
          if (uPre > 0.5) { float l = max(c.r, max(c.g, c.b)); float k = max(l - 0.92, 0.0); c *= k * k / (k + 0.35) / max(l, 1e-3); } return c; }
        void main() { vec3 c = S(vec2(0.0)) * 4.0 + S(vec2(-1.0, -1.0)) + S(vec2(1.0, 1.0)) + S(vec2(1.0, -1.0)) + S(vec2(-1.0, 1.0)); gl_FragColor = vec4(c / 8.0, 1.0); }`,
    });
    this.up = new ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false, transparent: true, blending: AdditiveBlending,
      uniforms: { t: { value: null }, px: { value: new Vector2() } }, vertexShader: VS,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; uniform sampler2D t; uniform vec2 px;
        vec3 S(float x, float y) { return texture2D(t, vUv + vec2(x, y) * px).rgb; }
        void main() { vec3 c = S(-2.0, 0.0) + S(2.0, 0.0) + S(0.0, 2.0) + S(0.0, -2.0) + 2.0 * (S(-1.0, 1.0) + S(1.0, 1.0) + S(1.0, -1.0) + S(-1.0, -1.0)); gl_FragColor = vec4(c / 12.0 * 0.85, 1.0); }`,
    });
    this.comp = new ShaderMaterial({
      depthTest: false, depthWrite: false, blending: NoBlending,
      uniforms: { tScene: { value: null }, tBloom: { value: null }, uBloom: { value: 0.1 }, uSpeed: { value: 0 }, uHurt: { value: 0 }, uFocus: { value: 0 }, uFade: { value: 0 }, uFlash: { value: 0 }, uAspect: { value: 1 }, uSeed: { value: 0 }, uPx: { value: new Vector2() }, uAA: { value: 0 } },
      vertexShader: VS,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tScene, tBloom;
        uniform float uBloom, uSpeed, uHurt, uFocus, uFade, uFlash, uAspect, uSeed, uAA;
        uniform vec2 uPx;
        float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
        vec3 T(vec2 u) { return min(texture2D(tScene, u).rgb, vec3(40.0)); }
        float L(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)) / (1.0 + dot(c, vec3(0.3, 0.59, 0.11))); }
        vec3 aa(vec2 u) {
          vec3 m = T(u);
          vec3 a = T(u + uPx * vec2(-0.5, -0.5)), b = T(u + uPx * vec2(0.5, -0.5)), c = T(u + uPx * vec2(-0.5, 0.5)), d = T(u + uPx * vec2(0.5, 0.5));
          float la = L(a), lb = L(b), lc = L(c), ld = L(d), lm = L(m);
          float mx = max(lm, max(max(la, lb), max(lc, ld))), mn = min(lm, min(min(la, lb), min(lc, ld)));
          if (mx - mn < 0.045) return m;
          vec2 dir = vec2(-((la + lb) - (lc + ld)), (la + lc) - (lb + ld));
          dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + 0.03), -4.0, 4.0) * uPx;
          vec3 r1 = 0.5 * (T(u + dir * -0.1667) + T(u + dir * 0.1667));
          vec3 r2 = r1 * 0.5 + 0.25 * (T(u - dir * 0.5) + T(u + dir * 0.5));
          float l2 = L(r2);
          return (l2 < mn || l2 > mx) ? r1 : r2;
        }
        void main() {
          vec2 d = vUv - 0.5;
          float r = length(d * vec2(uAspect, 1.0));
          float n = ign(gl_FragCoord.xy + uSeed);
          float k = uSpeed * smoothstep(0.26, 0.95, r);
          vec3 c;
          if (k > 0.004) {
            c = vec3(0.0);
            for (int i = 0; i < 6; i++) c += T(vUv - d * k * 0.1 * (float(i) + n) / 6.0);
            c /= 6.0;
          } else c = uAA > 0.5 ? aa(vUv) : T(vUv);
          c += texture2D(tBloom, vUv).rgb * uBloom;
          float l = dot(c, vec3(0.3, 0.59, 0.11));
          c = mix(c, vec3(l) * vec3(0.9, 0.96, 1.15), uFocus * 0.55);
          // Лёгкая раздельная тонировка: чернильные тени, янтарные света.
          c *= mix(vec3(0.95, 0.95, 1.07), vec3(1.03, 1.0, 0.955), smoothstep(0.02, 0.75, l));
          float vg = smoothstep(0.42, 1.25, r);
          c *= 1.0 - vg * (0.38 + 0.2 * uSpeed);
          c = mix(c, vec3(0.7, 0.05, 0.02), uHurt * smoothstep(0.3, 1.0, r) * 0.6);
          c += uFlash;
          c *= 1.0 - uFade;
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb += (n - 0.5) / 255.0;
        }`,
    });
  }

  setQuality(q: Preset) {
    this.q = q;
    this.width = 0;
    this.renderer.shadowMap.enabled = q.shadow > 0;
    this.hdr?.dispose();
    this.hdr = null;
    this.resize(this.w, this.h);
  }

  get pixelRatio() {
    return this.ratio;
  }

  resize(w: number, h: number) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    // Предел текстуры конкретной видеокарты. Выбранная ширина ограничивается им,
    // а высота всегда следует пропорциям окна — без растяжения изображения.
    const cap = Math.min(7680, this.renderer.capabilities.maxTextureSize);
    this.capWidth = Math.max(2, Math.min(cap, Math.floor((cap * this.w) / this.h)) & ~1);
    const wanted = this.width || Math.round(this.w * (window.devicePixelRatio || 1));
    const pixels = Math.max(2, Math.min(wanted, this.capWidth) & ~1);
    this.ratio = pixels / this.w;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.w, this.h, false);
    const s = this.renderer.getDrawingBufferSize(new Vector2());
    if (!this.q.post) {
      this.hdr?.dispose();
      this.hdr = null;
      for (const m of this.mips) m.dispose();
      this.mips.length = 0;
      return;
    }
    if (!this.hdr) this.hdr = new WebGLRenderTarget(s.x, s.y, { type: HalfFloatType, samples: this.q.msaa, minFilter: LinearFilter, magFilter: LinearFilter });
    else this.hdr.setSize(s.x, s.y);
    this.comp.uniforms.uPx.value.set(1 / s.x, 1 / s.y);
    this.comp.uniforms.uAA.value = this.q.msaa > 0 ? 0 : 1;
    let mw = s.x >> 1, mh = s.y >> 1;
    const n = this.q.msaa > 0 ? 6 : 5;
    for (let i = 0; i < n; i++) {
      mw = Math.max(2, mw);
      mh = Math.max(2, mh);
      if (this.mips[i]) this.mips[i].setSize(mw, mh);
      else this.mips[i] = new WebGLRenderTarget(mw, mh, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
      mw >>= 1;
      mh >>= 1;
    }
    while (this.mips.length > n) this.mips.pop()!.dispose();
  }

  /** Собирает все шейдеры заранее — без заиканий в первые секунды игры. */
  async precompile(scene: Scene, camera: Camera) {
    this.renderer.setRenderTarget(this.hdr);
    if (this.renderer.extensions.has('KHR_parallel_shader_compile')) await this.renderer.compileAsync(scene, camera);
    else this.renderer.compile(scene, camera);
    this.renderer.setRenderTarget(null);
  }

  private pass(m: ShaderMaterial, target: WebGLRenderTarget | null) {
    this.quad.material = m;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  render(scene: Scene, camera: Camera) {
    const r = this.renderer;
    r.info.reset();
    this.frame++;
    if (!this.hdr) {
      r.setRenderTarget(null);
      r.render(scene, camera);
      return;
    }
    r.setRenderTarget(this.hdr);
    r.render(scene, camera);
    const auto = r.autoClear;
    r.autoClear = false;
    const c = this.comp.uniforms;
    if (this.q.bloom && this.bloomOn) {
      let src = this.hdr;
      this.mips.forEach((m, i) => {
        this.down.uniforms.t.value = src.texture;
        this.down.uniforms.px.value.set(1 / src.width, 1 / src.height);
        this.down.uniforms.uPre.value = i === 0 ? 1 : 0;
        this.pass(this.down, m);
        src = m;
      });
      for (let i = this.mips.length - 1; i > 0; i--) {
        this.up.uniforms.t.value = this.mips[i].texture;
        this.up.uniforms.px.value.set(0.5 / this.mips[i].width, 0.5 / this.mips[i].height);
        this.pass(this.up, this.mips[i - 1]);
      }
      c.uBloom.value = 0.17;
    } else c.uBloom.value = 0;
    c.tScene.value = this.hdr.texture;
    c.tBloom.value = this.mips[0].texture;
    c.uSpeed.value = this.speedFx ? this.fx.speed : 0;
    c.uHurt.value = this.fx.hurt;
    c.uFocus.value = this.fx.focus;
    c.uFade.value = this.fx.fade;
    c.uFlash.value = this.fx.flash;
    c.uAspect.value = this.w / this.h;
    c.uSeed.value = (this.frame % 64) * 5.588;
    this.pass(this.comp, null);
    r.autoClear = auto;
  }

  dispose() {
    this.hdr?.dispose();
    for (const m of this.mips) m.dispose();
    this.quad.dispose();
    this.renderer.dispose();
  }
}
