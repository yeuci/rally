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
  isUnsupported,
  jsHeapMb,
  rememberGraphics,
  rememberedGraphics,
  round,
  safeArea,
} from '@rally/game-kit';
import { rally, type PlayerSettings } from '@rally/sdk';
import { Vec3 } from 'playcanvas';
import { HEIGHT_NAME, fullName, lanes, lesson, preview, remark, scales, stats, trial } from './advice.ts';
import { Bench, type SeamLine } from './bench.ts';
import { Bout } from './bout.ts';
import { Labels } from './labels.ts';
import { clamp, ease, lerp } from './maths.ts';
import { loadStitchModels } from './models.ts';
import { Monster } from './monster.ts';
import {
  BODIES,
  type BodyId,
  type Fight,
  HEIGHTS,
  MOST,
  PARTS,
  PART_IDS,
  type PartId,
  STITCH,
  type Side,
  isLegs,
  partAt,
  partDef,
  strengthOf,
  whose,
} from './rules.ts';
import {
  FAIRS,
  type Fair,
  LIVES,
  type Loose,
  OLD_ME,
  ROUNDS,
  type Run,
  TO_MOVE_UP,
  battle,
  buildOf,
  calledOf,
  carryOut,
  loot,
  nameOf,
  newRun,
  nextRound,
  over,
  pointsOf,
  seenBefore,
  takeLoot,
  takeStitch,
  think,
  worth,
} from './run.ts';
import {
  type FriendNews,
  type FriendSave,
  MET,
  type Progress,
  SHARED_SLOT,
  type Shared,
  finish,
  hang,
  isOpen,
  newsFor,
  parseProgress,
  readFriends,
  share,
  tagOf,
} from './saved.ts';
import { createSounds } from './sound.ts';
import { BURSTS, Stage, Waves, shot } from './stage.ts';

