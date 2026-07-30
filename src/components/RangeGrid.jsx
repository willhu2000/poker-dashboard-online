import { useMemo, useState } from 'react';
import {
  RANKS_DESC, ENTRY_KEYS, ENTRY_LABELS, POS_KEYS, INVESTED_BUCKETS, INVESTED_KEYS,
  OUTCOME_KEYS, OUTCOME_LABELS, COLOUR_MODES, DEFAULT_FILTERS,
  filterRangeHands, aggregateRange, cellValue,
} from '../rangeFilter.js';

// Sequential magnitude ramp (blue → hot pink) — the app's existing range ramp,
// used for every unsigned metric so switching mode changes the numbers, not the
// visual language.
const RANGE_STOPS = [
  [30, 80, 220],   // 0: blue
  [70, 60, 200],   // 1
  [110, 50, 190],  // 2
  [145, 40, 180],  // 3
  [175, 35, 165],  // 4
  [200, 30, 150],  // 5
  [220, 28, 130],  // 6
  [235, 30, 110],  // 7
  [245, 30, 90],   // 8
  [255, 40, 100],  // 9: hot pink
];

// Net chips is signed, so it gets a diverging ramp instead: --lose ← neutral →
// --win, with the grid's empty-cell colour as the neutral midpoint (no hue at
// the middle). Steps are interpolated from that midpoint to each pole and
// validated against the app's dark surface (#1a1d27): each arm is monotonic in
// luminance (loss 1.35→5.23:1, win 1.58→8.81:1) and the poles separate at
// ΔE 10.0 under deuteranopia / 36.9 for normal vision. Do not eyeball-edit.
const NEUTRAL_CELL = '#1e2035';
const LOSS_STEPS = ['#4b2940', '#78324b', '#a53b57', '#d24462', '#ff4d6d'];
const WIN_STEPS = ['#18444c', '#126864', '#0c8c7b', '#06b093', '#00d4aa'];

function sequentialBg(value, max) {
  if (!value || !max) return NEUTRAL_CELL;
  if (max <= 10) {
    // Quantized: a distinct stop per whole step.
    const idx = Math.min(value, RANGE_STOPS.length) - 1;
    const [r, g, b] = RANGE_STOPS[Math.round(idx * (RANGE_STOPS.length - 1) / Math.max(max - 1, 1))];
    return `rgb(${r}, ${g}, ${b})`;
  }
  const t = Math.sqrt(value / max);
  const r = Math.round(30 + t * (255 - 30));
  const g = Math.round(80 + t * (40 - 80));
  const b = Math.round(220 + t * (100 - 220));
  return `rgb(${r}, ${g}, ${b})`;
}

function divergingBg(value, absMax) {
  if (!value || !absMax) return NEUTRAL_CELL;
  const steps = value < 0 ? LOSS_STEPS : WIN_STEPS;
  const t = Math.min(1, Math.sqrt(Math.abs(value) / absMax));
  return steps[Math.max(0, Math.min(steps.length - 1, Math.ceil(t * steps.length) - 1))];
}

