import {
  RenderClock,
  SnapshotBuffer,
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
  stickLook,
} from '@rally/game-kit';
import { rally, type MenuPlayer, type PlayerSettings } from '@rally/sdk';
import {
  ClientMessage,
  DT,
  PALETTE,
  PATCH_MS,
  RING_RADIUS,
  TICK_HZ,
  TRACK_HALF,
  TRACK_LENGTH,
  buildOrbs,
  buildTrack,
  crowdRadius,
  type DevCommand,
  type FxBatch,
  type FxEvent,
  type Orb,
  type SurgePlayerView,
  type SurgeStateView,
  type Track,
  type Vec2,
} from '@rally/game-surge-server';
import { createControls } from './controls.ts';
import { createHud, esc } from './hud.ts';
import type { LocalMatch } from './local.ts';
import { applyLowFx } from './lowfx.ts';
import { loadSurgeModels } from './models.ts';
import { connect, type Net } from './net.ts';
import { Predictor, shouldPredict } from './predict.ts';
import { MatchResultView } from './result.ts';
import { createSurgeScene, type SurgeScene } from './scene.ts';
import { Steer } from './steer.ts';

const TELEMETRY_MS = 10_000;
/** Reconnection grace the room grants (RallyRoom.reconnectSeconds); reported to the host for "Rejoin match?". */
const RECONNECT_TTL_SEC = 60;
const RACING = 1,
  RING = 2;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  canvas: $<HTMLCanvasElement>('stage'),
  labels: $('labels'),
  stick: $('stick'),
  exit: $<HTMLButtonElement>('exit'),
  paused: $('paused'),
  loading: $('loading'),
  loadingBar: $('loading-bar'),
  loadingLabel: $('loading-label'),
  loadingDetail: $('loading-detail'),
};
const params = new URLSearchParams(location.search);
/** `?predict=0` draws your own crowd interpolated like everyone else's (to compare). */
const PREDICT = params.get('predict') !== '0';
/** Dev only: `?art=1` runs a whole match on this page (src/local.ts) for the store art. */
const ART = import.meta.env.DEV && params.has('art');
/** Dev only: `?lowfx=1` draws at most 15 fps at DPR 1, without MSAA, shadows or effects (the e2e; src/lowfx.ts). */
const LOWFX = import.meta.env.DEV && !ART && params.has('lowfx') && params.get('lowfx') !== '0';

