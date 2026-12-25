import { useEffect, useRef } from 'react';
import type { Game } from '../game/core/Game';
import { keyLabel } from '../game/core/Settings';
import { useUi } from './store';

/** Брюшко паука: широкое сверху, сужается книзу — как у настоящего. */
const BODY = 'M160 24 C198 26 228 40 233 58 C237 74 212 92 180 94 C172 94.5 166 95 160 95 C154 95 148 94.5 140 94 C108 92 83 74 87 58 C92 40 122 26 160 24 Z';

/** Четыре лапы справа и педипальпа у головы; левая сторона — зеркальная копия. */
const LEGS = ['M200 32 236 10 272 6', 'M226 46 272 26 312 30', 'M230 64 278 66 314 78', 'M206 84 236 92 242 96', 'M174 22 186 32 196 34'];

/**
 * Паук-индикатор: левая половина брюшка — здоровье, правая — шёлк,
 * позвоночник между ними — сосредоточенность, глаза на голове — просто глаза.
 */
function SpiderGauge() {
  return (
    <div className="gauge" data-h="hpbox">
      <svg viewBox="0 0 320 96" className="h-full w-full" aria-hidden="true">
        <defs>
          <clipPath id="sp-body"><path d={BODY} /></clipPath>
          <clipPath id="sp-l"><rect x="0" y="0" width="152" height="96" /></clipPath>
          <clipPath id="sp-r"><rect x="168" y="0" width="152" height="96" /></clipPath>
          <clipPath id="sp-spine"><rect x="154" y="16" width="12" height="66" rx="6" /></clipPath>
        </defs>
        <g stroke="#14101f" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" fill="none" opacity=".72">
          {LEGS.map((d) => (
            <path key={d} d={d} />
          ))}
          {LEGS.map((d) => (
            <path key={`m${d}`} d={d} transform="translate(320 0) scale(-1 1)" />
          ))}
        </g>
        <g fill="#14101f" opacity=".72">
          <path d={BODY} />
          <circle cx="160" cy="14" r="14" />
        </g>
        <g clipPath="url(#sp-body)">
          <g clipPath="url(#sp-l)">
            <rect className="hp-fill" data-h="hp" x="0" y="0" width="152" height="96" />
          </g>
          <g clipPath="url(#sp-r)">
            <rect className="silk-fill" data-h="silk" x="168" y="0" width="152" height="96" />
          </g>
        </g>
        <g clipPath="url(#sp-spine)" className="focus-box" data-h="focusbox">
          <rect x="154" y="16" width="12" height="66" fill="#3a2f55" />
          <rect className="focus-fill" data-h="focus" x="154" y="16" width="12" height="66" />
        </g>
        <circle cx="154.5" cy="11" r="3.2" fill="#f1e7d3" />
        <circle cx="165.5" cy="11" r="3.2" fill="#f1e7d3" />
      </svg>
      <span className="gauge-n left-[30%]" data-h="hpn" />
      <span className="gauge-n right-[30%]" data-h="silkn" />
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
