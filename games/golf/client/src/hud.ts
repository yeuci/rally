import {
  HOLES,
  LAST_ROUND,
  PALETTE,
  type GolfPlayerView,
  type GolfStateView,
  type ResultMessage,
} from '@rally/game-golf-server';
import { resultLine } from './result.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const nth = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
const color = (slot: number) => PALETTE[slot % PALETTE.length]!;

export interface Hud {
  render(state: GolfStateView, me: string, result: ResultMessage | 'pending' | null, tip: string): void;
  /** The names over the others: `head` finds where, false = off screen. */
  tags(state: GolfStateView, me: string, head: (id: string, out: { x: number; y: number }) => boolean): void;
  /** Points at the cup from the edge of the screen; null = it is in sight. */
  pointer(at: { x: number; y: number } | null): void;
  /** Overrides the game's own banner (errors, "Joining…"); null returns to it. */
  setMessage(title: string | null, sub?: string): void;
  /** Big one-shot title ("First in!"). */
  flash(text: string, ms: number, sub?: string): void;
}

export function createHud(on: { start(): void }): Hud {
  const round = $('round');
  const clock = $('clock');
  const scores = $('scores');
  const layer = $('tags');
  const arrow = $('pointer');
  const wedge = arrow.querySelector('i')!;
  const tipBox = $('tip');
  const banner = $('banner');
  const title = $('banner-title');
  const sub = $('banner-sub');
  const start = $<HTMLButtonElement>('start');
  start.addEventListener('click', on.start);
  let override: { title: string; sub: string } | null = null;
  let flash: { text: string; sub: string; until: number } | null = null;
  let lastTitle = '';
  let lastRound = '';
  const chips = new Map<string, { el: HTMLElement; key: string }>();
  const labels = new Map<string, HTMLElement>();
  const text = (el: HTMLElement, s: string) => {
    if (el.textContent !== s) el.textContent = s;
  };

  /** `t` is plain text; `s` is HTML built from escaped parts. */
  function show(t: string, s: string, { pop = false, high = false } = {}) {
    banner.hidden = t === '' && s === '';
    banner.classList.toggle('high', high);
    if (t !== lastTitle) {
      title.textContent = t;
      title.classList.remove('pop');
      if (pop) {
        void title.offsetWidth; // restart the animation
        title.classList.add('pop');
      }
      lastTitle = t;
    }
    if (sub.innerHTML !== s) sub.innerHTML = s;
  }
  const list = (state: GolfStateView) => {
    const players: [string, GolfPlayerView][] = [];
    state.players.forEach((p, id) => players.push([id, p]));
    return players;
  };

  function points(state: GolfStateView, me: string) {
    const seen = new Set<string>();
    const all = list(state).sort((a, b) => Number(b[0] === me) - Number(a[0] === me) || a[1].slot - b[1].slot);
    for (const [id, p] of all) {
      seen.add(id);
      let c = chips.get(id);
      if (!c) {
        const el = document.createElement('div');
        scores.append(el);
        chips.set(id, (c = { el, key: '' }));
      }
      const key = [p.name, p.points, p.order, p.connected, p.slot].join('/');
      if (key === c.key) continue;
      const wasIn = c.el.classList.contains('in');
      c.key = key;
      c.el.className = `chip${id === me ? ' me' : ''}${p.order ? ' in' : ''}${p.connected ? '' : ' out'}`;
      if (!wasIn && p.order) c.el.dataset.in = String(p.order);
      c.el.innerHTML = `<i style="background:${color(p.slot)}">${p.order ? nth(p.order) : ''}</i><span>${id === me ? 'You' : esc(p.name)}</span><b>${p.points}</b>`;
    }
    for (const [id, c] of chips) {
      if (seen.has(id)) continue;
      c.el.remove();
      chips.delete(id);
    }
    scores.hidden = state.phase === 'waiting';
    scores.classList.toggle('away', state.phase === 'over');
  }

  return {
    render(state, me, result, tip) {
      const mine = state.players.get(me);
      document.documentElement.style.setProperty('--me', color(mine?.slot ?? 0));
      banner.classList.toggle('results', state.phase === 'over');
      const playing = state.phase === 'ready' || state.phase === 'play' || state.phase === 'score';
      round.hidden = clock.hidden = !playing;
      const last = state.round === state.rounds;
      const hole = HOLES[state.hole] ?? HOLES[0]!;
      const line = `${last ? `Last hole, ×${LAST_ROUND}` : `Hole ${state.round} of ${state.rounds}`} <span>${esc(hole.name)}</span>`;
      if (line !== lastRound) round.innerHTML = lastRound = line;
      const secs = Math.max(0, Math.ceil(state.timer));
      text(clock, state.phase === 'play' ? String(secs) : state.phase === 'ready' ? '…' : '✓');
      clock.classList.toggle('hurry', state.phase === 'play' && secs <= 10 && !mine?.order);
      points(state, me);
      tipBox.hidden = tip === '' || override !== null;
      text(tipBox, tip);

      start.hidden = !(state.phase === 'waiting' && state.isPrivate) || override !== null;
      start.disabled = state.players.size < 2;
      if (override) return show(override.title, override.sub);
      if (state.phase === 'waiting') {
        return show(
          state.code ? 'Everybody Tees Off' : 'Getting ready',
          state.code
            ? `<div>${state.players.size < 2 ? 'Share this code with a friend' : `${state.players.size} are here`}</div><div class="code" data-role="code">${esc(state.code)}</div>`
            : 'Waiting for someone to join',
        );
      }
      if (state.phase === 'over') {
        // Whoever came for the next match has no place in this one.
        const players = list(state).filter(([, p]) => p.place > 0);
        players.sort((a, b) => a[1].place - b[1].place || a[1].slot - b[1].slot);
        // A guest's line is there from the start; a signed-in player's waits for the write, if they were in this match.
        const waits = mine?.guest === false && mine.place > 0;
        const told = result && (result !== 'pending' || waits) ? resultLine(result) : null;
        const rows = players
          .map(
            ([id, p]) =>
              `<li class="${id === me ? 'me' : ''}">${p.place}<i style="background:${color(p.slot)}"></i>${id === me ? 'You' : esc(p.name)}<b>${p.points}</b></li>`,
          )
          .join('');
        const winner = state.players.get(state.winner);
        const tie = players.filter(([, p]) => p.place === 1).length > 1;
        // The winner may have left by now.
        const head =
          state.winner === me ? 'You win!' : winner ? `${winner.name} wins` : tie ? 'A tie!' : 'The match is over';
        return show(
          head,
          `<ol class="places" data-role="places">${rows}</ol>` +
            (told ? `<div class="result" data-role="result" data-kind="${told.kind}">${esc(told.text)}</div>` : '') +
            `<div>Next match in ${Math.max(1, secs)}</div>`,
        );
      }
      if (state.phase === 'ready') {
        return show(hole.name, last ? `Counts double. ${esc(hole.hint)}` : esc(hole.hint), { pop: true, high: true });
      }
      if (state.phase === 'score' && mine?.playing) {
        const place = mine.place ? `${nth(mine.place)} with ${mine.points} points` : 'No points yet';
        return show(
          mine.order === 1 ? 'First in!' : mine.order ? `${nth(mine.order)} in` : 'Out of time',
          `<div class="gain" data-role="gain">+${mine.gained}</div><div>${place}</div>`,
          { pop: true, high: true },
        );
      }
      const now = performance.now();
      if (flash && now < flash.until) return show(flash.text, esc(flash.sub), { pop: true, high: true });
      flash = null;
      return show('', '');
    },
    tags(state, me, head) {
      const at = { x: 0, y: 0 };
      const seen = new Set<string>();
      if (state.phase !== 'waiting' && state.phase !== 'over')
        state.players.forEach((p, id) => {
          if (id === me || !p.playing) return;
          if (!head(id, at) || at.x < -40 || at.y < 40 || at.x > innerWidth + 40 || at.y > innerHeight) return;
          seen.add(id);
          let el = labels.get(id);
          if (!el) {
            el = document.createElement('div');
            layer.append(el);
            labels.set(id, el);
          }
          text(el, p.name);
          el.hidden = false;
          el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -100%)`;
        });
      for (const [id, el] of labels) {
        if (!state.players.get(id)) {
          el.remove();
          labels.delete(id);
        } else if (!seen.has(id)) el.hidden = true;
      }
    },
    pointer(at) {
      const top = scores.hidden ? 60 : scores.getBoundingClientRect().bottom + 30;
      const box = { left: 30, right: innerWidth - 30, top, bottom: innerHeight - 90 };
      if (!at || (at.x > 0 && at.x < innerWidth && at.y > top - 20 && at.y < innerHeight)) {
        arrow.hidden = true;
        return;
      }
      const x = Math.min(box.right, Math.max(box.left, at.x));
      const y = Math.min(box.bottom, Math.max(box.top, at.y));
      arrow.hidden = false;
      arrow.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      // The wedge's corner looks up and left before it is turned.
      wedge.style.transform = `rotate(${((Math.atan2(at.y - y, at.x - x) * 180) / Math.PI + 135).toFixed(0)}deg) scale(1.12)`;
    },
    setMessage(t, s = '') {
      override = t === null ? null : { title: t, sub: esc(s) };
      if (override) show(override.title, override.sub);
    },
    flash(t, ms, s = '') {
      flash = { text: t, sub: s, until: performance.now() + ms };
    },
  };
}
