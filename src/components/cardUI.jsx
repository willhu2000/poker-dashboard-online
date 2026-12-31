import { useId } from 'react';
import { Icon } from './ui.jsx';
import { fmtChips, fmtDateShort } from '../format.js';
import { plainHandName, streetGroups } from '../handLog.js';

// The shared card vocabulary: playing cards, boards, the play-by-play log, the
// sortable table header, the Replay button and the "story" card every notable
// hand is told with. Used by the player view, the dashboard, the coaching
// report and the replayer.
//
// Keep this file components-only (react-refresh constraint); plain string
// helpers live in ../format.js.
//
//   CardBadge({ card, size })        one card. size 'sm' | 'md' (default) | 'lg'.
//                                    An unreadable suit ('?') gets a dotted pip.
//   HoleCards({ cards, size })       [c1, c2], or null/undefined → two face-down cards
//   BoardCards({ board, size })      flop · turn · river, grouped by gaps; "—" when empty
//   ReplayButton({ onClick, label, size })
//                                    the one way to open the replayer. label defaults to
//                                    "Replay"; size 'sm' (default) | 'md'. Its click and
//                                    its Enter/Space never reach a clickable row around it.
//   ActionVerb({ ev })               "raises to 70", "shows A♠ K♥"
//   ActionLog({ log, heroName, current, onSelect })
//                                    street-grouped play-by-play. heroName marks that
//                                    player's rows; with onSelect(actionIndex) each row is a
//                                    button and `current` marks the active one (the replayer).
//                                    Only the current row is a tab stop, so the log is one
//                                    stop in the dialog, not one per action.
//   SortTh({ col, children, style, sortCol, sortDir, onSort, className })
//                                    th[aria-sort] > button.th-sort. className "num" for a
//                                    right-aligned numeric column
//   BigPotCard({ kind, rank, h, isMerged, showYear, amountNode, extraDetails, versus,
//                expanded, onToggle, log, onReplay })
//                                    the story card: big pots, bad beats, suck-outs,
//                                    coolers, premium hands. `versus` is an optional
//                                    opponent line under the cards; `children` replace
//                                    the play-by-play shown when the card is open.
//                                    isMerged prints the session date beside the hand;
//                                    showYear adds the year to it ("Jan 9, 2026") for
//                                    lists that span more than one calendar year.

const SUIT_ICON = { s: 'spade', h: 'heart', d: 'diamond', c: 'club' };
const SUIT_NAME = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const RANK_NAME = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack', T: '10' };

const sized = (base, size) => (size && size !== 'md' ? `${base} ${base}-${size}` : base);

function cardName(card) {
  const rank = RANK_NAME[card.rank] || card.rank;
  const suit = SUIT_NAME[card.suit];
  return suit ? `${rank} of ${suit}` : `${rank}, suit unknown`;
}

export function CardBadge({ card, size = 'md' }) {
  if (!card) return null;
  const suit = SUIT_ICON[card.suit];
  const name = cardName(card);
  return (
    <span className={`${sized('card-badge', size)} ${suit ? card.suit : 'card-badge-unknown'}`} role="img" aria-label={name} title={name}>
      {card.rank}
      {suit ? <Icon name={suit} /> : <span className="card-pip" />}
    </span>
  );
}

function CardBack({ size }) {
  return <span className={sized('card-back', size)} />;
}

// A player's two hole cards; face-down cards stand in for any that were never shown.
export function HoleCards({ cards, size = 'md' }) {
  const [c1, c2] = cards || [];
  const known = (c) => !!(c && c.rank);
  if (!known(c1) && !known(c2)) {
    return (
      <span className="cards" role="img" aria-label="Cards not shown" title="Cards not shown">
        <CardBack size={size} /><CardBack size={size} />
      </span>
    );
  }
  return (
    <span className="cards">
      {known(c1) ? <CardBadge card={c1} size={size} /> : <CardBack size={size} />}
      {known(c2) ? <CardBadge card={c2} size={size} /> : <CardBack size={size} />}
    </span>
  );
}

