import { Vector3 } from 'three';
import type { Combat } from '../combat/Combat';
import type { EventBus } from '../core/Events';
import type { Controls, Sfx } from '../core/Services';
import type { Enemy } from '../enemies/Enemy';
import type { EnemyManager } from '../enemies/EnemyManager';
import type { EnemyType } from '../enemies/enemyModel';
import type { Civ, Crowd } from '../npc/Crowd';
import type { Car, Traffic } from '../npc/Traffic';
import { capsule, makeHit, type PhysicsWorld, SOLID } from '../physics/PhysicsWorld';
import type { Player } from '../player/Player';
import type { FxSystem } from '../render/FxSystem';
import type { CityPlan } from '../world/CityPlan';
import { type Beacons, TINT } from './Beacons';

/** Всё, что нужно заданиям от остальной игры. */
export interface Ctx {
  player: Player;
  enemies: EnemyManager;
  combat: Combat;
  crowd: Crowd;
  traffic: Traffic;
  plan: CityPlan;
  phys: PhysicsWorld;
  events: EventBus;
  input: Controls;
  fx: FxSystem;
  sfx: Sfx;
  beacons: Beacons;
  /** Подпись клавиши или кнопки для действия. */
  key: (a: 'web' | 'webAlt' | 'jump' | 'sprint' | 'attack' | 'special' | 'dodge' | 'interact' | 'forward') => string;
  /** Приёмы, освоенные в прошлых сессиях: их не спрашиваем заново. */
  learned: Set<string>;
}

export interface Waypoint { pos: Vector3; label: string; kind: 'goal' | 'enemy' | 'civ' | 'ring' | 'item' }
export interface Prompt { label: string; run: () => void }
export type Result = 'run' | 'done' | 'fail';
export type Line = [string, string];

const DOWN = new Vector3(0, -1, 0);
const _t = new Vector3();
const _hit = makeHit();
const probe = capsule(0.5, 0.42);

/** Свободная точка на поверхности рядом с центром. */
export function freeSpot(c: Ctx, center: Vector3, r0: number, r1: number): Vector3 {
  const out = new Vector3();
  for (let k = 0; k < 40; k++) {
    const a = Math.random() * Math.PI * 2, r = r0 + Math.random() * (r1 - r0);
    _t.set(center.x + Math.cos(a) * r, center.y + 2.2, center.z + Math.sin(a) * r);
    if (!c.phys.ray(_t, DOWN, 5, SOLID, _hit) || _hit.normal.y < 0.8 || _hit.surface.kind === 'vehicle') continue;
    out.copy(_hit.point);
    _t.copy(out).setY(out.y + 1.02);
    if (!c.phys.overlaps(probe, _t, SOLID)) return out;
  }
  return out.copy(center);
}

export abstract class Stage {
  protected c!: Ctx;
  text = '';
  detail = '';
  timeLeft: number | null = null;
  failText = 'Задание провалено';
  say: Line[] = [];
  enter(c: Ctx) {
    this.c = c;
  }
  abstract update(dt: number): Result;
  exit() {}
  waypoints(): Waypoint[] {
    return [];
  }
  prompt(): Prompt | null {
    return null;
  }
  boss(): Enemy | null {
    return null;
  }
  /** Этап уже выполнен сразу после входа: диалоги повторять не нужно. */
  ready(): boolean {
    return false;
  }
  /** Состояние этапа для сохранения (по умолчанию — ничего). */
  saveState(): unknown {
    return null;
  }
  /** Восстановление состояния этапа после загрузки; вызывается после enter(). */
  loadState(_s: unknown): void {}
  protected clock(dt: number): boolean {
    if (this.timeLeft === null) return false;
    this.timeLeft -= dt;
    return this.timeLeft <= 0;
  }
}

