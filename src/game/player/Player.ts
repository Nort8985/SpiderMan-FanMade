import { Quaternion, Vector3 } from 'three';
import { clamp, damp, dampAngle, dampQ, dampV, lookQuat, TAU } from '../core/math';
import type { Controls, Effects, Sfx, View } from '../core/Services';
import type { EventBus } from '../core/Events';
import type { Settings } from '../core/Settings';
import { CharacterMover } from '../physics/CharacterMover';
import { ball, capsule, type Hit, Layer, makeHit, type PhysicsWorld, type Shape, SOLID, type Surface } from '../physics/PhysicsWorld';
import type { Hand } from '../websystem/AnchorFinder';
import type { WebSystem } from '../websystem/WebSystem';
import { type CityPlan, WATER_Y } from '../world/CityPlan';
import type { ClipName } from '../character/Poses';
import { AirState, DownState, StunState, SwimState } from './states/air';
import { AttackState } from './states/attack';
import { GroundState, MantleState, RollState, VaultState } from './states/ground';
import { SwingState, ZipState } from './states/web';
import { CrawlState, WallRunState } from './states/wall';
import type { PlayerState } from './states/PlayerState';

export const STAND = 0.88;
export const CLING = 0.42;
export const UP = new Vector3(0, 1, 0);
export const DOWN = new Vector3(0, -1, 0);
export const GRAVITY = 23;

export type StateName =
  | 'ground' | 'air' | 'swing' | 'zip' | 'wallrun' | 'crawl' | 'mantle' | 'vault' | 'roll' | 'attack' | 'swim' | 'stun' | 'down';

/** Множители, которые меняют улучшения. */
export interface PlayerMods {
  maxHp: number;
  damage: number;
  swing: number;
  zipRange: number;
  silk: number;
  silkRegen: number;
  focus: number;
  regen: number;
}
export const BASE_MODS: PlayerMods = { maxHp: 100, damage: 1, swing: 1, zipRange: 72, silk: 6, silkRegen: 0.55, focus: 1, regen: 5 };

const _v = new Vector3();
const _w = new Vector3();
const _u = new Vector3();
const _h = makeHit();

/** Герой: физическое тело, машина состояний и целевая ориентация для аниматора. */
export class Player {
  readonly pos = new Vector3(0, 2, 0);
  readonly vel = new Vector3();
  readonly wish = new Vector3();
  wishMag = 0;
  yaw = 0;

  /** Видимая ориентация: «вверх», «вперёд», смещение корня и расстояние до опоры. */
  readonly tUp = new Vector3(0, 1, 0);
  readonly tFwd = new Vector3(0, 0, 1);
  readonly tOffset = new Vector3();
  tFoot = STAND;
  orientRate = 14;
  readonly quat = new Quaternion();
  readonly offset = new Vector3();
  /**
   * Смещение видимой модели относительно физической капсулы. В заставке герой сидит
   * на гребне парапета, а капсула остаётся на крыше: гребень шириной 36 см её не удержит.
   */
  readonly seat = new Vector3();
  foot = STAND;
  private tQuat = new Quaternion();

  /** Сальто и вращения поверх позы. */
  spin = { axis: 'x' as 'x' | 'y' | 'z', angle: 0, from: 0, to: 0, t: 1, dur: 1 };
  /** Разовый клип поверх состояния (приземление, прыжок, выстрел). */
  overlay: { clip: ClipName; t: number; dur: number; upper: boolean } | null = null;
  phase = 0;

  grounded = false;
  readonly groundNormal = new Vector3(0, 1, 0);
  ground: Surface | null = null;
  lastGround = -10;
  jumps = 1;
  /** Плавный импульс, растянутый во времени: разгон без скачка скорости. */
  readonly boost = new Vector3();
  boostT = 0;
  /** Игрок хочет зацепиться и ждёт подходящей точки. */
  wantWeb: Hand | 'any' | null = null;
  webDelay = 0;
  lastWeb = -10;
  diving = false;
  /** Присел на краю после рывка — до первого движения. */
  perched = false;
  /** Сидит на краю в заставке главного меню. */
  seated = false;
  time = 0;
  stateT = 0;
  /** Сколько раз подряд сцепились без касания земли. */
  chain = 0;
  topSpeed = 0;
  distance = 0;

  hp = 100;
  mods: PlayerMods = { ...BASE_MODS };
  invuln = 0;
  lastHurt = -10;
  hurtFlash = 0;
  /** Несёт спасённого: бой недоступен. */
  carrying = false;
  /** Смена отмечается для обучения и статистики. */
  readonly flags = new Set<string>();

