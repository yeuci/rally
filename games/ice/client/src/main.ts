import {
  applyLowFx,
  applySafeAreaVars,
  bindSettings,
  createApp,
  createAudio,
  createBootProgress,
  createDirectionKeys,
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
  type Action,
  ClientMessage,
  type DevCommand,
  FRAME_HZ,
  type IcePlayerView,
  type IceStateView,
  type MatchRules,
  Mode,
  THAW_FROM,
  dirOf,
} from '@rally/game-ice-server';
import { Forecast, type News } from './forecast.ts';
import { createHud } from './hud.ts';
import type { LocalMatch } from './local.ts';
import { loadIceModels } from './models.ts';
import { connect, type Net } from './net.ts';
import { MatchResultView } from './result.ts';
import { type IceScene, type WalkerShow, createIceScene } from './scene.ts';
import { Steering, Stick } from './stick.ts';

const TELEMETRY_MS = 10_000;
/** Reconnection grace the room grants (RallyRoom.reconnectSeconds); reported to the host for "Rejoin match?". */
const RECONNECT_TTL_SEC = 60;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('stage'),
  tags: $('tags'),
  exit: $<HTMLButtonElement>('exit'),
  paused: $('paused'),
  stick: $('stick'),
  knob: $('knob'),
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
    { id: 'models', label: 'Freezing the sea', weight: 8 },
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
let scene: IceScene | null = null;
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
let thawing = '';
let walked = 0;
const seen: Record<string, number> = {};

const currentState = (): IceStateView | null => {
  if (local) return local.state;
  const s = net?.state;
  return s?.players ? s : null;
};

// --- the finger --------------------------------------------------------------------------------------------
let enabled = true;
let finger: number | null = null;
const stick = new Stick();
const steering = new Steering();
/** Arrows and WASD, for a computer. */
const keys = createDirectionKeys();
const canPlay = (st: IceStateView | null) => {
  const mine = st?.players.get(me);
  return enabled && !exiting && st?.phase === 'play' && mine?.playing === true && mine.mode !== Mode.out;
};
function act(action: Action): boolean {
  if (local) {
    // The offline match: it happens where they really are.
    if (!local.act(action)) return false;
  } else {
    const message = forecast.act(action);
    if (!message) return false;
    net?.act(message);
  }
  steering.sent(action, performance.now());
  return true;
}
/** Whatever the finger says by now, if that is news. */
function steer() {
  if (!canPlay(currentState())) return;
  const { x, y } = keys.stick;
  const action = steering.offer(stick.dir ?? (x || y ? dirOf(x, y) : null), performance.now());
  if (action) act(action);
}
/** A paused page or an open menu lets go, at once: the server goes on with the last it heard. */
function letGo() {
  finger = null;
  stick.up();
  keys.enabled = false;
  keys.enabled = true;
  const action = steering.offer(null, performance.now());
  if (action) act(action);
}
ui.canvas.addEventListener('pointerdown', (e) => {
  if (finger !== null || !enabled) return;
  e.preventDefault();
  ui.canvas.setPointerCapture(e.pointerId);
  finger = e.pointerId;
  // Before the start, too: the finger may be there already.
  stick.down(e.clientX, e.clientY);
});
ui.canvas.addEventListener('pointermove', (e) => {
  if (finger !== e.pointerId) return;
  stick.move(e.clientX, e.clientY);
  steer();
});
for (const type of ['pointerup', 'pointercancel'] as const)
  ui.canvas.addEventListener(type, (e) => {
    if (finger !== e.pointerId) return;
    finger = null;
    stick.up();
    steer();
  });
