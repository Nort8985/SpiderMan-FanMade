import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Vector3 } from 'three';
import type { EventBus } from '../core/Events';
import type { Effects, Sfx } from '../core/Services';
import { makeHit, type PhysicsWorld, SOLID } from '../physics/PhysicsWorld';
import type { Player } from '../player/Player';
import { Enemy } from './Enemy';
import type { EnemyType } from './enemyModel';

interface Bolt { mesh: Mesh; vel: Vector3; life: number; dmg: number; from: Enemy }

const _d = new Vector3();
const _t = new Vector3();
const _hit = makeHit();

/** Пул противников, очередь на атаку, снаряды. */
export class EnemyManager {
  readonly group = new Group();
  readonly list: Enemy[] = [];
  time = 0;
  /** Сложность растёт с уровнем героя. */
  hpScale = 1;
  dmgScale = 1;
  /** Удар врага прилетел в момент уклонения. */
  onEvaded: ((e: Enemy) => void) | null = null;
  onOut: ((e: Enemy, how: string) => void) | null = null;
  readonly phys: PhysicsWorld;
  readonly sfx: Sfx;
  readonly fx: Effects;
  readonly player: Player;
  private events: EventBus;
  private pool = new Map<EnemyType, Enemy[]>();
  private bolts: Bolt[] = [];
  private lasers: Mesh[] = [];
  private tokenT = 0;

  constructor(phys: PhysicsWorld, player: Player, events: EventBus, sfx: Sfx, fx: Effects) {
    this.phys = phys;
    this.player = player;
    this.events = events;
    this.sfx = sfx;
    this.fx = fx;
    const g = new CylinderGeometry(0.022, 0.03, 0.34, 6).rotateX(Math.PI / 2);
    const m = new MeshStandardMaterial({ color: '#ffb45a', emissive: '#ff7a1f', emissiveIntensity: 4 });
    for (let i = 0; i < 12; i++) {
      const mesh = new Mesh(g, m);
      mesh.visible = false;
      this.group.add(mesh);
      this.bolts.push({ mesh, vel: new Vector3(), life: 0, dmg: 0, from: null as unknown as Enemy });
    }
    const lg = new BoxGeometry(0.014, 0.014, 1).translate(0, 0, 0.5);
    for (let i = 0; i < 4; i++) {
      const l = new Mesh(lg, new MeshBasicMaterial({ color: '#ff4a2a', transparent: true, opacity: 0.5 }));
      l.visible = false;
      this.group.add(l);
      this.lasers.push(l);
    }
  }

  spawn(type: EnemyType, x: number, y: number, z: number, yaw: number, group: string, onOut?: (e: Enemy, how: string) => void): Enemy {
    let list = this.pool.get(type);
    if (!list) this.pool.set(type, (list = []));
    let e = list.find((q) => !q.active);
    if (!e) {
      e = new Enemy(type, this.phys, this);
      list.push(e);
      this.group.add(e.model.root);
    }
    e.spawn(x, y, z, yaw);
    e.group = group;
    e.phase2 = Math.random() * 10;
    e.onOut = onOut ?? null;
    if (!this.list.includes(e)) this.list.push(e);
    return e;
  }

  /** Создаёт по одному телу каждого типа заранее, чтобы первая встреча не вызвала рывка. */
  warm(types: EnemyType[]) {
    for (const t of types) {
      if (this.pool.has(t)) continue;
      const e = new Enemy(t, this.phys, this);
      this.pool.set(t, [e]);
      this.group.add(e.model.root);
    }
  }

  /** Живые противники, представляющие угрозу. */
  get alive(): Enemy[] {
    return this.list.filter((e) => e.active && !e.out);
  }
  /** Сколько врагов сейчас дерётся с героем. */
  get engaged(): number {
    let n = 0;
    for (const e of this.list) if (e.active && !e.out && e.aware && e.pos.distanceToSquared(this.player.pos) < 900) n++;
    return n;
  }

  clearGroup(group: string) {
    for (const e of this.list) if (e.active && e.group === group) e.despawn();
  }

  alertGroup(src: Enemy) {
    src.alert();
    for (const e of this.list) if (e !== src && e.active && !e.out && (e.group === src.group || e.pos.distanceTo(src.pos) < 14) && e.pos.distanceTo(src.pos) < 30) e.alert();
  }

  reportOut(e: Enemy, how: string) {
    this.sfx.play(how === 'ko' ? 'ko' : 'splat', { vol: 0.8, at: e.pos });
    this.events.emit('enemyDown', { type: e.type, method: how });
    this.onOut?.(e, how);
  }

  hurtHero(e: Enemy, dmg: number, knock: number) {
    const p = this.player;
    if (p.invuln > 0) {
      this.onEvaded?.(e);
      return;
    }
    if (p.damage(dmg * this.dmgScale, e.pos, knock)) {
      this.sfx.play(e.heavy ? 'heavy' : 'punch', { vol: 0.8 });
      this.fx.sparks(_t.copy(p.pos).setY(p.pos.y + 0.3), _d.subVectors(p.pos, e.pos).normalize(), 0.7, '#ff8a5a');
      this.fx.hitStop(0.05);
    }
  }

