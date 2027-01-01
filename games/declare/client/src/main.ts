import {
  applyLowFx,
  applySafeAreaVars,
  bindSettings,
  createApp,
  createAudio,
  createBootProgress,
  createFrameMetrics,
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
import { loadDeclareModels } from './models.ts';
import {
  MODES,
  type Progress,
  SEAT_CHOICES,
  type SeatChoice,
  isUnlocked,
  modeDef,
  newlyUnlocked,
  parseProgress,
  starText,
  starsFor,
  totalStars,
} from './progress.ts';
import { SEAT_COLORS, type DeclareScene, createDeclareScene } from './scene.ts';
import { DeclareSim, MAX_SEATS, type ModeId, type Seat, type SimEvent } from './sim.ts';
import { type ForbiddenName, thingDef } from './things.ts';

const TELEMETRY_MS = 10_000;
const CHOICE_LABEL: Record<SeatChoice, string> = {
  human: 'Pass & play',
  easy: 'Bot · Easy',
  normal: 'Bot · Normal',
  hard: 'Bot · Hard',
};

const ACHIEVEMENTS: { key: string; title: string; earned: (s: DeclareSim) => boolean }[] = [
  { key: 'first_win', title: 'Bon Voyage', earned: (s) => s.winner === 0 },
  {
    key: 'beat_five',
    title: 'Smuggler King',
    earned: (s) => s.winner === 0 && s.players.length === 6 && s.players.slice(1).every((p) => p.kind === 'bot'),
  },
  { key: 'clean_sweep', title: 'Nothing to Declare', earned: (s) => s.players.length >= 4 && s.players[0]!.sweeps > 0 },
  {
    key: 'sharp_eye',
    title: 'X-ray Eyes',
    earned: (s) => s.players.length >= 4 && s.players[0]!.finds === s.rounds * (s.players.length - 1),
  },
  { key: 'full_table', title: 'Group Booking', earned: (s) => s.players.filter((p) => p.kind === 'human').length >= 4 },
  { key: 'old_win', title: 'Old School', earned: (s) => s.mode === 'old' && s.winner === 0 },
];
const PICTURES = import.meta.glob<string>('./pictures/*.webp', { query: '?url', import: 'default', eager: true });
const pictureOf = (name: ForbiddenName) => PICTURES[`./pictures/${name}.webp`] ?? '';
/** "Hide the cactus". */
const the = (name: ForbiddenName) => `the ${thingDef(name).label.toLowerCase()}`;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('stage'),
  players: $('players'),
  pins: $('pins'),
  hint: $('hint'),
  fade: $('fade'),
  panel: $('panel'),
  panelPicture: $<HTMLImageElement>('panel-picture'),
  panelTitle: $('panel-title'),
  panelText: $('panel-text'),
  timer: $('timer-bar'),
  big: $('big'),
  controls: $('controls'),
  zip: $<HTMLButtonElement>('zip'),
  pass: $('pass'),
  passColor: $('pass-color'),
  passName: $('pass-name'),
  passPicture: $<HTMLImageElement>('pass-picture'),
  passText: $('pass-text'),
  passReady: $<HTMLButtonElement>('pass-ready'),
  setup: $('setup'),
  seats: $('seats'),
  addSeat: $<HTMLButtonElement>('add-seat'),
  modes: $('modes'),
  start: $<HTMLButtonElement>('start'),
  over: $('over'),
  overTitle: $('over-title'),
  overStars: $('over-stars'),
  overPlaces: $('over-places'),
  overStats: $('over-stats'),
  overMode: $('over-mode'),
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
 * Dev only: `?lowfx=1` draws at most 15 fps at DPR 1, without clustered lighting, MSAA or shadows (lowfx.ts in the game kit). The
 * Playwright e2e uses it: CI renders WebGL in software on a small runner.
 */
const params = new URLSearchParams(location.search);
const LOWFX = import.meta.env.DEV && params.has('lowfx') && params.get('lowfx') !== '0';

const loader = createBootProgress({
  host: rally,
  veil: { root: ui.loading, bar: ui.loadingBar, label: ui.loadingLabel, detail: ui.loadingDetail },
  stages: [
    { id: 'start', label: 'Opening the gate', weight: 1 },
    { id: 'models', label: 'Checking in the luggage', weight: 5 },
    { id: 'hall', label: 'Warming up the scanner', weight: 2 },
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
// Three directional lights and nothing else: clustering would only cost.
else app.scene.clusteredLightingEnabled = false;
/** Made in boot(), once the models are in. */
let scene: DeclareScene;

// --- services --------------------------------------------------------------------------------------
const save = createSave<Progress>(rally, 'progress', parseProgress(null), {
  debounceMs: 800,
  parse: (raw) => parseProgress(raw),
  onError: (err) => console.warn('[declare] save failed', err),
});
const solo = createSolo(rally, { user: () => rally.context?.user ?? null });
const audio = createAudio();
const metrics = createFrameMetrics(2000);
app.on('frameend', () => metrics.tick());

// --- state -----------------------------------------------------------------------------------------
/** Before the first match: bots' bags lie in the scanner behind the setup card, and nobody plays. */
let sim = idleHall();
let playing = false;
let seats: SeatChoice[] = [...save.data.seats];
let readyMs = -1;
let gameOverToken = 0;
let bigTimer: ReturnType<typeof setTimeout> | undefined;
/** Dev only (store art): the sim stands still while the scene keeps rendering. */
let hold = false;

function idleHall(): DeclareSim {
  return new DeclareSim(toSeats(['hard', 'normal', 'hard', 'normal']), 5);
}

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
  // One phone: the clock stops while the host's game menu is open.
  pauseWhileMenuOpen: true,
});

const MENU = {
  settings: [{ type: 'toggle' as const, key: 'hint', label: 'Point out what to hide', default: true }],
  help: [
    {
      title: 'Pack',
      text: 'Everybody gets the same things and one that is forbidden. Drag them about and tap to turn them. The preview shows what the X-ray will see.',
    },
    {
      title: 'Hide it',
      text: 'In an X-ray everything lies over everything. Metal hides the most, clothes and food the least.',
    },
    {
      title: 'Look',
      text: 'Then every bag goes through the scanner. You get one tap in each rival’s bag, where you think the forbidden thing is.',
    },
    {
      title: 'Points',
      text: 'One for every find, and one for every rival your own bag fools. Fool a whole table for one more.',
    },
    { title: 'Look away', text: 'Pass the phone round to pack. No peeking while somebody else does.' },
  ],
};
let showHint = true;
let quality: { shadows: boolean; effects: boolean } | null = null;
function applySettings(s: PlayerSettings) {
  audio.volume = effectsVolume(s);
  showHint = s.game.hint !== false;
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
function toSeats(choices: readonly SeatChoice[]): Seat[] {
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
          ? `<button type="button" class="remove" data-remove="${i}" aria-label="Remove player">×</button>`
          : '<span class="remove"></span>';
      return `<div class="seat"><i style="background:${SEAT_COLORS[i]}"></i><span class="name">${esc(seatName(i, c))}</span>${kind}${remove}</div>`;
    })
    .join('');
  ui.addSeat.hidden = seats.length >= MAX_SEATS;
  renderModes();
}

/** The mode the next match plays: the saved choice, while it is unlocked. */
function nextMode(): ModeId {
  const m = save.data.mode;
  return isUnlocked(m, save.data.bests) ? m : 'classic';
}

/** Each mode with its best stars, or what it takes to unlock it. */
function renderModes() {
  const { bests } = save.data;
  const total = totalStars(bests);
  const on = nextMode();
  ui.modes.innerHTML = MODES.map((m) => {
    const open = isUnlocked(m.id, bests);
    const side = open
      ? `<span class="stars">${starText(starsFor(m.id, bests[m.id]))}</span>`
      : `<span class="lock">🔒 ${m.unlockAt - total} ★ to go</span>`;
    const cls = ['mode', m.id === on ? 'on' : '', open ? '' : 'locked'].filter(Boolean).join(' ');
    return `<button type="button" class="${cls}" data-mode="${m.id}"><b>${m.title}</b>${side}<small>${m.blurb}</small></button>`;
  }).join('');
}

ui.modes.addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-mode]')?.dataset.mode as ModeId | undefined;
  if (!id) return;
  if (!isUnlocked(id, save.data.bests)) {
    audio.blip(200, 90, { type: 'square', gain: 0.12 });
    ui.modes.querySelector(`[data-mode="${id}"] small`)!.textContent = `Earn ${modeDef(id).unlockAt} ★ to unlock`;
    return;
  }
  audio.blip(520, 40, { gain: 0.2 });
  save.update((d) => {
    d.mode = id;
  });
  renderModes();
});
ui.seats.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const seat = t.closest<HTMLElement>('[data-seat]')?.dataset.seat;
  const remove = t.closest<HTMLElement>('[data-remove]')?.dataset.remove;
  if (seat) seats[Number(seat)] = SEAT_CHOICES[(SEAT_CHOICES.indexOf(seats[Number(seat)]!) + 1) % SEAT_CHOICES.length]!;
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
  gameOverToken++;
  sim = idleHall();
  scene.reset(sim, true);
  renderPlayers();
  renderSetup();
  clearPins();
  ui.setup.hidden = false;
  for (const el of [ui.controls, ui.panel, ui.hint, ui.pass]) el.hidden = true;
}

