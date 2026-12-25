import { GamepadReader } from './Gamepad';
import { clamp } from './math';
import { ACTIONS, type Action, type Settings } from './Settings';

interface Button {
  down: boolean;
  pressed: boolean;
  released: boolean;
  pressedAt: number;
  /** Число источников (клавиша + экранная кнопка), удерживающих действие. */
  holds: Set<string>;
}

/**
 * Единый ввод: клавиатура, мышь, сенсорные кнопки и геймпад сводятся к действиям.
 * Игровая логика не знает, откуда пришло нажатие.
 */
export class Input {
  moveX = 0;
  moveY = 0;
  lookX = 0;
  lookY = 0;
  zoom = 0;
  enabled = false;
  locked = false;
  /** Время последнего ручного поворота камеры, с. */
  lastLook = -10;
  now = 0;
  isTouch = false;
  /** Геймпад опрашивается каждый кадр — см. Gamepad.ts. */
  readonly pad = new GamepadReader();
  onLockLost: (() => void) | null = null;
  onPauseKey: (() => void) | null = null;

  private buttons = {} as Record<Action, Button>;
  private stickX = 0;
  private stickY = 0;
  /** Стик геймпада за текущий кадр. */
  private padX = 0;
  private padY = 0;
  /** Действия, которые держит геймпад: нужны, чтобы ловить отпускания. */
  private padHeld = new Set<Action>();
  private accX = 0;
  private accY = 0;
  private accZoom = 0;
  /** Захват курсора недоступен вовсе (например, во встроенном окне): камера крутится без него. */
  private lockFailed = false;
  private everLocked = false;
  private disposers: (() => void)[] = [];
  private el: HTMLElement;
  private settings: Settings;

  constructor(el: HTMLElement, settings: Settings) {
    this.el = el;
    this.settings = settings;
    for (const a of ACTIONS) this.buttons[a] = { down: false, pressed: false, released: false, pressedAt: -10, holds: new Set() };

    const on = <K extends string>(target: EventTarget, type: K, fn: (e: never) => void, opts?: AddEventListenerOptions) => {
      target.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => target.removeEventListener(type, fn as EventListener, opts));
    };

