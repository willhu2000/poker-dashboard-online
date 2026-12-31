// Pure helpers for the player view: classifying, searching, sorting and ranking
// the entries of a player's `handsHistory`. No React and no DOM, so the
// component files stay components-only (react-refresh) and this stays testable.
import { bestHand } from './handEval.js';
import { classifyHand } from './parser.js';
import { fmtDate, parseLocalDate } from './format.js';
import { lookupTerm } from './glossary.js';

// ── Identity ──────────────────────────────────────────────────────────────────

// Stable key for a hand within one player's history. Hand numbers restart every
// session, so the session id is part of it whenever there is one.
export function handId(h) {
  return h.sessionId ? `${h.sessionId}-${h.num}` : String(h.num);
}

// ── Hole cards ────────────────────────────────────────────────────────────────

const RANK_VAL = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };

// classifyHand with a dash for unknown cards.
export const categoryLabel = (c1, c2) => (c1 && c2 ? classifyHand(c1, c2) : '—');

// AA, KK, QQ and suited AK — the hands the "premium showdowns" list tracks.
export function isPremiumHand(c1, c2) {
  if (!c1 || !c2) return false;
  const r1 = RANK_VAL[c1.rank] || 0, r2 = RANK_VAL[c2.rank] || 0;
  if (r1 === r2 && r1 >= 12) return true;
  return ((r1 === 14 && r2 === 13) || (r1 === 13 && r2 === 14)) && c1.suit === c2.suit;
}

export function premiumLabel(c1, c2) {
  if (!c1 || !c2) return '';
  return c1.rank === c2.rank ? c1.rank + c1.rank : 'AKs';
}

// Sort key for the Cards column: pairs first, then by high card, suited a nudge up.
export function holeStrength(c1, c2) {
  if (!c1 || !c2) return -1;
  const r1 = RANK_VAL[c1.rank] || 0, r2 = RANK_VAL[c2.rank] || 0;
  const hi = Math.max(r1, r2), lo = Math.min(r1, r2);
  const suited = c1.suit === c2.suit && c1.suit !== '?';
  if (r1 === r2) return 500 + hi * 10;
  return hi * 15 + lo + (suited ? 1 : 0);
}

// The hand this player made by the end of the board. Null when their hole cards
// were never seen: the board's own rank says nothing about what they held.
export function madeHand(h) {
  if (!h.c1 || !h.c2) return null;
  const board = (h.board || []).filter(c => c && c.rank);
  if (board.length === 0) {
    return h.c1.rank === h.c2.rank ? { rank: 1, name: 'Pair' } : { rank: 0, name: 'High Card' };
  }
  return bestHand([h.c1, h.c2], board) ?? null;
}

// Hand and category names come from the analyser in Title Case ("Two Pair",
// "One-Gap Connector", "Micro Pair (44-22)"). On screen they are sentence case
// like every other label: only the first letter stays capital, anything in
// brackets (card codes) is left alone, and a rank range gets an en dash.
// Display only — searching and sorting keep using the analyser's own strings.
export function plainCase(name) {
  if (typeof name !== 'string' || !name) return name ?? null;
  const at = name.indexOf('(');
  const words = at < 0 ? name : name.slice(0, at);
  const codes = at < 0 ? '' : name.slice(at).replace(/([AKQJT2-9]{2})-([AKQJT2-9]{2})/g, '$1–$2');
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase() + codes;
}

// ── Result ────────────────────────────────────────────────────────────────────

// One label per hand, most notable first. Order doubles as the Result sort.
export const RESULT_ORDER = ['folded', 'lost', 'won', 'split', 'suckout', 'badbeat', 'cooler'];

export function resultKey(h) {
  if (h.isCooler) return 'cooler';
  if (h.isBadBeat) return 'badbeat';
  if (h.isSuckOut) return 'suckout';
  if (h.isSplit) return 'split';
  if (h.won) return 'won';
  if (h.wasShown) return 'lost';
  return 'folded';
}

// Words a search for the result may use.
const RESULT_WORDS = {
  cooler: 'cooler',
  badbeat: 'bad beat',
  suckout: 'suck-out suckout',
  split: 'split won win',
  won: 'won win',
  lost: 'lost loss',
  folded: 'fold folded',
};

// ── Card query ────────────────────────────────────────────────────────────────
// Free-form hole-card search: "AA", "AKs", "AKo", "1010", "kd", "ace of spades".

