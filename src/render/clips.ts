// Turns the motion baked by tools/match_clips.py into animation clips for any Mixamo-named skeleton.
import * as THREE from 'three';

interface RawClip { n: number; loop: number; speed: number; dirs: Record<string, number[]>; q: string; hips: string; /** skills only: ball in leg lengths from the player's root */ ball?: string }
export interface ClipData { bones: string[]; clips: Record<string, RawClip> }
export interface Motion { clip: THREE.AnimationClip; loop: boolean; /** metres per second the feet travel in the clip */ speed: number; ball?: Float32Array }

export const boneKey = (name: string): string => name.replace(/^mixamorig:?/, '');
const ints = (s: string) => new Int16Array(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer);
const LIMB: [RegExp, string][] = [[/ForeArm$/, 'Hand'], [/UpLeg$/, 'Leg'], [/Arm$/, 'ForeArm'], [/Leg$/, 'Foot']];
const childOf = (n: string) => { const l = LIMB.find(([r]) => r.test(n)); return l ? n.replace(l[0], l[1]) : null; };

/** `root` must be in its rest pose, unscaled and at the origin. */
export function bakeMotions(root: THREE.Object3D, data: ClipData): Record<string, Motion> {
  root.updateMatrixWorld(true);
  const bone: Record<string, THREE.Bone> = {};
  root.traverse((o) => { if ((o as THREE.Bone).isBone) bone[boneKey(o.name)] = o as THREE.Bone; });
  const pos = (n: string) => bone[n]!.getWorldPosition(new THREE.Vector3());
  const rest = Object.fromEntries(data.bones.map((n) => [n, bone[n]!.getWorldQuaternion(new THREE.Quaternion())]));
  const legLen = pos('LeftUpLeg').distanceTo(pos('LeftLeg')) + pos('LeftLeg').distanceTo(pos('LeftFoot'));
  const ankle = pos('LeftFoot').y, hips0 = pos('Hips');
  const hipsParent = bone.Hips!.parent!, toLocal = hipsParent.matrixWorld.clone().invert(), hipsParentQ = hipsParent.getWorldQuaternion(new THREE.Quaternion());
  const parentKey = (n: string) => boneKey(bone[n]!.parent!.name);

  const out: Record<string, Motion> = {};
  for (const [name, c] of Object.entries(data.clips)) {
    const q = ints(c.q), h = ints(c.hips), nb = data.bones.length;
    // The two skeletons rest with slightly different arm and leg directions: line them up first.
    const base = Object.fromEntries(data.bones.map((n) => {
      const like = n.endsWith('Hand') ? n.replace('Hand', 'ForeArm') : n, child = childOf(like), align = new THREE.Quaternion();
      if (child) align.setFromUnitVectors(pos(child).sub(pos(like)).normalize(), new THREE.Vector3(...(c.dirs[like] as [number, number, number])));
      return [n, align.multiply(rest[n]!)];
    }));
    const times = new Float32Array(c.n).map((_, i) => i / 30);
    const tracks: Record<string, Float32Array> = Object.fromEntries(data.bones.map((n) => [n, new Float32Array(c.n * 4)]));
    const hips = new Float32Array(c.n * 3), v = new THREE.Vector3(), local = new THREE.Quaternion();
    for (let f = 0; f < c.n; f++) {
      const world: Record<string, THREE.Quaternion> = {};
      data.bones.forEach((n, i) => {
        const at = (f * nb + i) * 4;
        world[n] = new THREE.Quaternion(q[at]!, q[at + 1]!, q[at + 2]!, q[at + 3]!).normalize().multiply(base[n]!);
      });
      for (const n of data.bones) {
        local.copy(world[parentKey(n)] ?? hipsParentQ).invert().multiply(world[n]!);
        const t = tracks[n]!, k = f * 4;
        if (f && t[k - 4]! * local.x + t[k - 3]! * local.y + t[k - 2]! * local.z + t[k - 1]! * local.w < 0) local.set(-local.x, -local.y, -local.z, -local.w);
        local.toArray(t, k);
      }
      v.set(h[f * 3]! / 8000 * legLen + hips0.x, h[f * 3 + 1]! / 8000 * legLen + ankle, h[f * 3 + 2]! / 8000 * legLen + hips0.z).applyMatrix4(toLocal).toArray(hips, f * 3);
    }
    out[name] = {
      ball: c.ball ? new Float32Array(ints(c.ball)).map((v) => v / 8000 * legLen) : undefined,
      loop: Boolean(c.loop), speed: c.speed * legLen,
      clip: new THREE.AnimationClip(name, (c.n - 1) / 30, [
        new THREE.VectorKeyframeTrack(`${bone.Hips!.name}.position`, times as never, hips as never),
        ...data.bones.map((n) => new THREE.QuaternionKeyframeTrack(`${bone[n]!.name}.quaternion`, times as never, tracks[n]! as never)),
      ]),
    };
  }
  return out;
}
