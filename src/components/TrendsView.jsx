import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer,
  ReferenceLine, CartesianGrid,
} from 'recharts';
import { resolveAlias, resolveDisplayName } from '../playerConfig.js';
import { colorFor } from '../colors.js';
import { viewToHash } from '../routes.js';
import { Avatar, Icon, PageHeader, PlayerLabel, Term } from './ui.jsx';
import {
  ChartTooltip, chartColor, chartHeight, chartMargin, gridProps, hollowDotProps,
  lineProps, lineTooltipProps, xAxisProps, yAxisProps, zeroLineProps,
} from '../chartTheme.js';
import {
  fmtAF, fmtChips, fmtCompact, fmtDateLong, fmtDateShort, fmtDec, fmtNet, fmtPct,
  parseLocalDate, plural,
} from '../format.js';
import { getPref, setPref } from '../uiPrefs.js';

// Trends: how results and playing style move from one session to the next.
// Highlighted players are drawn in their own colour; everyone else stays on
// every chart as a thin neutral line, for context rather than for reading.

const SMALL_SAMPLE_THRESHOLD = 20; // hands dealt per session below which a marker is "noisy"
const AF_INFINITE = 99;            // the analyser's "never called" sentinel
const X_AXIS_H = 30;               // fixed, so the end labels can be placed beside the plot
const MAX_END_LABELS = 8;
const MAX_FULL_LINES = 6;          // beyond this, only one highlighted line is drawn at full strength
const HIGHLIGHT_PREF = 'trends.highlight';   // 'all' | [names]; unset → the default below

const pct = (v) => fmtPct(v);
const pctDelta = (d) => fmtDec(d, 1, true);

// One entry per charted stat. `improveDir` is the direction most players want;
// `tick(value, decimals)` formats that chart's axis.
const METRICS = [
  {
    key: 'netChips', label: 'Net', term: 'netChips', improveDir: 'up', width: 'tr-half',
    title: 'Net per session',
    sub: 'Bottom line per session.',
    value: fmtNet, delta: fmtNet,
  },
  {
    key: 'winRate', label: 'Win %', term: 'winRate', improveDir: 'up', width: 'tr-half',
    title: 'Pots won',
    sub: <><Term k="winRate">Win %</Term>: % of dealt hands you collected the pot.</>,
    value: pct, delta: pctDelta, tick: fmtPct,
  },
  {
    key: 'vpip', label: 'VPIP', term: 'vpip', improveDir: 'down', width: 'tr-third',
    title: 'Hands played',
    sub: <>Lower <Term k="vpip">VPIP</Term> = tighter range. Most casual players bleed chips by playing too many hands.</>,
    value: pct, delta: pctDelta, tick: fmtPct,
  },
  {
    key: 'pfr', label: 'PFR', term: 'pfr', improveDir: 'up', width: 'tr-third',
    title: 'Preflop raises',
    sub: <>Higher <Term k="pfr">PFR</Term> (within VPIP) = more aggressive entries. Limping is generally weaker than raising.</>,
    value: pct, delta: pctDelta, tick: fmtPct,
  },
  {
    key: 'af', label: 'AF', term: 'af', improveDir: 'up', width: 'tr-third',
    title: 'Aggression',
    sub: <>Higher <Term k="af">AF</Term> = more bets/raises vs calls postflop. Aggression wins pots without showdown.</>,
    value: fmtAF, delta: (d) => fmtDec(d, 2, true), tick: (v, dp) => fmtDec(v, Math.max(dp, 1)),
  },
];

const sessionDate = (s) => s.gameDate || s.uploadedAt || '';

function delta(first, last) {
  if (first == null || last == null) return null;
  return +(last - first).toFixed(2);
}

