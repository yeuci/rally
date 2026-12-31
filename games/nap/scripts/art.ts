/**
 * Store art for Do Not Disturb, rendered by the game itself (the real scene, rules, bots and HUD):
 *
 *   pnpm --filter @rally/game-nap art         (needs Chromium + Playwright, found through NODE_PATH as in the e2e)
 *
 * Starts the Vite dev server (:5203) unless it is already up and opens `?nohost&art=1`, which plays a whole seeded match on the
 * page (client/src/local.ts), no game server needed. Each shot runs the match to a moment, holds it there and writes a
 * WebP file to games/nap/art/ (paths as in game.json):
 *
 *   icon.webp     1024×1024  the cub under its line, bees all around, no text
 *   cover.webp    1920×1080  the same, wide
 *   feature.webp  1200×1500  the phone dashboard's tall hero
 *   shot-1.webp   1170×2532  drawing (iPhone portrait, 390×844 @3×)
 *   shot-2.webp   1170×2532  the swarm
 *   shot-3.webp   1170×2532  the result
 *
 * WebP is encoded by Chromium (canvas.toBlob), stepping the quality down until a file fits its budget (icon, cover
 * and feature ≤ 400 KB, screenshots ≤ 500 KB). Env: NAP_URL (default http://localhost:5203/), ART_ONLY=icon,cover,…
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const OUT = resolve(HERE, '../art');
const GAME_URL = (process.env.NAP_URL || 'http://localhost:5203/').replace(/\/?$/, '/');
const KB = 1024;

// Playwright is not a workspace dependency (see .github/workflows/ci.yml): it is installed globally and found
// through NODE_PATH, which `require` honours and ESM `import` does not.
interface Page {
  goto(url: string, opts: object): Promise<unknown>;
  on(event: string, fn: (arg: { message?: string; type?: () => string; text?: () => string }) => void): void;
  addStyleTag(opts: { content: string }): Promise<unknown>;
  addInitScript(fn: (arg: never) => void, arg?: unknown): Promise<void>;
  waitForSelector(selector: string, opts: object): Promise<unknown>;
  waitForFunction(fn: string, arg: unknown, opts: object): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  evaluate<T>(fn: string | ((arg: never) => T), arg?: unknown): Promise<T>;
  screenshot(opts: object): Promise<Buffer>;
}
interface Context {
  newPage(): Promise<Page>;
  close(): Promise<void>;
}
interface Browser {
  newContext(opts: object): Promise<Context>;
  close(): Promise<void>;
}
const { chromium } = createRequire(import.meta.url)('playwright') as {
  chromium: { launch(opts: object): Promise<Browser> };
};

interface Shot {
  name: string;
  file: string;
  width: number;
  height: number;
  maxBytes: number;
  /** Page size in CSS px and device pixel ratio (the whole page is captured). */
  viewport: { width: number; height: number };
  dpr: number;
  /** Show the HUD (store screenshots) or only the 3D scene. */
  hud: boolean;
  /** Bring the match to the moment through the probe. */
  stage(page: Page): Promise<void>;
}
const PHONE = { viewport: { width: 390, height: 844 }, dpr: 3, width: 1170, height: 2532, maxBytes: 500 * KB };
const NAMES = ['You', 'Biscuit', 'Pickle', 'Waffles', 'Noodle'];

interface Moment {
  /** Only this stage (server/src/stages.ts). */
  stage?: number;
  /** The middle of the picture and its height, in units of the paper, and how far the camera is turned. */
  view?: { x: number; y: number; height: number; turn?: number; tilt?: number };
  /** Share of our line that is on the paper yet. */
  sketch?: number;
}
/** Play seeds from `from` until `until` (over the match `m` and our player `me`) holds in one, and hold it there. */
async function play(page: Page, from: number, until: string, { stage = -1, view, sketch = 1 }: Moment = {}) {
  const ok = await page.evaluate(`(() => {
    const k = window.__nap;
    k.hold(true);
    for (let seed = ${from}; seed < ${from} + 80; seed++) {
      k.startLocal(${JSON.stringify(NAMES)}, seed, { stage: ${stage} });
      const m = k.local.match;
      const me = m.players.get('p0');
      const others = () => [...m.players.values()].filter((p) => p !== me);
      const bees = (d) => me.board.bees.filter((b) => Math.hypot(b.x - m.stage.sleeper.x, b.y - m.stage.sleeper.y) < d);
      for (let i = 0; i < 9000 && m.match < 2; i++) {
        k.local.tick();
        if (!(${until})) continue;
        k.sketch(${sketch});
        const view = ${JSON.stringify(view ?? null)};
        if (view) k.artView(view);
        k.settle(0.4);
        return true;
      }
    }
    return false;
  })()`);
  if (!ok) throw new Error(`never reached: ${until}`);
}
const SWARM = `m.phase === 'swarm' && !m.mirror && me.woke < 0 && me.line.length > 24 && bees(1.9).length >= 8`;
const BIG = { dpr: 2, maxBytes: 400 * KB, hud: false };

