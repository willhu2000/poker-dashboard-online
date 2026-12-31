import { useEffect, useId, useMemo, useRef, useState } from 'react';
import CoachingReport, { CoachFocus } from './CoachingReport.jsx';
import HandReplayer from './HandReplayer.jsx';
import ChipTimeline from './ChipTimeline.jsx';
import AdvancedStats from './AdvancedStats.jsx';
import PlayerHands from './PlayerHands.jsx';
import PlayerHighlights from './PlayerHighlights.jsx';
import PlayerRange from './PlayerRange.jsx';
import { Avatar, Icon, Tabs, TabPanel, Term } from './ui.jsx';
import { chipsToDollars } from '../playerConfig.js';
import { fmtAF, fmtChips, fmtDateLong, fmtDateShort, fmtDec, fmtNet, fmtPct, netClass, plural, spansYears } from '../format.js';
import { HANDS_VIEW, chipsLost, distinctHands, handId, keyHands, plainCase, styleOf, takeHome } from '../playerHands.js';

// The player view: one person's results and habits, inside a session (or
// several merged). A result-first header, then five sections behind sticky
// secondary tabs: Summary (id `overview`, with the preflop range grid as its
// centrepiece), Coaching, Highlights, Hands and Stats. Only the open section is mounted; what
// each one needs to remember across a switch (search, filters, selections)
// lives here, and all of it starts fresh when the player changes.
//
//   player, isMerged, isViewer, handActionLogs, onRename, sessions, playerConfig
//   sessionId        the open session's id when not merged (for the coach)
//   section          active section id — controlled when given. 'range' is
//                    accepted for old links: the range grid lives in Overview
//   onSectionChange  (id) => void

const SECTION_IDS = ['overview', 'coaching', 'highlights', 'hands', 'stats'];
const KNOWN_HELP = 'Hole cards are recorded for whoever downloaded the log, and for anyone else only when they showed their hand.';

export default function PlayerDetail({ section, onSectionChange, player, ...rest }) {
  const [ownSection, setOwnSection] = useState('overview');
  const wanted = section ?? ownSection;
  const active = SECTION_IDS.includes(wanted) ? wanted : 'overview';
  const setSection = (id) => {
    if (section == null) setOwnSection(id);
    onSectionChange?.(id);
  };
  // Keyed by name: search text, filters and open rows belong to one player.
  return <PlayerBody key={player.name} player={player} section={active} setSection={setSection} {...rest} />;
}

