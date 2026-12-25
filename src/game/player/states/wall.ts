import { Vector3 } from 'three';
import { clamp, damp, saturate, smoothstep, TAU } from '../../core/math';
import { strideLength } from '../../character/Poses';
import { makeHit, SOLID } from '../../physics/PhysicsWorld';
import { CLING, type Player, STAND, UP } from '../Player';
import { tryZip } from './ground';
import { PlayerState } from './PlayerState';

const _t = new Vector3();
const _f = new Vector3();
const _r = new Vector3();
const _a = new Vector3();
const _d = new Vector3();
const _q = new Vector3();
const _hit = makeHit();
const _end = new Vector3();

/** Переводит ввод в направление на поверхности: на стене «вперёд» — вверх, на потолке — по взгляду. */
function surfaceWish(p: Player, n: Vector3, out: Vector3): number {
  const F = p.view.forward, R = p.view.right;
  const look = -F.dot(n);
  _f.copy(F).addScaledVector(n, -F.dot(n));
  if (_f.lengthSq() > 1e-4) _f.normalize();
  _a.copy(UP).addScaledVector(n, -n.y);
  if (_a.lengthSq() > 0.05) {
    // Стена: чем прямее взгляд в неё, тем увереннее «вперёд» означает «вверх».
    _a.normalize();
    _f.y *= 0.4;
    _f.lerp(_a, smoothstep(0.1, 0.5, Math.abs(look))).normalize();
  }
  _r.copy(R).addScaledVector(n, -R.dot(n));
  if (_r.lengthSq() < 0.2) _r.crossVectors(_f, n);
  _r.normalize();
  out.set(0, 0, 0).addScaledVector(_f, p.input.moveY).addScaledVector(_r, p.input.moveX);
  out.addScaledVector(n, -out.dot(n));
  const m = Math.min(1, out.length());
  if (m > 0.02) out.normalize();
  return m;
}

abstract class SurfaceState extends PlayerState {
  /** Нормаль текущей поверхности и сглаженная для показа. */
  readonly n = new Vector3(0, 0, 1);
  protected nVis = new Vector3(0, 0, 1);
  /** Плавный обход внешнего угла. */
  private arc = { on: false, t: 0, dur: 0.2, a: new Vector3(), c: new Vector3(), b: new Vector3(), n: new Vector3(), dir: new Vector3() };
  protected headDir = new Vector3(0, 1, 0);

  /** Незавершённый обход угла не должен «доиграться» при следующем касании стены. */
  exit() {
    this.arc.on = false;
  }

  protected stickTo(n: Vector3) {
    this.n.copy(n).normalize();
  }

  /** Возвращает true, если шаг полностью обработан переходом через угол. */
  protected runArc(dt: number): boolean {
    const g = this.arc, p = this.p;
    if (!g.on) return false;
    g.t = Math.min(1, g.t + dt / g.dur);
    const e = g.t, i = 1 - e;
    p.pos.set(0, 0, 0).addScaledVector(g.a, i * i).addScaledVector(g.c, 2 * i * e).addScaledVector(g.b, e * e);
    this.nVis.lerp(g.n, saturate(e * 1.2)).normalize();
    if (g.t >= 1) {
      g.on = false;
      this.stickTo(g.n);
      p.phys.depenetrate(p.shapeCling, p.pos, SOLID);
    }
    return true;
  }

