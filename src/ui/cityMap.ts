import { bridgeArc } from '../game/world/CityColliders';
import type { CityPlan } from '../game/world/CityPlan';

export const MAP_SIZE = 1200;
export const toMap = (x: number, z: number): [number, number] => [x + MAP_SIZE / 2, z + MAP_SIZE / 2];

const hex = (a: string, b: string, t: number) => {
  const p = (s: string, i: number) => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t)).join(',')})`;
};

/** Карта города, нарисованная из того же плана, что и сам город: 1 пиксель = 1/scale метра. */
export function drawCityMap(plan: CityPlan, scale: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = MAP_SIZE * scale;
  const g = c.getContext('2d')!;
  g.scale(scale, scale);
  g.translate(MAP_SIZE / 2, MAP_SIZE / 2);
  g.fillStyle = '#101a2e';
  g.fillRect(-MAP_SIZE / 2, -MAP_SIZE / 2, MAP_SIZE, MAP_SIZE);
  g.strokeStyle = 'rgba(120,170,200,.07)';
  g.lineWidth = 1;
  for (let i = -600; i < 600; i += 14) {
    g.beginPath();
    for (let x = -600; x <= 600; x += 30) g.lineTo(x, i + Math.sin(x * 0.03 + i) * 3);
    g.stroke();
  }
  const b = plan.bounds, r = plan.river;
  g.fillStyle = '#1b1530';
  g.fillRect(b.x0, b.z0, r.x0 - b.x0, b.z1 - b.z0);
  g.fillRect(r.x1, b.z0, b.x1 - r.x1, b.z1 - b.z0);
  for (const br of plan.bridges) {
    g.fillStyle = '#3a2f55';
    g.fillRect(br.x0 - 1, br.z - br.hw - 3, br.x1 - br.x0 + 2, br.hw * 2 + 6);
    g.fillStyle = '#1b1530';
    g.fillRect(br.x0 - 1, br.z - br.hw, br.x1 - br.x0 + 2, br.hw * 2);
    void bridgeArc;
  }
  for (const p of plan.patches) {
    g.fillStyle = p.kind === 'grass' ? '#34523f' : p.kind === 'path' ? '#5b5a4c' : p.kind === 'dirt' ? '#4a3a2e' : p.kind === 'plaza' ? '#4a4070' : '#2c2447';
    g.fillRect(p.x - p.w / 2, p.z - p.d / 2, p.w, p.d);
  }
  const vols = plan.volumes.filter((v) => v.h > 5).sort((q, w) => q.y + q.h - w.y - w.h);
  for (const v of vols) {
    const t = Math.min(1, (v.y + v.h) / 190);
    g.fillStyle = hex('#483c72', '#c9b6f2', Math.pow(t, 0.75));
    g.fillRect(v.x - v.w / 2, v.z - v.d / 2, v.w, v.d);
    g.strokeStyle = 'rgba(16,10,30,.55)';
    g.lineWidth = 0.7;
    g.strokeRect(v.x - v.w / 2, v.z - v.d / 2, v.w, v.d);
  }
  g.fillStyle = '#5f8a62';
  for (const p of plan.props) if (p.t === 'tree') {
    g.beginPath();
    g.arc(p.x, p.z, 1.9 * p.s, 0, 7);
    g.fill();
  }
  const R = plan.rail;
  g.strokeStyle = '#ffb02e';
  g.lineWidth = 2.4;
  g.setLineDash([7, 5]);
  g.beginPath();
  g.moveTo(R.x, R.z0);
  g.lineTo(R.x, R.z1);
  g.stroke();
  g.setLineDash([]);
  for (const z of R.stations) {
    g.fillStyle = '#ffb02e';
    g.fillRect(R.x - 5, z - 9, 10, 18);
    g.fillStyle = '#1b1530';
    g.fillRect(R.x - 2, z - 6, 4, 12);
  }
  g.fillStyle = '#ffe9bd';
  g.beginPath();
  g.arc(plan.landmark.x, plan.landmark.z, 5, 0, 7);
  g.fill();
  return c;
}

export const DISTRICTS = (plan: CityPlan): { name: string; x: number; z: number }[] => [
  { name: 'Старый город', x: plan.roadsX[1].c, z: plan.roadsZ[3].c },
  { name: 'Парк Нитей', x: (plan.park.x0 + plan.park.x1) / 2, z: (plan.park.z0 + plan.park.z1) / 2 },
  { name: 'Меридиан', x: plan.landmark.x, z: plan.landmark.z - 34 },
  { name: 'Заречье', x: plan.roadsX[9].c, z: plan.roadsZ[3].c },
  { name: 'Порт', x: plan.roadsX[9].c, z: plan.roadsZ[9].c + 40 },
  { name: 'Южные кварталы', x: plan.roadsX[3].c, z: plan.roadsZ[9].c },
];
