// Shared formatting helpers (plain functions — JSX-free so component files can
// stay components-only for react-refresh). Every number and date a user sees
// goes through these, so signs, separators and precision agree across views.
//
//   fmtChips(12035)        → "12,035"          integers, "—" for null
//   fmtNet(48130)          → "+48,130"         always signed; minus is U+2212
//   netClass(-3210)        → "neg"             "pos" | "neg" | "even" (pair with fmtNet)
//   fmtPct(61.6)           → "61.6%"           fmtPct(n, 0) in sentences
//   fmtAF(0.62)            → "0.62"            fmtAF(99) → "∞" (the calls = 0 sentinel)
//   fmtDec(107, 1, true)   → "+107.0"          third argument: show the sign (results only)
//   fmtCompact(25000)      → "25K"             chart ticks; fmtCompact(n, true) to sign them
//   fmtDateLong(iso)       → "Fri, Jan 9, 2026"
//   fmtDateShort(iso)      → "Jan 9"           fmtDateShort(iso, { year: true }) → "Jan 9, 2026"
//   spansYears([iso, …])   → true              the dates cover more than one calendar year
//   fmtDate(iso)           → "01-09-2026"      exports and file names only
//   plural(90, 'hand')     → "90 hands"
//   inkOn('#4ed894')       → "#10100e"         readable label colour on a data fill
//
// Numbers are formatted with en-US separators on purpose: the output must not
// change with the browser's locale (tests, screenshots, shared summaries).

const MINUS = '−';
const DASH = '—';
const INK_LIGHT = '#f0ece4'; // --text
const INK_DARK = '#10100e';  // --ink

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

// Unsigned magnitude with thousands separators and a fixed number of decimals.
function magnitude(n, dp = 0) {
  return Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

// A value that rounds to zero at `dp` decimals must not print as "−0" / "+0.0".
function signOf(n, dp = 0) {
  const rounded = Number(n.toFixed(dp));
  return rounded > 0 ? 1 : rounded < 0 ? -1 : 0;
}

// ── Chips ─────────────────────────────────────────────────────────────────────

// A chip count (stack, pot, buy-in): "12,035". Negative values keep a true minus.
export function fmtChips(n) {
  if (!isNum(n)) return DASH;
  return (signOf(n) < 0 ? MINUS : '') + magnitude(n);
}

// A chip result: always signed — "+48,130", "−3,210", "0".
export function fmtNet(n) {
  if (!isNum(n)) return DASH;
  const s = signOf(n);
  return (s > 0 ? '+' : s < 0 ? MINUS : '') + magnitude(n);
}

// Class for a result value: pairs with fmtNet so colour never carries the sign alone.
export function netClass(n) {
  if (!isNum(n)) return 'even';
  const s = signOf(n);
  return s > 0 ? 'pos' : s < 0 ? 'neg' : 'even';
}

// ── Rates ─────────────────────────────────────────────────────────────────────

// `n` is already a percentage (61.6, not 0.616). One decimal keeps columns aligned.
export function fmtPct(n, dp = 1) {
  if (!isNum(n)) return DASH;
  return (signOf(n, dp) < 0 ? MINUS : '') + magnitude(n, dp) + '%';
}

// Aggression factor. 99 is the analyser's sentinel for "never called" → ∞.
export function fmtAF(af) {
  if (!isNum(af)) return DASH;
  if (af === 99) return '∞';
  return (signOf(af, 2) < 0 ? MINUS : '') + magnitude(af, 2);
}

// A plain decimal (bb/100 and other ratios). Pass `signed` only when the stat
// is a result, where "+" carries meaning.
export function fmtDec(n, dp = 1, signed = false) {
  if (!isNum(n)) return DASH;
  const s = signOf(n, dp);
  return (s < 0 ? MINUS : s > 0 && signed ? '+' : '') + magnitude(n, dp);
}

// Compact axis tick: "950", "25K", "−1.2K", "3.4M". Use only on chart axes, and
// only when the axis reaches 10,000.
export function fmtCompact(n, signed = false) {
  if (!isNum(n)) return DASH;
  const abs = Math.abs(n);
  let body;
  // Thresholds sit where rounding tips over, so 999.6 prints "1K", not "1000".
  if (abs >= 999_950) body = trimZero(abs / 1e6) + 'M';
  else if (abs >= 999.5) body = trimZero(abs / 1e3) + 'K';
  else body = String(Math.round(abs));
  const zero = body === '0';
  return (zero ? '' : n < 0 ? MINUS : signed ? '+' : '') + body;
}

function trimZero(x) {
  return x.toFixed(1).replace(/\.0$/, '');
}

// ── Dates ─────────────────────────────────────────────────────────────────────

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// A stored "YYYY-MM-DD" (or the date part of an ISO timestamp) as a LOCAL Date.
// `new Date('2026-05-13')` is UTC midnight and lands on the previous day in
// negative-offset time zones — always build from the three fields instead.
// Returns null for anything that is not a real calendar date.
export function parseLocalDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== 'string') return null;
  const m = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T\s])/);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const date = new Date(y, mo - 1, d);
  // Reject overflow such as 2026-02-31 (which Date would roll into March).
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date;
}

