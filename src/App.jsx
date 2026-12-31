import { useState, useEffect, useMemo, useRef, useCallback, lazy, Suspense } from 'react';
import './index.css';
import { parseLog, extractGameDate, extractPlayerNames, formatSessionName, hashContent, toLocalDateStr } from './parser.js';
import { analyseLog } from './stats.js';
import { loadSessions, saveSession, deleteSession, mergeSessions, initSessions, exportAllSessions, importSessions, STATS_SCHEMA_VERSION } from './sessions.js';
import { loadPlayerConfig, savePlayerConfig, resolveAlias, resolveDisplayName, getAllCanonicalPlayers, isHidden } from './playerConfig.js';
import { downloadFile } from './exportSummary.js';
import { setColorRoster } from './colors.js';
import { notify } from './notices.js';
import { fmtDateLong, plural } from './format.js';
import { parseHash, viewToHash, normaliseView, viewKey } from './routes.js';
import { colorRoster, matchUpload, describeUpload, resolveViewerNames } from './shellLogic.js';
import AppShell from './components/AppShell.jsx';
import { Icon, PageHeader } from './components/ui.jsx';
import SessionsHome from './components/SessionsHome.jsx';
import PlayerManagement from './components/PlayerManagement.jsx';
import ViewerPickerModal from './components/ViewerPickerModal.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';

// Lazy-load the chart-heavy views so Recharts isn't in the initial (home) bundle.
const Dashboard = lazy(() => import('./components/Dashboard.jsx'));
const TrendsView = lazy(() => import('./components/TrendsView.jsx'));

const APP_NAME = 'Poker Dashboard';

function readFileText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = () => reject(reader.error || new Error('could not read file'));
    reader.readAsText(file);
  });
}

// If a "this is me" viewer is configured and present in this file, return the
// raw player name to attribute the log to; otherwise null (→ show the picker).
function detectViewer(playerNames, config) {
  const viewer = config?.viewer;
  if (!viewer) return null;
  return playerNames.find(n => resolveAlias(n, config) === viewer) || null;
}

// A session's human title: its game date ("Fri, Jan 9, 2026").
function sessionTitle(session) {
  const title = fmtDateLong(session.gameDate || session.uploadedAt);
  return title === '—' ? session.fileName : title;
}

function Loading({ children = 'Loading…' }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {children}
    </div>
  );
}

// Player management as a page. PlayerManagement itself belongs to the home
// surface; `embedded` tells it to render as plain page content.
function PlayersPage({ sessions, playerConfig, onPlayerConfigChange, onNavigate }) {
  const players = getAllCanonicalPlayers(sessions, playerConfig);
  const shown = players.filter(name => !isHidden(name, playerConfig)).length;
  const hidden = players.length - shown;
  return (
    <>
      <PageHeader
        title="Players"
        meta={sessions.length > 0 && (
          <>
            <span className="num">{plural(shown, 'player')}</span>
            {hidden > 0 && <span className="num">{hidden} hidden</span>}
            <span className="num">across {plural(sessions.length, 'session')}</span>
          </>
        )}
      />
      {sessions.length === 0 ? (
        <div className="empty-state">
          <Icon name="users" />
          <div className="empty-title">No players yet</div>
          <div className="empty-body">Players appear here once you add a session. Then you can say which one is you, merge names that belong to the same person, and hide anyone you don&apos;t want in the stats.</div>
          <div className="empty-actions">
            <button type="button" className="btn" onClick={() => onNavigate(null)}>Go to sessions</button>
          </div>
        </div>
      ) : (
        <PlayerManagement
          sessions={sessions}
          config={playerConfig}
          onConfigChange={onPlayerConfigChange}
          embedded
        />
      )}
    </>
  );
}

