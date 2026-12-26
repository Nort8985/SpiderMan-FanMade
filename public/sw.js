/**
 * Оффлайн-режим для браузерной версии игры.
 *
 * Стратегия «сначала сеть, при отсутствии — сохранённая копия»:
 *  • онлайн игрок всегда получает свежую сборку (обновления не залипают в кэше);
 *  • без сети открывается последняя успешно скачанная копия;
 *  • в APK этот файл не регистрируется — там игра уже локальная.
 */

const CACHE = 'spider-game-v1';
/**
 * Что кладём в кэш сразу при установке: сама игра и страница редактора рядом с ней.
 * Адрес папки сюда не входит — ответ на него совпадает с index.html, и дублировать
 * пять мегабайт в кэше незачем.
 */
const CORE = ['./index.html', './spider.html'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(CORE).catch(() => undefined))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Свои файлы — кэшируем; чужие запросы (если появятся) не трогаем.
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) await cache.put(req, fresh.clone());
        return fresh;
      } catch {
        // Сети нет: отдаём то, что уже лежит в кэше. Для любого адреса внутри
        // игры браузеру нужен index.html — игра всё равно одна страница.
        const saved = (await cache.match(req)) || (await cache.match('./index.html')) || (await cache.match('./'));
        if (saved) return saved;
        return new Response(
          '<!doctype html><meta charset="utf-8"><title>Нет сети</title>' +
            '<body style="margin:0;display:grid;place-items:center;height:100vh;background:#14101f;color:#f1e7d3;font:600 20px system-ui;text-align:center">' +
            '<div><p>Игра ещё не сохранена на этом устройстве.</p><p style="color:#ffa62b">Подключитесь к сети и обновите страницу — дальше она откроется и без интернета.</p></div>',
          { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
        );
      }
    })(),
  );
});