// "Fri, Jan 9, 2026" — a session's title.
export function fmtDateLong(value) {
  const d = parseLocalDate(value);
  if (!d) return DASH;
  return `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

// "Jan 9" — chart ticks, table cells, anywhere the year is obvious. Where it is
// not — the dates on screen cover more than one calendar year (spansYears) —
// pass { year: true } for "Jan 9, 2026". Anything else as a second argument
// (a chart library's tick index, say) is ignored.
export function fmtDateShort(value, options) {
  const d = parseLocalDate(value);
  if (!d) return DASH;
  const short = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return options && options.year === true ? `${short}, ${d.getFullYear()}` : short;
}

// True when the dates fall in more than one calendar year: the cue to print the
// year on short dates, so "Jan 9" this year and "Jan 9" last year can be told
// apart. Values that are not dates are ignored.
export function spansYears(values) {
  const years = new Set();
  for (const value of values || []) {
    const d = parseLocalDate(value);
    if (d) years.add(d.getFullYear());
    if (years.size > 1) return true;
  }
  return false;
}

// "YYYY-MM-DD" → "MM-DD-YYYY" (matches formatSessionName ordering). Exports only.
export function fmtDate(iso) {
  if (!iso) return DASH;
  const [y, m, d] = iso.split('-');
  return `${m}-${d}-${y}`;
}

// ── Words ─────────────────────────────────────────────────────────────────────

// plural(1, 'hand') → "1 hand"; plural(90, 'hand') → "90 hands";
// plural(2, 'category', 'categories') for irregular nouns.
export function plural(n, singular, pluralForm = `${singular}s`) {
  const count = isNum(n) ? n : 0;
  return `${fmtChips(count)} ${count === 1 ? singular : pluralForm}`;
}

// ── Colour ────────────────────────────────────────────────────────────────────

function parseColor(value) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return m[1].split('').map(c => parseInt(c + c, 16));
  m = s.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i);
  if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  m = s.match(/^rgba?\(\s*(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)/i);
  if (m) return [+m[1], +m[2], +m[3]];
  return null;
}

// WCAG relative luminance of an sRGB triple.
function luminance([r, g, b]) {
  const lin = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const LUM_LIGHT = luminance(parseColor(INK_LIGHT));
const LUM_DARK = luminance(parseColor(INK_DARK));

// The ink (ivory or near-black) that reads best on a data fill such as an
// avatar or a heat-map cell. Accepts #rgb, #rrggbb and rgb(); anything it
// cannot read (a CSS variable, say) gets the light ink, the right answer on
// this theme's dark surfaces.
export function inkOn(fill) {
  const rgb = parseColor(fill);
  if (!rgb) return INK_LIGHT;
  const l = luminance(rgb);
  return contrast(l, LUM_LIGHT) >= contrast(l, LUM_DARK) ? INK_LIGHT : INK_DARK;
}

// ── Hands ─────────────────────────────────────────────────────────────────────

// Given the streets a (losing) hand held the lead on (['flop','turn',...]),
// name the street where the opponent overtook it. Null when the list is empty
// (never ahead) or the lead held through the river (side-pot / chop edge case).
export function overtakenStreet(aheadOn) {
  if (!aheadOn || !aheadOn.length) return null;
  const last = aheadOn[aheadOn.length - 1];
  if (last === 'flop') return 'turn';
  if (last === 'turn') return 'river';
  return null;
}
