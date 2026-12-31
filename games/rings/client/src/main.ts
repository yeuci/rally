import {
  applySafeAreaVars,
  bindSettings,
  createApp,
  createAudio,
  createBootProgress,
  createFrameMetrics,
  createInput,
  createLifecycle,
  createSave,
  createSolo,
  effectsVolume,
  graphicsPreset,
  jsHeapMb,
  rememberGraphics,
  rememberedGraphics,
  round,
  safeArea,
} from '@rally/game-kit';
import { rally, type PlayerSettings } from '@rally/sdk';
import {
  FRESH,
  dailyText,
  finishDay,
  finishLevel,
  isSunday,
  keepDay,
  msToNext,
  openDay,
  parseProgress,
  puzzleNumber,
  sentDay,
  streakNow,
  weekday,
  type Progress,
} from './daily.ts';
import { notches, type Spot } from './grip.ts';
import { applyLowFx } from './lowfx.ts';
import { PRACTICE } from './puzzles.ts';
import { Puzzle, decode, type Move } from './rings.ts';
import { createRingScene } from './scene.ts';

const BOARD = 'daily';
const TELEMETRY_MS = 10_000;
/** A ring follows the finger and snaps to the next notch this far (in notches) past the last. */
const SNAP = 0.6;
const PRACTICE_GOAL = 20;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('stage'),
  top: $('top'),
  what: $('what'),
  whatSub: $('what-sub'),
  moves: $('moves'),
  par: $('par'),
  tip: $('tip'),
  controls: $('controls'),
  restart: $<HTMLButtonElement>('restart'),
  left: $<HTMLButtonElement>('left'),
  right: $<HTMLButtonElement>('right'),
  leave: $<HTMLButtonElement>('leave'),
  menu: $('menu'),
  play: $<HTMLButtonElement>('play'),
  playLabel: $('play-label'),
  playSub: $('play-sub'),
  practice: $<HTMLButtonElement>('practice'),
  streak: $('streak'),
  done: $('done'),
  doneTitle: $('done-title'),
  doneSub: $('done-sub'),
  donePoints: $('done-points'),
  board: $('board'),
  tabFriends: $<HTMLButtonElement>('tab-friends'),
  tabGlobal: $<HTMLButtonElement>('tab-global'),
  places: $('places'),
  next: $('next'),
  unlocked: $('unlocked'),
  again: $<HTMLButtonElement>('again'),
  solution: $<HTMLButtonElement>('solution'),
  paused: $('paused'),
  loading: $('loading'),
  loadingBar: $('loading-bar'),
  loadingLabel: $('loading-label'),
  loadingDetail: $('loading-detail'),
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * Dev only: `?lowfx=1` draws at most 15 fps at DPR 1, without clustered lighting, MSAA or shadows (src/lowfx.ts). The
 * Playwright e2e uses it: CI renders WebGL in software on a small runner.
 */
const params = new URLSearchParams(location.search);
const LOWFX = import.meta.env.DEV && params.has('lowfx') && params.get('lowfx') !== '0';
/** Dev only: shifts the calendar (`__rings.travel`), to play other days' puzzles. */
let travelMs = 0;
const now = () => Date.now() + travelMs;

const loader = createBootProgress({
  host: rally,
  veil: { root: ui.loading, bar: ui.loadingBar, label: ui.loadingLabel, detail: ui.loadingDetail },
  stages: [
    { id: 'start', label: 'Starting the game', weight: 2 },
    { id: 'rings', label: 'Linking the rings', weight: 3 },
  ],
});
const bootStart = performance.now();

// --- engine + scene ------------------------------------------------------------------------------
const bootGraphics = graphicsPreset(rememberedGraphics());
const { app, setMaxPixelRatio } = createApp({
  canvas: ui.canvas,
  antialias: bootGraphics.antialias,
  maxPixelRatio: bootGraphics.maxPixelRatio,
  ...(LOWFX ? { maxPixelRatio: 1, antialias: false } : {}),
});
if (LOWFX) applyLowFx(app);
else if (!bootGraphics.clusteredLighting) app.scene.clusteredLightingEnabled = false;
loader.stage('rings');
const scene = createRingScene(app, LOWFX ? { shadows: false } : {});

