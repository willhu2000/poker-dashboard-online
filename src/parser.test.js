import { describe, it, expect } from 'vitest';
import {
  normaliseCard, classifyHand, hashContent, toLocalDateStr, formatSessionName, extractName,
} from './parser.js';

const c = (s) => ({ rank: s.slice(0, -1), suit: s.slice(-1) });

describe('normaliseCard', () => {
  it('parses Unicode suit symbols', () => {
    expect(normaliseCard('A♠')).toEqual({ rank: 'A', suit: 's' });
    expect(normaliseCard('10♥')).toEqual({ rank: '10', suit: 'h' });
    expect(normaliseCard('Q♦')).toEqual({ rank: 'Q', suit: 'd' });
    expect(normaliseCard('J♣')).toEqual({ rank: 'J', suit: 'c' });
  });

  it('returns null for empty/invalid input', () => {
    expect(normaliseCard('')).toBeNull();
    expect(normaliseCard('xyz')).toBeNull();
  });
});

describe('classifyHand', () => {
  it('classifies premium aces and big slick', () => {
    expect(classifyHand(c('As'), c('Ah'))).toBe('Premium Pair (AA/KK)');
    expect(classifyHand(c('As'), c('Ks'))).toBe('Premium (AKs)');
    expect(classifyHand(c('As'), c('Kh'))).toBe('Premium (AKo)');
  });

  it('classifies trash', () => {
    expect(classifyHand(c('7s'), c('2h'))).toBe('Speculative / Trash');
  });

  // A label that names its ranks must hold exactly those hands. The thresholds
  // were once a rank off (KK was a "Strong Pair (QQ/JJ)", AJ a "Medium Ace"),
  // so every pair and every ace is spelled out here against its label.
  const SUITS = ['s', 'h', 'd', 'c'];
  const card = (rank, suit) => ({ rank, suit });

  it.each([
    ['A', 'Premium Pair (AA/KK)'],
    ['K', 'Premium Pair (AA/KK)'],
    ['Q', 'Strong Pair (QQ/JJ)'],
    ['J', 'Strong Pair (QQ/JJ)'],
    ['10', 'Medium Pair (TT-88)'],
    ['9', 'Medium Pair (TT-88)'],
    ['8', 'Medium Pair (TT-88)'],
    ['7', 'Small Pair (77-55)'],
    ['6', 'Small Pair (77-55)'],
    ['5', 'Small Pair (77-55)'],
    ['4', 'Micro Pair (44-22)'],
    ['3', 'Micro Pair (44-22)'],
    ['2', 'Micro Pair (44-22)'],
  ])('a pair of %ss is a %s', (rank, label) => {
    for (const a of SUITS) {
      for (const b of SUITS) {
        if (a !== b) expect(classifyHand(card(rank, a), card(rank, b))).toBe(label);
      }
    }
  });

  it.each([
    ['K', 'Premium (AKs)', 'Premium (AKo)'],
    ['Q', 'Strong Ace (AQs/AJs)', 'Strong Ace (AQo/AJo)'],
    ['J', 'Strong Ace (AQs/AJs)', 'Strong Ace (AQo/AJo)'],
    ['10', 'Medium Ace suited', 'Medium Ace offsuit'],
    ['9', 'Medium Ace suited', 'Medium Ace offsuit'],
    ['8', 'Weak Ace suited', 'Weak Ace offsuit'],
    ['7', 'Weak Ace suited', 'Weak Ace offsuit'],
    ['6', 'Weak Ace suited', 'Weak Ace offsuit'],
    ['5', 'Weak Ace suited', 'Weak Ace offsuit'],
    ['4', 'Weak Ace suited', 'Weak Ace offsuit'],
    ['3', 'Weak Ace suited', 'Weak Ace offsuit'],
    ['2', 'Weak Ace suited', 'Weak Ace offsuit'],
  ])('ace-%s is %s when suited and %s when not', (kicker, suitedLabel, offsuitLabel) => {
    for (const a of SUITS) {
      for (const b of SUITS) {
        const label = a === b ? suitedLabel : offsuitLabel;
        // Either card can come first.
        expect(classifyHand(card('A', a), card(kicker, b))).toBe(label);
        expect(classifyHand(card(kicker, b), card('A', a))).toBe(label);
      }
    }
  });

  // All 169 starting hands, grouped by the label they get: 'AA', 'AKs', 'AKo', …
  // listed from the highest ranks down.
  function handsByLabel() {
    const ranks = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
    const short = (rank) => (rank === '10' ? 'T' : rank);
    const groups = {};
    const add = (name, c1, c2) => (groups[classifyHand(c1, c2)] ||= []).push(name);
    ranks.forEach((hi, i) => {
      add(short(hi) + short(hi), card(hi, 's'), card(hi, 'h'));
      for (const lo of ranks.slice(i + 1)) {
        add(`${short(hi)}${short(lo)}s`, card(hi, 's'), card(lo, 's'));
        add(`${short(hi)}${short(lo)}o`, card(hi, 's'), card(lo, 'h'));
      }
    });
    return groups;
  }

  it('gives each rank-named bucket exactly the hands on its label, and no others', () => {
    const groups = handsByLabel();
    expect(groups['Premium Pair (AA/KK)']).toEqual(['AA', 'KK']);
    expect(groups['Strong Pair (QQ/JJ)']).toEqual(['QQ', 'JJ']);
    expect(groups['Medium Pair (TT-88)']).toEqual(['TT', '99', '88']);
    expect(groups['Small Pair (77-55)']).toEqual(['77', '66', '55']);
    expect(groups['Micro Pair (44-22)']).toEqual(['44', '33', '22']);
    expect(groups['Premium (AKs)']).toEqual(['AKs']);
    expect(groups['Premium (AKo)']).toEqual(['AKo']);
    expect(groups['Strong Ace (AQs/AJs)']).toEqual(['AQs', 'AJs']);
    expect(groups['Strong Ace (AQo/AJo)']).toEqual(['AQo', 'AJo']);
  });

  it('leaves the buckets that name no ranks as they were', () => {
    // Pinned as found, not as a statement of what they should be: the only
    // change here is ace-jack leaving the medium aces for the strong ones.
    const groups = handsByLabel();
    expect(groups['Medium Ace suited']).toEqual(['ATs', 'A9s']);
    expect(groups['Medium Ace offsuit']).toEqual(['ATo', 'A9o']);
    expect(groups['Weak Ace suited']).toEqual(['A8s', 'A7s', 'A6s', 'A5s', 'A4s', 'A3s', 'A2s']);
    expect(groups['Weak Ace offsuit']).toEqual(['A8o', 'A7o', 'A6o', 'A5o', 'A4o', 'A3o', 'A2o']);
    expect(groups['Broadway suited']).toEqual(['KQs', 'KJs', 'QJs', 'QTs']);
    expect(groups['Broadway offsuit']).toEqual(['KQo', 'KJo', 'QJo', 'QTo']);
    expect(groups['Suited Connector']).toEqual(['JTs', 'J9s', 'T9s', 'T8s', '98s', '97s', '87s', '86s', '76s']);
    expect(groups['One-Gap Connector']).toEqual(['JTo', 'T9o', '98o', '87o']);
    // Everything else — 111 of the 169 — is the catch-all.
    expect(groups['Speculative / Trash']).toHaveLength(111);
    expect(Object.keys(groups)).toHaveLength(18);
    expect(Object.values(groups).flat()).toHaveLength(169);
  });
});

