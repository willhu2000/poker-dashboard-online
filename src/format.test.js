import { describe, it, expect } from 'vitest';
import {
  fmtChips, fmtNet, netClass, fmtPct, fmtAF, fmtDec, fmtCompact,
  fmtDateLong, fmtDateShort, fmtDate, parseLocalDate, spansYears, plural, inkOn, overtakenStreet,
} from './format.js';
import { PLAYER_COLORS } from './colors.js';

const MINUS = '−';

describe('fmtChips', () => {
  it('adds thousands separators and rounds to whole chips', () => {
    expect(fmtChips(12035)).toBe('12,035');
    expect(fmtChips(0)).toBe('0');
    expect(fmtChips(999)).toBe('999');
    expect(fmtChips(1234567.6)).toBe('1,234,568');
  });

  it('uses a true minus sign for negative amounts', () => {
    expect(fmtChips(-3210)).toBe(`${MINUS}3,210`);
  });

  it('shows an em dash when there is no value', () => {
    expect(fmtChips(null)).toBe('—');
    expect(fmtChips(undefined)).toBe('—');
    expect(fmtChips(NaN)).toBe('—');
    expect(fmtChips('12')).toBe('—');
  });
});

describe('fmtNet / netClass', () => {
  it('always signs a result', () => {
    expect(fmtNet(48130)).toBe('+48,130');
    expect(fmtNet(-3210)).toBe(`${MINUS}3,210`);
    expect(fmtNet(0)).toBe('0');
  });

  it('never prints a hyphen-minus or a signed zero', () => {
    expect(fmtNet(-23080)).not.toContain('-');
    expect(fmtNet(-0.2)).toBe('0');
    expect(fmtNet(0.2)).toBe('0');
  });

  it('handles missing values', () => {
    expect(fmtNet(null)).toBe('—');
    expect(netClass(null)).toBe('even');
  });

  it('classifies the same way it signs', () => {
    expect(netClass(48130)).toBe('pos');
    expect(netClass(-3210)).toBe('neg');
    expect(netClass(0)).toBe('even');
    expect(netClass(-0.2)).toBe('even');
  });
});

describe('fmtPct', () => {
  it('keeps one decimal by default so columns align', () => {
    expect(fmtPct(61.6)).toBe('61.6%');
    expect(fmtPct(10)).toBe('10.0%');
    expect(fmtPct(0)).toBe('0.0%');
  });

  it('takes a precision for use in sentences', () => {
    expect(fmtPct(61.6, 0)).toBe('62%');
    expect(fmtPct(33.333, 2)).toBe('33.33%');
  });

  it('handles negatives and missing values', () => {
    expect(fmtPct(-4.25)).toBe(`${MINUS}4.3%`);
    expect(fmtPct(-0.04)).toBe('0.0%');
    expect(fmtPct(null)).toBe('—');
  });
});

describe('fmtAF', () => {
  it('shows two decimals', () => {
    expect(fmtAF(0.62)).toBe('0.62');
    expect(fmtAF(2.5)).toBe('2.50');
    expect(fmtAF(0)).toBe('0.00');
  });

  it('renders the 99 sentinel as infinity', () => {
    expect(fmtAF(99)).toBe('∞');
  });

  it('handles missing values', () => {
    expect(fmtAF(undefined)).toBe('—');
  });
});

describe('fmtDec', () => {
  it('formats a ratio without a sign unless asked', () => {
    expect(fmtDec(107)).toBe('107.0');
    expect(fmtDec(1234.56, 1)).toBe('1,234.6');
    expect(fmtDec(3.14159, 2)).toBe('3.14');
  });

  it('signs results on request', () => {
    expect(fmtDec(107, 1, true)).toBe('+107.0');
    expect(fmtDec(-12.34, 1, true)).toBe(`${MINUS}12.3`);
    expect(fmtDec(0, 1, true)).toBe('0.0');
  });

  it('always marks a negative, signed or not', () => {
    expect(fmtDec(-12.34)).toBe(`${MINUS}12.3`);
    expect(fmtDec(null)).toBe('—');
  });
});

describe('fmtCompact', () => {
  it('abbreviates thousands and millions', () => {
    expect(fmtCompact(25000)).toBe('25K');
    expect(fmtCompact(-1200)).toBe(`${MINUS}1.2K`);
    expect(fmtCompact(3400000)).toBe('3.4M');
    expect(fmtCompact(950)).toBe('950');
    expect(fmtCompact(0)).toBe('0');
  });

  it('does not print 1000 or 1000K at the rounding boundaries', () => {
    expect(fmtCompact(999.6)).toBe('1K');
    expect(fmtCompact(999960)).toBe('1M');
  });

  it('can sign ticks on a net axis', () => {
    expect(fmtCompact(50000, true)).toBe('+50K');
    expect(fmtCompact(-25000, true)).toBe(`${MINUS}25K`);
    expect(fmtCompact(0, true)).toBe('0');
  });

  it('handles missing values', () => {
    expect(fmtCompact(null)).toBe('—');
  });
});

