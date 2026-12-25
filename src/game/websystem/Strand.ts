import { BufferAttribute, BufferGeometry, DynamicDrawUsage, type Material, Mesh, Vector3 } from 'three';
import { clamp, saturate } from '../core/math';

const N = 24;
const RAD = 5;

const _a = new Vector3();
const _t = new Vector3();
const _u = new Vector3();
const _v = new Vector3();

/**
 * Видимая нить: настоящая трубка из 24 колец. Летит от ладони к цели, звенит при натяжении
 * (волновое уравнение вдоль хорды), а после отпускания падает как свободная цепочка Верле.
 */
export class Strand {
  readonly mesh: Mesh;
  mode: 'idle' | 'fly' | 'taut' | 'free' = 'idle';
  readonly hand = new Vector3();
  readonly target = new Vector3();
  /** 0..1 — насколько туго натянута нить. */
  tight = 0;
  private head = 0;
  private speed = 0;
  private onHit: (() => void) | null = null;
  private off = new Float32Array(N * 3);
  private vel = new Float32Array(N * 3);
  private pts = new Float32Array(N * 3);
  private old = new Float32Array(N * 3);
  private life = 0;
  private seg = 0;
  private pos: Float32Array;
  private nor: Float32Array;
  private seed = Math.random() * 100;
  private time = 0;