// --- services --------------------------------------------------------------------------------------
const save = createSave<Progress>(
  rally,
  'progress',
  { ...FRESH },
  {
    debounceMs: 600,
    parse: parseProgress,
    onError: (err) => {
      if (!save.loaded) loadFailed = true;
      console.warn('[rings] save failed', err);
    },
  },
);
let loadFailed = false;
/** What was played before is known. If not, today's puzzle has to wait: a second go would look like the first. */
const known = () => !loadFailed || save.version > 0;
/** Read the save after all: writing nothing on top of a slot that turns out to exist merges with what is in it. */
async function readAgain(): Promise<boolean> {
  if (known()) return true;
  save.update(() => {});
  await save.flush();
  return known();
}
const solo = createSolo(rally, { user: () => rally.context?.user ?? null });
const audio = createAudio();
const metrics = createFrameMetrics(2000);
app.on('frameend', () => metrics.tick());

// --- state -----------------------------------------------------------------------------------------
type Mode = 'menu' | 'daily' | 'practice' | 'solution';
let mode: Mode = 'menu';
let puzzle = new Puzzle(decode(PRACTICE.at(-1)!).rings);
let solution: Move[] = [];
/** The number of the daily puzzle or practice level (from 0) on the table. */
let number = 0;
let seconds = 0;
let chosen: number | null = null;
let doneIn = 0;
let replay: { moves: Move[]; next: number } | null = null;
let readyMs = -1;
let boardToken = 0;

const lifecycle = createLifecycle(rally, app, {
  onPause: () => {
    ui.paused.hidden = false;
    audio.suspend();
    keep();
    void save.flush();
  },
  onResume: () => {
    ui.paused.hidden = true;
    audio.resume();
    metrics.reset();
    void catchUp();
  },
  onExitRequested: async () => {
    clearInterval(telemetryTimer);
    app.timeScale = 0;
    audio.suspend();
    ui.paused.hidden = true;
    keep();
    await save.flush();
  },
  onLowMemory: () => audio.close(),
  pauseWhileMenuOpen: true,
});

const MENU = {
  help: [
    { title: 'Turn a ring', text: 'Drag around a ring, or tap it and use the arrows. Each notch is one move.' },
    { title: 'Linked rings', text: 'The rings it is linked with turn the other way, like gears.' },
    {
      title: 'Line up the gaps',
      text: 'The bar between two rings goes green when a gap is where they cross. A ring with only green bars slips off.',
    },
    {
      title: 'One a day',
      text: 'Everyone gets the same puzzle, new at 00:00 UTC. Your first go counts, and Start over keeps your moves.',
    },
    { title: 'Points', text: '1000 for the fewest moves possible, 40 less for each move more. Time breaks ties.' },
  ],
};
function applySettings(s: PlayerSettings) {
  audio.volume = effectsVolume(s);
  if (LOWFX) return;
  const g = graphicsPreset(s.graphics);
  setMaxPixelRatio(g.maxPixelRatio);
  scene.setShadows(g.shadows);
  if (rally.isHosted) rememberGraphics(s.graphics);
}
const settings = bindSettings(rally, applySettings);

// --- the puzzle on the table --------------------------------------------------------------------------
/** Note where the puzzle of the day stands: it is one go, also when the app closes in the middle. */
function keep() {
  if (mode !== 'daily' || puzzle.solved || save.data.points !== null || save.data.day !== number) return;
  const day = number;
  const go = { state: puzzle.state, moves: puzzle.moves, seconds: Math.floor(seconds) };
  save.update((d) => keepDay(d, day, go));
}

