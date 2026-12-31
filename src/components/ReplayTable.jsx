import { Avatar } from './ui.jsx';
import { CardBadge } from './cardUI.jsx';
import { colorFor } from '../colors.js';
import { fmtChips } from '../format.js';

// The replayer's table: one frame of a hand drawn as a felt with the seats set
// just inside its edge. Purely a view of what replayEngine produced — it keeps
// no state of its own.
//
//   frame      a replay frame: { players, board, pot, acting, ev }
//   meta       the hand's `players` meta entry (dealer) or null
//   closing    true once the hand is being settled: street bets are stale by
//              then and are hidden, and every known hand is named
//   winners    Map(name → chips collected so far), empty until someone collects
//   handNames  Map(name → "Two pair"): what each known hand makes on the board
//              as it stands in THIS frame (nothing before the flop)
//   revealed   Set(name): players who have turned their cards over so far

// What the acting seat's bubble says. Short on purpose: the caption under the
// table carries the full sentence. (Collecting has no bubble: the banner in the
// middle of the table announces the winner.)
const BUBBLE = {
  'post-sb': 'Small blind', 'post-bb': 'Big blind', 'post-dead-sb': 'Dead blind',
  fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise',
  show: 'Shows', return: 'Takes back',
};
// On a phone a seat is 84px wide: the two longest labels get a shorter form.
const BUBBLE_SHORT = { return: 'Back' };

function Bubble({ ev }) {
  const label = BUBBLE[ev.action] || ev.action;
  const bare = ev.action === 'fold' || ev.action === 'check' || ev.action === 'show' || ev.amount == null;
  return (
    <div className="rt-bubble">
      {BUBBLE_SHORT[ev.action]
        ? <><span className="only-wide">{label}</span><span className="only-narrow">{BUBBLE_SHORT[ev.action]}</span></>
        : label}
      {ev.action === 'raise' && <span className="only-wide"> to</span>}
      {!bare && <span className="num"> {fmtChips(ev.amount)}</span>}
    </div>
  );
}

// Where a seat sits (--x, --y on the unit circle) and where its labels go:
// under a seat in the top half, over one in the bottom half, hugging the edge
// nearer the middle of the table — except a seat on the left or right flank,
// whose labels sit beside its name plate, pointing at the middle. (That keeps a
// flank seat's bet out from under the seat above it.)
function placement(x, y) {
  return {
    style: { '--x': x.toFixed(4), '--y': y.toFixed(4) },
    'data-side': y < -0.01 ? 'top' : 'bottom',
    'data-align': x < -0.3 ? 'inner-end' : x > 0.3 ? 'inner-start' : 'center',
    'data-flank': Math.abs(x) > 0.9 && y >= -0.05 ? (x < 0 ? 'start' : 'end') : undefined,
  };
}

function Seat({ p, x, y, acting, isDealer, isWinner }) {
  const cards = p.cards && p.cards.length ? p.cards : null;
  const cls = `rt-seat${p.isHero ? ' is-hero' : ''}${p.folded ? ' is-folded' : ''}${acting ? ' is-acting' : ''}${isWinner ? ' is-winner' : ''}`;
  return (
    <div className={cls} {...placement(x, y)}>
      <div className="rt-hole">
        {cards
          ? cards.map((c, k) => <CardBadge key={k} card={c} />)
          : !p.folded && <span className="cards" role="img" aria-label="Cards face down"><span className="card-back" /><span className="card-back" /></span>}
        {p.folded && <span className="rt-folded">Folded</span>}
      </div>
      <div className="rt-plate">
        <Avatar name={p.name} size="sm" decorative className="rt-avatar" />
        <span className="player-dot rt-dot" style={{ '--player': colorFor(p.name) }} aria-hidden="true" />
        <span className="rt-who">
          <span className="rt-name" title={p.name}>{p.name}</span>
          <span className="rt-stack num">
            {fmtChips(Math.max(0, p.stack))}
            {p.pos && !isDealer && <span className="rt-pos">{p.pos}</span>}
          </span>
        </span>
        {isDealer && <span className="rt-dealer" title="Dealer button" aria-label="Dealer">D</span>}
      </div>
    </div>
  );
}

