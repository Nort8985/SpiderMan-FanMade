import { Vector3 } from 'three';
import { clamp, saturate } from '../../core/math';
import { makeHit, SOLID } from '../../physics/PhysicsWorld';
import { WATER_Y } from '../../world/CityPlan';
import { GRAVITY, STAND, UP } from '../Player';
import { tryZip } from './ground';
import { PlayerState } from './PlayerState';

const _t = new Vector3();
const _n = new Vector3();
const _end = new Vector3();
const _hit = makeHit();

export class AirState extends PlayerState {
  readonly name = 'air' as const;
  private rising = false;
  private coyote = 0;
  /** Время, в течение которого стена не цепляет после отталкивания. */
  noWall = 0;

  enter(a?: unknown) {
    const o = (a ?? {}) as { jumped?: boolean; coyote?: boolean; noWall?: number };
    this.rising = !!o.jumped;
    this.coyote = o.coyote ? 0.13 : 0;
    this.noWall = o.noWall ?? 0;
    this.p.grounded = false;
    this.p.ground = null;
  }

  frame(dt: number) {
    const p = this.p, i = p.input;
    this.coyote = Math.max(0, this.coyote - dt);
    this.noWall = Math.max(0, this.noWall - dt);
    if (i.buffered('jump', 0.12)) {
      if (this.coyote > 0) {
        i.consume('jump');
        p.vel.y = i.held('sprint') ? 13 : 10.8;
        this.rising = true;
        this.coyote = 0;
        p.play('jump', 0.36);
        p.sfx.play('jump', { vol: 0.65 });
      } else if (p.jumps > 0) {
        i.consume('jump');
        p.jumps--;
        this.doubleJump();
      }
    }
    if (i.pressed('dodge')) this.airDodge();
    if (i.pressed('attack') && p.onAttack?.()) return;
    if (i.pressed('webAlt') && (p.onWebAlt?.() || tryZip(p))) return;
    p.readWebButtons();
    // Автоцепочка и удержание: повторяем попытку, пока не найдётся опора.
    if (!p.wantWeb && p.webHeld() && p.webDelay <= 0 && p.time - p.lastWeb > 0.35 && p.settings.controls.autoChain && p.vel.y < 6) p.wantWeb = 'any';
    if (p.wantWeb) p.tryAttach();
  }

  private doubleJump() {
    const p = this.p;
    p.vel.y = Math.max(p.vel.y * 0.35, 0) + 10.2;
    if (p.wishMag > 0.2) {
      const along = p.vel.x * p.wish.x + p.vel.z * p.wish.z;
      const add = clamp(9.5 - along, 0, 5);
      p.vel.addScaledVector(p.wish, add);
    }
    this.rising = true;
    const forward = p.vel.x * Math.sin(p.yaw) + p.vel.z * Math.cos(p.yaw);
    p.flip('x', forward > 1 ? 1 : -1, 0.52);
    p.sfx.play('flip', { vol: 0.6 });
    p.flags.add('doubleJump');
  }

  private airDodge() {
    const p = this.p;
    if (p.spin.t < 0.6) return;
    p.flip(p.wishMag > 0.2 && Math.abs(p.input.moveX) > Math.abs(p.input.moveY) ? 'z' : 'y', p.input.moveX >= 0 ? 1 : -1, 0.42);
    p.invuln = Math.max(p.invuln, 0.3);
    if (p.wishMag > 0.2) p.addBoost(_t.copy(p.wish).multiplyScalar(5), 0.15);
    p.sfx.play('dodge', { vol: 0.5 });
  }

