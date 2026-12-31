/**
 * Store art for Hold the Keep, rendered by the game itself (the real scene, rules, bots and HUD):
 *
 *   pnpm --filter @rally/game-keep art         (needs Chromium + Playwright, found through NODE_PATH as in the e2e)
 *
 * Starts the Vite dev server (:5202) unless it is already up and opens `?nohost&art=1`, which plays a whole seeded night on the
 * page (client/src/local.ts), no game server needed. Each shot runs the night to a moment, holds it there and writes a
 * WebP file to games/keep/art/ (paths as in game.json):
 *
 *   icon.webp     1024×1024  a hero before the keep with a horde coming, no text
 *   cover.webp    1920×1080  a wall holding a lane, towers firing
 *   feature.webp  1200×1500  the phone dashboard's tall hero: the field from behind the heroes
 *   shot-1.webp   1170×2532  the first towers (iPhone portrait, 390×844 @3×)
 *   shot-2.webp   1170×2532  a big wave at night
 *   shot-3.webp   1170×2532  dawn
 *
 * WebP is encoded by Chromium (canvas.toBlob), stepping the quality down until a file fits its budget (icon, cover
 * and feature ≤ 400 KB, screenshots ≤ 500 KB). Env: KEEP_URL (default http://localhost:5202/), ART_ONLY=icon,cover,…
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const OUT = resolve(HERE, '../art');
const GAME_URL = (process.env.KEEP_URL || 'http://localhost:5202/').replace(/\/?$/, '/');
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
const NAMES = ['You', 'Biscuit', 'Pickle', 'Waffles'];

interface Moment {
  names?: number;
  /** Fixed camera, in world coordinates [across, up, −away]. */
  cam?: { pos: number[]; at: number[]; fov: number };
  /** Stand our hero here, looking that way (radians). */
  me?: { x: number; y: number; dir: number };
  /** In the light of the first wave, everything at full strength (no bars). */
  dusk?: boolean;
}
/** Play seeds from `from` until `until` (over the night `m` and our hero `me`) holds in one, and hold it there. */
async function play(page: Page, from: number, until: string, { names = 4, cam, me, dusk = false }: Moment = {}) {
  const ok = await page.evaluate(`(() => {
    const k = window.__keep;
    k.hold(true);
    for (let seed = ${from}; seed < ${from} + 40; seed++) {
      k.startLocal(${JSON.stringify(NAMES)}.slice(0, ${names}), seed);
      const m = k.local.match;
      const me = m.heroes.get('p0');
      const built = (kind) => m.pads.filter((p) => p.kind === kind && p.level > 0);
      const between = (lo, hi) => [...m.enemies.values()].filter((e) => e.y > lo && e.y < hi).length;
      for (let i = 0; i < 18000 && m.match < 2; i++) {
        k.local.tick();
        if (!(${until})) continue;
        // The scene catches up, then walks along for a moment: everyone faces the way they go, and arrows are flying.
        k.settle(3);
        for (let t = 0; t < 10; t++) {
          k.local.tick();
          k.settle(1 / 30);
        }
        const place = ${JSON.stringify(me ?? null)};
        if (place) Object.assign(me, place, { vx: 0, vy: 0 });
        const cam = ${JSON.stringify(cam ?? null)};
        if (cam) k.artCamera(cam);
        if (${dusk}) {
          m.wave = 1;
          for (const e of m.enemies.values()) e.hp = e.maxHp;
          for (const p of m.pads) if (p.kind === 'wall' && p.level) p.hp = [140, 320, 650][p.level - 1];
        }
        k.settle(${dusk} ? 5 : 0.05);
        return true;
      }
    }
    return false;
  })()`);
  if (!ok) throw new Error(`never reached: ${until}`);
}
const up = `m.phase === 'wave' && me.downFor === 0`;
const BIG = { viewport: { width: 512, height: 512 }, dpr: 2, maxBytes: 400 * KB, hud: false };

const SHOTS: Shot[] = [
  {
    ...BIG,
    name: 'icon',
    file: 'icon.webp',
    width: 1024,
    height: 1024,
    async stage(page) {
      await play(page, 1, `${up} && m.wave === 5 && [...m.enemies.values()].some((e) => e.kind === 4 && e.y < 11)`, {
        cam: { pos: [1.5, 3.9, -1.6], at: [-0.1, 1.55, -8], fov: 44 },
        me: { x: 1.75, y: 4.2, dir: 2.5 },
        dusk: true,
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
      await play(page, 1, `${up} && m.wave >= 6 && built('wall').length === 3 && between(6, 13) >= 11`, {
        cam: { pos: [0, 7, 5.5], at: [0, 0.3, -5.6], fov: 44 },
        dusk: true,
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
      await play(page, 4, `${up} && m.wave >= 7 && built('wall').length >= 2 && between(4, 13) >= 10`, {
        cam: { pos: [0, 15, 20], at: [0, 0, -1.5], fov: 48 },
      });
    },
  },
  {
    name: 'towers',
    file: 'shot-1.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await play(
        page,
        1,
        `${up} && m.wave === 2 && between(2, 14) >= 4 && Math.abs(me.x) < 5 && me.y < 7 && me.y > -3`,
        {
          names: 2,
        },
      );
    },
  },
  {
    name: 'night',
    file: 'shot-2.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await play(page, 1, `${up} && m.wave >= 6 && between(0, 12) >= 12 && Math.abs(me.x) < 5 && me.y > 0 && me.y < 7`);
    },
  },
  {
    name: 'dawn',
    file: 'shot-3.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await play(page, 1, `m.phase === 'over' && m.won`, { names: 3 });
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
    console.log(`· keep dev server already running at ${GAME_URL}`);
    return null;
  }
  console.log('· starting the keep dev server (pnpm --filter @rally/game-keep dev)');
  const child = spawn('pnpm', ['--filter', '@rally/game-keep', 'dev'], {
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
    // `?nohost&art=1`: a whole night on the page itself, no game server.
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
      await page.addStyleTag({ content: '#hud, #labels { display: none !important; }' });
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
