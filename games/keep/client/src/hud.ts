import {
  FIELD_X,
  FIELD_Y,
  KEEP,
  KEEP_HP,
  LANES,
  PADS,
  PALETTE,
  type KeepPlayerView,
  type KeepStateView,
  type ResultMessage,
} from '@rally/game-keep-server';
import { resultLine } from './result.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface MapDots {
  heroes: { x: number; y: number; slot: number }[];
  enemies: { x: number; y: number; big: boolean }[];
}

export interface Hud {
  render(state: KeepStateView, me: string, result: ResultMessage | 'pending' | null): void;
  /** Overrides the game's own banner (errors, "Joining…"); null returns to it. */
  setMessage(title: string | null, sub?: string): void;
  /** Big one-shot title (Wave 3). */
  flash(text: string, ms: number, sub?: string): void;
  /** "+12" rising from a spot on screen. */
  pop(x: number, y: number, text: string, color: string, big?: boolean): void;
  /** The purse jumps: coins came in. */
  bump(): void;
  hint(text: string | null): void;
  map(dots: MapDots, state: KeepStateView): void;
}

export function createHud(onStart: () => void): Hud {
  const party = $('party');
  const purse = $('purse');
  const wave = $('wave');
  const strength = $('strength');
  const strengthBar = $('strength-bar');
  const banner = $('banner');
  const title = $('banner-title');
  const sub = $('banner-sub');
  const hint = $('hint');
  const pops = $('pops');
  const map = $<HTMLCanvasElement>('map');
  const start = $<HTMLButtonElement>('start');
  start.addEventListener('click', onStart);
  let override: { title: string; sub: string } | null = null;
  let flash: { text: string; sub: string; until: number } | null = null;
  let lastTitle = '';
  let lastParty = '';
  const text = (el: HTMLElement, s: string) => {
    if (el.textContent !== s) el.textContent = s;
  };

  /** `t` is plain text; `s` is HTML built from escaped parts. */
  function show(t: string, s: string, big = false) {
    banner.hidden = t === '' && s === '';
    if (t !== lastTitle) {
      title.textContent = t;
      title.classList.remove('pop');
      if (big) {
        void title.offsetWidth; // restart the animation
        title.classList.add('pop');
      }
      lastTitle = t;
    }
    if (sub.innerHTML !== s) sub.innerHTML = s;
  }

  return {
    render(state, me, result) {
      const players: [string, KeepPlayerView][] = [];
      state.players.forEach((p, id) => players.push([id, p]));
      players.sort((a, b) => a[1].slot - b[1].slot);
      const html = players
        .map(([id, p]) => {
          const cls = `chip${id === me ? ' me' : ''}${p.down || !p.connected ? ' out' : ''}`;
          return `<div class="${cls}" data-name="${esc(p.name)}"><i style="background:${PALETTE[p.slot % PALETTE.length]}"></i><span class="name">${id === me ? 'You' : esc(p.name)}</span><u style="--hp:${p.hp}%"></u></div>`;
        })
        .join('');
      if (html !== lastParty) party.innerHTML = lastParty = html;
      document.body.classList.toggle('crowded', players.length > 2);
      const on = state.phase === 'calm' || state.phase === 'wave';
      text(purse, String(state.coins));
      text(
        wave,
        !on
          ? ''
          : state.phase === 'calm'
            ? `Wave ${state.wave} in ${Math.max(1, Math.ceil(state.timer))}`
            : `Wave ${state.wave} of ${state.waves} · ${state.left} left`,
      );
      $('status').hidden = !on;
      map.hidden = !on;
      text(strength, String(state.keep));
      strengthBar.style.width = `${(state.keep / KEEP_HP) * 100}%`;
      strengthBar.classList.toggle('low', state.keep < KEEP_HP * 0.35);

      const mine = state.players.get(me);
      banner.classList.toggle('results', state.phase === 'over');
      start.hidden = !(state.phase === 'waiting' && state.isPrivate) || override !== null;
      if (override) return show(override.title, override.sub);
      if (state.phase === 'waiting') {
        return show(
          state.code ? 'Hold the Keep' : 'Getting ready',
          state.code
            ? `<div>Share this code, or start alone</div><div class="code" data-role="code">${esc(state.code)}</div>`
            : '',
        );
      }
      if (state.phase === 'over') {
        const best = [...players].sort((a, b) => b[1].kills - a[1].kills || b[1].coins - a[1].coins);
        // A guest's line is there from the start; a signed-in player's waits for the write.
        const line = result && (result !== 'pending' || mine?.guest === false) ? resultLine(result) : null;
        const list = best
          .map(
            ([id, p]) =>
              `<li class="${id === me ? 'me' : ''}"><i style="background:${PALETTE[p.slot % PALETTE.length]}"></i>${id === me ? 'You' : esc(p.name)}<b>${p.kills}</b><span>beaten</span><b>${p.coins}</b><span>coins</span></li>`,
          )
          .join('');
        return show(
          state.won ? 'Dawn!' : 'The keep fell',
          `<div>${state.won ? `It still stands, with ${state.keep} left` : `in wave ${state.wave} of ${state.waves}`}</div>` +
            `<div class="score" data-role="score">${state.score} points</div>` +
            `<ol class="places" data-role="places">${list}</ol>` +
            (line ? `<div class="result" data-role="result" data-kind="${line.kind}">${esc(line.text)}</div>` : '') +
            `<div>${state.isPrivate ? 'Back to the camp' : 'Next night'} in ${Math.max(1, Math.ceil(state.timer))}</div>`,
        );
      }
      const now = performance.now();
      if (flash && now < flash.until) return show(flash.text, esc(flash.sub), true);
      flash = null;
      if (mine?.down) return show('Knocked out', `Back at the keep in ${Math.max(1, Math.ceil(mine.down / 10))}`);
      return show('', '');
    },
    setMessage(t, s = '') {
      override = t === null ? null : { title: t, sub: esc(s) };
      if (override) show(override.title, override.sub);
    },
    flash(t, ms, s = '') {
      flash = { text: t, sub: s, until: performance.now() + ms };
    },
    pop(x, y, t, color, big = false) {
      if (pops.childElementCount > 14) return;
      const el = document.createElement('div');
      el.className = `pop${big ? ' big' : ''}`;
      el.style.setProperty('--c', color);
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.textContent = t;
      el.addEventListener('animationend', () => el.remove());
      pops.appendChild(el);
    },
    bump() {
      const el = purse.parentElement!;
      el.classList.remove('bump');
      void el.offsetWidth; // restart the animation
      el.classList.add('bump');
    },
    hint(t) {
      hint.classList.toggle('gone', t === null);
      if (t !== null) text(hint, t);
    },
    map(dots, state) {
      const g = map.getContext('2d');
      if (!g) return;
      const w = map.width,
        h = map.height;
      const X = (x: number) => ((x + FIELD_X) / (FIELD_X * 2)) * w;
      const Y = (y: number) => ((FIELD_Y - y) / (FIELD_Y * 2)) * h;
      g.clearRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255, 226, 170, 0.4)';
      g.lineWidth = 9;
      g.lineJoin = 'round';
      for (const lane of LANES) {
        g.beginPath();
        lane.forEach((p, i) => (i ? g.lineTo(X(p.x), Y(p.y)) : g.moveTo(X(p.x), Y(p.y))));
        g.stroke();
      }
      g.fillStyle = 'rgba(255, 255, 255, 0.85)';
      for (const p of PADS) {
        if ((state.pads.get(String(p.id))?.level ?? 0) > 0) g.fillRect(X(p.sx) - 4, Y(p.sy) - 4, 8, 8);
      }
      g.fillStyle = '#a9bcff';
      g.fillRect(X(KEEP.x - KEEP.hw), Y(KEEP.y + KEEP.hh), X(KEEP.hw) - X(-KEEP.hw), Y(-KEEP.hh) - Y(KEEP.hh));
      const dot = (x: number, y: number, r: number) => {
        g.beginPath();
        g.arc(X(x), Y(Math.min(FIELD_Y - 0.5, y)), r, 0, 7);
        g.fill();
      };
      g.fillStyle = '#ff5f57';
      for (const e of dots.enemies) dot(e.x, e.y, e.big ? 9 : 4.5);
      g.strokeStyle = '#fff';
      g.lineWidth = 3;
      for (const p of dots.heroes) {
        g.fillStyle = PALETTE[p.slot % PALETTE.length]!;
        dot(p.x, p.y, 7);
        g.stroke();
      }
    },
  };
}
