import { useEffect, useState } from 'react';
import { SUITS } from '../game/character/HeroModel';
import type { Game } from '../game/core/Game';
import { customResolution, resolutionOptions, resolutionValue } from '../game/render/Resolution';
import { ACTION_LABELS, ACTIONS, type Action, DEFAULT_KEYS, DIFFICULTY, type Difficulty, keyLabel, type QualityName } from '../game/core/Settings';
import { UPGRADES, xpFor } from '../game/missions/Progress';
import { goFullscreen, toggleFullscreen } from '../game/mobile/MobileControls';
import { cn } from '../utils/cn';
import { Choice, Sheet, Slider, SpiderMark, ThreadItem, ThreadMenu, Toggle } from './parts';
import { AppTab } from './AppTab';
import { hasShell } from './shell';
import { ui, useUi } from './store';
import { fetchMapList, type MapEntry } from '../game/world/MapLoader';

function useEsc(fn: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      e.preventDefault();
      fn();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });
}

export function LoadingScreen() {
  const load = useUi((s) => s.load);
  const text = useUi((s) => s.loadText);
  return (
    <div className="loading">
      <SpiderMark className="mb-8 h-14 w-14 text-amber" />
      <h1 className="title">Человек-паук</h1>
      <div className="spool"><i style={{ transform: `scaleX(${load})` }} /></div>
      <p>{text || 'Загрузка'}</p>
    </div>
  );
}

export function ErrorScreen() {
  const error = useUi((s) => s.error);
  return (
    <div className="loading">
      <h1 className="title">Нить оборвалась</h1>
      <p className="max-w-md">{error}</p>
      <button type="button" className="chip chip-on mt-8 px-6 py-3" onClick={() => location.reload()}>Перезагрузить</button>
    </div>
  );
}

export function MainMenu({ game }: { game: Game }) {
  const hasSave = useUi((s) => s.hasSave);
  const touch = useUi((s) => s.touch);
  useUi((s) => s.rev);
  const [sure, setSure] = useState(false);
  const p = game.progress.profile;
  const cp = p.mission;
  const go = (fresh: boolean) => {
    if (touch) void goFullscreen(true);
    game.start(fresh);
  };
  const click = (f: () => void) => () => {
    game.audio.unlock();
    game.audio.play('ui');
    f();
  };
  return (
    <div className="menu">
      <div className="menu-col">
        <h1 className="title">Человек-паук</h1>
        <p className="subtitle">Неофициальный фанатский проект</p>
        <p className="mt-2 max-w-md text-sm text-silk/60">Не связан с Marvel и не является лицензированным продуктом.</p>
        <ThreadMenu className="mt-[4vh]">
          {hasSave && !sure && (
            <ThreadItem primary onClick={click(() => go(false))} note={cp ? `${cp.title}: этап ${cp.stage + 1}` : `Уровень ${p.level}, ${p.story} из 7 глав`}>Продолжить</ThreadItem>
          )}
          {sure ? (
            <>
              <p className="py-2 pl-7 text-lg text-silk/80">Начать заново? Прежний прогресс сотрётся.</p>
              <ThreadItem primary onClick={click(() => go(true))}>Начать заново</ThreadItem>
              <ThreadItem onClick={click(() => setSure(false))}>Отмена</ThreadItem>
            </>
          ) : (
            <>
              <ThreadItem primary={!hasSave} onClick={click(() => (hasSave ? setSure(true) : go(true)))}>Новая игра</ThreadItem>
              <ThreadItem onClick={click(() => ui.open('settings'))}>Настройки</ThreadItem>
              <ThreadItem onClick={click(() => ui.open('help'))}>Управление</ThreadItem>
              <ThreadItem onClick={click(() => toggleFullscreen(touch))}>Полный экран</ThreadItem>
            </>
          )}
        </ThreadMenu>
      </div>
    </div>
  );
}

