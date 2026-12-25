import { Vector3 } from 'three';
import { clamp, damp, saturate, smoothstep } from '../../core/math';
import { makeHit, SOLID } from '../../physics/PhysicsWorld';
import type { Hand } from '../../websystem/AnchorFinder';
import { CLING, DOWN, GRAVITY, STAND, UP } from '../Player';
import { PlayerState } from './PlayerState';

const _t = new Vector3();
const _n = new Vector3();
const _r = new Vector3();
const _hit = makeHit();

/** Физический маятник: гравитация + упругий канат + усилия героя по касательной. */
export class SwingState extends PlayerState {
  readonly name = 'swing' as const;
  hand: Hand = 'R';
  /** Положение на дуге: -1 спуск, 0 низ, +1 взлёт. */
  arc = 0;
  private anchor = new Vector3();
  private normal = new Vector3();
  private heading = new Vector3(0, 0, 1);
  private groundY = 0;
  private groundT = 0;
  private roll = 0;
  private creak = 0;
  private bottomed = false;
  private autoReel = 0;
  private wallT = 0;

  prepare(hand: Hand, anchor: Vector3, normal: Vector3, heading: Vector3) {
    this.hand = hand;
    this.anchor.copy(anchor);
    this.normal.copy(normal);
    this.heading.copy(heading);
  }

  enter() {
    const p = this.p, assist = p.settings.controls.swingAssist;
    const hs = Math.hypot(p.vel.x, p.vel.z);
    // Курс: направление намерения, если почти нет скорости, иначе — сама скорость.
    if (hs > 7) {
      _t.set(p.vel.x / hs, 0, p.vel.z / hs);
      this.heading.lerp(_t, 0.6).normalize();
    }
    // Помощь в полёте: точка подвеса смещается к оси движения, чтобы не тянуло в стену.
    _r.set(-this.heading.z, 0, this.heading.x);
    _t.subVectors(this.anchor, p.pos);
    const lat = _t.dot(_r);
    const pivot = _n.copy(this.anchor).addScaledVector(_r, -lat * assist * 0.92);
    p.web.rope.attach(this.anchor, pivot, this.normal, p.pos);
    this.groundT = 0;
    this.bottomed = false;
    this.autoReel = 0;
    this.wallT = 0;
    p.chain++;
    p.jumps = 1;
    p.diving = false;
    p.overlay = null;
    p.flags.add('swing');
    p.events.emit('webAttach', { hand: this.hand });
  }

  exit() {
    const p = this.p;
    p.web.rope.release();
    p.web.releaseHand(this.hand, p.vel);
  }

  private letGo(boost: boolean, jump = false) {
    const p = this.p;
    const hs = Math.hypot(p.vel.x, p.vel.z);
    p.change('air', { noWall: 0.1 });
    p.sfx.play('release', { vol: 0.5 });
    if (boost) p.flags.add('release');
    if (jump) {
      p.addBoost(_t.set(0, 7.5, 0).addScaledVector(p.vel, hs > 1 ? 1.5 / hs : 0), 0.12);
      p.flip('x', p.vel.y > 6 ? -1 : 1, 0.6);
      p.sfx.play('flip', { vol: 0.5 });
    } else if (boost) {
      // Отпустил на взлёте — плавная прибавка вместо рывка.
      p.addBoost(_t.set((p.vel.x / hs) * 3.2, 3.4, (p.vel.z / hs) * 3.2), 0.2);
      if (p.vel.y > 12 && Math.random() < 0.55) p.flip(Math.random() < 0.7 ? 'x' : 'y', Math.random() < 0.6 ? 1 : -1, 0.72);
    }
    p.events.emit('webRelease', { boost });
  }

