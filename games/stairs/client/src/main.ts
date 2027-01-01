import {
  applyLowFx,
  applySafeAreaVars,
  bindSettings,
  createApp,
  createAudio,
  createBootProgress,
  createFrameMetrics,
  createLifecycle,
  createNetStatus,
  effectsVolume,
  graphicsPreset,
  jsHeapMb,
  matchmakingLabel,
  rememberGraphics,
  rememberedGraphics,
  round,
  safeArea,
} from '@rally/game-kit';
import { rally, type MenuPlayer, type PlayerSettings } from '@rally/sdk';
import {
  ClientMessage,
  FRAME_HZ,
  Mode,
  READY_TIME,
  TOP,
  type Action,
  type DevCommand,
  type MatchRules,
  type StairsPlayerView,
  type StairsStateView,
} from '@rally/game-stairs-server';
import { Forecast, type News, type Shown } from './forecast.ts';
import { type Leap, PER_STEP, isTap, leapOf } from './gesture.ts';
import { createHud } from './hud.ts';
import type { LocalMatch } from './local.ts';
import { loadStairsModels } from './models.ts';
import { connect, type Net } from './net.ts';
import { MatchResultView } from './result.ts';
import { type ClimberShow, type StairsScene, createStairsScene, isRisky } from './scene.ts';

const TELEMETRY_MS = 10_000;
/** Reconnection grace the room grants (RallyRoom.reconnectSeconds); reported to the host for "Rejoin match?". */
const RECONNECT_TTL_SEC = 60;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('stage'),
  tags: $('tags'),
  exit: $<HTMLButtonElement>('exit'),
  paused: $('paused'),
  loading: $('loading'),
  loadingBar: $('loading-bar'),
  loadingLabel: $('loading-label'),
  loadingDetail: $('loading-detail'),
};
const params = new URLSearchParams(location.search);
/** Dev only: `?art=1` runs a whole match on this page (src/local.ts) for the store art; `?solo` is one to play. */
const ART = import.meta.env.DEV && params.has('art');
const SOLO = import.meta.env.DEV && params.has('solo');
/** Dev only: `?lowfx=1` draws at most 15 fps at DPR 1, without MSAA, shadows or effects (the e2e). */
const LOWFX = import.meta.env.DEV && !ART && params.has('lowfx') && params.get('lowfx') !== '0';

const loader = createBootProgress({
  host: rally,
  veil: { root: ui.loading, bar: ui.loadingBar, label: ui.loadingLabel, detail: ui.loadingDetail },
  stages: [
    { id: 'start', label: 'Starting the game', weight: 1 },
    { id: 'models', label: 'Soaping the stairs', weight: 8 },
    { id: 'match', label: 'Finding players', weight: 3 },
    { id: 'join', label: 'Joining the match', weight: 2 },
  ],
});
const bootStart = performance.now();

// --- engine, scene, HUD, input -----------------------------------------------------------------------
/** The game menu sets DPR, shadows and effects live; MSAA and clustered lighting are fixed at boot from last time. */
const FIXED_GRAPHICS = LOWFX || ART;
const bootGraphics = graphicsPreset(rememberedGraphics());
const { app, setMaxPixelRatio } = createApp({
  canvas: ui.canvas,
  antialias: bootGraphics.antialias,
  maxPixelRatio: bootGraphics.maxPixelRatio,
  ...(ART ? { maxPixelRatio: 3, antialias: true } : {}),
  ...(LOWFX ? { maxPixelRatio: 1, antialias: false } : {}),
});
if (LOWFX) applyLowFx(app);
else if (!FIXED_GRAPHICS && !bootGraphics.clusteredLighting) app.scene.clusteredLightingEnabled = false;
loader.stage('models');
/** Made once the models are here (`boot`). */
let scene: StairsScene | null = null;
const hud = createHud({ start: () => net?.start() });
const audio = createAudio();
const metrics = createFrameMetrics(2000);
app.on('frameend', () => metrics.tick());