// A seat's labels, in one row: the acting player's bubble, and beside it what
// the seat has in for the street — or, once cards are up, the hand it makes.
// Drawn in their own layer over every seat, so no neighbour can cover them.
function SeatTag({ p, x, y, acting, ev, closing, handName, showHand, won, manyWinners }) {
  const namesHand = showHand && !!handName && !p.folded;
  // Turning cards over needs no "Shows" bubble once the hand can be named: the
  // cards flip and the label says what they make.
  const bubble = acting && ev.action !== 'collect' && !(ev.action === 'show' && namesHand);
  let note = null;
  if (won != null && manyWinners) {
    note = <div className="rt-note rt-note-win num">Wins {fmtChips(won)}</div>;
  } else if (namesHand) {
    note = <div className="rt-note">{handName}</div>;
  } else if (!closing && p.streetBet > 0 && !(bubble && ev.amount === p.streetBet)) {
    // (a bubble that already states this amount — "Call 340" — needs no chip beside it)
    note = <div className="rt-note num"><span className="sr-only">In for </span>{fmtChips(p.streetBet)}</div>;
  }
  if (!bubble && !note) return null;
  return (
    <div className="rt-seat rt-seat-tag" {...placement(x, y)}>
      <div className="rt-tags">
        {bubble && <Bubble ev={ev} />}
        {note}
      </div>
    </div>
  );
}

export default function ReplayTable({ frame, meta, closing = false, winners, handNames, revealed }) {
  const players = frame.players;
  const n = players.length || 1;
  // The hero sits at the bottom; everyone else follows clockwise in seat order.
  const heroIdx = players.findIndex(p => p.isHero);
  const first = heroIdx >= 0 ? heroIdx : 0;
  const seats = players.map((_, k) => {
    const angle = (90 + (k * 360) / n) * Math.PI / 180;
    return { p: players[(first + k) % n], x: Math.cos(angle), y: Math.sin(angle) };
  });
  const won = winners && winners.size > 0 ? [...winners.entries()] : null;
  // A pot split three ways or more does not fit in the middle of the table:
  // the banner says so in one line and each winner's seat carries its share.
  const manyWinners = !!won && won.length > 2;

  return (
    <div className="rt-stage" data-seats={n} data-crowded={n >= 10 ? '' : undefined}>
      <div className="rt-felt" />
      <div className="rt-center">
        <div className="cards rt-board">
          {[0, 1, 2, 3, 4].flatMap(k => [
            k >= 3 ? <span key={`gap-${k}`} className="cards-gap" /> : null,
            frame.board[k] ? <CardBadge key={k} card={frame.board[k]} /> : <span key={k} className="card-slot" />,
          ])}
        </div>
        {won ? (
          <div className="rt-banner">
            {manyWinners ? (
              <div className="rt-banner-line"><strong>Split {won.length} ways</strong></div>
            ) : won.map(([name, amount]) => (
              <div key={name} className="rt-banner-line">
                <strong className="rt-banner-name" title={name}>{name}</strong>
                <span className="rt-banner-won">wins <span className="rt-banner-amt num">{fmtChips(amount)}</span></span>
              </div>
            ))}
            {/* One winner: say what they won with. Several: the seats already do. */}
            {won.length === 1 && handNames?.get(won[0][0]) && <div className="rt-banner-hand">{handNames.get(won[0][0])}</div>}
            {frame.pot > 0 && <div className="rt-banner-pot num">Pot {fmtChips(frame.pot)}</div>}
          </div>
        ) : (
          <div className="rt-pot num">Pot {fmtChips(frame.pot)}</div>
        )}
      </div>
      {seats.map(({ p, x, y }) => (
        <Seat
          key={p.name}
          p={p}
          x={x}
          y={y}
          acting={p.name === frame.acting}
          isDealer={meta?.dealer === p.name}
          isWinner={!!winners?.has(p.name)}
        />
      ))}
      {seats.map(({ p, x, y }) => (
        <SeatTag
          key={p.name}
          p={p}
          x={x}
          y={y}
          acting={p.name === frame.acting}
          ev={frame.ev}
          closing={closing}
          handName={handNames?.get(p.name)}
          showHand={closing || !!revealed?.has(p.name)}
          won={winners?.get(p.name)}
          manyWinners={manyWinners}
        />
      ))}
    </div>
  );
}
