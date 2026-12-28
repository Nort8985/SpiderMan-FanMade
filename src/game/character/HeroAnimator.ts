import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, damp, DEG, saturate, smoothstep, wrapAngle } from '../core/math';
import type { Player } from '../player/Player';
import type { AttackState } from '../player/states/attack';
import type { SwingState } from '../player/states/web';
import type { CrawlState } from '../player/states/wall';
import type { HeroModel } from './HeroModel';
import {
  CLIPS, poseDive, posePerch, poseSeated, poseSwim, poseSwing, poseTuck, poseZip,
} from './Poses';
import { attackRotation, poseFightIdle, poseGlide, poseReady, poseRoll, poseStride, sampleAction } from './HeroMotion';
import { MotionSample } from './MotionClip';
import { MOTIONS } from './motions';
import { BI, Pose } from './Rig';

const UPPER = new Set([BI.spine, BI.chest, BI.neck, BI.head, BI.clL, BI.uaL, BI.faL, BI.hdL, BI.clR, BI.uaR, BI.faR, BI.hdR]);
/** Длительность перехода в состояние, с. */
const BLEND: Record<string, number> = { ground: 0.16, air: 0.18, swing: 0.17, zip: 0.12, wallrun: 0.14, crawl: 0.18, mantle: 0.08, vault: 0.08, roll: 0.09, attack: 0.05, swim: 0.2, stun: 0.05, down: 0.25 };

