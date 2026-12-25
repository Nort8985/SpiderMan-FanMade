import { BoxGeometry, Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, type Material, Matrix4, Quaternion, Vector3 } from 'three';
import { approach, clamp, damp, dampAngle, RNG } from '../core/math';
import type { Sfx } from '../core/Services';
import { type Body, Layer, type PhysicsWorld } from '../physics/PhysicsWorld';
import type { Halos } from '../render/Halos';
import { shared } from '../render/materials';
import { type CityPlan, RAIL_ROAD, RAIL_Y } from '../world/CityPlan';
import { assemble, CAR_SIZE, type CarKind, carGeometry, EMI } from '../world/propGeometry';
import { signalState } from '../world/Props';

interface Route { axis: 0 | 1; road: number; seg: number; dir: 1 | -1; lane: number }
interface Turn { ax: number; az: number; cx: number; cz: number; bx: number; bz: number; len: number; t: number; next: Route }

export interface Car extends Route {
  kind: CarKind;
  color: Color;
  /** Координата вдоль дороги. */
  s: number;
  v: number;
  cruise: number;
  plan: 'S' | 'L' | 'R';
  turn: Turn | null;
  lat: number;
  x: number; y: number; z: number; yaw: number; pitch: number;
  wait: number;
  honk: number;
  slot: number;
  /** Машина преступников: гонит по осевой, не глядя на светофоры. */
  runner: boolean;
  /** Сколько нитей держит машину: чем больше, тем медленнее. */
  snare: number;
  stopped: boolean;
  lit: number;
}

const COLORS = ['#d9d9d5', '#25282d', '#8b9198', '#74302a', '#2d4d60', '#bba27a', '#435743', '#a9552f', '#31506e'];
const _m = new Matrix4();
const _q = new Quaternion();
const _qy = new Quaternion();
const _qx = new Quaternion();
const _p = new Vector3();
const _s = new Vector3(1, 1, 1);
const UP = new Vector3(0, 1, 0);
const RX = new Vector3(1, 0, 0);

/** Дорожное движение: полосы, светофоры, повороты, дистанция. Ближним машинам выдаются физические тела. */
export class Traffic {
  readonly group = new Group();
  readonly cars: Car[] = [];
  runner: Car | null = null;
  private plan: CityPlan;
  private rng = new RNG(777);
  private meshes: InstancedMesh[] = [];
  private inst: InstancedBufferAttribute[] = [];
  private slots: { body: Body; car: Car | null; fresh: boolean }[] = [];
  private slotT = 0;
  private sfx: Sfx;
  /** Пешеход на пути: проверку даёт толпа. */
  pedestrian: (x: number, z: number, r: number) => boolean = () => false;

  constructor(plan: CityPlan, phys: PhysicsWorld, mat: Material, sfx: Sfx, count: number) {
    this.plan = plan;
    this.sfx = sfx;
    for (let k = 0; k < 4; k++) {
      const g = carGeometry(k as CarKind);
      const mesh = new InstancedMesh(g, mat, 50);
      const a = new InstancedBufferAttribute(new Float32Array(50 * 4), 4);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute('aInst', a);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.count = 0;
      this.meshes.push(mesh);
      this.inst.push(a);
      this.group.add(mesh);
    }
    for (let i = 0; i < 14; i++) {
      const { body } = phys.addKinematicBox(0.95, 0.72, 2.25, Layer.VEHICLE, { kind: 'vehicle', web: true, cling: true, id: i });
      this.slots.push({ body, car: null, fresh: false });
    }
    this.setCount(count);
  }

  setCount(n: number) {
    while (this.cars.length < n) this.cars.push(this.make());
    while (this.cars.length > n) {
      const c = this.cars.pop()!;
      this.free(c);
    }
  }

