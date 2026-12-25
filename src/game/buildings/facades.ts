import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType, Vector4 } from 'three';
import { clamp, hash01 } from '../core/math';
import { F, FACADE_DIM } from '../world/CityPlan';

/** a — яркость, h — высота рельефа, g — стекло, t — доля цвета здания, r — шероховатость. */
interface Fill { a?: number; h?: number; g?: number; t?: number; r?: number }

/** Развёртка одного модуля фасада (окно + простенок). Все координаты — в метрах от левого нижнего угла. */
class Sheet {
  readonly S: number;
  readonly w: number;
  readonly H: number;
  readonly a: Float32Array;
  readonly h: Float32Array;
  readonly g: Float32Array;
  readonly t: Float32Array;
  readonly r: Float32Array;

  constructor(S: number, layer: number, a: number, r: number, t = 1) {
    this.S = S;
    [this.w, this.H] = FACADE_DIM[layer];
    const n = S * S;
    this.a = new Float32Array(n).fill(a);
    this.h = new Float32Array(n).fill(0.5);
    this.g = new Float32Array(n);
    this.t = new Float32Array(n).fill(t);
    this.r = new Float32Array(n).fill(r);
  }

  rect(x0: number, y0: number, x1: number, y1: number, f: Fill): this {
    const { S } = this;
    const i0 = clamp(Math.round((x0 / this.w) * S), 0, S), i1 = clamp(Math.round((x1 / this.w) * S), 0, S);
    const j0 = clamp(Math.round((y0 / this.H) * S), 0, S), j1 = clamp(Math.round((y1 / this.H) * S), 0, S);
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      const k = j * S + i;
      if (f.a !== undefined) this.a[k] = f.a;
      if (f.h !== undefined) this.h[k] = f.h;
      if (f.g !== undefined) this.g[k] = f.g;
      if (f.t !== undefined) this.t[k] = f.t;
      if (f.r !== undefined) this.r[k] = f.r;
    }
    return this;
  }

  each(fn: (x: number, y: number, k: number) => void): this {
    const { S } = this;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) fn(((i + 0.5) / S) * this.w, ((j + 0.5) / S) * this.H, j * S + i);
    return this;
  }

  /** Кладка: nx × ny блоков со швом jw метров. */
  joints(nx: number, ny: number, jw: number, stagger: boolean, depth: number, vary: number, dark = 0.72): this {
    return this.each((x, y, k) => {
      const gy = (y / this.H) * ny, row = Math.floor(gy);
      const gx = (x / this.w) * nx + (stagger && row % 2 ? 0.5 : 0), col = Math.floor(gx) % nx;
      if (((gx % 1) * this.w) / nx < jw || ((gy % 1) * this.H) / ny < jw) {
        this.a[k] *= dark;
        this.h[k] -= depth;
      } else this.a[k] *= 1 - vary / 2 + vary * hash01(col + nx * 3.7, row + ny * 1.3);
    });
  }

  window(x0: number, y0: number, x1: number, y1: number, o: { cols?: number; rows?: number; fr?: number; fa?: number; ft?: number; depth?: number } = {}): this {
    const { cols = 1, rows = 1, fr = 0.07, fa = 0.7, ft = 0, depth = 0.3 } = o;
    this.rect(x0, y0, x1, y1, { a: fa, h: 0.5 - depth, g: 0, t: ft, r: 0.5 });
    const cw = (x1 - x0 - fr) / cols, ch = (y1 - y0 - fr) / rows;
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      this.rect(x0 + fr + c * cw, y0 + fr + r * ch, x0 + (c + 1) * cw, y0 + (r + 1) * ch, { a: 0.3, h: 0.42 - depth, g: 1, t: 0, r: 0.06 });
    }
    return this;
  }
}

