import { type BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, type Material, MeshStandardMaterial, Vector3 } from 'three';
import { hash01, RNG } from '../core/math';
import { Halos } from '../render/Halos';
import { after, enhance, shared } from '../render/materials';
import type { Preset } from '../render/Quality';
import { canvasTexture } from '../render/textures';
import type { CityPlan, Prop, PropType } from './CityPlan';
import { type CarKind, carGeometry, propGeometry, treeFar, treeLeaves, treeTrunk } from './propGeometry';

export const SIGNAL_CYCLE = 26;
/** Сдвиг цикла светофора для перекрёстка. */
export const signalOffset = (i: number, j: number) => ((i * 7 + j * 5) % 4) * 6.5;
/** Состояние для движения вдоль X (axis 0) или Z (axis 1): 0 — красный, 1 — жёлтый, 2 — зелёный. */
export function signalState(i: number, j: number, axis: 0 | 1, t: number): 0 | 1 | 2 {
  const p = (t + signalOffset(i, j) + axis * (SIGNAL_CYCLE / 2)) % SIGNAL_CYCLE;
  return p < 10 ? 2 : p < 12 ? 1 : 0;
}

/** Материал реквизита: цвет и свойства поверхности берутся из вершин, свечение — по коду детали. */
export function propMaterial(): MeshStandardMaterial {
  return enhance(new MeshStandardMaterial({ roughness: 0.75, metalness: 0.05 }), 'prop', (s) => {
    s.vertexShader = after('attribute vec3 aCol;\nattribute vec4 aMat;\nattribute vec4 aInst;\nvarying vec3 vPc;\nflat varying vec4 vPm;\nflat varying float vPi;\nvarying vec3 vPp;\n' + s.vertexShader, 'begin_vertex', `
      vPc = aCol * mix(vec3(1.0), aInst.rgb, aMat.x);
      vPm = aMat;
      vPi = aInst.a;
      vPp = position;`);
    let f = 'varying vec3 vPc;\nflat varying vec4 vPm;\nflat varying float vPi;\nvarying vec3 vPp;\n' + s.fragmentShader;
    f = after(f, 'color_fragment', `
      float pn = texture2D(uNoise, vPp.xz * 0.31 + vPp.y * 0.23 + vPi * 0.13).g;
      diffuseColor.rgb = vPc * mix(1.0, 0.84 + 0.3 * pn, smoothstep(0.25, 0.6, vPm.z)) * (1.0 - 0.18 * uWet);`);
    f = after(f, 'roughnessmap_fragment', 'roughnessFactor = mix(vPm.z, vPm.z * 0.55, uWet);');
    f = after(f, 'metalnessmap_fragment', 'metalnessFactor = vPm.w;');
    f = after(f, 'emissivemap_fragment', /* glsl */ `
      int pe = int(vPm.y + 0.5);
      if (pe > 0) {
        float cyc = mod(uTime + vPi, ${SIGNAL_CYCLE.toFixed(1)});
        float k = 0.0;
        if (pe == 1) k = uNight * 5.0;
        else if (pe == 2) k = cyc >= 12.0 ? 4.0 : 0.04;
        else if (pe == 3) k = cyc >= 10.0 && cyc < 12.0 ? 4.0 : 0.04;
        else if (pe == 4) k = cyc < 10.0 ? 3.4 : 0.04;
        else if (pe == 5) k = 0.12 + uNight * 1.5;
        else if (pe == 6) k = 0.15 + uNight * 7.0 * step(0.0, vPi);
        else if (pe == 7) k = 0.2 + uNight * 2.4 * step(0.0, vPi);
        else if (pe == 8) k = (0.2 + uNight * 6.0) * step(0.5, fract(uTime * 0.55 + vPi));
        else if (pe == 9) k = 6.0 * step(0.5, fract(uTime * 3.0 + vPp.x * 2.0));
        totalEmissiveRadiance += vPc * k;
      }`);
    s.fragmentShader = f;
  });
}