/** Добраться до точки. */
export class ReachStage extends Stage {
  private pos: Vector3;
  private r: number;
  constructor(o: { text: string; pos: Vector3; r?: number; time?: number; say?: Line[] }) {
    super();
    this.text = o.text;
    this.pos = o.pos;
    this.r = o.r ?? 6;
    this.timeLeft = o.time ?? null;
    this.say = o.say ?? [];
    this.failText = 'Время вышло';
  }
  update(dt: number): Result {
    if (this.clock(dt)) return 'fail';
    this.c.beacons.column(this.pos, TINT.story, 2);
    const p = this.c.player.pos;
    return Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < this.r && Math.abs(p.y - this.pos.y) < 7 ? 'done' : 'run';
  }
  waypoints(): Waypoint[] {
    return [{ pos: this.pos, label: 'Цель', kind: 'goal' }];
  }
}

/** Обучение: ждём, пока игрок выполнит приём на деле. */
export class LearnStage extends Stage {
  private steps: { flag: string; text: (c: Ctx) => string }[];
  private i = 0;
  private t = 0;
  constructor(steps: { flag: string; text: (c: Ctx) => string }[], say?: Line[]) {
    super();
    this.steps = steps;
    this.say = say ?? [];
  }
  enter(c: Ctx) {
    super.enter(c);
    for (const s of this.steps) c.player.flags.delete(s.flag);
    // Освоенное в прошлых сессиях проходим сразу: после перезапуска игра
    // не просит заново «нажмите рывок», если игрок это уже делал.
    while (this.i < this.steps.length && c.learned.has(this.steps[this.i].flag)) this.i++;
  }
  update(dt: number): Result {
    const { player, sfx } = this.c;
    this.t += dt;
    if (this.i >= this.steps.length) return 'done';
    const s = this.steps[this.i];
    this.text = s.text(this.c);
    this.detail = `Приём ${this.i + 1} из ${this.steps.length}`;
    if (player.flags.has(s.flag)) {
      this.i++;
      this.t = 0;
      this.c.learned.add(s.flag);
      sfx.play('checkpoint', { vol: 0.7 });
    }
    return this.i >= this.steps.length ? 'done' : 'run';
  }
  prompt(): Prompt | null {
    return this.t > 25 ? { label: 'Пропустить приём', run: () => { this.i++; this.t = 0; } } : null;
  }
  ready(): boolean {
    // Все приёмы этого этапа уже освоены — заставку не повторяем.
    return this.i >= this.steps.length;
  }
  saveState(): unknown {
    return { i: this.i };
  }
  loadState(s: unknown): void {
    const v = (s as { i?: number } | null)?.i;
    if (typeof v === 'number') this.i = Math.max(0, Math.min(this.steps.length, Math.round(v)));
  }
}

/** Пролететь через кольца, при желании — на время. */
export class RingsStage extends Stage {
  elapsed = 0;
  private pts: Vector3[];
  private i = 0;
  private R = 6;
  private last = new Vector3();
  private dir = new Vector3();
  constructor(o: { text: string; points: Vector3[]; time?: number; say?: Line[] }) {
    super();
    this.text = o.text;
    this.pts = o.points;
    this.timeLeft = o.time ?? null;
    this.say = o.say ?? [];
    this.failText = 'Не хватило скорости';
  }
  enter(c: Ctx) {
    super.enter(c);
    this.last.copy(c.player.pos);
  }
  private face(i: number): Vector3 {
    const a = this.pts[i], b = this.pts[i + 1] ?? a, z = this.pts[i - 1] ?? this.last;
    return this.dir.subVectors(b, z).setY(0);
  }
  update(dt: number): Result {
    this.elapsed += dt;
    if (this.clock(dt)) return 'fail';
    const { player: p, beacons, sfx, fx } = this.c;
    const q = this.pts[this.i];
    beacons.ring(q, this.face(this.i), this.R, TINT.story, 1);
    if (this.pts[this.i + 1]) beacons.ring(this.pts[this.i + 1], this.face(this.i + 1), this.R * 0.9, TINT.side, 0.4);
    // Отрезок движения за кадр не должен проскочить кольцо.
    _t.subVectors(p.pos, this.last);
    const l = _t.lengthSq(), k = l > 0 ? Math.max(0, Math.min(1, ((q.x - this.last.x) * _t.x + (q.y - this.last.y) * _t.y + (q.z - this.last.z) * _t.z) / l)) : 0;
    _t.multiplyScalar(k).add(this.last);
    if (_t.distanceTo(q) < this.R + 1.2) {
      this.i++;
      sfx.play('checkpoint', { vol: 0.9, rate: 1 + this.i * 0.03 });
      fx.glow(q, TINT.story, 2.4, 0.5);
      p.web.silk = Math.min(p.web.maxSilk, p.web.silk + 1);
    }
    this.last.copy(p.pos);
    this.detail = `Кольцо ${Math.min(this.i + 1, this.pts.length)} из ${this.pts.length}`;
    return this.i >= this.pts.length ? 'done' : 'run';
  }
  waypoints(): Waypoint[] {
    return this.pts[this.i] ? [{ pos: this.pts[this.i], label: 'Кольцо', kind: 'ring' }] : [];
  }
  saveState(): unknown {
    return { i: this.i, elapsed: this.elapsed };
  }
  loadState(s: unknown): void {
    const v = s as { i?: number; elapsed?: number } | null;
    if (typeof v?.i === 'number') this.i = Math.max(0, Math.min(this.pts.length, Math.round(v.i)));
    if (typeof v?.elapsed === 'number') this.elapsed = Math.max(0, v.elapsed);
    // Точка отсчёта для проверки «проскочил ли кольцо» — там, где игрок появился.
    if (this.c) this.last.copy(this.c.player.pos);
  }
}

