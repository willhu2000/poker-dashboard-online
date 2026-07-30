import { describe, it, expect } from 'vitest';
import { analyseLog } from './stats.js';
import { PREFLOP_CONTEXT_HAND, SITOUT_HAND, POSITIONS_HAND, SIDE_POT_HAND, HEADSUP_HAND } from './testFixtures.js';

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

describe('positions — heads up', () => {
  const { players } = analyseLog(HEADSUP_HAND);

  it('labels the dealer BTN and the other player BB, never SB', () => {
    expect(handOf(players, 'Alice', 1).pos).toBe('BTN'); // dealer = small blind
    expect(handOf(players, 'Bob', 1).pos).toBe('BB');
  });

  it('keeps posStats consistent with those labels', () => {
    expect(players.Alice.posStats.BTN.h).toBe(1);
    expect(players.Alice.posStats.SB.h).toBe(0); // SB never applies two-handed
    expect(players.Bob.posStats.BB.h).toBe(1);
    expect(players.Bob.posStats.BTN.h).toBe(0);
  });
});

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
