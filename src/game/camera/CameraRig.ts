import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { Input } from '../core/Input';
import { clamp, damp, dampAngle, lerp, saturate, smoothstep } from '../core/math';
import type { View } from '../core/Services';
import type { Settings } from '../core/Settings';
import { ball, makeHit, type PhysicsWorld, SOLID } from '../physics/PhysicsWorld';
import type { Player } from '../player/Player';

const _t = new Vector3();
const _d = new Vector3();
const _q = new Quaternion();
const _hit = makeHit();
const Z = new Vector3(0, 0, 1);

/** Камера от третьего лица: орбита, упругое следование, обход препятствий, чувство скорости. */
export class CameraRig implements View {
  readonly camera = new PerspectiveCamera(62, 1, 0.12, 4200);
  readonly forward = new Vector3(0, 0, 1);
  readonly flat = new Vector3(0, 0, 1);
  readonly right = new Vector3(-1, 0, 0);
  readonly eye = new Vector3();
  yaw = 0;
  pitch = -0.12;
  /** 0..1 — близость к бою: камера отъезжает. */
  combat = 0;
  speedK = 0;
  dist = 5;
  private focus = new Vector3();
  private want = 5;
  private zoom = 1;
  private trauma = 0;
  private time = 0;
  private roll = 0;
  private fov = 62;
  private dip = 0;
  private probe = ball(0.24);
  private phys: PhysicsWorld;
  private settings: Settings;

  constructor(phys: PhysicsWorld, settings: Settings) {
    this.phys = phys;
    this.settings = settings;
  }

  shake(power: number) {
    if (this.settings.graphics.cameraShake) this.trauma = Math.min(1, this.trauma + power);
  }
  kick(v: number) {
    this.dip = Math.min(0.55, this.dip + v);
  }

  /** Мгновенно ставит камеру за героем. */
  snap(p: Player, yaw = p.yaw) {
    this.yaw = yaw;
    this.pitch = -0.14;
    this.focus.copy(p.pos);
    this.focus.y += 0.55;
    this.dist = 5;
    this.axes();
  }

  private axes() {
    const cp = Math.cos(this.pitch);
    this.flat.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.right.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    this.forward.set(this.flat.x * cp, Math.sin(this.pitch), this.flat.z * cp);
  }

  /** Поворот читается до физики, чтобы герой двигался относительно свежего взгляда. */
  look(dt: number, p: Player, input: Input) {
    this.yaw -= input.lookX;
    this.pitch = clamp(this.pitch - input.lookY, -1.35, 1.2);
    if (input.zoom) this.zoom = clamp(this.zoom + input.zoom * 0.1, 0.7, 1.7);
    const s = p.state.name;
    const hs = Math.hypot(p.vel.x, p.vel.z);
    const idle = input.now - input.lastLook;
    if (this.settings.controls.autoCamera && idle > (input.isTouch ? 0.7 : 1.5)) {
      const fly = s === 'swing' || s === 'air' || s === 'zip';
      const k = saturate((idle - 0.7) * 0.8);
      if (hs > 7 && (fly || (s === 'ground' && Math.abs(input.moveX) > 0.15 && input.moveY > -0.3))) {
        const rate = (fly ? 1.7 : 0.9) * saturate(hs / 22) * k;
        this.yaw = dampAngle(this.yaw, Math.atan2(p.vel.x, p.vel.z), rate, dt);
      }
      if (fly && hs > 7) this.pitch = damp(this.pitch, clamp(p.vel.y * 0.009, -0.42, 0.2) - 0.08, 0.9 * k, dt);
      else if (s === 'ground' && p.wishMag > 0.3) this.pitch = damp(this.pitch, -0.16, 0.7 * k, dt);
    }
    this.axes();
  }