export default function App() {
  const [sessions, setSessions] = useState([]);
  const [ready, setReady] = useState(false); // becomes true once IndexedDB load finishes
  // null (home) | { type:'players' } | { type:'trends' }
  // | { type:'single', id, tab, player } | { type:'merged', selectedIds, tab, player }
  // — always in the canonical shape routes.normaliseView produces.
  const [view, setView] = useState(null);
  // Latest error text. Outcomes are reported through notify(); this is only
  // still passed to views that take an `error` prop.
  const [error, setError] = useState(null);
  const [playerConfig, setPlayerConfig] = useState(() => loadPlayerConfig());
  // Queue of parsed uploads waiting for viewer-name selection (one modal at a
  // time). A file only lands here if we can't auto-detect the viewer from the
  // configured "this is me" player. Each item:
  //   { fileName, sourceName, rows, text, gameDate, hash, playerNames, navigate, replaces, batch, pickPosition }
  const [pendingQueue, setPendingQueue] = useState([]);
  const [uploading, setUploading] = useState(0); // batches currently being read

  // Mirrors of state for code that runs outside a render: async upload loops,
  // the hashchange listener, and navigation decided from the current view.
  const sessionsRef = useRef([]);
  const viewRef = useRef(null);
  const configRef = useRef(playerConfig);
  const pendingRef = useRef([]);
  const mainRef = useRef(null);
  const userNavigated = useRef(false); // the page changed through the app, not the browser's history
  const historyMoved = useRef(false);  // the view just changed because of Back/Forward or an edited URL

  const fail = useCallback((text, title) => {
    setError(text);
    notify({ tone: 'error', title, text });
  }, []);

  function handlePlayerConfigChange(newConfig) {
    savePlayerConfig(newConfig);
    configRef.current = newConfig;
    setPlayerConfig(newConfig);
  }

  function refresh() {
    const next = loadSessions();
    sessionsRef.current = next;
    setSessions(next);
    return next;
  }

  function queue(next) {
    pendingRef.current = next;
    setPendingQueue(next);
  }

  // ── Navigation ──────────────────────────────────────────────────────────────
  // `view` is mirrored to location.hash so a refresh, a shared link and
  // back/forward all land on the same screen. Two ways to change it:
  //   navigate(view)     the user went somewhere → a new history entry
  //   replaceView(fn)    the app adjusted the view itself (a session vanished,
  //                      an upload joined the open selection) → no new entry

  const navigate = useCallback((next) => {
    const target = normaliseView(typeof next === 'function' ? next(viewRef.current) : next, sessionsRef.current);
    userNavigated.current = true;
    viewRef.current = target;
    setView(target);
    const hash = viewToHash(target);
    if (location.hash !== hash) location.hash = hash;
  }, []);

  const replaceView = useCallback((change) => {
    const target = normaliseView(change(viewRef.current), sessionsRef.current);
    viewRef.current = target;
    setView(target);
  }, []);

  const goHome = useCallback(() => navigate(null), [navigate]);

  // Tab / player changes inside a session or merged view (Dashboard's onNavigate).
  const handleDashNavigate = useCallback((patch) => {
    navigate(prev => {
      if (!prev || (prev.type !== 'single' && prev.type !== 'merged')) return prev;
      const next = { ...prev };
      if (patch && 'tab' in patch) next.tab = patch.tab;
      if (patch && 'player' in patch) next.player = patch.player;
      return next;
    });
  }, [navigate]);

  // Load persisted sessions from IndexedDB. Runs once on mount; the UI waits on `ready`.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await initSessions();
      } catch (err) {
        console.error('Startup load failed', err);
        if (!cancelled) fail('Failed to load saved sessions: ' + err.message);
      } finally {
        if (!cancelled) {
          const loaded = loadSessions();
          sessionsRef.current = loaded;
          setSessions(loaded);
          // Deep-link: restore the view encoded in the URL hash (if any).
          const initial = parseHash(location.hash, loaded);
          viewRef.current = initial;
          setView(initial);
          setReady(true);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [fail]);

  // Keep the URL in step with the view. navigate() has already pushed its own
  // hash by the time this runs; what is left are the app's own adjustments and
  // non-canonical or stale deep links, which are corrected in place — pushing
  // an entry for those would trap the Back button on the bad URL.
  useEffect(() => {
    if (!ready) return;
    const hash = viewToHash(view);
    if (location.hash !== hash) history.replaceState(history.state, '', hash);
  }, [view, ready]);

  // Respond to back/forward and hand-edited hashes. Comparing canonical hashes
  // means the echo from navigate()'s own push changes nothing.
  useEffect(() => {
    if (!ready) return undefined;
    function onHashChange() {
      const prev = viewRef.current;
      let next = parseHash(location.hash, sessionsRef.current);
      if (viewToHash(next) === viewToHash(prev)) {
        const canonical = viewToHash(prev);
        if (location.hash !== canonical) history.replaceState(history.state, '', canonical);
        return;
      }
      // The overview's hash carries no player; coming back to it within the
      // same page should not forget who was selected.
      if (next && prev && viewKey(next) === viewKey(prev) && next.tab === 'overview' && !next.player) {
        next = { ...next, player: prev.player ?? null };
      }
      viewRef.current = next;
      historyMoved.current = true;
      setView(next);
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [ready]);

  // ── Uploads ─────────────────────────────────────────────────────────────────

  // Raise the notices for a finished batch — once every file in it has either
  // been saved, skipped or failed (files waiting on the viewer picker hold it open).
  function reportBatch(batch) {
    if (!batch.staged || batch.waiting > 0 || batch.reported) return;
    batch.reported = true;
    for (const { openId, ...notice } of describeUpload(batch)) {
      if (notice.tone === 'error') setError(notice.text);
      // Offer to open the one new session, unless that is where we already are.
      const showing = viewRef.current?.type === 'single' && viewRef.current.id === openId;
      const action = openId && !batch.opened && !showing
        ? { label: 'Open', onClick: () => navigate({ type: 'single', id: openId }) }
        : null;
      notify({ ...notice, action });
    }
  }

  // Analyse + persist a staged upload for a chosen viewer, then fold it into
  // whatever is on screen: open it, add it to the open merged selection, or
  // swap it in for the outdated copy it replaces.
  function commitUpload(staged, viewerName) {
    const stats = analyseLog(staged.rows, viewerName);
    const id = saveSession(staged.fileName, stats, staged.gameDate, staged.hash, viewerName, staged.text);
    if (staged.replaces) deleteSession(staged.replaces);
    refresh();

    const record = {
      id,
      gameDate: toLocalDateStr(staged.gameDate),
      handCount: stats.handCount,
      playerCount: Object.keys(stats.players).length,
    };
    (staged.replaces ? staged.batch.replaced : staged.batch.added).push(record);

    if (staged.navigate) {
      staged.batch.opened = true;
      navigate({ type: 'single', id });
    } else {
      replaceView(prev => {
        if (prev?.type === 'single' && prev.id === staged.replaces) return { ...prev, id };
        if (prev?.type === 'merged' && prev.selectedIds) {
          return { ...prev, selectedIds: [...prev.selectedIds.filter(x => x !== staged.replaces), id] };
        }
        return prev;
      });
    }
    return id;
  }

  // commitUpload for a file that was waiting on the picker: record a failure
  // instead of throwing, and release the batch.
  function settle(staged, viewerName) {
    try {
      commitUpload(staged, viewerName);
    } catch (err) {
      console.error(err);
      staged.batch.failed.push({ name: staged.sourceName, reason: err.message });
    }
    staged.batch.waiting--;
  }

  // Read + parse one or more CSVs. Files whose viewer we can auto-detect are
  // saved straight away; the rest are queued for the viewer picker. `openOnSave`
  // opens the session only when it's a single file. Skips duplicates — except a
  // duplicate of an *outdated* session, which replaces it — and reports the
  // whole batch in one notice.
  async function stageFiles(fileList, { openOnSave }) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    setError(null);
    const batch = {
      added: [], replaced: [], duplicates: [], skipped: [], failed: [],
      waiting: 0, staged: false, reported: false, opened: false,
    };
    const open = openOnSave && files.length === 1;
    const needPick = [];
    setUploading(n => n + 1);
    try {
      for (const file of files) {
        try {
          const text = await readFileText(file);
          const hash = hashContent(text);
          const match = matchUpload(sessionsRef.current, hash, STATS_SCHEMA_VERSION);
          const queued = [...pendingRef.current, ...needPick].find(s => s.hash === hash);
          if (match.kind === 'duplicate' || queued) {
            const gameDate = match.session ? (match.session.gameDate || match.session.uploadedAt) : toLocalDateStr(queued.gameDate);
            batch.duplicates.push({ name: file.name, gameDate });
            continue;
          }
          const rows = parseLog(text);
          const playerNames = extractPlayerNames(rows);
          if (!rows.length || !playerNames.length) {
            const hint = /\.json$/i.test(file.name) ? ' (to load a backup, use Restore from backup in the menu)' : '';
            batch.failed.push({ name: file.name, reason: `this doesn't look like a PokerNow log${hint}` });
            continue;
          }
          const gameDate = extractGameDate(rows) || new Date();
          const replaces = match.kind === 'outdated' ? match.session.id : null;
          const staged = {
            fileName: formatSessionName(gameDate), sourceName: file.name,
            rows, text, gameDate, hash, playerNames, navigate: open, replaces, batch,
          };
          // Whoever the outdated copy was attributed to is still the answer.
          const previous = match.session?.viewerName;
          const auto = detectViewer(playerNames, configRef.current)
            || (previous && playerNames.includes(previous) ? previous : null);
          if (auto) commitUpload(staged, auto);
          else needPick.push(staged);
        } catch (err) {
          console.error(err);
          batch.failed.push({ name: file.name, reason: err.message });
        }
      }
    } finally {
      setUploading(n => n - 1);
    }
    batch.waiting = needPick.length;
    batch.staged = true;
    // Where each file stands among the ones this batch has to ask about, for
    // the picker's "File 2 of 3". Fixed here: files the first answer settles
    // drop out of the queue, but the numbering does not shift.
    batch.pickTotal = needPick.length;
    needPick.forEach((staged, i) => { staged.pickPosition = i + 1; });
    if (needPick.length) queue([...pendingRef.current, ...needPick]);
    reportBatch(batch);
  }

  // The user picked their player in the modal — commit that file, then re-check
  // the rest of the queue against the now-known viewer so the same person's
  // other files in this batch save automatically. `remember` (from the modal's
  // checkbox) also makes that player the app-wide "this is me".
  function handleViewerPicked(viewerName, { remember = false } = {}) {
    const [current, ...rest] = pendingRef.current;
    if (!current) return;
    let config = configRef.current;
    if (remember === true && viewerName && !config?.viewer) {
      config = { ...(config || {}), viewer: resolveAlias(viewerName, config) };
      handlePlayerConfigChange(config);
    }
    settle(current, viewerName);
    const stillNeed = [];
    for (const staged of rest) {
      const auto = staged.playerNames.find(n => n === viewerName) || detectViewer(staged.playerNames, config);
      if (auto) settle(staged, auto);
      else stillNeed.push(staged);
    }
    queue(stillNeed);
    for (const batch of new Set([current, ...rest].map(s => s.batch))) reportBatch(batch);
  }

  function handleCancelPicker() {
    const [current, ...rest] = pendingRef.current; // skip this file, move to the next
    if (!current) return;
    current.batch.skipped.push({ name: current.sourceName });
    current.batch.waiting--;
    queue(rest);
    reportBatch(current.batch);
  }

  // The one upload entry point: the top bar's Add session button, a drop
  // anywhere on the window, and the home screen's first-run drop zone. From
  // the sessions list a single file opens straight away; anywhere else the
  // user stays where they are (and a merged view takes the new session in).
  function handleAddFiles(files) {
    stageFiles(files, { openOnSave: viewRef.current === null });
  }

  function handleDelete(id) {
    const session = sessionsRef.current.find(s => s.id === id);
    deleteSession(id);
    refresh();
    replaceView(prev => prev); // re-normalise: drops the id from an open view
    if (session) notify({ tone: 'info', text: `Deleted ${sessionTitle(session)}.` });
  }

  // Download every stored session (incl. raw CSVs) as one JSON backup file.
  async function handleExportBackup() {
    try {
      const backup = await exportAllSessions();
      downloadFile(`poker-dashboard-backup-${toLocalDateStr()}.json`, JSON.stringify(backup), 'application/json');
      notify({ tone: 'good', text: `Backup downloaded — ${plural(backup.sessions.length, 'session')}.` });
    } catch (err) {
      console.error(err);
      fail('Backup failed: ' + err.message);
    }
  }

  // Restore sessions from a backup file. Already-present sessions are skipped.
  async function handleImportBackup(file) {
    if (!file) return;
    setError(null);
    try {
      const text = await readFileText(file);
      let parsed;
      try { parsed = JSON.parse(text); }
      catch { throw new Error('that file is not a Poker Dashboard backup'); }
      const { imported, skipped } = await importSessions(parsed);
      refresh();
      if (!imported) {
        notify({ tone: 'warn', duration: 10000, text: `No new sessions in that backup (${skipped} already present).` });
      } else {
        const already = skipped ? ` · ${skipped} skipped (already here)` : '';
        notify({ tone: 'good', text: `${plural(imported, 'session')} restored${already}` });
      }
    } catch (err) {
      console.error(err);
      fail('Restore failed: ' + err.message);
    }
  }

  // ── Derived data ────────────────────────────────────────────────────────────

  // Everyone the app knows, registered with colors.js before any view renders,
  // so colorFor() hands out distinct colours that stay put as sessions are added.
  // Registering is idempotent, so doing it on every render is safe (and
  // survives a hot reload of colors.js, which forgets the roster).
  const roster = useMemo(() => colorRoster(sessions, playerConfig), [sessions, playerConfig]);
  setColorRoster(roster);

  // Derived data for the open dashboard view. mergeSessions tags/re-keys the
  // stats it's given, so it must run on fresh clones — memoised so that clone +
  // merge only reruns when the *sessions being shown* change, not on every App
  // re-render, and not when only the tab or the selected player moves.
  const viewType = view?.type ?? null;
  const viewId = view?.type === 'single' ? view.id : null;
  const idsKey = view?.type === 'merged' && view.selectedIds ? view.selectedIds.join(',') : '';
  const viewData = useMemo(() => {
    if (viewType !== 'single' && viewType !== 'merged') return null;
    let label = viewType === 'merged' ? 'All-time' : null;
    // Merging runs here, outside the view's error boundary, so a session whose
    // stored stats are damaged must not take the whole app (and the way back
    // home) down with it: catch it and show the view's error fallback instead.
    try {
      const currentSessions = sessions.map(s => structuredClone(s));
      let data, sessionFileName, selectedIds, viewerNames;
      if (viewType === 'single') {
        const session = currentSessions.find(s => s.id === viewId);
        if (!session) return null;
        label = sessionTitle(session);
        sessionFileName = session.fileName;
        data = mergeSessions([session], playerConfig);
        selectedIds = [viewId];
        viewerNames = data ? resolveViewerNames([session], data, playerConfig) : [];
      } else {
        selectedIds = idsKey ? idsKey.split(',') : currentSessions.map(s => s.id);
        const sessionsToMerge = currentSessions.filter(s => selectedIds.includes(s.id));
        data = mergeSessions(sessionsToMerge, playerConfig);
        label = `${selectedIds.length} of ${currentSessions.length} sessions merged`;
        sessionFileName = null;
        viewerNames = data ? resolveViewerNames(sessionsToMerge, data, playerConfig) : [];
      }
      if (!data) return null;
      return { data, label, sessionFileName, selectedIds, viewerNames, currentSessions };
    } catch (err) {
      console.error('Could not prepare this view', err);
      return { failed: err, label };
    }
  }, [viewType, viewId, idsKey, sessions, playerConfig]);

  // Session(s) for this view no longer exist (e.g. just deleted) — bail home.
  const needsData = viewType === 'single' || viewType === 'merged';
  useEffect(() => {
    if (ready && needsData && !viewData) replaceView(() => null);
  }, [ready, needsData, viewData, replaceView]);

  // ── Page changes: title, focus, scroll ──────────────────────────────────────

  const page = viewKey(view);
  const pageTitle = !ready ? null
    : viewType === 'single' ? (viewData?.label ?? null)
      : viewType === 'merged' ? 'All-time'
        : viewType === 'trends' ? 'Trends'
          : viewType === 'players' ? 'Players'
            : 'Sessions';

  useEffect(() => {
    document.title = pageTitle ? `${pageTitle} · ${APP_NAME}` : APP_NAME;
  }, [pageTitle]);

  // Moving to a different page behaves like loading one: start at the top, with
  // focus on the content. Switching tab, player or the merged selection is not
  // a page change and leaves both alone.
  const lastPage = useRef(null);
  useEffect(() => {
    if (!ready) return;
    const previous = lastPage.current;
    lastPage.current = page;
    const byUser = userNavigated.current;
    userNavigated.current = false;
    if (previous === null || previous === page) return;
    if (byUser) window.scrollTo(0, 0); // back/forward keep the browser's restored position
    if (pendingRef.current.length === 0) mainRef.current?.focus({ preventScroll: true });
  }, [page, ready]);

  // Back/Forward within a page (to another tab or player) can unmount the very
  // control that had focus, which would leave it on <body> with nothing said.
  // Page changes are handled above; this catches the in-page ones.
  useEffect(() => {
    if (!historyMoved.current) return;
    historyMoved.current = false;
    if (document.activeElement === document.body && pendingRef.current.length === 0) {
      mainRef.current?.focus({ preventScroll: true });
    }
  }, [view]);

  // ── Render ──────────────────────────────────────────────────────────────────

  const pendingUpload = pendingQueue[0] || null;
  const picker = pendingUpload && (
    <ViewerPickerModal
      key={pendingUpload.hash}
      fileName={pendingUpload.fileName}
      gameDate={toLocalDateStr(pendingUpload.gameDate)}
      sourceName={pendingUpload.sourceName}
      playerNames={pendingUpload.playerNames}
      remaining={pendingQueue.length}
      position={pendingUpload.pickPosition}
      total={pendingUpload.batch.pickTotal}
      canRemember={!playerConfig?.viewer}
      onConfirm={handleViewerPicked}
      onCancel={handleCancelPicker}
    />
  );

  // Fallbacks shown when a view throws during render. The top bar stays alive
  // around them; these offer the quickest way back to something that works.
  const errorPanel = (title, err, actions) => (
    <div className="empty-state" role="alert">
      <Icon name="alert" />
      <div className="empty-title">{title}</div>
      <div className="empty-body">{String(err?.message || err)}</div>
      <div className="empty-actions">{actions}</div>
    </div>
  );
  const reloadButton = (
    <button type="button" className="btn" onClick={() => location.reload()}>
      <Icon name="refresh" />Reload
    </button>
  );
  const viewFallback = (err, reset) => errorPanel('This view hit an error', err, (
    <>
      <button type="button" className="btn" onClick={() => { reset(); goHome(); }}>
        <Icon name="arrow-left" />Back to sessions
      </button>
      {reloadButton}
    </>
  ));
  // Home is where "Back to sessions" leads, so it cannot offer that. Its data
  // is still safe in the browser: offer a reload, and a backup to be sure.
  const homeFallback = (err) => errorPanel('The sessions list hit an error', err, (
    <>
      {reloadButton}
      <button type="button" className="btn" onClick={handleExportBackup}>
        <Icon name="download" />Download backup
      </button>
    </>
  ));

  let content;
  if (!ready) {
    // Wait for IndexedDB before rendering a view (avoids a flash of the empty state).
    content = <Loading>Loading sessions…</Loading>;
  } else if (viewType === 'trends') {
    content = <TrendsView sessions={sessions} onBack={goHome} playerConfig={playerConfig} />;
  } else if (viewType === 'players') {
    content = (
      <PlayersPage
        sessions={sessions}
        playerConfig={playerConfig}
        onPlayerConfigChange={handlePlayerConfigChange}
        onNavigate={navigate}
      />
    );
  } else if (needsData) {
    if (!viewData) {
      content = <Loading />; // the effect above is about to send us home
    } else if (viewData.failed) {
      content = viewFallback(viewData.failed, () => {});
    } else {
      const { data, label, sessionFileName, selectedIds, viewerNames, currentSessions } = viewData;
      content = (
        <Dashboard
          data={data}
          fileName={label}
          sessionFileName={sessionFileName}
          isMerged={viewType === 'merged'}
          sessionCount={currentSessions.length}
          selectedIds={selectedIds}
          allSessions={currentSessions}
          viewerNames={viewerNames}
          tab={view.tab}
          player={view.player}
          onNavigate={handleDashNavigate}
          onBack={goHome}
          onViewMerged={() => navigate({ type: 'merged' })}
          onViewTrends={() => navigate({ type: 'trends' })}
          onUpdateSessions={(ids) => navigate(prev => ({ ...prev, type: 'merged', selectedIds: ids }))}
          onAddSession={handleAddFiles}
          playerConfig={playerConfig}
          onPlayerConfigChange={handlePlayerConfigChange}
          error={error}
        />
      );
    }
  } else {
    content = (
      <SessionsHome
        sessions={sessions}
        onView={(id) => navigate({ type: 'single', id })}
        onViewMerged={() => navigate({ type: 'merged' })}
        onViewTrends={() => navigate({ type: 'trends' })}
        onViewPlayers={() => navigate({ type: 'players' })}
        onDelete={handleDelete}
        onNewFiles={handleAddFiles}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        error={error}
        playerConfig={playerConfig}
        onPlayerConfigChange={handlePlayerConfigChange}
        viewerName={playerConfig?.viewer ? resolveDisplayName(playerConfig.viewer, playerConfig) : null}
      />
    );
  }

  return (
    <AppShell
      view={view}
      sessionCount={sessions.length}
      loading={!ready}
      uploading={uploading > 0}
      onNavigate={navigate}
      onAddFiles={handleAddFiles}
      onExportBackup={handleExportBackup}
      onImportBackup={handleImportBackup}
      mainRef={mainRef}
      overlay={picker}
    >
      {/* Keyed by page, not by selection: switching tab, player or the merged
          sessions keeps the view mounted; moving to another page resets a
          boundary that had caught an error. */}
      <ErrorBoundary key={page} fallback={page === 'home' ? homeFallback : viewFallback}>
        <Suspense fallback={<Loading />}>
          {content}
        </Suspense>
      </ErrorBoundary>
    </AppShell>
  );
}
