import { Quaternion, Vector3 } from 'three';
import type { PhysicsWorld, SurfaceKind } from '../physics/PhysicsWorld';
import { type Bridge, type CityPlan, CURB, type PropType, RAIL_Y } from './CityPlan';

/** Коллайдеры реквизита: [центр x,y,z, полуразмеры x,y,z] в локальных координатах. */
const PROP_BOXES: Partial<Record<PropType, { kind: SurfaceKind; boxes: number[][] }>> = {
  lamp: { kind: 'lamp', boxes: [[0, 3.6, 0, 0.13, 3.6, 0.13], [0, 7.15, 0.9, 0.14, 0.1, 1.05]] },
  signal: { kind: 'lamp', boxes: [[0, 2.7, 0, 0.12, 2.7, 0.12]] },
  tree: { kind: 'tree', boxes: [[0, 3.1, 0, 0.26, 3.1, 0.26]] },
  bench: { kind: 'prop', boxes: [[0, 0.24, 0, 0.85, 0.24, 0.28]] },
  bin: { kind: 'prop', boxes: [[0, 0.45, 0, 0.27, 0.45, 0.27]] },
  hydrant: { kind: 'prop', boxes: [[0, 0.36, 0, 0.16, 0.36, 0.16]] },
  bollard: { kind: 'prop', boxes: [[0, 0.42, 0, 0.11, 0.42, 0.11]] },
  ac: { kind: 'prop', boxes: [[0, 0.62, 0, 0.95, 0.62, 0.7]] },
  tank: { kind: 'prop', boxes: [[0, 3.5, 0, 1.25, 1.75, 1.25], [-0.95, 0.9, -0.95, 0.12, 0.9, 0.12], [0.95, 0.9, -0.95, 0.12, 0.9, 0.12], [-0.95, 0.9, 0.95, 0.12, 0.9, 0.12], [0.95, 0.9, 0.95, 0.12, 0.9, 0.12]] },
  vent: { kind: 'prop', boxes: [[0, 0.6, 0, 0.34, 0.6, 0.34]] },
  dish: { kind: 'prop', boxes: [[0, 0.6, 0, 0.4, 0.6, 0.4]] },
  mast: { kind: 'lamp', boxes: [[0, 5, 0, 0.16, 5, 0.16]] },
  solar: { kind: 'prop', boxes: [[0, 0.42, 0, 1, 0.3, 0.75]] },
  planter: { kind: 'prop', boxes: [[0, 0.35, 0, 0.9, 0.35, 0.9]] },
  hatch: { kind: 'building', boxes: [[0, 1.35, 0, 1.5, 1.35, 1.6]] },
  busStop: { kind: 'prop', boxes: [[0, 2.45, 0, 2.1, 0.08, 0.85], [0, 1.2, -0.75, 2.05, 1.2, 0.05]] },
  umbrella: { kind: 'prop', boxes: [[0, 0.38, 0, 0.45, 0.38, 0.45]] },
  crate: { kind: 'prop', boxes: [[0, 0.5, 0, 0.5, 0.5, 0.5]] },
  dumpster: { kind: 'prop', boxes: [[0, 0.7, 0, 1.05, 0.7, 0.65]] },
  kiosk: { kind: 'prop', boxes: [[0, 1.4, 0, 1.4, 1.4, 1]] },
  car: { kind: 'prop', boxes: [[0, 0.55, 0, 0.92, 0.42, 2.2], [0, 1.12, -0.15, 0.78, 0.32, 1.15]] },
  container: { kind: 'prop', boxes: [[0, 1.3, 0, 6.05, 1.3, 1.22]] },
  awning: { kind: 'prop', boxes: [[0, 0.1, 0, 1.75, 0.06, 0.62]] },
  billboard: { kind: 'prop', boxes: [[0, 4.6, 0, 5.2, 2.4, 0.22], [-3.6, 1.1, 0, 0.14, 1.1, 0.14], [3.6, 1.1, 0, 0.14, 1.1, 0.14]] },
};

const _q = new Quaternion();
const _y = new Vector3(0, 0, 1);

/** Точка полотна моста и его наклон для параметра t ∈ [0,1]. */
export function bridgeArc(b: Bridge, t: number) {
  const L = b.x1 - b.x0;
  return { x: b.x0 + L * t, y: b.rise * Math.sin(Math.PI * t), slope: (b.rise * Math.PI * Math.cos(Math.PI * t)) / L };
}

