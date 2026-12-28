import { Vector3 } from 'three';
import { approach, clamp, easeInOut, TAU } from '../../core/math';
import { strideLength } from '../../character/Poses';
import { makeHit, SOLID } from '../../physics/PhysicsWorld';
import { DOWN, STAND, UP } from '../Player';
import { PlayerState } from './PlayerState';

const _h = new Vector3();
const _t = new Vector3();
const _pv = new Vector3();
const _p0 = new Vector3();
const _p1 = new Vector3();
const _hit = makeHit();
const _hit2 = makeHit();

export const WALK = 2.4;
export const RUN = 6.8;
export const SPRINT = 12.8;

export class GroundState extends PlayerState {
  readonly name = 'ground' as const;
  /** Блокировка движения после тяжёлого приземления. */
  lock = 0;
  private stepPhase = 0;
  private lean = new Vector3();

  enter(a?: unknown) {
    const p = this.p;
    const args = (a ?? {}) as { impact?: number };
    p.grounded = true;
    p.jumps = 1;
    p.diving = false;
    p.chain = 0;
    this.lock = 0;
    this.lean.set(0, 0, 0);
    const impact = args.impact ?? 0;
    if (impact > 26 && p.wishMag < 0.5) {
      this.lock = 0.4;
      p.play('landHero', 0.72);
      p.vel.multiplyScalar(0.12);
      p.flags.add('heroLanding');
    } else if (impact > 5) p.play('landSoft', impact > 14 ? 0.34 : 0.22, p.wishMag > 0.3);
  }

  exit() {
    this.p.grounded = false;
    this.p.perched = false;
    this.p.lastGround = this.p.time;
  }

  frame(dt: number) {
    const p = this.p, i = p.input;
    this.lock = Math.max(0, this.lock - dt);
    if (p.wishMag > 0.1) p.perched = false;
    if (this.lock > 0.12) return;
    if (i.buffered('jump', 0.14)) {
      i.consume('jump');
      this.jump();
      return;
    }
    if (i.pressed('dodge')) {
      p.change('roll');
      return;
    }
    if (i.pressed('attack') && p.onAttack?.()) return;
    if (i.pressed('webAlt') && (p.onWebAlt?.() || tryZip(p))) return;
    p.readWebButtons();
    if (p.wantWeb) {
      // С земли сначала прыжок, затем выстрел: опора обычно высоко.
      p.vel.y = 11.5;
      p.sfx.play('jump', { vol: 0.7 });
      p.play('jump', 0.34);
      p.change('air', { jumped: true });
      p.webDelay = 0.1;
    }
  }

  private jump() {
    const p = this.p;
    const sprint = p.input.held('sprint');
    // Прыжок с места при зажатом ускорении — высокий, со сжатием пружины.
    const vy = sprint ? (p.wishMag < 0.25 ? 18 : 13) : 10.8;
    p.platformVel(_pv);
    p.vel.y = Math.max(0, _pv.y) + vy;
    p.play('jump', 0.36);
    p.sfx.play('jump', { vol: sprint ? 0.9 : 0.65, rate: sprint ? 0.9 : 1 });
    p.fx.dust(_t.copy(p.pos).setY(p.pos.y - STAND), UP, sprint ? 0.5 : 0.2);
    p.change('air', { jumped: true });
  }