const RANK_WORDS = {
  a: 'A', ace: 'A', aces: 'A',
  k: 'K', king: 'K', kings: 'K',
  q: 'Q', queen: 'Q', queens: 'Q',
  j: 'J', jack: 'J', jacks: 'J',
  t: '10', ten: '10', tens: '10', 10: '10',
  9: '9', nine: '9', nines: '9', 8: '8', eight: '8', eights: '8',
  7: '7', seven: '7', sevens: '7', 6: '6', six: '6', sixes: '6',
  5: '5', five: '5', fives: '5', 4: '4', four: '4', fours: '4',
  3: '3', three: '3', threes: '3', 2: '2', two: '2', twos: '2', deuce: '2', deuces: '2',
};
const SUIT_WORDS = {
  s: 's', spade: 's', spades: 's', h: 'h', heart: 'h', hearts: 'h',
  d: 'd', diamond: 'd', diamonds: 'd', c: 'c', club: 'c', clubs: 'c',
};

// → { cards: [{ rank, suit|null }, …up to two], suited: true | false | null }
// `suited` is set only by a two-rank token with an s/o suffix ("AKs", "QJo").
export function parseCardQuery(input) {
  const toks = String(input || '').toLowerCase().split(/[\s,]+/).filter(Boolean);
  const cards = [];
  let suited = null;
  let i = 0;
  while (i < toks.length && cards.length < 2) {
    const t = toks[i];
    // compact rank + suit: "as", "kd", "10h"
    const rs = t.match(/^(a|k|q|j|10|[2-9])(s|h|d|c)$/);
    if (rs) { cards.push({ rank: RANK_WORDS[rs[1]], suit: SUIT_WORDS[rs[2]] }); i++; continue; }
    // a rank word, optionally followed by "of" and a suit word
    if (RANK_WORDS[t]) {
      const rank = RANK_WORDS[t];
      const next = toks[i + 1] === 'of' ? i + 2 : i + 1;
      if (next < toks.length && SUIT_WORDS[toks[next]]) { cards.push({ rank, suit: SUIT_WORDS[toks[next]] }); i = next + 1; }
      else { cards.push({ rank, suit: null }); i++; }
      continue;
    }
    // doubled rank: "aa", "kk", "99", "1010"
    const dd = t.match(/^([akqjt2-9])\1$/);
    if (dd || t === '1010') {
      const r = dd ? RANK_WORDS[dd[1]] : '10';
      cards.push({ rank: r, suit: null }, { rank: r, suit: null });
      i++; continue;
    }
    // two ranks, optionally suited / offsuit: "ak", "aks", "qjo", "10j"
    const tr = t.match(/^(10|[akqjt2-9])(10|[akqjt2-9])([so])?$/);
    if (tr) {
      const r1 = RANK_WORDS[tr[1]], r2 = RANK_WORDS[tr[2]];
      cards.push({ rank: r1, suit: null }, { rank: r2, suit: null });
      if (tr[3] && r1 !== r2) suited = tr[3] === 's';
      i++; continue;
    }
    i++;
  }
  return { cards: cards.slice(0, 2), suited };
}

function cardMatches(card, want) {
  if (!card || !want) return false;
  if (want.rank && card.rank !== want.rank) return false;
  if (want.suit && card.suit !== want.suit) return false;
  return true;
}

export function handMatchesCardQuery(c1, c2, parsed) {
  const { cards, suited } = parsed;
  if (!cards.length) return true;
  if (cards.length === 1) return cardMatches(c1, cards[0]) || cardMatches(c2, cards[0]);
  const [a, b] = cards;
  const ranksMatch = (cardMatches(c1, a) && cardMatches(c2, b)) || (cardMatches(c1, b) && cardMatches(c2, a));
  if (!ranksMatch || suited == null) return ranksMatch;
  return suited === (c1.suit === c2.suit && c1.suit !== '?');
}

// ── Search, filter, sort ──────────────────────────────────────────────────────

// Does a (lower-case) query name this session date? Only a query that is clearly
// a date counts: digits, matched against the stored and the MM-DD-YYYY forms as
// they always were, or a month by name — at least its first three letters,
// optionally followed by a day and a year ("jan", "january 9", "feb 27 2026").
// A single letter is a card rank, never a month.
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
export function matchesDate(iso, q) {
  if (!iso || !q) return false;
  if (/^[\d\s\-/.]+$/.test(q)) return iso.includes(q) || fmtDate(iso.slice(0, 10)).includes(q);
  const m = q.match(/^([a-z]{3,9})\.?(?:\s+(\d{1,2}))?(?:,?\s+(\d{4}))?$/);
  if (!m) return false;
  const d = parseLocalDate(iso);
  if (!d || !MONTH_NAMES[d.getMonth()].startsWith(m[1])) return false;
  if (m[2] && Number(m[2]) !== d.getDate()) return false;
  if (m[3] && Number(m[3]) !== d.getFullYear()) return false;
  return true;
}

