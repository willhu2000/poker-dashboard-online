import { useMemo, useRef } from 'react';
import RangeGrid from './RangeGrid.jsx';
import { BoardCards, HoleCards } from './cardUI.jsx';
import { ResultBadge } from './PlayerHands.jsx';
import { Icon } from './ui.jsx';
import { fmtChips, fmtDateShort, fmtNet, fmtPct, netClass, plural } from '../format.js';
import { categoryLabel, compareHands, handId, plainCase } from '../playerHands.js';

// The preflop-range block, the centrepiece of the player Overview: the 13×13
// starting-hand grid, and beside it — so the row is used on purpose — the
// selected hand's detail, the filters and the ranked list of hand categories.
// Picking a category lists its hands underneath.

const TOP_CATS = 6;
const TOP_ROWS = 8;

function CategoryList({ cats, total, selected, showAll, onPick, onToggleAll }) {
  const rowsRef = useRef(null);
  // "Other, N more" and "Show top 6" replace each other: focus follows to the
  // first row that appeared, or back to the "Other" row.
  const toggleAll = () => {
    const opening = !showAll;
    onToggleAll();
    requestAnimationFrame(() => {
      const rows = rowsRef.current?.querySelectorAll('.cat-row');
      (opening ? rows?.[TOP_CATS] : rows?.[rows.length - 1])?.focus();
    });
  };
  const collapsible = cats.length > TOP_CATS + 1;
  const shown = collapsible && !showAll ? cats.slice(0, TOP_CATS) : cats;
  const rest = collapsible && !showAll ? cats.slice(TOP_CATS) : [];
  const restCount = rest.reduce((sum, c) => sum + c.value, 0);
  const max = cats[0]?.value || 1;
  return (
    <div className="cat">
      <div className="cat-head">
        <h3 className="range-flabel">Hand categories</h3>
        <span className="t-caption">{plural(total, 'known hand')}. Pick one to list its hands.</span>
      </div>
      <div className="cat-rows" ref={rowsRef}>
        {shown.map(c => (
          <button key={c.name} type="button" className="cat-row" data-cat={c.name} aria-pressed={selected === c.name} onClick={() => onPick(c.name)}>
            <span className="cat-name">{plainCase(c.name)}</span>
            <span className="bar-track"><span className={`bar-fill${selected === c.name ? ' is-highlight' : ''}`} style={{ '--w': `${c.value / max * 100}%` }} /></span>
            <span className="cat-count num">{fmtChips(c.value)}</span>
            <span className="cat-share num">{fmtPct(c.value / total * 100, 0)}</span>
          </button>
        ))}
        {rest.length > 0 && (
          <button type="button" className="cat-row cat-row-other" aria-expanded="false" onClick={toggleAll}>
            <span className="cat-name">Other, {rest.length} more <Icon name="chevron-down" /></span>
            <span className="bar-track"><span className="bar-fill" style={{ '--w': `${restCount / max * 100}%` }} /></span>
            <span className="cat-count num">{fmtChips(restCount)}</span>
            <span className="cat-share num">{fmtPct(restCount / total * 100, 0)}</span>
          </button>
        )}
      </div>
      {collapsible && showAll && (
        <button type="button" className="btn btn-ghost btn-sm cat-less" aria-expanded="true" onClick={toggleAll}>
          Show top {TOP_CATS} <Icon name="chevron-up" />
        </button>
      )}
    </div>
  );
}

