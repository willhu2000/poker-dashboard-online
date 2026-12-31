import { useId, useState } from 'react';
import { SortTh } from './cardUI.jsx';
import { PlayerLabel, Segmented, Term } from './ui.jsx';
import { chipsToDollars } from '../playerConfig.js';
import { fmtAF, fmtChips, fmtNet, fmtPct, netClass, plural } from '../format.js';

// The standings: one row per player, ranked by net result. This is the session
// view's answer to "who won" and its table view of every per-player stat — the
// charts beside it only redraw these columns.

// Sortable stat columns: [field, header, glossary key]. Rank and Style aren't
// sortable. A header with a glossary key explains itself where it is read.
const COLS = [
  ['netChips', 'Net', 'netChips'],
  ['handsDealt', 'Hands', null],
  ['vpip', 'VPIP', 'vpip'],
  ['pfr', 'PFR', 'pfr'],
  ['af', 'AF', 'af'],
  ['winRate', 'Win %', 'winRate'],
  ['preflopFoldPct', 'Fold %', 'foldPct'],
  ['luckiness', 'Luck', 'luck'],
];

const STYLE_HELP = 'How loose comes from VPIP: tight under 20%, loose over 50%, semi-loose in between. '
  + 'How aggressive comes from AF: passive under 1, aggressive over 2, balanced in between.';

// One description per player, from the same thresholds as the glossary and the
// player view. A playing style is not a result, so it never wears a colour.
function styleOf(p) {
  const range = p.vpip < 20 ? 'Tight' : p.vpip > 50 ? 'Loose' : 'Semi-loose';
  const action = p.af > 2 ? 'aggressive' : p.af < 1 ? 'passive' : 'balanced';
  return `${range}, ${action}`;
}

export default function Leaderboard({ players, onSelect, selected, viewerNames = [], playerConfig = null, footer = null }) {
  const [sortCol, setSortCol] = useState('netChips');
  const [sortDir, setSortDir] = useState('desc');
  const [unit, setUnit] = useState('chips');
  const headingId = useId();

  function handleSort(col) {
    if (sortCol === col) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortCol(col); setSortDir(col === 'name' ? 'asc' : 'desc'); }
  }

  // Rank is the net standing. It stays with the player when the table is
  // sorted by another column, so "3" always means third on the night.
  const rankOf = new Map([...players].sort((a, b) => b.netChips - a.netChips).map((p, i) => [p.name, i + 1]));

  const sorted = [...players].sort((a, b) => {
    const cmp = sortCol === 'name'
      ? a.name.localeCompare(b.name)
      : (a[sortCol] ?? 0) - (b[sortCol] ?? 0);
    return sortDir === 'asc' ? cmp : -cmp;
  });

  // The in-cell net bars share one scale with zero where it falls in the range.
  const nets = players.map(p => p.netChips || 0);
  const lo = Math.min(0, ...nets);
  const hi = Math.max(0, ...nets);
  const span = hi - lo || 1;
  const zero = (-lo / span) * 100;

  const hasDollars = chipsToDollars(1, playerConfig) != null;
  const inDollars = hasDollars && unit === 'dollars';

  return (
    <div className="panel panel-flush lb">
      <div className="panel-head">
        <div>
          <h2 className="panel-title" id={headingId}>Standings</h2>
          <div className="panel-sub">{plural(players.length, 'player')}. Select one to open their detail.</div>
        </div>
        {hasDollars && (
          <Segmented
            label="Net shown in"
            value={unit}
            onChange={setUnit}
            options={[{ value: 'chips', label: 'Chips' }, { value: 'dollars', label: 'Dollars' }]}
          />
        )}
      </div>
      <div className="table-wrap">
        <table className="data-table lb-table" aria-labelledby={headingId}>
          <thead>
            <tr>
              <th className="col-rank">#</th>
              <SortTh col="name" className="col-sticky" sortCol={sortCol} sortDir={sortDir} onSort={handleSort}>Player</SortTh>
              {COLS.map(([key, label, term]) => (
                <SortTh key={key} col={key} className="num" sortCol={sortCol} sortDir={sortDir} onSort={handleSort}>
                  {/* as="span": the Term sits inside SortTh's button and leaves clicks to it */}
                  {term ? <Term k={term} as="span">{label}</Term> : label}
                </SortTh>
              ))}
              <th><Term help={STYLE_HELP}>Style</Term></th>
            </tr>
          </thead>
          <tbody>
            {sorted.map(p => {
              const net = p.netChips || 0;
              const tone = netClass(net);
              return (
                <tr
                  key={p.name}
                  className={`is-clickable${selected === p.name ? ' is-selected' : ''}`}
                  onClick={() => onSelect(p.name)}
                >
                  <td className="col-rank">{rankOf.get(p.name)}</td>
                  <th scope="row" className="col-sticky">
                    {/* A real button for the keyboard; its click bubbles to the row. */}
                    <button type="button" className="lb-player" title={p.name}>
                      <PlayerLabel name={p.name} you={viewerNames.includes(p.name)} />
                    </button>
                  </th>
                  <td className="num">
                    <span className="lb-net">
                      <span className="lb-netbar bars-div only-wide" style={{ '--zero': `${zero}%` }} aria-hidden="true">
                        <span className="bar-track">
                          <span
                            className={`bar-fill ${tone}`}
                            style={{ '--from': `${((Math.min(net, 0) - lo) / span) * 100}%`, '--w': `${(Math.abs(net) / span) * 100}%` }}
                          />
                        </span>
                      </span>
                      <b className={tone}>{inDollars ? chipsToDollars(net, playerConfig) : fmtNet(net)}</b>
                    </span>
                  </td>
                  <td className="num">{fmtChips(p.handsDealt)}</td>
                  <td className="num">
                    <span className="meter">
                      <span className="meter-track" aria-hidden="true">
                        <span className="meter-fill" style={{ '--pct': `${Math.max(0, Math.min(p.vpip || 0, 100))}%` }} />
                      </span>
                      <span className="lb-meter-val">{fmtPct(p.vpip)}</span>
                    </span>
                  </td>
                  <td className="num">{fmtPct(p.pfr)}</td>
                  <td className="num">{fmtAF(p.af)}</td>
                  <td className="num">{fmtPct(p.winRate)}</td>
                  <td className="num">{fmtPct(p.preflopFoldPct)}</td>
                  <td className="num">{fmtPct(p.luckiness)}</td>
                  <td><span className="badge">{styleOf(p)}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {footer && <div className="panel-foot lb-foot">{footer}</div>}
    </div>
  );
}
