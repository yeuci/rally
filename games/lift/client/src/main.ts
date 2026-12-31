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
import { loadLiftModels } from './models.ts';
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
import { SEAT_COLORS, type LiftScene, createLiftScene } from './scene.ts';
import {
  KG,
  KINDS,
  LiftSim,
  MAX_SEATS,
  type ModeId,
  PASSENGERS,
  type PassengerKind,
  type Seat,
  type SimEvent,
} from './sim.ts';

const TELEMETRY_MS = 10_000;
const CHOICE_LABEL: Record<SeatChoice, string> = {
  human: 'Pass & play',
  easy: 'Bot · Easy',
  normal: 'Bot · Normal',
  hard: 'Bot · Hard',
};

const ACHIEVEMENTS: { key: string; title: string; earned: (s: LiftSim) => boolean }[] = [
  { key: 'first_win', title: 'Going Up', earned: (s) => s.winner === 0 },
  {
    key: 'beat_five',
    title: 'Penthouse',
    earned: (s) => s.winner === 0 && s.players.length === 6 && s.players.slice(1).every((p) => p.kind === 'bot'),
  },
  { key: 'heavy_800', title: 'Heavy Lifting', earned: (s) => s.players[0]!.carried * KG >= 800 },
  { key: 'last_strand', title: 'Hanging by a Thread', earned: (s) => s.players[0]!.onLastStrand > 0 },
  { key: 'full_table', title: 'Full House', earned: (s) => s.players.filter((p) => p.kind === 'human').length >= 4 },
  { key: 'blind_win', title: 'Flying Blind', earned: (s) => s.mode === 'blind' && s.winner === 0 },
];

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('stage'),
  players: $('players'),
  sign: $('sign'),
  turnName: $('turn-name'),
  timer: $('timer-bar'),
  big: $('big'),
  tags: $('tags'),
  controls: $('controls'),
  stop: $<HTMLButtonElement>('stop'),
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
 * Dev only: `?lowfx=1` draws at most 15 fps at DPR 1, without clustered lighting, MSAA or shadows (src/lowfx.ts). The
 * Playwright e2e uses it: CI renders WebGL in software on a small runner.
 */
const params = new URLSearchParams(location.search);
const LOWFX = import.meta.env.DEV && params.has('lowfx') && params.get('lowfx') !== '0';