  /**
   * Движение по поверхности с прилипанием.
   * @returns 'ok' | 'lost' | 'left' (состояние уже сменилось)
   */
  protected crawlStep(dt: number, dir: Vector3, speed: number): 'ok' | 'lost' | 'left' {
    const p = this.p;
    _q.copy(p.pos);
    p.vel.copy(dir).multiplyScalar(speed);
    p.sweepMove(dt, p.shapeCling);
    // Внутренний угол: упёрлись в другую поверхность.
    for (let k = 0; k < p.mover.count; k++) {
      const c = p.mover.contacts[k];
      if (c.normal.dot(this.n) > 0.6 || c.normal.dot(dir) > -0.25 || speed < 0.2) continue;
      if (c.normal.y > 0.65) {
        p.pos.y += STAND - CLING + 0.05;
        p.phys.depenetrate(p.shape, p.pos, SOLID);
        p.vel.multiplyScalar(0.5).setY(0);
        p.yaw = Math.atan2(this.n.x, this.n.z);
        p.change(p.findGround(0.8, _hit) ? 'ground' : 'air');
        return 'left';
      }
      if (!c.surface.cling) continue;
      // Перенос направления движения на новую плоскость.
      const m = _t.copy(c.normal);
      const along = _a.copy(this.n);
      this.headDir.copy(along).addScaledVector(m, -along.dot(m)).normalize();
      this.stickTo(m);
      p.flags.add(m.y < -0.6 ? 'ceiling' : 'corner');
      break;
    }
    // Прижимаемся к поверхности.
    _d.copy(this.n).negate();
    if (p.phys.ray(p.pos, _d, CLING + 0.5, SOLID, _hit)) {
      if (!_hit.surface.cling) return 'lost';
      const gap = _hit.dist - CLING;
      p.pos.addScaledVector(this.n, clamp(-gap, -7 * dt, 7 * dt));
      if (_hit.normal.dot(this.n) > 0.2) this.stickTo(_hit.normal);
      return 'ok';
    }
    if (speed < 0.1) {
      // Опора пропала под телом (например, уехал транспорт).
      return p.stateT > 0.1 ? 'lost' : 'ok';
    }
    // Внешний угол: луч из-за кромки назад находит следующую грань.
    _a.copy(p.pos).addScaledVector(this.n, -(CLING + 0.2)).addScaledVector(dir, 0.12);
    _d.copy(dir).negate();
    if (p.phys.ray(_a, _d, 1.3, SOLID, _hit) && _hit.normal.dot(dir) > 0.5 && _hit.dist > 0.001) {
      if (_hit.normal.y > 0.65) {
        this.overTop(dir, speed);
        return 'left';
      }
      if (_hit.surface.cling) {
        const g = this.arc;
        g.on = true;
        g.t = 0;
        g.a.copy(p.pos);
        g.n.copy(_hit.normal);
        g.b.copy(_hit.point).addScaledVector(_hit.normal, CLING).addScaledVector(this.n, -0.35);
        g.c.copy(p.pos).addScaledVector(dir, CLING + 0.1);
        g.dur = clamp(0.95 / Math.max(2, speed), 0.07, 0.26);
        this.headDir.copy(this.n).negate();
        p.flags.add('corner');
        return 'ok';
      }
    }
    p.pos.copy(_q);
    p.vel.set(0, 0, 0);
    return 'lost';
  }

  /** Верхняя кромка достигнута. */
  protected abstract overTop(dir: Vector3, speed: number): void;

  protected mantleUp(carry: number): boolean {
    const p = this.p;
    _t.set(this.n.x, 0, this.n.z);
    if (_t.lengthSq() < 0.2) return false;
    _t.normalize();
    if (!p.findLedge(_t, 1.5, _end)) return false;
    p.change('mantle', { end: _end.clone(), n: _t.clone(), carry });
    return true;
  }
}

/** Ползание по стенам и потолкам, включая внутренние и внешние углы. */
export class CrawlState extends SurfaceState {
  readonly name = 'crawl' as const;
  move = 0;
  turn = 0;
  private stepT = 0;
  private cur = new Vector3();

  enter(a?: unknown) {
    const p = this.p;
    const o = a as { n: Vector3 };
    this.stickTo(o.n);
    this.nVis.copy(p.tUp);
    p.jumps = 1;
    p.chain = 0;
    p.diving = false;
    p.overlay = null;
    p.vel.set(0, 0, 0);
    this.cur.set(0, 0, 0);
    this.headDir.copy(UP).addScaledVector(this.n, -this.n.y);
    if (this.headDir.lengthSq() < 0.05) this.headDir.copy(p.view.flat).addScaledVector(this.n, -p.view.flat.dot(this.n));
    this.headDir.normalize();
    p.sfx.play('grab', { vol: 0.45 });
    p.flags.add('crawl');
  }

  frame() {
    const p = this.p, i = p.input;
    if (i.buffered('jump', 0.12)) {
      i.consume('jump');
      wallJump(p, this.n, null, 0);
      return;
    }
    if (i.pressed('dodge')) {
      p.vel.copy(this.n).multiplyScalar(2);
      p.change('air', { noWall: 0.4 });
      return;
    }
    if (i.pressed('webAlt') && tryZip(p)) return;
    p.readWebButtons();
    if (p.wantWeb) {
      p.vel.copy(this.n).multiplyScalar(7).addScaledVector(UP, this.n.y < -0.5 ? 0 : 6);
      p.sfx.play('jump', { vol: 0.6 });
      p.change('air', { noWall: 0.35, jumped: true });
      p.webDelay = 0.08;
    }
  }