  frame(dt: number) {
    const p = this.p, i = p.input;
    const hs = Math.hypot(p.vel.x, p.vel.z);
    const good = p.vel.y > 2.5 && hs > 8;
    if (!p.webHeld()) {
      this.letGo(good);
      return;
    }
    if (i.buffered('jump', 0.1)) {
      i.consume('jump');
      this.letGo(good, true);
      return;
    }
    if (i.pressed('attack') && p.onAttack?.()) return;
    if (i.pressed('dodge')) {
      this.letGo(false);
      return;
    }
    // Автоцепочка: сама отпускает у верхней точки и ищет следующую опору.
    if (p.settings.controls.autoChain && this.arc > 0.6 && p.vel.y > -3 && p.vel.y < 9 && p.stateT > 0.5 && this.bottomed) {
      this.letGo(good);
      p.webDelay = 0.3;
      return;
    }
    const rope = p.web.rope;
    // Подтягивание к точке крепления: плавный набор скорости намотки.
    const pull = i.held('webAlt');
    rope.reel = damp(rope.reel, pull ? 24 : 0, pull ? 3.2 : 9, dt);
    if (pull) p.flags.add('reel');
    const dist = p.pos.distanceTo(rope.pivot);
    if (pull && dist < 5) {
      // Последние метры — подлёт прямо к реальной точке и захват стены.
      p.change('zip', { kind: 'wall', point: this.anchor.clone(), normal: this.normal.clone(), keep: this.hand });
      return;
    }
    // Скрип натянутой нити.
    this.creak -= dt;
    if (rope.tension > 44 && this.creak <= 0) {
      this.creak = 0.9;
      p.sfx.play('swing', { vol: clamp(rope.tension / 130, 0.15, 0.6), rate: 0.85 + hs * 0.008 });
    }
  }