const loader = createBootProgress({
  host: rally,
  veil: { root: ui.loading, bar: ui.loadingBar, label: ui.loadingLabel, detail: ui.loadingDetail },
  stages: [
    { id: 'start', label: 'Starting the game', weight: 1 },
    { id: 'models', label: 'Gathering the crowds', weight: 2 },
    { id: 'track', label: 'Building the track', weight: 1 },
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
/** Made in boot(), once the models are in. */
let scene: SurgeScene;
const hud = createHud(() => net?.start());
const controls = createControls(ui.canvas, ui.stick);
const steer = new Steer();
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
/** Other crowds: snapshots on the server's timeline, drawn 2–3 patch intervals behind (game-kit netclock.ts). */
const clock = new RenderClock({ intervalMs: PATCH_MS });
const remote = new SnapshotBuffer({
  fields: ['x', 'y', 'vx', 'vy'] as const,
  rates: { x: 'vx', y: 'vy' },
  extrapolateMs: PATCH_MS,
});
const predictor = new Predictor();
const results = new MatchResultView();
let lastResult: unknown = null;
let track: Track | null = null;
let orbs: Orb[] = [];
let trackKey = '';
let lastMatch = -1;
let lastPhase = '';
let lastCount = -1;
/** Where our crowd was drawn last (steering chases the finger from there). */
const own = { x: 0, y: 0 };
const labels = new Map<string, { el: HTMLElement; name: string; n: number }>();
/** Effects wait for the render time to reach their tick. */
const pendingFx: FxBatch[] = [];
const seenFx: Record<string, number> = {};

const currentState = (): SurgeStateView | null => {
  if (local) return local.state;
  const s = net?.state;
  return s?.players ? s : null;
};

/** Let go of the crowd on the server now: a paused page sends nothing more, and it would keep steering. */
function releaseInput() {
  const now = performance.now();
  const sent = net?.releaseStick(now);
  if (sent) predictor.recordStick(now, sent);
}

const lifecycle = createLifecycle(rally, app, {
  onPause: () => {
    ui.paused.hidden = false;
    controls.enabled = false;
    releaseInput();
    audio.suspend();
  },
  onResume: () => {
    ui.paused.hidden = true;
    controls.enabled = true;
    audio.resume();
    metrics.reset();
  },
  onExitRequested: async () => {
    exiting = true;
    netStatus.stop();
    controls.enabled = false;
    releaseInput();
    // Consented leave: the seat is freed at once. A join still in flight is awaited first.
    const joined = net ?? (await joining?.catch(() => null));
    await joined?.leave().catch(() => {});
    if (!rally.isHosted) hud.setMessage('You left the game', 'Reload to play again');
  },
  onLowMemory: () => {
    scene?.trim();
    audio.close();
  },
  // The host's game menu: the match keeps running underneath, but nothing we hold keeps steering.
  onMenu: (open) => {
    controls.enabled = !open;
    if (open) releaseInput();
  },
});
ui.exit.addEventListener('click', () => void lifecycle.exit('button'));
// In the shell, Leave is in the host's game menu: ours stays for a plain browser.
ui.exit.hidden = rally.isHosted;

const MENU = {
  settings: [
    { type: 'toggle' as const, key: 'showNames', label: 'Names over crowds', default: true },
    { type: 'toggle' as const, key: 'screenShake', label: 'Screen shake', default: true },
  ],
  help: [
    { title: 'Run', text: 'Your crowd runs by itself. Drag left and right to steer it.' },
    {
      title: 'Gates',
      text: 'Run through + and × gates to grow. Each gate works once: take it before someone else does.',
    },
    {
      title: 'Red gates and saws',
      text: 'Both cost you runners. A red gate is harmless after someone else has hit it.',
    },
    { title: 'Big is slow', text: 'A big crowd runs slower, so small crowds get to the next gates first.' },
    {
      title: 'The ring',
      text: 'The first three crowds in get extra runners. Then everyone fights: drag to move freely.',
    },
    {
      title: 'The fight',
      text: 'Crowds that touch lose runners equally. Let others wear each other down, then strike.',
    },
  ],
};
/** The latest scene settings: they can arrive before the scene is there. */
let quality: Parameters<SurgeScene['setQuality']>[0] | null = null;
function applySettings(s: PlayerSettings) {
  audio.volume = effectsVolume(s);
  controls.configure(stickLook(s.controls));
  document.body.classList.toggle('labels-off', s.game.showNames === false);
  const g = graphicsPreset(s.graphics);
  if (!FIXED_GRAPHICS) {
    setMaxPixelRatio(g.maxPixelRatio);
    if (rally.isHosted) rememberGraphics(s.graphics);
  }
  quality = {
    shadows: FIXED_GRAPHICS ? !LOWFX : g.shadows,
    effects: FIXED_GRAPHICS ? !LOWFX : g.effects,
    shake: s.game.screenShake !== false,
  };
  scene?.setQuality(quality);
}
const settings = bindSettings(rally, applySettings);
const netStatus = createNetStatus(rally, { rtt: () => net?.rttMs ?? null });
let playersKey = '';
/** Who is in the match, for the menu's People list. */
function reportPlayers(st: SurgeStateView) {
  if (!rally.isHosted) return;
  const players: MenuPlayer[] = [];
  st.players.forEach((p, id) =>
    players.push({
      name: p.name.slice(0, 32) || 'Player',
      detail: p.bot ? 'Bot' : p.status === 0 ? 'Next match' : 'Playing',
      ...(id === me ? { you: true } : {}),
    }),
  );
  players.sort((a, b) => Number(!!b.you) - Number(!!a.you) || a.name.localeCompare(b.name));
  const key = JSON.stringify(players);
  if (key === playersKey) return;
  playersKey = key;
  rally.menu.players(players.slice(0, 16));
}
const stopInput = () => {
  controls.release();
  releaseInput();
};
window.addEventListener('blur', stopInput);
window.addEventListener('pagehide', stopInput);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopInput();
});

// --- effects ---------------------------------------------------------------------------------------------
const chord = (steps: number[], gain: number, gap = 90) =>
  steps.forEach((st, i) => audio.blip(523.25 * 2 ** (st / 12), 160, { gain, delayMs: i * gap }));

function onFx(e: FxEvent, st: SurgeStateView) {
  seenFx[e.k] = (seenFx[e.k] ?? 0) + 1;
  if (e.k === 'phase') return;
  let id = '';
  st.players.forEach((p, key) => {
    if (p.slot === e.p) id = key;
  });
  const mine = id === me && id !== '';
  const at = { x: 0, y: 0 };
  const pop = (text: string, color: string, big = false) => {
    if (mine && scene.anchor(id, at)) hud.pop(at.x, at.y - 24, text, color, big);
  };
  switch (e.k) {
    case 'gate': {
      const g = track?.gates[e.g];
      const mul = g?.op === 'mul';
      if (e.d < 0) scene.fling(id, -e.d);
      pop(e.d >= 0 ? `+${e.d}` : `−${-e.d}`, e.d < 0 ? '#ff4c4c' : mul ? '#22b573' : '#2e9bff', mul);
      if (!mine) break;
      if (e.d < 0) audio.blip(240, 260, { type: 'sawtooth', slideTo: 90, gain: 0.25 });
      else chord(mul ? [0, 4, 7, 12] : [0, 7], 0.3, 60);
      break;
    }
    case 'saw':
      scene.fling(id, e.d);
      if (mine) {
        scene.shake(0.25);
        audio.blip(150, 60, { type: 'square', gain: 0.12, slideTo: 90 });
      }
      break;
    case 'arrive':
      if (mine) {
        if (e.d > 0) pop(`+${e.d}`, '#ff9f43', true);
        hud.flash(
          e.place === 1 ? 'First in!' : e.place === 2 ? 'Second in!' : e.place === 3 ? 'Third in!' : `${e.place}th in`,
          1100,
          e.d ? `+${e.d} runners` : '',
        );
        chord([0, 5, 9], 0.3);
      }
      break;
    case 'orb':
      pop(`+${e.d}`, '#2e9bff');
      if (mine) chord([7, 12], 0.3, 60);
      break;
    case 'out':
      scene.shake(mine ? 0.5 : 0.15);
      audio.blip(mine ? 330 : 520, 420, { type: 'sawtooth', slideTo: 60, gain: mine ? 0.3 : 0.12 });
      break;
    case 'win':
      if (mine) chord([0, 4, 7, 12, 16], 0.38, 110);
      break;
  }
}

/** Every patch, after it is fully decoded: feed the interpolation buffer and rebase the prediction. */
function onPatch(t: number) {
  const st = currentState();
  if (!st || !net) return;
  if (st.match !== lastMatch || (st.phase === 'countdown' && lastPhase !== 'countdown')) {
    // Everyone went back to the start line: do not interpolate across that.
    remote.clear();
    predictor.reset();
    steer.reset();
    lastMatch = st.match;
  }
  const serverMs = st.tick * DT * 1000;
  clock.observe(serverMs, t);
  const entries: [string, { x: number; y: number; vx: number; vy: number }][] = [];
  st.players.forEach((p, id) => entries.push([id, { x: p.x, y: p.y, vx: p.vx, vy: p.vy }]));
  remote.push(serverMs, entries);
  reportPlayers(st);
  const mine = st.players.get(me);
  predictor.rttMs = net.rttMs ?? 0;
  if (mine && (mine.status === RACING || mine.status === RING) && shouldPredict(st.phase)) {
    predictor.rebase(
      { x: mine.x, y: mine.y, vx: mine.vx, vy: mine.vy, n: mine.n },
      st.ring,
      clock.server.toLocal(serverMs),
      t,
    );
  } else predictor.reset();
}

/** The stick for this frame: a slider on the track, a joystick in the ring. */
function wantedStick(mine: SurgePlayerView | undefined): Vec2 {
  if (lifecycle.isPaused || exiting || !mine) return { x: 0, y: 0 };
  const onTrack = own.y < TRACK_LENGTH && mine.status !== RING;
  controls.showStick = !onTrack;
  if (!onTrack) return controls.stick;
  if (controls.usingKeys) return { x: controls.stick.x, y: 0 };
  if (!controls.drag) return { x: 0, y: 0 };
  // Two thirds of the screen's width is the width of the track.
  const unitsPerPx = (TRACK_HALF * 2) / (Math.min(innerWidth, 520) * 0.66);
  return steer.stick(controls.drag, own.x, unitsPerPx, TRACK_HALF - 0.5);
}

const anchor = { x: 0, y: 0 };
let localDebt = 0;
function frame(dt: number) {
  if (local && !localHold) {
    localDebt = Math.min(0.2, localDebt + dt);
    for (; localDebt >= DT; localDebt -= DT) local.tick();
  }
  const st = currentState();
  const now = performance.now();
  if (!st) {
    scene.update(dt, 0);
    return;
  }

  // The track of this match, rebuilt from its seed.
  const key = `${st.seed}/${st.panels}`;
  if (key !== trackKey) {
    trackKey = key;
    track = buildTrack(st.seed, st.panels);
    orbs = buildOrbs(st.seed);
    scene.setTrack(track);
  }
  scene.setTaken(st.taken);
  scene.setOrbs(orbs, st.orbs);
  scene.setRing(st.ring || RING_RADIUS);

  const mine = st.players.get(me);
  if (net) {
    const sent = net.offerStick(wantedStick(mine), now);
    if (sent) predictor.recordStick(now, sent);
  }

  // Phase cues.
  if (st.phase !== lastPhase) {
    if (st.phase === 'race' && lastPhase === 'countdown') {
      hud.flash('GO!', 650);
      audio.blip(880, 220, { gain: 0.4 });
    } else if (st.phase === 'fight') {
      hud.flash('FIGHT!', 800);
      audio.blip(196, 400, { type: 'sawtooth', slideTo: 392, gain: 0.25 });
    }
    lastPhase = st.phase;
    lastCount = -1;
  }
  if (st.phase === 'countdown') {
    const n = Math.ceil(st.timer);
    if (n !== lastCount && n > 0) audio.blip(440, 110, { gain: 0.3 });
    lastCount = n;
  }
  const inRing = mine?.status === RING;
  hud.hint(
    st.phase === 'countdown' || (st.phase === 'race' && !controls.used && !inRing)
      ? 'Drag left and right to steer'
      : (st.phase === 'ready' || (st.phase === 'fight' && st.timer < 3)) && inRing
        ? 'Drag to move around the ring'
        : null,
  );

  const renderAt = local ? null : clock.renderTime(now);
  while (pendingFx.length && (renderAt === null || pendingFx[0]!.t * DT * 1000 <= renderAt)) {
    for (const e of pendingFx.shift()!.e) onFx(e, st);
  }

  // Crowds.
  const predicting = PREDICT && shouldPredict(st.phase);
  const live: { id: string; p: SurgePlayerView; x: number; y: number }[] = [];
  st.players.forEach((p, id) => {
    if (p.status !== RACING && p.status !== RING) return;
    const pos = (id === me && predicting && net ? predictor.sample(now) : null) ??
      (renderAt === null ? null : remote.sampleAt(id, renderAt)) ?? { x: p.x, y: p.y };
    live.push({ id, p, x: pos.x, y: pos.y });
    if (id === me) {
      own.x = pos.x;
      own.y = pos.y;
    }
  });
  const shown = new Set<string>();
  const moving = shouldPredict(st.phase);
  for (const c of live) {
    shown.add(c.id);
    const clashing =
      st.phase === 'fight' &&
      live.some((o) => o !== c && Math.hypot(o.x - c.x, o.y - c.y) < crowdRadius(o.p.n) + crowdRadius(c.p.n) + 0.15);
    scene.setCrowd(c.id, {
      x: c.x,
      y: c.y,
      vx: moving ? c.p.vx : 0,
      vy: moving ? c.p.vy : 0,
      n: c.p.n,
      slot: c.p.slot,
      clashing,
      cheering: st.phase === 'over' && c.p.place === 1,
    });
    if (clashing && Math.random() < dt * 9) scene.fling(c.id, 1);
  }
  // The camera follows us, or the front runner while we watch.
  const focus = live.find((c) => c.id === me) ?? [...live].sort((a, b) => b.y - a.y || b.p.n - a.p.n)[0];
  if (focus) scene.look(focus.x, focus.y, focus.p.n, dt, st.phase === 'countdown' || st.phase === 'waiting');
  // Whole ticks arrive with the patches; the saws glide on between them. While our own crowd is predicted they have to
  // be where they will be when it gets there; watching, they belong with the others, in the past.
  const ahead = predicting && net ? predictor.aheadMs(now) : null;
  const lag = ahead !== null ? ahead / 1000 : renderAt === null ? 0 : renderAt / 1000 - st.tick * DT;
  scene.update(dt, Math.max(0, st.clock / TICK_HZ + (moving ? lag : 0)));

  for (const c of live) {
    let l = labels.get(c.id);
    if (!l) {
      const el = document.createElement('div');
      el.className = `label${c.id === me ? ' me' : ''}`;
      ui.labels.appendChild(el);
      labels.set(c.id, (l = { el, name: '', n: -1 }));
    }
    if (l.name !== c.p.name || l.n !== c.p.n) {
      l.name = c.p.name;
      l.n = c.p.n;
      l.el.innerHTML = `<span>${c.id === me ? 'You' : esc(c.p.name)}</span><b style="background:${PALETTE[c.p.slot % PALETTE.length]}">${c.p.n}</b>`;
    }
    const on = scene.anchor(c.id, anchor);
    l.el.hidden = !on;
    if (on) l.el.style.transform = `translate(${anchor.x}px, ${anchor.y}px) translate(-50%, -100%)`;
  }
  for (const [id, l] of labels) {
    if (shown.has(id)) continue;
    l.el.remove();
    labels.delete(id);
    scene.removeCrowd(id);
  }
  results.observe(st.phase, now);
  hud.render(st, me, results.current());
}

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
    drawn: scene?.drawn ?? 0,
    dpr: round(gd.maxPixelRatio, 2),
    width: gd.width,
    height: gd.height,
    readyMs,
    heapMb: jsHeapMb() ?? -1,
  };
}
setInterval(() => rally.telemetry.report('surge', collect()), TELEMETRY_MS);

