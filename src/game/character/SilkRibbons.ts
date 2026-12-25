import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { after, enhance } from '../render/materials';

const ROWS = 11;
const SEG = 0.118;

const _d = new Vector3();
const _w = new Vector3();
const _t = new Vector3();
const _n = new Vector3();

/** Две шёлковые ленты-крыла: ткань на интегрировании Верле, реагирует на скорость и ветер. */
export class SilkRibbons {
  readonly mesh: Mesh;
  readonly glow = { value: new Color('#ffa21f') };
  readonly light = { value: new Color('#efe4cf') };
  private pts: Vector3[][] = [];
  private prev: Vector3[][] = [];
  private pos: Float32Array;
  private nor: Float32Array;
  private geo = new BufferGeometry();
  private time = 0;
  private ready = false;

  constructor() {
    const verts = 2 * ROWS * 2;
    this.pos = new Float32Array(verts * 3);
    this.nor = new Float32Array(verts * 3);
    const uv = new Float32Array(verts * 2);
    const idx: number[] = [];
    for (let r = 0; r < 2; r++) {
      this.pts.push(Array.from({ length: ROWS }, () => new Vector3()));
      this.prev.push(Array.from({ length: ROWS }, () => new Vector3()));
      for (let i = 0; i < ROWS; i++) {
        const v = (r * ROWS + i) * 2;
        uv.set([0, i / (ROWS - 1), 1, i / (ROWS - 1)], v * 2);
        if (i < ROWS - 1) idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      }
    }
    const pa = new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage);
    const na = new BufferAttribute(this.nor, 3).setUsage(DynamicDrawUsage);
    this.geo.setAttribute('position', pa);
    this.geo.setAttribute('normal', na);
    this.geo.setAttribute('uv', new BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    const mat = enhance(new MeshStandardMaterial({ roughness: 0.42, metalness: 0.0, side: DoubleSide }), 'ribbon', (s) => {
      s.uniforms.uGlowC = this.glow;
      s.uniforms.uLightC = this.light;
      s.vertexShader = after('varying vec2 vRib;\n' + s.vertexShader, 'begin_vertex', 'vRib = uv;');
      s.fragmentShader = after('varying vec2 vRib;\nuniform vec3 uGlowC;\nuniform vec3 uLightC;\n' + s.fragmentShader, 'color_fragment', /* glsl */ `
        float edge = abs(vRib.x - 0.5) * 2.0;
        vec3 silk = mix(uLightC, uGlowC, smoothstep(0.35, 1.0, vRib.y));
        silk = mix(silk, uGlowC * 0.5, smoothstep(0.72, 0.78, edge) * 0.8);
        float spot = length((vRib - vec2(0.5, 0.78)) * vec2(1.0, 6.5));
        silk = mix(silk, vec3(0.02, 0.015, 0.03), smoothstep(0.34, 0.3, spot));
        silk = mix(silk, uGlowC * 1.4, smoothstep(0.2, 0.16, spot));
        diffuseColor.rgb = silk;`);
      s.fragmentShader = after(s.fragmentShader, 'emissivemap_fragment', 'totalEmissiveRadiance += diffuseColor.rgb * (0.06 + uNight * 0.35 * smoothstep(0.2, 1.0, vRib.y));');
    });
    this.mesh = new Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  /** Мгновенно переносит ленты (телепорт, загрузка). */
  snap(a: Vector3, b: Vector3) {
    [a, b].forEach((o, r) => {
      for (let i = 0; i < ROWS; i++) {
        this.pts[r][i].copy(o).add(_d.set(0, -i * SEG, 0));
        this.prev[r][i].copy(this.pts[r][i]);
      }
    });
    this.ready = true;
  }

  /**
   * @param anchors точки крепления на лопатках (мир)
   * @param right   ось «вправо» героя, задаёт ширину лент
   * @param back    направление от спины — ткань не проходит сквозь тело
   * @param core    центр корпуса
   */
  update(dt: number, anchors: [Vector3, Vector3], right: Vector3, back: Vector3, core: Vector3, wind: Vector3) {
    if (!this.ready || anchors[0].distanceToSquared(this.pts[0][0]) > 64) this.snap(anchors[0], anchors[1]);
    this.time += dt;
    const steps = 2;
    const h = Math.min(dt, 0.04) / steps;
    for (let r = 0; r < 2; r++) {
      const P = this.pts[r], Q = this.prev[r];
      const side = r === 0 ? 1 : -1;
      const ax = P[0].x, ay = P[0].y, az = P[0].z;
      for (let st = 1; st <= steps; st++) {
        const k = st / steps;
        P[0].set(ax + (anchors[r].x - ax) * k, ay + (anchors[r].y - ay) * k, az + (anchors[r].z - az) * k);
        for (let i = 1; i < ROWS; i++) {
          _d.subVectors(P[i], Q[i]);
          const vx = _d.x / h, vy = _d.y / h, vz = _d.z / h;
          // Сопротивление воздуха относительно ветра + порывы, заставляющие ткань полоскать.
          const gust = Math.sin(this.time * 9 + i * 0.9 + r * 2) * (3 + Math.min(26, Math.hypot(vx - wind.x, vz - wind.z)) * 0.55);
          _w.set(wind.x - vx, wind.y - vy, wind.z - vz).multiplyScalar(3.4).addScaledVector(right, gust * side).addScaledVector(back, Math.abs(gust) * 0.25);
          _w.y -= 7;
          Q[i].copy(P[i]);
          P[i].addScaledVector(_d, 0.985).addScaledVector(_w, h * h);
        }
        for (let it = 0; it < 5; it++) {
          for (let i = 1; i < ROWS; i++) {
            _d.subVectors(P[i], P[i - 1]);
            const l = _d.length() || 1e-5;
            const c = (l - SEG) / l;
            if (i === 1) P[i].addScaledVector(_d, -c);
            else {
              P[i].addScaledVector(_d, -c * 0.5);
              P[i - 1].addScaledVector(_d, c * 0.5);
            }
          }
          P[0].set(ax + (anchors[r].x - ax) * k, ay + (anchors[r].y - ay) * k, az + (anchors[r].z - az) * k);
        }
        // Не пускаем ткань внутрь тела.
        for (let i = 1; i < ROWS; i++) {
          _d.subVectors(P[i], core);
          const b = _d.dot(back);
          const lat = _d.dot(right);
          if (b < 0.13 && Math.abs(lat) < 0.34 && _d.lengthSq() < 1.1) P[i].addScaledVector(back, (0.13 - b) * 0.6);
        }
      }
      for (let i = 0; i < ROWS; i++) {
        const v = (r * ROWS + i) * 2;
        _t.subVectors(P[Math.min(ROWS - 1, i + 1)], P[Math.max(0, i - 1)]).normalize();
        _w.copy(right).addScaledVector(_t, -right.dot(_t));
        if (_w.lengthSq() < 0.02) _w.crossVectors(_t, back);
        _w.normalize();
        const f = i / (ROWS - 1);
        const width = 0.026 + 0.052 * Math.sin(Math.PI * Math.min(1, f * 0.86 + 0.08));
        _n.crossVectors(_t, _w).normalize();
        const tw = Math.sin(this.time * 5 + i * 0.7 + r) * 0.35 * f;
        _w.addScaledVector(_n, tw).normalize();
        _n.crossVectors(_t, _w).normalize();
        this.pos.set([P[i].x - _w.x * width, P[i].y - _w.y * width, P[i].z - _w.z * width, P[i].x + _w.x * width, P[i].y + _w.y * width, P[i].z + _w.z * width], v * 3);
        this.nor.set([_n.x, _n.y, _n.z, _n.x, _n.y, _n.z], v * 3);
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }
}
