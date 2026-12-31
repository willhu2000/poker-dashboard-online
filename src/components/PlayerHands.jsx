import { Fragment, useMemo, useRef, useSyncExternalStore } from 'react';
import { ActionLog, BoardCards, HoleCards, ReplayButton, SortTh } from './cardUI.jsx';
import { Icon, PlayerLabel, Term } from './ui.jsx';
import { fmtChips, fmtDateLong, fmtDateShort, fmtDec, fmtNet, netClass, plural } from '../format.js';
import { ENTRY_LABELS } from '../rangeFilter.js';
import {
  HAND_FILTERS, HANDS_PAGE, HANDS_VIEW, SEARCH_COLUMNS, SEARCH_EXAMPLES, SORT_DESC_FIRST, SORT_OPTIONS,
  categoryLabel, compareHands, handId, madeHand, matchesSearch, plainCase, resultKey,
} from '../playerHands.js';

// The Hands section of the player view: every hand the player was dealt, with
// search, result filters, sorting and a row that opens into the full story.
// Its state (`view`) lives in PlayerDetail so it survives a section switch.

const RESULT_BADGE = {
  cooler: { label: 'Cooler', icon: 'snowflake' },             // tone follows who won it
  badbeat: { label: 'Bad beat', icon: 'zap', tone: 'lose' },
  suckout: { label: 'Suck-out', icon: 'dice', tone: 'win' },
  split: { label: 'Split', tone: 'gold' },
  won: { label: 'Won', tone: 'win' },
  lost: { label: 'Lost', tone: 'lose' },
  folded: { label: 'Folded' },
};

// The one-word outcome of a hand. Colour never stands alone: the word says it.
export function ResultBadge({ h }) {
  const key = resultKey(h);
  const spec = RESULT_BADGE[key];
  const tone = key === 'cooler' ? (h.won ? 'win' : 'lose') : spec.tone;
  return (
    <span className={`badge${tone ? ` badge-${tone}` : ''}`}>
      {spec.icon && <Icon name={spec.icon} />}
      {spec.label}
    </span>
  );
}

// The phone layout (≤ 640px, same line as the CSS) lists hands as two-line rows
// under a visually hidden header. There the header keeps its column names for
// screen readers but drops the sort buttons — they would be Tab stops nobody
// can see — and the Sort menu above the list does the sorting.
const PHONE = '(max-width: 640px)';
function usePhoneLayout() {
  return useSyncExternalStore(
    (onChange) => {
      const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(PHONE) : null;
      mq?.addEventListener('change', onChange);
      return () => mq?.removeEventListener('change', onChange);
    },
    () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(PHONE).matches : false),
    () => false,
  );
}

const POS_HELP = 'Seat for this hand, relative to the dealer button: BTN is the button, SB and BB the blinds, EP, MP and LP early, middle and late position.';

function resultSentence(h) {
  const made = plainCase(h.myHandName);
  if (h.isSplit) {
    return (
      <>
        Split the pot{h.wonAmount != null && <>, taking <strong className="num">{fmtChips(h.wonAmount)}</strong></>}
        {h.splitWith?.length > 0 && <> with {h.splitWith.join(', ')}</>}
        {made && <> ({made})</>}
      </>
    );
  }
  if (h.won) {
    return <>Won{h.wonAmount != null && <> <strong className="num">{fmtChips(h.wonAmount)}</strong></>}{made && <> with {made}</>}</>;
  }
  if (h.wasShown) {
    return <>Lost at showdown{h.winnerHandName && <> to {plainCase(h.winnerHandName)}</>}{made && <>, holding {made}</>}</>;
  }
  return 'Folded';
}

