// The app's one icon set, drawn by <Icon name="…"/> (src/components/ui.jsx).
// 24px grid, 1.75 stroke, round caps and joins, currentColor — the stroke and
// fill come from the .ico / .ico-solid classes, so entries here only carry
// geometry (plus the odd per-shape override).
//
// Data lives in a plain .js file so ui.jsx can stay components-only for
// react-refresh. Each entry is a list of [tag, attributes] shapes; attribute
// names are React's (strokeWidth, not stroke-width).
//
// Need another icon? Add it here in the same style — don't inline a one-off SVG.

const path = (d, extra) => ['path', extra ? { d, ...extra } : { d }];
const circle = (cx, cy, r) => ['circle', { cx, cy, r }];
const rect = (x, y, width, height, rx) => ['rect', { x, y, width, height, rx }];
const FILLED = { fill: 'currentColor' };

export const ICONS = {
  // ── Arrows and chevrons ────────────────────────────────────────────────────
  'arrow-left': [path('M19 12H5M11 6l-6 6 6 6')],
  'arrow-right': [path('M5 12h14M13 6l6 6-6 6')],
  'arrow-up': [path('M12 19V5M6 11l6-6 6 6')],
  'arrow-down': [path('M12 5v14M6 13l6 6 6-6')],
  'chevron-down': [path('M6 9l6 6 6-6')],
  'chevron-up': [path('M6 15l6-6 6 6')],
  'chevron-left': [path('M15 6l-6 6 6 6')],
  'chevron-right': [path('M9 6l6 6-6 6')],
  sort: [path('M8 9.5L12 5.5l4 4M8 14.5l4 4 4-4')],

  // ── Actions ────────────────────────────────────────────────────────────────
  x: [path('M6 6l12 12M18 6L6 18')],
  plus: [path('M12 5v14M5 12h14')],
  check: [path('M5 12.5l4.5 4.5L19 7.5')],
  search: [circle(11, 11, 6.5), path('M20 20l-4.3-4.3')],
  more: [circle(5, 12, 1), circle(12, 12, 1), circle(19, 12, 1)],
  upload: [path('M12 16V4M7 9l5-5 5 5M5 20h14')],
  download: [path('M12 4v12M7 11l5 5 5-5M5 20h14')],
  copy: [rect(9, 9, 11, 11, 2), path('M5 15V6a2 2 0 0 1 2-2h9')],
  trash: [path('M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6.5 7l.8 11.2A2 2 0 0 0 9.3 20h5.4a2 2 0 0 0 2-1.8L17.5 7M10 11v5M14 11v5')],
  pencil: [path('M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1zM14.5 6.5l3 3')],
  eye: [path('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z'), circle(12, 12, 2.75)],
  'eye-off': [path('M4 4l16 16M10 5.7a9 9 0 0 1 2-.2c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.7 3.5M6.6 7.3A15.5 15.5 0 0 0 2.5 12S6 18.5 12 18.5a9.3 9.3 0 0 0 4.3-1.1M10 10.1a2.75 2.75 0 0 0 3.9 3.9')],
  merge: [path('M6 4c0 6 6 5 6 11v5M18 4c0 6-6 5-6 11')],
  refresh: [path('M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7')],
  sliders: [path('M4 7h9M19 7h1M4 17h1M11 17h9'), circle(16, 7, 2.5), circle(8, 17, 2.5)],
  filter: [path('M4 5h16l-6 7.5V19l-4-2v-4.5z')],

  // ── People and things ──────────────────────────────────────────────────────
  user: [circle(12, 8, 3.5), path('M5 20a7 7 0 0 1 14 0')],
  users: [circle(9, 8.5, 3), path('M3 19.5a6 6 0 0 1 12 0M15.5 5.8a3 3 0 0 1 0 5.4M17.5 14.2a6 6 0 0 1 3.5 5.3')],
  star: [path('M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z')],
  book: [path('M12 6.5C10.5 5 8 4.5 4 4.5v13c4 0 6.5.5 8 2 1.5-1.5 4-2 8-2v-13c-4 0-6.5.5-8 2zM12 6.5v13')],
  calendar: [rect(4, 5, 16, 15, 2), path('M4 10h16M8 3v4M16 3v4')],
  file: [path('M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM14 3v5h5')],
  layers: [path('M12 4l8.5 4.5L12 13 3.5 8.5zM3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5')],

  // ── Status ─────────────────────────────────────────────────────────────────
  info: [circle(12, 12, 9), path('M12 11v5M12 7.8v.01')],
  help: [circle(12, 12, 9), path('M9.5 9.5a2.5 2.5 0 1 1 4 2c-.9.7-1.5 1.2-1.5 2.2M12 16.7v.01')],
  alert: [path('M12 4.5l8.5 14.5h-17zM12 10v4M12 16.6v.01')],

  // ── Data ───────────────────────────────────────────────────────────────────
  'trending-up': [path('M3 17l6-6 4 4 8-8M15 7h6v6')],
  'trending-down': [path('M3 7l6 6 4-4 8 8M15 17h6v-6')],
  'bar-chart': [path('M5 20V10M12 20V4M19 20v-7')],
  target: [circle(12, 12, 9), circle(12, 12, 5), circle(12, 12, 1)],

  // ── Poker ──────────────────────────────────────────────────────────────────
  trophy: [path('M8 4h8v5a4 4 0 0 1-8 0zM8 5.5H5c0 2.5 1.2 4 3.2 4.3M16 5.5h3c0 2.5-1.2 4-3.2 4.3M12 13v4M8.5 20h7M10 17h4')],
  flame: [path('M12 3c.5 3.5 5 5.5 5 10.5a5 5 0 0 1-10 0c0-1.7.7-3 1.7-4 .3 1.3.9 2 1.6 2.3C10 9 10.3 5.5 12 3z')],
  shield: [path('M12 3.5l7 2.5v5.5c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6z')],
  zap: [path('M13 3L5 13.5h6L10 21l8-10.5h-6z')],
  snowflake: [path('M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5')],
  dice: [rect(4, 4, 16, 16, 3), path('M8.5 8.5v.01M15.5 8.5v.01M12 12v.01M8.5 15.5v.01M15.5 15.5v.01', { strokeWidth: 2.4 })],
  crown: [path('M4 8.5l4 3.5 4-6.5 4 6.5 4-3.5-1.5 9h-13zM6.5 20.5h11')],
  chips: [['ellipse', { cx: 12, cy: 7, rx: 7, ry: 3 }], path('M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5')],

  // ── Replayer transport ─────────────────────────────────────────────────────
  play: [path('M8 5.5v13l10.5-6.5z', FILLED)],
  pause: [path('M8.5 5.5v13M15.5 5.5v13', { strokeWidth: 2.6 })],
  'skip-back': [path('M6 5.5v13'), path('M18.5 6v12L9.5 12z', FILLED)],
  volume: [path('M4 9.5h3l5-4v13l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11')],
  'volume-off': [path('M4 9.5h3l5-4v13l-5-4H4zM16.5 9.5l5 5M21.5 9.5l-5 5')],

  // ── Suits (solid) ──────────────────────────────────────────────────────────
  spade: [path('M12 2.5C9.2 6.3 4 8.8 4 13.3a4 4 0 0 0 6.9 2.7c-.2 1.9-.9 3.5-2.1 4.5h6.4c-1.2-1-1.9-2.6-2.1-4.5A4 4 0 0 0 20 13.3C20 8.8 14.8 6.3 12 2.5z')],
  heart: [path('M12 20.5C7.5 16.5 3.5 13.3 3.5 9A4.5 4.5 0 0 1 12 6.9 4.5 4.5 0 0 1 20.5 9c0 4.3-4 7.5-8.5 11.5z')],
  diamond: [path('M12 2.5L19 12l-7 9.5L5 12z')],
  club: [path('M12 2.5a4 4 0 0 0-3.3 6.3 4 4 0 1 0 2.2 7.1c-.2 1.9-.9 3.5-2.1 4.6h6.4c-1.2-1.1-1.9-2.7-2.1-4.6a4 4 0 1 0 2.2-7.1A4 4 0 0 0 12 2.5z')],
};

// Icons that are filled shapes rather than strokes. <Icon> adds .ico-solid for
// these automatically; pass `solid` to force it on any other icon.
export const SOLID_ICONS = new Set(['spade', 'heart', 'diamond', 'club']);

export const ICON_NAMES = Object.keys(ICONS);
