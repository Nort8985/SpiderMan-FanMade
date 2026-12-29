/** Примитивы 3D-сцены движка: позиция, поворот, масштаб. */
export interface Vec3 { x: number; y: number; z: number }

export interface TransformData {
  position: Vec3;
  /** Углы Эйлера в радианах (порядок XYZ). */
  rotation: Vec3;
  scale: Vec3;
}

export const identityTransform = (): TransformData => ({
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  scale: { x: 1, y: 1, z: 1 },
});

export const cloneTransform = (t: TransformData): TransformData => ({
  position: { ...t.position },
  rotation: { ...t.rotation },
  scale: { ...t.scale },
});