// --- netcode state -------------------------------------------------------------------------------------
let net: Net | null = null;
/** Matchmaking + socket join in flight (exit must wait for it, then leave, or the seat is held as a ghost). */
let joining: Promise<Net> | null = null;
let local: LocalMatch | null = null;
let localHold = false;
let me = '';
let readyMs = -1;
let exiting = false;
/** Everybody as they are when what we do gets there. */
const forecast = new Forecast();
const results = new MatchResultView();
let lastResult: unknown = null;
let lastPhase = '';
let lastCount = -1;
let lastWave = '';
let leaps = 0;
let grabs = 0;
const seen: Record<string, number> = {};

const currentState = (): StairsStateView | null => {
  if (local) return local.state;
  const s = net?.state;
  return s?.players ? s : null;
};

// --- the finger --------------------------------------------------------------------------------------------
let enabled = true;
/** Where it went down, where it is, and when it came. */
let press: { id: number; x0: number; y0: number; x: number; y: number; t: number; aimed: boolean } | null = null;
const canPlay = (st: StairsStateView | null) => {
  const mine = st?.players.get(me);
  return enabled && !exiting && st?.phase === 'play' && mine?.playing === true;
};
/** A phone's worth of finger, on whatever screen. */
const perStep = () => Math.min(PER_STEP, innerHeight * 0.055);
const aimed = (): Leap | null =>
  press ? leapOf(press.x0, press.y0, press.x, press.y, scene?.unitsPerPx ?? 0.017, perStep()) : null;
let holding = false;
function act(action: Action): boolean {
  if (local) {
    // The offline match: it happens where they really are.
    if (!local.act(action)) return false;
  } else {
    const message = forecast.act(action);
    if (!message) return false;
    net?.act(message);
  }
  return true;
}
function hold(on: boolean) {
  if (holding === on) return;
  holding = on;
  act({ kind: 'grip', on });
}
/** A paused page or an open menu lets go. */
function letGo() {
  press = null;
  hold(false);
}
/** The leap in the making follows the finger; while it does nobody holds on. */
function follow() {
  if (!press) return;
  const leap = aimed();
  if (leap) press.aimed = true;
  hold(!leap);
}
ui.canvas.addEventListener('pointerdown', (e) => {
  if (press || !canPlay(currentState())) return;
  e.preventDefault();
  ui.canvas.setPointerCapture(e.pointerId);
  const at = { x: e.clientX, y: e.clientY };
  press = { id: e.pointerId, x0: at.x, y0: at.y, ...at, t: performance.now(), aimed: false };
  const mode = forecast.stairs?.climber(me)?.mode;
  if (mode === Mode.wobble) grabs++;
  hold(true);
});
ui.canvas.addEventListener('pointermove', (e) => {
  if (press?.id !== e.pointerId) return;
  Object.assign(press, { x: e.clientX, y: e.clientY });
  follow();
});
ui.canvas.addEventListener('pointerup', (e) => {
  if (press?.id !== e.pointerId) return;
  Object.assign(press, { x: e.clientX, y: e.clientY });
  const p = press;
  let leap = aimed();
  // A tap is a single step; not after a finger that was already on its way somewhere.
  if (!leap && !p.aimed && isTap(performance.now() - p.t, Math.hypot(p.x - p.x0, p.y - p.y0))) leap = { n: 1, dx: 0 };
  letGo();
  if (!leap || !canPlay(currentState())) return;
  if (act({ kind: 'leap', ...leap })) leaps++;
  else if (p.aimed) audio.blip(160, 80, { gain: 0.1 });
});
ui.canvas.addEventListener('pointercancel', (e) => {
  if (press?.id === e.pointerId) letGo();
});