// --- boot ------------------------------------------------------------------------------------------------
function reportReconnection() {
  if (!rally.isHosted || !net) return;
  void rally.session
    .reportReconnection({ roomId: net.room.roomId, token: net.room.reconnectionToken, ttlSec: RECONNECT_TTL_SEC })
    .catch(() => {});
}
const toWs = (url: string) => url.replace(/^http/, 'ws').replace(/\/+$/, '');

async function boot() {
  loader.stage('models');
  const models = await loadSurgeModels(app, (f, bytes) => loader.progress(f, bytes));
  loader.stage('track');
  scene = createSurgeScene(app, models, LOWFX ? { shadows: false, effects: false } : {});
  if (quality) scene.setQuality(quality);
  app.on('update', (dt: number) => frame(dt));
  app.start();
  // First frame before ready(), so the track is drawn under the host's screen (bounded for hidden pages).
  await new Promise<void>((resolve) => {
    app.once('frameend', () => resolve());
    setTimeout(resolve, 1000);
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
      (err: unknown) => console.warn('[surge] menu.define failed', err),
    );
  } else {
    applySafeAreaVars(safeArea());
  }
  readyMs = Math.round(performance.now() - bootStart);
  if (import.meta.env.DEV && ART) {
    const { LocalMatch } = await import('./local.ts');
    startLocal = (names, seed) => {
      local = new LocalMatch(names, seed);
      me = local.me;
    };
    startLocal(['You', 'Biscuit', 'Pickle', 'Waffles', 'Noodle'], 1);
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
      roomName: 'surge',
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
  me = net.sessionId;
  hud.setMessage(null);
  // Guests show the launch-context name; the server ignores this for signed-in players.
  net.room.send(ClientMessage.profile, { username });
  net.onPatch(onPatch);
  net.onFx((batch) => pendingFx.push(batch));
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
    net?.resync();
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
let startLocal: (names: string[], seed: number) => void = () => {};

boot().catch((err) => {
  console.error(err);
  rally.reportError(err);
  loader.done();
});

// Dev-only probe for the Playwright e2e and the art script (stripped from production builds).
if (import.meta.env.DEV) {
  const find = (name: string) => {
    let found: (SurgePlayerView & { id: string }) | null = null;
    currentState()?.players.forEach((p, id) => {
      if (p.name !== name) return;
      const { x, y, n, slot, status, entered, place, connected, bot, guest } = p;
      found = {
        id,
        name,
        x,
        y,
        vx: p.vx,
        vy: p.vy,
        n,
        slot,
        status,
        entered,
        place,
        connected,
        bot,
        guest,
        ack: p.ack,
      };
    });
    return found;
  };
  (window as unknown as { __surge: unknown }).__surge = {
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
    get taken() {
      return currentState()?.taken ?? '';
    },
    get gates() {
      return track?.gates ?? [];
    },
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
      return { ...seenFx };
    },
    /** Where our crowd is drawn. */
    get own() {
      return { ...own };
    },
    get drawn() {
      return scene.drawn;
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
    startLocal: (names: string[], seed: number) => startLocal(names, seed),
    hold(on: boolean) {
      localHold = on;
    },
    /** Let the scene catch up with the held state (runners walk to their places). */
    settle(seconds: number) {
      for (let t = 0; t < seconds; t += 1 / 60) frame(1 / 60);
    },
    get artCamera() {
      return scene.setArtCamera;
    },
  };
}