function startMatch(seed = (Date.now() ^ (save.data.played * 7919)) >>> 0) {
  gameOverToken++;
  sim = new DeclareSim(toSeats(seats), seed, nextMode());
  playing = true;
  held = null;
  ui.setup.hidden = true;
  ui.over.hidden = true;
  clearPins();
  scene.reset(sim);
  renderPlayers();
  save.update((d) => {
    d.seats = [...seats];
  });
}

// --- HUD -------------------------------------------------------------------------------------------
/** Room for the players strip (it wraps onto a second row at a big table), the panel under it, and the button. */
function measure() {
  const css = getComputedStyle(document.documentElement);
  const top = parseFloat(css.getPropertyValue('--safe-top')) || 0;
  const bottom = parseFloat(css.getPropertyValue('--safe-bottom')) || 0;
  const strip = Math.max(28, ui.players.offsetHeight);
  document.documentElement.style.setProperty('--rows', `${strip - 28}px`);
  scene?.setMargins({ top: top + strip + 92, bottomTable: bottom + 104, bottomHall: bottom + 6 });
}
new ResizeObserver(measure).observe(ui.players);
window.addEventListener('resize', measure);

function renderPlayers() {
  ui.players.classList.toggle('many', sim.players.length > 4);
  ui.players.innerHTML = !playing
    ? ''
    : sim.players
        .map((p) => {
          const cls = ['chip', sim.current === p.index && !sim.finished ? 'current' : ''];
          return `<span class="${cls.filter(Boolean).join(' ')}"><i style="background:${SEAT_COLORS[p.index]}"></i>${esc(p.name)} <b>${p.points}</b></span>`;
        })
        .join('');
}

