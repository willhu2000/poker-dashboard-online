import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { Avatar, Icon, Segmented, Term } from './ui.jsx';
import { fmtAF, fmtDec, fmtNet, fmtPct, netClass, plural } from '../format.js';
import { getPref, setPref } from '../uiPrefs.js';

// The chart row under the standings: the style map (where everyone sits on
// looseness × aggression) beside one Compare chart with a metric switch. Both
// are plain CSS — no Recharts — so the Overview tab draws instantly and every
// mark can be a real button.

const MIN_HANDS = 3;   // players with fewer hands are left out of both charts

// ── Style map ─────────────────────────────────────────────────────────────────
// A CSS scatter (Recharts' Scatter crashes under React 19 + Recharts 3: it
// passes a string to a path's `style`). VPIP runs across, AF runs up, and the
// two dashed lines split the plot into the four classic styles.

const VPIP_LINE = 30;
const AF_LINE = 1.5;
const AF_CAP = 8;        // a lone maniac must not crush everyone else flat
const LINE_SHARE = 0.2;  // each side of a line keeps at least this much of the plot
const DOT_R = 12;
const EDGE = 6;          // px between the outermost dot and the plot's left/right edge
const BAND = 42;         // px at the top and bottom kept for the quadrant names

// A linear domain that holds every value and the dividing line, padded, with
// the line never closer than LINE_SHARE to either end — so the plot zooms in on
// where the players actually are while all four quadrants stay readable.
function fitDomain(values, line, { minPad, floor, ceil }) {
  let lo = Math.min(line, ...values);
  let hi = Math.max(line, ...values);
  const pad = Math.max((hi - lo) * 0.06, minPad);
  lo -= pad;
  hi += pad;
  if ((line - lo) / (hi - lo) < LINE_SHARE) lo = (line - LINE_SHARE * hi) / (1 - LINE_SHARE);
  if ((hi - line) / (hi - lo) < LINE_SHARE) hi = (line - LINE_SHARE * lo) / (1 - LINE_SHARE);
  return [Math.max(floor, lo), Math.min(ceil, hi)];
}

// Round tick values inside [lo, hi]. The dividing line carries its own tick, so
// anything that would collide with that label is dropped.
function ticksFor(lo, hi, steps, line) {
  const span = hi - lo;
  const step = steps.find(s => span / s <= 6) ?? steps[steps.length - 1];
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) {
    const value = +v.toFixed(4);
    if (Math.abs(value - line) / span >= 0.08) out.push(value);
  }
  return { step, values: out };
}

// Nudge overlapping dots apart so every set of initials stays legible. Each dot
// is pulled back towards its true spot, kept inside the plot, and never allowed
// across a dividing line — a nudge may cost a few pixels, never a quadrant.
function spreadDots(anchors, area, lineX, lineY) {
  const minD = DOT_R * 2 + 3;
  const pos = anchors.map(a => ({ x: a.x, y: a.y }));
  const settle = (i) => {
    const a = anchors[i];
    const p = pos[i];
    p.x = Math.min(area.right, Math.max(area.left, p.x));
    p.y = Math.min(area.bottom, Math.max(area.top, p.y));
    if (a.x > lineX) p.x = Math.max(p.x, lineX + 1); else if (a.x < lineX) p.x = Math.min(p.x, lineX - 1);
    if (a.y > lineY) p.y = Math.max(p.y, lineY + 1); else if (a.y < lineY) p.y = Math.min(p.y, lineY - 1);
  };
  pos.forEach((_, i) => settle(i));
  for (let pass = 0; pass < 140; pass++) {
    let moved = false;
    for (let i = 0; i < pos.length; i++) {
      for (let j = i + 1; j < pos.length; j++) {
        let dx = pos[j].x - pos[i].x;
        let dy = pos[j].y - pos[i].y;
        let d = Math.hypot(dx, dy);
        if (d >= minD) continue;
        if (d < 0.01) {
          // Identical stats: split them along a fixed direction per pair.
          const angle = (i * 7 + j * 13) * 2.4;
          dx = Math.cos(angle);
          dy = Math.sin(angle);
          d = 1;
        }
        const push = (minD - d) / 2;
        pos[i].x -= (dx / d) * push;
        pos[i].y -= (dy / d) * push;
        pos[j].x += (dx / d) * push;
        pos[j].y += (dy / d) * push;
        moved = true;
      }
    }
    if (!moved) break;
    const pull = pass < 90 ? 0.05 : 0;   // the last passes only separate
    pos.forEach((p, i) => {
      p.x += (anchors[i].x - p.x) * pull;
      p.y += (anchors[i].y - p.y) * pull;
      settle(i);
    });
  }
  return pos;
}

