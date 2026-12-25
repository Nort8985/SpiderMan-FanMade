import { Group, type Scene, type Vector3, type WebGLRenderer } from 'three';
import { BuildingRenderer } from '../buildings/BuildingRenderer';
import { Signs } from '../buildings/Signs';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { shared } from '../render/materials';
import type { Preset } from '../render/Quality';
import { makeNoiseTexture } from '../render/textures';
import { buildCityColliders } from './CityColliders';
import { CityField } from './CityField';
import type { CityPlan } from './CityPlan';
import { Ground } from './Ground';
import { Props } from './Props';
import { Sky } from './Sky';
import { Structures } from './Structures';

/** Собирает город из плана: здания, улицы, реквизит, небо и коллайдеры. */
export class World {
  readonly group = new Group();
  readonly sky: Sky;
  readonly field: CityField;
  readonly buildings: BuildingRenderer;
  readonly props: Props;
  readonly colliders: number;

  static async create(plan: CityPlan, phys: PhysicsWorld | null, q: Preset, progress: (p: number, text: string) => void): Promise<World> {
    const pause = () => new Promise<void>((r) => setTimeout(r, 0));
    progress(0.1, 'Ткём воздух над Меридианом');
    await pause();
    shared.uNoise.value = makeNoiseTexture(256);
    const sky = new Sky(q);
    const field = new CityField(plan, q.field);
    progress(0.3, 'Возводим фасады');
    await pause();
    const buildings = new BuildingRenderer(plan, q);
    progress(0.5, 'Мостим улицы и мосты');
    await pause();
    const ground = new Ground(plan);
    const structures = new Structures(plan, buildings.detailMat);
    const signs = new Signs(plan, q.tex < 256);
    progress(0.62, 'Расставляем фонари и машины');
    await pause();
    const props = new Props(plan, q);
    progress(0.74, 'Проверяем каждую стену на прочность');
    await pause();
    const colliders = phys ? buildCityColliders(phys, plan) : 0;
    return new World({ sky, field, buildings, props, colliders, parts: [ground.group, structures.group, signs.group] });
  }

  private constructor(o: { sky: Sky; field: CityField; buildings: BuildingRenderer; props: Props; colliders: number; parts: Group[] }) {
    this.sky = o.sky;
    this.field = o.field;
    this.buildings = o.buildings;
    this.props = o.props;
    this.colliders = o.colliders;
    this.group.add(o.buildings.group, o.props.group, o.sky.group, ...o.parts);
  }

  setQuality(q: Preset) {
    this.sky.setQuality(q);
    this.buildings.setQuality(q);
    this.props.setQuality(q);
  }

  update(dt: number, cam: Vector3, camDir: Vector3, focus: Vector3) {
    shared.uTime.value += dt;
    this.sky.update(dt, cam, focus);
    this.buildings.update(cam);
    this.props.update(cam, camDir);
  }

  prerender(r: WebGLRenderer, scene: Scene, full = false) {
    this.field.tick(r, shared.uSunDir.value, full);
    this.sky.updateEnv(r, scene, full);
  }
}
