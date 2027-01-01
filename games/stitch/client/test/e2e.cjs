/* eslint-disable @typescript-eslint/no-require-imports */
// End-to-end check of Stitched Up through the dev harness (fake Rally host) in a real browser.
//
//   pnpm --filter @rally/game-stitch test:e2e
//
// Starts the Vite dev server (:5211, harness plugin on) unless it is already running, drives Chromium with Playwright
// and asserts: boot → ready() with three bodies; legs dragged on and sewn with two swipes, a goose sewn by itself; a look
// at the next monster; pause and resume; closing the page and carrying on with the same run; a fight with its reasons
// and a limb to copy; the rest of the run to its end card (leaderboard.submit, achievement.unlock, save.put and the slot
// friends read reached the harness); a second player (?name=ben) who meets the first one's monster, who then reads of it;
// exitRequested → save → exit("host"); and ?nohost plays standalone.
// Every page runs the dev-only ?lowfx=1 mode (≤ 15 fps, DPR 1, no MSAA or shadows): CI renders WebGL in software.
// Env: STITCH_URL, E2E_SCREENSHOT=<png path> (default <tmp>/stitch.png), E2E_SLOW=<times slower>.
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../../..');
const STITCH_URL = process.env.STITCH_URL || 'http://localhost:5211/';
const SCREENSHOT = process.env.E2E_SCREENSHOT || path.join(os.tmpdir(), 'stitch.png');

/** E2E_SLOW=12 makes the page so many times slower, like a busy CI runner. */
const SLOW = Number(process.env.E2E_SLOW || 1);

const started = [];

async function isUp(url) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(1000) });
    return true;
  } catch {
    return false;
  }
}

async function ensureServer(name, url, filter) {
  if (await isUp(url)) {
    console.log(`· ${name} already running at ${url}`);
    return;
  }
  console.log(`· starting ${name} (pnpm --filter ${filter} dev)`);
  const child = spawn('pnpm', ['--filter', filter, 'dev'], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  started.push({ name, child });
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`${name} exited early:\n${output}`);
    if (await isUp(url)) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`${name} did not come up at ${url} within 60 s:\n${output}`);
}

function stopServers() {
  for (const { name, child } of started.reverse()) {
    try {
      process.kill(-child.pid, 'SIGTERM');
      console.log(`· stopped ${name}`);
    } catch {
      /* already gone */
    }
  }
}

const probe = (page, expr) => page.evaluate(`window.__stitch.${expr}`);
const local = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), key);

const at = (page, what) => page.evaluate((w) => window.__stitch.touch(w), what);
const mode = (page, wanted) => page.waitForFunction((w) => window.__stitch.mode === w, wanted, { timeout: 30_000 });

/** Until the camera has stopped gliding and the seam (or a thing on a shelf) stays where it is: a slow machine needs
 * seconds for what takes a moment elsewhere. */
const steady = (page, what) =>
  page.evaluate(
    (w) =>
      new Promise((done, fail) => {
        const end = performance.now() + 40_000;
        let [last, calm] = [null, 0];
        const next = () => {
          const k = window.__stitch;
          const p = w === 'seam' ? k.seam() : k.touch(w);
          calm = p && last && Math.hypot(p.x - last.x, p.y - last.y) < 1 ? calm + 1 : 0;
          last = p;
          if (calm >= 8) done();
          else if (performance.now() > end) fail(new Error(`never came to rest: ${JSON.stringify(w)}`));
          else requestAnimationFrame(next);
        };
        next();
      }),
    what,
  );
/** From a shelf onto the monster, as a finger would. */
async function drag(page, from, to) {
  await steady(page, from);
  const a = await at(page, from);
  const b = await at(page, to);
  assert.ok(a && b, `nothing to drag from ${JSON.stringify(from)} to ${JSON.stringify(to)}`);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 6, a.y + ((b.y - a.y) * i) / 6);
  await page.waitForFunction((slot) => window.__stitch.dragging?.snap === slot, to.slot, { timeout: 20_000 });
  await page.mouse.up();
}
/** One swipe of the needle across the seam. */
async function swipe(page, back) {
  await steady(page, 'seam');
  const s = await page.evaluate(() => window.__stitch.seam());
  const k = back ? -1 : 1;
  await page.mouse.move(s.x - s.nx * 45 * k, s.y - s.ny * 45 * k);
  await page.mouse.down();
  for (let i = -4; i <= 4; i++) await page.mouse.move(s.x + s.nx * 11 * i * k, s.y + s.ny * 11 * i * k);
  await page.mouse.up();
}
const run = (page) => page.evaluate(() => window.__stitch.run);
/** Sew with sense, fight, and take the first limb, until the run is over or `fights` are done. */
const playOn = (page, fights) =>
  page.evaluate((n) => {
    const k = window.__stitch;
    for (let i = 0; i < n && k.mode === 'bench'; i++) {
      for (let j = 0; j < 12 && k.think(); j++);
      k.startFight();
      k.skip();
      if (document.querySelector('[data-loot]')) k.pickLoot(0);
      else k.onward();
    }
    return k.mode;
  }, fights);

