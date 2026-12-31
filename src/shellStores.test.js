// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { notify, dismiss, clearNotices, getNotices, subscribe, holdNotice, releaseNotice } from './notices.js';
import { getPref, setPref } from './uiPrefs.js';
import { parseHash, viewToHash, normaliseView, viewKey } from './routes.js';

describe('notices', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearNotices();
  });
  afterEach(() => {
    clearNotices();
    vi.useRealTimers();
  });

  it('adds a notice and tells subscribers', () => {
    const listener = vi.fn();
    const unsubscribe = subscribe(listener);
    const id = notify({ tone: 'good', text: '2 sessions added' });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getNotices()).toEqual([{ id, tone: 'good', title: null, text: '2 sessions added', action: null, duration: 6000 }]);
    unsubscribe();
    notify({ tone: 'info', text: 'another' });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('hands out a new array on every change, and the same one in between', () => {
    const before = getNotices();
    expect(getNotices()).toBe(before);
    notify({ text: 'hello' });
    const after = getNotices();
    expect(after).not.toBe(before);
    expect(getNotices()).toBe(after);
  });

  it('dismisses non-errors on a timer and keeps errors until dismissed', () => {
    notify({ tone: 'good', text: 'done' });
    const errorId = notify({ tone: 'error', text: 'broken' });
    vi.advanceTimersByTime(5999);
    expect(getNotices()).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(getNotices().map(n => n.text)).toEqual(['broken']);
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(getNotices()).toHaveLength(1);
    dismiss(errorId);
    expect(getNotices()).toEqual([]);
  });

  it('gives a notice with an action longer, and honours an explicit duration', () => {
    notify({ tone: 'good', text: 'added', action: { label: 'Open', onClick: () => {} } });
    notify({ tone: 'warn', text: 'sticky', duration: 0 });
    notify({ tone: 'error', text: 'brief', duration: 1000 });
    vi.advanceTimersByTime(1000);
    expect(getNotices().map(n => n.text)).toEqual(['added', 'sticky']);
    vi.advanceTimersByTime(9000);
    expect(getNotices().map(n => n.text)).toEqual(['sticky']);
  });

  it('refreshes a repeated message instead of stacking it', () => {
    const first = notify({ tone: 'good', text: 'Copied' });
    vi.advanceTimersByTime(5000);
    const second = notify({ tone: 'good', text: 'Copied' });
    expect(second).toBe(first);
    expect(getNotices()).toHaveLength(1);
    vi.advanceTimersByTime(5000); // the countdown restarted
    expect(getNotices()).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(getNotices()).toHaveLength(0);
  });

  it('pauses the countdown while held', () => {
    const id = notify({ tone: 'info', text: 'reading this' });
    holdNotice(id);
    vi.advanceTimersByTime(60000);
    expect(getNotices()).toHaveLength(1);
    releaseNotice(id);
    vi.advanceTimersByTime(6000);
    expect(getNotices()).toHaveLength(0);
  });

  it('keeps the stack short by dropping the oldest', () => {
    for (let i = 1; i <= 6; i++) notify({ tone: 'error', text: `error ${i}` });
    expect(getNotices().map(n => n.text)).toEqual(['error 3', 'error 4', 'error 5', 'error 6']);
  });

  it('defaults the tone, and ignores an empty call or an unknown id', () => {
    expect(notify()).toBeNull();
    expect(notify({ tone: 'good' })).toBeNull();
    notify({ tone: 'purple', text: 'odd' });
    expect(getNotices()[0].tone).toBe('info');
    const listener = vi.fn();
    const unsubscribe = subscribe(listener);
    dismiss(123456);
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('is harmless with nothing subscribed', () => {
    expect(() => notify({ tone: 'good', text: 'nobody is listening' })).not.toThrow();
    vi.advanceTimersByTime(6000);
    expect(getNotices()).toEqual([]);
  });
});

describe('uiPrefs', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('returns the fallback until a value is set', () => {
    expect(getPref('replay.muted', false)).toBe(false);
    expect(getPref('replay.muted')).toBeNull();
    setPref('replay.muted', true);
    expect(getPref('replay.muted', false)).toBe(true);
  });

  it('keeps every preference under one storage key', () => {
    setPref('replay.muted', true);
    setPref('replay.speed', 2);
    setPref('home.sort', { by: 'date', dir: 'desc' });
    expect(Object.keys(localStorage)).toEqual(['poker-ui-prefs']);
    expect(JSON.parse(localStorage.getItem('poker-ui-prefs'))).toEqual({
      'replay.muted': true, 'replay.speed': 2, 'home.sort': { by: 'date', dir: 'desc' },
    });
  });

  it('stores falsy values and removes a key set to undefined', () => {
    setPref('a', 0);
    setPref('b', false);
    setPref('c', '');
    expect(getPref('a', 9)).toBe(0);
    expect(getPref('b', true)).toBe(false);
    expect(getPref('c', 'x')).toBe('');
    setPref('a', undefined);
    expect(getPref('a', 9)).toBe(9);
  });

  it('survives corrupt or wrongly shaped stored data', () => {
    localStorage.setItem('poker-ui-prefs', '{not json');
    expect(getPref('x', 'fallback')).toBe('fallback');
    localStorage.setItem('poker-ui-prefs', '[1,2,3]');
    expect(getPref('x', 'fallback')).toBe('fallback');
    setPref('x', 1);
    expect(getPref('x')).toBe(1);
  });

  it('never throws when storage is blocked, and still remembers for the visit', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError'); });
    expect(() => setPref('replay.speed', 4)).not.toThrow();
    expect(getPref('replay.speed', 1)).toBe(4);
    expect(getPref('missing', 'fallback')).toBe('fallback');
  });

  it('prefers what it holds in memory after a failed write', () => {
    setPref('theme', 'a');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    setPref('theme', 'b'); // storage still says "a"
    expect(getPref('theme')).toBe('b');
  });
});

