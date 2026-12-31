import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Icon, Menu, Modal } from './ui.jsx';
import { GLOSSARY, GLOSSARY_GROUPS } from '../glossary.js';
import { subscribe, getNotices, dismiss, holdNotice, releaseNotice } from '../notices.js';
import { viewToHash } from '../routes.js';

// The application frame every view renders inside: skip link, sticky top bar,
// the notice stack, <main>, the glossary dialog and the whole-window drop
// target. App.jsx owns the state and passes it down; nothing here knows how
// sessions are parsed or stored.
//
// Props
//   view            the open view (null = home); decides which nav link is current
//   sessionCount    0 → brand + menu only (the page is the upload);
//                   1 → All-time and Trends are disabled with a hint
//   loading         sessions are still being read: brand only
//   uploading       files are being read and analysed
//   onNavigate(view)
//   onAddFiles(files)        from the Add session button or a drop anywhere on the window
//   onExportBackup()
//   onImportBackup(file)
//   mainRef         ref for <main> (App moves focus there when the page changes)
//   overlay         node rendered after <main> (the viewer picker)
//   children        the page

const NAV = [
  { key: 'home', label: 'Sessions', view: null },
  { key: 'merged', label: 'All-time', view: { type: 'merged' }, needsTwo: true },
  { key: 'trends', label: 'Trends', view: { type: 'trends' }, needsTwo: true, className: 'hide-tiny' },  // in the menu under 360px
  { key: 'players', label: 'Players', view: { type: 'players' }, className: 'only-wide' },                // in the menu on phones
];

// Which top-level section a view belongs to. A single session is a child of Sessions.
function sectionOf(view) {
  if (!view || view.type === 'single') return 'home';
  return view.type;
}

// A click that should navigate in place rather than open a new tab or window.
const isPlainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

const NOTICE_ICON = { good: 'check', error: 'alert', warn: 'alert', info: 'info' };

