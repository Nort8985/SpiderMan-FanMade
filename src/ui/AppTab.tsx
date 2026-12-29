import type { Game } from '../game/core/Game';
import { cn } from '../utils/cn';
import { hasShell, megabytes, openExternal, resetGame, shellState, updateGame, useShellState, when } from './shell';

/**
 * Вкладка «Приложение» — только внутри APK. Здесь игра обновляется без переустановки:
 * оболочка скачивает свежий HTML с сайта в память приложения и подставляет его
 * вместо встроенного. Сам APK при этом остаётся прежним.
 */
export function AppTab({ game }: { game: Game }) {
  const shell = useShellState();
  const info = shell.info;
  if (!hasShell()) return null;
  const spinner = shell.busy;
  const click = (f: () => void) => () => {
    game.audio.play('ui');
    f();
  };
  return (
    <div className="rows">
      <div className="row">
        <span className="row-label">
          Содержимое игры
          <em>{info?.mode === 'update' ? 'скачано отдельно, APK не менялся' : 'встроено в APK при сборке'}</em>
        </span>
        <span className="tabular-nums text-silk/80">
          {info?.mode === 'update' ? `${when(info.savedAt)} · ${megabytes(info.bytes)}` : 'встроенная'}
        </span>
      </div>
      <div className="row">
        <span className="row-label">
          Карта города
          <em>{info?.mapMode === 'update' ? 'скачана вместе с игрой' : 'встроена в APK при сборке'}</em>
        </span>
        <span className="tabular-nums text-silk/80">
          {info?.mapMode === 'update' ? `${when(info.mapSavedAt ?? 0)} · ${megabytes(info.mapBytes ?? 0)}` : 'встроенная'}
        </span>
      </div>
      <div className="row">
        <span className="row-label">
          Оболочка
          <em>меняется только с новым APK</em>
        </span>
        <span className="tabular-nums text-silk/80">{info?.shellVersion ?? '—'}</span>
      </div>

      <div className="flex flex-wrap items-center gap-3 py-5">
        <button type="button" className={cn('chip px-5 py-2.5', !spinner && 'chip-on')} disabled={spinner} onClick={click(updateGame)}>
          {spinner ? 'Обновляем…' : 'Обновить игру'}
        </button>
        {info?.mode === 'update' && (
          <button type="button" className="chip px-5 py-2.5" disabled={spinner} onClick={click(resetGame)}>
            Вернуть встроенную версию
          </button>
        )}
        <button type="button" className="chip px-5 py-2.5" onClick={click(() => openExternal(`${info?.url ?? ''}`.replace(/index\.html$/, 'spider.html')))}>
          Редактор паука
        </button>
      </div>

      {spinner && (
        <div className="xp">
          <i style={{ transform: `scaleX(${shell.progress < 0 ? 0.08 : Math.max(0.02, shell.progress)})` }} />
          <span>{shell.text || 'Скачивание игры…'}</span>
        </div>
      )}
      {!spinner && shell.text && (
        <p className={cn('px-1 text-base', shell.result === 'fail' ? 'text-ember' : 'text-silk/70')}>{shell.text}</p>
      )}

      <p className="mt-4 max-w-2xl px-1 text-sm text-silk/60">
        «Обновить игру» скачивает свежую версию с сайта игры и подставляет её внутрь приложения:
        переустанавливать APK не нужно, прогресс и настройки сохраняются. Если новая версия
        почему-то не откроется, приложение само вернётся к встроенной.
      </p>
      <p className="mt-2 px-1 text-sm text-silk/45">
        Без интернета игра работает как обычно — просто остаётся той версии, что уже скачана
        ({shellState().info?.checkedAt ? `последняя проверка ${when(shellState().info!.checkedAt)}` : 'проверок ещё не было'}).
      </p>
    </div>
  );
}
