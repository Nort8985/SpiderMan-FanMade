import { Vector3 } from 'three';
import { EventBus } from '../game/core/Events';
import { NO_FX, SILENT, type Controls, type View } from '../game/core/Services';
import { ACTIONS, defaultSettings, type Action } from '../game/core/Settings';
import { PhysicsWorld, SOLID, makeHit } from '../game/physics/PhysicsWorld';
import { Player } from '../game/player/Player';
import { WebSystem } from '../game/websystem/WebSystem';
import { buildCityColliders } from '../game/world/CityColliders';
import { CityPlan } from '../game/world/CityPlan';

export class Bot implements Controls {
  moveX = 0; moveY = 0; now = 0;
  b: Record<string, { d: boolean; p: boolean; r: boolean; t: number }> = {};
  constructor() { for (const a of ACTIONS) this.b[a] = { d: false, p: false, r: false, t: -10 }; }
  held(a: Action) { return this.b[a].d; }
  pressed(a: Action) { return this.b[a].p; }
  released(a: Action) { return this.b[a].r; }
  heldFor(a: Action) { return this.b[a].d ? this.now - this.b[a].t : 0; }
  buffered(a: Action, w: number) { return this.now - this.b[a].t <= w; }
  consume(a: Action) { this.b[a].t = -10; this.b[a].p = false; }
  set(a: Action, d: boolean) { const b = this.b[a]; if (d && !b.d) { b.p = true; b.t = this.now; } if (!d && b.d) b.r = true; b.d = d; }
  tap(a: Action) { this.b[a].p = true; this.b[a].t = this.now; }
  end() { for (const a of ACTIONS) { this.b[a].p = false; this.b[a].r = false; } }
}
export async function makeSim() {
  const plan = new CityPlan();
  const phys = await PhysicsWorld.create();
  buildCityColliders(phys, plan);
  phys.step(1 / 60);
  const input = new Bot();
  const view: View & { set(yaw: number, pitch: number): void } = {
    forward: new Vector3(0, 0, 1), flat: new Vector3(0, 0, 1), right: new Vector3(-1, 0, 0), eye: new Vector3(),
    set(yaw, pitch) { this.flat.set(Math.sin(yaw), 0, Math.cos(yaw)); this.right.set(-Math.cos(yaw), 0, Math.sin(yaw)); this.forward.copy(this.flat).multiplyScalar(Math.cos(pitch)); this.forward.y = Math.sin(pitch); },
  };
  const settings = defaultSettings(false);
  const events = new EventBus();
  const web = new WebSystem(phys, plan, SILENT, NO_FX);
  const p = new Player({ phys, plan, input, view, web, settings, events, sfx: SILENT, fx: NO_FX });
  const step = (dt = 1 / 60) => {
    input.now += dt;
    view.eye.copy(p.pos).addScaledVector(view.forward, -6).setY(p.pos.y + 1.2);
    web.scanZip(dt, view.eye, view.forward, p.pos, p.mods.zipRange);
    p.update(dt);
    p.handPos.L.copy(p.pos).setY(p.pos.y + 0.6); p.handPos.R.copy(p.handPos.L);
    web.update(dt, p.handPos.L, p.handPos.R, view.eye, 0.5);
    phys.step(dt);
    input.end();
  };
  const inside = (q: Vector3) => plan.volumes.some((v) => q.x > v.x - v.w / 2 + 0.02 && q.x < v.x + v.w / 2 - 0.02 && q.z > v.z - v.d / 2 + 0.02 && q.z < v.z + v.d / 2 - 0.02 && q.y > v.y + 0.02 && q.y < v.y + v.h - 0.02);
  return { plan, phys, input, view, settings, events, web, p, step, inside, SOLID, makeHit };
}