describe('routes', () => {
  const sessions = [{ id: 'aaa111' }, { id: 'bbb222' }, { id: 'ccc333' }];
  const single = (extra) => ({ type: 'single', id: 'aaa111', tab: 'overview', player: null, ...extra });
  const merged = (extra) => ({ type: 'merged', selectedIds: null, tab: 'overview', player: null, ...extra });

  it('maps every route to a view', () => {
    expect(parseHash('#/', sessions)).toBeNull();
    expect(parseHash('', sessions)).toBeNull();
    expect(parseHash('#/players', sessions)).toEqual({ type: 'players' });
    expect(parseHash('#/trends', sessions)).toEqual({ type: 'trends' });
    expect(parseHash('#/session/aaa111', sessions)).toEqual(single());
    expect(parseHash('#/session/aaa111/players', sessions)).toEqual(single({ tab: 'players' }));
    expect(parseHash('#/session/aaa111/players/Will', sessions)).toEqual(single({ tab: 'players', player: 'Will' }));
    expect(parseHash('#/merged', sessions)).toEqual(merged());
    expect(parseHash('#/merged/all', sessions)).toEqual(merged());
    expect(parseHash('#/merged/aaa111,ccc333', sessions)).toEqual(merged({ selectedIds: ['aaa111', 'ccc333'] }));
    expect(parseHash('#/merged/all/players/Will', sessions)).toEqual(merged({ tab: 'players', player: 'Will' }));
    expect(parseHash('#/merged/bbb222/players', sessions)).toEqual(merged({ selectedIds: ['bbb222'], tab: 'players' }));
  });

  it('writes the canonical hash for every view', () => {
    expect(viewToHash(null)).toBe('#/');
    expect(viewToHash({ type: 'players' })).toBe('#/players');
    expect(viewToHash({ type: 'trends' })).toBe('#/trends');
    expect(viewToHash(single())).toBe('#/session/aaa111');
    expect(viewToHash(single({ tab: 'players' }))).toBe('#/session/aaa111/players');
    expect(viewToHash(single({ tab: 'players', player: 'Will' }))).toBe('#/session/aaa111/players/Will');
    expect(viewToHash(merged())).toBe('#/merged');
    expect(viewToHash(merged({ tab: 'players' }))).toBe('#/merged/all/players');
    expect(viewToHash(merged({ selectedIds: ['aaa111', 'ccc333'] }))).toBe('#/merged/aaa111,ccc333');
    expect(viewToHash(merged({ selectedIds: ['aaa111'], tab: 'players', player: 'Will' }))).toBe('#/merged/aaa111/players/Will');
  });

  it('keeps the selected player out of the hash on the overview tab', () => {
    expect(viewToHash(single({ player: 'Will' }))).toBe('#/session/aaa111');
    expect(viewToHash(merged({ player: 'Will' }))).toBe('#/merged');
  });

  it('round-trips awkward player names', () => {
    for (const name of ['Will H', 'José', 'A/B', '100%', "Dan's alt", '#1 fish', 'a,b', '日本']) {
      const view = single({ tab: 'players', player: name });
      const hash = viewToHash(view);
      expect(hash.split('/')).toHaveLength(5); // the name never adds a path segment
      expect(parseHash(hash, sessions)).toEqual(view);
    }
  });

  it('falls back to home for unknown paths and stale session ids', () => {
    expect(parseHash('#/nope', sessions)).toBeNull();
    expect(parseHash('#main', sessions)).toBeNull();
    expect(parseHash('#/session/gone999', sessions)).toBeNull();
    expect(parseHash('#/session/', sessions)).toBeNull();
    expect(parseHash('#/session/aaa111', [])).toBeNull();
  });

  it('is forgiving about tabs, ids and escapes it does not recognise', () => {
    expect(parseHash('#/session/aaa111/hands', sessions)).toEqual(single());
    expect(parseHash('#/session/aaa111/players/%E0%A4%A', sessions)).toEqual(single({ tab: 'players' }));
    expect(parseHash('#/merged/players/Will', sessions)).toEqual(merged({ tab: 'players', player: 'Will' }));
    expect(parseHash('#/merged/aaa111,gone999', sessions)).toEqual(merged({ selectedIds: ['aaa111'] }));
    expect(parseHash('#/merged/gone999', sessions)).toEqual(merged());
    expect(parseHash('#/merged/', sessions)).toEqual(merged());
    expect(parseHash('#/trends/', sessions)).toEqual({ type: 'trends' });
  });

  it('collapses a selection of every session to "all", so later sessions join it', () => {
    expect(parseHash('#/merged/aaa111,bbb222,ccc333', sessions)).toEqual(merged());
    expect(normaliseView(merged({ selectedIds: ['ccc333', 'aaa111', 'bbb222'] }), sessions)).toEqual(merged());
    expect(normaliseView(merged({ selectedIds: ['aaa111', 'aaa111'] }), sessions)).toEqual(merged({ selectedIds: ['aaa111'] }));
    expect(normaliseView(merged({ selectedIds: [] }), sessions)).toEqual(merged());
  });

  it('normalises partial views and rejects ones that cannot be shown', () => {
    expect(normaliseView({ type: 'merged' }, sessions)).toEqual(merged());
    expect(normaliseView({ type: 'single', id: 'bbb222' }, sessions)).toEqual(single({ id: 'bbb222' }));
    expect(normaliseView({ type: 'single', id: 'gone999' }, sessions)).toBeNull();
    expect(normaliseView({ type: 'single', id: 'aaa111', tab: 'nonsense', player: '' }, sessions)).toEqual(single());
    expect(normaliseView({ type: 'mystery' }, sessions)).toBeNull();
    expect(normaliseView(null, sessions)).toBeNull();
  });

  it('identifies the page, ignoring tab, player and merged selection', () => {
    expect(viewKey(null)).toBe('home');
    expect(viewKey({ type: 'players' })).toBe('players');
    expect(viewKey({ type: 'trends' })).toBe('trends');
    expect(viewKey(single())).toBe(viewKey(single({ tab: 'players', player: 'Will' })));
    expect(viewKey(single())).not.toBe(viewKey(single({ id: 'bbb222' })));
    expect(viewKey(merged())).toBe(viewKey(merged({ selectedIds: ['aaa111'], tab: 'players' })));
  });
});
