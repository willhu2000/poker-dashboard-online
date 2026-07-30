# Preflop Range Grid — Filters, Colour Modes & v9 Context Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Player Deep Dive's "Preflop Range Grid" from a dealt-cards heatmap into a filterable range view — checkbox groups for how the hand was entered (including BB free-checks), position, preflop investment in bb, and outcome — with four colour modes (times played / raise% / avg bb / net chips).

**Architecture:** The analyser (`src/stats.js`) gains per-hand preflop context on each `handsHistory` entry (`pos`, `entry`, `investedBb`, `sawFlop`, `netChipsThisHand`) behind a schema bump to v9, and the now-redundant `rangeHands` array is deleted everywhere. Filtering/aggregation lives in a new pure module `src/rangeFilter.js` (testable in Node, no DOM). The grid moves out of the 1661-line `PlayerDetail.jsx` into its own `src/components/RangeGrid.jsx` with a filter sidebar, rendered in a double-wide card.

**Tech Stack:** React 19, Vite 6, Vitest 4 (+ jsdom for component tests, fake-indexeddb for storage tests), plain CSS in `src/index.css`.

## Global Constraints

- **Node ≥ 20.19 is required** (`.nvmrc` pins 20.19.0; `engines` enforces `^20.19.0 || ^22.13.0 || >=24.0.0`). The dev machine currently runs **v20.12.1**, where jsdom's `html-encoding-sniffer` throws `ERR_REQUIRE_ESM`: `npm test` prints an `Errors 1` line and **exits 1 even when every test passes**. Judge test results by the `Tests N passed` line, not the exit code. Node-environment test files (everything except `components.test.jsx`) are unaffected.
- **The app is dark-theme only.** `src/index.css` has no `prefers-color-scheme` or `data-theme` rules. Do not add light-mode variants.
- **All styles go in `src/index.css`.** No CSS modules, no Tailwind, no styled-components.
- **`npm run lint` must stay clean.** ESLint flat config, `react-hooks` recommended-latest rules are on.
- **Schema bumps require a version-log line** in the comment block above `STATS_SCHEMA_VERSION` in `src/sessions.js`. Sessions carrying `rawLog` (v3+) re-derive themselves on next load via `migrateRecords` — no re-upload.
- **Player colours come from `src/colors.js`** (`colorFor(name)`), never array index. Not needed by this feature, but do not introduce a competing palette.
- **The diverging palette hexes in Task 5 are validated output, not suggestions.** Poles `#ff4d6d`/`#00d4aa` measure CVD ΔE 10.0 (deuteranopia) and 36.9 (normal vision) against each other, ≥3:1 contrast on the app's `--surface` `#1a1d27`; each arm is monotonic in luminance. Do not substitute eyeballed colours.
- **`entry` is a mutually exclusive taxonomy** — exactly one of `raise | 3bet | limp | call-raise | bb-check | fold | unknown` per hand per player. `fold` wins over everything (they are out of the hand); otherwise the **first** voluntary action decides.
- **Amounts in the action log are street totals**, not deltas: PokerNow logs `calls X` / `raises to X` / `bets X` as the player's commitment for that street, and blinds are the first such commitment. A street's contribution is therefore `max(amount)` seen on it — **never the sum**.

---

### Task 1: Preflop context on every hand (`pos`, `entry`, `investedBb`, `sawFlop`)

**Files:**
- Modify: `src/testFixtures.js` (append two fixtures at end of file)
- Create: `src/preflopContext.test.js`
- Modify: `src/stats.js:89` (insert helper after `accumulatePreflopAggression`), `src/stats.js:176` (call helper in `commitHand`), `src/stats.js:438-460` (`handsHistory.push`)

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `preflopContextFor(hand, positions) → { [name]: { pos, entry, investedBb, sawFlop } }` (module-private in `stats.js`); `COMMIT_ACTIONS` (module-private `Set`, reused by Task 2); four new fields on every `handsHistory` entry — `pos: 'BTN'|'SB'|'BB'|'LP'|'MP'|'EP'|null`, `entry: 'raise'|'3bet'|'limp'|'call-raise'|'bb-check'|'fold'|'unknown'`, `investedBb: number|null`, `sawFlop: boolean`.

- [ ] **Step 1: Add the two fixtures**

Append to the end of `src/testFixtures.js`:

```js
// Preflop context: hand #1 is a limped 4-way pot (Dan folds, Alice completes the
// SB, Bob gets a free BB check); hand #2 is a walk (everyone folds to the BB).
// Chips are internally consistent, so net-per-hand sums to zero in both hands.
// Seats Alice #1, Bob #2, Carol #3, Dan #4. Hand #1 dealer Dan → Alice SB,
// Bob BB, Carol LP, Dan BTN. Hand #2 dealer Alice → Bob SB, Carol BB, Dan LP.
export const PREFLOP_CONTEXT_HAND = makeRows([
  'The player "Alice @ a" joined the game with a stack of 1000',
  'The player "Bob @ b" joined the game with a stack of 1000',
  'The player "Carol @ c" joined the game with a stack of 1000',
  'The player "Dan @ d" joined the game with a stack of 1000',
  '-- starting hand #1 (id: pc1)',
  'Player stacks: #1 "Alice @ a" (1000) | #2 "Bob @ b" (1000) | #3 "Carol @ c" (1000) | #4 "Dan @ d" (1000)',
  '"Dan @ d" is the dealer',
  '"Alice @ a" posts a small blind of 5',
  '"Bob @ b" posts a big blind of 10',
  '"Carol @ c" calls 10',            // limp, no raise outstanding
  '"Dan @ d" folds',                 // fold from the button
  '"Alice @ a" calls 10',            // SB completing → limp
  '"Bob @ b" checks',                // BB free flop → bb-check
  'Flop:  [2♠, 7♥, 9♦]',
  '"Alice @ a" checks',
  '"Bob @ b" checks',
  '"Carol @ c" checks',
  'Turn:  [2♠, 7♥, 9♦, K♣]',
  '"Alice @ a" checks',
  '"Bob @ b" checks',
  '"Carol @ c" checks',
  'River:  [2♠, 7♥, 9♦, K♣, 3♥]',
  '"Alice @ a" checks',
  '"Bob @ b" checks',
  '"Carol @ c" checks',
  '"Bob @ b" collected 30 from pot',
  '-- ending hand #1 --',
  '-- starting hand #2 (id: pc2)',
  'Player stacks: #1 "Alice @ a" (990) | #2 "Bob @ b" (1020) | #3 "Carol @ c" (990) | #4 "Dan @ d" (1000)',
  '"Alice @ a" is the dealer',
  '"Bob @ b" posts a small blind of 5',
  '"Carol @ c" posts a big blind of 10',
  '"Dan @ d" folds',
  '"Alice @ a" folds',
  '"Bob @ b" folds',
  '"Carol @ c" collected 15 from pot',   // a walk — Carol never acts
  '-- ending hand #2 --',
]);

// A player who is dealt in (present in the stacks line) but never acts — sat out
// or already all in. Their entry is 'unknown', not 'bb-check'. Seats Alice #1,
// Bob #2, Zed #3 with Bob as dealer → Alice BB, Bob BTN, Zed SB.
export const SITOUT_HAND = makeRows([
  'The player "Alice @ a" joined the game with a stack of 1000',
  'The player "Bob @ b" joined the game with a stack of 1000',
  'The player "Zed @ z" joined the game with a stack of 1000',
  '-- starting hand #1 (id: so1)',
  'Player stacks: #1 "Alice @ a" (1000) | #2 "Bob @ b" (1000) | #3 "Zed @ z" (1000)',
  '"Bob @ b" is the dealer',
  '"Alice @ a" posts a big blind of 10',
  '"Bob @ b" calls 10',
  '"Alice @ a" checks',
  'Flop:  [2♠, 7♥, 9♦]',
  '"Alice @ a" checks',
  '"Bob @ b" checks',
  'Turn:  [2♠, 7♥, 9♦, K♣]',
  '"Alice @ a" checks',
  '"Bob @ b" checks',
  'River:  [2♠, 7♥, 9♦, K♣, 3♥]',
  '"Alice @ a" checks',
  '"Bob @ b" checks',
  '"Bob @ b" collected 20 from pot',
  '-- ending hand #1 --',
]);
```