const lifecycle = createLifecycle(rally, app, {
  onPause: () => {
    ui.paused.hidden = false;
    enabled = false;
    letGo();
    audio.suspend();
  },
  onResume: () => {
    ui.paused.hidden = true;
    enabled = true;
    audio.resume();
    metrics.reset();
  },
  onExitRequested: async () => {
    exiting = true;
    netStatus.stop();
    enabled = false;
    letGo();
    // Consented leave: the seat is freed at once. A join still in flight is awaited first.
    const joined = net ?? (await joining?.catch(() => null));
    await joined?.leave().catch(() => {});
    if (!rally.isHosted) hud.setMessage('You left the game', 'Reload to play again');
  },
  onLowMemory: () => {
    scene?.trim();
    audio.close();
  },
  // The host's game menu: the match keeps running underneath, but nothing goes on drawing.
  onMenu: (open) => {
    enabled = !open;
    if (open) letGo();
  },
});
ui.exit.addEventListener('click', () => void lifecycle.exit('button'));
// In the shell, Leave is in the host's game menu: ours stays for a plain browser.
ui.exit.hidden = rally.isHosted;

const MENU = {
  settings: [
    { type: 'toggle' as const, key: 'names', label: 'Show names', default: true },
    { type: 'toggle' as const, key: 'screenShake', label: 'Screen shake', default: true },
  ],
  help: [
    {
      title: 'Leap',
      text: 'Flick up and let go: the longer the flick, the more steps, up to three. A tap is one step.',
    },
    { title: 'Sideways', text: 'Flick at an angle. The ring shows where you land: red means soap.' },
    {
      title: 'Hold on',
      text: 'Rest a finger on the screen to hold on: when you wobble, when the wave comes, and when somebody tumbles towards you.',
    },
    {
      title: 'Soap',
      text: 'One step is always safe. A longer leap onto soap makes you wobble. Hold on at once, or you slip.',
    },
    {
      title: 'Ducks',
      text: 'From the second round on. Holding on does not help: get out of their lane, or leap as they come.',
    },
    {
      title: 'The bell',
      text: 'First at the top rings it. Three bells win the match. If the time runs out, the highest one gets it.',
    },
  ],
};
function applySettings(s: PlayerSettings) {
  audio.volume = effectsVolume(s);
  ui.tags.style.visibility = s.game.names === false ? 'hidden' : '';
  const g = graphicsPreset(s.graphics);
  if (!FIXED_GRAPHICS) {
    setMaxPixelRatio(g.maxPixelRatio);
    if (rally.isHosted) rememberGraphics(s.graphics);
  }
  scene?.setQuality({
    shadows: FIXED_GRAPHICS ? !LOWFX : g.shadows,
    effects: FIXED_GRAPHICS ? !LOWFX : g.effects,
    shake: s.game.screenShake !== false,
  });
}
const settings = bindSettings(rally, applySettings);
const netStatus = createNetStatus(rally, { rtt: () => net?.rttMs ?? null });
let playersKey = '';
/** Who is in the match, for the menu's People list. */
function reportPlayers(st: StairsStateView) {
  if (!rally.isHosted) return;
  const players: MenuPlayer[] = [];
  st.players.forEach((p, id) =>
    players.push({
      name: p.name.slice(0, 32) || 'Player',
      detail: p.bot ? 'Bot' : `${p.bells} ${p.bells === 1 ? 'bell' : 'bells'}`,
      ...(id === me ? { you: true } : {}),
    }),
  );
  players.sort((a, b) => Number(!!b.you) - Number(!!a.you) || a.name.localeCompare(b.name));
  const key = JSON.stringify(players);
  if (key === playersKey) return;
  playersKey = key;
  rally.menu.players(players.slice(0, 16));
}
window.addEventListener('blur', letGo);
window.addEventListener('pagehide', letGo);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) letGo();
});

// --- effects ---------------------------------------------------------------------------------------------
const chord = (steps: number[], gain: number, gap = 90) =>
  steps.forEach((st, i) => audio.blip(523.25 * 2 ** (st / 12), 160, { gain, delayMs: i * gap }));

/** Every patch, after it is fully decoded. */
function onPatch(t: number) {
  const st = currentState();
  if (!st || !net) return;
  forecast.observe(st, t, net.rttMs);
  reportPlayers(st);
}

