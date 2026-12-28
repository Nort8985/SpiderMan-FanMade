import { Vector3 } from 'three';
import type { ClipName } from '../character/Poses';
import { clamp } from '../core/math';
import type { EventBus } from '../core/Events';
import type { Controls, Effects, Sfx } from '../core/Services';
import type { Enemy, HitInfo } from '../enemies/Enemy';
import type { EnemyManager } from '../enemies/EnemyManager';
import { Layer, makeHit, type PhysicsWorld, SOLID } from '../physics/PhysicsWorld';
import { DOWN, type Player, UP } from '../player/Player';
import type { AttackArgs, AttackState } from '../player/states/attack';
import type { Traffic } from '../npc/Traffic';
import type { WebSystem } from '../websystem/WebSystem';

const _d = new Vector3();
const _t = new Vector3();
const _p = new Vector3();
const _hit = makeHit();

interface Move { clip: ClipName; dur: number; hitAt: number; dmg: number; push: number; reach: number; sound: 'punch' | 'kick' | 'heavy'; heavy?: boolean; launch?: boolean; spin?: number }

/** Наземная серия: три коротких удара и завершающий. */
const CHAIN: Move[] = [
  { clip: 'jab', dur: 0.3, hitAt: 0.42, dmg: 9, push: 2.6, reach: 1.15, sound: 'punch' },
  { clip: 'cross', dur: 0.32, hitAt: 0.44, dmg: 11, push: 3, reach: 1.15, sound: 'punch' },
  { clip: 'hook', dur: 0.33, hitAt: 0.46, dmg: 12, push: 3.2, reach: 1.1, sound: 'punch' },
  { clip: 'kick', dur: 0.36, hitAt: 0.42, dmg: 14, push: 4.4, reach: 1.35, sound: 'kick' },
  { clip: 'spinKick', dur: 0.48, hitAt: 0.45, dmg: 21, push: 10, reach: 1.4, sound: 'heavy', heavy: true, spin: 1 },
];
const LAUNCH: Move = { clip: 'uppercut', dur: 0.46, hitAt: 0.48, dmg: 15, push: 3, reach: 1.15, sound: 'heavy', launch: true };

/** Боевая система героя: серии, контратаки, приёмы с нитью, добивания. */
export class Combat {
  combo = 0;
  comboT = 0;
  /** 0..100 — сосредоточенность; полная шкала открывает добивание. */
  focus = 0;
  target: Enemy | null = null;
  /** Враг, на которого сейчас нацелен бросок нити (Q). */
  aim: Enemy | null = null;
  private step = 0;
  private stepT = 0;
  private specT = -1;
  private whirled = false;
  private p: Player;
  private em: EnemyManager;
  private web: WebSystem;
  private phys: PhysicsWorld;
  private input: Controls;
  private traffic: Traffic | null;
  private events: EventBus;
  private sfx: Sfx;
  private fx: Effects;

  constructor(o: { player: Player; enemies: EnemyManager; web: WebSystem; phys: PhysicsWorld; input: Controls; traffic: Traffic | null; events: EventBus; sfx: Sfx; fx: Effects }) {
    this.p = o.player;
    this.em = o.enemies;
    this.web = o.web;
    this.phys = o.phys;
    this.input = o.input;
    this.traffic = o.traffic;
    this.events = o.events;
    this.sfx = o.sfx;
    this.fx = o.fx;
    this.p.onAttack = () => this.attack();
    this.p.onWebAlt = () => this.yank();
    this.em.onEvaded = (e) => this.evaded(e);
    this.events.on('damage', () => this.breakCombo());
  }

  private gainFocus(v: number) {
    this.focus = clamp(this.focus + v * this.p.mods.focus, 0, 100);
  }
  private breakCombo() {
    if (this.combo > 0) {
      this.combo = 0;
      this.events.emit('combo', { count: 0 });
    }
    this.step = 0;
  }

  /** Лучшая цель: рядом, в направлении стика или взгляда. */
  private pick(range: number, air: boolean): Enemy | null {
    const p = this.p;
    let best: Enemy | null = null, bs = -1e9;
    const dir = p.wishMag > 0.3 ? p.wish : p.view.flat;
    for (const e of this.em.list) {
      if (!e.active || e.out) continue;
      _d.subVectors(e.pos, p.pos);
      const d = _d.length();
      if (d > range || (!air && Math.abs(_d.y) > 2.2)) continue;
      const c = (_d.x * dir.x + _d.z * dir.z) / Math.max(0.1, Math.hypot(_d.x, _d.z));
      if (d > 3.5 && c < 0.1) continue;
      const s = c * 1.5 - d / 5 + (e.threat ? 0.6 : 0) + (e === this.target ? 0.3 : 0);
      if (s > bs) {
        bs = s;
        best = e;
      }
    }
    if (best && best.pos.distanceTo(p.pos) > 3) {
      _t.copy(p.pos).setY(p.pos.y + 0.4);
      _p.copy(best.pos).setY(best.pos.y + 0.4);
      if (this.phys.blocked(_t, _p, Layer.STATIC, 0.5)) return null;
    }
    return best;
  }