/** Победить или обездвижить группу. */
export class FightStage extends Stage {
  private foes: Enemy[] = [];
  private center: Vector3;
  private types: EnemyType[];
  private id: string;
  private hint: string;
  constructor(o: { text: string; center: Vector3; foes: EnemyType[]; say?: Line[]; hint?: string }) {
    super();
    this.text = o.text;
    this.center = o.center;
    this.types = o.foes;
    this.say = o.say ?? [];
    this.hint = o.hint ?? '';
    this.id = 'm' + Math.random().toString(36).slice(2, 8);
  }
  enter(c: Ctx) {
    super.enter(c);
    for (const t of this.types) {
      const p = freeSpot(c, this.center, 1.5, 7);
      this.foes.push(c.enemies.spawn(t, p.x, p.y, p.z, Math.random() * 6.28, this.id));
    }
    c.crowd.scare(this.center.x, this.center.z, 26);
    if (this.hint) c.events.emit('hint', { id: this.hint, text: this.hint });
  }
  update(): Result {
    const left = this.foes.filter((e) => e.active && !e.out).length;
    this.detail = `Осталось: ${left} из ${this.foes.length}`;
    if (left > 0 && this.c.player.pos.distanceTo(this.center) > 45) this.c.beacons.column(this.center, TINT.danger, 2.4);
    return left === 0 ? 'done' : 'run';
  }
  waypoints(): Waypoint[] {
    if (this.c.player.pos.distanceTo(this.center) > 45) return [{ pos: this.center, label: 'Банда', kind: 'enemy' }];
    return this.foes.filter((e) => e.active && !e.out).map((e) => ({ pos: e.pos, label: '', kind: 'enemy' }));
  }
  exit() {
    for (const e of this.foes) if (e.active && !e.out) e.despawn();
  }
}