function draw(S: number): Sheet[] {
  const out: Sheet[] = [];

  const brick = new Sheet(S, F.BRICK, 0.92, 0.9).joints(12, 44, 0.013, true, 0.1, 0.4, 0.8);
  brick.rect(0.62, 0.72, 2.28, 0.9, { a: 0.72, h: 0.74, t: 0.2, r: 0.8 }).rect(0.62, 2.78, 2.28, 3.04, { a: 0.68, h: 0.64, t: 0.2, r: 0.8 });
  brick.window(0.8, 0.9, 2.1, 2.78, { rows: 2, fa: 0.66 });
  out[F.BRICK] = brick;

  const tan = new Sheet(S, F.TAN, 0.96, 0.92);
  tan.rect(0, 0, 3.2, 0.18, { a: 0.84, h: 0.66 });
  for (const x of [0.36, 1.76]) {
    tan.rect(x - 0.1, 0.84, x + 1.18, 2.98, { a: 1.06, h: 0.62 }).rect(x - 0.16, 0.76, x + 1.24, 0.9, { a: 1.12, h: 0.8 });
    tan.window(x, 0.92, x + 1.08, 2.86, { rows: 3, fa: 0.78 });
  }
  out[F.TAN] = tan;

  const stone = new Sheet(S, F.STONE, 1, 0.86).joints(3, 6, 0.022, true, 0.16, 0.14, 0.7);
  stone.rect(0, 0, 0.32, 3.7, { a: 1.06, h: 0.76 }).rect(2.98, 0, 3.3, 3.7, { a: 1.06, h: 0.76 });
  stone.rect(0.6, 0.6, 2.7, 3.12, { a: 1.08, h: 0.66 }).rect(0.5, 0.5, 2.8, 0.66, { a: 1.12, h: 0.84 });
  stone.window(0.74, 0.7, 2.56, 3.0, { cols: 2, rows: 2, fa: 0.2, depth: 0.34 });
  out[F.STONE] = stone;

  const deco = new Sheet(S, F.DECO, 0.8, 0.8);
  deco.each((x, y, k) => {
    // Шевроны в простенках между этажами.
    if (y < 1.0) {
      const v = Math.abs((((x - 0.42) / 0.54) % 1) - 0.5) * 0.5 + y * 0.9;
      deco.h[k] = 0.36 + 0.16 * Math.abs(((v * 5) % 1) - 0.5) * 2;
      deco.a[k] = 0.66 + 0.18 * Math.abs(((v * 5) % 1) - 0.5) * 2;
    }
  });
  deco.rect(0, 0, 0.4, 3.8, { a: 1.08, h: 0.92 }).rect(2.6, 0, 3, 3.8, { a: 1.08, h: 0.92 }).rect(1.4, 0, 1.6, 3.8, { a: 1.02, h: 0.74 });
  deco.window(0.46, 1.0, 1.36, 3.74, { rows: 3, fa: 0.16, fr: 0.05 }).window(1.64, 1.0, 2.54, 3.74, { rows: 3, fa: 0.16, fr: 0.05 });
  out[F.DECO] = deco;

  const strip = new Sheet(S, F.STRIP, 1, 0.7);
  strip.each((x, y, k) => {
    if ((x % 1.5) < 0.022 && (y < 1 || y > 3.1)) {
      strip.a[k] = 0.62;
      strip.h[k] = 0.36;
    }
  });
  strip.rect(0, 0.86, 6, 1.0, { a: 1.08, h: 0.78 }).rect(0, 3.1, 6, 3.22, { a: 1.08, h: 0.78 });
  strip.window(-0.035, 1.0, 6.035, 3.1, { cols: 4, fa: 0.13, fr: 0.07, depth: 0.26 });
  out[F.STRIP] = strip;

  const ga = new Sheet(S, F.GLASS_A, 0.15, 0.4, 0);
  ga.rect(0, 0, 3, 3.9, { h: 0.62 });
  ga.rect(0.045, 0.05, 2.955, 0.82, { a: 0.2, g: 0.45, h: 0.5, r: 0.14 }).rect(0.045, 0.88, 1.48, 3.85, { a: 0.3, g: 1, h: 0.48, r: 0.05 }).rect(1.52, 0.88, 2.955, 3.85, { a: 0.3, g: 1, h: 0.48, r: 0.05 });
  out[F.GLASS_A] = ga;

  const gb = new Sheet(S, F.GLASS_B, 0.42, 0.45, 0.4);
  gb.rect(0, 0, 3.6, 4, { h: 0.7 });
  gb.rect(0.08, 0.1, 3.52, 0.95, { a: 0.26, g: 0.45, h: 0.5, t: 0, r: 0.2 });
  gb.rect(0.08, 1.02, 1.77, 3.1, { a: 0.3, g: 1, h: 0.46, t: 0, r: 0.05 }).rect(1.83, 1.02, 3.52, 3.1, { a: 0.3, g: 1, h: 0.46, t: 0, r: 0.05 }).rect(0.08, 3.17, 3.52, 3.92, { a: 0.3, g: 1, h: 0.46, t: 0, r: 0.05 });
  out[F.GLASS_B] = gb;

  const panel = new Sheet(S, F.PANEL, 0.98, 0.93);
  panel.each((x, y, k) => (panel.a[k] *= 0.95 + 0.1 * hash01(Math.floor(x * 60), Math.floor(y * 60))));
  panel.rect(0, 0, 5.4, 0.05, { a: 0.4, h: 0.2 }).rect(0, 0, 0.05, 3.1, { a: 0.4, h: 0.2 }).rect(2.68, 0, 2.72, 3.1, { a: 0.5, h: 0.24 });
  panel.rect(0.46, 0.76, 2.24, 0.86, { a: 0.66, h: 0.72, t: 0.2 }).window(0.56, 0.86, 2.14, 2.5, { cols: 2, fa: 0.78 });
  panel.rect(3.0, 0.1, 5.12, 2.82, { a: 0.5, h: 0.12 }).window(3.06, 1.08, 5.06, 2.74, { cols: 3, fa: 0.74, depth: 0.2 });
  panel.rect(2.94, 0.08, 5.18, 1.1, { a: 0.86, h: 0.92, g: 0 });
  panel.each((x, y, k) => {
    if (x > 2.98 && x < 5.14 && y > 0.14 && y < 1.02 && (x * 7) % 1 < 0.3) panel.h[k] = 0.7;
  });
  out[F.PANEL] = panel;

  const shop = new Sheet(S, F.SHOP, 0.9, 0.7);
  shop.rect(0, 0, 5.2, 0.42, { a: 0.5, h: 0.72, t: 0.5 }).rect(0, 0, 0.24, 4.6, { a: 1, h: 0.86 }).rect(4.96, 0, 5.2, 4.6, { a: 1, h: 0.86 });
  shop.window(0.24, 0.42, 3.5, 3.4, { cols: 2, fa: 0.12, depth: 0.28 }).window(3.56, 0.06, 4.94, 3.4, { cols: 1, fa: 0.12, depth: 0.42 });
  shop.rect(4.6, 1.2, 4.66, 2.1, { a: 0.8, g: 0, h: 0.5 }).rect(3.56, 2.5, 4.94, 2.57, { a: 0.12, g: 0, h: 0.4 });
  shop.rect(0.1, 3.5, 5.1, 4.42, { a: 0.42, h: 0.66, t: 0.55 }).rect(0, 4.42, 5.2, 4.6, { a: 1.1, h: 0.95 });
  out[F.SHOP] = shop;

  const lobby = new Sheet(S, F.LOBBY, 1, 0.5).joints(2, 7, 0.016, false, 0.12, 0.08, 0.7);
  lobby.rect(0, 0, 0.5, 5.6, { h: 0.94, a: 1.06 }).rect(4.1, 0, 4.6, 5.6, { h: 0.94, a: 1.06 });
  lobby.window(0.5, 0.12, 4.1, 4.9, { cols: 3, rows: 3, fa: 0.2, ft: 0, fr: 0.06, depth: 0.4 });
  lobby.rect(0, 5.0, 4.6, 5.2, { a: 0.7, h: 0.7 });
  out[F.LOBBY] = lobby;

  const metal = new Sheet(S, F.METAL, 0.94, 0.46);
  metal.each((x, y, k) => {
    metal.h[k] = 0.5 + 0.2 * Math.sin((x / 0.25) * Math.PI * 2);
    metal.a[k] *= 0.92 + 0.12 * Math.sin((x / 0.25) * Math.PI * 2);
    if (y % 2 < 0.03) metal.a[k] *= 0.6;
  });
  out[F.METAL] = metal;

  const blind = new Sheet(S, F.BLIND, 1, 0.82).joints(2, 3, 0.02, false, 0.18, 0.06, 0.66);
  out[F.BLIND] = blind;
  return out;
}

