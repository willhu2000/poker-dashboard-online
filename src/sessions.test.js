import 'fake-indexeddb/auto'; // first: the schema-migration test at the end starts from a stored session
import { describe, it, expect } from 'vitest';
import { analyseLog } from './stats.js';
import { parseLog } from './parser.js';
import { idbPut, idbGetAll } from './idb.js';
import { mergeSessions, initSessions, loadSessions, hasOutdatedSessions, STATS_SCHEMA_VERSION } from './sessions.js';
import { buildReplayFrames } from './replayEngine.js';
import * as fixtures from './testFixtures.js';

const { SPLIT_AND_SOLO, GEN_6MAX, GEN_100HAND, VIEWER_MUCK_HAND, BAD_BEAT_HAND, HEADSUP_HAND } = fixtures;

function makeSession(id = 's1') {
  const stats = analyseLog(SPLIT_AND_SOLO);
  return {
    id,
    fileName: 'fixture',
    gameDate: '2026-02-11',
    uploadedAt: '2026-02-11T20:00:00.000Z',
    handCount: stats.handCount,
    playerNames: Object.keys(stats.players),
    viewerName: 'Alice',
    schemaVersion: 3,
    stats,
  };
}

describe('mergeSessions — single session', () => {
  const merged = mergeSessions([makeSession('s1')], null);
  const alice = merged.players['Alice'];

  it('tags hands with session id/date', () => {
    const h1 = alice.handsHistory.find(h => h.num === 1);
    expect(h1.sessionId).toBe('s1');
    expect(h1.sessionDate).toBe('2026-02-11');
  });

  it('re-keys action logs under ${sessionId}_${num}', () => {
    expect(merged.handActionLogs['s1_1']).toBeTruthy();
    expect(merged.handActionLogs['s1_2']).toBeTruthy();
  });
});

describe('mergeSessions — multiple sessions', () => {
  // Two identical sessions → accumulators double, derived stats recompute, and
  // both sessions' action logs are present under prefixed keys.
  const merged = mergeSessions([makeSession('s1'), makeSession('s2')], null);
  const alice = merged.players['Alice'];
  const bob = merged.players['Bob'];

  it('sums hand counts and per-player accumulators', () => {
    expect(merged.handCount).toBe(4);     // 2 hands × 2 sessions
    expect(alice.handsDealt).toBe(4);
    expect(alice.handsWon).toBe(4);       // won both hands, both sessions
    expect(alice.handsSplit).toBe(2);     // the split hand, both sessions
    expect(bob.handsDealt).toBe(4);
    expect(bob.handsWon).toBe(2);
  });

  it('recomputes derived percentages from the summed totals', () => {
    // Alice won every hand → 100% win rate; VPIP from 4/4 voluntary entries.
    expect(alice.winRate).toBe(100);
    expect(alice.vpip).toBe(100);
  });

  it('keeps both sessions\' action logs under prefixed keys', () => {
    expect(merged.handActionLogs['s1_1']).toBeTruthy();
    expect(merged.handActionLogs['s2_1']).toBeTruthy();
    expect(merged.handActionLogs['s2_2']).toBeTruthy();
  });
});

describe('mergeSessions — split back-fill for legacy data', () => {
  // Simulate a pre-split-tracking save: strip the split fields but keep the
  // action logs (which still carry the `collect` actions).
  function legacySession(id = 'legacy') {
    const session = makeSession(id);
    for (const p of Object.values(session.stats.players)) {
      delete p.handsSplit;
      for (const h of p.handsHistory) {
        delete h.isSplit;
        delete h.splitWith;
      }
    }
    return session;
  }

  it('reconstructs isSplit / take-home from stored action logs', () => {
    const merged = mergeSessions([legacySession()], null);
    const alice = merged.players['Alice'];
    const h1 = alice.handsHistory.find(h => h.num === 1);

    expect(h1.isSplit).toBe(true);
    expect(h1.splitWith).toEqual(['Bob']);
    expect(h1.wonAmount).toBe(10);
    expect(alice.handsSplit).toBe(1);
  });

  it('still works when the players are aliased and renamed', () => {
    // The back-fill matches raw log names, so it has to run before any name is
    // resolved; the split partner then comes out under their display name.
    const config = { aliases: { Alice: 'Alicia', Bob: 'Robert' }, renames: { Robert: 'Rob' } };
    for (const merged of [
      mergeSessions([legacySession()], config),
      mergeSessions([legacySession(), makeSession('other')], config),
    ]) {
      const h1 = merged.players.Alicia.handsHistory.find(h => h.num === 1 && h.sessionId === 'legacy');
      expect(h1.isSplit).toBe(true);
      expect(h1.splitWith).toEqual(['Rob']);
      expect(h1.wonAmount).toBe(10);
    }
  });
});

// ── Player config ─────────────────────────────────────────────────────────────
// A single session must come out of mergeSessions the way the all-time view
// would show that same session: aliases resolved, hidden players dropped,
// renames last — and every player name the data carries (action logs,
// head-to-head rows, the names inside hand histories) is the name that player
// is keyed by in `players`. GEN_6MAX seats Will, Maya, Dan, Priya, Theo, Liam.

