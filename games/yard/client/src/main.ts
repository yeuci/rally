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
  type MatchRules,
  type YardPlayerView,
  type YardStateView,
  depthOf,
  dirOf,
} from '@rally/game-yard-server';
import { Forecast, type News } from './forecast.ts';
import { createHud } from './hud.ts';
import type { LocalMatch } from './local.ts';
import { loadYardModels } from './models.ts';
import { connect, type Net } from './net.ts';
import { MatchResultView } from './result.ts';
import { type PloughShow, type YardScene, createYardScene } from './scene.ts';
import { Steering, type Steer, Stick, onStreet } from './stick.ts';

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
    { id: 'models', label: 'Warming up the ploughs', weight: 8 },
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
let scene: YardScene | null = null;
const hud = createHud({ start: () => net?.start(), heave });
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
let run = 0;
let heaved = 0;
/** Centimetres by garden, counted now and then. */
let depths: number[] = [];
let countIn = 0;
const seen: Record<string, number> = {};

const currentState = (): YardStateView | null => {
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
const canPlay = (st: YardStateView | null) =>
  enabled &&
  !exiting &&
  // The finger may be there before the start: they are off at the first moment.
  (st?.phase === 'play' || st?.phase === 'ready') &&
  st.players.get(me)?.playing === true;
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
const turn = (action: Steer | null) => {
  if (action && act(action)) steering.sent(action, performance.now());
};
/** Whatever the finger says by now, if that is news. */
function steer() {
  if (!canPlay(currentState())) return;
  const { x, y } = keys.stick;
  const dir = stick.dir ?? (x || y ? dirOf(x, y) : null);
  const mine = forecast.street?.plough(me);
  if (!mine) return;
  turn(
    steering.offer(
      dir === null ? null : onStreet(dir, mine.garden, forecast.street!.ground.gardens),
      performance.now(),
    ),
  );
}
/** Over the fence. A function declaration: the HUD's button is made before it. */
function heave() {
  const st = currentState();
  if (!canPlay(st) || st?.phase !== 'play') return;
  if (!forecast.heave.ready) {
    // Say why not.
    if (forecast.heave.wind >= 1) hud.flash('Too light', 700, 'Push a heap together first');
    audio.blip(180, 90, { gain: 0.1 });
    return;
  }
  steer();
  if (act({ kind: 'heave' })) heaved++;
}
window.addEventListener('keydown', (e) => {
  if (e.repeat || (e.code !== 'Space' && e.code !== 'ShiftLeft')) return;
  e.preventDefault();
  heave();
});
/** A paused page or an open menu lets go, at once: the server goes on with the last it heard. */
function letGo() {
  finger = null;
  stick.up();
  keys.enabled = false;
  keys.enabled = true;
  turn(steering.offer(null, performance.now()));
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
    { title: 'Win', text: 'After two minutes the least snow wins. Your own yard is always the one at the bottom.' },
    {
      title: 'Drive',
      text: 'Put a finger anywhere and drag: you drive that way for as long as you hold it. The bigger the heap before your blade, the slower you are.',
    },
    { title: 'Push', text: 'Get behind your snow, and push it over the fence or out into the road. It all counts.' },
    {
      title: 'Heave',
      text: 'With a heap before the blade, throw it over the fence in one go. Whoever is under it has to dig themselves out.',
    },
    {
      title: 'The council',
      text: 'Goes round and round and throws the road into whichever yard it passes. Leave your snow where it will pass a neighbour next.',
    },
    {
      title: 'Salt',
      text: 'Falls at the gate of whoever has the most snow. Whoever gets it melts snow instead of pushing it.',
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
function reportPlayers(st: YardStateView) {
  if (!rally.isHosted) return;
  const players: MenuPlayer[] = [];
  st.players.forEach((p, id) =>
    players.push({
      name: p.name.slice(0, 32) || 'Player',
      detail: p.bot ? 'Bot' : '',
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

/** The phases and the last seconds, as sounds and titles. */
function cues(st: YardStateView) {
  const phase = `${st.match}:${st.phase}`;
  if (phase !== lastPhase) {
    lastPhase = phase;
    lastCount = -1;
    if (st.phase === 'ready') {
      steering.reset();
      chord([0, 5], 0.14, 110);
    } else if (st.phase === 'play') {
      hud.flash('Not in my yard!', 1000);
      audio.blip(660, 240, { gain: 0.22 });
    } else if (st.phase === 'over') {
      if (st.winner) scene?.celebrate(st.winner, st.winner === me);
      chord(st.winner === me ? [0, 4, 7, 12, 16] : [0, 4, 0], 0.28, 120);
    }
  }
  const left = Math.ceil(st.timer);
  if (st.phase !== 'play' && st.phase !== 'ready') return;
  if (left !== lastCount && left > 0 && (left <= 3 || (st.phase === 'play' && left === 10))) {
    audio.blip(left === 10 ? 880 : 520, 90, { gain: 0.16 });
    if (left === 10) hud.flash('Ten seconds!', 1100, 'Last chance to get rid of it');
  }
  lastCount = left;
}

/** What happened, as sounds. Ours are loud. */
function noises(st: YardStateView, events: readonly News[]) {
  for (const e of events) {
    seen[e.type] = (seen[e.type] ?? 0) + 1;
    scene?.event(e, me);
    if (e.type === 'sack') {
      chord([0, 7], 0.1, 90);
      continue;
    }
    const mine = e.id === me;
    const v = mine ? 1 : 0.3;
    if (e.type === 'heave') audio.blip(190, 260, { type: 'triangle', slideTo: 620, gain: 0.26 * v });
    else if (e.type === 'land') {
      audio.blip(120, 240, { type: 'sine', slideTo: 46, gain: 0.34 * v });
      audio.blip(900, 90, { type: 'triangle', slideTo: 200, gain: 0.05 * v });
    } else if (e.type === 'salt') {
      chord([12, 16, 19, 24], 0.18 * v, 50);
      if (mine) hud.flash('Salt!', 900, 'Snow melts before you');
      else hud.flash(`${st.players.get(e.id)?.name ?? 'Somebody'} has the salt`, 900);
    } else if (mine) {
      hud.flash('Buried!', 1100);
      for (let i = 0; i < 3; i++) audio.blip(300 - i * 60, 130, { type: 'square', gain: 0.07, delayMs: i * 110 });
    } else if (st.players.get(e.id)) audio.blip(640, 120, { type: 'triangle', slideTo: 300, gain: 0.08 });
  }
}
/** The engine, lower the more it has to push, and the blade over the road. */
function engine(dt: number, show: readonly PloughShow[], playing: boolean) {
  const mine = show.find((c) => c.id === me);
  if (mine && mine.speed > 1) run += dt;
  rattle -= dt;
  if (!mine || !playing || rattle > 0 || mine.stuck > 0) return;
  rattle = mine.speed > 0.4 ? 0.07 : 0.14;
  const strain = Math.min(1, mine.load / 1600);
  audio.blip(54 + mine.speed * 7 - strain * 14 + Math.random() * 3, 80, {
    type: 'triangle',
    gain: 0.05 + strain * 0.04,
  });
  if (mine.load > 80 && mine.speed > 0.5)
    audio.blip(700 + Math.random() * 500, 40, { type: 'triangle', slideTo: 300, gain: 0.008 + strain * 0.016 });
}
let rattle = 0;

const TIPS = {
  run: 'Drag anywhere to drive',
  push: 'Get behind your snow and push it over the fence',
  heave: 'A good heap. Heave it over!',
  next: 'You move in with the next match',
};
function tip(st: YardStateView): string {
  if (ART) return '';
  if (st.players.get(me)?.playing === false && st.phase !== 'waiting' && st.phase !== 'over') return TIPS.next;
  if (st.phase !== 'play' || st.match > 1) return '';
  if (run < 1) return TIPS.run;
  if (heaved === 0 && forecast.heave.ready) return TIPS.heave;
  return run < 9 ? TIPS.push : '';
}

/** What is on screen, from the forecast. */
function ploughs(st: YardStateView): PloughShow[] {
  const out: PloughShow[] = [];
  for (const { id } of forecast.street?.ploughs ?? []) {
    const p = st.players.get(id);
    const at = { id, slot: p?.slot ?? 0 } as PloughShow;
    if (p && forecast.show(id, at)) out.push(at);
  }
  return out;
}

let localDebt = 0;
/** The offline match's own clock, ms. */
let localNow = 0;
function tellLocal() {
  const letter = local!.teller.next(local!.match);
  if (letter) forecast.letter(letter);
  forecast.observe(local!.state, localNow, -50);
}
function frame(dt: number) {
  if (local && !localHold) {
    localDebt = Math.min(0.2, localDebt + dt);
    for (; localDebt >= 1 / 30; localDebt -= 1 / 30) {
      local.tick();
      localNow += 1000 / 30;
      tellLocal();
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
  const show = ploughs(st);
  const { street } = forecast;
  if (street) {
    const { ground, snow, sack } = street;
    countIn -= dt;
    if (countIn <= 0 || depths.length !== ground.gardens) {
      countIn = 0.25;
      depths = snow.sums().map((u, g) => depthOf(u, ground.size[g]!));
    }
    scene.update(dt, {
      ...{ key: forecast.key, phase: st.phase, ploughs: show, me, winner: st.winner, gardens: ground.gardens },
      ...{ seat: street.plough(me)?.garden ?? 0, snow, storm: forecast.storm && st.phase === 'play' },
      ...{ council: forecast.council, sack: sack.at ? sack : null, aim: canPlay(st) && forecast.heave.ready },
    });
    if (forecast.storm && st.phase === 'play' && stormOf !== forecast.key) {
      stormOf = forecast.key;
      hud.flash('Here comes more!', 1300, 'It snows harder now');
    }
  } else scene.update(dt, null);
  engine(dt, show, st.phase === 'play');
  noises(st, events);
  results.observe(st.phase, performance.now());
  hud.render(st, me, depths, results.current(), tip(st));
  const { wind, ready } = forecast.heave;
  hud.heave(canPlay(st), wind, ready);
  hud.tags(st, me, scene.head);
}
let stormOf = '';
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
setInterval(() => rally.telemetry.report('yard', collect()), TELEMETRY_MS);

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
  scene = createYardScene(app, await loadYardModels(app, (f, bytes) => loader.progress(f * 0.85, bytes)), {
    ...(LOWFX ? { shadows: false, effects: false } : {}),
  });
  settings.refresh();
  // First frame before ready(), so the street is drawn under the host's screen (bounded for hidden pages).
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
      (err: unknown) => console.warn('[yard] menu.define failed', err),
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
      forecast.key = ''; // the last one had the same number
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
      roomName: 'yard',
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
  net.onSnow((bytes) => forecast.letter(bytes));
  forecast.ask = () => net?.askSnow();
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
  const plain = (p: YardPlayerView) => {
    const { name, slot, garden, x, z, v, head, go, heaveAt, flying, stuckAt, salt, seq, place, depth, sent } = p;
    const { playing, connected } = p;
    return {
      ...{ name, slot, garden, x, z, v, head, go, heaveAt, flying, stuckAt, salt, seq, place, depth, sent },
      ...{ playing, connected },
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
  (window as unknown as { __yard: unknown }).__yard = {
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
    get shown() {
      return forecast.street !== null;
    },
    get canPlay() {
      return canPlay(currentState());
    },
    get stick() {
      return stick.dir;
    },
    /** We, as this page sees us. */
    get plough() {
      const at = {} as PloughShow;
      return forecast.show(me, at) ? at : null;
    },
    get heave() {
      return forecast.heave;
    },
    get depths() {
      return forecast.street?.snow.sums().map((u, g) => depthOf(u, forecast.street!.ground.size[g]!)) ?? [];
    },
    /** All the snow on the street as this page has it, and the frame it is of. */
    get snow() {
      return { frame: forecast.street?.frame ?? -1, total: forecast.street?.snow.total ?? 0 };
    },
    get gardens() {
      return forecast.street?.ground.gardens ?? 0;
    },
    /** CSS px of a place on the street. */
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
      if (!local) return;
      localNow += 1000 / 30;
      tellLocal();
    },
    /** Let the scene catch up with the held state. */
    settle(seconds: number) {
      for (let t = 0; t < seconds; t += 1 / 60) {
        frame(1 / 60);
        app.systems.fire('animationUpdate', 1 / 60);
      }
    },
    artView: (v: Parameters<YardScene['setArtView']>[0]) => scene?.setArtView(v),
  };
}