function ChipGroup({ label, keys, labels, selected, onToggle }) {
  return (
    <div className="range-fgroup">
      <div className="range-flabel">{label}</div>
      <div className="range-chips">
        {keys.map(k => {
          const on = selected.includes(k);
          return (
            <button
              key={k}
              type="button"
              className={`range-chip${on ? ' on' : ''}`}
              aria-pressed={on}
              onClick={() => onToggle(k)}
            >
              <span className="range-box" aria-hidden="true" />{labels[k] || k}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function RangeGrid({ handsHistory = [] }) {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [mode, setMode] = useState('count');
  // Click a "times played" key to highlight only the hands played that many
  // times (and dim the rest); only meaningful in count mode.
  const [selectedCount, setSelectedCount] = useState(null);

  const toggle = (group, key) => setFilters(f => {
    const cur = f[group];
    return { ...f, [group]: cur.includes(key) ? cur.filter(k => k !== key) : [...cur, key] };
  });

  const known = useMemo(() => handsHistory.filter(h => h.c1 && h.c2), [handsHistory]);
  const hands = useMemo(() => filterRangeHands(known, filters), [known, filters]);
  const cells = useMemo(() => aggregateRange(hands), [hands]);

  const modeSpec = COLOUR_MODES.find(m => m.key === mode) || COLOUR_MODES[0];
  const isDiverging = modeSpec.kind === 'diverging';
  const counts = Object.values(cells).map(c => c.count);
  const maxCount = Math.max(1, ...counts);
  const values = Object.values(cells).map(c => cellValue(c, mode)).filter(v => v != null);
  const max = values.length ? Math.max(...values) : 1;
  const absMax = values.length ? Math.max(...values.map(v => Math.abs(v))) : 1;
  const isDefault = JSON.stringify(filters) === JSON.stringify(DEFAULT_FILTERS);

  const reset = () => { setFilters(DEFAULT_FILTERS); setSelectedCount(null); };
  const changeMode = (key) => { setMode(key); setSelectedCount(null); };

  // Every metric for one cell, so switching colour mode is never the only way to
  // read a number.
  const cellTitle = (label, cell) => {
    if (!cell) return `${label}: no hands`;
    const avg = cellValue(cell, 'avgBb');
    return [
      `${label}: ${cell.count} hand${cell.count !== 1 ? 's' : ''}`,
      `${cellValue(cell, 'raisePct')}% raised/3-bet`,
      avg == null ? 'bb unknown' : `${avg} bb avg preflop`,
      `net ${cell.netSum >= 0 ? '+' : ''}${cell.netSum.toLocaleString()}`,
    ].join(' · ');
  };

  return (
    <div className="chart-card chart-card-x2">
      <h3 style={{ margin: '0 0 8px' }}>Preflop Range Grid</h3>
      <div className="range-panel">
        <div className="range-side">
          <div className="range-fgroup">
            <div className="range-flabel">Colour by</div>
            <div className="range-seg">
              {COLOUR_MODES.map(m => (
                <button
                  key={m.key}
                  type="button"
                  className={mode === m.key ? 'on' : ''}
                  aria-pressed={mode === m.key}
                  onClick={() => changeMode(m.key)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <ChipGroup
            label="Entered pot" keys={ENTRY_KEYS} labels={ENTRY_LABELS}
            selected={filters.entry} onToggle={(k) => toggle('entry', k)}
          />
          <ChipGroup
            label="Position" keys={POS_KEYS} labels={{}}
            selected={filters.pos} onToggle={(k) => toggle('pos', k)}
          />
          <ChipGroup
            label="Invested" keys={INVESTED_KEYS}
            labels={Object.fromEntries(INVESTED_BUCKETS.map(b => [b.key, b.label]))}
            selected={filters.invested} onToggle={(k) => toggle('invested', k)}
          />
          <ChipGroup
            label="Outcome" keys={OUTCOME_KEYS} labels={OUTCOME_LABELS}
            selected={filters.outcome} onToggle={(k) => toggle('outcome', k)}
          />
          <div className="range-fgroup" style={{ marginBottom: 0 }}>
            <button
              type="button"
              className={`range-chip${filters.showdownOnly ? ' on' : ''}`}
              aria-pressed={filters.showdownOnly}
              onClick={() => setFilters(f => ({ ...f, showdownOnly: !f.showdownOnly }))}
            >
              <span className="range-box" aria-hidden="true" />Showdown only
            </button>
          </div>
        </div>

        <div className="range-main">
          <div className="range-count">
            {hands.length} of {known.length} hands
            {!isDefault && (
              <button type="button" className="range-reset" onClick={reset}>Reset</button>
            )}
          </div>

          {hands.length === 0 ? (
            <div className="range-empty">No hands match these filters.</div>
          ) : (
            <div className="range-grid-wrap">
              <div className="range-grid">
                {RANKS_DESC.map((rowR, i) => RANKS_DESC.map((colR, j) => {
                  const label = i === j ? rowR + rowR : i < j ? rowR + colR + 's' : colR + rowR + 'o';
                  const cell = cells[label];
                  const count = cell?.count || 0;
                  const value = cellValue(cell, mode);
                  const selecting = mode === 'count' && selectedCount != null;
                  const isMatch = selecting && count === selectedCount;
                  let opacity = count > 0 ? 0.35 + 0.65 * Math.sqrt(count / maxCount) : undefined;
                  if (selecting && !isMatch) opacity = (opacity ?? 1) * 0.15;
                  else if (isMatch) opacity = count > 0 ? Math.max(opacity, 0.92) : 0.85;
                  const background = value == null
                    ? NEUTRAL_CELL
                    : isDiverging ? divergingBg(value, absMax) : sequentialBg(value, max);
                  return (
                    <div
                      key={label}
                      title={cellTitle(label, cell)}
                      className={`range-cell${count > 0 ? ' played' : ''}${isMatch ? ' rc-match' : ''}`}
                      style={{ background, opacity }}
                    >
                      {label}
                    </div>
                  );
                }))}
              </div>

              <div className="range-legend">
                {isDiverging ? (
                  <div className="range-legend-bar">
                    <span className="range-legend-label">−{absMax.toLocaleString()}</span>
                    {[...LOSS_STEPS].reverse().map(c => (
                      <div key={c} className="range-swatch" style={{ background: c }} />
                    ))}
                    <div className="range-swatch" style={{ background: NEUTRAL_CELL }} />
                    {WIN_STEPS.map(c => (
                      <div key={c} className="range-swatch" style={{ background: c }} />
                    ))}
                    <span className="range-legend-label">+{absMax.toLocaleString()}</span>
                    <span className="range-legend-caption">{modeSpec.caption}</span>
                  </div>
                ) : mode === 'count' && max <= 10 ? (
                  <div className="range-legend-steps">
                    {Array.from({ length: max + 1 }, (_, n) => (
                      <div
                        key={n}
                        className={`range-step clickable${selectedCount === n ? ' selected' : ''}`}
                        onClick={() => setSelectedCount(prev => (prev === n ? null : n))}
                        role="button" tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedCount(prev => (prev === n ? null : n));
                          }
                        }}
                        title={`Highlight hands played ${n} time${n !== 1 ? 's' : ''}`}
                      >
                        <div className="range-swatch" style={{ background: n === 0 ? NEUTRAL_CELL : sequentialBg(n, max) }} />
                        <span>{n}</span>
                      </div>
                    ))}
                    <span className="range-legend-caption">{modeSpec.caption}</span>
                  </div>
                ) : (
                  <div className="range-legend-bar">
                    <span className="range-legend-label">0</span>
                    <div className="range-legend-gradient" />
                    <span className="range-legend-label">{max.toLocaleString()}</span>
                    <span className="range-legend-caption">{modeSpec.caption}</span>
                  </div>
                )}
                <p className="range-legend-help">
                  {mode === 'count' && max <= 10 && <>Click a count to highlight those hands · </>}
                  Suited upper-right · pairs diagonal · offsuit lower-left · hover a cell for every metric
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