  step(dt: number) {
    const p = this.p, rope = p.web.rope, v = p.vel;
    const assist = p.settings.controls.swingAssist;
    v.y -= GRAVITY * 0.98 * dt;

    const hs = Math.hypot(v.x, v.z);
    if (hs > 2) _t.set(v.x / hs, 0, v.z / hs);
    else _t.copy(this.heading);
    const speed = v.length();

    // Раскачка: усилие вдоль касательной, слабеет к предельной скорости.
    if (p.wishMag > 0.1) {
      const fwd = p.wish.dot(_t);
      _n.subVectors(rope.pivot, p.pos).normalize();
      _r.copy(v).addScaledVector(_n, -v.dot(_n));
      const vt = _r.length();
      if (vt > 1) {
        _r.multiplyScalar(1 / vt);
        const cap = 47 * p.mods.swing;
        const pump = fwd > 0 ? 12.5 * p.mods.swing * fwd * Math.max(0, 1 - speed / cap) : 9 * fwd;
        v.addScaledVector(_r, pump * p.wishMag * dt);
      } else v.addScaledVector(p.wish, 8 * dt);
      // Поворот: вектор скорости вращается вокруг вертикали, модуль сохраняется.
      const cr = v.z * p.wish.x - v.x * p.wish.z;
      const a = clamp(hs > 0.5 ? cr / hs : 0, -1, 1) * 1.5 * p.wishMag * dt;
      const c = Math.cos(a), s = Math.sin(a), vx = v.x, vz = v.z;
      v.x = vx * c + vz * s;
      v.z = -vx * s + vz * c;
      this.heading.lerp(_t, 1 - Math.exp(-2 * dt)).normalize();
    }

    p.laneAssist(dt, 1.25);

    // Чувство стены: скользящий подлёт к фасаду мягко отводится в сторону.
    if (assist > 0.05 && speed > 9) {
      _r.copy(v).multiplyScalar(1 / speed);
      const look = speed * 0.55 + 2;
      if (p.phys.ray(p.pos, _r, look, SOLID, _hit) && Math.abs(_hit.normal.y) < 0.4) {
        const into = -_hit.normal.dot(_r);
        if (into < 0.86) v.addScaledVector(_hit.normal, assist * 30 * into * (1 - _hit.dist / look) * dt);
      }
    }

    // Дуга не должна чиркать по земле: лишняя длина выбирается плавно.
    this.groundT -= dt;
    if (this.groundT <= 0) {
      this.groundT = 0.08;
      _r.copy(p.pos).addScaledVector(v, 0.35);
      _r.y = Math.max(p.pos.y, 1);
      let gy = -2.4;
      if (p.phys.ray(_r, DOWN, 90, SOLID, _hit) && _hit.normal.y > 0.5) gy = _hit.point.y;
      _r.set(rope.pivot.x, p.pos.y + 0.5, rope.pivot.z);
      if (p.phys.ray(_r, DOWN, 90, SOLID, _hit) && _hit.normal.y > 0.5) gy = Math.max(gy, _hit.point.y);
      this.groundY = gy;
    }
    const lmax = Math.max(5, rope.pivot.y - this.groundY - 2.6 - STAND);
    const over = rope.length - lmax;
    const auto = over > 0 && this.arc < 0.25 ? clamp(over * 4, 0.5, 15) : 0;
    this.autoReel += clamp(auto - this.autoReel, -70 * dt, 42 * dt);
    const pulled = rope.reel;
    rope.reel = Math.max(rope.reel, this.autoReel);
    rope.solve(p.pos, v, dt, p.stateT < 0.6 ? 0.62 * assist : 0);
    rope.reel = pulled;

    // Сопротивление воздуха.
    v.multiplyScalar(1 - (0.012 + speed * 0.0007) * dt);

    p.sweepMove(dt);
    for (let k = 0; k < p.mover.count; k++) {
      const c = p.mover.contacts[k];
      if (c.normal.y > 0.55) {
        // Коснулся земли на скорости — перешёл на бег.
        const impact = -v.y;
        p.ground = c.surface;
        v.y = 0;
        p.change('ground', { impact: Math.min(impact, 20) });
        return;
      }
      const into = -v.dot(c.normal);
      if (into > 1 && Math.abs(c.normal.y) < 0.35 && c.surface.cling) {
        if (p.input.held('sprint') && into > 3) {
          _n.set(c.normal.x, 0, c.normal.z).normalize();
          p.change('wallrun', { n: _n.clone(), vy: v.y });
          return;
        }
        this.wallT += dt * 3;
        // Отталкивается ногами от фасада.
        v.addScaledVector(c.normal, into + Math.min(4, into * 0.3));
        if (into > 5) {
          p.sfx.play('stepWall', { vol: 0.6 });
          p.fx.dust(c.point, c.normal, 0.3);
        }
      }
    }
    p.mover.clipVelocity(v);
    if (p.mover.count > 0) this.wallT += dt;
    else this.wallT = Math.max(0, this.wallT - dt * 0.5);
    // Трётся о стену без хода — прилипает к ней.
    if (this.wallT > 0.3 && p.speed < 8 && p.mover.count > 0) {
      const c = p.mover.contacts[0];
      if (Math.abs(c.normal.y) < 0.3 && c.surface.cling && p.wishMag > 0.2 && p.wish.dot(c.normal) < -0.15) {
        p.change('crawl', { n: _n.set(c.normal.x, 0, c.normal.z).normalize().clone() });
        return;
      }
    }
    if (p.inWater()) {
      p.change('swim', { impact: -v.y });
      return;
    }

    // Положение на дуге для анимации и автоцепочки.
    _r.subVectors(p.pos, rope.pivot);
    const L = Math.max(1, _r.length());
    this.arc = clamp((_r.dot(hs > 2 ? _t : this.heading) / L) * 1.5, -1, 1);
    if (this.arc > -0.12) this.bottomed = true;

    // Ориентация: голова к точке подвеса, корпус по ходу движения, крен в поворот.
    _n.subVectors(rope.anchor, p.pos).normalize();
    p.tUp.copy(UP).lerp(_n, 0.72 * saturate(p.stateT * 6)).normalize();
    this.roll = damp(this.roll, p.wishMag > 0.1 ? clamp((v.z * p.wish.x - v.x * p.wish.z) / Math.max(1, hs), -1, 1) : 0, 4, dt);
    if (hs > 1.5) {
      p.faceYaw(v, 8, dt);
      _r.set(-_t.z, 0, _t.x);
      p.tUp.addScaledVector(_r, -this.roll * 0.35).normalize();
    }
    p.tFwd.set(Math.sin(p.yaw), clamp(v.y / Math.max(8, speed), -0.7, 0.7) * 0.6, Math.cos(p.yaw));
    p.tOffset.set(0, 0, 0);
    p.tFoot = STAND;
    p.orientRate = 9;
  }
}