describe('dates', () => {
  it('formats a stored date as a human title', () => {
    expect(fmtDateLong('2026-01-09')).toBe('Fri, Jan 9, 2026');
    expect(fmtDateLong('2026-02-27')).toBe('Fri, Feb 27, 2026');
    expect(fmtDateShort('2026-01-09')).toBe('Jan 9');
  });

  it('parses the calendar date locally, never as UTC midnight', () => {
    // new Date('2026-05-13') is UTC midnight — the previous evening in the
    // Americas. Whatever zone the tests run in, the local fields must match.
    const d = parseLocalDate('2026-05-13');
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 4, 13]);
    expect(d.getHours()).toBe(0);
    expect(fmtDateLong('2026-05-13')).toBe('Wed, May 13, 2026');
  });

  it('accepts the date part of an ISO timestamp and Date objects', () => {
    expect(fmtDateShort('2026-03-04T23:30:00.000Z')).toBe('Mar 4');
    expect(fmtDateLong(new Date(2026, 11, 25))).toBe('Fri, Dec 25, 2026');
  });

  it('returns an em dash for anything that is not a real date', () => {
    for (const bad of [null, undefined, '', 'poker-01-09-2026', '2026-02-31', '2026-13-01', new Date('nope'), 42]) {
      expect(fmtDateLong(bad)).toBe('—');
      expect(fmtDateShort(bad)).toBe('—');
    }
    expect(parseLocalDate('2026-02-31')).toBeNull();
  });

  it('adds the year to a short date only when asked', () => {
    expect(fmtDateShort('2026-01-09', { year: true })).toBe('Jan 9, 2026');
    expect(fmtDateShort('2027-01-09', { year: true })).toBe('Jan 9, 2027');
    expect(fmtDateShort('2026-01-09', { year: false })).toBe('Jan 9');
    expect(fmtDateShort('2026-01-09', {})).toBe('Jan 9');
    expect(fmtDateShort(null, { year: true })).toBe('—');
    // As a chart tick formatter it is called with (value, index): no year.
    expect(['2026-01-09', '2026-01-16'].map(fmtDateShort)).toEqual(['Jan 9', 'Jan 16']);
    expect(fmtDateShort('2026-01-09', null)).toBe('Jan 9');
  });

  it('knows when a set of dates covers more than one calendar year', () => {
    expect(spansYears(['2026-01-09', '2026-12-31'])).toBe(false);
    expect(spansYears(['2026-12-31', '2027-01-01'])).toBe(true);
    expect(spansYears(['2026-01-09', null, 'not a date', undefined])).toBe(false);
    expect(spansYears(['2026-01-09', 'not a date', new Date(2027, 0, 9)])).toBe(true);
    expect(spansYears([])).toBe(false);
    expect(spansYears(null)).toBe(false);
  });

  it('keeps the export format unchanged', () => {
    expect(fmtDate('2026-01-09')).toBe('01-09-2026');
    expect(fmtDate(null)).toBe('—');
    expect(fmtDate('')).toBe('—');
  });
});

describe('plural', () => {
  it('picks the noun form from the count', () => {
    expect(plural(1, 'hand')).toBe('1 hand');
    expect(plural(90, 'hand')).toBe('90 hands');
    expect(plural(0, 'session')).toBe('0 sessions');
  });

  it('separates thousands and accepts an irregular plural', () => {
    expect(plural(1200, 'hand')).toBe('1,200 hands');
    expect(plural(2, 'category', 'categories')).toBe('2 categories');
  });

  it('treats a missing count as zero', () => {
    expect(plural(undefined, 'player')).toBe('0 players');
  });
});

describe('inkOn', () => {
  const LIGHT = '#f0ece4';
  const DARK = '#10100e';

  it('puts dark ink on bright fills and light ink on dark fills', () => {
    expect(inkOn('#4ed894')).toBe(DARK);  // --win
    expect(inkOn('#efc054')).toBe(DARK);  // --gold
    expect(inkOn('#ebe7dc')).toBe(DARK);  // card face
    expect(inkOn('#222120')).toBe(LIGHT); // --div-0
    expect(inkOn('#523030')).toBe(LIGHT); // --div-neg-1
    expect(inkOn('#000')).toBe(LIGHT);
    expect(inkOn('#fff')).toBe(DARK);
  });

  it('reads rgb() and ignores an alpha channel', () => {
    expect(inkOn('rgb(255, 255, 255)')).toBe(DARK);
    expect(inkOn('rgb(16 16 14 / 0.5)')).toBe(LIGHT);
    expect(inkOn('#4ed894cc')).toBe(DARK);
  });

  it('falls back to light ink when the fill cannot be read', () => {
    expect(inkOn('var(--seq-3)')).toBe(LIGHT);
    expect(inkOn(undefined)).toBe(LIGHT);
  });

  const lum = (hex) => {
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

  // Avatar initials are small bold text drawn on the player's colour, so the
  // AA threshold for normal text applies to every colour in the palette.
  it('gives at least 4.5:1 on every player colour', () => {
    expect(new Set(PLAYER_COLORS).size).toBe(PLAYER_COLORS.length);
    for (const fill of PLAYER_COLORS) expect(ratio(fill, inkOn(fill)), fill).toBeGreaterThanOrEqual(4.5);
  });

  it('gives at least 4.4:1 on every heat-map step in the foundation', () => {
    const ramp = [
      '#222120', '#202e44', '#293f60', '#32507e', '#3d639e', '#4c7fd0', '#5a94f0', '#8cc0ff', // --seq-0…7
      '#523030', '#7e3e3f', '#aa4c4e', '#d65a5d', '#fe676a',                                  // --div-neg-1…5
      '#2c493a', '#346e51', '#3d9268', '#46b77f', '#4ed894',                                  // --div-pos-1…5
    ];
    for (const fill of ramp) expect(ratio(fill, inkOn(fill)), fill).toBeGreaterThanOrEqual(4.4);
  });
});

describe('overtakenStreet', () => {
  it('names the street after the last one the hand led on', () => {
    expect(overtakenStreet(['flop'])).toBe('turn');
    expect(overtakenStreet(['flop', 'turn'])).toBe('river');
    expect(overtakenStreet(['flop', 'turn', 'river'])).toBeNull();
    expect(overtakenStreet([])).toBeNull();
    expect(overtakenStreet(null)).toBeNull();
  });
});
