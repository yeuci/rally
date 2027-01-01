/**
 * Not in My Yard's models and textures: packs what the sculpting scripts made (Blender, tooling/clay) for the phone.
 *
 *   tooling/clay/README.md                                             (how to get Blender and the skeleton)
 *   CLAY_OUT=<dir> pnpm --filter @rally/game-yard models
 *
 * CLAY_OUT is where games/yard/scripts/sculpt/build.sh wrote the sculptures. Writes into client/src/models/ (read by
 * client/src/models.ts):
 *
 * - one GLB per neighbour: a skinned mesh, all on one skeleton, plus its three WebP textures.
 * - clips.glb: the clips the game plays (KayKit Adventurers by Kay Lousberg, CC0), once for all of them.
 * - things.glb: ploughs, houses, fences, the salt …, one mesh each on one sheet of texture.
 * - the tiling textures of grass, road and snow, and what shiny things mirror.
 * - meta.gen.ts: who and which clips there are, and how the reflections are stored.
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, type Document } from '@gltf-transform/core';
import {
  Emitter,
  MeshQuantization,
  assertSameSkeleton,
  clipSeconds,
  clipsOnly,
  compact,
  kb,
} from '@rally/model-pipeline';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '../client/src/models');
const SOURCE = process.env.CLAY_OUT ?? '';
const CAST = ['curlers', 'bobble', 'turban', 'hoodie'] as const;
const CLIPS = ['Sit_Chair_Idle', 'Cheer', 'Idle'] as const;
const PICTURE_KINDS = ['color', 'normal', 'mask'] as const;

const triangles = (doc: Document) =>
  doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce((n, p) => n + p.getIndices()!.getCount() / 3, 0);

async function main() {
  if (!SOURCE) throw new Error('CLAY_OUT: the folder scripts/sculpt/build.sh wrote to');
  const io = new NodeIO().registerExtensions([MeshQuantization]);
  mkdirSync(OUT, { recursive: true });
  for (const f of readdirSync(OUT)) rmSync(join(OUT, f));
  const out = new Emitter(OUT);
  let pictures = 0;
  const picture = (file: string, as = file) => {
    copyFileSync(join(SOURCE, file), join(OUT, as));
    pictures += statSync(join(OUT, as)).size;
  };
  const model = async (name: string) => {
    const doc = await io.read(join(SOURCE, `${name}.glb`));
    const size = out.file(`${name}.glb`, await io.writeBinary(compact(doc)));
    console.log(`  ${name}.glb.gz  ${triangles(doc)} triangles, ${kb(size)}`);
    return doc;
  };

  let first: Document | null = null;
  for (const name of CAST) {
    const doc = await io.read(join(SOURCE, `${name}.glb`));
    if (first) assertSameSkeleton(first, doc, name);
    first ??= doc;
    await model(name);
    for (const kind of PICTURE_KINDS) picture(`${name}-${kind}.webp`);
  }
  await model('things');
  for (const kind of PICTURE_KINDS) picture(`things-${kind}.webp`);

  const clips = clipsOnly(await io.read(join(SOURCE, 'clips.glb')), CLIPS, CLIPS);
  const seconds = Object.fromEntries(CLIPS.map((c) => [c, Math.round(clipSeconds(clips, c) * 1000) / 1000]));
  console.log(`  clips.glb.gz  ${CLIPS.length} clips, ${kb(out.file('clips.glb', await io.writeBinary(clips)))}`);

  for (const file of ['grass.webp', 'grass-normal.webp', 'road.webp', 'road-normal.webp', 'snow-normal.webp'])
    picture(file);
  picture('reflections.png');

  const { reflectionScale } = JSON.parse(readFileSync(join(SOURCE, 'ground.json'), 'utf8')) as {
    reflectionScale: number;
  };
  out.meta('meta.gen.ts', 'MODELS', { cast: CAST, clips: seconds, reflectionScale }, 'games/yard/scripts/models.ts');
  console.log(`wrote ${OUT}: models ${kb(out.total)} gzipped, textures ${kb(pictures)}`);
}

await main();
