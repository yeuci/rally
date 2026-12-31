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
import { applyLowFx } from './lowfx.ts';
import { loadKingModels } from './models.ts';
import { SEAT_COLORS, createKingScene, type KingScene } from './scene.ts';
import { KingSim, type BotLevel, type Seat, type SimEvent } from './sim.ts';

const BOARD = 'gold';
const TELEMETRY_MS = 10_000;
const MAX_SEATS = 6;

/** Seat 0 is the phone's owner (the Rally account); the others are friends passing the phone, or bots. */
type SeatChoice = 'human' | BotLevel;
const CHOICES: SeatChoice[] = ['human', 'easy', 'normal', 'hard'];
const CHOICE_LABEL: Record<SeatChoice, string> = {
  human: 'Pass & play',
  easy: 'Bot · Easy',
  normal: 'Bot · Normal',
  hard: 'Bot · Hard',
};

interface Progress {
  best: number;
  played: number;
  wins: number;
  seats: SeatChoice[];
  version: 1;
}
const DEFAULT_SEATS: SeatChoice[] = ['human', 'normal', 'normal', 'easy'];

const ACHIEVEMENTS: { key: string; title: string; earned: (s: KingSim) => boolean }[] = [
  { key: 'first_win', title: 'Long Live the King', earned: (s) => s.winner === 0 },
  {
    key: 'beat_five',
    title: 'Five Fallen Thrones',
    earned: (s) => s.winner === 0 && s.players.length === 6 && s.players.slice(1).every((p) => p.kind === 'bot'),
  },
  { key: 'gold_60', title: 'Royal Treasury', earned: (s) => s.players[0]!.gold >= 60 },
  { key: 'hard_head', title: 'Hard Head', earned: (s) => s.winner === 0 && s.dented.has(0) },
  { key: 'steam_bath', title: 'Steam Bath', earned: (s) => s.soaked.has(0) },
  { key: 'full_table', title: 'Royal Court', earned: (s) => s.players.filter((p) => p.kind === 'human').length >= 4 },
];

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('stage'),
  tags: $('tags'),
  turn: $('turn'),
  turnName: $('turn-name'),
  timer: $('timer-bar'),
  big: $('big'),
  controls: $('controls'),
  hint: $('hint'),
  pull: $<HTMLButtonElement>('pull'),
  setup: $('setup'),
  seats: $('seats'),
  addSeat: $<HTMLButtonElement>('add-seat'),
  start: $<HTMLButtonElement>('start'),
  over: $('over'),
  overTitle: $('over-title'),
  overPlaces: $('over-places'),
  overStats: $('over-stats'),
  overBoard: $('over-board'),
  overUnlocked: $('over-unlocked'),
  again: $<HTMLButtonElement>('again'),
  change: $<HTMLButtonElement>('change'),
  paused: $('paused'),
  loading: $('loading'),
  loadingBar: $('loading-bar'),
  loadingLabel: $('loading-label'),
  loadingDetail: $('loading-detail'),
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Dev only: `?lowfx=1` draws at most 15 fps at DPR 1, without clustered lighting, MSAA or shadows (src/lowfx.ts). The
 * Playwright e2e uses it: CI renders WebGL in software on a small runner.
 */
const params = new URLSearchParams(location.search);
const LOWFX = import.meta.env.DEV && params.has('lowfx') && params.get('lowfx') !== '0';

