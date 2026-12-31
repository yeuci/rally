/**
 * Nothing to Declare's models and textures: packs what the sculpting scripts made (Blender, tooling/clay) for the phone.
 *
 *   tooling/clay/README.md                                             (how to get Blender and the skeleton)
 *   CLAY_OUT=<dir> pnpm --filter @rally/game-declare models
 *
 * CLAY_OUT is where games/declare/scripts/sculpt/build.sh wrote the sculptures. Writes into client/src/models/ (read by
 * client/src/models.ts):
 *
 * - one GLB per character: a skinned mesh, all on one skeleton, plus its three WebP textures.
 * - clips.glb: the clips the game plays (KayKit Adventurers by Kay Lousberg, CC0), once for all of them.
 * - things.glb and cases.glb: what is packed, and what it is packed in, each on one sheet of texture.
 * - xray.webp and case.webp: what the scanner sees of them.
 * - room.glb: the customs hall, the packing table, the plane and the scanner's beam, with the tiling textures, the baked
 *   light and the reflections beside it.
 * - meta.gen.ts: the room's materials and how the light and the X-ray pictures are stored.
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
import { FORBIDDEN_NAMES, THING_NAMES } from '../client/src/things.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '../client/src/models');
const SOURCE = process.env.CLAY_OUT ?? '';
const CAST = ['officer', 'tourist', 'granny', 'agent'] as const;
const SHEETS = ['things', 'cases'] as const;
const CLIPS = [
  'Idle',
  'Unarmed_Idle',
  'Walking_A',
  'Running_A',
  'Cheer',
  'Hit_A',
  'Hit_B',
  'Block',
  'Interact',
] as const;
const PICTURE_KINDS = ['color', 'normal', 'mask'] as const;
/** The same numbers as in scripts/sculpt/xray.py. */
const XRAY = {
  /** Case units a tile, and tiles across. */
  tile: 2.24,
  columns: 6,
  rows: 3,
  order: [...THING_NAMES, ...FORBIDDEN_NAMES],
  /** What the screen shows: this much, round here, in case units. */
  screen: [5.1, 3.8],
  middle: [0, -0.12],
} as const;

interface RoomFile {
  lightScale: number;
  reflectionScale: number;
  materials: Record<string, { picture: boolean; bumps: boolean }>;
}

const meshes = (doc: Document) => doc.getRoot().listMeshes();
const triangles = (doc: Document) =>
  meshes(doc)
    .flatMap((m) => m.listPrimitives())
    .reduce((n, p) => n + p.getIndices()!.getCount() / 3, 0);

async function main() {
  if (!SOURCE) throw new Error('CLAY_OUT: the folder scripts/sculpt/build.sh wrote to');
  const io = new NodeIO().registerExtensions([MeshQuantization]);
  mkdirSync(OUT, { recursive: true });
  for (const f of readdirSync(OUT)) rmSync(join(OUT, f));
  const out = new Emitter(OUT);
  let pictures = 0;
  const picture = (file: string) => {
    copyFileSync(join(SOURCE, file), join(OUT, file));
    pictures += statSync(join(OUT, file)).size;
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
  for (const name of SHEETS) {
    const doc = await model(name);
    if (name === 'things') {
      const missing = XRAY.order.filter((n) => !meshes(doc).some((m) => m.getName() === n));
      if (missing.length) throw new Error(`no model of ${missing.join(', ')}`);
    }
    for (const kind of PICTURE_KINDS) picture(`${name}-${kind}.webp`);
  }
  for (const f of ['xray.webp', 'case.webp']) picture(f);

  const clips = clipsOnly(await io.read(join(SOURCE, 'clips.glb')), CLIPS, CLIPS);
  const seconds = Object.fromEntries(CLIPS.map((c) => [c, Math.round(clipSeconds(clips, c) * 1000) / 1000]));
  console.log(`  clips.glb.gz  ${CLIPS.length} clips, ${kb(out.file('clips.glb', await io.writeBinary(clips)))}`);

  await model('room');
  const about = JSON.parse(readFileSync(join(SOURCE, 'room.json'), 'utf8')) as RoomFile;
  for (const [name, m] of Object.entries(about.materials)) {
    if (m.picture) picture(`${name}.webp`);
    if (m.bumps) picture(`${name}-normal.webp`);
  }
  picture('light.webp');
  picture('reflections.png');

  out.meta(
    'meta.gen.ts',
    'MODELS',
    { cast: CAST, sheets: SHEETS, clips: seconds, xray: XRAY, room: about },
    'games/declare/scripts/models.ts',
  );
  console.log(`wrote ${OUT}: models ${kb(out.total)} gzipped, textures ${kb(pictures)}`);
}

await main();
