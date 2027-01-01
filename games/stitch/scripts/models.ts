/**
 * Stitched Up's models and textures: packs what the sculpting scripts made (Blender, tooling/clay) for the phone.
 *
 *   tooling/clay/README.md                                             (how to get Blender)
 *   CLAY_OUT=<dir> pnpm --filter @rally/game-stitch models
 *
 * CLAY_OUT is where games/stitch/scripts/sculpt/build.sh wrote the sculptures. Writes into client/src/models/ (read by
 * client/src/models.ts):
 *
 * - bodies.glb, parts.glb: what monsters are made of, one mesh each on one sheet of texture a file.
 * - bench.glb, ring.glb: the barn and the show ring, their tiling pictures, and the light that was baked onto them.
 * - reflections.png: the ring all round, for what shines.
 * - meta.gen.ts: the names in each sheet, the places' materials, and how light and reflections are stored.
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, type Document } from '@gltf-transform/core';
import { Emitter, MeshQuantization, compact, kb } from '@rally/model-pipeline';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '../client/src/models');
const SOURCE = process.env.CLAY_OUT ?? '';
const SHEETS = ['bodies', 'parts'] as const;
const PLACES = ['bench', 'ring'] as const;
const PICTURE_KINDS = ['color', 'normal', 'mask'] as const;

interface PlaceFile {
  lightScale: number;
  reflectionScale: number;
  materials: Record<string, { picture: boolean; bumps: boolean }>;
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

  const names: Record<string, string[]> = {};
  for (const sheet of SHEETS) {
    const doc = await model(sheet);
    names[sheet] = doc
      .getRoot()
      .listNodes()
      .filter((n) => n.getMesh())
      .map((n) => n.getName());
    for (const kind of PICTURE_KINDS) picture(`${sheet}-${kind}.webp`);
  }
  const places: Record<string, PlaceFile['materials']> = {};
  const scales = { lightScale: 0, reflectionScale: 0 };
  for (const place of PLACES) {
    await model(place);
    picture(`${place}-light.webp`);
    const about = JSON.parse(readFileSync(join(SOURCE, `${place}.json`), 'utf8')) as PlaceFile;
    scales.lightScale = about.lightScale;
    scales.reflectionScale = about.reflectionScale;
    places[place] = about.materials;
    for (const [name, m] of Object.entries(about.materials)) {
      // Bales and the like are on their sheet.
      if (name === 'bodies') continue;
      if (m.picture) picture(`${name}.webp`);
      if (m.bumps) picture(`${name}-normal.webp`);
    }
  }
  picture('reflections.png');
  out.meta('meta.gen.ts', 'MODELS', { ...names, ...scales, ...places }, 'games/stitch/scripts/models.ts');
  console.log(`wrote ${OUT}: models ${kb(out.total)} gzipped, textures ${kb(pictures)}`);
}

await main();
