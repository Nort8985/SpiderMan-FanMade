import { clamp, lerp, RNG } from '../core/math';
import type { MapDoc } from '../../engine/map/schema';
import { planFromDoc } from './PlanFromMap';

/**
 * План города — чистые данные без графики: сетка улиц, кварталы, объёмы зданий, детали.
 * Из одного плана строятся и видимая геометрия, и физические коллайдеры, и карта.
 */

export interface Road { c: number; hw: number; lanes: number; avenue: boolean }
export interface Rect { x0: number; z0: number; x1: number; z1: number }
export type District = 'core' | 'office' | 'living' | 'old' | 'port' | 'park' | 'plaza' | 'site' | 'river';
export interface Block { i: number; j: number; rect: Rect; district: District }

/** Слои текстурного массива фасадов. */
export const F = {
  BRICK: 0, TAN: 1, STONE: 2, DECO: 3, STRIP: 4, GLASS_A: 5, GLASS_B: 6, PANEL: 7, SHOP: 8, LOBBY: 9, METAL: 10, BLIND: 11,
} as const;
/** Ширина окна-модуля и высота этажа для каждого фасада, м. */
export const FACADE_DIM: [number, number][] = [
  [2.9, 3.4], [3.2, 3.5], [3.3, 3.7], [3.0, 3.8], [6.0, 3.8], [3.0, 3.9], [3.6, 4.0], [5.4, 3.1], [5.2, 4.6], [4.6, 5.6], [4.0, 4.0], [4.0, 3.6],
];

export interface Volume {
  x: number; y: number; z: number;
  w: number; h: number; d: number;
  style: number; seed: number; lit: number;
  tint: string; glass: string; metal: number;
  b: number;
}
export interface DetailBox { x: number; y: number; z: number; w: number; h: number; d: number; color: string; solid: boolean }
export type PropType =
  | 'lamp' | 'tree' | 'bench' | 'bin' | 'hydrant' | 'signal' | 'ac' | 'tank' | 'vent' | 'dish' | 'mast' | 'solar' | 'planter' | 'busStop'
  | 'umbrella' | 'crate' | 'dumpster' | 'kiosk' | 'car' | 'container' | 'awning' | 'billboard' | 'bollard' | 'hatch';
export interface Prop { t: PropType; x: number; y: number; z: number; ry: number; s: number; c?: string; v?: number }
export interface Sign { x: number; y: number; z: number; ry: number; w: number; h: number; id: number; vertical: boolean }
export interface Perch { x: number; y: number; z: number; nx: number; nz: number }
export interface Roof { parapetHeight?: number; x: number; z: number; w: number; d: number; y: number; district: District; b: number; /** Над крышей ничего не построено. */ open: boolean }
export interface Patch { x: number; y: number; z: number; w: number; h: number; d: number; kind: 'pave' | 'grass' | 'plaza' | 'path' | 'dirt' }
export interface Bridge { z: number; hw: number; x0: number; x1: number; rise: number; kind: 'suspension' | 'arch' | 'beam' }

const COLS = [72, 84, 78, 78, 70, 88, 76, 84, 80, 72, 84];
const ROWS = [80, 70, 86, 74, 78, 82, 72, 84, 74, 80, 72];
const AVE_X = new Set([2, 4, 7, 8, 10]);
const AVE_Z = new Set([2, 5, 8]);
export const RIVER_COL = 7;
const BRIDGE_ROADS = [2, 5, 8];
export const CURB = 0.18;
export const WATER_Y = -2.4;
export const SIDEWALK = 4;
export const RAIL_ROAD = 4;
export const RAIL_Y = 8.6;

const PAL = {
  brick: ['#8f4f3c', '#7c4334', '#9c6049', '#6f3d34', '#a5705a'],
  tan: ['#b99c78', '#c8b08c', '#ab8d6a', '#cfbb9b'],
  stone: ['#bab3a5', '#a9a398', '#cdc6b7', '#94908a', '#b5a690'],
  panel: ['#b9bbba', '#a6acb0', '#cac4b7', '#929aa1', '#c2ab94', '#a9b5a6'],
  metal: ['#7f8c92', '#61707a', '#8c6045', '#506874', '#9ba4a6'],
  dark: ['#454a52', '#363b42', '#525760', '#5b5148'],
};
const GLASS = ['#7fa3b8', '#6fa8ab', '#8ea6c4', '#a5b2bd', '#b39c78', '#6b94ad', '#86b3a6'];

/** Надписи вывесок: индекс — строка атласа. */
export const SIGN_TEXTS = [
  'КАФЕ', 'ПЕКАРНЯ', 'АПТЕКА', 'КНИГИ', 'КИНО', 'ОТЕЛЬ', 'БАНК', 'ЦВЕТЫ',
  'МУЗЫКА', 'РЕМОНТ', 'ЛАПША', 'ОПТИКА', 'ГАЛЕРЕЯ', 'ПИЦЦА', 'МАРКЕТ', 'ТЕАТР',
];

class Gen {
  rng = new RNG(20417);
  volumes: Volume[] = [];
  boxes: DetailBox[] = [];
  props: Prop[] = [];
  signs: Sign[] = [];
  perches: Perch[] = [];
  roofs: Roof[] = [];
  patches: Patch[] = [];
  b = 0;

  vol(x: number, y: number, z: number, w: number, h: number, d: number, style: number, tint: string, o: { glass?: string; metal?: number; lit?: number } = {}): Volume {
    const v: Volume = {
      x, y, z, w, h, d, style, tint, seed: this.rng.next(), lit: o.lit ?? 0.35, glass: o.glass ?? '#6c8290', metal: o.metal ?? 0.25, b: this.b,
    };
    this.volumes.push(v);
    return v;
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, solid = true) {
    this.boxes.push({ x, y, z, w, h, d, color, solid });
  }
  prop(t: PropType, x: number, y: number, z: number, ry = 0, s = 1, c?: string, v?: number) {
    this.props.push({ t, x, y, z, ry, s, c, v });
  }

  /** Парапет по периметру, точки для приземления и регистрация крыши. */
  roof(x: number, z: number, w: number, d: number, y: number, district: District, color: string, hp = 0.7) {
    const t = 0.36;
    this.box(x, y, z - d / 2 + t / 2, w, hp, t, color);
    this.box(x, y, z + d / 2 - t / 2, w, hp, t, color);
    this.box(x - w / 2 + t / 2, y, z, t, hp, d - 2 * t, color);
    this.box(x + w / 2 - t / 2, y, z, t, hp, d - 2 * t, color);
    this.edge(x, z, w, d, y + hp);
    this.roofs.push({ x, z, w, d, y, parapetHeight: hp, district, b: this.b, open: true });
  }

