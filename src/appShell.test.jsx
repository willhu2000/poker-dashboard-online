// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App.jsx';
import { initSessions, loadSessions, importSessions, clearAllSessions, hasOutdatedSessions, STATS_SCHEMA_VERSION } from './sessions.js';
import { analyseLog } from './stats.js';
import { hashContent, toLocalDateStr } from './parser.js';
import { clearNotices, getNotices } from './notices.js';
import { fmtDateLong } from './format.js';
import { colorFor, PLAYER_COLORS } from './colors.js';
import { GLOSSARY } from './glossary.js';
import { colorRoster, matchUpload, describeUpload, resolveViewerNames } from './shellLogic.js';
import { GEN_4MAX, GEN_HEADSUP, GEN_6MAX } from './testFixtures.js';

// The shell is tested on its own: the surfaces it hosts are replaced by stubs
// that show the props they were given and expose the callbacks as buttons.
// Everything underneath (parser, analyser, IndexedDB-backed sessions, routes,
// notices) is the real thing.
//
// ── Why nothing in here polls ────────────────────────────────────────────────
// The app does three things asynchronously: it loads sessions on startup, it
// reads uploaded files, and it reacts to hashchange. State set from those
// lands outside React's act(), so React commits the DOM first and runs passive
// effects (document.title, the hash correction) in a later task. Waiting for
// the DOM and then asserting on an effect's result is a race, and it loses
// under load. So every helper below wraps the asynchronous step in act() and
// awaits a signal that the app itself has finished it:
//   startApp   awaits the same initSessions() promise App is awaiting
//   upload     awaits the last FileReader "loadend" of the batch
//   goTo       awaits a 0ms timer queued behind jsdom's hashchange timer
// When act() returns, every render and every effect has been flushed, and the
// assertions that follow are plain synchronous reads. The two lazy views are
// loaded once up front (React.lazy renders a resolved module synchronously),
// so no test waits on a dynamic import either.
const seen = vi.hoisted(() => ({ dashboardMounts: 0 }));

vi.mock('./components/SessionsHome.jsx', () => ({
  default: (props) => {
    seen.home = props;
    return (
      <div data-testid="home">
        <h1>Sessions</h1>
        {props.sessions.map(s => <button key={s.id} onClick={() => props.onView(s.id)}>view {s.gameDate}</button>)}
      </div>
    );
  },
}));
vi.mock('./components/Dashboard.jsx', async () => {
  const { useState } = await import('react');
  function DashboardStub(props) {
    seen.dashboard = props;
    useState(() => { seen.dashboardMounts++; }); // the initialiser runs once per mount
    return <div data-testid="dashboard"><h1>{props.fileName}</h1></div>;
  }
  return { default: DashboardStub };
});
vi.mock('./components/TrendsView.jsx', () => ({ default: () => <div data-testid="trends"><h1>Trends</h1></div> }));
vi.mock('./components/PlayerManagement.jsx', () => ({
  default: (props) => { seen.players = props; return <div data-testid="player-management" />; },
}));
vi.mock('./components/ViewerPickerModal.jsx', () => ({
  default: (props) => {
    seen.picker = props;
    return (
      <div data-testid="picker">
        <button onClick={() => props.onConfirm(props.playerNames[0])}>pick first</button>
        <button onClick={() => props.onConfirm('Will', { remember: true })}>pick Will and remember</button>
        <button onClick={props.onCancel}>skip file</button>
      </div>
    );
  },
}));

// A PokerNow export of a fixture: "entry","at","order" with quotes doubled.
function toCsv(rows) {
  const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
  return ['entry,at,order', ...rows.map(r => [cell(r.entry), r.at, r.order].join(','))].join('\n');
}
const FILES = {
  four: { name: 'poker_now_log_four.csv', rows: GEN_4MAX, csv: toCsv(GEN_4MAX) },
  two: { name: 'poker_now_log_two.csv', rows: GEN_HEADSUP, csv: toCsv(GEN_HEADSUP) },
  six: { name: 'poker_now_log_six.csv', rows: GEN_6MAX, csv: toCsv(GEN_6MAX) },
};
const fileOf = (f) => (f instanceof File ? f : new File([f.csv], f.name, { type: 'text/csv' }));
const dateOf = (f) => toLocalDateStr(new Date(f.rows[0].at));
const titleOf = (f) => fmtDateLong(dateOf(f));

const addInput = () => document.getElementById('add-session-input');
const noticeTexts = () => getNotices().map(n => [n.title, n.text].filter(Boolean).join(' — '));
const navLinks = () => within(screen.getByRole('navigation', { name: 'Primary' })).getAllByRole('link');
const storedViewer = () => JSON.parse(localStorage.getItem('poker-player-config') || '{}').viewer;
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