const TELEMETRY_MS = 10_000;
const PICTURES = import.meta.glob<string>('./pictures/*.webp', { query: '?url', import: 'default', eager: true });
const picture = (name: PartId | BodyId | 'spool') =>
  `<img src="${PICTURES[`./pictures/${name}.webp`] ?? ''}" alt="" draggable="false">`;

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const ui = {
  canvas: $<HTMLCanvasElement>('stage'),
  labels: $('labels'),
  column: $('column'),
  top: $('top'),
  foe: $<HTMLButtonElement>('foe'),
  plates: $('plates'),
  strip: $('strip'),
  seams: $('seams'),
  row: $('row'),
  sheet: $('sheet'),
  thread: $<SVGSVGElement>('thread'),
  finger: $('finger'),
  fade: $('fade'),
  big: $('big'),
  paused: $('paused'),
  loading: $('loading'),
  loadingBar: $('loading-bar'),
  loadingLabel: $('loading-label'),
  loadingDetail: $('loading-detail'),
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Dev only: `?lowfx=1` draws at most 15 fps at DPR 1, without clustered lighting, MSAA or shadows (lowfx.ts in the game
 * kit). The Playwright e2e uses it: CI renders WebGL in software on a small runner.
 */
const params = new URLSearchParams(location.search);
const LOWFX = import.meta.env.DEV && params.has('lowfx') && params.get('lowfx') !== '0';

const loader = createBootProgress({
  host: rally,
  veil: { root: ui.loading, bar: ui.loadingBar, label: ui.loadingLabel, detail: ui.loadingDetail },
  stages: [
    { id: 'start', label: 'Opening the barn', weight: 1 },
    { id: 'models', label: 'Collecting geese', weight: 5 },
    { id: 'bench', label: 'Threading the needle', weight: 2 },
  ],
});
const bootStart = performance.now();

// --- engine ------------------------------------------------------------------------------------------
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
let stage: Stage;
let labels: Labels;
let waves: Waves;
let bench: Bench;

// --- services --------------------------------------------------------------------------------------------
// The host takes ten writes a minute from both slots together.
const save = createSave<Progress>(rally, 'progress', parseProgress(null), {
  debounceMs: 1500,
  minIntervalMs: 9000,
  parse: (raw) => parseProgress(raw),
  onError: (err) => console.warn('[stitch] save failed', err),
});
const shared = createSave<Shared>(rally, SHARED_SLOT, share({}, [], ''), {
  debounceMs: 1000,
  minIntervalMs: 25_000,
  onError: (err) => console.warn('[stitch] sharing failed', err),
});
const solo = createSolo(rally, { user: () => rally.context?.user ?? null });
const audio = createAudio();
const sounds = createSounds(audio);
const metrics = createFrameMetrics(2000);
app.on('frameend', () => metrics.tick());

// --- state --------------------------------------------------------------------------------------------------
type Mode = 'home' | 'bench' | 'fight' | 'result' | 'end';
let mode: Mode = 'home';
let run: Run | null = null;
let bout: Bout | null = null;
let fought: (Fight & { won: boolean }) | null = null;
let friends: FriendNews[] = [];
let fast = false;
let tips = true;
let readyMs = -1;
let token = 0;
let time = 0;
let bigTimer: ReturnType<typeof setTimeout> | undefined;
/** The next one shows itself for a moment: seconds left. */
let peek = 0;
let peeked: Monster | null = null;
/** Dev only (store art): the camera is somebody else's, and time stands still. */
let art = false;
let held = false;

const userId = () => rally.context?.user.id ?? 'me';
/** The first run explains itself. */
const teaching = () => tips && !!run && run.round === 1 && save.data.runs === 0;

const lifecycle = createLifecycle(rally, app, {
  onPause: () => {
    ui.paused.hidden = false;
    bench?.cancel();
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
    await Promise.all([save.flush(), shared.flush()]);
  },
  onLowMemory: () => audio.close(),
  pauseWhileMenuOpen: true,
});

const MENU = {
  settings: [
    { type: 'toggle' as const, key: 'tips', label: 'Explain the first run', default: true },
    { type: 'toggle' as const, key: 'shake', label: 'Shake the picture', default: true },
  ],
  help: [
    {
      title: 'Sew',
      text: 'Drag parts onto your monster and swipe across the seam. Every stitch makes it hold longer. Two of the same part make a bigger one.',
    },
    {
      title: 'Look first',
      text: 'The card shows the next monster. A part strikes at its own height: high, in the middle or low. Where nothing hangs, the stuffing comes out.',
    },
    {
      title: 'Neighbours',
      text: 'Animals side by side quarrel, a clock makes its neighbours strike, a bell frightens them. Too much weight for the legs, and it keeps falling over.',
    },
    {
      title: 'Friends',
      text: 'The monsters your friends sewed wait at the fair, and yours waits for them. Win, and you may copy a limb you tore off.',
    },
    {
      title: 'A run',
      text: 'Seven fights, three hearts. Five wins open the next fair, where they know what you sewed last.',
    },
  ],
};
let quality: { shadows: boolean; effects: boolean } | null = null;
function applySettings(s: PlayerSettings) {
  audio.volume = effectsVolume(s);
  tips = s.game.tips !== false;
  if (stage) stage.canShake = s.game.shake !== false;
  refresh();
  if (LOWFX) return;
  const g = graphicsPreset(s.graphics);
  setMaxPixelRatio(g.maxPixelRatio);
  quality = { shadows: g.shadows, effects: g.effects };
  stage?.setQuality(quality);
  if (rally.isHosted) rememberGraphics(s.graphics);
}

// --- keeping ---------------------------------------------------------------------------------------------------
/** The run as it is now, for when the phone rings. */
function keep() {
  const now = run && mode !== 'end' ? structuredClone(run) : null;
  save.update((d) => {
    d.run = now;
  });
}
/** What friends may see: every fight's monster, this run's where there is one. */
function publish() {
  const rounds = { ...save.data.mine, ...run?.saved };
  const next = share(rounds, save.data.met, tagOf(userId()));
  shared.update(() => next);
}
const unlocked: string[] = [];
async function earn(...keys: string[]) {
  for (const key of keys) {
    const r = await solo.unlock(key);
    if (r.unlocked && !r.alreadyHad) unlocked.push(key);
  }
}

// --- small things on the screen ----------------------------------------------------------------------------------
const written = new WeakMap<Element, string>();
/** Only what has changed: the browser lays the rest out again for nothing. */
function write(el: HTMLElement, html: string) {
  if (written.get(el) === html) return;
  written.set(el, html);
  el.innerHTML = html;
}
function announce(text: string, ms = 1400) {
  ui.big.textContent = text;
  ui.big.classList.add('show');
  clearTimeout(bigTimer);
  bigTimer = setTimeout(() => ui.big.classList.remove('show'), ms);
}
function flash() {
  ui.fade.classList.remove('now');
  void ui.fade.offsetWidth;
  ui.fade.classList.add('now');
}
const heart = (on: boolean) =>
  `<svg viewBox="0 0 24 22" class="${on ? '' : 'gone'}"><path d="M12 21C5 15 1 11.5 1 6.8 1 3.4 3.6 1 6.8 1 9 1 11 2.2 12 4 13 2.2 15 1 17.2 1 20.4 1 23 3.4 23 6.8 23 11.5 19 15 12 21Z"/><path class="cross" d="M8 7l3 3M11 7l-3 3M13 11l3 3M16 11l-3 3"/></svg>`;
const price = (n: number) => `<span>${picture('spool')}${n}</span>`;
interface Press {
  act: string;
  text: string;
  small?: string;
  className?: string;
  off?: boolean;
}
const press = ({ act, text, small, className = '', off }: Press) =>
  `<button type="button" class="press ${className}" data-act="${act}" ${off ? 'disabled' : ''}>${text}${small ? `<small>${small}</small>` : ''}</button>`;

/** "Ann’s", "Your own, from last time". */
const ownerOf = (owner: string) => (owner === OLD_ME ? 'Your own, from last time:' : `Next: ${esc(whose(owner))}`);

// --- home --------------------------------------------------------------------------------------------------------
function goHome() {
  token++;
  mode = 'home';
  run = null;
  fought = null;
  endBout();
  stage.go('bench');
  bench.offerBodies();
  bench.visible = true;
  bench.hang(save.data.wall);
  bench.showWall(true);
  renderHome();
  refresh();
  cut();
}
const friendNames = () => {
  const names = friends.filter((f) => Object.keys(f.rounds).length).map((f) => f.name);
  if (!names.length) return '';
  const shown = names.slice(0, 2).map(esc).join(' and ');
  return names.length > 2 ? `${names.slice(0, 2).map(esc).join(', ')} and ${names.length - 2} more` : shown;
};
function renderHome() {
  const { data } = save;
  const waiting = data.run;
  const news = newsFor(friends, userId(), data.told)
    .slice(-3)
    .map(({ friend, met }) => {
      const mine = nameOf(met.body, met.called);
      const text = met.lost
        ? `${esc(friend)} met your ${mine}, and ${mine} won!`
        : `${esc(friend)} beat your ${mine}${met.took ? ` and copied its ${partDef(met.took).name.toLowerCase()}` : ''}.`;
      return `<li>${picture(met.took && !met.lost ? met.took : met.body)}<span>${text}</span></li>`;
    });
  const names = friendNames();
  const fairs = FAIRS.map((f, i) => {
    const open = isOpen(i as Fair, data.best);
    const best = data.best[i as Fair];
    const under = open ? (best ? `Best: ${plural(best, 'win')}` : 'New') : `${TO_MOVE_UP} wins before it`;
    return `<button type="button" data-fair="${i}" class="${i === data.fair ? 'on' : ''} ${open ? '' : 'shut'}" ${open ? '' : 'disabled'}>${f.name}<small>${under}</small></button>`;
  }).join('');
  const bodies = (['chair', 'tub', 'pumpkin'] as const)
    .map((b) => `<button type="button" data-body="${b}"><b>${BODIES[b].name}</b>${BODIES[b].line}</button>`)
    .join('');
  const going = waiting
    ? press({
        act: 'carry-on',
        text: `Carry on with ${nameOf(waiting.body, waiting.called)}`,
        small: `Fight ${waiting.round} of ${ROUNDS}, ${plural(LIVES - waiting.losses, 'heart')} left`,
      })
    : '';
  const line = names
    ? `${names} ${friends.length > 1 ? 'have' : 'has'} a monster at the fair.`
    : 'Then sew things onto it.';
  write(
    ui.sheet,
    `<h1>${waiting ? 'Or a new one?' : 'Pick a body'}</h1><p>${line}</p>${news.length ? `<ul class="news">${news.join('')}</ul>` : ''}<div class="fairs">${fairs}</div><p>${FAIRS[data.fair].line}</p><div class="cards">${bodies}</div>${going}`,
  );
  ui.sheet.hidden = false;
}
function begin(body: BodyId, seed = Math.floor(Math.random() * 1e6) + 1) {
  const { data } = save;
  // What friends' monsters did has been read by now.
  const told = newsFor(friends, userId(), data.told).map((n) => `${n.tag}-${n.met.id}`);
  run = newRun({
    seed,
    id: `${Date.now().toString(36)}${(seed % 36).toString(36)}`,
    body,
    fair: data.fair,
    first: data.runs === 0,
    friends: friends.filter((f) => Object.keys(f.rounds).length),
    mine: data.mine,
  });
  save.update((d) => {
    d.told = [...d.told, ...told].slice(-120);
  });
  toBench(true);
  keep();
}

// --- bench ----------------------------------------------------------------------------------------------------------
function toBench(first = false) {
  token++;
  mode = 'bench';
  fought = null;
  endBout();
  stage.go('bench');
  bench.open(run!);
  bench.visible = true;
  bench.hang(save.data.wall);
  bench.showWall(true);
  ui.sheet.hidden = true;
  ui.big.classList.remove('show');
  if (first) announce('Sew a monster!');
  refresh();
  if (!first) cut();
}
/** Look from where one should at once, behind a blink. */
function cut() {
  flash();
  stage.look(mode === 'fight' && bout ? bout.shot() : bench.shot(), 1, 99, true);
}
function foeCard(r: Run): string {
  const b = r.next;
  const rows = lanes(b)
    .map(({ height, parts }) => {
      const inside = parts.length ? parts.map((p) => picture(p.id)).join('') : '<s>open</s>';
      return `<span class="${height} n${Math.min(4, parts.length)}"><u>${HEIGHT_NAME[height]}</u>${inside}</span>`;
    })
    .join('');
  return `<span class="face">${picture(b.body)}</span><span class="about"><em>${ownerOf(b.owner)}</em><b class="title">${b.name}</b><span class="lanes">${rows}</span></span>`;
}
const weightBar = (b: Parameters<typeof scales>[0]) => {
  const s = scales(b);
  return `<div class="weight ${s.over ? 'over' : ''}"><b>${s.text}</b><i><u style="width:${Math.round(s.full * 100)}%"></u></i></div>`;
};
function strip(r: Run): string {
  const { drag, sewing, picked } = bench;
  if (drag?.snap) return `${weightBar(trial(r, drag.part, drag.snap))}<p>${preview(r, drag.part, drag.snap)}</p>`;
  if (sewing) {
    const { part, made } = sewing;
    const text =
      made < 2
        ? 'Swipe across the seam to sew it on.'
        : part.stitches >= MOST
          ? 'That will hold!'
          : r.thread
            ? 'Each stitch costs 1 thread. Swipe for more, or tap Done.'
            : 'No thread left.';
    const dots = Array.from({ length: MOST }, (_, i) => `<i class="${i < made ? 'on' : ''}"></i>`).join('');
    const holds = strengthOf(r.body, part) - STITCH * Math.max(0, part.stitches - made);
    return `<div class="what"><b>${esc(fullName(part))}</b><span>${text}</span></div><div class="sewn">${dots}<small>Seam takes <b>${Math.round(holds)}</b></small></div>`;
  }
  if (picked) {
    const size = picked.level > 1 ? ` <mark>size ${picked.level}</mark>` : '';
    const numbers = stats(picked)
      .map((s) => `<span><b>${s.value}</b>${s.label}</span>`)
      .join('');
    return `<div class="what"><b>${esc(fullName(picked))}${size}</b><span>${partDef(picked.id).line}</span></div><div class="stats">${numbers}</div>`;
  }
  const tip = teaching() ? lesson(r).text : '';
  return `${weightBar(buildOf(r))}<p class="${tip ? 'tip' : ''}">${tip || remark(r, Math.floor(time / 3.4))}</p>`;
}
function benchRow(r: Run): string {
  const { drag, sewing } = bench;
  if (drag && !drag.item?.cost)
    return press({
      act: 'scrap',
      text: 'Unravel it',
      small: `${worth(drag.part)} thread back`,
      className: `scrap ${drag.scrap ? 'on' : ''}`,
    });
  if (sewing) {
    const { made, part } = sewing;
    const out = { act: 'unstitch', text: 'Take one out', small: '1 thread back', className: 'quiet' };
    return (
      press({ ...out, off: made < 2 || part.stitches <= 2 }) +
      press({ act: 'done', text: made < 2 ? 'Sew it for me' : 'Done' })
    );
  }
  const who = r.next.owner === OLD_ME ? 'Your old monster' : esc(r.next.owner);
  const beat = teaching() ? lesson(r).ready : true;
  return (
    press({ act: 'restock', text: 'Other parts', small: '1 thread', className: 'quiet', off: r.thread < 1 }) +
    press({
      act: 'fight',
      text: 'Fight!',
      small: `${who} is waiting`,
      className: `wide ${beat ? 'beat' : ''}`,
      off: !r.parts.length,
    })
  );
}
/** Put on the screen what the bench and the run say. */
function refresh() {
  const r = run;
  const atBench = mode === 'bench' && !!r;
  const fighting = mode === 'fight' && !!bout;
  ui.top.hidden = !r || mode === 'home' || mode === 'end';
  if (r) {
    // The heart breaks when the fight is over, not when it begins.
    const lost = r.losses - (fighting && !fought?.won ? 1 : 0);
    const hearts = Array.from({ length: LIVES }, (_, i) => heart(i < LIVES - lost)).join('');
    const money = atBench ? `<span class="money">${picture('spool')}${r.thread}</span>` : '';
    const where = atBench ? `Fight ${r.round} of ${ROUNDS}` : `Fight ${r.round}`;
    write(ui.top, `<span>${where}</span><span>${hearts}</span>${money}`);
  }
  const looking = peek > 0;
  ui.foe.hidden = !atBench || !!bench.sewing;
  ui.strip.hidden = !atBench || looking;
  ui.row.hidden = (!atBench || looking) && !fighting;
  if (atBench) {
    write(ui.foe, foeCard(r));
    write(ui.strip, strip(r));
    write(ui.row, benchRow(r));
  } else if (fighting)
    write(ui.row, press({ act: 'fast', text: fast ? 'Normal speed' : 'Faster', className: 'quiet small' }));
  ui.plates.hidden = mode !== 'fight' && mode !== 'result';
  ui.seams.hidden = !fighting;
}
/** The lesson's finger: how to drag, and how to sew. */
function pointOut() {
  let [from, to]: ({ x: number; y: number } | null)[] = [null, null];
  let seconds = 1.5;
  if (mode === 'bench' && run && teaching() && !bench.drag && !peek) {
    const s = bench.sewing;
    if (s && s.made < 2) {
      const l = bench.seamLine(s.part);
      const at = (k: number) => ({ x: l.x + l.nx * k + 30, y: l.y + l.ny * k });
      [from, to, seconds] = [at(-46), at(46), 0.9];
    } else if (!s) {
      const { drag } = lesson(run);
      const path = drag && bench.path(drag.id, drag.to);
      if (path) [from, to] = path;
    }
  }
  ui.finger.hidden = !from || !to;
  if (!from || !to) return;
  const f = (time % seconds) / seconds;
  const e = ease(f);
  ui.finger.style.transform = `translate(${lerp(from.x, to.x, e).toFixed(1)}px, ${lerp(from.y, to.y, e).toFixed(1)}px)`;
  ui.finger.style.opacity = String(clamp((1 - f) * 4));
}
function needle(at: { x: number; y: number; angle: number } | null, seam?: SeamLine) {
  ui.thread.toggleAttribute('hidden', !at);
  if (!at || !seam) return;
  const [line, eye] = [ui.thread.querySelector('path')!, ui.thread.querySelector('g')!];
  const [ex, ey] = [at.x - Math.cos(at.angle) * 36, at.y - Math.sin(at.angle) * 36];
  line.setAttribute('d', `M${seam.x} ${seam.y} Q${(seam.x + ex) / 2} ${(seam.y + ey) / 2 + 26} ${ex} ${ey}`);
  eye.setAttribute('transform', `translate(${at.x} ${at.y}) rotate(${(at.angle * 180) / Math.PI})`);
}

// --- a look at the next one -------------------------------------------------------------------------------------------
function startPeek() {
  if (mode !== 'bench' || bench.sewing || bench.drag) return;
  if (peek > 0) return endPeek();
  peek = 4;
  bench.visible = false;
  stage.go('ring');
  peeked = new Monster(stage.world, run!.next, false);
  peeked.root.setLocalEulerAngles(0, 20, 0);
  peeked.jump(2.5);
  stage.root.addChild(peeked.root);
  stage.look(shot(0, 3.2, 11.5 * stage.wide, 0, 0.75, 0), 1, 99, true);
  flash();
  sounds.snap();
  refresh();
}
function endPeek() {
  if (!peeked) return;
  peek = 0;
  peeked.destroy();
  peeked = null;
  stage.go('bench');
  bench.visible = true;
  refresh();
  cut();
}

// --- the fight -----------------------------------------------------------------------------------------------------------
function startFight() {
  if (mode !== 'bench' || !run?.parts.length) return;
  endPeek();
  bench.doneSewing();
  const r = run;
  const giant = r.parts.some((p) => p.level === 3);
  fought = battle(r);
  save.update((d) => {
    d.wins += fought!.won ? 1 : 0;
  });
  keep();
  const keys = giant ? ['giant'] : [];
  if (fought.won) {
    keys.push('first_win');
    if (!fought.torn[0].length) keys.push('untouched');
    const legs = partAt(r.saved[r.round]!, 'legs');
    if (!legs || !isLegs(legs.id)) keys.push('hopper');
    if (r.next.owner === OLD_ME) keys.push('old_self');
  }
  void earn(...keys);
  showFight(fought);
}
function showFight(f: Fight & { won: boolean }) {
  const r = run!;
  mode = 'fight';
  bench.visible = false;
  stage.go('ring');
  bout = new Bout(stage, labels, sounds, waves, [r.saved[r.round]!, r.next], f);
  bout.fast = fast;
  bout.announce = (text) => announce(text, text.length > 4 ? 1500 : 700);
  announce(`${r.next.name}!`, 1400);
  renderSeams(f);
  refresh();
  cut();
}
function endBout() {
  bout?.destroy();
  bout = null;
}
interface Cell {
  side: Side;
  slot: string;
  el: HTMLElement;
  was: string;
}
let cells: Cell[] = [];
let bars: HTMLElement[] = [];
/** Both monsters' seams by height, in the order they get hit: what the fight is about at one glance. */
function renderSeams(f: Fight) {
  const r = run!;
  const builds = [r.saved[r.round]!, r.next] as const;
  const owners = ['Your', r.next.owner === OLD_ME ? 'Last time’s' : whose(r.next.owner)];
  const plate = (owner: string, k: Side) =>
    `<div><small>${esc(owner)}</small><b>${builds[k].name}</b><i><u></u></i></div>`;
  write(ui.plates, owners.map((o, k) => plate(o, k as Side)).join(''));
  written.delete(ui.plates);
  bars = [...ui.plates.querySelectorAll('u')];
  const side = (s: Side, h: (typeof HEIGHTS)[number]) => {
    const list = s ? f.order[s][h] : [...f.order[s][h]].reverse();
    const inside = list.map(
      (slot) => `<i data-side="${s}" data-slot="${slot}">${picture(partAt(builds[s], slot)!.id)}<u></u></i>`,
    );
    return `<span class="${s ? '' : 'mine'}">${inside.join('') || '<s>open</s>'}</span>`;
  };
  ui.seams.innerHTML = HEIGHTS.map(
    (h) => `<div class="${h}">${side(0, h)}<b>${HEIGHT_NAME[h]}</b>${side(1, h)}</div>`,
  ).join('');
  cells = [...ui.seams.querySelectorAll<HTMLElement>('i')].map((el) => ({
    ...{ side: Number(el.dataset.side) as Side, slot: el.dataset.slot!, el, was: '' },
  }));
}
function renderFight(b: Bout) {
  bars.forEach((u, i) => {
    u.style.width = `${Math.round(Math.max(0, b.left[i as Side]) * 100)}%`;
  });
  for (const c of cells) {
    const p = b.part(c.side, c.slot);
    const left = p ? Math.round(clamp(p.left) * 20) / 20 : 0;
    const now = p ? `${left > 0.55 ? '' : left > 0.25 ? 'worn' : 'thin'} ${p.flash > 0.2 ? 'hit' : ''}` : 'gone';
    if (c.was === `${now}${left}`) continue;
    c.was = `${now}${left}`;
    c.el.className = now;
    c.el.style.setProperty('--left', String(left));
  }
}
let spoils: Loose[] = [];
function showResult() {
  const r = run!;
  const f = fought!;
  mode = 'result';
  if (bout) bout.resting = true;
  spoils = loot(r, f);
  const body = (w: (typeof f.report)[0][number]) => picture(w.part ?? r.body);
  const why = f.report[0].map((w) => `<li>${body(w)}<span>${esc(w.text)}</span></li>`).join('');
  const choice = spoils
    .slice(0, 4)
    .map((l, i) => {
      const by = l.by ? whose(l.by) : '';
      return `<button type="button" data-loot="${i}">${picture(l.id)}<b>${esc(by[0]!.toUpperCase() + by.slice(1))}</b>${PARTS[l.id].name}</button>`;
    })
    .join('');
  const last = over(r);
  const end = choice
    ? `<p>Copy one thing you tore off:</p><div class="cards loot">${choice}</div>`
    : press({ act: 'onward', text: last ? 'See how it went' : 'Back to the bench' });
  write(ui.sheet, `<h2 class="${f.won ? 'good' : 'bad'}">${f.won ? 'You won!' : 'Beaten'}</h2><ul>${why}</ul>${end}`);
  ui.sheet.hidden = false;
  refresh();
}
function pickLoot(i: number) {
  const l = spoils[i];
  if (mode !== 'result' || !run || !l) return;
  const before = run.trophies.length;
  takeLoot(run, l);
  const t = run.trophies[before];
  if (t) save.update((d) => hang(d, t));
  if (t?.tag) void earn('borrowed');
  if (save.data.kinds.length >= PART_IDS.length) void earn('every_kind');
  sounds.take();
  onward(l.id);
}
/** On to the next fight, or to the end of the run. */
function onward(took: PartId | null = null) {
  const r = run;
  if (mode !== 'result' || !r) return;
  const foe = r.foes[r.round - 1]!;
  if (foe.kind === 'friend') {
    const met = {
      ...{ id: `${r.id}-${r.round}`, to: foe.tag, round: r.round, lost: !fought!.won, took },
      ...{ body: r.next.body, called: calledOf(r.next) },
    };
    save.update((d) => {
      d.met = [...d.met.filter((m) => m.id !== met.id), met].slice(-MET);
    });
  }
  publish();
  if (over(r)) return void finishRun(r);
  nextRound(r);
  toBench();
  keep();
}

// --- the end of a run ---------------------------------------------------------------------------------------------------------
async function finishRun(r: Run) {
  const mine = ++token;
  mode = 'end';
  endBout();
  const points = pointsOf(r);
  const before = save.data.points;
  let opened: Fair | null = null;
  save.update((d) => {
    opened = finish(d, structuredClone(r), points);
  });
  void save.flush();
  stage.go('bench');
  bench.pose(r);
  bench.visible = true;
  bench.hang(save.data.wall);
  bench.showWall(true);
  cut();
  if (r.wins > 3) {
    sounds.win();
    stage.burst(new Vec3(0, 2, 0.5), BURSTS.confetti(80));
    bench.me!.dancing = true;
  }
  const lost = [...r.log].reverse().find((l) => !l.won);
  const limbs = [...new Set(r.trophies.map((t) => `${whose(t.by)} ${PARTS[t.id].name.toLowerCase()}`))];
  const title = r.wins >= ROUNDS ? 'All seven!' : plural(r.wins, 'win');
  const name = nameOf(r.body, r.called);
  const notes = [
    lost
      ? `What cost you the most: ${esc(lost.why[0]!.toLowerCase() + lost.why.slice(1).split('. ')[0]!.replace(/\.$/, ''))}.`
      : '',
    limbs.length ? `New on your wall: ${esc(limbs.slice(0, 3).join(', '))}${limbs.length > 3 ? ' and more' : ''}.` : '',
    `${name} is kept: it may be waiting for you next time, and for your friends.`,
  ].filter(Boolean);
  const render = (board: string) => {
    const got = unlocked.length
      ? `<div class="badge">Unlocked: ${unlocked.map((k) => TITLES[k] ?? k).join(' · ')}</div>`
      : '';
    const open = opened === null ? '' : `<div class="badge">The ${FAIRS[opened].name} is open to you now!</div>`;
    write(
      ui.sheet,
      `<h2 class="${r.wins > 3 ? 'good' : ''}">${title}</h2><div class="score"><span><b>${points}</b>points</span><span><b>${Math.max(before, points)}</b>best</span><span><b>${save.data.kinds.length}/${PART_IDS.length}</b>kinds of limb</span></div>${open}${got}${notes.map((n) => `<p class="note">${n}</p>`).join('')}<p class="note"><b>${board}</b></p>${press({ act: 'home', text: 'To the fair again' })}`,
    );
    ui.sheet.hidden = false;
  };
  render('Leaderboard …');
  refresh();
  if (r.wins >= ROUNDS) await earn('all_seven');
  if (r.fair === 2 && r.wins >= TO_MOVE_UP) await earn('blue_ribbon');
  const sent = await solo.submit('points', points);
  const top = await solo.top('points', { scope: 'friends', limit: 10 });
  if (token !== mine) return;
  const me = solo.findMe(top.entries);
  render(
    sent.source === 'local' || top.source === 'local'
      ? rally.isHosted
        ? 'Leaderboard unavailable'
        : 'Playing offline'
      : me
        ? `Number ${me.rank} among your friends, with ${me.score} points`
        : 'Not on the board yet',
  );
  unlocked.length = 0;
}
const TITLES: Record<string, string> = {
  first_win: 'The Fluff Flies',
  all_seven: 'Best in Show',
  borrowed: 'Borrowed Limb',
  giant: 'Three of a Kind',
  old_self: 'Over Yourself',
  untouched: 'Not a Scratch',
  hopper: 'Who Needs Legs?',
  every_kind: 'Cabinet of Curiosities',
  blue_ribbon: 'Blue Ribbon',
};

/** Back to where the run was left: at the bench, or in the middle of a fight. */
function carryOn() {
  const kept = save.data.run;
  if (!kept) return;
  run = structuredClone(kept);
  const f = seenBefore(run);
  if (!f) return toBench();
  fought = f;
  bench.clear();
  showFight(f);
  ui.sheet.hidden = true;
}

// --- input ------------------------------------------------------------------------------------------------------------------------
const mayPlay = () => !lifecycle.isPaused && !lifecycle.isExiting;
function act(name: string) {
  if (!mayPlay()) return;
  switch (name) {
    case 'carry-on':
      sounds.tap();
      carryOn();
      break;
    case 'restock':
      bench.restock();
      break;
    case 'fight':
      startFight();
      break;
    case 'done':
      bench.doneSewing();
      break;
    case 'unstitch':
      bench.unstitch(takeStitch);
      break;
    case 'fast':
      fast = !fast;
      if (bout) bout.fast = fast;
      refresh();
      break;
    case 'onward':
      sounds.tap();
      onward();
      break;
    case 'home':
      sounds.tap();
      goHome();
      break;
  }
}
ui.column.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
  if (!b || b.disabled || !mayPlay()) return;
  const { act: name, body, fair, loot: i } = b.dataset;
  if (name) act(name);
  else if (body) bench.choose(body as BodyId);
  else if (i) pickLoot(Number(i));
  else if (fair) {
    sounds.tap();
    save.update((d) => {
      d.fair = Number(fair) as Fair;
    });
    renderHome();
  } else if (b === ui.foe) startPeek();
});
let finger: number | null = null;
ui.canvas.addEventListener('pointerdown', (e) => {
  if (!mayPlay() || finger !== null || !bench) return;
  if (peek > 0) return endPeek();
  if (mode !== 'home' && mode !== 'bench') return;
  finger = e.pointerId;
  ui.canvas.setPointerCapture(e.pointerId);
  bench.down(e.clientX, e.clientY);
});
ui.canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId === finger && mayPlay()) bench.move(e.clientX, e.clientY);
});
for (const [name, lost] of [
  ['pointerup', false],
  ['pointercancel', true],
] as const)
  ui.canvas.addEventListener(name, (e) => {
    if (e.pointerId !== finger) return;
    finger = null;
    if (lost) bench.cancel();
    else bench.up();
  });
