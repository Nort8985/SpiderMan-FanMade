import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, damp, DEG, saturate, smoothstep, wrapAngle } from '../core/math';
import type { Player } from '../player/Player';
import type { AttackState } from '../player/states/attack';
import type { SwingState } from '../player/states/web';
import type { CrawlState } from '../player/states/wall';
import type { HeroModel } from './HeroModel';
import {
  applyCrawl, CLIPS, poseDive, poseFall, poseGuard, poseIdle, poseLocomotion, posePerch, poseSwim, poseSwing, poseTuck, poseZip,
} from './Poses';
import { BI, BONE_COUNT, Pose } from './Rig';

const UPPER = new Set([BI.spine, BI.chest, BI.neck, BI.head, BI.clL, BI.uaL, BI.faL, BI.hdL, BI.clR, BI.uaR, BI.faR, BI.hdR]);
/** Длительность перехода в состояние, с. */
const BLEND: Record<string, number> = { ground: 0.16, air: 0.18, swing: 0.17, zip: 0.12, wallrun: 0.14, crawl: 0.18, mantle: 0.08, vault: 0.08, roll: 0.09, attack: 0.05, swim: 0.2, stun: 0.05, down: 0.25 };

const _m = new Matrix4();
const _a = new Vector3();
const _b = new Vector3();
const _q = new Quaternion();
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** Превращает состояние физики в позу: выбор клипа, плавные переходы, ИК рук к нитям, взгляд. */
export class HeroAnimator {
  /** Рядом враги — боевая стойка вместо расслабленной. */
  guard = false;
  private cur = new Pose();
  private tgt = new Pose();
  private from = new Pose();
  private tmp = new Pose();
  private key = '';
  private t = 1;
  private dur = 0.15;
  private time = 0;
  private drop = 0;
  private look = 0;
  private lookP = 0;
  private armL = 0;
  private armR = 0;
  private model: HeroModel;
  private p: Player;

  constructor(model: HeroModel, p: Player) {
    this.model = model;
    this.p = p;
    poseIdle(this.cur, 0);
  }

  private sample(out: Pose, dt: number) {
    const { p, tmp, time } = this;
    const s = p.state.name, rig = this.model.rig;
    const hs = Math.hypot(p.vel.x, p.vel.z);
    switch (s) {
      case 'ground': {
        if (p.perched) {
          posePerch(out, time);
          break;
        }
        if (this.guard && hs < 1.2) poseGuard(tmp, time);
        else poseIdle(tmp, time);
        if (hs < 0.15) out.copy(tmp);
        else {
          poseLocomotion(out, p.phase, hs);
          const k = smoothstep(0.15, 1.3, hs);
          if (k < 1) out.mix(tmp, out, k);
        }
        break;
      }
      case 'air': {
        if (p.diving) {
          poseDive(out, time);
          break;
        }
        CLIPS.jump.sample(out, 1);
        poseFall(tmp, time, saturate((-p.vel.y - 4) / 30));
        out.mix(out, tmp, smoothstep(5, -7, p.vel.y));
        break;
      }
      case 'swing': {
        const st = p.state as SwingState;
        poseSwing(out, st.arc, time, st.hand, saturate(p.web.rope.tension / 70));
        break;
      }
      case 'zip':
        poseZip(out, time);
        break;
      case 'wallrun':
        poseLocomotion(out, p.phase, clamp((p.state as unknown as { speed: number }).speed, 7, 13));
        break;
      case 'crawl': {
        const st = p.state as CrawlState;
        applyCrawl(rig, tmp, p.phase, st.move, st.turn);
        for (let i = 0; i < BONE_COUNT; i++) out.q[i].copy(rig.q[i]);
        out.hip.copy(rig.hip);
        break;
      }
      case 'mantle':
      case 'vault':
        CLIPS[s].sample(out, p.stateT / (p.state as unknown as { dur: number }).dur);
        break;
      case 'roll':
        poseTuck(out, 1);
        break;
      case 'attack': {
        const st = p.state as AttackState;
        if (st.slamming) CLIPS.slam.sample(out, Math.min(1, p.stateT / 0.3));
        else CLIPS[st.args.clip].sample(out, st.progress);
        break;
      }
      case 'swim':
        poseSwim(out, time, saturate(hs / 4));
        break;
      case 'stun':
        CLIPS.hit.sample(out, Math.min(1, p.stateT / 0.34));
        break;
      default:
        CLIPS.getUp.sample(out, 0);
        out.hip.y = -0.8;
        out.set('hips', -84, 0, 0).set('head', 10, 24, 0).set('uaL', 10, 0, 62).set('uaR', 24, 0, -48);
    }
    // Сальто поверх полётных поз группирует тело.
    if (p.spin.t < 1 && s !== 'roll' && s !== 'attack') {
      poseTuck(tmp, p.spin.axis === 'y' ? 0.5 : 1);
      out.mix(out, tmp, Math.sin(Math.PI * Math.min(1, p.spin.t * 1.05)) * (p.spin.axis === 'y' ? 0.5 : 0.94));
    }
    void dt;
  }

