import { Color, Group, InstancedMesh, Matrix4, type MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { unitBox } from '../buildings/BuildingRenderer';
import { archY, bridgeArc, cableY, PYLON_H, PYLON_T, railPillars } from './CityColliders';
import { type CityPlan, RAIL_Y } from './CityPlan';

const AXIS_Z = new Vector3(0, 0, 1);

/** Мосты, набережные и эстакада метро. Геометрия повторяет коллайдеры из CityColliders. */
export class Structures {
  readonly group = new Group();

  constructor(plan: CityPlan, mat: MeshStandardMaterial) {
    const items: { m: Matrix4; c: Color }[] = [];
    const q = new Quaternion(), p = new Vector3(), s = new Vector3(), off = new Vector3();
    /** Бокс по центру и полуразмерам с наклоном вокруг оси Z. */
    const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number, color: string, ang = 0) => {
      q.setFromAxisAngle(AXIS_Z, ang);
      off.set(0, -hy, 0).applyQuaternion(q);
      items.push({ m: new Matrix4().compose(p.set(x, y, z).add(off), q, s.set(hx * 2, hy * 2, hz * 2)), c: new Color(color) });
    };
    const b = plan.bounds, r = plan.river;
    const quay = '#807b71';
    box((b.x0 + r.x0) / 2, -5.02, 0, (r.x0 - b.x0) / 2, 5, (b.z1 - b.z0) / 2, quay);
    box((b.x1 + r.x1) / 2, -5.02, 0, (b.x1 - r.x1) / 2, 5, (b.z1 - b.z0) / 2, quay);

    const COL = { suspension: '#9c4a34', arch: '#4f6d72', beam: '#8d897f' };
    for (const br of plan.bridges) {
      const c = COL[br.kind], wid = br.hw + 3.2, seg = 28, L = br.x1 - br.x0;
      for (let i = 0; i < seg; i++) {
        const a = bridgeArc(br, i / seg), e = bridgeArc(br, (i + 1) / seg);
        const ang = Math.atan2(e.y - a.y, e.x - a.x), len = Math.hypot(e.x - a.x, e.y - a.y) / 2 + 0.05;
        const mx = (a.x + e.x) / 2, my = (a.y + e.y) / 2;
        box(mx, my - 0.62, br.z, len, 0.6, wid, '#77736a', ang);
        for (const sd of [-1, 1]) {
          box(mx, my + 0.09, br.z + sd * (br.hw + 1.6), len, 0.09, 1.6, '#9b968b', ang);
          box(mx, my + 1.13, br.z + sd * (wid - 0.12), len, 0.07, 0.12, c, ang);
          box(mx, my + 0.62, br.z + sd * (wid - 0.12), len, 0.04, 0.05, c, ang);
          for (const t of [-0.5, 0.5]) box(mx + (t * L) / seg, my + 0.6, br.z + sd * (wid - 0.12), 0.05, 0.56, 0.05, c);
          box(mx, my - 1.3, br.z + sd * (wid - 1.2), len, 0.5, 0.4, c, ang);
        }
      }
      if (br.kind === 'suspension') {
        for (const t of PYLON_T) {
          const a = bridgeArc(br, t);
          for (const sd of [-1, 1]) {
            const z = br.z + sd * (wid + 1.1);
            box(a.x, a.y + PYLON_H / 2 - 5, z, 1.5, PYLON_H / 2 + 5, 1.2, c);
            box(a.x, a.y + PYLON_H + 0.4, z, 1.8, 0.4, 1.5, '#c9a15a');
            box(a.x, -4, z, 3, 4.4, 2.6, quay);
          }
          for (const h of [15, 31, PYLON_H - 1.2]) box(a.x, a.y + h, br.z, 1.1, 1.2, wid + 1.1, c);
        }
        const cs = 40;
        for (let i = 0; i < cs; i++) {
          const x0 = br.x0 + (L * i) / cs, x1 = br.x0 + (L * (i + 1)) / cs, y0 = cableY(br, i / cs), y1 = cableY(br, (i + 1) / cs);
          for (const sd of [-1, 1]) {
            const z = br.z + sd * (wid + 1.1);
            box((x0 + x1) / 2, (y0 + y1) / 2, z, Math.hypot(x1 - x0, y1 - y0) / 2 + 0.05, 0.22, 0.22, c, Math.atan2(y1 - y0, x1 - x0));
            const deck = bridgeArc(br, i / cs).y;
            if (y0 - deck > 2.5) box(x0, (y0 + deck) / 2, z, 0.05, (y0 - deck) / 2, 0.05, '#c7bfb0');
          }
        }
      } else if (br.kind === 'arch') {
        const cs = 32;
        for (let i = 0; i < cs; i++) {
          const x0 = br.x0 + (L * i) / cs, x1 = br.x0 + (L * (i + 1)) / cs, y0 = archY(i / cs), y1 = archY((i + 1) / cs);
          for (const sd of [-1, 1]) {
            const z = br.z + sd * (wid + 0.6);
            box((x0 + x1) / 2, (y0 + y1) / 2, z, Math.hypot(x1 - x0, y1 - y0) / 2 + 0.12, 0.55, 0.5, c, Math.atan2(y1 - y0, x1 - x0));
            const deck = bridgeArc(br, i / cs).y;
            if (i % 2 === 0 && y0 - deck > 2) box(x0, (y0 + deck) / 2, z, 0.07, (y0 - deck) / 2, 0.07, c);
          }
        }
        for (const t of [0.3, 0.42, 0.58, 0.7]) box(br.x0 + L * t, archY(t), br.z, 0.35, 0.4, wid + 0.6, c);
      } else {
        for (const t of [0.33, 0.67]) box(br.x0 + L * t, -3.4, br.z, 1.4, 6.2, wid - 1, quay);
      }
    }

    const R = plan.rail, len = (R.z1 - R.z0) / 2, mz = (R.z0 + R.z1) / 2, steel = '#4d5f63';
    box(R.x, RAIL_Y - 0.25, mz, 3.9, 0.25, len, '#7c786f');
    for (const x of [-3.4, -1.2, 1.2, 3.4]) box(R.x + x, RAIL_Y - 0.8, mz, 0.2, 0.32, len, steel);
    for (const sd of [-1, 1]) {
      box(R.x + sd * 3.75, RAIL_Y + 0.4, mz, 0.14, 0.4, len, steel);
      for (const t of [-0.72, 0.72]) box(R.x + sd * 1.85 + t, RAIL_Y + 0.13, mz, 0.05, 0.08, len, '#b5aca0');
    }
    for (let z = R.z0 + 1; z < R.z1; z += 2.4) for (const sd of [-1, 1]) box(R.x + sd * 1.85, RAIL_Y + 0.04, z, 1.15, 0.05, 0.16, '#5d4636');
    for (const z of railPillars(plan)) {
      box(R.x, (RAIL_Y - 1.1) / 2, z, 0.7, (RAIL_Y - 1.1) / 2, 0.7, steel);
      box(R.x, RAIL_Y - 1.5, z, 3.3, 0.36, 0.5, steel);
      box(R.x, 0.4, z, 1.0, 0.4, 1.0, quay);
      for (const sd of [-1, 1]) box(R.x + sd * 1.5, RAIL_Y - 2.35, z, 1.15, 0.12, 0.18, steel, sd * 0.72);
    }
    for (const z of R.stations) {
      for (const sd of [-1, 1]) {
        box(R.x + sd * 5.6, RAIL_Y + 0.35, z, 1.8, 0.35, 34, '#a29c90');
        box(R.x + sd * 3.95, RAIL_Y + 0.71, z, 0.14, 0.02, 34, '#e0b13c');
        box(R.x + sd * 7.3, RAIL_Y + 1.3, z, 0.05, 0.6, 34, steel);
        for (let k = -2; k <= 2; k++) box(R.x + sd * 6.9, RAIL_Y / 2 + 2.8, z + k * 13, 0.2, RAIL_Y / 2 + 2.8, 0.2, steel);
      }
      box(R.x, RAIL_Y + 5.6, z, 7.6, 0.16, 30, '#7e3f30');
      box(R.x, RAIL_Y + 5.86, z, 2.2, 0.16, 30, '#7e3f30');
    }

    const mesh = new InstancedMesh(unitBox(true), mat, items.length);
    items.forEach((it, i) => {
      mesh.setMatrixAt(i, it.m);
      mesh.setColorAt(i, it.c);
    });
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
  }
}