/** Комнат на один модуль: у двойных окон свет включается независимо. */
const ROOMS = [1, 2, 1, 2, 2, 1, 1, 2, 1, 1, 1, 1];

export interface FacadeTextures { a: DataArrayTexture; b: DataArrayTexture; dims: Vector4[] }

export function buildFacadeTextures(S: number, aniso: number): FacadeTextures {
  const sheets = draw(S);
  const L = sheets.length, n = S * S;
  const da = new Uint8Array(n * 4 * L), db = new Uint8Array(n * 4 * L);
  const blur = new Float32Array(n), tmp = new Float32Array(n);
  const R = Math.max(2, Math.round(S / 40));
  const K = (S / 256) * 2.6;
  sheets.forEach((s, layer) => {
    // Затенение ниш: насколько точка ниже своего окружения.
    for (let j = 0; j < S; j++) {
      let sum = 0;
      for (let i = -R; i <= R; i++) sum += s.h[j * S + ((i + S) % S)];
      for (let i = 0; i < S; i++) {
        tmp[j * S + i] = sum / (2 * R + 1);
        sum += s.h[j * S + ((i + R + 1) % S)] - s.h[j * S + ((i - R + S) % S)];
      }
    }
    for (let i = 0; i < S; i++) {
      let sum = 0;
      for (let j = -R; j <= R; j++) sum += tmp[((j + S) % S) * S + i];
      for (let j = 0; j < S; j++) {
        blur[j * S + i] = sum / (2 * R + 1);
        sum += tmp[((j + R + 1) % S) * S + i] - tmp[((j - R + S) % S) * S + i];
      }
    }
    const o = layer * n * 4;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const k = j * S + i, p = o + k * 4;
      da[p] = clamp((s.a[k] / 1.25) * 255, 0, 255);
      da[p + 1] = s.g[k] * 255;
      da[p + 2] = s.t[k] * 255;
      da[p + 3] = s.r[k] * 255;
      const dx = s.h[j * S + ((i + 1) % S)] - s.h[j * S + ((i - 1 + S) % S)];
      const dy = s.h[((j + 1) % S) * S + i] - s.h[((j - 1 + S) % S) * S + i];
      const nx = -dx * K, ny = -dy * K, l = Math.hypot(nx, ny, 1);
      db[p] = (nx / l) * 127 + 128;
      db[p + 1] = (ny / l) * 127 + 128;
      db[p + 2] = clamp(1 - Math.max(0, blur[k] - s.h[k]) * 1.5, 0.25, 1) * 255;
      db[p + 3] = 255;
    }
  });
  const mk = (d: Uint8Array<ArrayBuffer>) => {
    const t = new DataArrayTexture(d, S, S, L);
    t.format = RGBAFormat;
    t.type = UnsignedByteType;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = aniso;
    t.needsUpdate = true;
    return t;
  };
  return { a: mk(da), b: mk(db), dims: FACADE_DIM.map(([w, h], i) => new Vector4(w, h, ROOMS[i], 0)) };
}
