import type { Input } from '../core/Input';
import type { Action, Settings } from '../core/Settings';

interface Touch { kind: 'stick' | 'look' | 'button'; act?: Action; el?: HTMLElement; x: number; y: number; sx: number; sy: number; moved: boolean }

const RADIUS = 58;

/**
 * Сенсорное управление: слева джойстик появляется под пальцем, справа — камера и кнопки.
 * Каждый палец ведётся по pointerId, поэтому движение, камера и прыжок работают одновременно.
 */
export class MobileControls {
  private touches = new Map<number, Touch>();
  private input: Input;
  private settings: Settings;
  private sprint = false;
  private stickSprint = false;

  constructor(input: Input, settings: Settings) {
    this.input = input;
    this.settings = settings;
  }

  vibrate(ms: number) {
    if (!this.settings.controls.vibration) return;
    try {
      navigator.vibrate?.(ms);
    } catch {
      // Вибрация — необязательное удобство.
    }
  }

  attach(root: HTMLElement): () => void {
    const base = root.querySelector<HTMLElement>('[data-stick]')!, knob = root.querySelector<HTMLElement>('[data-knob]')!;
    const home = () => {
      base.style.transform = '';
      base.dataset.on = '';
      knob.style.transform = '';
    };
    const down = (e: PointerEvent) => {
      e.preventDefault();
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      try {
        root.setPointerCapture(e.pointerId);
      } catch {
        // Синтетические события не поддерживают захват.
      }
      const t: Touch = { kind: 'look', x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false };
      if (btn) {
        t.kind = 'button';
        t.act = btn.dataset.act as Action;
        t.el = btn;
        if (t.act === 'sprint') {
          this.sprint = !this.sprint;
          btn.dataset.lock = this.sprint ? '1' : '';
          if (this.sprint) this.input.press('sprint', 'lock');
          else this.input.release('sprint', 'lock');
        } else this.input.press(t.act, 'touch' + e.pointerId);
        btn.dataset.on = '1';
        this.vibrate(8);
      } else if (e.clientX < window.innerWidth * 0.44 && ![...this.touches.values()].some((q) => q.kind === 'stick')) {
        t.kind = 'stick';
        const r = base.getBoundingClientRect();
        base.style.transform = `translate(${e.clientX - r.left - r.width / 2}px, ${e.clientY - r.top - r.height / 2}px)`;
        base.dataset.on = '1';
      }
      this.touches.set(e.pointerId, t);
    };
    const move = (e: PointerEvent) => {
      const t = this.touches.get(e.pointerId);
      if (!t) return;
      e.preventDefault();
      if (t.kind === 'stick') {
        const dx = e.clientX - t.sx, dy = e.clientY - t.sy, l = Math.hypot(dx, dy), k = l > RADIUS ? RADIUS / l : 1;
        knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
        const dead = l < 7 ? 0 : 1;
        this.input.setStick((dx * k * dead) / RADIUS, (-dy * k * dead) / RADIUS);
        // Палец уведён далеко за край джойстика — бег.
        const far = l > RADIUS * 1.55;
        if (far !== this.stickSprint) {
          this.stickSprint = far;
          if (far) this.input.press('sprint', 'stick');
          else this.input.release('sprint', 'stick');
          base.dataset.run = far ? '1' : '';
        }
        return;
      }
      if (t.kind === 'button' && !t.moved && Math.hypot(e.clientX - t.sx, e.clientY - t.sy) < 12) return;
      t.moved = true;
      const k = 0.0056 * this.settings.controls.touchSensitivity;
      this.input.addLook((e.clientX - t.x) * k, (e.clientY - t.y) * k * 0.85);
      t.x = e.clientX;
      t.y = e.clientY;
    };
    const up = (e: PointerEvent) => {
      const t = this.touches.get(e.pointerId);
      if (!t) return;
      this.touches.delete(e.pointerId);
      if (t.kind === 'stick') {
        this.input.setStick(0, 0);
        if (this.stickSprint) this.input.release('sprint', 'stick');
        this.stickSprint = false;
        base.dataset.run = '';
        home();
      } else if (t.kind === 'button') {
        if (t.act !== 'sprint') this.input.release(t.act!, 'touch' + e.pointerId);
        if (t.el) t.el.dataset.on = '';
      }
    };
    const block = (e: Event) => e.preventDefault();
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('contextmenu', block);
    root.addEventListener('touchstart', block, { passive: false });
    return () => {
      root.removeEventListener('pointerdown', down);
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerup', up);
      root.removeEventListener('pointercancel', up);
      root.removeEventListener('contextmenu', block);
      root.removeEventListener('touchstart', block);
      this.touches.clear();
      this.sprint = this.stickSprint = false;
      this.input.releaseAll();
    };
  }
}

/** Полный экран и альбомная ориентация там, где это поддерживается. */
export async function goFullscreen(landscape: boolean) {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    if (landscape) await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  } catch {
    // Браузер отказал — игра продолжит работать в окне.
  }
}
export function toggleFullscreen(landscape: boolean) {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void goFullscreen(landscape);
}