describe('extractName', () => {
  it('strips the "@ tag" suffix', () => {
    expect(extractName('Alice @ aB3xZ')).toBe('Alice');
    expect(extractName('Bob')).toBe('Bob');
    expect(extractName('Cam @ -CWFnEN9Li')).toBe('Cam'); // ids are url-safe base64, may start with "-"
  });
});

describe('hashContent', () => {
  it('is deterministic and 8 hex chars', () => {
    const h = hashContent('hello world');
    expect(h).toBe(hashContent('hello world'));
    expect(h).toMatch(/^[0-9a-f]{8}$/);
  });

  it('differs for different content', () => {
    expect(hashContent('a')).not.toBe(hashContent('b'));
  });
});

describe('toLocalDateStr', () => {
  it('formats using local calendar fields (no UTC shift)', () => {
    // Built from local fields, so this is timezone-independent.
    expect(toLocalDateStr(new Date(2026, 4, 13, 22, 30))).toBe('2026-05-13');
    expect(toLocalDateStr(new Date(2026, 0, 1))).toBe('2026-01-01');
  });
});

describe('formatSessionName', () => {
  it('builds poker-MM-DD-YYYY from local fields', () => {
    expect(formatSessionName(new Date(2026, 4, 13))).toBe('poker-05-13-2026');
  });
});
