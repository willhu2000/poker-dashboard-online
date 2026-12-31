// View ↔ URL hash mapping for the app shell (App.jsx owns the state; there is
// no router). Pure functions, so the routing rules are testable on their own.
//
//   #/                                      null                       Sessions (home)
//   #/players                               { type: 'players' }
//   #/trends                                { type: 'trends' }
//   #/session/<id>[/<tab>[/<player>]]       { type: 'single', id, tab, player }
//   #/merged[/<ids>[/<tab>[/<player>]]]     { type: 'merged', selectedIds, tab, player }
//
// <tab> is 'overview' (the default, never written) or 'players'; <player> is a
// URI-encoded display name and only appears after 'players'. <ids> is a comma
// list of session ids, or 'all'. A merged view of every session is stored as
// `selectedIds: null`, so sessions added later are part of it automatically.
//
// Anything unrecognised — an unknown path, a session id that no longer exists —
// parses to null (home), exactly as a stale deep link always has.

export const DASH_TABS = ['overview', 'players'];
const DEFAULT_TAB = DASH_TABS[0];

const cleanTab = (tab) => (DASH_TABS.includes(tab) ? tab : DEFAULT_TAB);
const cleanPlayer = (player) => (typeof player === 'string' && player ? player : null);

function decodeSegment(segment) {
  if (!segment) return null;
  try { return decodeURIComponent(segment) || null; }
  catch { return null; } // a hand-mangled %-escape: treat as "no player"
}

// Bring a view object into canonical shape against the sessions that exist:
// defaults filled in, ids that are gone dropped, "every session" collapsed to
// `selectedIds: null`. Returns null when the view cannot be shown (→ home).
export function normaliseView(view, sessions = []) {
  if (!view) return null;
  if (view.type === 'players' || view.type === 'trends') return { type: view.type };
  if (view.type === 'single') {
    if (!sessions.some(s => s.id === view.id)) return null;
    return { type: 'single', id: view.id, tab: cleanTab(view.tab), player: cleanPlayer(view.player) };
  }
  if (view.type === 'merged') {
    const known = new Set(sessions.map(s => s.id));
    const ids = [...new Set(view.selectedIds || [])].filter(id => known.has(id));
    return {
      type: 'merged',
      selectedIds: ids.length > 0 && ids.length < known.size ? ids : null,
      tab: cleanTab(view.tab),
      player: cleanPlayer(view.player),
    };
  }
  return null;
}

function dashTail(view) {
  if (cleanTab(view.tab) === DEFAULT_TAB) return '';
  const player = cleanPlayer(view.player);
  return `/${view.tab}${player ? `/${encodeURIComponent(player)}` : ''}`;
}

export function viewToHash(view) {
  if (!view) return '#/';
  if (view.type === 'players') return '#/players';
  if (view.type === 'trends') return '#/trends';
  if (view.type === 'single') return `#/session/${view.id}${dashTail(view)}`;
  if (view.type === 'merged') {
    const tail = dashTail(view);
    const ids = view.selectedIds?.length ? view.selectedIds.join(',') : null;
    return `#/merged${ids ? `/${ids}` : tail ? '/all' : ''}${tail}`;
  }
  return '#/';
}

export function parseHash(hash, sessions = []) {
  const [head, ...rest] = String(hash || '').replace(/^#\/?/, '').split('/');
  if (head === 'players' || head === 'trends') return { type: head };
  if (head === 'session') {
    const [id, tab, player] = rest;
    return normaliseView({ type: 'single', id, tab, player: decodeSegment(player) }, sessions);
  }
  if (head === 'merged') {
    let [ids, tab, player] = rest;
    // Be forgiving about a hand-typed "#/merged/players/Will" (ids left out).
    if (DASH_TABS.includes(ids)) [ids, tab, player] = ['all', ids, tab];
    const selectedIds = !ids || ids === 'all' ? null : ids.split(',');
    return normaliseView({ type: 'merged', selectedIds, tab, player: decodeSegment(player) }, sessions);
  }
  return null;
}

// Identity of the *page* a view shows. It changes when the user moves to a
// different screen, and stays put while they switch tab, player or the merged
// selection — the shell uses it to decide when to remount a view, move focus
// and reset scroll.
export function viewKey(view) {
  if (!view) return 'home';
  if (view.type === 'single') return `single:${view.id}`;
  return view.type;
}
