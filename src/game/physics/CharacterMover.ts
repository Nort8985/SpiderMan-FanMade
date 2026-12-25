import { Vector3 } from 'three';
import { makeHit, type Hit, type PhysicsWorld, type Shape } from './PhysicsWorld';

const SKIN = 0.018;
const MAX_ITER = 5;

const _dir = new Vector3();
const _rem = new Vector3();
const _c = new Vector3();

/**
 * «Двигайся и скользи»: форма протаскивается вдоль пути, при контакте остаток движения
 * проецируется на плоскость препятствия. Протаскивание исключает туннелирование
 * сквозь стены даже на скорости 60+ м/с.
 */
export class CharacterMover {
  readonly contacts: Hit[] = Array.from({ length: MAX_ITER }, makeHit);
  count = 0;
  private phys: PhysicsWorld;

  constructor(phys: PhysicsWorld) {
    this.phys = phys;
  }

  /** Сдвигает pos на delta. Контакты остаются в `contacts[0..count)`. Возвращает пройденный путь. */
  move(pos: Vector3, delta: Vector3, shape: Shape, mask: number): number {
    this.count = 0;
    _rem.copy(delta);
    let total = 0;
    for (let it = 0; it < MAX_ITER; it++) {
      const len = _rem.length();
      if (len < 1e-5) break;
      _dir.copy(_rem).multiplyScalar(1 / len);
      const h = this.contacts[this.count];
      if (!this.phys.sweep(shape, pos, _dir, len, SKIN, mask, h)) {
        pos.add(_rem);
        total += len;
        break;
      }
      const travel = Math.min(len, Math.max(0, h.dist));
      pos.addScaledVector(_dir, travel);
      total += travel;
      this.count++;
      _rem.addScaledVector(_dir, -travel);
      const into = _rem.dot(h.normal);
      if (into < 0) _rem.addScaledVector(h.normal, -into * 1.0005);
      // Складка из двух плоскостей: движемся вдоль их ребра.
      for (let k = 0; k < this.count - 1; k++) {
        const n0 = this.contacts[k].normal;
        if (_rem.dot(n0) < -1e-6) {
          _c.crossVectors(n0, h.normal);
          if (_c.lengthSq() < 1e-6) _rem.set(0, 0, 0);
          else {
            _c.normalize();
            _rem.copy(_c).multiplyScalar(_rem.dot(_c));
          }
        }
      }
      if (_rem.dot(delta) <= 0) break;
    }
    return total;
  }

  /** Убирает из скорости составляющую, направленную в препятствия. */
  clipVelocity(vel: Vector3) {
    for (let i = 0; i < this.count; i++) {
      const n = this.contacts[i].normal;
      const d = vel.dot(n);
      if (d < 0) vel.addScaledVector(n, -d);
    }
  }
}