function announce(text: string, sub = '', ms = 1300) {
  ui.big.innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
  ui.big.classList.add('show');
  clearTimeout(bigTimer);
  bigTimer = setTimeout(() => ui.big.classList.remove('show'), ms);
}

const who = (k: number) => sim.players[k]!.name;
const people = () => sim.players.filter((p) => p.kind === 'human').length;

/** What to do, in words. */
function panel(title: string, text: string, picture: ForbiddenName | null) {
  if (ui.panelTitle.textContent !== title) ui.panelTitle.textContent = title;
  if (ui.panelText.textContent !== text) ui.panelText.textContent = text;
  ui.panel.classList.toggle('quiet', !picture);
  if (picture && ui.panelPicture.dataset.of !== picture) {
    ui.panelPicture.dataset.of = picture;
    ui.panelPicture.src = pictureOf(picture);
  }
}

const anchor = { x: 0, y: 0 };
const place = (el: HTMLElement) => {
  el.style.transform = `translate(${anchor.x.toFixed(1)}px, ${anchor.y.toFixed(1)}px)`;
};
let ticked = 0;
let lastView = '';
function renderHud() {
  if (!playing) return;
  if (scene.view !== lastView) {
    if (lastView) flash();
    lastView = scene.view;
    document.body.classList.toggle('hall', lastView === 'hall');
  }
  const p = sim.currentPlayer;
  const wait = scene.busy;
  const packing = sim.humanPacking && !wait;
  ui.panel.hidden = sim.finished || wait || sim.phase === 'pass';
  ui.controls.hidden = !packing || lifecycle.isPaused;
  const passing = sim.phase === 'pass' && !wait;
  if (passing && ui.pass.hidden) {
    ui.passColor.style.background = SEAT_COLORS[p.index]!;
    ui.passName.textContent = p.index === 0 ? 'Player 1' : p.name;
    ui.passPicture.src = pictureOf(sim.forbidden);
    ui.passText.textContent = `Take the phone and hide ${the(sim.forbidden)} in your suitcase. Everybody else: look away!`;
  }
  ui.pass.hidden = !passing;

  const mine = sim.players[sim.owner]!;
  const what = the(sim.forbidden);
  switch (sim.phase) {
    case 'pack':
      panel(`Hide ${what}`, 'Below is what the others will see', sim.forbidden);
      break;
    case 'roll':
      panel(
        mine.index === 0 ? 'Your bag' : `${mine.name}’s bag`,
        mine.kind === 'human' ? 'Act natural' : 'Rolling in',
        null,
      );
      break;
    case 'spot':
      if (p.kind === 'human') {
        const text = people() > 1 ? `${p.index === 0 ? 'Player 1' : p.name}, you have one tap` : 'You have one tap';
        panel(`Find ${what}`, text, sim.forbidden);
      } else panel(mine.index === 0 ? 'Act natural' : `${mine.name}’s bag`, `${p.name} is looking …`, null);
      break;
    case 'reveal':
      panel(mine.index === 0 ? 'Your bag' : `${mine.name}’s bag`, `There is ${what}!`, sim.forbidden);
      break;
  }
  const timed = packing || sim.humanLooking;
  ui.timer.parentElement!.style.visibility = timed ? 'visible' : 'hidden';
  const whole = sim.phase === 'pack' ? sim.rules.packSeconds : sim.rules.spotSeconds;
  ui.timer.style.transform = `scaleX(${clamp01(sim.timeLeft / whole).toFixed(3)})`;
  ui.timer.parentElement!.classList.toggle('hurry', sim.timeLeft < 5);
  const second = Math.ceil(sim.timeLeft);
  if (timed && second <= 5 && second !== ticked) audio.blip(second === 1 ? 1200 : 900, 40, { gain: 0.14 });
  ticked = timed ? second : 0;

  // What to hide, pointed out until the player gets going.
  const c = packing ? sim.contraband(sim.current) : null;
  const point = !!c && showHint && !touched && sim.rules.packSeconds - sim.timeLeft > 0.7;
  ui.hint.hidden = !point;
  if (point) {
    scene.spot(c.x, c.y, anchor);
    place(ui.hint);
  }
  for (const pin of pins) {
    scene.spot(pin.x, pin.y, anchor);
    place(pin.el);
  }
}
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function flash() {
  ui.fade.classList.remove('now');
  void ui.fade.offsetWidth;
  ui.fade.classList.add('now');
}

