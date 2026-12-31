import { type Accessor, type Document, Extension } from '@gltf-transform/core';
import { pruneAccessors } from './soup.ts';

/** glTF's KHR_mesh_quantization: says that attributes may be small integers. Nothing to read or write but the name. */
export class MeshQuantization extends Extension {
  static readonly EXTENSION_NAME = 'KHR_mesh_quantization';
  readonly extensionName = MeshQuantization.EXTENSION_NAME;
  read(): this {
    return this;
  }
  write(): this {
    return this;
  }
}

/**
 * Smaller vertices for a textured, indexed model (sculpted characters and rooms, tooling/clay): 16-bit normals and
 * uvs, 8-bit weights and joints, positions on a grid of 1/`grid` (still floats, so skins and nodes need no change, but
 * they gzip well). Uvs that leave 0…1 (tiling) are only rounded. Colours are kept.
 */
export function compact(doc: Document, grid = 4096): Document {
  doc.createExtension(MeshQuantization).setRequired(true);
  const done = new Set<Accessor>();
  const once = (a: Accessor | null, fn: (a: Accessor) => void) => {
    if (a && !done.has(a)) {
      done.add(a);
      fn(a);
    }
  };
  const snap = (step: number) => (a: Accessor) =>
    a.setArray(Float32Array.from(a.getArray()!, (v: number) => Math.round(v * step) / step));
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      once(p.getAttribute('POSITION'), snap(grid));
      once(p.getAttribute('NORMAL'), (a) =>
        a.setArray(Int16Array.from(a.getArray()!, (v: number) => Math.round(v * 32767))).setNormalized(true),
      );
      for (const name of ['TEXCOORD_0', 'TEXCOORD_1']) {
        once(p.getAttribute(name), (a) => {
          const inside = a.getArray()!.every((v: number) => v >= 0 && v <= 1);
          if (inside)
            a.setArray(Uint16Array.from(a.getArray()!, (v: number) => Math.round(v * 65535))).setNormalized(true);
          else snap(2048)(a);
        });
      }
      once(p.getAttribute('JOINTS_0'), (a) => a.setArray(Uint8Array.from(a.getArray()!)));
      once(p.getAttribute('WEIGHTS_0'), byteWeights);
    }
  }
  pruneAccessors(doc);
  return doc;
}

/** Weights as bytes that still add up to one (the rounding goes to the heaviest bone). */
function byteWeights(a: Accessor) {
  const from = a.getArray()!;
  const out = new Uint8Array(from.length);
  for (let i = 0; i < from.length; i += 4) {
    let sum = 0;
    let top = i;
    for (let k = i; k < i + 4; k++) {
      out[k] = Math.round(from[k]! * 255);
      sum += out[k]!;
      if (from[k]! > from[top]!) top = k;
    }
    out[top]! += 255 - sum;
  }
  a.setArray(out).setNormalized(true);
}
