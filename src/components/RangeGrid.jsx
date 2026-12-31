import { useId, useMemo, useRef, useState } from 'react';
import {
  RANKS_DESC, ENTRY_KEYS, ENTRY_LABELS, POS_KEYS, INVESTED_BUCKETS, INVESTED_KEYS,
  OUTCOME_KEYS, OUTCOME_LABELS, COLOUR_MODES, DEFAULT_FILTERS,
  filterRangeHands, aggregateRange, cellValue, handKey,
} from '../rangeFilter.js';
import { fmtChips, fmtDec, fmtNet, fmtPct, inkOn, netClass, plural } from '../format.js';
import { Icon, Segmented, Term } from './ui.jsx';

// The 13×13 starting-hand grid with its filters and the detail strip for the
// selected hand — the thing the owner looks at most, so it keeps its signature
// heat: blue → violet → magenta for the unsigned metrics (--range-0…7, defined
// and validated in 30-player.css) and the design system's diverging loss/win
// ramp for net chips (--div-neg/pos). A cell only carries a `data-heat` step;
// the CSS maps the step to its fill, and the label ink is inkOn(fill), read
// from those same tokens, so retuning the ramp can never leave a label unreadable.
//
// Markup contracts held by src/components.test.jsx and src/rangeGridRender.test.jsx:
//   · exactly 169 elements whose class attribute STARTS with "range-cell"
//     (so nothing else may be classed range-cell-anything);
//   · every filter chip is <button class="range-chip …" aria-pressed> and is in
//     the first render (phones collapse the panel with CSS, not by unmounting);
//   · .range-count reads "N of M hands"; the empty state says
//     "No hands match these filters."; the legend caption is the mode's caption.

const INVESTED_LABELS = Object.fromEntries(INVESTED_BUCKETS.map(b => [b.key, b.label]));
const MODE_OPTIONS = COLOUR_MODES.map(m => ({ value: m.key, label: m.label }));
const SEQ_STEPS = [0, 1, 2, 3, 4, 5, 6, 7];
const DIV_STEPS = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];
const INITIAL_VIEW = { filters: DEFAULT_FILTERS, mode: 'count', selectedCount: null, selectedCell: null };

const labelAt = (i, j) => {
  const rowR = RANKS_DESC[i], colR = RANKS_DESC[j];
  return i === j ? rowR + rowR : i < j ? rowR + colR + 's' : colR + rowR + 'o';
};
const kindOf = (label) => (label.length === 2 ? 'Pocket pair' : label.endsWith('s') ? 'Suited' : 'Offsuit');

// Sequential step 0–7 for a ratio-style metric (Raise%, Avg bb): square-root
// scaled against the largest value on the grid.
function seqStep(value, max) {
  if (!value || !max) return 0;
  return Math.max(1, Math.min(7, Math.ceil(Math.sqrt(value / max) * 7)));
}

// "Times played" → the ramp, as honest bins: every bin has its own colour and
// the legend prints the counts it covers, so no two legend entries ever share a
// fill. Up to seven distinct counts get a bin each; beyond that the bins widen
// on a square-root scale (low counts keep the resolution). The colours are
// always spread over the whole ramp, so the most played hand is the hottest.
//   countBins(7)  → 1 | 2 | 3 | 4 | 5 | 6 | 7
//   countBins(10) → 1 | 2 | 3–4 | 5–6 | 7–8 | 9–10
//   countBins(25) → 1 | 2–3 | 4–5 | 6–9 | 10–13 | 14–19 | 20–25
function countBins(max) {
  const tops = [];
  if (max <= 7) {
    for (let n = 1; n <= max; n++) tops.push(n);
  } else {
    for (let k = 1; k <= 7; k++) {
      const top = Math.min(max, Math.max(1, Math.ceil(max * (k / 7) ** 2)));
      if (!tops.length || top > tops[tops.length - 1]) tops.push(top);
    }
  }
  return tops.map((to, i) => ({
    from: i === 0 ? 1 : tops[i - 1] + 1,
    to,
    step: tops.length === 1 ? 1 : Math.round(1 + i * 6 / (tops.length - 1)),
  }));
}
const binLabel = (bin) => (bin.from === bin.to ? String(bin.from) : `${bin.from}–${bin.to}`);

// Diverging step −5…+5 around zero.
function divStep(value, absMax) {
  if (!value || !absMax) return 0;
  const n = Math.max(1, Math.min(5, Math.ceil(Math.sqrt(Math.abs(value) / absMax) * 5)));
  return value < 0 ? -n : n;
}

