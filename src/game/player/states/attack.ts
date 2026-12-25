import { Vector3 } from 'three';
import type { ClipName } from '../../character/Poses';
import { clamp } from '../../core/math';
import { makeHit } from '../../physics/PhysicsWorld';
import { GRAVITY, STAND, UP } from '../Player';
import { PlayerState } from './PlayerState';

const _t = new Vector3();
const _hit = makeHit();

export interface AttackArgs {
  clip: ClipName;
  dur: number;
  /** Доля клипа, в которой наносится удар. */
  hitAt: number;
  /** Живая позиция цели; герой подлетает к ней, а не телепортируется. */
  target: (() => Vector3 | null) | null;
  reach: number;
  onHit: () => void;
  air?: boolean;
  /** Удар в землю сверху: летит вниз до касания. */
  slam?: boolean;
  /** Сохранить скорость полёта (удар ногами на раскачивании). */
  carry?: boolean;
  spinY?: number;
  /** С какой доли клипа принимается следующий удар. */
  chainAt?: number;
}

/** Удар: клип, подлёт к цели и единственный момент попадания. */
export class AttackState extends PlayerState {
  readonly name = 'attack' as const;
  args!: AttackArgs;
  private hit = false;
  private face = new Vector3();
  private ungrounded = 0;
  slamming = false;

  enter(a?: unknown) {
    const p = this.p;
    this.args = a as AttackArgs;
    this.hit = false;
    this.ungrounded = 0;
    this.slamming = !!this.args.slam;
    p.overlay = null;
    if (this.args.spinY) p.flip('y', this.args.spinY, this.args.dur * 0.8);
    const tp = this.args.target?.();
    if (tp) this.face.subVectors(tp, p.pos).setY(0).normalize();
    else if (p.wishMag > 0.2) this.face.copy(p.wish);
    else this.face.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    if (this.slamming) p.vel.set(p.vel.x * 0.3, 5, p.vel.z * 0.3);
  }

  get progress() {
    return Math.min(1, this.p.stateT / this.args.dur);
  }

  frame() {
    const p = this.p, i = p.input;
    if (this.slamming) return;
    const t = this.progress;
    if (i.pressed('dodge') && t > 0.1) {
      if (p.findGround(0.4, _hit)) p.change('roll');
      else p.change('air');
      return;
    }
    if (this.hit && t > (this.args.chainAt ?? 0.62)) {
      if (i.buffered('attack', 0.28)) {
        i.consume('attack');
        if (p.onAttack?.()) return;
      }
      if (i.buffered('jump', 0.12) || (p.wishMag > 0.4 && t > 0.78)) {
        p.change(p.findGround(0.3, _hit) ? 'ground' : 'air');
        return;
      }
    }
    if (this.args.air) {
      p.readWebButtons();
      if (p.wantWeb && this.hit) {
        p.change('air');
        p.tryAttach();
      }
    }
  }

  step(dt: number) {
    const p = this.p, a = this.args, v = p.vel;
    const t = this.progress;
    p.faceYaw(this.face, 22, dt);

    if (this.slamming) {
      if (p.stateT > 0.16) v.y = Math.max(-58, v.y - 190 * dt);
      p.sweepMove(dt);
      p.mover.clipVelocity(v);
      p.uprightPose();
      if (p.findGround(0.12, _hit)) {
        p.ground = _hit.surface;
        this.slamming = false;
        a.onHit();
        p.fx.ring(_t.copy(p.pos).setY(p.pos.y - STAND), UP, 5);
        p.fx.dust(_t, UP, 1.4);
        p.fx.shake(0.8);
        p.sfx.play('slam', { vol: 1 });
        p.change('ground', { impact: 40 });
        const g = p.state as unknown as { lock: number };
        g.lock = Math.max(g.lock, 0.3);
      } else if (p.stateT > 3 || p.inWater()) p.change('air');
      return;
    }

    const tp = a.target?.() ?? null;
    if (tp && !this.hit) {
      // Подлёт: скорость такая, чтобы оказаться у цели к моменту удара.
      _t.subVectors(tp, p.pos);
      if (!a.air) _t.y = 0;
      const d = _t.length();
      if (d > 0.01) this.face.set(_t.x, 0, _t.z).normalize();
      const left = Math.max(0.05, a.dur * a.hitAt - p.stateT);
      const want = clamp((d - a.reach) / left, -4, a.air ? 28 : 23);
      _t.multiplyScalar(want / Math.max(d, 0.01));
      const k = 1 - Math.exp(-22 * dt);
      v.x += (_t.x - v.x) * k;
      v.z += (_t.z - v.z) * k;
      if (a.air) v.y += (_t.y - v.y) * k;
    } else if (!a.carry) {
      const f = Math.exp(-(this.hit ? 9 : 6) * dt);
      v.x *= f;
      v.z *= f;
    }
    if (a.air) v.y -= GRAVITY * (tp && !this.hit ? 0 : 0.45) * dt;
    else v.y = 0;
    p.sweepMove(dt);
    p.mover.clipVelocity(v);
    // Упёрлись в киоск на пути к цели — скользим вдоль него, а не стоим.
    if (tp && !this.hit && p.mover.count > 0) {
      let nx = 0, nz = 0;
      for (let i = 0; i < p.mover.count; i++) {
        const n = p.mover.contacts[i].normal;
        if (n.y < 0.45) { nx += n.x; nz += n.z; }
      }
      if (nx * nx + nz * nz > 0.04) {
        const side = Math.sign(this.face.x * nz - this.face.z * nx) || 1;
        v.x += nz * side * 7;
        v.z -= nx * side * 7;
      }
    }
    if (!a.air) {
      // Бордюр на долю секунды не должен срывать замах.
      if (p.findGround(0.7, _hit)) {
        if (_hit.dist < 0.25) p.pos.y -= _hit.dist;
        p.ground = _hit.surface;
        this.ungrounded = 0;
      } else if ((this.ungrounded += dt) > 0.14) {
        p.change('air', { coyote: true });
        return;
      }
    }
    if (!this.hit && t >= a.hitAt) {
      this.hit = true;
      a.onHit();
      if (p.state !== this) return;
    }
    p.uprightPose();
    p.orientRate = 20;
    if (a.air && this.hit && p.findGround(0.06, _hit)) {
      p.change('ground', { impact: 6 });
      return;
    }
    if (t >= 1) p.change(!a.air || p.findGround(0.12, _hit) ? 'ground' : 'air');
  }
}