function leafMaterial(): MeshStandardMaterial {
  const rng = new RNG(21);
  const map = canvasTexture(128, 128, (x) => {
    x.clearRect(0, 0, 128, 128);
    for (let i = 0; i < 74; i++) {
      const a = rng.next() * 6.28, r = Math.sqrt(rng.next()) * 52;
      const l = 120 + rng.next() * 110;
      x.fillStyle = `rgb(${l * 0.9},${l},${l * 0.62})`;
      x.save();
      x.translate(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
      x.rotate(rng.next() * 6.28);
      x.beginPath();
      x.ellipse(0, 0, rng.range(6, 11), rng.range(3, 5), 0, 0, 7);
      x.fill();
      x.restore();
    }
  });
  const m = new MeshStandardMaterial({ map, alphaTest: 0.32, side: DoubleSide, roughness: 0.82 });
  return enhance(m, 'leaf', (s) => {
    s.vertexShader = after('attribute vec4 aInst;\nvarying vec3 vLc;\nuniform float uTime;\n' + s.vertexShader, 'begin_vertex', `
      vLc = aInst.rgb;
      float sw = sin(uTime * 1.7 + instanceMatrix[3].x * 0.35 + position.x * 1.3) * 0.07 + sin(uTime * 3.1 + position.z * 2.1) * 0.03;
      transformed.xz += sw * (position.y - 2.0) * 0.4;`);
    let f = 'varying vec3 vLc;\n' + s.fragmentShader;
    f = after(f, 'map_fragment', `diffuseColor.rgb *= vLc;
      // Листва у самой камеры тает, чтобы не закрывать героя.
      float ld = length(vViewPosition);
      if (ld < 10.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > smoothstep(4.0, 10.0, ld)) discard;`);
    f = after(f, 'normal_fragment_begin', 'normal = normalize(vNormal);');
    // Просвет листвы против солнца.
    s.fragmentShader = after(f, 'emissivemap_fragment', 'totalEmissiveRadiance += diffuseColor.rgb * uHazeSun * (1.0 - uNight) * 0.16;');
  });
}

interface Layer { mesh: InstancedMesh; inst: InstancedBufferAttribute; near: number; far: number; n: number }
interface Kind { n: number; data: Float32Array; col: Float32Array; layers: Layer[]; range: number }

const RANGE: Partial<Record<PropType, number>> = {
  lamp: 300, tree: 420, signal: 240, bench: 120, bin: 90, hydrant: 90, bollard: 80, ac: 220, tank: 420, vent: 160, dish: 160, mast: 700, solar: 180, planter: 160,
  hatch: 260, busStop: 220, umbrella: 160, crate: 200, dumpster: 170, kiosk: 240, container: 420, awning: 200, billboard: 520,
};
const LEAF = ['#8fae4e', '#7a9c45', '#a2b356', '#6b8f46', '#b7a94f', '#c4873e', '#86a35a'];

/** Весь мелкий реквизит. Экземпляры отбираются по расстоянию и конусу зрения, поэтому на экран уходит малая часть. */
export class Props {
  readonly group = new Group();
  readonly material = propMaterial();
  readonly halos = new Halos(420);
  private kinds: Kind[] = [];
  private lamps: Float32Array;
  private last = new Vector3(1e9, 0, 0);
  private lastDir = new Vector3();
  private scale = 1;
  private night = -1;

  constructor(plan: CityPlan, q: Preset) {
    this.scale = q.propRange;
    const by = new Map<string, Prop[]>();
    for (const p of plan.props) {
      const k = p.t === 'car' ? 'car' + ((p.v ?? 0) % 3) : p.t;
      (by.get(k) ?? by.set(k, []).get(k)!).push(p);
    }
    const leaf = leafMaterial();
    for (const [k, list] of by) {
      if (k === 'tree') {
        const near = 74;
        this.add(list, 420, [[treeTrunk(), this.material, 0, near], [treeLeaves(), leaf, 0, near], [treeFar(), this.material, near, 420]], (p) => LEAF[Math.floor(hash01(p.x, p.z) * LEAF.length)], () => 0);
      } else if (k.startsWith('car')) {
        const v = Number(k[3]) as CarKind;
        this.add(list, 210, [[carGeometry(v), this.material, 0, 80], [carGeometry(v, false), this.material, 80, 210]], (p) => p.c ?? '#999', () => -1);
      } else {
        const t = k as PropType, r = RANGE[t] ?? 150;
        this.add(list, r, [[propGeometry(t), this.material, 0, r]], (p) => p.c ?? (t === 'kiosk' ? ['#a8503a', '#3f6e70', '#c9973f'][Math.floor(hash01(p.x, p.z) * 3)] : '#ffffff'), (p) => (t === 'signal' ? this.signalPhase(plan, p) : hash01(p.x, p.z)));
      }
    }
    const lamps = by.get('lamp') ?? [];
    this.lamps = new Float32Array(lamps.length * 3);
    lamps.forEach((p, i) => this.lamps.set([p.x + Math.sin(p.ry) * 1.6 * p.s, p.y + 7 * p.s, p.z + Math.cos(p.ry) * 1.6 * p.s], i * 3));
    this.group.add(this.halos.points);
  }

  private signalPhase(plan: CityPlan, p: Prop): number {
    let bi = 0, bj = 0;
    plan.roadsX.forEach((r, i) => Math.abs(r.c - p.x) < Math.abs(plan.roadsX[bi].c - p.x) && (bi = i));
    plan.roadsZ.forEach((r, j) => Math.abs(r.c - p.z) < Math.abs(plan.roadsZ[bj].c - p.z) && (bj = j));
    return signalOffset(bi, bj) + (p.v ?? 0) * (SIGNAL_CYCLE / 2);
  }

  private add(list: Prop[], range: number, defs: [BufferGeometry, Material, number, number][], color: (p: Prop) => string, param: (p: Prop) => number) {
    const n = list.length;
    const data = new Float32Array(n * 6), col = new Float32Array(n * 4);
    const c = new Color();
    list.forEach((p, i) => {
      data.set([p.x, p.y, p.z, Math.cos(p.ry) * p.s, Math.sin(p.ry) * p.s, p.s], i * 6);
      c.set(color(p));
      col.set([c.r, c.g, c.b, param(p)], i * 4);
    });
    const layers = defs.map(([geo, mat, near, far]) => {
      const inst = new InstancedBufferAttribute(new Float32Array(n * 4), 4);
      inst.setUsage(DynamicDrawUsage);
      geo.setAttribute('aInst', inst);
      const mesh = new InstancedMesh(geo, mat, n);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = near === 0;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return { mesh, inst, near, far, n: 0 };
    });
    this.kinds.push({ n, data, col, layers, range });
  }

  setQuality(q: Preset) {
    this.scale = q.propRange;
    this.last.x = 1e9;
  }

  update(cam: Vector3, dir: Vector3) {
    const moved = this.last.distanceToSquared(cam) > 25 || this.lastDir.dot(dir) < 0.985;
    const night = shared.uNight.value;
    if (!moved && Math.abs(night - this.night) < 0.04) return;
    this.last.copy(cam);
    this.lastDir.copy(dir);
    this.night = night;
    const dx = dir.x, dz = dir.z, dl = Math.hypot(dx, dz) || 1;
    // При взгляде вниз или вверх конус шире.
    const cos = dl < 0.7 ? -1 : 0.28;
    const fx = dx / dl, fz = dz / dl;
    for (const k of this.kinds) {
      const R = k.range * this.scale, D = k.data;
      for (const l of k.layers) l.n = 0;
      for (let i = 0; i < k.n; i++) {
        const o = i * 6, x = D[o] - cam.x, z = D[o + 2] - cam.z;
        const d2 = x * x + z * z;
        if (d2 > R * R) continue;
        const d = Math.sqrt(d2);
        if (d > 34 && (x * fx + z * fz) / d < cos) continue;
        for (const l of k.layers) {
          const near = l.near * Math.min(1, this.scale + 0.2), far = l.far === k.range ? R : l.far * Math.min(1, this.scale + 0.2);
          if (d < near || d >= far) continue;
          const m = l.mesh.instanceMatrix.array as Float32Array, a = l.inst.array as Float32Array, p = l.n * 16, q = l.n * 4, c = D[o + 3], s = D[o + 4];
          m[p] = c; m[p + 1] = 0; m[p + 2] = -s; m[p + 3] = 0;
          m[p + 4] = 0; m[p + 5] = D[o + 5]; m[p + 6] = 0; m[p + 7] = 0;
          m[p + 8] = s; m[p + 9] = 0; m[p + 10] = c; m[p + 11] = 0;
          m[p + 12] = D[o]; m[p + 13] = D[o + 1]; m[p + 14] = D[o + 2]; m[p + 15] = 1;
          a[q] = k.col[i * 4]; a[q + 1] = k.col[i * 4 + 1]; a[q + 2] = k.col[i * 4 + 2]; a[q + 3] = k.col[i * 4 + 3];
          l.n++;
        }
      }
      for (const l of k.layers) {
        l.mesh.count = l.n;
        l.mesh.visible = l.n > 0;
        if (l.n === 0) continue;
        l.mesh.instanceMatrix.clearUpdateRanges();
        l.mesh.instanceMatrix.addUpdateRange(0, l.n * 16);
        l.mesh.instanceMatrix.needsUpdate = true;
        l.inst.clearUpdateRanges();
        l.inst.addUpdateRange(0, l.n * 4);
        l.inst.needsUpdate = true;
      }
    }
    const h = this.halos;
    h.begin();
    if (night > 0.02) for (let i = 0; i < this.lamps.length; i += 3) {
      const x = this.lamps[i] - cam.x, z = this.lamps[i + 2] - cam.z, d2 = x * x + z * z;
      if (d2 > 300 * 300 || (d2 > 900 && (x * fx + z * fz) / Math.sqrt(d2) < cos)) continue;
      h.add(this.lamps[i], this.lamps[i + 1], this.lamps[i + 2], 3.4, 1, 0.7, 0.38, night * 0.75);
    }
    h.end();
  }
}
