/**
 * Store art for Unlink, rendered by the game itself (the real PlayCanvas scene, rules and HUD):
 *
 *   pnpm --filter @rally/game-rings art      (needs Chromium + Playwright, found through NODE_PATH as in the e2e)
 *
 * Starts the Vite dev server (:5204) unless it is already up, sets puzzles up in headless Chromium through the dev-only
 * `window.__rings` probe and writes WebP files to games/rings/art/ (paths as in game.json):
 *
 *   icon.webp     1024×1024  three linked rings from close by, no HUD
 *   cover.webp    1920×1080  a wide tangle, seen at an angle, no HUD
 *   feature.webp  1200×1500  the phone dashboard's tall hero: a tall tangle at an angle, no HUD
 *   shot-1.webp   1170×2532  a Sunday puzzle, a ring chosen (iPhone portrait, 390×844 @3×)
 *   shot-2.webp   1170×2532  rings slipping off
 *   shot-3.webp   1170×2532  the results, with friends made up for the picture
 *
 * WebP is encoded by Chromium (canvas.toBlob), stepping the quality down until a file fits its budget (icon, cover
 * and feature ≤ 400 KB, screenshots ≤ 500 KB). Env: RINGS_URL (default http://localhost:5204/),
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
const GAME_URL = (process.env.RINGS_URL || 'http://localhost:5204/').replace(/\/?$/, '/');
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

const run = (page: Page, script: string) => page.evaluate(`(() => { const g = window.__rings; ${script} })()`);
/** Rings as in client/src/puzzles.ts, without a solution: only to look at. */
const show = (page: Page, rings: string, view: object) =>
  run(page, `g.lay('${rings}'); g.artView(${JSON.stringify(view)});`);
/** Open puzzle no. `no`, whatever today is. */
const openDay = async (page: Page, no: number) => {
  await run(page, `g.travel(${no} - g.today); document.getElementById('play').click();`);
  await page.waitForFunction(`window.__rings.mode === 'daily'`, null, { timeout: 10_000 });
};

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
    stage: (page) => show(page, '001104017', { zoom: 1.28, pitch: -7, yaw: 7 }).then(() => undefined),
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
    stage: (page) =>
      show(page, '00a10420630840060701321731141b51661002512822a322529624', { zoom: 1.24, pitch: -10, yaw: 8 }).then(
        () => undefined,
      ),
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
    stage: (page) =>
      show(page, '10620001211921a02b12522303113804714a244', { zoom: 1.2, pitch: -9, yaw: 8 }).then(() => undefined),
  },
  {
    name: 'play',
    file: 'shot-1.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await openDay(page, 7);
      await run(
        page,
        `g.turn(g.solution[0].ring, g.solution[0].dir);
        const left = g.puzzle.on.flatMap((on, i) => (on ? [i] : []));
        const at = g.at(left.sort((a, b) => g.puzzle.neighbours(b).length - g.puzzle.neighbours(a).length)[0]);
        for (const t of ['pointerdown', 'pointerup']) document.getElementById('stage').dispatchEvent(
          new PointerEvent(t, { clientX: at.x, clientY: at.y, pointerId: 1, isPrimary: true, bubbles: true }));`,
      );
    },
  },
  {
    name: 'off',
    file: 'shot-2.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await openDay(page, 6);
      // The move that frees most, stopped with the rings in the air.
      await run(
        page,
        `const count = g.solution.map((m) => { const was = g.puzzle.left; g.turn(m.ring, m.dir); return was - g.puzzle.left; });
        const best = count.indexOf(Math.max(...count.slice(0, -1)));
        g.puzzle.reset(); g.puzzle.moves = 0; g.table();
        g.solution.slice(0, best).forEach((m) => g.turn(m.ring, m.dir));
        g.skip(3);
        const m = g.solution[best]; g.turn(m.ring, m.dir);
        g.skip(0.42); g.freeze(true);`,
      );
    },
  },
  {
    name: 'results',
    file: 'shot-3.webp',
    ...PHONE,
    hud: true,
    async stage(page) {
      await openDay(page, 4);
      await page.evaluate(`localStorage.setItem('rally-harness:board:rings:daily', JSON.stringify(
        [['ada', 'mossy', 995], ['linus', 'pixelpat', 957], ['ken', 'juno', 903], ['dennis', 'tofu', 871]]
          .map(([id, username, score], at) => ({ userId: 'bot-' + id, username, score, at }))))`);
      await run(
        page,
        `g.seconds = 84; const m = g.solution[0]; g.turn(m.ring, -m.dir); g.turn(m.ring, m.dir);
        g.solution.forEach((s) => g.turn(s.ring, s.dir));`,
      );
      await page.waitForSelector('#done:not([hidden])', { timeout: 30_000 });
      // Behind the card, a puzzle still to do.
      await run(page, `g.lay(g.daily(5));`);
      await page.addStyleTag({
        content:
          '#unlocked { display: none !important; } .me em { font-size: 0; } .me em::after { content: "you"; font-size: 16px; }',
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
    console.log(`· Unlink dev server already running at ${GAME_URL}`);
    return null;
  }
  console.log('· starting the Unlink dev server (pnpm --filter @rally/game-rings dev)');
  const child = spawn('pnpm', ['--filter', '@rally/game-rings', 'dev'], {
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
    await page.waitForSelector('#menu:not([hidden])', { timeout: 30_000 });
    await shot.stage(page);
    if (!shot.hud) await page.addStyleTag({ content: '#hud { display: none !important; }' });
    await page.evaluate('document.fonts.ready');
    // CSS transitions settle.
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