  constructor(mat: Material) {
    const g = new BufferGeometry();
    this.pos = new Float32Array(N * RAD * 3);
    this.nor = new Float32Array(N * RAD * 3);
    g.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    g.setAttribute('normal', new BufferAttribute(this.nor, 3).setUsage(DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) for (let k = 0; k < RAD; k++) {
      const a = i * RAD + k, b = i * RAD + ((k + 1) % RAD);
      idx.push(a, b, a + RAD, b, b + RAD, a + RAD);
    }
    g.setIndex(idx);
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  shoot(hand: Vector3, target: Vector3, speed: number, onHit: (() => void) | null) {
    this.mode = 'fly';
    this.hand.copy(hand);
    this.target.copy(target);
    this.head = 0;
    this.speed = speed;
    this.onHit = onHit;
    this.time = 0;
    this.tight = 0.4;
    this.off.fill(0);
    this.vel.fill(0);
    this.mesh.visible = true;
  }

  /** Щелчок по струне: видимая волна. */
  pluck(power: number) {
    for (let i = 1; i < N - 1; i++) {
      const s = Math.sin((i / (N - 1)) * Math.PI * 3) * power;
      this.vel[i * 3] += s * Math.sin(this.seed + i);
      this.vel[i * 3 + 1] += s;
      this.vel[i * 3 + 2] += s * Math.cos(this.seed + i);
    }
  }

  release(vel?: Vector3) {
    if (this.mode === 'idle' || this.mode === 'free') return;
    const flying = this.mode === 'fly';
    this.compute();
    for (let i = 0; i < N; i++) {
      const k = 1 - i / (N - 1);
      const o = i * 3;
      this.old[o] = this.pts[o] - (vel ? vel.x * 0.012 * k : 0);
      this.old[o + 1] = this.pts[o + 1] - (vel ? vel.y * 0.012 * k : 0);
      this.old[o + 2] = this.pts[o + 2] - (vel ? vel.z * 0.012 * k : 0);
    }
    this.seg = this.hand.distanceTo(this.target) / (N - 1);
    this.mode = 'free';
    this.life = flying ? 0.5 : 1.15;
    this.onHit = null;
  }

  hide() {
    this.mode = 'idle';
    this.mesh.visible = false;
    this.onHit = null;
  }

  /** Заполняет pts для режимов fly/taut. */
  private compute() {
    const fly = this.mode === 'fly';
    _a.copy(this.target);
    if (fly) _a.lerpVectors(this.hand, this.target, this.head);
    const L = this.hand.distanceTo(_a);
    _t.subVectors(_a, this.hand).normalize();
    _u.set(0, 1, 0).addScaledVector(_t, -_t.y);
    if (_u.lengthSq() < 0.01) _u.set(1, 0, 0);
    _u.normalize();
    _v.crossVectors(_t, _u);
    const amp = fly ? 0.32 * Math.min(1, L / 12) * (1 - this.head * 0.55) : 0;
    const sag = (1 - this.tight) * Math.min(1.6, L * 0.03);
    for (let i = 0; i < N; i++) {
      const f = i / (N - 1), o = i * 3;
      const w = Math.sin(f * Math.PI);
      const ph = f * 17 - this.time * 42 + this.seed;
      const hx = Math.cos(ph) * amp * w, hy = Math.sin(ph) * amp * w;
      this.pts[o] = this.hand.x + (_a.x - this.hand.x) * f + _u.x * hy + _v.x * hx + this.off[o];
      this.pts[o + 1] = this.hand.y + (_a.y - this.hand.y) * f + _u.y * hy + _v.y * hx + this.off[o + 1] - sag * w;
      this.pts[o + 2] = this.hand.z + (_a.z - this.hand.z) * f + _u.z * hy + _v.z * hx + this.off[o + 2];
    }
  }

  update(dt: number, cam: Vector3) {
    if (this.mode === 'idle') return;
    this.time += dt;
    let thin = 1;
    if (this.mode === 'fly') {
      this.head += (this.speed * dt) / Math.max(1, this.hand.distanceTo(this.target));
      if (this.head >= 1) {
        this.head = 1;
        this.mode = 'taut';
        this.pluck(5);
        const cb = this.onHit;
        this.onHit = null;
        cb?.();
      }
      this.compute();
    } else if (this.mode === 'taut') {
      const n = 3, h = Math.min(dt, 0.033) / n;
      const c2 = 900 * (0.35 + this.tight);
      for (let s = 0; s < n; s++) {
        for (let i = 1; i < N - 1; i++) for (let k = 0; k < 3; k++) {
          const o = i * 3 + k;
          const lap = this.off[o - 3] + this.off[o + 3] - 2 * this.off[o];
          this.vel[o] += (lap * c2 - this.vel[o] * 7) * h;
        }
        for (let o = 3; o < (N - 1) * 3; o++) this.off[o] = clamp(this.off[o] + this.vel[o] * h, -0.6, 0.6);
      }
      this.compute();
    } else {
      this.life -= dt;
      if (this.life <= 0) {
        this.hide();
        return;
      }
      thin = saturate(this.life * 1.6);
      const h = Math.min(dt, 0.033);
      const pinned = this.life > 0.55;
      for (let i = 0; i < N; i++) {
        if (pinned && i === N - 1) continue;
        for (let k = 0; k < 3; k++) {
          const o = i * 3 + k;
          const v = (this.pts[o] - this.old[o]) * 0.975;
          this.old[o] = this.pts[o];
          this.pts[o] += v - (k === 1 ? 15 * h * h : 0);
        }
      }
      for (let it = 0; it < 5; it++) for (let i = 0; i < N - 1; i++) {
        const a = i * 3, b = a + 3;
        const dx = this.pts[b] - this.pts[a], dy = this.pts[b + 1] - this.pts[a + 1], dz = this.pts[b + 2] - this.pts[a + 2];
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-5;
        const c = ((l - this.seg) / l) * 0.5;
        const pb = pinned && i === N - 2 ? 0 : 1;
        this.pts[a] += dx * c * (2 - pb); this.pts[a + 1] += dy * c * (2 - pb); this.pts[a + 2] += dz * c * (2 - pb);
        this.pts[b] -= dx * c * pb; this.pts[b + 1] -= dy * c * pb; this.pts[b + 2] -= dz * c * pb;
      }
    }
    this.write(cam, thin);
  }

  private write(cam: Vector3, thin: number) {
    const P = this.pts;
    for (let i = 0; i < N; i++) {
      const o = i * 3, p = Math.max(0, i - 1) * 3, q = Math.min(N - 1, i + 1) * 3;
      _t.set(P[q] - P[p], P[q + 1] - P[p + 1], P[q + 2] - P[p + 2]).normalize();
      _u.set(0, 1, 0);
      if (Math.abs(_t.y) > 0.96) _u.set(1, 0, 0);
      _u.addScaledVector(_t, -_u.dot(_t)).normalize();
      _v.crossVectors(_t, _u);
      const d = Math.sqrt((P[o] - cam.x) ** 2 + (P[o + 1] - cam.y) ** 2 + (P[o + 2] - cam.z) ** 2);
      // Толщина чуть растёт с расстоянием, чтобы нить не пропадала между пикселями.
      const r = clamp(d * 0.00125, 0.013, 0.07) * thin;
      for (let k = 0; k < RAD; k++) {
        const a = (k / RAD) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const w = (i * RAD + k) * 3;
        const nx = _u.x * c + _v.x * s, ny = _u.y * c + _v.y * s, nz = _u.z * c + _v.z * s;
        this.nor[w] = nx; this.nor[w + 1] = ny; this.nor[w + 2] = nz;
        this.pos[w] = P[o] + nx * r; this.pos[w + 1] = P[o + 1] + ny * r; this.pos[w + 2] = P[o + 2] + nz * r;
      }
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.normal.needsUpdate = true;
  }
}