  readonly shape = capsule(0.5, 0.38);
  readonly shapeCling = ball(0.36);
  readonly mover: CharacterMover;
  readonly states: Record<StateName, PlayerState>;
  state: PlayerState;
  prevState: StateName = 'air';
  readonly body;

  readonly phys: PhysicsWorld;
  readonly plan: CityPlan;
  readonly input: Controls;
  readonly view: View;
  readonly web: WebSystem;
  readonly settings: Settings;
  readonly events: EventBus;
  readonly sfx: Sfx;
  readonly fx: Effects;
  /** Подключается боевой системой. */
  onAttack: (() => boolean) | null = null;
  onWebAlt: (() => boolean) | null = null;
  handPos: Record<Hand, Vector3> = { L: new Vector3(), R: new Vector3() };

  constructor(o: { phys: PhysicsWorld; plan: CityPlan; input: Controls; view: View; web: WebSystem; settings: Settings; events: EventBus; sfx: Sfx; fx: Effects }) {
    this.phys = o.phys;
    this.plan = o.plan;
    this.input = o.input;
    this.view = o.view;
    this.web = o.web;
    this.settings = o.settings;
    this.events = o.events;
    this.sfx = o.sfx;
    this.fx = o.fx;
    this.mover = new CharacterMover(o.phys);
    this.body = o.phys.addKinematicCapsule(0.5, 0.36, Layer.PLAYER, Layer.ENEMY | Layer.DEBRIS, { kind: 'player', web: false, cling: false }).body;
    this.states = {
      ground: new GroundState(this), air: new AirState(this), swing: new SwingState(this), zip: new ZipState(this),
      wallrun: new WallRunState(this), crawl: new CrawlState(this), mantle: new MantleState(this), vault: new VaultState(this),
      roll: new RollState(this), attack: new AttackState(this), swim: new SwimState(this), stun: new StunState(this), down: new DownState(this),
    };
    this.state = this.states.air;
  }

  get speed() {
    return this.vel.length();
  }

  change(name: StateName, args?: unknown) {
    this.prevState = this.state.name;
    this.state.exit(name);
    this.state = this.states[name];
    this.stateT = 0;
    this.state.enter(args);
  }

  teleport(x: number, y: number, z: number, yaw = this.yaw) {
    this.web.releaseAll();
    this.web.rope.release();
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.offset.set(0, 0, 0);
    this.seat.set(0, 0, 0);
    this.seated = false;
    this.boostT = 0;
    this.yaw = yaw;
    this.wantWeb = null;
    this.phys.depenetrate(this.shape, this.pos, SOLID);
    this.change('air');
    this.syncBody();
  }

  update(dt: number) {
    this.time += dt;
    this.invuln = Math.max(0, this.invuln - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3);
    this.webDelay = Math.max(0, this.webDelay - dt);
    if (this.hp > 0 && this.hp < this.mods.maxHp && this.time - this.lastHurt > 6) {
      this.hp = Math.min(this.mods.maxHp, this.hp + this.mods.regen * dt);
    }

    // Направление ввода относительно камеры.
    const { moveX, moveY } = this.input;
    this.wishMag = Math.min(1, Math.hypot(moveX, moveY));
    this.wish.copy(this.view.flat).multiplyScalar(moveY).addScaledVector(this.view.right, moveX);
    this.wish.y = 0;
    if (this.wishMag > 0.02) this.wish.normalize();

    this.state.frame(dt);
    const n = Math.max(1, Math.ceil(dt * 120));
    const h = dt / n;
    _w.copy(this.pos);
    for (let i = 0; i < n; i++) {
      this.stateT += h;
      if (this.boostT > 0) {
        const k = Math.min(h, this.boostT);
        this.vel.addScaledVector(this.boost, k);
        this.boostT -= k;
      }
      this.state.step(h);
    }
    this.distance += _w.distanceTo(this.pos);
    this.topSpeed = Math.max(this.topSpeed, this.speed);

    // Предохранитель: из-под мира герой возвращается на поверхность.
    if (this.pos.y < -30 || !Number.isFinite(this.pos.x + this.pos.y + this.pos.z)) this.teleport(0, 40, 0);
    this.softBounds(dt);

    // Плавная ориентация тела.
    lookQuat(this.tQuat, this.tFwd, this.tUp);
    dampQ(this.quat, this.tQuat, this.orientRate, dt);
    dampV(this.offset, this.tOffset, 16, dt);
    this.foot = damp(this.foot, this.tFoot, 16, dt);
    if (this.spin.t < 1) {
      this.spin.t = Math.min(1, this.spin.t + dt / this.spin.dur);
      const e = this.spin.t;
      this.spin.angle = this.spin.from + (this.spin.to - this.spin.from) * (e * e * (3 - 2 * e) * 0.6 + e * 0.4);
    } else this.spin.angle = 0;
    if (this.overlay) {
      this.overlay.t += dt / this.overlay.dur;
      if (this.overlay.t >= 1) this.overlay = null;
    }
    if (this.phase > TAU) this.phase -= TAU;
    this.syncBody();
  }