// --- taps on the monitor -------------------------------------------------------------------------------
const pins: { el: HTMLElement; player: number; x: number; y: number }[] = [];
function clearPins() {
  pins.length = 0;
  ui.pins.innerHTML = '';
}
function addPin(player: number, x: number, y: number, hit: boolean) {
  const old = pins.find((p) => p.player === player);
  if (old) {
    old.el.classList.toggle('hit', hit);
    return;
  }
  const el = document.createElement('div');
  el.className = `pin${hit ? ' hit' : ''}`;
  el.style.setProperty('--color', SEAT_COLORS[player]!);
  el.innerHTML = `<i></i><b>${esc(who(player))}</b>`;
  ui.pins.append(el);
  pins.push({ el, player, x, y });
}

function onEvent(e: SimEvent) {
  scene.event(e, sim);
  switch (e.type) {
    case 'round':
      if (e.round > 1 || people() > 1) announce(`Round ${e.round}`, `of ${sim.rounds}`, 1100);
      break;
    case 'pack':
      touched = false;
      held = null;
      clearPins();
      renderPlayers();
      audio.blip(523, 70, { gain: 0.25 });
      audio.blip(784, 90, { gain: 0.25, delayMs: 90 });
      break;
    case 'zipped':
      held = null;
      audio.blip(500, 420, { type: 'sawtooth', slideTo: 1500, gain: 0.05 });
      audio.blip(150, 160, { type: 'triangle', slideTo: 60, gain: 0.45, delayMs: 640 });
      break;
    case 'roll':
      clearPins();
      audio.blip(70, 1500, { type: 'sawtooth', slideTo: 95, gain: 0.05 });
      audio.blip(1046, 120, { gain: 0.16, delayMs: 1250 });
      break;
    case 'look':
      renderPlayers();
      if (sim.players[e.player]!.kind === 'human') audio.blip(784, 70, { gain: 0.25 });
      break;
    case 'tap': {
      const t = sim.taps.at(-1)!;
      audio.blip(t.player === 0 ? 660 : 480, 60, { gain: 0.22 });
      // With several people at the phone it stays a secret: the next one is still to look.
      if (sim.players[t.player]!.kind === 'human' && people() === 1 && t.x !== null) addPin(t.player, t.x, t.y!, false);
      break;
    }
    case 'reveal': {
      for (const t of sim.taps) if (t.x !== null) addPin(t.player, t.x, t.y!, t.hit);
      renderPlayers();
      const n = sim.taps.length;
      if (e.hits.length) {
        const all = e.hits.length === n;
        const text = n === 1 ? 'Found it!' : all ? 'Caught!' : `${e.hits.length} of ${n} saw it`;
        announce(text, `+1 for ${e.hits.map(who).join(', ')}`, 2000);
        [880, 620, 880, 620].forEach((f, i) => audio.blip(f, 130, { type: 'square', gain: 0.06, delayMs: i * 150 }));
      } else {
        const points = e.fooled + (e.sweep ? 1 : 0);
        announce('Waved through!', `+${points} for ${who(e.owner)}`, 2000);
        [523, 659, 784, 1046].forEach((f, i) => audio.blip(f, 130, { gain: 0.24, delayMs: i * 90 }));
      }
      break;
    }
    case 'win':
      void gameOver();
      break;
  }
}

