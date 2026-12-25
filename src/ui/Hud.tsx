import { useEffect, useRef } from 'react';
import type { Game } from '../game/core/Game';
import { keyLabel } from '../game/core/Settings';
import { useUi } from './store';

/** Брюшко-сердце: тонкий контур, слева внутри — здоровье, справа — шёлк. */
const HEART = 'M160 94 C126 70 108 56 108 46 C108 34 120 30 129 30 C141 30 155 38 160 46 C165 38 179 30 191 30 C200 30 212 34 212 46 C212 56 194 70 160 94 Z';

/** Голова — маленькое сердце: в него снизу набирается сосредоточенность. */
const HEAD = 'M160 42 C148 34 140 30 140 24 C140 18 146 14 152 14 C156 14 159 17 160 20 C161 17 164 14 168 14 C174 14 180 18 180 24 C180 30 172 34 160 42 Z';

/** Четыре пары тонких лап и педипальпы у головы; левая сторона — зеркальная копия.
 *  `tx` — сдвиг по X: две задние пары поджаты к телу (правка из живого редактора). */
const LEGS: { d: string; tx?: number }[] = [
  { d: 'M192 36 216 12 262 6' },
  { d: 'M206 46 240 26 300 20' },
  { d: 'M208 62 244 62 300 72', tx: -5 },
  { d: 'M196 80 230 86 262 94', tx: -16 },
  { d: 'M176 28 186 17 195 21' },
];

/**
 * Паук-индикатор: тело — сердце (слева здоровье, справа шёлк), голова — маленькое
 * сердце с сосредоточенностью, лапы тонкие, как в наброске.
 */
function SpiderGauge() {
  return (
    <div className="gauge" data-h="hpbox">
      <svg viewBox="0 0 320 96" className="h-full w-full" aria-hidden="true">
        <defs>
          <clipPath id="sp-body"><path d={HEART} /></clipPath>
          <clipPath id="sp-head"><path d={HEAD} /></clipPath>
        </defs>
        {/* Лапы — позади тела, тонкие. */}
        <g fill="none" stroke="#14101f" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="miter" opacity=".8">
          {LEGS.map(({ d, tx = 0 }) => (
            <path key={d} d={d} transform={tx ? `translate(${tx} 0)` : undefined} />
          ))}
          {LEGS.map(({ d, tx = 0 }) => (
            // Зеркало идёт первым, сдвиг — после него, поэтому левая сторона получает −tx автоматически.
            <path
              key={`m${d}`}
              d={d}
              transform={tx ? `translate(320 0) scale(-1 1) translate(${tx} 0)` : 'translate(320 0) scale(-1 1)'}
            />
          ))}
        </g>
        {/* Тёмная подложка тела: цифры читаются и на пустой половине. */}
        <g fill="#14101f" fillOpacity=".34" stroke="none">
          <path d={HEART} />
          <path d={HEAD} />
        </g>
        {/* Здоровье слева, шёлк справа — заливки расходятся от середины. */}
        <g clipPath="url(#sp-body)">
          <rect className="hp-fill" data-h="hp" x="108" y="30" width="52" height="64" />
          <rect className="silk-fill" data-h="silk" x="160" y="30" width="52" height="64" />
        </g>
        {/* Сосредоточенность заполняет голову снизу. */}
        <g clipPath="url(#sp-head)" className="focus-box" data-h="focusbox">
          <rect className="focus-fill" data-h="focus" x="140" y="14" width="40" height="28" />
        </g>
        {/* Контуры — тонкой линией, как в наброске. */}
        <g fill="none" stroke="#14101f" strokeWidth="3.4" strokeLinejoin="round">
          <path d={HEART} />
          <path d={HEAD} />
        </g>
      </svg>
      <span className="gauge-n left-[41%]" data-h="hpn" />
      <span className="gauge-n left-[59%]" data-h="silkn" />
    </div>
  );
}

export function Hud({ game }: { game: Game }) {
  const root = useRef<HTMLDivElement>(null);
  const touch = useUi((s) => s.touch);
  const tracker = useUi((s) => s.tracker);
  const prompt = useUi((s) => s.prompt);
  const dialogue = useUi((s) => s.dialogue);
  const banner = useUi((s) => s.banner);
  const hint = useUi((s) => s.hint);
  const combo = useUi((s) => s.combo);
  const boss = useUi((s) => s.boss);
  const toasts = useUi((s) => s.toasts);

  // Элементы таймера и шкалы босса появляются по ходу игры — привязку обновляем вместе с ними.
  const timed = !!tracker?.timed;
  useEffect(() => (root.current ? game.hud.attach(root.current) : undefined), [game, timed, boss]);

  return (
    <div ref={root} className={touch ? 'hud hud-touch' : 'hud'}>
      <div data-marks className="absolute inset-0 overflow-hidden" />
      <div data-h="zip" className="zip" style={{ display: 'none' }}>
        <svg viewBox="0 0 48 48"><path d="M24 4l20 20-20 20L4 24z" /><circle cx="24" cy="24" r="3.4" /></svg>
      </div>
      <svg data-h="ret" className="reticle" viewBox="0 0 60 60" aria-hidden="true">
        <path className="ret-l" d="M22 13a19 19 0 000 34" />
        <path className="ret-r" d="M38 13a19 19 0 010 34" />
        <circle cx="30" cy="30" r="2.2" />
      </svg>

      <div className="minimap">
        <canvas data-map />
        <span className="clock" data-h="clock" />
      </div>

      {tracker && (
        <div className="tracker">
          <span className="tracker-tag">{tracker.tag}</span>
          <h3>{tracker.title}</h3>
          <p>{tracker.text}</p>
          <div className="flex items-baseline gap-4">
            {tracker.timed && <span className="timer" data-h="timer" />}
            <span className="tracker-detail" data-h="detail" />
          </div>
        </div>
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            <b>{t.title}</b>
            {t.text && <span>{t.text}</span>}
          </div>
        ))}
      </div>
      <span className="fps" data-h="fps" />

      {boss && (
        <div className="boss">
          <span>{boss}</span>
          <div><i data-h="boss" /></div>
        </div>
      )}

      {banner && (
        <div key={banner.title + banner.sub} className={banner.good ? 'banner' : 'banner banner-bad'}>
          <span>{banner.sub}</span>
          <h2>{banner.title}</h2>
        </div>
      )}

      {combo > 2 && (
        <div className="combo" key={combo}>
          <b>{combo}</b>
          <span>серия</span>
        </div>
      )}

      <div className="lower">
        {hint && <p className="hint">{hint}</p>}
        {prompt && !touch && (
          <p className="prompt">
            <kbd>{keyLabel(game.settings.controls.keys.interact)}</kbd>
            {prompt}
          </p>
        )}
        {dialogue && (
          <p className="dialogue">
            <b>{dialogue.who}</b>
            {dialogue.text}
          </p>
        )}
      </div>

      <div className="gauge-box">
        <SpiderGauge />
        <div className="speed">
          <b data-h="speed">0</b>
          <span>км/ч</span>
          <i><u data-h="speedbar" /></i>
        </div>
      </div>
    </div>
  );
}