// Resolves when the app has finished reading `count` files. jsdom fires "load"
// and then "loadend" in one task, so the app's own continuation (queued by
// "load") always runs before whoever awaits this.
function filesRead(count) {
  return new Promise((resolve) => {
    const readAsText = FileReader.prototype.readAsText;
    let left = count;
    FileReader.prototype.readAsText = function (...args) {
      this.addEventListener('loadend', () => {
        if (--left > 0) return;
        FileReader.prototype.readAsText = readAsText;
        resolve();
      });
      return readAsText.apply(this, args);
    };
  });
}

// Start the app on a route and return once it has loaded its sessions and
// rendered — effects included. `hash: null` leaves the URL as the test set it.
async function startApp({ hash = '#/', viewer = 'Will' } = {}) {
  if (viewer) localStorage.setItem('poker-player-config', JSON.stringify({ viewer }));
  if (hash !== null) window.history.replaceState(null, '', hash); // no hashchange event
  const utils = render(<App />); // App's mount effect is now awaiting initSessions()
  await act(async () => { await initSessions(); }); // the same promise: App's continuation runs first, inside this act
  return utils;
}

// Add files through the top bar's input and return once the whole batch has
// been dealt with: saved, skipped, reported, or handed to the viewer picker.
async function upload(...files) {
  await act(async () => {
    const done = filesRead(files.length);
    fireEvent.change(addInput(), { target: { files: files.map(fileOf) } });
    await done;
  });
}

// Change the hash the way Back/Forward or editing the URL does, and return
// once the app has followed it. jsdom delivers hashchange from a 0ms timer;
// a second 0ms timer queued behind it resumes us after the app's listener.
async function goTo(hash) {
  await act(async () => {
    window.location.hash = hash;
    await tick();
  });
}

// Store a session the way an older version of the app would have: analysed
// under an old schema and without the raw log, so it cannot upgrade itself.
async function storeLegacy(fixture, id = 'legacy1') {
  const stats = analyseLog(fixture.rows, 'Will');
  await importSessions([{
    id, fileName: 'poker-legacy', gameDate: dateOf(fixture), uploadedAt: '2026-01-20T10:00:00.000Z',
    handCount: stats.handCount, playerNames: Object.keys(stats.players), viewerName: 'Will',
    contentHash: hashContent(fixture.csv), schemaVersion: 5, stats,
  }]);
}

function storeCurrent(fixtures) {
  return importSessions(fixtures.map((f, i) => {
    const stats = analyseLog(f.rows, 'Will');
    return {
      id: `s${i + 1}`, fileName: `poker-${i + 1}`, gameDate: dateOf(f), uploadedAt: `2026-02-0${i + 1}T10:00:00.000Z`,
      handCount: stats.handCount, playerNames: Object.keys(stats.players), viewerName: 'Will',
      contentHash: hashContent(f.csv), schemaVersion: STATS_SCHEMA_VERSION, stats,
    };
  }));
}

// One-time warm-up. Session storage is opened, and each lazy view is rendered
// once so that React.lazy holds the resolved module: from then on the views
// render synchronously and no test depends on how long an import() takes.
// This is the only place that waits on a timer-driven poll (findBy), and it
// waits for a module to load, not for a race to go our way.
beforeAll(async () => {
  await initSessions();
  await storeCurrent([FILES.four]);
  window.history.replaceState(null, '', '#/session/s1');
  render(<App />);
  await screen.findByTestId('dashboard', {}, { timeout: 30000 });
  window.location.hash = '#/trends';
  await screen.findByTestId('trends', {}, { timeout: 30000 });
  await act(tick); // let the hashchange this queued be delivered before the first test
  cleanup();
}, 90000);

beforeEach(async () => {
  await clearAllSessions();
  clearNotices();
  localStorage.clear();
  window.history.replaceState(null, '', '#/');
  seen.dashboardMounts = 0;
  for (const key of ['home', 'dashboard', 'players', 'picker']) delete seen[key];
  window.scrollTo = vi.fn();
});
afterEach(async () => {
  // navigate() pushes its hash, and jsdom delivers that hashchange from a
  // timer. Let any that are still queued arrive while this test's app is
  // mounted (it ignores its own echo) rather than during the next test.
  await act(tick);
  cleanup();
});

