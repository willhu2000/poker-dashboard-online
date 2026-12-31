// The one tooltip body every Recharts chart uses (styles: .chart-tip in the
// foundation). Import it from '../chartTheme.js' alongside the prop presets:
//
//   <Tooltip {...lineTooltipProps} content={<ChartTooltip formatValue={fmtNet} />} />
//
// Recharts supplies `active`, `payload` and `label`. Everything else is yours:
//   title        fixed heading, instead of the hovered x value
//   formatLabel  (label, payload) => node   — heading from the hovered x value
//   formatValue  (value, item) => node      — e.g. fmtNet, v => fmtPct(v)
//   formatName   (name, item) => node       — defaults to the series name
//   colorOf      (item) => css colour       — for bars coloured per <Cell>
//   sort         true to list series highest value first
//
// Text is never drawn in the series colour: a short line key carries identity,
// the name is secondary ink and the value is the strong element.
//
// Screen readers: Recharts makes a chart a keyboard stop and moves this tooltip
// with the arrow keys, but a tooltip that is only drawn is never spoken. So the
// same content is mirrored into a polite live region that is ALWAYS rendered —
// empty while nothing is active — because a status region inserted together
// with its text is easily missed. Recharts hides its tooltip wrapper with
// visibility:hidden when idle; the region opts back in so it stays in the
// accessibility tree. The drawn tooltip is aria-hidden to avoid reading twice.
export default function ChartTooltip({ active, payload, label, title, formatLabel, formatValue, formatName, colorOf, sort = false }) {
  const showing = Boolean(active && payload?.length);
  const rows = !showing ? [] : sort
    ? [...payload].sort((a, b) => (Number(b.value) || 0) - (Number(a.value) || 0))
    : payload;
  const heading = showing ? (title ?? (formatLabel ? formatLabel(label, payload) : label)) : null;
  const hasHeading = heading != null && heading !== '';
  const nameOf = (item) => (formatName ? formatName(item.name, item) : item.name);
  const valueOf = (item) => (formatValue ? formatValue(item.value, item) : item.value);
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" style={{ visibility: 'visible' }}>
        {showing && (
          <>
            {hasHeading && <span>{heading}: </span>}
            {rows.map((item, i) => (
              <span key={item.dataKey ?? item.name ?? i}>{nameOf(item)} {valueOf(item)}{i < rows.length - 1 ? ', ' : '.'}</span>
            ))}
          </>
        )}
      </div>
      {showing && (
        <div className="chart-tip" aria-hidden="true">
          {hasHeading && <div className="chart-tip-title">{heading}</div>}
          {rows.map((item, i) => (
            <div className="chart-tip-row" key={item.dataKey ?? item.name ?? i}>
              <span className="chart-tip-key" style={{ '--series': colorOf ? colorOf(item) : (item.color || item.stroke || item.fill) }} />
              <span className="chart-tip-name">{nameOf(item)}</span>
              <span className="chart-tip-val">{valueOf(item)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
