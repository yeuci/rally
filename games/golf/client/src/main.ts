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
  HOLES,
  READY_TIME,
  type DevCommand,
  type GolfPlayerView,
  type GolfStateView,
  type MatchRules,
  type SimEvent,
} from '@rally/game-golf-server';
import { type Pull, FULL, pull } from './aim.ts';
import { Forecast } from './forecast.ts';
import { createHud, nth } from './hud.ts';
import type { LocalMatch } from './local.ts';
import { loadGolfModels } from './models.ts';
import { connect, type Net } from './net.ts';
import { MatchResultView } from './result.ts';
import { type BallShow, type GolfScene, createGolfScene } from './scene.ts';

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
    { id: 'models', label: 'Mowing the greens', weight: 8 },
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
let scene: GolfScene | null = null;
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
/** The balls as they are when our putt gets there. */
const forecast = new Forecast();
const results = new MatchResultView();
let lastResult: unknown = null;
let lastPhase = '';
let lastCount = -1;
let lastRoll = 0;
/** Who is in already, as far as this page has told. */
const inAlready = new Set<string>();
let putts = 0;
const seen: Record<string, number> = {};

const currentState = (): GolfStateView | null => {
  if (local) return local.state;
  const s = net?.state;
  return s?.players ? s : null;
};

// --- the club ----------------------------------------------------------------------------------------------
let enabled = true;
/** The finger, where it went down and where it is. */
let press: { id: number; x0: number; y0: number; x: number; y: number } | null = null;
const canAim = (st: GolfStateView | null) => {
  const mine = st?.players.get(me);
  return enabled && !exiting && st?.phase === 'play' && mine?.playing === true && !mine.sunk;
};
const pulled = (): Pull | null =>
  press ? pull(press.x0, press.y0, press.x, press.y, Math.min(FULL, innerHeight * 0.3)) : null;