function NoticeStack({ fallbackRef }) {
  const notices = useSyncExternalStore(subscribe, getNotices, getNotices);
  const [spoken, setSpoken] = useState('');
  const lastSpoken = useRef(0);
  const stackRef = useRef(null);
  const cameFrom = useRef(null); // what had focus before it moved into the notices

  // Removing a notice removes the button that was just pressed. Rather than
  // let focus fall to <body>, hand it on first: to the next notice if there is
  // one, else back to where the user came from, else to the page.
  function remove(id, action) {
    const stack = stackRef.current;
    const banner = stack?.querySelector(`[data-notice="${id}"]`);
    if (banner?.contains(document.activeElement)) {
      const others = [...stack.querySelectorAll('[data-notice]')];
      const at = others.indexOf(banner);
      const neighbour = others[at + 1] || others[at - 1];
      const origin = cameFrom.current?.isConnected && !cameFrom.current.disabled ? cameFrom.current : null;
      const next = neighbour?.querySelector('button[aria-label="Dismiss"]') || origin || fallbackRef?.current;
      next?.focus({ preventScroll: true });
    }
    action?.();
    dismiss(id);
  }

  // Errors are announced by their own role="alert". Everything else goes
  // through one polite live region that is always in the document — a status
  // message injected together with its container is easily missed.
  useEffect(() => {
    const newest = notices[notices.length - 1];
    if (!newest || newest.id <= lastSpoken.current) return;
    lastSpoken.current = newest.id;
    if (newest.tone === 'error') return;
    const words = [newest.title, newest.text].filter(part => typeof part === 'string');
    if (words.length) setSpoken(words.join('. '));
  }, [notices]);

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">{spoken}</div>
      <div
        ref={stackRef}
        className="notices"
        role="region"
        aria-label="Notifications"
        onFocus={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) cameFrom.current = e.relatedTarget; }}
      >
        {notices.map(n => (
          <div
            key={n.id}
            data-notice={n.id}
            className={`banner banner-${n.tone}`}
            role={n.tone === 'error' ? 'alert' : undefined}
            onMouseEnter={() => holdNotice(n.id)}
            onMouseLeave={() => releaseNotice(n.id)}
            onFocus={() => holdNotice(n.id)}
            onBlur={() => releaseNotice(n.id)}
          >
            <Icon name={NOTICE_ICON[n.tone] || 'info'} />
            <div className="banner-body">
              {n.title && <div className="banner-title">{n.title}</div>}
              {n.text}
            </div>
            <div className="banner-actions">
              {n.action && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => remove(n.id, n.action.onClick)}
                >
                  {n.action.label}
                </button>
              )}
              <button type="button" className="btn btn-sm btn-ghost btn-icon" aria-label="Dismiss" onClick={() => remove(n.id)}>
                <Icon name="x" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// The full glossary: every entry <Term> can show, grouped, in source order.
function GlossaryDialog({ onClose }) {
  return (
    <Modal title="Glossary" size="lg" onClose={onClose}>
      <div className="stack" style={{ '--gap': 'var(--space-8)' }}>
        {GLOSSARY_GROUPS.map(group => (
          <section key={group.id} className="stack" style={{ '--gap': 'var(--space-3)' }}>
            <h3>{group.label}</h3>
            <dl className="stack" style={{ '--gap': 'var(--space-4)' }}>
              {GLOSSARY.filter(entry => entry.group === group.id).map(entry => (
                <div key={entry.key}>
                  <dt>
                    <b>{entry.term}</b>
                    {entry.full && <span className="muted">{' '}{entry.full}</span>}
                  </dt>
                  <dd className="prose">{entry.desc}</dd>
                  {entry.scale && <dd className="t-caption">{entry.scale}</dd>}
                  {entry.radar && <dd className="t-caption">On the radar: {entry.radar}</dd>}
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}

// True while files (not text, links or page elements) are dragged over the window.
function useFileDrop(onFiles) {
  const [dragging, setDragging] = useState(false);
  const onFilesRef = useRef(onFiles);
  useEffect(() => { onFilesRef.current = onFiles; });

  useEffect(() => {
    let depth = 0;      // dragenter/dragleave fire per element; count to know when the window is left
    let watchdog = null;
    const carriesFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');

    function stop() {
      depth = 0;
      clearTimeout(watchdog);
      setDragging(false);
    }
    // If a dragleave is ever missed, the overlay must still go away: dragover
    // fires continuously during a drag, so silence means the drag is over.
    function keepAlive() {
      clearTimeout(watchdog);
      watchdog = setTimeout(stop, 1500);
    }
    function onDragEnter(e) {
      if (!carriesFiles(e)) return;
      depth++;
      setDragging(true);
      keepAlive();
    }
    function onDragOver(e) {
      if (!carriesFiles(e)) return;
      e.preventDefault(); // allow the drop
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setDragging(true);
      keepAlive();
    }
    function onDragLeave(e) {
      if (!carriesFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) stop();
    }
    function onDrop(e) {
      stop();
      if (!carriesFiles(e)) return;
      // A drop zone inside the page (the first-run one) may already have taken it.
      const handled = e.defaultPrevented;
      e.preventDefault(); // never let the browser navigate to the dropped file
      if (handled) return;
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length) onFilesRef.current?.(files);
    }

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      clearTimeout(watchdog);
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  return dragging;
}

export default function AppShell({
  view, sessionCount, loading = false, uploading = false,
  onNavigate, onAddFiles, onExportBackup, onImportBackup,
  mainRef, overlay, children,
}) {
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const csvInput = useRef(null);
  const backupInput = useRef(null);
  const needsTwoHint = useId();
  const dragging = useFileDrop(onAddFiles);

  const hasSessions = sessionCount > 0;
  const hasOverlay = Boolean(overlay);
  const section = sectionOf(view);

  // The viewer picker is a dialog of its own; don't leave the glossary open
  // underneath, holding the focus the picker needs.
  useEffect(() => {
    if (hasOverlay) setGlossaryOpen(false);
  }, [hasOverlay]);

  // In-page navigation for a real link: plain clicks go through the app (so
  // they scroll and focus like every other navigation); modified clicks are
  // left to the browser, which opens the hash in a new tab.
  const go = (target) => (e) => {
    if (!isPlainClick(e)) return;
    e.preventDefault();
    onNavigate(target);
  };

  function skipToContent(e) {
    // The href is "#main", which the hash router would read as an unknown route.
    e.preventDefault();
    mainRef?.current?.focus();
  }

  function takeFiles(e, handler) {
    const files = Array.from(e.target.files || []);
    e.target.value = ''; // let the same file be chosen again later
    if (files.length) handler(files);
  }

  const addLabel = uploading ? 'Adding…' : 'Add session';

  return (
    <div className="app-shell">
      <a className="skip-link btn btn-sm" href="#main" onClick={skipToContent}>Skip to content</a>

      <header className="topnav">
        <div className="topnav-inner">
          <a className="brand" href="#/" aria-label="Poker Dashboard — sessions" onClick={go(null)}>
            <span className="brand-mark"><Icon name="spade" /></span>
            <span className="brand-name">Poker Dashboard</span>
          </a>

          {!loading && hasSessions && (
            <nav className="nav" aria-label="Primary">
              {NAV.map(item => {
                const className = item.className ? `nav-link ${item.className}` : 'nav-link';
                if (item.needsTwo && sessionCount < 2) {
                  return (
                    <a
                      key={item.key}
                      className={className}
                      role="link"
                      aria-disabled="true"
                      aria-describedby={needsTwoHint}
                      tabIndex={0}
                      data-tip="Needs two sessions"
                      data-tip-pos="bottom"
                    >
                      {item.label}
                    </a>
                  );
                }
                return (
                  <a
                    key={item.key}
                    className={className}
                    href={viewToHash(item.view)}
                    aria-current={section === item.key ? 'page' : undefined}
                    onClick={go(item.view)}
                  >
                    {item.label}
                  </a>
                );
              })}
              {/* Read only as the description of the disabled links above. */}
              {sessionCount < 2 && <span id={needsTwoHint} hidden>Needs at least two sessions.</span>}
            </nav>
          )}

          {!loading && (
            <div className="topnav-actions">
              {hasSessions && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary only-wide"
                    aria-busy={uploading || undefined}
                    onClick={() => csvInput.current?.click()}
                  >
                    <Icon name="plus" />{addLabel}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-icon only-narrow"
                    aria-label={addLabel}
                    aria-busy={uploading || undefined}
                    onClick={() => csvInput.current?.click()}
                  >
                    <Icon name="plus" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon only-wide"
                    aria-label="Glossary"
                    data-tip="Glossary"
                    data-tip-pos="bottom"
                    onClick={() => setGlossaryOpen(true)}
                  >
                    <Icon name="help" />
                  </button>
                </>
              )}
              <Menu
                label="More"
                trigger={<Icon name="more" />}
                align="end"
                triggerProps={{ 'data-tip': 'More', 'data-tip-pos': 'bottom' }}
              >
                {/* On phones the nav has room for three links and no "?" button,
                    so Players and Glossary move in here — and under 360px Trends
                    too. With no sessions the bar is brand + menu only, so
                    Glossary is here at every width. */}
                {hasSessions && (sessionCount >= 2 ? (
                  <a className="menu-item only-tiny" role="menuitem" href="#/trends" onClick={go({ type: 'trends' })}>
                    <Icon name="trending-up" />Trends
                  </a>
                ) : (
                  <button type="button" className="menu-item only-tiny" role="menuitem" disabled>
                    <Icon name="trending-up" />Trends (needs two sessions)
                  </button>
                ))}
                {hasSessions && (
                  <a className="menu-item only-narrow" role="menuitem" href="#/players" onClick={go({ type: 'players' })}>
                    <Icon name="users" />Players
                  </a>
                )}
                <button
                  type="button"
                  className={hasSessions ? 'menu-item only-narrow' : 'menu-item'}
                  role="menuitem"
                  onClick={() => setGlossaryOpen(true)}
                >
                  <Icon name="book" />Glossary
                </button>
                <div className={hasSessions ? 'menu-sep only-narrow' : 'menu-sep'} role="separator" />
                <button type="button" className="menu-item" role="menuitem" disabled={!hasSessions} onClick={() => onExportBackup?.()}>
                  <Icon name="download" />Back up all sessions
                </button>
                <button type="button" className="menu-item" role="menuitem" onClick={() => backupInput.current?.click()}>
                  <Icon name="upload" />Restore from backup
                </button>
              </Menu>
            </div>
          )}
        </div>
      </header>

      <NoticeStack fallbackRef={mainRef} />

      {/* tabIndex -1: focusable by script (skip link, page changes), not a tab stop. */}
      <main className="page" id="main" ref={mainRef} tabIndex={-1}>
        {children}
      </main>

      {overlay}
      {glossaryOpen && !hasOverlay && <GlossaryDialog onClose={() => setGlossaryOpen(false)} />}

      {/* Kept outside the menu: a file input must outlive the popover that opened it. */}
      <input
        ref={csvInput}
        id="add-session-input"
        type="file"
        accept=".csv,text/csv"
        multiple
        hidden
        onChange={(e) => takeFiles(e, onAddFiles)}
      />
      <input
        ref={backupInput}
        id="restore-backup-input"
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => takeFiles(e, (files) => onImportBackup?.(files[0]))}
      />

      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="dropzone is-over">
            <Icon name="upload" />
            <div className="dropzone-title">Drop to add a session</div>
            <div>PokerNow CSV logs, one or several</div>
          </div>
        </div>
      )}
    </div>
  );
}