  step(dt: number) {
    const p = this.p;
    if (!this.runArc(dt)) {
      const m = surfaceWish(p, this.n, _t);
      if (m > 0.3 && p.input.held('sprint')) {
        p.change('wallrun', { n: this.n.clone(), dir: _t.clone() });
        return;
      }
      this.cur.lerp(_t.multiplyScalar(m * 3.6), 1 - Math.exp(-11 * dt));
      this.cur.addScaledVector(this.n, -this.cur.dot(this.n));
      const sp = this.cur.length();
      if (sp > 0.05) {
        _t.copy(this.cur).multiplyScalar(1 / sp);
        const r = this.crawlStep(dt, _t.clone(), sp);
        if (r === 'left') return;
        if (sp > 0.6) {
          this.turn = damp(this.turn, clamp(_a.crossVectors(this.headDir, this.cur).dot(this.n) * 0.4, -1, 1), 6, dt);
          this.headDir.lerp(_r.copy(this.cur).normalize(), 1 - Math.exp(-5.5 * dt));
        }
      } else {
        const r = this.crawlStep(dt, UP, 0);
        if (r === 'left') return;
        if (r === 'lost') {
          p.change('air', { noWall: 0.2 });
          return;
        }
        this.turn = damp(this.turn, 0, 6, dt);
      }
      this.move = damp(this.move, saturate(sp / 2.4), 10, dt);
      p.phase += (TAU * sp * dt) / 1.25;
      this.stepT -= dt * sp;
      if (this.stepT < 0 && sp > 0.5) {
        this.stepT = 0.62;
        p.sfx.play('stepWall', { vol: 0.16, rate: 1.1 + Math.random() * 0.3 });
      }
      this.nVis.lerp(this.n, 1 - Math.exp(-11 * dt)).normalize();
    }
    this.headDir.addScaledVector(this.nVis, -this.headDir.dot(this.nVis));
    if (this.headDir.lengthSq() > 1e-3) this.headDir.normalize();
    p.tUp.copy(this.nVis);
    p.tFwd.copy(this.headDir);
    p.tOffset.set(0, 0, 0);
    p.tFoot = CLING;
    p.orientRate = 13;
    p.yaw = Math.atan2(-this.n.x || this.headDir.x, -this.n.z || this.headDir.z);
  }

  protected overTop() {
    if (!this.mantleUp(1.5)) {
      const p = this.p;
      p.vel.copy(UP).multiplyScalar(5).addScaledVector(this.n, -3);
      p.change('air', { noWall: 0.2 });
    }
  }
}

function wallJump(p: Player, n: Vector3, dir: Vector3 | null, speed: number) {
  const away = n.y < -0.5 ? 3 : 7.5;
  p.vel.copy(n).multiplyScalar(away);
  if (n.y > -0.5) p.vel.y += 9.5;
  if (dir) p.vel.addScaledVector(dir, speed * 0.62);
  if (p.wishMag > 0.3 && p.wish.dot(n) > -0.2) p.vel.addScaledVector(p.wish, 3.5);
  p.yaw = Math.atan2(p.vel.x, p.vel.z);
  p.flip('x', -1, 0.5);
  p.sfx.play('jump', { vol: 0.75 });
  p.fx.dust(_t.copy(p.pos).addScaledVector(n, -CLING), n, 0.3);
  p.flags.add('wallJump');
  p.change('air', { noWall: 0.28, jumped: true });
}

/** Бег по стене: вверх, вдоль и с огибанием углов. */
export class WallRunState extends SurfaceState {
  readonly name = 'wallrun' as const;
  readonly dir = new Vector3(0, 1, 0);
  speed = 10;
  private stepT = 0;

  enter(a?: unknown) {
    const p = this.p;
    const o = a as { n: Vector3; vy?: number; up?: boolean; dir?: Vector3 };
    this.stickTo(o.n);
    this.nVis.copy(p.tUp);
    // Входная скорость переносится на стену по касательной.
    _t.copy(p.vel).addScaledVector(this.n, -p.vel.dot(this.n));
    const into = Math.max(0, -p.vel.dot(this.n));
    if (o.dir) this.dir.copy(o.dir);
    else {
      _t.y += into * 0.8;
      if (o.up || _t.length() < 3) _t.addScaledVector(UP, 6);
      this.dir.copy(_t).normalize();
      if (this.dir.y < -0.25) this.dir.setY(0.1).normalize();
    }
    this.speed = clamp(Math.max(_t.length(), into * 0.85), 8.5, 24);
    p.jumps = 1;
    p.chain = 0;
    p.diving = false;
    p.overlay = null;
    p.sfx.play('stepWall', { vol: 0.5 });
    p.flags.add('wallrun');
  }