/** The phases and the wave, as sounds and titles. */
function cues(st: StairsStateView) {
  const phase = `${st.match}:${st.round}:${st.phase}`;
  if (phase !== lastPhase) {
    lastPhase = phase;
    lastCount = -1;
    if (st.phase === 'ready') chord([0, 5], 0.14, 110);
    else if (st.phase === 'play') {
      hud.flash('Go!', 700);
      audio.blip(660, 240, { gain: 0.22 });
    } else if (st.phase === 'score') {
      const r = st.players.get(st.ringer);
      if (r) scene?.celebrate(r.slot, st.ringer === me);
      if (st.ringer === me) chord([0, 4, 7, 12], 0.24, 90);
    } else if (st.phase === 'over') chord(st.winner === me ? [0, 4, 7, 12, 16] : [0, 4, 0], 0.28, 120);
    if (st.phase !== 'play') letGo();
  }
  const { stairs } = forecast;
  if (st.phase !== 'play' || !stairs) return;
  const n = Math.ceil(st.timer);
  if (n !== lastCount && n > 0 && n <= 5) audio.blip(520, 90, { gain: 0.2 });
  lastCount = n;
  // The wave sets out behind the bell: time to say so.
  const wave = `${phase}:${stairs.washed}`;
  if (stairs.frame >= stairs.waveAt && wave !== lastWave) {
    lastWave = wave;
    seen.wave = (seen.wave ?? 0) + 1;
    hud.flash('Soap! Hold on!', 1500);
    for (let i = 0; i < 4; i++) audio.blip(i % 2 ? 560 : 740, 120, { type: 'square', gain: 0.05, delayMs: i * 150 });
  }
}

const FELL = ['', 'Whoops!', 'Washed away!', 'Ducked!', 'Bowled over!'];
/** What everybody did, as sounds. Ours are loud. */
function noises(events: readonly News[], st: StairsStateView) {
  for (const e of events) {
    seen[e.type] = (seen[e.type] ?? 0) + 1;
    scene?.event(e, me);
    const mine = e.id === me;
    const v = mine ? 1 : 0.3;
    if (e.type === 'leap') audio.blip(280 + e.n * 70, 130, { type: 'sine', slideTo: 480 + e.n * 120, gain: 0.17 * v });
    else if (e.type === 'land') audio.blip(e.wet ? 210 : 150, 60, { type: 'triangle', slideTo: 90, gain: 0.24 * v });
    else if (e.type === 'wobble') {
      audio.blip(880, 260, { type: 'sine', slideTo: 620, gain: 0.16 * v });
      if (mine) hud.flash('Hold on!', 450);
    } else if (e.type === 'steady') audio.blip(330, 90, { type: 'square', slideTo: 440, gain: 0.07 * v });
    else if (e.type === 'fall') {
      audio.blip(640, 620, { type: 'sine', slideTo: 130, gain: 0.26 * v });
      if (mine) hud.flash(FELL[e.cause] ?? '', 1100);
    } else if (e.type === 'floor') audio.blip(95, 170, { type: 'triangle', slideTo: 50, gain: 0.4 * v });
    else if (e.type === 'caught') {
      audio.blip(190, 120, { type: 'square', slideTo: 110, gain: 0.12 * (mine ? 1 : 0.4) });
      const faller = st.players.get(e.faller)?.name ?? '';
      if (mine) hud.flash('Held!', 900, `${faller} stops at you`);
    } else if (e.type === 'bowl') audio.blip(170, 110, { type: 'square', slideTo: 80, gain: 0.1 });
    else if (e.type === 'ring')
      for (let i = 0; i < 5; i++) {
        audio.blip(1318, 520, { type: 'sine', gain: 0.24 * (mine ? 1 : 0.6), delayMs: i * 260 });
        audio.blip(1980, 320, { type: 'sine', gain: 0.09 * (mine ? 1 : 0.6), delayMs: i * 260 });
      }
  }
}