- [ ] **Step 2: Write the failing test**

Create `src/preflopContext.test.js`:

```js
import { describe, it, expect } from 'vitest';
import { analyseLog } from './stats.js';
import { PREFLOP_CONTEXT_HAND, SITOUT_HAND, POSITIONS_HAND, SIDE_POT_HAND } from './testFixtures.js';

// Pull one player's hand-history entry by hand number.
const handOf = (players, name, num) =>
  players[name].handsHistory.find(h => h.num === num);

describe('handsHistory preflop context — limped pot + walk', () => {
  const { players } = analyseLog(PREFLOP_CONTEXT_HAND);

  it('labels how each player entered the pot', () => {
    expect(handOf(players, 'Carol', 1).entry).toBe('limp');       // called, no raise out
    expect(handOf(players, 'Alice', 1).entry).toBe('limp');       // SB completing
    expect(handOf(players, 'Bob', 1).entry).toBe('bb-check');     // free flop
    expect(handOf(players, 'Dan', 1).entry).toBe('fold');
  });

  it('assigns position from seat order + dealer', () => {
    expect(handOf(players, 'Alice', 1).pos).toBe('SB');
    expect(handOf(players, 'Bob', 1).pos).toBe('BB');
    expect(handOf(players, 'Carol', 1).pos).toBe('LP');
    expect(handOf(players, 'Dan', 1).pos).toBe('BTN');
  });

  it('records preflop investment in big blinds', () => {
    expect(handOf(players, 'Bob', 1).investedBb).toBe(1);     // just the blind
    expect(handOf(players, 'Alice', 1).investedBb).toBe(1);   // 5 + 5 completed
    expect(handOf(players, 'Carol', 1).investedBb).toBe(1);
    expect(handOf(players, 'Dan', 1).investedBb).toBe(0);     // folded, put in nothing
  });

  it('flags who was still in when the flop came', () => {
    expect(handOf(players, 'Alice', 1).sawFlop).toBe(true);
    expect(handOf(players, 'Dan', 1).sawFlop).toBe(false);
  });

  it('treats a walk as bb-check with no flop', () => {
    const carol = handOf(players, 'Carol', 2);
    expect(carol.entry).toBe('bb-check');
    expect(carol.pos).toBe('BB');
    expect(carol.investedBb).toBe(1);
    expect(carol.sawFlop).toBe(false);
  });
});

describe('handsHistory preflop context — raises', () => {
  const { players } = analyseLog(POSITIONS_HAND);

  it('separates the open, the 3-bet and the call', () => {
    expect(handOf(players, 'Carol', 1).entry).toBe('raise');       // first in
    expect(handOf(players, 'Bob', 1).entry).toBe('3bet');          // re-raised the open
    expect(handOf(players, 'Alice', 1).entry).toBe('call-raise');  // called facing a raise
  });

  it('uses the final preflop street total, not a sum of amounts', () => {
    // Alice: posts 5, calls 30, calls 90 → committed 90, not 125.
    expect(handOf(players, 'Alice', 1).investedBb).toBe(9);
    expect(handOf(players, 'Bob', 1).investedBb).toBe(9);
    expect(handOf(players, 'Carol', 1).investedBb).toBe(9);
  });
});

describe('handsHistory preflop context — edge cases', () => {
  it('marks a dealt-but-silent player unknown, not bb-check', () => {
    const { players } = analyseLog(SITOUT_HAND);
    const zed = handOf(players, 'Zed', 1);
    expect(zed.entry).toBe('unknown');
    expect(zed.investedBb).toBe(0);
    expect(zed.sawFlop).toBe(false);       // never in the hand
    expect(handOf(players, 'Alice', 1).entry).toBe('bb-check');
    expect(handOf(players, 'Bob', 1).entry).toBe('limp');
  });

  it('counts an all-in short call once (side-pot hand)', () => {
    const { players } = analyseLog(SIDE_POT_HAND);
    const alice = handOf(players, 'Alice', 1);
    expect(alice.entry).toBe('call-raise');
    expect(alice.investedBb).toBe(10);     // called 100 over a 10 bb
    expect(alice.pos).toBe('SB');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/preflopContext.test.js`
Expected: FAIL — assertions report `undefined` for `entry` / `pos` / `investedBb` / `sawFlop`.

- [ ] **Step 4: Add the helper to `src/stats.js`**

Insert immediately after the closing brace of `accumulatePreflopAggression` (currently `src/stats.js:89`, before the `// ── Main analyser ──` banner):

```js
// Actions whose logged amount is a street TOTAL. PokerNow reports `calls X`,
// `raises to X` and `bets X` as the player's commitment for that street, and the
// blinds are the first such commitment — so a street's contribution is the max
// amount seen on it, never the sum.
const COMMIT_ACTIONS = new Set(['post-sb', 'post-bb', 'call', 'raise', 'bet']);

// How each dealt player entered the pot preflop, what it cost them, and where
// they sat. `entry` is a mutually exclusive taxonomy:
//   fold       folded at any point preflop — wins over everything, they're gone
//   3bet       raised while already facing a raise
//   raise      made the first voluntary raise/bet
//   call-raise called after a raise
//   limp       called with no raise outstanding (includes the SB completing)
//   bb-check   only ever posted a blind and/or checked (BB free flop, or a walk)
//   unknown    dealt in but never acted (sat out, or already all in)
// Otherwise the FIRST voluntary action decides, so a limper who later folds to a
// raise is a 'fold' (they saw no flop) but a limper who calls a raise stays a
// 'limp' (that is how they entered).
// Returns { name: { pos, entry, investedBb, sawFlop } }.
function preflopContextFor(hand, positions) {
  const ctx = {};
  const committed = {};   // name → max preflop street total
  const acted = {};       // name → posted a blind or checked preflop
  for (const name of Object.keys(hand.players)) {
    ctx[name] = { pos: positions[name] ?? null, entry: null, investedBb: null, sawFlop: false };
  }

  let raises = 0; // voluntary raises/bets seen so far preflop
  for (const ev of hand.actionLog) {
    if (ev.type !== 'action' || ev.street !== 'preflop') continue;
    const c = ctx[ev.player];
    if (!c) continue;
    if (COMMIT_ACTIONS.has(ev.action) && ev.amount != null) {
      committed[ev.player] = Math.max(committed[ev.player] || 0, ev.amount);
    }
    if (ev.action === 'post-sb' || ev.action === 'post-bb' || ev.action === 'check') {
      acted[ev.player] = true;
      continue; // never a voluntary entry
    }
    if (ev.action === 'fold') { c.entry = 'fold'; continue; }
    if (c.entry === 'fold') continue;
    if (ev.action === 'call') {
      if (c.entry === null) c.entry = raises > 0 ? 'call-raise' : 'limp';
    } else if (ev.action === 'raise' || ev.action === 'bet') {
      if (c.entry === null) c.entry = raises > 0 ? '3bet' : 'raise';
      raises++; // counted even on a re-raise by the same player
    }
  }

  const reachedFlop = hand.board.length >= 3;
  for (const [name, c] of Object.entries(ctx)) {
    if (c.entry === null) c.entry = acted[name] ? 'bb-check' : 'unknown';
    if (hand.bbSize) c.investedBb = +((committed[name] || 0) / hand.bbSize).toFixed(2);
    c.sawFlop = reachedFlop && c.entry !== 'fold' && c.entry !== 'unknown';
  }
  return ctx;
}
```