function PlayerBody({
  player: p, section, setSection,
  isMerged = false, isViewer = false, handActionLogs = {}, onRename = null,
  sessions = [], playerConfig = null, sessionId = null,
}) {
  const [handsView, setHandsView] = useState(HANDS_VIEW);
  const [rangeView, setRangeView] = useState({ grid: null, category: null, allCats: false, allRows: false });
  const [hlView, setHlView] = useState({ kind: 'pots', expanded: null, all: {} });
  const [timelineMode, setTimelineMode] = useState(null);
  // Hand open in the replayer ({ log, hand, heroName, heroCards, context }), or null.
  const [replay, setReplay] = useState(null);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const renameBtn = useRef(null);
  const barRef = useRef(null);
  const panelRef = useRef(null);
  const tabsId = useId();

  const hh = useMemo(() => p.handsHistory || [], [p.handsHistory]);
  const key = useMemo(() => keyHands(p), [p]);
  const style = styleOf(p);
  const netDollars = chipsToDollars(p.netChips, playerConfig);
  const knownCount = hh.filter(h => h.c1 && h.c2).length;
  const sessionCount = new Set(hh.map(h => h.sessionId ?? '_single')).size;
  // Hands from more than one calendar year: every short date then shows its
  // year, or "Jan 9" this year and "Jan 9" last year would read the same.
  const showYear = useMemo(() => spansYears(hh.map(h => h.sessionDate)), [hh]);

  // Action log for a hand. Merged data keys logs `${sessionId}_${num}`; a lone
  // session by `num`; saves from before that kept the log on the hand itself.
  const getLog = (entry) => {
    const k = entry.sessionId ? `${entry.sessionId}_${entry.num}` : entry.num;
    return handActionLogs[k] ?? entry.actionLog ?? [];
  };

  // Open the replayer with this player as the hero, so their cards are face up.
  const openReplay = (entry) => setReplay({
    log: getLog(entry),
    hand: entry,
    heroName: p.name,
    heroCards: entry.c1 && entry.c2 ? [entry.c1, entry.c2] : null,
    context: entry.sessionDate ? fmtDateLong(entry.sessionDate) : undefined,
  });

  // When the tabs are parked under the top bar, a new section starts at its top
  // rather than wherever the last one was scrolled to.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    const panel = panelRef.current, bar = barRef.current;
    if (!panel || !bar) return;
    const gap = panel.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
    if (gap < 0) window.scrollBy({ top: gap - 16, behavior: 'instant' });
  }, [section]);

  // The compact avatar + name in the section bar says whose data this is once
  // the header has scrolled away. Until the bar is actually parked under the top
  // bar the header right above it says the same thing, so it stays folded.
  const sentinelRef = useRef(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const bar = barRef.current, sentinel = sentinelRef.current;
    if (!bar || !sentinel || typeof IntersectionObserver === 'undefined') return undefined;
    let io = null;
    const watch = () => {
      io?.disconnect();
      const parkedAt = parseFloat(getComputedStyle(bar).top) || 0;
      io = new IntersectionObserver(([entry]) => {
        setStuck(!entry.isIntersecting && entry.boundingClientRect.top <= parkedAt + 1);
      }, { rootMargin: `-${Math.ceil(parkedAt) + 1}px 0px 0px 0px` });
      io.observe(sentinel);
    };
    watch();
    // The top bar is shorter on phones, so the parking line moves with the width.
    window.addEventListener('resize', watch);
    return () => { io?.disconnect(); window.removeEventListener('resize', watch); };
  }, []);

  // A jump made from inside a section ("Show these hands", a highlights line,
  // "Full report") unmounts the control that was used. Focus then goes to the
  // tab of the section that opened, which also announces where the user is.
  const focusTab = useRef(false);
  useEffect(() => {
    if (!focusTab.current) return;
    focusTab.current = false;
    barRef.current?.querySelector('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  }, [section]);
  const jump = (id) => { focusTab.current = id !== section; setSection(id); };
  const openHands = (patch) => {
    if (patch) setHandsView({ ...HANDS_VIEW, sortCol: handsView.sortCol, sortDir: handsView.sortDir, all: handsView.all, ...patch });
    jump('hands');
  };
  const openHighlights = (kind) => {
    setHlView(v => ({ ...v, kind, expanded: null }));
    jump('highlights');
  };

  function startRename() { setRenameValue(p.name); setRenaming(true); }
  function stopRename() { setRenaming(false); requestAnimationFrame(() => renameBtn.current?.focus()); }
  function commitRename(e) { e.preventDefault(); onRename?.(renameValue); stopRename(); }

  const tabs = [
    // Labelled Summary: the session's own primary tab on the same screen is called Overview.
    { id: 'overview', label: 'Summary' },
    { id: 'coaching', label: 'Coaching' },
    { id: 'highlights', label: 'Highlights' },
    { id: 'hands', label: 'Hands', count: hh.length },
    { id: 'stats', label: 'Stats' },
  ];

  return (
    <div className="pd">
      <header className="pd-head">
        <Avatar name={p.name} size="lg" decorative />
        <div className="pd-id">
          {renaming ? (
            <form className="pd-rename" onSubmit={commitRename}>
              <label className="sr-only" htmlFor={`${tabsId}-rename`}>Player name</label>
              <input
                id={`${tabsId}-rename`}
                className="input"
                type="text"
                value={renameValue}
                onChange={e => setRenameValue(e.target.value)}
                onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); stopRename(); } }}
                autoFocus
              />
              <button type="submit" className="btn"><Icon name="check" />Save</button>
              <button type="button" className="btn btn-ghost" onClick={stopRename}>Cancel</button>
            </form>
          ) : (
            <div className="pd-name-row">
              <h2 className="pd-name">{p.name}</h2>
              {isViewer && <span className="badge badge-accent">You</span>}
              <span className="badge pd-style"><Term help={style.help} label={style.label}>{style.label}</Term></span>
              {onRename && (
                <button ref={renameBtn} type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="Rename player" data-tip="Rename" onClick={startRename}>
                  <Icon name="pencil" />
                </button>
              )}
            </div>
          )}
          <div className="page-meta pd-meta">
            <span>{plural(p.handsDealt, 'hand')}</span>
            {(isMerged || sessionCount > 1) && <span>{plural(sessionCount, 'session')}</span>}
            <span>
              <Term help={KNOWN_HELP}>Cards known</Term>
              <span className="num">{fmtChips(knownCount)} of {fmtChips(hh.length)}</span>
            </span>
          </div>
        </div>
        <div className="stat stat-lg pd-net">
          <div className="stat-label"><Term k="netChips">Net chips</Term></div>
          <div className={`stat-value num ${netClass(p.netChips)}`}>{fmtNet(p.netChips)}</div>
          {netDollars && <div className="stat-sub num">{netDollars}</div>}
        </div>
      </header>

      <div ref={sentinelRef} className="pd-bar-sentinel" aria-hidden="true" />
      <div className={`sticky-bar pd-bar${stuck ? ' is-stuck' : ''}`} ref={barRef}>
        <span className="player pd-bar-id" aria-hidden={!stuck}>
          <Avatar name={p.name} size="sm" decorative />
          <span className="player-name" title={p.name}>{p.name}</span>
        </span>
        <Tabs variant="secondary" id={tabsId} label={`Sections for ${p.name}`} tabs={tabs} value={section} onChange={setSection} />
      </div>

      <div ref={panelRef}>
        <TabPanel tabs={tabsId} value={section} className="pd-section">
          {section === 'overview' && (
            <Overview
              p={p} hh={hh} keyed={key} playStyle={style}
              isMerged={isMerged} isViewer={isViewer} showYear={showYear}
              timelineMode={timelineMode ?? (isMerged ? 'net' : 'stack')}
              onTimelineMode={setTimelineMode}
              range={{
                player: p, isMerged, isViewer, showYear, view: rangeView, onViewChange: setRangeView,
                onShowHands: (hands, label) => openHands({ scope: { label, ids: hands.map(handId) } }),
              }}
              coach={{ player: p, isMerged, isViewer, handActionLogs, sessions, playerConfig }}
              onOpenCoaching={() => jump('coaching')}
              onOpenHighlights={openHighlights}
            />
          )}

          {section === 'coaching' && (
            <CoachingReport
              player={p}
              isMerged={isMerged}
              isViewer={isViewer}
              handActionLogs={handActionLogs}
              sessions={sessions}
              playerConfig={playerConfig}
              sessionId={sessionId}
              onOpenHands={(query) => openHands(query ? { query: String(query) } : null)}
            />
          )}

          {section === 'highlights' && (
            <PlayerHighlights
              player={p} hands={key} isMerged={isMerged} isViewer={isViewer} showYear={showYear}
              view={hlView} onViewChange={setHlView}
              getLog={getLog} onReplay={openReplay}
            />
          )}

          {section === 'hands' && (
            <PlayerHands
              player={p} isMerged={isMerged} showYear={showYear}
              view={handsView} onViewChange={setHandsView}
              getLog={getLog} onReplay={openReplay}
            />
          )}

          {section === 'stats' && (
            <AdvancedStats player={p} isMerged={isMerged} showYear={showYear} getLog={getLog} onReplay={openReplay} playerConfig={playerConfig} />
          )}
        </TabPanel>
      </div>

      {replay && (
        <HandReplayer
          log={replay.log} hand={replay.hand} heroName={replay.heroName} heroCards={replay.heroCards}
          context={replay.context} onClose={() => setReplay(null)}
        />
      )}
    </div>
  );
}