function HandDetail({ h, playerName, log, onReplay }) {
  const entry = h.entry && ENTRY_LABELS[h.entry];
  const seats = [['Dealer', h.dealer], ['Small blind', h.sb], ['Big blind', h.bb]].filter(([, who]) => who);
  return (
    <div className="ph-detail">
      <dl className="ph-facts">
        <dt>Result</dt>
        <dd>
          {resultSentence(h)}
          {h.net != null && <span className={`ph-facts-net num ${netClass(h.net)}`}>{fmtNet(h.net)} net</span>}
        </dd>
        <dt>Board</dt>
        <dd><BoardCards board={h.board} size="sm" /></dd>
        {h.opponents?.length > 0 && (
          <>
            <dt>Shown</dt>
            <dd className="ph-shown">
              {h.opponents.map((opp, i) => (
                <span key={i} className="ph-opp">
                  <PlayerLabel name={opp.name} dot />
                  <HoleCards cards={[opp.c1, opp.c2]} size="sm" />
                </span>
              ))}
            </dd>
          </>
        )}
        {h.c1 && h.c2 && (
          <>
            <dt>Category</dt>
            <dd>{plainCase(categoryLabel(h.c1, h.c2))}</dd>
          </>
        )}
        {(entry || h.pos) && (
          <>
            <dt>Preflop</dt>
            <dd>
              {[h.pos, entry, h.investedBb != null ? `${fmtDec(h.investedBb, 1)} bb in` : null].filter(Boolean).join(', ')}
            </dd>
          </>
        )}
        {seats.length > 0 && (
          <>
            <dt>Seats</dt>
            <dd className="ph-seats">
              {seats.map(([role, who]) => <span key={role}><span className="muted">{role}</span> {who}</span>)}
            </dd>
          </>
        )}
      </dl>
      <div className="ph-log">
        <div className="ph-log-head">
          <h3 className="ph-log-title">Play by play</h3>
          {log.length > 0 && <ReplayButton onClick={() => onReplay(h)} />}
        </div>
        <ActionLog log={log} heroName={playerName} />
      </div>
    </div>
  );
}

