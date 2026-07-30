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
