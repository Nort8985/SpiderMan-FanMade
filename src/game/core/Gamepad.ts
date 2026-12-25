import type { Action, Settings } from './Settings';

/** Мёртвая зона стика: ниже неё движение не начинается. */
const STICK_DEAD = 0.18;
/** Курки срабатывают не по «щелчку», а по глубине нажатия. */
const TRIGGER_DEAD = 0.12;
/** Базовая скорость поворота камеры стиком, рад/с. */
const LOOK_RATE = 3.1;

/**
 * Стандартная раскладка геймпада (Xbox / DualShock / DualSense — «standard mapping»):
 * A/✕ — прыжок, B/○ — уклонение, X/□ — удар, Y/△ — выстрел шёлком,
 * RT — нить (удержание), LT — рывок к точке, LB/RB — нить левой/правой рукой,
 * L3 — ускорение и бег по стенам, R3 — улучшения, Back — карта, Start — пауза,
 * крестовина — движение (дублирует левый стик).
 */
const BUTTONS: Record<number, Action> = {
  0: 'jump',
  1: 'dodge',
  2: 'attack',
  3: 'special',
  4: 'webLeft',
  5: 'webRight',
  6: 'webAlt',
  7: 'web',
  8: 'map',
  9: 'pause',
  10: 'sprint',
  11: 'upgrades',
  12: 'forward',
  13: 'back',
  14: 'left',
  15: 'right',
};

export interface PadSample {
  connected: boolean;
  name: string;
  moveX: number;
  moveY: number;
  lookX: number;
  lookY: number;
  /** Действия, удерживаемые геймпадом в этом кадре. */
  held: Action[];
  /** Действия, нажатые именно в этом кадре. */
  pressed: Action[];
}

/** Мёртвая зона + кривая отклика: у края стика скорость растёт плавно, а не рывком. */
function shape(v: number, dead: number): number {
  const a = Math.abs(v);
  if (!Number.isFinite(a) || a <= dead) return 0;
  const k = Math.min(1, (a - dead) / (1 - dead));
  return Math.sign(v) * Math.pow(k, 1.4);
}

/** «Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e…)» → «Xbox Wireless Controller». */
function shortName(id: string): string {
  const cut = id.split('(')[0].trim();
  return cut.length > 0 ? cut : 'геймпад';
}

/**
 * Чтение геймпада через Gamepad API. Опрашивается раз в кадр: браузер не присылает
 * события на нажатия, поэтому без поллинга состояние кнопок не узнать.
 */
export class GamepadReader {
  /** Имя подключённого геймпада; пусто, если его нет. */
  name = '';
  /** Геймпад вообще поддерживается браузером. */
  supported = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';
  onConnect: ((name: string) => void) | null = null;
  onDisconnect: (() => void) | null = null;

  private index: number | null = null;
  private held = new Set<Action>();

  constructor() {
    if (!this.supported) return;
    window.addEventListener('gamepadconnected', (e) => {
      const gp = (e as GamepadEvent).gamepad;
      this.index = gp.index;
      this.name = shortName(gp.id);
      this.onConnect?.(this.name);
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (this.index !== (e as GamepadEvent).gamepad.index) return;
      this.index = null;
      this.name = '';
      this.held.clear();
      this.onDisconnect?.();
    });
  }

  /** Есть ли подключённый геймпад прямо сейчас (без побочных эффектов опроса). */
  get connected(): boolean {
    return this.supported && navigator.getGamepads().some((p) => p !== null);
  }

  /** Состояние стиков и кнопок в этом кадре; null — геймпада нет. */
  poll(): PadSample | null {
    if (!this.supported) return null;
    const pads = navigator.getGamepads();
    let gp: Gamepad | null = null;
    if (this.index !== null && pads[this.index]) gp = pads[this.index];
    else {
      for (const p of pads) {
        if (p) {
          gp = p;
          break;
        }
      }
      this.index = gp ? gp.index : null;
      if (!gp) {
        this.name = '';
        return null;
      }
      this.name = shortName(gp.id);
    }

    // Проверка ещё раз для типов: выше gp мог остаться null, если геймпад исчез между кадрами.
    if (!gp) return null;
    const pad: Gamepad = gp;

    const sample: PadSample = {
      connected: true,
      name: this.name,
      moveX: 0,
      moveY: 0,
      lookX: 0,
      lookY: 0,
      held: [],
      pressed: [],
    };
    for (let i = 0; i < pad.buttons.length; i++) {
      const b = pad.buttons[i];
      const down = b.pressed || b.value > TRIGGER_DEAD;
      const a = BUTTONS[i];
      if (a && down) sample.held.push(a);
    }
    for (const a of sample.held) if (!this.held.has(a)) sample.pressed.push(a);
    this.held = new Set(sample.held);

    sample.moveX = shape(pad.axes[0] ?? 0, STICK_DEAD);
    sample.moveY = -shape(pad.axes[1] ?? 0, STICK_DEAD);
    sample.lookX = shape(pad.axes[2] ?? 0, STICK_DEAD);
    sample.lookY = shape(pad.axes[3] ?? 0, STICK_DEAD);
    return sample;
  }

  /** Пересчитывает стик в поворот камеры за кадр: скорость зависит от чувствительности. */
  static look(sample: PadSample, settings: Settings, dt: number): [number, number] {
    const k = LOOK_RATE * settings.controls.gamepadSensitivity * dt;
    return [sample.lookX * k, sample.lookY * k];
  }

  /** Что удерживалось в прошлом кадре — нужно, чтобы отпускания доходили до игры. */
  releaseAll(): Action[] {
    const out = [...this.held];
    this.held.clear();
    return out;
  }
}
