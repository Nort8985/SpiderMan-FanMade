import {
  BackSide, BufferAttribute, Color, DirectionalLight, Group, HemisphereLight, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicMaterial, NormalBlending, PlaneGeometry, PMREMGenerator,
  Scene, ShaderMaterial, SphereGeometry, Vector3, type WebGLRenderer, type WebGLRenderTarget,
} from 'three';
import { clamp, damp, lerp, RNG, saturate, smoothstep } from '../core/math';
import { HAZE_PARS, shared } from '../render/materials';
import type { Preset } from '../render/Quality';
import { WATER_Y } from './CityPlan';

interface SkyKey { h: number; top: string; hor: string; sun: string; si: number; ei: number }
/** Палитра суток: цвет зенита, горизонта, светила, сила солнца и рассеянного света. */
const KEYS: SkyKey[] = [
  { h: 0, top: '#070b1c', hor: '#1b2447', sun: '#a9bcff', si: 0.75, ei: 2.6 },
  { h: 4.7, top: '#0a1026', hor: '#262c52', sun: '#a9bcff', si: 0.65, ei: 2.4 },
  { h: 5.8, top: '#22335f', hor: '#cf7f63', sun: '#ff8a50', si: 0.7, ei: 1.3 },
  { h: 6.7, top: '#4a6c9f', hor: '#f6bb90', sun: '#ffab6b', si: 2.4, ei: 1.35 },
  { h: 8.6, top: '#4a83c2', hor: '#dfe5e6', sun: '#ffe2bd', si: 3.9, ei: 1.3 },
  { h: 12.6, top: '#3a7ac4', hor: '#c9dcea', sun: '#fff3df', si: 4.4, ei: 1.25 },
  { h: 16.4, top: '#477bb8', hor: '#ebdfc6', sun: '#ffdca8', si: 4.1, ei: 1.3 },
  { h: 18.3, top: '#4a659a', hor: '#ffb574', sun: '#ff9d55', si: 3.4, ei: 1.35 },
  { h: 19.5, top: '#2d3a70', hor: '#ee7a5e', sun: '#ff6e40', si: 1.7, ei: 1.6 },
  { h: 20.5, top: '#121a40', hor: '#623f6c', sun: '#a9bcff', si: 0.3, ei: 2.1 },
  { h: 21.8, top: '#070b1c', hor: '#1b2447', sun: '#a9bcff', si: 0.75, ei: 2.6 },
  { h: 24, top: '#070b1c', hor: '#1b2447', sun: '#a9bcff', si: 0.75, ei: 2.6 },
];

export type WeatherName = 'clear' | 'clouds' | 'overcast' | 'rain' | 'fog' | 'storm';
export const WEATHER_LABEL: Record<WeatherName, string> = { clear: 'Ясно', clouds: 'Облачно', overcast: 'Пасмурно', rain: 'Дождь', fog: 'Туман', storm: 'Гроза' };
interface WeatherSpec { cover: number; rain: number; fog: number; wind: number }
const WEATHER: Record<WeatherName, WeatherSpec> = {
  clear: { cover: 0.22, rain: 0, fog: 0, wind: 2 },
  clouds: { cover: 0.52, rain: 0, fog: 0.1, wind: 3.5 },
  overcast: { cover: 0.84, rain: 0, fog: 0.3, wind: 4 },
  rain: { cover: 0.92, rain: 0.7, fog: 0.45, wind: 6 },
  fog: { cover: 0.68, rain: 0, fog: 1, wind: 1 },
  storm: { cover: 1, rain: 1, fog: 0.55, wind: 10 },
};

const _c = new Color();
const _k = { top: new Color(), hor: new Color(), sun: new Color() };
const ACES = '#include <tonemapping_fragment>\n#include <colorspace_fragment>';

/** Небо, солнце и луна, смена суток, погода, вода и отражения окружения. */
export class Sky {
  readonly group = new Group();
  readonly sun = new DirectionalLight('#fff', 3);
  /** Свет, отражённый мостовыми и фасадами: не даёт теням уйти в чистую синеву. */
  readonly bounce = new HemisphereLight('#cfd6dc', '#a8947a', 0.5);
  hour = 17.2;
  /** Игровых часов в секунду. */
  rate = 1 / 60;
  weather: WeatherName = 'clear';
  private target: WeatherSpec = { ...WEATHER.clear };
  now: WeatherSpec = { ...WEATHER.clear };
  private weatherT = 200;
  autoWeather = true;
  private flash = 0;
  onThunder: (() => void) | null = null;
  onWeather: ((n: WeatherName) => void) | null = null;
  envIntensity = 1;

