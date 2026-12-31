// Plain helpers for reading a hand's action log the same way everywhere it is
// shown: the play-by-play list (cardUI's ActionLog), the replayer and the
// coaching report. No React and no DOM, so component files stay components-only.
import { buildReplayFrames } from './replayEngine.js';

// The analyser names made hands in Title Case ("Two Pair"); on screen they are
// sentence case like every other label ("Two pair").
export function plainHandName(name) {
  if (typeof name !== 'string' || !name) return name ?? null;
  return name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
}

// The same, for hand names that sit inside a sentence.
const HAND_NAMES = /\b(High Card|Two Pair|Three of a Kind|Full House|Four of a Kind|Straight Flush|Royal Flush)\b/g;
export function plainHandNames(text) {
  return typeof text === 'string' ? text.replace(HAND_NAMES, m => plainHandName(m)) : text;
}

const isSettling = (e) => e.action === 'show' || e.action === 'collect';

// Where a hand stops being played and starts being settled: the index (among
// its actions — the replayer's frame index) of the first show or collect that
// comes after the last card is dealt. Hands that are all in before the river
// show their cards early; those shows still belong to the street they happened
// on, and the settling starts once the board has run out. -1 if never.
export function settleStart(log) {
  let lastStreet = -1;
  (log || []).forEach((e, i) => { if (e.type === 'street') lastStreet = i; });
  let index = 0;
  for (let i = 0; i < (log || []).length; i++) {
    const e = log[i];
    if (e.type !== 'action') continue;
    if (i > lastStreet && isSettling(e)) return index;
    index++;
  }
  return -1;
}

// What to call the settling: a showdown when cards were turned over at any point
// in the hand (an all-in shown on the flop is still decided at showdown),
// otherwise just the result.
export function settleLabel(log) {
  return (log || []).some(e => e.type === 'action' && e.action === 'show') ? 'showdown' : 'result';
}

// A hand's log split into its streets, plus the closing group. Each row keeps
// its action index and each group the pot as it began and the cards it dealt.
// A street nobody acted on (everyone all in) is kept, with its cards and no rows.
//   → [{ street, cards, pot, rows: [{ ev, index }] }]
export function streetGroups(log) {
  if (!log?.length) return [];
  const { frames } = buildReplayFrames(log, null, null);
  const settle = settleStart(log);
  const label = settleLabel(log);
  const groups = [];
  let cur = { street: 'preflop', cards: [], pot: null, rows: [] };
  let index = 0;
  let boardLen = 0;
  const close = () => { if (cur.rows.length > 0 || cur.cards.length > 0) groups.push(cur); };
  for (const ev of log) {
    if (ev.type === 'street') {
      close();
      const board = ev.board || [];
      cur = { street: ev.street, cards: board.slice(boardLen), pot: frames[index - 1]?.pot ?? null, rows: [] };
      boardLen = Math.max(boardLen, board.length);
    } else if (ev.type === 'action') {
      if (index === settle) {
        close();
        cur = { street: label, cards: [], pot: frames[index - 1]?.pot ?? null, rows: [] };
      }
      cur.rows.push({ ev, index });
      index++;
    }
  }
  close();
  return groups;
}