function sessionOf(rows, id = 's1', viewer = null) {
  const stats = analyseLog(rows, viewer);
  return {
    id,
    fileName: 'fixture',
    gameDate: '2026-02-11',
    uploadedAt: '2026-02-11T20:00:00.000Z',
    handCount: stats.handCount,
    playerNames: Object.keys(stats.players),
    viewerName: viewer,
    schemaVersion: STATS_SCHEMA_VERSION,
    stats,
  };
}

const single = (rows, config = null) => mergeSessions([sessionOf(rows)], config);

// The multi-session accumulator forced onto one session, by merging it with a
// session nobody played in. This is the yardstick for "what the all-time view
// makes of this session's players".
const viaAccumulator = (rows, config = null) => mergeSessions(
  [sessionOf(rows), { id: 'empty', handCount: 0, stats: { players: {}, handActionLogs: {} } }],
  config,
);

// The analyser's own bookkeeping for the still-seated cash-out. The accumulator
// has never carried these four and nothing outside stats.js reads them; they
// are the only thing the two paths disagree on for an identical session.
const ANALYSER_ONLY = ['lastSeenStack', 'lastBuyInOrder', 'lastQuitOrder', 'standUpStack'];
function withoutAnalyserOnly(player) {
  const copy = { ...player };
  for (const k of ANALYSER_ONLY) delete copy[k];
  return copy;
}
function mergedWithoutAnalyserOnly(merged) {
  const players = {};
  for (const [name, p] of Object.entries(merged.players)) players[name] = withoutAnalyserOnly(p);
  return { ...merged, players };
}

// The single-session shortcut exactly as it stood before it learned about
// aliases and hidden players: tag the hands, re-key the action logs, apply
// renames to the players map. Frozen here as the reference for "a session the
// config does not touch comes out as it always did". (Split back-fill is left
// out — it only acts on pre-split-tracking saves, and these sessions are
// freshly analysed.)
function shortcutBeforeFix(session, playerConfig) {
  const stats = session.stats;
  const sessionDate = session.gameDate || session.uploadedAt?.split('T')[0];
  for (const player of Object.values(stats.players)) {
    for (const list of [player.handsHistory, player.badBeats, player.suckOuts, player.coolers || []]) {
      list.forEach(h => { h.sessionId = session.id; h.sessionDate = sessionDate; });
    }
  }
  const handActionLogs = {};
  for (const [num, log] of Object.entries(stats.handActionLogs || {})) {
    handActionLogs[`${session.id}_${num}`] = log;
  }
  stats.handActionLogs = handActionLogs;
  if (playerConfig?.renames) {
    for (const canonical of Object.keys(stats.players)) {
      const display = playerConfig.renames[canonical] || canonical;
      if (display !== canonical) {
        stats.players[display] = stats.players[canonical];
        stats.players[display].name = display;
        delete stats.players[canonical];
      }
    }
  }
  return stats;
}

// Every player name in `value` swapped for the name in `map`, wherever it sits:
// any string that is exactly a mapped name, plus the keys of the two maps that
// are keyed by player (`players` and `vsOpponents`). It knows nothing about
// which fields hold names, and that is the point — whatever mergeSessions
// resolves has to add up to "every name, everywhere, and nothing else". (No
// fixture player shares a name with an action, street, position or card.)
function renameEverywhere(value, map, key = null) {
  if (typeof value === 'string') return Object.hasOwn(map, value) ? map[value] : value;
  if (Array.isArray(value)) return value.map(v => renameEverywhere(v, map));
  if (value && typeof value === 'object') {
    const keyedByPlayer = key === 'players' || key === 'vsOpponents';
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [
      keyedByPlayer && Object.hasOwn(map, k) ? map[k] : k,
      renameEverywhere(v, map, k),
    ]));
  }
  return value;
}

// Every player name one action-log entry carries, in a fixed order.
function namesIn(entry) {
  if (entry.type === 'players') return [entry.dealer, entry.sb, entry.bb, ...entry.players.map(p => p.name)];
  return 'player' in entry ? [entry.player] : [];
}
const namesInLogs = (merged) => new Set(
  Object.values(merged.handActionLogs).flatMap(log => log.flatMap(namesIn)).filter(Boolean),
);

const allFixtures = Object.entries(fixtures).filter(([, rows]) => Array.isArray(rows));

