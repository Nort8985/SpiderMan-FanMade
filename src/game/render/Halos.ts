import { AdditiveBlending, BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, ShaderMaterial } from 'three';
import { shared } from './materials';

/** Ореолы фонарей, фар и сигнальных огней: точки с аддитивным свечением. */
export class Halos {
  readonly points: Points;
  private pos: Float32Array;
  private col: Float32Array;
  private n = 0;
  private max: number;
  readonly uScale = { value: 400 };

  constructor(max: number) {
    this.max = max;
    const g = new BufferGeometry();
    this.pos = new Float32Array(max * 4);
    this.col = new Float32Array(max * 4);
    g.setAttribute('position', new BufferAttribute(this.pos, 4).setUsage(DynamicDrawUsage));
    g.setAttribute('aCol', new BufferAttribute(this.col, 4).setUsage(DynamicDrawUsage));
    this.points = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { ...shared, uScale: this.uScale },
      vertexShader: /* glsl */ `
        attribute vec4 aCol;
        uniform float uScale;
        varying vec4 vC;
        void main() {
          vec4 mv = viewMatrix * vec4(position.xyz, 1.0);
          float d = max(-mv.z, 0.1);
          vC = aCol;
          vC.a *= smoothstep(0.6, 3.0, d) * smoothstep(520.0, 300.0, d);
          // Чуть ближе к камере, чтобы ореол не резался корпусом фонаря.
          mv.xyz *= 1.0 - 0.35 / max(d, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(color4(position).w * uScale / d, 1.5, 220.0);
        }`.replace('color4(position).w', 'aSize').replace('attribute vec4 aCol;', 'attribute vec4 aCol;\nattribute float aSize;'),
      fragmentShader: /* glsl */ `
        varying vec4 vC;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r = dot(p, p);
          if (r > 1.0) discard;
          float k = (1.0 - r);
          gl_FragColor = vec4(vC.rgb * (k * k * k * 0.55 + pow(k, 24.0) * 1.2) * vC.a, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.size = new Float32Array(max);
    g.setAttribute('aSize', new BufferAttribute(this.size, 1).setUsage(DynamicDrawUsage));
    this.points.frustumCulled = false;
    this.points.renderOrder = 55;
  }
  private size: Float32Array;

  begin() {
    this.n = 0;
  }
  add(x: number, y: number, z: number, size: number, r: number, g: number, b: number, a: number) {
    if (this.n >= this.max || a <= 0.01) return;
    const i = this.n++;
    this.pos[i * 4] = x;
    this.pos[i * 4 + 1] = y;
    this.pos[i * 4 + 2] = z;
    this.pos[i * 4 + 3] = 1;
    this.size[i] = size;
    this.col[i * 4] = r;
    this.col[i * 4 + 1] = g;
    this.col[i * 4 + 2] = b;
    this.col[i * 4 + 3] = a;
  }
  end() {
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    for (const k of ['position', 'aCol', 'aSize']) g.attributes[k].needsUpdate = true;
    this.points.visible = this.n > 0;
  }
}
