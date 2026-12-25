import { useEffect, useRef, useState } from 'react';
import { Vector3 } from 'three';
import type { Game } from '../game/core/Game';
import type { MissionDef } from '../game/missions/content';
import { DISTRICTS, MAP_SIZE } from './cityMap';
import { Sheet } from './parts';
import { ui, useUi } from './store';

/** Карта города: перетаскивание, масштаб колесом или щипком, метка по нажатию. */
export function MapScreen({ game }: { game: Game }) {
  const back = useUi((s) => s.back);
  const ref = useRef<HTMLCanvasElement>(null);
  const [pick, setPick] = useState<MissionDef | null>(null);
  // Метка живёт и в игре, и в состоянии экрана: без этого React не узнаёт,
  // что её поставили тапом по карте, и кнопка «Лететь к метке» не появляется.
  const [pin, setPin] = useState<Vector3 | null>(() => (game.missions.pin ? game.missions.pin.clone() : null));
  const view = useRef({ x: game.player.pos.x, z: game.player.pos.z, k: 1.1 });
  const redraw = useRef<() => void>(() => {});
  const close = () => (back === 'pause' ? ui.set({ screen: 'pause' }) : game.resume());

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === game.settings.controls.keys.map) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!, v = view.current;
    const img = game.hud.mapImage(), s = img.width / MAP_SIZE;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const draw = () => {
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr)) c.width = Math.round(w * dpr);
      if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr);
      const fit = Math.min(w, h) / MAP_SIZE;
      v.k = Math.max(fit * 0.95, Math.min(5, v.k));
      v.x = Math.max(-560, Math.min(560, v.x));
      v.z = Math.max(-560, Math.min(560, v.z));
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = '#101a2e';
      g.fillRect(0, 0, w, h);
      const X = (x: number) => (x - v.x) * v.k + w / 2, Z = (z: number) => (z - v.z) * v.k + h / 2;
      g.drawImage(img, 0, 0, img.width, img.height, X(-MAP_SIZE / 2), Z(-MAP_SIZE / 2), (img.width / s) * v.k, (img.height / s) * v.k);
      g.textAlign = 'center';
      g.font = `800 ${Math.max(17, 24 * Math.min(1.5, v.k))}px "Sofia Sans Extra Condensed Variable"`;
      for (const d of DISTRICTS(game.plan)) {
        g.lineWidth = 5;
        g.strokeStyle = 'rgba(20,16,31,.75)';
        g.strokeText(d.name.toUpperCase(), X(d.x), Z(d.z));
        g.fillStyle = '#f1e7d3';
        g.fillText(d.name.toUpperCase(), X(d.x), Z(d.z));
      }
      const mark = (x: number, z: number, col: string, r: number) => {
        const a = X(x), b = Z(z);
        g.fillStyle = col;
        g.strokeStyle = '#14101f';
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(a, b - r * 1.3);
        g.lineTo(a + r, b);
        g.lineTo(a, b + r * 1.3);
        g.lineTo(a - r, b);
        g.closePath();
        g.stroke();
        g.fill();
      };
      game.finds.spots.forEach((p, i) => {
        if (!game.finds.taken.has(i)) return;
        g.fillStyle = 'rgba(255,227,166,.55)';
        g.beginPath();
        g.arc(X(p.x), Z(p.z), 3, 0, 7);
        g.fill();
      });
      if (!game.missions.active) for (const m of game.missions.offers) mark(m.start.x, m.start.z, m.kind === 'story' ? '#ffb02e' : '#58d0c0', m === pick ? 13 : m.kind === 'story' ? 11 : 9);
      for (const q of game.missions.waypoints()) if (game.missions.active) mark(q.pos.x, q.pos.z, '#ffb02e', 10);
      if (game.missions.pin) mark(game.missions.pin.x, game.missions.pin.z, '#fff0c8', 10);
      const p = game.player;
      g.save();
      g.translate(X(p.pos.x), Z(p.pos.z));
      g.rotate(Math.PI - p.yaw);
      g.fillStyle = '#f1e7d3';
      g.strokeStyle = '#14101f';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, -14);
      g.lineTo(10, 10);
      g.lineTo(0, 4);
      g.lineTo(-10, 10);
      g.closePath();
      g.stroke();
      g.fill();
      g.restore();
    };
    redraw.current = draw;
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);

    const pts = new Map<number, { x: number; y: number }>();
    let moved = 0, pinch = 0;
    const down = (e: PointerEvent) => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0;
      pinch = 0;
    };
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      moved += Math.abs(dx) + Math.abs(dy);
      p.x = e.clientX;
      p.y = e.clientY;
      if (pts.size === 1) {
        v.x -= dx / v.k;
        v.z -= dy / v.k;
      } else {
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) v.k *= d / pinch;
        pinch = d;
      }
      draw();
    };
    const up = (e: PointerEvent) => {
      const had = pts.delete(e.pointerId);
      if (!had || moved > 9 || pts.size > 0) return;
      const r = c.getBoundingClientRect();
      const x = (e.clientX - r.left - r.width / 2) / v.k + v.x, z = (e.clientY - r.top - r.height / 2) / v.k + v.z;
      const near = game.missions.active ? null : game.missions.offers.map((m) => ({ m, d: Math.hypot(m.start.x - x, m.start.z - z) * v.k })).sort((a, b) => a.d - b.d)[0];
      // На сенсорном экране палец крупнее курсора — увеличиваем радиус попадания.
      if (near && near.d < (game.touch ? 40 : 26)) setPick(near.m);
      else {
        const old = game.missions.pin;
        const next = old && Math.hypot(old.x - x, old.z - z) * v.k < 20 ? null : new Vector3(x, game.world.field.heightAt(x, z) + 2, z);
        game.missions.pin = next;
        setPin(next ? next.clone() : null);
        setPick(null);
      }
      game.audio.play('ui');
      draw();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      v.k *= Math.exp(-e.deltaY * 0.0014);
      draw();
    };
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', wheel, { passive: false });
    return () => {
      ro.disconnect();
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      c.removeEventListener('wheel', wheel);
    };
  }, [game, pick]);

  const list = game.missions.active ? [] : game.missions.offers;
  const show = (m: MissionDef) => {
    view.current.x = m.start.x;
    view.current.z = m.start.z;
    view.current.k = Math.max(view.current.k, 1.5);
    setPick(m);
    game.audio.play('ui');
    redraw.current();
  };
  const setGamePin = (p: Vector3 | null) => {
    game.missions.pin = p ? p.clone() : null;
    setPin(p ? p.clone() : null);
  };
  const markMission = () => {
    if (!pick) return;
    setGamePin(pick.start.clone().setY(pick.start.y + 2));
    game.audio.play('notify');
    close();
  };
  const flyNow = () => {
    if (!pick || !game.travelTo(pick.start.x, pick.start.z)) return;
    game.audio.play('success');
    close();
  };
  const flyToPin = () => {
    if (!pin || !game.travelTo(pin.x, pin.z)) return;
    setGamePin(null);
    game.audio.play('success');
    close();
  };
  return (
    <Sheet title="Меридиан" onClose={close} wide>
      <div className="map">
        <canvas ref={ref} />
        <div className="map-side">
          <div className="map-list">
            {game.missions.active && <p className="px-1 text-lg">Идёт задание «{game.missions.active.def.title}». Другие откроются после него.</p>}
            {list.map((m) => (
              <button key={m.id} type="button" onClick={() => show(m)} className={m === pick ? 'job job-on' : 'job'} data-story={m.kind === 'story' ? '1' : ''}>
                <small>{m.tag}</small>
                <b>{m.title}</b>
                {m === pick && <em>{m.brief}</em>}
              </button>
            ))}
            {!game.missions.active && (
              <p className="px-1 pt-2 text-sm leading-snug text-silk/55">
                Тап по карте ставит метку. «Лететь сразу» переносит героя к выбранной точке, если он не занят заданием.
              </p>
            )}
          </div>
          {!game.missions.active && (pick || pin) && (
            <div className="map-actions">
              {pick ? (
                <>
                  <button type="button" className="chip chip-on w-full py-3" onClick={markMission}>Поставить метку и лететь</button>
                  <button type="button" className="chip w-full py-3" onClick={flyNow}>Лететь сразу</button>
                </>
              ) : (
                <button type="button" className="chip chip-on w-full py-3" onClick={flyToPin}>Лететь к метке</button>
              )}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}
