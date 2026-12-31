import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { mergeSessions, clearAllSessions, STATS_SCHEMA_VERSION } from '../sessions.js';
import { resolveAlias, resolveDisplayName, getAllCanonicalPlayers, isHidden, chipsToDollars } from '../playerConfig.js';
import { fmtChips, fmtNet, netClass, fmtDateLong, fmtDateShort, parseLocalDate, plural } from '../format.js';
import { getPref, setPref } from '../uiPrefs.js';
import { Icon, PageHeader, Menu, ConfirmDialog, Term, Avatar, PlayerLabel } from './ui.jsx';
import { ReplayButton } from './cardUI.jsx';
import HandReplayer from './HandReplayer.jsx';

// The home page: the list of sessions (newest game first) beside "Your
// results". With no sessions it is the first-run upload instead.
//
// Navigation, the Add session button, backup/restore and every success or
// failure message belong to the app shell, so nothing here renders them — the
// props for them (onViewMerged, onViewTrends, onExportBackup, error) still
// arrive and are simply not used. The one upload control left on this page is
// the first-run drop zone, which calls the same `onNewFiles` as the shell.

const PREVIEW_ROWS = 10;   // sessions listed before "Show all"
const STACK_SIZE = 4;      // avatars shown per row before "+N"
const NAMES_SHOWN = 4;     // names printed on a phone row before "+N"
const SHOW_ALL_PREF = 'home.showAllSessions';

const sessionDay = (s) => s.gameDate || s.uploadedAt || '';

// A session's title is its game date; the stored file name is only a fallback
// for a record with no usable date.
function titleOf(session) {
  const title = fmtDateLong(sessionDay(session));
  return title === '—' ? (session.fileName || 'Session') : title;
}

const isOutdated = (s) => (s.schemaVersion || 1) < STATS_SCHEMA_VERSION;

// A click that should navigate in place rather than open a new tab or window.
const isPlainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

// "Jan 9 – Feb 27, 2026", or with both years when the games span a new year.
function dateRange(oldest, newest) {
  const a = parseLocalDate(oldest);
  const b = parseLocalDate(newest);
  if (!a || !b) return null;
  if (a.getTime() === b.getTime()) return fmtDateLong(b);
  if (a.getFullYear() === b.getFullYear()) return `${fmtDateShort(a)} – ${fmtDateShort(b)}, ${b.getFullYear()}`;
  return `${fmtDateShort(a)}, ${a.getFullYear()} – ${fmtDateShort(b)}, ${b.getFullYear()}`;
}

// Who played a session, as the rest of the app names them: raw log name →
// alias → canonical, hidden players dropped, then the display rename. The same
// order mergeSessions applies when it combines sessions.
function rosterOf(session, config) {
  const hidden = new Set(config?.hidden || []);
  const seen = new Set();
  const names = [];
  for (const raw of session.playerNames || []) {
    const canonical = resolveAlias(raw, config);
    if (hidden.has(canonical) || seen.has(canonical)) continue;
    seen.add(canonical);
    const name = resolveDisplayName(canonical, config);
    if (canonical === config?.viewer) names.unshift(name); // you lead the stack
    else names.push(name);
  }
  return names;
}

// The night's biggest winner, read from mergeSessions itself so a row can never
// disagree with the dashboard it opens. mergeSessions tags and re-keys what it
// is given, so it gets a throwaway copy; the copy leaves the hand histories out
// because only the per-player totals are needed.
function topResult(session, config) {
  try {
    const players = {};
    for (const [raw, p] of Object.entries(session.stats?.players || {})) {
      players[raw] = { ...p, handsHistory: [], badBeats: [], suckOuts: [], coolers: [] };
    }
    const copy = { ...session, stats: { ...session.stats, players, handActionLogs: {} } };
    const merged = mergeSessions([copy], config);
    const top = Object.values(merged?.players || {}).sort((a, b) => b.netChips - a.netChips)[0];
    return top && top.netChips > 0 ? { name: top.name, net: top.netChips } : null;
  } catch {
    return null; // a damaged record just goes without a winner line
  }
}