  update(dt: number, camYaw: number, camPitch: number) {
    const { p, model } = this;
    const rig = model.rig;
    this.time += dt;
    const s = p.state.name;
    const key = s === 'attack' ? 'attack' + (p.state as AttackState).args.clip + p.stateT.toFixed(0) : s + (p.diving ? 'D' : '') + (p.perched ? 'P' : '');
    if (key !== this.key) {
      this.from.copy(this.cur);
      this.t = 0;
      this.dur = p.diving ? 0.3 : BLEND[s] ?? 0.15;
      this.key = key;
    }
    this.sample(this.tgt, dt);
    if (p.overlay) {
      const { clip, t, upper } = p.overlay;
      CLIPS[clip].sample(this.tmp, t);
      const w = Math.min(1, t * 9) * smoothstep(1, 0.72, t);
      if (upper) {
        for (const i of UPPER) this.tgt.q[i].slerp(this.tmp.q[i], w);
      } else this.tgt.mix(this.tgt, this.tmp, w);
    }
    this.t = Math.min(1, this.t + dt / this.dur);
    const k = this.t * this.t * (3 - 2 * this.t);
    if (k < 1) this.cur.mix(this.from, this.tgt, k);
    else this.cur.copy(this.tgt);
    rig.apply(this.cur);

    // Корень модели: положение, ориентация и сальто.
    this.drop = damp(this.drop, s === 'roll' ? 0.4 : 0, 18, dt);
    model.root.position.copy(p.pos).add(p.offset);
    model.root.quaternion.copy(p.quat);
    model.pivot.position.set(0, -this.drop, 0);
    model.pivot.quaternion.setFromAxisAngle(p.spin.axis === 'x' ? X : p.spin.axis === 'y' ? Y : Z, p.spin.angle);
    model.setFootOffset(p.foot);
    model.root.updateWorldMatrix(false, false);
    model.pivot.updateWorldMatrix(false, false);
    rig.root.updateWorldMatrix(false, false);

    // Взгляд следует за камерой.
    const free = s === 'ground' || s === 'air' || s === 'swing';
    const rel = wrapAngle(camYaw - p.yaw);
    const ly = free && Math.abs(rel) < 2.2 && !p.overlay ? clamp(rel, -1, 1) : 0;
    this.look = damp(this.look, ly, 7, dt);
    this.lookP = damp(this.lookP, free ? clamp(-camPitch, -0.5, 0.5) * 0.5 : 0, 7, dt);
    if (Math.abs(this.look) + Math.abs(this.lookP) > 0.01) {
      _q.setFromAxisAngle(Y, this.look * 0.32);
      rig.q[BI.neck].premultiply(_q);
      _q.setFromAxisAngle(Y, this.look * 0.4);
      rig.q[BI.head].premultiply(_q);
      _q.setFromAxisAngle(X, this.lookP);
      rig.q[BI.head].multiply(_q);
      rig.fk();
    }

    // Руки тянутся к точкам крепления своих нитей.
    const wantL = p.web.targetOf('L'), wantR = p.web.targetOf('R');
    this.armL = damp(this.armL, wantL ? 1 : 0, wantL ? 22 : 12, dt);
    this.armR = damp(this.armR, wantR ? 1 : 0, wantR ? 22 : 12, dt);
    if (wantL || wantR) {
      _m.copy(rig.root.matrixWorld).invert();
      this.reach(BI.uaL, wantL, this.armL);
      this.reach(BI.uaR, wantR, this.armR);
    }

    const fight = s === 'attack' || (this.guard && s === 'ground');
    model.setFist('L', fight || !!wantL);
    model.setFist('R', fight || !!wantR);
    model.setHurt(p.hurtFlash * 0.8);
    rig.commit();
    model.root.updateMatrixWorld(true);
  }

  private reach(upper: number, target: Vector3 | null, w: number) {
    if (!target || w < 0.02) return;
    const rig = this.model.rig;
    _a.copy(target).applyMatrix4(_m).sub(rig.wp[upper]).normalize();
    rig.q[upper + 1].slerp(_q.setFromAxisAngle(X, -9 * DEG), w * 0.85);
    _b.copy(_a);
    rig.aim(upper, _b, w * 0.96);
  }
}
