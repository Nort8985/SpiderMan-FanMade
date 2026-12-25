/** Типизированная шина событий: модули общаются через неё, а не напрямую. */
export interface GameEvents {
  notify: { title: string; text?: string; kind?: 'info' | 'good' | 'bad' | 'reward' | 'story' };
  hint: { id: string; text: string };
  damage: { amount: number; hp: number };
  heal: { hp: number };
  combo: { count: number };
  xp: { amount: number; total: number; level: number };
  levelUp: { level: number };
  collectible: { found: number; total: number };
  missionStart: { id: string; title: string };
  missionEnd: { id: string; title: string; success: boolean; xp: number };
  dialogue: { who: string; text: string; time: number };
  playerDown: Record<string, never>;
  webAttach: { hand: 'L' | 'R' };
  webRelease: { boost: boolean };
  webFail: { reason: string };
  landed: { speed: number };
  enemyDown: { type: string; method: string };
  saved: { manual: boolean };
  weather: { name: string };
}

type Handler<T> = (payload: T) => void;

export class EventBus {
  private map = new Map<keyof GameEvents, Set<Handler<never>>>();

  on<K extends keyof GameEvents>(type: K, fn: Handler<GameEvents[K]>): () => void {
    let set = this.map.get(type);
    if (!set) this.map.set(type, (set = new Set()));
    set.add(fn as Handler<never>);
    return () => set.delete(fn as Handler<never>);
  }

  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    const set = this.map.get(type);
    if (!set) return;
    for (const fn of [...set]) (fn as Handler<GameEvents[K]>)(payload);
  }

  clear() {
    this.map.clear();
  }
}
