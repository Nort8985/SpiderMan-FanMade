import { Vector3 } from 'three';
import { CLIPS, type ClipName, poseFall, poseGuard, poseIdle, poseLocomotion, poseTied, strideLength } from '../character/Poses';
import { BI, Pose } from '../character/Rig';
import { clamp, damp, dampAngle, saturate, smoothstep, TAU, wrapAngle } from '../core/math';
import { type Body, Layer, makeHit, type PhysicsWorld, SOLID } from '../physics/PhysicsWorld';
import type { EnemyManager } from './EnemyManager';
import { EnemyModel, type EnemySpec, type EnemyType, SPECS } from './enemyModel';

export type EState = 'idle' | 'alert' | 'chase' | 'windup' | 'strike' | 'recover' | 'stagger' | 'air' | 'getup' | 'dodge' | 'charge' | 'webbed' | 'stuck' | 'down';

const _v = new Vector3();
const _d = new Vector3();
const _e = new Vector3();
const _hit = makeHit();
const DOWN = new Vector3(0, -1, 0);
const UP = new Vector3(0, 1, 0);

export interface HitInfo {
  damage: number;
  /** Импульс, кг·м/с на 80 кг массы: направление и сила отбрасывания. */
  push: Vector3;
  heavy?: boolean;
  launch?: boolean;
  /** Нельзя уклониться. */
  sure?: boolean;
}

/** Противник: физическое тело, восприятие, поведение и анимация. */
export class Enemy {
  readonly spec: EnemySpec;
  readonly model: EnemyModel;
  readonly body: Body;
  readonly pos = new Vector3();
  readonly vel = new Vector3();
  readonly home = new Vector3();
  state: EState = 'idle';
  t = 0;
  hp = 1;
  snare = 0;
  yaw = 0;
  aware = false;
  /** Побеждён: без сознания или обездвижен. */
  out = false;
  active = false;
  group = '';
  onOut: ((e: Enemy, how: string) => void) | null = null;
  /** Разрешение менеджера атаковать прямо сейчас. */
  token = false;
  cool = 0;
  grounded = true;
  /** Время показа полоски здоровья. */
  barT = 0;
  phase2 = 0;
  /** Уязвим после промаха (для тяжёлых противников). */
  exposed = 0;
  /** Цель задания (генератор и т. п.): враг идёт к ней, если герой далеко. */
  goal: Vector3 | null = null;
  sabotage = false;
  private lost = 0;
  private phase = 0;
  private strafe = 1;
  private strafeT = 0;
  private avoid = 0;
  private avoidT = 0;
  private struck = false;
  private fallY = 0;
  private outT = 0;
  private wallN = new Vector3();
  private cur = new Pose();
  private from = new Pose();
  private tgt = new Pose();
  private tmp = new Pose();
  private blend = 1;
  private key = '';
  private dirC = new Vector3();
  private kick = 0;
  private spin = 0;
  readonly mgr: EnemyManager;
  readonly type: EnemyType;

  constructor(type: EnemyType, phys: PhysicsWorld, mgr: EnemyManager) {
    this.type = type;
    this.mgr = mgr;
    this.spec = SPECS[type];
    this.model = new EnemyModel(type);
    const s = this.spec;
    this.body = phys.addCharacter(s.halfH, s.radius, s.mass, Layer.ENEMY, Layer.STATIC | Layer.VEHICLE | Layer.PLAYER | Layer.ENEMY | Layer.DEBRIS, { kind: 'enemy', web: true, cling: false }).body;
    this.body.setEnabled(false);
    this.model.root.visible = false;
  }

  /** Расстояние от центра тела до ступней. */
  get foot() {
    return this.spec.halfH + this.spec.radius;
  }
  get heavy() {
    return this.spec.heavy;
  }
  get center() {
    return this.pos;
  }
  /** Идёт замах, который можно контратаковать. */
  get threat() {
    return this.state === 'windup' && this.type !== 'gunner' && !this.out;
  }
  get windLeft() {
    return this.spec.wind - this.t;
  }

