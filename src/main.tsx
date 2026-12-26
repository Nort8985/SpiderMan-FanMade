import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

/**
 * Оффлайн-режим: service worker держит копию игры, чтобы страница открывалась
 * и без интернета. В APK игра уже лежит внутри приложения — там регистрация
 * не нужна, поэтому оболочка пропускается.
 */
function offline() {
  if (!("serviceWorker" in navigator)) return;
  // Нужен https или localhost: на file:// и на внутреннем адресе APK не регистрируем.
  if (location.protocol !== "https:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") return;
  if ((window as unknown as { SpiderShell?: unknown }).SpiderShell) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register(new URL("./sw.js", document.baseURI).href)
      .catch(() => {
        // Без офлайн-кэша игра тоже работает — просто требует сеть при первом запуске.
      });
  });
}

offline();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
