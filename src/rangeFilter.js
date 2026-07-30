// Pure filtering + aggregation for the preflop range grid. Reads the v13 preflop
// context fields on handsHistory entries (pos / entry / investedBb) plus the
// per-hand `net` the analyser already derives from the action log.
// No DOM, no React — unit tested in the Node environment.

export const RANKS_DESC = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];

// ── Filter vocabularies ───────────────────────────────────────────────────────

export const ENTRY_KEYS = ['raise', '3bet', 'limp', 'call-raise', 'bb-check', 'fold'];
export const ENTRY_LABELS = {
  raise: 'Raise',
  '3bet': '3-bet+',
  limp: 'Limp',
  'call-raise': 'Call raise',
  'bb-check': 'BB check',
  fold: 'Folded',
};

export const POS_KEYS = ['BTN', 'SB', 'BB', 'LP', 'MP', 'EP'];

// Upper bounds are inclusive and lower bounds exclusive, so a BB free-check
// (exactly 1.0 bb) lands in the first bucket rather than the second.
export const INVESTED_BUCKETS = [
  { key: '0-1', label: '≤1bb', max: 1 },
  { key: '1-2', label: '1–2bb', max: 2 },
  { key: '2-5', label: '2–5bb', max: 5 },
  { key: '5-10', label: '5–10bb', max: 10 },
  { key: '10+', label: '10bb+', max: Infinity },
];
export const INVESTED_KEYS = INVESTED_BUCKETS.map(b => b.key);

export const OUTCOME_KEYS = ['won', 'lost'];
export const OUTCOME_LABELS = { won: 'Won', lost: 'Lost' };

export const COLOUR_MODES = [
  { key: 'count', label: 'Played', caption: 'times played', kind: 'sequential' },
  { key: 'raisePct', label: 'Raise%', caption: '% raised or 3-bet', kind: 'sequential' },
  { key: 'avgBb', label: 'Avg bb', caption: 'avg bb invested preflop', kind: 'sequential' },
  { key: 'net', label: 'Net', caption: 'net chips', kind: 'diverging' },
];

// Everything ticked except 'fold' — the grid defaults to "hands I didn't fold
// preflop", which is a range rather than a record of what I was dealt.
export const DEFAULT_FILTERS = {
  entry: ENTRY_KEYS.filter(k => k !== 'fold'),
  pos: [...POS_KEYS],
  invested: [...INVESTED_KEYS],
  outcome: [...OUTCOME_KEYS],
  showdownOnly: false,
};

// ── Hand keys ─────────────────────────────────────────────────────────────────

// Canonical 169-hand name: 'AA', 'AKs', 'AKo'. Unknown suits ('?') never count
// as suited.
export function handKey(c1, c2) {
  const toR = r => (r === '10' ? 'T' : r);
  const r1 = toR(c1.rank), r2 = toR(c2.rank);
  const i1 = RANKS_DESC.indexOf(r1), i2 = RANKS_DESC.indexOf(r2);
  if (i1 === i2) return r1 + r2;
  const suited = c1.suit === c2.suit && c1.suit !== '?';
  const [hi, lo] = i1 < i2 ? [r1, r2] : [r2, r1];
  return hi + lo + (suited ? 's' : 'o');
}

export function investedBucket(investedBb) {
  if (investedBb == null) return null;
  for (const b of INVESTED_BUCKETS) if (investedBb <= b.max) return b.key;
  return '10+';
}

// ── Filtering ─────────────────────────────────────────────────────────────────

// A group with every box ticked applies no filter at all, so hands whose context
// is unknown (older sessions, missing dealer line) still show up. As soon as one
// box is unticked the group narrows, and unknown values stop matching.
function groupPasses(value, selected, allKeys) {
  if (selected.length >= allKeys.length) return true;
  return value != null && selected.includes(value);
}

export function filterRangeHands(handsHistory, filters = DEFAULT_FILTERS) {
  return handsHistory.filter(h => {
    if (!h.c1 || !h.c2) return false;                       // cards unknown
    if (filters.showdownOnly && !h.wasShown) return false;
    if (!groupPasses(h.entry ?? null, filters.entry, ENTRY_KEYS)) return false;
    if (!groupPasses(h.pos ?? null, filters.pos, POS_KEYS)) return false;
    if (!groupPasses(investedBucket(h.investedBb ?? null), filters.invested, INVESTED_KEYS)) return false;
    if (!groupPasses(h.won ? 'won' : 'lost', filters.outcome, OUTCOME_KEYS)) return false;
    return true;
  });
}

// ── Aggregation ───────────────────────────────────────────────────────────────

export function aggregateRange(hands) {
  const cells = {};
  for (const h of hands) {
    const k = handKey(h.c1, h.c2);
    const c = cells[k] || (cells[k] = { count: 0, raises: 0, investedSum: 0, investedN: 0, netSum: 0 });
    c.count++;
    if (h.entry === 'raise' || h.entry === '3bet') c.raises++;
    if (h.investedBb != null) { c.investedSum += h.investedBb; c.investedN++; }
    c.netSum += h.net ?? 0;
  }
  return cells;
}

export function cellValue(cell, mode) {
  if (!cell || !cell.count) return null;
  switch (mode) {
    case 'raisePct': return +(cell.raises / cell.count * 100).toFixed(1);
    case 'avgBb': return cell.investedN ? +(cell.investedSum / cell.investedN).toFixed(2) : null;
    case 'net': return cell.netSum;
    default: return cell.count;
  }
}