  /** Точки рывка по углам и рёбрам. */
  edge(x: number, z: number, w: number, d: number, y: number) {
    const hx = w / 2 - 0.2, hz = d / 2 - 0.2, k = Math.SQRT1_2;
    this.perches.push(
      { x: x - hx, y, z: z - hz, nx: -k, nz: -k }, { x: x + hx, y, z: z - hz, nx: k, nz: -k },
      { x: x - hx, y, z: z + hz, nx: -k, nz: k }, { x: x + hx, y, z: z + hz, nx: k, nz: k },
    );
    const nx = Math.max(1, Math.round(w / 15)), nz = Math.max(1, Math.round(d / 15));
    for (let i = 0; i < nx; i++) {
      const px = x - w / 2 + (w * (i + 0.5)) / nx;
      this.perches.push({ x: px, y, z: z - hz, nx: 0, nz: -1 }, { x: px, y, z: z + hz, nx: 0, nz: 1 });
    }
    for (let i = 0; i < nz; i++) {
      const pz = z - d / 2 + (d * (i + 0.5)) / nz;
      this.perches.push({ x: x - hx, y, z: pz, nx: -1, nz: 0 }, { x: x + hx, y, z: pz, nx: 1, nz: 0 });
    }
  }

  /** Карниз — выступающий пояс, без коллайдера: глубина меньше просвета тела героя. */
  band(x: number, z: number, w: number, d: number, y: number, h: number, out: number, color: string) {
    this.box(x, y, z - d / 2 - out / 2, w + out * 2, h, out, color, false);
    this.box(x, y, z + d / 2 + out / 2, w + out * 2, h, out, color, false);
    this.box(x - w / 2 - out / 2, y, z, out, h, d, color, false);
    this.box(x + w / 2 + out / 2, y, z, out, h, d, color, false);
  }

  equip(x: number, z: number, w: number, d: number, y: number, kind: 'tech' | 'old' | 'home', n: number) {
    const placed: [number, number, number][] = [];
    const spot = (r: number): [number, number] | null => {
      for (let k = 0; k < 8; k++) {
        const px = x + this.rng.range(-w / 2 + r + 0.9, w / 2 - r - 0.9), pz = z + this.rng.range(-d / 2 + r + 0.9, d / 2 - r - 0.9);
        if (w < r * 2 + 2.4 || d < r * 2 + 2.4) return null;
        if (placed.every(([a, b, c]) => Math.hypot(a - px, b - pz) > c + r + 0.7)) {
          placed.push([px, pz, r]);
          return [px, pz];
        }
      }
      return null;
    };
    const q = () => (this.rng.chance(0.5) ? 0 : Math.PI / 2);
    const hatch = spot(2);
    if (hatch && w > 9 && d > 9) this.prop('hatch', hatch[0], y, hatch[1], this.rng.int(0, 3) * (Math.PI / 2));
    if (kind === 'old' && this.rng.chance(0.62)) {
      const s = spot(2.1);
      if (s) this.prop('tank', s[0], y, s[1], this.rng.next() * 6, this.rng.range(0.85, 1.15));
    }
    for (let i = 0; i < n; i++) {
      const r = this.rng.next();
      const s = spot(1.3);
      if (!s) break;
      if (r < 0.45) this.prop('ac', s[0], y, s[1], q(), this.rng.range(0.85, 1.25));
      else if (r < 0.62) this.prop('vent', s[0], y, s[1], 0, this.rng.range(0.8, 1.3));
      else if (r < 0.74) this.prop('dish', s[0], y, s[1], this.rng.next() * 6.28);
      else if (kind === 'home') this.prop(this.rng.chance(0.5) ? 'planter' : 'solar', s[0], y, s[1], q());
      else this.prop('solar', s[0], y, s[1], q());
    }
  }
}

const inset = (r: Rect, k: number): Rect => ({ x0: r.x0 + k, z0: r.z0 + k, x1: r.x1 - k, z1: r.z1 - k });
const W = (r: Rect) => r.x1 - r.x0;
const D = (r: Rect) => r.z1 - r.z0;

function split(r: Rect, max: number, gap: () => number, rng: RNG, out: Rect[]) {
  const w = W(r), d = D(r);
  if (Math.max(w, d) <= max) {
    out.push(r);
    return;
  }
  const g = gap() / 2;
  if (w >= d) {
    const m = r.x0 + w * rng.range(0.42, 0.58);
    split({ ...r, x1: m - g }, max, gap, rng, out);
    split({ ...r, x0: m + g }, max, gap, rng, out);
  } else {
    const m = r.z0 + d * rng.range(0.42, 0.58);
    split({ ...r, z1: m - g }, max, gap, rng, out);
    split({ ...r, z0: m + g }, max, gap, rng, out);
  }
}

export class CityPlan {
  readonly roadsX: Road[] = [];
  readonly roadsZ: Road[] = [];
  readonly blocks: Block[] = [];
  readonly bridges: Bridge[] = [];
  readonly bounds: Rect;
  readonly river: Rect;
  readonly park: Rect;
  readonly volumes: Volume[];
  readonly boxes: DetailBox[];
  readonly props: Prop[];
  readonly signs: Sign[];
  readonly perches: Perch[];
  readonly roofs: Roof[];
  readonly patches: Patch[];
  readonly landmark = { x: 0, z: 0, top: 0 };
  readonly site = { x: 0, z: 0 };
  /** Эстакада метро вдоль проспекта. */
  readonly rail: { x: number; z0: number; z1: number; stations: number[] };

