import { Vector3 } from 'three';

const _n = new Vector3();
const _t = new Vector3();

/**
 * Физика нити: одностороннее ограничение длины (канат тянет, но не толкает)
 * с упругостью и критическим демпфированием. Решается на уровне скоростей,
 * поэтому маятник сохраняет энергию, а натяжение нарастает плавно, без рывка.
 */
export class Rope {
  active = false;
  /** Реальная точка на здании, куда уходит видимая нить. */
  readonly anchor = new Vector3();
  /** Точка подвеса маятника (с помощью в полёте чуть смещена к оси улицы). */
  readonly pivot = new Vector3();
  readonly normal = new Vector3();
  length = 0;
  /** Скорость намотки, м/с. */
  reel = 0;
  /** Ускорение от натяжения, м/с². */
  tension = 0;
  /** Текущее растяжение, м. */
  stretch = 0;
  /** Частота упругости, Гц: чем ниже, тем мягче нить принимает вес. */
  freq = 2.9;

  attach(anchor: Vector3, pivot: Vector3, normal: Vector3, pos: Vector3) {
    this.anchor.copy(anchor);
    this.pivot.copy(pivot);
    this.normal.copy(normal);
    this.length = pivot.distanceTo(pos);
    this.reel = 0;
    this.tension = 0;
    this.stretch = 0;
    this.active = true;
  }

  release() {
    this.active = false;
    this.tension = 0;
  }

  /**
   * @param redirect доля энергии радиального рывка, переводимая в движение по дуге
   */
  solve(pos: Vector3, vel: Vector3, dt: number, redirect = 0) {
    if (this.reel !== 0) this.length = Math.max(1.2, this.length - this.reel * dt);
    _n.subVectors(this.pivot, pos);
    const L = _n.length();
    this.stretch = L - this.length;
    if (this.stretch <= 0 || L < 0.01) {
      this.tension = 0;
      return;
    }
    // Если путь перекрыт стеной, нить проскальзывает, а не копит энергию как рогатка.
    if (this.stretch > 1.6) {
      this.length = L - 1.6;
      this.stretch = 1.6;
    }
    _n.multiplyScalar(1 / L);
    const vr = vel.dot(_n);
    const cdot = -vr + this.reel;
    const w = 2 * Math.PI * this.freq;
    const a1 = 2 + dt * w;
    const a2 = dt * w * a1;
    const a3 = 1 / (1 + a2);
    // Предел усилия ≈ 17 g: рывок размазывается на несколько шагов.
    const dv = Math.min(170 * dt, a2 * a3 * (cdot + (w / a1) * this.stretch));
    if (dv <= 0) {
      this.tension = 0;
      return;
    }
    const e0 = vel.lengthSq();
    vel.addScaledVector(_n, dv);
    if (redirect > 0 && vr < 0) {
      const lost = e0 - vel.lengthSq();
      if (lost > 0) {
        _t.copy(vel).addScaledVector(_n, -vel.dot(_n));
        const vt = _t.length();
        if (vt > 0.5) vel.addScaledVector(_t, (Math.sqrt(vt * vt + lost * redirect) - vt) / vt);
      }
    }
    this.tension = dv / dt;
  }
}