describe('mergeSessions — player config in a single session', () => {
  const base = single(GEN_6MAX);

  it('drops a hidden player and leaves everyone else alone', () => {
    const merged = single(GEN_6MAX, { hidden: ['Theo'] });
    expect(Object.keys(merged.players)).toEqual(['Will', 'Maya', 'Dan', 'Priya', 'Liam']);
    for (const name of Object.keys(merged.players)) {
      expect(merged.players[name]).toStrictEqual(base.players[name]);
    }
    expect(merged.handCount).toBe(base.handCount);
    expect(merged.handActionLogs).toStrictEqual(base.handActionLogs);
  });

  it('shows an aliased player under the canonical name with unchanged numbers', () => {
    const merged = single(GEN_6MAX, { aliases: { Maya: 'Mia' } });
    // Same seat in the order, new name, nothing else different — for her or
    // for anyone who sat with her.
    expect(Object.keys(merged.players)).toEqual(['Will', 'Mia', 'Dan', 'Priya', 'Theo', 'Liam']);
    expect(merged.players.Mia.name).toBe('Mia');
    expect(merged.players.Mia.netChips).toBe(base.players.Maya.netChips);
    expect(merged.players.Mia.handsHistory).toHaveLength(base.players.Maya.handsHistory.length);
    expect(merged).toStrictEqual(renameEverywhere(base, { Maya: 'Mia' }));
  });

  it('merges two raw names in one session into one player', () => {
    const config = { aliases: { Maya: 'Will' } };
    const merged = single(GEN_6MAX, config);
    const { Will: w, Maya: m } = base.players;
    const will = merged.players.Will;

    expect(Object.keys(merged.players)).toEqual(['Will', 'Dan', 'Priya', 'Theo', 'Liam']);
    expect(will.name).toBe('Will');
    for (const k of [
      'handsDealt', 'vpipHands', 'pfrHands', 'preflopFolds', 'totalBetsRaises', 'totalCalls',
      'totalChecks', 'handsWon', 'handsSplit', 'buyIns', 'cashOut', 'effectiveCashOut', 'netChips',
      'sawFlopHands', 'wtsdHands', 'wsdHands', 'threeBetOpp', 'threeBets', 'cbetOpp', 'cbets',
    ]) {
      expect(will[k], k).toBe(w[k] + m[k]);
    }
    expect(will.handsDealt).toBe(40);   // both seats, all 20 hands
    expect(will.netChips).toBe(1140);   // Will +2640, Maya −1500
    expect(will.handsHistory).toHaveLength(w.handsHistory.length + m.handsHistory.length);
    expect(will.badBeats).toHaveLength(w.badBeats.length + m.badBeats.length);
    expect(will.suckOuts).toHaveLength(w.suckOuts.length + m.suckOuts.length);
    // Percentages come from the summed counts, not from averaging the two.
    expect(will.vpip).toBe(+((w.vpipHands + m.vpipHands) / 40 * 100).toFixed(1));
    expect(will.winRate).toBe(+((w.handsWon + m.handsWon) / 40 * 100).toFixed(1));
    // The session is still 20 hands, and nobody else's numbers moved.
    expect(merged.handCount).toBe(20);
    for (const name of ['Dan', 'Theo']) { // neither met Maya at showdown
      expect(merged.players[name]).toEqual(renameEverywhere(withoutAnalyserOnly(base.players[name]), { Maya: 'Will' }));
    }
    // Exactly what the all-time path makes of this one session.
    expect(merged).toEqual(viaAccumulator(GEN_6MAX, config));
  });

  it('applies renames last, after aliases and hiding', () => {
    // The whole pipeline at once: one session agrees with two.
    const config = { aliases: { Maya: 'Will' }, renames: { Dan: 'Daniel' }, hidden: ['Theo'] };
    const one = mergeSessions([sessionOf(GEN_6MAX, 'a')], config);
    const two = mergeSessions([sessionOf(GEN_6MAX, 'a'), sessionOf(GEN_6MAX, 'b')], config);
    expect(Object.keys(one.players)).toEqual(['Will', 'Priya', 'Liam', 'Daniel']);
    expect(Object.keys(two.players)).toEqual(Object.keys(one.players));
    expect(one.players.Daniel.name).toBe('Daniel');
    expect(one.players.Daniel.netChips).toBe(base.players.Dan.netChips);

    // Renames are keyed on the canonical name (never the raw one), and hiding is
    // decided on the canonical name before the rename is applied.
    const ordered = single(GEN_6MAX, {
      aliases: { Maya: 'Mia' },
      renames: { Mia: 'Amelia', Maya: 'Wrong', Dan: 'Daniel' },
      hidden: ['Amelia', 'Daniel'], // display names: these hide nobody
    });
    expect(Object.keys(ordered.players).sort()).toEqual(['Amelia', 'Daniel', 'Liam', 'Priya', 'Theo', 'Will']);
    expect(ordered).toStrictEqual(renameEverywhere(base, { Maya: 'Amelia', Dan: 'Daniel' }));

    const hiddenByCanonical = single(GEN_6MAX, {
      aliases: { Maya: 'Mia' },
      renames: { Mia: 'Amelia' },
      hidden: ['Mia'],
    });
    expect(Object.keys(hiddenByCanonical.players)).toEqual(['Will', 'Dan', 'Priya', 'Theo', 'Liam']);
  });

  // Whatever the config, one session reads the same here as it would in the
  // all-time view — players, order, every stat, hand histories, action logs.
  describe.each([
    ['a hidden player', { hidden: ['Theo'] }],
    ['a rename', { renames: { Dan: 'Daniel' } }],
    ['an alias to a new name', { aliases: { Maya: 'Mia' } }],
    ['an alias that is then renamed', { aliases: { Maya: 'Mia' }, renames: { Mia: 'Amelia' } }],
    ['an alias onto another player at the table', { aliases: { Maya: 'Will' } }],
    ['two players aliased to one new name', { aliases: { Maya: 'Mia', Liam: 'Mia' } }],
    ['two players swapping names', { aliases: { Maya: 'Dan', Dan: 'Maya' } }],
    ['an alias onto a hidden player', { aliases: { Maya: 'Theo' }, hidden: ['Theo'] }],
    ['a hidden alias target plus renames', { aliases: { Maya: 'Mia' }, hidden: ['Mia'], renames: { Dan: 'Daniel', Will: 'William' } }],
    ['aliases, hiding and renames together', { aliases: { Maya: 'Will' }, renames: { Dan: 'Daniel' }, hidden: ['Theo'] }],
  ])('matches the multi-session path with %s', (_label, config) => {
    it.each([['GEN_6MAX', GEN_6MAX], ['GEN_100HAND', GEN_100HAND]])('%s', (_name, rows) => {
      const one = single(rows, config);
      const viaMulti = viaAccumulator(rows, config);
      expect(Object.keys(one.players)).toEqual(Object.keys(viaMulti.players));
      expect(mergedWithoutAnalyserOnly(one)).toEqual(viaMulti);
    });
  });
});