export interface ZipArgs {
  kind: 'perch' | 'wall' | 'dash';
  point?: Vector3;
  normal?: Vector3;
  dir?: Vector3;
  left?: Vector3;
  right?: Vector3;
  keep?: Hand;
}

/** Подтягивание двумя нитями: к краю крыши, к стене или рывок вперёд. */
export class ZipState extends PlayerState {
  readonly name = 'zip' as const;
  private a: ZipArgs = { kind: 'dash' };
  private via = new Vector3();
  private dir = new Vector3();
  private pulling = false;
  private stuck = 0;
  private near = false;
  private v0 = 0;

  enter(x?: unknown) {
    const p = this.p;
    this.a = x as ZipArgs;
    this.pulling = false;
    this.stuck = 0;
    this.near = false;
    this.v0 = p.speed;
    // Подскок поднимает героя над собственным парапетом, пока нити летят к цели.
    if (p.grounded || p.prevState === 'ground') p.addBoost(_t.set(0, 8.5, 0), 0.09);
    p.grounded = false;
    p.jumps = 1;
    p.diving = false;
    p.overlay = null;
    p.flags.add('zip');
    const { a } = this;
    let pending = 0;
    const ready = () => {
      if (--pending <= 0) {
        this.pulling = true;
        p.sfx.play('zip', { vol: 0.7 });
      }
    };
    if (a.kind === 'dash') {
      this.dir.copy(a.dir!).setY(clamp(p.view.forward.y, -0.15, 0.4)).normalize();
      for (const [h, pt] of [['L', a.left!], ['R', a.right!]] as const) {
        if (Number.isNaN(pt.x)) continue;
        pending++;
        p.web.fire(h, p.handPos[h], pt, _n.set(0, 1, 0), ready);
      }
    } else {
      const n = a.normal!;
      if (a.kind === 'perch') this.via.copy(a.point!).addScaledVector(n, 0.62).addScaledVector(UP, STAND + 0.35);
      else this.via.copy(a.point!).addScaledVector(n, CLING + 0.05);
      for (const h of ['L', 'R'] as const) {
        if (a.keep === h) p.web.releaseHand(h);
        pending++;
        _r.set(-n.z, 0, n.x).multiplyScalar(h === 'L' ? 0.35 : -0.35);
        p.web.fire(h, p.handPos[h], _t.copy(a.point!).add(_r), n.y > 0.5 ? n : null, ready);
      }
    }
  }

  exit() {
    this.p.web.releaseAll(this.p.vel);
  }

  frame() {
    const p = this.p;
    if (p.input.pressed('dodge')) {
      p.change('air');
      return;
    }
    if (this.a.kind !== 'perch' && p.input.buffered('jump', 0.08) && this.pulling) {
      p.input.consume('jump');
      p.addBoost(_t.set(0, 6, 0), 0.12);
      p.change('air');
    }
  }