const heatKey = (step, diverging) => (diverging ? (step < 0 ? `n${-step}` : step > 0 ? `p${step}` : 'd0') : `s${step}`);

// data-heat step → the token that fills it (the same mapping 30-player.css uses).
const HEAT_TOKEN = {
  d0: '--div-0',
  ...Object.fromEntries(SEQ_STEPS.map(n => [`s${n}`, `--range-${n}`])),
  ...Object.fromEntries([1, 2, 3, 4, 5].flatMap(n => [[`n${n}`, `--div-neg-${n}`], [`p${n}`, `--div-pos-${n}`]])),
};

// Label ink for every heat step: whichever of the two inks reads best on that
// fill. Empty without a stylesheet (tests, server render) — cells then keep the
// default ink from the CSS.
function readHeatInk() {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return {};
  const styles = getComputedStyle(document.documentElement);
  const ink = {};
  for (const [key, token] of Object.entries(HEAT_TOKEN)) {
    const fill = styles.getPropertyValue(token).trim();
    if (fill) ink[key] = inkOn(fill);
  }
  return ink;
}

function ChipGroup({ label, keys, labels, selected, onToggle }) {
  return (
    <div className="range-fgroup">
      <div className="range-flabel">{label}</div>
      <div className="range-chips">
        {keys.map(k => (
          <button
            key={k}
            type="button"
            className="range-chip chip"
            aria-pressed={selected.includes(k)}
            onClick={() => onToggle(k)}
          >
            {labels[k] || k}
          </button>
        ))}
      </div>
    </div>
  );
}