const loader = createBootProgress({
  host: rally,
  veil: { root: ui.loading, bar: ui.loadingBar, label: ui.loadingLabel, detail: ui.loadingDetail },
  stages: [
    { id: 'start', label: 'Starting the game', weight: 1 },
    { id: 'models', label: 'Waking the kings', weight: 3 },
    { id: 'castle', label: 'Building the castle', weight: 1 },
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
/** Made in boot(), once the models are in. */
let scene: KingScene;

// --- services --------------------------------------------------------------------------------------
const save = createSave<Progress>(
  rally,
  'progress',
  { best: 0, played: 0, wins: 0, seats: DEFAULT_SEATS, version: 1 },
  {
    debounceMs: 800,
    parse: (raw, d) => {
      const r = (raw ?? {}) as Partial<Progress>;
      const num = (v: unknown, f: number) =>
        typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : f;
      const seats =
        Array.isArray(r.seats) && r.seats.length >= 2 && r.seats.length <= MAX_SEATS
          ? r.seats.map((s, i) => (i === 0 ? 'human' : CHOICES.includes(s) ? s : 'normal'))
          : d.seats;
      return {
        best: num(r.best, d.best),
        played: num(r.played, d.played),
        wins: num(r.wins, d.wins),
        seats,
        version: 1,
      };
    },
    onError: (err) => console.warn('[lastking] save failed', err),
  },
);
const solo = createSolo(rally, { user: () => rally.context?.user ?? null });
const audio = createAudio();
const metrics = createFrameMetrics(2000);
app.on('frameend', () => metrics.tick());

// --- state -----------------------------------------------------------------------------------------
/** Before the first match: an all-bot contraption stands behind the setup card, not running. */
let sim = new KingSim(toSeats(['human', 'normal', 'normal', 'normal']), 7);
let playing = false;
let seats: SeatChoice[] = [...DEFAULT_SEATS];
let chosen: number | null = null;
let readyMs = -1;
let gameOverToken = 0;
let bigTimer: ReturnType<typeof setTimeout> | undefined;
/** Dev only (store art): the sim stands still while the scene keeps rendering. */
let hold = false;

const lifecycle = createLifecycle(rally, app, {
  onPause: () => {
    ui.paused.hidden = false;
    audio.suspend();
    void save.flush();
  },
  onResume: () => {
    ui.paused.hidden = true;
    audio.resume();
    metrics.reset();
  },
  onExitRequested: async () => {
    clearInterval(telemetryTimer);
    app.timeScale = 0;
    audio.suspend();
    ui.paused.hidden = true;
    await save.flush();
  },
  onLowMemory: () => {
    scene?.trim();
    audio.close();
  },
  // One phone: the turn timer stops while the host's game menu is open.
  pauseWhileMenuOpen: true,
});

const MENU = {
  settings: [{ type: 'toggle' as const, key: 'confirmPull', label: 'Ask before pulling a pin', default: true }],
  help: [
    { title: 'Pull a pin', text: 'On your turn, tap a chamber and pull its pin. Whatever is inside pours down.' },
    {
      title: 'Watch the gates',
      text: 'Everything piles up on the gates above the kings. A full gate glows, then gives way.',
    },
    {
      title: 'Lava and water',
      text: 'Lava finishes a king. Water turns lava to stone, so water over your own king is good.',
    },
    { title: 'Boulders', text: 'Your helmet takes the first boulder. The second one is the end.' },
    { title: 'Gold', text: 'Gold that falls to your king is yours. Your best haul goes on the leaderboard.' },
    { title: 'Last king standing', text: 'When the pins run out, every gate opens at once. Outlast everyone to win.' },
  ],
};
let confirmPull = true;
let quality: { shadows: boolean; effects: boolean } | null = null;
function applySettings(s: PlayerSettings) {
  audio.volume = effectsVolume(s);
  confirmPull = s.game.confirmPull !== false;
  if (LOWFX) return;
  const g = graphicsPreset(s.graphics);
  setMaxPixelRatio(g.maxPixelRatio);
  quality = { shadows: g.shadows, effects: g.effects };
  scene?.setQuality(quality);
  if (rally.isHosted) rememberGraphics(s.graphics);
}
const settings = bindSettings(rally, applySettings);

function seatName(i: number, choice: SeatChoice): string {
  if (i === 0) return 'You';
  return choice === 'human' ? `Player ${i + 1}` : `Bot ${i}`;
}
function toSeats(choices: SeatChoice[]): Seat[] {
  return choices.map((c, i) =>
    c === 'human' ? { name: seatName(i, c), kind: 'human' } : { name: seatName(i, c), kind: 'bot', level: c },
  );
}

// --- setup screen ----------------------------------------------------------------------------------
function renderSetup() {
  ui.seats.innerHTML = seats
    .map((c, i) => {
      const kind =
        i === 0
          ? `<span class="kind fixed">This phone</span>`
          : `<button type="button" class="kind" data-seat="${i}">${CHOICE_LABEL[c]}</button>`;
      const remove =
        i >= 2
          ? `<button type="button" class="remove" data-remove="${i}" aria-label="Remove king">×</button>`
          : '<span class="remove"></span>';
      return `<div class="seat"><i style="background:${SEAT_COLORS[i]}"></i><span class="name">${esc(seatName(i, c))}</span>${kind}${remove}</div>`;
    })
    .join('');
  ui.addSeat.hidden = seats.length >= MAX_SEATS;
}
ui.seats.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const seat = t.closest<HTMLElement>('[data-seat]')?.dataset.seat;
  const remove = t.closest<HTMLElement>('[data-remove]')?.dataset.remove;
  if (seat) seats[Number(seat)] = CHOICES[(CHOICES.indexOf(seats[Number(seat)]!) + 1) % CHOICES.length]!;
  else if (remove) seats.splice(Number(remove), 1);
  else return;
  audio.blip(520, 40, { gain: 0.2 });
  renderSetup();
});
ui.addSeat.addEventListener('click', () => {
  if (seats.length >= MAX_SEATS) return;
  seats.push('normal');
  audio.blip(600, 40, { gain: 0.2 });
  renderSetup();
});
for (const b of [ui.start, ui.again]) {
  b.addEventListener('click', () => {
    audio.blip(660, 80, { gain: 0.3 });
    startMatch();
  });
}
ui.change.addEventListener('click', () => {
  ui.over.hidden = true;
  showSetup();
});

function showSetup() {
  playing = false;
  renderSetup();
  ui.setup.hidden = false;
  ui.controls.hidden = true;
  ui.turn.hidden = true;
  ui.tags.hidden = true;
}

function startMatch() {
  gameOverToken++;
  sim = new KingSim(toSeats(seats), (Date.now() ^ (save.data.played * 7919)) >>> 0);
  playing = true;
  choose(null);
  ui.setup.hidden = true;
  ui.over.hidden = true;
  ui.tags.hidden = false;
  ui.tags.innerHTML = sim.players
    .map(
      (p) =>
        `<div class="tag" data-k="${p.index}"><b style="background:${SEAT_COLORS[p.index]}">${esc(p.name)}</b><span></span></div>`,
    )
    .join('');
  scene.rebuild(sim);
  save.update((d) => {
    d.seats = [...seats];
  });
  announce('Last king standing', 'Send the lava to someone else');
}

// --- HUD -------------------------------------------------------------------------------------------
function announce(text: string, sub = '', ms = 1300) {
  ui.big.innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
  ui.big.classList.add('show');
  clearTimeout(bigTimer);
  bigTimer = setTimeout(() => ui.big.classList.remove('show'), ms);
}

function choose(pin: number | null) {
  chosen = pin;
  scene.select(pin);
  ui.pull.disabled = pin === null;
  ui.hint.textContent = pin === null ? 'Tap a chamber to choose its pin' : 'Tap it again, or pull';
}

const anchor = { x: 0, y: 0 };
let lastTurn = '';
function renderHud() {
  // Room for the banner above the board and the button below it.
  const css = getComputedStyle(document.documentElement);
  const inset = (name: string) => parseFloat(css.getPropertyValue(name)) || 0;
  scene.setMargins({ top: 74 + inset('--safe-top'), bottom: 108 + inset('--safe-bottom') });
  if (!playing) return;
  const aiming = sim.phase === 'aim';
  ui.turn.hidden = !aiming;
  ui.controls.hidden = !sim.humanAiming || lifecycle.isPaused;
  const p = sim.players[sim.current]!;
  const key = `${sim.current}/${sim.pulls}/${sim.phase}`;
  if (key !== lastTurn) {
    lastTurn = key;
    ui.turnName.textContent =
      p.kind === 'bot' ? `${p.name} is choosing…` : p.index === 0 ? 'Your turn' : `${p.name}'s turn`;
    ui.turnName.style.color = SEAT_COLORS[p.index]!;
  }
  const left = Math.max(0, sim.turnLeft / sim.turnSeconds);
  ui.timer.style.transform = `scaleX(${left.toFixed(3)})`;
  ui.timer.parentElement!.classList.toggle('hurry', left < 0.3 && p.kind === 'human');
  // Six kings on a narrow phone stand closer than a tag is wide.
  scene.tag(0, anchor);
  const first = anchor.x;
  scene.tag(1, anchor);
  const width = `${Math.min(64, Math.floor(Math.abs(anchor.x - first)) - 3)}px`;
  if (width !== tagWidth) ui.tags.style.setProperty('--tag-width', (tagWidth = width));
  for (const el of ui.tags.children as HTMLCollectionOf<HTMLElement>) {
    const k = Number(el.dataset.k);
    const king = sim.players[k]!;
    scene.tag(k, anchor);
    el.style.transform = `translate(${anchor.x.toFixed(1)}px, ${anchor.y.toFixed(1)}px)`;
    el.classList.toggle('current', aiming && sim.current === k);
    el.classList.toggle('out', !king.alive);
    const gold = king.gold ? `● ${king.gold}` : '';
    const span = el.lastElementChild!;
    if (span.textContent !== gold) span.textContent = gold;
  }
}

let tagWidth = '';
let lastHiss = 0;
let lastClink = 0;
function onEvent(e: SimEvent) {
  const now = performance.now();
  switch (e.type) {
    case 'turn':
      if (sim.players[e.player]!.kind === 'human') audio.blip(784, 70, { gain: 0.25 });
      break;
    case 'pull':
      scene.pull(sim.pins[e.pin]!);
      choose(null);
      audio.blip(900, 60, { type: 'square', gain: 0.12 });
      audio.blip(240, 220, { type: 'triangle', slideTo: 120, gain: 0.3, delayMs: 50 });
      break;
    case 'gate':
      scene.shake(0.05);
      audio.blip(180, 260, { type: 'sawtooth', slideTo: 60, gain: 0.28 });
      break;
    case 'hiss':
      if (now - lastHiss > 110) audio.blip(2400, 90, { type: 'sawtooth', slideTo: 900, gain: 0.05 });
      lastHiss = now;
      break;
    case 'gold':
      if (now - lastClink > 55) audio.blip(1300 + (sim.players[e.king]!.gold % 6) * 130, 50, { gain: 0.14 });
      lastClink = now;
      break;
    case 'singe':
      audio.blip(420, 60, { type: 'square', slideTo: 300, gain: 0.1 });
      break;
    case 'helmet':
      scene.burst(e.king, 'helmet');
      announce('CLANG!', `${name(e.king)} lost the helmet`);
      audio.blip(620, 320, { type: 'square', slideTo: 500, gain: 0.2 });
      break;
    case 'out':
      scene.burst(e.king, e.by);
      announce(e.by === 'lava' ? 'ROASTED!' : 'FLATTENED!', `${name(e.king)} ${e.king === 0 ? 'are' : 'is'} out`, 1600);
      audio.blip(300, 600, { type: 'sawtooth', slideTo: 50, gain: 0.3 });
      break;
    case 'finale':
      scene.shake(0.12);
      announce('No pins left!', 'Every gate gives way');
      audio.blip(110, 700, { type: 'sawtooth', slideTo: 45, gain: 0.35 });
      break;
    case 'round':
      scene.rebuild(sim);
      announce(`Round ${e.round}`, 'More lava this time');
      break;
    case 'win':
      void gameOver();
      break;
  }
}
const name = (k: number) => sim.players[k]!.name;

async function gameOver() {
  const s = sim;
  const token = ++gameOverToken;
  const score = s.players[0]!.gold;
  const prevBest = save.data.best;
  const won = s.winner === 0;
  save.update((d) => {
    d.played += 1;
    d.best = Math.max(d.best, score);
    if (won) d.wins += 1;
  });
  ui.controls.hidden = true;
  ui.turn.hidden = true;
  ui.overTitle.textContent = won ? 'You win!' : `${s.players[s.winner!]!.name} wins`;
  ui.overPlaces.innerHTML = [...s.players]
    .sort((a, b) => a.place! - b.place!)
    .map(
      (p) =>
        `<li><b>${p.place}</b><i style="background:${SEAT_COLORS[p.index]}"></i>${esc(p.name)}<span>${p.gold} gold</span></li>`,
    )
    .join('');
  ui.overStats.textContent = `${s.pulls} pins pulled${score > prevBest ? ' · your best haul!' : ''}`;
  ui.overBoard.textContent = 'Leaderboard …';
  ui.overUnlocked.hidden = true;
  if (won) [0, 4, 7, 12].forEach((st, i) => audio.blip(523.25 * 2 ** (st / 12), 150, { delayMs: i * 95, gain: 0.3 }));
  setTimeout(() => {
    if (token === gameOverToken) ui.over.hidden = false;
  }, 1200);

  const earned = ACHIEVEMENTS.filter((a) => a.earned(s));
  const [submit, unlocks] = await Promise.all([
    solo.submit(BOARD, score),
    Promise.all(earned.map(async (a) => ({ a, r: await solo.unlock(a.key) }))),
  ]);
  const top = await solo.top(BOARD, { scope: 'global', limit: 10 });
  if (token !== gameOverToken) return;
  const fresh = unlocks.filter((u) => u.r.unlocked && !u.r.alreadyHad).map((u) => u.a.title);
  if (fresh.length) {
    ui.overUnlocked.textContent = `Unlocked: ${fresh.join(' · ')}`;
    ui.overUnlocked.hidden = false;
  }
  const me = solo.findMe(top.entries);
  const best = Math.max(me?.score ?? 0, submit.best ?? 0, save.data.best);
  ui.overBoard.textContent =
    submit.source === 'local' || top.source === 'local'
      ? `${rally.isHosted ? 'Leaderboard unavailable' : 'Offline'} · best haul ${best}`
      : me
        ? `Best haul ${me.score} · #${me.rank} global`
        : `Best haul ${best} · not in the top ${top.entries.length || 10}`;
}

// --- input -----------------------------------------------------------------------------------------
function pull(pin: number | null) {
  if (pin === null || !playing || lifecycle.isPaused || lifecycle.isExiting) return;
  sim.pull(pin);
}
createInput(
  ui.canvas,
  {
    onTap: (e) => {
      if (!playing || !sim.humanAiming || lifecycle.isPaused) return;
      const pin = scene.pick(sim, e.x, e.y);
      if (!pin) choose(null);
      else if (pin.id === chosen || !confirmPull) pull(pin.id);
      else {
        choose(pin.id);
        audio.blip(620, 35, { gain: 0.2 });
      }
    },
  },
  { keyboard: false },
);
ui.pull.addEventListener('click', () => pull(chosen));
window.addEventListener('keydown', (e) => {
  if (!playing || !sim.humanAiming || lifecycle.isPaused) return;
  const left = sim.pins.filter((p) => !p.pulled);
  const at = left.findIndex((p) => p.id === chosen);
  if (e.code === 'ArrowRight' || e.code === 'ArrowUp') choose(left[(at + 1) % left.length]!.id);
  else if (e.code === 'ArrowLeft' || e.code === 'ArrowDown') choose(left[(at - 1 + left.length) % left.length]!.id);
  else if (e.code === 'Space' || e.code === 'Enter') pull(chosen);
  else return;
  e.preventDefault();
});

function update(dt: number) {
  if (playing && !hold && !lifecycle.isPaused && !lifecycle.isExiting) for (const e of sim.advance(dt)) onEvent(e);
  scene.sync(sim, dt);
  renderHud();
}

// --- telemetry -------------------------------------------------------------------------------------
function collect() {
  const f = metrics.snapshot();
  const gd = app.graphicsDevice;
  return {
    fps: f.fps,
    frameMs: f.frameMs,
    p95Ms: f.p95Ms,
    worstMs: f.worstMs,
    phase: playing ? sim.phase : 'setup',
    seats: sim.players.length,
    pulls: sim.pulls,
    round: sim.round,
    best: save.data.best,
    played: save.data.played,
    paused: lifecycle.isPaused,
    entities: scene?.entityCount ?? 0,
    dpr: round(gd.maxPixelRatio, 2),
    width: gd.width,
    height: gd.height,
    readyMs,
    heapMb: jsHeapMb() ?? -1,
  };
}
const telemetryTimer = setInterval(() => rally.telemetry.report('lastking', collect()), TELEMETRY_MS);

// --- boot ------------------------------------------------------------------------------------------
async function boot() {
  const saved = save.load().catch(() => save.data);
  loader.stage('models');
  const models = await loadKingModels(app, (f, bytes) => loader.progress(f, bytes));
  loader.stage('castle');
  scene = createKingScene(app, models, LOWFX ? { shadows: false, effects: false } : {});
  if (quality) scene.setQuality(quality);
  scene.rebuild(sim);
  app.on('update', update);
  app.start();
  showSetup();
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
      (err: unknown) => console.warn('[lastking] menu.define failed', err),
    );
  } else {
    applySafeAreaVars(safeArea());
  }
  readyMs = Math.round(performance.now() - bootStart);
  const data = await saved;
  if (!playing) {
    seats = [...data.seats];
    renderSetup();
  }
  loader.done();
}