  private strike(e: Enemy, m: { dmg: number; push: number; heavy?: boolean; launch?: boolean; sure?: boolean; sound: 'punch' | 'kick' | 'heavy' }) {
    const p = this.p;
    _d.subVectors(e.pos, p.pos).setY(0);
    if (_d.lengthSq() < 0.01) _d.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    _d.normalize();
    const info: HitInfo = { damage: m.dmg * p.mods.damage * (1 + Math.min(0.5, this.combo * 0.015)), push: _d.clone().multiplyScalar(m.push), heavy: m.heavy, launch: m.launch, sure: m.sure };
    const r = e.hit(info);
    _p.copy(e.pos).addScaledVector(_d, -e.spec.radius).setY(e.pos.y + 0.35);
    if (r === 'dodged') {
      this.sfx.play('dodge', { vol: 0.6 });
      return r;
    }
    if (r === 'armor') {
      this.sfx.play('block', { vol: 0.8 });
      this.fx.sparks(_p, _t.copy(_d).negate(), 0.7, '#cfd6dc');
    } else {
      this.sfx.play(m.sound, { vol: 0.95, rate: 0.92 + Math.random() * 0.16 });
      this.fx.sparks(_p, _d, m.heavy || r === 'ko' ? 1.5 : 0.8);
    }
    this.combo++;
    this.comboT = 4;
    this.gainFocus(r === 'armor' ? 2 : m.heavy ? 8 : 5);
    this.events.emit('combo', { count: this.combo });
    this.fx.hitStop(r === 'ko' ? 0.09 : m.heavy ? 0.07 : 0.035);
    this.fx.shake(m.heavy || r === 'ko' ? 0.35 : 0.14);
    if (r === 'ko' && this.em.engaged === 0) this.fx.slowmo(0.55, 0.32);
    return r;
  }

  private follow(e: Enemy): () => Vector3 | null {
    return () => (e.active ? e.pos : null);
  }

