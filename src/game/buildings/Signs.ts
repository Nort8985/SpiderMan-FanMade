import { CanvasTexture, Color, Group, InstancedBufferAttribute, InstancedMesh, LinearMipmapLinearFilter, Matrix4, MeshStandardMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3 } from 'three';
import { hash01 } from '../core/math';
import { after, enhance } from '../render/materials';
import { type CityPlan, SIGN_TEXTS } from '../world/CityPlan';

const FONT = '"Sofia Sans Extra Condensed Variable", "Arial Narrow", sans-serif';
const UP = new Vector3(0, 1, 0);
const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _c = new Color();

/** Атлас надписей: сверху 4×4 горизонтальных, снизу 16 вертикальных. */
function signAtlas(k: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 2048 * k;
  c.height = 1024 * k;
  const x = c.getContext('2d')!;
  x.scale(k, k);
  x.fillStyle = '#000';
  x.fillRect(0, 0, 2048, 1024);
  x.fillStyle = '#fff';
  x.strokeStyle = '#fff';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  SIGN_TEXTS.forEach((t, i) => {
    const cx = (i % 4) * 512, cy = Math.floor(i / 4) * 108;
    x.font = `800 86px ${FONT}`;
    const w = Math.min(420, x.measureText(t).width);
    x.fillText(t, cx + 256, cy + 58, 430);
    x.lineWidth = 5;
    if (i % 3 === 0) x.strokeRect(cx + 14, cy + 12, 484, 84);
    else if (i % 3 === 1) {
      x.fillRect(cx + 24, cy + 50, 210 - w / 2, 7);
      x.fillRect(cx + 278 + w / 2, cy + 50, 210 - w / 2, 7);
    }
    const vx = i * 128;
    const step = Math.min(98, 540 / t.length);
    x.font = `900 ${Math.min(104, step * 1.12)}px ${FONT}`;
    [...t].forEach((ch, n) => x.fillText(ch, vx + 64, 432 + 296 - ((t.length - 1) * step) / 2 + n * step + 4));
    x.lineWidth = 4;
    x.strokeRect(vx + 12, 444, 104, 568);
  });
  const tex = new CanvasTexture(c);
  tex.minFilter = LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  return tex;
}