function lay(text: string) {
  const { rings, solution: way } = decode(text);
  puzzle = new Puzzle(rings);
  solution = way;
  seconds = 0;
  doneIn = 0;
  replay = null;
  scene.show(puzzle);
  choose(null);
}

let asking = false;
async function playDaily() {
  if (!known()) {
    if (asking) return;
    asking = true;
    await readAgain();
    asking = false;
    // Unknown still: the menu says so. Otherwise it now says what there is to play.
    if (mode === 'menu') showMenu();
    return;
  }
  const today = puzzleNumber(now());
  number = today;
  if (save.data.day === today && save.data.points !== null) {
    lay(dailyText(today));
    mode = 'menu';
    showDone(true);
    return;
  }
  save.update((d) => openDay(d, today));
  mode = 'daily';
  lay(dailyText(today));
  if (puzzle.restore(save.data.state, save.data.moves)) scene.show(puzzle);
  seconds = save.data.seconds;
  hideCards();
  tip(save.data.solved ? '' : 'Drag around a ring to turn it. The rings it is linked with turn the other way.');
}

/** The first level not yet solved, or after them all the first that can still be done in fewer moves. */
function nextLevel(): number {
  const best = save.data.practice;
  const fresh = PRACTICE.findIndex((_, i) => !best[i]);
  if (fresh >= 0) return fresh;
  const better = PRACTICE.findIndex((t, i) => best[i]! > decode(t).solution.length);
  return better >= 0 ? better : (number + 1) % PRACTICE.length;
}
function playPractice(level = nextLevel()) {
  number = level;
  mode = 'practice';
  lay(PRACTICE[level]!);
  hideCards();
  tip(level === 0 ? 'Drag around a ring to turn it. The other one turns the other way.' : level === 1 ? GREEN : '');
}
const GREEN = 'A bar goes green when a gap is where two rings cross. All its bars green, and a ring slips off.';

function playSolution() {
  boardToken++;
  mode = 'solution';
  puzzle.reset();
  puzzle.moves = 0;
  scene.show(puzzle);
  choose(null);
  replay = { moves: solution, next: 0.7 };
  hideCards();
  tip(`${plural(solution.length, 'move')} is the fewest possible.`);
}

function showMenu() {
  keep();
  boardToken++;
  mode = 'menu';
  choose(null);
  ui.menu.hidden = false;
  ui.done.hidden = true;
  tip('');
  renderMenu();
}
function hideCards() {
  ui.menu.hidden = true;
  ui.done.hidden = true;
}
const tip = (text: string) => (ui.tip.textContent = text);

function renderMenu() {
  const today = puzzleNumber(now());
  const d = save.data;
  const done = d.day === today && d.points !== null;
  const text = (a: HTMLElement, s: string) => a.textContent === s || (a.textContent = s);
  if (!known()) {
    text(ui.playLabel, asking ? 'Loading …' : 'Try again');
    text(ui.playSub, 'Your progress did not load');
    text(ui.streak, '');
    return;
  }
  text(ui.playLabel, done ? 'See the results' : d.day === today && d.moves ? 'Go on' : "Play today's puzzle");
  text(ui.playSub, `${weekday(today)} · No. ${today}`);
  const run = streakNow(d, today);
  text(ui.streak, run ? `${plural(run, 'day')} in a row` : d.bestStreak > 1 ? `Best run: ${d.bestStreak} days` : '');
}

function choose(i: number | null) {
  chosen = i;
  scene.select(i);
}

function turn(i: number, dir: 1 | -1) {
  if (puzzle.solved) return;
  const gone = puzzle.turn(i, dir);
  if (!gone) return;
  scene.turned(i, dir, gone);
  audio.blip(dir > 0 ? 340 : 300, 35, { type: 'triangle', gain: 0.22 });
  gone.forEach((wave, w) =>
    wave.forEach((_, k) =>
      audio.blip(660 * 2 ** ((w * 4 + k * 2) / 12), 260, { gain: 0.22, delayMs: 130 + w * 200 + k * 50 }),
    ),
  );
  if (chosen !== null && !puzzle.on[chosen]) choose(null);
  if (mode === 'solution') return;
  if (gone.length && mode === 'daily' && !save.data.solved) tip('');
  if (puzzle.solved) solved();
  else keep();
}