- [ ] **Step 5: Call the helper in `commitHand`**

In `src/stats.js`, `commitHand` already computes `positions` (currently line 176). Add the context line directly beneath it:

```js
    const dealtNames = Object.keys(hand.players);
    const positions = positionsFor(hand);
    const preflop = preflopContextFor(hand, positions);
```

- [ ] **Step 6: Add the fields to the `handsHistory` entry**

In the `p.handsHistory.push({ … })` call (currently `src/stats.js:438`), add four lines just before the closing `dealer` / `sb` / `bb` trio:

```js
        // Preflop context (v9) — drives the range grid's filters.
        pos: preflop[name]?.pos ?? null,
        entry: preflop[name]?.entry ?? 'unknown',
        investedBb: preflop[name]?.investedBb ?? null,
        sawFlop: preflop[name]?.sawFlop ?? false,
        dealer: hand.dealer,
        sb: hand.sb,
        bb: hand.bb,
      });
```

- [ ] **Step 7: Run the new test plus the full suite**

Run: `npx vitest run src/preflopContext.test.js`
Expected: PASS — 8 tests.

Run: `npm test`
Expected: `Tests 73 passed` (65 existing + 8 new). On Node 20.12.1 an `ERR_REQUIRE_ESM` error line and exit code 1 also appear — see Global Constraints.

- [ ] **Step 8: Lint and commit**

Run: `npm run lint`
Expected: no output.

```bash
git add src/stats.js src/testFixtures.js src/preflopContext.test.js
git commit -m "feat(stats): record per-hand preflop context (position, entry, bb invested)"
```

---

### Task 2: Per-hand net chips (`netChipsThisHand`)

**Files:**
- Modify: `src/preflopContext.test.js` (append a describe block)
- Modify: `src/stats.js` (add `committedByPlayer` after `preflopContextFor`; use it in `commitHand`)

**Interfaces:**
- Consumes: `COMMIT_ACTIONS` from Task 1.
- Produces: `committedByPlayer(hand) → { [name]: totalChips }` (module-private); `netChipsThisHand: number` on every `handsHistory` entry — `(wonAmount ?? 0) − totalCommitted`, so it is negative for a loss and positive for a profitable win.

- [ ] **Step 1: Write the failing test**

Append to `src/preflopContext.test.js`:

```js
describe('handsHistory netChipsThisHand', () => {
  it('nets take-home against every street committed', () => {
    const { players } = analyseLog(POSITIONS_HAND);
    // Alice: preflop 90 + flop 100 = 190 committed, collected 380.
    expect(handOf(players, 'Alice', 1).netChipsThisHand).toBe(190);
    // Bob: preflop 90 + flop 100 = 190, won nothing.
    expect(handOf(players, 'Bob', 1).netChipsThisHand).toBe(-190);
    // Carol: 90 preflop, folded the flop.
    expect(handOf(players, 'Carol', 1).netChipsThisHand).toBe(-90);
  });

  it('credits main + side pots but counts the all-in call once', () => {
    const { players } = analyseLog(SIDE_POT_HAND);
    // Alice committed 100, collected 300 + 150.
    expect(handOf(players, 'Alice', 1).netChipsThisHand).toBe(350);
    expect(handOf(players, 'Bob', 1).netChipsThisHand).toBe(-60);
    expect(handOf(players, 'Carol', 1).netChipsThisHand).toBe(-60);
  });

  it('sums to zero across a chip-consistent hand', () => {
    const { players } = analyseLog(PREFLOP_CONTEXT_HAND);
    for (const num of [1, 2]) {
      const total = Object.values(players)
        .map(p => p.handsHistory.find(h => h.num === num))
        .filter(Boolean)
        .reduce((s, h) => s + h.netChipsThisHand, 0);
      expect(total).toBe(0);
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/preflopContext.test.js -t netChipsThisHand`
Expected: FAIL — `expected undefined to be 190`.

- [ ] **Step 3: Add `committedByPlayer` to `src/stats.js`**

Insert directly after the closing brace of `preflopContextFor`:

```js
// Total chips each dealt player put in across every street. Amounts are street
// totals (see COMMIT_ACTIONS), so take the max per street and sum the streets.
function committedByPlayer(hand) {
  const perStreet = {}; // name → { street: maxAmount }
  for (const ev of hand.actionLog) {
    if (ev.type !== 'action' || !COMMIT_ACTIONS.has(ev.action) || ev.amount == null) continue;
    const streets = perStreet[ev.player] || (perStreet[ev.player] = {});
    const s = ev.street || 'preflop';
    streets[s] = Math.max(streets[s] || 0, ev.amount);
  }
  const out = {};
  for (const [name, streets] of Object.entries(perStreet)) {
    out[name] = Object.values(streets).reduce((a, b) => a + b, 0);
  }
  return out;
}
```

- [ ] **Step 4: Use it in `commitHand`**

Add beneath the `preflop` line from Task 1 Step 5:

```js
    const preflop = preflopContextFor(hand, positions);
    const committed = committedByPlayer(hand);
```

Then add one more field to the `handsHistory.push({ … })` call, next to the other v9 fields:

```js
        investedBb: preflop[name]?.investedBb ?? null,
        sawFlop: preflop[name]?.sawFlop ?? false,
        // Chips this hand actually cost or made: take-home minus every street
        // committed. Negative on a loss.
        netChipsThisHand: (wonAmount ?? 0) - (committed[name] ?? 0),
```

- [ ] **Step 5: Run the tests**

Run: `npx vitest run src/preflopContext.test.js`
Expected: PASS — 11 tests.

Run: `npm test`
Expected: `Tests 76 passed`.

- [ ] **Step 6: Lint and commit**

Run: `npm run lint`
Expected: no output.

```bash
git add src/stats.js src/preflopContext.test.js
git commit -m "feat(stats): track per-hand net chips across all streets"
```

---

### Task 3: Bump the stats schema to v9

**Files:**
- Modify: `src/sessions.js:8-30` (version-log comment + `STATS_SCHEMA_VERSION`)
- Modify: `src/storage.test.js` (append a describe block)

**Interfaces:**
- Consumes: the v9 fields from Tasks 1–2.
- Produces: `STATS_SCHEMA_VERSION === 9`. Sessions holding a `rawLog` re-run `parseLog` + `analyseLog` on next `initSessions()` and gain the new fields automatically.

- [ ] **Step 1: Write the failing test**

Append to `src/storage.test.js`:

```js
describe('v9 migration', () => {
  it('re-derives preflop context for a stored session with a rawLog', async () => {
    await idbClear();
    // A v8 record whose stats predate the preflop-context fields, but which kept
    // its raw CSV — migrateRecords must re-analyse it up to v9.
    const csv = 'entry,at,order\n'
      + [
        'The player "Alice @ a" joined the game with a stack of 1000',
        'The player "Bob @ b" joined the game with a stack of 1000',
        '-- starting hand #1 (id: v9a)',
        'Player stacks: #1 "Alice @ a" (1000) | #2 "Bob @ b" (1000)',
        '"Bob @ b" is the dealer',
        '"Alice @ a" posts a small blind of 5',
        '"Bob @ b" posts a big blind of 10',
        '"Alice @ a" raises to 30',
        '"Bob @ b" folds',
        '"Alice @ a" collected 40 from pot',
        '-- ending hand #1 --',
      ].map((e, i) => `"${e}",2026-02-11T20:00:00.000Z,${i + 1}`).join('\n');

    await idbPut({
      id: 'legacy-v8',
      fileName: 'poker-02-11-2026',
      gameDate: '2026-02-11',
      uploadedAt: new Date().toISOString(),
      handCount: 1,
      playerNames: ['Alice', 'Bob'],
      viewerName: 'Alice',
      contentHash: 'v9hash',
      schemaVersion: 8,
      stats: { players: {}, handCount: 1 },
      rawLog: csv,
    });

    const records = await idbGetAll();
    expect(records[0].schemaVersion).toBe(8); // stored as v8

    // A fresh module instance is needed because initSessions() is memoised.
    const sessions = await import('./sessions.js?v9');
    await sessions.initSessions();
    const migrated = sessions.loadSessions().find(s => s.id === 'legacy-v8');
    expect(migrated.schemaVersion).toBe(9);
    const hand = migrated.stats.players.Alice.handsHistory[0];
    expect(hand.entry).toBe('raise');
    expect(hand.pos).toBe('SB');
    expect(hand.investedBb).toBe(3);
    expect(hand.netChipsThisHand).toBe(10); // collected 40, committed 30
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/storage.test.js -t "v9 migration"`
Expected: FAIL — `expected 8 to be 9` (the record is already at the current version, so `migrateRecords` skips it).

- [ ] **Step 3: Bump the version and log it**

In `src/sessions.js`, add a v9 line to the version-log comment (after the `v8` entry) and change the constant:

```js
//   v8: fix head-to-head symmetry — only record a result when exactly one of
//       the pair won; co-losers in multiway pots no longer record mutual losses.
//   v9: per-hand preflop context on handsHistory (pos, entry, investedBb,
//       sawFlop) plus netChipsThisHand; the redundant rangeHands array is gone
//       (the range grid now reads handsHistory).
```

```js
export const STATS_SCHEMA_VERSION = 9;
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/storage.test.js`
Expected: PASS — 4 tests.

Run: `npm test`
Expected: `Tests 77 passed`.

- [ ] **Step 5: Lint and commit**

Run: `npm run lint`
Expected: no output.

```bash
git add src/sessions.js src/storage.test.js
git commit -m "feat(sessions): bump stats schema to v9 for preflop context"
```

---

### Task 4: Pure filter + aggregation module

**Files:**
- Create: `src/rangeFilter.js`
- Create: `src/rangeFilter.test.js`

**Interfaces:**
- Consumes: the v9 `handsHistory` fields from Tasks 1–2.
- Produces, all named exports of `src/rangeFilter.js`:
  - `RANKS_DESC: string[]` — 13 ranks, `'A'`…`'2'` (note `'T'`, not `'10'`)
  - `ENTRY_KEYS: string[]`, `ENTRY_LABELS: Record<string,string>`, `POS_KEYS: string[]`, `OUTCOME_KEYS: string[]`, `OUTCOME_LABELS: Record<string,string>`
  - `INVESTED_BUCKETS: { key, label, max }[]`, `INVESTED_KEYS: string[]`
  - `COLOUR_MODES: { key, label, caption, kind }[]`
  - `DEFAULT_FILTERS: { entry: string[], pos: string[], invested: string[], outcome: string[], showdownOnly: boolean }`
  - `handKey(c1, c2) → string` e.g. `'AKs'`, `'AKo'`, `'AA'`
  - `investedBucket(investedBb: number|null) → string|null`
  - `filterRangeHands(handsHistory, filters) → hand[]`
  - `aggregateRange(hands) → { [handKey]: { count, raises, investedSum, investedN, netSum } }`
  - `cellValue(cell, mode) → number|null`

- [ ] **Step 1: Write the failing test**

Create `src/rangeFilter.test.js`:

```js
import { describe, it, expect } from 'vitest';
import {
  DEFAULT_FILTERS, ENTRY_KEYS, POS_KEYS, INVESTED_KEYS,
  handKey, investedBucket, filterRangeHands, aggregateRange, cellValue,
} from './rangeFilter.js';

const card = (rank, suit) => ({ rank, suit });
// Minimal v9-shaped hand-history entries.
const hand = (over = {}) => ({
  num: 1, c1: card('A', 's'), c2: card('K', 's'), won: false, wasShown: false,
  pos: 'BTN', entry: 'raise', investedBb: 3, sawFlop: true, netChipsThisHand: 0,
  ...over,
});

describe('handKey', () => {
  it('names pairs, suited and offsuit hands', () => {
    expect(handKey(card('A', 's'), card('A', 'h'))).toBe('AA');
    expect(handKey(card('A', 's'), card('K', 's'))).toBe('AKs');
    expect(handKey(card('K', 'd'), card('A', 's'))).toBe('AKo');
    expect(handKey(card('10', 's'), card('10', 'c'))).toBe('TT');
    expect(handKey(card('A', '?'), card('K', '?'))).toBe('AKo'); // unknown suits ≠ suited
  });
});

describe('investedBucket', () => {
  it('puts a big-blind check in the ≤1bb bucket', () => {
    expect(investedBucket(1)).toBe('0-1');
    expect(investedBucket(0)).toBe('0-1');
  });
  it('uses exclusive lower / inclusive upper bounds', () => {
    expect(investedBucket(1.5)).toBe('1-2');
    expect(investedBucket(2)).toBe('1-2');
    expect(investedBucket(4.9)).toBe('2-5');
    expect(investedBucket(10)).toBe('5-10');
    expect(investedBucket(10.1)).toBe('10+');
  });
  it('returns null when the big blind was unknown', () => {
    expect(investedBucket(null)).toBe(null);
  });
});

describe('filterRangeHands', () => {
  it('drops hands with unknown hole cards', () => {
    const hands = [hand(), hand({ c1: null, c2: null })];
    expect(filterRangeHands(hands, DEFAULT_FILTERS)).toHaveLength(1);
  });

  it('excludes preflop folds by default but keeps BB checks', () => {
    const hands = [hand({ entry: 'fold' }), hand({ entry: 'bb-check' })];
    const kept = filterRangeHands(hands, DEFAULT_FILTERS);
    expect(kept).toHaveLength(1);
    expect(kept[0].entry).toBe('bb-check');
  });

  it('includes folds once the fold box is ticked', () => {
    const hands = [hand({ entry: 'fold' })];
    const filters = { ...DEFAULT_FILTERS, entry: [...ENTRY_KEYS] };
    expect(filterRangeHands(hands, filters)).toHaveLength(1);
  });

  it('narrows by position', () => {
    const hands = [hand({ pos: 'BTN' }), hand({ pos: 'EP' })];
    const filters = { ...DEFAULT_FILTERS, pos: ['BTN'] };
    expect(filterRangeHands(hands, filters)).toHaveLength(1);
  });

  it('keeps null context while a group is untouched, drops it once narrowed', () => {
    const hands = [hand({ pos: null })];
    expect(filterRangeHands(hands, DEFAULT_FILTERS)).toHaveLength(1);
    const narrowed = { ...DEFAULT_FILTERS, pos: POS_KEYS.filter(k => k !== 'BTN') };
    expect(filterRangeHands(hands, narrowed)).toHaveLength(0);
  });

  it('narrows by invested bucket', () => {
    const hands = [hand({ investedBb: 1 }), hand({ investedBb: 12 })];
    const filters = { ...DEFAULT_FILTERS, invested: INVESTED_KEYS.filter(k => k === '10+') };
    expect(filterRangeHands(hands, filters)).toHaveLength(1);
    expect(filterRangeHands(hands, filters)[0].investedBb).toBe(12);
  });

  it('narrows by outcome and by showdown', () => {
    const hands = [hand({ won: true }), hand({ won: false, wasShown: true })];
    expect(filterRangeHands(hands, { ...DEFAULT_FILTERS, outcome: ['won'] })).toHaveLength(1);
    expect(filterRangeHands(hands, { ...DEFAULT_FILTERS, showdownOnly: true })).toHaveLength(1);
  });
});

describe('aggregateRange + cellValue', () => {
  const hands = [
    hand({ entry: 'raise', investedBb: 3, netChipsThisHand: 100 }),
    hand({ entry: '3bet', investedBb: 9, netChipsThisHand: -40 }),
    hand({ entry: 'limp', investedBb: 1, netChipsThisHand: -10 }),
    hand({ c1: card('7', 'd'), c2: card('2', 'c'), entry: 'bb-check', investedBb: 1, netChipsThisHand: 5 }),
  ];
  const cells = aggregateRange(hands);

  it('buckets hands by canonical hand key', () => {
    expect(cells.AKs.count).toBe(3);
    expect(cells['72o'].count).toBe(1);
  });

  it('computes each colour metric', () => {
    expect(cellValue(cells.AKs, 'count')).toBe(3);
    expect(cellValue(cells.AKs, 'raisePct')).toBeCloseTo(66.7, 1); // raise + 3bet of 3
    expect(cellValue(cells.AKs, 'avgBb')).toBeCloseTo(4.33, 2);
    expect(cellValue(cells.AKs, 'net')).toBe(50);
    expect(cellValue(cells['72o'], 'raisePct')).toBe(0);
  });

  it('returns null for an empty cell', () => {
    expect(cellValue(undefined, 'count')).toBe(null);
    expect(cellValue({ count: 0 }, 'net')).toBe(null);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/rangeFilter.test.js`