  constructor() {
    const mk = (sizes: number[], ave: Set<number>): Road[] => {
      const n = sizes.length + 1;
      const hw = (i: number) => (ave.has(i) ? 11 : 7);
      let total = 0;
      for (let i = 0; i < n; i++) total += hw(i) * 2;
      for (const s of sizes) total += s;
      let p = -total / 2;
      const out: Road[] = [];
      for (let i = 0; i < n; i++) {
        out.push({ c: p + hw(i), hw: hw(i), lanes: ave.has(i) ? 2 : 1, avenue: ave.has(i) });
        p += hw(i) * 2 + (sizes[i] ?? 0);
      }
      return out;
    };
    this.roadsX = mk(COLS, AVE_X);
    this.roadsZ = mk(ROWS, AVE_Z);
    const X = this.roadsX, Z = this.roadsZ;
    const lastX = X[X.length - 1], lastZ = Z[Z.length - 1];
    const edge = 9;
    this.bounds = { x0: X[0].c - X[0].hw - edge, z0: Z[0].c - Z[0].hw - edge, x1: lastX.c + lastX.hw + edge, z1: lastZ.c + lastZ.hw + edge };
    this.river = { x0: X[RIVER_COL].c + X[RIVER_COL].hw + 5, x1: X[RIVER_COL + 1].c - X[RIVER_COL + 1].hw - 5, z0: this.bounds.z0, z1: this.bounds.z1 };
    this.park = { x0: X[2].c + X[2].hw, x1: X[4].c - X[4].hw, z0: Z[3].c + Z[3].hw, z1: Z[5].c - Z[5].hw };
    this.rail = { x: X[RAIL_ROAD].c, z0: this.bounds.z0 - 4, z1: this.bounds.z1 + 4, stations: [Z[1].c + 45, Z[7].c + 45] };

    const kinds = ['suspension', 'arch', 'beam'] as const;
    BRIDGE_ROADS.forEach((j, n) => this.bridges.push({ z: Z[j].c, hw: Z[j].hw, x0: this.river.x0, x1: this.river.x1, rise: 4, kind: kinds[n] }));

    for (let i = 0; i < COLS.length; i++) for (let j = 0; j < ROWS.length; j++) {
      const rect = { x0: X[i].c + X[i].hw, x1: X[i + 1].c - X[i + 1].hw, z0: Z[j].c + Z[j].hw, z1: Z[j + 1].c - Z[j + 1].hw };
      this.blocks.push({ i, j, rect, district: this.districtOf(i, j) });
    }

    const g = new Gen();
    for (const b of this.blocks) this.buildBlock(g, b);
    this.buildPark(g);
    this.buildStreets(g);
    this.buildQuays(g);
    this.volumes = g.volumes;
    this.boxes = g.boxes;
    this.props = g.props;
    this.signs = g.signs;
    this.perches = g.perches;
    this.roofs = g.roofs;
    this.patches = g.patches;
    for (const r of this.roofs) {
      for (const v of this.volumes) {
        if (v.b !== r.b || v.y + v.h < r.y + 0.8 || v.y > r.y + 1) continue;
        if (Math.abs(v.x - r.x) < (v.w + r.w) / 2 - 0.3 && Math.abs(v.z - r.z) < (v.d + r.d) / 2 - 0.3) {
          r.open = false;
          break;
        }
      }
    }
  }

  private districtOf(i: number, j: number): District {
    if (i === RIVER_COL) return 'river';
    if ((i === 2 || i === 3) && (j === 3 || j === 4)) return 'park';
    if (i === 5 && j === 4) return 'plaza';
    if (i === 6 && j === 7) return 'site';
    if (i >= 4 && i <= 6 && j >= 1 && j <= 6) return 'core';
    if (i >= 8 && j >= 8) return 'port';
    if (i >= 8 && j <= 5) return 'office';
    if (i <= 1 && j <= 5) return 'old';
    if (i >= 2 && i <= 3 && j <= 5) return 'office';
    if (i === 4 || i === 5) return j === 0 || j >= 9 ? 'living' : 'office';
    return 'living';
  }

  /**
   * Создаёт план из готовых данных (например, из документа карты MapDoc).
   * Порядок дорог сохраняется, поэтому проверки roadXExists/roadZExists работают
   * по тем же индексам, что и в процедурном городе.
   */
  static fromData(data: {
    roadsX: Road[]; roadsZ: Road[]; blocks: Block[]; bridges: Bridge[];
    bounds: Rect; river: Rect; park: Rect;
    volumes: Volume[]; boxes: DetailBox[]; props: Prop[]; signs: Sign[];
    perches: Perch[]; roofs: Roof[]; patches: Patch[];
    landmark?: { x: number; z: number; top: number };
    site?: { x: number; z: number };
    rail?: { x: number; z0: number; z1: number; stations: number[] };
  }): CityPlan {
    // Object.create не запускает инициализаторы полей класса, поэтому задаём все поля явно.
    const plan = Object.create(CityPlan.prototype) as CityPlan;
    const raw = plan as unknown as Record<string, unknown>;
    for (const k of ['roadsX', 'roadsZ', 'blocks', 'bridges', 'bounds', 'river', 'park', 'volumes', 'boxes', 'props', 'signs', 'perches', 'roofs', 'patches'] as const) raw[k] = data[k];
    raw.landmark = data.landmark ?? { x: 0, z: 0, top: 0 };
    raw.site = data.site ?? { x: 0, z: 0 };
    raw.rail = data.rail ?? { x: 0, z0: 0, z1: 0, stations: [] };
    return plan;
  }

  /** Загружает план из документа карты (обратный адаптер к exportCityPlan). */
  static fromDoc(doc: MapDoc): CityPlan {
    return CityPlan.fromData(planFromDoc(doc));
  }

  /** Дорога разрывается парком и рекой (кроме мостов). */
  roadXExists(i: number, j: number): boolean {
    if (i < 0 || j < 0 || i >= this.roadsX.length || j >= ROWS.length) return false;
    return !(i === 3 && (j === 3 || j === 4));
  }
  roadZExists(j: number, i: number): boolean {
    if (i < 0 || j < 0 || j >= this.roadsZ.length || i >= COLS.length) return false;
    if (i === RIVER_COL) return BRIDGE_ROADS.includes(j);
    return !(j === 4 && (i === 2 || i === 3));
  }

  inRiver(x: number): boolean {
    return x > this.river.x0 && x < this.river.x1;
  }
  isWater(x: number, z: number): boolean {
    const b = this.bounds;
    return x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || this.inRiver(x);
  }

  /** Высота проезжей части: нулевая везде, кроме выгнутых мостов. */
  roadHeight(x: number, z: number): number {
    if (!this.inRiver(x)) return 0;
    for (const b of this.bridges) if (Math.abs(z - b.z) < b.hw + 4) return b.rise * Math.sin((Math.PI * (x - b.x0)) / (b.x1 - b.x0));
    return 0;
  }