function overScrap(x: number, y: number) {
  const r = ui.row.getBoundingClientRect();
  return y > r.top - 6 && x > r.left - 10 && x < r.right + 10;
}

// --- every frame ---------------------------------------------------------------------------------------------------------------------
let remarked = 0;
function update(real: number) {
  const dt = held ? 0 : real;
  time += dt;
  stage.begin();
  if (bout) {
    const done = bout.update(dt);
    if (mode === 'fight' && done) showResult();
    if (mode === 'fight' || mode === 'result') renderFight(bout);
  } else if (peeked) {
    for (let left = dt; left > 1e-4; left -= 0.034) peeked.update(Math.min(left, 0.034));
    peeked.draw();
    if ((peek -= dt) <= 0) endPeek();
  } else {
    bench.update(dt);
    const me = bench.me;
    if (mode === 'end' && me?.dancing && me.onGround && Math.sin(time * 1.4) > 0.8) me.jump(2.4);
  }
  const now = bout ? bout.shot() : peeked ? null : bench.shot();
  if (now && !art) stage.look(now, dt, now.rate);
  waves.update(dt);
  stage.end(dt);
  labels.update(dt);
  pointOut();
  // The bench has several things to say, one after the other.
  if (mode === 'bench' && Math.floor(time / 3.4) !== remarked) {
    remarked = Math.floor(time / 3.4);
    refresh();
  }
}