/** All from the save, so that one the host could not take is found again at the next start. */
const ACHIEVEMENTS: { key: string; title: string; earned: (d: Progress) => boolean }[] = [
  { key: 'first_solve', title: 'Loose Ends', earned: (d) => d.solved > 0 },
  {
    key: 'perfect',
    title: 'Not a Turn Wasted',
    earned: (d) => d.points !== null && d.moves === decode(dailyText(d.day)).solution.length,
  },
  { key: 'sunday', title: 'Sunday Best', earned: (d) => d.points !== null && isSunday(d.day) },
  { key: 'streak_3', title: 'Three in a Row', earned: (d) => d.bestStreak >= 3 },
  { key: 'streak_7', title: 'A Whole Week', earned: (d) => d.bestStreak >= 7 },
  {
    key: 'practice_20',
    title: 'Practice Makes Perfect',
    earned: (d) => PRACTICE.filter((t, i) => d.practice[i] === decode(t).solution.length).length >= PRACTICE_GOAL,
  },
];

/** Unlock what the save says was earned; the titles of those that are new. */
async function claim(): Promise<string[]> {
  const earned = ACHIEVEMENTS.filter((a) => a.earned(save.data));
  const all = await Promise.all(earned.map(async (a) => ({ a, r: await solo.unlock(a.key) })));
  return all.filter((u) => u.r.unlocked && !u.r.alreadyHad).map((u) => u.a.title);
}

function solved() {
  choose(null);
  tip('');
  const [no, moves, time, par] = [number, puzzle.moves, seconds, solution.length];
  if (mode === 'daily') save.update((d) => finishDay(d, no, moves, time, par));
  else save.update((d) => finishLevel(d, no, moves));
  void claim().then((fresh) => {
    ui.unlocked.textContent = `Unlocked: ${fresh.join(' · ')}`;
    ui.unlocked.hidden = !fresh.length;
  });
  if (mode === 'daily') sending = send();
  [0, 4, 7, 12].forEach((st, i) => audio.blip(523.25 * 2 ** (st / 12), 160, { delayMs: 520 + i * 95, gain: 0.26 }));
  doneIn = 1.5;
}

let sending: Promise<void> = Promise.resolve();
/** Points to the board of their day; tried again a little later, on resume and at the next start if it did not work. */
async function send() {
  const { day, points } = save.data;
  if (points === null || !save.data.unsent) return;
  // The board is the server's day: yesterday's points do not belong on today's.
  const late = day !== puzzleNumber(now());
  const r = late ? null : await solo.submit(BOARD, points);
  // The server can also say no without an error (the app was opened a moment ago, or more than a day ago). Then `best`
  // is not ours yet.
  if (r && (r.error || !(r.accepted || (r.best !== null && r.best >= points)))) return;
  save.update((d) => sentDay(d, day));
}
/** Whatever could not be sent, once more; the results on screen then show it. */
async function catchUp() {
  if (!save.loaded || !save.data.unsent) return;
  await sending;
  await (sending = send());
  if (!save.data.unsent && !ui.done.hidden && !ui.board.hidden) void renderBoard(boardScope);
}