  private syncBody() {
    this.body.setNextKinematicTranslation(this.pos);
  }

  /** За пределами города ветер мягко разворачивает героя обратно. */
  private softBounds(dt: number) {
    const b = this.plan.bounds, m = 70;
    const px = Math.max(0, this.pos.x - b.x1 - m) - Math.max(0, b.x0 - m - this.pos.x);
    const pz = Math.max(0, this.pos.z - b.z1 - m) - Math.max(0, b.z0 - m - this.pos.z);
    if (px !== 0) this.vel.x -= px * 6 * dt + Math.sign(px) * 20 * dt;
    if (pz !== 0) this.vel.z -= pz * 6 * dt + Math.sign(pz) * 20 * dt;
    if (this.pos.y > 420) this.vel.y -= 30 * dt;
  }

  // ───────────────────── Общие помощники состояний ─────────────────────

  /** Движение капсулой с выталкиванием из пересечений. */
  sweepMove(dt: number, shape: Shape = this.shape): number {
    _v.copy(this.vel).multiplyScalar(dt);
    const d = this.mover.move(this.pos, _v, shape, SOLID);
    this.phys.depenetrate(shape, this.pos, SOLID);
    return d;
  }

  /** Поиск опоры под ногами. */
  findGround(max: number, out: Hit): boolean {
    return this.phys.sweep(this.shape, this.pos, DOWN, max, 0.018, SOLID, out) && out.normal.y > 0.5;
  }

  /** Скорость движущейся опоры (автомобиль, поезд). */
  platformVel(out: Vector3): Vector3 {
    const b = this.ground?.body;
    if (!b || !b.isValid()) return out.set(0, 0, 0);
    const v = b.linvel();
    return out.set(v.x, v.y, v.z);
  }

  faceYaw(dir: Vector3, rate: number, dt: number) {
    if (dir.x * dir.x + dir.z * dir.z < 1e-4) return;
    this.yaw = dampAngle(this.yaw, Math.atan2(dir.x, dir.z), rate, dt);
  }

  uprightPose(lean = 0, leanDir?: Vector3) {
    this.tFwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.tUp.set(0, 1, 0);
    if (lean && leanDir) this.tUp.addScaledVector(leanDir, lean).normalize();
    this.tOffset.set(0, 0, 0);
    this.tFoot = STAND;
  }

  flip(axis: 'x' | 'y' | 'z', turns: number, dur: number) {
    this.spin = { axis, angle: 0, from: 0, to: turns * TAU, t: 0, dur };
  }

  play(clip: ClipName, dur: number, upper = false) {
    this.overlay = { clip, t: 0, dur, upper };
  }

  addBoost(v: Vector3, dur: number) {
    this.boost.copy(v).multiplyScalar(1 / dur);
    this.boostT = dur;
  }

  inWater(): boolean {
    return this.pos.y < WATER_Y + 0.15 && this.plan.isWater(this.pos.x, this.pos.z);
  }

  /** Подъём на край: верхняя плоскость за стеной с нормалью n в пределах досягаемости. */
  findLedge(n: Vector3, reach: number, out: Vector3): boolean {
    for (const inset of [1.04, 0.72, 0.22]) {
      _v.set(this.pos.x - n.x * (0.38 + inset), this.pos.y + reach, this.pos.z - n.z * (0.38 + inset));
      if (!this.phys.ray(_v, DOWN, reach + 0.9, SOLID, _h) || _h.normal.y < 0.7 || _h.dist < 0.01) continue;
      out.copy(_h.point);
      out.y += STAND + 0.03;
      if (this.phys.overlaps(this.shape, out, SOLID)) continue;
      // Над головой должно быть свободно.
      _w.set(this.pos.x, out.y, this.pos.z);
      if (_w.y > this.pos.y && this.phys.blocked(this.pos, _w, SOLID, 0.05)) continue;
      return true;
    }
    return false;
  }

  // ───────────────────── Нити ─────────────────────

  /** Обрабатывает кнопки нити в воздухе и на земле. */
  readWebButtons() {
    const i = this.input;
    if (i.pressed('web')) this.wantWeb = 'any';
    else if (i.pressed('webLeft')) this.wantWeb = 'L';
    else if (i.pressed('webRight')) this.wantWeb = 'R';
    if (!this.webHeld()) this.wantWeb = null;
  }

  webHeld(): boolean {
    return this.input.held('web') || this.input.held('webLeft') || this.input.held('webRight');
  }