const _m = new Matrix4();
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
  private previousStateT = 0;
  private spinSource?: Player['spin'];
  private spinMove?: AttackState['args'];
  private previousYaw = 0;
  private turn = 0;
  private guardWeight = 0;
  private swimPhase = 0;
  private readonly crawl = new MotionSample();
  private crawlT = 0;
  private crawlGripL = 0;
  private crawlGripR = 0;
  private gripL = 0;
  private gripR = 0;
  private shot = 0;
  private readonly dirL = new Vector3();
  private readonly dirR = new Vector3();
  private armL = 0;
  private armR = 0;
  private model: HeroModel;
  private p: Player;

  constructor(model: HeroModel, p: Player) {
    this.model = model;
    this.p = p;
    this.previousYaw = p.yaw;
    poseReady(this.cur, 0);
  }

  private sample(out: Pose, dt: number) {
    const { p, tmp, time } = this;
    const s = p.state.name;
    const hs = Math.hypot(p.vel.x, p.vel.z);
    switch (s) {
      case 'ground': {
        if (p.seated) {
          poseSeated(out, time);
          break;
        }
        if (p.perched) {
          posePerch(out, time);
          break;
        }
        poseReady(out, time);
        if (this.guardWeight > 0.001) {
          poseFightIdle(tmp, time);
          out.mix(out, tmp, this.guardWeight);
        }
        if (hs > 0.08) {
          poseStride(tmp, p.phase, hs);
          out.mix(out, tmp, smoothstep(0.08, 1.45, hs));
        }
        out.add('spine', 0, 6 * this.turn, -8 * this.turn).add('chest', 0, 9 * this.turn, -4 * this.turn);
        out.add('head', 0, 5 * this.turn, 5 * this.turn);
        break;
      }
      case 'air': {
        if (p.diving) {
          poseDive(out, time);
          break;
        }
        CLIPS.jump.sample(out, 1);
        poseGlide(tmp, time, saturate((-p.vel.y - 4) / 30));
        out.mix(out, tmp, smoothstep(6, -7, p.vel.y));
        out.add('chest', 0, 12 * this.turn, -14 * this.turn).add('hips', 0, -7 * this.turn, -5 * this.turn);
        break;
      }
      case 'swing': {
        const st = p.state as SwingState;
        poseSwing(out, st.arc, time, st.hand, saturate(p.web.rope.tension / 70));
        break;
      }
      case 'zip':
        poseZip(out, p.stateT);
        break;
      case 'wallrun':
        poseStride(out, p.phase, clamp(p.speed, 6, 14), 1);
        out.add('chest', 2, this.turn * 12, -this.turn * 10).add('head', -12);
        break;
      case 'crawl': {
        // Поза лазания собрана в редакторе анимаций: цикл идёт по времени из файла
        // (1 с), поэтому часы клипа не зависят от пройденного пути. Стоя на стене
        // герой замирает в текущем кадре, а не шагает на месте.
        const st = p.state as CrawlState;
        const clip = MOTIONS.crawl;
        const seconds = clip.durationMs / 1000;
        this.crawlT = (this.crawlT + dt * saturate(st.move)) % seconds;
        this.crawl.sample(clip, this.crawlT / seconds);
        out.copy(this.crawl.pose);
        this.crawlGripL = this.crawl.hands[0] / 100;
        this.crawlGripR = this.crawl.hands[1] / 100;
        break;
      }
      case 'mantle':
      case 'vault':
        sampleAction(out, s, p.stateT / (p.state as unknown as { dur: number }).dur);
        break;
      case 'roll':
        poseRoll(out, p.spin.t);
        break;
      case 'attack': {
        const st = p.state as AttackState;
        if (st.slamming) sampleAction(out, 'slam', p.stateT / 0.3);
        else sampleAction(out, st.args.clip, st.progress, st.args.hitAt);
        break;
      }
      case 'swim':
        this.swimPhase += dt * (2.4 + 4.6 * saturate(hs / 4));
        poseSwim(out, this.swimPhase, saturate(hs / 4));
        break;
      case 'stun':
        sampleAction(out, 'hit', p.stateT / 0.32);
        break;
      default:
        CLIPS.getUp.sample(out, 0);
        out.hip.y = -0.81 + 0.004 * Math.sin(time * 2);
        out.set('hips', -86, 0, 0).set('spine', 2).set('head', 10, 30, 0);
        out.set('uaL', 3, 0, 62).set('faL', -9).set('uaR', 6, 0, -45).set('faR', -17);
        out.set('thL', -9, 0, 14).set('knL', 11).set('thR', -24, 0, -23).set('knR', 38);
    }
    // Сальто поверх полётных поз группирует тело.
    if (p.spin.t < 1 && s !== 'roll' && s !== 'attack') {
      poseTuck(tmp, p.spin.axis === 'y' ? 0.5 : 1);
      out.mix(out, tmp, Math.sin(Math.PI * Math.min(1, p.spin.t * 1.05)) * (p.spin.axis === 'y' ? 0.5 : 0.94));
    }
  }

  update(dt: number, camYaw: number, camPitch: number) {
    const { p, model } = this;
    const rig = model.rig;
    this.time += dt;
    const s = p.state.name;
    const yawRate = dt > 0 ? wrapAngle(p.yaw - this.previousYaw) / dt : 0;
    this.previousYaw = p.yaw;
    this.turn = damp(this.turn, clamp(yawRate / 5, -1, 1) * smoothstep(0.5, 6, p.speed), 9, dt);
    this.guardWeight = damp(this.guardWeight, this.guard ? 1 : 0, 10, dt);
    // Смена комбо, включая повтор того же удара. Длинный клип не перезапускается на 0.5 с.
    const key = s === 'attack' ? 'attack:' + (p.state as AttackState).args.clip : s + (p.diving ? 'D' : '') + (p.perched ? 'P' : '') + (p.seated ? 'S' : '');
    const restart = p.stateT < this.previousStateT;
    this.previousStateT = p.stateT;
    if (key !== this.key || restart) {
      this.from.copy(this.cur);
      this.t = 0;
      const landing = p.overlay?.clip === 'landHero' || p.overlay?.clip === 'landSoft';
      this.dur = landing ? 0.065 : p.diving ? 0.22 : BLEND[s] ?? 0.15;
      this.key = key;
    }
    this.sample(this.tgt, dt);
    if (p.overlay) {
      const { clip, t, upper } = p.overlay;
      sampleAction(this.tmp, clip, t);
      const w = smoothstep(0, 0.1, t) * smoothstep(1, 0.75, t);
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
    const rollDrop = 0.29 + 0.18 * Math.sin(Math.PI * p.spin.t);
    this.drop = damp(this.drop, s === 'roll' ? rollDrop : 0, 24, dt);
    model.root.position.copy(p.pos).add(p.offset).add(p.seat);
    model.root.quaternion.copy(p.quat);
    model.pivot.position.set(0, -this.drop, 0);
    // Если комбо прервали, заканчиваем тот же поворот, а не переходим на другую кривую.
    if (this.spinSource !== p.spin) {
      this.spinSource = p.spin;
      this.spinMove = s === 'attack' && p.spin.axis === 'y' ? (p.state as AttackState).args : undefined;
    }
    const move = this.spinMove;
    const angle = move?.spinY ? attackRotation(move.clip, p.spin.t * 0.8, move.hitAt, move.spinY) : p.spin.angle;
    model.pivot.quaternion.setFromAxisAngle(p.spin.axis === 'x' ? X : p.spin.axis === 'y' ? Y : Z, angle);
    model.setFootOffset(p.foot);
    model.root.updateWorldMatrix(false, false);
    model.pivot.updateWorldMatrix(false, false);
    rig.root.updateWorldMatrix(false, false);

    // Взгляд следует за камерой.
    const free = (s === 'ground' || s === 'air' || s === 'swing') && !p.seated;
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
    if (this.armL > 0.01 || this.armR > 0.01) {
      _m.copy(rig.root.matrixWorld).invert();
      this.reach(BI.uaL, wantL, this.dirL, this.armL);
      this.reach(BI.uaR, wantR, this.dirR, this.armR);
    }

    const fight = s === 'attack' || (this.guard && s === 'ground' && !p.perched && !p.seated);
    const rest = s === 'ground' && !p.perched && !p.seated ? 0.17 + 0.38 * smoothstep(1, 8, p.speed) : 0;
    // На стене хват кистей берётся из клипа лазания (в файле редактора — проценты).
    const restL = s === 'crawl' ? this.crawlGripL : rest;
    const restR = s === 'crawl' ? this.crawlGripR : rest;
    const shooting = p.overlay?.clip === 'webShotR' && p.overlay.t < 0.7;
    this.shot = damp(this.shot, shooting ? 1 : 0, 35, dt);
    this.gripL = damp(this.gripL, fight || wantL ? 1 : restL, 27, dt);
    this.gripR = damp(this.gripR, fight || wantR ? 1 : restR, 27, dt);
    model.setGrip('L', this.gripL);
    model.setGrip('R', this.gripR, this.shot);
    model.setHurt(p.hurtFlash * 0.8);
    rig.commit();
    model.root.updateMatrixWorld(true);
  }

  private reach(upper: number, target: Vector3 | null, last: Vector3, w: number) {
    if (w < 0.01) return;
    const rig = this.model.rig;
    if (target) last.copy(target).applyMatrix4(_m).sub(rig.wp[upper]).normalize();
    if (!last.lengthSq()) return;
    rig.q[upper + 1].slerp(_q.setFromAxisAngle(X, -9 * DEG), w * 0.85);
    rig.aim(upper, last, w * 0.96);
  }
}