const SHOTS: Shot[] = [
  {
    ...BIG,
    name: 'icon',
    file: 'icon.webp',
    width: 1024,
    height: 1024,
    viewport: { width: 512, height: 512 },
    async stage(page) {
      await play(page, 1, `${SWARM} && m.timer < 5`, {
        stage: 0,
        view: { x: 0.05, y: 2.2, height: 4.7, turn: 9, tilt: 5 },
      });
    },
  },
  {
    ...BIG,
    name: 'cover',
    file: 'cover.webp',
    width: 1920,
    height: 1080,
    viewport: { width: 960, height: 540 },
    async stage(page) {
      await play(page, 1, `${SWARM} && m.timer < 6`, {
        stage: 5,
        view: { x: 0, y: 3.5, height: 6.6, turn: 12, tilt: 6 },
      });
    },
  },
  {
    ...BIG,
    name: 'feature',
    file: 'feature.webp',
    width: 1200,
    height: 1500,
    viewport: { width: 600, height: 750 },
    async stage(page) {
      await play(page, 1, `${SWARM} && m.timer < 6`, {
        stage: 8,
        view: { x: 0, y: 6.4, height: 9.2, turn: 10, tilt: 5 },
      });
    },
  },
  {
    name: 'draw',
    file: 'shot-1.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await play(
        page,
        2,
        `m.phase === 'draw' && m.round === 2 && m.timer < 9 && me.line.length > 24 && !m.mirror && me.points > 90`,
        { stage: 5, sketch: 0.27 },
      );
      // The bot was done long ago; the picture shows the moment before.
      await page.evaluate(`document.querySelectorAll('#banner').forEach((e) => e.remove())`);
    },
  },
  {
    name: 'swarm',
    file: 'shot-2.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await play(page, 1, `${SWARM} && m.round === 4 && m.timer < 5 && others().some((p) => p.woke > 0)`);
      await page.evaluate(`document.querySelectorAll('#banner').forEach((e) => e.remove())`);
    },
  },
  {
    name: 'over',
    file: 'shot-3.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await play(page, 1, `m.phase === 'over' && m.winner === 'p0' && me.woke < 0`);
      // No server here to save anything.
      await page.addStyleTag({ content: '.result { display: none !important; }' });
    },
  },
];

async function isUp(url: string) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(1000) });
    return true;
  } catch {
    return false;
  }
}

async function ensureDevServer(): Promise<ChildProcess | null> {
  if (await isUp(GAME_URL)) {
    console.log(`· nap dev server already running at ${GAME_URL}`);
    return null;
  }
  console.log('· starting the nap dev server (pnpm --filter @rally/game-nap dev)');
  const child = spawn('pnpm', ['--filter', '@rally/game-nap', 'dev'], {
    cwd: ROOT,
    env: { ...process.env, VITE_NO_HMR: '1' },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout?.on('data', (d) => (output += d));
  child.stderr?.on('data', (d) => (output += d));
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`the dev server exited early:\n${output}`);
    if (await isUp(GAME_URL)) return child;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`the dev server did not come up at ${GAME_URL} within 60 s:\n${output}`);
}

