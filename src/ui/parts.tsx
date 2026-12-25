import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

/** Пункты меню висят на вертикальной нити; узелок едет к активному. */
export function ThreadMenu({ children, className }: { children: ReactNode; className?: string }) {
  return <nav className={cn('thread-menu flex flex-col items-start', className)}>{children}</nav>;
}

export function ThreadItem({ children, onClick, note, primary }: { children: ReactNode; onClick: () => void; note?: string; primary?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cn('thread-item group', primary && 'thread-item-primary')}>
      <span>{children}</span>
      {note && <small>{note}</small>}
    </button>
  );
}

/**
 * Знак игры — паук на нити: восемь лап, головогрудь с глазами, брюшко.
 * Та же геометрия, что у favicon, поэтому иконка в браузере и знак в интерфейсе совпадают.
 */
export function SpiderMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" fill="currentColor">
      <path d="M32 0V19" stroke="currentColor" strokeOpacity=".45" strokeWidth="2.2" fill="none" />
      <g fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round">
        <path d="M27 23 18 15 11 17" />
        <path d="M26 27 15 25 9 29" />
        <path d="M27 31 17 35 12 40" />
        <path d="M29 34 22 42 21 49" />
        <path d="M37 23 46 15 53 17" />
        <path d="M38 27 49 25 55 29" />
        <path d="M37 31 47 35 52 40" />
        <path d="M35 34 42 42 43 49" />
      </g>
      <ellipse cx="32" cy="40" rx="10" ry="12" />
      <circle cx="32" cy="25" r="7" />
      <circle cx="29.3" cy="24" r="1.5" fill="#14101f" />
      <circle cx="34.7" cy="24" r="1.5" fill="#14101f" />
    </svg>
  );
}

export function Slider({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  const k = ((value - min) / (max - min)) * 100;
  return (
    <label className="row">
      <span className="row-label">{label}</span>
      <span className="flex flex-1 items-center gap-4">
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ ['--k' as string]: `${k}%` }} className="thread-range" />
        <output className="w-14 text-right tabular-nums text-silk">{format ? format(value) : value.toFixed(2)}</output>
      </span>
    </label>
  );
}

export function Toggle({ label, value, onChange, note }: { label: string; value: boolean; onChange: (v: boolean) => void; note?: string }) {
  return (
    <button type="button" role="switch" aria-checked={value} onClick={() => onChange(!value)} className="row text-left">
      <span className="row-label">
        {label}
        {note && <em>{note}</em>}
      </span>
      <span className={cn('toggle', value && 'toggle-on')}>
        <i />
      </span>
    </button>
  );
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="row">
      <span className="row-label">{label}</span>
      <span className="flex flex-1 flex-wrap justify-end gap-x-1 gap-y-1">
        {options.map(([id, name]) => (
          <button type="button" key={id} onClick={() => onChange(id)} aria-pressed={value === id} className={cn('chip', value === id && 'chip-on')}>
            {name}
          </button>
        ))}
      </span>
    </div>
  );
}

/** Полноэкранная панель поверх игры: шапка, прокручиваемое тело. */
export function Sheet({ title, onClose, children, side, wide }: { title: string; onClose: () => void; children: ReactNode; side?: ReactNode; wide?: boolean }) {
  return (
    <section className="sheet" role="dialog" aria-label={title}>
      <header className="sheet-head">
        <button type="button" onClick={onClose} className="back" aria-label="Назад">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 5l-7 7 7 7" />
          </svg>
        </button>
        <h2>{title}</h2>
        <div className="ml-auto flex items-center gap-4">{side}</div>
      </header>
      <div className={cn('sheet-body', wide && 'sheet-wide')}>{children}</div>
    </section>
  );
}