export const PYLON_T = [0.24, 0.76];
export const PYLON_H = 48;
/** Высота главного троса подвесного моста. */
export function cableY(b: Bridge, t: number): number {
  const deck = b.rise * Math.sin(Math.PI * t);
  if (t < PYLON_T[0]) return deck + 1.2 + (PYLON_H - 1.2) * Math.pow(t / PYLON_T[0], 1.35);
  if (t > PYLON_T[1]) return deck + 1.2 + (PYLON_H - 1.2) * Math.pow((1 - t) / (1 - PYLON_T[1]), 1.35);
  const u = (t - 0.5) / (PYLON_T[1] - 0.5);
  return deck * (1 - u * u) + 8 + (PYLON_H + b.rise * Math.sin(Math.PI * PYLON_T[0]) - 8) * u * u;
}
/** Арка над полотном второго моста. */
export const archY = (t: number) => 19 * Math.sin(Math.PI * t) ** 0.85 + 0.6;

export function buildCityColliders(phys: PhysicsWorld, plan: CityPlan): number {
  let n = 0;
  const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number, kind: SurfaceKind, web = true, cling = true, rot?: number | Quaternion) => {
    phys.addBox(x, y, z, hx, hy, hz, { kind, web, cling }, rot);
    n++;
  };
  const b = plan.bounds, r = plan.river;
  // Земля по обе стороны реки; торцы — набережные, по которым можно выбраться из воды.
  box((b.x0 + r.x0) / 2, -5, 0, (r.x0 - b.x0) / 2, 5, (b.z1 - b.z0) / 2, 'ground', false, true);
  box((b.x1 + r.x1) / 2, -5, 0, (b.x1 - r.x1) / 2, 5, (b.z1 - b.z0) / 2, 'ground', false, true);
  // Дно.
  box(0, -9, 0, 1200, 1, 1200, 'ground', false, false);

  for (const p of plan.patches) if (p.kind === 'pave' || p.kind === 'plaza') box(p.x, p.y / 2 - 0.5, p.z, p.w / 2, p.y / 2 + 0.5, p.d / 2, 'ground', false, false);
  for (const v of plan.volumes) box(v.x, v.y + v.h / 2, v.z, v.w / 2, v.h / 2, v.d / 2, 'building');
  for (const d of plan.boxes) if (d.solid) box(d.x, d.y + d.h / 2, d.z, d.w / 2, d.h / 2, d.d / 2, 'building');

  for (const p of plan.props) {
    const spec = PROP_BOXES[p.t];
    if (!spec) continue;
    const c = Math.cos(p.ry), s = Math.sin(p.ry);
    // Мелочь не цепляет нить: только столбы, деревья и крупные конструкции.
    const big = p.t === 'lamp' || p.t === 'tree' || p.t === 'mast' || p.t === 'tank' || p.t === 'billboard' || p.t === 'container' || p.t === 'hatch';
    for (const [x, y, z, hx, hy, hz] of spec.boxes) {
      const k = p.s;
      box(p.x + (x * c + z * s) * k, p.y + y * k, p.z + (-x * s + z * c) * k, hx * k, hy * k, hz * k, spec.kind, big, p.t === 'billboard' || p.t === 'container' || p.t === 'hatch' || p.t === 'tank' || p.t === 'kiosk', p.ry);
    }
  }

  for (const br of plan.bridges) {
    const seg = 14, wid = br.hw + 3.2;
    for (let i = 0; i < seg; i++) {
      const a = bridgeArc(br, i / seg), c = bridgeArc(br, (i + 1) / seg);
      const ang = Math.atan2(c.y - a.y, c.x - a.x), len = Math.hypot(c.x - a.x, c.y - a.y);
      _q.setFromAxisAngle(_y, ang);
      box((a.x + c.x) / 2 + Math.sin(ang) * 0.6, (a.y + c.y) / 2 - Math.cos(ang) * 0.6, br.z, len / 2 + 0.06, 0.6, wid, 'bridge', true, true, _q);
      for (const sd of [-1, 1]) {
        box((a.x + c.x) / 2, (a.y + c.y) / 2 + 0.09, br.z + sd * (br.hw + 1.6), len / 2 + 0.05, 0.09, 1.6, 'bridge', false, false, _q);
        box((a.x + c.x) / 2, (a.y + c.y) / 2 + 0.6, br.z + sd * (wid - 0.12), len / 2 + 0.05, 0.6, 0.1, 'bridge', true, true, _q);
      }
    }
    if (br.kind === 'suspension') {
      for (const t of PYLON_T) {
        const p = bridgeArc(br, t);
        for (const sd of [-1, 1]) box(p.x, p.y + PYLON_H / 2 - 5, br.z + sd * (wid + 1.1), 1.5, PYLON_H / 2 + 5, 1.2, 'bridge');
        for (const h of [15, 31, PYLON_H - 1.2]) box(p.x, p.y + h, br.z, 1.1, 1.2, wid + 1.1, 'bridge');
      }
      const cs = 26;
      for (let i = 0; i < cs; i++) {
        const t0 = i / cs, t1 = (i + 1) / cs, L = br.x1 - br.x0;
        const x0 = br.x0 + L * t0, x1 = br.x0 + L * t1, y0 = cableY(br, t0), y1 = cableY(br, t1);
        _q.setFromAxisAngle(_y, Math.atan2(y1 - y0, x1 - x0));
        for (const sd of [-1, 1]) box((x0 + x1) / 2, (y0 + y1) / 2, br.z + sd * (wid + 1.1), Math.hypot(x1 - x0, y1 - y0) / 2, 0.24, 0.24, 'bridge', true, false, _q);
      }
    } else if (br.kind === 'arch') {
      const cs = 16;
      for (let i = 0; i < cs; i++) {
        const L = br.x1 - br.x0, x0 = br.x0 + (L * i) / cs, x1 = br.x0 + (L * (i + 1)) / cs, y0 = archY(i / cs), y1 = archY((i + 1) / cs);
        _q.setFromAxisAngle(_y, Math.atan2(y1 - y0, x1 - x0));
        for (const sd of [-1, 1]) box((x0 + x1) / 2, (y0 + y1) / 2, br.z + sd * (wid + 0.6), Math.hypot(x1 - x0, y1 - y0) / 2 + 0.1, 0.55, 0.5, 'bridge', true, true, _q);
      }
      for (const t of [0.3, 0.42, 0.58, 0.7]) box(br.x0 + (br.x1 - br.x0) * t, archY(t), br.z, 0.35, 0.4, wid + 0.6, 'bridge');
    }
  }

  // Эстакада метро: опоры, полотно, борта, станции.
  const R = plan.rail;
  const len = R.z1 - R.z0;
  box(R.x, RAIL_Y - 0.55, (R.z0 + R.z1) / 2, 3.9, 0.55, len / 2, 'bridge');
  for (const s of [-1, 1]) box(R.x + s * 3.75, RAIL_Y + 0.4, (R.z0 + R.z1) / 2, 0.14, 0.4, len / 2, 'bridge');
  for (const z of railPillars(plan)) box(R.x, (RAIL_Y - 1.1) / 2, z, 0.7, (RAIL_Y - 1.1) / 2, 0.7, 'bridge');
  for (const z of R.stations) {
    for (const s of [-1, 1]) box(R.x + s * 5.6, RAIL_Y + 0.35, z, 1.8, 0.35, 34, 'bridge');
    box(R.x, RAIL_Y + 5.6, z, 7.6, 0.16, 30, 'bridge');
    for (const s of [-1, 1]) for (let k = -2; k <= 2; k++) box(R.x + s * 6.9, RAIL_Y / 2 + 2.8, z + k * 13, 0.2, RAIL_Y / 2 + 2.8, 0.2, 'bridge');
  }
  return n;
}

/** Опоры эстакады, кроме попадающих на перекрёстки. */
export function railPillars(plan: CityPlan): number[] {
  const out: number[] = [];
  for (let z = plan.rail.z0 + 8; z < plan.rail.z1; z += 20) {
    let p = z;
    for (const rd of plan.roadsZ) if (Math.abs(p - rd.c) < rd.hw + 6) p = rd.c + (p < rd.c ? -1 : 1) * (rd.hw + 7);
    if (out.length === 0 || p - out[out.length - 1] > 9) out.push(p);
  }
  return out;
}

export { CURB };