// Community cards, the streets separated by a gap rather than a glyph.
export function BoardCards({ board, size = 'md' }) {
  if (!board?.length) return <span className="muted">—</span>;
  return (
    <span className="cards board-cards">
      {board.slice(0, 3).map((c, i) => <CardBadge key={i} card={c} size={size} />)}
      {board.length > 3 && <><span className="cards-gap" /><CardBadge card={board[3]} size={size} /></>}
      {board.length > 4 && <><span className="cards-gap" /><CardBadge card={board[4]} size={size} /></>}
    </span>
  );
}

// Enter/Space on a control inside a clickable row must not also toggle the row.
function keepActivationKeys(e) {
  if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
}

// The one way to open the hand replayer from anywhere in the app.
export function ReplayButton({ onClick, label = 'Replay', size = 'sm' }) {
  return (
    <button
      type="button"
      className={size === 'sm' ? 'btn btn-sm btn-replay' : 'btn btn-replay'}
      onClick={(e) => { e.stopPropagation(); onClick?.(e); }}
      onKeyDown={keepActivationKeys}
    >
      <Icon name="play" />
      <span className="btn-replay-label">{label}</span>
    </button>
  );
}

// ── Actions ───────────────────────────────────────────────────────────────────

const ACT_VERB = {
  'post-sb': 'posts small blind',
  'post-bb': 'posts big blind',
  'post-dead-sb': 'posts dead small blind',
  fold: 'folds',
  call: 'calls',
  raise: 'raises to',
  bet: 'bets',
  check: 'checks',
  show: 'shows hand',
  collect: 'collects',
  return: 'takes back uncalled bet of',
};
const HAS_AMOUNT = new Set(['post-sb', 'post-bb', 'post-dead-sb', 'call', 'raise', 'bet', 'collect', 'return']);

const shownCards = (ev) => (ev.action === 'show' ? (ev.cards || []).filter(c => c && c.rank) : []);
const amountOf = (ev) => (HAS_AMOUNT.has(ev.action) && ev.amount != null ? fmtChips(ev.amount) : '');

// An action's verb, expanding a "show" into "shows A♠ K♥" with the cards.
export function ActionVerb({ ev }) {
  const cards = shownCards(ev);
  if (cards.length) return <>shows <HoleCards cards={cards} size="sm" /></>;
  const verb = ACT_VERB[ev.action];
  if (!verb) return ev.action;
  const amount = amountOf(ev);
  return amount ? `${verb} ${amount}` : verb;
}

const STREET_LABEL = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown', result: 'Result' };
const ACTION_TONE = {
  fold: 'al-quiet', 'post-sb': 'al-quiet', 'post-bb': 'al-quiet', 'post-dead-sb': 'al-quiet',
  bet: 'al-strong', raise: 'al-strong', collect: 'al-win',
};

// Street-grouped play-by-play list for a hand's action log.
export function ActionLog({ log, heroName, current, onSelect }) {
  if (!log?.length) return <p className="empty-inline">No action data (re-upload to capture).</p>;
  const groups = streetGroups(log);
  return (
    <div className="action-log">
      {groups.map((g, gi) => (
        <section key={gi} className="al-group" aria-label={STREET_LABEL[g.street] || g.street}>
          <div className="al-street">
            <span>{STREET_LABEL[g.street] || g.street}</span>
            {g.cards.length > 0 && <span className="cards">{g.cards.map((c, i) => <CardBadge key={i} card={c} size="sm" />)}</span>}
            {g.pot > 0 && <span className="al-pot num">Pot {fmtChips(g.pot)}</span>}
          </div>
          {g.rows.length > 0 && <ol className="al-rows">
            {g.rows.map(({ ev, index }) => {
              const cards = shownCards(ev);
              const isCurrent = current === index;
              const cls = `al-row ${ACTION_TONE[ev.action] || ''}${heroName && ev.player === heroName ? ' is-hero' : ''}${isCurrent ? ' is-current' : ''}`;
              const cells = (
                <>
                  <span className="al-player" title={ev.player}>{ev.player}</span>
                  <span className="al-verb">
                    {cards.length ? <>shows <HoleCards cards={cards} size="sm" /></> : (ACT_VERB[ev.action] || ev.action)}
                  </span>
                  <span className="al-amt num">{amountOf(ev)}</span>
                </>
              );
              return (
                <li key={index}>
                  {onSelect
                    ? <button type="button" className={cls} aria-current={isCurrent ? 'step' : undefined} tabIndex={isCurrent || (current == null && index === 0) ? 0 : -1} onClick={() => onSelect(index)}>{cells}</button>
                    : <div className={cls}>{cells}</div>}
                </li>
              );
            })}
          </ol>}
        </section>
      ))}
    </div>
  );
}

