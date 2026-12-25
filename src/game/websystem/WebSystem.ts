import { Group, MeshStandardMaterial, Vector3 } from 'three';
import type { Effects, Sfx } from '../core/Services';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { enhance } from '../render/materials';
import type { CityPlan } from '../world/CityPlan';
import { AnchorFinder, type Hand, type ZipTarget } from './AnchorFinder';
import { Rope } from './Rope';
import { Strand } from './Strand';

const FLY_SPEED = 270;

interface Held {
  strand: Strand;
  hand: Hand;
  /** Подвижная цель (враг, автомобиль): точка пересчитывается каждый кадр. */
  follow: ((out: Vector3) => void) | null;
}

/** Нити героя: поиск опор, физический канат, видимая геометрия и расход шёлка. */
export class WebSystem {
  readonly group = new Group();
  readonly finder: AnchorFinder;
  readonly rope = new Rope();
  /** Текущая цель рывка для маркера на экране. */
  readonly zipTarget: ZipTarget = { kind: 'perch', point: new Vector3(), normal: new Vector3() };
  hasZip = false;
  nextHand: Hand = 'R';
  /** Заряды для выстрелов и рывков; восстанавливаются сами. */
  silk = 6;
  maxSilk = 6;
  private strands: Strand[] = [];
  private held: Held[] = [];
  private sfx: Sfx;
  private fx: Effects;
  private zipTimer = 0;

  constructor(phys: PhysicsWorld, plan: CityPlan, sfx: Sfx, fx: Effects) {
    this.finder = new AnchorFinder(phys, plan);
    this.sfx = sfx;
    this.fx = fx;
    const mat = enhance(new MeshStandardMaterial({ color: '#fff4df', emissive: '#ffe2b0', emissiveIntensity: 0.32, roughness: 0.35 }), 'strand');
    for (let i = 0; i < 10; i++) {
      const s = new Strand(mat);
      s.mesh.castShadow = i < 4;
      this.strands.push(s);
      this.group.add(s.mesh);
    }
  }

  private free(): Strand {
    return this.strands.find((s) => s.mode === 'idle') ?? this.strands.find((s) => s.mode === 'free') ?? this.strands[0];
  }

  otherHand(h: Hand): Hand {
    return h === 'L' ? 'R' : 'L';
  }

  /** Выпускает удерживаемую нить. onHit сработает, когда она долетит до цели. */
  fire(hand: Hand, from: Vector3, target: Vector3, normal: Vector3 | null, onHit: (() => void) | null, follow: Held['follow'] = null): Strand {
    this.releaseHand(hand);
    const s = this.free();
    const pt = target.clone();
    const n = normal?.clone() ?? null;
    s.shoot(from, target, FLY_SPEED, () => {
      if (n) this.fx.splat(pt, n, 0.55);
      this.sfx.play('attach', { vol: 0.55, at: pt });
      onHit?.();
    });
    this.held.push({ strand: s, hand, follow });
    this.sfx.play('shot', { vol: 0.8, rate: 0.94 + Math.random() * 0.14 });
    return s;
  }

  releaseHand(hand: Hand, vel?: Vector3) {
    this.held = this.held.filter((h) => {
      if (h.hand !== hand) return true;
      h.strand.release(vel);
      return false;
    });
  }

  releaseAll(vel?: Vector3) {
    for (const h of this.held) h.strand.release(vel);
    this.held.length = 0;
  }

  /** Нить без удержания: выстрел, который гаснет сам. */
  tracer(from: Vector3, to: Vector3) {
    const s = this.free();
    s.shoot(from, to, FLY_SPEED * 1.2, () => s.release());
  }

  isHolding(hand: Hand) {
    return this.held.some((h) => h.hand === hand);
  }
  targetOf(hand: Hand): Vector3 | null {
    return this.held.find((h) => h.hand === hand)?.strand.target ?? null;
  }

  spend(n: number): boolean {
    if (this.silk < n) {
      this.sfx.play('fail', { vol: 0.5 });
      return false;
    }
    this.silk -= n;
    return true;
  }

  /** Обновляет маркер рывка (10 раз в секунду достаточно). */
  scanZip(dt: number, eye: Vector3, dir: Vector3, from: Vector3, range: number) {
    this.zipTimer -= dt;
    if (this.zipTimer > 0) return;
    this.zipTimer = 0.1;
    this.hasZip = this.finder.zip(eye, dir, from, range, this.zipTarget);
  }

  update(dt: number, handL: Vector3, handR: Vector3, cam: Vector3, regen: number) {
    this.silk = Math.min(this.maxSilk, this.silk + dt * regen);
    for (const h of this.held) {
      h.strand.hand.copy(h.hand === 'L' ? handL : handR);
      if (h.follow) h.follow(h.strand.target);
      h.strand.tight = this.rope.active ? Math.min(1, 0.35 + this.rope.tension / 55) : 0.9;
    }
    for (const s of this.strands) s.update(dt, cam);
  }
}
