import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import RangeGrid from './components/RangeGrid.jsx';

// Server-rendered smoke test. The interaction tests for this component live in
// components.test.jsx (jsdom), which cannot start on Node < 20.19 — this file
// runs in the plain Node environment so the render path is still covered here.

const card = (rank, suit) => ({ rank, suit });
const hands = [
  { num: 1, c1: card('A', 's'), c2: card('A', 'h'), won: true, wasShown: true,
    pos: 'BTN', entry: 'raise', investedBb: 3, sawFlop: true, netChipsThisHand: 120 },
  { num: 2, c1: card('7', 'd'), c2: card('2', 'c'), won: false, wasShown: false,
    pos: 'BB', entry: 'bb-check', investedBb: 1, sawFlop: true, netChipsThisHand: -10 },
  { num: 3, c1: card('K', 's'), c2: card('Q', 's'), won: false, wasShown: false,
    pos: 'MP', entry: 'fold', investedBb: 0, sawFlop: false, netChipsThisHand: 0 },
];

describe('RangeGrid server render', () => {
  const html = renderToStaticMarkup(<RangeGrid handsHistory={hands} />);

  it('renders all 169 cells', () => {
    expect(html.match(/class="range-cell/g)).toHaveLength(169);
  });

  it('excludes preflop folds from the default count', () => {
    expect(html).toContain('2 of 3 hands');
  });

  it('renders every filter group and the colour-mode selector', () => {
    for (const label of ['Entered pot', 'Position', 'Invested', 'Outcome', 'Colour by']) {
      expect(html).toContain(label);
    }
    for (const mode of ['Played', 'Raise%', 'Avg bb', 'Net']) {
      expect(html).toContain(mode);
    }
  });

  it('leaves the Folded box unticked and BB check ticked', () => {
    const chips = [...html.matchAll(
      /<button[^>]*class="range-chip[^"]*"[^>]*aria-pressed="(true|false)"[^>]*>(.*?)<\/button>/g
    )];
    const pressed = (label) => chips.find(m => m[2].includes(label))?.[1];
    expect(pressed('BB check')).toBe('true');
    expect(pressed('Folded')).toBe('false');
    expect(pressed('Showdown only')).toBe('false');
  });

  it('shows the empty state when no hand can match', () => {
    const empty = renderToStaticMarkup(<RangeGrid handsHistory={[]} />);
    expect(empty).toContain('No hands match these filters.');
  });
});
