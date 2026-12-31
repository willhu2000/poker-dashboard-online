import { useState, useMemo } from 'react';
import { analyseLog } from './stats.js';
import { mergeSessions, STATS_SCHEMA_VERSION } from './sessions.js';
import * as fixtures from './testFixtures.js';
import Dashboard from './components/Dashboard.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { Icon } from './components/ui.jsx';
import { setColorRoster } from './colors.js';

// Dev-only dashboard that renders each test fixture (src/testFixtures.js) through
// the real Dashboard/PlayerDetail — a living catalog of the mock log data and a
// visual sanity-check of what `analyseLog` produces. Reachable at /fixtures.html
// (dev: `npm run dev` then open it, or `npm run dev:fixtures`). It never touches
// IndexedDB or real sessions.

// Every array export in testFixtures.js is a fixture (the makeRows helper is a
// function and is skipped). `GEN_*` are the full 20-hand generated sessions;
// the rest are single-hand scenario fixtures used by the unit tests.
const ALL = Object.entries(fixtures).filter(([, v]) => Array.isArray(v));
const SESSIONS = ALL.filter(([name]) => name.startsWith('GEN_'));
const SCENARIOS = ALL.filter(([name]) => !name.startsWith('GEN_'));
const FIXTURES = [...SESSIONS, ...SCENARIOS];
const prettyLabel = (name) => name.replace(/^GEN_/, '').replace(/_/g, ' ').toLowerCase();

// Turn a fixture (array of log rows) into the `data` object Dashboard expects.
function fixtureToData(name, rows) {
  const stats = analyseLog(rows);
  const session = {
    id: name,
    fileName: name,
    gameDate: '2026-01-01',
    uploadedAt: new Date().toISOString(),
    handCount: stats.handCount,
    playerNames: Object.keys(stats.players),
    viewerName: null,
    schemaVersion: STATS_SCHEMA_VERSION,
    stats,
  };
  return mergeSessions([session], null);
}

const noop = () => {};

function Problem({ title, error }) {
  return (
    <div className="empty-state" role="alert">
      <Icon name="alert" />
      <h2 className="empty-title">{title}</h2>
      <p className="empty-body error-detail">{String(error?.message || error)}</p>
    </div>
  );
}

export default function FixturesApp() {
  // Build every fixture's data once (fresh analyseLog each, so mergeSessions
  // never re-processes the same stats object).
  const datas = useMemo(() => {
    const out = {};
    for (const [name, rows] of FIXTURES) {
      try { out[name] = { data: fixtureToData(name, rows) }; }
      catch (err) { out[name] = { error: err }; }
    }
    return out;
  }, []);

  const [selected, setSelected] = useState(FIXTURES[0]?.[0] ?? null);
  const entry = selected ? datas[selected] : null;
  // The real app registers everyone it knows; here that is the fixture's own
  // players. Without it colours fall back to a hash of the name and collide.
  setColorRoster(entry?.data ? Object.keys(entry.data.players) : []);
  const index = FIXTURES.findIndex(([name]) => name === selected);
  const step = (by) => setSelected(FIXTURES[(index + by + FIXTURES.length) % FIXTURES.length][0]);

  const options = (list) => list.map(([name]) => (
    <option key={name} value={name}>{name.startsWith('GEN_') ? prettyLabel(name) : name}</option>
  ));

  return (
    <div className="app-shell fixtures">
      {/* Built on the app's top-bar frame so the dashboard's own sticky bar
          parks under it exactly as it does in the real shell. */}
      <header className="topnav fixtures-bar">
        <div className="topnav-inner">
          <span className="brand">
            <span className="brand-mark"><Icon name="spade" /></span>
            <span className="brand-name">Fixtures</span>
          </span>
          {FIXTURES.length > 0 && (
            <div className="fixtures-picker">
              <button type="button" className="btn btn-icon" aria-label="Previous fixture" onClick={() => step(-1)}>
                <Icon name="chevron-left" />
              </button>
              <select
                className="select"
                aria-label="Fixture"
                value={selected ?? ''}
                onChange={e => setSelected(e.target.value)}
              >
                {SESSIONS.length > 0 && <optgroup label="Generated sessions">{options(SESSIONS)}</optgroup>}
                {SCENARIOS.length > 0 && <optgroup label="Scenarios (one hand)">{options(SCENARIOS)}</optgroup>}
              </select>
              <button type="button" className="btn btn-icon" aria-label="Next fixture" onClick={() => step(1)}>
                <Icon name="chevron-right" />
              </button>
              <span className="muted nowrap num only-wide">{index + 1} of {FIXTURES.length}</span>
            </div>
          )}
          <span className="t-caption fixtures-hint">Test fixtures through the real dashboard</span>
        </div>
      </header>

      <main className="page">
        {!entry && (
          <div className="empty-state">
            <Icon name="file" />
            <div className="empty-title">No fixtures found</div>
            <div className="empty-body">Array exports of src/testFixtures.js show up here.</div>
          </div>
        )}
        {entry?.error && <Problem title={`${selected} failed to analyse`} error={entry.error} />}
        {entry?.data && (
          <ErrorBoundary key={selected} fallback={(err) => <Problem title="Render error" error={err} />}>
            <Dashboard
              data={entry.data}
              fileName={selected}
              isMerged={false}
              sessionCount={1}
              selectedIds={[selected]}
              allSessions={[]}
              viewerNames={[]}
              onViewMerged={noop}
              onViewTrends={noop}
              onUpdateSessions={noop}
              onAddSession={noop}
              playerConfig={null}
              onPlayerConfigChange={noop}
              error={null}
            />
          </ErrorBoundary>
        )}
      </main>
    </div>
  );
}
