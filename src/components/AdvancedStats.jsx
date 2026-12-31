import { Fragment, useRef, useState } from 'react';
import { RadarChart, Radar, PolarGrid, PolarAngleAxis, ResponsiveContainer } from 'recharts';
import { BigPotCard } from './cardUI.jsx';
import { HandAmount, StoryDate, Versus } from './PlayerHighlights.jsx';
import { Icon, PlayerLabel, Term } from './ui.jsx';
import { fmtAF, fmtChips, fmtDec, fmtNet, fmtPct, netClass } from '../format.js';
import { polarAngleAxisProps, polarGridProps, radarProps } from '../chartTheme.js';
import { lookupTerm } from '../glossary.js';
import { chipsToDollars } from '../playerConfig.js';
import { plainCase } from '../playerHands.js';

// The Stats section of the player view: every number the analyser keeps for a
// player, grouped by what it describes; the style radar with the way each axis
// is scored; play by position; and the head-to-head record at showdown.

const POS_ORDER = ['BTN', 'SB', 'BB', 'LP', 'MP', 'EP'];
const POS_LABEL = { BTN: 'Button', SB: 'Small blind', BB: 'Big blind', LP: 'Late (CO)', MP: 'Middle', EP: 'Early' };
const TOP = 5;
const pctOf = (num, den) => (den > 0 ? +(num / den * 100).toFixed(1) : null);

function modeBB(bbCounts) {
  let best = null, bestCnt = -1;
  for (const [size, cnt] of Object.entries(bbCounts || {})) {
    if (cnt > bestCnt) { bestCnt = cnt; best = +size; }
  }
  return best;
}

// One labelled list of figures. rows: [{ label, value, tone?, note? }]; a row
// whose value is undefined is left out.
function StatGroup({ title, rows }) {
  return (
    <div className="st-group">
      <h3 className="st-group-title">{title}</h3>
      <dl className="kv">
        {rows.filter(r => r.value !== undefined).map((r, i) => (
          <Fragment key={i}>
            <dt>{r.label}{r.note && <span className="st-note">{r.note}</span>}</dt>
            <dd className={r.tone || undefined}>{r.value}</dd>
          </Fragment>
        ))}
      </dl>
    </div>
  );
}