Expected: FAIL — `Failed to resolve import "./rangeFilter.js"`.

- [ ] **Step 3: Create `src/rangeFilter.js`**

```js
// Pure filtering + aggregation for the preflop range grid. Reads the v9 preflop
// context fields on handsHistory entries (pos / entry / investedBb /
// netChipsThisHand). No DOM, no React — unit tested in the Node environment.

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
    c.netSum += h.netChipsThisHand ?? 0;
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
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/rangeFilter.test.js`
Expected: PASS — 14 tests.

- [ ] **Step 5: Lint and commit**

Run: `npm run lint`
Expected: no output.

```bash
git add src/rangeFilter.js src/rangeFilter.test.js
git commit -m "feat(range): add pure filter + aggregation module for the range grid"
```

---

### Task 5: `RangeGrid` component with filter sidebar and colour modes

**Files:**
- Create: `src/components/RangeGrid.jsx`
- Modify: `src/components.test.jsx` (add imports + a describe block)

**Interfaces:**
- Consumes: every export of `src/rangeFilter.js` (Task 4).
- Produces: `export default function RangeGrid({ handsHistory })` — renders its own `<h3>` heading, filter sidebar, 169-cell grid, legend and count line. It owns all filter/colour state; the parent passes data only.

- [ ] **Step 1: Write the failing test**

In `src/components.test.jsx`, add the import beside the existing ones:

```js
import RangeGrid from './components/RangeGrid.jsx';
```

and append:

```js
describe('RangeGrid', () => {
  const card = (rank, suit) => ({ rank, suit });
  const hands = [
    { num: 1, c1: card('A', 's'), c2: card('A', 'h'), won: true, wasShown: true,
      pos: 'BTN', entry: 'raise', investedBb: 3, sawFlop: true, netChipsThisHand: 120 },
    { num: 2, c1: card('7', 'd'), c2: card('2', 'c'), won: false, wasShown: false,
      pos: 'BB', entry: 'bb-check', investedBb: 1, sawFlop: true, netChipsThisHand: -10 },
    { num: 3, c1: card('K', 's'), c2: card('Q', 's'), won: false, wasShown: false,
      pos: 'MP', entry: 'fold', investedBb: 0, sawFlop: false, netChipsThisHand: 0 },
  ];

  it('renders all 169 cells and excludes preflop folds by default', () => {
    const { container } = render(<RangeGrid handsHistory={hands} />);
    expect(container.querySelectorAll('.range-cell')).toHaveLength(169);
    expect(screen.getByText('2 of 3 hands')).toBeTruthy();
  });

  it('drops BB-check hands when that box is unticked', () => {
    render(<RangeGrid handsHistory={hands} />);
    fireEvent.click(screen.getByRole('button', { name: /BB check/ }));
    expect(screen.getByText('1 of 3 hands')).toBeTruthy();
  });

  it('brings folds back when the Folded box is ticked', () => {
    render(<RangeGrid handsHistory={hands} />);
    fireEvent.click(screen.getByRole('button', { name: /Folded/ }));
    expect(screen.getByText('3 of 3 hands')).toBeTruthy();
  });

  it('switches colour mode and updates the legend caption', () => {
    render(<RangeGrid handsHistory={hands} />);
    fireEvent.click(screen.getByRole('button', { name: 'Net' }));
    expect(screen.getByText('net chips')).toBeTruthy();
  });

  it('shows an empty state when nothing matches', () => {
    render(<RangeGrid handsHistory={hands} />);
    fireEvent.click(screen.getByRole('button', { name: /Raise$/ }));
    fireEvent.click(screen.getByRole('button', { name: /BB check/ }));
    expect(screen.getByText(/No hands match/)).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components.test.jsx`
Expected: FAIL — `Failed to resolve import "./components/RangeGrid.jsx"`.

- [ ] **Step 3: Create `src/components/RangeGrid.jsx`**