  private make(): Car {
    const r = this.rng;
    const k = r.next();
    const kind: CarKind = k < 0.42 ? 0 : k < 0.72 ? 1 : k < 0.86 ? 2 : 3;
    return {
      kind, color: new Color(kind === 3 ? '#e2a52b' : r.pick(COLORS)), axis: 0, road: 0, seg: 0, dir: 1, lane: 0, s: 0, v: 0, cruise: r.range(9, 13.5), plan: 'S', turn: null, lat: 0,
      x: 0, y: -200, z: 0, yaw: 0, pitch: 0, wait: 0, honk: 0, slot: -1, runner: false, snare: 0, stopped: false, lit: 0.4 + r.next() * 0.5,
    };
  }

  private free(c: Car) {
    if (c.slot >= 0) {
      this.slots[c.slot].car = null;
      this.slots[c.slot].body.setTranslation({ x: 0, y: -500, z: 0 }, true);
      c.slot = -1;
    }
  }

  private exists(a: 0 | 1, road: number, seg: number) {
    return a === 1 ? this.plan.roadXExists(road, seg) : this.plan.roadZExists(road, seg);
  }
  private roadOf(a: 0 | 1, i: number) {
    return a === 1 ? this.plan.roadsX[i] : this.plan.roadsZ[i];
  }
  /** Поперечные дороги сегмента: [начало, конец]. */
  private ends(a: 0 | 1, seg: number): [number, number] {
    const C = a === 1 ? this.plan.roadsZ : this.plan.roadsX;
    return [C[seg].c + C[seg].hw, C[seg + 1].c - C[seg + 1].hw];
  }
  /** Координата полосы поперёк дороги (правостороннее движение). */
  private laneAt(r: Route, runner = false): number {
    const rd = this.roadOf(r.axis, r.road);
    const o = runner ? 0.4 : ((r.lane + 0.5) * (rd.hw - 2.2)) / rd.lanes;
    return r.axis === 1 ? rd.c - r.dir * o : rd.c + r.dir * o;
  }

  private spawn(c: Car, hero: Vector3, camDir: Vector3, first: boolean) {
    const r = this.rng;
    for (let k = 0; k < 16; k++) {
      const axis = r.chance(0.5) ? 1 : 0;
      const roads = axis === 1 ? this.plan.roadsX : this.plan.roadsZ, cross = axis === 1 ? this.plan.roadsZ : this.plan.roadsX;
      const road = r.int(0, roads.length - 1), seg = r.int(0, cross.length - 2);
      if (!this.exists(axis, road, seg)) continue;
      const [a, b] = this.ends(axis, seg);
      const s = r.range(a + 6, b - 6);
      const rt: Route = { axis, road, seg, dir: r.chance(0.5) ? 1 : -1, lane: r.int(0, roads[road].lanes - 1) };
      const l = this.laneAt(rt), x = axis === 1 ? l : s, z = axis === 1 ? s : l;
      const dx = x - hero.x, dz = z - hero.z, d = Math.hypot(dx, dz);
      if (d > 210 || d < (first ? 15 : 75)) continue;
      if (!first && d < 150 && (dx * camDir.x + dz * camDir.z) / d > 0.5) continue;
      if (this.cars.some((o) => o !== c && Math.abs(o.x - x) < 8 && Math.abs(o.z - z) < 8)) continue;
      Object.assign(c, rt, { s, lat: l, v: c.cruise * 0.7, turn: null, wait: 0 });
      this.decide(c);
      this.locate(c, 1);
      return true;
    }
    return false;
  }

  /** Выбирает манёвр на следующем перекрёстке и подходящую полосу. */
  private decide(c: Car) {
    const opts = this.options(c);
    if (opts.length === 0) return;
    const w = opts.map((o) => (o.m === 'S' ? (c.runner ? 5 : 3.2) : o.m === 'R' ? 1.1 : c.runner ? 1.1 : 0.45));
    let x = this.rng.next() * w.reduce((a, b) => a + b, 0), i = 0;
    while (i < opts.length - 1 && (x -= w[i]) > 0) i++;
    c.plan = opts[i].m;
    const lanes = this.roadOf(c.axis, c.road).lanes;
    if (c.plan === 'R') c.lane = lanes - 1;
    else if (c.plan === 'L') c.lane = 0;
  }