    on(window, 'keydown', (e: KeyboardEvent) => {
      if (e.repeat) {
        if (this.enabled && (e.code === 'Space' || e.code === 'Tab')) e.preventDefault();
        return;
      }
      if (!this.enabled) return;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyF', 'Quote', 'Slash'].includes(e.code) && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
      }
      this.code(e.code, true);
    });
    on(window, 'keyup', (e: KeyboardEvent) => this.code(e.code, false));
    on(window, 'blur', () => this.releaseAll());

    on(el, 'mousedown', (e: MouseEvent) => {
      if (!this.enabled || this.isTouch) return;
      e.preventDefault();
      if (!this.locked && !this.lockFailed) {
        this.requestLock();
        // Первый клик только захватывает курсор — удар не нужен.
        if (e.button === 0) return;
      }
      this.code('Mouse' + e.button, true);
    });
    on(window, 'mouseup', (e: MouseEvent) => this.code('Mouse' + e.button, false));
    on(window, 'mousemove', (e: MouseEvent) => {
      if (!this.enabled || this.isTouch) return;
      if (!this.locked && !this.lockFailed) return;
      const k = 0.0022 * this.settings.controls.mouseSensitivity;
      // Защита от скачков, которые некоторые браузеры выдают при захвате курсора.
      this.addLook(clamp(e.movementX, -220, 220) * k, clamp(e.movementY, -220, 220) * k);
    });
    on(el, 'wheel', (e: WheelEvent) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.accZoom += Math.sign(e.deltaY);
    }, { passive: false });
    on(el, 'contextmenu', (e: Event) => e.preventDefault());

    on(document, 'pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === this.el;
      if (this.locked) {
        this.everLocked = true;
        this.lockFailed = false;
      }
      if (was && !this.locked) {
        this.releaseAll();
        if (this.enabled) this.onLockLost?.();
      }
    });
    on(document, 'pointerlockerror', () => this.lockError());
  }

  requestLock() {
    if (this.isTouch || this.locked) return;
    try {
      const p = this.el.requestPointerLock?.() as unknown;
      if (p && typeof (p as Promise<void>).catch === 'function') {
        (p as Promise<void>).catch(() => this.lockError());
      }
    } catch {
      this.lockError();
    }
  }

  /** После Esc браузер секунду не отдаёт курсор — это не повод отключать захват насовсем. */
  private lockError() {
    if (!this.everLocked) this.lockFailed = true;
  }

  releaseLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private code(code: string, down: boolean) {
    const keys = this.settings.controls.keys;
    for (const a of ACTIONS) {
      if (keys[a] !== code) continue;
      if (a === 'pause') {
        if (down) this.onPauseKey?.();
        continue;
      }
      if (down) this.press(a, code);
      else this.release(a, code);
    }
  }

  press(a: Action, source = 'touch') {
    const b = this.buttons[a];
    if (!b.down) {
      b.pressed = true;
      b.pressedAt = this.now;
    }
    b.holds.add(source);
    b.down = true;
  }

  release(a: Action, source = 'touch') {
    const b = this.buttons[a];
    b.holds.delete(source);
    if (b.down && b.holds.size === 0) {
      b.down = false;
      b.released = true;
    }
  }

  releaseAll() {
    this.padHeld.clear();
    this.pad.releaseAll();
    for (const a of ACTIONS) {
      const b = this.buttons[a];
      b.holds.clear();
      if (b.down) {
        b.down = false;
        b.released = true;
      }
    }
    this.stickX = this.stickY = 0;
  }

  setStick(x: number, y: number) {
    this.stickX = x;
    this.stickY = y;
  }

  addLook(dx: number, dy: number) {
    this.accX += dx;
    this.accY += dy * (this.settings.controls.invertY ? -1 : 1);
    if (Math.abs(dx) + Math.abs(dy) > 0.0015) this.lastLook = this.now;
  }

  held(a: Action) {
    return this.buttons[a].down;
  }
  pressed(a: Action) {
    return this.buttons[a].pressed;
  }
  released(a: Action) {
    return this.buttons[a].released;
  }
  heldFor(a: Action) {
    return this.buttons[a].down ? this.now - this.buttons[a].pressedAt : 0;
  }
  /** Нажатие в пределах окна (буфер ввода): прыжок чуть раньше касания земли всё равно сработает. */
  buffered(a: Action, window: number) {
    return this.now - this.buttons[a].pressedAt <= window;
  }
  consume(a: Action) {
    this.buttons[a].pressedAt = -10;
    this.buttons[a].pressed = false;
  }

  /** Перевод геймпада в те же действия, что приходят с клавиатуры и мыши. */
  private applyPad(dt: number) {
    this.padX = this.padY = 0;
    const s = this.settings.controls.gamepad ? this.pad.poll() : null;
    if (!s) {
      this.releasePad();
      return;
    }
    const [lx, ly] = GamepadReader.look(s, this.settings, dt);
    if (lx !== 0 || ly !== 0) this.addLook(lx, ly);
    this.padX = s.moveX;
    this.padY = s.moveY;
    const held = new Set<Action>(s.held);
    for (const a of this.padHeld) if (!held.has(a)) this.release(a, 'pad');
    for (const a of s.held) {
      if (this.padHeld.has(a)) continue;
      this.press(a, 'pad');
      // Пауза — событие, а не состояние: срабатывает по фронту нажатия.
      if (a === 'pause') this.onPauseKey?.();
    }
    this.padHeld = held;
  }

  /** Отпускает всё, что держал геймпад (отключили, выключили в настройках, открылось меню). */
  private releasePad() {
    for (const a of this.padHeld) this.release(a, 'pad');
    this.padHeld.clear();
    // Держим состояние ридера свежим: иначе после паузы «зажатая» кнопка сработает как новая.
    this.pad.poll();
  }

  /** Вызывается в начале кадра. */
  begin(dt: number) {
    this.now += dt;
    if (this.enabled) this.applyPad(dt);
    else this.releasePad();
    let x = this.stickX + this.padX;
    let y = this.stickY + this.padY;
    if (this.held('forward')) y += 1;
    if (this.held('back')) y -= 1;
    if (this.held('right')) x += 1;
    if (this.held('left')) x -= 1;
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    this.moveX = x;
    this.moveY = y;
    this.lookX = this.accX;
    this.lookY = this.accY;
    this.zoom = this.accZoom;
    this.accX = this.accY = this.accZoom = 0;
  }

  /** Вызывается в конце кадра: сбрасывает фронты нажатий. */
  end() {
    for (const a of ACTIONS) {
      this.buttons[a].pressed = false;
      this.buttons[a].released = false;
    }
  }

  dispose() {
    for (const d of this.disposers) d();
    this.releaseLock();
  }
}