async function gameOver() {
  const s = sim;
  const token = ++gameOverToken;
  const score = s.players[0]!.points;
  const def = modeDef(s.mode);
  const before = { ...save.data.bests };
  const won = s.winner === 0;
  save.update((d) => {
    d.played += 1;
    d.bests[s.mode] = Math.max(d.bests[s.mode], score);
    if (won) d.wins += 1;
  });
  renderPlayers();
  ui.overTitle.textContent = won ? 'You win!' : `${who(s.winner!)} wins`;
  ui.overPlaces.innerHTML = [...s.players]
    .sort((a, b) => a.place! - b.place!)
    .map(
      (p) =>
        `<li><b>${p.place}</b><i style="background:${SEAT_COLORS[p.index]}"></i>${esc(p.name)}<span>${p.points} ${p.points === 1 ? 'point' : 'points'}</span></li>`,
    )
    .join('');
  const stars = starsFor(s.mode, score);
  ui.overStars.innerHTML = [0, 1, 2].map((i) => `<i class="${i < stars ? 'on' : ''}">★</i>`).join('');
  ui.overStars.setAttribute('aria-label', `${stars} of 3 stars`);
  const record = score > before[s.mode];
  ui.overStats.textContent = `${s.players[0]!.finds} found, ${s.players[0]!.fooled} fooled${record ? ' · new best!' : ''}`;
  const opened = newlyUnlocked(before, save.data.bests);
  ui.overMode.textContent = `New mode: ${opened.map((m) => m.title).join(' · ')}`;
  ui.overMode.hidden = !opened.length;
  ui.overBoard.textContent = 'Leaderboard …';
  ui.overUnlocked.hidden = true;
  if (won) [0, 4, 7, 12].forEach((st, i) => audio.blip(523.25 * 2 ** (st / 12), 150, { delayMs: i * 95, gain: 0.3 }));
  setTimeout(() => {
    if (token === gameOverToken) ui.over.hidden = false;
  }, 1600);

  const earned = ACHIEVEMENTS.filter((a) => a.earned(s));
  const [submit, unlocks] = await Promise.all([
    solo.submit(def.board, score),
    Promise.all(earned.map(async (a) => ({ a, r: await solo.unlock(a.key) }))),
  ]);
  const top = await solo.top(def.board, { scope: 'global', limit: 10 });
  if (token !== gameOverToken) return;
  const fresh = unlocks.filter((u) => u.r.unlocked && !u.r.alreadyHad).map((u) => u.a.title);
  if (fresh.length) {
    ui.overUnlocked.textContent = `Unlocked: ${fresh.join(' · ')}`;
    ui.overUnlocked.hidden = false;
  }
  const me = solo.findMe(top.entries);
  const best = Math.max(me?.score ?? 0, submit.best ?? 0, save.data.bests[s.mode]);
  ui.overBoard.textContent =
    submit.source === 'local' || top.source === 'local'
      ? `${rally.isHosted ? 'Leaderboard unavailable' : 'Offline'} · best ${best}`
      : me
        ? `Best ${me.score} · #${me.rank} global`
        : `Best ${best} · not in the top ${top.entries.length || 10}`;
}