const TIPS = {
  leap: 'Flick up to leap: the longer, the more steps',
  hold: 'Wobbling? Rest a finger on the screen to hold on',
};
function tip(st: StairsStateView): string {
  if (ART || st.phase !== 'play' || press) return '';
  if (leaps < 2) return TIPS.leap;
  return grabs === 0 && leaps < 12 ? TIPS.hold : '';
}

/** What is on screen, from the forecast. */
function climbers(st: StairsStateView): ClimberShow[] {
  const out: ClimberShow[] = [];
  for (const c of forecast.stairs?.climbers ?? []) {
    const p = st.players.get(c.id);
    const at = { id: c.id, slot: p?.slot ?? 0 } as ClimberShow;
    if (p && forecast.show(c.id, at)) out.push(at);
  }
  return out;
}
const heightAt: Shown = { s: 0, x: 0, mode: Mode.stand, t: 0, n: 0, held: false };
const heightOf = (id: string) => (forecast.show(id, heightAt) ? heightAt.s : 0);

/** Where the leap in the making would end. */
function target(st: StairsStateView) {
  const leap = canPlay(st) ? aimed() : null;
  const { stairs } = forecast;
  const c = stairs?.climber(me);
  if (!leap || !stairs || !c || (c.mode !== Mode.stand && c.mode !== Mode.leap)) return null;
  // From where they land, if they are still in the air.
  const [s0, x0] = c.mode === Mode.leap ? [c.to, c.tx] : [c.s, c.x];
  const n = Math.min(leap.n, TOP - s0);
  const s = s0 + n;
  const x = Math.max(-2.35, Math.min(2.35, x0 + leap.dx));
  return n > 0 ? { s, x, risky: isRisky(stairs, s, x, n), live: forecast.canLeap } : null;
}

let localDebt = 0;
/** The offline match's own clock, ms. */
let localNow = 0;
function frame(dt: number) {
  if (local && !localHold) {
    localDebt = Math.min(0.2, localDebt + dt);
    for (; localDebt >= 1 / 30; localDebt -= 1 / 30) {
      local.tick();
      localNow += 1000 / 30;
      forecast.observe(local.state, localNow, -50);
    }
  }
  const st = currentState();
  if (!scene) return;
  if (!st) {
    scene.update(dt, null);
    return;
  }
  const events = forecast.advance(local ? localNow + localDebt * 1000 : performance.now(), dt);
  cues(st);
  if (press && !canPlay(st)) letGo();
  const { stairs } = forecast;
  if (stairs)
    scene.update(dt, {
      ...{ key: forecast.key, stairs, frame: forecast.frame, phase: st.phase, readyTime: READY_TIME, me },
      timer: st.phase === 'ready' ? Math.max(0, (stairs.goAt - forecast.frame) / FRAME_HZ) : st.timer,
      ...{ climbers: climbers(st), ringer: st.ringer, aim: target(st) },
    });
  else scene.update(dt, null);
  noises(events, st);
  results.observe(st.phase, performance.now());
  hud.render(st, me, results.current(), tip(st));
  hud.tags(st, me, scene.head);
  hud.ladder(st, me, heightOf, forecast.stairs?.waveS(forecast.frame) ?? -1);
}
app.on('update', (dt: number) => frame(Math.min(dt, 0.1)));

// --- telemetry -------------------------------------------------------------------------------------------
function collect() {
  const f = metrics.snapshot();
  const gd = app.graphicsDevice;
  return {
    fps: f.fps,
    frameMs: f.frameMs,
    p95Ms: f.p95Ms,
    worstMs: f.worstMs,
    wsRttMs: net?.rttMs ?? -1,
    players: net?.state?.players?.size ?? 0,
    phase: net?.state?.phase ?? 'none',
    calls: scene?.drawn.calls ?? 0,
    dpr: round(gd.maxPixelRatio, 2),
    width: gd.width,
    height: gd.height,
    readyMs,
    heapMb: jsHeapMb() ?? -1,
  };
}
setInterval(() => rally.telemetry.report('stairs', collect()), TELEMETRY_MS);