```jsx
import { useMemo, useState } from 'react';
import {
  RANKS_DESC, ENTRY_KEYS, ENTRY_LABELS, POS_KEYS, INVESTED_BUCKETS, INVESTED_KEYS,
  OUTCOME_KEYS, OUTCOME_LABELS, COLOUR_MODES, DEFAULT_FILTERS,
  filterRangeHands, aggregateRange, cellValue, handKey,
} from '../rangeFilter.js';

// Sequential magnitude ramp (blue → hot pink) — the app's existing range ramp,
// used for every unsigned metric so switching mode changes the numbers, not the
// visual language.
const RANGE_STOPS = [
  [30, 80, 220],   // 0: blue
  [70, 60, 200],   // 1
  [110, 50, 190],  // 2
  [145, 40, 180],  // 3
  [175, 35, 165],  // 4
  [200, 30, 150],  // 5
  [220, 28, 130],  // 6
  [235, 30, 110],  // 7
  [245, 30, 90],   // 8
  [255, 40, 100],  // 9: hot pink
];

// Net chips is signed, so it gets a diverging ramp instead: --lose ← neutral →
// --win, with the grid's empty-cell colour as the neutral midpoint (no hue at
// the middle). Steps are interpolated from that midpoint to each pole and
// validated against the app's dark surface (#1a1d27): each arm is monotonic in
// luminance (loss 1.35→5.23:1, win 1.58→8.81:1) and the poles separate at
// ΔE 10.0 under deuteranopia / 36.9 for normal vision. Do not eyeball-edit.
const NEUTRAL_CELL = '#1e2035';
const LOSS_STEPS = ['#4b2940', '#78324b', '#a53b57', '#d24462', '#ff4d6d'];
const WIN_STEPS = ['#18444c', '#126864', '#0c8c7b', '#06b093', '#00d4aa'];

function sequentialBg(value, max) {
  if (!value || !max) return NEUTRAL_CELL;
  if (max <= 10) {
    // Quantized: a distinct stop per whole step.
    const idx = Math.min(value, RANGE_STOPS.length) - 1;
    const [r, g, b] = RANGE_STOPS[Math.round(idx * (RANGE_STOPS.length - 1) / Math.max(max - 1, 1))];
    return `rgb(${r}, ${g}, ${b})`;
  }
  const t = Math.sqrt(value / max);
  const r = Math.round(30 + t * (255 - 30));
  const g = Math.round(80 + t * (40 - 80));
  const b = Math.round(220 + t * (100 - 220));
  return `rgb(${r}, ${g}, ${b})`;
}

function divergingBg(value, absMax) {
  if (!value || !absMax) return NEUTRAL_CELL;
  const steps = value < 0 ? LOSS_STEPS : WIN_STEPS;
  const t = Math.min(1, Math.sqrt(Math.abs(value) / absMax));
  return steps[Math.max(0, Math.min(steps.length - 1, Math.ceil(t * steps.length) - 1))];
}

function ChipGroup({ label, keys, labels, selected, onToggle }) {
  return (
    <div className="range-fgroup">
      <div className="range-flabel">{label}</div>
      <div className="range-chips">
        {keys.map(k => {
          const on = selected.includes(k);
          return (
            <button
              key={k}
              type="button"
              className={`range-chip${on ? ' on' : ''}`}
              aria-pressed={on}
              onClick={() => onToggle(k)}
            >
              <span className="range-box" aria-hidden="true" />{labels[k] || k}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function RangeGrid({ handsHistory = [] }) {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [mode, setMode] = useState('count');
  // Click a "times played" key to highlight only the hands played that many
  // times (and dim the rest); only meaningful in count mode.
  const [selectedCount, setSelectedCount] = useState(null);

  const toggle = (group, key) => setFilters(f => {
    const cur = f[group];
    return { ...f, [group]: cur.includes(key) ? cur.filter(k => k !== key) : [...cur, key] };
  });

  const known = useMemo(() => handsHistory.filter(h => h.c1 && h.c2), [handsHistory]);
  const hands = useMemo(() => filterRangeHands(known, filters), [known, filters]);
  const cells = useMemo(() => aggregateRange(hands), [hands]);

  const modeSpec = COLOUR_MODES.find(m => m.key === mode) || COLOUR_MODES[0];
  const isDiverging = modeSpec.kind === 'diverging';
  const counts = Object.values(cells).map(c => c.count);
  const maxCount = Math.max(1, ...counts);
  const values = Object.values(cells).map(c => cellValue(c, mode)).filter(v => v != null);
  const max = values.length ? Math.max(...values) : 1;
  const absMax = values.length ? Math.max(...values.map(v => Math.abs(v))) : 1;
  const isDefault = JSON.stringify(filters) === JSON.stringify(DEFAULT_FILTERS);

  const reset = () => { setFilters(DEFAULT_FILTERS); setSelectedCount(null); };
  const changeMode = (key) => { setMode(key); setSelectedCount(null); };

  // Every metric for one cell, so switching colour mode is never the only way to
  // read a number.
  const cellTitle = (label, cell) => {
    if (!cell) return `${label}: no hands`;
    const avg = cellValue(cell, 'avgBb');
    return [
      `${label}: ${cell.count} hand${cell.count !== 1 ? 's' : ''}`,
      `${cellValue(cell, 'raisePct')}% raised/3-bet`,
      avg == null ? 'bb unknown' : `${avg} bb avg preflop`,
      `net ${cell.netSum >= 0 ? '+' : ''}${cell.netSum.toLocaleString()}`,
    ].join(' · ');
  };

  return (
    <div className="chart-card chart-card-x2">
      <h3 style={{ margin: '0 0 8px' }}>Preflop Range Grid</h3>
      <div className="range-panel">
        <div className="range-side">
          <div className="range-fgroup">
            <div className="range-flabel">Colour by</div>
            <div className="range-seg">
              {COLOUR_MODES.map(m => (
                <button
                  key={m.key}
                  type="button"
                  className={mode === m.key ? 'on' : ''}
                  aria-pressed={mode === m.key}
                  onClick={() => changeMode(m.key)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <ChipGroup
            label="Entered pot" keys={ENTRY_KEYS} labels={ENTRY_LABELS}
            selected={filters.entry} onToggle={(k) => toggle('entry', k)}
          />
          <ChipGroup
            label="Position" keys={POS_KEYS} labels={{}}
            selected={filters.pos} onToggle={(k) => toggle('pos', k)}
          />
          <ChipGroup
            label="Invested" keys={INVESTED_KEYS}
            labels={Object.fromEntries(INVESTED_BUCKETS.map(b => [b.key, b.label]))}
            selected={filters.invested} onToggle={(k) => toggle('invested', k)}
          />
          <ChipGroup
            label="Outcome" keys={OUTCOME_KEYS} labels={OUTCOME_LABELS}
            selected={filters.outcome} onToggle={(k) => toggle('outcome', k)}
          />
          <div className="range-fgroup" style={{ marginBottom: 0 }}>
            <button
              type="button"
              className={`range-chip${filters.showdownOnly ? ' on' : ''}`}
              aria-pressed={filters.showdownOnly}
              onClick={() => setFilters(f => ({ ...f, showdownOnly: !f.showdownOnly }))}
            >
              <span className="range-box" aria-hidden="true" />Showdown only
            </button>
          </div>
        </div>

        <div className="range-main">
          <div className="range-count">
            {hands.length} of {known.length} hands
            {!isDefault && (
              <button type="button" className="range-reset" onClick={reset}>Reset</button>
            )}
          </div>

          {hands.length === 0 ? (
            <div className="range-empty">No hands match these filters.</div>
          ) : (
            <div className="range-grid-wrap">
              <div className="range-grid">
                {RANKS_DESC.map((rowR, i) => RANKS_DESC.map((colR, j) => {
                  const label = i === j ? rowR + rowR : i < j ? rowR + colR + 's' : colR + rowR + 'o';
                  const cell = cells[label];
                  const count = cell?.count || 0;
                  const value = cellValue(cell, mode);
                  const selecting = mode === 'count' && selectedCount != null;
                  const isMatch = selecting && count === selectedCount;
                  let opacity = count > 0 ? 0.35 + 0.65 * Math.sqrt(count / maxCount) : undefined;
                  if (selecting && !isMatch) opacity = (opacity ?? 1) * 0.15;
                  else if (isMatch) opacity = count > 0 ? Math.max(opacity, 0.92) : 0.85;
                  const background = value == null
                    ? NEUTRAL_CELL
                    : isDiverging ? divergingBg(value, absMax) : sequentialBg(value, max);
                  return (
                    <div
                      key={label}
                      title={cellTitle(label, cell)}
                      className={`range-cell${count > 0 ? ' played' : ''}${isMatch ? ' rc-match' : ''}`}
                      style={{ background, opacity }}
                    >
                      {label}
                    </div>
                  );
                }))}
              </div>

              <div className="range-legend">
                {isDiverging ? (
                  <div className="range-legend-bar">
                    <span className="range-legend-label">−{absMax.toLocaleString()}</span>
                    {[...LOSS_STEPS].reverse().map(c => (
                      <div key={c} className="range-swatch" style={{ background: c }} />
                    ))}
                    <div className="range-swatch" style={{ background: NEUTRAL_CELL }} />
                    {WIN_STEPS.map(c => (
                      <div key={c} className="range-swatch" style={{ background: c }} />
                    ))}
                    <span className="range-legend-label">+{absMax.toLocaleString()}</span>
                    <span className="range-legend-caption">{modeSpec.caption}</span>
                  </div>
                ) : mode === 'count' && max <= 10 ? (
                  <div className="range-legend-steps">
                    {Array.from({ length: max + 1 }, (_, n) => (
                      <div
                        key={n}
                        className={`range-step clickable${selectedCount === n ? ' selected' : ''}`}
                        onClick={() => setSelectedCount(prev => (prev === n ? null : n))}
                        role="button" tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedCount(prev => (prev === n ? null : n));
                          }
                        }}
                        title={`Highlight hands played ${n} time${n !== 1 ? 's' : ''}`}
                      >
                        <div className="range-swatch" style={{ background: n === 0 ? NEUTRAL_CELL : sequentialBg(n, max) }} />
                        <span>{n}</span>
                      </div>
                    ))}
                    <span className="range-legend-caption">{modeSpec.caption}</span>
                  </div>
                ) : (
                  <div className="range-legend-bar">
                    <span className="range-legend-label">0</span>
                    <div className="range-legend-gradient" />
                    <span className="range-legend-label">{max.toLocaleString()}</span>
                    <span className="range-legend-caption">{modeSpec.caption}</span>
                  </div>
                )}
                <p className="range-legend-help">
                  {mode === 'count' && max <= 10 && <>Click a count to highlight those hands · </>}
                  Suited upper-right · pairs diagonal · offsuit lower-left · hover a cell for every metric
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/components.test.jsx`
Expected: PASS — 10 tests (5 existing + 5 new). On Node 20.12.1 the `ERR_REQUIRE_ESM` error line appears alongside the passes.