// A whole query that is one hole-card code with a letter in it: two ranks with an
// optional s/o ("ak", "t9s", "qjo") or one card ("as", "10h"). All-digit codes
// ("99", "1010") are left out: they are also hand numbers and pot sizes.
const COMPACT_CARDS = /^(?=.*[a-z])(?:(?:10|[akqjt2-9]){2}[so]?|(?:a|k|q|j|10|[2-9])[shdc])$/;

export const SEARCH_COLUMNS = [
  { key: 'all', label: 'All columns' },
  { key: 'hand', label: 'Hand #' },
  { key: 'cards', label: 'Cards' },
  { key: 'type', label: 'Category' },
  { key: 'session', label: 'Session', mergedOnly: true },
  { key: 'pos', label: 'Position' },
  { key: 'result', label: 'Result' },
  { key: 'strength', label: 'Made hand' },
  { key: 'pot', label: 'Pot' },
];

export function matchesSearch(h, query, col = 'all') {
  const q = String(query || '').toLowerCase().trim();
  if (!q) return true;
  // "#4" is that hand number exactly (the coaching report links hands this way);
  // a bare "4" stays a loose match (4, 14, 40…).
  const exactHand = q.match(/^#\s*(\d+)$/);
  const byHand = () => (exactHand ? h.num === Number(exactHand[1]) : String(h.num).includes(q) || `#${h.num}`.includes(q));
  const byType = () => categoryLabel(h.c1, h.c2).toLowerCase().includes(q);
  const byCards = () => {
    const parsed = parseCardQuery(q);
    return parsed.cards.length > 0 ? handMatchesCardQuery(h.c1, h.c2, parsed) : byType();
  };
  const bySession = () => matchesDate(h.sessionDate, q);
  const byPos = () => (h.pos || '').toLowerCase() === q;
  const byResult = () => RESULT_WORDS[resultKey(h)].includes(q);
  const byPot = () => String(h.potSize || 0).includes(q);
  const byStrength = () => (madeHand(h)?.name ?? '').toLowerCase().includes(q);
  switch (col) {
    case 'hand': return byHand();
    case 'cards': return byCards();
    case 'type': return byType();
    case 'session': return bySession();
    case 'pos': return byPos();
    case 'result': return byResult();
    case 'pot': return byPot();
    case 'strength': return byStrength();
    default:
      // "AK", "as", "kd": short hole-card codes are also fragments of ordinary
      // words ("weAK ace", "trASh"), so they search the cards and nothing else.
      if (exactHand) return byHand();
      if (COMPACT_CARDS.test(q)) return byCards();
      return byHand() || byCards() || byType() || bySession() || byPos() || byResult() || byPot() || byStrength();
  }
}

export const HAND_FILTERS = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'showdowns', label: 'Showdowns', test: h => !!h.wasShown },
  { key: 'wins', label: 'Wins', test: h => !!h.won && !h.isSplit },
  { key: 'splits', label: 'Splits', test: h => !!h.isSplit },
  { key: 'losses', label: 'Losses', test: h => !!h.wasShown && !h.won },
  { key: 'badbeats', label: 'Bad beats', test: h => !!h.isBadBeat },
  { key: 'suckouts', label: 'Suck-outs', test: h => !!h.isSuckOut },
  { key: 'coolers', label: 'Coolers', test: h => !!h.isCooler },
];

const POS_SORT = { BTN: 0, SB: 1, BB: 2, EP: 3, MP: 4, LP: 5 };

// Columns whose natural first click is "biggest first".
export const SORT_DESC_FIRST = new Set(['hand', 'strength', 'pot', 'net', 'result']);

export function compareHands(a, b, col) {
  switch (col) {
    case 'pot': return (a.potSize || 0) - (b.potSize || 0);
    case 'net': return (a.net ?? 0) - (b.net ?? 0);
    case 'cards': return holeStrength(a.c1, a.c2) - holeStrength(b.c1, b.c2);
    case 'type': return categoryLabel(a.c1, a.c2).localeCompare(categoryLabel(b.c1, b.c2));
    case 'pos': return (POS_SORT[a.pos] ?? 9) - (POS_SORT[b.pos] ?? 9);
    case 'result': return RESULT_ORDER.indexOf(resultKey(a)) - RESULT_ORDER.indexOf(resultKey(b));
    case 'strength': return (madeHand(a)?.rank ?? -1) - (madeHand(b)?.rank ?? -1);
    default: return (a.sessionDate || '').localeCompare(b.sessionDate || '')
      || String(a.sessionId ?? '').localeCompare(String(b.sessionId ?? ''))
      || a.num - b.num;
  }
}

// ── Key hands ─────────────────────────────────────────────────────────────────

