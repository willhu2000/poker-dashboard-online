// Recharts prop presets — the chart rules from DESIGN.md §9 as spreadable props,
// so every chart reads as one system. This file deliberately does not import
// Recharts: you import the components, and spread these onto them.
//
//   import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine } from 'recharts';
//   import { gridProps, xAxisProps, yAxisProps, zeroLineProps, lineProps, lineTooltipProps,
//            chartMargin, ChartTooltip } from '../chartTheme.js';
//
//   <LineChart data={rows} margin={chartMargin}>
//     <CartesianGrid {...gridProps} />
//     <XAxis dataKey="date" {...xAxisProps} />
//     <YAxis {...yAxisProps} tickFormatter={fmtCompact} />
//     <ReferenceLine {...zeroLineProps} />
//     <Tooltip {...lineTooltipProps} content={<ChartTooltip formatValue={fmtNet} />} />
//     {names.map(n => <Line key={n} dataKey={n} {...lineProps(colorFor(n))} />)}
//   </LineChart>
//
// Colours are CSS custom properties. Recharts writes them into SVG presentation
// attributes (stroke="var(--chart-grid)"), where var() resolves like anywhere
// else — so the tokens in 00-foundation.css stay the single source of truth.

export { default as ChartTooltip } from './components/ChartTooltip.jsx';

export const chartColor = {
  grid: 'var(--chart-grid)',       // hairline gridlines
  axis: 'var(--chart-axis)',       // baseline, zero line, crosshair
  tick: 'var(--chart-tick)',       // tick labels
  cursor: 'var(--chart-cursor)',   // hovered band behind a bar
  surface: 'var(--surface)',       // ring around dots (the panel the chart sits on)
  neutral: 'var(--chart-neutral)', // bars whose category is named on the axis
  win: 'var(--win)',
  lose: 'var(--lose)',
  // Non-player categories, in this order, never cycled. series[0] is also the
  // colour for a chart about one player (chip timeline, radar).
  series: ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'],
};

// Heights for <ResponsiveContainer height={…}>. They include the x-axis band.
export const chartHeight = { sm: 200, md: 260, lg: 320 };

// Room for the top tick label and the last x label; the axes size themselves.
export const chartMargin = { top: 8, right: 12, bottom: 0, left: 0 };

const tick = { fill: chartColor.tick, fontSize: 11 };

// Category / time axis: a baseline, no tick marks.
export const xAxisProps = {
  tick,
  tickLine: false,
  axisLine: { stroke: chartColor.axis },
  tickMargin: 8,
  minTickGap: 12,
};

// Value axis: labels only (the grid carries the lines). Pass a tickFormatter
// from format.js — fmtCompact for chips, fmtPct(v, 0) for percentages.
export const yAxisProps = {
  tick,
  tickLine: false,
  axisLine: false,
  tickMargin: 6,
  tickCount: 5,
  width: 48,
};

// Horizontal bars (layout="vertical"): names on the Y axis, values along X.
export const categoryYAxisProps = {
  type: 'category',
  tick: { fill: 'var(--text-2)', fontSize: 12 },
  tickLine: false,
  axisLine: false,
  tickMargin: 8,
  width: 84,
};

// Solid hairlines, horizontal only. Never dashed.
export const gridProps = { stroke: chartColor.grid, vertical: false };
// The same for layout="vertical" bar charts, where values run along X.
export const gridPropsVertical = { stroke: chartColor.grid, horizontal: false };

// <ReferenceLine {...zeroLineProps} /> wherever a value axis crosses zero.
export const zeroLineProps = { y: 0, stroke: chartColor.axis };
// A threshold or reference value (the only place a dash is allowed).
export const thresholdLineProps = { stroke: chartColor.axis, strokeDasharray: '4 4' };

// <Tooltip {...lineTooltipProps} content={<ChartTooltip />} />
const tooltipBase = { isAnimationActive: false, allowEscapeViewBox: { x: false, y: false }, wrapperStyle: { outline: 'none', zIndex: 5 } };
export const lineTooltipProps = { ...tooltipBase, cursor: { stroke: chartColor.axis, strokeWidth: 1 } };
export const barTooltipProps = { ...tooltipBase, cursor: { fill: chartColor.cursor } };

// A line series. `color` is colorFor(name) when the line is a player, otherwise
// leave it out for the single-series blue. Straight segments: a handful of
// sessions is not a curve.
export function lineProps(color = chartColor.series[0]) {
  return {
    type: 'linear',
    stroke: color,
    strokeWidth: 2,
    strokeLinejoin: 'round',
    strokeLinecap: 'round',
    dot: { r: 4, fill: color, stroke: chartColor.surface, strokeWidth: 2 },
    activeDot: { r: 5.5, fill: color, stroke: chartColor.surface, strokeWidth: 2 },
    isAnimationActive: false,
  };
}

// The same line without a dot on every point — for dense series (hundreds of
// hands) where dots would merge into a rope.
export function denseLineProps(color = chartColor.series[0]) {
  return { ...lineProps(color), dot: false };
}

// The "small sample" marker: a ring in the series colour instead of a solid dot.
export function hollowDotProps(color = chartColor.series[0]) {
  return { r: 4, fill: chartColor.surface, stroke: color, strokeWidth: 2 };
}

// Bars: thin, rounded on the data end only, never animated.
//   <Bar dataKey="vpip" {...barProps} radius={barRadius.column} fill={chartColor.neutral} />
// Recharts mirrors the radius for negative values by itself, so the same preset
// is right on both sides of zero — do not flip it for losses.
export const barProps = { maxBarSize: 16, isAnimationActive: false };
export const barRadius = {
  column: [3, 3, 0, 0],   // vertical bars
  row: [0, 3, 3, 0],      // horizontal bars (layout="vertical")
};

// Radar (player profile): one series, a soft fill, quiet polar grid.
export const polarGridProps = { stroke: chartColor.grid };
export const polarAngleAxisProps = { tick: { fill: chartColor.tick, fontSize: 12 } };
export function radarProps(color = chartColor.series[0]) {
  return { stroke: color, strokeWidth: 2, fill: color, fillOpacity: 0.16, isAnimationActive: false };
}