// --- boot ------------------------------------------------------------------------------------------------
function reportReconnection() {
  if (!rally.isHosted || !net) return;
  void rally.session
    .reportReconnection({ roomId: net.room.roomId, token: net.room.reconnectionToken, ttlSec: RECONNECT_TTL_SEC })
    .catch(() => {});
}
const toWs = (url: string) => url.replace(/^http/, 'ws').replace(/\/+$/, '');

async function boot() {
  app.start();
  scene = createStairsScene(app, await loadStairsModels(app, (f, bytes) => loader.progress(f * 0.85, bytes)), {
    ...(LOWFX ? { shadows: false, effects: false } : {}),
  });
  settings.refresh();
  // First frame before ready(), so the stairs are drawn under the host's screen (bounded for hidden pages).
  await new Promise<void>((resolve) => {
    app.once('frameend', () => resolve());
    setTimeout(resolve, 2000);
  });
  loader.progress(1);
  let username = params.get('name') ?? 'player';
  if (rally.isHosted) {
    const ctx = await rally.ready();
    applySafeAreaVars(safeArea(ctx.device.safeArea));
    username = ctx.user.username;
    // The host's menu button sits top-left: keep our HUD out of it.
    const b = ctx.device.menuButton;
    if (b) document.documentElement.style.setProperty('--rally-menu-inset', `${b.x + b.width + 8}px`);
    settings.refresh();
    void rally.menu.define(MENU).then(
      () => settings.refresh(),
      (err: unknown) => console.warn('[stairs] menu.define failed', err),
    );
  } else {
    applySafeAreaVars(safeArea());
  }
  readyMs = Math.round(performance.now() - bootStart);
  if (import.meta.env.DEV && (ART || SOLO)) {
    const { LocalMatch } = await import('./local.ts');
    startLocal = (names, seed, rules) => {
      local = new LocalMatch(names, seed, rules, SOLO);
      me = forecast.me = local.me;
      forecast.key = ''; // the last one's rounds have the same numbers
    };
    startLocal(['You', 'Biscuit', 'Pickle', 'Waffles'], Number(params.get('seed') ?? 1));
    loader.done();
    return;
  }

  if (exiting) return; // exit requested while loading: never take a seat
  hud.setMessage('Joining…');
  joining = (async () => {
    if (rally.isHosted) {
      // The host matchmakes (with the player's Supabase token) and hands over a seat; the socket is ours.
      loader.stage('match', matchmakingLabel(rally.context));
      const { endpoint, seatReservation } = await rally.session.join();
      loader.stage('join');
      return connect(endpoint, { seatReservation });
    }
    loader.stage('match', 'Connecting to the server');
    const endpoint = toWs(params.get('colyseus') ?? `ws://${location.hostname || 'localhost'}:2567`);
    return connect(endpoint, {
      roomName: 'stairs',
      options: { username, ...(params.has('private') ? { private: true } : {}) },
    });
  })();
  let joined: Net;
  try {
    joined = await joining;
  } catch (err) {
    if (exiting) return;
    hud.setMessage("Couldn't join", err instanceof Error ? err.message : String(err));
    loader.done();
    throw err;
  }
  if (exiting) {
    // Exit was requested while the join was in flight: give the seat back now instead of leaving a ghost.
    await joined.leave().catch(() => {});
    return;
  }
  net = joined;
  me = forecast.me = net.sessionId;
  hud.setMessage(null);
  // Guests show the launch-context name; the server ignores this for signed-in players.
  net.room.send(ClientMessage.profile, { username });
  net.onPatch(onPatch);
  net.onResult((r) => {
    lastResult = r;
    results.receive(r, performance.now());
  });
  reportReconnection();
  netStatus.set('connected');
  net.room.onDrop(() => {
    netStatus.set('reconnecting');
    if (!rally.isHosted) hud.setMessage('Connection lost', 'Reconnecting…');
  });
  net.room.onReconnect(() => {
    netStatus.set('connected');
    if (!rally.isHosted) hud.setMessage(null);
    reportReconnection();
  });
  net.room.onLeave((code) => {
    if (exiting) return;
    netStatus.set('disconnected');
    if (!rally.isHosted) hud.setMessage('Disconnected', `The server closed the connection (${code}).`);
  });
  loader.done();
}
let startLocal: (names: string[], seed: number, rules?: Partial<MatchRules>) => void = () => {};