const loader = createBootProgress({
  host: rally,
  veil: { root: ui.loading, bar: ui.loadingBar, label: ui.loadingLabel, detail: ui.loadingDetail },
  stages: [
    { id: 'start', label: 'Calling the lift', weight: 1 },
    { id: 'models', label: 'Waking the passengers', weight: 5 },
    { id: 'lobby', label: 'Polishing the brass', weight: 2 },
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
let scene: LiftScene;

// --- services --------------------------------------------------------------------------------------
const save = createSave<Progress>(rally, 'progress', parseProgress(null), {
  debounceMs: 800,
  parse: (raw) => parseProgress(raw),
  onError: (err) => console.warn('[lift] save failed', err),
});
const solo = createSolo(rally, { user: () => rally.context?.user ?? null });
const audio = createAudio();
const metrics = createFrameMetrics(2000);
app.on('frameend', () => metrics.tick());

// --- state -----------------------------------------------------------------------------------------
/** Before the first match: an empty lift stands behind the setup card, not running. */
let sim = idleLift();
let playing = false;
let seats: SeatChoice[] = [...save.data.seats];
let chosen: PassengerKind | null = null;
let readyMs = -1;
let gameOverToken = 0;
let bigTimer: ReturnType<typeof setTimeout> | undefined;
/** Dev only (store art): the sim stands still while the scene keeps rendering. */
let hold = false;

function idleLift(): LiftSim {
  const s = new LiftSim(toSeats(['human', 'normal']), 1);
  s.advance(0.25);
  while (s.phase === 'arrive') s.advance(0.25);
  return s;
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
  // One phone: the turn timer stops while the host's game menu is open.
  pauseWhileMenuOpen: true,
});

const MENU = {
  settings: [
    { type: 'toggle' as const, key: 'confirmSend', label: 'Ask before squeezing somebody in', default: false },
  ],
  help: [
    {
      title: 'One at a time',
      text: 'On your turn, tap one of your five passengers. The dots show how heavy they are.',
    },
    {
      title: 'Listen to the cable',
      text: 'It has five strands. They part one by one as the lift fills up. When the last one goes, so does the lift.',
    },
    { title: "Don't be the one", text: 'Whoever snaps the cable is out. Then a new lift comes for the rest.' },
    {
      title: 'Nobody knows the limit',
      text: 'Every lift holds a little more or less. The dial turns red where it may snap.',
    },
    { title: 'Stop at a floor', text: 'Once per lift you can let the last two passengers out instead.' },
    { title: 'Be bold', text: 'What you squeeze in without snapping the cable counts for the leaderboard.' },
  ],
};
let confirmSend = false;
let quality: { shadows: boolean; effects: boolean } | null = null;
function applySettings(s: PlayerSettings) {
  audio.volume = effectsVolume(s);
  confirmSend = s.game.confirmSend === true;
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
  sim = idleLift();
  scene.reset(sim);
  renderPlayers();
  renderSetup();
  ui.setup.hidden = false;
  ui.controls.hidden = true;
  ui.sign.hidden = true;
  ui.tags.hidden = true;
}

function startMatch(seed = (Date.now() ^ (save.data.played * 7919)) >>> 0) {
  gameOverToken++;
  sim = new LiftSim(toSeats(seats), seed, nextMode());
  playing = true;
  chosen = null;
  lastTurn = '';
  ui.setup.hidden = true;
  ui.over.hidden = true;
  ui.tags.hidden = false;
  scene.reset(sim);
  renderPlayers();
  save.update((d) => {
    d.seats = [...seats];
  });
  if (sim.mode === 'classic') announce('Going up!', "Don't snap the cable");
  else announce(modeDef(sim.mode).title, 'Only the cable tells');
}

// --- HUD -------------------------------------------------------------------------------------------
ui.tags.innerHTML = KINDS.map((k) => {
  const { label, weight } = PASSENGERS[k];
  return `<div class="tag" data-kind="${k}" hidden><b>${label}</b><span>${'<i></i>'.repeat(weight)}</span></div>`;
}).join('');
const tags = new Map(
  [...ui.tags.children].map((el) => [(el as HTMLElement).dataset.kind as PassengerKind, el as HTMLElement]),
);

/** Room for the players strip above the dial (it wraps onto a second row at a big table) and the button below. */
const inset = { top: 0, bottom: 0 };
function measure() {
  const css = getComputedStyle(document.documentElement);
  inset.top = parseFloat(css.getPropertyValue('--safe-top')) || 0;
  inset.bottom = parseFloat(css.getPropertyValue('--safe-bottom')) || 0;
  scene?.setMargins({ top: inset.top + 20 + Math.max(28, ui.players.offsetHeight), bottom: inset.bottom + 128 });
}
new ResizeObserver(measure).observe(ui.players);
window.addEventListener('resize', measure);

function renderPlayers() {
  ui.players.innerHTML = !playing
    ? ''
    : sim.players
        .map((p) => {
          const cls = ['chip', p.alive ? '' : 'out', sim.current === p.index && !sim.finished ? 'current' : ''];
          return `<span class="${cls.filter(Boolean).join(' ')}"><i style="background:${SEAT_COLORS[p.index]}"></i>${esc(p.name)}</span>`;
        })
        .join('');
}

function announce(text: string, sub = '', ms = 1300) {
  ui.big.innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
  ui.big.classList.add('show');
  clearTimeout(bigTimer);
  bigTimer = setTimeout(() => ui.big.classList.remove('show'), ms);
}

const anchor = { x: 0, y: 0, scale: 60 };
let lastTurn = '';
function renderHud() {
  if (!playing) return;
  scene.sign(anchor);
  ui.sign.hidden = sim.finished;
  ui.sign.style.transform = `translate(${anchor.x.toFixed(1)}px, ${anchor.y.toFixed(1)}px)`;
  ui.sign.style.setProperty('--unit', `${anchor.scale.toFixed(1)}px`);
  const p = sim.currentPlayer;
  const choosing = sim.phase === 'choose';
  const key = `${sim.current}/${sim.phase === 'arrive'}/${sim.lift}`;
  if (key !== lastTurn) {
    lastTurn = key;
    ui.turnName.textContent =
      sim.phase === 'arrive'
        ? `Lift ${sim.lift}`
        : p.index === 0
          ? 'Your turn'
          : p.kind === 'bot'
            ? p.name
            : `${p.name}'s turn`;
  }
  const human = p.kind === 'human';
  ui.timer.parentElement!.style.visibility = choosing && human ? 'visible' : 'hidden';
  const left = Math.max(0, sim.turnLeft / sim.rules.turnSeconds);
  ui.timer.style.transform = `scaleX(${left.toFixed(3)})`;
  ui.timer.parentElement!.classList.toggle('hurry', left < 0.3);

  ui.controls.hidden = !sim.humanChoosing || lifecycle.isPaused;
  ui.stop.disabled = !sim.canStop;
  const label = p.canStop ? 'The last two get out' : 'You used it in this lift';
  const small = ui.stop.lastElementChild!;
  if (small.textContent !== label) small.textContent = label;

  ui.tags.classList.toggle('waiting', !sim.humanChoosing);
  for (const [kind, el] of tags) {
    const shown = choosing && scene.tag(kind, anchor);
    el.hidden = !shown;
    if (!shown) continue;
    el.style.transform = `translate(${anchor.x.toFixed(1)}px, ${anchor.y.toFixed(1)}px)`;
    el.classList.toggle('chosen', kind === chosen);
  }
}

const who = (k: number) => sim.players[k]!.name;
const PINGS = ['', 'One strand left!', 'Creeeak!', 'Ping!', 'Ping!'];
function onEvent(e: SimEvent) {
  scene.event(e, sim);
  switch (e.type) {
    case 'arrive':
      if (e.lift > 1) announce('New lift!', `${sim.alive.length} players left`);
      audio.blip(330, 700, { type: 'triangle', slideTo: 220, gain: 0.12 });
      audio.blip(988, 260, { gain: 0.25, delayMs: 1350 });
      break;
    case 'turn':
      renderPlayers();
      choose(null);
      if (sim.players[e.player]!.kind === 'human') audio.blip(784, 70, { gain: 0.25 });
      break;
    case 'board':
      audio.blip(420, 70, { gain: 0.16 });
      audio.blip(420, 180, { type: 'triangle', slideTo: 760, gain: 0.2, delayMs: 620 });
      break;
    case 'inside': {
      const w = PASSENGERS[e.rider.kind].weight;
      audio.blip(230 - w * 22, 160, { type: 'triangle', slideTo: 90 - w * 6, gain: 0.35 });
      audio.blip(150 + Math.random() * 40, 380, {
        type: 'sawtooth',
        slideTo: 95,
        gain: 0.02 + 0.05 * sim.dial,
        delayMs: 160,
      });
      break;
    }
    case 'strand':
      audio.blip(1900, 70, { type: 'square', slideTo: 700, gain: 0.14 });
      audio.blip(1200 - (4 - e.left) * 150, 420, { type: 'triangle', slideTo: 300, gain: 0.25, delayMs: 30 });
      if (e.left > 0) announce(PINGS[e.left]!, '', 800);
      break;
    case 'floor':
      announce('Ding!', `${who(e.player)} ${e.player === 0 ? 'let' : 'lets'} two people out`, 1500);
      audio.blip(988, 300, { gain: 0.3 });
      audio.blip(784, 420, { gain: 0.3, delayMs: 240 });
      break;
    case 'snap':
      announce('SNAP!', `${who(e.player)} snapped the cable`, 1500);
      audio.blip(2400, 60, { type: 'square', slideTo: 300, gain: 0.25 });
      audio.blip(880, 1150, { type: 'sawtooth', slideTo: 90, gain: 0.16, delayMs: 60 });
      break;
    case 'out':
      renderPlayers();
      break;
    case 'win':
      void gameOver();
      break;
  }
}
app.on('lift:crash', () => {
  announce('Soft landing!', 'They landed on the laundry', 1500);
  audio.blip(80, 520, { type: 'square', slideTo: 34, gain: 0.4 });
  audio.blip(160, 260, { type: 'sawtooth', slideTo: 50, gain: 0.2 });
});

async function gameOver() {
  const s = sim;
  const token = ++gameOverToken;
  const score = s.players[0]!.carried * KG;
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
        `<li><b>${p.place}</b><i style="background:${SEAT_COLORS[p.index]}"></i>${esc(p.name)}<span>${p.carried * KG} kg</span></li>`,
    )
    .join('');
  const stars = starsFor(s.mode, score);
  ui.overStars.innerHTML = [0, 1, 2].map((i) => `<i class="${i < stars ? 'on' : ''}">★</i>`).join('');
  ui.overStars.setAttribute('aria-label', `${stars} of 3 stars`);
  const record = score > before[s.mode] && score > 0;
  ui.overStats.textContent = `You squeezed in ${score} kg${record ? ' · new best!' : ''}`;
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
      ? `${rally.isHosted ? 'Leaderboard unavailable' : 'Offline'} · best ${best} kg`
      : me
        ? `Best ${me.score} kg · #${me.rank} global`
        : `Best ${best} kg · not in the top ${top.entries.length || 10}`;
}

// --- input -----------------------------------------------------------------------------------------
const mayPlay = () => playing && sim.humanChoosing && !lifecycle.isPaused && !lifecycle.isExiting;

function choose(kind: PassengerKind | null) {
  chosen = kind;
  scene.select(kind);
}
function send(kind: PassengerKind | null) {
  if (kind && mayPlay()) sim.send(kind);
}
function stopAtFloor() {
  if (mayPlay()) sim.stop();
}
createInput(
  ui.canvas,
  {
    onTap: (e) => {
      if (!mayPlay()) return;
      const kind = scene.pick(e.x, e.y);
      if (!kind || kind === chosen || !confirmSend) return kind ? send(kind) : choose(null);
      choose(kind);
      audio.blip(620, 35, { gain: 0.2 });
    },
  },
  { keyboard: false },
);
ui.stop.addEventListener('click', stopAtFloor);
window.addEventListener('keydown', (e) => {
  if (!mayPlay()) return;
  const { hand } = sim.currentPlayer;
  const at = chosen ? hand.indexOf(chosen) : -1;
  const digit = /^Digit([1-5])$/.exec(e.code);
  if (e.code === 'ArrowRight') choose(hand[(at + 1) % hand.length]!);
  else if (e.code === 'ArrowLeft') choose(hand[(Math.max(at, 0) - 1 + hand.length) % hand.length]!);
  else if (digit) choose(hand[Number(digit[1]) - 1] ?? chosen);
  else if (e.code === 'Space' || e.code === 'Enter') send(chosen);
  else if (e.code === 'KeyS') stopAtFloor();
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
    turns: sim.turns,
    lift: sim.lift,
    inside: sim.inside.length,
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
const telemetryTimer = setInterval(() => rally.telemetry.report('lift', collect()), TELEMETRY_MS);

// --- boot ------------------------------------------------------------------------------------------
async function boot() {
  const saved = save.load().catch(() => save.data);
  loader.stage('models');
  const models = await loadLiftModels(app, (f, bytes) => loader.progress(f, bytes));
  loader.stage('lobby');
  app.start();
  scene = createLiftScene(app, models, LOWFX ? { shadows: false, effects: false } : {});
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
      (err: unknown) => console.warn('[lift] menu.define failed', err),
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
  (window as unknown as { __lift: unknown }).__lift = {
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
    /** CSS px in the middle of a waiting passenger (where a player would tap). */
    where(kind: PassengerKind) {
      const p = { x: 0, y: 0 };
      if (!scene.tag(kind, p)) return null;
      return { x: p.x, y: p.y - 30 };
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
