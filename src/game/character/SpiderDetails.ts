import { BufferGeometry, CatmullRomCurve3, Mesh, MeshStandardMaterial, Shape, ShapeGeometry, Vector3 } from 'three';

/** Маска: две независимые линзы, наложенные на реальную поверхность головы. */
const ELLIPSES: [number, number, number, number, number, number][] = [
  // центр x,y,z; радиусы x,y,z
  [0, 0.135, -0.012, 0.068, 0.078, 0.082],
  [0, 0.108, 0.032, 0.064, 0.065, 0.062],
  [0, 0.058, 0.038, 0.05, 0.05, 0.055],
];

function faceZ(x: number, y: number): number {
  let z = -0.08;
  for (const [cx, cy, cz, rx, ry, rz] of ELLIPSES) {
    const q = 1 - ((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2;
    if (q > 0) z = Math.max(z, cz + rz * Math.sqrt(q));
  }
  return z;
}

/** Миндальная форма с острыми внутренними углами, как у классической маски. */
function lensGeometry(side: 1 | -1, scale: number, lift: number): BufferGeometry {
  const shape = new Shape();
  const rx = 0.025 * scale;
  const ry = 0.023 * scale;
  const a = side * 0.45;
  const controls: [number, number][] = [
    [-1.0, -0.12], [-0.62, 0.42], [-0.15, 0.68], [0.38, 0.62],
    [0.82, 0.34], [1.0, 0.08], [0.62, -0.34], [0.12, -0.58], [-0.48, -0.42],
  ];
  const curve = new CatmullRomCurve3(controls.map(([x, y]) => new Vector3(x, y, 0)), true, 'catmullrom', 0.5);
  curve.getPoints(48).forEach((v, i) => {
    const px = v.x * rx, py = v.y * ry;
    const x2 = px * Math.cos(a) - py * Math.sin(a) + side * 0.034;
    const y2 = px * Math.sin(a) + py * Math.cos(a) + 0.143;
    if (i === 0) shape.moveTo(x2, y2);
    else shape.lineTo(x2, y2);
  });
  shape.closePath();
  const geo = new ShapeGeometry(shape, 4);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    // Слоёная скульптура головы выступает дальше исходных эллипсоидов.
    // Линза должна лежать поверх неё, а не прятаться внутри.
    const front = 0.103 - 0.42 * x * x - 0.22 * (y - 0.143) ** 2;
    pos.setZ(i, Math.max(faceZ(x, y) + lift, front + lift));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.deleteAttribute('uv');
  return geo;
}

export function addMaskLenses(head: Mesh): void {
  const border = new MeshStandardMaterial({ color: '#120d12', roughness: 0.48, metalness: 0.02 });
  const white = new MeshStandardMaterial({ color: '#f3f6ff', roughness: 0.16, metalness: 0.02, emissive: '#dce8ff', emissiveIntensity: 0.06 });
  for (const side of [1, -1] as const) {
    const outline = new Mesh(lensGeometry(side, 1.08, 0.0015), border);
    outline.name = 'spider-lens-border';
    const lens = new Mesh(lensGeometry(side, 1, 0.0032), white);
    lens.name = 'spider-lens';
    for (const m of [outline, lens]) {
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
      head.add(m);
    }
  }
}