// `showYear`: the player's hands span more than one calendar year, so the short
// session date on each row carries its year.
export default function PlayerHands({ player: p, isMerged = false, showYear = false, view = HANDS_VIEW, onViewChange, getLog, onReplay }) {
  const all = useMemo(() => p.handsHistory || [], [p.handsHistory]);
  const phone = usePhoneLayout();
  const searchRef = useRef(null);
  const moreRef = useRef(null);
  // A control that removes itself when used ("Clear search", "Show all hands",
  // the last "Show 25 more") must not drop keyboard focus on <body>.
  const focusSearch = () => requestAnimationFrame(() => searchRef.current?.focus());
  const keepFocusInMore = () => requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    (moreRef.current?.querySelector('button') || searchRef.current)?.focus();
  });
  const set = (patch) => onViewChange?.({ ...view, ...patch });
  // Anything that changes WHICH rows are listed starts the list over at the first
  // page (unless "Show all" is on). Re-sorting the same rows changes nothing else.
  const refine = (patch) => set({ ...patch, limit: HANDS_PAGE, expanded: null });

  const scoped = useMemo(() => {
    if (!view.scope) return all;
    const ids = new Set(view.scope.ids);
    return all.filter(h => ids.has(handId(h)));
  }, [all, view.scope]);

  const counts = useMemo(
    () => Object.fromEntries(HAND_FILTERS.map(f => [f.key, scoped.filter(f.test).length])),
    [scoped],
  );

  const rows = useMemo(() => {
    const filter = HAND_FILTERS.find(f => f.key === view.filter) || HAND_FILTERS[0];
    const dir = view.sortDir === 'asc' ? 1 : -1;
    return scoped
      .filter(filter.test)
      .filter(h => matchesSearch(h, view.query, view.col))
      .sort((a, b) => dir * compareHands(a, b, view.sortCol));
  }, [scoped, view.filter, view.query, view.col, view.sortCol, view.sortDir]);

  const visible = view.all ? rows : rows.slice(0, view.limit);
  const sortProps = {
    sortCol: view.sortCol,
    sortDir: view.sortDir,
    onSort: (col) => set(view.sortCol === col
      ? { sortDir: view.sortDir === 'asc' ? 'desc' : 'asc' }
      : { sortCol: col, sortDir: SORT_DESC_FIRST.has(col) ? 'desc' : 'asc' }),
  };
  const sortValue = `${view.sortCol}:${view.sortDir}`;
  const isFiltered = !!view.query.trim() || view.filter !== 'all' || !!view.scope;
  const colCount = 9;

  if (all.length === 0) {
    return (
      <div className="empty-state">
        <Icon name="layers" />
        <p className="empty-title">No hand history for this player</p>
        <p className="empty-body">This session was saved before hands were recorded. Upload its CSV again to fill this in.</p>
      </div>
    );
  }

  return (
    <div className="ph">
      <div className="ph-toolbar">
        <label className="input-wrap ph-search">
          <span className="sr-only">Search hands</span>
          <Icon name="search" />
          <input
            ref={searchRef}
            className="input"
            type="text"
            inputMode="search"
            autoComplete="off"
            spellCheck={false}
            placeholder="Search hands: AKs, ace of spades, #42, flush"
            value={view.query}
            onChange={(e) => refine({ query: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Escape' && view.query) { e.preventDefault(); refine({ query: '' }); } }}
          />
          {view.query && (
            <button type="button" className="ph-clear btn btn-ghost btn-sm btn-icon" aria-label="Clear search" onClick={() => { refine({ query: '' }); focusSearch(); }}>
              <Icon name="x" />
            </button>
          )}
        </label>
        <label className="ph-col">
          <span className="sr-only">Search in</span>
          <select className="select" value={view.col} onChange={(e) => refine({ col: e.target.value })}>
            {SEARCH_COLUMNS.filter(c => isMerged || !c.mergedOnly).map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </label>
      </div>

      <div className="ph-examples">
        <span className="t-caption">Try</span>
        {SEARCH_EXAMPLES.map(q => {
          const on = view.query.trim().toLowerCase() === q.toLowerCase();
          return (
            <button key={q} type="button" className="chip" aria-pressed={on} onClick={() => refine({ query: on ? '' : q, col: 'all' })}>
              {q}
            </button>
          );
        })}
      </div>

      <div className="ph-filters" role="group" aria-label="Show hands by result">
        {HAND_FILTERS.map(f => (
          <button
            key={f.key}
            type="button"
            className="chip"
            aria-pressed={view.filter === f.key}
            disabled={f.key !== 'all' && counts[f.key] === 0 && view.filter !== f.key}
            onClick={() => refine({ filter: f.key })}
          >
            {f.label}
            <span className="chip-count">{fmtChips(counts[f.key])}</span>
          </button>
        ))}
      </div>

      {view.scope && (
        <div className="ph-scope banner banner-info">
          <Icon name="filter" />
          <div className="banner-body">
            <span className="banner-title">{view.scope.label}</span>{' '}
            Listing only {scoped.length === 1 ? 'that hand' : `those ${fmtChips(scoped.length)} hands`}.
          </div>
          <div className="banner-actions">
            <button type="button" className="btn btn-sm" onClick={() => { refine({ scope: null }); focusSearch(); }}>Show all hands</button>
          </div>
        </div>
      )}

      <div className="ph-meta">
        <p className="t-caption" role="status">
          {rows.length === all.length
            ? `Showing ${fmtChips(visible.length)} of ${plural(all.length, 'hand')}`
            : `Showing ${fmtChips(visible.length)} of ${fmtChips(rows.length)} matching, out of ${plural(all.length, 'hand')}`}
        </p>
        <label className="ph-sort">
          <span className="t-caption">Sort</span>
          <select
            className="select select-sm"
            value={SORT_OPTIONS.some(o => o.value === sortValue) ? sortValue : ''}
            onChange={(e) => { const [sortCol, sortDir] = e.target.value.split(':'); if (sortCol) set({ sortCol, sortDir }); }}
          >
            {!SORT_OPTIONS.some(o => o.value === sortValue) && <option value="">Custom</option>}
            {SORT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      </div>

      {rows.length === 0 ? (
        <div className="panel">
          <div className="empty-state">
            <Icon name="search" />
            <p className="empty-title">No hands match</p>
            <p className="empty-body">
              {view.query.trim()
                ? <>Nothing matches “{view.query.trim()}”{view.filter !== 'all' ? ' with this filter' : ''}. Try hole cards such as AKs, a hand number, or a result such as cooler.</>
                : 'No hands fall under this filter.'}
            </p>
            {isFiltered && (
              <div className="empty-actions">
                <button type="button" className="btn" onClick={() => { refine({ query: '', col: 'all', filter: 'all', scope: null }); focusSearch(); }}>
                  Clear search and filters
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="panel panel-flush">
          <div className="table-wrap">
            <table className="data-table data-table-compact ph-table" aria-label={`Hands dealt to ${p.name}`}>
              <thead>
                {phone ? (
                  <tr>
                    <th>Hand</th><th>Position</th><th>Cards</th><th>Category</th><th>Result</th><th>Made hand</th><th>Net</th><th>Pot</th><th>Details</th>
                  </tr>
                ) : (
                  <tr>
                    <SortTh col="hand" {...sortProps}>Hand</SortTh>
                    <SortTh col="pos" {...sortProps}><Term as="span" help={POS_HELP} label="Position">Pos</Term></SortTh>
                    <SortTh col="cards" {...sortProps}>Cards</SortTh>
                    <SortTh col="type" className="hc-type" {...sortProps}>Category</SortTh>
                    <SortTh col="result" {...sortProps}>Result</SortTh>
                    <SortTh col="strength" {...sortProps}>Made hand</SortTh>
                    <SortTh col="net" className="num" {...sortProps}><Term as="span" help="Chips this player won or lost on the hand, after everything they put in.">Net</Term></SortTh>
                    <SortTh col="pot" className="num" {...sortProps}>Pot</SortTh>
                    <th className="hc-chev"><span className="sr-only">Details</span></th>
                  </tr>
                )}
              </thead>
              <tbody>
                {visible.map(h => {
                  const id = handId(h);
                  const open = view.expanded === id;
                  const panelId = `hand-detail-${id}`;
                  const toggle = () => set({ expanded: open ? null : id });
                  return (
                    <Fragment key={id}>
                      <tr className={`ph-row is-clickable${open ? ' is-open' : ''}`} onClick={toggle}>
                        <td className="hc-hand">
                          <button
                            type="button"
                            className="ph-toggle"
                            aria-expanded={open}
                            aria-controls={open ? panelId : undefined}
                            aria-label={`Hand ${h.num}${isMerged && h.sessionDate ? `, ${fmtDateLong(h.sessionDate)}` : ''}`}
                            onClick={(e) => { e.stopPropagation(); toggle(); }}
                          >
                            <span className="num">#{h.num}</span>
                          </button>
                          {isMerged && h.sessionDate && <span className="ph-date">{fmtDateShort(h.sessionDate, { year: showYear })}</span>}
                        </td>
                        <td className="hc-pos">{h.pos || <span className="muted">—</span>}</td>
                        <td className="hc-cards"><HoleCards cards={h.c1 && h.c2 ? [h.c1, h.c2] : null} size="sm" /></td>
                        <td className="hc-type">{plainCase(categoryLabel(h.c1, h.c2))}</td>
                        <td className="hc-result"><ResultBadge h={h} /></td>
                        <td className="hc-made">{plainCase(madeHand(h)?.name) ?? <span className="muted">—</span>}</td>
                        <td className={`hc-net num ${netClass(h.net)}`}>{fmtNet(h.net)}</td>
                        <td className="hc-pot num">{h.potSize > 0 ? fmtChips(h.potSize) : '—'}</td>
                        <td className="hc-chev"><Icon name="chevron-down" /></td>
                      </tr>
                      {open && (
                        <tr className="ph-detail-row">
                          <td colSpan={colCount} id={panelId}>
                            <HandDetail h={h} playerName={p.name} log={getLog(h)} onReplay={onReplay} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length > HANDS_PAGE && (
            <div className="ph-more" ref={moreRef}>
              {rows.length > visible.length && (
                <button type="button" className="btn" onClick={() => { set({ limit: view.limit + HANDS_PAGE }); keepFocusInMore(); }}>
                  Show {Math.min(HANDS_PAGE, rows.length - visible.length)} more
                </button>
              )}
              {rows.length > visible.length
                ? <button type="button" className="btn" onClick={() => set({ all: true })}>Show all {fmtChips(rows.length)}</button>
                : <button type="button" className="btn btn-ghost" onClick={() => set({ all: false, limit: HANDS_PAGE, expanded: null })}>Show first {HANDS_PAGE}</button>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