// --- telemetry -------------------------------------------------------------------------------------------------------------------------
function collect() {
  const f = metrics.snapshot();
  const gd = app.graphicsDevice;
  return {
    fps: f.fps,
    frameMs: f.frameMs,
    p95Ms: f.p95Ms,
    worstMs: f.worstMs,
    mode,
    round: run?.round ?? 0,
    fair: run?.fair ?? -1,
    wins: run?.wins ?? 0,
    runs: save.data.runs,
    friends: friends.length,
    paused: lifecycle.isPaused,
    calls: app.stats.drawCalls.total,
    dpr: round(gd.maxPixelRatio, 2),
    width: gd.width,
    height: gd.height,
    readyMs,
    heapMb: jsHeapMb() ?? -1,
  };
}
const telemetryTimer = setInterval(() => rally.telemetry.report('stitch', collect()), TELEMETRY_MS);

// --- boot --------------------------------------------------------------------------------------------------------------------------------
async function meetFriends() {
  if (!rally.isHosted) return;
  try {
    const { entries } = await rally.save.friends(SHARED_SLOT);
    friends = readFriends(entries as FriendSave[], userId());
    if (mode === 'home') renderHome();
  } catch (err) {
    // An older app: the regulars of the fair are enough.
    if (!isUnsupported(err)) console.warn('[stitch] no word from friends', err);
  }
}
let settings: ReturnType<typeof bindSettings>;
async function boot() {
  const saved = save.load().catch(() => save.data);
  loader.stage('models');
  const models = await loadStitchModels(app, (f, bytes) => loader.progress(f, bytes));
  loader.stage('bench');
  app.start();
  stage = new Stage(app, models, LOWFX ? { shadows: false, effects: false } : {});
  labels = new Labels(ui.labels, stage);
  waves = new Waves(app, stage);
  bench = new Bench(stage, labels, sounds, {
    changed: () => {
      refresh();
      if (mode === 'bench' && !bench.drag) keep();
    },
    chosen: (body) => begin(body),
    overScrap,
    needle,
    say: (text) => announce(text, 1200),
    price,
  });
  settings = bindSettings(rally, applySettings);
  if (quality) stage.setQuality(quality);
  app.on('update', update);
  goHome();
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
      (err: unknown) => console.warn('[stitch] menu.define failed', err),
    );
  } else {
    applySafeAreaVars(safeArea());
  }
  readyMs = Math.round(performance.now() - bootStart);
  await saved;
  void shared.load().catch(() => {});
  if (mode === 'home') {
    bench.hang(save.data.wall);
    renderHome();
  }
  loader.done();
  await meetFriends();
}