/** Плакаты вымышленных брендов Меридиана. */
function posterAtlas(k: number): CanvasTexture {
  const W = 640, H = 288;
  const c = document.createElement('canvas');
  c.width = W * 3 * k;
  c.height = H * 2 * k;
  const x = c.getContext('2d')!;
  x.scale(k, k);
  const cell = (i: number, bg: string, fn: () => void) => {
    x.save();
    x.translate((i % 3) * W, Math.floor(i / 3) * H);
    x.beginPath();
    x.rect(0, 0, W, H);
    x.clip();
    x.fillStyle = bg;
    x.fillRect(0, 0, W, H);
    fn();
    x.restore();
  };
  const text = (t: string, px: number, py: number, size: number, col: string, w = 900, align: CanvasTextAlign = 'left') => {
    x.font = `${w} ${size}px ${FONT}`;
    x.textAlign = align;
    x.textBaseline = 'alphabetic';
    x.fillStyle = col;
    x.fillText(t, px, py);
  };
  cell(0, '#e9dfc9', () => {
    x.fillStyle = '#7c2f22';
    x.beginPath(); x.arc(500, 170, 118, 0, 7); x.fill();
    x.fillStyle = '#2a1712';
    x.beginPath(); x.arc(500, 170, 92, 0, 7); x.fill();
    x.fillStyle = '#e9dfc9';
    x.fillRect(612, 146, 40, 48);
    text('КОФЕ', 34, 122, 118, '#2a1712');
    text('«ПОЛНОЧЬ»', 34, 206, 92, '#7c2f22');
    text('варим, пока город не спит', 38, 252, 36, '#2a1712', 600);
  });
  cell(1, '#123a44', () => {
    x.strokeStyle = '#f0b04a';
    x.lineWidth = 16;
    for (let i = 0; i < 6; i++) { x.beginPath(); x.moveTo(300 + i * 62, 300); x.lineTo(420 + i * 62, -10); x.stroke(); }
    text('МЕРИДИАН', 30, 126, 112, '#f4ecd8');
    text('ЭКСПРЕСС', 30, 212, 92, '#f0b04a');
    text('надземное метро каждые 4 минуты', 34, 256, 32, '#f4ecd8', 600);
  });
  cell(2, '#d8542e', () => {
    x.fillStyle = '#f6e7c4';
    for (let i = 0; i < 7; i++) { x.beginPath(); x.ellipse(480, 150, 150 - i * 20, 40 + i * 14, i * 0.45, 0, 7); x.globalAlpha = 0.18; x.fill(); }
    x.globalAlpha = 1;
    text('ТЕАТР', 32, 128, 128, '#f6e7c4');
    text('НА НАБЕРЕЖНОЙ', 34, 194, 62, '#1d1413');
    text('премьера: «Город без крыш»', 36, 246, 38, '#f6e7c4', 600);
  });
  cell(3, '#20242c', () => {
    x.fillStyle = '#58d0c0';
    for (let i = 0; i < 12; i++) x.fillRect(330 + i * 24, 270 - 30 - Math.abs(Math.sin(i * 1.7)) * 190, 15, 260);
    text('РАДИО 99,2', 30, 130, 104, '#f2f2ee');
    text('ВЫСОТА', 32, 206, 84, '#58d0c0');
    text('музыка верхних этажей', 34, 252, 36, '#f2f2ee', 600);
  });
  cell(4, '#f2c037', () => {
    x.fillStyle = '#1c1a16';
    x.beginPath(); x.moveTo(400, 288); x.lineTo(520, 40); x.lineTo(640, 288); x.fill();
    x.fillStyle = '#f2c037';
    x.beginPath(); x.moveTo(470, 288); x.lineTo(520, 180); x.lineTo(570, 288); x.fill();
    text('ВЫСОТНЫЕ', 30, 122, 100, '#1c1a16');
    text('РАБОТЫ', 30, 206, 100, '#1c1a16');
    text('мойка окон, фасады, крыши', 32, 254, 36, '#1c1a16', 600);
  });
  cell(5, '#3b2a56', () => {
    x.strokeStyle = '#ffcf7a';
    x.lineWidth = 3;
    for (let i = 0; i < 26; i++) { x.beginPath(); x.moveTo(640, i * 12); x.bezierCurveTo(500, 40 + i * 6, 460, 250 - i * 4, 330, 288 - i * 10); x.stroke(); }
    text('ШЁЛК И КО', 30, 132, 116, '#f7ead3');
    text('ткани с 1911 года', 34, 196, 50, '#ffcf7a', 700);
    text('Старый город, Прядильная, 7', 34, 250, 34, '#f7ead3', 600);
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 4;
  return t;
}

const NEON = ['#ffb347', '#ff6a4d', '#6fe0d0', '#fff1d6', '#9fd06a', '#ff8fb0', '#7fb8ff'];
const PLATE = ['#221c26', '#3a1f1a', '#17302f', '#2c2a22', '#1f2a3a', '#40322a'];

export class Signs {
  readonly group = new Group();

  constructor(plan: CityPlan, lowRes: boolean) {
    const k = lowRes ? 0.5 : 1;
    const n = plan.signs.length;
    const geo = new PlaneGeometry(1, 1);
    const uv = new Float32Array(n * 4), col = new Float32Array(n * 3), bg = new Float32Array(n * 3);
    const mat = enhance(new MeshStandardMaterial({ roughness: 0.55 }), 'sign', (s) => {
      s.uniforms.uAtlas = { value: signAtlas(k) };
      s.vertexShader = after('attribute vec4 aUv;\nattribute vec3 aCol;\nattribute vec3 aBg;\nvarying vec2 vSu;\nflat varying vec3 vSc;\nflat varying vec3 vSb;\n' + s.vertexShader, 'begin_vertex', 'vSu = mix(aUv.xy, aUv.zw, uv); vSc = aCol; vSb = aBg;');
      s.fragmentShader = 'varying vec2 vSu;\nflat varying vec3 vSc;\nflat varying vec3 vSb;\nuniform sampler2D uAtlas;\n' + after(after(s.fragmentShader, 'map_fragment', 'float sgT = texture2D(uAtlas, vSu).r;\ndiffuseColor.rgb = mix(vSb, vSc, sgT);'), 'emissivemap_fragment', 'totalEmissiveRadiance += vSc * sgT * mix(0.12, 2.6, uNight) + vSb * uNight * 0.35;');
    });
    const mesh = new InstancedMesh(geo, mat, n);
    plan.signs.forEach((g, i) => {
      mesh.setMatrixAt(i, _m.compose(_p.set(g.x, g.y, g.z), _q.setFromAxisAngle(UP, g.ry), _s.set(g.w, g.h, 1)));
      if (g.vertical) uv.set([(g.id * 128 + 8) / 2048, 1 - 1016 / 1024, (g.id * 128 + 120) / 2048, 1 - 440 / 1024], i * 4);
      else {
        const u0 = (g.id % 4) * 512, v0 = Math.floor(g.id / 4) * 108;
        uv.set([(u0 + 4) / 2048, 1 - (v0 + 104) / 1024, (u0 + 508) / 2048, 1 - (v0 + 4) / 1024], i * 4);
      }
      const h = Math.floor(hash01(g.x, g.z) * 1e4);
      _c.set(NEON[h % NEON.length]).toArray(col, i * 3);
      _c.set(PLATE[(h >> 3) % PLATE.length]).toArray(bg, i * 3);
    });
    geo.setAttribute('aUv', new InstancedBufferAttribute(uv, 4));
    geo.setAttribute('aCol', new InstancedBufferAttribute(col, 3));
    geo.setAttribute('aBg', new InstancedBufferAttribute(bg, 3));
    mat.side = 2;
    mesh.frustumCulled = false;
    this.group.add(mesh);

    const boards = plan.props.filter((p) => p.t === 'billboard');
    const bgeo = new PlaneGeometry(10.1, 4.5).translate(0, 4.6, 0.27);
    const buv = new Float32Array(boards.length * 4);
    const bmat = enhance(new MeshStandardMaterial({ roughness: 0.6 }), 'poster', (s) => {
      s.uniforms.uAtlas = { value: posterAtlas(lowRes ? 0.5 : 1) };
      s.vertexShader = after('attribute vec4 aUv;\nvarying vec2 vSu;\n' + s.vertexShader, 'begin_vertex', 'vSu = mix(aUv.xy, aUv.zw, uv);');
      s.fragmentShader = 'varying vec2 vSu;\nuniform sampler2D uAtlas;\n' + after(after(s.fragmentShader, 'map_fragment', 'diffuseColor.rgb = texture2D(uAtlas, vSu).rgb * 0.92;'), 'emissivemap_fragment', 'totalEmissiveRadiance += diffuseColor.rgb * uNight * 0.85;');
    });
    const bm = new InstancedMesh(bgeo, bmat, boards.length);
    boards.forEach((p, i) => {
      bm.setMatrixAt(i, _m.compose(_p.set(p.x, p.y, p.z), _q.setFromAxisAngle(UP, p.ry), _s.setScalar(p.s)));
      const v = p.v ?? 0, u0 = (v % 3) / 3, v0 = v < 3 ? 0.5 : 0;
      buv.set([u0, v0, u0 + 1 / 3, v0 + 0.5], i * 4);
    });
    bgeo.setAttribute('aUv', new InstancedBufferAttribute(buv, 4));
    bm.frustumCulled = false;
    this.group.add(bm);
  }
}