describe('App shell: frame and navigation', () => {
  it('with no sessions shows the brand and the menu only, and a skip link first', async () => {
    await startApp();
    expect(screen.getByRole('link', { name: 'Skip to content' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Poker Dashboard — sessions' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Primary' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add session' })).toBeNull();
    expect(screen.getByRole('button', { name: 'More' })).toBeTruthy();
    expect(screen.getByRole('main').id).toBe('main');
    expect(seen.home.sessions).toEqual([]);
    expect(typeof seen.home.onNewFiles).toBe('function');
    expect(document.title).toBe('Sessions · Poker Dashboard');
  });

  it('with one session disables All-time and Trends, with the reason', async () => {
    await startApp();
    await upload(FILES.four, FILES.four); // a two-file batch stays on the list; the second is a duplicate
    expect(loadSessions()).toHaveLength(1);
    const links = navLinks();
    expect(links.map(a => a.textContent)).toEqual(['Sessions', 'All-time', 'Trends', 'Players']);
    expect(links[0].getAttribute('aria-current')).toBe('page');
    for (const off of [links[1], links[2]]) {
      expect(off.getAttribute('aria-disabled')).toBe('true');
      expect(off.hasAttribute('href')).toBe(false);
      expect(document.getElementById(off.getAttribute('aria-describedby')).textContent).toBe('Needs at least two sessions.');
    }
    expect(links[3].getAttribute('href')).toBe('#/players');
    expect(links[3].className).toContain('only-wide'); // on phones it lives in the menu
  });

  it('navigates from the top bar, marks the current section and updates the hash', async () => {
    const user = userEvent.setup();
    await startApp();
    await upload(FILES.four, FILES.two);
    expect(loadSessions()).toHaveLength(2);

    await user.click(screen.getByRole('link', { name: 'All-time' }));
    expect(screen.getByTestId('dashboard')).toBeTruthy();
    expect(window.location.hash).toBe('#/merged');
    expect(screen.getByRole('link', { name: 'All-time' }).getAttribute('aria-current')).toBe('page');
    expect(seen.dashboard.isMerged).toBe(true);
    expect(seen.dashboard.selectedIds).toHaveLength(2);
    expect(document.title).toBe('All-time · Poker Dashboard');
    expect(document.activeElement).toBe(screen.getByRole('main')); // a new page starts at its content

    await user.click(screen.getByRole('link', { name: 'Trends' }));
    expect(screen.getByTestId('trends')).toBeTruthy();
    expect(window.location.hash).toBe('#/trends');

    await user.click(screen.getByRole('link', { name: 'Players' }));
    expect(window.location.hash).toBe('#/players');
    expect(screen.getByRole('heading', { level: 1, name: 'Players' })).toBeTruthy();
    expect(seen.players.embedded).toBe(true);
    expect(seen.players.sessions).toHaveLength(2);

    await user.click(screen.getByRole('link', { name: 'Poker Dashboard — sessions' }));
    expect(window.location.hash).toBe('#/');
    expect(screen.getByTestId('home')).toBeTruthy();
  });

  it('the skip link moves focus to the page without touching the route', async () => {
    await startApp({ hash: '#/players' });
    fireEvent.click(screen.getByRole('link', { name: 'Skip to content' }));
    expect(document.activeElement).toBe(screen.getByRole('main'));
    expect(window.location.hash).toBe('#/players');
  });

  it('opens the full glossary from the top bar and returns focus when it closes', async () => {
    const user = userEvent.setup();
    await startApp();
    await upload(FILES.four, FILES.two);
    const button = screen.getByRole('button', { name: 'Glossary' });
    await user.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Glossary' });
    expect(within(dialog).getAllByRole('term')).toHaveLength(GLOSSARY.length);
    expect(within(dialog).getByText('Voluntarily Put $ In Pot')).toBeTruthy();
    for (const term of ['Bad beat', 'Suck-out', 'Cooler']) expect(within(dialog).getByText(term)).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('offers Back up and Restore in the menu', async () => {
    const user = userEvent.setup();
    await startApp();
    await user.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('menuitem', { name: 'Back up all sessions' }).disabled).toBe(true); // nothing to back up yet
    expect(screen.getByRole('menuitem', { name: 'Restore from backup' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Glossary' })).toBeTruthy();
  });
});

describe('App shell: routes', () => {
  async function withTwoSessions(hash) {
    await storeCurrent([FILES.four, FILES.six]);
    return startApp({ hash });
  }

  it('opens a session deep link with its tab and player, titled by its date', async () => {
    await withTwoSessions('#/session/s1/players/Ana');
    expect(screen.getByTestId('dashboard')).toBeTruthy();
    expect(seen.dashboard.fileName).toBe(titleOf(FILES.four));
    expect(seen.dashboard.sessionFileName).toBe('poker-1');
    expect(seen.dashboard.isMerged).toBe(false);
    expect(seen.dashboard.selectedIds).toEqual(['s1']);
    expect(seen.dashboard.tab).toBe('players');
    expect(seen.dashboard.player).toBe('Ana');
    expect(typeof seen.dashboard.onNavigate).toBe('function');
    expect(typeof seen.dashboard.onBack).toBe('function');
    expect(document.title).toBe(`${titleOf(FILES.four)} · Poker Dashboard`);
    expect(screen.getByRole('link', { name: 'Sessions' }).getAttribute('aria-current')).toBe('page'); // a session is a child of Sessions
  });

  it('defaults the tab and player, and opens merged subsets', async () => {
    await withTwoSessions('#/merged/s2');
    expect(seen.dashboard.tab).toBe('overview');
    expect(seen.dashboard.player).toBeNull();
    expect(seen.dashboard.isMerged).toBe(true);
    expect(seen.dashboard.selectedIds).toEqual(['s2']);
    expect(seen.dashboard.allSessions).toHaveLength(2);
  });

  it('Dashboard.onNavigate merges into the view and writes the hash; the dashboard is not remounted', async () => {
    await withTwoSessions('#/merged');
    expect(seen.dashboardMounts).toBe(1);

    act(() => seen.dashboard.onNavigate({ tab: 'players', player: 'Will' }));
    expect(window.location.hash).toBe('#/merged/all/players/Will');
    expect(seen.dashboard.tab).toBe('players');
    expect(seen.dashboard.player).toBe('Will');

    act(() => seen.dashboard.onNavigate({ player: 'Dan H' }));
    expect(window.location.hash).toBe('#/merged/all/players/Dan%20H');
    expect(seen.dashboard.tab).toBe('players');

    act(() => seen.dashboard.onUpdateSessions(['s1']));
    expect(window.location.hash).toBe('#/merged/s1/players/Dan%20H');
    expect(seen.dashboard.selectedIds).toEqual(['s1']);

    act(() => seen.dashboard.onUpdateSessions(['s1', 's2']));
    expect(window.location.hash).toBe('#/merged/all/players/Dan%20H'); // every session → "all"

    act(() => seen.dashboard.onNavigate({ tab: 'overview' }));
    expect(window.location.hash).toBe('#/merged');
    expect(seen.dashboard.player).toBe('Dan H'); // kept for when Players is reopened

    expect(seen.dashboardMounts).toBe(1);
    expect(document.activeElement).not.toBe(screen.getByRole('main')); // in-page changes leave focus alone
  });

  it('follows the hash when the browser goes back or the URL is edited', async () => {
    await withTwoSessions('#/');
    await goTo('#/session/s2/players');
    expect(screen.getByTestId('dashboard')).toBeTruthy();
    expect(seen.dashboard.tab).toBe('players');
    expect(seen.dashboard.selectedIds).toEqual(['s2']);
    await goTo('#/trends');
    expect(screen.getByTestId('trends')).toBeTruthy();
    await goTo('#/');
    expect(screen.getByTestId('home')).toBeTruthy();
  });

  it('falls back to home for a stale deep link, correcting the URL in place', async () => {
    await storeCurrent([FILES.four]);
    window.history.replaceState(null, '', '#/session/does-not-exist');
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    const length = window.history.length;
    await startApp({ hash: null });
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(window.location.hash).toBe('#/');
    // Corrected with replaceState, not by adding an entry: Back must not bounce off the bad link.
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0][2]).toBe('#/');
    expect(push).not.toHaveBeenCalled();
    expect(window.history.length).toBe(length);
    push.mockRestore();
    replace.mockRestore();
  });

  it('Back within a page does not strand focus when the focused control goes away', async () => {
    await withTwoSessions('#/merged/all/players');
    // Stand-in for a control inside the Players tab that unmounts with it.
    const inside = document.createElement('button');
    screen.getByTestId('dashboard').appendChild(inside);
    inside.focus();
    expect(document.activeElement).toBe(inside);
    await act(async () => {
      window.location.hash = '#/merged';
      inside.remove(); // what the tab switch does to the real control
      await tick();
    });
    expect(seen.dashboard.tab).toBe('overview');
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  it('falls back to home for an unknown hash typed into the URL', async () => {
    await storeCurrent([FILES.four]);
    await startApp({ hash: '#/trends' });
    expect(screen.getByTestId('trends')).toBeTruthy();
    await goTo('#/nope');
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(window.location.hash).toBe('#/');
    expect(document.title).toBe('Sessions · Poker Dashboard');
  });

  it('Dashboard.onBack returns to the sessions list', async () => {
    await withTwoSessions('#/session/s1');
    act(() => seen.dashboard.onBack());
    expect(window.location.hash).toBe('#/');
    expect(screen.getByTestId('home')).toBeTruthy();
  });

  it('shows an empty state on Players when there are no sessions', async () => {
    await startApp({ hash: '#/players' });
    expect(screen.getByText('No players yet')).toBeTruthy();
    expect(screen.queryByTestId('player-management')).toBeNull();
  });
});

describe('App shell: uploads', () => {
  it('a single file from the sessions list is saved, opened and reported', async () => {
    await startApp();
    await upload(FILES.four);
    expect(screen.getByTestId('dashboard')).toBeTruthy();
    const [session] = loadSessions();
    expect(window.location.hash).toBe(`#/session/${session.id}`);
    expect(session.viewerName).toBe('Will');
    expect(noticeTexts()).toEqual([`Added ${titleOf(FILES.four)} — 20 hands, 4 players.`]);
    expect(getNotices()[0].tone).toBe('good');
    expect(getNotices()[0].action).toBeNull();
  });

  it('reports a batch in one notice and skips an up-to-date duplicate', async () => {
    await startApp();
    await upload(FILES.four);
    expect(loadSessions()).toHaveLength(1);
    clearNotices();
    await goTo('#/');
    expect(screen.getByTestId('home')).toBeTruthy();

    await upload(FILES.two, FILES.four, FILES.six);
    expect(loadSessions()).toHaveLength(3);
    expect(noticeTexts()).toEqual(['2 sessions added · 1 skipped (already uploaded)']);
    expect(window.location.hash).toBe('#/'); // a batch never navigates
    expect(seen.home.error).toBeNull();
  });

  it('explains a lone duplicate', async () => {
    await startApp();
    await upload(FILES.four);
    clearNotices();
    await upload(FILES.four);
    expect(getNotices()).toHaveLength(1);
    expect(getNotices()[0].tone).toBe('warn');
    expect(noticeTexts()).toEqual([`That file is already here — poker_now_log_four.csv matches the session from ${titleOf(FILES.four)}. Nothing was added.`]);
    expect(loadSessions()).toHaveLength(1);
  });

  it('replaces an outdated session when its file is uploaded again, instead of rejecting it', async () => {
    await storeLegacy(FILES.four);
    expect(hasOutdatedSessions()).toBe(true);
    await startApp({ hash: '#/session/legacy1/players/Ana' });
    expect(seen.dashboard.selectedIds).toEqual(['legacy1']);

    await upload(FILES.four);
    expect(hasOutdatedSessions()).toBe(false);
    const sessions = loadSessions();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].id).not.toBe('legacy1');
    expect(sessions[0].schemaVersion).toBe(STATS_SCHEMA_VERSION);
    expect(sessions[0].viewerName).toBe('Will');
    expect(noticeTexts()).toEqual([`Replaced the outdated copy of ${titleOf(FILES.four)} — 20 hands, 4 players.`]);
    expect(getNotices()[0].action).toBeNull(); // already looking at it: no "Open"
    // The open view follows the replacement and keeps its tab and player.
    expect(window.location.hash).toBe(`#/session/${sessions[0].id}/players/Ana`);
    expect(seen.dashboard.selectedIds).toEqual([sessions[0].id]);
  });

  it('adds a new session to the merged view that is open', async () => {
    await storeCurrent([FILES.four, FILES.two]);
    await startApp({ hash: '#/merged/s1' });
    expect(seen.dashboard.selectedIds).toEqual(['s1']);

    await upload(FILES.six);
    expect(loadSessions()).toHaveLength(3);
    const added = loadSessions()[0].id;
    expect(window.location.hash).toBe(`#/merged/s1,${added}`);
    expect(seen.dashboard.selectedIds).toEqual(['s1', added]);
    expect(getNotices()[0].action.label).toBe('Open');
    act(() => getNotices()[0].action.onClick());
    expect(window.location.hash).toBe(`#/session/${added}`);
  });

  it('reports files that are not PokerNow logs as an error, per file', async () => {
    await startApp();
    await upload(new File(['name,size\nbeach.jpg,2048\n'], 'photos.csv', { type: 'text/csv' }));
    expect(getNotices()).toHaveLength(1);
    expect(getNotices()[0].tone).toBe('error');
    expect(noticeTexts()).toEqual(["Couldn't add 1 file — photos.csv: this doesn't look like a PokerNow log"]);
    expect(seen.home.error).toBe("photos.csv: this doesn't look like a PokerNow log"); // still passed for compatibility
    expect(loadSessions()).toHaveLength(0);
  });

  it('renders notices in the shell, errors as alerts, and lets them be dismissed', async () => {
    const user = userEvent.setup();
    await startApp();
    await upload(new File(['x'], 'notes.txt'));
    const alert = screen.getByRole('alert');
    expect(alert.className).toBe('banner banner-error');
    expect(alert.parentElement).toBe(screen.getByRole('region', { name: 'Notifications' }));
    expect(alert.parentElement.className).toBe('notices');
    await user.click(within(alert).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('dismissing a notice from the keyboard hands focus on instead of dropping it', async () => {
    const user = userEvent.setup();
    await startApp();
    await upload(new File(['x'], 'a.txt'));
    await upload(new File(['y'], 'b.txt'));
    const more = screen.getByRole('button', { name: 'More' });
    more.focus();
    await user.tab(); // from the top bar into the first notice
    const [first, second] = screen.getAllByRole('alert');
    expect(document.activeElement).toBe(within(first).getByRole('button', { name: 'Dismiss' }));

    await user.keyboard('{Enter}'); // another notice is waiting: go to it
    expect(screen.getAllByRole('alert')).toEqual([second]);
    expect(document.activeElement).toBe(within(second).getByRole('button', { name: 'Dismiss' }));

    await user.keyboard('{Enter}'); // the last one: back to where the user came from
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(more);
  });

  it('with nowhere to go back to, a dismissed notice leaves focus on the page', async () => {
    await startApp();
    await upload(new File(['x'], 'a.txt'));
    const dismiss = within(screen.getByRole('alert')).getByRole('button', { name: 'Dismiss' });
    act(() => dismiss.focus()); // focus arrives from nowhere in particular
    fireEvent.click(dismiss);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });
});

describe('App shell: viewer picker', () => {
  it('asks who the viewer is when none is configured, and reports a skipped file', async () => {
    await startApp({ viewer: null });
    await upload(FILES.four);
    expect(screen.getByTestId('picker')).toBeTruthy();
    expect(seen.picker.playerNames).toEqual(['Ana', 'Ben', 'Cyrus', 'Will']);
    expect(seen.picker.gameDate).toBe(dateOf(FILES.four));
    expect(seen.picker.sourceName).toBe('poker_now_log_four.csv');
    expect(seen.picker.canRemember).toBe(true);
    expect([seen.picker.position, seen.picker.total, seen.picker.remaining]).toEqual([1, 1, 1]);
    expect(getNotices()).toEqual([]); // nothing to report until the batch settles

    fireEvent.click(screen.getByRole('button', { name: 'skip file' }));
    expect(screen.queryByTestId('picker')).toBeNull();
    expect(loadSessions()).toHaveLength(0);
    expect(noticeTexts()).toEqual(['Nothing was added — 1 skipped (no player chosen)']);
  });

  it("today's one-argument onConfirm(name) still works and remembers nothing", async () => {
    await startApp({ viewer: null });
    await upload(FILES.four);
    fireEvent.click(screen.getByRole('button', { name: 'pick first' }));
    expect(loadSessions()).toHaveLength(1);
    expect(loadSessions()[0].viewerName).toBe('Ana');
    expect(storedViewer()).toBeUndefined();
  });

  it('onConfirm(name, { remember: true }) saves the viewer, resolving aliases, and settles the rest of the batch', async () => {
    localStorage.setItem('poker-player-config', JSON.stringify({ aliases: { Will: 'William' } }));
    await startApp({ viewer: null });
    await upload(FILES.four, FILES.six);
    expect([seen.picker.position, seen.picker.total, seen.picker.remaining]).toEqual([1, 2, 2]);

    fireEvent.click(screen.getByRole('button', { name: 'pick Will and remember' }));
    expect(loadSessions()).toHaveLength(2);
    expect(screen.queryByTestId('picker')).toBeNull(); // the second file needed no question
    expect(loadSessions().map(s => s.viewerName)).toEqual(['Will', 'Will']);
    expect(storedViewer()).toBe('William');
    expect(noticeTexts()).toEqual(['2 sessions added']);

    clearNotices();
    await upload(FILES.two);
    expect(loadSessions()).toHaveLength(3);
    expect(screen.queryByTestId('picker')).toBeNull(); // remembered
  });

  it('tells the picker where each file stands in its batch', async () => {
    await startApp({ viewer: null });
    // Three files need an answer. The headsup log has nobody in common with the
    // 4-max one except Will, so picking Ana for the first settles neither of the others.
    await upload(FILES.four, FILES.two, FILES.six);
    expect(seen.picker.sourceName).toBe('poker_now_log_four.csv');
    expect([seen.picker.position, seen.picker.total, seen.picker.remaining]).toEqual([1, 3, 3]);

    fireEvent.click(screen.getByRole('button', { name: 'pick first' })); // Ana
    expect(seen.picker.sourceName).toBe('poker_now_log_two.csv');
    expect([seen.picker.position, seen.picker.total, seen.picker.remaining]).toEqual([2, 3, 2]);

    fireEvent.click(screen.getByRole('button', { name: 'skip file' }));
    expect(seen.picker.sourceName).toBe('poker_now_log_six.csv');
    expect([seen.picker.position, seen.picker.total, seen.picker.remaining]).toEqual([3, 3, 1]);
    expect(getNotices()).toEqual([]); // one report, once the last file is dealt with

    fireEvent.click(screen.getByRole('button', { name: 'pick first' })); // Dan
    expect(screen.queryByTestId('picker')).toBeNull();
    expect(noticeTexts()).toEqual(['2 sessions added · 1 skipped (no player chosen)']);
  });

  it('keeps the numbering when one answer settles a later file of the batch', async () => {
    await startApp({ viewer: null });
    await upload(FILES.four, FILES.six, FILES.two); // Will is in all three
    expect([seen.picker.position, seen.picker.total]).toEqual([1, 3]);
    fireEvent.click(screen.getByRole('button', { name: 'pick Will and remember' }));
    expect(screen.queryByTestId('picker')).toBeNull();
    expect(loadSessions()).toHaveLength(3);
    expect(noticeTexts()).toEqual(['3 sessions added']);
  });

  it('does not overwrite a viewer that is already configured', async () => {
    await startApp({ viewer: 'Rival' }); // FILES.four has no "Rival", so the picker opens
    await upload(FILES.four);
    expect(seen.picker.canRemember).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'pick Will and remember' }));
    expect(loadSessions()).toHaveLength(1);
    expect(storedViewer()).toBe('Rival');
  });
});

describe('App shell: viewer resolution', () => {
  // Sessions attributed at upload to the raw log name "Will", which player
  // management has since merged into "William" and renamed "Bill". No global
  // "this is me" is set, so the per-session attribution is all there is.
  const merged = { aliases: { Will: 'William' }, renames: { William: 'Bill' } };

  async function open(hash, config) {
    await storeCurrent([FILES.four, FILES.six]);
    localStorage.setItem('poker-player-config', JSON.stringify(config));
    await startApp({ hash, viewer: null });
  }

  it('a single session: the attributed raw name resolves to the display name', async () => {
    await open('#/session/s1', merged);
    expect(Object.keys(seen.dashboard.data.players)).toContain('Bill');
    expect(seen.dashboard.viewerNames).toEqual(['Bill']);
  });

  it('several sessions merged: the same', async () => {
    await open('#/merged', merged);
    expect(Object.keys(seen.dashboard.data.players)).toContain('Bill');
    expect(seen.dashboard.viewerNames).toEqual(['Bill']);
  });

  it('a viewer who has been hidden is nobody — in either view', async () => {
    const hidden = { ...merged, hidden: ['William'] };
    await open('#/session/s1', hidden);
    expect(Object.keys(seen.dashboard.data.players)).not.toContain('Bill');
    expect(seen.dashboard.viewerNames).toEqual([]);
    cleanup();
    await startApp({ hash: '#/merged', viewer: null });
    expect(seen.dashboard.viewerNames).toEqual([]);
  });

  it('the configured "this is me" player wins, under its display name', async () => {
    await open('#/merged', { ...merged, viewer: 'Ana', renames: { ...merged.renames, Ana: 'Annie' } });
    expect(seen.dashboard.viewerNames).toEqual(['Annie']);
  });
});

describe('App shell: colour roster', () => {
  it('registers everyone oldest session first, so colours do not depend on upload order', async () => {
    await startApp();
    await upload(FILES.two, FILES.four); // Jan 12 (Will, Rival) is uploaded before Jan 4 (Will, Ben, Ana, Cyrus)
    expect(loadSessions()).toHaveLength(2);
    const expected = ['Will', 'Ben', 'Ana', 'Cyrus', 'Rival'];
    expect(colorRoster(loadSessions(), { viewer: 'Will' })).toEqual(expected);
    expected.forEach((name, i) => expect(colorFor(name), name).toBe(PLAYER_COLORS[i]));
  });
});

describe('shell logic', () => {
  const session = (id, gameDate, playerNames, extra = {}) => ({ id, gameDate, playerNames, uploadedAt: `${gameDate}T22:00:00.000Z`, ...extra });

  it('colorRoster: alias → display name, hidden players dropped, first appearance kept', () => {
    const sessions = [
      session('new', '2026-02-27', ['Zed', 'Will H', 'Bot']),
      session('old', '2026-01-09', ['Will', 'Theo', 'Bot']),
    ];
    const config = { aliases: { 'Will H': 'Will' }, renames: { Theo: 'Theodore' }, hidden: ['Bot'] };
    expect(colorRoster(sessions, config)).toEqual(['Will', 'Theodore', 'Zed']);
    expect(colorRoster(sessions, null)).toEqual(['Will', 'Theo', 'Bot', 'Zed', 'Will H']);
    expect(colorRoster([], null)).toEqual([]);
    expect(colorRoster([{ id: 'x' }], null)).toEqual([]); // a record with no player list
  });

  it('colorRoster: a later session never reorders the people before it', () => {
    const first = [session('a', '2026-01-09', ['Will', 'Theo'])];
    const both = [session('b', '2026-01-16', ['Maya', 'Will']), ...first];
    expect(colorRoster(both, null).slice(0, 2)).toEqual(colorRoster(first, null));
  });

  it('matchUpload: new, duplicate, or outdated', () => {
    const stored = [
      { id: 'a', contentHash: 'aaa', schemaVersion: 13 },
      { id: 'b', contentHash: 'bbb', schemaVersion: 7 },
      { id: 'c', contentHash: 'ccc' }, // pre-versioning save
      { id: 'd', contentHash: null },
    ];
    expect(matchUpload(stored, 'zzz', 13)).toEqual({ kind: 'new' });
    expect(matchUpload(stored, 'aaa', 13)).toEqual({ kind: 'duplicate', session: stored[0] });
    expect(matchUpload(stored, 'bbb', 13)).toEqual({ kind: 'outdated', session: stored[1] });
    expect(matchUpload(stored, 'ccc', 13)).toEqual({ kind: 'outdated', session: stored[2] });
    expect(matchUpload(stored, null, 13)).toEqual({ kind: 'new' });
    expect(matchUpload([], 'aaa', 13)).toEqual({ kind: 'new' });
  });

  it('resolveViewerNames: config viewer, then per-session attribution, then the legacy guess', () => {
    const stats = (...names) => ({ players: Object.fromEntries(names.map(n => [n, {}])) });
    const attributed = [{ viewerName: 'Will' }, { viewerName: 'Will' }, { viewerName: null }];

    // 1. the configured viewer, by display name
    expect(resolveViewerNames(attributed, stats('Will', 'Theo'), { viewer: 'Theo' })).toEqual(['Theo']);
    expect(resolveViewerNames(attributed, stats('Will', 'T-Bone'), { viewer: 'Theo', renames: { Theo: 'T-Bone' } })).toEqual(['T-Bone']);
    // …who falls back to the attribution when absent from this view
    expect(resolveViewerNames(attributed, stats('Will', 'Maya'), { viewer: 'Theo' })).toEqual(['Will']);

    // 2. the raw attributed name goes alias → hidden → rename, like the merge
    expect(resolveViewerNames(attributed, stats('Will', 'Theo'), null)).toEqual(['Will']);
    expect(resolveViewerNames(attributed, stats('William', 'Theo'), { aliases: { Will: 'William' } })).toEqual(['William']);
    expect(resolveViewerNames(attributed, stats('Bill', 'Theo'), { aliases: { Will: 'William' }, renames: { William: 'Bill' } })).toEqual(['Bill']);
    expect(resolveViewerNames(attributed, stats('Theo'), { aliases: { Will: 'William' }, hidden: ['William'] })).toEqual([]);
    expect(resolveViewerNames([{ viewerName: 'Will' }, { viewerName: 'Dan' }], stats('Will', 'Dan'), null)).toEqual(['Will', 'Dan']);
    // an attributed viewer who is not in the data is nobody — no guessing
    expect(resolveViewerNames([{ viewerName: 'Zed' }], stats('Willow', 'Theo'), null)).toEqual([]);

    // 3. saves with no attribution at all: the old "will*" heuristic
    expect(resolveViewerNames([{ viewerName: null }], stats('Theo', 'Willow'), null)).toEqual(['Willow']);
    expect(resolveViewerNames([{}], stats('Theo', 'Maya'), null)).toEqual([]);
    expect(resolveViewerNames([], { players: {} }, null)).toEqual([]);
  });

  it('describeUpload: one notice per batch, plus one for failures', () => {
    const s = (id) => ({ id, gameDate: '2026-01-09', handCount: 90, playerCount: 6 });
    expect(describeUpload({})).toEqual([]);
    expect(describeUpload({ added: [s('a')] })).toEqual([{ tone: 'good', text: 'Added Fri, Jan 9, 2026 — 90 hands, 6 players.', openId: 'a' }]);
    expect(describeUpload({ added: [s('a'), s('b')], duplicates: [{ name: 'x.csv', gameDate: '2026-01-09' }] }))
      .toEqual([{ tone: 'good', text: '2 sessions added · 1 skipped (already uploaded)' }]);
    expect(describeUpload({ added: [s('a')], replaced: [s('b')] }))
      .toEqual([{ tone: 'good', text: '1 session added · 1 outdated session replaced' }]);
    expect(describeUpload({ duplicates: [{ name: 'x.csv', gameDate: '2026-01-09' }, { name: 'y.csv', gameDate: '2026-01-16' }] }))
      .toEqual([{ tone: 'warn', title: 'Nothing was added', text: '2 skipped (already uploaded)', duration: 10000 }]);
    const mixed = describeUpload({ added: [s('a')], failed: [{ name: 'bad.csv', reason: 'unreadable' }, { name: 'worse.csv', reason: 'empty' }] });
    expect(mixed).toHaveLength(2);
    expect(mixed[1]).toEqual({ tone: 'error', title: "Couldn't add 2 files", text: 'bad.csv: unreadable · worse.csv: empty' });
  });
});
