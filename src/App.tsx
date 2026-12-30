import { useEffect, useRef, useState } from 'react';
import { Game } from './game/core/Game';
import { Hud } from './ui/Hud';
import { MapScreen } from './ui/MapScreen';
import { ErrorScreen, HelpScreen, LoadingScreen, MainMenu, PauseMenu, SettingsScreen, UpgradesScreen } from './ui/Menus';
import { initShell } from './ui/shell';
import { ui, useUi } from './ui/store';
import { TouchControls } from './ui/TouchControls';

const isTouch = () => {
  const q = new URLSearchParams(location.search).get('touch');
  if (q !== null) return q !== '0';
  return matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
};

/** Игра создаётся один раз на страницу: StrictMode в разработке монтирует эффекты дважды. */
let boot: Promise<Game> | null = null;

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const screen = useUi((s) => s.screen);
  const touch = useUi((s) => s.touch);

  useEffect(() => {
    let live = true;
    boot ??= Game.create(canvas.current!, isTouch(), (load, loadText) => ui.set({ load, loadText })).then((g) => {
      g.run();
      return g;
    });
    boot.then((g) => live && setGame(g)).catch((e: unknown) => {
      console.error(e);
      const raw = e instanceof Error ? e.message : '';
      ui.set({
        screen: 'error',
        error: /WebGL/.test(raw) ? 'Для игры нужен браузер с поддержкой WebGL 2.0. Обновите браузер или включите аппаратное ускорение.'
          : /черновик карты/i.test(raw) ? raw + '. Откройте игру с картой из файла (без ?map=draft) или снова сохраните карту в редакторе.'
          : /Не удалось загрузить карту|Карта «|карты/i.test(raw) ? raw
          : 'Не удалось запустить игру. Попробуйте перезагрузить страницу.',
      });
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (game) (window as unknown as { __game: Game }).__game = game;
  }, [game]);

  // В APK кнопка «назад» сначала закрывает открытую панель и только потом выходит из игры.
  useEffect(() => {
    initShell();
    (window as unknown as { __shellBack?: () => boolean }).__shellBack = () => {
      const s = ui.get();
      if (s.screen === 'settings' || s.screen === 'help') {
        ui.set({ screen: s.back });
        return true;
      }
      if (s.screen === 'map' || s.screen === 'upgrades') {
        ui.set({ screen: 'pause' });
        return true;
      }
      if (s.screen === 'pause') {
        game?.resume();
        return true;
      }
      return false;
    };
  }, [game]);

  return (
    <main className="stage">
      <canvas ref={canvas} className="stage-canvas" />
      {screen === 'loading' && <LoadingScreen />}
      {screen === 'error' && <ErrorScreen />}
      {game && (
        <>
          {screen === 'play' && <Hud game={game} />}
          {screen === 'play' && touch && <TouchControls game={game} />}
          {screen === 'menu' && <MainMenu game={game} />}
          {screen === 'pause' && <PauseMenu game={game} />}
          {screen === 'settings' && <SettingsScreen game={game} />}
          {screen === 'upgrades' && <UpgradesScreen game={game} />}
          {screen === 'map' && <MapScreen game={game} />}
          {screen === 'help' && <HelpScreen game={game} />}
        </>
      )}
    </main>
  );
}