export function PauseMenu({ game }: { game: Game }) {
  useUi((s) => s.rev);
  useEsc(() => game.resume());
  const p = game.progress.profile, s = p.stats;
  const click = (f: () => void) => () => {
    game.audio.play('ui');
    f();
  };
  const facts: [string, string][] = [
    ['Время в городе', `${Math.floor(s.time / 3600)} ч ${Math.floor((s.time % 3600) / 60)} мин`],
    ['Пролетел', `${(s.distance / 1000).toFixed(1)} км`],
    ['Лучшая скорость', `${Math.round(s.topSpeed * 3.6)} км/ч`],
    ['Повержено и обездвижено', `${s.ko} и ${s.webbed}`],
    ['Спасено людей', String(s.rescued)],
    ['Паучьи тайники', `${game.finds.taken.size} из ${game.finds.spots.length}`],
  ];
  // Активное задание переживает перезапуск: показываем, где игрок остановился.
  if (p.mission) facts.unshift(['Задание', `${p.mission.title}: этап ${p.mission.stage + 1}`]);
  return (
    <div className="menu menu-dim">
      <div className="menu-col">
        <h1 className="title title-sm">Пауза</h1>
        <ThreadMenu className="mt-[3vh]">
          <ThreadItem primary onClick={click(() => game.resume())}>Продолжить</ThreadItem>
          <ThreadItem onClick={click(() => ui.open('map'))}>Карта города</ThreadItem>
          <ThreadItem onClick={click(() => ui.open('upgrades'))} note={p.points > 0 ? `Очков: ${p.points}` : undefined}>Улучшения и костюмы</ThreadItem>
          <ThreadItem onClick={click(() => ui.open('settings'))}>Настройки</ThreadItem>
          <ThreadItem onClick={click(() => ui.open('help'))}>Управление</ThreadItem>
          {game.missions.active && <ThreadItem onClick={click(() => { game.missions.fail('Задание отменено'); game.resume(); })}>Прервать задание</ThreadItem>}
          <ThreadItem onClick={click(() => void game.persist(true))}>Сохранить</ThreadItem>
          <ThreadItem onClick={click(() => game.toMenu())}>В главное меню</ThreadItem>
        </ThreadMenu>
      </div>
      <dl className="facts">
        {facts.map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
    </div>
  );
}

function ResolutionSetting({ game }: { game: Game }) {
  useUi((s) => s.rev);
  const g = game.settings.graphics;
  const buf = game.pipe.renderer.domElement;
  const maxWidth = game.maxResolution;
  const width = Math.min(g.resolutionWidth, maxWidth);
  const change = (choice: string) => {
    g.resolutionWidth = choice === 'native' ? 0 : choice === 'custom' ? customResolution(g.resolutionWidth, maxWidth) : Number(choice);
    game.applySettings();
  };
  const active = resolutionValue(g.resolutionWidth, maxWidth);
  const actual = buf.width && buf.height ? `Сейчас: ${buf.width} × ${buf.height} px` : 'Размер кадра — по окну';
  return (
    <>
      <div className="row">
        <span className="row-label">Разрешение<em>Только чёткость картинки, не качество графики</em></span>
        <span className="flex flex-1 flex-wrap justify-end gap-x-1 gap-y-1">
          {resolutionOptions(maxWidth).map(([id, name]) => (
            <button type="button" key={id} onClick={() => change(id)} aria-pressed={active === id} className={cn('chip', active === id && 'chip-on')}>{name}</button>
          ))}
        </span>
      </div>
      {active === 'custom' && (
        <label className="row resolution-custom">
          <span className="row-label">Ширина кадра, px<em>От 320 до {maxWidth}; высота — по пропорциям окна</em></span>
          <input
            type="number" inputMode="numeric" min={320} max={maxWidth} step={2}
            value={width || customResolution(0, maxWidth)}
            key={`${maxWidth}-${width === 0 ? 'none' : 'set'}`}
            onChange={(e) => { const n = e.target.valueAsNumber; if (Number.isFinite(n)) { g.resolutionWidth = Math.round(Math.min(maxWidth, Math.max(320, n)) / 2) * 2; game.applySettings(); } }}
          />
        </label>
      )}
      <p className="resolution-note">{actual}. Выбранный размер не меняется при просадке FPS.</p>
    </>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
type Tab = 'graphics' | 'controls' | 'game' | 'keys' | 'audio' | 'app';

export function SettingsScreen({ game }: { game: Game }) {
  useUi((s) => s.rev);
  const touch = useUi((s) => s.touch);
  const back = useUi((s) => s.back);
  const [tab, setTab] = useState<Tab>('graphics');
  const [bind, setBind] = useState<Action | null>(null);
  const [maps, setMaps] = useState<MapEntry[]>([]);
  const s = game.settings;
  const close = () => {
    game.audio.play('uiBack');
    ui.set({ screen: back === 'settings' ? 'menu' : back });
  };
  useEsc(() => (bind ? setBind(null) : close()));
  const upd = (f: () => void) => {
    f();
    game.applySettings();
  };

  // Список карт проекта (public/maps/index.json) — для выбора карты города в настройках.
  useEffect(() => {
    let live = true;
    void fetchMapList().then((list) => { if (live) setMaps(list); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!bind) return;
    const set = (code: string) => {
      const keys = s.controls.keys;
      // Клавиша уже занята — действия меняются местами.
      const other = ACTIONS.find((a) => a !== bind && keys[a] === code);
      if (other) keys[other] = keys[bind];
      keys[bind] = code;
      setBind(null);
      game.applySettings();
    };
    const k = (e: KeyboardEvent) => {
      if (e.code === 'Escape') return;
      e.preventDefault();
      set(e.code);
    };
    const m = (e: MouseEvent) => {
      e.preventDefault();
      set('Mouse' + e.button);
    };
    const c = (e: Event) => e.preventDefault();
    const id = window.setTimeout(() => {
      window.addEventListener('keydown', k);
      window.addEventListener('mousedown', m);
      window.addEventListener('contextmenu', c);
    }, 60);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('keydown', k);
      window.removeEventListener('mousedown', m);
      window.setTimeout(() => window.removeEventListener('contextmenu', c), 200);
    };
  }, [bind, game, s]);

  const tabs: [Tab, string][] = [
    ['graphics', 'Графика'], ['controls', 'Управление'], ['game', 'Игра'],
    ...(touch ? [] : ([['keys', 'Клавиши']] as [Tab, string][])), ['audio', 'Звук'],
    // Вкладка есть только в APK: в браузере обновлять нечего.
    ...(hasShell() ? ([['app', 'Приложение']] as [Tab, string][]) : []),
  ];
  const pad = game.input.pad.connected;
  const Q: Record<QualityName, string> = { low: 'низкое', medium: 'среднее', high: 'высокое', ultra: 'предельное' };
  return (
    <Sheet title="Настройки" onClose={close}>
      <div className="tabs" role="tablist">
        {tabs.map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { game.audio.play('ui'); setTab(id); }}>{name}</button>
        ))}
      </div>
      {tab === 'graphics' && (
        <div className="rows">
          <Choice label="Качество" value={s.graphics.quality} options={[['auto', `Авто (${Q[game.autoName]})`], ['low', 'Низкое'], ['medium', 'Среднее'], ['high', 'Высокое'], ['ultra', 'Предельное']]} onChange={(v) => upd(() => (s.graphics.quality = v))} />
          <ResolutionSetting game={game} />
          <Toggle label="Свечение" value={s.graphics.bloom} onChange={(v) => upd(() => (s.graphics.bloom = v))} />
          <Toggle label="Эффекты скорости" note="Размытие краёв, струи ветра, угол обзора" value={s.graphics.speedFx} onChange={(v) => upd(() => (s.graphics.speedFx = v))} />
          <Toggle label="Тряска камеры" value={s.graphics.cameraShake} onChange={(v) => upd(() => (s.graphics.cameraShake = v))} />
          <Toggle label="Счётчик кадров" value={s.graphics.showFps} onChange={(v) => upd(() => (s.graphics.showFps = v))} />
          {touch && (
            <p className="pt-3 text-[15px] leading-snug opacity-70">
              На телефоне пресеты применяются в облегчённом виде: меньше людей, машин, дождя и частиц,
              без сглаживания MSAA и интерьеров за стеклом, плотность пикселей до 1.25.
              Разрешение кадра задаётся отдельно и само не снижается.
            </p>
          )}
        </div>
      )}
      {tab === 'controls' && (
        <div className="rows">
          {touch ? (
            <Slider label="Чувствительность камеры" value={s.controls.touchSensitivity} min={0.3} max={2.5} step={0.05} onChange={(v) => upd(() => (s.controls.touchSensitivity = v))} />
          ) : (
            <Slider label="Чувствительность мыши" value={s.controls.mouseSensitivity} min={0.2} max={3} step={0.05} onChange={(v) => upd(() => (s.controls.mouseSensitivity = v))} />
          )}
          <Toggle label="Инвертировать вертикаль" value={s.controls.invertY} onChange={(v) => upd(() => (s.controls.invertY = v))} />
          <Toggle label="Камера сама следует за полётом" value={s.controls.autoCamera} onChange={(v) => upd(() => (s.controls.autoCamera = v))} />
          <Slider label="Помощь в полёте" value={s.controls.swingAssist} min={0} max={1} step={0.05} format={pct} onChange={(v) => upd(() => (s.controls.swingAssist = v))} />
          <Toggle label="Автоперехват паутины" note="Удерживайте кнопку паутины: герой сам отпускает и цепляется снова" value={s.controls.autoChain} onChange={(v) => upd(() => (s.controls.autoChain = v))} />
          {s.controls.gamepad && <Slider label="Чувствительность стика" value={s.controls.gamepadSensitivity} min={0.3} max={2.5} step={0.05} onChange={(v) => upd(() => (s.controls.gamepadSensitivity = v))} />}
          <Toggle
            label="Геймпад"
            value={s.controls.gamepad}
            note={s.controls.gamepad ? (pad ? `Подключён: ${game.input.pad.name || 'геймпад'}` : 'Подключите геймпад и нажмите любую кнопку') : 'Стики и кнопки по стандартной раскладке'}
            onChange={(v) => upd(() => (s.controls.gamepad = v))}
          />
          {touch && <Slider label="Размер кнопок" value={s.controls.buttonScale} min={0.8} max={1.35} step={0.05} format={pct} onChange={(v) => upd(() => (s.controls.buttonScale = v))} />}
          {touch && <Toggle label="Вибрация" value={s.controls.vibration} onChange={(v) => upd(() => (s.controls.vibration = v))} />}
        </div>
      )}
      {tab === 'game' && (
        <div className="rows">
          <Choice label="Сложность" value={s.gameplay.difficulty} options={(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => [d, DIFFICULTY[d].name] as [Difficulty, string])} onChange={(v) => upd(() => (s.gameplay.difficulty = v))} />
          <p className="-mt-2 px-1 text-sm text-silk/60">Меняется на лету: здоровье героя и урон врагов пересчитываются сразу.</p>
          <Slider label="Длина суток" value={s.gameplay.dayMinutes} min={6} max={60} step={2} format={(v) => `${v} мин`} onChange={(v) => upd(() => (s.gameplay.dayMinutes = v))} />
          <Toggle label="Подсказки" value={s.gameplay.hints} onChange={(v) => upd(() => (s.gameplay.hints = v))} />
          <Choice
            label="Карта города"
            value={s.gameplay.mapSource}
            options={[['auto', 'Авто'], ['file', 'Из файла'], ['procedural', 'Генерация']]}
            onChange={(v) => upd(() => (s.gameplay.mapSource = v))}
          />
          {maps.length > 0 && (
            <Choice
              label="Карта проекта"
              value={s.gameplay.mapId || 'meridian'}
              options={[['meridian', 'Меридиан'], ...maps.filter((m) => m.id !== 'meridian').map((m) => [m.id, m.name] as [string, string])]}
              onChange={(v) => upd(() => { s.gameplay.mapId = v === 'meridian' ? '' : v; })}
            />
          )}
          <p className="-mt-2 px-1 text-sm text-silk/60">Карта выбирается при запуске игры: после смены перезапустите игру или начните новую.</p>
        </div>
      )}
      {tab === 'keys' && (
        <div className="rows">
          {ACTIONS.filter((a) => a !== 'pause').map((a) => (
            <div key={a} className="row">
              <span className="row-label">{ACTION_LABELS[a]}</span>
              <button type="button" onClick={() => setBind(a)} className={cn('chip min-w-28 text-center', bind === a && 'chip-on')}>{bind === a ? 'Нажмите…' : keyLabel(s.controls.keys[a])}</button>
            </div>
          ))}
          <button type="button" className="chip mt-4 self-start" onClick={() => upd(() => Object.assign(s.controls.keys, DEFAULT_KEYS))}>Вернуть стандартные</button>
        </div>
      )}
      {tab === 'app' && <AppTab game={game} />}
      {tab === 'audio' && (
        <div className="rows">
          {([['master', 'Общая громкость'], ['music', 'Музыка'], ['sfx', 'Эффекты'], ['ambience', 'Город и машины']] as const).map(([k, name]) => (
            <Slider key={k} label={name} value={s.audio[k]} min={0} max={1} step={0.05} format={pct} onChange={(v) => { upd(() => (s.audio[k] = v)); if (k !== 'music') game.audio.play('ui'); }} />
          ))}
        </div>
      )}
    </Sheet>
  );
}

