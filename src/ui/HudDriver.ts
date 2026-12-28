import { Vector3 } from 'three';
import type { Game } from '../game/core/Game';
import { clamp } from '../game/core/math';
import { shared } from '../game/render/materials';
import { drawCityMap, MAP_SIZE } from './cityMap';

const _p = new Vector3();
const _w = new Vector3();

const COL = { goal: '#ffb02e', ring: '#ffb02e', enemy: '#ff5a36', civ: '#7fe0c8', item: '#fff0c8' } as const;

/**
 * Покадровая часть интерфейса. React рисует разметку один раз, а числа, шкалы, метки
 * и мини-карта обновляются здесь напрямую — без перерисовки дерева компонентов.
 */
export class HudDriver {
  private g: Game;
  private root: HTMLElement | null = null;
  private el = new Map<string, HTMLElement | SVGElement>();
  private prev = new Map<string, string>();
  private marks: HTMLElement[] = [];
  private bars: HTMLElement[] = [];
  private map: HTMLCanvasElement | null = null;
  private mapCtx: CanvasRenderingContext2D | null = null;
  private mapT = 0;
  /** Размер интерфейса и плотность пикселей: читаем при изменении окна, а не каждый кадр. */
  private W = 0;
  private H = 0;
  private dpr = 1;
  private watch: ResizeObserver | null = null;
  private zoom = 0.62;
  /** Готовая карта города: общая для мини-карты и большого экрана. */
  image: HTMLCanvasElement | null = null;

  constructor(g: Game) {
    this.g = g;
  }

  mapImage() {
    return (this.image ??= drawCityMap(this.g.plan, this.g.touch ? 1.5 : 2));
  }

  attach(root: HTMLElement): () => void {
    this.root = root;
    this.scale();
    // Размер меняется и без события окна (поворот телефона, полноэкранный режим):
    // пересчитываем кэш по факту, чтобы не читать геометрию в каждом кадре.
    this.watch?.disconnect();
    if (typeof ResizeObserver === 'function') {
      this.watch = new ResizeObserver(() => this.scale());
      this.watch.observe(root);
    }
    this.el.clear();
    this.prev.clear();
    root.querySelectorAll<HTMLElement>('[data-h]').forEach((e) => this.el.set(e.dataset.h!, e));
    this.map = root.querySelector('canvas[data-map]');
    const pool = (cls: string, n: number, html: string) => {
      const out: HTMLElement[] = [];
      const box = root.querySelector('[data-marks]')!;
      for (let i = 0; i < n; i++) {
        const d = document.createElement('div');
        d.className = cls;
        d.innerHTML = html;
        d.style.display = 'none';
        box.appendChild(d);
        out.push(d);
      }
      return out;
    };
    this.marks = pool('mk', 12, '<i></i><b></b><s></s>');
    this.bars = pool('eb', 10, '<u></u><i></i><s></s>');
    return () => {
      this.watch?.disconnect();
      this.watch = null;
      this.root = null;
      this.mapCtx = null;
      for (const m of [...this.marks, ...this.bars]) m.remove();
      this.marks = [];
      this.bars = [];
    };
  }

  /** Интерфейс рассчитан на экран высотой 900 px и пропорционально сжимается на меньших. */
  scale() {
    const root = this.root;
    if (!root) return;
    root.style.setProperty('--hs', clamp(window.innerHeight / 900, 0.62, 1.25).toFixed(3));
    this.W = root.clientWidth;
    this.H = root.clientHeight;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
  }

  private put(key: string, prop: string, v: string) {
    const k = key + prop;
    if (this.prev.get(k) === v) return;
    this.prev.set(k, v);
    const e = this.el.get(key);
    if (!e) return;
    if (prop === 'text') e.textContent = v;
    else if (prop.startsWith('@')) e.setAttribute(prop.slice(1), v);
    else e.style.setProperty(prop, v);
  }

