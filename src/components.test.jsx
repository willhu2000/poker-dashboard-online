// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import Leaderboard from './components/Leaderboard.jsx';
import RangeGrid from './components/RangeGrid.jsx';

afterEach(cleanup);

function Boom() { throw new Error('kaboom'); }

describe('ErrorBoundary', () => {
  it('renders children when there is no error', () => {
    render(<ErrorBoundary><div>safe content</div></ErrorBoundary>);
    expect(screen.getByText('safe content')).toBeTruthy();
  });

  it('shows the default fallback when a child throws', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {}); // silence React's error log
    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    expect(screen.getByText('Something went wrong')).toBeTruthy();
    expect(screen.getByText('kaboom')).toBeTruthy();
    spy.mockRestore();
  });

  it('supports a custom fallback render prop', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ErrorBoundary fallback={(e) => <div>custom: {e.message}</div>}><Boom /></ErrorBoundary>);
    expect(screen.getByText('custom: kaboom')).toBeTruthy();
    spy.mockRestore();
  });
});

describe('Leaderboard', () => {
  const players = [
    { name: 'Alice', handsDealt: 50, netChips: 500, vpip: 30, pfr: 20, preflopFoldPct: 60, af: 2.5, winRate: 22, luckiness: 10 },
    { name: 'Bob', handsDealt: 40, netChips: -200, vpip: 45, pfr: 10, preflopFoldPct: 40, af: 0.8, winRate: 12, luckiness: 5 },
  ];

  it('renders a row per player and fires onSelect when a row is clicked', () => {
    const onSelect = vi.fn();
    render(<Leaderboard players={players} onSelect={onSelect} selected={null} />);
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.getByText('Bob')).toBeTruthy();
    fireEvent.click(screen.getByText('Alice'));
    expect(onSelect).toHaveBeenCalledWith('Alice');
  });

  it('renders the infinite aggression factor as ∞', () => {
    render(<Leaderboard players={[{ ...players[0], af: 99 }]} onSelect={() => {}} selected={null} />);
    expect(screen.getByText('∞')).toBeTruthy();
  });
});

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
    expect(container.querySelector('.range-count').textContent).toContain('2 of 3 hands');
  });

  // The count line also holds the Reset button once filters are dirty, so assert
  // on the container's text rather than an exact text match.
  it('drops BB-check hands when that box is unticked', () => {
    const { container } = render(<RangeGrid handsHistory={hands} />);
    fireEvent.click(screen.getByRole('button', { name: /BB check/ }));
    expect(container.querySelector('.range-count').textContent).toContain('1 of 3 hands');
  });

  it('brings folds back when the Folded box is ticked', () => {
    const { container } = render(<RangeGrid handsHistory={hands} />);
    fireEvent.click(screen.getByRole('button', { name: /Folded/ }));
    expect(container.querySelector('.range-count').textContent).toContain('3 of 3 hands');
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