  private buildBlock(g: Gen, b: Block) {
    const { rng } = g;
    const r = b.rect;
    if (b.district === 'river' || b.district === 'park') return;
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    g.patches.push({ x: cx, y: CURB, z: cz, w: W(r), h: CURB, d: D(r), kind: b.district === 'plaza' ? 'plaza' : 'pave' });
    const inner = inset(r, SIDEWALK);
    if (b.district === 'plaza') return this.buildPlaza(g, cx, cz, inner);
    if (b.district === 'site') return this.buildSite(g, inner);
    if (b.district === 'port') return this.buildPort(g, inner);

    const cfg = {
      core: { max: 40, gap: () => (rng.chance(0.6) ? rng.range(5, 8) : 0.0) },
      office: { max: 36, gap: () => (rng.chance(0.5) ? rng.range(4, 7) : 0.0) },
      living: { max: 30, gap: () => rng.range(3.5, 9) },
      old: { max: 21, gap: () => (rng.chance(0.35) ? rng.range(2.6, 4.2) : 0.0) },
    }[b.district as 'core' | 'office' | 'living' | 'old'];
    const lots: Rect[] = [];
    split(inner, cfg.max, cfg.gap, rng, lots);
    for (const lot of lots) {
      const touches = lot.x0 - inner.x0 < 0.1 || inner.x1 - lot.x1 < 0.1 || lot.z0 - inner.z0 < 0.1 || inner.z1 - lot.z1 < 0.1;
      const w = W(lot), d = D(lot);
      if (w < 7 || d < 7) continue;
      const x = (lot.x0 + lot.x1) / 2, z = (lot.z0 + lot.z1) / 2;
      if (!touches || (b.district === 'living' && rng.chance(0.16))) {
        // Двор: газон и деревья.
        g.patches.push({ x, y: CURB + 0.06, z, w: w - 1.5, h: 0.12, d: d - 1.5, kind: 'grass' });
        for (let k = 0; k < Math.ceil((w * d) / 60); k++) g.prop('tree', x + rng.range(-w / 2 + 2, w / 2 - 2), CURB, z + rng.range(-d / 2 + 2, d / 2 - 2), rng.next() * 6.28, rng.range(0.7, 1.05));
        g.prop('bench', x, CURB + 0.06, z, rng.int(0, 3) * (Math.PI / 2));
        continue;
      }
      g.b++;
      // Какие стороны смотрят на улицу.
      const street = {
        n: lot.z0 - inner.z0 < 0.1, s: inner.z1 - lot.z1 < 0.1, w: lot.x0 - inner.x0 < 0.1, e: inner.x1 - lot.x1 < 0.1,
      };
      if (b.district === 'core') this.tower(g, x, z, w, d, this.heightAt(x, z) * rng.range(0.72, 1.28), street);
      else if (b.district === 'office') this.office(g, x, z, w, d, rng.range(26, 62) + (b.i >= 8 ? 10 : 22) * rng.next(), street);
      else if (b.district === 'living') this.living(g, x, z, w, d, rng, street);
      else this.old(g, x, z, w, d, street);
    }
  }

  private heightAt(x: number, z: number): number {
    const c = this.roadsX[5].c + 40, cz = this.roadsZ[4].c + 30;
    const d = Math.hypot((x - c) * 1.1, z - cz);
    return 52 + 150 * Math.exp(-((d / 170) ** 2));
  }

  private groundFloor(g: Gen, x: number, z: number, w: number, d: number, street: { n: boolean; s: boolean; w: boolean; e: boolean }, style: number, tint: string) {
    const { rng } = g;
    const h = FACADE_DIM[style][1];
    g.vol(x, 0, z, w + 0.24, h + CURB, d + 0.24, style, tint, { lit: 0.9, metal: 0.15 });
    g.band(x, z, w + 0.24, d + 0.24, h + CURB - 0.16, 0.2, 0.14, tint);
    if (style !== F.SHOP) return;
    const sides: [boolean, number, number, number, number][] = [
      [street.n, x, z - d / 2 - 0.12, Math.PI, w], [street.s, x, z + d / 2 + 0.12, 0, w],
      [street.w, x - w / 2 - 0.12, z, -Math.PI / 2, d], [street.e, x + w / 2 + 0.12, z, Math.PI / 2, d],
    ];
    const AWN = ['#8a3a2e', '#2f5d56', '#c8963a', '#3d4a6b', '#d9d2c2', '#54633b'];
    for (const [ok, px, pz, ry, len] of sides) {
      if (!ok) continue;
      const nx = Math.sin(ry), nz = Math.cos(ry), tx = Math.cos(ry), tz = -Math.sin(ry);
      const n = Math.max(1, Math.floor(len / 9));
      for (let k = 0; k < n; k++) {
        const o = (k + 0.5) / n - 0.5;
        const sx = px + tx * len * o, sz = pz + tz * len * o;
        if (rng.chance(0.55)) g.prop('awning', sx + nx * 0.62, 3.1, sz + nz * 0.62, ry, 1, rng.pick(AWN));
        if (rng.chance(0.75)) g.signs.push({ x: sx + nx * 0.17, y: 4.18, z: sz + nz * 0.17, ry, w: 3.4, h: 0.72, id: rng.int(0, SIGN_TEXTS.length - 1), vertical: false });
        if (rng.chance(0.24)) g.prop('umbrella', sx + nx * 2.1 + tx * 1.5, CURB, sz + nz * 2.1 + tz * 1.5, rng.next() * 6, 1, rng.pick(AWN));
      }
      if (rng.chance(0.42) && len > 10) {
        const e = rng.chance(0.5) ? 0.46 : -0.46;
        g.signs.push({ x: px + tx * len * e + nx * 0.62, y: rng.range(8, 9.5), z: pz + tz * len * e + nz * 0.62, ry: ry + Math.PI / 2, w: 1.05, h: 5.2, id: rng.int(0, SIGN_TEXTS.length - 1), vertical: true });
      }
    }
  }