function drawStick() {
  ui.stick.hidden = !stick.held;
  if (!stick.held) return;
  ui.stick.style.transform = `translate(${stick.x0}px, ${stick.y0}px)`;
  ui.knob.style.transform = `translate(${stick.x - stick.x0}px, ${stick.y - stick.y0}px)`;
}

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
    { title: 'Walk', text: 'Put a finger anywhere and drag: you go that way for as long as you hold it.' },
    {
      title: 'Saw',
      text: 'Your saw runs whenever you walk. Cut from shore to shore, or all the way round: the smaller piece breaks off.',
    },
    { title: 'Frost', text: 'A cut freezes over again after six seconds. Finish what you have begun.' },
    {
      title: 'Jump back',
      text: 'On a piece that has come off? You have a second to get back on the big one. The ring under your feet turns red.',
    },
    { title: 'Push', text: 'Walk into somebody at the edge and they go over it.' },
    {
      title: 'The thaw',
      text: 'After 24 seconds the sun starts to eat the ice from the outside, and there is less and less time to jump back.',
    },
    { title: 'Fish', text: 'The last one dry gets the fish. Three fish win the match.' },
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
function reportPlayers(st: IceStateView) {
  if (!rally.isHosted) return;
  const players: MenuPlayer[] = [];
  st.players.forEach((p, id) =>
    players.push({
      name: p.name.slice(0, 32) || 'Player',
      detail: p.bot ? 'Bot' : `${p.fish} fish`,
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

/** The phases and the thaw, as sounds and titles. */
function cues(st: IceStateView) {
  const phase = `${st.match}:${st.round}:${st.phase}`;
  if (phase !== lastPhase) {
    lastPhase = phase;
    lastCount = -1;
    steering.reset();
    if (st.phase === 'ready') chord([0, 5], 0.14, 110);
    else if (st.phase === 'play') {
      hud.flash('Saw!', 700);
      audio.blip(660, 240, { gain: 0.22 });
    } else if (st.phase === 'score') {
      if (st.dry) scene?.celebrate(st.dry, st.dry === me);
      if (st.dry === me) chord([0, 4, 7, 12], 0.24, 90);
    } else if (st.phase === 'over') chord(st.winner === me ? [0, 4, 7, 12, 16] : [0, 4, 0], 0.28, 120);
  }
  const left = Math.ceil(untilThaw());
  if (st.phase !== 'play') return;
  if (left !== lastCount && left > 0 && left <= 3) audio.blip(520, 90, { gain: 0.16 });
  lastCount = left;
  if (left <= 0 && thawing !== phase) {
    thawing = phase;
    hud.flash('The ice is melting!', 1500);
    for (let i = 0; i < 3; i++) audio.blip(740 - i * 110, 160, { type: 'sine', gain: 0.14, delayMs: i * 170 });
  }
}
/** Seconds until the sun comes out. */
const untilThaw = () => (forecast.ice ? (forecast.ice.goAt + THAW_FROM - forecast.frame) / FRAME_HZ : 0);

/** What happened, as sounds. Ours are loud. */
function noises(events: readonly News[], st: IceStateView) {
  for (const e of events) {
    seen[e.type] = (seen[e.type] ?? 0) + 1;
    scene?.event(e, me);
    if (e.type === 'break') {
      const big = Math.min(1, e.floe.cells.length / 250);
      audio.blip(190 - big * 90, 160 + big * 260, { type: 'sawtooth', slideTo: 45, gain: 0.08 + big * 0.14 });
      audio.blip(1400, 60, { type: 'square', slideTo: 500, gain: 0.05 + big * 0.06 });
      continue;
    }
    const mine = e.id === me;
    const v = mine ? 1 : 0.35;
    if (e.type === 'ride') {
      if (mine) {
        hud.flash('Jump back!', 1100);
        for (let i = 0; i < 3; i++) audio.blip(880, 90, { type: 'square', gain: 0.09, delayMs: i * 130 });
      }
    } else if (e.type === 'saved') {
      audio.blip(330, 130, { type: 'triangle', slideTo: 620, gain: 0.18 * v });
      if (mine) hud.flash('Phew!', 600);
    } else {
      audio.blip(520, 380, { type: 'sine', slideTo: 90, gain: 0.3 * v });
      audio.blip(210, 420, { type: 'sawtooth', slideTo: 60, gain: 0.07 * v });
      if (mine) hud.flash('Splash!', 1300, st.phase === 'play' ? 'You are back for the next round' : '');
    }
  }
}
/** The saw itself: a rattle as long as we walk. */
let rattle = 0;
function saw(dt: number, show: readonly WalkerShow[]) {
  const mine = show.find((w) => w.id === me);
  const on = mine?.go === true && mine.mode === Mode.walk && mine.speed > 0.5 && currentState()?.phase === 'play';
  rattle -= dt;
  if (!on || rattle > 0) return;
  rattle = 0.07;
  walked += 0.07;
  audio.blip(84 + Math.random() * 14, 75, { type: 'sawtooth', gain: 0.035 });
}

const TIPS = {
  walk: 'Drag anywhere to walk. Your saw cuts wherever you go',
  cut: 'Saw from shore to shore: the smaller piece breaks off',
};
function tip(st: IceStateView): string {
  if (ART || st.phase !== 'play' || st.players.get(me)?.mode === Mode.out) return '';
  if (walked < 1) return TIPS.walk;
  return walked < 6 && st.match === 1 ? TIPS.cut : '';
}

/** What is on screen, from the forecast. */
function walkers(st: IceStateView): WalkerShow[] {
  const out: WalkerShow[] = [];
  for (const w of forecast.ice?.walkers ?? []) {
    const p = st.players.get(w.id);
    const at = { id: w.id, slot: p?.slot ?? 0 } as WalkerShow;
    if (p && forecast.show(w.id, at)) out.push(at);
  }
  return out;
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
  steer();
  drawStick();
  const { field } = forecast;
  const show = walkers(st);
  if (field)
    scene.update(dt, {
      key: forecast.key,
      field,
      frame: forecast.frame,
      phase: st.phase,
      walkers: show,
      me,
      dry: st.dry,
    });
  else scene.update(dt, null);
  saw(dt, show);
  noises(events, st);
  results.observe(st.phase, performance.now());
  hud.render(st, me, results.current(), tip(st), untilThaw());
  hud.tags(st, me, scene.head);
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
setInterval(() => rally.telemetry.report('ice', collect()), TELEMETRY_MS);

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
  // Software rendering takes seconds for a big picture: the script asks for it when all is in place.
  if (ART) app.autoRender = false;
  scene = createIceScene(app, await loadIceModels(app, (f, bytes) => loader.progress(f * 0.85, bytes)), {
    ...(LOWFX ? { shadows: false, effects: false } : {}),
  });
  settings.refresh();
  // First frame before ready(), so the sea is drawn under the host's screen (bounded for hidden pages).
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
      (err: unknown) => console.warn('[ice] menu.define failed', err),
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
      roomName: 'ice',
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
    steering.reset();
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
  const plain = (p: IcePlayerView) => {
    const { name, slot, fish, x, z, dir, go, mode, floe, dunks, dips, seq, place, playing, connected } = p;
    return { name, slot, fish, x, z, dir, go, mode, floe, dunks, dips, seq, place, playing, connected };
  };
  const find = (name: string) => {
    let found: (ReturnType<typeof plain> & { id: string }) | null = null;
    currentState()?.players.forEach((p, id) => {
      if (p.name !== name) return;
      found = { ...plain(p), id };
    });
    return found;
  };
  (window as unknown as { __ice: unknown }).__ice = {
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
      return forecast.ice !== null;
    },
    get canPlay() {
      return canPlay(currentState());
    },
    get stick() {
      return stick.dir;
    },
    /** We, as this page sees us. */
    get walker() {
      const w = forecast.ice?.walker(me);
      return w ? { ...w } : null;
    },
    /** How much ice this page knows of, and how many pieces have come off. */
    get ice() {
      const f = forecast.field;
      return f ? { mass: f.mass, floes: f.floes.length, seed: f.seed, bites: f.bites } : null;
    },
    /** CSS px of a place on the ice. */
    at(x: number, z: number) {
      const out = { x: 0, y: 0 };
      scene?.project(x, z, out);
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
    artView: (v: Parameters<IceScene['setArtView']>[0]) => scene?.setArtView(v),
  };
}