/** Resize a PNG to `width × height` and encode it as WebP within `maxBytes`, in a blank Chromium page. */
async function encodeWebp(encoder: Page, png: Buffer, shot: Shot) {
  const encoded = await encoder.evaluate(
    async ({ src, width, height, maxBytes }: { src: string; width: number; height: number; maxBytes: number }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, width, height);
      let last = { b64: '', quality: 0, bytes: Infinity };
      for (const quality of [0.92, 0.88, 0.84, 0.8, 0.75, 0.7, 0.65, 0.6, 0.5]) {
        const blob = await new Promise<Blob>((res, rej) =>
          canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/webp', quality),
        );
        if (blob.type !== 'image/webp') throw new Error(`this Chromium cannot encode WebP (${blob.type})`);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        last = { b64: btoa(bin), quality, bytes: bytes.length };
        if (bytes.length <= maxBytes) break;
      }
      return { ...last, source: { width: img.naturalWidth, height: img.naturalHeight } };
    },
    {
      src: `data:image/png;base64,${png.toString('base64')}`,
      width: shot.width,
      height: shot.height,
      maxBytes: shot.maxBytes,
    } as never,
  );
  if (encoded.bytes > shot.maxBytes) {
    throw new Error(`${shot.file}: ${Math.round(encoded.bytes / KB)} KB even at quality ${encoded.quality}`);
  }
  return { data: Buffer.from(encoded.b64, 'base64'), quality: encoded.quality, source: encoded.source };
}

/** WebP canvas size from the VP8X / VP8 / VP8L header (what publish-game reads too). */
function webpSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const b = buf.readUInt32LE(21);
    return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
  }
  return null;
}

async function capture(browser: Browser, encoder: Page, shot: Shot) {
  const firstRender = !existsSync(join(OUT, 'cover.webp'));
  const context = await browser.newContext({ viewport: shot.viewport, deviceScaleFactor: shot.dpr });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message ?? String(e)));
    page.on('console', (m) => {
      if (m.type?.() === 'error') errors.push(m.text?.() ?? '');
    });
    // `?nohost&art=1`: a whole match on the page itself, no game server.
    await page.goto(`${GAME_URL}?nohost&art=1`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    // The dev harness' panel is not part of the game. Inter stands in for the phone's rounded system font when the
    // machine has it.
    await page.addStyleTag({
      content:
        '#rally-dev-harness, [data-rally-dev-harness], #rally-harness-menu { display: none !important; }\n' +
        // Its menu button is not in the picture either: no gap kept for it in the HUD.
        ':root { --rally-menu-inset: 0px !important; }\n' +
        "body { font-family: ui-rounded, 'SF Pro Rounded', 'Inter', system-ui, sans-serif !important; }",
    });
    await page.waitForSelector('#loading', { state: 'hidden', timeout: 90_000 });
    await shot.stage(page);
    if (!shot.hud) {
      await page.addStyleTag({ content: '#hud { display: none !important; }' });
    }
    await page.evaluate('document.fonts.ready');
    // Particles fill in (steam, glow); CSS transitions settle.
    await page.waitForTimeout(1200);
    // The harness shows the game's cover from art/: missing (404) until this script has written it.
    const unexpected = errors.filter((e) => !(firstRender && /404/.test(e)));
    if (unexpected.length) throw new Error(`${shot.name}: page errors:\n  ${unexpected.join('\n  ')}`);
    const png = await page.screenshot({ type: 'png', scale: 'device', timeout: 120_000 });
    return encodeWebp(encoder, png, shot);
  } finally {
    await context.close();
  }
}

async function main() {
  const only = process.env.ART_ONLY?.split(',').map((s) => s.trim());
  const shots = only ? SHOTS.filter((s) => only.includes(s.name) || only.includes(s.file)) : SHOTS;
  mkdirSync(OUT, { recursive: true });
  const server = await ensureDevServer();
  // Software WebGL, as in the e2e: needs no GPU.
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const encoderContext = await browser.newContext({});
    const encoder = await encoderContext.newPage();
    for (const shot of shots) {
      const { data, quality, source } = await capture(browser, encoder, shot);
      const size = webpSize(data);
      if (!size || size.width !== shot.width || size.height !== shot.height) {
        throw new Error(`${shot.file}: encoded as ${JSON.stringify(size)}, expected ${shot.width}×${shot.height}`);
      }
      const file = join(OUT, shot.file);
      writeFileSync(file, data);
      console.log(
        `✓ ${relative(ROOT, file)}  ${size.width}×${size.height}  ${(data.length / KB).toFixed(0)} KB  ` +
          `(webp q${Math.round(quality * 100)}, from ${source.width}×${source.height})`,
      );
    }
  } finally {
    await browser.close();
    if (server?.pid) {
      try {
        process.kill(-server.pid, 'SIGTERM');
      } catch {
        /* already gone */
      }
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
