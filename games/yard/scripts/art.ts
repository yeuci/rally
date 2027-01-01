/**
 * Store art for Not in My Yard, rendered by the game itself (the real PlayCanvas scene, rules, bots and HUD):
 *
 *   pnpm --filter @rally/game-yard art      (needs Chromium + Playwright, found through NODE_PATH as in the e2e)
 *
 * Starts the Vite dev server (:5212) unless it is already up, plays seeded matches in headless Chromium without a game
 * server (`?nohost&art=1`, client/src/local.ts), holds the match at the moment wanted and writes WebP files to
 * games/yard/art/ (paths as in game.json): icon, cover and feature without the HUD, three phone screenshots with it.
 *
 * WebP is encoded by Chromium (canvas.toBlob), stepping the quality down until a file fits its budget (icon, cover
 * and feature ≤ 400 KB, screenshots ≤ 500 KB). Env: YARD_URL (default http://localhost:5212/),
 * ART_ONLY=icon,cover,… for a subset.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const OUT = resolve(HERE, '../art');
const GAME_URL = (process.env.YARD_URL || 'http://localhost:5212/').replace(/\/?$/, '/');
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
const NAMES = ['You', 'Biscuit', 'Pickle', 'Waffles', 'Noodle', 'Turnip'];

interface Moment {
  /** Look from here to there; without it, the game's own camera. */
  view?: { from: [number, number, number]; to: [number, number, number]; fov?: number };
  /** Seen from the middle of the street instead of from where our plough is. */
  street?: boolean;
  players?: number;
  /** Seconds of the match that go by before the picture is taken. */
  after?: number;
}
/**
 * Play seeds from `from` until `until` holds: over the match `m`, its street `st`, our plough `c` and where it is on
 * screen (`x`, `z`, the way it looks `hx`, `hz`; our own garden is always towards us). Then play that match again, the
 * last seconds before the eyes of the scene, and hold it there.
 */
async function play(
  page: Page,
  from: number,
  until: string,
  { view, after = 0, street = false, players = 4 }: Moment = {},
) {
  const names = JSON.stringify(NAMES.slice(0, players));
  const ok = await page.evaluate(`(() => {
    const k = window.__yard;
    k.hold(true);
    const seen = (st, c, x, z) => {
      const a = (c.garden * Math.PI * 2) / st.ground.gardens;
      return [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];
    };
    for (let seed = ${from}; seed < ${from} + 60; seed++) {
      k.startLocal(${names}, seed);
      const m = k.local.match;
      for (let i = 0; i < 3800 && m.phase !== 'over'; i++) {
        k.local.tick();
        const st = m.street;
        const c = st && st.plough('p0');
        if (!c || m.phase !== 'play') continue;
        const [x, z] = seen(st, c, c.x, c.z);
        const h = (c.head / 1024) * Math.PI * 2;
        const [hx, hz] = seen(st, c, Math.cos(h), Math.sin(h));
        const near = (d) => st.ploughs.filter((o) => Math.hypot(o.x - c.x, o.z - c.z) <= d).length;
        const load = st.load(c);
        // Somebody's snow, half way.
        const air = (q) => q.flying > 500 && st.frame - q.heaveAt > 14 && st.frame - q.heaveAt < 22;
        const cm = m.depths();
        const least = cm[c.garden] === Math.min(...cm);
        if (!(${until})) continue;
        const show = Math.min(i, 240);
        k.startLocal(${names}, seed);
        for (let n = 0; n <= i - show; n++) k.local.tick();
        k.sync();
        k.hold(false);
        k.settle(show / 30 + ${after});
        k.hold(true);
        const view = ${JSON.stringify(view ?? null)};
        if (view) {
          const q = k.local.match.street.plough('p0');
          const at = ${street} ? [0, 0] : seen(st, q, q.x, q.z);
          for (const p of [view.from, view.to]) (p[0] += at[0]), (p[2] += at[1]);
          k.artView(view);
          k.settle(0.02);
        }
        k.draw(true);
        return true;
      }
    }
    return false;
  })()`);
  if (!ok) throw new Error(`never reached: ${until}`);
  await page.waitForFunction('window.__yard.shown', undefined, { timeout: 60_000 });
}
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
      await play(page, 1, `load > 520 && hz > 0.55 && hx > 0.25 && c.v > 1.5 && near(3.4) === 1 && m.timer < 105`, {
        view: { from: [2.5, 2.7, 3.9], to: [0.22, 0.72, 0.3], fov: 32 },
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
      await play(page, 2, `air(c) && hz < 0.2 && z > 3.5 && near(6.5) >= 3 && m.timer < 104`, {
        view: { from: [1.4, 5.2, 7.2], to: [0.2, 0.4, -2.2], fov: 42 },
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
      await play(page, 5, `st.ploughs.some(air) && Math.abs(x) < 4 && z > 2 && m.timer < 100 && m.timer > 50`, {
        street: true,
        view: { from: [0, 15.5, 13.5], to: [0, 0, 0.4], fov: 38 },
      });
    },
  },
  {
    name: 'push',
    file: 'shot-1.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await play(page, 3, `load > 900 && c.v > 1 && least && m.timer < 95 && m.timer > 60 && Math.abs(x) < 5`);
    },
  },
  {
    name: 'heave',
    file: 'shot-2.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await play(page, 11, `air(c) && st.ploughs.some((o) => o !== c && Math.hypot(o.x - c.hx, o.z - c.hz) < 1.6)`);
    },
  },
  {
    name: 'six',
    file: 'shot-3.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await play(page, 4, `m.timer < 33 && m.timer > 20 && st.ploughs.filter((o) => o.v > 1.5).length >= 5 && z > 2`, {
        players: 6,
      });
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
    console.log(`· yard dev server already running at ${GAME_URL}`);
    return null;
  }
  console.log('· starting the yard dev server (pnpm --filter @rally/game-yard dev)');
  const child = spawn('pnpm', ['--filter', '@rally/game-yard', 'dev'], {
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
