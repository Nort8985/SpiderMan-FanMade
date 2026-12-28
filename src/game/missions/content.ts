import { Vector3 } from 'three';
import { RNG } from '../core/math';
import type { EnemyType } from '../enemies/enemyModel';
import { type Block, type CityPlan, CURB, type District, type Roof } from '../world/CityPlan';
import { BossStage, ChaseStage, type Ctx, DefendStage, FightStage, LearnStage, ReachStage, RescueStage, RingsStage, SearchStage, type Stage } from './stages';

export interface MissionDef {
  id: string;
  title: string;
  /** Вид задания для карты и списка. */
  tag: string;
  kind: 'story' | 'side';
  brief: string;
  start: Vector3;
  xp: number;
  /** Ключ рекорда для гонок. */
  record?: string;
  build: (c: Ctx) => Stage[];
}

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Подбор мест из плана города. */
export class Places {
  readonly plan: CityPlan;
  readonly spawn: Roof;
  /** Место старта на крыше и карниз для заставки. */
  readonly start = v(0, 0, 0);
  readonly ledgeNormal = v(0, 0, 0);
  readonly ledge = v(0, 0, 0);
  yaw = 0;
  constructor(plan: CityPlan) {
    this.plan = plan;
    this.spawn = this.findSpawn();
  }

  /** Крыша у проспекта, с угла которой улица просматривается дальше всего. */
  private findSpawn(): Roof {
    const { plan } = this;
    let best = plan.roofs[0], bs = -1e9;
    for (const r of plan.roofs) {
      if (!r.open || r.district !== 'core' || r.y < 58 || r.y > 118 || Math.min(r.w, r.d) < 13) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const side of [-1, 1]) {
        const ex = r.x + (dz ? (side * r.w) / 2 : dx * (r.w / 2 - 4)), ez = r.z + (dx ? (side * r.d) / 2 : dz * (r.d / 2 - 4));
        // Линия полёта над серединой улицы, в десяти метрах от карниза.
        const lx = ex + (dz ? side * 10 : 0), lz = ez + (dx ? side * 10 : 0);
        let free = 520;
        for (const q of plan.volumes) {
          if (q.y + q.h < r.y - 26) continue;
          const half = (dx ? q.w : q.d) / 2, along = (q.x - lx) * dx + (q.z - lz) * dz;
          const across = (dx ? Math.abs(q.z - lz) - q.d / 2 : Math.abs(q.x - lx) - q.w / 2);
          if (across < 6 && along + half > -2) free = Math.min(free, along - half);
        }
        const score = free - Math.hypot(r.x - plan.landmark.x, r.z - plan.landmark.z) * 0.35;
        if (score <= bs) continue;
        bs = score;
        best = r;
        const inX = dz ? -side : 0, inZ = dx ? -side : 0;
        this.ledgeNormal.set(-inX, 0, -inZ);
        this.ledge.set(ex + inX * 0.18, r.y + (r.parapetHeight ?? 0), ez + inZ * 0.18);
        this.start.set(ex + inX * 2.2 - dx * 6, r.y, ez + inZ * 2.2 - dz * 6);
        this.yaw = Math.atan2(dx - inX * 0.12, dz - inZ * 0.12);
      }
    }
    return best;
  }
  roof(x: number, z: number, minY: number, maxY: number, size: number, district?: District): Roof {
    let best = this.plan.roofs[0], bs = 1e9;
    for (const r of this.plan.roofs) {
      if (!r.open || r.y < minY || r.y > maxY || Math.min(r.w, r.d) < size || (district && r.district !== district)) continue;
      const s = Math.hypot(r.x - x, r.z - z);
      if (s < bs) {
        bs = s;
        best = r;
      }
    }
    return best;
  }
  block(d: District, n: number): Block {
    const l = this.plan.blocks.filter((b) => b.district === d);
    return l[n % l.length];
  }
  walk(b: Block, t: number, off = 2.4): Vector3 {
    const p = this.plan.sidewalkPoint(b, t, off);
    return v(p.x, CURB, p.z);
  }
  cross(i: number, j: number, y: number): Vector3 {
    return v(this.plan.roadsX[i].c, y, this.plan.roadsZ[j].c);
  }
}

const ДИСПЕТЧЕР = 'Вера, диспетчер';
const ГЕРОЙ = 'Питер';

