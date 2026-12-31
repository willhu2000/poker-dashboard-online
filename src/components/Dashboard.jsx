import { useCallback, useEffect, useRef, useState } from 'react';
import Leaderboard from './Leaderboard.jsx';
import PlayerDetail from './PlayerDetail.jsx';
import OverviewCharts from './OverviewCharts.jsx';
import { Avatar, Icon, Menu, PageHeader, TabPanel, Tabs, Term } from './ui.jsx';
import { resolveCanonicalFromDisplay, chipsToDollars } from '../playerConfig.js';
import { playersToCsv, buildTextSummary, downloadFile, safeFileName } from '../exportSummary.js';
import { fmtAF, fmtChips, fmtDateLong, fmtDateShort, fmtNet, fmtPct, netClass, parseLocalDate, plural } from '../format.js';
import { notify } from '../notices.js';

// The session view: one session, or several combined. Two primary tabs —
// Overview answers "who won and how does everyone play", Players holds the
// per-player deep dive (PlayerDetail, owned by the player surface).

const TAB_LIST = [
  { id: 'overview', label: 'Overview' },
  { id: 'players', label: 'Players' },
];

const sessionDate = (s) => s.gameDate || s.uploadedAt || '';
const newestFirst = (a, b) => sessionDate(b).localeCompare(sessionDate(a));

// 1 → "1st", 2 → "2nd", 11 → "11th", 23 → "23rd".
function ordinal(n) {
  const teens = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teens ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
}

// "Jan 9 – Feb 27, 2026" for the sessions in view (one date when they share it).
function dateSpan(sessions) {
  const dates = sessions.map(s => parseLocalDate(sessionDate(s))).filter(Boolean).sort((a, b) => a - b);
  if (!dates.length) return null;
  const first = dates[0];
  const last = dates[dates.length - 1];
  if (first.getTime() === last.getTime()) return fmtDateLong(first);
  if (first.getFullYear() === last.getFullYear()) return `${fmtDateShort(first)} – ${fmtDateShort(last)}, ${last.getFullYear()}`;
  return `${fmtDateShort(first)}, ${first.getFullYear()} – ${fmtDateShort(last)}, ${last.getFullYear()}`;
}