/** Догнать и остановить фургон банды, затем разобраться с экипажем. */
export class ChaseStage extends Stage {
  private car: Car | null = null;
  private far = 0;
  private pos = new Vector3();
  private crew: Enemy[] = [];
  private crewT: EnemyType[];
  private halted = false;
  constructor(o: { crew: EnemyType[]; time: number; say?: Line[] }) {
    super();
    this.crewT = o.crew;
    this.timeLeft = o.time;
    this.say = o.say ?? [];
    this.failText = 'Фургон ушёл';
  }
  enter(c: Ctx) {
    super.enter(c);
    this.car = c.traffic.startRunner(c.player.pos);
    this.text = `Остановите фургон: опутайте его нитью (${c.key('special')}) или запрыгните на крышу`;
  }
  private onRoof(): boolean {
    const b = this.c.player.ground?.body ?? null;
    return this.c.player.state.name === 'ground' && !!this.car && this.c.traffic.carOfBody(b) === this.car;
  }
  update(dt: number): Result {
    const c = this.c, car = this.car!;
    this.pos.set(car.x, car.y + 1.2, car.z);
    if (this.halted) {
      const left = this.crew.filter((e) => e.active && !e.out).length;
      this.text = 'Обезвредьте экипаж фургона';
      this.detail = `Осталось: ${left}`;
      return left === 0 ? 'done' : 'run';
    }
    if (this.clock(dt)) return 'fail';
    this.detail = `Нитей на фургоне: ${Math.floor(car.snare)} из 4`;
    const d = c.player.pos.distanceTo(this.pos);
    this.far = d > 230 ? this.far + dt : 0;
    if (this.far > 7) return 'fail';
    if (Math.random() < dt * 2) c.fx.smoke(_t.set(car.x - Math.sin(car.yaw) * 2.6, car.y + 0.6, car.z - Math.cos(car.yaw) * 2.6), 0.3);
    if (car.snare >= 4) {
      car.stopped = true;
      if (car.v < 0.3) {
        this.halted = true;
        this.timeLeft = null;
        c.sfx.play('metal', { vol: 1, at: this.pos });
        c.fx.shake(0.4);
        for (const t of this.crewT) {
          const p = freeSpot(c, _t.set(car.x, car.y, car.z).clone(), 3, 6);
          const e = c.enemies.spawn(t, p.x, p.y, p.z, Math.random() * 6.28, 'crew');
          e.alert();
          this.crew.push(e);
        }
        c.crowd.scare(car.x, car.z, 26);
      }
    }
    return 'run';
  }
  prompt(): Prompt | null {
    if (!this.halted && this.onRoof()) {
      return { label: 'Пробить капот', run: () => {
        const car = this.car!;
        car.snare = Math.min(5, car.snare + 1);
        this.c.sfx.play('metal', { vol: 1 });
        this.c.fx.sparks(this.c.player.pos.clone().setY(car.y + 1.6), new Vector3(0, 1, 0), 1.5);
        this.c.fx.shake(0.4);
        this.c.player.play('landSoft', 0.3);
      } };
    }
    return null;
  }
  waypoints(): Waypoint[] {
    return this.halted ? this.crew.filter((e) => e.active && !e.out).map((e) => ({ pos: e.pos, label: '', kind: 'enemy' })) : [{ pos: this.pos, label: 'Фургон', kind: 'enemy' }];
  }
  exit() {
    this.c.traffic.endRunner();
    for (const e of this.crew) if (e.active && !e.out) e.despawn();
  }
}