  private options(c: Route & { runner?: boolean }): { m: 'S' | 'L' | 'R'; r: Route }[] {
    const X = c.axis === 1 ? c.road : c.seg + (c.dir > 0 ? 1 : 0), Z = c.axis === 1 ? c.seg + (c.dir > 0 ? 1 : 0) : c.road;
    const out: { m: 'S' | 'L' | 'R'; r: Route }[] = [];
    const add = (m: 'S' | 'L' | 'R', axis: 0 | 1, dir: 1 | -1) => {
      const road = axis === 1 ? X : Z, seg = axis === 1 ? (dir > 0 ? Z : Z - 1) : dir > 0 ? X : X - 1;
      if (!this.exists(axis, road, seg)) return;
      // Погоня обходит улицу с опорами эстакады.
      if (c.runner && axis === 1 && road === RAIL_ROAD) return;
      out.push({ m, r: { axis, road, seg, dir, lane: 0 } });
    };
    add('S', c.axis, c.dir);
    if (c.axis === 1) {
      add('R', 0, -c.dir as 1 | -1);
      add('L', 0, c.dir);
    } else {
      add('R', 1, c.dir);
      add('L', 1, -c.dir as 1 | -1);
    }
    return out;
  }

  private locate(c: Car, dt: number) {
    if (c.turn) {
      const q = c.turn, t = q.t, i = 1 - t;
      c.x = i * i * q.ax + 2 * i * t * q.cx + t * t * q.bx;
      c.z = i * i * q.az + 2 * i * t * q.cz + t * t * q.bz;
      const dx = 2 * i * (q.cx - q.ax) + 2 * t * (q.bx - q.cx), dz = 2 * i * (q.cz - q.az) + 2 * t * (q.bz - q.cz);
      if (dx * dx + dz * dz > 1e-4) c.yaw = Math.atan2(dx, dz);
      c.y = 0;
      c.pitch = 0;
      return;
    }
    c.lat = dt >= 1 ? this.laneAt(c, c.runner) : damp(c.lat, this.laneAt(c, c.runner), 1.3, dt);
    if (c.axis === 1) {
      c.x = c.lat;
      c.z = c.s;
      c.yaw = dampAngle(c.yaw, c.dir > 0 ? 0 : Math.PI, dt >= 1 ? 1e3 : 9, Math.min(dt, 1));
    } else {
      c.z = c.lat;
      c.x = c.s;
      c.yaw = dampAngle(c.yaw, c.dir > 0 ? Math.PI / 2 : -Math.PI / 2, dt >= 1 ? 1e3 : 9, Math.min(dt, 1));
    }
    const h = this.plan.roadHeight(c.x, c.z);
    c.y = h;
    if (h > 0 || this.plan.inRiver(c.x)) {
      const f = this.plan.roadHeight(c.x + Math.sin(c.yaw) * 1.4, c.z), b = this.plan.roadHeight(c.x - Math.sin(c.yaw) * 1.4, c.z);
      c.pitch = Math.atan2(f - b, 2.8);
    } else c.pitch = 0;
  }

