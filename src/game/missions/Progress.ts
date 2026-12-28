import type { EventBus } from '../core/Events';
import { DIFFICULTY, type DifficultySpec } from '../core/Settings';
import { SUITS } from '../character/HeroModel';
import { BASE_MODS, type Player } from '../player/Player';

/** Незавершённое задание: возобновляем с этого этапа. */
export interface MissionCheckpoint {
  id: string;
  title: string;
  stage: number;
  /** Остаток времени этапа, с (null — без ограничения). */
  timeLeft?: number | null;
  /** Внутреннее состояние этапа: кольца, поиск, волны, шаг обучения. */
  data?: unknown;
}

/** Параметры, с которыми было создано побочное задание: по ним его можно воссоздать. */
export interface OfferSeed {
  seed: number;
  near: [number, number];
}

export interface Profile {
  version: 2;
  xp: number;
  level: number;
  points: number;
  upgrades: Record<string, number>;
  suit: string;
  /** Номер следующего сюжетного задания. */
  story: number;
  side: number;
  cocoons: number[];
  pos: [number, number, number] | null;
  yaw: number;
  hour: number;
  best: Record<string, number>;
  stats: { time: number; distance: number; swings: number; ko: number; webbed: number; rescued: number; topSpeed: number };
  /** Освоенные приёмы: после перезапуска их не спрашиваем заново. */
  learned: string[];
  /** Активное задание и этап, на котором игрок остановился. */
  mission: MissionCheckpoint | null;
  /** Побочные задания, лежавшие в городе, — чтобы после загрузки они были те же. */
  offers: OfferSeed[];
  /** Время последнего сохранения, мс. */
  savedAt: number;
}

export const newProfile = (): Profile => ({
  version: 2, xp: 0, level: 1, points: 0, upgrades: {}, suit: SUITS[0].id, story: 0, side: 0, cocoons: [], pos: null, yaw: 0, hour: 17.1, best: {},
  stats: { time: 0, distance: 0, swings: 0, ko: 0, webbed: 0, rescued: 0, topSpeed: 0 },
  learned: [], mission: null, offers: [], savedAt: 0,
});

/** Есть ли что продолжать: глава, обучение, незавершённое задание или статистика. */
export const hasProgress = (p: Profile) => p.story > 0 || p.stats.time > 20 || !!p.mission || p.learned.length > 0 || p.savedAt > 0;

/** Опыт, нужный для перехода с уровня на следующий. */
export const xpFor = (level: number) => 120 + (level - 1) * 80;

export interface Upgrade { id: string; name: string; text: string; max: number; cost: number }
export const UPGRADES: Upgrade[] = [
  { id: 'vital', name: 'Паучья выносливость', text: '+25 к здоровью', max: 3, cost: 1 },
  { id: 'mend', name: 'Ускоренная регенерация', text: 'Здоровье восстанавливается на 60% быстрее', max: 2, cost: 1 },
  { id: 'strike', name: 'Сила паука', text: '+15% к урону', max: 3, cost: 1 },
  { id: 'focus', name: 'Паучье чутьё', text: 'Сосредоточенность копится на 25% быстрее', max: 2, cost: 1 },
  { id: 'wing', name: 'Скорость паука', text: '+8% к скорости полёта и рывков', max: 3, cost: 1 },
  { id: 'reach', name: 'Дальний бросок паутины', text: '+14 м к дальности рывка', max: 2, cost: 1 },
  { id: 'spool', name: 'Запас паутины', text: '+2 заряда паутины', max: 2, cost: 1 },
  { id: 'spin', name: 'Быстрое плетение', text: 'Паутина восстанавливается на 40% быстрее', max: 2, cost: 1 },
];

/** Опыт, уровни, улучшения и костюмы. */
export class Progress {
  profile = newProfile();
  /** Множители сложности: подмешиваются к улучшениям при каждом пересчёте. */
  difficulty: DifficultySpec = DIFFICULTY.normal;
  private events: EventBus;

  constructor(events: EventBus) {
    this.events = events;
  }

  load(p: Partial<Profile> | null) {
    const base = newProfile();
    this.profile = p
      ? {
          ...base,
          ...p,
          suit: SUITS.find((s) => s.id === p.suit)?.id ?? base.suit,
          stats: { ...base.stats, ...p.stats },
          upgrades: { ...p.upgrades },
          best: { ...p.best },
          cocoons: [...(p.cocoons ?? [])],
          learned: [...(p.learned ?? [])],
          offers: [...(p.offers ?? [])],
          mission: p.mission ?? null,
        }
      : base;
  }

  addXp(n: number) {
    const p = this.profile;
    p.xp += Math.round(n);
    this.events.emit('xp', { amount: Math.round(n), total: p.xp, level: p.level });
    while (p.xp >= xpFor(p.level)) {
      p.xp -= xpFor(p.level);
      p.level++;
      p.points++;
      this.events.emit('levelUp', { level: p.level });
    }
  }

  rank(id: string) {
    return this.profile.upgrades[id] ?? 0;
  }

  buy(id: string): boolean {
    const u = UPGRADES.find((q) => q.id === id);
    if (!u || this.rank(id) >= u.max || this.profile.points < u.cost) return false;
    this.profile.points -= u.cost;
    this.profile.upgrades[id] = this.rank(id) + 1;
    return true;
  }

  apply(p: Player) {
    const m = p.mods, r = (id: string) => this.rank(id);
    m.maxHp = (BASE_MODS.maxHp + r('vital') * 25) * this.difficulty.hp;
    m.regen = BASE_MODS.regen * (1 + r('mend') * 0.6) * this.difficulty.regen;
    m.damage = 1 + r('strike') * 0.15;
    m.focus = 1 + r('focus') * 0.25;
    m.swing = 1 + r('wing') * 0.08;
    m.zipRange = BASE_MODS.zipRange + r('reach') * 14;
    m.silk = BASE_MODS.silk + r('spool') * 2;
    m.silkRegen = BASE_MODS.silkRegen * (1 + r('spin') * 0.4);
    p.web.maxSilk = m.silk;
    p.web.silk = Math.min(p.web.silk, m.silk);
    p.hp = Math.min(p.hp, m.maxHp);
  }
}