/** Вынести людей с крыши в безопасное место. */
export class RescueStage extends Stage {
  private civs: { c: Civ; safe: boolean }[] = [];
  private held: Civ | null = null;
  private spots: Vector3[];
  private safe: Vector3;
  private fire: boolean;
  private R = 6;
  saved = 0;
  constructor(o: { text: string; spots: Vector3[]; safe: Vector3; fire?: boolean; time?: number; say?: Line[] }) {
    super();
    this.text = o.text;
    this.spots = o.spots;
    this.safe = o.safe;
    this.fire = !!o.fire;
    this.timeLeft = o.time ?? null;
    this.say = o.say ?? [];
    this.failText = 'Не успели вынести всех';
  }
  enter(c: Ctx) {
    super.enter(c);
    for (const s of this.spots) this.civs.push({ c: c.crowd.addActor(s.x, s.y, s.z, Math.random() * 6.28, 'cower'), safe: false });
  }
  update(dt: number): Result {
    const { player: p, beacons, fx, sfx } = this.c;
    if (this.clock(dt)) return 'fail';
    if (this.fire) for (const s of this.spots) if (Math.random() < dt * 5 && p.pos.distanceTo(s) < 260) fx.smoke(_t.copy(s).add(new Vector3(2.5, 0.4, 2)), 1.6);
    beacons.column(this.safe, TINT.side, this.R, 26);
    if (this.held) {
      const h = this.held;
      const fx1 = Math.sin(p.yaw), fz1 = Math.cos(p.yaw);
      h.x = p.pos.x - fx1 * 0.36;
      h.z = p.pos.z - fz1 * 0.36;
      h.y = p.pos.y - 0.72;
      h.yaw = p.yaw;
      if (p.grounded && Math.hypot(p.pos.x - this.safe.x, p.pos.z - this.safe.z) < this.R && Math.abs(p.pos.y - this.safe.y) < 3) {
        const spot = freeSpot(this.c, this.safe, 0.5, 4);
        Object.assign(h, { x: spot.x, y: spot.y, z: spot.z, anim: 'wave' });
        this.civs.find((q) => q.c === h)!.safe = true;
        this.held = null;
        p.carrying = false;
        this.saved++;
        sfx.play('checkpoint', { vol: 1 });
        this.c.events.emit('notify', { title: 'Человек в безопасности', kind: 'good' });
      }
    }
    this.detail = this.held ? 'Донесите до светлого круга' : `Спасено: ${this.saved} из ${this.civs.length}`;
    return this.saved >= this.civs.length ? 'done' : 'run';
  }
  prompt(): Prompt | null {
    if (this.held) return null;
    const p = this.c.player.pos;
    const q = this.civs.find((v) => !v.safe && Math.hypot(v.c.x - p.x, v.c.z - p.z) < 2.2 && Math.abs(v.c.y + 0.9 - p.y) < 1.6);
    return q ? { label: 'Взять на спину', run: () => {
      this.held = q.c;
      q.c.anim = 'tied';
      this.c.player.carrying = true;
      this.c.sfx.play('grab', { vol: 0.8 });
    } } : null;
  }
  waypoints(): Waypoint[] {
    if (this.held) return [{ pos: this.safe, label: 'Безопасное место', kind: 'goal' }];
    return this.civs.filter((q) => !q.safe).map((q) => ({ pos: _v3(q.c), label: 'Человек', kind: 'civ' }));
  }
  saveState(): unknown {
    return { saved: this.saved };
  }
  loadState(s: unknown): void {
    const v = (s as { saved?: number } | null)?.saved;
    if (typeof v !== 'number') return;
    const n = Math.max(0, Math.min(this.civs.length, Math.round(v)));
    // Уже спасённые стоят у безопасного места и не считаются «на крыше».
    for (let k = 0; k < n; k++) {
      const q = this.civs[k];
      q.safe = true;
      q.c.x = this.safe.x;
      q.c.z = this.safe.z;
      q.c.anim = 'wave';
    }
    this.saved = n;
  }
  exit() {
    this.c.player.carrying = false;
    const list = this.civs.map((q) => q.c), crowd = this.c.crowd;
    // Спасённые ещё немного машут вслед.
    for (const q of this.civs) if (!q.safe) crowd.removeActor(q.c);
    window.setTimeout(() => list.forEach((q) => crowd.removeActor(q)), 9000);
  }
}
const _v3 = (c: Civ) => new Vector3(c.x, c.y + 1, c.z);