  private drive(c: Car, dt: number, hero: Vector3, t: number) {
    if (c.stopped) {
      c.v = Math.max(0, c.v - 16 * dt);
      if (c.v > 0) this.advance(c, dt);
      return;
    }
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    const half = CAR_SIZE[c.kind][2];
    let gap = 60, blockV = 0;
    for (const o of this.cars) {
      if (o === c) continue;
      const dx = o.x - c.x, dz = o.z - c.z;
      const al = dx * fx + dz * fz;
      if (al < 0.5 || al > 34) continue;
      const la = Math.abs(dx * fz - dz * fx), hd = Math.sin(o.yaw) * fx + Math.cos(o.yaw) * fz;
      if (hd > 0.3 ? la < 1.9 : la < 2.1 && al < 9 && c.wait < 3.5 && hd > -0.6) {
        const g = al - half - CAR_SIZE[o.kind][2];
        if (g < gap) {
          gap = g;
          blockV = Math.max(0, o.v * hd);
        }
      }
    }
    if (!c.runner) {
      // Герой или пешеход на пути.
      const dx = hero.x - c.x, dz = hero.z - c.z, al = dx * fx + dz * fz;
      if (hero.y < c.y + 1.9 && al > 0 && al < 20 && Math.abs(dx * fz - dz * fx) < 1.5) {
        gap = Math.min(gap, al - half - 0.9);
        blockV = 0;
        c.honk -= dt;
        if (c.honk <= 0 && gap < 4) {
          c.honk = this.rng.range(1.6, 4);
          this.sfx.play('horn', { vol: 0.5, rate: 0.85 + this.rng.next() * 0.35, at: _p.set(c.x, c.y + 1, c.z) });
        }
      }
      if (this.pedestrian(c.x + fx * (half + 3), c.z + fz * (half + 3), 2.6)) {
        gap = Math.min(gap, 1);
        blockV = 0;
      }
    }
    let lim = c.runner ? c.cruise * Math.max(0.3, 1 - c.snare * 0.16) : c.cruise;
    if (!c.turn) {
      const [a, b] = this.ends(c.axis, c.seg);
      const left = c.dir > 0 ? b - c.s : c.s - a;
      if (!c.runner) {
        const X = c.axis === 1 ? c.road : c.seg + (c.dir > 0 ? 1 : 0), Z = c.axis === 1 ? c.seg + (c.dir > 0 ? 1 : 0) : c.road;
        const st = this.plan.hasSignal(X, Z) ? signalState(X, Z, c.axis, t) : 2;
        const stop = left - 5.9 - half;
        if (stop > -1.5 && (st === 0 || (st === 1 && stop > 7))) {
          gap = Math.min(gap, Math.max(0.01, stop + 1.6));
          blockV = 0;
        }
      }
      if (c.plan !== 'S' && left < 16) lim = Math.min(lim, c.runner ? 11 : 5.4);
    } else lim = Math.min(lim, c.turn.next.axis === c.axis ? c.cruise : c.runner ? 10 : 5.4);

    // Модель «интеллектуального водителя»: разгон к желаемой скорости, плавное торможение до зазора.
    const want = 1.8 + c.v * 1.05 + (c.v * (c.v - blockV)) / 7.5;
    const acc = (c.runner ? 6 : 2.6) * (1 - (c.v / Math.max(0.5, lim)) ** 4 - (gap < 58 ? (Math.max(0.4, want) / Math.max(0.35, gap)) ** 2 : 0));
    c.v = clamp(c.v + clamp(acc, -11, 6) * dt, 0, 30);
    if (gap < 0.4) c.v = Math.min(c.v, blockV);
    c.wait = c.v < 0.4 ? c.wait + dt : 0;
    this.advance(c, dt);
  }