// ── What a player is called, everywhere ───────────────────────────────────────

describe('mergeSessions — names inside the merged data', () => {
  it('keys head-to-head rows by the opponent\'s display name', () => {
    const merged = single(GEN_6MAX, { aliases: { Maya: 'Mia' }, renames: { Mia: 'Amelia', Dan: 'Daniel' } });
    const vs = merged.players.Will.vsOpponents;
    expect(Object.keys(vs).sort()).toEqual(['Amelia', 'Daniel', 'Liam', 'Priya', 'Theo']);
    expect(vs.Amelia).toEqual({ w: 2, l: 1 });  // was Maya
    expect(vs.Daniel).toEqual({ w: 1, l: 0 });  // was Dan
  });

  it('keeps a hidden opponent\'s head-to-head row, under the name they would have had', () => {
    const merged = single(GEN_6MAX, { hidden: ['Theo'], renames: { Theo: 'Ted' } });
    expect(Object.keys(merged.players)).toEqual(['Will', 'Maya', 'Dan', 'Priya', 'Liam']);
    expect(merged.players.Will.vsOpponents.Ted).toEqual({ w: 1, l: 0 });
    expect(merged.players.Liam.vsOpponents.Ted).toEqual({ w: 0, l: 1 });
    expect(merged.players.Will.vsOpponents.Theo).toBeUndefined();
  });

  it.each([
    ['a single session', (config) => single(GEN_6MAX, config)],
    ['merged sessions', (config) => mergeSessions([sessionOf(GEN_6MAX, 'a'), sessionOf(GEN_100HAND, 'b')], config)],
  ])('lets a head-to-head row find its showdown hands in %s', (_label, build) => {
    // The stats view opens a row by looking for that opponent among each
    // hand's shown opponents, so the two have to use the same name.
    const showdownsVs = (player, opp) =>
      player.handsHistory.filter(h => h.wasShown && h.opponents.some(o => o.name === opp && o.c1)).length;
    const plain = build(null);
    const merged = build({ aliases: { Maya: 'Mia' }, renames: { Mia: 'Amelia', Will: 'William' } });
    expect(showdownsVs(plain.players.Will, 'Maya')).toBeGreaterThan(0);
    expect(showdownsVs(merged.players.William, 'Amelia')).toBe(showdownsVs(plain.players.Will, 'Maya'));
    expect(showdownsVs(merged.players.Amelia, 'William')).toBe(showdownsVs(plain.players.Maya, 'Will'));
    expect(merged.players.William.vsOpponents.Amelia).toEqual(plain.players.Will.vsOpponents.Maya);
  });

  it.each([
    ['a single session', (rows, config) => single(rows, config)],
    ['merged sessions', (rows, config) => mergeSessions([sessionOf(rows), sessionOf(GEN_6MAX, 'other')], config)],
  ])('names split partners, highlight opponents and seats in %s', (_label, build) => {
    const config = { aliases: { Bob: 'Robert' }, renames: { Robert: 'Rob', Alice: 'Alicia' } };
    const fromS1 = (list) => list.filter(e => e.sessionId === 's1');

    const split = build(SPLIT_AND_SOLO, config);
    expect(fromS1(split.players.Alicia.handsHistory).find(h => h.num === 1).splitWith).toEqual(['Rob']);
    expect(fromS1(split.players.Rob.handsHistory).find(h => h.num === 1).splitWith).toEqual(['Alicia']);

    // BAD_BEAT_HAND: Alice sucks out on Bob.
    const beat = build(BAD_BEAT_HAND, config);
    expect(fromS1(beat.players.Rob.badBeats).map(e => e.oppName)).toEqual(['Alicia']);
    expect(fromS1(beat.players.Alicia.suckOuts).map(e => e.oppName)).toEqual(['Rob']);
    expect(fromS1(beat.players.Rob.coolers).map(e => e.oppName)).toEqual(['Alicia']);
    expect(fromS1(beat.players.Alicia.handsHistory)[0].opponents.map(o => o.name)).toEqual(['Rob']);

    // HEADSUP_HAND: Alice has the button and the small blind, Bob the big blind.
    const seats = fromS1(build(HEADSUP_HAND, config).players.Rob.handsHistory)[0];
    expect([seats.dealer, seats.sb, seats.bb]).toEqual(['Alicia', 'Alicia', 'Rob']);
  });

  it('resolves the log kept on the hand itself in very old saves', () => {
    // Before `handActionLogs` existed each hand carried its own `actionLog`.
    const session = sessionOf(SPLIT_AND_SOLO);
    for (const p of Object.values(session.stats.players)) {
      for (const h of p.handsHistory) h.actionLog = session.stats.handActionLogs[h.num];
    }
    session.stats.handActionLogs = {};
    const stored = structuredClone(session.stats.players.Alice.handsHistory[0].actionLog);
    const original = session.stats.players.Alice.handsHistory[0].actionLog;

    const merged = mergeSessions([session], { aliases: { Bob: 'Robert' }, renames: { Robert: 'Rob' } });
    const log = merged.players.Alice.handsHistory[0].actionLog;
    expect(new Set(log.flatMap(namesIn).filter(Boolean))).toEqual(new Set(['Alice', 'Rob']));
    expect(original).toEqual(stored); // the stored log itself still says Bob
  });

  // The whole of it, on every fixture: config that renames people changes what
  // they are called — in the players map, the action logs, head-to-head rows
  // and hand histories alike — and changes nothing else at all.
  describe.each(allFixtures)('%s', (_name, rows) => {
    const names = Object.keys(analyseLog(rows).players);
    const first = names[0];
    const last = names[names.length - 1];
    const cases = [
      ['a rename', { renames: { [first]: `${first} (renamed)` } }, { [first]: `${first} (renamed)` }],
      ['an alias', { aliases: { [last]: `${last} Sr` } }, { [last]: `${last} Sr` }],
      ['an alias and a rename', {
        aliases: { [first]: `${first} Sr` },
        renames: { [`${first} Sr`]: `The ${first}`, [last]: `${last}!` },
      }, { [first]: `The ${first}`, [last]: `${last}!` }],
    ];

    it.each(cases)('a single session differs from the stored one only in names, with %s', (_label, config, map) => {
      const merged = single(rows, config);
      expect(merged).toStrictEqual(renameEverywhere(shortcutBeforeFix(sessionOf(rows), null), map));
      for (const name of namesInLogs(merged)) expect(Object.keys(merged.players)).toContain(name);
    });

    it.each(cases)('merged sessions differ from the unconfigured merge only in names, with %s', (_label, config, map) => {
      const two = (cfg) => mergeSessions([sessionOf(rows, 'a'), sessionOf(rows, 'b')], cfg);
      const merged = two(config);
      expect(merged).toStrictEqual(renameEverywhere(two(null), map));
      for (const name of namesInLogs(merged)) expect(Object.keys(merged.players)).toContain(name);
    });
  });
});

