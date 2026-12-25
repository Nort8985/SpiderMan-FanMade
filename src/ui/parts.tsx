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

export function SpiderMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 48" className={className} aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M32 14c-8 6-14 4-20-2M32 16c-6 8-8 14-4 22M32 14c8 6 14 4 20-2M32 16c6 8 8 14 4 22" />
        <path d="M30 20c-10 2-16 8-18 16M34 20c10 2 16 8 18 16M30 26c-9 4-12 10-12 16M34 26c9 4 12 10 12 16" />
      </g>
      <ellipse cx="32" cy="22" rx="5" ry="7" fill="currentColor" />
      <circle cx="32" cy="13" r="3.2" fill="currentColor" />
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