  private advance(c: Car, dt: number) {
    const step = c.v * dt;
    if (c.turn) {
      c.turn.t += step / c.turn.len;
      if (c.turn.t >= 1) {
        const n = c.turn.next;
        const over = (c.turn.t - 1) * c.turn.len;
        c.turn = null;
        Object.assign(c, n);
        const [a, b] = this.ends(c.axis, c.seg);
        c.s = c.dir > 0 ? a + over : b - over;
        c.lat = this.laneAt(c, c.runner);
        this.decide(c);
      }
    } else {
      c.s += step * c.dir;
      const [a, b] = this.ends(c.axis, c.seg);
      if (c.dir > 0 ? c.s >= b : c.s <= a) {
        const opts = this.options(c);
        const o = opts.find((q) => q.m === c.plan) ?? opts[0];
        if (!o) {
          c.y = -200;
          return;
        }
        const next = { ...o.r };
        const lanes = this.roadOf(next.axis, next.road).lanes;
        next.lane = o.m === 'S' ? Math.min(c.lane, lanes - 1) : o.m === 'R' ? lanes - 1 : 0;
        const [na, nb] = this.ends(next.axis, next.seg);
        const l = this.laneAt(next, c.runner), e = next.dir > 0 ? na : nb;
        const bx = next.axis === 1 ? l : e, bz = next.axis === 1 ? e : l;
        const cx = o.m === 'S' ? (c.x + bx) / 2 : c.axis === 1 ? c.x : bx, cz = o.m === 'S' ? (c.z + bz) / 2 : c.axis === 1 ? bz : c.z;
        const len = Math.max(2, (Math.hypot(cx - c.x, cz - c.z) + Math.hypot(bx - cx, bz - cz)) * (o.m === 'S' ? 1 : 0.86));
        c.turn = { ax: c.x, az: c.z, cx, cz, bx, bz, len, t: 0, next };
      }
    }
    this.locate(c, dt);
  }

  /** Создаёт фургон банды поблизости и отдаёт его миссии. */
  startRunner(hero: Vector3): Car {
    const c = this.make();
    c.kind = 2;
    c.color.set('#3a2f2a');
    c.runner = true;
    c.cruise = 17.5;
    let best: Route | null = null, bs = 0, bd = 1e9;
    for (const axis of [0, 1] as const) {
      const roads = axis === 1 ? this.plan.roadsX : this.plan.roadsZ, cross = axis === 1 ? this.plan.roadsZ : this.plan.roadsX;
      roads.forEach((_, road) => cross.slice(0, -1).forEach((__, seg) => {
        if (!this.exists(axis, road, seg) || (axis === 1 && road === RAIL_ROAD)) return;
        const [a, b] = this.ends(axis, seg), s = (a + b) / 2, l = this.roadOf(axis, road).c;
        const d = Math.abs(Math.hypot((axis === 1 ? l : s) - hero.x, (axis === 1 ? s : l) - hero.z) - 55);
        if (d < bd) {
          bd = d;
          bs = s;
          best = { axis, road, seg, dir: this.rng.chance(0.5) ? 1 : -1, lane: 0 };
        }
      }));
    }
    Object.assign(c, best!, { s: bs, v: 12 });
    this.decide(c);
    this.locate(c, 1);
    this.cars.push(c);
    this.runner = c;
    return c;
  }

  endRunner() {
    if (!this.runner) return;
    const c = this.runner;
    c.runner = false;
    this.runner = null;
    const i = this.cars.indexOf(c);
    if (i >= 0) this.cars.splice(i, 1);
    this.free(c);
  }

  private assignBodies(hero: Vector3, dt: number) {
    this.slotT -= dt;
    if (this.slotT <= 0) {
      this.slotT = 0.2;
      const near = this.cars.filter((c) => c.y > -50).map((c) => ({ c, d: c.runner ? 0 : (c.x - hero.x) ** 2 + (c.z - hero.z) ** 2 })).sort((a, b) => a.d - b.d).slice(0, this.slots.length);
      const keep = new Set(near.filter((n) => n.d < 80 * 80).map((n) => n.c));
      for (const c of this.cars) if (c.slot >= 0 && !keep.has(c)) this.free(c);
      for (const c of keep) {
        if (c.slot >= 0) continue;
        const i = this.slots.findIndex((s) => !s.car);
        if (i < 0) break;
        c.slot = i;
        this.slots[i].car = c;
        this.slots[i].fresh = true;
      }
    }
    for (const s of this.slots) {
      const c = s.car;
      if (!c) continue;
      const h = CAR_SIZE[c.kind][1];
      _p.set(c.x, c.y + 0.24 + h, c.z);
      _q.multiplyQuaternions(_qy.setFromAxisAngle(UP, c.yaw), _qx.setFromAxisAngle(RX, -c.pitch));
      if (s.fresh) {
        s.fresh = false;
        const [hx, hy, hz] = CAR_SIZE[c.kind];
        s.body.collider(0).setHalfExtents({ x: hx, y: hy, z: hz });
        s.body.setTranslation(_p, true);
        s.body.setRotation(_q, true);
      }
      s.body.setNextKinematicTranslation(_p);
      s.body.setNextKinematicRotation(_q);
    }
  }