  step(dt: number) {
    const p = this.p;
    p.platformVel(_pv);
    _h.copy(p.vel).sub(_pv);
    _h.y = 0;
    let sp = _h.length();
    const sprint = p.input.held('sprint') && p.wishMag > 0.35;
    if (this.lock > 0) {
      _h.multiplyScalar(Math.exp(-9 * dt));
    } else if (p.wishMag > 0.05) {
      const max = sprint ? SPRINT : p.wishMag > 0.62 ? RUN : WALK;
      // Инерция после полёта гасится мягче, чем обычный бег.
      const target = Math.max(max, sp > max ? approach(sp, max, (sp > 16 ? 16 : 11) * dt) : 0);
      _t.copy(p.wish).multiplyScalar(target).sub(_h);
      const l = _t.length();
      const acc = (sp > max + 2 ? 34 : sprint ? 46 : 54) * dt;
      if (l > acc) _t.multiplyScalar(acc / l);
      _h.add(_t);
      this.lean.lerp(_t.multiplyScalar(1 / dt).multiplyScalar(sprint ? 0.0065 : 0.0045), 1 - Math.exp(-10 * dt));
    } else {
      const k = sp > 9 ? 19 : 40;
      _h.multiplyScalar(sp > 0.01 ? Math.max(0, sp - k * dt) / sp : 0);
      this.lean.multiplyScalar(Math.exp(-10 * dt));
    }
    sp = _h.length();
    if (sp > 0.4) p.faceYaw(_h, sprint ? 11 : 15, dt);

    if (sp > 4.6 && this.lock <= 0 && this.tryObstacle(sp, sprint)) return;

    _p0.copy(p.pos);
    p.vel.copy(_h).add(_pv);
    const vy = p.vel.y;
    p.vel.y = Math.min(0, vy);
    p.sweepMove(dt);
    // Ступенька: приподняться, пройти вперёд, опуститься.
    let wall = -1;
    for (let k = 0; k < p.mover.count; k++) if (p.mover.contacts[k].normal.y < 0.5) wall = k;
    if (wall >= 0 && sp > 0.2) {
      const nx = p.mover.contacts[wall].normal.x, nz = p.mover.contacts[wall].normal.z, cling = p.mover.contacts[wall].surface.cling, ny = p.mover.contacts[wall].normal.y;
      if (!this.stepUp(dt)) {
        if (sprint && cling && Math.abs(ny) < 0.3 && -(_h.x * nx + _h.z * nz) > 4) {
          _t.set(nx, 0, nz).normalize();
          // Стена должна быть заметно выше героя.
          _p1.copy(p.pos).setY(p.pos.y + 1.3);
          if (p.phys.ray(_p1, _p0.copy(_t).negate(), 1.3, SOLID, _hit)) {
            p.change('wallrun', { n: _t.clone(), up: true });
            return;
          }
        }
        const into = _h.x * nx + _h.z * nz;
        if (into < 0) {
          p.vel.x -= nx * into;
          p.vel.z -= nz * into;
        }
      }
    }

    if (p.findGround(0.42, _hit)) {
      if (_hit.dist > 0.002) p.pos.y -= _hit.dist;
      p.vel.y = 0;
      p.groundNormal.copy(_hit.normal);
      p.ground = _hit.surface;
      p.lastGround = p.time;
    } else {
      p.vel.y = Math.min(0, vy);
      p.ground = null;
      p.change('air', { coyote: true });
      return;
    }
    if (p.inWater()) {
      p.change('swim');
      return;
    }

    // Фаза шага и звуки ног.
    const before = p.phase;
    p.phase += (TAU * sp * dt) / strideLength(sp);
    if (sp > 0.8) {
      const a = Math.floor((before + 1.2) / Math.PI), b = Math.floor((p.phase + 1.2) / Math.PI);
      if (a !== b && this.stepPhase !== b) {
        this.stepPhase = b;
        p.sfx.play('step', { vol: clamp(0.12 + sp * 0.035, 0.1, 0.55), rate: 0.9 + Math.random() * 0.2 });
        if (sp > 10) p.fx.dust(_t.copy(p.pos).setY(p.pos.y - STAND), UP, 0.12);
      }
    }
    p.orientRate = 16;
    p.uprightPose(1, this.lean);
  }

  private stepUp(dt: number): boolean {
    const p = this.p;
    const keep = _p1.copy(p.pos);
    const done = Math.hypot(p.pos.x - _p0.x, p.pos.z - _p0.z);
    p.pos.copy(_p0);
    let up = 0.46;
    if (p.phys.sweep(p.shape, p.pos, UP, up, 0.018, SOLID, _hit)) up = Math.max(0, _hit.dist);
    p.pos.y += up;
    _t.set(p.vel.x * dt, 0, p.vel.z * dt);
    const sx = p.pos.x, sz = p.pos.z;
    p.mover.move(p.pos, _t, p.shape, SOLID);
    const gained = Math.hypot(p.pos.x - sx, p.pos.z - sz);
    if (gained > done + 0.001 && p.phys.sweep(p.shape, p.pos, DOWN, up + 0.1, 0.018, SOLID, _hit) && _hit.normal.y > 0.6) {
      p.pos.y -= _hit.dist;
      return true;
    }
    p.pos.copy(keep);
    return false;
  }