describe('mergeSessions — the viewer under an alias and a rename', () => {
  // Will downloaded these logs. He is merged into "William" and shown as "Bill".
  const config = { viewer: 'William', aliases: { Will: 'William' }, renames: { William: 'Bill' } };
  const KEY = 'Bill';
  const sessionsFor = () => [
    sessionOf(VIEWER_MUCK_HAND, 'muck', 'Will'),
    sessionOf(GEN_6MAX, 'six', 'Will'),
    sessionOf(GEN_100HAND, 'hundred', 'Will'),
  ];

  describe.each([
    ['a single session (his hole cards on every hand)', () => [sessionOf(VIEWER_MUCK_HAND, 'muck', 'Will')]],
    ['a single generated session', () => [sessionOf(GEN_6MAX, 'six', 'Will')]],
    ['merged sessions', sessionsFor],
  ])('%s', (_label, build) => {
    const data = mergeSessions(build(), config);
    const plain = mergeSessions(build(), null);

    it('keys the viewer by his display name', () => {
      expect(Object.keys(data.players)).toContain(KEY);
      expect(Object.keys(data.players)).not.toContain('Will');
      expect(Object.keys(data.players)).not.toContain('William');
      expect(data.players[KEY].name).toBe(KEY);
      expect(data.players[KEY].handsDealt).toBe(plain.players.Will.handsDealt);
    });

    it('calls him by that key in every log entry', () => {
      expect(Object.keys(data.handActionLogs)).toEqual(Object.keys(plain.handActionLogs));
      let mentions = 0;
      for (const [key, log] of Object.entries(data.handActionLogs)) {
        const before = plain.handActionLogs[key];
        expect(log).toHaveLength(before.length);
        log.forEach((entry, i) => {
          // Wherever the stored log says Will — seat, button, blind, action,
          // show, collect — this one says Bill, and nobody else is renamed.
          const was = namesIn(before[i]);
          expect(namesIn(entry)).toEqual(was.map(n => (n === 'Will' ? KEY : n)));
          mentions += was.filter(n => n === 'Will').length;
          // Apart from the names, the entry is the stored one.
          expect(entry).toEqual(renameEverywhere(before[i], { Will: KEY }));
        });
      }
      expect(mentions).toBeGreaterThan(0);
      const names = namesInLogs(data);
      expect(names).toContain(KEY);
      expect(names).not.toContain('Will');
      expect(names).not.toContain('William');
      for (const name of names) expect(Object.keys(data.players)).toContain(name);
    });

    it('lets the replayer find the hero seat from that key', () => {
      const viewer = data.players[KEY];
      expect(viewer.handsHistory.length).toBeGreaterThan(0);
      for (const h of viewer.handsHistory) {
        const log = data.handActionLogs[`${h.sessionId}_${h.num}`];
        const cards = h.c1 && h.c2 ? [h.c1, h.c2] : null;
        const { frames, meta } = buildReplayFrames(log, viewer.name, cards);
        expect(meta.players.filter(p => p.name === KEY)).toHaveLength(1);
        expect(frames.length).toBeGreaterThan(0);
        for (const frame of frames) {
          const heroes = frame.players.filter(p => p.isHero);
          expect(heroes.map(p => p.name)).toEqual([KEY]);
        }
        if (cards) expect(frames[0].players.find(p => p.isHero).cards).toEqual(cards);
      }
    });

    it('finds his actions, as the coaching report looks for them', () => {
      const viewer = data.players[KEY];
      const acted = (player, name, logs) => player.handsHistory
        .map(h => logs[`${h.sessionId}_${h.num}`].filter(a => a.type === 'action' && a.player === name).length);
      const mine = acted(viewer, viewer.name, data.handActionLogs);
      expect(mine).toEqual(acted(plain.players.Will, 'Will', plain.handActionLogs));
      expect(mine.some(n => n > 0)).toBe(true);
    });
  });

  it('shows his hole cards in the replayer on a hand he mucked', () => {
    const data = mergeSessions([sessionOf(VIEWER_MUCK_HAND, 'muck', 'Will')], config);
    const h = data.players[KEY].handsHistory[0];
    expect(h.c1 && h.c2).toBeTruthy();
    const { frames } = buildReplayFrames(data.handActionLogs.muck_1, KEY, [h.c1, h.c2]);
    expect(frames[0].players.find(p => p.name === KEY)).toMatchObject({ isHero: true, cards: [h.c1, h.c2] });
  });

  it('names a hidden player in the logs as they would have been shown', () => {
    const hiding = { aliases: { Theo: 'Theodore' }, renames: { Theodore: 'Ted' }, hidden: ['Theodore'] };
    for (const data of [
      mergeSessions([sessionOf(GEN_6MAX)], hiding),
      mergeSessions([sessionOf(GEN_6MAX, 'a'), sessionOf(GEN_100HAND, 'b')], hiding),
    ]) {
      expect(Object.keys(data.players)).toEqual(['Will', 'Maya', 'Dan', 'Priya', 'Liam']);
      const names = namesInLogs(data);
      expect(names).toContain('Ted');
      expect(names).not.toContain('Theo');
      expect(names).not.toContain('Theodore');
    }
  });

  it('never writes to the stored logs', () => {
    for (const merge of [
      (sessions) => mergeSessions(sessions.slice(1, 2), config),
      (sessions) => mergeSessions(sessions, config),
    ]) {
      const sessions = sessionsFor();
      const stored = sessions.map(s => s.stats.handActionLogs);
      const snapshot = structuredClone(stored);
      const data = merge(sessions);
      expect(namesInLogs(data)).toContain(KEY);
      expect(stored).toEqual(snapshot);
    }
  });
});