  private tower(g: Gen, x: number, z: number, w: number, d: number, H: number, street: { n: boolean; s: boolean; w: boolean; e: boolean }) {
    const { rng } = g;
    const kind = rng.next();
    w -= 1.2;
    d -= 1.2;
    if (kind < 0.46) {
      const glass = rng.pick(GLASS), style = rng.chance(0.55) ? F.GLASS_A : F.GLASS_B, tint = rng.pick(PAL.dark);
      const o = { glass, metal: 0.72, lit: rng.range(0.22, 0.5) };
      const ph = rng.range(9, 17);
      g.vol(x, 0, z, w, ph, d, F.STRIP, rng.pick(PAL.stone), { glass, metal: 0.5, lit: 0.6 });
      this.groundFloor(g, x, z, w, d, street, rng.chance(0.5) ? F.LOBBY : F.SHOP, rng.pick(PAL.stone));
      g.roof(x, z, w, d, ph, 'core', PAL.stone[1], 0.8);
      let cw = w - rng.range(4, 8), cd = d - rng.range(4, 8), y = 0;
      const steps = H > 130 ? 3 : H > 80 ? 2 : 1;
      for (let k = 0; k < steps; k++) {
        const top = k === steps - 1 ? H : H * lerp(0.45, 0.8, (k + 1) / steps) + rng.range(-6, 6);
        g.vol(x, y, z, cw, top - y, cd, style, tint, o);
        g.roof(x, z, cw, cd, top, 'core', tint, 0.55);
        y = top - 0.01;
        if (k < steps - 1) {
          cw -= rng.range(3, 6);
          cd -= rng.range(3, 6);
        }
      }
      if (cw > 11 && cd > 11) {
        const mh = rng.range(4, 7);
        g.vol(x, H, z, cw * 0.55, mh, cd * 0.55, F.METAL, rng.pick(PAL.dark), { lit: 0 });
        g.edge(x, z, cw * 0.55, cd * 0.55, H + mh);
        if (rng.chance(0.75)) g.prop('mast', x, H + mh, z, 0, rng.range(0.8, 1.8));
        g.equip(x, z, cw, cd, H, 'tech', 2);
      }
    } else if (kind < 0.78) {
      const tint = rng.pick(rng.chance(0.6) ? PAL.stone : PAL.tan);
      const style = rng.chance(0.7) ? F.DECO : F.STONE;
      const fr = [0.34, 0.6, 0.8, 0.93, 1], sc = [1, 0.84, 0.68, 0.5, 0.32];
      let y = 0;
      this.groundFloor(g, x, z, w, d, street, rng.chance(0.5) ? F.LOBBY : F.SHOP, tint);
      for (let k = 0; k < 5; k++) {
        const cw = w * sc[k], cd = d * sc[k], top = H * fr[k];
        if (cw < 5 || cd < 5) break;
        g.vol(x, y, z, cw, top - y, cd, style, tint, { lit: rng.range(0.2, 0.42), glass: '#5d6c74', metal: 0.3 });
        g.roof(x, z, cw, cd, top, 'core', tint, 0.9);
        g.band(x, z, cw, cd, top - 0.75, 0.6, 0.28, tint);
        y = top - 0.01;
        if (k === 4) g.prop('mast', x, top, z, 0, rng.range(1.2, 2.2));
      }
    } else {
      const strip = rng.chance(0.6);
      const tint = rng.pick(strip ? PAL.stone : PAL.panel);
      this.groundFloor(g, x, z, w, d, street, F.LOBBY, tint);
      g.vol(x, 0, z, w - 1, H, d - 1, strip ? F.STRIP : F.STONE, tint, { glass: rng.pick(GLASS), metal: 0.45, lit: rng.range(0.25, 0.5) });
      g.roof(x, z, w - 1, d - 1, H, 'core', tint, 1);
      g.equip(x, z, w - 1, d - 1, H, 'tech', 5);
    }
  }

  private office(g: Gen, x: number, z: number, w: number, d: number, H: number, street: { n: boolean; s: boolean; w: boolean; e: boolean }) {
    const { rng } = g;
    w -= 1;
    d -= 1;
    const style = rng.pick([F.STRIP, F.STRIP, F.GLASS_A, F.GLASS_B, F.STONE, F.DECO, F.PANEL]);
    const isGlass = style === F.GLASS_A || style === F.GLASS_B;
    const tint = isGlass ? rng.pick(PAL.dark) : rng.pick(style === F.PANEL ? PAL.panel : PAL.stone);
    const o = { glass: isGlass ? rng.pick(GLASS) : '#62747e', metal: isGlass ? 0.7 : 0.35, lit: rng.range(0.2, 0.5) };
    this.groundFloor(g, x, z, w, d, street, rng.chance(0.55) ? F.SHOP : F.LOBBY, isGlass ? rng.pick(PAL.stone) : tint);
    if (rng.chance(0.4) && Math.min(w, d) > 18) {
      const h1 = H * rng.range(0.4, 0.65);
      const k = rng.range(0.6, 0.78);
      g.vol(x, 0, z, w, h1, d, style, tint, o);
      g.roof(x, z, w, d, h1, 'office', tint, 0.8);
      const ox = ((1 - k) * w * rng.range(-1, 1)) / 2 * 0.85, oz = ((1 - k) * d * rng.range(-1, 1)) / 2 * 0.85;
      g.vol(x + ox, h1 - 0.01, z + oz, w * k, H - h1, d * k, style, tint, o);
      g.roof(x + ox, z + oz, w * k, d * k, H, 'office', tint, 0.8);
      g.equip(x + ox, z + oz, w * k, d * k, H, 'tech', 3);
    } else {
      g.vol(x, 0, z, w, H, d, style, tint, o);
      g.roof(x, z, w, d, H, 'office', tint, 0.9);
      if (!isGlass) g.band(x, z, w, d, H - 0.7, 0.5, 0.26, tint);
      g.equip(x, z, w, d, H, 'tech', 6);
      if (H < 52 && rng.chance(0.4)) this.billboard(g, x, z, w, d, H, street);
    }
  }

  private billboard(g: Gen, x: number, z: number, w: number, d: number, H: number, street: { n: boolean; s: boolean; w: boolean; e: boolean }) {
    const v = g.rng.int(0, 5);
    if (street.s && w > 14) g.prop('billboard', x, H, z + d / 2 - 1.6, 0, 1, undefined, v);
    else if (street.n && w > 14) g.prop('billboard', x, H, z - d / 2 + 1.6, Math.PI, 1, undefined, v);
    else if (street.e && d > 14) g.prop('billboard', x + w / 2 - 1.6, H, z, Math.PI / 2, 1, undefined, v);
    else if (street.w && d > 14) g.prop('billboard', x - w / 2 + 1.6, H, z, -Math.PI / 2, 1, undefined, v);
  }

  private living(g: Gen, x: number, z: number, w: number, d: number, rng: RNG, street: { n: boolean; s: boolean; w: boolean; e: boolean }) {
    w -= rng.range(1, 4);
    d -= rng.range(1, 4);
    const high = rng.chance(0.24);
    const H = high ? rng.range(38, 58) : rng.range(12, 27);
    const style = high ? F.PANEL : rng.pick([F.PANEL, F.PANEL, F.BRICK, F.TAN]);
    const tint = rng.pick(style === F.PANEL ? PAL.panel : style === F.BRICK ? PAL.brick : PAL.tan);
    if (rng.chance(0.4)) this.groundFloor(g, x, z, w, d, street, F.SHOP, tint);
    g.vol(x, 0, z, w, H, d, style, tint, { lit: rng.range(0.4, 0.62), glass: '#5c6b72', metal: 0.2 });
    g.roof(x, z, w, d, H, 'living', tint, 0.6);
    if (style !== F.PANEL) g.band(x, z, w, d, H - 0.6, 0.45, 0.3, PAL.stone[0]);
    g.equip(x, z, w, d, H, 'home', high ? 5 : 4);
    if (!high && rng.chance(0.18)) this.billboard(g, x, z, w, d, H, street);
  }