// Chips actually taken home from a pot (side pots included), not the pot total.
export const takeHome = (h) => h.wonAmount ?? h.potSize;
// Chips lost in a hand, for hands recorded before per-hand net existed.
export const chipsLost = (h) => (h.net != null ? -h.net : h.potSize);

export function keyHands(p) {
  const hh = p.handsHistory || [];
  const top = (list, by) => [...list].sort(by).slice(0, 5);
  const premium = hh.filter(h => (h.wasShown || h.won) && isPremiumHand(h.c1, h.c2));
  const premiumRecord = {};
  for (const h of premium) {
    const label = premiumLabel(h.c1, h.c2);
    const rec = premiumRecord[label] || (premiumRecord[label] = { wins: 0, losses: 0 });
    if (h.won) rec.wins++; else rec.losses++;
  }
  return {
    // Wins and splits rank on take-home chips; losses on chips actually lost.
    wins: top(hh.filter(h => h.won && !h.isSplit && takeHome(h) > 0), (a, b) => takeHome(b) - takeHome(a)),
    splits: top(hh.filter(h => h.won && h.isSplit && takeHome(h) > 0), (a, b) => takeHome(b) - takeHome(a)),
    losses: top(hh.filter(h => !h.won && h.net < 0), (a, b) => a.net - b.net),
    premium,
    premiumRecord,
    // Worst beat first: the stronger the hand that lost, the higher it sits.
    badBeats: [...(p.badBeats || [])].sort((a, b) => b.myHandRank - a.myHandRank),
    suckOuts: [...(p.suckOuts || [])].sort((a, b) => b.oppHandRank - a.oppHandRank),
    coolers: [...(p.coolers || [])].sort((a, b) =>
      Math.min(b.myHandRank, b.oppHandRank) - Math.min(a.myHandRank, a.oppHandRank) || b.potSize - a.potSize),
  };
}

// How many distinct hands a list of per-opponent entries covers.
export function distinctHands(entries) {
  return new Set((entries || []).map(handId)).size;
}

// ── Playing style ─────────────────────────────────────────────────────────────
// Same thresholds as the standings table: VPIP < 20 tight, > 50 loose;
// AF > 2 aggressive, < 1 passive.

export function styleOf(p) {
  const loose = p.vpip < 20 ? 'tight' : p.vpip > 50 ? 'loose' : 'semi';
  const agg = p.af > 2 ? 'aggressive' : p.af < 1 ? 'passive' : 'balanced';
  const LOOSE = { tight: 'Tight', loose: 'Loose', semi: 'Semi-loose' };
  const AGG = { aggressive: 'Aggressive', passive: 'Passive', balanced: 'Balanced' };
  const define = (key) => {
    const e = lookupTerm(key);
    return e ? `${e.full || e.term}: ${e.desc}` : null;
  };
  return {
    loose, agg,
    looseLabel: LOOSE[loose],
    aggLabel: AGG[agg],
    label: `${LOOSE[loose]}, ${AGG[agg].toLowerCase()}`,
    help: [define(loose), agg === 'balanced' ? 'Balanced (AF 1–2): neither passive nor aggressive after the flop.' : define(agg)]
      .filter(Boolean).join(' '),
  };
}

// ── View state ────────────────────────────────────────────────────────────────
// Initial state of the Hands section. It lives in PlayerDetail so it survives
// switching section, and is recreated when the player changes.
//   scope: null | { label, ids: [handId, …] } — a fixed set of hands sent over
//   from another section (a range-grid cell, a hand category).
//   limit: rows listed; all: true once "Show all" was chosen (it then stays on
//   through searches, filters and sorts until "Show fewer").
export const HANDS_VIEW = {
  query: '', col: 'all', filter: 'all', sortCol: 'hand', sortDir: 'desc',
  scope: null, limit: 25, all: false, expanded: null,
};
export const HANDS_PAGE = 25;

export const SEARCH_EXAMPLES = ['AA', 'AKs', '1010', 'ace of spades', 'flush', 'cooler'];

// Options of the phone-only sort menu (the column headers are hidden there).
export const SORT_OPTIONS = [
  { value: 'hand:desc', label: 'Newest first' },
  { value: 'hand:asc', label: 'Oldest first' },
  { value: 'net:desc', label: 'Best result' },
  { value: 'net:asc', label: 'Worst result' },
  { value: 'pot:desc', label: 'Biggest pot' },
  { value: 'cards:desc', label: 'Strongest hole cards' },
  { value: 'strength:desc', label: 'Strongest made hand' },
  { value: 'result:desc', label: 'Most notable result' },
  { value: 'pos:asc', label: 'Position' },
  { value: 'type:asc', label: 'Category A–Z' },
];