// "Jan 9 – Feb 27, 2026" for the sessions on the page.
function dateSpan(sessions) {
  const dates = sessions.map(s => parseLocalDate(sessionDate(s))).filter(Boolean);
  if (!dates.length) return null;
  const first = dates[0];
  const last = dates[dates.length - 1];
  if (first.getFullYear() === last.getFullYear()) return `${fmtDateShort(first)} – ${fmtDateShort(last)}, ${last.getFullYear()}`;
  return `${fmtDateShort(first)}, ${first.getFullYear()} – ${fmtDateShort(last)}, ${last.getFullYear()}`;
}

// A value axis with round ends and ticks, computed here (rather than left to
// Recharts) so every chart gets round numbers and the labels at the line ends
// can be placed against the same scale. `dp` is the decimals a tick needs.
function niceScale(min, max, count = 5) {
  if (!(max > min)) { min -= 1; max += 1; }
  const raw = (max - min) / (count - 1);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  const step = +((n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow).toFixed(6);
  const lo = +(Math.floor(min / step + 1e-9) * step).toFixed(6);
  const hi = +(Math.ceil(max / step - 1e-9) * step).toFixed(6);
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(6));
  return { lo, hi, ticks, dp: (String(step).split('.')[1] || '').length };
}

// Per-point marker: a ring when the player had fewer than SMALL_SAMPLE_THRESHOLD
// hands that session (the `<key>s` flag), solid otherwise.
const dotRenderer = (dataKey, color) => {
  const solid = lineProps(color).dot;
  const hollow = hollowDotProps(color);
  return function TrendDot({ cx, cy, payload, index }) {
    if (cx == null || cy == null || payload?.[dataKey] == null) return <g key={index} />;
    return <circle key={index} cx={cx} cy={cy} {...(payload[`${dataKey}s`] ? hollow : solid)} />;
  };
};

// The shared tooltip, listing highlighted players only. The context lines are
// marked tooltipType="none" as well, but the chart's keyboard cursor still
// reports every series, so the list is filtered here where it is drawn.
function TrendTip({ payload, only, ...rest }) {
  return <ChartTooltip {...rest} payload={payload?.filter(item => only.includes(item.name))} />;
}

// One line chart: highlighted players in their colour on top, the rest as thin
// neutral context that stays out of the tooltip.
function TrendChart({ rows, players, highlighted, emphasis, height, describe, tick, value, yScale, zeroLine, markSmall }) {
  const context = players.filter(p => !highlighted.includes(p.name));
  // With many players highlighted, one line is read at a time: the emphasised
  // one (a pointed-at or focused chip, else the viewer) at full strength and
  // on top, the others dimmed and without point markers.
  const crowded = highlighted.length > MAX_FULL_LINES;
  const front = players
    .filter(p => highlighted.includes(p.name))
    .sort((a, b) => (a.name === emphasis) - (b.name === emphasis));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={rows} margin={chartMargin} title={describe}>
        <CartesianGrid {...gridProps} />
        <XAxis dataKey="label" {...xAxisProps} height={X_AXIS_H} />
        <YAxis
          {...yAxisProps}
          tickFormatter={tick}
          domain={yScale ? [yScale.lo, yScale.hi] : ['auto', 'auto']}
          ticks={yScale?.ticks}
        />
        {zeroLine && <ReferenceLine {...zeroLineProps} />}
        <Tooltip
          {...lineTooltipProps}
          content={<TrendTip only={highlighted} sort formatLabel={(label, payload) => payload?.[0]?.payload?.full ?? label} formatValue={value} />}
        />
        {context.map(p => (
          <Line
            key={p.key}
            dataKey={p.key}
            name={p.name}
            type="linear"
            stroke={chartColor.neutral}
            strokeWidth={1}
            strokeOpacity={0.4}
            dot={false}
            activeDot={false}
            tooltipType="none"
            legendType="none"
            isAnimationActive={false}
            connectNulls
          />
        ))}
        {front.map(p => {
          const color = colorFor(p.name);
          const dim = crowded && p.name !== emphasis;
          return (
            <Line
              key={p.key}
              dataKey={p.key}
              name={p.name}
              {...lineProps(color)}
              strokeOpacity={dim ? (emphasis ? 0.35 : 0.6) : 1}
              dot={dim ? false : markSmall ? dotRenderer(p.key, color) : lineProps(color).dot}
              connectNulls
            />
          );
        })}
      </LineChart>
    </ResponsiveContainer>
  );
}

