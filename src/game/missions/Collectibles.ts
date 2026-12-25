import { InstancedMesh, LatheGeometry, Matrix4, MeshStandardMaterial, Quaternion, Vector2, Vector3 } from 'three';
import { RNG } from '../core/math';
import type { Halos } from '../render/Halos';
import { shared } from '../render/materials';
import { type CityPlan, RAIL_Y } from '../world/CityPlan';

const _m = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3();
const _p = new Vector3();
const UP = new Vector3(0, 1, 0);

/** Сорок шёлковых коконов на самых высоких и неудобных местах города. */
export class Collectibles {
  readonly mesh: InstancedMesh;
  readonly spots: Vector3[] = [];
  readonly taken = new Set<number>();

  constructor(plan: CityPlan) {
    const lm = plan.landmark, site = plan.site, R = plan.rail;
    this.spots.push(new Vector3(lm.x, lm.top, lm.z + 2.4), new Vector3(lm.x + 7, 242, lm.z + 7), new Vector3(site.x - 14, 8 * 4.4, site.z + 8));
    for (const b of plan.bridges) if (b.kind === 'suspension') for (const t of [0.24, 0.76]) this.spots.push(new Vector3(b.x0 + (b.x1 - b.x0) * t, b.rise * Math.sin(Math.PI * t) + 48, b.z));
    for (const z of R.stations) this.spots.push(new Vector3(R.x, RAIL_Y + 6.05, z + 18));
    const rng = new RNG(31);
    const roofs = plan.roofs.filter((r) => r.open && r.y > 22 && Math.min(r.w, r.d) > 6).sort((a, b) => a.x * 13.1 + a.z * 7.7 - b.x * 13.1 - b.z * 7.7);
    for (let k = 0; k < 4000 && this.spots.length < 40; k++) {
      const r = rng.pick(roofs), p = new Vector3(r.x + (rng.chance(0.5) ? 1 : -1) * (r.w / 2 - 1.3), r.y, r.z + (rng.chance(0.5) ? 1 : -1) * (r.d / 2 - 1.3));
      if (this.spots.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 105 - k * 0.02)) this.spots.push(p);
    }
    const prof = [[0, 0], [0.12, 0.03], [0.24, 0.18], [0.29, 0.42], [0.26, 0.68], [0.17, 0.88], [0.05, 0.98], [0, 1]].map(([x, y]) => new Vector2(x, y));
    const g = new LatheGeometry(prof, 12);
    this.mesh = new InstancedMesh(g, new MeshStandardMaterial({ color: '#f4e6c4', emissive: '#ffb94a', emissiveIntensity: 0.9, roughness: 0.5 }), this.spots.length);
    this.mesh.frustumCulled = false;
  }

  load(ids: number[]) {
    this.taken.clear();
    for (const i of ids) this.taken.add(i);
  }

  /** @returns номер подобранного кокона или -1 */
  update(hero: Vector3, halos: Halos): number {
    const t = shared.uTime.value;
    let got = -1;
    this.spots.forEach((p, i) => {
      const off = this.taken.has(i);
      // Без клонирования: сорок коконов каждый кадр — это восемьдесят вектор-объектов мусора.
      _m.compose(_p.set(p.x, p.y + 0.35 + Math.sin(t * 1.8 + i) * 0.08, p.z), _q.setFromAxisAngle(UP, t * 0.8 + i), _s.setScalar(off ? 0 : 1.15));
      this.mesh.setMatrixAt(i, _m);
      if (off) return;
      const d = Math.hypot(p.x - hero.x, p.y + 0.8 - hero.y, p.z - hero.z);
      if (d < 260) halos.add(p.x, p.y + 0.9, p.z, 2.6, 1, 0.72, 0.3, 0.35 + 0.15 * Math.sin(t * 3 + i));
      if (d < 2.4 && got < 0) got = i;
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (got >= 0) this.taken.add(got);
    return got;
  }
}