// ── Overview ──────────────────────────────────────────────────────────────────

function Stat({ label, value, sub, tone }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className={`stat-value num${tone ? ` ${tone}` : ''}`}>{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

// One line of the highlights summary; the whole row opens that list.
function Moment({ icon, title, meta, value, tone, onOpen }) {
  return (
    <button type="button" className="list-row pd-moment" onClick={onOpen}>
      <Icon name={icon} size="lg" />
      <span className="list-main">
        <span className="list-title">{title}</span>
        {meta && <span className="list-meta">{meta}</span>}
      </span>
      <span className={`list-end num pd-moment-value${tone ? ` ${tone}` : ''}`}>{value}</span>
      <Icon name="chevron-right" />
    </button>
  );
}

const handMeta = (h, isMerged, showYear) => (
  <>
    {h.myHandName && <span>{plainCase(h.myHandName)}</span>}
    <span>Hand #{h.num}</span>
    {isMerged && h.sessionDate && <span>{fmtDateShort(h.sessionDate, { year: showYear })}</span>}
  </>
);

// "across 25 hands" when one hand counts more than once (a win against two players).
const acrossHands = (entries) => {
  const hands = distinctHands(entries);
  return entries.length > 0 && hands !== entries.length ? <span>across {plural(hands, 'hand')}</span> : null;
};

function Overview({ p, hh, keyed, playStyle, isMerged, isViewer, showYear, timelineMode, onTimelineMode, range, coach, onOpenCoaching, onOpenHighlights }) {
  const chipsPerHand = p.handsDealt > 0 ? +(p.netChips / p.handsDealt).toFixed(1) : null;
  const showdownTotal = hh.filter(h => h.wasShown).length;
  const showdownWins = hh.filter(h => h.wasShown && h.won).length;
  const showdownPct = showdownTotal > 0 ? showdownWins / showdownTotal * 100 : null;
  const { wins, losses, splits, badBeats, suckOuts, coolers, premium, premiumRecord } = keyed;
  const topWin = wins[0], topLoss = losses[0], topSplit = splits[0];
  const record = Object.entries(premiumRecord);

  return (
    <div className="pd-overview">
      <div className="stat-row pd-stats">
        <Stat
          label={<Term k="winRate">Win rate</Term>}
          value={fmtPct(p.winRate)}
          sub={`${fmtChips(p.handsWon)} of ${plural(p.handsDealt, 'hand')}`}
        />
        <Stat label={<Term k="vpip">VPIP</Term>} value={fmtPct(p.vpip)} sub={playStyle.looseLabel} />
        <Stat label={<Term k="pfr">PFR</Term>} value={fmtPct(p.pfr)} sub={`Folds ${fmtPct(p.preflopFoldPct)} preflop`} />
        <Stat label={<Term k="af">Aggression</Term>} value={fmtAF(p.af)} sub={playStyle.aggLabel} />
        <Stat
          label={<Term help="Share of the showdowns this player reached that they won.">Showdowns won</Term>}
          value={fmtPct(showdownPct)}
          sub={showdownTotal > 0 ? `${fmtChips(showdownWins)} of ${fmtChips(showdownTotal)}` : 'No showdowns yet'}
        />
        <Stat
          label={<Term help="Net chips divided by hands dealt.">Chips per hand</Term>}
          value={fmtDec(chipsPerHand, 1, true)}
          tone={netClass(chipsPerHand)}
        />
      </div>

      <PlayerRange {...range} />

      <ChipTimeline
        handsHistory={hh}
        isViewer={isViewer}
        name={p.name}
        mode={timelineMode}
        onModeChange={onTimelineMode}
      />

      <div className="pd-pair">
        <div className="pd-pair-col"><CoachFocus {...coach} onOpen={onOpenCoaching} /></div>
        <section className="pd-pair-col pd-moments" aria-labelledby="pd-moments-title">
          <div className="section-head">
            <div>
              <h3 className="section-heading" id="pd-moments-title">Highlights</h3>
              <p className="section-sub">The hands worth retelling. Open a line to see them.</p>
            </div>
          </div>
          <div className="list pd-moment-list">
            <Moment
              icon="trophy" title="Biggest pot won" tone={topWin ? 'pos' : 'even'}
              value={topWin ? fmtChips(takeHome(topWin)) : '—'}
              meta={topWin ? handMeta(topWin, isMerged, showYear) : <span>None yet</span>}
              onOpen={() => onOpenHighlights('pots')}
            />
            <Moment
              icon="trending-down" title="Biggest pot lost" tone={topLoss ? 'neg' : 'even'}
              value={topLoss ? fmtChips(chipsLost(topLoss)) : '—'}
              meta={topLoss ? handMeta(topLoss, isMerged, showYear) : <span>None yet</span>}
              onOpen={() => onOpenHighlights('pots')}
            />
            {topSplit && (
              <Moment
                icon="chips" title="Biggest pot split"
                value={fmtChips(takeHome(topSplit))}
                meta={<><span>of {fmtChips(topSplit.potSize)}</span><span>Hand #{topSplit.num}</span>{isMerged && topSplit.sessionDate && <span>{fmtDateShort(topSplit.sessionDate, { year: showYear })}</span>}</>}
                onOpen={() => onOpenHighlights('pots')}
              />
            )}
            <Moment
              icon="zap" title="Bad beats" value={fmtChips(badBeats.length)}
              meta={<><span>Lost with two pair or better</span>{acrossHands(badBeats)}</>}
              onOpen={() => onOpenHighlights('badbeats')}
            />
            <Moment
              icon="dice" title="Suck-outs" value={fmtChips(suckOuts.length)}
              meta={<><span>Won from behind</span>{acrossHands(suckOuts)}</>}
              onOpen={() => onOpenHighlights('suckouts')}
            />
            <Moment
              icon="snowflake" title="Coolers" value={fmtChips(coolers.length)}
              meta={<><span>Strong hand against strong hand</span>{acrossHands(coolers)}</>}
              onOpen={() => onOpenHighlights('coolers')}
            />
            <Moment
              icon="crown" title="Premium showdowns" value={fmtChips(premium.length)}
              meta={record.length > 0
                ? record.map(([label, rec]) => <span key={label}>{label} {rec.wins}W–{rec.losses}L</span>)
                : <span>AA, KK, QQ and suited AK</span>}
              onOpen={() => onOpenHighlights('premium')}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