  frame() {
    const p = this.p, i = p.input;
    if (i.buffered('jump', 0.12)) {
      i.consume('jump');
      wallJump(p, this.n, this.dir, this.speed);
      return;
    }
    if (i.pressed('dodge')) {
      p.vel.copy(this.n).multiplyScalar(3).addScaledVector(this.dir, this.speed * 0.5);
      p.change('air', { noWall: 0.4 });
      return;
    }
    if (i.pressed('webAlt') && tryZip(p)) return;
    p.readWebButtons();
    if (p.wantWeb) {
      p.vel.copy(this.n).multiplyScalar(6).addScaledVector(this.dir, this.speed * 0.8).addScaledVector(UP, 4);
      p.change('air', { noWall: 0.35, jumped: true });
      p.webDelay = 0.06;
      return;
    }
    if (!i.held('sprint') && p.stateT > 0.12) p.change('crawl', { n: this.n.clone() });
  }

  step(dt: number) {
    const p = this.p;
    if (!this.runArc(dt)) {
      const m = surfaceWish(p, this.n, _t);
      if (m > 0.2) this.dir.lerp(_t, 1 - Math.exp(-5.5 * dt));
      this.dir.addScaledVector(this.n, -this.dir.dot(this.n));
      if (this.dir.lengthSq() < 1e-4) this.dir.copy(UP).addScaledVector(this.n, -this.n.y);
      this.dir.normalize();
      const goal = m > 0.2 ? 13.2 : 3;
      this.speed = this.speed > goal ? Math.max(goal, this.speed - (m > 0.2 ? 5 : 18) * dt) : Math.min(goal, this.speed + 24 * dt);
      if (this.speed < 3.5 && m < 0.2) {
        p.change('crawl', { n: this.n.clone() });
        return;
      }
      const keep = _d.copy(this.dir).clone();
      const before = this.n.clone();
      const r = this.crawlStep(dt, keep, this.speed);
      if (r === 'left') return;
      if (before.dot(this.n) < 0.7) {
        // Вбежали в угол: направление разворачивается на новую стену.
        this.dir.copy(keep).addScaledVector(this.n, -keep.dot(this.n));
        if (this.dir.length() < 0.35) this.dir.copy(before);
        this.dir.normalize();
      }
      if (r === 'lost') {
        // Стена кончилась — вылет по инерции.
        p.vel.copy(keep).multiplyScalar(this.speed).addScaledVector(this.n, 1.5).addScaledVector(UP, 2.5);
        p.change('air', { noWall: 0.15 });
        return;
      }
      p.phase += (TAU * this.speed * dt) / strideLength(this.speed);
      this.stepT -= this.speed * dt;
      if (this.stepT < 0) {
        this.stepT = strideLength(this.speed) / 2;
        p.sfx.play('stepWall', { vol: 0.34, rate: 0.95 + Math.random() * 0.2 });
      }
      this.nVis.lerp(this.n, 1 - Math.exp(-13 * dt)).normalize();
    } else {
      this.dir.copy(this.headDir);
    }
    // Вверх бежит перпендикулярно стене, вдоль — с наклоном от неё.
    const side = 1 - Math.abs(this.dir.y);
    p.tUp.copy(this.nVis).addScaledVector(UP, 0.62 * side * (this.n.y < -0.5 ? 0 : 1)).normalize();
    p.tFwd.copy(this.dir);
    p.tFoot = STAND;
    p.tOffset.copy(this.nVis).multiplyScalar(-CLING).addScaledVector(p.tUp, STAND);
    p.orientRate = 14;
    p.yaw = Math.atan2(this.dir.x - this.n.x * 0.2, this.dir.z - this.n.z * 0.2);
  }

  protected overTop(dir: Vector3, speed: number) {
    const p = this.p;
    if (dir.y > 0.6) {
      // Кромка на полном ходу: вылет вверх и вперёд через парапет.
      p.pos.addScaledVector(UP, 0.35);
      p.vel.copy(UP).multiplyScalar(clamp(speed * 0.72, 7.5, 13)).addScaledVector(this.n, -4.6);
      p.yaw = Math.atan2(-this.n.x, -this.n.z);
      p.flip('x', 1, 0.62);
      p.sfx.play('flip', { vol: 0.5 });
      p.change('air', { noWall: 0.25, jumped: true });
      return;
    }
    if (!this.mantleUp(4)) p.change('air', { noWall: 0.2 });
  }
}