export function UpgradesScreen({ game }: { game: Game }) {
  useUi((s) => s.rev);
  const back = useUi((s) => s.back);
  const p = game.progress.profile;
  const close = () => (back === 'pause' ? ui.set({ screen: 'pause' }) : game.resume());
  useEsc(close);
  return (
    <Sheet title="Улучшения" onClose={close} wide side={<span className="points">Уровень {p.level}<b>{p.points}</b>{p.points === 1 ? 'очко' : 'очков'}</span>}>
      <div className="xp"><i style={{ transform: `scaleX(${p.xp / xpFor(p.level)})` }} /><span>{p.xp} из {xpFor(p.level)} опыта</span></div>
      <div className="grid gap-x-12 gap-y-1 md:grid-cols-2">
        {UPGRADES.map((u) => {
          const r = game.progress.rank(u.id), full = r >= u.max, can = !full && p.points >= u.cost;
          return (
            <button key={u.id} type="button" disabled={!can} className={cn('up', can && 'up-can')} onClick={() => {
              if (!game.progress.buy(u.id)) return;
              game.progress.apply(game.player);
              game.audio.play('levelUp', { vol: 0.6 });
              void game.persist(false);
              ui.bump();
            }}>
              <span className="flex-1 text-left"><b>{u.name}</b><em>{u.text}</em></span>
              <span className="pips">{Array.from({ length: u.max }, (_, i) => <i key={i} data-on={i < r ? '1' : ''} />)}</span>
              <span className="w-24 text-right">{full ? 'Освоено' : can ? 'Освоить' : 'Нет очков'}</span>
            </button>
          );
        })}
      </div>
      <h3 className="mb-3 mt-9 font-display text-3xl font-extrabold uppercase">Костюмы</h3>
      <div className="flex flex-wrap gap-3 pb-6">
        {SUITS.map((s) => {
          const missing = !game.hero.hasSuit(s.id);
          const open = !missing && s.level <= p.level;
          return (
            <button key={s.id} type="button" disabled={!open} onClick={() => { game.audio.play('ui'); game.wearSuit(s.id); }} className={cn('suit', p.suit === s.id && 'suit-on')}>
              <svg viewBox="0 0 64 48" className="h-14 w-20" aria-hidden="true">
                <rect width="64" height="48" rx="8" fill={s.dark} />
                <rect x="22" y="6" width="20" height="36" rx="8" fill={s.base} />
                <ellipse cx="27" cy="16" rx="4" ry="3" fill={s.light} />
                <ellipse cx="37" cy="16" rx="4" ry="3" fill={s.light} />
                <circle cx="32" cy="30" r="3" fill="#111" />
              </svg>
              <b>{s.name}</b>
              <em>{missing ? 'Не загружен' : open ? (p.suit === s.id ? 'Надет' : 'Надеть') : `С уровня ${s.level}`}</em>
            </button>
          );
        })}
      </div>
      <p className="text-xs opacity-70">
        <a href="https://sketchfab.com/3d-models/the-amazing-spider-man-2-spider-man-def66432d0434cceb2e2ad260a94b5af" target="_blank" rel="noreferrer">The Amazing Spider-Man 2 Spider-Man</a>
        {' · fredbear1211'}<br />
        <a href="https://sketchfab.com/3d-models/miles-morales-blender-cycles-with-rig-5d812244f02c402ba7d0747338d2183e" target="_blank" rel="noreferrer">Miles Morales — Blender Cycles with Rig</a>
        {' · Darth_Ir0n'}<br />{'Обе модели: '}<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
        {' · Скелет и материалы адаптированы для игры.'}
      </p>
    </Sheet>
  );
}