describe('mergeSessions — config that does not touch the session', () => {
  // Nobody below is at any fixture's table, so none of this may change a thing.
  const ABSENT = ['Nobody Here', 'Stranger', 'Someone Else', 'Ghost Player'];
  const configs = [
    ['no config', null],
    ['an empty config', {}],
    ['empty lists', { viewer: 'Will', aliases: {}, renames: {}, hidden: [], chipsPerDollar: 100 }],
    // The everyday case: an alias that exists for some other night's raw name,
    // pointing at a canonical player who is at this table.
    ['aliases and hidden players from other sessions', {
      aliases: { 'Nobody Here': 'Will', Stranger: 'Someone Else' },
      hidden: ['Someone Else', 'Ghost Player'],
      renames: { 'Someone Else': 'X' },
    }],
    ['aliases and renames from other sessions', {
      aliases: { 'Nobody Here': 'Alice', Stranger: 'Someone Else' },
      hidden: ['Ghost Player'],
      renames: { 'Someone Else': 'X', 'Ghost Player': 'Will', Stranger: 'Alice' },
    }],
  ];

  it('covers every fixture, and none of them seats the absent names', () => {
    expect(allFixtures.map(([name]) => name)).toEqual(
      expect.arrayContaining(['GEN_6MAX', 'GEN_4MAX', 'GEN_HEADSUP', 'GEN_100HAND', 'SPLIT_AND_SOLO', 'SITOUT_HAND']),
    );
    for (const [, rows] of allFixtures) {
      for (const name of Object.keys(analyseLog(rows).players)) expect(ABSENT).not.toContain(name);
    }
  });

  describe.each(allFixtures)('%s', (_name, rows) => {
    it.each(configs)('is identical to the pre-fix output with %s', (_label, config) => {
      const session = sessionOf(rows);
      const storedLogs = { ...session.stats.handActionLogs };
      const storedHands = Object.values(session.stats.players).map(p => [p.handsHistory, [...p.handsHistory]]);

      const merged = mergeSessions([session], config);
      const before = shortcutBeforeFix(sessionOf(rows), config);
      expect(merged).toStrictEqual(before);
      expect(Object.keys(merged.players)).toEqual(Object.keys(before.players));

      // The logs: same keys in the same order, same content, and in fact the
      // stored arrays themselves — nothing was copied, let alone changed.
      expect(Object.keys(merged.handActionLogs)).toEqual(Object.keys(before.handActionLogs));
      expect(merged.handActionLogs).toStrictEqual(before.handActionLogs);
      for (const [num, log] of Object.entries(storedLogs)) {
        expect(merged.handActionLogs[`s1_${num}`]).toBe(log);
      }
      // Likewise the hand histories.
      for (const [list, entries] of storedHands) {
        const player = Object.values(merged.players).find(p => p.handsHistory === list);
        expect(player).toBeTruthy();
        entries.forEach((h, i) => expect(player.handsHistory[i]).toBe(h));
      }
    });

    it.each(configs.slice(1))('merges exactly as it does without config, with %s', (_label, config) => {
      const two = (cfg) => {
        const sessions = [sessionOf(rows, 'a'), sessionOf(rows, 'b')];
        const storedLogs = sessions.map(s => ({ ...s.stats.handActionLogs }));
        return { merged: mergeSessions(sessions, cfg), sessions, storedLogs };
      };
      const { merged, sessions, storedLogs } = two(config);
      const plain = two(null).merged;
      expect(merged).toStrictEqual(plain);
      expect(Object.keys(merged.players)).toEqual(Object.keys(plain.players));
      expect(Object.keys(merged.handActionLogs)).toEqual(Object.keys(plain.handActionLogs));
      sessions.forEach((s, i) => {
        for (const [num, log] of Object.entries(storedLogs[i])) {
          expect(merged.handActionLogs[`${s.id}_${num}`]).toBe(log);
        }
      });
    });
  });
});

