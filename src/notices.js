// App-wide notices: the dismissible messages the shell shows under the top bar
// (upload results, restore, delete, copy…). A tiny module-level store, so any
// component or plain module can raise one without props or context:
//
//   import { notify } from '../notices.js';
//   notify({ tone: 'good', text: '2 sessions added' });
//   notify({ tone: 'error', title: 'Restore failed', text: err.message });
//
// notify(notice) → id
//   tone      'good' | 'error' | 'warn' | 'info'   (default 'info')
//   text      the message (string or node)
//   title     optional bold lead-in
//   action    optional { label, onClick } — one button beside the message
//   duration  ms before it dismisses itself. Defaults to 6s (10s with an
//             action); errors stay until dismissed. Pass 0 to keep any notice up.
//
// Raising the same tone + title + text again refreshes the existing notice
// instead of stacking a copy. With no shell mounted (tests, the fixtures page)
// notify() is harmless: notices queue up, time out, and the list is capped.
//
// The rest is for whoever renders them (the shell):
//   subscribe(listener) → unsubscribe      getNotices() → current array (stable between changes)
//   dismiss(id)   clearNotices()           holdNotice(id) / releaseNotice(id) pause and restart the timer

const DEFAULT_MS = 6000;
const ACTION_MS = 10000;
const MAX_NOTICES = 4;
const TONES = new Set(['good', 'error', 'warn', 'info']);

let notices = [];           // replaced (never mutated) on every change
let nextId = 1;
const listeners = new Set();
const timers = new Map();   // id → timeout handle

function emit() {
  for (const listener of [...listeners]) listener();
}

function stopTimer(id) {
  const handle = timers.get(id);
  if (handle !== undefined) {
    clearTimeout(handle);
    timers.delete(id);
  }
}

function startTimer(notice) {
  stopTimer(notice.id);
  if (!notice.duration) return;
  timers.set(notice.id, setTimeout(() => dismiss(notice.id), notice.duration));
}

export function notify(notice) {
  const { text, title = null, action = null } = notice || {};
  if (text == null && title == null) return null;
  const tone = TONES.has(notice.tone) ? notice.tone : 'info';
  const duration = notice.duration ?? (tone === 'error' ? 0 : action ? ACTION_MS : DEFAULT_MS);

  // Same message again → refresh it in place rather than stacking a duplicate.
  const twin = notices.find(n => n.tone === tone && n.title === title && n.text === text);
  if (twin) {
    const refreshed = { ...twin, action, duration };
    notices = notices.map(n => (n === twin ? refreshed : n));
    startTimer(refreshed);
    emit();
    return twin.id;
  }

  const entry = { id: nextId++, tone, title, text, action, duration };
  notices = [...notices, entry];
  // Keep the stack short: the oldest notices make way for new ones.
  while (notices.length > MAX_NOTICES) {
    stopTimer(notices[0].id);
    notices = notices.slice(1);
  }
  startTimer(entry);
  emit();
  return entry.id;
}

export function dismiss(id) {
  stopTimer(id);
  if (!notices.some(n => n.id === id)) return;
  notices = notices.filter(n => n.id !== id);
  emit();
}

export function clearNotices() {
  for (const id of [...timers.keys()]) stopTimer(id);
  if (!notices.length) return;
  notices = [];
  emit();
}

// Pause a notice's countdown while it is hovered or focused, so it cannot
// vanish while someone is reading it or reaching for its button.
export function holdNotice(id) {
  stopTimer(id);
}

export function releaseNotice(id) {
  const notice = notices.find(n => n.id === id);
  if (notice) startTimer(notice);
}

export function getNotices() {
  return notices;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