export function HelpScreen({ game }: { game: Game }) {
  const touch = useUi((s) => s.touch);
  const back = useUi((s) => s.back);
  const close = () => ui.set({ screen: back === 'help' ? 'menu' : back });
  useEsc(close);
  const k = (a: Action) => <kbd>{keyLabel(game.settings.controls.keys[a])}</kbd>;
  const T = (t: string) => <kbd>{t}</kbd>;
  const b = (a: Action, t: string) => (touch ? T(t) : k(a));
  const groups: [string, [React.ReactNode, string][]][] = [
    ['Движение', [
      [touch ? T('Джойстик') : <>{k('forward')}{k('left')}{k('back')}{k('right')}</>, 'Идти и бежать'],
      [b('sprint', 'Бег'), 'Ускорение. В стену — бег по стене, в падении — пике'],
      [b('jump', 'Прыжок'), 'Прыжок, повторно — двойной. С места с ускорением — высокий'],
      [b('dodge', 'Уклон'), 'Перекат, уклонение, спрыгнуть со стены'],
    ]],
    ['Паутина', [
      [b('web', 'Паутина'), 'Удерживать в воздухе — раскачиваться. Отпускать на взлёте'],
      ...(touch ? [] : ([[<>{k('webLeft')}{k('webRight')}</>, 'Паутина левой или правой рукой']] as [React.ReactNode, string][])),
      [b('webAlt', 'Рывок'), 'Рывок к отмеченному краю или вперёд между домами. На нити — подтянуться'],
      [<>{b('webAlt', 'Рывок')}{b('jump', 'Прыжок')}</>, 'Прыжок в конце рывка — выстрел вперёд от карниза'],
    ]],
    ['Бой', [
      [b('attack', 'Удар'), 'Серия ударов. На замахе врага — контратака. С высоты — обрушение'],
      [b('special', 'Выстрел'), 'Выстрел паутиной. Удержание — вихрь вокруг'],
      [b('webAlt', 'Рывок'), 'Притянуть врага в прицеле, к тяжёлому — подлететь с ударом'],
      [b('interact', 'Действие'), 'Добивание при полной сосредоточенности, задания, спасение'],
    ]],
  ];
  return (
    <Sheet title="Управление" onClose={close} wide>
      <div className="grid gap-x-14 gap-y-8 pb-8 lg:grid-cols-3">
        {groups.map(([name, rows]) => (
          <div key={name}>
            <h3 className="mb-2 font-display text-3xl font-extrabold uppercase text-amber">{name}</h3>
            <dl className="help">{rows.map(([key, text], i) => <div key={i}><dt>{key}</dt><dd>{text}</dd></div>)}</dl>
          </div>
        ))}
      </div>
      {game.input.pad.connected && (
        <p className="pb-8 text-sm leading-relaxed text-silk/70">
          <b className="text-amber">Геймпад:</b> левый стик — движение, правый — камера, RT — паутина (удерживать),
          LT — рывок, A — прыжок, B — уклонение, X — удар, Y — выстрел паутиной, LB/RB — паутина левой и правой рукой,
          L3 — бег по стенам, R3 — улучшения, Back — карта, Start — пауза. Чувствительность стика
          настраивается в «Управлении».
        </p>
      )}
    </Sheet>
  );
}