  private old(g: Gen, x: number, z: number, w: number, d: number, street: { n: boolean; s: boolean; w: boolean; e: boolean }) {
    const { rng } = g;
    const H = rng.range(11, 25);
    const style = rng.pick([F.BRICK, F.BRICK, F.TAN, F.STONE]);
    const tint = rng.pick(style === F.BRICK ? PAL.brick : style === F.TAN ? PAL.tan : PAL.stone);
    this.groundFloor(g, x, z, w, d, street, F.SHOP, rng.pick(rng.chance(0.5) ? PAL.stone : PAL.brick));
    g.vol(x, 0, z, w, H, d, style, tint, { lit: rng.range(0.35, 0.6), glass: '#58666c', metal: 0.2 });
    g.roof(x, z, w, d, H, 'old', tint, rng.range(0.6, 1));
    g.band(x, z, w, d, H - 0.85, 0.7, 0.34, rng.pick(PAL.stone));
    g.band(x, z, w, d, H - 1.5, 0.25, 0.16, rng.pick(PAL.stone));
    g.equip(x, z, w, d, H, 'old', 3);
  }

  private buildPlaza(g: Gen, x: number, z: number, inner: Rect) {
    // Башня Меридиан — главный ориентир города.
    const st = '#c9c2b2';
    g.b++;
    g.vol(x, 0, z, 44, 12, 44, F.LOBBY, st, { lit: 1, glass: '#9fb8c4', metal: 0.5 });
    g.roof(x, z, 44, 44, 12, 'plaza', st, 0.9);
    const tiers: [number, number, number][] = [[32, 12, 92], [27, 92, 158], [21, 158, 208], [14, 208, 238]];
    for (const [s, y0, y1] of tiers) {
      g.vol(x, y0 - 0.01, z, s, y1 - y0, s, F.DECO, st, { lit: 0.45, glass: '#6d8694', metal: 0.5 });
      // Вертикальные рёбра по углам придают силуэту стройность.
      for (const [ax, az] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.vol(x + ax * (s / 2 - 1.2), y0 - 0.01, z + az * (s / 2 - 1.2), 3.4, y1 - y0 + 3, 3.4, F.BLIND, '#dcd6c6', { lit: 0 });
      g.roof(x, z, s, s, y1, 'plaza', st, 0.8);
      g.band(x, z, s + 1, s + 1, y1 - 1.4, 1, 0.3, '#e0dac9');
    }
    g.vol(x, 238, z, 18, 4, 18, F.GLASS_B, '#4b5058', { lit: 1, glass: '#9fc3cf', metal: 0.6 });
    g.edge(x, z, 18, 18, 242);
    g.vol(x, 242, z, 8, 12, 8, F.DECO, st, { lit: 0.8 });
    g.edge(x, z, 8, 8, 254);
    g.vol(x, 254, z, 2.6, 22, 2.6, F.METAL, '#8f979c', { lit: 0 });
    g.prop('mast', x, 276, z, 0, 2);
    this.landmark.x = x;
    this.landmark.z = z;
    this.landmark.top = 254;
    for (const [ax, az] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const px = x + ax * (W(inner) / 2 - 5), pz = z + az * (D(inner) / 2 - 5);
      g.prop('tree', px, CURB, pz, 0, 1.1);
      g.prop('bench', px - ax * 5, CURB, pz, az > 0 ? Math.PI : 0);
      g.prop('planter', px, CURB, pz - az * 6, 0);
    }
  }

  private buildSite(g: Gen, r: Rect) {
    // Стройка: каркас с открытыми перекрытиями (потолки для ползания) и башенный кран.
    const { rng } = g;
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    g.patches.push({ x: cx, y: CURB + 0.05, z: cz, w: W(r), h: 0.1, d: D(r), kind: 'dirt' });
    const w = 34, d = 30, x = cx - 10, z = cz - 6, floors = 8, fh = 4.4;
    const con = '#9b978f';
    this.site.x = x;
    this.site.z = z;
    for (let k = 1; k <= floors; k++) {
      const y = k * fh;
      const shrink = k > 6 ? 10 : 0;
      g.box(x - shrink / 2, y - 0.35, z, w - shrink, 0.35, d, con);
      if (k === floors) g.roofs.push({ x: x - shrink / 2, z, w: w - shrink, d, y, district: 'site', b: g.b, open: false });
      g.edge(x - shrink / 2, z, w - shrink, d, y);
    }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      const px = x - w / 2 + 1 + (i * (w - 2)) / 3, pz = z - d / 2 + 1 + (j * (d - 2)) / 2;
      const top = i === 3 ? 6 * fh : floors * fh + 1.6;
      g.box(px, 0, pz, 0.8, top, 0.8, con);
    }
    g.box(x, 0, z, 6, floors * fh + 3, 6, '#8b877f');
    // Кран.
    const kx = cx + 20, kz = cz + 14, kh = 66;
    g.box(kx, 0, kz, 5, 1.2, 5, '#77736b');
    g.box(kx, 1.2, kz, 2, kh, 2, '#d59a2b');
    g.box(kx - 17, kh + 1.2, kz, 54, 1.5, 1.5, '#d59a2b');
    g.box(kx + 13, kh - 0.9, kz, 5, 2.1, 2.6, '#6f6a62');
    g.box(kx + 1.8, kh - 1.6, kz + 1.6, 2.2, 2.6, 2.2, '#e8e2d2');
    g.box(kx, kh + 2.7, kz, 1.2, 7, 1.2, '#d59a2b');
    g.box(kx - 30, kh - 18, kz, 0.16, 19, 0.16, '#33302b', false);
    g.box(kx - 30, kh - 20, kz, 5, 2, 1.8, '#8c6045');
    g.perches.push({ x: kx - 43.5, y: kh + 2.7, z: kz, nx: -1, nz: 0 }, { x: kx, y: kh + 9.7, z: kz, nx: 0, nz: 1 }, { x: kx + 9, y: kh + 2.7, z: kz, nx: 1, nz: 0 });
    for (let k = 0; k < 16; k++) g.prop('crate', cx + rng.range(-28, 30), CURB + 0.05, cz + rng.range(14, 30), rng.next() * 3, rng.range(0.8, 1.3));
    // Забор.
    const fc = '#3f5a5e';
    g.box(cx, CURB, r.z0 + 0.1, W(r), 2.3, 0.14, fc);
    g.box(r.x0 + 0.1, CURB, cz, 0.14, 2.3, D(r), fc);
    g.box(cx - 14, CURB, r.z1 - 0.1, W(r) - 28, 2.3, 0.14, fc);
  }

