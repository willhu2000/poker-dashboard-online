import { useEffect, useId, useRef, useState } from 'react';
import { getAllCanonicalPlayers, getAliasesFor, isViewer, isHidden, resolveDisplayName } from '../playerConfig.js';
import { plural } from '../format.js';
import { notify } from '../notices.js';
import { Icon, Menu, Modal, ConfirmDialog, Avatar, PlayerLabel } from './ui.jsx';

// Everyone who appears in the logs, and what the app should know about them:
// which one is you, which names are the same person, who to leave out, and what
// a chip is worth. All of it is stored in the player config (playerConfig.js):
//
//   viewer          "this is me" — the canonical name
//   aliases         raw log name → canonical name (merging)
//   renames         canonical name → the name shown everywhere
//   hidden          canonical names left out of every view (their hands stay in the data)
//   chipsPerDollar  chips per $1, or null to show chips only
//
// The shell renders this as the Players page (`embedded`, under its own page
// header). Without `embedded` it brings a heading of its own.

const CUSTOM = '\u0000custom'; // the "a different name" choice in the merge dialog

// Finding a player's row and its controls again after the list has been redrawn.
const rowOf = (root, name) => [...root.querySelectorAll('.players-row')].find(li => li.dataset.player === name);
const menuOf = (row) => row?.querySelector('[aria-haspopup="menu"]') || null;

function MergeDialog({ players, onMerge, onCancel }) {
  const group = useId();
  const [keep, setKeep] = useState(players[0].canonical);
  const [custom, setCustom] = useState('');
  const name = keep === CUSTOM ? custom.trim() : keep;

  return (
    <Modal
      title={`Merge ${players.length} players`}
      size="sm"
      onClose={onCancel}
      footer={(
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={!name} onClick={() => onMerge(name)}>Merge</button>
        </>
      )}
    >
      <div className="stack">
        <p className="muted">
          {players.map(p => p.name).join(', ')} will count as one person in every session.
          You can separate them again later.
        </p>
        <fieldset className="players-keep">
          <legend className="field-label">Which name should they keep?</legend>
          {players.map(p => (
            <label key={p.canonical} className="check-row">
              <input
                type="radio"
                className="players-radio"
                name={group}
                checked={keep === p.canonical}
                onChange={() => setKeep(p.canonical)}
              />
              <PlayerLabel name={p.name} size="xs" />
            </label>
          ))}
          <label className="check-row">
            <input
              type="radio"
              className="players-radio"
              name={group}
              checked={keep === CUSTOM}
              onChange={() => setKeep(CUSTOM)}
            />
            A different name
          </label>
          {keep === CUSTOM && (
            <input
              className="input"
              type="text"
              aria-label="The name to use"
              placeholder="The name to use"
              value={custom}
              onChange={e => setCustom(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && name) onMerge(name); }}
            />
          )}
        </fieldset>
      </div>
    </Modal>
  );
}