function computeSummary(sessions, config) {
  let totalHands = 0;
  let viewerNet = 0;
  let biggestPotWon = null;
  let biggestPotSplit = null;
  let worstBadBeat = null;
  let bestSession = null;
  let worstSession = null;
  let suckOutCount = 0;
  let hasViewer = false;
  // Each highlight keeps `rawName`: what the viewer is called in that session's
  // own log, which is the name the replayer has to look for (see openReplay).
  const netBySession = new Map(); // session id → the viewer's net that night
  const viewer = config?.viewer;

  for (const s of sessions) {
    totalHands += s.handCount || 0;
    if (!viewer) continue;

    // Find the viewer's data in this session — their raw name might differ
    for (const rawName of s.playerNames || []) {
      const canonical = resolveAlias(rawName, config);
      if (canonical !== viewer) continue;

      const vp = s.stats?.players?.[rawName];
      if (!vp) continue;
      hasViewer = true;
      const sessionNet = vp.netChips ?? 0;
      viewerNet += sessionNet;
      netBySession.set(s.id, (netBySession.get(s.id) ?? 0) + sessionNet);

      if (!bestSession || sessionNet > bestSession.net)
        bestSession = { net: sessionNet, session: s };
      if (!worstSession || sessionNet < worstSession.net)
        worstSession = { net: sessionNet, session: s };

      suckOutCount += (vp.suckOuts?.length || 0);

      for (const h of (vp.handsHistory || [])) {
        if (!h.won) continue;
        const takeHome = h.wonAmount ?? h.potSize;
        if (takeHome <= 0) continue;
        if (h.isSplit) {
          if (!biggestPotSplit || takeHome > biggestPotSplit.amount) {
            biggestPotSplit = { amount: takeHome, potSize: h.potSize, hand: h, session: s, rawName };
          }
        } else if (!biggestPotWon || takeHome > biggestPotWon.amount) {
          biggestPotWon = { amount: takeHome, hand: h, session: s, rawName };
        }
      }

      for (const bb of (vp.badBeats || [])) {
        if (!worstBadBeat || bb.myHandRank > worstBadBeat.rank ||
            (bb.myHandRank === worstBadBeat.rank && bb.potSize > worstBadBeat.potSize)) {
          worstBadBeat = { rank: bb.myHandRank, handName: bb.myHandName, potSize: bb.potSize, hand: bb, session: s, rawName };
        }
      }
    }
  }

  return { totalHands, viewerNet, hasViewer, netBySession, biggestPotWon, biggestPotSplit, worstBadBeat, bestSession, worstSession, suckOutCount };
}

// ── First run ─────────────────────────────────────────────────────────────────