  carOfBody(body: Body | null): Car | null {
    return body ? this.slots.find((s) => s.body.handle === body.handle)?.car ?? null : null;
  }

  update(dt: number, hero: Vector3, camDir: Vector3) {
    const t = shared.uTime.value;
    let budget = 2;
    for (const c of this.cars) {
      const d = Math.hypot(c.x - hero.x, c.z - hero.z);
      if (!c.runner && (c.y < -50 || d > 250 || c.wait > 45)) {
        if (budget-- > 0) {
          this.free(c);
          this.spawn(c, hero, camDir, c.y < -50 && c.wait === 0);
        }
        if (c.y < -50) continue;
      }
      if (!c.runner) c.snare = approach(c.snare, 0, dt * 0.2);
      this.drive(c, dt, hero, t);
    }
    this.assignBodies(hero, dt);
  }

  draw(cam: Vector3, camDir: Vector3, halos: Halos) {
    const night = shared.uNight.value;
    const n = [0, 0, 0, 0];
    for (const c of this.cars) {
      if (c.y < -50) continue;
      const x = c.x - cam.x, z = c.z - cam.z, d = Math.hypot(x, z);
      if (d > 260 || (d > 18 && (x * camDir.x + z * camDir.z) / d < 0.15 && Math.abs(camDir.y) < 0.7)) continue;
      const i = n[c.kind]++;
      if (i >= 50) continue;
      _q.multiplyQuaternions(_qy.setFromAxisAngle(UP, c.yaw), _qx.setFromAxisAngle(RX, -c.pitch));
      this.meshes[c.kind].setMatrixAt(i, _m.compose(_p.set(c.x, c.y, c.z), _q, _s));
      (this.inst[c.kind].array as Float32Array).set([c.color.r, c.color.g, c.color.b, c.stopped && !c.runner ? -1 : c.lit], i * 4);
      if (night > 0.05 && d < 190) {
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), L = CAR_SIZE[c.kind][2], hy = c.y + 0.66;
        const front = -(fx * x + fz * z) / Math.max(d, 1);
        for (const s of [-0.6, 0.6]) {
          const ox = fz * s, oz = -fx * s;
          if (front > 0.1) halos.add(c.x + fx * L + ox, hy, c.z + fz * L + oz, 1.7, 1, 0.93, 0.78, night * front * 0.9);
          else halos.add(c.x - fx * L + ox, hy + 0.08, c.z - fz * L + oz, 0.9, 1, 0.12, 0.06, night * -front * 0.8);
        }
      }
    }
    this.meshes.forEach((m, k) => {
      m.count = Math.min(50, n[k]);
      m.visible = m.count > 0;
      if (m.visible) m.instanceMatrix.needsUpdate = this.inst[k].needsUpdate = true;
    });
  }

  /** Ближайшие машины для звука двигателей. */
  nearest(p: Vector3, n: number) {
    return this.cars.filter((c) => c.y > -50).map((c) => ({ x: c.x, y: c.y, z: c.z, v: c.v, big: c.kind === 2, d: (c.x - p.x) ** 2 + (c.z - p.z) ** 2 })).sort((a, b) => a.d - b.d).slice(0, n);
  }
}

const WAGON = 16.4;

/** Поезда надземного метро: настоящие движущиеся платформы, на крыше можно прокатиться. */
export class Trains {
  readonly mesh: InstancedMesh;
  private inst: InstancedBufferAttribute;
  private list: { z: number; v: number; dir: 1 | -1; x: number; goal: number; stop: number; bodies: Body[] }[] = [];
  private stops: number[];

