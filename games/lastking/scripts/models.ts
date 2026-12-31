/**
 * Last King's models, from two CC0 packs by Quaternius (quaternius.com) through the shared pipeline
 * (@rally/model-pipeline): the Ultimate Animated Character Pack (rigged glTF, shared skeleton and clips) and the
 * Survival Pack (OBJ + MTL props).
 *
 *   pnpm --filter @rally/game-lastking models          (downloads the packs from the repo's art-source release)
 *   MODELS_SRC=<dir with both zips> pnpm --filter @rally/game-lastking models
 *
 * (In the dev container Node's fetch needs NODE_USE_ENV_PROXY=1 to go through the proxy.) Writes into
 * client/src/models/ (gzipped GLBs + meta.gen.ts, read by client/src/models.ts):
 *
 * - one GLB per seat (one skinned, vertex-coloured mesh each; they share the skeleton), without the hats the pack gives
 *   them: a crown goes there. Each lists its material colours so the game can dress it in the seat colour.
 * - clips.glb: the clips the game plays, once for all of them.
 * - props.glb: the horned helmet (in the characters' bind space, so it hangs from the head bone like the crown) and a
 *   wall torch, with its flame apart so it can glow.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, type Document } from '@gltf-transform/core';
import {
  Emitter,
  assertSameSkeleton,
  character,
  clipsOnly,
  entry,
  kb,
  loadPack,
  modelPack,
  objSoup,
  readGltf,
  simplifierReady,
  staticModel,
  text,
  type PackEntry,
  type Rgb,
} from '@rally/model-pipeline';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '../client/src/models');
const GENERATOR = 'games/lastking/scripts/models.ts';

/** The packs as uploaded to the art-source release (pinned: a different file is refused). */
const CHARACTER_PACK = {
  file: 'ultimate_character_pack.zip',
  sha256: '6975138a87bcf05bf2e1c0830125565c19ed7c8e019cf485f7d49a5df4a59b8d',
};
const SURVIVAL_PACK = {
  file: 'survival_pack.zip',
  sha256: '7543e6c3589f4ac700efea438ed8f06f3e1e568f8cd7ab0b3b3f41831dc81e66',
};

/** Seat → the pack's character, and the materials the game dresses in the seat colour. */
const KINGS = [
  { name: 'king0', file: 'Wizard', robe: ['Clothes'] },
  { name: 'king1', file: 'Witch', robe: ['Clothes'] },
  { name: 'king2', file: 'Viking_Male', robe: ['Main', 'Pants'] },
  { name: 'king3', file: 'Suit_Male', robe: ['Black'] },
  { name: 'king4', file: 'Viking_Female', robe: ['Main', 'Pants'] },
  { name: 'king5', file: 'OldClassy_Male', robe: ['Shirt'] },
] as const;
const KING_TRIANGLES = 1500;
const CLIPS = ['Idle', 'Shoot_OneHanded', 'RecieveHit', 'Run_Carry', 'Death', 'Jump', 'Victory'] as const;
/** The pack's characters stand 3.13 units tall; a vault is 1.3 high. */
const KING_SCALE = 0.28;

/** Drop the parts of a character made of these materials (a hat, the belt round it). */
function without(doc: Document, materials: readonly string[]): Document {
  for (const mesh of doc.getRoot().listMeshes())
    for (const p of mesh.listPrimitives()) if (materials.includes(p.getMaterial()?.getName() ?? '')) p.dispose();
  return doc;
}

/** The faces of an OBJ whose material is (or is not) one of `materials`. */
function facesOf(obj: string, materials: readonly string[], keep: boolean): string {
  let on = !keep;
  return obj
    .split(/\r?\n/)
    .filter((line) => {
      if (line.startsWith('usemtl ')) on = materials.includes(line.slice(7).trim()) === keep;
      return on || !line.startsWith('f ');
    })
    .join('\n');
}

async function main() {
  await simplifierReady;
  const io = new NodeIO();
  const out = new Emitter(OUT);
  const pack = await loadPack(CHARACTER_PACK);
  const survival = await loadPack(SURVIVAL_PACK);
  const gltf = (name: string) => readGltf(io, entry(pack, `/${name}.gltf`));
  const meta: Record<string, unknown> = { kingScale: KING_SCALE };

  let first: Document | null = null;
  const looks: Record<string, { file: string; robe: readonly string[]; colors: Record<string, Rgb> }> = {};
  for (const k of KINGS) {
    const doc = without(await gltf(k.file), ['Hat']);
    if (first) assertSameSkeleton(first, doc, k.file);
    first ??= await gltf(k.file);
    const ch = character(doc, { triangles: KING_TRIANGLES });
    for (const m of [...k.robe, 'Skin']) if (!ch.colors[m]) throw new Error(`${k.file}: no ${m} material`);
    looks[k.name] = { file: k.file, robe: k.robe, colors: ch.colors };
    const size = out.file(`${k.name}.glb`, await io.writeBinary(ch.doc));
    console.log(`  ${k.name}.glb.gz  ${k.file}, ${ch.triangles} triangles, ${kb(size)}`);
  }
  meta.kings = KINGS.map((k) => k.name);
  meta.looks = looks;

  const clipSize = out.file('clips.glb', await io.writeBinary(clipsOnly(await gltf(KINGS[0].file), CLIPS, CLIPS)));
  console.log(`  clips.glb.gz  ${CLIPS.join(', ')}, ${kb(clipSize)}`);

  // Props: one node each. The helmet stays where it sits on the head in the bind pose.
  const props: PackEntry[] = [];
  const helmet = await gltf('VikingHelmet');
  const materials = helmet
    .getRoot()
    .listMaterials()
    .map((m) => m.getName());
  without(
    helmet,
    materials.filter((m) => m !== 'Helmet' && m !== 'Horns'),
  );
  for (const n of helmet.getRoot().listNodes()) n.setSkin(null);
  const h = staticModel(helmet, { triangles: 320 });
  props.push({ name: 'helmet', soups: [h.soup] });
  meta.helmetColors = h.colors;
  const obj = text(entry(survival, '/WoodenTorch_Fire.obj'));
  const mtl = text(entry(survival, '/WoodenTorch_Fire.mtl'));
  const flame = [...mtl.matchAll(/^newmtl (.*)$/gm)]
    .map((m) => m[1]!.trim())
    .filter((m) => /fire|flame|orange/i.test(m));
  if (!flame.length) throw new Error(`WoodenTorch_Fire has no flame material: ${mtl}`);
  props.push({ name: 'torch', soups: [objSoup(facesOf(obj, flame, false), mtl, 170)] });
  props.push({ name: 'flame', soups: [objSoup(facesOf(obj, flame, true), mtl, 60)] });
  const propSize = out.file('props.glb', await io.writeBinary(modelPack(props)));
  console.log(`  props.glb.gz  ${props.map((p) => p.name).join(', ')}, ${kb(propSize)}`);
  meta.props = Object.fromEntries(props.map((p, i) => [p.name, i]));

  out.meta('meta.gen.ts', 'MODELS', meta, GENERATOR);
  console.log(`wrote ${OUT} (${kb(out.total)} gzipped in all)`);
}

await main();