export default function TrendsView({ sessions, playerConfig }) {
  // Resolve a raw CSV name → display name, the way mergeSessions does: alias
  // first, then drop players hidden by canonical name (playerConfig.hidden,
  // "canonical names to exclude from views"), then rename. A hidden player
  // resolves to null and is left out of everything here — chips, lines, the
  // table and the player count. Memoised so it has a stable identity across
  // renders (only changes with playerConfig), letting the memos below depend
  // on it directly.
  const displayName = useCallback((raw) => {
    const canonical = resolveAlias(raw, playerConfig);
    if ((playerConfig?.hidden || []).includes(canonical)) return null;
    return resolveDisplayName(canonical, playerConfig);
  }, [playerConfig]);

  // Sessions come newest-first from loadSessions(); sort ascending by gameDate.
  const orderedSessions = useMemo(() => {
    return [...sessions].sort((a, b) => sessionDate(a).localeCompare(sessionDate(b)));
  }, [sessions]);

  // Everyone who appears, with hands played across all sessions (display names),
  // most hands first. `key` is the row field their values are stored under — an
  // index, because a player name is not a safe Recharts dataKey ("A.J" is a path).
  const allPlayers = useMemo(() => {
    const totals = {};
    for (const s of orderedSessions) {
      for (const [rawName, sp] of Object.entries(s.stats?.players || {})) {
        const name = displayName(rawName);
        if (name == null) continue;   // hidden
        totals[name] = (totals[name] || 0) + (sp.handsDealt || 0);
      }
    }
    return Object.entries(totals)
      .map(([name, hands]) => ({ name, hands }))
      .sort((a, b) => b.hands - a.hands)
      .map((p, i) => ({ ...p, key: `p${i}` }));
  }, [orderedSessions, displayName]);

  // "You": the configured viewer, else whoever the stored sessions were viewed as.
  const viewerName = useMemo(() => {
    const known = (name) => allPlayers.some(p => p.name === name);
    if (playerConfig?.viewer) {
      const name = resolveDisplayName(playerConfig.viewer, playerConfig);
      if (known(name)) return name;
    }
    const counts = {};
    for (const s of orderedSessions) {
      if (s.viewerName) {
        const name = displayName(s.viewerName);
        if (name != null) counts[name] = (counts[name] || 0) + 1;
      }
    }
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    return best && known(best) ? best : null;
  }, [allPlayers, orderedSessions, playerConfig, displayName]);

  // Highlighted players: 'all', a list of names, or null for the default — the
  // viewer, or the three regulars when nobody is marked as "me". The choice is
  // remembered between visits ('all' as such, so players who join later are in
  // it too); a remembered list that matches nobody any more counts as no choice.
  const [picked, setPicked] = useState(() => {
    const saved = getPref(HIGHLIGHT_PREF, null);
    if (saved === 'all') return 'all';
    return Array.isArray(saved) && allPlayers.some(p => saved.includes(p.name)) ? saved : null;
  });
  const selected = useMemo(() => {
    if (picked === 'all') return allPlayers.map(p => p.name);
    const wanted = picked ?? (viewerName ? [viewerName] : allPlayers.slice(0, 3).map(p => p.name));
    return allPlayers.filter(p => wanted.includes(p.name)).map(p => p.name);   // names that left the roster drop out
  }, [picked, viewerName, allPlayers]);

  const choose = (names) => {
    const next = names.length > 0 && names.length === allPlayers.length ? 'all' : names;
    setPicked(next);
    setPref(HIGHLIGHT_PREF, names.length === 0 ? undefined : next);   // "none" is for now, not for next time
  };
  const togglePlayer = (name) => {
    choose(selected.includes(name) ? selected.filter(n => n !== name) : [...selected, name]);
  };
  // Which highlighted line stands out when more than MAX_FULL_LINES are drawn:
  // the chip or legend entry being pointed at or focused, else the viewer.
  const [hot, setHot] = useState(null);
  const crowded = selected.length > MAX_FULL_LINES;
  const emphasis = hot && selected.includes(hot) ? hot : (viewerName && selected.includes(viewerName) ? viewerName : null);
  const warm = (name) => (crowded ? { onPointerEnter: () => setHot(name), onPointerLeave: () => setHot(null), onFocus: () => setHot(name), onBlur: () => setHot(null) } : {});

  // The buttons in the "nobody highlighted" state remove themselves when used;
  // focus then moves to the first highlighted chip instead of falling to <body>.
  const pickerRef = useRef(null);
  const refocus = useRef(false);
  const chooseFromEmptyState = (names) => { refocus.current = true; choose(names); };
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    pickerRef.current?.querySelector('.chip[aria-pressed="true"]')?.focus({ preventScroll: true });
  }, [selected]);

  // Per-session × per-metric rows for every player:
  // rows[i] = { label, full, p0: number|null, p0s: small-sample flag, … }
  const seriesByMetric = useMemo(() => {
    const out = {};
    for (const m of METRICS) {
      out[m.key] = orderedSessions.map(s => {
        const row = { label: fmtDateShort(sessionDate(s)), full: fmtDateLong(sessionDate(s)) };
        // Build a display-name → stats lookup for this session
        const byDisplay = {};
        for (const [rawName, sp] of Object.entries(s.stats?.players || {})) {
          const dn = displayName(rawName);
          if (dn == null) continue;   // hidden
          // If multiple raw names map to the same display name, merge accumulators
          if (!byDisplay[dn]) byDisplay[dn] = { ...sp };
          else {
            byDisplay[dn].handsDealt = (byDisplay[dn].handsDealt || 0) + (sp.handsDealt || 0);
            byDisplay[dn][m.key] = sp[m.key] ?? byDisplay[dn][m.key];
          }
        }
        for (const p of allPlayers) {
          const sp = byDisplay[p.name];
          if (!sp || (sp.handsDealt || 0) === 0) {
            row[p.key] = null;
          } else {
            row[p.key] = sp[m.key] ?? null;
            if ((sp.handsDealt || 0) < SMALL_SAMPLE_THRESHOLD) row[`${p.key}s`] = true;
          }
        }
        return row;
      });
    }
    // An infinite AF (no calls that session) cannot sit on a linear axis: draw it
    // just above the highest real value and let the tooltip say ∞.
    let top = 0;
    for (const row of out.af) for (const p of allPlayers) if (row[p.key] != null && row[p.key] !== AF_INFINITE) top = Math.max(top, row[p.key]);
    const ceiling = top > 0 ? +(top * 1.15).toFixed(2) : 2;
    for (const row of out.af) {
      for (const p of allPlayers) {
        if (row[p.key] === AF_INFINITE) { row[p.key] = ceiling; row[`${p.key}inf`] = true; }
      }
    }
    return out;
  }, [orderedSessions, allPlayers, displayName]);

  // Running cumulative net chips per player across sessions.
  const cumulativeData = useMemo(() => {
    const running = {};
    for (const p of allPlayers) running[p.name] = 0;
    return orderedSessions.map(s => {
      const row = { label: fmtDateShort(sessionDate(s)), full: fmtDateLong(sessionDate(s)) };
      const byDisplay = {};
      for (const [rawName, sp] of Object.entries(s.stats?.players || {})) {
        const dn = displayName(rawName);
        if (dn == null) continue;   // hidden
        byDisplay[dn] = (byDisplay[dn] ?? 0) + (sp.netChips ?? 0);
      }
      for (const p of allPlayers) {
        if (byDisplay[p.name] != null) running[p.name] = (running[p.name] || 0) + byDisplay[p.name];
        row[p.key] = running[p.name] ?? 0;
      }
      return row;
    });
  }, [orderedSessions, allPlayers, displayName]);

  // First→last per (player, metric), skipping sessions where the player wasn't
  // dealt in. Every player gets a row, highlighted or not.
  const movement = useMemo(() => {
    const rows = [];
    for (const { name } of allPlayers) {
      const valuesByMetric = {};
      for (const m of METRICS) valuesByMetric[m.key] = [];
      for (const s of orderedSessions) {
        // Find this display-named player in the session's raw data
        const sp = Object.entries(s.stats?.players || {}).find(([raw]) => displayName(raw) === name)?.[1];
        if (!sp || (sp.handsDealt || 0) === 0) continue;
        for (const m of METRICS) {
          const v = sp[m.key];
          if (v != null && !Number.isNaN(v)) valuesByMetric[m.key].push(v);
        }
      }
      const ends = {};
      let sessionsPlayed = 0;
      for (const m of METRICS) {
        const arr = valuesByMetric[m.key];
        ends[m.key] = arr.length >= 2 ? [arr[0], arr[arr.length - 1]] : null;
        sessionsPlayed = Math.max(sessionsPlayed, arr.length);
      }
      rows.push({ name, sessionsPlayed, ends });
    }
    return rows;
  }, [orderedSessions, allPlayers, displayName]);

  if (orderedSessions.length < 2) {
    return (
      <div className="trends">
        <PageHeader title="Trends" />
        <div className="empty-state">
          <Icon name="trending-up" />
          <div className="empty-title">Trends need two sessions</div>
          <div className="empty-body">
            Add another session and this page will show how results and playing style change from one night to the next.
          </div>
        </div>
      </div>
    );
  }

  // The running total: explicit scale, so the names at the line ends line up with it.
  const highlighted = allPlayers.filter(p => selected.includes(p.name));
  const totals = cumulativeData.flatMap(row => allPlayers.map(p => row[p.key]));
  const scale = niceScale(Math.min(0, ...totals), Math.max(0, ...totals));
  const netTick = (rows) => {
    const peak = Math.max(...rows.flatMap(row => allPlayers.map(p => Math.abs(row[p.key] ?? 0))));
    return peak >= 10000 ? (v) => fmtCompact(v, true) : fmtNet;
  };
  // Round axes for the per-session charts, over everyone drawn (context included).
  const scaleFor = (m) => {
    const values = seriesByMetric[m.key].flatMap(row => allPlayers.map(p => row[p.key])).filter(v => v != null);
    if (!values.length) return undefined;
    return m.key === 'netChips'
      ? niceScale(Math.min(0, ...values), Math.max(0, ...values))
      : niceScale(Math.min(...values), Math.max(...values));
  };
  const runHeight = chartHeight.lg;
  const lastRow = cumulativeData[cumulativeData.length - 1];
  const plotTop = chartMargin.top;
  const plotBottom = runHeight - X_AXIS_H;
  const ends = highlighted.length <= MAX_END_LABELS
    ? highlighted
      .map(p => ({ ...p, total: lastRow[p.key], y: plotTop + ((scale.hi - lastRow[p.key]) / (scale.hi - scale.lo)) * (plotBottom - plotTop) }))
      .sort((a, b) => a.y - b.y)
    : [];
  // Keep neighbouring labels a line apart: push down, then back up off the floor.
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 18);
  for (let i = ends.length - 1; i >= 0; i--) {
    const limit = i === ends.length - 1 ? plotBottom : ends[i + 1].y - 18;
    ends[i].y = Math.min(ends[i].y, limit);
  }
  const endsWidth = Math.min(200, Math.max(96, ...ends.map(p => (p.name.length + fmtNet(p.total).length) * 7 + 28)));

  const span = dateSpan(orderedSessions);
  const everyone = selected.length === allPlayers.length;
  const nobody = selected.length === 0;

  return (
    <div className="trends">
      <PageHeader
        title="Trends"
        meta={(
          <>
            <span className="num">{plural(orderedSessions.length, 'session')}</span>
            {span && <span className="num">{span}</span>}
            <span className="num">{plural(allPlayers.length, 'player')}</span>
          </>
        )}
      />

      <div className="tr-picker">
        <div className="tr-picker-head">
          <span className="t-label" id="tr-picker-label">Highlight players</span>
          <span className="cluster">
            {/* aria-disabled, not disabled: the button just pressed must keep the focus */}
            <button type="button" className="btn btn-ghost btn-sm" aria-disabled={everyone} onClick={() => { if (!everyone) choose(allPlayers.map(p => p.name)); }}>All</button>
            <button type="button" className="btn btn-ghost btn-sm" aria-disabled={nobody} onClick={() => { if (!nobody) choose([]); }}>None</button>
          </span>
        </div>
        <div className="cluster" role="group" aria-labelledby="tr-picker-label" ref={pickerRef}>
          {allPlayers.map(p => (
            <button
              key={p.name}
              type="button"
              className="chip"
              aria-pressed={selected.includes(p.name)}
              onClick={() => togglePlayer(p.name)}
              {...warm(p.name)}
            >
              <Avatar name={p.name} size="xs" decorative />
              {p.name}
              <span className="chip-count">{fmtChips(p.hands)}<span className="sr-only"> {p.hands === 1 ? 'hand' : 'hands'}</span></span>
            </button>
          ))}
        </div>
        <p className="t-caption tr-picker-note">
          Sorted by hands played. Everyone else stays on each chart as a thin grey line, and has a row in the table
          below. Hollow dots mark sessions where that player was dealt fewer than {SMALL_SAMPLE_THRESHOLD} hands (noisy).
          {crowded && ` With more than ${MAX_FULL_LINES} highlighted, point at a player to bring their line forward.`}
        </p>
      </div>

      <div className="tr-grid">
        {selected.length === 0 ? (
          <div className="panel tr-full">
            <div className="empty-state">
              <Icon name="users" />
              <div className="empty-title">Nobody is highlighted</div>
              <div className="empty-body">Choose one or more players above to draw their lines. The table below still has everyone.</div>
              <div className="empty-actions">
                {viewerName && <button type="button" className="btn" onClick={() => chooseFromEmptyState([viewerName])}>Highlight {viewerName}</button>}
                <button type="button" className="btn" onClick={() => chooseFromEmptyState(allPlayers.map(p => p.name))}>Highlight everyone</button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="panel tr-full">
              <div className="chart-head">
                <h2 className="chart-title">Running total</h2>
                <div className="chart-sub">Cumulative net chips after each session — who&apos;s actually up overall?</div>
              </div>
              <div className={`legend tr-legend${ends.length ? ' only-narrow' : ''}`}>
                {highlighted.map(p => (
                  <span key={p.name} className="legend-item" onPointerEnter={warm(p.name).onPointerEnter} onPointerLeave={warm(p.name).onPointerLeave}>
                    <span className="legend-key legend-key-line" style={{ '--series': colorFor(p.name) }} />
                    {p.name} <b className="num">{fmtNet(lastRow[p.key])}</b>
                  </span>
                ))}
              </div>
              <div className="tr-run">
                <div className="tr-run-chart">
                  <TrendChart
                    rows={cumulativeData}
                    players={allPlayers}
                    highlighted={selected}
                    emphasis={emphasis}
                    height={runHeight}
                    describe="Cumulative net chips after each session"
                    tick={netTick(cumulativeData)}
                    value={fmtNet}
                    yScale={scale}
                    zeroLine
                  />
                </div>
                {ends.length > 0 && (
                  <div className="tr-ends only-wide" style={{ '--ends-w': `${endsWidth}px` }} aria-hidden="true">
                    {ends.map(p => (
                      <span key={p.name} className="tr-end" style={{ top: p.y }}>
                        <span className="legend-key legend-key-line" style={{ '--series': colorFor(p.name) }} />
                        {p.name} <b>{fmtNet(p.total)}</b>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {METRICS.map(m => {
              const yScale = scaleFor(m);
              return (
                <div key={m.key} className={`panel ${m.width}`}>
                  <div className="chart-head">
                    <h2 className="chart-title">{m.title}</h2>
                    <div className="chart-sub">{m.sub}</div>
                  </div>
                  <TrendChart
                    rows={seriesByMetric[m.key]}
                    players={allPlayers}
                    highlighted={selected}
                    emphasis={emphasis}
                    height={m.width === 'tr-half' ? chartHeight.md : chartHeight.sm}
                    describe={m.key === 'netChips' ? m.title : `${m.title} per session`}
                    tick={m.key === 'netChips' ? netTick(seriesByMetric.netChips) : (v) => m.tick(v, yScale?.dp ?? 0)}
                    value={m.key === 'af' ? (v, item) => (item?.payload?.[`${item.dataKey}inf`] ? '∞' : fmtAF(v)) : m.value}
                    yScale={yScale}
                    zeroLine={m.key === 'netChips'}
                    markSmall
                  />
                </div>
              );
            })}
          </>
        )}

        <div className="panel panel-flush tr-full">
          <div className="panel-head">
            <div>
              <h2 className="panel-title" id="tr-move-title">First session to last</h2>
              <div className="panel-sub">
                Where every player started and where they are now; the highlighted rows are the players drawn in
                colour above. Green is the direction most players want (lower VPIP, higher PFR, AF, win % and net).
                Sessions with fewer than {SMALL_SAMPLE_THRESHOLD} hands dealt are noisy, so read the changes with caution.
              </div>
            </div>
          </div>
          <div className="table-wrap tr-move-wrap">
            <table className="data-table tr-move" aria-labelledby="tr-move-title">
              <thead>
                <tr>
                  <th className="col-sticky">Player</th>
                  <th className="num">Sessions</th>
                  {METRICS.map(m => (
                    <th key={m.key} className="tr-metric" colSpan={2}><Term k={m.term}>{m.label}</Term></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {movement.map(r => {
                  const on = selected.includes(r.name);
                  return (
                    <tr key={r.name} className={on ? 'is-selected' : undefined}>
                      <th scope="row" className="col-sticky">
                        <a className="tr-who" href={viewToHash({ type: 'merged', selectedIds: null, tab: 'players', player: r.name })}>
                          <PlayerLabel name={r.name} you={r.name === viewerName} />
                        </a>
                        {on && <span className="sr-only"> (highlighted)</span>}
                      </th>
                      <td className="num">{fmtChips(r.sessionsPlayed)}</td>
                      {METRICS.map(m => {
                        const pair = r.ends[m.key];
                        if (!pair) return <td key={m.key} className="num muted" colSpan={2}>—</td>;
                        // An infinite AF at either end has no meaningful difference.
                        const d = m.key === 'af' && pair.includes(AF_INFINITE) ? null : delta(pair[0], pair[1]);
                        const better = d != null && d !== 0 && ((m.improveDir === 'up') === (d > 0));
                        const tone = d == null || d === 0 ? 'even' : better ? 'pos' : 'neg';
                        return (
                          <Fragment key={m.key}>
                            <td className="num tr-range">{m.value(pair[0])}<Icon name="arrow-right" />{m.value(pair[1])}</td>
                            <td className={`num tr-delta ${tone}`}>
                              {d == null ? '—' : m.delta(d)}
                              {d != null && d !== 0 && <span className="sr-only">{better ? ' (better)' : ' (worse)'}</span>}
                            </td>
                          </Fragment>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
