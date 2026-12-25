import { useEffect, useRef } from 'react';
import type { Game } from '../game/core/Game';
import { keyLabel } from '../game/core/Settings';
import { useUi } from './store';

const WING = 'M150 46C128 14 74 2 8 10c8 20 26 32 50 36-18 6-25 20-18 38 36 2 82-10 110-28z';

/** Мотылёк-индикатор: левое крыло — здоровье, правое — шёлк, тело — сосредоточенность. */
function MothGauge() {
  return (
    <div className="gauge" data-h="hpbox">
      <svg viewBox="0 0 320 96" className="h-full w-full" aria-hidden="true">
        <defs>
          <clipPath id="wl"><path d={WING} /></clipPath>
          <clipPath id="wr"><path d={WING} transform="translate(320 0) scale(-1 1)" /></clipPath>
          <clipPath id="wb"><rect x="154" y="16" width="12" height="66" rx="6" /></clipPath>
        </defs>
        <g stroke="#14101f" strokeWidth="6" strokeLinejoin="round" fill="#14101f" opacity=".72">
          <path d={WING} />
          <path d={WING} transform="translate(320 0) scale(-1 1)" />
          <rect x="154" y="16" width="12" height="66" rx="6" />
        </g>
        <g clipPath="url(#wl)">
          <rect className="hp-fill" data-h="hp" x="0" y="0" width="152" height="96" />
          <g stroke="#14101f" strokeWidth="1.6" fill="none" opacity=".55">
            <path d="M150 46C110 34 60 24 8 10M150 50C112 46 80 46 58 46M150 54C110 62 70 74 40 84" />
          </g>
          <circle cx="66" cy="27" r="8.5" fill="#14101f" />
          <circle cx="66" cy="27" r="4.4" fill="#f1e7d3" />
        </g>
        <g clipPath="url(#wr)">
          <rect className="silk-fill" data-h="silk" x="168" y="0" width="152" height="96" />
          <g stroke="#14101f" strokeWidth="1.6" fill="none" opacity=".55">
            <path d="M170 46C210 34 260 24 312 10M170 50C208 46 240 46 262 46M170 54C210 62 250 74 280 84" />
          </g>
          <circle cx="254" cy="27" r="8.5" fill="#14101f" />
          <circle cx="254" cy="27" r="4.4" fill="#ff9d1c" />
        </g>
        <g clipPath="url(#wb)" className="focus-box" data-h="focusbox">
          <rect x="154" y="16" width="12" height="66" fill="#3a2f55" />
          <rect className="focus-fill" data-h="focus" x="154" y="16" width="12" height="66" />
        </g>
      </svg>
      <span className="gauge-n left-[17%]" data-h="hpn" />
      <span className="gauge-n right-[17%]" data-h="silkn" />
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
        <MothGauge />
        <div className="speed">
          <b data-h="speed">0</b>
          <span>км/ч</span>
          <i><u data-h="speedbar" /></i>
        </div>
      </div>
    </div>
  );
}