  step(dt: number) {
    const p = this.p;
    const sprint = p.input.held('sprint');
    p.diving = sprint && p.vel.y < -3 && p.spin.t >= 1 && p.stateT > 0.15;
    let g = p.vel.y > 0 ? (this.rising && p.input.held('jump') ? GRAVITY * 0.76 : GRAVITY) : GRAVITY * 1.04;
    if (p.diving) g *= 1.45;
    const vt = p.diving ? 78 : 56;
    p.vel.y -= g * dt;
    if (p.vel.y < 0) p.vel.y += g * Math.min(1, (p.vel.y / vt) ** 2) * dt;

    // Управление в воздухе: на малой скорости разгон, на большой — поворот вектора.
    const hs = Math.hypot(p.vel.x, p.vel.z);
    if (p.wishMag > 0.05) {
      const along = p.vel.x * p.wish.x + p.vel.z * p.wish.z;
      if (along < 9.5) p.vel.addScaledVector(p.wish, Math.min(15 * p.wishMag * dt, 9.5 - along));
      if (hs > 7) {
        const cr = (p.vel.z * p.wish.x - p.vel.x * p.wish.z) / hs;
        const a = clamp(cr, -1, 1) * 1.35 * p.wishMag * dt;
        const c = Math.cos(a), s = Math.sin(a), vx = p.vel.x, vz = p.vel.z;
        p.vel.x = vx * c + vz * s;
        p.vel.z = -vx * s + vz * c;
        // Против хода — воздушный тормоз.
        if (along < -hs * 0.4) p.vel.multiplyScalar(1 - 0.9 * dt);
      }
    }
    if (p.time - p.lastWeb < 2.5) p.laneAssist(dt, 0.7);
    const drag = 0.0012 * hs * hs * dt;
    if (hs > 1) {
      p.vel.x -= (p.vel.x / hs) * drag;
      p.vel.z -= (p.vel.z / hs) * drag;
    }

    const vy = p.vel.y;
    p.sweepMove(dt);
    for (let k = 0; k < p.mover.count; k++) {
      const c = p.mover.contacts[k];
      if (c.normal.y > 0.5 && vy <= 1.5) {
        p.ground = c.surface;
        p.groundNormal.copy(c.normal);
        this.land(-vy);
        return;
      }
      if (Math.abs(c.normal.y) < 0.3 && this.noWall <= 0 && c.surface.cling) {
        _n.set(c.normal.x, 0, c.normal.z).normalize();
        if (this.hitWall(vy)) return;
      }
    }
    p.mover.clipVelocity(p.vel);
    if (p.inWater()) {
      p.change('swim', { impact: -vy });
      return;
    }

    if (hs > 3) p.faceYaw(p.vel, 7, dt);
    else if (p.wishMag > 0.2) p.faceYaw(p.wish, 7, dt);
    p.orientRate = 9;
    if (p.diving) {
      // Голова вниз, вдоль вектора скорости.
      p.uprightPose();
      _t.copy(p.vel).normalize();
      p.tUp.copy(_t).lerp(UP, 0.12).normalize();
      p.tFwd.set(Math.sin(p.yaw), 0, Math.cos(p.yaw)).addScaledVector(UP, 0.9);
      p.tFwd.negate().multiplyScalar(-1);
    } else {
      const k = saturate(hs / 40) * 0.5;
      p.uprightPose(k, _t.set(p.vel.x / (hs || 1), 0, p.vel.z / (hs || 1)));
    }
  }

  /** Контакт со стеной в полёте: край → подтянуться, ускорение → бег, иначе прилипнуть. */
  private hitWall(vy: number): boolean {
    const p = this.p;
    const into = -(p.vel.x * _n.x + p.vel.z * _n.z);
    const toward = p.wishMag > 0.2 && -(p.wish.x * _n.x + p.wish.z * _n.z) > 0.3;
    if ((toward || into > 4) && p.findLedge(_n, 1.35, _end)) {
      p.change('mantle', { end: _end.clone(), n: _n.clone(), carry: clamp(into, 0, 7) });
      return true;
    }
    if (p.input.held('sprint') && (toward || into > 2.5)) {
      p.change('wallrun', { n: _n.clone(), vy });
      return true;
    }
    if (toward) {
      p.change('crawl', { n: _n.clone() });
      return true;
    }
    return false;
  }

  private land(impact: number) {
    const p = this.p;
    p.vel.y = 0;
    _t.copy(p.pos).setY(p.pos.y - STAND);
    p.events.emit('landed', { speed: impact });
    if (impact > 8) p.fx.dust(_t, p.groundNormal, clamp(impact / 32, 0.2, 1.4));
    if (impact > 26) {
      p.fx.ring(_t, p.groundNormal, clamp(impact / 9, 2, 6));
      p.fx.shake(clamp(impact / 60, 0.3, 0.9));
      p.sfx.play('landHard', { vol: clamp(impact / 45, 0.6, 1) });
    } else if (impact > 3) p.sfx.play('landSoft', { vol: clamp(impact / 26, 0.15, 0.8) });
    const fast = Math.hypot(p.vel.x, p.vel.z);
    // Перекат гасит удар и сохраняет ход: либо по кнопке, либо сам на бегу.
    if (impact > 13 && (p.input.buffered('dodge', 0.3) || (p.wishMag > 0.5 && impact > 21 && fast > 5))) {
      p.change('roll');
      return;
    }
    p.change('ground', { impact });
  }
}