  constructor(plan: CityPlan, phys: PhysicsWorld, mat: Material) {
    const R = plan.rail;
    this.stops = [R.z0 + 34, ...R.stations, R.z1 - 34];
    const steel = '#c9ccc9';
    const parts = [
      { g: new BoxGeometry(2.7, 2.5, WAGON - 0.5).translate(0, 1.75, 0), c: steel, r: 0.34, m: 0.55 },
      { g: new BoxGeometry(2.4, 0.3, WAGON - 0.9).translate(0, 3.12, 0), c: '#8f9593', r: 0.5, m: 0.4 },
      { g: new BoxGeometry(2.74, 0.36, WAGON - 0.48).translate(0, 0.86, 0), c: '#b5452e', r: 0.4 },
      { g: new BoxGeometry(2.3, 0.5, WAGON - 1.4).translate(0, 0.35, 0), c: '#1f2326' },
      { g: new BoxGeometry(1.7, 0.36, 3).translate(0, 3.4, -3), c: '#6f7674' },
    ] as Parameters<typeof assemble>[0];
    for (const s of [-1, 1]) for (let k = 0; k < 6; k++) parts.push({ g: new BoxGeometry(0.03, 0.95, 1.9).translate(s * 1.36, 2.12, -6.4 + k * 2.55), c: '#ffeccb', e: EMI.WINDOW, r: 0.1 });
    for (const s of [-1, 1]) parts.push({ g: new BoxGeometry(1.8, 0.95, 0.03).translate(0, 2.2, s * (WAGON / 2 - 0.24)), c: '#20303a', r: 0.08, m: 0.5 }, { g: new BoxGeometry(1.6, 0.14, 0.04).translate(0, 1.2, s * (WAGON / 2 - 0.24)), c: '#fff4dc', e: EMI.HEAD });
    const g = assemble(parts);
    this.mesh = new InstancedMesh(g, mat, 6);
    this.inst = new InstancedBufferAttribute(new Float32Array(24).fill(1), 4);
    g.setAttribute('aInst', this.inst);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    for (let k = 0; k < 2; k++) {
      const bodies = Array.from({ length: 3 }, () => phys.addKinematicBox(1.35, 1.62, WAGON / 2 - 0.25, Layer.VEHICLE, { kind: 'vehicle', web: true, cling: true, id: 100 + k }).body);
      const t = { z: k === 0 ? this.stops[1] : this.stops[2], v: 0, dir: (k === 0 ? 1 : -1) as 1 | -1, x: R.x + (k === 0 ? -1.85 : 1.85), goal: k === 0 ? 2 : 1, stop: 3 + k * 5, bodies };
      this.list.push(t);
      bodies.forEach((b, i) => b.setTranslation({ x: t.x, y: RAIL_Y + 1.9, z: t.z + (i - 1) * WAGON }, true));
    }
  }

  update(dt: number) {
    let n = 0;
    for (const t of this.list) {
      if (t.stop > 0) {
        t.stop -= dt;
        t.v = 0;
      } else {
        const left = (this.stops[t.goal] - t.z) * t.dir;
        const lim = Math.min(19, Math.sqrt(Math.max(0.02, 2 * 2.1 * left)));
        t.v = Math.min(t.v + 2.2 * dt, lim);
        t.z += t.v * t.dir * dt;
        if (left < 0.15) {
          t.stop = 6;
          if (t.goal === 0 || t.goal === this.stops.length - 1) t.dir = -t.dir as 1 | -1;
          t.goal += t.dir;
        }
      }
      for (let i = 0; i < 3; i++) {
        const z = t.z + (i - 1) * WAGON;
        t.bodies[i].setNextKinematicTranslation(_p.set(t.x, RAIL_Y + 1.9, z));
        this.mesh.setMatrixAt(n++, _m.makeTranslation(t.x, RAIL_Y + 0.22, z));
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  get all() {
    return this.list;
  }
}