// `view` / `onViewChange` make the grid's state (filters, colour mode, selection)
// controllable, so a parent can keep it while the grid is unmounted. Left out,
// the grid keeps its own. `onShowHands(hands, label)` adds a "Show these hands"
// action to the detail strip. `children` render at the foot of the side column
// (the player view puts the hand-category list there). `title` heads the panel.
export default function RangeGrid({ handsHistory = [], view: viewProp = null, onViewChange = null, onShowHands = null, title = null, children = null }) {
  const [ownView, setOwnView] = useState(INITIAL_VIEW);
  const view = viewProp || ownView;
  const setView = (patch) => {
    const next = { ...view, ...patch };
    if (onViewChange) onViewChange(next); else setOwnView(next);
  };
  const { filters, mode, selectedCount, selectedCell } = view;

  // Phones collapse the filter panel (CSS only — the chips stay in the DOM).
  const [filtersOpen, setFiltersOpen] = useState(false);
  // The cell that holds the grid's single tab stop; arrow keys move it.
  const [cursor, setCursor] = useState(null);
  const gridRef = useRef(null);
  const filtersId = useId();
  const heatInk = useMemo(readHeatInk, []);

  // A control that removes itself when used (Reset, the strip's ✕) must not
  // leave keyboard focus on <body>: hand it to the grid's tab stop.
  const focusGrid = () => requestAnimationFrame(() => gridRef.current?.querySelector('.range-cell[tabindex="0"]')?.focus());
  const resetFilters = () => { setView({ filters: DEFAULT_FILTERS, selectedCount: null }); focusGrid(); };

  const toggle = (group, key) => {
    const cur = filters[group];
    setView({ filters: { ...filters, [group]: cur.includes(key) ? cur.filter(k => k !== key) : [...cur, key] } });
  };

  const known = useMemo(() => handsHistory.filter(h => h.c1 && h.c2), [handsHistory]);
  const hands = useMemo(() => filterRangeHands(known, filters), [known, filters]);
  const cells = useMemo(() => aggregateRange(hands), [hands]);

  const modeSpec = COLOUR_MODES.find(m => m.key === mode) || COLOUR_MODES[0];
  const isDiverging = modeSpec.kind === 'diverging';
  const values = Object.values(cells).map(c => cellValue(c, mode)).filter(v => v != null);
  const max = values.length ? Math.max(...values) : 1;
  const absMax = values.length ? Math.max(...values.map(v => Math.abs(v))) : 1;
  const isCount = mode === 'count';
  // The most any one hand was played under these filters: the count ramp's top,
  // and the length of a full sample bar in the other modes.
  const maxCount = Object.values(cells).reduce((m, c) => Math.max(m, c.count), 0);
  const bins = useMemo(() => countBins(maxCount), [maxCount]);
  const binOf = (n) => bins.find(b => n >= b.from && n <= b.to) || null;
  const isDefault = JSON.stringify(filters) === JSON.stringify(DEFAULT_FILTERS);
  const changed = ['entry', 'pos', 'invested', 'outcome'].filter(g => filters[g].length !== DEFAULT_FILTERS[g].length || filters[g].some(k => !DEFAULT_FILTERS[g].includes(k))).length
    + (filters.showdownOnly ? 1 : 0);

  const stepFor = (cell) => {
    if (isCount) return binOf(cell.count)?.step ?? 0;
    const value = cellValue(cell, mode);
    return value == null ? null : isDiverging ? divStep(value, absMax) : seqStep(value, max);
  };
  // Count highlight: a legend entry lights every hand in its bin.
  const highlighting = isCount && selectedCount != null;
  const matchesHighlight = (count) => (selectedCount === 0 ? count === 0 : count > 0 && binOf(count) === binOf(selectedCount));

  // Every metric for one cell, so switching colour mode is never the only way to
  // read a number (also the hover title).
  const cellTitle = (label, cell) => {
    if (!cell) return `${label}: no hands`;
    const avg = cellValue(cell, 'avgBb');
    return [
      `${label}: ${plural(cell.count, 'hand')}`,
      `${fmtPct(cellValue(cell, 'raisePct'))} raised/3-bet`,
      avg == null ? 'bb unknown' : `${fmtDec(avg, 2)} bb avg preflop`,
      `net ${fmtNet(cell.netSum)}`,
    ].join(' · ');
  };

  const tabStop = cursor ?? selectedCell ?? 'AA';
  function onGridKeyDown(e) {
    const el = e.target.closest('[data-row]');
    if (!el) return;
    let r = Number(el.dataset.row), c = Number(el.dataset.col);
    if (e.key === 'ArrowRight') c = Math.min(12, c + 1);
    else if (e.key === 'ArrowLeft') c = Math.max(0, c - 1);
    else if (e.key === 'ArrowDown') r = Math.min(12, r + 1);
    else if (e.key === 'ArrowUp') r = Math.max(0, r - 1);
    else if (e.key === 'Home') c = 0;
    else if (e.key === 'End') c = 12;
    else return;
    e.preventDefault();
    setCursor(labelAt(r, c));
    gridRef.current?.querySelector(`[data-row="${r}"][data-col="${c}"]`)?.focus();
  }

  // The detail strip is never empty while there are hands: until a hand is
  // picked it previews the most played one (first in grid order on a tie).
  const previewCell = useMemo(() => {
    let best = null;
    for (let i = 0; i < 13; i++) {
      for (let j = 0; j < 13; j++) {
        const label = labelAt(i, j);
        if (cells[label] && (!best || cells[label].count > cells[best].count)) best = label;
      }
    }
    return best;
  }, [cells]);
  // "The most played hand" is only true when one hand leads outright.
  const previewLeads = !!previewCell && Object.values(cells).filter(c => c.count === cells[previewCell].count).length === 1;
  const shownCell = selectedCell || previewCell;
  const shown = shownCell ? cells[shownCell] || null : null;
  const shownHands = shown ? hands.filter(h => handKey(h.c1, h.c2) === shownCell) : [];
  const shownAvg = shown ? cellValue(shown, 'avgBb') : null;

  return (
    <section className="range-panel panel" aria-label="Preflop range grid">
      <div className="range-head">
        <div className="range-heading">
          {title && <h3 className="panel-title">{title}</h3>}
          <p className="range-count" role="status">{fmtChips(hands.length)} of {plural(known.length, 'hand')}</p>
          {!isDefault && <button type="button" className="range-reset" onClick={resetFilters}>Reset filters</button>}
        </div>
        <div className="range-colour">
          <span className="range-flabel" aria-hidden="true">Colour by</span>
          <Segmented
            label="Colour by"
            options={MODE_OPTIONS}
            value={mode}
            onChange={(key) => setView({ mode: key, selectedCount: null })}
          />
        </div>
      </div>

      <div className="range-body">
        <div className="range-main">
          {hands.length === 0 ? (
            <div className="range-empty empty-state">
              <Icon name="filter" />
              <p className="empty-title">No hands match these filters.</p>
              {known.length > 0 && !isDefault && (
                <div className="empty-actions">
                  <button type="button" className="btn btn-sm" onClick={resetFilters}>Reset filters</button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="range-grid" ref={gridRef} role="group" aria-label="Starting hands. Arrow keys move between hands." onKeyDown={onGridKeyDown}>
                {RANKS_DESC.map((_, i) => RANKS_DESC.map((__, j) => {
                  const label = labelAt(i, j);
                  const cell = cells[label];
                  const count = cell?.count || 0;
                  const step = count > 0 ? stepFor(cell) : null;
                  const heat = step == null ? undefined : heatKey(step, isDiverging);
                  const isMatch = highlighting && matchesHighlight(count);
                  // Outside "Played" the colour says nothing about how often a hand
                  // was played, so a bar along the foot of the cell does.
                  const sample = !isCount && count > 0;
                  const dim = highlighting && !isMatch;
                  const style = {};
                  if (heat && heatInk[heat] && !dim) style.color = heatInk[heat];   // a dimmed cell takes its ink from the CSS
                  if (sample) style['--n'] = +(count / maxCount).toFixed(3);
                  return (
                    <button
                      key={label}
                      type="button"
                      className={`range-cell${count > 0 ? ' is-played' : ''}${sample ? ' has-sample' : ''}${isMatch ? ' is-match' : ''}${dim ? ' is-dim' : ''}${!selectedCell && !highlighting && label === previewCell ? ' is-preview' : ''}`}
                      data-heat={heat}
                      data-loss={isDiverging && step < 0 ? '' : undefined}
                      style={sample || style.color ? style : undefined}
                      data-row={i}
                      data-col={j}
                      tabIndex={label === tabStop ? 0 : -1}
                      aria-pressed={selectedCell === label}
                      aria-label={`${label}: ${count > 0 ? plural(count, 'hand') : 'no hands'}`}
                      title={cellTitle(label, cell)}
                      onFocus={() => setCursor(label)}
                      onClick={() => setView({ selectedCell: selectedCell === label ? null : label })}
                    >
                      {label}
                    </button>
                  );
                }))}
              </div>

              <div className="range-legend">
                {isDiverging ? (
                  <div className="range-legend-bar">
                    <span className="range-legend-label num">{fmtNet(-absMax)}</span>
                    {DIV_STEPS.map(s => <span key={s} className="range-swatch" data-heat={heatKey(s, true)} />)}
                    <span className="range-legend-label num">{fmtNet(absMax)}</span>
                    <span className="range-legend-caption">{modeSpec.caption}</span>
                  </div>
                ) : isCount ? (
                  <div className="range-legend-bar">
                    {[{ from: 0, to: 0, step: 0 }, ...bins].map(bin => {
                      const on = selectedCount != null && (bin.from === 0 ? selectedCount === 0 : selectedCount > 0 && binOf(selectedCount) === bin);
                      const label = binLabel(bin);
                      return (
                        <button
                          key={bin.from}
                          type="button"
                          className="range-step"
                          aria-pressed={on}
                          aria-label={`Highlight hands played ${bin.from === bin.to ? bin.from : `${bin.from} to ${bin.to}`} time${bin.to !== 1 ? 's' : ''}`}
                          data-tip={on ? 'Clear highlight' : `Played ${label}×`}
                          onClick={() => setView({ selectedCount: on ? null : bin.from })}
                        >
                          <span className="range-swatch" data-heat={heatKey(bin.step, false)} />
                          <span className="num">{label}</span>
                        </button>
                      );
                    })}
                    <span className="range-legend-caption">{modeSpec.caption}</span>
                  </div>
                ) : (
                  <div className="range-legend-bar">
                    <span className="range-legend-label num">0</span>
                    {SEQ_STEPS.map(s => <span key={s} className="range-swatch" data-heat={heatKey(s, false)} />)}
                    <span className="range-legend-label num">{mode === 'raisePct' ? fmtPct(max, 0) : fmtDec(max, 1)}</span>
                    <span className="range-legend-caption">{modeSpec.caption}</span>
                  </div>
                )}
                {!isCount && (
                  <p className="range-legend-sample">
                    <span className="range-legend-item">
                      <span className="range-sample-key" aria-hidden="true"><i style={{ '--n': 0.15 }} /></span>
                      Bar under each hand: how often it was played.
                    </span>
                    <span className="range-legend-item">
                      <span className="range-sample-key" aria-hidden="true"><i style={{ '--n': 1 }} /></span>
                      A full bar is {plural(maxCount, 'hand')}; a short one is a small sample.
                    </span>
                    {isDiverging && (
                      <span className="range-legend-item">
                        <span className="range-loss-key" aria-hidden="true" />
                        A dash in the corner marks a net loss.
                      </span>
                    )}
                  </p>
                )}
                <p className="range-legend-help">
                  Suited hands sit above the diagonal, pairs on it, offsuit below.
                  {isCount && <> Pick a count to highlight the hands played that often.</>}
                </p>
              </div>
            </>
          )}
        </div>

        <div className="range-side">
          <div className={`range-detail${shown ? '' : ' is-idle'}`} aria-live="polite">
            <div className="range-detail-head">
              <span className={`range-detail-hand${shownCell ? '' : ' is-empty'}`}>{shownCell || '—'}</span>
              <span className="range-detail-kind">
                {!shownCell
                  ? 'Select a hand in the grid to see how it was played.'
                  : !selectedCell
                    ? `${kindOf(shownCell)}${previewLeads ? ', the most played hand' : ''}. Pick any hand in the grid for its numbers.`
                    : shown ? kindOf(shownCell) : `${kindOf(shownCell)}. Not played with the current filters.`}
              </span>
              {selectedCell && (
                <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="Clear the selected hand" onClick={() => { setView({ selectedCell: null }); focusGrid(); }}>
                  <Icon name="x" />
                </button>
              )}
            </div>
            <div className="range-detail-stats">
              <div className="stat stat-sm">
                <div className="stat-label">Played</div>
                <div className="stat-value num">{shown ? plural(shown.count, 'hand') : '—'}</div>
              </div>
              <div className="stat stat-sm">
                <div className="stat-label"><Term help="Share of these hands that were entered with a raise or a 3-bet.">Raised</Term></div>
                <div className="stat-value num">{shown ? fmtPct(cellValue(shown, 'raisePct')) : '—'}</div>
              </div>
              <div className="stat stat-sm">
                <div className="stat-label"><Term help="Average chips put in before the flop, in big blinds.">Avg in</Term></div>
                <div className="stat-value num">{shownAvg == null ? '—' : `${fmtDec(shownAvg, 2)} bb`}</div>
              </div>
              <div className="stat stat-sm">
                <div className="stat-label">Net</div>
                <div className={`stat-value num ${shown ? netClass(shown.netSum) : 'even'}`}>{shown ? fmtNet(shown.netSum) : '—'}</div>
              </div>
            </div>
            {onShowHands && (
              <button type="button" className="btn btn-sm" disabled={!shown} onClick={() => onShowHands(shownHands, shownCell)}>
                {!shown ? 'Show these hands' : shown.count === 1 ? 'Show this hand' : `Show these ${fmtChips(shown.count)} hands`}
                <Icon name="arrow-right" />
              </button>
            )}
          </div>

          <button
            type="button"
            className="range-filters-toggle btn btn-sm"
            aria-expanded={filtersOpen}
            aria-controls={filtersId}
            onClick={() => setFiltersOpen(o => !o)}
          >
            <Icon name="sliders" />
            Filters
            {changed > 0 && <span className="chip-count">{changed} changed</span>}
            <Icon name="chevron-down" className="ico-chev" />
          </button>

          <div className="range-filters" id={filtersId} data-open={filtersOpen}>
            <ChipGroup
              label="Entered pot" keys={ENTRY_KEYS} labels={ENTRY_LABELS}
              selected={filters.entry} onToggle={(k) => toggle('entry', k)}
            />
            <ChipGroup
              label="Position" keys={POS_KEYS} labels={{}}
              selected={filters.pos} onToggle={(k) => toggle('pos', k)}
            />
            <ChipGroup
              label="Invested" keys={INVESTED_KEYS} labels={INVESTED_LABELS}
              selected={filters.invested} onToggle={(k) => toggle('invested', k)}
            />
            <ChipGroup
              label="Outcome" keys={OUTCOME_KEYS} labels={OUTCOME_LABELS}
              selected={filters.outcome} onToggle={(k) => toggle('outcome', k)}
            />
            <div className="range-fgroup">
              <div className="range-flabel">Showdown</div>
              <div className="range-chips">
                <button
                  type="button"
                  className="range-chip chip"
                  aria-pressed={filters.showdownOnly}
                  onClick={() => setView({ filters: { ...filters, showdownOnly: !filters.showdownOnly } })}
                >
                  Showdown only
                </button>
              </div>
            </div>
          </div>

          {children}
        </div>
      </div>
    </section>
  );
}
