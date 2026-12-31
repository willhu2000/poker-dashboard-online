// Small UI preferences that should survive a reload (replayer mute and speed,
// a remembered tab, a chart mode…). One localStorage key holds them all:
//
//   import { getPref, setPref } from '../uiPrefs.js';
//   const [muted, setMuted] = useState(() => getPref('replay.muted', false));
//   setPref('replay.muted', true);
//
// Neither function ever throws: with storage blocked, full or corrupt they fall
// back to an in-memory copy, so a preference still holds for the current visit.
// Values must be JSON-serialisable. setPref(key, undefined) removes the key.
//
// This is for presentation state only. Player identity and aliases live in
// playerConfig.js; sessions live in sessions.js.

const KEY = 'poker-ui-prefs';

let memory = null;        // last known prefs object; the fallback when storage is unavailable
let writeFailed = false;  // storage refused the last write, so `memory` is newer than what it holds

function read() {
  if (!writeFailed) {
    try {
      const raw = globalThis.localStorage?.getItem(KEY);
      if (raw != null) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          memory = parsed;
          return parsed;
        }
      }
    } catch {
      // Blocked storage or corrupt JSON — fall through to the in-memory copy.
    }
  }
  if (!memory) memory = {};
  return memory;
}

export function getPref(key, fallback = null) {
  const prefs = read();
  return Object.prototype.hasOwnProperty.call(prefs, key) && prefs[key] !== undefined ? prefs[key] : fallback;
}

export function setPref(key, value) {
  const next = { ...read() };
  if (value === undefined) delete next[key];
  else next[key] = value;
  memory = next;
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    storage.setItem(KEY, JSON.stringify(next));
    writeFailed = false;
  } catch {
    // Quota exceeded, private mode, or a value that will not serialise: the
    // in-memory copy above still serves this visit.
    writeFailed = true;
  }
}