  /** Пытается выпустить нить. Захват сработает, когда она долетит до стены. */
  tryAttach(): boolean {
    if (!this.wantWeb || this.webDelay > 0) return false;
    const hand = this.wantWeb === 'any' ? this.web.nextHand : this.wantWeb;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const head = _w.copy(this.view.flat);
    if (this.wishMag > 0.3) head.addScaledVector(this.wish, 1.4);
    if (hs > 6) head.addScaledVector(_v.set(this.vel.x / hs, 0, this.vel.z / hs), Math.min(1.1, hs / 22));
    head.y = 0;
    if (head.lengthSq() < 0.01) head.copy(this.view.flat);
    head.normalize();
    const a = this.web.finder.swing(this.pos, head, this.speed, hand, clamp(this.view.forward.y, -0.6, 0.8), 95);
    if (!a) {
      this.webDelay = 0.06;
      return false;
    }
    this.wantWeb = null;
    this.lastWeb = this.time;
    this.web.nextHand = this.web.otherHand(hand);
    const swing = this.states.swing as SwingState;
    swing.prepare(hand, a.point, a.normal, head);
    this.web.fire(hand, this.handPos[hand], a.point, a.normal, () => {
      // Пока нить летела, игрок мог отпустить кнопку или сменить состояние.
      const ok = this.webHeld() && (this.state.name === 'air' || this.state.name === 'swing' || this.state.name === 'attack');
      if (ok) this.change('swing');
      else this.web.releaseHand(hand, this.vel);
    });
    this.play(hand === 'R' ? 'webShotR' : 'webShotR', 0.3, true);
    this.webDelay = 0.16;
    return true;
  }

  private lane = { t: 0, off: 0, on: 0 };

  /**
   * Чувство коридора: удерживает полёт у оси улицы. Сила зависит от настройки помощи
   * и исчезает, как только игрок сам поворачивает.
   */
  laneAssist(dt: number, strength: number) {
    const k = this.settings.controls.swingAssist * strength;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (k < 0.02 || hs < 8 || this.wishMag < 0.3) {
      this.lane.on = 0;
      return;
    }
    const h = _v.copy(this.wish);
    const along = (this.vel.x * h.x + this.vel.z * h.z) / hs;
    if (along < 0.5) return;
    const rx = -h.z, rz = h.x;
    const L = this.lane;
    L.t -= dt;
    if (L.t <= 0) {
      L.t = 0.07;
      // Просвет слева и справа чуть впереди героя.
      _w.copy(this.pos).addScaledVector(h, Math.min(16, hs * 0.35));
      const d = [44, 44];
      if (!this.phys.blocked(this.pos, _w, SOLID, 0.1)) {
        for (let i = 0; i < 2; i++) {
          const sgn = i === 0 ? -1 : 1;
          _u.set(rx * sgn, 0, rz * sgn);
          if (this.phys.ray(_w, _u, 44, SOLID, _h)) d[i] = _h.dist;
        }
      }
      const [l, r] = d;
      if (l < 44 && r < 44) L.off = clamp((r - l) / 2, -12, 12);
      else if (l < 9) L.off = 9 - l;
      else if (r < 9) L.off = r - 9;
      else L.off = 0;
      L.on = l < 44 || r < 44 ? 1 : 0;
    }
    const vl = this.vel.x * rx + this.vel.z * rz;
    const a = clamp(L.off * 1.5 * L.on - vl * 1.15, -17, 17) * k * along * dt;
    this.vel.x += rx * a;
    this.vel.z += rz * a;
  }

  damage(amount: number, from: Vector3 | null, knock = 5): boolean {
    if (this.invuln > 0 || this.hp <= 0 || this.state.name === 'down') return false;
    this.hp = Math.max(0, this.hp - amount);
    this.lastHurt = this.time;
    this.hurtFlash = 1;
    this.invuln = 0.35;
    this.events.emit('damage', { amount, hp: this.hp });
    this.sfx.play('hurt', { vol: 0.8 });
    this.fx.shake(0.35);
    if (this.hp <= 0) {
      this.change('down');
      return true;
    }
    const s = this.state.name;
    if (from && s !== 'swing' && s !== 'zip' && s !== 'mantle' && s !== 'vault') {
      _v.subVectors(this.pos, from).setY(0);
      if (_v.lengthSq() < 0.01) _v.set(0, 0, 1);
      _v.normalize().multiplyScalar(knock);
      this.change('stun', _v);
    }
    return true;
  }

  heal(v: number) {
    this.hp = Math.min(this.mods.maxHp, this.hp + v);
    this.events.emit('heal', { hp: this.hp });
  }
}