export default function PlayerManagement({ sessions, config, onConfigChange, embedded = false }) {
  const [selection, setSelection] = useState(() => new Set());   // canonical names ticked for merging
  const [merging, setMerging] = useState(false);
  const [renaming, setRenaming] = useState(null);                 // canonical name being renamed
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState(null);
  const [hidingMe, setHidingMe] = useState(false);
  const chipFieldId = useId();
  const hiddenHeadingId = useId();
  const renameErrorId = useId();

  const renameButtons = useRef(new Map()); // canonical name → its Rename button
  const refocus = useRef(null);            // whose Rename button gets focus back
  // "Undo" in a notice runs later: it must apply to the config as it is then.
  const latest = useRef({ config, onConfigChange });
  useEffect(() => { latest.current = { config, onConfigChange }; });

  useEffect(() => {
    if (renaming || !refocus.current) return;
    renameButtons.current.get(refocus.current)?.focus();
    refocus.current = null;
  }, [renaming]);

  // Several actions take away the very control that was used: hiding a player
  // removes their row, merging and Clear remove the strip's buttons, Show
  // removes its own entry. Left alone, focus would fall back to the top of the
  // document. Each of those actions says where focus belongs next
  // (`focusNext.current = root => element`), and this puts it there once the
  // list has been redrawn.
  const rootRef = useRef(null);
  const focusNext = useRef(null);
  useEffect(() => {
    const find = focusNext.current;
    focusNext.current = null;
    if (find && rootRef.current) find(rootRef.current)?.focus();
  });

  const displayOf = (canonical) => resolveDisplayName(canonical, config);
  const byDisplay = (a, b) => displayOf(a).localeCompare(displayOf(b));
  const allPlayers = getAllCanonicalPlayers(sessions, config);
  const hiddenPlayers = allPlayers.filter(n => isHidden(n, config)).sort(byDisplay);
  // You first, then everyone by the name on screen.
  const visiblePlayers = allPlayers.filter(n => !isHidden(n, config))
    .sort((a, b) => (isViewer(b, config) - isViewer(a, config)) || byDisplay(a, b));
  const viewerSet = Boolean(config?.viewer) && allPlayers.includes(config.viewer);
  // Ticks only count while the player is still on the list.
  const selected = visiblePlayers.filter(n => selection.has(n));

  // Count sessions + hands per canonical player
  function playerStats(canonicalName) {
    let sessionCount = 0;
    let handCount = 0;
    const aliases = new Set([canonicalName, ...getAliasesFor(canonicalName, config)]);
    for (const s of sessions) {
      const found = (s.playerNames || []).some(n => {
        const resolved = config?.aliases?.[n] || n;
        return resolved === canonicalName || aliases.has(n);
      });
      if (found) {
        sessionCount++;
        // Sum hands for this player in this session
        for (const rawName of s.playerNames || []) {
          const resolved = config?.aliases?.[rawName] || rawName;
          if (resolved === canonicalName && s.stats?.players?.[rawName]) {
            handCount += s.stats.players[rawName].handsDealt || 0;
          }
        }
      }
    }
    return { sessionCount, handCount };
  }

  function setViewerPlayer(name) {
    focusNext.current = (root) => menuOf(rowOf(root, name)); // the inline "This is me" buttons go once you are chosen
    onConfigChange({ ...config, viewer: name });
  }

  // Hiding the player marked as "you" also clears that mark (a hidden player is
  // in no view, so "your results" would have nothing to show). `restoreMe` puts
  // the mark back when that hide is undone.
  function setHidden(name, hide, restoreMe = false) {
    const { config: current, onConfigChange: change } = latest.current;
    const hidden = (current?.hidden || []).filter(n => n !== name);
    if (hide) hidden.push(name);
    let viewer = current?.viewer ?? null;
    if (hidden.includes(viewer)) viewer = null;
    else if (restoreMe && !viewer) viewer = name;
    change({ ...current, hidden, viewer });
  }

  function hide(name) {
    const wasMe = isViewer(name, config);
    const at = visiblePlayers.indexOf(name);
    // The row is about to go: carry on from the row that takes its place, or
    // from this player's entry under "Hidden players" if nobody is left.
    focusNext.current = (root) => {
      const rows = root.querySelectorAll('.players-row');
      return menuOf(rows[Math.min(at, rows.length - 1)])
        || [...root.querySelectorAll('.players-hidden > li')].find(li => li.dataset.player === name)?.querySelector('button');
    };
    setSelection(prev => { const next = new Set(prev); next.delete(name); return next; });
    setHidden(name, true);
    notify({
      tone: 'info',
      text: `${displayOf(name)} is hidden from every view.`,
      action: { label: 'Undo', onClick: () => show(name, wasMe) },
    });
  }

  // Back on the list (from "Hidden players" or a notice's Undo): go to their row.
  function show(name, restoreMe = false) {
    focusNext.current = (root) => menuOf(rowOf(root, name));
    setHidden(name, false, restoreMe);
  }

  function askHide(name) {
    if (isViewer(name, config)) setHidingMe(true);
    else hide(name);
  }

  function toggleSelect(name) {
    setSelection(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function confirmMerge(keepName) {
    const canonical = keepName.trim();
    if (!canonical || selected.length < 2) return;
    const aliases = { ...(config?.aliases || {}) };

    // All selected names that aren't the canonical name become aliases
    for (const name of selected) {
      if (name !== canonical) {
        aliases[name] = canonical;
        // Also remap any existing aliases that pointed to merged names
        for (const [raw, target] of Object.entries(aliases)) {
          if (target === name) aliases[raw] = canonical;
        }
      }
    }

    // Update viewer if it was one of the merged names
    let viewer = config?.viewer;
    if (selected.includes(viewer) && viewer !== canonical) {
      viewer = canonical;
    }

    const others = selected.filter(n => n !== canonical).map(displayOf);
    focusNext.current = (root) => menuOf(rowOf(root, canonical)); // the Merge button goes with the selection
    onConfigChange({ ...config, aliases, viewer });
    setMerging(false);
    setSelection(new Set());
    notify({ tone: 'good', text: `Merged ${others.join(', ')} into ${resolveDisplayName(canonical, config)}.` });
  }

  function clearSelection() {
    const first = selected[0];
    focusNext.current = (root) => rowOf(root, first)?.querySelector('.checkbox'); // Clear goes with the selection
    setSelection(new Set());
  }

  function unmergeName(rawAlias, owner) {
    const aliases = { ...(config?.aliases || {}) };
    delete aliases[rawAlias];
    // The chip goes: stay on the same player — their next alias, else their menu.
    focusNext.current = (root) => {
      const row = rowOf(root, owner);
      return row?.querySelector('.players-alias > .btn') || menuOf(row);
    };
    onConfigChange({ ...config, aliases });
    notify({ tone: 'info', text: `${rawAlias} is a separate player again.` });
  }

  function startRename(canonicalName) {
    setRenaming(canonicalName);
    setRenameValue(displayOf(canonicalName));
    setRenameError(null);
  }

  function stopRename() {
    refocus.current = renaming;
    setRenaming(null);
    setRenameValue('');
    setRenameError(null);
  }

  function confirmRename() {
    const newName = renameValue.trim();
    if (!renaming || !newName) return;
    // Two players shown under one name would be folded into a single row of
    // stats, losing one of them. Merging is the way to say they are one person.
    if (allPlayers.some(other => other !== renaming && displayOf(other) === newName)) {
      setRenameError(`Another player is already called ${newName}. To combine them, tick both and merge.`);
      return;
    }
    const renames = { ...(config?.renames || {}) };
    if (newName === renaming) {
      // Revert to original — remove any rename
      delete renames[renaming];
    } else {
      renames[renaming] = newName;
    }
    onConfigChange({ ...config, renames }); // "you" follows the canonical name, so it is unaffected
    stopRename();
  }

  if (!sessions.length || !allPlayers.length) {
    return embedded ? null : (
      <div className="empty-state">
        <Icon name="users" />
        <div className="empty-title">No players yet</div>
        <div className="empty-body">Players appear here once you add a session.</div>
      </div>
    );
  }

  const me = viewerSet ? config.viewer : null;

  return (
    <div className="players" ref={rootRef}>
      {!embedded && (
        <div className="section-head players-heading">
          <h2 className="section-heading">Players</h2>
        </div>
      )}

      <div className="players-main">
        {!viewerSet && (
          <div className="banner banner-info">
            <Icon name="user" />
            <div className="banner-body">
              <div className="banner-title">Tell the app which player is you</div>
              Your own results and the coaching report need it. Choose “This is me” on your name.
            </div>
          </div>
        )}

        <div className="panel panel-flush">
          <div className="panel-head players-head" aria-live="polite">
            {selected.length === 0 ? (
              <p className="panel-sub">Same person under two names? Tick both, then merge them.</p>
            ) : (
              <>
                <p className="players-head-count">
                  <Icon name="merge" />
                  <b>{selected.length === 1 ? '1 player selected.' : `${selected.length} players selected.`}</b>{' '}
                  {selected.length === 1 ? 'Tick another name to merge them.' : 'Merging counts them as one person in every session.'}
                </p>
                <span className="players-head-actions">
                  <button type="button" className="btn btn-sm btn-ghost" onClick={clearSelection}>Clear</button>
                  <button type="button" className="btn btn-sm" disabled={selected.length < 2} onClick={() => setMerging(true)}>
                    <Icon name="merge" />Merge
                  </button>
                </span>
              </>
            )}
          </div>

          <ul className="list players-list">
            {visiblePlayers.map(name => {
              const isMe = name === me;
              const aliases = getAliasesFor(name, config);
              const stats = playerStats(name);
              const displayName = displayOf(name);
              const isRenaming = renaming === name;
              const ticked = selection.has(name);

              return (
                <li key={name} data-player={name} className={ticked ? 'list-row players-row is-selected' : 'list-row players-row'}>
                  <input
                    type="checkbox"
                    className="checkbox"
                    aria-label={`Select ${displayName} to merge`}
                    checked={ticked}
                    onChange={() => toggleSelect(name)}
                  />
                  <Avatar name={displayName} decorative />

                  <div className="list-main">
                    {isRenaming ? (
                      <form className="players-rename" onSubmit={e => { e.preventDefault(); confirmRename(); }}>
                        <input
                          className="input input-sm"
                          type="text"
                          aria-label={`New name for ${displayName}`}
                          aria-invalid={renameError ? true : undefined}
                          aria-describedby={renameError ? renameErrorId : undefined}
                          value={renameValue}
                          onChange={e => { setRenameValue(e.target.value); setRenameError(null); }}
                          onKeyDown={e => { if (e.key === 'Escape') stopRename(); }}
                          onFocus={e => e.target.select()}
                          autoFocus
                        />
                        <button type="submit" className="btn btn-sm" disabled={!renameValue.trim()}>Save</button>
                        <button type="button" className="btn btn-sm btn-ghost" onClick={stopRename}>Cancel</button>
                        {renameError && <p className="players-rename-error" id={renameErrorId} role="alert">{renameError}</p>}
                      </form>
                    ) : (
                      <div className="list-title players-name">
                        <span className="truncate" title={displayName}>{displayName}</span>
                        {isMe && <span className="badge badge-accent">You</span>}
                      </div>
                    )}
                    <div className="list-meta num">
                      <span>{plural(stats.sessionCount, 'session')}</span>
                      <span>{plural(stats.handCount, 'hand')}</span>
                      {displayName !== name && <span>In the logs as {name}</span>}
                    </div>
                    {aliases.length > 0 && (
                      <div className="players-aliases">
                        <span className="t-caption">Also played as</span>
                        {aliases.map(alias => (
                          <span key={alias} className="players-alias">
                            {alias}
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon btn-sm"
                              aria-label={`Separate ${alias} from ${displayName}`}
                              data-tip="Separate"
                              onClick={() => unmergeName(alias, name)}
                            >
                              <Icon name="x" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="list-end players-actions">
                    {!viewerSet && (
                      <button type="button" className="btn btn-sm only-wide" onClick={() => setViewerPlayer(name)}>
                        This is me
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label={`Rename ${displayName}`}
                      data-tip="Rename"
                      ref={el => { if (el) renameButtons.current.set(name, el); else renameButtons.current.delete(name); }}
                      onClick={() => startRename(name)}
                    >
                      <Icon name="pencil" />
                    </button>
                    <Menu label={`More for ${displayName}`} trigger={<Icon name="more" />} align="end">
                      {!isMe && (
                        <button type="button" className="menu-item" role="menuitem" onClick={() => setViewerPlayer(name)}>
                          <Icon name="star" />This is me
                        </button>
                      )}
                      <button type="button" className="menu-item" role="menuitem" onClick={() => askHide(name)}>
                        <Icon name="eye-off" />Hide player
                      </button>
                    </Menu>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="players-side">
        <section className="panel">
          <div className="field">
            <label className="field-label" htmlFor={chipFieldId}>Chips per dollar</label>
            <input
              id={chipFieldId}
              className="input num players-chip-input"
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              placeholder="e.g. 100"
              value={config?.chipsPerDollar ?? ''}
              onChange={e => onConfigChange({ ...config, chipsPerDollar: e.target.value ? +e.target.value : null })}
            />
            <span className="field-hint">
              Shows dollar amounts next to chip results. Leave it empty to show chips only.
            </span>
          </div>
        </section>

        <section className="panel" aria-labelledby={hiddenHeadingId}>
          <h2 className="panel-title" id={hiddenHeadingId}>Hidden players</h2>
          {hiddenPlayers.length === 0 ? (
            <p className="empty-inline">
              Nobody is hidden. Hiding a player from their menu takes them out of every view. Their hands stay in the data, and you can show them again here.
            </p>
          ) : (
            <>
              <p className="panel-sub">Out of every view. Their hands stay in the data, so showing them again brings everything back.</p>
              <ul className="players-hidden">
                {hiddenPlayers.map(name => (
                  <li key={name} data-player={name}>
                    <PlayerLabel name={displayOf(name)} />
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`Show ${displayOf(name)} again`}
                      onClick={() => show(name)}
                    >
                      <Icon name="eye" />Show
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      {merging && selected.length >= 2 && (
        <MergeDialog
          players={selected.map(canonical => ({ canonical, name: displayOf(canonical) }))}
          onMerge={confirmMerge}
          onCancel={() => setMerging(false)}
        />
      )}

      {hidingMe && me && (
        <ConfirmDialog
          title={`Hide ${displayOf(me)}?`}
          confirmLabel="Hide and clear"
          onConfirm={() => { setHidingMe(false); hide(me); }}
          onCancel={() => setHidingMe(false)}
        >
          <p>
            {displayOf(me)} is the player marked as you. Hiding them takes them out of every view and clears that
            mark, so your results and coaching report go away.
          </p>
          <p>Nothing is deleted. You can show them again under Hidden players.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