boot().catch((err) => {
  console.error(err);
  rally.reportError(err);
  loader.done();
});

// Dev-only probe for the Playwright e2e and the art script (stripped from production builds).
if (import.meta.env.DEV) {
  (window as unknown as { __lastking: unknown }).__lastking = {
    get lowfx() {
      return LOWFX;
    },
    get sim() {
      return sim;
    },
    get phase() {
      return playing ? sim.phase : 'setup';
    },
    get seats() {
      return [...seats];
    },
    get chosen() {
      return chosen;
    },
    get paused() {
      return lifecycle.isPaused;
    },
    get save() {
      return { ...save.data, version: save.version };
    },
    get applied() {
      return { volume: audio.volume, dpr: app.graphicsDevice.maxPixelRatio, confirmPull };
    },
    /** CSS px in the middle of a pin's chamber (where a player would tap). */
    where(id: number) {
      const pin = sim.pins[id]!;
      for (let y = 0; y < innerHeight; y += 6)
        for (let x = 0; x < innerWidth; x += 6) {
          if (scene.pick(sim, x, y)?.id !== pin.id) continue;
          if (scene.pick(sim, x + 14, y + 22)?.id === pin.id) return { x: x + 7, y: y + 11 };
        }
      return null;
    },
    /** Run the match `seconds` ahead at once (bots play; events reach the HUD). */
    skip(seconds: number) {
      for (let t = 0; t < seconds && !sim.finished; t += 1 / 60) for (const e of sim.advance(1 / 60)) onEvent(e);
    },
    start(choices: SeatChoice[], seed?: number) {
      seats = [...choices];
      startMatch();
      if (seed !== undefined) {
        sim = new KingSim(toSeats(seats), seed);
        scene.rebuild(sim);
      }
    },
    hold(on: boolean) {
      hold = on;
    },
    artView(view: { zoom: number; dx?: number; dy?: number } | null) {
      scene.setArtView(view);
    },
  };
}