  /** Препятствие по пояс — перемахнуть, не сбавляя хода. */
  private tryObstacle(sp: number, sprint: boolean): boolean {
    const p = this.p;
    if (!sprint && !p.input.buffered('jump', 0.1)) return false;
    _t.copy(_h).normalize();
    _p1.set(p.pos.x, p.pos.y - 0.4, p.pos.z);
    if (!p.phys.ray(_p1, _t, 0.55 + sp * 0.07, SOLID, _hit) || Math.abs(_hit.normal.y) > 0.3 || _hit.normal.dot(_t) > -0.55) return false;
    const feet = p.pos.y - STAND;
    _p1.copy(_hit.point).addScaledVector(_t, 0.22);
    _p1.y = feet + 1.75;
    if (!p.phys.ray(_p1, DOWN, 1.5, SOLID, _hit2) || _hit2.normal.y < 0.7) return false;
    const h = _hit2.point.y - feet;
    if (h < 0.44 || h > 1.45) return false;
    const top = _hit2.point.y;
    // Глубина препятствия.
    let depth = 3;
    for (let d = 0.5; d <= 2.6; d += 0.3) {
      _p1.copy(_hit.point).addScaledVector(_t, d);
      _p1.y = top + 0.7;
      if (!p.phys.ray(_p1, DOWN, 1.05, SOLID, _hit2)) {
        depth = d;
        break;
      }
    }
    const end = new Vector3().copy(_hit.point).addScaledVector(_t, depth < 3 ? depth + 0.55 : 0.6);
    end.y = depth < 3 ? feet + STAND + 0.04 : top + STAND + 0.03;
    if (depth < 3 && p.phys.overlaps(p.shape, end, SOLID)) {
      end.copy(_hit.point).addScaledVector(_t, 0.6);
      end.y = top + STAND + 0.03;
    }
    if (p.phys.overlaps(p.shape, end, SOLID)) return false;
    p.change('vault', { end, peak: top + STAND + 0.18, dir: _t.clone(), speed: sp });
    return true;
  }
}

export class VaultState extends PlayerState {
  readonly name = 'vault' as const;
  private a = new Vector3();
  private b = new Vector3();
  private dir = new Vector3();
  private peak = 0;
  private speed = 0;
  dur = 0.4;
  enter(x?: unknown) {
    const p = this.p;
    const o = x as { end: Vector3; peak: number; dir: Vector3; speed: number };
    this.a.copy(p.pos);
    this.b.copy(o.end);
    this.dir.copy(o.dir);
    this.peak = o.peak;
    this.speed = o.speed;
    this.dur = clamp(this.a.distanceTo(this.b) / Math.max(6, o.speed), 0.24, 0.46);
    p.sfx.play('grab', { vol: 0.5 });
    p.flags.add('vault');
  }
  step() {
    const p = this.p;
    const t = Math.min(1, p.stateT / this.dur);
    _t.lerpVectors(this.a, this.b, t);
    const base = this.a.y + (this.b.y - this.a.y) * t;
    _t.y = base + Math.max(0, this.peak - Math.max(this.a.y, this.b.y)) * Math.sin(Math.PI * t) + (this.b.y > this.a.y ? Math.sin(Math.PI * t) * 0.12 : 0);
    p.pos.copy(_t);
    p.vel.copy(this.dir).multiplyScalar(this.speed);
    p.faceYaw(this.dir, 20, 1 / 120);
    p.uprightPose();
    if (t >= 1) {
      p.phys.depenetrate(p.shape, p.pos, SOLID);
      p.change(p.findGround(0.4, _hit) ? 'ground' : 'air');
    }
  }
}

