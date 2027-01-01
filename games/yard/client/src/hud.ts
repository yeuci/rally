import {
  PALETTE,
  PLAY_TIME,
  type ResultMessage,
  type YardPlayerView,
  type YardStateView,
} from '@rally/game-yard-server';
import { resultLine } from './result.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const color = (slot: number) => PALETTE[slot % PALETTE.length]!;
/** Centimetres as everybody counts them: the winner is found with the same (match.ts). */
export const deep = (cm: number) => `${cm.toFixed(1)} cm`;

/** Who left the most on us: there has to be something to be cross about until the next match. */
function gift(state: YardStateView, mine: YardPlayerView | undefined): string {
  const from = mine?.giver ? state.players.get(mine.giver) : undefined;
  if (!mine?.place) return '';
  const got = from && mine.given > 0 ? `<b>${esc(from.name)}</b> left ${mine.given} kg on you. ` : '';
  const gave = mine.sent > 0 ? `You left ${mine.sent} kg next door.` : '';
  return got || gave ? `<div class="gift" data-role="gift">${got}${gave}</div>` : '';
}

export interface Hud {
  /** `depths`: centimetres by garden. */
  render(
    state: YardStateView,
    me: string,
    depths: readonly number[],
    result: ResultMessage | 'pending' | null,
    tip: string,
  ): void;
  /** The Heave button: how much of the wait is over (1 = rested), and whether there is enough before the blade. */
  heave(shown: boolean, wind: number, ready: boolean): void;
  /** The names over everybody's head, ours only as they begin: `head` finds where, false = off screen. */
  tags(state: YardStateView, me: string, head: (id: string, out: { x: number; y: number }) => boolean): void;
  /** Overrides the game's own banner (errors, "Joining…"); null returns to it. */
  setMessage(title: string | null, sub?: string): void;
  /** Big one-shot title ("Buried!"). */
  flash(text: string, ms: number, sub?: string): void;
}

export function createHud(on: { start(): void; heave(): void }): Hud {
  const own = $('mine');
  const clock = $('clock');
  const scores = $('scores');
  const layer = $('tags');
  const tipBox = $('tip');
  const banner = $('banner');
  const title = $('banner-title');
  const sub = $('banner-sub');
  const button = $<HTMLButtonElement>('heave');
  const start = $<HTMLButtonElement>('start');
  start.addEventListener('click', on.start);
  // At once, and without a word to the finger that steers.
  button.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    on.heave();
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
  const list = (state: YardStateView) => {
    const players: [string, YardPlayerView][] = [];
    state.players.forEach((p, id) => players.push([id, p]));
    return players;
  };

  function gardens(state: YardStateView, me: string, depths: readonly number[]) {
    const seen = new Set<string>();
    const all = list(state)
      .filter(([, p]) => p.playing || state.phase === 'waiting')
      .sort((a, b) => Number(b[0] === me) - Number(a[0] === me) || a[1].garden - b[1].garden);
    const lived = all.map(([, p]) => depths[p.garden] ?? 0);
    const [least, most] = [Math.min(...lived), Math.max(...lived)];
    for (const [id, p] of all) {
      seen.add(id);
      let c = chips.get(id);
      if (!c) {
        const el = document.createElement('div');
        scores.append(el);
        chips.set(id, (c = { el, key: '' }));
      }
      const cm = depths[p.garden] ?? 0;
      const first = cm === least && most > least && state.phase === 'play';
      const worst = cm === most && most > least && all.length > 2 && state.phase === 'play';
      const key = [p.name, deep(cm), first, worst, p.connected, p.slot].join('/');
      if (key === c.key) continue;
      c.key = key;
      c.el.className = `chip${id === me ? ' me' : ''}${first ? ' first' : ''}${worst ? ' worst' : ''}${p.connected ? '' : ' out'}`;
      c.el.innerHTML = `<i style="background:${color(p.slot)}"></i><span>${id === me ? 'You' : esc(p.name)}</span><em>${cm.toFixed(1)}</em>`;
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
    render(state, me, depths, result, tip) {
      const mine = state.players.get(me);
      document.documentElement.style.setProperty('--me', color(mine?.slot ?? 0));
      banner.classList.toggle('results', state.phase === 'over');
      const playing = state.phase === 'ready' || state.phase === 'play';
      own.hidden = clock.hidden = !playing;
      const secs = Math.max(0, Math.ceil(state.timer));
      text(clock, state.phase === 'play' ? String(secs) : '…');
      clock.classList.toggle('hurry', state.phase === 'play' && secs <= 10);
      gardens(state, me, depths);
      own.hidden ||= !mine?.playing;
      if (mine?.playing) {
        const cm = depths[mine.garden] ?? 0;
        const others = list(state).flatMap(([id, p]) => (p.playing && id !== me ? [depths[p.garden] ?? 0] : []));
        const more = Math.round((cm - Math.min(...others)) * 10) / 10;
        const worst = others.length > 1 && cm > Math.max(...others);
        const note =
          state.phase === 'ready' || !others.length
            ? 'in your yard'
            : more < 0
              ? 'the least'
              : more === 0
                ? 'level'
                : worst
                  ? 'the most!'
                  : `${more.toFixed(1)} behind`;
        const line = `<b>${deep(cm)}</b> <span>${note}</span>`;
        if (line !== lastOwn) own.innerHTML = lastOwn = line;
        own.classList.toggle('worst', worst && state.phase === 'play');
      }
      tipBox.hidden = tip === '' || override !== null;
      text(tipBox, tip);

      start.hidden = !(state.phase === 'waiting' && state.isPrivate) || override !== null;
      start.disabled = state.players.size < 2;
      if (override) return show(override.title, override.sub);
      if (state.phase === 'waiting') {
        return show(
          state.code ? 'Not in My Yard' : 'Getting ready',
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
              `<li class="${id === me ? 'me' : ''}">${p.place}<i style="background:${color(p.slot)}"></i>${id === me ? 'You' : esc(p.name)}<b>${deep(p.depth)}</b></li>`,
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
            gift(state, mine) +
            (told ? `<div class="result" data-role="result" data-kind="${told.kind}">${esc(told.text)}</div>` : '') +
            `<div>Next match in ${Math.max(1, secs)}</div>`,
        );
      }
      if (state.phase === 'ready')
        return show('Least snow wins', 'Yours is at the bottom. Push it next door!', { pop: true, high: true });
      const now = performance.now();
      if (flash && now < flash.until) return show(flash.text, esc(flash.sub), { pop: true, high: true });
      flash = null;
      return show('', '');
    },
    heave(shown, wind, ready) {
      button.hidden = !shown || override !== null;
      if (button.hidden) return;
      const w = Math.round(wind * 60) / 60;
      button.style.setProperty('--wind', String(w));
      button.classList.toggle('wait', wind < 1);
      button.classList.toggle('light', wind >= 1 && !ready);
      button.classList.toggle('now', ready);
    },
    tags(state, me, head) {
      const at = { x: 0, y: 0 };
      const seen = new Set<string>();
      const early = state.phase === 'ready' || state.timer > PLAY_TIME - 5;
      if (state.phase !== 'waiting' && state.phase !== 'over')
        state.players.forEach((p, id) => {
          if (!p.playing || (id === me && !early)) return;
          if (!head(id, at) || at.x < -40 || at.y < 40 || at.x > innerWidth + 40 || at.y > innerHeight) return;
          seen.add(id);
          let el = labels.get(id);
          if (!el) {
            el = document.createElement('div');
            layer.append(el);
            labels.set(id, el);
          }
          text(el, id === me ? 'You' : p.name);
          el.className = id === me ? 'me' : '';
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
