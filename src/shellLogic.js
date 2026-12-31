// Pure decisions the app shell (App.jsx) makes around uploads and player
// colours, kept out of the component so they can be tested without a browser.
import { resolveAlias, resolveDisplayName } from './playerConfig.js';
import { fmtDateLong, plural } from './format.js';

// ── Player colour roster ──────────────────────────────────────────────────────

const sessionDate = (s) => s.gameDate || (s.uploadedAt || '').slice(0, 10);

// Display names of everyone the app knows, in order of first appearance with
// the OLDEST session first, so a newly added (later) session never changes the
// colour of someone already on screen. Names go through the same pipeline the
// views use: alias → canonical, hidden players dropped, rename → display.
export function colorRoster(sessions, config) {
  const hidden = new Set(config?.hidden || []);
  const oldestFirst = [...(sessions || [])].sort((a, b) =>
    sessionDate(a).localeCompare(sessionDate(b))
    || (a.uploadedAt || '').localeCompare(b.uploadedAt || '')
    || String(a.id).localeCompare(String(b.id)));
  const names = [];
  const seen = new Set();
  for (const session of oldestFirst) {
    for (const raw of session.playerNames || []) {
      const canonical = resolveAlias(raw, config);
      if (hidden.has(canonical)) continue;
      const display = resolveDisplayName(canonical, config);
      if (seen.has(display)) continue;
      seen.add(display);
      names.push(display);
    }
  }
  return names;
}

// ── Viewer ────────────────────────────────────────────────────────────────────

// Who "you" are in the view being shown: display names that exist in `stats`,
// the merged data — which is keyed by display name in single-session and
// all-time views alike (raw log name → alias → hidden players dropped → rename).
//
// The viewer is whichever player downloaded the log, the only one whose hole
// cards are known on every hand. In order:
//   1. the "this is me" player from player management (config.viewer);
//   2. whoever each session was attributed to when it was uploaded. That is a
//      RAW log name, so it is taken through the same steps as the merge before
//      it is matched; a viewer who has been hidden is nobody;
//   3. for saves that predate the attribution, the legacy "will*" heuristic.
export function resolveViewerNames(sessions, stats, playerConfig = null) {
  const players = stats?.players || {};

  if (playerConfig?.viewer) {
    const display = resolveDisplayName(playerConfig.viewer, playerConfig);
    if (players[display]) return [display];
  }

  const hidden = new Set(playerConfig?.hidden || []);
  const names = new Set();
  let attributed = false;
  for (const session of sessions || []) {
    if (!session.viewerName) continue;
    attributed = true;
    const canonical = resolveAlias(session.viewerName, playerConfig);
    if (hidden.has(canonical)) continue;
    const display = resolveDisplayName(canonical, playerConfig);
    if (players[display]) names.add(display);
  }
  if (attributed) return [...names];

  const fallback = Object.keys(players).find(n => n.toLowerCase().startsWith('will'));
  return fallback ? [fallback] : [];
}

// ── Uploads ───────────────────────────────────────────────────────────────────

// What to do with a file whose content hash is `hash`:
//   { kind: 'new' }                    never seen — add it
//   { kind: 'duplicate', session }     already stored and up to date — skip it
//   { kind: 'outdated', session }      stored, but analysed by an older version
//                                      of the app — replace that copy. This is
//                                      what the "re-upload those CSVs" banner
//                                      asks people to do, so it must not be
//                                      rejected as a duplicate.
export function matchUpload(sessions, hash, currentSchema) {
  const session = (sessions || []).find(s => s.contentHash && s.contentHash === hash);
  if (!session) return { kind: 'new' };
  return { kind: (session.schemaVersion || 1) < currentSchema ? 'outdated' : 'duplicate', session };
}

const describeSession = (s) => {
  const facts = [];
  if (s.handCount != null) facts.push(plural(s.handCount, 'hand'));
  if (s.playerCount != null) facts.push(plural(s.playerCount, 'player'));
  return fmtDateLong(s.gameDate) + (facts.length ? ` — ${facts.join(', ')}` : '');
};

// Turn the outcome of one upload batch into the notices to raise. Each of the
// five lists holds one record per file:
//   added / replaced   { id, gameDate, handCount, playerCount }
//   duplicates         { name, gameDate }      already stored, skipped
//   skipped            { name }                the viewer picker was cancelled
//   failed             { name, reason }
// Returns [{ tone, text, title?, duration?, openId? }] — `openId` is set when
// exactly one session was saved, so the caller can offer to open it.
export function describeUpload({ added = [], replaced = [], duplicates = [], skipped = [], failed = [] }) {
  const notices = [];
  const saved = [...added, ...replaced];

  const parts = [];
  if (added.length) parts.push(`${plural(added.length, 'session')} added`);
  if (replaced.length) parts.push(`${plural(replaced.length, 'outdated session')} replaced`);
  if (duplicates.length) parts.push(`${duplicates.length} skipped (already uploaded)`);
  if (skipped.length) parts.push(`${skipped.length} skipped (no player chosen)`);

  if (parts.length === 1 && saved.length === 1) {
    // One file, one outcome: say which session rather than "1 session added".
    notices.push({
      tone: 'good',
      text: added.length
        ? `Added ${describeSession(saved[0])}.`
        : `Replaced the outdated copy of ${describeSession(saved[0])}.`,
      openId: saved[0].id,
    });
  } else if (parts.length === 1 && duplicates.length === 1) {
    notices.push({
      tone: 'warn',
      title: 'That file is already here',
      text: `${duplicates[0].name} matches the session from ${fmtDateLong(duplicates[0].gameDate)}. Nothing was added.`,
      duration: 10000,
    });
  } else if (parts.length) {
    const summary = { tone: saved.length ? 'good' : 'warn', text: parts.join(' · ') };
    if (saved.length === 1) summary.openId = saved[0].id;
    if (!saved.length) {
      summary.title = 'Nothing was added';
      summary.duration = 10000;
    }
    notices.push(summary);
  }

  if (failed.length) {
    notices.push({
      tone: 'error',
      title: failed.length === 1 ? "Couldn't add 1 file" : `Couldn't add ${failed.length} files`,
      text: failed.map(f => `${f.name}: ${f.reason}`).join(' · '),
    });
  }
  return notices;
}