// ── Tables ────────────────────────────────────────────────────────────────────

// Sortable table-header cell. Module scope so the component type is stable
// across renders of whichever table uses it. The whole cell is the click
// target; the button inside is what the keyboard and screen readers use (its
// click bubbles to the cell, so the sort fires once either way).
export function SortTh({ col, children, style, sortCol, sortDir, onSort, className }) {
  const active = sortCol === col;
  const sort = active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th
      aria-sort={sort}
      className={`sortable${active ? ' sort-active' : ''}${className ? ` ${className}` : ''}`}
      style={style}
      onClick={() => onSort(col)}
    >
      <button type="button" className="th-sort">
        {children}
        <Icon name={active ? (sortDir === 'asc' ? 'arrow-up' : 'arrow-down') : 'sort'} />
      </button>
    </th>
  );
}

// ── Story card ────────────────────────────────────────────────────────────────

// One notable hand, told in a row: which hand, the cards, what it was worth —
// and, opened, the play-by-play. The hand's title is the toggle (its hit area
// covers the whole row); Replay sits beside it, never inside it.
export function BigPotCard({ kind, rank, h, isMerged, showYear = false, amountNode, extraDetails, versus, expanded, onToggle, log, onReplay, children }) {
  const panelId = useId();
  const canReplay = !!onReplay && log?.length > 0;
  return (
    <div className={`big-pot-card${kind ? ` bp-${kind}` : ''}${expanded ? ' is-open' : ''}`}>
      <div className={rank != null ? 'bp-main has-rank' : 'bp-main'}>
        {rank != null && <span className="bp-rank num">{rank}</span>}
        <div className="bp-header">
          <button type="button" className="bp-toggle" aria-expanded={!!expanded} aria-controls={expanded ? panelId : undefined} onClick={onToggle}>
            <span className="bp-num">Hand <span className="num">#{h.num}</span></span>
            {isMerged && h.sessionDate && <span className="bp-date">{fmtDateShort(h.sessionDate, { year: showYear })}</span>}
            <Icon name="chevron-down" className="ico-chev" />
          </button>
        </div>
        <div className="bp-end">
          {amountNode}
          {canReplay && <ReplayButton onClick={onReplay} />}
        </div>
        <div className="bp-details">
          <span className="bp-cards">
            <HoleCards cards={h.c1 && h.c2 ? [h.c1, h.c2] : null} />
            {h.board?.length > 0 && <BoardCards board={h.board} />}
          </span>
          {/* Always rendered: in a two-column list it keeps its own row on every
              card, so cards with and without an "against …" line up. */}
          <span className="bp-facts">
            {h.myHandName && <span className="bp-made">{plainHandName(h.myHandName)}</span>}
            {extraDetails}
          </span>
        </div>
        {versus && <div className="bp-versus">{versus}</div>}
      </div>
      {expanded && (
        <div className="bp-runout" id={panelId}>
          {children ?? <ActionLog log={log} />}
        </div>
      )}
    </div>
  );
}
