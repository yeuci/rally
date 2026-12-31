/**
 * Store art for Last King, rendered by the game itself (the real PlayCanvas scene, rules, bots and HUD):
 *
 *   pnpm --filter @rally/game-lastking art      (needs Chromium + Playwright, found through NODE_PATH as in the e2e)
 *
 * Starts the Vite dev server (:5199) unless it is already up, plays seeded matches in headless Chromium through the
 * dev-only `window.__lastking` probe (`skip` runs the fixed-step sim ahead, so the same picture comes out every time),
 * holds the sim at the moment wanted and writes WebP files to games/lastking/art/ (paths as in game.json):
 *
 *   icon.webp     1024×1024  a king under a gate that is about to go, no HUD
 *   cover.webp    1920×1080  the gates and the kings, lava on its way down, no HUD
 *   feature.webp  1200×1500  the phone dashboard's tall hero: the whole contraption, no HUD
 *   shot-1.webp   1170×2532  your turn, a chamber chosen (iPhone portrait, 390×844 @3×)
 *   shot-2.webp   1170×2532  a king roasted
 *   shot-3.webp   1170×2532  the results
 *
 * WebP is encoded by Chromium (canvas.toBlob), stepping the quality down until a file fits its budget (icon, cover
 * and feature ≤ 400 KB, screenshots ≤ 500 KB). Env: LASTKING_URL (default http://localhost:5199/),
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
const GAME_URL = (process.env.LASTKING_URL || 'http://localhost:5199/').replace(/\/?$/, '/');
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
  /** Set the scene up through the probe; resolves once it is held where the picture should be. */
  stage(page: Page): Promise<void>;
}

const PHONE = { viewport: { width: 390, height: 844 }, dpr: 3, width: 1170, height: 2532, maxBytes: 500 * KB };

/** Start a seeded match and play it on until `until` (an expression over the probe `k` and its sim `s`) holds. */
async function playUntil(page: Page, seats: string[], seed: number, until: string) {
  const ok = await page.evaluate(
    `(() => {
      const k = window.__lastking;
      k.start(${JSON.stringify(seats)}, ${seed});
      k.hold(true);
      for (let i = 0; i < 9000; i++) {
        const s = k.sim;
        if (${until}) return true;
        if (s.finished) return false;
        k.skip(1 / 60);
      }
      return false;
    })()`,
  );
  if (!ok) throw new Error(`never reached: ${until}`);
}
const view = (page: Page, v: { zoom: number; dx?: number; dy?: number }) =>
  page.evaluate(`window.__lastking.artView(${JSON.stringify(v)})`);
/** Lava falling past the gates' chambers into a vault. */
const POURING = `s.phase === 'flow' && s.players.some((p) => p.alive && s.board.gateOpen[p.index] &&
  s.board.gateLoad(p.index).lava > 14)`;

const SHOTS: Shot[] = [
  {
    name: 'icon',
    file: 'icon.webp',
    width: 1024,
    height: 1024,
    maxBytes: 400 * KB,
    viewport: { width: 512, height: 512 },
    dpr: 2,
    hud: false,
    async stage(page) {
      await playUntil(
        page,
        ['easy', 'easy', 'easy'],
        7,
        `s.board.gateLoad(1).lava > 18 && s.strain(1) > 0.6 && s.players[1].alive`,
      );
      await view(page, { zoom: 5.4, dx: 0, dy: -21.6 });
    },
  },
  {
    name: 'cover',
    file: 'cover.webp',
    width: 1920,
    height: 1080,
    maxBytes: 400 * KB,
    viewport: { width: 960, height: 540 },
    dpr: 2,
    hud: false,
    async stage(page) {
      await playUntil(page, ['easy', 'easy', 'normal', 'easy', 'normal', 'easy'], 2, `s.pulls > 8 && ${POURING}`);
      await view(page, { zoom: 2.5, dy: -14.5 });
    },
  },
  {
    name: 'feature',
    file: 'feature.webp',
    width: 1200,
    height: 1500,
    maxBytes: 400 * KB,
    viewport: { width: 600, height: 750 },
    dpr: 2,
    hud: false,
    async stage(page) {
      await playUntil(page, ['easy', 'easy', 'normal', 'easy'], 3, `s.pulls > 4 && ${POURING}`);
      await view(page, { zoom: 1.45, dy: -6 });
    },
  },
  {
    name: 'turn',
    file: 'shot-1.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await playUntil(page, ['human', 'normal', 'normal', 'easy'], 2, `s.pulls >= 5 && s.humanAiming`);
      const at = (await page.evaluate(
        `(() => { const k = window.__lastking; return k.where(k.sim.pins.find((p) => !p.pulled && p.content === 'lava').id); })()`,
      )) as { x: number; y: number };
      await page.evaluate(
        `for (const t of ['pointerdown', 'pointerup']) document.getElementById('stage').dispatchEvent(
          new PointerEvent(t, { clientX: ${at.x}, clientY: ${at.y}, pointerId: 1, isPrimary: true, bubbles: true }))`,
      );
    },
  },
  {
    name: 'roasted',
    file: 'shot-2.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await playUntil(
        page,
        ['human', 'normal', 'normal', 'easy', 'normal'],
        7,
        `s.players.slice(1).some((p) => !p.alive)`,
      );
      await page.addStyleTag({ content: '#big { opacity: 1 !important; transform: none !important; }' });
    },
  },
  {
    name: 'over',
    file: 'shot-3.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      // You on the timer's picks: the first seed where that wins.
      await page.evaluate(`(() => {
        const k = window.__lastking;
        for (let seed = 16; seed < 60; seed++) {
          k.start(['human', 'normal', 'easy', 'easy'], seed);
          k.hold(true);
          for (let i = 0; i < 400 && !k.sim.finished; i++) k.skip(1);
          if (k.sim.winner === 0 && k.sim.players[0].gold > 20) return;
        }
      })()`);
      await page.waitForSelector('#over:not([hidden])', { timeout: 30_000 });
      // The dev harness' leaderboard is fake (only this run on it): leave the rank out of the picture.
      await page.addStyleTag({ content: '#over-board { visibility: hidden !important; }' });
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
    console.log(`· Last King dev server already running at ${GAME_URL}`);
    return null;
  }
  console.log('· starting the Last King dev server (pnpm --filter @rally/game-lastking dev)');
  const child = spawn('pnpm', ['--filter', '@rally/game-lastking', 'dev'], {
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
    // Through the dev harness (a fake host: leaderboards, saves), as the app would run it.
    await page.goto(GAME_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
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
    // The save (the seats) loads after the first frame.
    await page.waitForTimeout(500);
    await shot.stage(page);
    if (!shot.hud) await page.addStyleTag({ content: '#hud { display: none !important; }' });
    await page.evaluate('document.fonts.ready');
    // Particles fill in (steam, glow); CSS transitions settle.
    await page.waitForTimeout(2500);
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