/** A paused page or an open menu calls the putt off. */
function letGo() {
  press = null;
}
function putt(p: Pull): boolean {
  if (local) {
    // The offline match: the ball is hit where it really is.
    if (!local.putt(p)) return false;
  } else {
    const message = forecast.putt(p);
    if (!message) return false;
    net?.putt(message);
  }
  putts++;
  return true;
}
ui.canvas.addEventListener('pointerdown', (e) => {
  if (press || !canAim(currentState())) return;
  e.preventDefault();
  ui.canvas.setPointerCapture(e.pointerId);
  press = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
});
ui.canvas.addEventListener('pointermove', (e) => {
  if (press?.id === e.pointerId) Object.assign(press, { x: e.clientX, y: e.clientY });
});
ui.canvas.addEventListener('pointerup', (e) => {
  if (press?.id !== e.pointerId) return;
  Object.assign(press, { x: e.clientX, y: e.clientY });
  const p = pulled();
  letGo();
  if (p && canAim(currentState()) && !putt(p)) audio.blip(160, 90, { gain: 0.12 });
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
    { title: 'Putt', text: 'Pull back anywhere on the screen and let go. The further back, the harder.' },
    {
      title: 'No turns',
      text: 'Everybody plays at once. As soon as your ball slows down and the ring is back, hit it again.',
    },
    {
      title: 'Points',
      text: 'First in gets 10, then 8, 6, 5, 4, 3, 2 and 1. A hole in one is worth 3 more. The last hole counts double.',
    },
    { title: 'The clock', text: 'Once somebody is in, the others have 25 seconds.' },
    {
      title: 'Knocks',
      text: 'Balls knock each other about. Yes, into the pond as well. Whoever gets wet plays on from where they hit it.',
    },
    { title: 'Calling it off', text: 'Slide your finger back to where it started before you let go.' },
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
function reportPlayers(st: GolfStateView) {
  if (!rally.isHosted) return;
  const players: MenuPlayer[] = [];
  st.players.forEach((p, id) =>
    players.push({
      name: p.name.slice(0, 32) || 'Player',
      detail: p.bot ? 'Bot' : `${p.points} points`,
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

/** The phases, as sounds and titles. */
function cues(st: GolfStateView) {
  const phase = `${st.match}:${st.round}:${st.phase}`;
  if (phase !== lastPhase) {
    lastPhase = phase;
    lastCount = -1;
    if (st.phase === 'ready') {
      inAlready.clear();
      chord([0, 5], 0.14, 110);
    } else if (st.phase === 'play') {
      hud.flash('Fore!', 700);
      audio.blip(660, 240, { gain: 0.22 });
    } else if (st.phase === 'over') chord(st.winner === me ? [0, 4, 7, 12, 16] : [0, 4, 0], 0.28, 120);
    if (st.phase !== 'play') letGo();
  }
  if (st.phase === 'play' && !st.players.get(me)?.order) {
    const n = Math.ceil(st.timer);
    if (n !== lastCount && n > 0 && n <= 5) audio.blip(520, 90, { gain: 0.2 });
    lastCount = n;
  }
  // Who is in, in which order: that only the server knows.
  st.players.forEach((p, id) => {
    if (!p.order || inAlready.has(id)) return;
    inAlready.add(id);
    const mine = id === me;
    scene?.celebrate(p.slot, mine);
    seen.sunk = (seen.sunk ?? 0) + 1;
    if (mine) {
      chord([0, 4, 7, 12], 0.26, 80);
      hud.flash(
        p.strokes === 1 ? 'Hole in one!' : p.order === 1 ? 'First in!' : `${nth(p.order)} in`,
        1600,
        `+${p.gained}`,
      );
    } else {
      chord([0, 4], 0.09, 70);
      if (p.order === 1) hud.flash(`${p.name} is in`, 1300, '25 seconds for everybody else');
    }
  });
}

/** What the balls did, as sounds. Ours are loud. */
function noises(events: readonly SimEvent[]) {
  for (const e of events) {
    seen[e.type] = (seen[e.type] ?? 0) + 1;
    scene?.event(e, me);
    const mine = e.id === me || (e.type === 'clack' && e.other === me);
    const v = mine ? 1 : 0.32;
    if (e.type === 'putt') {
      audio.blip(420 + e.power * 260, 45, { type: 'square', gain: 0.07 * v });
      audio.blip(150, 80, { type: 'triangle', slideTo: 90, gain: 0.3 * v });
    } else if (e.type === 'wall') audio.blip(240, 40, { type: 'triangle', gain: Math.min(0.24, e.hard * 0.03) * v });
    else if (e.type === 'bump')
      audio.blip(180, 160, { type: 'sine', slideTo: 420, gain: Math.min(0.3, 0.08 + e.hard * 0.03) * v });
    else if (e.type === 'clack')
      audio.blip(980, 45, { type: 'triangle', gain: Math.min(0.32, 0.06 + e.hard * 0.035) * v });
    else if (e.type === 'splash') {
      audio.blip(520, 260, { type: 'sine', slideTo: 120, gain: 0.28 * v });
      if (e.id === me) hud.flash('Splash!', 1000);
    } else if (e.type === 'sink') audio.blip(330, 160, { type: 'triangle', slideTo: 200, gain: 0.3 * v });
  }
}

const TIPS = { first: 'Pull back anywhere, then let go', again: 'Wait for the ring, then putt again' };
function tip(st: GolfStateView): string {
  if (st.phase !== 'play' || press) return '';
  const mine = st.players.get(me);
  if (mine?.sunk) return '';
  if (putts === 0) return TIPS.first;
  return putts === 1 && forecast.canPutt ? TIPS.again : '';
}

/** What is on screen, from the forecast, or straight from the offline match. */
function balls(st: GolfStateView): BallShow[] {
  const out: BallShow[] = [];
  const at = { x: 0, z: 0 };
  for (const b of forecast.green?.balls ?? []) {
    const p = st.players.get(b.id);
    if (!p || !forecast.place(b.id, at)) continue;
    const { id, vx, vz, sunk, strokes } = b;
    out.push({ id, slot: p.slot, ...at, vx, vz, sunk, strokes, order: p.order, frozen: b.frozen > forecast.step });
  }
  return out;
}

let measureIn = 0;
/** Where the HUD ends and the grass begins. Measured now and then: it costs a layout. */
function measure(dt: number) {
  measureIn -= dt;
  if (measureIn > 0) return;
  measureIn = 0.5;
  const box = $('scores').getBoundingClientRect();
  scene?.setMargins(box.height ? box.bottom : 52, 0);
}

const cupAt = { x: 0, y: 0 };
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
  measure(dt);
  const now = performance.now();
  if (!st) {
    scene.update(dt, null);
    return;
  }
  const events = forecast.advance(local ? localNow + localDebt * 1000 : now, dt);
  const id = st.phase === 'waiting' ? -1 : st.hole;
  if (id >= 0) void scene.prepare(id);
  if (st.next >= 0) void scene.prepare(st.next);
  cues(st);
  if (press && !canAim(st)) letGo();
  const p = pulled();
  if (forecast.green && forecast.key)
    scene.update(dt, {
      ...{ key: forecast.key, hole: st.hole, cup: st.cup, step: forecast.step, phase: st.phase, timer: st.timer },
      ...{ readyTime: READY_TIME, balls: balls(st), me, canPutt: forecast.canPutt },
      aim: p && { ...p, live: forecast.canPutt, way: forecast.preview(p, 26 + Math.round(p.power * 16)) },
    });
  else scene.update(dt, null);
  noises(events);
  const v = forecast.green?.ball(me);
  if (v && now - lastRoll > 90 && Math.hypot(v.vx, v.vz) > 1.5) {
    lastRoll = now;
    audio.blip(90 + Math.hypot(v.vx, v.vz) * 9, 50, { type: 'triangle', gain: 0.03 });
  }
  results.observe(st.phase, now);
  hud.render(st, me, results.current(), tip(st));
  hud.tags(st, me, scene.head);
  const mine = st.players.get(me);
  const lost = st.phase === 'play' && mine?.playing && !mine.sunk && scene.shows(st.hole);
  if (lost) scene.flag(cupAt);
  hud.pointer(lost ? cupAt : null);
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
setInterval(() => rally.telemetry.report('golf', collect()), TELEMETRY_MS);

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
  scene = createGolfScene(app, await loadGolfModels(app, (f, bytes) => loader.progress(f * 0.85, bytes)), {
    ...(LOWFX ? { shadows: false, effects: false } : {}),
  });
  settings.refresh();
  // Something to look at while waiting, and the first hole of many a match.
  await scene.prepare(0);
  // First frame before ready(), so the village is drawn under the host's screen (bounded for hidden pages).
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
      (err: unknown) => console.warn('[golf] menu.define failed', err),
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
      forecast.key = ''; // the last one's holes have the same numbers
    };
    const hole = Number(params.get('hole') ?? -1);
    startLocal(['You', 'Biscuit', 'Pickle', 'Waffles'], Number(params.get('seed') ?? 1), { hole });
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
      roomName: 'golf',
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
  const plain = (p: GolfPlayerView) => {
    const { name, slot, points, gained, x, z, vx, vz, sunk, strokes, order, seq, place, playing, connected } = p;
    return {
      ...{ name, slot, points, gained, x, z, vx, vz, sunk, strokes, order, seq, place, playing, connected },
      ...{ bot: p.bot, guest: p.guest },
    };
  };
  const find = (name: string) => {
    let found: (ReturnType<typeof plain> & { id: string }) | null = null;
    currentState()?.players.forEach((p, id) => {
      if (p.name !== name) return;
      found = { ...plain(p), id };
    });
    return found;
  };
  (window as unknown as { __golf: unknown }).__golf = {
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
    get hole() {
      const st = currentState();
      return st ? { ...HOLES[st.hole]!, cup: HOLES[st.hole]!.cups[st.cup]! } : null;
    },
    get shown() {
      const st = currentState();
      return !!st && !!scene?.shows(st.hole);
    },
    get canPutt() {
      return forecast.canPutt && canAim(currentState());
    },
    get aiming() {
      return pulled();
    },
    /** Our ball as this page sees it. */
    get ball() {
      const at = { x: 0, z: 0 };
      return forecast.place(me, at) ? { ...at, strokes: forecast.green!.ball(me)!.strokes } : null;
    },
    /** CSS px of a place on the grass. */
    at(x: number, z: number) {
      const out = { x: 0, y: 0 };
      scene?.project(x, z, out);
      return out;
    },
    putt,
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
    },
    /** Show a held match as it is now. */
    sync() {
      if (local) forecast.observe(local.state, (localNow += 1000 / 30), -50);
    },
    /** Let the scene catch up with the held state. */
    settle(seconds: number) {
      for (let t = 0; t < seconds; t += 1 / 60) frame(1 / 60);
    },
    bones: () => (app.root.findByName('club')?.parent as { name: string } | null)?.name ?? null,
    artView: (v: Parameters<GolfScene['setArtView']>[0]) => scene?.setArtView(v),
  };
}
