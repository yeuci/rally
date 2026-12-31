/**
 * Crowd Surge's models, from CC0 packs by Quaternius (quaternius.com) through the shared pipeline
 * (@rally/model-pipeline): the Ultimate Animated Character Pack (the runners), and the Toon Shooter Game Kit and
 * Survival Pack (what stands on the islands beside the track).
 *
 *   pnpm --filter @rally/game-surge models          (downloads the packs from the repo's art-source release)
 *   MODELS_SRC=<dir with the zips> pnpm --filter @rally/game-surge models
 *
 * (In the dev container Node's fetch needs NODE_USE_ENV_PROXY=1 to go through the proxy.) Writes into
 * client/src/models/ (gzipped GLBs + meta.gen.ts, read by client/src/models.ts):
 *
 * - runners.glb: the runner and the leader, each a flip-book of static meshes (running, brawling, cheering, standing). Hundreds are
 *   on screen at once, so they are posed here instead of on the phone: a runner costs what a prop costs.
 * - scenery.glb: trees, a tent, a campfire, one node each.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import {
  Emitter,
  character,
  entry,
  kb,
  loadPack,
  loopPoses,
  modelPack,
  objSoup,
  posedSoups,
  readGltf,
  simplifierReady,
  staticModel,
  text,
  triangleCount,
  type PackEntry,
  type Rgb,
} from '@rally/model-pipeline';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '../client/src/models');
const GENERATOR = 'games/surge/scripts/models.ts';

/** The packs as uploaded to the art-source release (pinned: a different file is refused). */
const PACKS = {
  characters: {
    file: 'ultimate_character_pack.zip',
    sha256: '6975138a87bcf05bf2e1c0830125565c19ed7c8e019cf485f7d49a5df4a59b8d',
  },
  toon: { file: 'toon_shooter_kit.zip', sha256: 'db48d78e0c4040609d8c0f6cfa0730343b96bda559f9acc1578c6d9ea9df8d98' },
  survival: { file: 'survival_pack.zip', sha256: '7543e6c3589f4ac700efea438ed8f06f3e1e568f8cd7ab0b3b3f41831dc81e66' },
};

/** The crowd, and who runs in front of it. */
const RUNNERS = ['BlueSoldier_Male', 'Knight_Male'];
/** Up to 880 runners are drawn (eight crowds of 110). */
const RUNNER_TRIANGLES = 300;
/** The pack's characters stand about 3.1 units tall; runners 1.08. */
const RUNNER_SCALE = 0.35;
/** Clip → how many poses of its loop. */
const POSES = { Run: 10, Punch: 6, Victory: 6, Idle: 1 } as const;

const TREES = { Tree_1: 230, Tree_2: 200, Tree_3: 260, Tree_4: 230 } as const;
const CAMP = { Tent: 260, Bonfire_Fire: 200 } as const;

async function main() {
  await simplifierReady;
  const io = new NodeIO();
  const out = new Emitter(OUT);
  const [characters, toon, survival] = [
    await loadPack(PACKS.characters),
    await loadPack(PACKS.toon),
    await loadPack(PACKS.survival),
  ];

  const runners: PackEntry[] = [];
  const looks: { file: string; triangles: number; colors: Record<string, Rgb>; first: number }[] = [];
  const clips: Record<string, { at: number; count: number }> = {};
  for (const file of RUNNERS) {
    const doc = await readGltf(io, entry(characters, `/${file}.gltf`));
    const ch = character(doc, { triangles: RUNNER_TRIANGLES, keepClips: Object.keys(POSES), error: 0.06 });
    looks.push({ file, triangles: ch.triangles, colors: ch.colors, first: runners.length });
    let at = 0;
    for (const [clip, count] of Object.entries(POSES)) {
      clips[clip] = { at, count };
      at += count;
      posedSoups(doc, loopPoses(doc, clip, count), { scale: RUNNER_SCALE, grid: 1 / 512 }).forEach((s, i) =>
        runners.push({ name: `${file}:${clip}${i}`, soups: [s] }),
      );
    }
  }
  const size = out.file('runners.glb', await io.writeBinary(modelPack(runners)));
  console.log(`  runners.glb.gz  ${looks.map((l) => `${l.file} ${l.triangles} triangles`).join(', ')}, ${kb(size)}`);

  const scenery: PackEntry[] = [];
  let triangles = 0;
  for (const [name, budget] of Object.entries(TREES)) {
    const m = staticModel(await readGltf(io, entry(toon, `/${name}.gltf`)), {
      triangles: budget,
      bakeTexture: true,
      error: 0.05,
    });
    scenery.push({ name, soups: [m.soup] });
    triangles += triangleCount(m.soup);
  }
  for (const [name, budget] of Object.entries(CAMP)) {
    const s = objSoup(text(entry(survival, `/${name}.obj`)), text(entry(survival, `/${name}.mtl`)), budget);
    let [low, high] = [Infinity, -Infinity];
    for (let i = 1; i < s.positions.length; i += 3) {
      low = Math.min(low, s.positions[i]!);
      high = Math.max(high, s.positions[i]!);
    }
    for (let i = 1; i < s.positions.length; i += 3) s.positions[i]! -= low;
    console.log(`    ${name}: ${triangleCount(s)} triangles, ${(high - low).toFixed(2)} tall`);
    scenery.push({ name, soups: [s] });
    triangles += triangleCount(s);
  }
  const scenerySize = out.file('scenery.glb', await io.writeBinary(modelPack(scenery)));
  console.log(`  scenery.glb.gz  ${scenery.length} models, ${triangles} triangles, ${kb(scenerySize)}`);

  out.meta(
    'meta.gen.ts',
    'MODELS',
    { runners: looks, clips, scenery: Object.fromEntries(scenery.map((s, i) => [s.name, i])) },
    GENERATOR,
  );
  console.log(`wrote ${OUT} (${kb(out.total)} gzipped in all)`);
}

await main();