  step(dt: number) {
    const p = this.p, v = p.vel, { a } = this;
    if (!this.pulling) {
      // Пока нити летят, герой продолжает движение по инерции.
      v.y -= GRAVITY * 0.5 * dt;
      p.sweepMove(dt);
      p.mover.clipVelocity(v);
      if (p.stateT > 0.6) p.change('air');
      this.orient(dt);
      return;
    }
    if (a.kind === 'dash') {
      const T = 0.34;
      const goal = Math.max(29 * p.mods.swing, Math.min(this.v0 + 9, 44));
      const along = v.dot(this.dir);
      if (along < goal) v.addScaledVector(this.dir, Math.min((goal - along) * 7 * dt, 120 * dt));
      // Поперечная скорость гасится, гравитация почти не чувствуется.
      _t.copy(v).addScaledVector(this.dir, -v.dot(this.dir));
      v.addScaledVector(_t, -Math.min(1, 5 * dt));
      v.y -= GRAVITY * 0.12 * dt;
      const moved = p.sweepMove(dt);
      p.mover.clipVelocity(v);
      this.orient(dt);
      if (p.stateT > T + 0.12 || moved < v.length() * dt * 0.2) p.change('air', { noWall: 0 });
      return;
    }

    _t.subVectors(this.via, p.pos);
    const d = _t.length();
    _n.copy(_t).multiplyScalar(1 / Math.max(d, 1e-4));
    // Профиль скорости: разгон натяжением, торможение перед точкой.
    const end = a.kind === 'perch' ? 9 : 5;
    const want = Math.min(44 * p.mods.swing, Math.sqrt(end * end + 2 * 62 * Math.max(0, d - 0.4)));
    _r.copy(_n).multiplyScalar(want).sub(v);
    const l = _r.length(), acc = (want < p.speed ? 170 : 88) * dt;
    if (l > acc) _r.multiplyScalar(acc / l);
    v.add(_r);
    const step = v.length() * dt;
    const moved = p.sweepMove(dt);
    for (let k = 0; k < p.mover.count; k++) {
      const c = p.mover.contacts[k];
      if (Math.abs(c.normal.y) < 0.35 && c.surface.cling && d < 6) this.near = true;
      const into = v.dot(c.normal);
      if (into < 0) v.addScaledVector(c.normal, -into);
      // Обтекаем препятствие, забирая чуть выше.
      if (a.kind === 'perch' && Math.abs(c.normal.y) < 0.4) v.y += 60 * dt;
    }
    this.stuck = moved < step * 0.25 ? this.stuck + dt : 0;
    if (d < Math.max(0.55, step * 1.6) || (this.near && a.kind === 'wall') || p.stateT > 3.2 || this.stuck > 0.16) {
      this.arrive(d);
      return;
    }
    this.orient(dt);
  }

  private orient(dt: number) {
    const p = this.p;
    p.faceYaw(p.vel, 12, dt);
    const sp = p.speed;
    const k = smoothstep(6, 26, sp) * 0.92;
    // Тело вытягивается вдоль полёта: «вверх» модели смотрит вперёд по скорости.
    _t.copy(p.vel).multiplyScalar(1 / Math.max(1, sp));
    p.tUp.copy(UP).lerp(_t, k).normalize();
    p.tFwd.set(Math.sin(p.yaw), 0, Math.cos(p.yaw)).addScaledVector(UP, -k * 0.9);
    p.tOffset.set(0, 0, 0);
    p.tFoot = STAND;
    p.orientRate = 13;
  }

  private arrive(d: number) {
    const p = this.p, { a } = this;
    const n = a.normal!;
    if (d > 2.5) {
      p.change('air');
      return;
    }
    if (a.kind === 'wall') {
      _n.set(n.x, 0, n.z);
      if (_n.lengthSq() < 0.2) {
        p.vel.multiplyScalar(0.3);
        p.change('air');
        return;
      }
      p.change('crawl', { n: _n.normalize().clone() });
      p.sfx.play('grab', { vol: 0.6 });
      return;
    }
    const end = new Vector3().copy(a.point!).addScaledVector(n, -0.22);
    end.y += STAND + 0.03;
    if (p.input.buffered('jump', 0.35)) {
      // Точка-трамплин: отскок вперёд-вверх с набором скорости.
      p.input.consume('jump');
      _t.copy(p.wishMag > 0.3 ? p.wish : p.view.flat);
      const vx = p.vel.x, vz = p.vel.z;
      p.vel.set(vx * 0.35, 4, vz * 0.35);
      p.addBoost(_r.copy(_t).multiplyScalar(19).setY(11.5), 0.16);
      p.pos.y = Math.max(p.pos.y, end.y + 0.1);
      p.phys.depenetrate(p.shape, p.pos, SOLID);
      p.flip('x', 1, 0.6);
      p.sfx.play('jump', { vol: 0.9, rate: 0.85 });
      p.fx.dust(_n.copy(a.point!), UP, 0.6);
      p.flags.add('launch');
      p.change('air', { noWall: 0.3 });
      return;
    }
    if (p.phys.overlaps(p.shape, end, SOLID)) end.y += 0.35;
    p.change('mantle', { end, n: n.clone(), carry: 0, perch: true });
  }
}