  spawn(x: number, y: number, z: number, yaw: number) {
    this.active = true;
    this.out = false;
    this.aware = false;
    this.hp = this.spec.hp * this.mgr.hpScale;
    this.snare = 0;
    this.phase2 = 0;
    this.exposed = 0;
    this.barT = 0;
    this.cool = 0.5 + Math.random();
    this.token = false;
    this.outT = 0;
    this.lost = 0;
    this.goal = null;
    this.sabotage = false;
    this.yaw = yaw;
    this.pos.set(x, y + this.foot + 0.05, z);
    this.home.copy(this.pos);
    this.fallY = this.pos.y;
    this.body.setEnabled(true);
    this.body.setGravityScale(1, true);
    this.body.setTranslation(this.pos, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.model.root.visible = true;
    this.model.uSilk.value = 0;
    this.go('idle');
  }

  despawn() {
    this.active = false;
    this.token = false;
    this.onOut = null;
    this.body.setTranslation({ x: 0, y: -300, z: 0 }, true);
    this.body.setEnabled(false);
    this.model.root.visible = false;
  }

  go(s: EState) {
    this.state = s;
    this.t = 0;
    this.struck = false;
    if (s !== 'windup' && s !== 'strike') this.token = false;
  }

  alert() {
    if (this.aware || this.out) return;
    this.aware = true;
    if (this.state === 'idle') {
      this.go('alert');
      this.mgr.sfx.play('alert', { vol: 0.5, at: this.pos });
    }
  }

  // ───────────────────── Воздействия ─────────────────────

  private setVel(x: number, y: number, z: number) {
    this.vel.set(x, y, z);
    this.body.setLinvel(this.vel, true);
  }

  private defeat(how: string) {
    if (this.out) return;
    this.out = true;
    this.token = false;
    this.outT = 0;
    this.mgr.reportOut(this, how);
    this.onOut?.(this, how);
  }

  /** @returns 'dodged' | 'armor' | 'hit' | 'ko' */
  hit(h: HitInfo): 'dodged' | 'armor' | 'hit' | 'ko' {
    if (this.out) {
      // Тело без сознания по-прежнему отлетает от ударов.
      if (this.state === 'down') this.body.applyImpulse(_v.copy(h.push).multiplyScalar(this.spec.mass * 0.35), true);
      return 'hit';
    }
    this.alert();
    this.barT = 5;
    const free = this.state === 'chase' || this.state === 'recover' || this.state === 'alert' || this.state === 'idle';
    if (this.type === 'agile' && free && !h.sure && this.t > 0.2 && Math.random() < 0.36) {
      this.go('dodge');
      _v.copy(h.push).setY(0).normalize();
      this.setVel(_v.x * 7.5, 5.2, _v.z * 7.5);
      this.mgr.sfx.play('dodge', { vol: 0.5, at: this.pos });
      return 'dodged';
    }
    const soft = this.exposed > 0 || this.snare >= 2 || this.state === 'webbed';
    const armored = this.heavy && !h.heavy && !soft;
    let dmg = h.damage * (armored ? 0.45 : 1) * (this.exposed > 0 ? 1.6 : 1);
    if (this.state === 'webbed') dmg *= 1.25;
    this.hp -= dmg;
    this.model.uHurt.value = 1;
    if (this.hp <= 0) {
      this.defeat('ko');
      const k = 1.15;
      this.setVel(h.push.x * k, Math.max(3.4, h.push.y + 2.6), h.push.z * k);
      this.go('air');
      return 'ko';
    }
    if (this.state === 'webbed' && this.type !== 'boss') {
      this.setVel(h.push.x * 0.5, 0, h.push.z * 0.5);
      return 'hit';
    }
    if (armored) {
      this.kick = 1;
      this.body.applyImpulse(_v.copy(h.push).setY(0).multiplyScalar(this.spec.mass * 0.18), true);
      return 'armor';
    }
    const m = this.heavy ? 0.42 : 1;
    if (h.launch && !this.heavy) {
      this.setVel(h.push.x * 0.35, 8.6, h.push.z * 0.35);
      this.go('air');
    } else if (h.heavy && !this.heavy) {
      this.setVel(h.push.x, 3.6 + h.push.y, h.push.z);
      this.go('air');
    } else {
      this.setVel(h.push.x * m, Math.max(this.vel.y, 0.4), h.push.z * m);
      if (this.state !== 'air') this.go('stagger');
    }
    return 'hit';
  }

  /** Попадание нитью. @returns true, если противник обездвижен */
  web(n: number, dir: Vector3): boolean {
    if (this.out) return false;
    this.alert();
    this.barT = 5;
    this.snare += n;
    this.model.uHurt.value = 0.4;
    if (this.snare >= this.spec.snare) {
      this.immobilize(dir);
      return true;
    }
    if (!this.heavy && this.state !== 'air') {
      this.setVel(dir.x * 2.4, Math.max(0, this.vel.y), dir.z * 2.4);
      this.go('stagger');
    } else if (this.state === 'air') this.setVel(this.vel.x + dir.x * 5, this.vel.y + 1, this.vel.z + dir.z * 5);
    return false;
  }

  private immobilize(dir: Vector3) {
    // Стена за спиной — приклеиваем к ней, иначе спутываем на месте.
    if (this.type !== 'boss') {
      _d.copy(dir).setY(0);
      if (_d.lengthSq() > 0.01 && this.mgr.phys.ray(this.pos, _d.normalize(), this.spec.radius + 2.2, Layer.STATIC, _hit) && Math.abs(_hit.normal.y) < 0.4 && _hit.surface.cling) {
        this.stick(_hit.point, _hit.normal);
        return;
      }
    }
    this.go('webbed');
    this.setVel(0, Math.min(0, this.vel.y), 0);
    this.mgr.sfx.play('splat', { vol: 0.8, at: this.pos });
    if (this.type !== 'boss') this.defeat('web');
  }

  /** Прикрепляет противника к стене. */
  stick(point: Vector3, normal: Vector3) {
    this.wallN.copy(normal);
    this.pos.copy(point).addScaledVector(normal, this.spec.radius * 0.75);
    this.pos.y = Math.max(this.pos.y, point.y);
    this.body.setTranslation(this.pos, true);
    this.body.setGravityScale(0, true);
    this.setVel(0, 0, 0);
    this.yaw = Math.atan2(normal.x, normal.z);
    this.snare = this.spec.snare;
    this.go('stuck');
    _e.copy(point);
    this.mgr.fx.splat(_e, normal, 2.6);
    this.mgr.sfx.play('splat', { vol: 1, at: this.pos });
    this.defeat('wall');
  }

  /** Рывок к герою: летит по дуге и на миг теряет равновесие. */
  yank(to: Vector3) {
    if (this.out && this.state !== 'webbed') return;
    this.alert();
    _d.subVectors(to, this.pos);
    const d = Math.hypot(_d.x, _d.z), t = clamp(d / 21, 0.24, 0.8);
    const k = Math.max(0, d - 1.6) / Math.max(d, 0.1) / t;
    this.setVel(_d.x * k, _d.y / t + 11 * t, _d.z * k);
    this.go('air');
    this.snare = Math.min(this.spec.snare - 1, this.snare + 0.5);
  }

  // ───────────────────── Поведение ─────────────────────

  private steer(x: number, z: number, acc: number, dt: number) {
    const dx = x - this.vel.x, dz = z - this.vel.z, l = Math.hypot(dx, dz), k = l > acc * dt ? (acc * dt) / l : 1;
    this.setVel(this.vel.x + dx * k, this.vel.y, this.vel.z + dz * k);
  }

  private faceTo(p: Vector3, rate: number, dt: number) {
    this.yaw = dampAngle(this.yaw, Math.atan2(p.x - this.pos.x, p.z - this.pos.z), rate, dt);
  }

  /** Движение в направлении с обходом стен и остановкой у края крыши. */
  private walk(dx: number, dz: number, speed: number, dt: number) {
    const l = Math.hypot(dx, dz);
    if (l < 0.05) {
      this.steer(0, 0, 30, dt);
      return;
    }
    dx /= l;
    dz /= l;
    this.avoidT -= dt;
    if (this.avoidT <= 0) {
      this.avoidT = 0.14;
      this.avoid = 0;
      _d.set(dx, 0, dz);
      _e.copy(this.pos);
      _e.y -= 0.2;
      if (this.mgr.phys.ray(_e, _d, 1.7, SOLID, _hit) && Math.abs(_hit.normal.y) < 0.5) {
        const c = Math.cos(0.95), s = Math.sin(0.95);
        _d.set(dx * c + dz * s, 0, -dx * s + dz * c);
        const a = this.mgr.phys.ray(_e, _d, 2.4, SOLID, _hit) ? _hit.dist : 9;
        _d.set(dx * c - dz * s, 0, dx * s + dz * c);
        const b = this.mgr.phys.ray(_e, _d, 2.4, SOLID, _hit) ? _hit.dist : 9;
        this.avoid = a > b ? 0.95 : -0.95;
      }
      const c = Math.cos(this.avoid), s = Math.sin(this.avoid);
      _e.set(this.pos.x + (dx * c + dz * s) * 1.3, this.pos.y, this.pos.z + (-dx * s + dz * c) * 1.3);
      if (!this.mgr.phys.ray(_e, DOWN, this.foot + 2.6, SOLID, _hit)) this.avoid = 9;
    }
    if (this.avoid === 9) {
      this.steer(0, 0, 40, dt);
      return;
    }
    const c = Math.cos(this.avoid), s = Math.sin(this.avoid);
    const x = dx * c + dz * s, z = -dx * s + dz * c;
    this.steer(x * speed, z * speed, 26, dt);
  }

  update(dt: number, hero: Vector3, heroAlive: boolean) {
    const m = this.mgr, s = this.spec;
    const tr = this.body.translation(), lv = this.body.linvel();
    this.pos.set(tr.x, tr.y, tr.z);
    this.vel.set(lv.x, lv.y, lv.z);
    this.t += dt;
    this.cool = Math.max(0, this.cool - dt);
    this.barT = Math.max(0, this.barT - dt);
    this.exposed = Math.max(0, this.exposed - dt);
    this.kick = Math.max(0, this.kick - dt * 4);
    this.model.uHurt.value = damp(this.model.uHurt.value, 0, 11, dt);
    if (!this.out && this.state !== 'webbed') this.snare = Math.max(0, this.snare - dt * 0.12);

    if (this.out) {
      this.outT += dt;
      if (this.outT > 26 && this.pos.distanceTo(hero) > 32) {
        this.despawn();
        return;
      }
    }
    const was = this.grounded;
    this.grounded = m.phys.ray(this.pos, DOWN, this.foot + 0.16, SOLID, _hit) && _hit.normal.y > 0.4;
    if (this.grounded) {
      if (!was && this.fallY - this.pos.y > 9 && !this.out) {
        // Сорвался с крыши: сеть героя ловит у самой земли.
        this.snare = s.snare;
        this.go('webbed');
        this.defeat('fall');
        m.fx.splat(_e.copy(this.pos).setY(this.pos.y - this.foot), UP, 3);
      }
      this.fallY = this.pos.y;
    } else this.fallY = Math.max(this.fallY, this.pos.y);
    if (this.pos.y < -2.6 && !this.out) {
      this.defeat('water');
      this.go('down');
    }
    if (this.pos.y < -7) {
      this.despawn();
      return;
    }

    const dx = hero.x - this.pos.x, dz = hero.z - this.pos.z, dy = hero.y - this.pos.y, d = Math.hypot(dx, dz);
    switch (this.state) {
      case 'idle': {
        this.steer(0, 0, 20, dt);
        if (!heroAlive) break;
        const ang = Math.abs(wrapAngle(Math.atan2(dx, dz) - this.yaw));
        const see = d < 5 || (d < 27 && Math.abs(dy) < 16 && ang < 1.25);
        if (see && this.t > 0.3) {
          this.t = 0;
          _e.copy(this.pos).setY(this.pos.y + 0.6);
          if (!m.phys.blocked(_e, hero, Layer.STATIC, 0.6)) m.alertGroup(this);
        }
        break;
      }
      case 'alert':
        this.steer(0, 0, 30, dt);
        this.faceTo(hero, 9, dt);
        if (this.t > 0.42) this.go('chase');
        break;
      case 'chase':
        this.chase(dt, hero, heroAlive, dx, dz, dy, d);
        break;
      case 'windup': {
        this.faceTo(hero, this.type === 'gunner' ? 9 : 6.5, dt);
        // К концу замаха подшагивает к цели.
        const close = this.type === 'gunner' ? 0 : saturate((d - s.reach * 0.75) / 2) * 4.4;
        this.steer((dx / Math.max(d, 0.1)) * close, (dz / Math.max(d, 0.1)) * close, 24, dt);
        if (this.t >= s.wind) {
          this.go('strike');
          m.sfx.play(this.type === 'gunner' ? 'bolt' : 'dodge', { vol: 0.5, at: this.pos, rate: this.heavy ? 0.6 : 0.9 });
          if (this.type !== 'gunner') this.setVel(this.vel.x + (dx / Math.max(d, 0.1)) * 3.5, this.vel.y, this.vel.z + (dz / Math.max(d, 0.1)) * 3.5);
        }
        break;
      }
      case 'strike': {
        this.steer(0, 0, 16, dt);
        const when = this.heavy ? 0.24 : 0.12;
        if (!this.struck && this.t >= when) {
          this.struck = true;
          if (this.type === 'gunner') m.shoot(this, hero);
          else if (this.heavy) {
            _e.set(this.pos.x + Math.sin(this.yaw) * 1.3, this.pos.y - this.foot + 0.05, this.pos.z + Math.cos(this.yaw) * 1.3);
            m.fx.ring(_e, UP, s.reach + 1.2, '#ffb070');
            m.fx.dust(_e, UP, 1);
            m.fx.shake(0.3);
            m.sfx.play('slam', { vol: 0.8, at: this.pos });
            if (Math.hypot(hero.x - _e.x, hero.z - _e.z) < s.reach + 0.5 && Math.abs(dy) < 1.7) m.hurtHero(this, s.damage, 9);
            else this.exposed = 1.7;
          } else if (d < s.reach + 0.55 && Math.abs(dy) < 1.7 && Math.abs(wrapAngle(Math.atan2(dx, dz) - this.yaw)) < 1.1) m.hurtHero(this, s.damage, 5);
        }
        if (this.t > (this.heavy ? 0.85 : 0.45)) {
          this.cool = s.cool * (0.7 + Math.random() * 0.6);
          this.go('recover');
        }
        break;
      }
      case 'charge': {
        if (this.t < 0.6) {
          this.faceTo(hero, 7, dt);
          this.steer(0, 0, 30, dt);
          this.dirC.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
          break;
        }
        this.setVel(this.dirC.x * 15.5, this.vel.y, this.dirC.z * 15.5);
        if (!this.struck && d < 2 && Math.abs(dy) < 1.8) {
          this.struck = true;
          m.hurtHero(this, s.damage, 13);
        }
        const wall = m.phys.ray(this.pos, this.dirC, s.radius + 1, SOLID, _hit) && Math.abs(_hit.normal.y) < 0.5;
        _e.copy(this.pos).addScaledVector(this.dirC, 2);
        const edge = !m.phys.ray(_e, DOWN, this.foot + 2.5, SOLID, _hit);
        if (wall || edge || this.t > 1.7) {
          if (wall) {
            m.fx.shake(0.55);
            m.fx.dust(this.pos, UP, 1.2);
            m.sfx.play('slam', { vol: 0.9, at: this.pos });
          }
          this.setVel(edge && !wall ? -this.dirC.x * 2 : 0, this.vel.y, edge && !wall ? -this.dirC.z * 2 : 0);
          this.exposed = wall ? 3 : 1.4;
          this.cool = 1.6;
          this.go('recover');
        }
        break;
      }
      case 'recover':
        this.steer(0, 0, 22, dt);
        if (this.exposed <= 0) this.faceTo(hero, 4, dt);
        if (this.t > 0.3 && this.exposed <= 0) this.go('chase');
        break;
      case 'stagger':
        this.steer(0, 0, 13, dt);
        if (this.t > (this.heavy ? 0.35 : 0.52)) this.go('chase');
        break;
      case 'dodge':
        if (this.t > 0.35 && this.grounded) {
          this.go('chase');
          this.cool = Math.min(this.cool, 0.35);
        }
        break;
      case 'air': {
        const sp = Math.hypot(this.vel.x, this.vel.z);
        this.spin += dt * (4 + sp * 0.4);
        if (sp > 3.5) {
          _d.set(this.vel.x / sp, 0, this.vel.z / sp);
          if (m.phys.ray(this.pos, _d, s.radius + 0.35 + sp * dt, SOLID, _hit) && Math.abs(_hit.normal.y) < 0.5) {
            if (this.snare >= 1 && !this.heavy && _hit.surface.cling && _hit.surface.kind !== 'vehicle') {
              this.stick(_hit.point, _hit.normal);
              break;
            }
            // Удар о стену: урон по скорости и отскок.
            if (!this.out) this.hp -= sp * 1.6;
            m.sfx.play('heavy', { vol: clamp(sp / 12, 0.3, 1), at: this.pos });
            m.fx.dust(_hit.point, _hit.normal, 0.7);
            this.setVel(_hit.normal.x * 1.6, Math.min(this.vel.y, 1), _hit.normal.z * 1.6);
            if (this.hp <= 0) this.defeat('ko');
          }
        }
        if (this.t > 0.22 && this.grounded && this.vel.y < 1) {
          m.fx.dust(_e.copy(this.pos).setY(this.pos.y - this.foot), UP, 0.4);
          m.sfx.play('landSoft', { vol: 0.5, at: this.pos });
          this.spin = 0;
          this.go(this.out ? 'down' : 'getup');
        }
        break;
      }
      case 'getup':
        this.steer(0, 0, 16, dt);
        if (this.t > 0.85) this.go('chase');
        break;
      case 'webbed':
        this.steer(0, 0, 40, dt);
        if (this.type === 'boss' && this.t > 3.6) {
          this.snare = 0;
          m.fx.sparks(this.pos, UP, 1.4, '#fff0d0');
          m.sfx.play('release', { vol: 0.8, at: this.pos });
          this.go('chase');
          this.cool = 0.2;
        }
        break;
      case 'stuck':
        this.setVel(0, 0, 0);
        break;
      case 'down':
        this.steer(0, 0, this.grounded ? 14 : 0, dt);
        break;
    }
    this.animate(dt, d);
  }

  private chase(dt: number, hero: Vector3, alive: boolean, dx: number, dz: number, dy: number, d: number) {
    const s = this.spec, m = this.mgr;
    if (!alive) {
      this.steer(0, 0, 20, dt);
      return;
    }
    this.sabotage = false;
    if (this.goal && d > 8.5) {
      const gx = this.goal.x - this.pos.x, gz = this.goal.z - this.pos.z;
      this.faceTo(this.goal, 8, dt);
      if (Math.hypot(gx, gz) > 2.7) this.walk(gx, gz, s.speed * 1.05, dt);
      else {
        this.steer(0, 0, 20, dt);
        this.sabotage = true;
      }
      return;
    }
    this.faceTo(hero, 8, dt);
    this.strafeT -= dt;
    if (this.strafeT <= 0) {
      this.strafeT = 1.2 + Math.random() * 1.8;
      this.strafe = Math.random() < 0.5 ? -1 : 1;
    }
    // Потерял героя из виду — возвращается на пост.
    this.lost = d > 62 || Math.abs(dy) > 45 ? this.lost + dt : 0;
    if (this.lost > 9) {
      this.lost = 0;
      this.aware = false;
      this.go('idle');
      return;
    }
    const ux = dx / Math.max(d, 0.1), uz = dz / Math.max(d, 0.1);

    if (this.type === 'gunner') {
      const want = d < 8 ? -1 : d > 19 ? 1 : 0;
      this.walk(ux * want + uz * this.strafe * 0.55, uz * want - ux * this.strafe * 0.55, s.speed * (want === 0 ? 0.45 : 0.9), dt);
      if (this.cool <= 0 && this.token && d < 34) {
        _e.copy(this.pos).setY(this.pos.y + 0.5);
        if (!m.phys.blocked(_e, hero, Layer.STATIC, 0.6)) this.go('windup');
        else this.cool = 0.4;
      }
      return;
    }
    if (this.type === 'boss' && this.cool <= 0 && d > 6 && d < 22 && Math.abs(dy) < 2.4 && Math.random() < dt * 1.3) {
      this.go('charge');
      m.sfx.play('alert', { vol: 0.9, at: this.pos, rate: 0.55 });
      return;
    }
    const reachable = Math.abs(dy) < 2.6;
    const near = this.token || !reachable ? s.reach * 0.86 : 4.4 + (this.phase2 % 2);
    if (reachable && this.token && d < s.reach + 0.45 && this.cool <= 0) {
      this.go('windup');
      return;
    }
    if (!reachable && d < 5) {
      // Герой наверху — кружат и ждут.
      this.walk(uz * this.strafe, -ux * this.strafe, s.speed * 0.35, dt);
      return;
    }
    const e = d - near;
    const f = clamp(e * 0.9, -0.8, 1);
    const side = this.token ? 0 : 0.6;
    const mx = ux * f + uz * this.strafe * side * (1 - Math.abs(f) * 0.6), mz = uz * f - ux * this.strafe * side * (1 - Math.abs(f) * 0.6);
    const mag = Math.min(1, Math.hypot(mx, mz));
    this.walk(mx, mz, s.speed * (d > 9 ? 1.18 : mag * 0.92), dt);
  }

  // ───────────────────── Анимация ─────────────────────

  private animate(dt: number, dist: number) {
    const s = this.state, rig = this.model.rig, o = this.tgt, time = this.mgr.time + this.phase2;
    const vis = this.model.root;
    vis.position.copy(this.pos);
    vis.position.y -= this.foot;
    const silk = this.out && (s === 'webbed' || s === 'stuck') ? 1 : clamp(this.snare / this.spec.snare, 0, 1) * 0.55;
    this.model.uSilk.value = damp(this.model.uSilk.value, silk, 9, dt);
    // Дальних не анимируем: их почти не видно.
    if (dist > 150) {
      vis.visible = dist < 320;
      return;
    }
    vis.visible = true;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const key = s === 'strike' ? 'windup' : s;
    if (key !== this.key) {
      this.from.copy(this.cur);
      this.blend = 0;
      this.key = key;
    }
    const clip = (n: ClipName, x: number) => CLIPS[n].sample(o, saturate(x));
    let tilt = 0;
    switch (s) {
      case 'idle':
        poseIdle(o, time);
        break;
      case 'alert':
        poseGuard(o, time);
        o.add('head', -8);
        break;
      case 'chase':
      case 'recover': {
        poseGuard(this.tmp, time);
        if (this.exposed > 0) {
          CLIPS.hit.sample(this.tmp, 0.28);
          this.tmp.add('spine', 18 + Math.sin(time * 5) * 4);
        }
        this.phase += (TAU * hs * dt) / (strideLength(hs) * this.spec.scale);
        if (this.phase > TAU) this.phase -= TAU;
        const back = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw) < -0.4;
        poseLocomotion(o, back ? TAU - this.phase : this.phase, hs);
        const k = smoothstep(0.3, 3.6, hs);
        o.mix(this.tmp, o, k);
        if (this.sabotage) {
          CLIPS.batSwing.sample(o, (time * 0.9) % 1);
          break;
        }
        if (hs < 5.5) for (const b of [BI.uaL, BI.faL, BI.uaR, BI.faR]) o.q[b].slerp(this.tmp.q[b], 0.75);
        break;
      }
      case 'windup':
      case 'strike': {
        if (this.type === 'gunner') {
          clip('aim', s === 'windup' ? this.t / 0.25 : 1);
          if (s === 'strike') o.add('uaR', -14 * Math.max(0, 1 - this.t * 5));
          break;
        }
        const n: ClipName = this.heavy ? 'smash' : this.type === 'bat' ? 'batSwing' : this.type === 'agile' ? 'kick' : this.phase2 % 1 > 0.5 ? 'cross' : 'hook';
        const pre = this.heavy ? 0.001 : this.type === 'bat' ? 0.001 : 0.26;
        if (s === 'windup') {
          clip(n, pre);
          o.add('chest', Math.sin(this.t * 40) * 1.2);
        } else clip(n, pre + (1 - pre) * (this.t / (this.heavy ? 0.85 : 0.45)));
        break;
      }
      case 'charge':
        poseLocomotion(o, (this.phase = (this.phase + dt * (this.t < 0.6 ? 6 : 17)) % TAU), 11);
        o.add('spine', 22).add('head', -26);
        break;
      case 'stagger':
        clip('hit', this.t / 0.5);
        break;
      case 'dodge':
        clip('jump', 0.6);
        tilt = -Math.min(1, this.t / 0.5) * TAU;
        break;
      case 'air':
        poseFall(o, time, 0.8);
        tilt = -clamp(this.spin * 0.5, 0, this.out ? 1.5 : 1.15);
        break;
      case 'getup':
        clip('getUp', this.t / 0.85);
        break;
      case 'webbed':
      case 'stuck':
        poseTied(o, time);
        if (this.out && s === 'webbed') tilt = -(Math.min(1, this.t * 2.6) ** 2) * 1.45;
        break;
      case 'down':
        CLIPS.getUp.sample(o, 0);
        o.hip.y = -0.78;
        o.set('hips', -84, 0, 0).set('head', 8, 30, 0).set('uaL', 14, 0, 66).set('uaR', 30, 0, -40).set('thL', -14, 0, 10).set('knL', 32);
        break;
    }
    this.blend = Math.min(1, this.blend + dt / (s === 'strike' || s === 'stagger' ? 0.06 : 0.15));
    if (this.blend < 1) this.cur.mix(this.from, o, this.blend * this.blend * (3 - 2 * this.blend));
    else this.cur.copy(o);
    if (this.kick > 0) this.cur.add('chest', -14 * this.kick);
    rig.apply(this.cur);
    rig.commit();
    vis.rotation.set(0, this.yaw, 0);
    const piv = rig.root;
    // Опрокидывание вокруг центра тела.
    piv.rotation.x = tilt;
    const h = 0.86;
    piv.position.set(0, h - h * Math.cos(tilt) - (Math.abs(tilt) > 1 && this.state !== 'air' && this.state !== 'dodge' ? h * 0.82 : 0), -h * Math.sin(tilt));
  }
}