/** Подтягивание на край крыши: дуга вверх и внутрь без телепортации. */
export class MantleState extends PlayerState {
  readonly name = 'mantle' as const;
  private a = new Vector3();
  private b = new Vector3();
  private c = new Vector3();
  private n = new Vector3();
  private carry = 0;
  dur = 0.42;
  enter(x?: unknown) {
    const p = this.p;
    const o = x as { end: Vector3; n: Vector3; carry?: number; perch?: boolean };
    p.perched = !!o.perch;
    this.a.copy(p.pos);
    this.b.copy(o.end);
    this.n.copy(o.n);
    this.carry = o.carry ?? 0;
    this.c.set(p.pos.x, o.end.y + 0.25, p.pos.z).addScaledVector(this.n, 0.12);
    this.dur = clamp(0.24 + this.a.distanceTo(this.b) * 0.12, 0.28, 0.52) * (this.carry > 5 ? 0.7 : 1);
    p.vel.set(0, 0, 0);
    p.sfx.play('grab', { vol: 0.6 });
    p.flags.add('mantle');
  }
  step() {
    const p = this.p;
    const t = Math.min(1, p.stateT / this.dur), e = easeInOut(t), i = 1 - e;
    _t.copy(p.pos);
    p.pos.set(0, 0, 0).addScaledVector(this.a, i * i).addScaledVector(this.c, 2 * i * e).addScaledVector(this.b, e * e);
    p.vel.subVectors(p.pos, _t).multiplyScalar(60);
    p.yaw = Math.atan2(-this.n.x, -this.n.z);
    p.uprightPose();
    p.orientRate = 14;
    if (t >= 1) {
      p.vel.copy(this.n).multiplyScalar(-Math.max(1.5, this.carry));
      p.phys.depenetrate(p.shape, p.pos, SOLID);
      p.change(p.findGround(0.5, _hit) ? 'ground' : 'air');
    }
  }
}

export class RollState extends PlayerState {
  readonly name = 'roll' as const;
  private dir = new Vector3();
  private v0 = 10;
  readonly dur = 0.52;
  enter() {
    const p = this.p;
    this.dir.copy(p.wishMag > 0.2 ? p.wish : _t.set(Math.sin(p.yaw), 0, Math.cos(p.yaw)));
    this.v0 = clamp(Math.hypot(p.vel.x, p.vel.z), 10.5, 24);
    p.yaw = Math.atan2(this.dir.x, this.dir.z);
    p.invuln = Math.max(p.invuln, 0.4);
    p.flip('x', 1, this.dur);
    p.sfx.play('roll', { vol: 0.6 });
    p.fx.dust(_t.copy(p.pos).setY(p.pos.y - STAND), UP, 0.35);
    p.flags.add('roll');
  }
  frame() {
    const p = this.p;
    if (p.stateT > 0.24 && p.input.buffered('jump', 0.15)) {
      p.input.consume('jump');
      p.vel.y = 11.5;
      p.play('jump', 0.34);
      p.change('air', { jumped: true });
    }
  }
  step(dt: number) {
    const p = this.p;
    const t = p.stateT / this.dur;
    const sp = this.v0 * (1 - 0.35 * t);
    p.platformVel(_pv);
    p.vel.set(this.dir.x * sp + _pv.x, 0, this.dir.z * sp + _pv.z);
    p.sweepMove(dt);
    p.mover.clipVelocity(p.vel);
    p.uprightPose();
    p.orientRate = 24;
    if (p.findGround(0.45, _hit)) {
      p.pos.y -= _hit.dist;
      p.ground = _hit.surface;
    } else {
      p.ground = null;
      p.change('air', { coyote: true });
      return;
    }
    if (t >= 1) p.change('ground');
  }
}

import type { Player } from '../Player';
import type { ZipArgs } from './web';

/** Рывок: сначала к отмеченной точке, иначе — вперёд между домами. */
export function tryZip(p: Player): boolean {
  if (p.carrying && p.state.name === 'crawl') return false;
  if (p.web.hasZip && p.web.zipTarget.point.distanceTo(p.pos) < p.mods.zipRange + 4) {
    const z = p.web.zipTarget;
    p.change('zip', { kind: z.kind, point: z.point.clone(), normal: z.normal.clone() } satisfies ZipArgs);
    return true;
  }
  const l = new Vector3(), r = new Vector3();
  const dir = _t.copy(p.wishMag > 0.3 ? p.wish : p.view.flat);
  const eye = new Vector3().copy(p.pos).setY(p.pos.y + 0.5);
  const n = p.web.finder.dash(eye, dir.clone().setY(clamp(p.view.forward.y, -0.2, 0.5)), 80, l, r);
  if (n === 0) {
    p.events.emit('webFail', { reason: 'Впереди нет опоры для нити' });
    p.sfx.play('fail', { vol: 0.5 });
    return false;
  }
  if (!p.web.spend(1)) {
    p.events.emit('webFail', { reason: 'Паутина восстанавливается' });
    return false;
  }
  p.change('zip', { kind: 'dash', dir: dir.clone(), left: l, right: r } satisfies ZipArgs);
  return true;
}