export default function PlayerRange({ player: p, isMerged = false, isViewer = false, showYear = false, view, onViewChange, onShowHands }) {
  const set = (patch) => onViewChange?.({ ...view, ...patch });
  const rootRef = useRef(null);
  // Closing the hand list removes its Close button: focus returns to the
  // category row that opened it.
  const closeCategory = () => {
    const name = view.category;
    set({ category: null });
    requestAnimationFrame(() => {
      const rows = [...(rootRef.current?.querySelectorAll('.cat-row') || [])];
      (rows.find(el => el.dataset.cat === name) || rows[rows.length - 1])?.focus();
    });
  };
  const all = useMemo(() => p.handsHistory || [], [p.handsHistory]);
  const known = useMemo(() => all.filter(h => h.c1 && h.c2), [all]);
  const cats = useMemo(
    () => Object.entries(p.handCategories || {}).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    [p.handCategories],
  );
  const catTotal = cats.reduce((sum, c) => sum + c.value, 0);

  const category = view.category && cats.some(c => c.name === view.category) ? view.category : null;
  // Newest first, like the hand list: latest session, then highest hand number.
  const catHands = category
    ? known.filter(h => categoryLabel(h.c1, h.c2) === category).sort((a, b) => compareHands(b, a, 'hand'))
    : [];
  const shownCatHands = view.allRows ? catHands : catHands.slice(0, TOP_ROWS);

  if (known.length === 0 && cats.length === 0) {
    return (
      <section className="rng" aria-label="Preflop range">
        <div className="callout callout-info rng-note">
          <Icon name="eye-off" />
          <div className="callout-body">
            <div className="callout-title">Preflop range: no hole cards known yet</div>
            {isViewer
              ? 'Your cards show up here once a session records them.'
              : `${p.name}’s cards are only seen at showdown. The grid fills in once a hand is shown.`}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="rng" aria-label="Preflop range" ref={rootRef}>
      {/* Non-viewers: always say the grid is showdown-only. The viewer: only when a
          real share of their hands is missing — otherwise "N of M hands" says it. */}
      {known.length < all.length && (!isViewer || known.length < all.length * 0.95) && (
        <div className="callout callout-info rng-note">
          <Icon name="info" />
          <div className="callout-body">
            <div className="callout-title">{isViewer ? 'Not every hand is here' : 'Showdown hands only'}</div>
            {isViewer
              ? <>Hole cards are known for {fmtChips(known.length)} of {plural(all.length, 'hand')}.</>
              : <>{p.name}’s cards are only known when a hand was shown: {fmtChips(known.length)} of {plural(all.length, 'hand')}. Everything folded or mucked is missing, so this is the top of the range, not all of it.</>}
          </div>
        </div>
      )}

      {known.length > 0 && (
        <RangeGrid
          title="Preflop range"
          handsHistory={all}
          view={view.grid}
          onViewChange={(grid) => set({ grid })}
          onShowHands={onShowHands ? (hands, label) => onShowHands(hands, `${label} in the range grid`) : null}
        >
          {cats.length > 0 && (
            <CategoryList
              cats={cats}
              total={catTotal}
              selected={category}
              showAll={view.allCats}
              onPick={(name) => set({ category: category === name ? null : name, allRows: false })}
              onToggleAll={() => set({ allCats: !view.allCats })}
            />
          )}
        </RangeGrid>
      )}

      {known.length === 0 && cats.length > 0 && (
        <section className="panel" aria-label="Hand categories">
          <CategoryList
            cats={cats}
            total={catTotal}
            selected={category}
            showAll={view.allCats}
            onPick={(name) => set({ category: category === name ? null : name, allRows: false })}
            onToggleAll={() => set({ allCats: !view.allCats })}
          />
        </section>
      )}

      {category && (
        <section className="panel panel-flush cat-drill" aria-labelledby="cat-drill-title">
          <div className="panel-head">
            <div>
              <h3 className="panel-title" id="cat-drill-title">{plainCase(category)}</h3>
              <p className="panel-sub">{plural(catHands.length, 'hand')} with known cards, newest first.</p>
            </div>
            <div className="cat-drill-actions">
              {onShowHands && catHands.length > 0 && (
                <button type="button" className="btn btn-sm" onClick={() => onShowHands(catHands, plainCase(category))}>
                  Open in Hands<Icon name="arrow-right" />
                </button>
              )}
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeCategory}>
                <Icon name="x" />Close
              </button>
            </div>
          </div>
          {catHands.length === 0 ? (
            <p className="empty-inline cat-drill-empty">No hand history available for this category.</p>
          ) : (
            <>
              <div className="table-wrap">
                <table className="data-table data-table-compact" aria-labelledby="cat-drill-title">
                  <thead>
                    <tr>
                      <th>Hand</th>
                      <th>Cards</th>
                      <th>Result</th>
                      <th>Board</th>
                      <th className="num">Net</th>
                      <th className="num">Pot</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownCatHands.map(h => (
                      <tr key={handId(h)}>
                        <td>
                          <span className="num">#{h.num}</span>
                          {isMerged && h.sessionDate && <span className="ph-date">{fmtDateShort(h.sessionDate, { year: showYear })}</span>}
                        </td>
                        <td><HoleCards cards={[h.c1, h.c2]} size="sm" /></td>
                        <td><ResultBadge h={h} /></td>
                        <td><BoardCards board={h.board} size="sm" /></td>
                        <td className={`num cat-net ${netClass(h.net)}`}>{fmtNet(h.net)}</td>
                        <td className="num">{h.potSize > 0 ? fmtChips(h.potSize) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {catHands.length > TOP_ROWS && (
                <div className="hl-more">
                  <button type="button" className="btn btn-ghost btn-sm" aria-expanded={!!view.allRows} onClick={() => set({ allRows: !view.allRows })}>
                    {view.allRows ? `Show first ${TOP_ROWS}` : `Show all ${fmtChips(catHands.length)}`}
                    <Icon name="chevron-down" className="ico-chev" />
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </section>
  );
}
