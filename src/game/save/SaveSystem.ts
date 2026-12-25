const DB = 'shelkopryad';
const STORE = 'kv';

/** Хранилище «ключ — значение» поверх IndexedDB. Если оно недоступно, работает localStorage. */
export class SaveSystem {
  private db: IDBDatabase | null = null;
  private ready: Promise<void>;

  constructor() {
    this.ready = new Promise((resolve) => {
      try {
        const rq = indexedDB.open(DB, 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
        rq.onsuccess = () => {
          this.db = rq.result;
          resolve();
        };
        rq.onerror = () => resolve();
        rq.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async get<T>(key: string): Promise<T | null> {
    await this.ready;
    if (this.db) {
      const v = await new Promise<unknown>((resolve) => {
        const rq = this.db!.transaction(STORE, 'readonly').objectStore(STORE).get(key);
        rq.onsuccess = () => resolve(rq.result ?? null);
        rq.onerror = () => resolve(null);
      });
      if (v !== null) return v as T;
    }
    try {
      const raw = localStorage.getItem(DB + '.' + key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }

  async set(key: string, value: unknown): Promise<boolean> {
    await this.ready;
    const plain = JSON.parse(JSON.stringify(value)) as unknown;
    if (this.db) {
      const ok = await new Promise<boolean>((resolve) => {
        const tx = this.db!.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(plain, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = tx.onabort = () => resolve(false);
      });
      if (ok) return true;
    }
    try {
      localStorage.setItem(DB + '.' + key, JSON.stringify(plain));
      return true;
    } catch {
      return false;
    }
  }
}
