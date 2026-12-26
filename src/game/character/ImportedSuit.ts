import { Bone, type BufferGeometry, Group, Matrix4, MeshStandardMaterial, Skeleton, SkinnedMesh, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { after, enhance } from '../render/materials';
import { BI, type BoneName, type Rig } from './Rig';

// classic.glb: The Amazing Spider-Man 2 Spider-Man, fredbear1211 (CC BY 4.0).
// miles.glb: адаптация Miles Morales — Blender Cycles with Rig, Darth_Ir0n (CC BY 4.0).
// В файле уже записана A-поза Rig.setBindPose и те же имена 21 основной кости.
// Скелет игры управляет туловищем и конечностями, GLB добавляет суставы пальцев.
type Side = 'L' | 'R';
type Finger = { bone: Bone; curl: number; thumb: boolean; web: boolean };

export type SuitId = 'classic' | 'miles';

export class ImportedSuit {
  readonly root = new Group();
  private readonly fingers: Record<Side, Finger[]> = { L: [], R: [] };
  private readonly materials = new Set<MeshStandardMaterial>();
  private readonly skeleton: Skeleton;

  static async load(rig: Rig, id: SuitId) {
    // Vite встраивает GLB в автономный index.html, в dev отдаёт отдельным файлом.
    const url = id === 'classic'
      ? new URL('./classic.glb', import.meta.url)
      : new URL('./miles.glb', import.meta.url);
    const { scene } = await new GLTFLoader().loadAsync(url.href);
    return new ImportedSuit(rig, scene, id);
  }

  private constructor(rig: Rig, scene: Group, id: SuitId) {
    const meshes: SkinnedMesh<BufferGeometry, MeshStandardMaterial>[] = [];
    scene.traverse((node) => {
      if (node instanceof SkinnedMesh && node.material instanceof MeshStandardMaterial) meshes.push(node);
    });
    const source = meshes[0]?.skeleton;
    if (!source || meshes.length !== (id === 'classic' ? 7 : 2) || meshes.some((m) => !m.material.map || !m.material.normalMap)) {
      throw new Error(`Модель ${id}: не загрузились геометрия или текстуры`);
    }
    const bones = source.bones.map((bone) => {
      const target = rig.bones[BI[bone.name as BoneName]];
      if (target) return target;
      const match = /^(thumb|index|middle|ring|pinky)(L|R)([0-2])$/.exec(bone.name);
      if (!match) throw new Error(`Неизвестная кость: ${bone.name}`);
      const side = match[2] as Side;
      const thumb = match[1] === 'thumb';
      const curl = (thumb ? [0.42, 0.45, 0.38] : [1.05, 0.88, 0.72])[Number(match[3])];
      this.fingers[side].push({ bone, thumb, curl, web: match[1] === 'middle' || match[1] === 'ring' });
      return bone;
    });
    this.skeleton = new Skeleton(bones, source.boneInverses);
    for (const side of ['L', 'R'] as const) {
      const hand = rig.bones[BI[`hd${side}`]];
      for (const { bone } of this.fingers[side]) {
        if (bone.parent?.name === hand.name) hand.add(bone);
      }
    }
    this.root.name = id === 'classic' ? 'The Amazing Spider-Man 2' : 'Miles Morales';
    for (const mesh of meshes) {
      const mat: MeshStandardMaterial = mesh.material;
      const lens = mat.name === 'Visor';
      mat.map!.anisotropy = 4;
      if (id === 'miles') mat.color.setScalar(lens ? 3.2 : 1.45);
      enhance(mat, id + '-' + mat.name, (s) => {
        s.fragmentShader = after(s.fragmentShader, 'roughnessmap_fragment', 'roughnessFactor = mix(roughnessFactor, 0.25, 0.45 * uWet);');
        s.fragmentShader = after(s.fragmentShader, 'emissivemap_fragment', `
          float edge = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          totalEmissiveRadiance += vec3(0.65, 0.78, 1.0) * edge * edge * edge * (0.055 + 0.09 * uNight);
          totalEmissiveRadiance += diffuseColor.rgb * (0.045 + 0.22 * uNight);`);
      });
      this.materials.add(mat);
      mesh.bind(this.skeleton, new Matrix4());
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.root.add(mesh);
    }
    source.dispose();
  }

  setGrip(side: Side, amount: number, shot: number) {
    for (const { bone, thumb, curl, web } of this.fingers[side]) {
      const a = curl * (amount * (1 - shot) + (web ? shot : 0));
      if (thumb) bone.rotation.x = a;
      else bone.rotation.z = side === 'L' ? -a : a;
    }
  }

  setHurt(value: number) {
    for (const mat of this.materials) mat.emissive.setRGB(value, value * 0.08, value * 0.03);
  }

  dispose() {
    this.skeleton.dispose();
    const textures = new Set<Texture>();
    for (const mat of this.materials) {
      for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap]) if (t) textures.add(t);
      mat.dispose();
    }
    for (const t of textures) {
      t.dispose();
      if (typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap) t.image.close();
    }
  }
}
