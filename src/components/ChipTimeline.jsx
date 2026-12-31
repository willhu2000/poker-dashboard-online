import { useState } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer,
} from 'recharts';
import { fmtChips, fmtCompact, fmtDateShort, fmtNet, plural, spansYears } from '../format.js';
import {
  ChartTooltip, chartColor, chartHeight, chartMargin, denseLineProps, gridProps,
  lineTooltipProps, xAxisProps, yAxisProps, zeroLineProps,
} from '../chartTheme.js';
import { Segmented } from './ui.jsx';

// Chronological ordering: session date, then session id (keeps two same-day
// sessions from interleaving), then hand number.
function chrono(a, b) {
  return ((a.sessionDate || '').localeCompare(b.sessionDate || '')) ||
    String(a.sessionId ?? '').localeCompare(String(b.sessionId ?? '')) ||
    (a.num - b.num);
}

// Builds a chronological series of the player's chips.
//   mode 'stack': the table stack entering each hand, which resets to 0 between
//     sessions — every session reads as its own segment.
//   mode 'net': cumulative profit carried across sessions. Uses the exact
//     per-hand `net` recorded by the analyser (v10+, rebuy-proof); for older
//     data without it, falls back to stack deltas against a per-session
//     baseline (which mid-session rebuys can distort).
// Every point carries `sid` so the chart can mark where a session starts.
function buildChipTimeline(handsHistory, mode) {
  if (mode === 'net') {
    const all = handsHistory.slice().sort(chrono);
    if (all.length && all.every(h => h.net != null)) {
      let total = 0;
      return all.map((h, idx) => {
        total += h.net;
        return { i: idx, value: total, kind: 'net', hand: h.num, sessionDate: h.sessionDate, sid: h.sessionId ?? '_single' };
      });
    }
  }

  const hands = handsHistory.filter(h => h.stack != null).slice().sort(chrono);
  if (!hands.length) return [];

  const points = [];
  let i = 0;

  if (mode === 'net') {
    // Legacy fallback: stack − first stack seen that session, carried forward.
    let prevSession = null;
    let carried = 0;
    let baseline = 0;
    let sessionNet = 0;
    for (const h of hands) {
      const sid = h.sessionId ?? '_single';
      if (sid !== prevSession) {
        if (prevSession !== null) carried += sessionNet;
        baseline = h.stack;
        sessionNet = 0;
      }
      sessionNet = h.stack - baseline;
      points.push({ i: i++, value: carried + sessionNet, kind: 'net', hand: h.num, sessionDate: h.sessionDate, sid });
      prevSession = sid;
    }
    return points;
  }

  let prevSession = null;
  let prevDate = null;
  for (const h of hands) {
    const sid = h.sessionId ?? '_single';
    if (prevSession !== null && sid !== prevSession) {
      // Logged out of the previous session → drop to 0 before the next buy-in.
      points.push({ i: i++, value: 0, reset: true, sessionDate: prevDate, sid: prevSession });
    }
    points.push({ i: i++, value: h.stack, hand: h.num, sessionDate: h.sessionDate, sid });
    prevSession = sid;
    prevDate = h.sessionDate;
  }
  return points;
}

// Index of the first hand of every session, in order.
function sessionStarts(points) {
  const starts = [];
  let prev = null;
  for (const p of points) {
    if (p.sid !== prev) starts.push(p);
    prev = p.sid;
  }
  return starts;
}

const MODES = [
  { value: 'net', label: 'Net profit' },
  { value: 'stack', label: 'Stack' },
];

