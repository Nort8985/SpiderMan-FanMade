import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';

/** Слои столкновений. */
export const Layer = {
  STATIC: 1,
  PLAYER: 2,
  ENEMY: 4,
  VEHICLE: 8,
  DEBRIS: 16,
} as const;

/** Всё, по чему можно ходить и во что можно упереться. */
export const SOLID = Layer.STATIC | Layer.VEHICLE;

export type SurfaceKind = 'building' | 'ground' | 'bridge' | 'prop' | 'lamp' | 'tree' | 'vehicle' | 'enemy' | 'debris' | 'player';

export interface Surface {
  kind: SurfaceKind;
  /** Можно ли крепить нить. */
  web: boolean;
  /** Можно ли ползать и бегать по стене. */
  cling: boolean;
  body: RAPIER.RigidBody | null;
  id: number;
}

export interface Hit {
  point: Vector3;
  normal: Vector3;
  dist: number;
  surface: Surface;
}

export const makeHit = (): Hit => ({ point: new Vector3(), normal: new Vector3(), dist: 0, surface: NO_SURFACE });
export const NO_SURFACE: Surface = { kind: 'ground', web: false, cling: false, body: null, id: -1 };

const groups = (member: number, mask: number) => ((member & 0xffff) << 16) | (mask & 0xffff);
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };

/** Тонкая обёртка над Rapier: удобные запросы и реестр поверхностей. */
export class PhysicsWorld {
  readonly world: RAPIER.World;
  private surfaces = new Map<number, Surface>();
  private ray_ = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });

  static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    return new PhysicsWorld();
  }

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -22, z: 0 });
    this.world.timestep = 1 / 60;
  }

  surfaceOf(c: RAPIER.Collider): Surface {
    return this.surfaces.get(c.handle) ?? NO_SURFACE;
  }

  /** Неподвижный бокс: центр, полуразмеры, поворот вокруг Y или полный кватернион. */
  addBox(x: number, y: number, z: number, hx: number, hy: number, hz: number, s: Partial<Surface> & { kind: SurfaceKind }, rot?: number | Quaternion): RAPIER.Collider {
    const d = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.7).setCollisionGroups(groups(Layer.STATIC, 0xffff));
    if (typeof rot === 'number') {
      if (rot !== 0) d.setRotation({ x: 0, y: Math.sin(rot / 2), z: 0, w: Math.cos(rot / 2) });
    } else if (rot) d.setRotation(rot);
    return this.register(this.world.createCollider(d), s);
  }

  addCylinder(x: number, y: number, z: number, halfH: number, r: number, s: Partial<Surface> & { kind: SurfaceKind }): RAPIER.Collider {
    const d = RAPIER.ColliderDesc.cylinder(halfH, r).setTranslation(x, y, z).setFriction(0.7).setCollisionGroups(groups(Layer.STATIC, 0xffff));
    return this.register(this.world.createCollider(d), s);
  }

  register(c: RAPIER.Collider, s: Partial<Surface> & { kind: SurfaceKind }): RAPIER.Collider {
    this.surfaces.set(c.handle, { web: true, cling: true, body: null, id: -1, ...s });
    return c;
  }

  addKinematicBox(hx: number, hy: number, hz: number, layer: number, s: Partial<Surface> & { kind: SurfaceKind }): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -500, 0));
    const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.6).setCollisionGroups(groups(layer, 0xffff)), body);
    this.register(collider, { ...s, body });
    return { body, collider };
  }

  addKinematicCapsule(halfH: number, r: number, layer: number, mask: number, s: Partial<Surface> & { kind: SurfaceKind }) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -400, 0));
    const collider = this.world.createCollider(RAPIER.ColliderDesc.capsule(halfH, r).setCollisionGroups(groups(layer, mask)), body);
    this.register(collider, { ...s, body });
    return { body, collider };
  }

  /** Динамическая капсула без вращения — тело противника. */
  addCharacter(halfH: number, r: number, mass: number, layer: number, mask: number, s: Partial<Surface> & { kind: SurfaceKind }) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, -300, 0).lockRotations().setLinearDamping(0.1).setCcdEnabled(true));
    const vol = Math.PI * r * r * (2 * halfH) + (4 / 3) * Math.PI * r ** 3;
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfH, r).setDensity(mass / vol).setFriction(0.05).setRestitution(0.05).setCollisionGroups(groups(layer, mask)), body);
    this.register(collider, { ...s, body });
    return { body, collider };
  }

  addDynamicBox(hx: number, hy: number, hz: number, mass: number, s: Partial<Surface> & { kind: SurfaceKind }) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, -300, 0).setLinearDamping(0.1).setAngularDamping(0.4));
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setDensity(mass / (8 * hx * hy * hz)).setFriction(0.7).setRestitution(0.2)
        .setCollisionGroups(groups(Layer.DEBRIS, Layer.STATIC | Layer.VEHICLE | Layer.DEBRIS | Layer.ENEMY)), body);
    this.register(collider, { ...s, body });
    return { body, collider };
  }

  remove(body: RAPIER.RigidBody) {
    for (let i = 0; i < body.numColliders(); i++) this.surfaces.delete(body.collider(i).handle);
    this.world.removeRigidBody(body);
  }

  /** Луч. Направление должно быть единичным. Возвращает true и заполняет out при попадании. */
  ray(o: Vector3, d: Vector3, max: number, mask: number, out: Hit, filter?: (s: Surface) => boolean): boolean {
    const r = this.ray_;
    r.origin = o;
    r.dir = d;
    const h = this.world.castRayAndGetNormal(r, max, true, undefined, groups(0xffff, mask), undefined, undefined, filter ? (c) => filter(this.surfaceOf(c)) : undefined);
    if (!h) return false;
    out.dist = h.timeOfImpact;
    out.point.copy(o).addScaledVector(d, h.timeOfImpact);
    out.normal.set(h.normal.x, h.normal.y, h.normal.z);
    out.surface = this.surfaceOf(h.collider);
    return true;
  }

  /** Есть ли препятствие между точками (без учёта самих концов). */
  blocked(a: Vector3, b: Vector3, mask: number, slack = 0.35): boolean {
    _t.subVectors(b, a);
    const l = _t.length();
    if (l < slack * 2) return false;
    _t.multiplyScalar(1 / l);
    const r = this.ray_;
    r.origin = a;
    r.dir = _t;
    return this.world.castRay(r, l - slack, true, undefined, groups(0xffff, mask)) !== null;
  }

  /** Протаскивание формы вдоль единичного направления d на расстояние max с зазором skin. */
  sweep(shape: RAPIER.Shape, p: Vector3, d: Vector3, max: number, skin: number, mask: number, out: Hit): boolean {
    const h = this.world.castShape(p, IDENTITY, d, shape, skin, max, false, undefined, groups(0xffff, mask));
    if (!h) return false;
    out.dist = h.time_of_impact;
    out.normal.set(h.normal1.x, h.normal1.y, h.normal1.z);
    out.point.set(h.witness1.x, h.witness1.y, h.witness1.z);
    out.surface = this.surfaceOf(h.collider);
    return true;
  }

  overlaps(shape: RAPIER.Shape, p: Vector3, mask: number): boolean {
    return this.world.intersectionWithShape(p, IDENTITY, shape, undefined, groups(0xffff, mask)) !== null;
  }

  /** Выталкивает форму из пересечений (например, если на героя наехал автомобиль). */
  depenetrate(shape: RAPIER.Shape, p: Vector3, mask: number): boolean {
    let moved = false;
    for (let it = 0; it < 4; it++) {
      _found.length = 0;
      this.world.intersectionsWithShape(p, IDENTITY, shape, (c) => {
        _found.push(c);
        return _found.length < 6;
      }, undefined, groups(0xffff, mask));
      if (_found.length === 0) break;
      let any = false;
      for (const c of _found) {
        const ct = c.contactShape(shape, p, IDENTITY, 0.01);
        if (ct && ct.distance < -0.0005) {
          const k = Math.min(0.6, -ct.distance + 0.002);
          p.x += ct.normal1.x * k;
          p.y += ct.normal1.y * k;
          p.z += ct.normal1.z * k;
          any = moved = true;
        }
      }
      if (!any) break;
    }
    return moved;
  }

  step(dt: number) {
    this.world.timestep = Math.max(1 / 240, Math.min(1 / 25, dt));
    this.world.step();
  }

  dispose() {
    this.world.free();
    this.surfaces.clear();
  }
}
const _t = new Vector3();
const _found: RAPIER.Collider[] = [];

export const capsule = (halfH: number, r: number) => new RAPIER.Capsule(halfH, r);
export const ball = (r: number) => new RAPIER.Ball(r);
export type Shape = RAPIER.Shape;
export type Body = RAPIER.RigidBody;