// --- results -----------------------------------------------------------------------------------------
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function showDone(daily: boolean) {
  const d = save.data;
  const moves = daily ? d.moves : puzzle.moves;
  const extra = moves - solution.length;
  ui.menu.hidden = true;
  ui.done.hidden = false;
  ui.doneTitle.textContent = extra ? 'Solved!' : 'Perfect!';
  ui.doneSub.textContent =
    `${plural(moves, 'move')}${extra ? `, ${extra} over the best` : ', the fewest possible'}` +
    (daily ? ` · ${clock(d.seconds)}` : '');
  ui.donePoints.hidden = !daily;
  ui.donePoints.textContent = String(d.points ?? '');
  ui.board.hidden = !daily;
  ui.next.hidden = !daily;
  ui.again.textContent = daily ? 'Practice' : 'Next level';
  ui.solution.hidden = !extra;
  if (daily) void renderBoard('friends');
}

let boardScope: 'friends' | 'global' = 'friends';
async function renderBoard(scope: 'friends' | 'global') {
  boardScope = scope;
  const token = ++boardToken;
  ui.tabFriends.setAttribute('aria-pressed', String(scope === 'friends'));
  ui.tabGlobal.setAttribute('aria-pressed', String(scope === 'global'));
  const note = (s: string) => `<li class="note">${s}</li>`;
  ui.places.innerHTML = note('Loading …');
  await sending;
  const top = await solo.top(BOARD, { scope, limit: scope === 'friends' ? 10 : 5 });
  if (token !== boardToken) return;
  const me = solo.findMe(top.entries);
  const rows = top.entries.map(
    (e) =>
      `<li${e === me ? ' class="me"' : ''}><b>${e.rank}</b><em>${esc(e.username)}</em><span>${e.score}</span></li>`,
  );
  if (top.source === 'local') rows.push(note(top.error ? 'The leaderboard did not answer.' : 'You are offline.'));
  else if (save.data.day !== puzzleNumber(now())) rows.push(note('A new day has begun, with a new board.'));
  else if (save.data.unsent) rows.push(note('Your points are not on the board yet.'));
  else if (scope === 'friends' && top.entries.every((e) => e === me)) rows.push(note('No friends here yet today.'));
  ui.places.innerHTML = rows.join('');
}

// --- input -----------------------------------------------------------------------------------------
const playing = () => mode === 'daily' || mode === 'practice';
const canTurn = () => playing() && !puzzle.solved && !lifecycle.isPaused && !lifecycle.isExiting;
let grip: { ring: number; at: Spot; past: number } | null = null;
/** A place on the screen as `grip.ts` wants it: from the ring's middle, in radii, y up. */
const around = (ring: number, x: number, y: number): Spot => {
  const c = scene.at(ring);
  return { x: (x - c.x) / c.r, y: (c.y - y) / c.r };
};
function letGo() {
  grip = null;
  scene.preview(null, 0);
}
createInput(
  ui.canvas,
  {
    onTap: (e) => canTurn() && choose(scene.pick(e.x, e.y)),
    onDragStart: (e) => {
      const ring = canTurn() ? scene.pick(e.startX, e.startY) : null;
      if (ring === null) return;
      choose(ring);
      grip = { ring, at: around(ring, e.startX, e.startY), past: 0 };
    },
    onDrag: (e) => {
      if (!grip || !canTurn()) return letGo();
      const at = around(grip.ring, e.x, e.y);
      grip.past += notches(grip.at, at);
      grip.at = at;
      while (grip && Math.abs(grip.past) >= SNAP) {
        const dir = grip.past > 0 ? 1 : -1;
        grip.past -= dir;
        const { left } = puzzle;
        turn(grip.ring, dir);
        // Something came off: the next notch would be a move in a different puzzle.
        if (puzzle.left < left) letGo();
      }
      if (grip) scene.preview(grip.ring, grip.past);
    },
    onDragEnd: letGo,
  },
  { keyboard: false },
);
const step = (dir: 1 | -1) => chosen !== null && canTurn() && turn(chosen, dir);
ui.left.addEventListener('click', () => step(1));
ui.right.addEventListener('click', () => step(-1));
window.addEventListener('keydown', (e) => {
  if (!canTurn()) return;
  if (e.code === 'ArrowLeft') step(1);
  else if (e.code === 'ArrowRight') step(-1);
  else if (e.code === 'Tab') {
    const left = puzzle.on.flatMap((on, i) => (on ? [i] : []));
    choose(left[(left.indexOf(chosen ?? -1) + 1) % left.length]!);
  } else return;
  e.preventDefault();
});
ui.restart.addEventListener('click', () => {
  if (!canTurn()) return;
  letGo();
  puzzle.reset();
  // The puzzle of the day is one go: its moves stay. Practice starts from nothing.
  if (mode === 'practice') puzzle.moves = 0;
  scene.show(puzzle);
  choose(null);
  keep();
});
ui.leave.addEventListener('click', () => {
  if (mode === 'solution') backToResults();
  else showMenu();
});
/** Back from the shortest way to the results it was opened from. */
function backToResults() {
  const daily = shownFor === 'daily';
  replay = null;
  tip('');
  mode = 'menu';
  if (!daily) puzzle.moves = shownMoves;
  showDone(daily);
}
let shownFor: 'daily' | 'practice' = 'daily';
let shownMoves = 0;
ui.solution.addEventListener('click', () => {
  shownFor = ui.board.hidden ? 'practice' : 'daily';
  shownMoves = puzzle.moves;
  playSolution();
});
ui.play.addEventListener('click', () => void playDaily());
ui.practice.addEventListener('click', () => playPractice());
ui.again.addEventListener('click', () => (dayIsOver() ? void playDaily() : playPractice()));
ui.tabFriends.addEventListener('click', () => void renderBoard('friends'));
ui.tabGlobal.addEventListener('click', () => void renderBoard('global'));