// A name beside each dot where there is room for one (right, left, below,
// above); where there is none the initials and the hover/focus card carry it.
function placeNames(dots, w, h, blocked) {
  const H = 16;
  const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const dotBoxes = dots.map(d => ({ x: d.x - DOT_R - 1, y: d.y - DOT_R - 1, w: DOT_R * 2 + 2, h: DOT_R * 2 + 2 }));
  const taken = [...blocked];
  return dots.map((d, i) => {
    const tw = Math.ceil(d.label.length * 6.8) + 4;
    const spots = [
      { x: d.x + DOT_R + 5, y: d.y - H / 2 },
      { x: d.x - DOT_R - 5 - tw, y: d.y - H / 2 },
      { x: d.x - tw / 2, y: d.y + DOT_R + 3 },
      { x: d.x - tw / 2, y: d.y - DOT_R - 3 - H },
    ];
    for (const spot of spots) {
      const box = { x: spot.x, y: spot.y, w: tw, h: H };
      if (box.x < 2 || box.y < 2 || box.x + tw > w - 2 || box.y + H > h - 2) continue;
      if (dotBoxes.some((b, j) => j !== i && overlaps(box, b))) continue;
      if (taken.some(b => overlaps(box, b))) continue;
      taken.push(box);
      return spot;
    }
    return null;
  });
}