function FirstRun({ onNewFiles, onImportBackup }) {
  const csvInput = useRef(null);
  const backupInput = useRef(null);
  const [over, setOver] = useState(false);

  function takeFiles(e, handler) {
    const files = Array.from(e.target.files || []);
    e.target.value = ''; // let the same file be chosen again
    if (files.length) handler(files);
  }

  // The shell takes drops anywhere on the window. This zone accepts one itself
  // as well, and marks the event handled so the shell does not add it twice.
  function onDrop(e) {
    e.preventDefault();
    setOver(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) onNewFiles(files);
  }

  return (
    <>
      <PageHeader
        title="Sessions"
        meta={<span>Add a PokerNow log to see who won, how everyone plays and what to work on.</span>}
      />
      <div className="home-layout">
        {/* Clicking anywhere in the zone opens the file picker; the button inside
            is the keyboard way in, and its click lands on the same handler. */}
        <div
          className={over ? 'dropzone home-dropzone is-over' : 'dropzone home-dropzone'}
          onClick={() => csvInput.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <Icon name="upload" />
          <div className="dropzone-title">Drop a PokerNow log here</div>
          <div>CSV files, one game or several at once</div>
          <button type="button" className="btn btn-primary btn-lg home-dropzone-btn">Choose a CSV</button>
          <div className="t-caption">Your logs stay in this browser. Nothing is sent anywhere.</div>
        </div>

        <aside className="panel home-aside" aria-labelledby="home-howto">
          <h2 className="panel-title" id="home-howto">Getting your log from PokerNow</h2>
          <ol className="home-steps">
            <li>Open the game on PokerNow and select <b>Log</b>, at the bottom of the table.</li>
            <li>Choose <b>Download full log</b>. It saves a CSV file.</li>
            <li>Drop that file here. Add one for every game night you want to compare.</li>
          </ol>
          {onImportBackup && (
            <>
              <hr className="rule" />
              <p className="muted">Used Poker Dashboard before?</p>
              <button type="button" className="btn home-restore" onClick={() => backupInput.current?.click()}>
                <Icon name="upload" />Restore a backup
              </button>
            </>
          )}
        </aside>
      </div>

      <input
        ref={csvInput}
        type="file"
        accept=".csv,text/csv"
        multiple
        hidden
        aria-label="PokerNow log files"
        onChange={(e) => takeFiles(e, onNewFiles)}
      />
      <input
        ref={backupInput}
        type="file"
        accept=".json,application/json"
        hidden
        aria-label="Backup file"
        onChange={(e) => takeFiles(e, (files) => onImportBackup?.(files[0]))}
      />
    </>
  );
}

// ── Your results ──────────────────────────────────────────────────────────────

function Highlight({ label, value, valueClass, sub, onReplay }) {
  return (
    <li className="home-highlight">
      <span className="home-highlight-label">{label}</span>
      <span className={valueClass ? `home-highlight-value num ${valueClass}` : 'home-highlight-value num'}>{value}</span>
      <span className="t-caption">{sub}</span>
      <span className="home-highlight-action">{onReplay && <ReplayButton onClick={onReplay} />}</span>
    </li>
  );
}

function YourResults({ summary, viewerName, playerConfig, onReplay, onViewPlayers, panelRef }) {
  const headingId = useId();
  const highlightsId = useId();
  // Phones keep the highlights (and their Replay buttons) folded behind this
  // button so the sessions list stays near the top; wider screens always show them.
  const [open, setOpen] = useState(false);
  const { viewerNet, bestSession, worstSession, biggestPotWon, biggestPotSplit, worstBadBeat, suckOutCount, netBySession } = summary;
  const dollars = chipsToDollars(viewerNet, playerConfig);
  const nights = netBySession.size;

  return (
    <aside className="panel home-aside home-results" aria-labelledby={headingId} ref={panelRef} tabIndex={-1}>
      <div className="panel-head">
        <h2 className="panel-title" id={headingId}>Your results</h2>
        <span className="home-results-who">
          <PlayerLabel name={viewerName} size="xs" />
          <a
            href="#/players"
            onClick={(e) => {
              if (!onViewPlayers || !isPlainClick(e)) return;
              e.preventDefault();
              onViewPlayers();
            }}
          >
            Not you?
          </a>
        </span>
      </div>

      <div className={nights > 1 && bestSession && worstSession ? 'home-results-top has-nights' : 'home-results-top'}>
        <div className="stat stat-hero">
          <div className="stat-label">Net chips, {nights === 1 ? 'one session' : `${nights} sessions`}</div>
          <div className={`stat-value num ${netClass(viewerNet)}`}>{fmtNet(viewerNet)}</div>
          {dollars && <div className="stat-sub num">{dollars} at your chip value</div>}
        </div>

        {/* With a single night, best and worst are the net above. */}
        {nights > 1 && bestSession && worstSession && (
          <div className="home-results-nights">
            <div className="stat">
              <div className="stat-label">Best night</div>
              <div className={`stat-value num ${netClass(bestSession.net)}`}>{fmtNet(bestSession.net)}</div>
              <div className="stat-sub num">{titleOf(bestSession.session)}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Worst night</div>
              <div className={`stat-value num ${netClass(worstSession.net)}`}>{fmtNet(worstSession.net)}</div>
              <div className="stat-sub num">{titleOf(worstSession.session)}</div>
            </div>
          </div>
        )}
      </div>

      <hr className="rule" />

      <button
        type="button"
        className="btn btn-block home-highlights-toggle"
        aria-expanded={open}
        aria-controls={highlightsId}
        onClick={() => setOpen(o => !o)}
      >
        {open ? 'Hide highlights' : 'Show highlights'}
        <Icon name="chevron-down" className="ico-chev" />
      </button>
      <h3 className="home-highlights-heading">Highlights</h3>
      <ul className="home-highlights" id={highlightsId} data-open={open}>
        <Highlight
          label="Biggest pot won"
          value={biggestPotWon ? fmtChips(biggestPotWon.amount) : '—'}
          sub={biggestPotWon ? titleOf(biggestPotWon.session) : 'None yet'}
          onReplay={biggestPotWon ? () => onReplay(biggestPotWon) : null}
        />
        <Highlight
          label="Biggest split pot"
          value={biggestPotSplit ? fmtChips(biggestPotSplit.amount) : '—'}
          sub={biggestPotSplit ? `your share of ${fmtChips(biggestPotSplit.potSize)}` : 'None yet'}
          onReplay={biggestPotSplit ? () => onReplay(biggestPotSplit) : null}
        />
        <Highlight
          label={<Term help="A showdown you lost while holding two pair or better. This is the strongest hand you have lost with.">Worst bad beat</Term>}
          value={worstBadBeat ? worstBadBeat.handName : '—'}
          sub={worstBadBeat ? `pot of ${fmtChips(worstBadBeat.potSize)}` : 'None yet'}
          onReplay={worstBadBeat ? () => onReplay(worstBadBeat) : null}
        />
        <Highlight
          label={<Term help="Each time you won a showdown against an opponent who held two pair or better.">Suck-outs</Term>}
          value={fmtChips(suckOutCount)}
          sub="showdowns won against a strong hand"
        />
      </ul>
    </aside>
  );
}

// Shown in place of "Your results" until the app knows which player is you.
function WhoAreYou({ sessions, playerConfig, missingName, onPick }) {
  const headingId = useId();
  const candidates = useMemo(() => {
    const nights = new Map(); // canonical name → sessions played
    for (const s of sessions) {
      for (const canonical of new Set((s.playerNames || []).map(raw => resolveAlias(raw, playerConfig)))) {
        nights.set(canonical, (nights.get(canonical) || 0) + 1);
      }
    }
    // Whoever downloads the logs is at every game, so regulars come first.
    return getAllCanonicalPlayers(sessions, playerConfig)
      .filter(name => !isHidden(name, playerConfig))
      .map(canonical => ({ canonical, name: resolveDisplayName(canonical, playerConfig), nights: nights.get(canonical) || 0 }))
      .sort((a, b) => b.nights - a.nights || a.name.localeCompare(b.name));
  }, [sessions, playerConfig]);

  return (
    <aside className="panel home-aside home-who" aria-labelledby={headingId}>
      <h2 className="panel-title" id={headingId}>Which player are you?</h2>
      <p className="panel-sub">
        {missingName
          ? `${missingName} is not in any of these sessions. Choose the name you played under.`
          : 'Choose your name to see your own results here, your net on every session, and your coaching report.'}
      </p>
      <div className="cluster home-who-names">
        {candidates.map(c => (
          <button key={c.canonical} type="button" className="chip" onClick={() => onPick(c.canonical)}>
            <Avatar name={c.name} size="xs" decorative />
            {c.name}
          </button>
        ))}
      </div>
      <p className="t-caption">PokerNow only records hole cards for whoever downloaded the log, so pick that player.</p>
    </aside>
  );
}

// ── Session row ───────────────────────────────────────────────────────────────

function SessionRow({ row, latest, viewerSet, viewerName, net, onView, onAskDelete }) {
  const { session, title, roster, winner, outdated } = row;
  const shown = roster.slice(0, STACK_SIZE);
  const more = roster.length - shown.length;
  const named = roster.slice(0, NAMES_SHOWN);
  const unnamed = roster.slice(NAMES_SHOWN);
  // When the winner is you, the amount is already on the right of the row.
  const youWon = viewerSet && winner && winner.name === viewerName && winner.net === net;

  return (
    <li className="list-row is-clickable home-row">
      <div className="list-main">
        <div className="list-title home-row-title">
          {/* The link is stretched over the whole row, so the row is the target
              while the menu beside it stays a separate control. */}
          <a
            className="home-row-link"
            href={`#/session/${session.id}`}
            onClick={(e) => {
              if (!isPlainClick(e)) return; // a modified click opens the session in a new tab
              e.preventDefault();
              onView(session.id);
            }}
          >
            {title}
          </a>
          {latest && <span className="badge badge-outline">Latest</span>}
          {outdated && (
            <span className="badge badge-gold home-row-flag">
              <Icon name="alert" />
              <Term help="This session was saved by an older version of the app, so newer stats such as the chip graph are missing. Add this game's PokerNow log again and it will be replaced with a complete copy.">
                Out of date
              </Term>
            </span>
          )}
        </div>
        <div className="list-meta num">
          <span>{plural(session.handCount || 0, 'hand')}</span>
          <span>{plural(roster.length, 'player')}</span>
          {winner && <span className="home-row-winner">{youWon ? 'You won the night' : `${winner.name} won ${fmtNet(winner.net)}`}</span>}
        </div>
      </div>

      {/* Who played, in words. Screen readers always get the full list from here;
          it is on screen wherever the avatar stack cannot do the job (phones,
          where the stack is hidden, and touch screens, which cannot hover it),
          shortened to the first few names and laid across the foot of the row. */}
      {roster.length > 0 && (
        <span className="home-row-names num">
          <span className="sr-only">Players: {roster.join(', ')}.</span>
          <span aria-hidden="true">{named.join(', ')}{unnamed.length > 0 && ` +${unnamed.length}`}</span>
        </span>
      )}

      <div className="list-end">
        {/* For the mouse: each avatar names its player on hover, "+N" names the
            rest. It sits above the row's stretched link so it can be hovered,
            and a click on it still opens the session. */}
        <span
          className="avatar-stack only-wide"
          aria-hidden="true"
          title={roster.join(', ')}
          onClick={(e) => { if (isPlainClick(e)) onView(session.id); }}
        >
          {shown.map(name => <Avatar key={name} name={name} size="sm" />)}
          {more > 0 && <span className="avatar avatar-sm avatar-more" title={roster.slice(STACK_SIZE).join(', ')}>+{more}</span>}
        </span>
        {viewerSet && (
          <span className="home-row-net">
            {net == null ? <span className="muted">Sat out</span> : (
              <>
                <span className={`home-row-net-value num ${netClass(net)}`}>{fmtNet(net)}</span>
                <span className="t-caption">your night</span>
              </>
            )}
          </span>
        )}
        <Menu label={`Actions for ${title}`} trigger={<Icon name="more" />} align="end">
          <button type="button" className="menu-item" role="menuitem" onClick={() => onView(session.id)}>
            <Icon name="arrow-right" />Open session
          </button>
          <div className="menu-sep" role="separator" />
          <button type="button" className="menu-item menu-item-danger" role="menuitem" onClick={() => onAskDelete(row)}>
            <Icon name="trash" />Delete session
          </button>
        </Menu>
      </div>
    </li>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function SessionsHome({ sessions, onView, onViewPlayers, onDelete, onNewFiles, onImportBackup, playerConfig, onPlayerConfigChange, viewerName }) {
  const [replay, setReplay] = useState(null);
  const [deleting, setDeleting] = useState(null);   // the row waiting on "Delete?"
  const [resetting, setResetting] = useState(false);
  const [showAll, setShowAll] = useState(() => getPref(SHOW_ALL_PREF, false) === true);
  const listRef = useRef(null);
  const focusRow = useRef(null); // index to focus once a deleted row is gone
  const resultsRef = useRef(null);
  const pickedHere = useRef(false); // "Which player are you?" was just answered on this page

  // Newest game first; two logs from the same day fall back to upload order.
  const rows = useMemo(() => (
    [...sessions]
      .sort((a, b) => sessionDay(b).localeCompare(sessionDay(a)) || (b.uploadedAt || '').localeCompare(a.uploadedAt || ''))
      .map(session => ({
        session,
        title: titleOf(session),
        roster: rosterOf(session, playerConfig),
        winner: topResult(session, playerConfig),
        outdated: isOutdated(session),
      }))
  ), [sessions, playerConfig]);

  const summary = useMemo(() => computeSummary(sessions, playerConfig), [sessions, playerConfig]);
  const viewerSet = Boolean(playerConfig?.viewer) && summary.hasViewer;

  // Choosing a name replaces the question with "Your results": the button that
  // was pressed is gone, so move focus to what took its place.
  useEffect(() => {
    if (!viewerSet || !pickedHere.current) return;
    pickedHere.current = false;
    resultsRef.current?.focus();
  }, [viewerSet]);

  // After a delete, put focus on the row that took the deleted one's place.
  useEffect(() => {
    if (focusRow.current == null) return;
    const links = listRef.current?.querySelectorAll('.home-row-link') || [];
    const target = links[Math.min(focusRow.current, links.length - 1)];
    focusRow.current = null;
    target?.focus();
  }, [rows]);

  if (sessions.length === 0) {
    return <FirstRun onNewFiles={onNewFiles} onImportBackup={onImportBackup} />;
  }

  // The log replayed here is the session's own, untouched by aliases or renames,
  // so the hero is found by the name the viewer has in that log (`rawName`) —
  // not by the display name shown everywhere else on this page.
  function openReplay({ hand, session, rawName }) {
    const log = session.stats.handActionLogs?.[`${session.id}_${hand.num}`]
      ?? session.stats.handActionLogs?.[hand.num]
      ?? hand.actionLog
      ?? [];
    if (!log.length) return;
    setReplay({
      log,
      hand,
      heroName: rawName,
      heroCards: hand.c1 && hand.c2 ? [hand.c1, hand.c2] : null,
      context: titleOf(session),
    });
  }

  function toggleShowAll() {
    const next = !showAll;
    setShowAll(next);
    setPref(SHOW_ALL_PREF, next);
  }

  function confirmDelete() {
    const index = visible.findIndex(r => r.session.id === deleting.session.id);
    focusRow.current = index < 0 ? 0 : index;
    onDelete(deleting.session.id); // the shell confirms it with a notice
    setDeleting(null);
  }

  async function resetAll() {
    setResetting(false);
    await clearAllSessions();
    location.reload(); // the shell reads its sessions once, at start-up
  }

  const visible = showAll ? rows : rows.slice(0, PREVIEW_ROWS);
  const hiddenCount = rows.length - visible.length;
  const outdatedCount = rows.filter(r => r.outdated).length;
  const range = dateRange(sessionDay(rows[rows.length - 1].session), sessionDay(rows[0].session));

  return (
    <>
      <PageHeader
        title="Sessions"
        meta={(
          <>
            <span className="num">{plural(rows.length, 'session')}</span>
            <span className="num">{plural(summary.totalHands, 'hand')}</span>
            {range && <span className="num">{range}</span>}
          </>
        )}
      />

      {outdatedCount > 0 && (
        <div className="banner banner-warn home-banner">
          <Icon name="alert" />
          <div className="banner-body">
            <div className="banner-title">
              {outdatedCount === 1 ? '1 older session is missing newer stats' : `${outdatedCount} older sessions are missing newer stats`}
            </div>
            Add {outdatedCount === 1 ? 'its PokerNow log' : 'their PokerNow logs'} again to bring {outdatedCount === 1 ? 'it' : 'them'} up
            to date. Look for “Out of date” in the list.
          </div>
          <div className="banner-actions">
            <button type="button" className="btn btn-sm" onClick={() => setResetting(true)}>Delete all sessions</button>
          </div>
        </div>
      )}

      <div className="home-layout">
        <div className="panel panel-flush home-sessions">
          <ul className="list" ref={listRef} aria-label="Sessions, newest first">
            {visible.map((row, i) => (
              <SessionRow
                key={row.session.id}
                row={row}
                latest={i === 0 && rows.length > 1}
                viewerSet={viewerSet}
                viewerName={viewerName}
                net={summary.netBySession.get(row.session.id) ?? null}
                onView={onView}
                onAskDelete={setDeleting}
              />
            ))}
          </ul>
          {rows.length > PREVIEW_ROWS && (
            <div className="home-sessions-foot">
              <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showAll} onClick={toggleShowAll}>
                {showAll ? `Show the latest ${PREVIEW_ROWS} only` : `Show all ${plural(rows.length, 'session')}`}
                <Icon name="chevron-down" className="ico-chev" />
              </button>
              {hiddenCount > 0 && <span className="t-caption num">{hiddenCount} older not shown</span>}
            </div>
          )}
        </div>

        {viewerSet ? (
          <YourResults
            summary={summary}
            viewerName={viewerName}
            playerConfig={playerConfig}
            onReplay={openReplay}
            onViewPlayers={onViewPlayers}
            panelRef={resultsRef}
          />
        ) : (
          <WhoAreYou
            sessions={sessions}
            playerConfig={playerConfig}
            missingName={playerConfig?.viewer ? viewerName : null}
            onPick={(canonical) => {
              pickedHere.current = true;
              onPlayerConfigChange({ ...(playerConfig || {}), viewer: canonical });
            }}
          />
        )}
      </div>

      {replay && (
        <HandReplayer
          log={replay.log}
          hand={replay.hand}
          heroName={replay.heroName}
          heroCards={replay.heroCards}
          context={replay.context}
          onClose={() => setReplay(null)}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete this session?"
          confirmLabel="Delete"
          danger
          onConfirm={confirmDelete}
          onCancel={() => setDeleting(null)}
        >
          <p>
            <b>{deleting.title}</b> and its {plural(deleting.session.handCount || 0, 'hand')} will be removed from this browser.
          </p>
          <p>You can add the PokerNow log again later.</p>
        </ConfirmDialog>
      )}

      {resetting && (
        <ConfirmDialog
          title="Delete all sessions?"
          confirmLabel="Delete everything"
          danger
          onConfirm={resetAll}
          onCancel={() => setResetting(false)}
        >
          <p>
            All {plural(rows.length, 'session')} will be removed from this browser, not only the out-of-date ones.
            Your player settings are kept.
          </p>
          <p>To keep a copy first, cancel and choose Back up all sessions in the menu at the top of the page.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
