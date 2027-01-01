import { PALETTE, type ResultMessage, type ScarfPlayerView, type ScarfStateView } from '@rally/game-scarf-server';
import { resultLine } from './result.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const color = (slot: number) => PALETTE[slot % PALETTE.length]!;
/** Metres as everybody counts them: the winner is found with the same (match.ts). */
export const long = (metres: number) => `${(Math.round(metres * 10) / 10).toFixed(1)} m`;

export interface Hud {
  render(state: ScarfStateView, me: string, result: ResultMessage | 'pending' | null, tip: string): void;
  /** The Dash button: how much of the wait is over (1 = ready), and whether now would be a good time. */
  dash(shown: boolean, wind: number, now: boolean): void;
  /** At the edge of the screen: that way (radians, 0 = right, clockwise) to the end of `slot`'s scarf. Null = nothing. */
  point(at: { x: number; y: number; angle: number; slot: number } | null): void;
  /** The names over the others: `head` finds where, false = off screen. */
  tags(state: ScarfStateView, me: string, head: (id: string, out: { x: number; y: number }) => boolean): void;
  /** Overrides the game's own banner (errors, "Joining…"); null returns to it. */
  setMessage(title: string | null, sub?: string): void;
  /** Big one-shot title ("Your scarf!"). */
  flash(text: string, ms: number, sub?: string): void;
}

export function createHud(on: { start(): void; dash(): void }): Hud {
  const own = $('mine');
  const clock = $('clock');
  const scores = $('scores');
  const layer = $('tags');
  const tipBox = $('tip');
  const banner = $('banner');
  const title = $('banner-title');
  const sub = $('banner-sub');
  const button = $<HTMLButtonElement>('dash');
  const pointer = $('pointer');
  const arrow = pointer.querySelector('i')!;
  const start = $<HTMLButtonElement>('start');
  start.addEventListener('click', on.start);
  // At once, and without a word to the finger that steers.
  button.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    on.dash();
  });
  let override: { title: string; sub: string } | null = null;
  let flash: { text: string; sub: string; until: number } | null = null;
  let lastTitle = '';
  let lastOwn = '';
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
  const list = (state: ScarfStateView) => {
    const players: [string, ScarfPlayerView][] = [];
    state.players.forEach((p, id) => players.push([id, p]));
    return players;
  };
  const longest = (state: ScarfStateView) => Math.max(0, ...list(state).map(([, p]) => (p.playing ? p.length : 0)));

  function lengths(state: ScarfStateView, me: string) {
    const seen = new Set<string>();
    const top = long(longest(state));
    const all = list(state).sort((a, b) => Number(b[0] === me) - Number(a[0] === me) || a[1].slot - b[1].slot);
    for (const [id, p] of all) {
      seen.add(id);
      let c = chips.get(id);
      if (!c) {
        const el = document.createElement('div');
        scores.append(el);
        chips.set(id, (c = { el, key: '' }));
      }
      const metres = p.playing ? `${Math.round(p.length)} m` : '…';
      const first = p.playing && long(p.length) === top && state.phase === 'play';
      const key = [p.name, metres, first, p.connected, p.slot, !!p.thief].join('/');
      if (key === c.key) continue;
      c.key = key;
      c.el.className = `chip${id === me ? ' me' : ''}${first ? ' first' : ''}${p.connected ? '' : ' out'}${p.thief ? ' robbed' : ''}`;
      c.el.innerHTML = `<i style="background:${color(p.slot)}"></i><span>${id === me ? 'You' : esc(p.name)}</span><em>${metres}</em>`;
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
      const playing = state.phase === 'ready' || state.phase === 'play';
      own.hidden = clock.hidden = !playing;
      const secs = Math.max(0, Math.ceil(state.timer));
      text(clock, state.phase === 'play' ? String(secs) : '…');
      clock.classList.toggle('hurry', state.phase === 'play' && secs <= 10);
      lengths(state, me);
      if (mine) {
        const ahead = longest(state) - mine.length;
        const robber = mine.thief ? state.players.get(mine.thief)?.name : undefined;
        const note = robber ? `${esc(robber)} has it!` : ahead < 0.05 ? 'the longest' : `${ahead.toFixed(1)} m behind`;
        const line = `<b>${long(mine.length)}</b> <span>${note}</span>`;
        if (line !== lastOwn) own.innerHTML = lastOwn = line;
        own.classList.toggle('robbed', !!robber);
      }
      tipBox.hidden = tip === '' || override !== null;
      text(tipBox, tip);

      start.hidden = !(state.phase === 'waiting' && state.isPrivate) || override !== null;
      start.disabled = state.players.size < 2;
      if (override) return show(override.title, override.sub);
      if (state.phase === 'waiting') {
        return show(
          state.code ? 'Loose Thread' : 'Getting ready',
          state.code
            ? `<div>${state.players.size < 2 ? 'Share this code with a friend' : `${state.players.size} are here`}</div><div class="code" data-role="code">${esc(state.code)}</div>`
            : 'Waiting for someone to join',
        );
      }
      if (state.phase === 'over') {
        // Whoever came for the next match has no place in this one.
        const players = list(state).filter(([, p]) => p.place > 0);
        players.sort((a, b) => a[1].place - b[1].place || a[1].slot - b[1].slot);
        // A guest's line is there from the start; a signed-in player's waits for the write.
        const told = result && (result !== 'pending' || mine?.guest === false) ? resultLine(result) : null;
        const rows = players
          .map(
            ([id, p]) =>
              `<li class="${id === me ? 'me' : ''}">${p.place}<i style="background:${color(p.slot)}"></i>${id === me ? 'You' : esc(p.name)}<b>${long(p.length)}</b></li>`,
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
      if (state.phase === 'ready')
        return show('Longest scarf wins', 'Catch the end of somebody else’s and run', { pop: true, high: true });
      const now = performance.now();
      if (flash && now < flash.until) return show(flash.text, esc(flash.sub), { pop: true, high: true });
      flash = null;
      return show('', '');
    },
    dash(shown, wind, now) {
      button.hidden = !shown || override !== null;
      if (button.hidden) return;
      const w = Math.round(wind * 60) / 60;
      button.style.setProperty('--wind', String(w));
      button.classList.toggle('wait', wind < 1);
      button.classList.toggle('now', now && wind >= 1);
    },
    point(at) {
      pointer.hidden = at === null;
      if (!at) return;
      pointer.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
      arrow.style.transform = `rotate(${at.angle.toFixed(3)}rad)`;
      pointer.style.setProperty('--tone', color(at.slot));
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
    setMessage(t, s = '') {
      override = t === null ? null : { title: t, sub: esc(s) };
      if (override) show(override.title, override.sub);
    },
    flash(t, ms, s = '') {
      flash = { text: t, sub: s, until: performance.now() + ms };
    },
  };
}