// The plot's pixel size (the nudging and name placement work in pixels).
function usePlotSize(ref) {
  const [size, setSize] = useState({ w: 560, h: 320 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w && h) setSize(prev => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function StyleMap({ players, viewerNames, onSelect }) {
  const plotRef = useRef(null);
  const { w, h } = usePlotSize(plotRef);
  const [current, setCurrent] = useState(null);   // the map's one tab stop

  // AF 99 is the "never called" sentinel (∞): pinned to the top edge, like
  // anything above the cap, and left out of the domain fit.
  const afOf = (p) => (p.af === 99 ? AF_CAP : Math.min(p.af, AF_CAP));
  const [x0, x1] = fitDomain(players.map(p => p.vpip), VPIP_LINE, { minPad: 2, floor: 0, ceil: 100 });
  const [y0, y1] = fitDomain(players.filter(p => p.af !== 99).map(afOf), AF_LINE, { minPad: 0.08, floor: 0, ceil: AF_CAP });

  // Values → pixels. Dot centres live inside `area`: clear of the left/right
  // edges, and clear of the bands that hold the quadrant names.
  const area = { left: DOT_R + EDGE, right: w - DOT_R - EDGE, top: BAND + DOT_R, bottom: h - BAND - DOT_R };
  const unit = (v, lo, hi) => (Math.min(Math.max(v, lo), hi) - lo) / (hi - lo);
  const xPx = (v) => area.left + unit(v, x0, x1) * (area.right - area.left);
  const yPx = (v) => area.bottom - unit(v, y0, y1) * (area.bottom - area.top);
  const left = (px) => `${(px / w) * 100}%`;
  const top = (px) => `${(px / h) * 100}%`;
  const lineX = xPx(VPIP_LINE);
  const lineY = yPx(AF_LINE);
  const xTicks = ticksFor(x0, x1, [5, 10, 20, 25], VPIP_LINE);
  const yTicks = ticksFor(y0, y1, [0.25, 0.5, 1, 2], AF_LINE);
  const afDp = yTicks.step < 0.5 ? 2 : yTicks.step < 1 ? 1 : 0;

  // A quadrant too narrow for its full name shows the nickname alone.
  const roomy = { left: lineX >= 116, right: w - lineX >= 116 };
  const quads = [
    { at: 'tl', side: 'left', name: 'Tight-aggressive', nick: 'TAG' },
    { at: 'tr', side: 'right', name: 'Loose-aggressive', nick: 'LAG' },
    { at: 'bl', side: 'left', name: 'Tight-passive', nick: 'Rock' },
    { at: 'br', side: 'right', name: 'Loose-passive', nick: 'Calling station' },
  ];
  const quadBoxes = quads.map(q => {
    const bw = Math.min(q.side === 'left' ? lineX : w - lineX, 124);
    return { x: q.side === 'left' ? 0 : w - bw, y: q.at[0] === 't' ? 0 : h - BAND, w: bw, h: BAND };
  });

  // Left to right, so the arrow keys walk the plot in reading order.
  const ordered = [...players].sort((a, b) => a.vpip - b.vpip || b.af - a.af);
  const firstWords = ordered.map(p => p.name.split(' ')[0]);
  const anchors = ordered.map(p => ({ x: xPx(p.vpip), y: yPx(afOf(p)) }));
  const spots = spreadDots(anchors, area, lineX, lineY);
  const dots = ordered.map((p, i) => ({
    ...spots[i],
    player: p,
    // First name, unless two players share it.
    label: firstWords.filter(f => f === firstWords[i]).length > 1 ? p.name : firstWords[i],
  }));
  const names = placeNames(dots, w, h, quadBoxes);
  // Honest about the nudging: once a dot sits visibly off its true spot, say so.
  const nudged = dots.some((d, i) => Math.hypot(d.x - anchors[i].x, d.y - anchors[i].y) > 8);

  const tabStop = dots.some(d => d.player.name === current)
    ? current
    : (dots.find(d => viewerNames.includes(d.player.name)) || dots[0])?.player.name;

  function onKeyDown(e) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    const buttons = [...plotRef.current.querySelectorAll('.smap-dot')];
    const at = buttons.indexOf(document.activeElement);
    if (at < 0) return;
    let to;
    if (step) to = (at + step + buttons.length) % buttons.length;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = buttons.length - 1;
    else return;
    e.preventDefault();
    buttons[to].focus();
  }

  return (
    <div className="panel">
      <div className="chart-head">
        <h2 className="chart-title">How everyone plays</h2>
        <div className="chart-sub">
          Further right plays more hands (<Term k="vpip">VPIP</Term>), higher up bets and raises more (<Term k="af">AF</Term>).
        </div>
      </div>
      <div className="smap-frame">
        <div className="smap-ytitle"><Icon name="arrow-up" size="sm" />AF, more aggressive</div>
        <div className="smap-yaxis" aria-hidden="true">
          {yTicks.values.map(v => <span key={v} className="smap-tick" style={{ top: top(yPx(v)) }}>{fmtDec(v, afDp)}</span>)}
          <span className="smap-tick is-line" style={{ top: top(lineY) }}>{fmtDec(AF_LINE, Math.max(1, afDp))}</span>
        </div>
        <div
          className="smap-plot"
          ref={plotRef}
          role="group"
          aria-label="Style map. Each dot is a player: arrow keys move between them, Enter opens one."
          onKeyDown={onKeyDown}
        >
          {quads.map((q, i) => (
            <div key={q.at} className={`smap-q smap-q-${q.at}`} style={{ maxWidth: quadBoxes[i].w }}>
              {roomy[q.side] ? <>{q.name}<span>{q.nick}</span></> : q.nick}
            </div>
          ))}
          <div className="smap-line smap-line-v" style={{ left: left(lineX) }} />
          <div className="smap-line smap-line-h" style={{ top: top(lineY) }} />
          {dots.map((d, i) => names[i] && (
            <span key={d.player.name} className="smap-name" style={{ left: left(names[i].x), top: top(names[i].y) }} aria-hidden="true">
              {d.label}
            </span>
          ))}
          {dots.map(d => {
            const p = d.player;
            const you = viewerNames.includes(p.name);
            const tip = `smap-tip chart-tip${d.y < 96 ? ' is-below' : ''}${d.x < 84 ? ' is-start' : d.x > w - 84 ? ' is-end' : ''}`;
            return (
              <button
                key={p.name}
                type="button"
                className={`smap-dot${you ? ' is-you' : ''}`}
                style={{ left: left(d.x), top: top(d.y) }}
                tabIndex={p.name === tabStop ? 0 : -1}
                onFocus={() => setCurrent(p.name)}
                onClick={() => onSelect?.(p.name)}
              >
                {/* Named by its content (not aria-label): the initials and the hover card are hidden from assistive tech. */}
                <span className="sr-only">{`${p.name}${you ? ' (you)' : ''}: VPIP ${fmtPct(p.vpip)}, AF ${fmtAF(p.af)}. Open player.`}</span>
                <Avatar name={p.name} size="sm" decorative />
                <span className={tip} aria-hidden="true">
                  <span className="chart-tip-title">{p.name}{you ? ' (you)' : ''}</span>
                  <span className="chart-tip-row"><span className="chart-tip-name">VPIP</span><span className="chart-tip-val">{fmtPct(p.vpip)}</span></span>
                  <span className="chart-tip-row"><span className="chart-tip-name">AF</span><span className="chart-tip-val">{fmtAF(p.af)}</span></span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="smap-xaxis" aria-hidden="true">
          {xTicks.values.map(v => <span key={v} className="smap-tick" style={{ left: left(xPx(v)) }}>{fmtPct(v, 0)}</span>)}
          <span className="smap-tick is-line" style={{ left: left(lineX) }}>{fmtPct(VPIP_LINE, 0)}</span>
        </div>
        <div className="smap-xtitle">VPIP, plays more hands<Icon name="arrow-right" size="sm" /></div>
      </div>
      {nudged && (
        <div className="chart-note smap-note">
          Players with near-identical numbers are spread apart so each stays readable. Point at or focus a dot for the exact figures.
        </div>
      )}
    </div>
  );
}

// ── Compare ───────────────────────────────────────────────────────────────────
// One ranked bar list, six measures. Replaces the six separate column charts:
// every measure they showed is one click on the switch.

const AF_BAR_CAP = 10;
const ROW_CAP = 12;      // rows shown before "Show all" (a bigger game would run off the screen)

// 61.6 → 100, 23.1 → 25, 0.62 → 1: the end of an auto-scaled bar track.
function niceMax(v) {
  if (!(v > 0)) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

const called = (p) => +(p.vpip - p.pfr).toFixed(1);   // VPIP that was not a raise: calls and limps

// kind: 'div' diverging around zero · 'pct' a true 0–100 track · 'auto' scaled to the largest · 'stack' raised + called
const VIEWS = {
  net: {
    label: 'Net', kind: 'div', title: 'Net chips', rank: p => p.netChips,
    sub: <><Term k="netChips">Net</Term>: cash-out minus buy-ins.</>,
  },
  vpip: {
    label: 'VPIP', kind: 'pct', title: 'Who plays the most hands', rank: p => p.vpip,
    sub: <><Term k="vpip">VPIP</Term>: % of hands voluntarily entered preflop. Under 20 is tight, 20–50 semi-loose, over 50 loose.</>,
  },
  pfr: {
    label: 'PFR', kind: 'pct', title: 'Who raises before the flop', rank: p => p.pfr,
    sub: <><Term k="pfr">PFR</Term>: % of hands raised preflop. Always at most VPIP; the gap is passive entries (limps and cold-calls).</>,
  },
  entry: {
    label: 'Entry', kind: 'stack', title: 'How they enter a pot', rank: p => p.vpip,
    sub: <>Of the hands each player chose to play (<Term k="vpip">VPIP</Term>): raised, or called and limped. Loosest first.</>,
  },
  af: {
    label: 'AF', kind: 'auto', title: 'Who bets and raises after the flop', rank: p => p.af,
    sub: <><Term k="af">AF</Term>: (bets + raises) ÷ calls. Bars stop at {AF_BAR_CAP}.</>,
  },
  win: {
    label: 'Win %', kind: 'auto', title: 'Who wins the most pots', rank: p => p.winRate,
    sub: <><Term k="winRate">Win %</Term>: % of dealt hands where the player collected the pot.</>,
  },
};
const VIEW_OPTIONS = Object.entries(VIEWS).map(([value, v]) => ({ value, label: v.label }));

function Compare({ players, viewerNames, onSelect, leftOut }) {
  const [metric, setMetricState] = useState(() => {
    const saved = getPref('overview.compare', 'vpip');
    return VIEWS[saved] ? saved : 'vpip';
  });
  const setMetric = (m) => { setMetricState(m); setPref('overview.compare', m); };
  const [showAll, setShowAll] = useState(false);
  const view = VIEWS[metric];
  const ranked = [...players].sort((a, b) => view.rank(b) - view.rank(a));
  // Top of the ranking by default; the viewer keeps a row even from further down.
  const capped = !showAll && ranked.length > ROW_CAP + 2;
  let rows = ranked;
  let pulledUp = null;   // the viewer, when their row was brought up from below the cut
  if (capped) {
    rows = ranked.slice(0, ROW_CAP);
    const me = ranked.find(p => viewerNames.includes(p.name));
    if (me && !rows.includes(me)) { rows = [...rows.slice(0, ROW_CAP - 1), me]; pulledUp = me; }
  }

  // Diverging scale for net: zero sits where it falls between the extremes.
  const nets = players.map(p => p.netChips || 0);
  const lo = Math.min(0, ...nets);
  const span = (Math.max(0, ...nets) - lo) || 1;
  const afMax = niceMax(Math.max(...players.map(p => Math.min(p.af, AF_BAR_CAP))));
  const winMax = niceMax(Math.max(...players.map(p => p.winRate)));
  const pct = (v) => `${Math.max(0, Math.min(v, 100))}%`;

  function fills(p, you) {
    if (metric === 'net') {
      const net = p.netChips || 0;
      return <span className={`bar-fill ${netClass(net)}`} style={{ '--from': `${((Math.min(net, 0) - lo) / span) * 100}%`, '--w': `${(Math.abs(net) / span) * 100}%` }} />;
    }
    if (metric === 'entry') {
      const passive = called(p);
      return (
        <>
          {p.pfr > 0 && <span className={`bar-fill cmp-raised${passive > 0 ? ' is-inner' : ''}`} style={{ '--w': pct(p.pfr) }} />}
          {passive > 0 && <span className="bar-fill cmp-called" style={{ '--from': `calc(${pct(p.pfr)} + 2px)`, '--w': `calc(${pct(passive)} - 2px)` }} />}
        </>
      );
    }
    const share = metric === 'af' ? (Math.min(p.af, AF_BAR_CAP) / afMax) * 100
      : metric === 'win' ? (p.winRate / winMax) * 100
        : metric === 'pfr' ? p.pfr : p.vpip;
    return <span className={`bar-fill${you ? ' is-highlight' : ''}`} style={{ '--w': pct(share) }} />;
  }

  function value(p, you) {
    const strong = you ? ' bar-row-highlight' : '';
    if (metric === 'net') return <span className={`bar-val ${netClass(p.netChips || 0)}`}>{fmtNet(p.netChips || 0)}</span>;
    if (metric === 'entry') return <span className={`bar-val cmp-split${strong}`}><span>{fmtPct(p.pfr)}</span><i>/</i><span>{fmtPct(called(p))}</span></span>;
    const text = metric === 'af' ? fmtAF(p.af) : fmtPct(metric === 'win' ? p.winRate : metric === 'pfr' ? p.pfr : p.vpip);
    return <span className={`bar-val${strong}`}>{text}</span>;
  }

  return (
    <div className="panel">
      <div className="cmp-head">
        <div className="chart-head">
          <h2 className="chart-title">{view.title}</h2>
          <div className="chart-sub">{view.sub}</div>
        </div>
        <Segmented label="Compare players by" options={VIEW_OPTIONS} value={metric} onChange={setMetric} />
      </div>
      {metric === 'entry' && (
        <div className="legend cmp-legend">
          <span className="legend-item"><span className="legend-key" style={{ '--series': 'var(--chart-1)' }} />Raised</span>
          <span className="legend-item"><span className="legend-key" style={{ '--series': 'var(--chart-2)' }} />Called or limped</span>
        </div>
      )}
      <div
        className={`bars cmp-bars${view.kind === 'div' ? ' bars-div' : ''}${view.kind === 'pct' || view.kind === 'stack' ? ' is-pct' : ''}`}
        style={view.kind === 'div' ? { '--zero': `${(-lo / span) * 100}%` } : undefined}
      >
        {rows.map(p => {
          const you = viewerNames.includes(p.name);
          return (
            <Fragment key={p.name}>
              {p === pulledUp && <span className="cmp-gap" aria-hidden="true">⋯</span>}
              <button type="button" className={`bar-label cmp-name${you ? ' bar-row-highlight' : ''}`} onClick={() => onSelect?.(p.name)}>
                <Avatar name={p.name} size="xs" decorative />
                <span className="cmp-name-text" title={p.name}>{p.name}</span>
                {you && <span className="badge badge-accent">You</span>}
              </button>
              <span className="bar-track">{fills(p, you)}</span>
              {value(p, you)}
            </Fragment>
          );
        })}
      </div>
      {ranked.length > ROW_CAP + 2 && (
        <div className="cmp-more">
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showAll} onClick={() => setShowAll(v => !v)}>
            {showAll ? `Show the top ${ROW_CAP}` : `Show all ${plural(ranked.length, 'player')}`}
            <Icon name="chevron-down" className="ico-chev" />
          </button>
        </div>
      )}
      {leftOut > 0 && (
        <div className="panel-foot">
          {plural(leftOut, 'player')} with fewer than {MIN_HANDS} hands {leftOut === 1 ? 'is' : 'are'} left out of both charts.
        </div>
      )}
    </div>
  );
}

// ── The row ───────────────────────────────────────────────────────────────────

export default function OverviewCharts({ players, viewerNames = [], onSelect }) {
  const active = players.filter(p => p.handsDealt >= MIN_HANDS);

  if (active.length === 0) {
    return (
      <div className="ov-charts">
        <div className="panel ov-wide">
          <div className="empty-state">
            <Icon name="bar-chart" />
            <div className="empty-title">Not enough hands to chart yet</div>
            <div className="empty-body">
              The style map and the comparison need at least {MIN_HANDS} hands per player. The standings above already have every number.
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ov-charts">
      <StyleMap players={active} viewerNames={viewerNames} onSelect={onSelect} />
      <Compare players={active} viewerNames={viewerNames} onSelect={onSelect} leftOut={players.length - active.length} />
    </div>
  );
}