boot().catch((err) => {
  console.error(err);
  rally.reportError(err);
  loader.done();
});

type Laid = readonly [id: PartId, slot: string, stitches?: number, level?: number, by?: string];
// Dev-only probe for the Playwright e2e and the art script (stripped from production builds).
if (import.meta.env.DEV) {
  (window as unknown as { __stitch: unknown }).__stitch = {
    get lowfx() {
      return LOWFX;
    },
    get mode() {
      return mode;
    },
    get run() {
      return run && structuredClone(run);
    },
    get fight() {
      return fought && { won: fought.won, time: fought.time, events: fought.events.length };
    },
    get friends() {
      return friends;
    },
    get sewing() {
      const s = bench.sewing;
      return s && { slot: s.part.slot, id: s.part.id, made: s.made };
    },
    get dragging() {
      return bench.drag && { id: bench.drag.part.id, snap: bench.drag.snap };
    },
    get teaching() {
      return teaching();
    },
    get paused() {
      return lifecycle.isPaused;
    },
    get save() {
      return { ...save.data, version: save.version };
    },
    get shared() {
      return shared.data;
    },
    get metrics() {
      return collect();
    },
    /** CSS px of something on the shelves, or of a socket. */
    touch: (what: Parameters<Bench['touch']>[0]) => bench.touch(what),
    seam: () => bench.sewing && bench.seamLine(bench.sewing.part),
    begin(body: BodyId, seed?: number, fair?: Fair) {
      if (fair !== undefined) save.data.fair = fair;
      begin(body, seed);
    },
    /** One sensible thing at the bench, without fingers; false when there is nothing left to do. */
    think() {
      const m = run && mode === 'bench' ? think(run, 5) : null;
      if (!m) return false;
      bench.doneSewing();
      carryOut(run!, m);
      bench.open(run!);
      keep();
      refresh();
      return true;
    },
    startFight,
    /** Run a fight to its end at once. */
    skip() {
      for (let i = 0; i < 4000 && mode === 'fight'; i++) update(0.05);
    },
    seek(seconds: number) {
      for (let t = 0; t < seconds; t += 0.05) update(0.05);
    },
    pickLoot,
    onward,
    goHome,
    /** Store art: look from here to there; null = the game's own camera. */
    artView(v: [number, number, number, number, number, number] | null) {
      art = !!v;
      stage.setArtView(v && shot(...v));
    },
    hold(on: boolean) {
      held = on;
    },
    /** The bench with this on it, and that in the ring next: for store art. */
    lay(
      body: BodyId,
      mine: readonly Laid[],
      foe: { body: BodyId; name: string; owner: string; parts: readonly Laid[] },
      more: {
        round?: number;
        thread?: number;
        shop?: PartId[];
        spares?: [PartId, string?][];
        /** Nothing on the shelves or the wall. */
        bare?: boolean;
      } = {},
    ) {
      const parts = (l: readonly Laid[]) =>
        l.map(([id, slot, stitches = 3, level = 1, by]) => ({ id, slot, stitches, level, by }));
      begin(body, 7);
      run!.round = more.round ?? 1;
      run!.parts = parts(mine);
      run!.next = { ...foe, parts: parts(foe.parts) };
      run!.foes[run!.round - 1] = { kind: 'rival', name: foe.owner };
      run!.thread = more.thread ?? 5;
      run!.called = 0;
      run!.shop = (more.bare ? [] : (more.shop ?? ['ram'])).map((id) => ({ id, cost: PARTS[id].cost }));
      run!.spares = (more.spares ?? []).map(([id, by]) => ({ id, by, stitches: 2, level: 1 }));
      toBench();
      bench.showWall(!more.bare);
      if (!more.bare)
        bench.hang([
          { id: 'teapot', by: 'Waffles' },
          { id: 'goose', by: 'Biscuit' },
        ]);
    },
    bout: () => bout,
    bench: () => bench,
  };
}