// --- input -----------------------------------------------------------------------------------------
const mayPlay = () => playing && !lifecycle.isPaused && !lifecycle.isExiting && !scene.busy;
/** The thing in hand, and whether it has been anywhere: let go where it was picked up, it turns. */
let held: { id: number; x: number; y: number; moved: boolean } | null = null;
/** Whether this packer has touched anything yet. */
let touched = false;

const rect = () => ui.canvas.getBoundingClientRect();
ui.canvas.addEventListener('pointerdown', (e) => {
  if (!mayPlay() || held) return;
  const [x, y] = [e.clientX - rect().left, e.clientY - rect().top];
  if (sim.humanLooking) {
    const at = scene.aim(x, y);
    if (at) sim.tap(at.x, at.y);
    return;
  }
  if (!sim.humanPacking) return;
  const id = scene.grab(x, y);
  if (id === null) return;
  ui.canvas.setPointerCapture(e.pointerId);
  held = { id, x, y, moved: false };
  touched = true;
  // On top, where it can be seen.
  sim.move(id, {});
  audio.blip(420, 40, { gain: 0.18 });
});
ui.canvas.addEventListener('pointermove', (e) => {
  if (!held || !mayPlay()) return;
  const [x, y] = [e.clientX - rect().left, e.clientY - rect().top];
  if (!held.moved && Math.hypot(x - held.x, y - held.y) < 7) return;
  held.moved = true;
  const to = scene.drag(x, y);
  if (to) sim.move(held.id, to);
});
const letGo = (e: PointerEvent) => {
  if (!held) return;
  const { id, moved } = held;
  held = null;
  scene.drop();
  if (!mayPlay() || !sim.humanPacking) return;
  if (moved) audio.blip(190, 80, { type: 'triangle', slideTo: 110, gain: 0.3 });
  else if (e.type === 'pointerup') turn(id);
};
ui.canvas.addEventListener('pointerup', letGo);
ui.canvas.addEventListener('pointercancel', letGo);
function turn(id: number) {
  const item = sim.bag.find((p) => p.id === id);
  if (item && sim.move(id, { angle: item.angle - Math.PI / 4 })) audio.blip(640, 45, { gain: 0.2 });
}
ui.zip.addEventListener('click', () => {
  if (mayPlay()) sim.zip();
});
ui.passReady.addEventListener('click', () => {
  if (mayPlay() && sim.ready()) audio.blip(660, 80, { gain: 0.3 });
});