  private buildPort(g: Gen, r: Rect) {
    const { rng } = g;
    const lots: Rect[] = [];
    split(r, 46, () => rng.range(7, 10), rng, lots);
    const CC = ['#9a4530', '#2f5f73', '#7d7a3a', '#c07a2c', '#5a6066', '#3d6b4f'];
    lots.forEach((lot, n) => {
      const w = W(lot) - 2, d = D(lot) - 2, x = (lot.x0 + lot.x1) / 2, z = (lot.z0 + lot.z1) / 2;
      g.b++;
      if (n % 3 !== 1 && w > 14 && d > 14) {
        const H = rng.range(9, 15), tint = rng.pick(PAL.metal);
        g.vol(x, 0, z, w, H, d, rng.chance(0.7) ? F.METAL : F.BRICK, tint, { lit: 0.15, metal: 0.3 });
        g.roof(x, z, w, d, H, 'port', tint, 0.45);
        const rows = Math.floor(d / 7);
        for (let k = 0; k < rows; k++) g.box(x, H, z - d / 2 + 3.5 + k * 7, w - 4, 1.1, 2.2, '#8fa0a6');
      } else {
        const nx = Math.max(1, Math.floor(w / 13)), nz = Math.max(1, Math.floor(d / 3.4));
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          const h = rng.int(0, 4);
          for (let k = 0; k < h; k++) g.prop('container', lot.x0 + 7.5 + i * 13, CURB + k * 2.6, lot.z0 + 2.4 + j * 3.4, 0, 1, rng.pick(CC));
        }
      }
    });
  }

  private buildPark(g: Gen) {
    const { rng } = g;
    const p = this.park;
    const cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2, w = W(p), d = D(p);
    g.patches.push({ x: cx, y: CURB, z: cz, w, h: CURB, d, kind: 'pave' });
    g.patches.push({ x: cx, y: CURB + 0.06, z: cz, w: w - 9, h: 0.14, d: d - 9, kind: 'grass' });
    const path = (x: number, z: number, pw: number, pd: number) => g.patches.push({ x, y: CURB + 0.1, z, w: pw, h: 0.1, d: pd, kind: 'path' });
    path(cx, cz, w - 9, 4.4);
    path(cx, cz, 4.4, d - 9);
    path(cx, cz, 34, 34);
    path(cx, p.z0 + 24, w - 30, 3);
    path(cx, p.z1 - 24, w - 30, 3);
    path(p.x0 + 24, cz, 3, d - 30);
    path(p.x1 - 24, cz, 3, d - 30);
    // Монумент «Первая нить».
    g.box(cx, CURB, cz, 9, 0.5, 9, '#a8a294');
    g.box(cx, CURB + 0.5, cz, 6.4, 0.5, 6.4, '#b7b1a3');
    g.box(cx, CURB + 1, cz, 3, 3.2, 3, '#c3bdae');
    g.box(cx, CURB + 4.2, cz, 1.5, 15, 1.5, '#cfc9ba');
    g.box(cx, CURB + 17.6, cz, 6, 1.1, 1.1, '#d6a437');
    g.box(cx, CURB + 19.2, cz, 0.8, 2.6, 0.8, '#d6a437');
    g.perches.push({ x: cx, y: CURB + 21.8, z: cz, nx: 0, nz: 1 }, { x: cx - 2.8, y: CURB + 18.7, z: cz, nx: -1, nz: 0 }, { x: cx + 2.8, y: CURB + 18.7, z: cz, nx: 1, nz: 0 });
    const onPath = (x: number, z: number, m: number) =>
      Math.abs(z - cz) < 2.2 + m || Math.abs(x - cx) < 2.2 + m || (Math.abs(x - cx) < 17 + m && Math.abs(z - cz) < 17 + m) ||
      Math.abs(z - p.z0 - 24) < 1.5 + m || Math.abs(z - p.z1 + 24) < 1.5 + m || Math.abs(x - p.x0 - 24) < 1.5 + m || Math.abs(x - p.x1 + 24) < 1.5 + m;
    const trees: [number, number][] = [];
    for (let k = 0; k < 900 && trees.length < 190; k++) {
      const x = rng.range(p.x0 + 6, p.x1 - 6), z = rng.range(p.z0 + 6, p.z1 - 6);
      if (onPath(x, z, 1.6) || trees.some(([a, b]) => Math.hypot(a - x, b - z) < 5.4)) continue;
      trees.push([x, z]);
      g.prop('tree', x, CURB + 0.05, z, rng.next() * 6.28, rng.range(0.95, 1.6));
    }
    for (let k = -3; k <= 3; k++) {
      if (k === 0) continue;
      const o = k * 11 + Math.sign(k) * 9;
      g.prop('bench', cx + o, CURB + 0.1, cz - 3, 0);
      g.prop('bench', cx + o, CURB + 0.1, cz + 3, Math.PI);
      g.prop('lamp', cx + o + 4, CURB, cz - 3.4, Math.PI / 2, 0.72);
      g.prop('lamp', cx - 3.4, CURB, cz + o + 4, 0, 0.72);
      g.prop('bin', cx + o + 1.6, CURB + 0.1, cz - 3.1, 0);
    }
    for (const [ax, az] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      g.prop('planter', cx + ax * 12, CURB + 0.1, cz + az * 12, 0);
      g.prop('bench', cx + ax * 8, CURB + 0.1, cz + az * 15, az > 0 ? Math.PI : 0);
    }
  }

  private buildStreets(g: Gen) {
    const { rng } = g;
    const CAR = ['#d8d8d4', '#26292e', '#8a9097', '#6e2f27', '#2c4a5c', '#b8a07a', '#40543f', '#c9c4b8'];
    for (const b of this.blocks) {
      if (b.district === 'river') continue;
      const r = b.rect;
      const parkSkip = b.district === 'park';
      const sides: { len: number; at: (t: number, off: number) => [number, number]; ry: number; road: Road; ok: boolean }[] = [
        { len: W(r), at: (t, o) => [r.x0 + t, r.z0 + o], ry: Math.PI, road: this.roadsZ[b.j], ok: this.roadZExists(b.j, b.i) },
        { len: W(r), at: (t, o) => [r.x1 - t, r.z1 - o], ry: 0, road: this.roadsZ[b.j + 1], ok: this.roadZExists(b.j + 1, b.i) },
        { len: D(r), at: (t, o) => [r.x0 + o, r.z1 - t], ry: -Math.PI / 2, road: this.roadsX[b.i], ok: this.roadXExists(b.i, b.j) },
        { len: D(r), at: (t, o) => [r.x1 - o, r.z0 + t], ry: Math.PI / 2, road: this.roadsX[b.i + 1], ok: this.roadXExists(b.i + 1, b.j) },
      ];
      for (const s of sides) {
        if (!s.ok) continue;
        const n = Math.max(2, Math.round(s.len / 27));
        for (let k = 0; k < n; k++) {
          const [x, z] = s.at(((k + 0.5) / n) * s.len, 0.85);
          g.prop('lamp', x, CURB, z, s.ry, 1);
        }
        const treeP = { core: 0.35, office: 0.5, living: 0.8, old: 0.5, port: 0, park: 0, plaza: 0.7, site: 0, river: 0 }[b.district];
        const m = Math.floor(s.len / 9);
        for (let k = 0; k < m; k++) {
          const t = ((k + 0.5) / m) * s.len;
          if (t < 9 || t > s.len - 9) continue;
          const nearLamp = Math.abs(((t / s.len) * n) % 1 - 0.5) * (s.len / n) < 2.6;
          const [x, z] = s.at(t, 1.1);
          if (!nearLamp && rng.chance(treeP)) g.prop('tree', x, CURB, z, rng.next() * 6.28, rng.range(0.62, 0.86));
          else if (!nearLamp && rng.chance(0.16)) g.prop(rng.pick(['bin', 'hydrant', 'bench', 'bollard'] as const), x, CURB, z, s.ry + Math.PI);
        }
        if (s.road.avenue && rng.chance(0.3) && !parkSkip) {
          const [x, z] = s.at(s.len * 0.36, 1.5);
          g.prop('busStop', x, CURB, z, s.ry + Math.PI);
        }
        if (rng.chance(0.14) && !parkSkip && b.district !== 'port') {
          const [x, z] = s.at(s.len * rng.range(0.25, 0.75), 2.2);
          g.prop('kiosk', x, CURB, z, s.ry);
        }
        // Припаркованные машины у обочины.
        const slots = Math.floor((s.len - 22) / 6.4);
        for (let k = 0; k < slots; k++) {
          if (!rng.chance(s.road.avenue ? 0.22 : 0.42)) continue;
          const [x, z] = s.at(11 + (k + 0.5) * 6.4, -1.2);
          g.prop('car', x, 0, z, s.ry + Math.PI / 2, 1, rng.pick(CAR), rng.int(0, 2));
        }
      }
    }
    // Светофоры на перекрёстках.
    for (let i = 0; i < this.roadsX.length; i++) for (let j = 0; j < this.roadsZ.length; j++) {
      if (!this.hasSignal(i, j)) continue;
      const X = this.roadsX[i], Z = this.roadsZ[j];
      const o = 0.9;
      // v = 0 — сигнал для движения вдоль X, v = 1 — вдоль Z.
      g.prop('signal', X.c + X.hw + o, CURB, Z.c + Z.hw + o, Math.PI / 2, 1, undefined, 0);
      g.prop('signal', X.c - X.hw - o, CURB, Z.c - Z.hw - o, -Math.PI / 2, 1, undefined, 0);
      g.prop('signal', X.c - X.hw - o, CURB, Z.c + Z.hw + o, 0, 1, undefined, 1);
      g.prop('signal', X.c + X.hw + o, CURB, Z.c - Z.hw - o, Math.PI, 1, undefined, 1);
    }
    // Мусорные контейнеры и ящики в переулках.
    for (const b of this.blocks) {
      if (b.district !== 'old' && b.district !== 'living') continue;
      for (let k = 0; k < 2; k++) {
        const x = rng.range(b.rect.x0 + 14, b.rect.x1 - 14), z = rng.range(b.rect.z0 + 14, b.rect.z1 - 14);
        if (g.volumes.some((v) => Math.abs(v.x - x) < v.w / 2 + 1.2 && Math.abs(v.z - z) < v.d / 2 + 1.2)) continue;
        g.prop('dumpster', x, CURB, z, rng.int(0, 1) * (Math.PI / 2));
      }
    }
  }

  /** Каменный парапет вдоль воды: по нему можно бегать, через него — перемахнуть. */
  private buildQuays(g: Gen) {
    const c = '#8c877c', b = this.bounds, r = this.river;
    for (const x of [r.x0 - 0.2, r.x1 + 0.2]) {
      let z = b.z0;
      for (const br of [...this.bridges, null]) {
        const end = br ? br.z - br.hw - 3.2 : b.z1;
        if (end - z > 1) g.box(x, 0, (z + end) / 2, 0.4, 0.95, end - z, c);
        if (br) z = br.z + br.hw + 3.2;
      }
    }
    for (const x of [b.x0 + 0.2, b.x1 - 0.2]) g.box(x, 0, 0, 0.4, 0.95, b.z1 - b.z0, c);
    for (const z of [b.z0 + 0.2, b.z1 - 0.2]) {
      g.box((b.x0 + r.x0) / 2, 0, z, r.x0 - b.x0 - 0.8, 0.95, 0.4, c);
      g.box((b.x1 + r.x1) / 2, 0, z, b.x1 - r.x1 - 0.8, 0.95, 0.4, c);
    }
  }

  /** На перекрёстке есть светофор, если сходятся хотя бы три дороги. */
  hasSignal(i: number, j: number): boolean {
    let n = 0;
    if (this.roadXExists(i, j - 1)) n++;
    if (this.roadXExists(i, j)) n++;
    if (this.roadZExists(j, i - 1)) n++;
    if (this.roadZExists(j, i)) n++;
    return n >= 3;
  }

  /** Ближайшая точка тротуара у квартала — для мирных точек появления. */
  sidewalkPoint(b: Block, t: number, off = 2): { x: number; z: number; ry: number } {
    const r = b.rect, w = W(r), d = D(r), per = 2 * (w + d);
    let s = ((t % 1) + 1) % 1 * per;
    if (s < w) return { x: clamp(r.x0 + s, r.x0 + off, r.x1 - off), z: r.z0 + off, ry: Math.PI };
    s -= w;
    if (s < d) return { x: r.x1 - off, z: clamp(r.z0 + s, r.z0 + off, r.z1 - off), ry: Math.PI / 2 };
    s -= d;
    if (s < w) return { x: clamp(r.x1 - s, r.x0 + off, r.x1 - off), z: r.z1 - off, ry: 0 };
    s -= w;
    return { x: r.x0 + off, z: clamp(r.z1 - s, r.z0 + off, r.z1 - off), ry: -Math.PI / 2 };
  }

  blockAt(x: number, z: number): Block | null {
    return this.blocks.find((b) => x >= b.rect.x0 && x <= b.rect.x1 && z >= b.rect.z0 && z <= b.rect.z1) ?? null;
  }
}