  private u = {
    uTop: { value: new Color() }, uHor: { value: new Color() }, uSunCol: { value: new Color() }, uSunI: { value: 1 }, uCover: { value: 0.3 },
    uDisc: { value: 1 }, uFlash: { value: 0 }, uWindV: { value: new Vector3(3, 0, 1) }, uRain: { value: 0 },
  };
  private dome: Mesh;
  private rain: Mesh;
  private envScene = new Scene();
  private pmrem: PMREMGenerator | null = null;
  private envRT: WebGLRenderTarget | null = null;
  private envStamp = -99;
  private envCover = -1;
  private rng = new RNG(Date.now() & 0xffff);
  private shadowR = 60;
  private shadowTexel = 0.1;
  private lx = new Vector3();
  private ly = new Vector3();

  constructor(q: Preset) {
    const mat = new ShaderMaterial({
      side: BackSide, depthWrite: false, uniforms: { ...shared, ...this.u },
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww; gl_Position.z *= 0.99999; }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 uTop, uHor, uSunCol, uSunDir, uHazeColor, uWindV;
        uniform float uSunI, uCover, uDisc, uFlash, uNight, uTime;
        uniform sampler2D uNoise;
        float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        void main() {
          vec3 d = normalize(vDir);
          float y = max(d.y, 0.0);
          vec3 col = mix(uHor, uTop, 1.0 - pow(1.0 - y, 3.4));
          float s = max(dot(d, uSunDir), 0.0);
          float clearK = 1.0 - uCover * 0.75;
          col += uSunCol * (pow(s, 6.0) * 0.16 + pow(s, 40.0) * 0.3) * min(uSunI, 2.0) * 0.55 * clearK;
          if (uNight > 0.02 && d.y > 0.0) {
            vec3 q = d * 210.0, c = floor(q);
            float h = h31(c);
            float st = step(0.9972, h) * smoothstep(0.55, 0.1, length(fract(q) - 0.5)) * (0.5 + 0.5 * sin(uTime * 2.0 + h * 900.0));
            col += vec3(0.8, 0.88, 1.0) * st * uNight * clearK * smoothstep(0.02, 0.3, d.y) * 1.6;
          }
          float disc = mix(smoothstep(0.99955, 0.9998, s) * 26.0, smoothstep(0.99968, 0.99976, s) * 2.4, uNight);
          float cloud = 0.0;
          if (d.y > 0.0) {
            vec2 p = d.xz / (d.y + 0.16) * 0.085;
            vec2 w = uWindV.xz * uTime * 0.00055;
            float a = texture2D(uNoise, p + w).r;
            float b = texture2D(uNoise, p * 3.1 - w * 1.6 + 0.3).g;
            float f = texture2D(uNoise, p * 9.0 + w * 2.2).r;
            float n = a * 0.62 + b * 0.27 + f * 0.11;
            float lo = mix(0.72, 0.18, uCover);
            cloud = smoothstep(lo, lo + 0.26, n) * smoothstep(0.0, 0.16, d.y);
            float a2 = texture2D(uNoise, p + w + uSunDir.xz * 0.02).r;
            float lit = clamp(0.62 + (a - a2) * 2.4 + (n - lo) * -0.55, 0.0, 1.0);
            vec3 dark = mix(uHor, uTop, 0.55) * mix(0.92, 0.5, uCover);
            vec3 bright = mix(uHor * 1.05, uSunCol * (0.32 + 0.2 * min(uSunI, 3.0)), 0.55) * mix(1.0, 0.6, uCover) + uSunCol * pow(s, 10.0) * 0.45 * clearK;
            vec3 cc = mix(dark, bright, lit) + uFlash * vec3(0.7, 0.75, 0.95) * (0.4 + lit);
            col = mix(col, cc, cloud * 0.94);
          }
          col += uSunCol * disc * uDisc * (1.0 - cloud) * step(0.0, d.y + 0.01);
          col = mix(col, uHazeColor, smoothstep(0.1, -0.02, d.y) * 0.85);
          gl_FragColor = vec4(col, 1.0);
          ${ACES}
        }`,
    });
    this.dome = new Mesh(new SphereGeometry(1, 40, 24), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 50;
    this.group.add(this.dome);
    // Отдельная сцена для карты отражений: небо и тёмная земля.
    const envDome = new Mesh(this.dome.geometry, mat);
    envDome.frustumCulled = false;
    const ground = new Mesh(new SphereGeometry(40, 24, 8, 0, Math.PI * 2, Math.PI * 0.53, Math.PI * 0.47), new MeshBasicMaterial({ side: BackSide }));
    this.groundMat = ground.material as MeshBasicMaterial;
    this.envScene.add(envDome, ground);

    this.group.add(this.makeWater());
    this.rain = this.makeRain(2400);
    this.group.add(this.rain);

    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 900;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 2.2;
    this.group.add(this.sun, this.sun.target, this.bounce);
    this.setQuality(q);
  }
  private groundMat: MeshBasicMaterial;

  setQuality(q: Preset) {
    const s = this.sun.shadow;
    this.sun.castShadow = q.shadow > 0;
    if (q.shadow > 0) {
      if (s.mapSize.x !== q.shadow) {
        s.mapSize.set(q.shadow, q.shadow);
        s.map?.dispose();
        s.map = null;
      }
      const R = (this.shadowR = q.shadowRadius);
      Object.assign(s.camera, { left: -R, right: R, top: R, bottom: -R });
      s.camera.updateProjectionMatrix();
      this.shadowTexel = (2 * R) / q.shadow;
      s.normalBias = this.shadowTexel * 0.9;
    }
    (this.rain.geometry as InstancedBufferGeometry).instanceCount = q.rain;
    this.envSize = q.env;
    this.envStamp = -99;
  }
  private envSize = 64;

  private makeWater(): Mesh {
    const g = new PlaneGeometry(7000, 7000).rotateX(-Math.PI / 2);
    const m = new Mesh(g, new ShaderMaterial({
      uniforms: { ...shared, ...this.u },
      vertexShader: 'varying vec3 vP; void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vP;
        uniform vec3 uTop, uHor, uSunCol;
        uniform float uSunI, uTime, uNight, uRain;
        uniform sampler2D uNoise, uCityLight;
        uniform vec4 uCityRect;
        ${HAZE_PARS}
        void main() {
          vec3 V = vP - cameraPosition;
          float d = length(V);
          V /= d;
          vec2 p = vP.xz;
          float near = exp(-d * 0.006), mid = exp(-d * 0.0016);
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          vec2 big = texture2D(uNoise, rot * p * 0.0023 + uTime * 0.0006).rg - 0.5;
          vec2 n = (texture2D(uNoise, p * 0.021 + big * 0.35 + uTime * vec2(0.005, 0.0034)).rg - 0.5) * mid * 0.6
            + (texture2D(uNoise, rot * p * 0.066 - uTime * vec2(0.011, 0.015)).gr - 0.5) * 0.95 * mix(0.12, 1.0, mid)
            + (texture2D(uNoise, p * (0.21 + uRain * 0.3) + uTime * vec2(0.03, -0.02)).rg - 0.5) * near * (0.6 + uRain) + big * 0.14;
          vec3 N = normalize(vec3(n.x * 0.2, 1.0, n.y * 0.2));
          float F = 0.03 + 0.97 * pow(1.0 - max(dot(-V, N), 0.0), 5.0);
          vec3 R = reflect(V, N);
          R.y = abs(R.y);
          vec3 sky = mix(uHor, uTop, 1.0 - pow(1.0 - R.y, 3.0)) * 0.9;
          vec3 col = mix(mix(vec3(0.016, 0.06, 0.066), vec3(0.004, 0.011, 0.024), uNight) * (0.6 + n.x), sky, F);
          col += uSunCol * uSunI * pow(max(dot(R, uSunDir), 0.0), 260.0) * 4.0;
          vec2 lu = (p + V.xz * 5.0 + n * 26.0 - uCityRect.xy) * uCityRect.z;
          vec3 L = texture2D(uCityLight, lu).rgb;
          col += L * L * uNight * 0.55;
          col = applyHaze(col, vP);
          gl_FragColor = vec4(col, 1.0);
          ${ACES}
        }`,
    }));
    m.position.y = WATER_Y;
    m.frustumCulled = false;
    m.renderOrder = 20;
    return m;
  }

  private makeRain(max: number): Mesh {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(max * 3);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 3));
    const m = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: NormalBlending, uniforms: { ...shared, ...this.u },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform vec3 uWindV;
        uniform float uTime, uRain;
        varying float vA;
        void main() {
          vec3 B = vec3(44.0, 32.0, 44.0);
          vec3 vel = vec3(uWindV.x, -21.0 - 6.0 * aSeed.x, uWindV.z);
          vec3 p = mod(aSeed * B + vel * mod(uTime, 600.0) - cameraPosition, B) - B * 0.5;
          vec3 dir = normalize(vel);
          vec3 side = normalize(cross(dir, p + 1e-3));
          float d = length(p);
          vec3 w = cameraPosition + p + dir * (position.y * 0.95) + side * position.x * (0.007 + d * 0.0007);
          vA = (1.0 - position.y * 0.7) * smoothstep(1.0, 4.0, d) * smoothstep(22.0, 12.0, d) * step(aSeed.z, uRain);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: `varying float vA; uniform vec3 uHazeColor; uniform float uNight; void main() { gl_FragColor = vec4(uHazeColor * 0.8 + 0.18, vA * mix(0.34, 0.2, uNight));\n${ACES}\n}`,
    }));
    m.frustumCulled = false;
    m.renderOrder = 60;
    m.visible = false;
    return m;
  }

  setWeather(n: WeatherName, instant = false) {
    this.weather = n;
    this.target = { ...WEATHER[n] };
    if (instant) {
      this.now = { ...WEATHER[n] };
      shared.uWet.value = this.now.rain > 0 ? 1 : 0;
    }
    this.onWeather?.(n);
  }

  get isNight() {
    return shared.uNight.value > 0.5;
  }

  update(dt: number, cam: Vector3, focus: Vector3) {
    // Час приходит и из сохранения, и из настроек — приводим его к суткам,
    // иначе свет и часы уезжают за 24:00.
    this.hour = ((((Number.isFinite(this.hour) ? this.hour : 0) % 24) + 24) % 24 + dt * this.rate) % 24;
    if (this.autoWeather) {
      this.weatherT -= dt;
      if (this.weatherT <= 0) {
        this.weatherT = this.rng.range(150, 300);
        const next: Record<WeatherName, WeatherName[]> = {
          clear: ['clouds', 'clouds', 'clear', 'fog'], clouds: ['clear', 'overcast', 'clear', 'rain'], overcast: ['rain', 'clouds', 'storm'],
          rain: ['clouds', 'overcast', 'storm', 'clear'], fog: ['clear', 'clouds'], storm: ['rain', 'clouds'],
        };
        this.setWeather(this.rng.pick(next[this.weather]));
      }
    }
    const w = this.now, t = this.target;
    w.cover = damp(w.cover, t.cover, 0.12, dt);
    w.rain = damp(w.rain, t.rain, t.rain > w.rain ? 0.1 : 0.25, dt);
    w.fog = damp(w.fog, t.fog, 0.12, dt);
    w.wind = damp(w.wind, t.wind, 0.2, dt);
    const wet = shared.uWet;
    wet.value = clamp(wet.value + (w.rain > 0.15 ? 0.035 : -0.012) * dt, 0, 1);

    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1].h <= this.hour) i++;
    const a = KEYS[i], b = KEYS[i + 1], f = saturate((this.hour - a.h) / (b.h - a.h));
    const mix = (out: Color, p: string, q: string) => out.set(p).lerp(_c.set(q), f);
    mix(_k.top, a.top, b.top);
    mix(_k.hor, a.hor, b.hor);
    mix(_k.sun, a.sun, b.sun);
    let si = lerp(a.si, b.si, f);
    const ei = lerp(a.ei, b.ei, f);

    const day = this.hour > 5.7 && this.hour < 20.1;
    const ang = ((this.hour - 5.7) / 14.4) * Math.PI;
    const dir = shared.uSunDir.value;
    if (day) dir.set(Math.cos(ang) * 0.88, Math.max(0.07, Math.sin(ang) * 1.08), 0.44).normalize();
    else dir.set(-0.42, 0.74, -0.5).normalize();
    // Светило сменяется в момент, когда его свет погашен.
    si *= saturate(Math.min(Math.abs(this.hour - 5.7), Math.abs(this.hour - 20.1)) * 5);
    const elev = day ? Math.sin(ang) * 1.08 : 0;
    const night = (shared.uNight.value = 1 - smoothstep(0.03, 0.34, elev));

    // Пасмурное небо: всё сдвигается к серому, солнце прячется.
    const gray = (_k.hor.r * 0.3 + _k.hor.g * 0.5 + _k.hor.b * 0.2) * 0.62;
    const ov = smoothstep(0.45, 1, w.cover);
    _k.hor.lerp(_c.setRGB(gray * 0.98, gray, gray * 1.06), ov * 0.88);
    const gt = gray * 0.62;
    _k.top.lerp(_c.setRGB(gt * 0.94, gt, gt * 1.1), ov * 0.88);
    si *= 1 - ov * 0.9;

    if (this.weather === 'storm' && w.rain > 0.5 && this.rng.next() < dt * 0.11) {
      this.flash = 1;
      this.onThunder?.();
    }
    this.flash = Math.max(0, this.flash - dt * (this.flash > 0.6 ? 6 : 2.2));

    const u = this.u;
    u.uTop.value.copy(_k.top);
    u.uHor.value.copy(_k.hor);
    u.uSunCol.value.copy(_k.sun);
    u.uSunI.value = si;
    u.uCover.value = w.cover;
    u.uDisc.value = 1 - ov;
    u.uFlash.value = this.flash;
    u.uRain.value = w.rain;
    u.uWindV.value.set(w.wind, 0, w.wind * 0.4);
    this.rain.visible = w.rain > 0.02;
    shared.uHazeColor.value.copy(_k.hor).lerp(_k.top, 0.14);
    shared.uHazeSun.value.copy(_k.hor).lerp(_k.sun, 0.45 * (1 - ov)).multiplyScalar(1 + 0.25 * (1 - night) * (1 - ov));
    shared.uHaze.value.set(lerp(0.0006, 0.004, w.fog), 1 / lerp(80, 70, w.fog), lerp(0.00013, 0.0013, w.fog) + w.rain * 0.0004);

    this.sun.color.copy(_k.sun);
    this.sun.intensity = si + this.flash * 2.5;
    this.bounce.intensity = lerp(1.15, 0.16, night) * lerp(1, 1.25, ov);
    this.bounce.groundColor.copy(_k.sun).lerp(_c.setRGB(0.42, 0.36, 0.3), 0.75);
    this.envIntensity = ei * lerp(1, 1.3, ov) + this.flash * 1.4;
    this.placeSun(focus, dir);
    this.dome.position.copy(cam);
    this.dome.updateMatrixWorld();
  }

  /** Карта теней едет за героем, привязанная к своей сетке — тени не мерцают. */
  private placeSun(focus: Vector3, dir: Vector3) {
    const t = this.shadowTexel;
    this.lx.set(0, 1, 0).cross(dir).normalize();
    this.ly.crossVectors(dir, this.lx);
    const x = Math.round(focus.dot(this.lx) / t) * t, y = Math.round(focus.dot(this.ly) / t) * t, z = focus.dot(dir);
    const c = this.sun.target.position.set(0, 0, 0).addScaledVector(this.lx, x).addScaledVector(this.ly, y).addScaledVector(dir, z);
    this.sun.position.copy(c).addScaledVector(dir, 450);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
    shared.uNearShadow.value.set(c.x, c.y, c.z, this.sun.castShadow ? this.shadowR : 0);
  }

  /** Обновляет карту отражений, когда небо заметно изменилось. */
  updateEnv(renderer: WebGLRenderer, scene: Scene, force = false) {
    scene.environmentIntensity = this.envIntensity;
    const dh = Math.abs(this.hour - this.envStamp);
    if (!force && dh < 0.45 && Math.abs(this.envCover - this.now.cover) < 0.12) return;
    this.envStamp = this.hour;
    this.envCover = this.now.cover;
    this.pmrem ??= new PMREMGenerator(renderer);
    this.groundMat.color.copy(this.u.uHor.value).multiplyScalar(0.32);
    const disc = this.u.uDisc.value;
    this.u.uDisc.value = 0;
    const old = this.envRT;
    this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 100, { size: this.envSize });
    this.u.uDisc.value = disc;
    scene.environment = this.envRT.texture;
    old?.dispose();
  }

  timeLabel(): string {
    const raw = Number.isFinite(this.hour) ? this.hour : 0;
    const day = ((raw % 24) + 24) % 24;
    const h = Math.floor(day), m = Math.floor((day - h) * 60) % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}
