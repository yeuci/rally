/**
 * Room for One More's models and textures: packs what the sculpting scripts made (Blender, tooling/clay) for the phone.
 *
 *   tooling/clay/README.md                                             (how to get Blender and the skeleton)
 *   CLAY_OUT=<dir> pnpm --filter @rally/game-lift models
 *
 * CLAY_OUT is where games/lift/scripts/sculpt/build.sh wrote the sculptures. Writes into client/src/models/ (read by
 * client/src/models.ts):
 *
 * - one GLB per character: a skinned mesh, all on one skeleton, plus its three WebP textures.
 * - clips.glb: the clips the game plays (KayKit Adventurers by Kay Lousberg, CC0), once for all of them.
 * - room.glb: the lobby, the cabin, a strand of the cable (whole and parted) and the needle, with the tiling textures,
 *   the baked light and the reflections beside it.
 * - meta.gen.ts: the room's materials and how the light is stored.
 */
import { copyFileSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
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
const CAST = ['ninja', 'kid', 'chef', 'knight', 'bear', 'bellhop'] as const;
const CLIPS = [
  'Idle',
  'Unarmed_Idle',
  'Walking_A',
  'Running_A',
  'Cheer',
  'Jump_Start',
  'Jump_Idle',
  'Hit_A',
  'Hit_B',
  'Block',
  'Sit_Floor_Idle',
  'Interact',
] as const;

interface RoomFile {
  lightScale: number;
  reflectionScale: number;
  materials: Record<string, unknown>;
}

const triangles = (doc: Document) =>
  doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce((n, p) => n + p.getIndices()!.getCount() / 3, 0);

async function main() {
  if (!SOURCE) throw new Error('CLAY_OUT: the folder scripts/sculpt/build.sh wrote to');
  const io = new NodeIO().registerExtensions([MeshQuantization]);
  for (const f of readdirSync(OUT)) rmSync(join(OUT, f));
  const out = new Emitter(OUT);
  let pictures = 0;
  const picture = (file: string) => {
    copyFileSync(join(SOURCE, file), join(OUT, file));
    pictures += statSync(join(OUT, file)).size;
  };

  let first: Document | null = null;
  for (const name of CAST) {
    const doc = await io.read(join(SOURCE, `${name}.glb`));
    if (first) assertSameSkeleton(first, doc, name);
    first ??= await io.read(join(SOURCE, `${name}.glb`));
    const size = out.file(`${name}.glb`, await io.writeBinary(compact(doc)));
    for (const kind of ['color', 'normal', 'mask']) picture(`${name}-${kind}.webp`);
    console.log(`  ${name}.glb.gz  ${triangles(doc)} triangles, ${kb(size)}`);
  }

  const clips = clipsOnly(await io.read(join(SOURCE, 'clips.glb')), CLIPS, CLIPS);
  const seconds = Object.fromEntries(CLIPS.map((c) => [c, Math.round(clipSeconds(clips, c) * 1000) / 1000]));
  console.log(`  clips.glb.gz  ${CLIPS.length} clips, ${kb(out.file('clips.glb', await io.writeBinary(clips)))}`);

  const room = await io.read(join(SOURCE, 'room.glb'));
  const roomSize = out.file('room.glb', await io.writeBinary(compact(room)));
  console.log(`  room.glb.gz  ${triangles(room)} triangles, ${kb(roomSize)}`);
  const about = JSON.parse(readFileSync(join(SOURCE, 'room.json'), 'utf8')) as RoomFile;
  for (const [name, m] of Object.entries(about.materials) as [string, { picture: boolean; bumps: boolean }][]) {
    if (m.picture) picture(`${name}.webp`);
    if (m.bumps) picture(`${name}-normal.webp`);
  }
  picture('light.webp');
  picture('reflections.png');

  out.meta('meta.gen.ts', 'MODELS', { cast: CAST, clips: seconds, room: about }, 'games/lift/scripts/models.ts');
  console.log(`wrote ${OUT}: models ${kb(out.total)} gzipped, textures ${kb(pictures)}`);
}

await main();
