import { useEffect, useRef } from 'react';
import type { Game } from '../game/core/Game';
import type { Action } from '../game/core/Settings';
import { useUi } from './store';

const ICON: Partial<Record<Action, string>> = {
  web: 'M5 4c6 3 8 9 7 16M19 4c-6 3-8 9-7 16M12 2v18M8.5 9.5h7M7 14.5h10',
  jump: 'M12 20V7M6 12l6-7 6 7M6 20h12',
  attack: 'M7 12V8.5a1.8 1.8 0 013.6 0V7a1.8 1.8 0 013.6 0v1.5a1.8 1.8 0 013.6 0V14c0 4-2.4 6-5.6 6S7 18 6 15.5l-1.4-3a1.5 1.5 0 012.4-1.6',
  webAlt: 'M4 20L19 5M12 5h7v7M4 13l4-4M11 20l4-4',
  special: 'M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3',
  dodge: 'M19 8a7 7 0 10.6 6M19 3v5h-5',
  sprint: 'M5 6l6 6-6 6M12 6l6 6-6 6',
  interact: 'M12 4v10M12 18.5v.5M5 12a7 7 0 0014 0',
};

function Btn({ act, label, className }: { act: Action; label: string; className: string }) {
  return (
    <div data-act={act} className={`tbtn ${className}`} role="button" aria-label={label}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICON[act]} /></svg>
      <span>{label}</span>
    </div>
  );
}

/** Сенсорный слой: разметка здесь, логика пальцев — в MobileControls. */
export function TouchControls({ game }: { game: Game }) {
  const root = useRef<HTMLDivElement>(null);
  const prompt = useUi((s) => s.prompt);
  useUi((s) => s.rev);
  useEffect(() => (root.current ? game.mobile.attach(root.current) : undefined), [game]);
  return (
    <>
      <div ref={root} className="touch" style={{ ['--bs' as string]: game.settings.controls.buttonScale }}>
        <div data-stick className="stick"><i data-knob /></div>
        <Btn act="sprint" label="Бег" className="t-sprint" />
        <Btn act="web" label="Паутина" className="t-web" />
        <Btn act="jump" label="Прыжок" className="t-jump" />
        <Btn act="attack" label="Удар" className="t-attack" />
        <Btn act="webAlt" label="Рывок" className="t-zip" />
        <Btn act="special" label="Выстрел" className="t-silk" />
        <Btn act="dodge" label="Уклон" className="t-dodge" />
        <div data-act="interact" className="t-act" data-show={prompt ? '1' : ''}>{prompt ?? 'Действие'}</div>
      </div>
      <div className="touch-top">
        <button type="button" aria-label="Улучшения" onClick={() => game.pause('upgrades')}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8-5 2.8 1.1-5.5L4 9.7 9.6 9z" /></svg>
        </button>
        <button type="button" aria-label="Карта" onClick={() => game.pause('map')}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5L3 7v12l6-2 6 2 6-2V5l-6 2zM9 5v12M15 7v12" /></svg>
        </button>
        <button type="button" aria-label="Пауза" onClick={() => game.pause()}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M9 6v12M15 6v12" /></svg>
        </button>
      </div>
    </>
  );
}