// --- every frame ---------------------------------------------------------------------------------------
/** The results on screen are of an earlier day: there is a new puzzle to play. */
const dayIsOver = () => !ui.done.hidden && !ui.board.hidden && save.data.day < puzzleNumber(now());
function renderHud() {
  const table = mode !== 'menu';
  ui.top.hidden = !table;
  ui.controls.hidden = !table || (puzzle.solved && mode !== 'solution');
  for (const b of [ui.restart, ui.left, ui.right]) b.hidden = mode === 'solution';
  ui.left.disabled = ui.right.disabled = chosen === null;
  const css = getComputedStyle(document.documentElement);
  const inset = (name: string) => parseFloat(css.getPropertyValue(name)) || 0;
  scene.setMargins(108 + inset('--safe-top'), 92 + inset('--safe-bottom'));
  if (!table) {
    if (!ui.menu.hidden) renderMenu();
    const left = Math.ceil(msToNext(now()) / 60_000);
    const over = dayIsOver();
    const text = over ? "Today's puzzle is ready" : `Next puzzle in ${Math.floor(left / 60)} h ${left % 60} min`;
    if (ui.next.textContent !== text) ui.next.textContent = text;
    if (over && ui.again.textContent !== 'Play it') ui.again.textContent = 'Play it';
    return;
  }
  const daily = mode === 'daily' || (mode === 'solution' && shownFor === 'daily');
  const set = (e: HTMLElement, s: string) => e.textContent === s || (e.textContent = s);
  set(ui.what, daily ? weekday(number) : `Level ${number + 1}`);
  set(ui.whatSub, mode === 'solution' ? 'The shortest way' : daily ? `No. ${number} · ${clock(seconds)}` : 'Practice');
  set(ui.moves, String(puzzle.moves));
  set(ui.par, `${solution.length} ${solution.length === 1 ? 'is' : 'are'} enough`);
}

/** Dev only (store art): the scene stands still. */
let frozen = false;
app.on('update', (dt: number) => {
  const running = !lifecycle.isPaused && !lifecycle.isExiting;
  if (running && !frozen) {
    if (mode === 'daily' && !puzzle.solved) seconds += dt;
    if (replay && (replay.next -= dt) <= 0) {
      const m = replay.moves[puzzle.moves];
      replay.next = 0.6;
      if (m) turn(m.ring, m.dir);
      else replay = null;
    }
    if (doneIn > 0 && (doneIn -= dt) <= 0) {
      const daily = mode === 'daily';
      mode = 'menu';
      showDone(daily);
    }
  }
  scene.update(running && !frozen ? dt : 0);
  renderHud();
});