- [ ] **Step 5: Lint and commit**

Run: `npm run lint`
Expected: no output.

```bash
git add src/components/RangeGrid.jsx src/components.test.jsx
git commit -m "feat(range): extract RangeGrid with filter sidebar and colour modes"
```

---

### Task 6: Wire it into PlayerDetail and style it

**Files:**
- Modify: `src/components/PlayerDetail.jsx` — delete lines 11, 301–409 (`RANKS_DESC`, `handKey`, `RANGE_STOPS`, `cellBg`, inline `RangeGrid`), line 849 (`hasRange`), lines 1102–1107 (the card); add an import
- Modify: `src/index.css` — add `.chart-card-x2` and the `.range-*` sidebar styles

**Interfaces:**
- Consumes: `RangeGrid` from Task 5 (renders its own `.chart-card`).
- Produces: no new exports. `PlayerDetail` passes `handsHistory` only.

- [ ] **Step 1: Delete the inline grid from `PlayerDetail.jsx`**

Delete line 11 entirely (`const RANKS_DESC = [...]` — only the removed code used it):

```js
const RANKS_DESC = ['A','K','Q','J','T','9','8','7','6','5','4','3','2'];
```

Delete the whole block from the `// ── Range grid ──` banner through the closing brace of the inline `RangeGrid` component (currently lines 301–409), i.e. `handKey`, `RANGE_STOPS`, `cellBg` and `function RangeGrid({ rangeHands }) { … }`.

- [ ] **Step 2: Add the import**

Beside the existing component imports at the top of `src/components/PlayerDetail.jsx`:

```js
import CoachingReport from './CoachingReport.jsx';
import HandReplayer from './HandReplayer.jsx';
import RangeGrid from './RangeGrid.jsx';
```

- [ ] **Step 3: Swap the render site**

Replace line 849:

```js
  const hasRange = (p.rangeHands || []).length > 0;
```

with:

```js
  const hasRange = handsHistory.some(h => h.c1 && h.c2);
```

`handsHistory` is already declared above it (currently line 852 — move the `const handsHistory = p.handsHistory || [];` line above `hasRange` so the reference is initialised first).

Replace the card block (currently lines 1102–1107):

```jsx
        {/* Preflop range grid (independent card now — used to share a toggle with the pie) */}
        {hasRange && (
          <div className="chart-card">
            <h3 style={{ margin: '0 0 8px' }}>Preflop Range Grid</h3>
            <RangeGrid rangeHands={p.rangeHands || []} />
          </div>
        )}
```

with:

```jsx
        {/* Preflop range grid — double-wide; renders its own card + heading. */}
        {hasRange && <RangeGrid handsHistory={handsHistory} />}
```

- [ ] **Step 4: Add the CSS**

Append to the `/* ── Charts section ── */` block in `src/index.css`, directly after the `.chart-card-wide .quadrant-chart` rule (currently line 260):

```css
/* Double-wide card: only once `auto-fill` actually yields ≥2 columns, otherwise
   `span 2` invents an implicit column and overflows the page. */
@media (min-width: 900px) {
  .chart-card-x2 { grid-column: span 2; }
  .chart-card-x2 .range-grid,
  .chart-card-x2 .range-legend { max-width: 560px; }
}
```

Append to the end of the `/* ── Preflop Range Grid ── */` section in `src/index.css`:

```css
/* Filter sidebar */
.range-panel {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}
.range-side {
  flex: 0 0 168px;
  border-right: 1px solid var(--border);
  padding-right: 14px;
}
.range-main { flex: 1; min-width: 0; }
.range-fgroup { margin-bottom: 12px; }
.range-flabel {
  font-size: 0.62rem;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: var(--muted);
  font-weight: 700;
  margin-bottom: 5px;
}
.range-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.range-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.68rem;
  font-family: inherit;
  padding: 3px 8px;
  border-radius: 99px;
  border: 1px solid var(--border);
  background: var(--surface2);
  color: var(--muted);
  cursor: pointer;
}
.range-chip:hover { border-color: var(--accent); }
.range-chip .range-box {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  border: 1px solid #4a4f80;
}
.range-chip.on {
  background: #2a2b52;
  border-color: var(--accent);
  color: var(--text);
}
.range-chip.on .range-box { background: var(--accent); border-color: var(--accent); }
.range-seg {
  display: inline-flex;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
}
.range-seg button {
  padding: 3px 9px;
  font-size: 0.68rem;
  font-family: inherit;
  color: var(--muted);
  background: none;
  border: 0;
  border-right: 1px solid var(--border);
  cursor: pointer;
}
.range-seg button:last-child { border-right: 0; }
.range-seg button.on { background: var(--accent); color: #fff; font-weight: 700; }
.range-count { font-size: 0.7rem; color: var(--muted); margin-bottom: 10px; }
.range-reset {
  background: none;
  border: 0;
  color: var(--accent);
  font-size: 0.7rem;
  font-family: inherit;
  cursor: pointer;
  padding: 0 0 0 6px;
}
.range-empty {
  padding: 32px 8px;
  text-align: center;
  color: var(--muted);
  font-size: 0.8rem;
}
@media (max-width: 899px) {
  .range-panel { flex-direction: column; }
  .range-side {
    flex: 1 1 auto;
    width: 100%;
    border-right: 0;
    border-bottom: 1px solid var(--border);
    padding-right: 0;
    padding-bottom: 12px;
  }
}
```

