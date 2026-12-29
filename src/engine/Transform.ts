import { quatFromEuler, quatMultiply, quatRotate, vec3, vec3Add, vec3Clone, type Quat, type Vec3 } from './math';

/** Локальное и мировое положение сущности. Углы поворота — в радианах (Эйлер, XYZ). */
export class Transform {
  position: Vec3 = vec3();
  rotation: Vec3 = vec3();
  scale: Vec3 = vec3(1, 1, 1);

  private readonly getParent: () => Transform | null;

  constructor(getParent: () => Transform | null) {
    this.getParent = getParent;
  }

  get quaternion(): Quat {
    return quatFromEuler(this.rotation);
  }

  /** Мировая позиция с учётом поворотов и масштабов родителей. */
  worldPosition(): Vec3 {
    const parent = this.getParent();
    if (!parent) return vec3Clone(this.position);
    const scaled = vec3(
      this.position.x * parent.scale.x,
      this.position.y * parent.scale.y,
      this.position.z * parent.scale.z,
    );
    return vec3Add(parent.worldPosition(), quatRotate(parent.worldQuaternion(), scaled));
  }

  worldQuaternion(): Quat {
    const parent = this.getParent();
    const own = this.quaternion;
    return parent ? quatMultiply(parent.worldQuaternion(), own) : own;
  }

  clone(): { position: Vec3; rotation: Vec3; scale: Vec3 } {
    return { position: vec3Clone(this.position), rotation: vec3Clone(this.rotation), scale: vec3Clone(this.scale) };
  }
}