// --- telemetry -------------------------------------------------------------------------------------
function collect() {
  const f = metrics.snapshot();
  const gd = app.graphicsDevice;
  return {
    fps: f.fps,
    frameMs: f.frameMs,
    p95Ms: f.p95Ms,
    worstMs: f.worstMs,
    mode,
    number,
    moves: puzzle.moves,
    left: puzzle.left,
    solved: save.data.solved,
    streak: save.data.streak,
    paused: lifecycle.isPaused,
    dpr: round(gd.maxPixelRatio, 2),
    width: gd.width,
    height: gd.height,
    readyMs,
    heapMb: jsHeapMb() ?? -1,
  };
}
const telemetryTimer = setInterval(() => rally.telemetry.report('rings', collect()), TELEMETRY_MS);

// --- boot ------------------------------------------------------------------------------------------
async function boot() {
  const saved = save.load().catch(() => save.data);
  scene.show(puzzle);
  app.start();
  await new Promise<void>((resolve) => {
    app.once('frameend', () => resolve());
    setTimeout(resolve, 1000);
  });
  loader.progress(1);
  if (rally.isHosted) {
    const ctx = await rally.ready();
    applySafeAreaVars(safeArea(ctx.device.safeArea));
    // The host's menu button sits top-left: keep the HUD out of it.
    const b = ctx.device.menuButton;
    if (b) document.documentElement.style.setProperty('--rally-menu-inset', `${b.x + b.width + 8}px`);
    settings.refresh();
    void rally.menu.define(MENU).then(
      () => settings.refresh(),
      (err: unknown) => console.warn('[rings] menu.define failed', err),
    );
  } else {
    applySafeAreaVars(safeArea());
  }
  readyMs = Math.round(performance.now() - bootStart);
  // Only now: today's puzzle is one go, so what was played of it has to be known first.
  await saved;
  if (!known()) await readAgain();
  sending = send();
  showMenu();
  loader.done();
  // The server takes no points in the first seconds of a launch; by now it does.
  setTimeout(() => {
    void catchUp();
    if (save.data.solved) void claim();
  }, 5000);
}

boot().catch((err) => {
  console.error(err);
  rally.reportError(err);
  loader.done();
});

// Dev-only probe for the Playwright e2e and the art script (stripped from production builds).
if (import.meta.env.DEV) {
  (window as unknown as { __rings: unknown }).__rings = {
    get lowfx() {
      return LOWFX;
    },
    get mode() {
      return mode;
    },
    get number() {
      return number;
    },
    get puzzle() {
      return puzzle;
    },
    get solution() {
      return solution;
    },
    get chosen() {
      return chosen;
    },
    get seconds() {
      return seconds;
    },
    set seconds(s: number) {
      seconds = s;
    },
    get paused() {
      return lifecycle.isPaused;
    },
    get busy() {
      return scene.busy;
    },
    get save() {
      return { ...save.data };
    },
    /** CSS px of a ring's middle and its radius. */
    at: (i: number) => scene.at(i),
    turn,
    /** Move the calendar by whole days. */
    travel(days: number) {
      travelMs += days * 86_400_000;
    },
    practice: playPractice,
    lay,
    daily: dailyText,
    get today() {
      return puzzleNumber(now());
    },
    /** Draw the puzzle as it now stands, without what came off. */
    table() {
      scene.show(puzzle);
    },
    /** Run the scene ahead. */
    skip(secs: number) {
      for (let t = 0; t < secs; t += 1 / 60) scene.update(1 / 60);
    },
    freeze(on: boolean) {
      frozen = on;
    },
    artView: scene.setArtView,
  };
}
