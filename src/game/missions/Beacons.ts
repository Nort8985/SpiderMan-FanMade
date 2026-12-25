import {
  AdditiveBlending, BoxGeometry, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, OctahedronGeometry, Quaternion, ShaderMaterial, TorusGeometry, Vector3,
} from 'three';
import { shared } from '../render/materials';

const Z = new Vector3(0, 0, 1);
const _q = new Quaternion();
const _v = new Vector3();

export const TINT = { story: '#ffb02e', side: '#58d0c0', danger: '#ff5a36', item: '#fff0c8' } as const;

/** Метки заданий в мире: световые столбы, кольца гонки, предметы, генератор. Режим «нарисуй на этот кадр». */
export class Beacons {
  readonly group = new Group();
  private columns: Mesh[] = [];
  private rings: Mesh[] = [];
  private items: Mesh[] = [];
  private core: Group;
  private n = { c: 0, r: 0, i: 0 };
  private coreOn = false;

  constructor() {
    const cg = new CylinderGeometry(1, 1, 1, 28, 1, true).translate(0, 0.5, 0);
    for (let i = 0; i < 8; i++) {
      const m = new Mesh(cg, new ShaderMaterial({
        transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uC: { value: new Color() }, uTime: shared.uTime, uNight: shared.uNight },
        vertexShader: 'varying vec2 vU; varying vec3 vW; void main() { vU = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: /* glsl */ `
          varying vec2 vU; varying vec3 vW; uniform vec3 uC; uniform float uTime, uNight;
          void main() {
            float h = 1.0 - vU.y;
            float th = pow(abs(sin(vU.x * 40.0 + vU.y * 26.0 - uTime * 1.6)), 14.0);
            float a = h * h * 0.2 + th * h * 0.42 + smoothstep(0.985, 1.0, h) * 0.8;
            a *= smoothstep(2.0, 14.0, distance(cameraPosition, vW)) * mix(1.0, 0.75, uNight);
            gl_FragColor = vec4(uC * a * 1.5, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }));
      m.frustumCulled = false;
      m.renderOrder = 56;
      this.columns.push(m);
    }
    const rg = new TorusGeometry(1, 0.035, 8, 48);
    for (let i = 0; i < 3; i++) this.rings.push(new Mesh(rg, new MeshStandardMaterial({ color: '#000', emissive: TINT.story, emissiveIntensity: 3 })));
    const ig = new OctahedronGeometry(0.42, 0).scale(1, 1.5, 1);
    for (let i = 0; i < 4; i++) this.items.push(new Mesh(ig, new MeshStandardMaterial({ color: '#3a3020', emissive: TINT.item, emissiveIntensity: 1.6, roughness: 0.3 })));
    this.group.add(...this.columns, ...this.rings, ...this.items);

    // Генератор для задания на оборону.
    this.core = new Group();
    const steel = new MeshStandardMaterial({ color: '#6c7478', roughness: 0.45, metalness: 0.5 });
    const warm = new MeshStandardMaterial({ color: '#30261a', emissive: '#ffb02e', emissiveIntensity: 2.4 });
    const add = (g: BoxGeometry | CylinderGeometry, m: MeshStandardMaterial, y: number) => {
      const o = new Mesh(g, m);
      o.position.y = y;
      o.castShadow = o.receiveShadow = true;
      this.core.add(o);
    };
    add(new BoxGeometry(2.2, 0.4, 2.2), steel, 0.2);
    add(new CylinderGeometry(0.75, 0.9, 1.6, 18), steel, 1.2);
    add(new CylinderGeometry(0.78, 0.78, 0.16, 18), warm, 1.25);
    add(new CylinderGeometry(0.78, 0.78, 0.16, 18), warm, 1.65);
    add(new CylinderGeometry(0.34, 0.6, 0.6, 18), steel, 2.3);
    this.group.add(this.core);
    this.end();
  }

  begin() {
    this.n.c = this.n.r = this.n.i = 0;
    this.coreOn = false;
  }

  column(p: Vector3, color: string, radius = 1.6, height = 70) {
    const m = this.columns[this.n.c];
    if (!m) return;
    this.n.c++;
    m.position.copy(p);
    m.scale.set(radius, height, radius);
    ((m.material as ShaderMaterial).uniforms.uC.value as Color).set(color);
  }

  ring(p: Vector3, dir: Vector3, radius: number, color: string, k: number) {
    const m = this.rings[this.n.r];
    if (!m) return;
    this.n.r++;
    m.position.copy(p);
    m.quaternion.copy(_q.setFromUnitVectors(Z, _v.copy(dir).normalize()));
    m.scale.setScalar(radius * (1 + Math.sin(shared.uTime.value * 4) * 0.02));
    const mt = m.material as MeshStandardMaterial;
    mt.emissive.set(color);
    mt.emissiveIntensity = 3.4 * k;
  }

  item(p: Vector3, scale = 1) {
    const m = this.items[this.n.i];
    if (!m) return;
    this.n.i++;
    m.position.copy(p);
    m.position.y += Math.sin(shared.uTime.value * 2.4 + p.x) * 0.14;
    m.rotation.y = shared.uTime.value * 1.7;
    m.scale.setScalar(scale);
  }

  generator(p: Vector3) {
    this.coreOn = true;
    this.core.position.copy(p);
  }

  end() {
    this.columns.forEach((m, i) => (m.visible = i < this.n.c));
    this.rings.forEach((m, i) => (m.visible = i < this.n.r));
    this.items.forEach((m, i) => (m.visible = i < this.n.i));
    this.core.visible = this.coreOn;
  }
}