export default function AdvancedStats({ player: p, isMerged = false, showYear = false, getLog, onReplay, playerConfig = null }) {
  const [openOpp, setOpenOpp] = useState(null);   // expanded head-to-head opponent
  const [openHand, setOpenHand] = useState(null); // expanded head-to-head hand key
  const [showAll, setShowAll] = useState(false);
  const h2hRef = useRef(null);
  // Closing the showdown list removes its Close button: focus returns to the
  // opponent's row.
  const closeOpp = () => {
    const name = openOpp;
    setOpenOpp(null); setOpenHand(null);
    requestAnimationFrame(() => [...(h2hRef.current?.querySelectorAll('.st-h2h-pick') || [])].find(el => el.dataset.opp === name)?.focus());
  };

  const hh = p.handsHistory || [];
  const posRows = POS_ORDER
    .map(k => ({ k, ...(p.posStats?.[k] || { h: 0, v: 0, p: 0, w: 0 }) }))
    .filter(r => r.h > 0);
  const wtsd = pctOf(p.wtsdHands, p.sawFlopHands);
  const wsd = pctOf(p.wsdHands, p.wtsdHands);
  const threeBet = pctOf(p.threeBets, p.threeBetOpp);
  const cbet = pctOf(p.cbets, p.cbetOpp);
  const bb = modeBB(p.bbCounts);
  const bbPer100 = bb && p.handsDealt ? +((p.netChips / bb) / p.handsDealt * 100).toFixed(1) : null;
  const chipsPerHand = p.handsDealt > 0 ? +(p.netChips / p.handsDealt).toFixed(1) : null;
  const netDollars = chipsToDollars(p.netChips, playerConfig);
  const showdownTotal = hh.filter(h => h.wasShown).length;
  const showdownWins = hh.filter(h => h.wasShown && h.won).length;
  const h2h = Object.entries(p.vsOpponents || {})
    .map(([name, r]) => ({ name, w: r.w || 0, l: r.l || 0, n: (r.w || 0) + (r.l || 0) }))
    .filter(o => o.n > 0)
    .sort((a, b) => b.n - a.n);

  const groups = [
    {
      title: 'Results',
      rows: [
        { label: <Term k="netChips">Net chips</Term>, value: fmtNet(p.netChips), tone: netClass(p.netChips) },
        { label: 'In money', value: netDollars || undefined, tone: netClass(p.netChips) },
        { label: <Term help="Net chips divided by hands dealt.">Chips per hand</Term>, value: fmtDec(chipsPerHand, 1, true), tone: netClass(chipsPerHand) },
        { label: <Term k="bb100">bb / 100</Term>, note: bb ? `big blind ${fmtChips(bb)}` : null, value: fmtDec(bbPer100, 1, true), tone: netClass(bbPer100) },
        { label: 'Buy-ins', value: fmtChips(p.buyIns) },
        { label: 'Cash out', value: fmtChips(p.cashOut) },
      ],
    },
    {
      title: 'Hands',
      rows: [
        { label: 'Hands dealt', value: fmtChips(p.handsDealt) },
        { label: 'Hands won', value: fmtChips(p.handsWon) },
        { label: <Term k="winRate">Win rate</Term>, value: fmtPct(p.winRate) },
        { label: 'Showdowns', value: fmtChips(p.shownHands?.length ?? showdownTotal) },
        { label: 'Showdowns won', note: showdownTotal ? `${fmtChips(showdownWins)} of ${fmtChips(showdownTotal)}` : null, value: fmtPct(pctOf(showdownWins, showdownTotal)) },
        { label: <Term k="luck">Luckiness</Term>, value: fmtPct(p.luckiness) },
      ],
    },
    {
      title: 'Before the flop',
      rows: [
        { label: <Term k="vpip">VPIP</Term>, value: fmtPct(p.vpip) },
        { label: <Term k="pfr">PFR</Term>, value: fmtPct(p.pfr) },
        { label: <Term k="foldPct">Preflop fold</Term>, value: fmtPct(p.preflopFoldPct) },
        { label: <Term k="threeBet">3-Bet</Term>, value: fmtPct(threeBet) },
      ],
    },
    {
      title: 'After the flop',
      rows: [
        { label: <Term k="af">Aggression factor</Term>, value: fmtAF(p.af) },
        { label: <Term k="cbet">C-Bet</Term>, value: fmtPct(cbet) },
        { label: <Term k="wtsd">WTSD</Term>, value: fmtPct(wtsd) },
        { label: <Term k="wsd">W$SD</Term>, value: fmtPct(wsd) },
      ],
    },
  ];

  // The radar scores each stat 0–100; the list beside it says how.
  const axes = [
    { key: 'vpip', label: 'VPIP', score: Math.min(p.vpip, 100), value: fmtPct(p.vpip) },
    { key: 'pfr', label: 'PFR', score: Math.min(p.pfr, 100), value: fmtPct(p.pfr) },
    { key: 'af', label: 'Aggression', score: Math.min(p.af * 20, 100), value: fmtAF(p.af) },
    { key: 'winRate', label: 'Win rate', score: Math.min(p.winRate, 100), value: fmtPct(p.winRate) },
    { key: 'tightness', label: 'Tightness', score: p.tightness, value: fmtDec(p.tightness, 0) },
    { key: 'luck', label: 'Luckiness', score: Math.min(p.luckiness * 2, 100), value: fmtPct(p.luckiness) },
  ];
  const radarData = axes.map(a => ({ subject: a.label, value: a.score }));

  const oppHands = openOpp
    ? hh.filter(h => h.wasShown && (h.opponents || []).some(op => op.name === openOpp && op.c1))
    : [];
  const shownOppHands = showAll ? oppHands : oppHands.slice(0, TOP);

  return (
    <div className="st">
      <section className="panel st-numbers" aria-label="All figures">
        {groups.map(g => <StatGroup key={g.title} title={g.title} rows={g.rows} />)}
      </section>

      <section className="panel st-profile" aria-labelledby="st-profile-title">
        <div className="st-radar">
          <h3 className="panel-title" id="st-profile-title">Style profile</h3>
          <p className="panel-sub">Six stats on one 0 to 100 scale.</p>
          {/* Decorative for assistive tech: every value on it is in the list beside it. */}
          <div aria-hidden="true">
            <ResponsiveContainer width="100%" height={280}>
              <RadarChart data={radarData} outerRadius="72%" accessibilityLayer={false}>
                <PolarGrid {...polarGridProps} />
                <PolarAngleAxis dataKey="subject" {...polarAngleAxisProps} />
                <Radar dataKey="value" {...radarProps()} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="st-scoring">
          <h3 className="panel-title st-scoring-title">How it’s scored</h3>
          <dl className="st-axes">
            {axes.map(a => {
              const term = lookupTerm(a.key);
              return (
                <div key={a.key} className="st-axis">
                  <dt>
                    <span className="st-axis-name">{a.label}</span>
                    <span className="st-axis-value num">{a.value}</span>
                    <span className="st-axis-score num">scores {fmtDec(a.score, 0)}</span>
                  </dt>
                  <dd>
                    {term?.desc}
                    <span className="st-axis-scale">{term?.radar || term?.scale}</span>
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      </section>

      {(posRows.length > 0 || h2h.length > 0) && (
        <div className="st-pair">
          {posRows.length > 0 && (
            <section className="panel panel-flush" aria-labelledby="st-pos-title">
              <div className="panel-head">
                <div>
                  <h3 className="panel-title" id="st-pos-title">By position</h3>
                  <p className="panel-sub">How the same player behaves from each seat.</p>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table data-table-compact st-table" aria-labelledby="st-pos-title">
                  <thead>
                    <tr>
                      <th>Position</th>
                      <th className="num">Hands</th>
                      <th className="num"><Term k="vpip">VPIP</Term></th>
                      <th className="num"><Term k="pfr">PFR</Term></th>
                      <th className="num"><Term k="winRate">Win %</Term></th>
                    </tr>
                  </thead>
                  <tbody>
                    {posRows.map(r => (
                      <tr key={r.k}>
                        <th scope="row"><strong>{POS_LABEL[r.k]}</strong> <span className="muted">{r.k}</span></th>
                        <td className="num">{fmtChips(r.h)}</td>
                        <td className="num">{fmtPct(pctOf(r.v, r.h))}</td>
                        <td className="num">{fmtPct(pctOf(r.p, r.h))}</td>
                        <td className="num">{fmtPct(pctOf(r.w, r.h))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {h2h.length > 0 && (
            <section className="panel panel-flush" aria-labelledby="st-h2h-title">
              <div className="panel-head">
                <div>
                  <h3 className="panel-title" id="st-h2h-title">Head-to-head at showdown</h3>
                  <p className="panel-sub">Pick an opponent to see the hands.</p>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table data-table-compact st-table st-h2h" aria-labelledby="st-h2h-title" ref={h2hRef}>
                  <thead>
                    <tr>
                      <th>Opponent</th>
                      <th className="num">Won</th>
                      <th className="num">Lost</th>
                      <th className="num">Showdowns</th>
                    </tr>
                  </thead>
                  <tbody>
                    {h2h.map(o => {
                      const on = openOpp === o.name;
                      const pick = () => { setOpenOpp(on ? null : o.name); setOpenHand(null); setShowAll(false); };
                      return (
                        <tr key={o.name} className={`is-clickable${on ? ' is-selected' : ''}`} onClick={pick}>
                          <th scope="row">
                            <button type="button" className="st-h2h-pick" data-opp={o.name} aria-pressed={on} onClick={(e) => { e.stopPropagation(); pick(); }}>
                              <PlayerLabel name={o.name} dot />
                              <Icon name="chevron-right" />
                            </button>
                          </th>
                          <td className="num pos">{fmtChips(o.w)}</td>
                          <td className="num neg">{fmtChips(o.l)}</td>
                          <td className="num">{fmtChips(o.n)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {openOpp && (
        <section className="st-h2h-hands" aria-labelledby="st-h2h-hands-title">
          <div className="section-head">
            <div>
              <h3 className="section-heading" id="st-h2h-hands-title">Showdowns against {openOpp}</h3>
              <p className="section-sub">Every hand where both players’ cards were shown.</p>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={closeOpp}>
              <Icon name="x" />Close
            </button>
          </div>
          {oppHands.length === 0 ? (
            <p className="empty-inline">No showdown hands recorded against {openOpp}.</p>
          ) : (
            <div className="panel panel-flush">
              {shownOppHands.map((h, idx) => {
                const key = `h2h-${idx}`;
                const oc = (h.opponents || []).find(op => op.name === openOpp);
                return (
                  <BigPotCard
                    key={key}
                    kind={h.isSplit ? 'split' : h.won ? 'win' : 'loss'}
                    rank={null}
                    h={h.myHandName ? { ...h, myHandName: plainCase(h.myHandName) } : h}
                    isMerged={isMerged && !showYear}
                    extraDetails={isMerged && showYear && h.sessionDate ? <StoryDate date={h.sessionDate} /> : null}
                    amountNode={<HandAmount h={h} />}
                    versus={oc && oc.c1 && <Versus verb="against" name={openOpp} cards={[oc.c1, oc.c2]} />}
                    expanded={openHand === key}
                    onToggle={() => setOpenHand(x => (x === key ? null : key))}
                    log={getLog ? getLog(h) : []}
                    onReplay={onReplay ? () => onReplay(h) : null}
                  />
                );
              })}
              {oppHands.length > TOP && (
                <div className="hl-more">
                  <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showAll} onClick={() => { setShowAll(s => !s); setOpenHand(null); }}>
                    {showAll ? `Show first ${TOP}` : `Show all ${fmtChips(oppHands.length)}`}
                    <Icon name="chevron-down" className="ico-chev" />
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