  shoot(e: Enemy, hero: Vector3) {
    const b = this.bolts.find((q) => q.life <= 0);
    if (!b) return;
    b.mesh.position.copy(e.pos);
    b.mesh.position.x += Math.sin(e.yaw) * 0.7;
    b.mesh.position.y += 0.52;
    b.mesh.position.z += Math.cos(e.yaw) * 0.7;
    // Небольшое упреждение по скорости героя.
    const d = b.mesh.position.distanceTo(hero);
    _t.copy(hero).addScaledVector(this.player.vel, Math.min(0.32, d / 36) * 0.5);
    b.vel.subVectors(_t, b.mesh.position).normalize().multiplyScalar(36);
    b.mesh.lookAt(_t);
    b.mesh.visible = true;
    b.life = 1.6;
    b.dmg = e.spec.damage;
    b.from = e;
    this.fx.sparks(b.mesh.position, _d.copy(b.vel).normalize(), 0.5, '#ffb060');
  }

  update(dt: number) {
    this.time += dt;
    const p = this.player, hero = p.pos, alive = p.hp > 0;
    this.tokenT -= dt;
    if (this.tokenT <= 0) {
      this.tokenT = 0.22;
      const act = this.list.filter((e) => e.active && !e.out && e.aware && e.state !== 'idle');
      const melee = act.filter((e) => e.type !== 'gunner'), guns = act.filter((e) => e.type === 'gunner');
      const busy = (l: Enemy[]) => l.filter((e) => e.token || e.state === 'windup' || e.state === 'strike' || e.state === 'charge').length;
      const give = (l: Enemy[], max: number) => {
        if (busy(l) >= max) return;
        const c = l.filter((e) => !e.token && e.state === 'chase' && e.cool <= 0.4).sort((a, b) => a.pos.distanceToSquared(hero) - b.pos.distanceToSquared(hero))[0];
        if (c) c.token = true;
      };
      give(melee, act.length > 5 ? 3 : 2);
      give(guns, 1);
      // Право на атаку отбирается, если враг застрял далеко.
      for (const e of melee) if (e.token && e.state === 'chase' && e.pos.distanceTo(hero) > 12 && melee.length > 1) e.token = false;
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      if (!e.active) {
        this.list.splice(i, 1);
        continue;
      }
      e.update(dt, hero, alive);
    }
    // Мягкое расталкивание, чтобы толпа не слипалась.
    for (let i = 0; i < this.list.length; i++) for (let j = i + 1; j < this.list.length; j++) {
      const a = this.list[i], b = this.list[j];
      if (a.out || b.out) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz);
      if (d > 1.5 || d < 0.01 || Math.abs(a.pos.y - b.pos.y) > 2) continue;
      const k = ((1.5 - d) / d) * 5 * dt;
      a.body.setLinvel({ x: a.vel.x - dx * k, y: a.vel.y, z: a.vel.z - dz * k }, true);
      b.body.setLinvel({ x: b.vel.x + dx * k, y: b.vel.y, z: b.vel.z + dz * k }, true);
    }

    let li = 0;
    for (const e of this.list) {
      if (e.type !== 'gunner' || e.state !== 'windup' || li >= this.lasers.length) continue;
      const l = this.lasers[li++];
      l.position.set(e.pos.x + Math.sin(e.yaw) * 0.6, e.pos.y + 0.52, e.pos.z + Math.cos(e.yaw) * 0.6);
      l.lookAt(hero);
      l.scale.set(1, 1, l.position.distanceTo(hero));
      (l.material as MeshBasicMaterial).opacity = 0.2 + 0.6 * (e.t / e.spec.wind) ** 2;
      l.visible = true;
    }
    for (; li < this.lasers.length; li++) this.lasers[li].visible = false;

    for (const b of this.bolts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      const step = b.vel.length() * dt;
      _d.copy(b.vel).normalize();
      const wall = this.phys.ray(b.mesh.position, _d, step, SOLID, _hit);
      // Ближайшая точка траектории к телу героя.
      _t.subVectors(hero, b.mesh.position);
      const k = Math.max(0, Math.min(step, _t.dot(_d)));
      _t.copy(b.mesh.position).addScaledVector(_d, k);
      const hx = _t.x - hero.x, hz = _t.z - hero.z, hy = Math.abs(_t.y - hero.y);
      if (alive && hx * hx + hz * hz < 0.24 && hy < 0.95 && (!wall || k < _hit.dist)) {
        this.hurtHero(b.from, b.dmg, 2.5);
        this.sfx.play('boltHit', { vol: 0.7 });
        b.life = 0;
      } else if (wall) {
        this.fx.sparks(_hit.point, _hit.normal, 0.5);
        this.sfx.play('boltHit', { vol: 0.5, at: _hit.point });
        b.life = 0;
      } else b.mesh.position.addScaledVector(b.vel, dt);
      if (b.life <= 0) b.mesh.visible = false;
    }
  }
}