/** Поиск по силе сигнала: чем ближе, тем чаще отклик нитей. */
export class SearchStage extends Stage {
  private spots: Vector3[];
  private need: number;
  private found = 0;
  private hot: number[];
  private beep = 0;
  private item: string;
  constructor(o: { text: string; spots: Vector3[]; count?: number; item: string; say?: Line[]; time?: number }) {
    super();
    this.text = o.text;
    this.spots = o.spots;
    this.need = o.count ?? 1;
    this.item = o.item;
    this.say = o.say ?? [];
    this.timeLeft = o.time ?? null;
    const idx = o.spots.map((_, i) => i).sort(() => Math.random() - 0.5);
    this.hot = idx.slice(0, this.need);
  }
  private nearest(): { i: number; d: number } {
    let b = -1, d = 1e9;
    for (const i of this.hot) {
      const q = this.spots[i].distanceTo(this.c.player.pos);
      if (q < d) {
        d = q;
        b = i;
      }
    }
    return { i: b, d };
  }
  update(dt: number): Result {
    if (this.clock(dt)) return 'fail';
    if (this.found >= this.need) return 'done';
    const { i, d } = this.nearest();
    const k = Math.max(0, 1 - d / 75);
    const bars = Math.min(6, Math.ceil(k * 6));
    this.detail = `Отклик нити ${'▰'.repeat(bars)}${'▱'.repeat(6 - bars)}${this.need > 1 ? `  найдено ${this.found} из ${this.need}` : ''}`;
    this.beep -= dt;
    if (this.beep <= 0 && k > 0.05) {
      this.beep = 1.5 - k * 1.25;
      this.c.sfx.play('attach', { vol: 0.12 + k * 0.3, rate: 1 + k * 0.9 });
    }
    if (d < 14) this.c.beacons.item(_t.copy(this.spots[i]).setY(this.spots[i].y + 1).clone());
    return 'run';
  }
  prompt(): Prompt | null {
    const { i, d } = this.nearest();
    return d < 3.4 ? { label: `Забрать: ${this.item}`, run: () => {
      this.hot = this.hot.filter((q) => q !== i);
      this.found++;
      this.c.sfx.play('collect');
      this.c.fx.glow(this.spots[i], TINT.item, 1.4, 0.6);
    } } : null;
  }
  waypoints(): Waypoint[] {
    const c = new Vector3();
    for (const s of this.spots) c.addScaledVector(s, 1 / this.spots.length);
    return this.c.player.pos.distanceTo(c) > 70 ? [{ pos: c, label: 'Район поиска', kind: 'item' }] : [];
  }
  saveState(): unknown {
    return { found: this.found, hot: [...this.hot] };
  }
  loadState(s: unknown): void {
    const v = s as { found?: number; hot?: number[] } | null;
    if (typeof v?.found === 'number') this.found = Math.max(0, Math.round(v.found));
    if (Array.isArray(v?.hot)) this.hot = v.hot.filter((i) => typeof i === 'number' && i >= 0 && i < this.spots.length);
  }
}

/** Удержать точку: враги волнами идут ломать генератор. */
export class DefendStage extends Stage {
  private pos: Vector3;
  private waves: EnemyType[][];
  private foes: Enemy[] = [];
  private wave = 0;
  private gap = 2.5;
  hp = 100;
  constructor(o: { text: string; pos: Vector3; waves: EnemyType[][]; say?: Line[] }) {
    super();
    this.text = o.text;
    this.pos = o.pos;
    this.waves = o.waves;
    this.say = o.say ?? [];
    this.failText = 'Генератор разрушен';
  }
  update(dt: number): Result {
    const c = this.c;
    c.beacons.generator(this.pos);
    if (c.player.pos.distanceTo(this.pos) > 40) c.beacons.column(this.pos, TINT.danger, 2.4);
    const alive = this.foes.filter((e) => e.active && !e.out);
    let hits = 0;
    for (const e of alive) if (e.sabotage) hits++;
    if (hits > 0) {
      this.hp -= dt * hits * 3.4;
      if (Math.random() < dt * 5) {
        c.fx.sparks(_t.copy(this.pos).setY(this.pos.y + 1.4), new Vector3(0, 1, 0), 0.8);
        c.sfx.play('metal', { vol: 0.35, at: this.pos });
      }
    }
    if (this.hp <= 0) return 'fail';
    if (alive.length === 0) {
      if (this.wave >= this.waves.length) return 'done';
      this.gap -= dt;
      if (this.gap <= 0) {
        this.gap = 4;
        for (const t of this.waves[this.wave]) {
          const p = freeSpot(c, this.pos, 13, 17);
          const e = c.enemies.spawn(t, p.x, p.y, p.z, Math.atan2(this.pos.x - p.x, this.pos.z - p.z), 'wave');
          e.goal = this.pos;
          e.alert();
          this.foes.push(e);
        }
        this.wave++;
        c.crowd.scare(this.pos.x, this.pos.z, 30);
      }
    }
    this.detail = `Генератор ${Math.max(0, Math.ceil(this.hp))}%  волна ${Math.max(1, this.wave)} из ${this.waves.length}`;
    return 'run';
  }
  waypoints(): Waypoint[] {
    return [{ pos: _t.copy(this.pos).setY(this.pos.y + 2.8).clone(), label: 'Генератор', kind: 'goal' }, ...this.foes.filter((e) => e.active && !e.out).map((e) => ({ pos: e.pos, label: '', kind: 'enemy' as const }))];
  }
  saveState(): unknown {
    return { wave: this.wave, hp: this.hp };
  }
  loadState(s: unknown): void {
    const v = s as { wave?: number; hp?: number } | null;
    if (typeof v?.hp === 'number') this.hp = Math.max(1, Math.min(100, v.hp));
    if (typeof v?.wave === 'number') this.wave = Math.max(0, Math.min(this.waves.length, Math.round(v.wave)));
  }
  exit() {
    for (const e of this.foes) if (e.active && !e.out) e.despawn();
  }
}