async function main() {
  await ensureServer('stitch dev server', STITCH_URL, '@rally/game-stitch');

  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const errors = [];
    const open = async (query) => {
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      if (SLOW > 1) {
        const session = await context.newCDPSession(page);
        await session.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
      }
      await page.goto(`${STITCH_URL}?lowfx=1${query}`);
      await page.waitForSelector('#loading', { state: 'hidden', timeout: 90_000 });
      // The panel lies over the buttons.
      await page.evaluate(() => {
        const panel = document.getElementById('rally-dev-harness');
        if (panel) panel.style.display = 'none';
      });
      return page;
    };

    // 1. Boot: the fair, three bodies, one fair open.
    let page = await open('&name=ann');
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.startsWith('rally-harness:')) localStorage.removeItem(k);
    });
    await page.close();
    page = await open('&name=ann');
    assert.equal(await probe(page, 'lowfx'), true);
    assert.equal(await page.locator('[data-body]').count(), 3);
    assert.equal(await page.locator('[data-fair]:not([disabled])').count(), 1);
    console.log('✓ boot → ready() → pick a body');

    // 2. Legs onto the bathtub, sewn on with two swipes; then the goose, sewn on by itself.
    await page.click('[data-body="tub"]');
    await mode(page, 'bench');
    assert.equal(await probe(page, 'teaching'), true);
    assert.match(await page.textContent('#strip'), /Legs first/);
    await drag(page, { spare: 0 }, { slot: 'legs' });
    await page.waitForFunction(() => window.__stitch.sewing?.slot === 'legs');
    await swipe(page, false);
    await swipe(page, true);
    await page.waitForFunction(() => window.__stitch.sewing?.made === 2, null, { timeout: 20_000 });
    await page.click('[data-act="done"]');
    await page.waitForFunction(() => !window.__stitch.sewing);
    assert.match(await page.textContent('#strip'), /goose/);
    await drag(page, { spare: 0 }, { slot: 'topL' });
    await page.click('[data-act="done"]');
    assert.deepEqual(
      (await run(page)).parts.map((p) => [p.id, p.slot, p.stitches]),
      [
        ['chicken', 'legs', 2],
        ['goose', 'topL', 2],
      ],
    );
    console.log('✓ legs and a goose dragged on; two swipes sew, or "Sew it for me"');

    // 3. The card shows the other one in the ring; pausing stops everything.
    await page.click('#foe');
    await page.waitForFunction(() => document.getElementById('strip').hidden);
    await page.waitForFunction(() => !document.getElementById('strip').hidden, null, { timeout: 90_000 });
    await page.evaluate(() =>
      window.__rally.recv(
        JSON.stringify({ v: 1, nonce: window.__rally.nonce, id: 'x', kind: 'evt', method: 'pause', params: {} }),
      ),
    );
    await page.waitForSelector('#paused:not([hidden])');
    await page.evaluate(() =>
      window.__rally.recv(
        JSON.stringify({ v: 1, nonce: window.__rally.nonce, id: 'y', kind: 'evt', method: 'resume', params: {} }),
      ),
    );
    await page.waitForSelector('#paused', { state: 'hidden' });
    console.log('✓ a look at the next one; pause and resume');

    // 4. Leaving in the middle of it: the run is still there.
    await page.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem('rally-harness:save:stitch:progress') || 'null')?.data?.run?.parts.length === 2,
      null,
      { timeout: 20_000 },
    );
    await page.close();
    page = await open('&name=ann');
    assert.match(await page.textContent('[data-act="carry-on"]'), /Fight 1 of 7/);
    await page.click('[data-act="carry-on"]');
    await mode(page, 'bench');
    assert.equal((await run(page)).parts.length, 2);
    await page.waitForTimeout(600);
    await page.screenshot({ path: SCREENSHOT.replace(/\.png$/, '-bench.png') });
    console.log('✓ closed and opened again → carry on with the same monster');

    // 5. A fight, seen for a moment; the result says why.
    await page.click('[data-act="fight"]');
    await mode(page, 'fight');
    await page.evaluate(() => window.__stitch.seek(4));
    assert.ok((await page.locator('#seams i').count()) >= 4);
    await page.screenshot({ path: SCREENSHOT });
    await page.evaluate(() => window.__stitch.skip());
    await mode(page, 'result');
    assert.ok((await page.locator('#sheet li').count()) >= 1);
    const won = await probe(page, 'fight.won');
    const heading = won ? /You won/ : /Beaten/;
    assert.match(await page.textContent('#sheet h2'), heading);
    // It can be beaten without anything coming off: then there is nothing to copy.
    const limb = (await page.locator('[data-loot]').count()) > 0;
    await page.click(limb ? '[data-loot="0"]' : '[data-act="onward"]');
    await mode(page, 'bench');
    assert.equal((await run(page)).round, 2);
    console.log(`✓ the first fight ${won ? 'won' : 'lost'}${limb ? ', a limb copied' : ''}, with the reasons`);

    // 6. The rest of the run, to its end: points, achievements, the save, and what friends may read.
    assert.equal(await playOn(page, 7), 'end');
    await page.waitForFunction(() => /among your friends/.test(document.getElementById('sheet').textContent), null, {
      timeout: 20_000,
    });
    const saved = await probe(page, 'save');
    assert.deepEqual([saved.runs, saved.run], [1, null]);
    const board = await local(page, 'rally-harness:board:stitch:points');
    assert.equal(board.find((e) => e.userId === 'dev-ann')?.score ?? 0, saved.points);
    const achievements = await local(page, 'rally-harness:ach:stitch:dev-ann');
    assert.ok(achievements.includes('first_win'), `achievements ${JSON.stringify(achievements)}`);
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('rally-harness:friends:stitch:friends-monsters') || '[]').length === 1,
      null,
      { timeout: 40_000 },
    );
    await page.screenshot({ path: SCREENSHOT.replace(/\.png$/, '-end.png') });
    console.log(`✓ the run: ${saved.best[0]} wins, ${saved.points} points, achievements [${achievements.join(', ')}]`);
    await page.close();

    // 7. Ben meets Ann's monster in his second fight.
    const ben = await open('&name=ben');
    await ben.waitForFunction(() => window.__stitch.friends.length === 1, null, { timeout: 20_000 });
    assert.match(await ben.textContent('#sheet'), /ann has a monster at the fair/);
    await ben.evaluate(() => window.__stitch.begin('pumpkin', 11, 0));
    const foes = (await run(ben)).foes;
    assert.deepEqual([foes[1].kind, foes[1].name], ['friend', 'ann']);
    await playOn(ben, 2);
    await ben.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem('rally-harness:friends:stitch:friends-monsters') || '[]').find(
          (e) => e.username === 'ben',
        )?.data.m.length === 1,
      null,
      { timeout: 60_000 },
    );
    await ben.close();
    console.log('✓ ben fights the monster ann left at the fair');

    // 8. And Ann hears of it.
    const ann = await open('&name=ann');
    await ann.waitForSelector('#sheet .news li', { timeout: 20_000 });
    console.log(`✓ ann reads: "${await ann.textContent('#sheet .news li')}"`);
    await ann.screenshot({ path: SCREENSHOT.replace(/\.png$/, '-news.png') });

    // 9. exitRequested → the game saves and calls exit("host").
    await ann.evaluate(() => (document.getElementById('rally-dev-harness').style.display = ''));
    await ann.evaluate(() =>
      window.__rally.recv(
        JSON.stringify({
          v: 1,
          nonce: window.__rally.nonce,
          id: 'z',
          kind: 'evt',
          method: 'exitRequested',
          params: {},
        }),
      ),
    );
    await ann.waitForSelector('#rally-dev-harness >> [data-role="exit-overlay"]', { timeout: 15_000 });
    assert.match(await ann.textContent('#rally-dev-harness >> [data-role="exit-overlay"]'), /game exited \(host\)/);
    console.log('✓ exitRequested → exit() → overlay');
    await ann.close();

    // 10. Standalone (?nohost): boots without the bridge and starts a run.
    const alone = await open('&nohost');
    assert.equal(await alone.evaluate(() => typeof window.__rally), 'undefined');
    await alone.click('[data-body="chair"]');
    await mode(alone, 'bench');
    console.log('✓ ?nohost → a run starts');

    const unexpected = errors.filter((e) => !/WebGPU|GPU stall|favicon|404/i.test(e));
    assert.deepEqual(unexpected, [], 'no page errors');
    console.log('\nPASS stitch e2e');
  } finally {
    await browser.close();
  }
}

main()
  .then(() => {
    stopServers();
    process.exit(0);
  })
  .catch((err) => {
    console.error('\nFAIL stitch e2e:', err);
    stopServers();
    process.exit(1);
  });
