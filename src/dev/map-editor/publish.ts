/** Настройки публикации карты в main. По умолчанию — этот репозиторий. */
export interface PublishConfig {
  owner: string;
  repo: string;
  branch: string;
  /** Путь в репозитории, куда кладётся карта (игра читает его из public). */
  path: string;
  /** Коммитить в ветку main (иначе — только показать план). */
  dryRun?: boolean;
  /**
   * Если файл уже есть в репозитории — не падать с 409, а перечитать его sha и повторить.
   * Нужно, когда в main только что публиковали карту (или её правили вручную).
   */
  retryOnConflict?: boolean;
}

export const DEFAULT_PUBLISH: PublishConfig = {
  owner: 'Nort8985',
  repo: 'SpiderMan-FanMade',
  branch: 'main',
  path: 'public/meridian.map.json',
};

/** Куда публикуется карта проекта: своя карта — в public/maps/<id>.map.json, Меридиан — в public/meridian.map.json. */
export function publishPathFor(mapId: string | null | undefined): string {
  if (!mapId || mapId === 'meridian' || mapId === 'file' || mapId === 'draft') return DEFAULT_PUBLISH.path;
  const safe = mapId.replace(/[^A-Za-z0-9_-]/g, '');
  return safe ? `public/maps/${safe}.map.json` : DEFAULT_PUBLISH.path;
}

const API = 'https://api.github.com';

function headers(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
}

/** SHA-1 в том виде, в каком его ждёт GitHub Contents API (хэш git-блоба). */
export async function blobSha(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const data = new Uint8Array(head.length + bytes.length);
  data.set(head, 0);
  data.set(bytes, head.length);
  const digest = await crypto.subtle.digest('SHA-1', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Base64 для UTF-8 текста (без Node-буфера: модуль работает в браузере). */
export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export interface PublishResult {
  ok: boolean;
  /** Новый коммит в main. */
  commit?: string;
  /** Человекочитаемое сообщение для интерфейса. */
  message: string;
  /** Ничего не изменилось — коммит не нужен. */
  unchanged?: boolean;
}

async function getFileSha(cfg: PublishConfig, token: string): Promise<{ sha: string | null; error?: string }> {
  const res = await fetch(`${API}/repos/${cfg.owner}/${cfg.repo}/contents/${encodeURIComponent(cfg.path)}?ref=${encodeURIComponent(cfg.branch)}`, { headers: headers(token) });
  if (res.status === 404) return { sha: null };
  if (!res.ok) return { sha: null, error: `GitHub ответил ${res.status}` };
  const data = await res.json() as { sha?: string };
  return { sha: data.sha ?? null };
}

/**
 * Публикует карту в main одним коммитом через Contents API.
 * Токен (fine-grained PAT с правом Contents: read/write на этот репозиторий)
 * передаётся только в заголовке запроса и нигде не сохраняется.
 */
export async function publishMap(text: string, cfg: PublishConfig, token: string, message: string): Promise<PublishResult> {
  if (!token || token.length < 20) return { ok: false, message: 'Нужен токен GitHub (fine-grained, Contents: read/write)' };
  // Токен уходит только на api.github.com: случайная опечатка в адресе репозитория не должна его выдать.
  if (cfg.owner !== DEFAULT_PUBLISH.owner || cfg.repo !== DEFAULT_PUBLISH.repo) {
    if (!/^[A-Za-z0-9_.-]+$/.test(cfg.owner) || !/^[A-Za-z0-9_.-]+$/.test(cfg.repo) || !/^[A-Za-z0-9_./-]+$/.test(cfg.path)) {
      return { ok: false, message: 'Некорректный адрес репозитория или путь файла' };
    }
  }
  if (!text.trim()) return { ok: false, message: 'Пустая карта' };
  try {
    const cur = await getFileSha(cfg, token);
    if (cur.error) return { ok: false, message: `Не удалось прочитать файл в репозитории: ${cur.error}` };
    const newSha = await blobSha(text);
    if (cur.sha && cur.sha === newSha) return { ok: true, unchanged: true, message: 'Карта в main уже совпадает с редактором — коммит не нужен' };
    if (cfg.dryRun) return { ok: true, unchanged: false, message: `Пробный режим: файл ${cfg.path} будет обновлён в ${cfg.owner}/${cfg.repo}@${cfg.branch}` };
    const body = {
      message,
      content: toBase64(text),
      branch: cfg.branch,
      ...(cur.sha ? { sha: cur.sha } : {}),
    };
    let res = await fetch(`${API}/repos/${cfg.owner}/${cfg.repo}/contents/${encodeURIComponent(cfg.path)}`, {
      method: 'PUT', headers: headers(token), body: JSON.stringify(body),
    });
    if (res.status === 409 && cfg.retryOnConflict) {
      // Файл в репозитории изменился между чтением и записью: перечитываем sha и пробуем ещё раз.
      const again = await getFileSha(cfg, token);
      if (again.sha && again.sha !== cur.sha) {
        res = await fetch(`${API}/repos/${cfg.owner}/${cfg.repo}/contents/${encodeURIComponent(cfg.path)}`, {
          method: 'PUT', headers: headers(token), body: JSON.stringify({ ...body, sha: again.sha }),
        });
      }
    }
    if (res.status === 401) return { ok: false, message: 'Токен не подошёл (401). Проверьте, что он действующий и с правом Contents: read/write' };
    if (res.status === 403) return { ok: false, message: 'Нет прав (403). Нужно право Contents: read/write на репозиторий' };
    if (res.status === 409) return { ok: false, message: 'Файл в репозитории успел измениться (409) — повторите отправку' };
    if (!res.ok) return { ok: false, message: `GitHub ответил ${res.status}: ${(await res.text()).slice(0, 160)}` };
    const data = await res.json() as { commit?: { sha?: string } };
    return { ok: true, commit: data.commit?.sha, message: `Карта отправлена в ${cfg.branch}${data.commit?.sha ? ` · коммит ${data.commit.sha.slice(0, 7)}` : ''}. GitHub Pages пересоберёт игру.` };
  } catch (err) {
    return { ok: false, message: 'Сеть недоступна: ' + (err instanceof Error ? err.message : String(err)) };
  }
}