/** Главарь: подмога приходит, когда у него остаётся две трети и треть сил. */
export class BossStage extends Stage {
  private center: Vector3;
  private foe: Enemy | null = null;
  private adds: Enemy[] = [];
  private stage = 0;
  constructor(o: { text: string; center: Vector3; say?: Line[] }) {
    super();
    this.text = o.text;
    this.center = o.center;
    this.say = o.say ?? [];
  }
  enter(c: Ctx) {
    super.enter(c);
    const p = freeSpot(c, this.center, 0, 4);
    this.foe = c.enemies.spawn('boss', p.x, p.y, p.z, Math.atan2(c.player.pos.x - p.x, c.player.pos.z - p.z), 'boss');
    this.foe.alert();
    c.crowd.scare(this.center.x, this.center.z, 60);
  }
  update(): Result {
    const b = this.foe!, c = this.c;
    if (b.out) return 'done';
    const k = b.hp / (b.spec.hp * c.enemies.hpScale);
    this.detail = b.exposed > 0 ? 'Он открыт — бейте!' : b.state === 'webbed' ? 'Он в нитях — не теряйте времени' : 'Заставьте его промахнуться, затем атакуйте';
    if ((this.stage === 0 && k < 0.66) || (this.stage === 1 && k < 0.33)) {
      const list: EnemyType[] = this.stage === 0 ? ['thug', 'agile'] : ['bat', 'agile', 'gunner'];
      this.stage++;
      for (const t of list) {
        const p = freeSpot(c, this.center, 9, 14);
        const e = c.enemies.spawn(t, p.x, p.y, p.z, 0, 'boss');
        e.alert();
        this.adds.push(e);
      }
      c.events.emit('dialogue', { who: 'Жернов', text: this.stage === 1 ? 'Ко мне, жучки! Прогрызите ему крылья!' : 'Этот город всё равно перемелется в труху!', time: 4 });
    }
    return 'run';
  }
  boss() {
    return this.foe;
  }
  saveState(): unknown {
    const b = this.foe;
    return { stage: this.stage, hp: b ? b.hp / Math.max(1, b.spec.hp * this.c.enemies.hpScale) : 1 };
  }
  loadState(s: unknown): void {
    const v = s as { stage?: number; hp?: number } | null;
    if (typeof v?.stage === 'number') this.stage = Math.max(0, Math.min(2, Math.round(v.stage)));
    const b = this.foe;
    if (b && typeof v?.hp === 'number') b.hp = Math.max(1, Math.min(b.spec.hp * this.c.enemies.hpScale, v.hp * b.spec.hp * this.c.enemies.hpScale));
  }
  waypoints(): Waypoint[] {
    return [this.foe!, ...this.adds].filter((e) => e.active && !e.out).map((e) => ({ pos: e.pos, label: e.type === 'boss' ? 'Жернов' : '', kind: 'enemy' }));
  }
  exit() {
    for (const e of [this.foe, ...this.adds]) if (e && e.active && !e.out) e.despawn();
  }
}