  update(dt: number, p: Player, aspect: number) {
    this.time += dt;
    const s = p.state.name;
    const sp = p.speed;
    this.speedK = damp(this.speedK, smoothstep(14, 52, sp), 3.5, dt);
    const wall = s === 'crawl' || s === 'wallrun';

    _t.copy(p.pos).add(p.offset);
    _t.y += wall ? 0.35 : 0.6;
    // Отставание фокуса даёт ощущение рывка и массы, но не больше 2,2 м.
    const lag = s === 'zip' ? 13 : lerp(20, 13, this.speedK);
    const k = 1 - Math.exp(-lag * dt);
    this.focus.x += (_t.x - this.focus.x) * k;
    this.focus.z += (_t.z - this.focus.z) * k;
    this.focus.y += (_t.y - this.focus.y) * (1 - Math.exp(-(p.grounded ? 12 : lag) * dt));
    _d.subVectors(this.focus, _t);
    const l = _d.length();
    const cap = 2.2 + this.speedK;
    if (l > 30) this.focus.copy(_t);
    else if (l > cap) this.focus.copy(_t).addScaledVector(_d, cap / l);

    this.dip = damp(this.dip, 0, 9, dt);
    const portrait = aspect < 1 ? 1.25 : 1;
    const base = wall ? 4.7 : s === 'swing' || s === 'zip' ? 5.9 : s === 'air' ? 5.6 : lerp(4.7, 6, this.combat);
    this.want = damp(this.want, (base + this.speedK * 2.4) * this.zoom * portrait, 4, dt);

    const shoulder = 0.34 * (1 - this.speedK) * (1 - this.combat * 0.7) * (aspect < 1 ? 0.4 : 1);
    _t.copy(this.focus).addScaledVector(this.right, shoulder);
    _t.y -= this.dip;
    _d.copy(this.forward).negate();
    let free = this.want;
    if (this.phys.sweep(this.probe, _t, _d, this.want, 0.02, SOLID, _hit)) free = Math.max(0.35, _hit.dist);
    this.dist = free < this.dist ? damp(this.dist, free, 30, dt) : damp(this.dist, free, 4.5, dt);
    if (this.dist > free) this.dist = free;
    this.camera.position.copy(_t).addScaledVector(_d, this.dist);

    this.camera.up.set(0, 1, 0);
    _t.copy(this.camera.position).add(this.forward);
    this.camera.lookAt(_t);
    // Крен в поворотах на нити и лёгкая тряска.
    const turn = s === 'swing' ? (p.state as unknown as { roll: number }).roll : 0;
    this.roll = damp(this.roll, turn * 0.09 * this.speedK, 3.5, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    const tr = this.trauma * this.trauma;
    const n = (a: number) => Math.sin(this.time * 31 * a + a * 7) * 0.6 + Math.sin(this.time * 53 * a + a * 3) * 0.4;
    if (this.settings.graphics.cameraShake && tr > 0.0005) {
      this.camera.rotateX(n(1) * tr * 0.045);
      this.camera.rotateY(n(1.13) * tr * 0.045);
      this.camera.position.y += n(1.31) * tr * 0.12;
    }
    this.camera.quaternion.multiply(_q.setFromAxisAngle(Z, this.roll + (this.settings.graphics.cameraShake ? n(0.91) * tr * 0.03 : 0)));

    const fov = (aspect < 1 ? 74 : 62) + (this.settings.graphics.speedFx ? this.speedK * 17 : this.speedK * 6);
    this.fov = damp(this.fov, fov, 5, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.02 || this.camera.aspect !== aspect) {
      this.camera.fov = this.fov;
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld(true);
    this.eye.copy(this.camera.position);
  }

  /** Проекция мировой точки на экран: x, y в долях (0..1), z — глубина (<0 за спиной). */
  project(v: Vector3, out: Vector3): Vector3 {
    _t.copy(v).applyMatrix4(this.camera.matrixWorldInverse);
    const z = -_t.z;
    _t.applyMatrix4(this.camera.projectionMatrix);
    return out.set(_t.x * 0.5 + 0.5, 0.5 - _t.y * 0.5, z);
  }
}