export function storyMissions(pl: Places): MissionDef[] {
  const { plan } = pl;
  const lm = plan.landmark, park = plan.park;
  const pcx = (park.x0 + park.x1) / 2, pcz = (park.z0 + park.z1) / 2;
  const bank = pl.walk(pl.block('office', 6), 0.1);
  const garage = pl.walk(plan.blocks.find((b) => b.i === 4 && b.j === 5)!, 0.62);
  const old = pl.roof(plan.roadsX[1].c, plan.roadsZ[3].c, 13, 26, 13, 'old');
  const port = plan.blocks.filter((b) => b.district === 'port')[1];
  const pc = v((port.rect.x0 + port.rect.x1) / 2, CURB, (port.rect.z0 + port.rect.z1) / 2);
  const gen = v(lm.x + 31, CURB, lm.z);
  const i0 = 5;
  return [
    {
      id: 's1', title: 'Первая нить', tag: 'Сюжет', kind: 'story', xp: 90, start: pl.start.clone(), brief: 'Освойтесь на высоте и доберитесь до башни Меридиан.',
      build: () => [
        new LearnStage([
          { flag: 'swing', text: (c) => `Спрыгните с крыши и в падении удерживайте ${c.key('web')} — паутина сама найдёт опору` },
          { flag: 'release', text: (c) => `Отпустите ${c.key('web')} на взлёте: инерция понесёт дальше` },
          { flag: 'zip', text: (c) => `Наведитесь на край крыши и нажмите ${c.key('webAlt')} — рывок к точке` },
          { flag: 'wallrun', text: (c) => `Бегите прямо в стену, удерживая ${c.key('sprint')}` },
          { flag: 'doubleJump', text: (c) => `Нажмите ${c.key('jump')} второй раз в воздухе` },
        ], [[ДИСПЕТЧЕР, 'Приём. Это Вера. Слышу тебя чисто, датчики на башне настроены.'], [ГЕРОЙ, 'Ветер ровный. Начинаю спуск.']]),
        new RingsStage({
          text: 'Пролетите по проспекту к башне Меридиан',
          points: [pl.cross(i0, 5, 30), pl.cross(i0, 4, 26), pl.cross(i0, 3, 34), v(lm.x, 30, plan.roadsZ[3].c), pl.cross(6, 4, 38)],
          say: [[ДИСПЕТЧЕР, 'Нити держат. Пройди по проспекту, я повешу ориентиры.']],
        }),
        new ReachStage({ text: 'Поднимитесь на смотровой ярус башни (12-й метр, у подножия)', pos: v(lm.x + 19, 12, lm.z + 19), r: 9, say: [[ДИСПЕТЧЕР, 'Отсюда видно весь город. И то, как его грызут изнутри.']] }),
      ],
    },
    {
      id: 's2', title: 'Тихая сигнализация', tag: 'Сюжет', kind: 'story', xp: 130, start: bank, brief: 'Банда Короедов вскрывает банк в деловом квартале.',
      build: (c) => [
        new FightStage({ text: 'Остановите ограбление', center: bank, foes: ['thug', 'thug', 'bat'], say: [[ДИСПЕТЧЕР, 'Сигнализация молчит, но камеры видят троих в масках жуков.']], hint: `${c.key('attack')} — удар. Когда над врагом вспыхнет знак, бейте в этот миг: выйдет контратака` }),
        new FightStage({ text: 'Подошло подкрепление', center: bank, foes: ['gunner', 'thug', 'thug'], say: [[ГЕРОЙ, 'Метки на масках — ходы короеда. Это не случайная шайка.']], hint: `${c.key('special')} — выстрел паутиной. ${c.key('webAlt')} — притянуть врага` }),
      ],
    },
    {
      id: 's3', title: 'Погоня по осевой', tag: 'Сюжет', kind: 'story', xp: 160, start: garage, brief: 'Фургон с инструментом банды уходит через центр.',
      build: () => [new ChaseStage({ crew: ['bat', 'agile', 'thug'], time: 170, say: [[ДИСПЕТЧЕР, 'Тёмный фургон, гонит по осевой! В нём буры и взрывчатка.'], [ГЕРОЙ, 'Вижу. Сажусь на хвост.']] })],
    },
    {
      id: 's4', title: 'Дым над Старым городом', tag: 'Сюжет', kind: 'story', xp: 180, start: v(old.x - old.w / 2 - 3, CURB, old.z), brief: 'Пожар отрезал жильцов на крыше.',
      build: () => [
        new RescueStage({
          text: 'Вынесите людей с крыши', fire: true, time: 210,
          spots: [v(old.x - 3, old.y, old.z - 3), v(old.x + 3, old.y, old.z + 1), v(old.x - 1, old.y, old.z + 4)],
          safe: v(park.x0 + 13, CURB + 0.1, pcz - 30), say: [[ДИСПЕТЧЕР, 'Лестницы перекрыты, трое на крыше. Парк рядом, врачи уже там.']],
        }),
        new FightStage({ text: 'Поджигатели не ушли далеко', center: pl.walk(pl.block('old', 7), 0.4), foes: ['bat', 'gunner', 'thug', 'agile'], say: [[ГЕРОЙ, 'Кто-то очень хотел выселить этот дом.']] }),
      ],
    },
    {
      id: 's5', title: 'Чужой груз', tag: 'Сюжет', kind: 'story', xp: 200, start: v(port.rect.x0 + 2, CURB, pc.z), brief: 'В порту спрятаны детали проходческого щита.',
      build: () => {
        const r = new RNG(12), spots: Vector3[] = [];
        for (let i = 0; i < 12; i++) spots.push(pl.walk(port, i / 12, r.range(1.8, 3)));
        return [
          new SearchStage({ text: 'Найдите маячки груза: слушайте отклик нитей', spots, count: 3, item: 'маячок', say: [[ДИСПЕТЧЕР, 'Три маячка где-то у складов. Нити дрожат рядом с металлом — доверься им.']] }),
          new FightStage({ text: 'Засада! Отбейтесь', center: pl.walk(port, 0.5), foes: ['brute', 'agile', 'agile', 'gunner'], say: [['Короед', 'Паук прилетел на свет. Оборвите ему нить!']] }),
        ];
      },
    },
    {
      id: 's6', title: 'Держать свет', tag: 'Сюжет', kind: 'story', xp: 240, start: gen.clone(), brief: 'Банда хочет обесточить башню Меридиан.',
      build: () => [new DefendStage({ text: 'Защитите генератор у башни', pos: gen, waves: [['thug', 'thug', 'bat'], ['agile', 'gunner', 'thug', 'bat'], ['brute', 'agile', 'gunner', 'thug']], say: [[ДИСПЕТЧЕР, 'Если погаснет башня, встанет метро и больницы. Не подпускай их!']] })],
    },
    {
      id: 's7', title: 'Жернов', tag: 'Финал', kind: 'story', xp: 420, start: v(pcx, CURB + 0.1, pcz + 15), brief: 'Главарь Короедов ждёт у монумента «Первая нить».',
      build: () => [new BossStage({ text: 'Одолейте Жернова', center: v(pcx, CURB + 0.1, pcz + 13), say: [['Жернов', 'Твоя паутина не выдержит и секунды.'], [ГЕРОЙ, 'Мосты выдерживает. А тебя и подавно.']] })],
    },
  ];
}