  /** Кнопка атаки. Контекст решает: серия, контратака, удар с воздуха или обрушение. */
  attack(): boolean {
    const p = this.p;
    if (p.carrying) {
      this.events.emit('hint', { id: 'carry', text: 'Руки заняты: сначала донесите спасённого' });
      return false;
    }
    const s = p.state.name;
    const air = s === 'air' || s === 'swing' || (s === 'attack' && !!(p.state as AttackState).args.air);
    if (air) return this.airAttack();

    const e = this.pick(8.5, false);
    if (e && e.threat && e.pos.distanceTo(p.pos) < 6) return this.counter(e);
    this.target = e;
    if (this.stepT <= 0) this.step = 0;
    let m = CHAIN[this.step % CHAIN.length];
    // Четвёртый удар с зажатым ускорением подбрасывает врага для серии в воздухе.
    if (this.step % CHAIN.length === 3 && this.input.held('sprint') && e && !e.heavy) m = LAUNCH;
    this.step = m === LAUNCH ? 0 : this.step + 1;
    this.stepT = 1.1;
    p.invuln = Math.max(p.invuln, 0.08);
    this.sfx.play('swing', { vol: 0.3, rate: 1.3 });
    // Далёкая цель: замах длится ровно столько, сколько нужно на подскок.
    const gap = e ? Math.max(0, Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) - m.reach - e.spec.radius) : 0;
    const dur = clamp(Math.max(m.dur, gap / 16 / m.hitAt), m.dur, 0.78);
    const args: AttackArgs = {
      clip: m.clip, dur, hitAt: m.hitAt, target: e ? this.follow(e) : null, reach: m.reach + (e ? e.spec.radius - 0.15 : 0), spinY: m.spin, chainAt: 0.55,
      onHit: () => {
        const reach = m.reach + 1.15;
        for (const o of this.em.list) {
          if (!o.active || o.out) continue;
          const d = o.pos.distanceTo(p.pos);
          if (d > reach + o.spec.radius) continue;
          if (o !== e && !m.heavy && d > 2.35) continue;
          this.strike(o, o === e || m.heavy ? m : { ...m, dmg: m.dmg * 0.7 });
        }
      },
    };
    p.change('attack', args);
    return true;
  }

  private counter(e: Enemy): boolean {
    const p = this.p;
    this.target = e;
    p.invuln = Math.max(p.invuln, 0.6);
    this.fx.slowmo(0.28, 0.35);
    this.sfx.play('counter', { vol: 0.8 });
    this.gainFocus(12);
    p.flags.add('counter');
    e.go('stagger');
    const m: Move = { clip: 'uppercut', dur: 0.44, hitAt: 0.46, dmg: 24, push: 11, reach: 1.15, sound: 'heavy', heavy: true };
    const gap = Math.max(0, e.pos.distanceTo(p.pos) - m.reach - e.spec.radius);
    p.change('attack', {
      clip: m.clip, dur: Math.max(m.dur, Math.min(0.36, gap / 14) / m.hitAt), hitAt: m.hitAt, target: this.follow(e), reach: m.reach + e.spec.radius - 0.3, chainAt: 0.6,
      onHit: () => {
        if (e.active && e.pos.distanceTo(p.pos) < 3.2) this.strike(e, { ...m, sure: true });
      },
    } satisfies AttackArgs);
    return true;
  }

  private airAttack(): boolean {
    const p = this.p;
    const e = this.pick(17, true);
    const v0 = p.speed;
    if (e) {
      this.target = e;
      p.flags.add('airKick');
      const d = e.pos.distanceTo(p.pos);
      const dur = clamp(d / 24, 0.2, 0.62) / 0.55;
      p.change('attack', {
        clip: 'airKick', dur, hitAt: 0.55, target: this.follow(e), reach: 0.95 + e.spec.radius, air: true, chainAt: 0.6,
        onHit: () => {
          if (!e.active || e.pos.distanceTo(p.pos) > 3.2) return;
          // Урон зависит от набранной скорости.
          this.strike(e, { dmg: 17 + Math.min(26, v0 * 0.6), push: 8 + Math.min(8, v0 * 0.2), heavy: true, sound: 'kick' });
          p.vel.set(p.vel.x * -0.12, 6.4, p.vel.z * -0.12);
          p.jumps = 1;
        },
      } satisfies AttackArgs);
      return true;
    }
    if (this.phys.ray(p.pos, DOWN, 45, SOLID, _hit) && _hit.dist > 3.6 && p.state.name !== 'swing') {
      p.flags.add('slam');
      const h = _hit.dist;
      p.change('attack', { clip: 'slam', dur: 0.3, hitAt: 1, target: null, reach: 0, air: true, slam: true, onHit: () => this.slam(h) } satisfies AttackArgs);
      return true;
    }
    if (p.state.name === 'swing') return false;
    p.change('attack', { clip: 'airKick', dur: 0.36, hitAt: 0.5, target: null, reach: 0, air: true, carry: true, onHit: () => {} } satisfies AttackArgs);
    return true;
  }

  private slam(h: number) {
    const p = this.p, R = clamp(3.4 + h * 0.1, 3.6, 6.5);
    for (const e of this.em.list) {
      if (!e.active || e.out) continue;
      const d = e.pos.distanceTo(p.pos);
      if (d > R + e.spec.radius) continue;
      this.strike(e, { dmg: clamp(16 + h * 0.7, 16, 38) * (1 - (d / R) * 0.35), push: 7, heavy: true, sound: 'heavy' });
    }
  }

  /** Q в бою: притянуть врага нитью, а тяжёлого — подтянуться к нему самому. */
  yank(): boolean {
    const p = this.p, e = this.aim;
    if (p.carrying || !e || !e.active || e.out) return false;
    if (!this.web.spend(1)) {
      this.events.emit('webFail', { reason: 'Паутина восстанавливается' });
      return true;
    }
    p.flags.add('yank');
    const hand = this.web.nextHand;
    this.web.nextHand = this.web.otherHand(hand);
    const grounded = p.state.name === 'ground' || p.state.name === 'attack';
    this.target = e;
    this.web.fire(hand, p.handPos[hand], e.pos, null, () => {
      if (!e.active) return;
      if (e.heavy || !grounded) {
        this.airTo(e);
        return;
      }
      e.yank(_t.copy(p.pos).addScaledVector(_d.subVectors(e.pos, p.pos).setY(0).normalize(), 1.3));
      this.sfx.play('zip', { vol: 0.6 });
    }, (out) => out.copy(e.pos).setY(e.pos.y + 0.2));
    if (grounded) {
      p.change('attack', { clip: 'yank', dur: 0.46, hitAt: 0.9, target: null, reach: 0, chainAt: 0.55, onHit: () => this.web.releaseHand(hand) } satisfies AttackArgs);
    } else p.webDelay = 0.3;
    return true;
  }

  private airTo(e: Enemy) {
    const p = this.p;
    this.web.releaseAll(p.vel);
    p.change('attack', {
      clip: 'airKick', dur: clamp(e.pos.distanceTo(p.pos) / 25, 0.2, 0.7) / 0.55, hitAt: 0.55, target: this.follow(e), reach: 0.95 + e.spec.radius, air: true, chainAt: 0.6,
      onHit: () => {
        if (!e.active || e.pos.distanceTo(p.pos) > 3.4) return;
        this.strike(e, { dmg: 26, push: 9, heavy: true, sound: 'kick' });
        p.vel.set(p.vel.x * -0.15, 6.5, p.vel.z * -0.15);
      },
    } satisfies AttackArgs);
  }

  private evaded(e: Enemy) {
    if (this.p.state.name !== 'roll' && this.p.spin.t >= 1) return;
    this.gainFocus(18);
    this.fx.slowmo(0.45, 0.3);
    this.sfx.play('counter', { vol: 0.5, rate: 1.2 });
    this.events.emit('hint', { id: 'dodge', text: 'Чистое уклонение' });
    this.p.flags.add('perfectDodge');
    e.exposed = Math.max(e.exposed, 1.1);
  }

  /** Выстрел паутиной: опутывает врагов и тормозит машину погони. */
  private shot() {
    const p = this.p;
    if (p.carrying) return;
    if (!this.web.spend(1)) {
      this.events.emit('webFail', { reason: 'Паутина восстанавливается' });
      return;
    }
    p.flags.add('webShot');
    const hand = this.web.nextHand;
    this.web.nextHand = this.web.otherHand(hand);
    const from = p.handPos[hand];
    let best: Enemy | null = null, bs = 0.8;
    for (const e of this.em.list) {
      if (!e.active || e.out) continue;
      _d.subVectors(e.pos, p.view.eye);
      const d = _d.length();
      if (e.pos.distanceTo(p.pos) > 32) continue;
      const c = _d.dot(p.view.forward) / d + (e === this.target ? 0.05 : 0) - d * 0.001;
      if (c > bs && !this.phys.blocked(_t.copy(p.pos).setY(p.pos.y + 0.5), e.pos, Layer.STATIC, 0.6)) {
        bs = c;
        best = e;
      }
    }
    const free = p.state.name === 'ground' || p.state.name === 'air' || p.state.name === 'swing';
    if (free) p.play('webShotR', 0.32, true);
    this.sfx.play('shot', { vol: 0.9, rate: 1.15 });
    const run = this.traffic?.runner;
    if (!best && run) {
      _t.set(run.x, run.y + 0.7, run.z);
      const d = _t.distanceTo(p.pos);
      _d.subVectors(_t, p.view.eye).normalize();
      if (d < 46 && _d.dot(p.view.forward) > 0.86) {
        const at = _t.clone();
        this.web.tracer(from, at);
        this.delayed.push({ t: d / 320, fn: () => {
          if (this.traffic?.runner !== run) return;
          run.snare = Math.min(5, run.snare + 1);
          this.sfx.play('splat', { vol: 0.9 });
          this.fx.splat(at.set(run.x - Math.sin(run.yaw) * 2.6, run.y + 1, run.z - Math.cos(run.yaw) * 2.6), _d.set(-Math.sin(run.yaw), 0, -Math.cos(run.yaw)), 1.5);
        } });
        return;
      }
    }
    if (best) {
      const e = best, at = e.pos.clone();
      at.y += 0.25;
      this.target = e;
      const dir = _d.subVectors(e.pos, p.pos).setY(0).normalize().clone();
      if (free && p.state.name === 'ground') p.yaw = Math.atan2(dir.x, dir.z);
      this.web.tracer(from, at);
      this.delayed.push({ t: at.distanceTo(from) / 320, fn: () => {
        if (!e.active || e.out) return;
        this.fx.splat(_t.copy(e.pos).addScaledVector(dir, -e.spec.radius).setY(e.pos.y + 0.3), _p.copy(dir).negate(), 0.6);
        this.sfx.play('splat', { vol: 0.7, at: e.pos });
        if (e.web(1, dir)) this.gainFocus(8);
        this.combo++;
        this.comboT = 4;
        this.events.emit('combo', { count: this.combo });
      } });
      return;
    }
    // В пустоту: нить летит до первой стены.
    const hit = this.phys.ray(p.view.eye, p.view.forward, 70, SOLID, _hit);
    const to = hit ? _hit.point.clone() : p.view.eye.clone().addScaledVector(p.view.forward, 60);
    this.web.tracer(from, to);
    if (hit) {
      const n = _hit.normal.clone();
      this.delayed.push({ t: to.distanceTo(from) / 320, fn: () => {
        this.fx.splat(to, n, 0.9);
        this.sfx.play('splat', { vol: 0.5, at: to });
      } });
    }
  }
  private delayed: { t: number; fn: () => void }[] = [];

  /** Вихрь: шёлк во все стороны, опутывает толпу. */
  private whirl() {
    const p = this.p;
    if (p.carrying || (p.state.name !== 'ground' && p.state.name !== 'air')) return;
    if (!this.web.spend(3)) {
      this.events.emit('webFail', { reason: 'Для вихря нужно три заряда паутины' });
      return;
    }
    p.flags.add('whirl');
    p.invuln = Math.max(p.invuln, 0.5);
    this.sfx.play('whirl', { vol: 1 });
    const air = p.state.name === 'air';
    p.change('attack', {
      clip: 'whirl', dur: 0.62, hitAt: 0.3, target: null, reach: 0, air, spinY: 1.5, chainAt: 0.7,
      onHit: () => {
        this.fx.ring(_t.copy(p.pos).setY(p.pos.y - 0.5), UP, 8, '#fff2d2');
        this.fx.shake(0.3);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          _d.set(Math.cos(a), -0.1, Math.sin(a));
          this.web.tracer(p.pos, _t.copy(p.pos).addScaledVector(_d, this.phys.ray(p.pos, _d, 8, SOLID, _hit) ? _hit.dist : 8));
        }
        for (const e of this.em.list) {
          if (!e.active || e.out) continue;
          _d.subVectors(e.pos, p.pos);
          const d = _d.length();
          if (d > 8) continue;
          e.web(2, _d.setY(0).normalize());
          this.combo++;
        }
        this.comboT = 4;
        this.events.emit('combo', { count: this.combo });
      },
    } satisfies AttackArgs);
  }

  /** Добивание при полной сосредоточенности. */
  canFinish(): Enemy | null {
    if (this.focus < 100 || this.p.state.name !== 'ground') return null;
    const e = this.pick(6, false);
    return e && !e.out ? e : null;
  }

  finish(e: Enemy) {
    const p = this.p;
    this.focus = 0;
    this.target = e;
    p.invuln = Math.max(p.invuln, 1.1);
    p.flags.add('finisher');
    this.fx.slowmo(0.7, 0.3);
    this.sfx.play('counter', { vol: 1, rate: 0.8 });
    p.change('attack', {
      clip: 'spinKick', dur: 0.62, hitAt: 0.45, target: this.follow(e), reach: 1.2 + e.spec.radius - 0.3, spinY: 2, chainAt: 0.7,
      onHit: () => {
        this.strike(e, { dmg: e.type === 'boss' ? 95 : 400, push: 13, heavy: true, sure: true, sound: 'heavy' });
        this.fx.ring(_t.copy(e.pos), _d.subVectors(e.pos, p.pos).normalize(), 2.6);
      },
    } satisfies AttackArgs);
  }

  update(dt: number) {
    const p = this.p, i = this.input;
    this.stepT -= dt;
    this.comboT -= dt;
    if (this.comboT <= 0) this.breakCombo();
    for (const d of this.delayed) {
      d.t -= dt;
      if (d.t <= 0) d.fn();
    }
    this.delayed = this.delayed.filter((d) => d.t > 0);
    if (this.target && (!this.target.active || this.target.out)) this.target = null;

    // Цель для броска нити: враг у центра экрана.
    this.aim = null;
    let bs = 0.94;
    for (const e of this.em.list) {
      if (!e.active || e.out) continue;
      const d = e.pos.distanceTo(p.pos);
      if (d < 2.4 || d > 24) continue;
      _d.subVectors(e.pos, p.view.eye).normalize();
      const c = _d.dot(p.view.forward) + (e === this.target ? 0.03 : 0) + (d < 9 && e.aware ? 0.05 : 0);
      if (c > bs) {
        bs = c;
        this.aim = e;
      }
    }

    const s = p.state.name;
    const can = s === 'ground' || s === 'air' || s === 'swing' || s === 'attack' || s === 'crawl';
    if (i.pressed('special')) {
      this.specT = 0;
      this.whirled = false;
    }
    if (this.specT >= 0) {
      this.specT += dt;
      if (i.held('special') && this.specT > 0.42 && !this.whirled) {
        this.whirled = true;
        this.whirl();
      }
      if (!i.held('special')) {
        if (!this.whirled && can) this.shot();
        this.specT = -1;
      }
    }
  }
}