// ── Schema v14: hand categories ───────────────────────────────────────────────
// classifyHand used to file six hands a bucket away from their label. Category
// tallies and luckiness are part of the stored stats, so sessions saved at v13
// carry the old numbers until they are re-analysed from their raw log.

describe('schema v14 — stored hand categories are re-derived on startup', () => {
  // One showdown holding each of the six hands, one per player.
  const LINES = [
    ...['Kings @ k', 'Jacks @ j', 'Eights @ e', 'Fives @ f', 'SuitedAJ @ s', 'OffsuitAJ @ o']
      .map(who => `The player "${who}" joined the game with a stack of 1000`),
    '-- starting hand #1 (id: v14a)',
    'Player stacks: #1 "Kings @ k" (1000) | #2 "Jacks @ j" (1000) | #3 "Eights @ e" (1000) | #4 "Fives @ f" (1000) | #5 "SuitedAJ @ s" (1000) | #6 "OffsuitAJ @ o" (1000)',
    '"OffsuitAJ @ o" is the dealer',
    '"Kings @ k" posts a small blind of 5',
    '"Jacks @ j" posts a big blind of 10',
    '"Eights @ e" calls 10',
    '"Fives @ f" calls 10',
    '"SuitedAJ @ s" calls 10',
    '"OffsuitAJ @ o" calls 10',
    '"Kings @ k" calls 10',
    '"Jacks @ j" checks',
    'Flop:  [2♣, 7♦, 9♠]',
    'Turn:  [2♣, 7♦, 9♠, Q♥]',
    'River:  [2♣, 7♦, 9♠, Q♥, 3♦]',
    '"Kings @ k" shows a K♠, K♥.',
    '"Jacks @ j" shows a J♣, J♦.',
    '"Eights @ e" shows a 8♠, 8♥.',
    '"Fives @ f" shows a 5♠, 5♥.',
    '"SuitedAJ @ s" shows a A♠, J♠.',
    '"OffsuitAJ @ o" shows a A♦, J♥.',
    '"Kings @ k" collected 60 from pot',
    '-- ending hand #1 --',
  ];
  const CSV = 'entry,at,order\n' + LINES
    .map((entry, i) => `"${entry.replaceAll('"', '""')}",2026-02-11T20:00:00.000Z,${i + 1}`)
    .join('\n');

  // What each player's one shown hand was tallied as, then and now.
  const V13 = {
    Kings: 'Strong Pair (QQ/JJ)',
    Jacks: 'Medium Pair (TT-88)',
    Eights: 'Small Pair (77-55)',
    Fives: 'Micro Pair (44-22)',
    SuitedAJ: 'Medium Ace suited',
    OffsuitAJ: 'Medium Ace offsuit',
  };
  const V14 = {
    Kings: 'Premium Pair (AA/KK)',
    Jacks: 'Strong Pair (QQ/JJ)',
    Eights: 'Medium Pair (TT-88)',
    Fives: 'Small Pair (77-55)',
    SuitedAJ: 'Strong Ace (AQs/AJs)',
    OffsuitAJ: 'Strong Ace (AQo/AJo)',
  };
  const tallies = (stats) => Object.fromEntries(
    Object.values(stats.players).map(p => [p.name, p.handCategories]),
  );
  const asTallies = (labels) => Object.fromEntries(
    Object.entries(labels).map(([name, label]) => [name, { [label]: 1 }]),
  );

  // The session as v13 stored it: today's analysis, with the category tallies
  // and the luckiness they feed put back to what the old thresholds produced.
  function storedAtV13(id, rawLog) {
    const stats = analyseLog(parseLog(CSV));
    for (const p of Object.values(stats.players)) {
      p.handCategories = { [V13[p.name]]: 1 };
      // Jacks were not a premium hand then (kings were, as a "Strong Pair").
      if (p.name === 'Jacks') { p.premiumHandsShown = 0; p.luckiness = 0; }
    }
    return {
      id,
      fileName: 'poker-02-11-2026',
      gameDate: '2026-02-11',
      uploadedAt: '2026-02-11T23:00:00.000Z',
      handCount: stats.handCount,
      playerNames: Object.keys(stats.players),
      viewerName: null,
      contentHash: `hash-${id}`,
      schemaVersion: 13,
      stats,
      ...(rawLog ? { rawLog } : {}),
    };
  }

  it('analyses the log into the categories the labels name', () => {
    const stats = analyseLog(parseLog(CSV));
    expect(tallies(stats)).toEqual(asTallies(V14));
    expect(stats.players.Jacks).toMatchObject({ premiumHandsShown: 1, allHandsShown: 1, luckiness: 100 });
    expect(stats.players.Eights).toMatchObject({ premiumHandsShown: 0, allHandsShown: 1, luckiness: 0 });
  });

  it('heals a v13 session that kept its raw log, and flags one that did not', async () => {
    expect(STATS_SCHEMA_VERSION).toBeGreaterThanOrEqual(14);
    const withLog = storedAtV13('v13-with-log', CSV);
    const withoutLog = storedAtV13('v13-without-log', null);
    expect(tallies(withLog.stats)).toEqual(asTallies(V13));
    await idbPut(withLog);
    await idbPut(withoutLog);

    await initSessions(); // startup: migrateRecords re-analyses what it can
    const loaded = Object.fromEntries(loadSessions().map(s => [s.id, s]));

    // Re-derived from the raw log, with no re-upload.
    const healed = loaded['v13-with-log'];
    expect(healed.schemaVersion).toBe(STATS_SCHEMA_VERSION);
    expect(tallies(healed.stats)).toEqual(asTallies(V14));
    expect(healed.stats.players.Jacks).toMatchObject({ premiumHandsShown: 1, luckiness: 100 });
    expect(healed.stats.players.Kings).toMatchObject({ premiumHandsShown: 1, luckiness: 100 });
    // …which is what a view of that session then shows.
    expect(tallies(mergeSessions([healed], null))).toEqual(asTallies(V14));

    // The healed record is written back, raw log and all — not just patched in memory.
    const persisted = (await idbGetAll()).find(s => s.id === 'v13-with-log');
    expect(persisted.schemaVersion).toBe(STATS_SCHEMA_VERSION);
    expect(tallies(persisted.stats)).toEqual(asTallies(V14));
    expect(persisted.rawLog).toBe(CSV);

    // Without a raw log there is nothing to re-analyse: the old tallies stay,
    // and the session is what the "re-upload" banner is for.
    const stuck = loaded['v13-without-log'];
    expect(stuck.schemaVersion).toBe(13);
    expect(tallies(stuck.stats)).toEqual(asTallies(V13));
    expect(hasOutdatedSessions()).toBe(true);
  });
});
