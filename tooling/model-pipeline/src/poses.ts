import { type Document } from '@gltf-transform/core';
import { mul, transformPoint } from './math.ts';
import { poseAt } from './bones.ts';
import { floats, type Soup } from './soup.ts';

export interface Pose {
  clip: string;
  /** Seconds into the clip. */
  t: number;
}

export interface PoseOptions {
  /** Uniform scale applied to the posed mesh. Default 1. */
  scale?: number;
  /** Positions are rounded to this step (after the scale), so that the poses gzip well. Default 0.001. */
  grid?: number;
}

/** `count` poses spread evenly over one loop of `clip` (its last frame repeats the first, so it is left out). */
export function loopPoses(doc: Document, clip: string, count: number): Pose[] {
  const seconds = clipSeconds(doc, clip);
  return Array.from({ length: count }, (_, i) => ({ clip, t: (i / count) * seconds }));
}

/** Length of `clip` in seconds. */
export function clipSeconds(doc: Document, clip: string): number {
  const anim = doc
    .getRoot()
    .listAnimations()
    .find((a) => a.getName() === clip);
  if (!anim) throw new Error(`no clip ${clip}`);
  return Math.max(...anim.listSamplers().map((s) => s.getInput()!.getMax([0])[0]!));
}

/**
 * A rigged character frozen in poses: a flip-book of static meshes for big instanced crowds, whose vertices then cost
 * no more than a prop's (a bone texture costs two dozen texture reads per vertex). `doc` is what `character()` left
 * (one skinned, flat, vertex-coloured mesh) with the clips the poses need kept (`keepClips`). Every pose has the same
 * triangles in the same order.
 */
export function posedSoups(doc: Document, poses: readonly Pose[], options: PoseOptions = {}): Soup[] {
  const root = doc.getRoot();
  const skin = root.listSkins()[0];
  const prim = root.listMeshes()[0]?.listPrimitives()[0];
  if (!skin || !prim || root.listMeshes().length !== 1) throw new Error('posedSoups needs one skinned mesh');
  const joints = skin.listJoints();
  const ibm = floats(skin.getInverseBindMatrices());
  const position = floats(prim.getAttribute('POSITION'));
  const joint = floats(prim.getAttribute('JOINTS_0'));
  const weight = floats(prim.getAttribute('WEIGHTS_0'));
  const color = Uint8Array.from(floats(prim.getAttribute('COLOR_0')));
  const n = position.length / 3;
  const scale = options.scale ?? 1;
  const grid = options.grid ?? 1e-3;
  return poses.map(({ clip, t }) => {
    const world = poseAt(doc, clip, t);
    const m = joints.map((j, i) => mul(world.get(j)!, Float64Array.from(ibm.slice(i * 16, i * 16 + 16))));
    const positions = new Float32Array(n * 3);
    const p = [0, 0, 0];
    for (let v = 0; v < n; v++) {
      const at = [0, 0, 0];
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const w = weight[v * 4 + k]!;
        if (!w) continue;
        sum += w;
        transformPoint(m[joint[v * 4 + k]!]!, position[v * 3]!, position[v * 3 + 1]!, position[v * 3 + 2]!, p);
        for (let a = 0; a < 3; a++) at[a]! += p[a]! * w;
      }
      for (let a = 0; a < 3; a++) positions[v * 3 + a] = Math.round(((at[a]! / sum) * scale) / grid) * grid;
    }
    return { positions, normals: faceNormals(positions), colors: color.slice() };
  });
}

/** One normal per triangle of a flat soup, on each of its corners (rounded, like the positions). */
function faceNormals(p: Float32Array): Float32Array {
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 9) {
    const u = [0, 1, 2].map((k) => p[i + 3 + k]! - p[i + k]!);
    const v = [0, 1, 2].map((k) => p[i + 6 + k]! - p[i + k]!);
    const c = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const len = Math.hypot(...c);
    for (let k = 0; k < 9; k++) out[i + k] = len ? Math.round((c[k % 3]! / len) * 128) / 128 : k % 3 === 1 ? 1 : 0;
  }
  return out;
}