  frame(dt: number) {
    const g = this.g;
    if (!this.root || g.mode !== 'play') return;
    const p = g.player;
    const W = this.W || (this.W = this.root.clientWidth), H = this.H || (this.H = this.root.clientHeight);
    this.put('hp', 'transform', `scaleX(${clamp(p.hp / p.mods.maxHp, 0, 1).toFixed(3)})`);
    this.put('hpn', 'text', String(Math.ceil(p.hp)));
    this.put('hpbox', '@data-low', p.hp / p.mods.maxHp < 0.3 ? '1' : '');
    this.put('silk', 'transform', `scaleX(${clamp(g.web.silk / g.web.maxSilk, 0, 1).toFixed(3)})`);
    this.put('silkn', 'text', String(Math.floor(g.web.silk)));
    this.put('focus', 'transform', `scaleY(${(g.combat.focus / 100).toFixed(3)})`);
    this.put('focusbox', '@data-full', g.combat.focus >= 100 ? '1' : '');
    this.put('speed', 'text', String(Math.round(p.speed * 3.6)));
    this.put('speedbar', 'transform', `scaleX(${clamp(p.speed / 60, 0, 1).toFixed(3)})`);
    this.put('clock', 'text', g.world.sky.timeLabel());
    this.put('fps', 'text', g.settings.graphics.showFps ? `${Math.round(g.fps)} к/с  ${g.pipe.renderer.domElement.width}×${g.pipe.renderer.domElement.height}  ${g.preset.name}` : '');
    const tr = g.missions.tracker();
    this.put('detail', 'text', tr?.detail ?? '');
    if (tr && tr.time !== null) {
      const t = Math.max(0, tr.time);
      this.put('timer', 'text', `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`);
      this.put('timer', '@data-low', t < 15 ? '1' : '');
    }
    const b = g.missions.boss();
    if (b) this.put('boss', 'transform', `scaleX(${clamp(b.hp / (b.spec.hp * g.enemies.hpScale), 0, 1).toFixed(3)})`);

    // Прицел: левая и правая дужки — чья рука выстрелит следующей, цвет — есть ли опора.
    const s = p.state.name;
    this.put('ret', '@data-on', s === 'swing' ? 'hold' : g.anchorReady ? 'ready' : '');
    this.put('ret', '@data-hand', g.web.nextHand);

    const zip = this.el.get('zip');
    if (zip) {
      let show = g.web.hasZip && s !== 'zip' && s !== 'mantle' && !g.combat.aim;
      if (show) {
        g.cam.project(g.web.zipTarget.point, _p);
        show = _p.z > 1 && _p.x > 0.02 && _p.x < 0.98 && _p.y > 0.02 && _p.y < 0.98;
        if (show) (zip as HTMLElement).style.transform = `translate3d(${(_p.x * W).toFixed(1)}px,${(_p.y * H).toFixed(1)}px,0)`;
      }
      this.put('zip', 'display', show ? 'block' : 'none');
    }

    this.waypoints(W, H);
    this.enemies(W, H);
    this.mapT -= dt;
    if (this.map && this.mapT <= 0) {
      this.mapT = 1 / 24;
      this.minimap();
    }
  }

  private waypoints(W: number, H: number) {
    const g = this.g, list = g.missions.waypoints();
    const pad = 46;
    this.marks.forEach((m, i) => {
      const w = list[i];
      if (!w) {
        if (m.style.display !== 'none') m.style.display = 'none';
        return;
      }
      _w.copy(w.pos);
      _w.y += w.kind === 'enemy' ? 1.7 : w.kind === 'goal' ? 2.4 : 0.8;
      const d = _w.distanceTo(g.player.pos);
      g.cam.project(_w, _p);
      let x = _p.x * W, y = _p.y * H;
      let edge = '';
      if (_p.z < 0.2 || x < pad || x > W - pad || y < pad || y > H - pad) {
        // За экраном: стрелка у края в сторону цели.
        let dx = x - W / 2, dy = y - H / 2;
        if (_p.z < 0.2) {
          dx = -dx;
          dy = Math.abs(dy) + H * 0.4;
        }
        const k = Math.min((W / 2 - pad) / Math.max(1, Math.abs(dx)), (H / 2 - pad) / Math.max(1, Math.abs(dy)));
        x = W / 2 + dx * k;
        y = H / 2 + dy * k;
        edge = String(Math.round((Math.atan2(dy, dx) * 180) / Math.PI));
      }
      if (w.kind === 'enemy' && !w.label && !edge && d < 26) {
        m.style.display = 'none';
        return;
      }
      m.style.display = 'block';
      m.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
      const txt = (w.label && !edge ? w.label + '  ' : '') + (d > 12 ? Math.round(d) + ' м' : '');
      const cls = `mk mk-${w.kind}${edge ? ' mk-edge' : ''}`;
      if (m.className !== cls) m.className = cls;
      const [icon, label, arrow] = [m.children[0] as HTMLElement, m.children[1] as HTMLElement, m.children[2] as HTMLElement];
      void icon;
      if (label.textContent !== txt) label.textContent = txt;
      arrow.style.transform = edge ? `rotate(${edge}deg) translateX(19px)` : '';
    });
  }