function update(dt: number) {
  if (playing && !hold && !scene.busy && !lifecycle.isPaused && !lifecycle.isExiting)
    for (const e of sim.advance(dt)) onEvent(e);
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
    round: sim.round,
    points: sim.players[0]!.points,
    mode: sim.mode,
    stars: totalStars(save.data.bests),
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
const telemetryTimer = setInterval(() => rally.telemetry.report('declare', collect()), TELEMETRY_MS);

// --- boot ------------------------------------------------------------------------------------------
async function boot() {
  const saved = save.load().catch(() => save.data);
  loader.stage('models');
  const models = await loadDeclareModels(app, (f, bytes) => loader.progress(f, bytes));
  loader.stage('hall');
  app.start();
  scene = createDeclareScene(app, models, LOWFX ? { shadows: false, effects: false } : {});
  if (quality) scene.setQuality(quality);
  measure();
  app.on('update', update);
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
      (err: unknown) => console.warn('[declare] menu.define failed', err),
    );
  } else {
    applySafeAreaVars(safeArea());
  }
  measure();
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
  (window as unknown as { __declare: unknown }).__declare = {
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
    get view() {
      return scene.view;
    },
    get busy() {
      return scene.busy;
    },
    get mode() {
      return playing ? sim.mode : nextMode();
    },
    get stars() {
      return totalStars(save.data.bests);
    },
    get paused() {
      return lifecycle.isPaused;
    },
    get save() {
      return { ...save.data, version: save.version };
    },
    get metrics() {
      return collect();
    },
    /** CSS px of a place in the case: in the case itself while packing, on the monitor while looking. */
    where(x: number, y: number) {
      const p = { x: 0, y: 0 };
      scene.spot(x, y, p);
      return p;
    },
    /** The thing a finger there would pick up, or null: another may lie on top of the one that is meant. */
    under(x: number, y: number) {
      const id = scene.grab(x, y);
      scene.drop();
      return id;
    },
    /** Set best matches (stars) by hand, e.g. to unlock a mode in the e2e. */
    setBests(bests: Partial<Progress['bests']>) {
      save.update((d) => {
        Object.assign(d.bests, bests);
      });
      renderModes();
    },
    /** Run the match `seconds` ahead at once (bots play; events reach the HUD). */
    skip(seconds: number) {
      for (let t = 0; t < seconds && !sim.finished; t += 1 / 60) {
        for (const e of sim.advance(1 / 60)) onEvent(e);
        scene.sync(sim, 1 / 60);
      }
    },
    start(choices: SeatChoice[], seed?: number) {
      seats = [...choices];
      startMatch(seed);
    },
    hold(on: boolean) {
      hold = on;
    },
    artView(view: { zoom: number; dx?: number; dy?: number } | null) {
      scene.setArtView(view);
    },
  };
}