boot().catch((err) => {
  console.error(err);
  rally.reportError(err);
  loader.done();
});

// Dev-only probe for the Playwright e2e and the art script (stripped from production builds).
if (import.meta.env.DEV) {
  const plain = (p: StairsPlayerView) => {
    const { name, slot, bells, s, x, mode, held, falls, leaps, seq, best, place, playing, connected } = p;
    return { name, slot, bells, s, x, mode, held, falls, leaps, seq, best, place, playing, connected };
  };
  const find = (name: string) => {
    let found: (ReturnType<typeof plain> & { id: string }) | null = null;
    currentState()?.players.forEach((p, id) => {
      if (p.name !== name) return;
      found = { ...plain(p), id };
    });
    return found;
  };
  (window as unknown as { __stairs: unknown }).__stairs = {
    get joined() {
      return net !== null && !!net.state?.players;
    },
    get lowfx() {
      return LOWFX;
    },
    get me() {
      return me;
    },
    get phase() {
      return currentState()?.phase ?? null;
    },
    get match() {
      return currentState()?.match ?? 0;
    },
    get round() {
      return currentState()?.round ?? 0;
    },
    get shown() {
      return forecast.stairs !== null;
    },
    get canLeap() {
      return forecast.canLeap && canPlay(currentState());
    },
    get aiming() {
      return aimed();
    },
    /** We, as this page sees us. */
    get climber() {
      const c = forecast.stairs?.climber(me);
      return c ? { ...c } : null;
    },
    get stairs() {
      return forecast.stairs;
    },
    /** CSS px of a place on a step. */
    at(s: number, x: number) {
      const out = { x: 0, y: 0 };
      scene?.project(s, x, out);
      return out;
    },
    act,
    get code() {
      return net?.state.code ?? '';
    },
    get roomId() {
      return net?.room.roomId ?? '';
    },
    get result() {
      return lastResult;
    },
    get resultLine() {
      const el = document.querySelector<HTMLElement>('[data-role="result"]');
      return el ? { kind: el.dataset.kind ?? '', text: el.textContent ?? '' } : null;
    },
    get fx() {
      return { ...seen };
    },
    get drawn() {
      return scene?.drawn;
    },
    get applied() {
      return { volume: audio.volume, dpr: app.graphicsDevice.maxPixelRatio, settings: rally.settings };
    },
    names() {
      const out: string[] = [];
      currentState()?.players.forEach((p) => out.push(p.name));
      return out.sort();
    },
    player: find,
    dev: (cmd: DevCommand) => net?.dev(cmd),
    // --- ?art=1 ---
    get local() {
      return local;
    },
    startLocal: (names: string[], seed: number, rules?: Partial<MatchRules>) => startLocal(names, seed, rules),
    hold(on: boolean) {
      localHold = on;
      // Not a hair moves until the picture is taken.
      app.timeScale = on ? 0 : 1;
    },
    /** Software rendering takes seconds for a big picture: none while the moment is being found. */
    draw(on: boolean) {
      app.autoRender = on;
    },
    /** Show a held match as it is now. */
    sync() {
      if (local) forecast.observe(local.state, (localNow += 1000 / 30), -50);
    },
    /** Let the scene catch up with the held state. */
    settle(seconds: number) {
      for (let t = 0; t < seconds; t += 1 / 60) {
        frame(1 / 60);
        app.systems.fire('animationUpdate', 1 / 60);
      }
    },
    bones: () => (app.root.findByName('club')?.parent as { name: string } | null)?.name ?? null,
    artView: (v: Parameters<StairsScene['setArtView']>[0]) => scene?.setArtView(v),
  };
}