- [ ] **Step 5: Run the full suite**

Run: `npm test`
Expected: `Tests 91 passed`.

- [ ] **Step 6: Verify in the fixture dashboard**

Run: `npm run dev:fixtures`
Open `/fixtures.html`, pick the `6MAX` tab, scroll to Player Deep Dive → Preflop Range Grid. Confirm: the card spans two columns beside Player Profile and Hand Categories; the sidebar shows five groups; unticking `BB check` lowers the `N of M hands` count; `Net` switches the legend to the red↔teal diverging bar. Narrow the window below 900px and confirm the sidebar stacks above the grid with no horizontal page scroll.

- [ ] **Step 7: Lint and commit**

Run: `npm run lint`
Expected: no output.

```bash
git add src/components/PlayerDetail.jsx src/index.css
git commit -m "feat(range): render the double-wide filterable range grid in the deep dive"
```

---

### Task 7: Delete `rangeHands` and update the docs

**Files:**
- Modify: `src/stats.js` — remove the `rangeHands: []` initialiser and both push sites
- Modify: `src/sessions.js` — remove `rangeHands` from the merge initialiser and the concat
- Modify: `README.md:503` — drop `rangeHands` from the player-entry array list
- Modify: `CLAUDE.md` — note the v9 fields in the stats.js section

**Interfaces:**
- Consumes: Task 6 (nothing reads `rangeHands` any more).
- Produces: no exports change. `stats.players[*].rangeHands` no longer exists.

- [ ] **Step 1: Verify nothing still reads it**

Run: `npx grep -rn "rangeHands" src/ || rg -n "rangeHands" src/`
Expected: only the five definition/merge sites — `src/stats.js` (initialiser + 2 pushes) and `src/sessions.js` (initialiser + concat). No component hits.

- [ ] **Step 2: Remove from `src/stats.js`**

In `getPlayer`, delete these two lines (currently `src/stats.js:156-157`):

```js
        // preflop range tracking (all observed hole cards)
        rangeHands: [],
```

In the showdown-cards block, delete (currently line 286):

```js
        p.rangeHands.push({ c1, c2 });
```

In the viewer-cards block, delete (currently line 311):

```js
          p.rangeHands.push({ c1, c2 });
```

- [ ] **Step 3: Remove from `src/sessions.js`**

In the merged-player initialiser, delete (currently line 311):

```js
          rangeHands: [],
```

And delete the concat (currently line 337):

```js
      p.rangeHands    = p.rangeHands.concat(sp.rangeHands || []);
```

- [ ] **Step 4: Run the full suite**

Run: `npm test`
Expected: `Tests 91 passed` — unchanged. Nothing asserted on `rangeHands`.

- [ ] **Step 5: Update the docs**

In `README.md`, in the "Each player entry inside `stats.players` contains" list, change the Arrays bullet (line 503) to:

```markdown
- Arrays: `shownHands`, `handCategories`, `handsHistory`, `badBeats`, `suckOuts`
```

and add beneath it:

```markdown
Each `handsHistory` entry also carries the preflop context the range grid filters on: `pos` (BTN/SB/BB/LP/MP/EP), `entry` (`raise`/`3bet`/`limp`/`call-raise`/`bb-check`/`fold`/`unknown`), `investedBb`, `sawFlop` and `netChipsThisHand`.
```

In `CLAUDE.md`, in the `stats.js` bullet list, append:

```markdown
- Each `handsHistory` entry carries preflop context (`pos`, `entry`, `investedBb`, `sawFlop`, `netChipsThisHand`) added in v9; `src/rangeFilter.js` is the pure filter/aggregation layer the range grid reads, and there is no `rangeHands` array any more (it duplicated `handsHistory`).
```

- [ ] **Step 6: Verify a real session self-heals**

Run: `npm run dev`
Open the app with existing saved sessions. Confirm no "outdated sessions" banner appears (v3+ sessions re-derive from `rawLog`), the Range Grid renders, and the browser console is clean.

- [ ] **Step 7: Lint and commit**

Run: `npm run lint`
Expected: no output.

```bash
git add src/stats.js src/sessions.js README.md CLAUDE.md
git commit -m "refactor(stats): drop rangeHands now that handsHistory backs the grid"
```

---

## Self-Review

**Spec coverage** — every decision from the brainstorm maps to a task:

| Decision | Task |
|---|---|
| Default view = "didn't fold preflop" (saw flop **or** won preflop) | 4 (`DEFAULT_FILTERS` omits `fold`); `sawFlop` recorded but not used as the gate, so hands won preflop stay in |
| BB free-checks visible as their own bucket | 1 (`entry: 'bb-check'`), 4/5 (its own chip) |
| Filter group: how I entered | 1, 4, 5 |
| Filter group: position | 1, 4, 5 |
| Filter group: preflop investment in bb | 1, 4, 5 |
| Filter group: outcome (+ showdown only) | 4, 5 |
| Colour-by selector, 4 modes | 4 (`COLOUR_MODES`, `cellValue`), 5 (ramps + legends) |
| Net chips mode included in v9 | 2, 5 |
| Consolidate onto `handsHistory`, delete `rangeHands` | 1, 2, 7 |
| Sidebar layout (option B), double-wide card | 5, 6 |
| Sticky filters across player tabs | 5 — state lives in `RangeGrid`, which `Dashboard` keeps mounted across player-tab switches |
| Live "N of M hands" + Reset | 5 |
| Low-sample cells stay dimmed; tooltip shows every metric | 5 (`opacity` by count, `cellTitle`) |
| Diverging scale for the signed metric | 5 (validated hexes) |

**Type consistency** — `handKey`, `investedBucket`, `filterRangeHands`, `aggregateRange`, `cellValue`, `DEFAULT_FILTERS`, `ENTRY_KEYS`, `ENTRY_LABELS`, `POS_KEYS`, `INVESTED_BUCKETS`, `INVESTED_KEYS`, `OUTCOME_KEYS`, `OUTCOME_LABELS`, `COLOUR_MODES`, `RANKS_DESC` are defined in Task 4 and consumed under those exact names in Task 5. Field names `pos` / `entry` / `investedBb` / `sawFlop` / `netChipsThisHand` are identical across Tasks 1, 2, 4, 5 and the tests. `sequentialBg` replaces the old `cellBg` name and is referenced only inside `RangeGrid.jsx`.

**Known limitations** (deliberate, documented rather than fixed):
- An all-in call for less than the amount named in the log line counts at the named amount, so `investedBb` / `netChipsThisHand` can overstate a short all-in. PokerNow logs the called-to amount; correcting it would need stack tracking per player per hand.
- `positionsFor` derives position from seat order + the dealer line, not from who actually posted the blinds, so a table with a sitting-out seat can label positions one seat off. Pre-existing behaviour, unchanged here.
- Hands with `entry: 'unknown'` (dealt in, never acted) are hidden in the default view because the Entered group is narrowed by default. Rare; visible again by ticking `Folded`.
