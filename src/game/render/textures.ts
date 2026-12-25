import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three';
import { RNG } from '../core/math';

/** Периодический шум значений: бесшовно тайлится с периодом `period`. */
function lattice(period: number, rng: RNG) {
  const g = new Float32Array(period * period);
  for (let i = 0; i < g.length; i++) g[i] = rng.next();
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const x0 = ((xi % period) + period) % period, x1 = (x0 + 1) % period;
    const y0 = ((yi % period) + period) % period, y1 = (y0 + 1) % period;
    const a = g[y0 * period + x0], b = g[y0 * period + x1];
    const c = g[y1 * period + x0], d = g[y1 * period + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

/**
 * Общая бесшовная текстура шума:
 * R — крупный fbm, G — средний fbm, B — «гребни» (трещины, облака), A — мелкое зерно.
 */
export function makeNoiseTexture(size = 256): DataTexture {
  const rng = new RNG(90210);
  const fbm = (base: number, oct: number) => {
    const layers = Array.from({ length: oct }, (_, i) => lattice(base << i, rng));
    return (u: number, v: number) => {
      let s = 0, a = 0.5, n = 0;
      for (let i = 0; i < oct; i++) {
        s += layers[i](u * (base << i), v * (base << i)) * a;
        n += a;
        a *= 0.5;
      }
      return s / n;
    };
  };
  const f1 = fbm(4, 5);
  const f2 = fbm(12, 4);
  const f3 = fbm(6, 4);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size, i = (y * size + x) * 4;
      data[i] = Math.min(255, Math.max(0, (f1(u, v) - 0.5) * 1.7 * 255 + 127));
      data[i + 1] = Math.min(255, Math.max(0, (f2(u, v) - 0.5) * 1.7 * 255 + 127));
      data[i + 2] = Math.min(255, (1 - Math.abs(f3(u, v) * 2 - 1) * 2.2) * 255 < 0 ? 0 : (1 - Math.abs(f3(u, v) * 2 - 1) * 2.2) * 255);
      data[i + 3] = rng.next() * 255;
    }
  }
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new CanvasTexture(c);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  return t;
}

let glow: CanvasTexture | null = null;
/** Мягкое круглое свечение для частиц и огней. */
export function glowTexture(): CanvasTexture {
  if (glow) return glow;
  glow = canvasTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,.55)');
    g.addColorStop(0.6, 'rgba(255,255,255,.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
  return glow;
}