const CIVS = ['Гвоздь программы', 'Высотный завтрак', 'Без лестницы', 'Кровельщик', 'Застрявший фотограф'];
const LOST = ['скрипка', 'папка с чертежами', 'почтовая сумка', 'театральная маска', 'старый бинокль'];
const CREW: EnemyType[][] = [['thug', 'thug'], ['thug', 'bat'], ['thug', 'bat', 'gunner'], ['agile', 'bat', 'thug'], ['brute', 'thug', 'gunner'], ['agile', 'agile', 'gunner', 'bat'], ['brute', 'agile', 'gunner', 'thug']];

/** Побочные задания собираются из мест города; сложность растёт с уровнем. */
export function sideMission(pl: Places, seed: number, level: number, near: { x: number; z: number }, busy: Vector3[]): MissionDef {
  const r = new RNG(seed * 7919 + 17);
  const { plan } = pl;
  const tier = Math.min(CREW.length - 1, Math.floor(level / 1.6) + r.int(0, 1));
  const far = (p: Vector3) => busy.every((b) => b.distanceTo(p) > 90);
  const pickBlock = (): Block => {
    const l = plan.blocks.filter((b) => !['river', 'park', 'plaza', 'site'].includes(b.district));
    for (let k = 0; k < 30; k++) {
      const b = r.pick(l), d = Math.hypot((b.rect.x0 + b.rect.x1) / 2 - near.x, (b.rect.z0 + b.rect.z1) / 2 - near.z);
      if (d > 90 && d < 420 && far(v((b.rect.x0 + b.rect.x1) / 2, 0, (b.rect.z0 + b.rect.z1) / 2))) return b;
    }
    return r.pick(l);
  };
  const type = seed % 6;
  const id = 'q' + seed;
  const b = pickBlock();
  const at = pl.walk(b, r.next());
  if (type === 0) return { id, title: 'Ограбление', tag: 'Преступление', kind: 'side', brief: 'Витрина разбита, трое выносят кассу.', start: at, xp: 55 + tier * 12, build: () => [new FightStage({ text: 'Остановите грабителей', center: at, foes: CREW[tier] })] };
  if (type === 1) {
    // Маршрут гонки: случайная прогулка по перекрёсткам на высоте.
    let i = 3 + r.int(0, 3), j = 2 + r.int(0, 5), pi = -1, pj = -1;
    const pts: Vector3[] = [];
    for (let k = 0; k < 9; k++) {
      pts.push(pl.cross(i, j, r.range(20, 46)));
      const o = ([[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]] as const).filter(([a, c]) => a >= 1 && a <= 7 && c >= 1 && c <= 9 && !(a === pi && c === pj));
      [pi, pj] = [i, j];
      [i, j] = r.pick(o);
    }
    let len = 0;
    for (let k = 1; k < pts.length; k++) len += pts[k].distanceTo(pts[k - 1]);
    const roof = pl.roof(pts[0].x, pts[0].z, 24, 90, 11);
    const st = v(roof.x, roof.y, roof.z);
    return { id, title: 'Гонка над улицами', tag: 'Гонка', kind: 'side', brief: 'Девять колец, один ветер. Побейте время.', start: st, xp: 60, record: 'race', build: () => [new RingsStage({ text: 'Пройдите все кольца', points: pts, time: Math.round((len + st.distanceTo(pts[0])) / 17 + 14) })] };
  }
  if (type === 2) {
    const roof = pl.roof((b.rect.x0 + b.rect.x1) / 2, (b.rect.z0 + b.rect.z1) / 2, 18, 80, 11);
    const st = v(roof.x, roof.y, roof.z);
    const bl = plan.blockAt(roof.x, roof.z) ?? b;
    return { id, title: r.pick(CIVS), tag: 'Спасение', kind: 'side', brief: 'Человек застрял на крыше и боится пошевелиться.', start: st, xp: 65, build: () => [new RescueStage({ text: 'Спустите человека на улицу', spots: [v(roof.x + 2, roof.y, roof.z + 2)], safe: pl.walk(bl, r.next()) })] };
  }
  if (type === 3) return { id, title: 'Угон по осевой', tag: 'Погоня', kind: 'side', brief: 'Фургон банды прорывается через центр.', start: at, xp: 80 + tier * 8, build: () => [new ChaseStage({ crew: CREW[Math.max(0, tier - 1)], time: 160 })] };
  if (type === 4) {
    const item = r.pick(LOST), spots: Vector3[] = [];
    for (let k = 0; k < 10; k++) spots.push(pl.walk(b, k / 10 + r.range(0, 0.06), r.range(1.8, 3.2)));
    return { id, title: 'Бюро находок', tag: 'Поиск', kind: 'side', brief: `Пропажа: ${item}. Где-то вокруг этого квартала.`, start: at, xp: 50, build: () => [new SearchStage({ text: `Найдите пропажу: ${item}`, spots, item })] };
  }
  const roof = pl.roof((b.rect.x0 + b.rect.x1) / 2, (b.rect.z0 + b.rect.z1) / 2, 14, 90, 15);
  const top = v(roof.x, roof.y, roof.z);
  return { id, title: 'Сходка на крыше', tag: 'Преступление', kind: 'side', brief: 'Короеды делят добычу, думая, что здесь их не достать.', start: top, xp: 70 + tier * 12, build: () => [new FightStage({ text: 'Разгоните сходку', center: top, foes: CREW[tier] })] };
}
