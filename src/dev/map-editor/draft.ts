/** Черновик карты в IndexedDB (большая карта не влезает в localStorage). */

const DB = 'spider-map-editor';
const STORE = 'kv';
const KEY = 'draft';

export interface Draft {
  /** Компактный JSON карты. */
  text: string;
  /** Имя исходного файла (или «новая»). */
  base: string;
  /** Время сохранения, мс. */
  savedAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => resolve(null);
      rq.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function loadDraft(key: string = KEY): Promise<Draft | null> {
  const db = await openDb();
  if (db) {
    const value = await new Promise<unknown>((resolve) => {
      try {
        const rq = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
        rq.onsuccess = () => resolve(rq.result ?? null);
        rq.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (value && typeof value === 'object') return value as Draft;
  }
  try {
    const raw = localStorage.getItem(DB + '.' + key);
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

export async function saveDraft(draft: Draft, key: string = KEY): Promise<boolean> {
  const db = await openDb();
  if (db) {
    const ok = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(draft, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
    if (ok) return true;
  }
  try {
    localStorage.setItem(DB + '.' + key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export async function clearDraft(key: string = KEY): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  try {
    localStorage.removeItem(DB + '.' + key);
  } catch {
    /* хранилище недоступно — черновика и не было */
  }
}
