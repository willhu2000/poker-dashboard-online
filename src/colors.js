// Player colours. `colorFor(name)` is the only way to get one — never index into
// PLAYER_COLORS yourself and never build a second palette.
//
// The palette is ordered most-distinct-first: each entry is the candidate
// farthest (OKLab distance, weighted for red-green colour-blindness) from every
// colour before it, so the first N players of a roster get the N most separable
// colours. Every colour is at least 3.5:1 against the panel surface (#191917)
// and stays clear of the hues that carry meaning elsewhere: none is close to
// --win (green), --lose (red) or --gold. That is why there are no greens or
// reds here, and why lightness varies as much as hue.
//
// Avatar initials are drawn ON these colours in whichever ink inkOn() picks, so
// every entry must also give that ink at least 4.5:1 (format.test.js checks).
// A mid-tone can fail with both inks: plum and cerulean were lightened for it.
export const PLAYER_COLORS = [
  '#4a91f8', // blue
  '#e6e160', // lemon
  '#b9742e', // copper
  '#dbbffe', // lavender
  '#c558a9', // plum
  '#e078d3', // orchid
  '#1790a3', // teal blue
  '#59bbfb', // sky
  '#d8d0c3', // stone
  '#8d8579', // pewter
  '#9998cf', // periwinkle
  '#a49b44', // olive gold
  '#eeecae', // cream
  '#b0e9f5', // ice
  '#ae84f2', // violet
  '#0f8bd0', // cerulean
  '#6d72ec', // indigo
  '#fad3a9', // peach
  '#fbbae2', // pink
  '#ce8ceb', // mauve
  '#bad7fc', // pale blue
  '#c0c5ff', // pale indigo
];

// name → colour for everyone the app knows about (see setColorRoster).
let roster = new Map();

// Register the players the app knows about, in a stable order (pass display
// names in order of first appearance, oldest session first, so adding a new
// session never repaints the people already on screen). Each name gets the next
// unused palette colour, so two registered players only share a colour once the
// roster is longer than the palette. Idempotent: calling it again with the same
// names leaves every assignment unchanged, so it is safe to call on every render.
export function setColorRoster(names) {
  const next = new Map();
  for (const name of names || []) {
    if (typeof name !== 'string' || next.has(name)) continue;
    next.set(name, PLAYER_COLORS[next.size % PLAYER_COLORS.length]);
  }
  roster = next;
}

// Deterministic colour for a player by name: the roster colour when the name is
// registered, otherwise a hash of the name (same colour regardless of sort
// order; used by the fixtures page and anything rendered without a roster).
export function colorFor(name) {
  const assigned = roster.get(name);
  if (assigned) return assigned;
  const key = String(name ?? '');
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return PLAYER_COLORS[h % PLAYER_COLORS.length];
}