export class SwimState extends PlayerState {
  readonly name = 'swim' as const;
  enter(a?: unknown) {
    const p = this.p;
    const o = (a ?? {}) as { impact?: number };
    p.jumps = 1;
    p.chain = 0;
    p.diving = false;
    p.fx.splash(_t.copy(p.pos).setY(WATER_Y), clamp((o.impact ?? 6) / 20, 0.4, 2));
    p.sfx.play('splash', { vol: clamp((o.impact ?? 6) / 24, 0.35, 1) });
  }
  frame() {
    const p = this.p, i = p.input;
    if (i.buffered('jump', 0.14)) {
      i.consume('jump');
      p.vel.y = 12.5;
      p.play('jump', 0.36);
      p.fx.splash(_t.copy(p.pos).setY(WATER_Y), 0.5);
      p.sfx.play('splash', { vol: 0.35, rate: 1.3 });
      p.change('air', { jumped: true });
      return;
    }
    if (i.pressed('webAlt') && tryZip(p)) return;
    p.readWebButtons();
    if (p.wantWeb) {
      p.vel.y = 13;
      p.change('air', { jumped: true });
      p.webDelay = 0.08;
    }
  }
  step(dt: number) {
    const p = this.p;
    const surf = WATER_Y + 0.02;
    // Плавучесть с затуханием.
    p.vel.y += ((surf - p.pos.y) * 34 - p.vel.y * 6.5) * dt;
    const sp = p.input.held('sprint') ? 7 : 4.2;
    p.vel.x += (p.wish.x * sp * p.wishMag - p.vel.x) * Math.min(1, 3.4 * dt);
    p.vel.z += (p.wish.z * sp * p.wishMag - p.vel.z) * Math.min(1, 3.4 * dt);
    p.sweepMove(dt);
    for (let k = 0; k < p.mover.count; k++) {
      const c = p.mover.contacts[k];
      if (Math.abs(c.normal.y) < 0.3 && c.surface.cling && p.wishMag > 0.2 && -(p.wish.x * c.normal.x + p.wish.z * c.normal.z) > 0.3) {
        _n.set(c.normal.x, 0, c.normal.z).normalize();
        if (p.findLedge(_n, 1.6, _end)) p.change('mantle', { end: _end.clone(), n: _n.clone() });
        else p.change('crawl', { n: _n.clone() });
        return;
      }
    }
    p.mover.clipVelocity(p.vel);
    if (!p.plan.isWater(p.pos.x, p.pos.z) && p.pos.y > 0) {
      p.change('air');
      return;
    }
    if (p.wishMag > 0.1) p.faceYaw(p.wish, 6, dt);
    p.orientRate = 8;
    p.uprightPose();
  }
}

export class StunState extends PlayerState {
  readonly name = 'stun' as const;
  enter(a?: unknown) {
    const p = this.p;
    if (a instanceof Vector3) {
      p.vel.x = a.x;
      p.vel.z = a.z;
      p.yaw = Math.atan2(-a.x, -a.z);
    }
    p.overlay = null;
  }
  frame() {
    const p = this.p;
    if (p.input.pressed('dodge')) p.change('roll');
  }
  step(dt: number) {
    const p = this.p;
    p.vel.y -= GRAVITY * dt;
    const f = Math.exp(-5 * dt);
    p.vel.x *= f;
    p.vel.z *= f;
    p.sweepMove(dt);
    p.mover.clipVelocity(p.vel);
    p.uprightPose();
    if (p.stateT > 0.32) p.change(p.findGround(0.2, _hit) ? 'ground' : 'air');
  }
}

/** Герой обессилен. Возрождение запускает Game. */
export class DownState extends PlayerState {
  readonly name = 'down' as const;
  enter() {
    const p = this.p;
    p.web.releaseAll(p.vel);
    p.web.rope.release();
    p.vel.multiplyScalar(0.4);
    p.overlay = null;
    p.fx.slowmo(0.9, 0.35);
    p.events.emit('playerDown', {});
  }
  step(dt: number) {
    const p = this.p;
    p.vel.y -= GRAVITY * dt;
    const f = Math.exp(-(p.grounded ? 8 : 1) * dt);
    p.vel.x *= f;
    p.vel.z *= f;
    p.sweepMove(dt);
    p.mover.clipVelocity(p.vel);
    p.grounded = p.phys.sweep(p.shape, p.pos, _t.set(0, -1, 0), 0.05, 0.018, SOLID, _hit);
    p.uprightPose();
  }
}