// `mode` / `onModeChange` make the switch controllable so the choice survives
// the chart being unmounted; without them it keeps its own, starting at
// `defaultMode`. `name` is the player, for the third-person caption.
export default function ChipTimeline({ handsHistory, isViewer = false, name = null, mode: modeProp = null, onModeChange = null, defaultMode = 'stack' }) {
  const [ownMode, setOwnMode] = useState(defaultMode);
  const mode = modeProp || ownMode;
  const setMode = (m) => { if (onModeChange) onModeChange(m); else setOwnMode(m); };

  const data = buildChipTimeline(handsHistory, mode);
  const isNet = mode === 'net';
  const whose = isViewer ? 'Your' : name ? `${name}’s` : 'Their';
  const starts = sessionStarts(data);
  const manySessions = starts.length > 1;
  // Sessions from more than one calendar year: dates carry their year.
  const dated = { year: spansYears(starts.map(s => s.sessionDate)) };

  const title = isNet ? 'Net profit over time' : 'Chip stack over time';
  const sub = isNet
    ? `${whose} running total of chips won and lost${manySessions ? ', carried across sessions' : ''}.`
    : `${whose} stack going into each hand${manySessions ? '. It drops to 0 between sessions' : ''}.`;

  // The chart's accessible name: what it is, and the shape of the line in words
  // (the plot itself is a Tab stop that screen readers would otherwise read as
  // a run of axis ticks).
  const fmtValue = isNet ? fmtNet : fmtChips;
  const played = data.filter(d => !d.reset);
  const summary = played.length < 2 ? title : (
    `${title}: starts at ${fmtValue(played[0].value)}, lowest ${fmtValue(Math.min(...played.map(d => d.value)))}, `
    + `highest ${fmtValue(Math.max(...played.map(d => d.value)))}, ends at ${fmtValue(played[played.length - 1].value)} `
    + `after ${plural(played.length, 'hand')}.`
  );

  const peak = data.reduce((m, d) => Math.max(m, Math.abs(d.value)), 0);
  const fmtTick = peak >= 10000
    ? (v) => fmtCompact(v, isNet)
    : (v) => (isNet ? fmtNet(v) : fmtChips(v));

  // Sessions are the natural x ticks; within one session, count hands instead.
  const xTicks = manySessions
    ? { ticks: starts.map(s => s.i), tickFormatter: (i) => fmtDateShort(data[i]?.sessionDate, dated), interval: 'preserveStartEnd' }
    : { tickCount: 7, allowDecimals: false, tickFormatter: (i) => (data[i]?.hand != null ? `#${data[i].hand}` : '') };

  return (
    <div className="chart chip-timeline">
      <div className="chart-head chip-timeline-head">
        <div>
          <h3 className="section-heading">{title}</h3>
          <p className="section-sub">{sub}</p>
        </div>
        <Segmented label="Chart shows" options={MODES} value={mode} onChange={setMode} />
      </div>
      {data.length < 2 ? (
        <p className="empty-inline">Not enough hands yet to draw a line.</p>
      ) : (
        <ResponsiveContainer width="100%" height={chartHeight.md}>
          <LineChart data={data} margin={chartMargin} title={summary}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="i" type="number" domain={[0, data.length - 1]} {...xAxisProps} {...xTicks} />
            <YAxis {...yAxisProps} tickFormatter={fmtTick} />
            {manySessions && starts.slice(1).map(s => (
              <ReferenceLine key={s.i} x={s.i} stroke={chartColor.grid} />
            ))}
            <ReferenceLine {...zeroLineProps} />
            <Tooltip
              {...lineTooltipProps}
              content={(
                <ChartTooltip
                  formatLabel={(_, payload) => {
                    const d = payload[0]?.payload;
                    if (!d) return '';
                    const date = d.sessionDate ? fmtDateShort(d.sessionDate, dated) : '';
                    if (d.reset) return `${date} — cashed out`;
                    return date ? `Hand #${d.hand}, ${date}` : `Hand #${d.hand}`;
                  }}
                  formatValue={(v) => (isNet ? fmtNet(v) : `${fmtChips(v)} chips`)}
                />
              )}
            />
            <Line dataKey="value" name={isNet ? 'Net profit' : 'Stack'} {...denseLineProps()} activeDot={{ r: 4, fill: chartColor.series[0], stroke: chartColor.surface, strokeWidth: 2 }} />
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