  private enemies(W: number, H: number) {
    const g = this.g;
    let n = 0;
    for (const e of g.enemies.list) {
      if (n >= this.bars.length) break;
      if (!e.active || e.out) continue;
      const threat = e.state === 'windup' || (e.state === 'charge' && e.t < 0.6);
      const aim = g.combat.aim === e;
      if (e.barT <= 0 && !threat && !aim && !e.aware) continue;
      _w.copy(e.pos);
      _w.y += e.foot * 0.62 + 0.62 * e.spec.scale;
      g.cam.project(_w, _p);
      if (_p.z < 0.4 || _p.z > 60 || _p.x < 0 || _p.x > 1 || _p.y < 0 || _p.y > 1) continue;
      const d = this.bars[n++];
      d.style.display = 'block';
      d.style.transform = `translate3d(${(_p.x * W).toFixed(1)}px,${(_p.y * H).toFixed(1)}px,0) scale(${clamp(9 / _p.z, 0.55, 1.15).toFixed(2)})`;
      const cls = `eb${threat ? (e.type === 'gunner' || e.heavy ? ' eb-warn' : ' eb-counter') : ''}${aim ? ' eb-aim' : ''}${e.exposed > 0 ? ' eb-open' : ''}`;
      if (d.className !== cls) d.className = cls;
      (d.children[1] as HTMLElement).style.transform = `scaleX(${clamp(e.hp / (e.spec.hp * g.enemies.hpScale), 0, 1).toFixed(3)})`;
      (d.children[2] as HTMLElement).style.transform = `scaleX(${clamp(e.snare / e.spec.snare, 0, 1).toFixed(3)})`;
    }
    for (; n < this.bars.length; n++) if (this.bars[n].style.display !== 'none') this.bars[n].style.display = 'none';
  }

  private minimap() {
    const g = this.g, c = this.map!;
    const x = (this.mapCtx ??= c.getContext('2d')!);
    // Мини-карта перерисовывается 24 раза в секунду, поэтому ширину полотна читаем здесь,
    // а не в каждом кадре; контекст и плотность пикселей переиспользуются.
    const px = Math.round(c.clientWidth * this.dpr);
    if (px < 10) return;
    if (c.width !== px) c.width = c.height = px;
    const img = this.mapImage(), k = img.width / MAP_SIZE, p = g.player;
    const target = clamp(0.86 - p.speed * 0.006, 0.5, 0.86);
    this.zoom += (target - this.zoom) * 0.06;
    const s = (this.zoom * px) / 150, half = px / 2, rot = g.cam.yaw + Math.PI;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = '#101a2e';
    x.fillRect(0, 0, px, px);
    x.translate(half, half);
    x.rotate(rot);
    x.scale(s / k, s / k);
    x.imageSmoothingEnabled = true;
    x.drawImage(img, -(p.pos.x + MAP_SIZE / 2) * k, -(p.pos.z + MAP_SIZE / 2) * k);
    x.setTransform(1, 0, 0, 1, half, half);
    const cs = Math.cos(rot), sn = Math.sin(rot), R = half - 7 * (px / 150);
    const dot = (wx: number, wz: number, col: string, r: number, clampEdge: boolean, shape: 'dot' | 'dia' = 'dot') => {
      const dx = (wx - p.pos.x) * s, dz = (wz - p.pos.z) * s;
      let mx = dx * cs - dz * sn, my = dx * sn + dz * cs;
      const l = Math.hypot(mx, my);
      if (l > R) {
        if (!clampEdge) return;
        mx *= R / l;
        my *= R / l;
      }
      r *= px / 150;
      x.fillStyle = col;
      x.strokeStyle = '#14101f';
      x.lineWidth = 1.6 * (px / 150);
      x.beginPath();
      if (shape === 'dia') {
        x.moveTo(mx, my - r * 1.35);
        x.lineTo(mx + r, my);
        x.lineTo(mx, my + r * 1.35);
        x.lineTo(mx - r, my);
        x.closePath();
      } else x.arc(mx, my, r, 0, 7);
      x.fill();
      x.stroke();
    };
    g.finds.spots.forEach((q, i) => !g.finds.taken.has(i) && Math.hypot(q.x - p.pos.x, q.z - p.pos.z) < 110 && dot(q.x, q.z, '#ffe3a6', 2.4, false));
    if (!g.missions.active) for (const m of g.missions.side) dot(m.start.x, m.start.z, '#58d0c0', 3.6, false, 'dia');
    for (const e of g.enemies.list) if (e.active && !e.out) dot(e.pos.x, e.pos.z, '#ff5a36', 3, false);
    for (const w of g.missions.waypoints()) dot(w.pos.x, w.pos.z, COL[w.kind], 4.4, w.kind !== 'enemy' || !!w.label, 'dia');
    // Герой всегда в центре, стрелка — направление тела относительно камеры.
    const a = -(p.yaw - g.cam.yaw), q = px / 150;
    x.rotate(a);
    x.fillStyle = '#f1e7d3';
    x.strokeStyle = '#14101f';
    x.lineWidth = 1.8 * q;
    x.beginPath();
    x.moveTo(0, -8 * q);
    x.lineTo(6 * q, 6 * q);
    x.lineTo(0, 2.6 * q);
    x.lineTo(-6 * q, 6 * q);
    x.closePath();
    x.fill();
    x.stroke();
    void shared;
  }
}