// Which sessions a combined view includes: a small dialog of checkboxes. Ticks
// are a draft until Apply, so the (expensive) merge runs once however many
// boxes change; Escape or a press elsewhere drops the draft.
function ScopePicker({ sessions, selectedIds, onApply }) {
  const [draft, setDraft] = useState(selectedIds);
  const ordered = [...sessions].sort(newestFirst);
  const everything = draft.length === sessions.length;
  const dirty = draft.length !== selectedIds.length || draft.some(id => !selectedIds.includes(id));
  const toggle = (id, on) => setDraft(d => (on ? [...d, id] : d.filter(x => x !== id)));

  return (
    <Menu
      role="dialog"
      triggerClassName="chip"
      trigger={<><Icon name="layers" />{selectedIds.length} of {sessions.length} sessions<Icon name="chevron-down" className="ico-chev" /></>}
      onOpenChange={(open) => { if (open) setDraft(selectedIds); }}
    >
      {({ close }) => (
        <>
          <fieldset className="scope-set">
            <legend className="menu-label">Sessions included</legend>
            <div className="scope-list">
              {ordered.map(s => (
                <label key={s.id} className="menu-item">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={draft.includes(s.id)}
                    onChange={(e) => toggle(s.id, e.target.checked)}
                  />
                  <span className="num">{parseLocalDate(s.gameDate) ? fmtDateLong(s.gameDate) : s.fileName}</span>
                  <span className="scope-hands num">{plural(s.handCount, 'hand')}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="menu-sep" />
          <div className="scope-foot">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(everything ? [] : sessions.map(s => s.id))}>
              {everything ? 'None' : 'All'}
            </button>
            <span className="scope-hint" role="status">{draft.length === 0 ? 'Pick at least one' : ''}</span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={draft.length === 0}
              onClick={() => {
                if (dirty) onApply(sessions.filter(s => draft.includes(s.id)).map(s => s.id));
                close();
              }}
            >
              Apply
            </button>
          </div>
        </>
      )}
    </Menu>
  );
}

// A result tile about one person: who, their net, then how much and how loosely
// they played ("450 hands, 61.6% VPIP", plus dollars when a chip rate is set).
// The name opens the player.
function PersonStat({ label, player, you = false, rank = null, playerConfig, onOpen }) {
  const dollars = chipsToDollars(player.netChips, playerConfig);
  return (
    <div className="stat kpi-person">
      <div className="stat-label">{label}</div>
      <button type="button" className="kpi-who" onClick={() => onOpen(player.name)}>
        <Avatar name={player.name} size="sm" decorative />
        <span className="player-name" title={player.name}>{player.name}</span>
        {you && <span className="badge badge-accent">You</span>}
      </button>
      <div className={`stat-value ${netClass(player.netChips)}`}>{fmtNet(player.netChips)}</div>
      <div className="stat-sub">
        {rank && <span>{rank}</span>}
        <span className="num">{plural(player.handsDealt, 'hand')}</span>
        <span className="num">{fmtPct(player.vpip)} <Term k="vpip">VPIP</Term></span>
        {dollars && <span className="num">{dollars}</span>}
      </div>
    </div>
  );
}

export default function Dashboard({
  data, fileName, sessionFileName = null, isMerged, selectedIds = [], allSessions = [], viewerNames = [],
  onBack, onUpdateSessions, playerConfig = null, onPlayerConfigChange,
  tab: tabProp, player: playerProp, onNavigate,
}) {
  const { players, handCount } = data;
  const playerList = Object.values(players).sort((a, b) => b.netChips - a.netChips);
  const viewer = playerList.find(p => viewerNames.includes(p.name)) || null;
  const defaultPlayer = viewer?.name || playerList[0]?.name || null;

  // Tab and player come from the shell (and live in the URL) when it passes
  // onNavigate; rendered bare (the fixtures page) the view keeps them itself.
  const controlled = typeof onNavigate === 'function';
  const [localTab, setLocalTab] = useState('overview');
  const [localPlayer, setLocalPlayer] = useState(null);
  const tab = (controlled ? tabProp : localTab) === 'players' ? 'players' : 'overview';
  const requested = controlled ? playerProp : localPlayer;
  // The roster can change under us (sessions added, scope narrowed, a rename):
  // a player who is no longer here falls back to the default.
  const selectedName = requested && Object.hasOwn(players, requested) ? requested : defaultPlayer;
  const selected = selectedName ? players[selectedName] : null;
  // The player section is held here so it survives switching player and tab.
  // Only the default is ours: PlayerDetail owns the list of section ids and
  // falls back to its Overview for one it does not (or no longer) know.
  const [section, setSection] = useState('overview');

  const navigate = useCallback((next) => {
    if (controlled) { onNavigate(next); return; }
    if (next.tab) setLocalTab(next.tab);
    if ('player' in next) setLocalPlayer(next.player);
  }, [controlled, onNavigate]);

  // Every player mention on Overview lands on Players with that person chosen,
  // at the top of the page, with keyboard focus on their chip.
  const switcherRef = useRef(null);
  const arriving = useRef(false);
  function openPlayer(name) {
    arriving.current = true;
    navigate({ tab: 'players', player: name });
  }
  useEffect(() => {
    if (tab !== 'players') return;
    const rail = switcherRef.current;
    const chip = rail?.querySelector('[aria-pressed="true"]');
    if (arriving.current) {
      arriving.current = false;
      window.scrollTo(0, 0);
      chip?.focus({ preventScroll: true });
    }
    // Phones: the switcher is one scrolling rail — keep the chosen chip in it.
    if (rail && chip && rail.scrollWidth > rail.clientWidth) {
      const box = rail.getBoundingClientRect();
      const c = chip.getBoundingClientRect();
      if (c.left < box.left + 16) rail.scrollLeft -= box.left + 16 - c.left;
      else if (c.right > box.right - 16) rail.scrollLeft += c.right - (box.right - 16);
    }
  }, [tab, selectedName]);

  // …and fade its right edge while more players lie beyond it (the cue that it scrolls).
  const playerCount = playerList.length;
  useEffect(() => {
    const rail = switcherRef.current;
    if (tab !== 'players' || !rail) return undefined;
    const mark = () => rail.classList.toggle('has-more', rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 4);
    mark();
    rail.addEventListener('scroll', mark, { passive: true });
    window.addEventListener('resize', mark);
    return () => {
      rail.removeEventListener('scroll', mark);
      window.removeEventListener('resize', mark);
    };
  }, [tab, playerCount, selectedName]);

  // Exports keep the names they always had: a session's stored file name, or
  // the "N of M sessions merged" label — not the human date shown as the title.
  const exportLabel = sessionFileName || fileName;

  function handleExportCsv() {
    const name = safeFileName(exportLabel, 'csv');
    downloadFile(name, playersToCsv(playerList), 'text/csv');
    notify({ tone: 'good', text: `Saved ${name}` });
  }

  async function handleCopySummary() {
    const text = buildTextSummary(playerList, exportLabel, handCount);
    try {
      await navigator.clipboard.writeText(text);
      notify({ tone: 'good', text: 'Summary copied to the clipboard' });
    } catch {
      // Clipboard blocked (e.g. insecure context) — fall back to a download.
      const name = safeFileName(exportLabel, 'txt');
      downloadFile(name, text, 'text/plain');
      notify({ tone: 'info', text: `The clipboard is not available here, so the summary was saved as ${name}` });
    }
  }

  // Rename a player from the deep-dive header. `displayName` is what the UI shows
  // (already alias/rename-resolved); map it back to the canonical name to set the
  // rename, then keep the current selection pointed at the new display name.
  function renamePlayer(displayName, rawNewName) {
    if (!onPlayerConfigChange) return;
    const newName = (rawNewName || '').trim();
    const canonical = resolveCanonicalFromDisplay(displayName, playerConfig);
    const renames = { ...(playerConfig?.renames || {}) };
    if (!newName || newName === canonical) delete renames[canonical];
    else renames[canonical] = newName;
    onPlayerConfigChange({ ...(playerConfig || {}), renames });
    const resultName = (!newName || newName === canonical) ? canonical : newName;
    if (selectedName === displayName) navigate({ player: resultName });
  }

  const session = isMerged ? null : allSessions.find(s => s.id === selectedIds[0]) || null;
  const inView = isMerged ? allSessions.filter(s => selectedIds.includes(s.id)) : [];
  const title = isMerged
    ? 'All-time'
    : (session && parseLocalDate(session.gameDate) ? fmtDateLong(session.gameDate) : fileName);
  const span = dateSpan(inView);
  const meta = isMerged && allSessions.length > 0 ? (
    <>
      <ScopePicker sessions={allSessions} selectedIds={selectedIds} onApply={(ids) => onUpdateSessions?.(ids)} />
      {span && <span className="num">{span}</span>}
    </>
  ) : null;

  const header = (
    <PageHeader
      title={title}
      meta={meta}
      back={!isMerged && onBack ? { label: 'Sessions', onClick: onBack } : undefined}
      actions={(
        <>
          <button type="button" className="btn only-wide" onClick={handleCopySummary}><Icon name="copy" />Copy summary</button>
          <button type="button" className="btn only-wide" onClick={handleExportCsv}><Icon name="download" />Export CSV</button>
          <span className="only-narrow">
            <Menu label="Share and export" trigger={<Icon name="more" />} triggerClassName="btn btn-icon" align="end">
              <button type="button" className="menu-item" role="menuitem" onClick={handleCopySummary}><Icon name="copy" />Copy summary</button>
              <button type="button" className="menu-item" role="menuitem" onClick={handleExportCsv}><Icon name="download" />Export CSV</button>
            </Menu>
          </span>
        </>
      )}
      tabs={playerList.length > 0 && (
        <Tabs
          id="dash"
          label="Session sections"
          value={tab}
          onChange={(id) => navigate({ tab: id })}
          tabs={TAB_LIST.map(t => (t.id === 'players' ? { ...t, count: playerList.length } : t))}
        />
      )}
    />
  );

  if (playerList.length === 0) {
    return (
      <div className="dash">
        {header}
        <div className="empty-state">
          <Icon name="users" />
          <div className="empty-title">Nobody was dealt in</div>
          <div className="empty-body">This log has no completed hands yet, so there are no results to show.</div>
        </div>
      </div>
    );
  }

  const top = playerList[0];
  const last = playerList.length > 1 ? playerList[playerList.length - 1] : null;
  // The two style superlatives, by the rules they always had: the highest AF of
  // anyone, and the lowest VPIP among players with at least five hands.
  const mostAgg = [...playerList].sort((a, b) => b.af - a.af)[0];
  const tightest = playerList.filter(p => p.handsDealt >= 5).sort((a, b) => a.vpip - b.vpip)[0];
  const viewerRank = viewer ? playerList.indexOf(viewer) + 1 : 0;

  return (
    <div className="dash">
      {header}
      <TabPanel tabs="dash" value={tab}>
        {tab === 'overview' ? (
          <>
            <div className="kpi-row">
              <PersonStat
                label={top.netChips > 0 ? 'Biggest winner' : 'Top finisher'}
                player={top}
                you={viewer === top}
                playerConfig={playerConfig}
                onOpen={openPlayer}
              />
              {last && (
                <PersonStat
                  label={last.netChips < 0 ? 'Biggest loser' : 'Last place'}
                  player={last}
                  you={viewer === last}
                  playerConfig={playerConfig}
                  onOpen={openPlayer}
                />
              )}
              {viewer && viewer !== top && viewer !== last && (
                <PersonStat
                  label="You"
                  player={viewer}
                  rank={`${ordinal(viewerRank)} of ${playerList.length}`}
                  playerConfig={playerConfig}
                  onOpen={openPlayer}
                />
              )}
              <div className="stat">
                <div className="stat-label">Hands</div>
                <div className="stat-value">{fmtChips(handCount)}</div>
                {isMerged && selectedIds.length > 0 && <div className="stat-sub">{plural(selectedIds.length, 'session')}</div>}
              </div>
              <div className="stat">
                <div className="stat-label">Players</div>
                <div className="stat-value">{fmtChips(playerList.length)}</div>
              </div>
            </div>
            <Leaderboard
              players={playerList}
              onSelect={openPlayer}
              selected={viewer?.name ?? null}
              viewerNames={viewerNames}
              playerConfig={playerConfig}
              footer={(
                <div className="lb-facts">
                  <span>
                    Most aggressive: <button type="button" className="lb-fact-who" onClick={() => openPlayer(mostAgg.name)}>{mostAgg.name}</button>, <span className="num"><Term k="af">AF</Term> {fmtAF(mostAgg.af)}</span>
                  </span>
                  {tightest && (
                    <span>
                      Tightest: <button type="button" className="lb-fact-who" onClick={() => openPlayer(tightest.name)}>{tightest.name}</button>, <span className="num">{fmtPct(tightest.vpip)} <Term k="vpip">VPIP</Term></span>
                    </span>
                  )}
                </div>
              )}
            />
            <OverviewCharts players={playerList} viewerNames={viewerNames} onSelect={openPlayer} />
          </>
        ) : (
          <>
            <div className="pswitch" role="group" aria-label="Choose a player" ref={switcherRef}>
              {playerList.map(p => (
                <button
                  key={p.name}
                  type="button"
                  className="chip"
                  aria-pressed={p.name === selectedName}
                  onClick={() => navigate({ player: p.name })}
                >
                  <Avatar name={p.name} size="xs" decorative />
                  {p.name}
                </button>
              ))}
            </div>
            {selected && (
              <PlayerDetail
                player={selected}
                isMerged={isMerged}
                isViewer={viewerNames.includes(selected.name)}
                handActionLogs={data.handActionLogs || {}}
                onRename={onPlayerConfigChange ? (newName) => renamePlayer(selected.name, newName) : null}
                sessions={isMerged ? inView : allSessions}
                playerConfig={playerConfig}
                sessionId={isMerged ? null : selectedIds[0] ?? null}
                section={section}
                onSectionChange={setSection}
              />
            )}
          </>
        )}
      </TabPanel>
    </div>
  );
}
