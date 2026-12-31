import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { playActionSound } from '../sounds.js';
import { buildReplayFrames } from '../replayEngine.js';
import { bestHand } from '../handEval.js';
import { getPref, setPref } from '../uiPrefs.js';
import { fmtChips, fmtNet, netClass, plural } from '../format.js';
import { Icon, Modal, Segmented } from './ui.jsx';
import { ActionLog, ActionVerb } from './cardUI.jsx';
import ReplayTable from './ReplayTable.jsx';
import { plainHandName, settleLabel, settleStart } from '../handLog.js';

// The hand replayer: a hand played back one action at a time on a table, with
// the whole action log beside it (under it, in a drawer, on a phone).
//
//   log         the hand's action log (handActionLogs entry)
//   hand        the hand-history entry: num, net, …
//   heroName    whose seat sits at the bottom, cards face up from the start
//   heroCards   [c1, c2] for the hero, or null
//   context     optional one-line string under the title (the session's date)
//   onClose     called for Esc, the close button and a press outside
//
// Keys: ← → step · Space play / pause · Home / End first / last step · M mute;
// ↑ ↓ walk the action log while focus is in it. Esc belongs to <Modal>. Sound is
// on by default; mute and speed are remembered.

const SPEEDS = [1, 1.5, 2];
const SPEED_OPTIONS = SPEEDS.map(s => ({ value: s, label: `${s}×` }));
const BASE_DELAY_MS = 1100;
const STREET_LABEL = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown', result: 'Result' };

export default function HandReplayer({ log, hand, heroName, heroCards, context = null, onClose }) {
  const { frames, meta } = useMemo(() => buildReplayFrames(log, heroName, heroCards), [log, heroName, heroCards]);
  const last = frames.length - 1;

  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(() => {
    const saved = getPref('replay.speed', 1);
    return SPEEDS.includes(saved) ? saved : 1;
  });
  const [muted, setMuted] = useState(() => getPref('replay.muted', false) === true);
  const [logOpen, setLogOpen] = useState(false);
  const mutedRef = useRef(muted);
  const rootRef = useRef(null);
  const logRef = useRef(null);

  // The hand's shape: the streets as jump targets. A street is the engine's
  // street until the hand is being settled (see settleStart): an all-in shown on
  // the flop is still the flop while the turn and river run out.
  const shape = useMemo(() => {
    const settleAt = settleStart(log);
    const closingName = settleLabel(log);
    const streetOf = (k) => (settleAt >= 0 && k >= settleAt ? closingName : frames[k].street);
    const streets = [];
    frames.forEach((_, k) => {
      const key = streetOf(k);
      if (!streets.length || streets[streets.length - 1].key !== key) streets.push({ key, start: k });
    });
    return { settleAt, streetOf, streets };
  }, [frames, log]);

  const at = Math.min(Math.max(i, 0), Math.max(last, 0));

  const go = useCallback((k) => { setPlaying(false); setI(Math.min(Math.max(k, 0), Math.max(last, 0))); }, [last]);
  const step = useCallback((d) => { setPlaying(false); setI(x => Math.min(Math.max(x + d, 0), Math.max(last, 0))); }, [last]);
  const togglePlay = useCallback(() => {
    if (at >= last) { setI(0); setPlaying(true); } // at the end, Play starts over
    else setPlaying(p => !p);
  }, [at, last]);
  const toggleMute = useCallback(() => {
    setMuted(m => {
      const next = !m;
      mutedRef.current = next;
      setPref('replay.muted', next);
      return next;
    });
  }, []);
  const changeSpeed = (s) => { setSpeed(s); setPref('replay.speed', s); };

  // Autoplay: advance one action per tick, stop on the last.
  useEffect(() => {
    if (!playing) return undefined;
    if (at >= last) { setPlaying(false); return undefined; }
    const t = setTimeout(() => setI(x => Math.min(x + 1, last)), BASE_DELAY_MS / speed);
    return () => clearTimeout(t);
  }, [playing, at, last, speed]);

  // One sound per action shown, unless muted.
  useEffect(() => {
    if (mutedRef.current) return;
    const ev = frames[at]?.ev;
    if (ev) playActionSound(ev.action);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);

  // Keyboard. Escape is Modal's; a focused control keeps its own keys (Space on
  // a button presses that button, arrows on the scrubber move the scrubber).
  useEffect(() => {
    function onKey(e) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const dialog = rootRef.current?.closest('[role="dialog"]');
      const target = e.target;
      if (dialog && target instanceof Node && target !== document.body && !dialog.contains(target)) return;
      const tag = target?.tagName;
      const onScrubber = tag === 'INPUT' && target.type === 'range';
      const onControl = tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
      const inLog = target instanceof Node && !!logRef.current?.contains(target);
      if (e.key === 'ArrowLeft' && !onScrubber) { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight' && !onScrubber) { e.preventDefault(); step(1); }
      else if (e.key === 'Home' && !onScrubber) { e.preventDefault(); go(0); }
      else if (e.key === 'End' && !onScrubber) { e.preventDefault(); go(last); }
      else if (e.key === 'ArrowUp' && inLog) { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowDown' && inLog) { e.preventDefault(); step(1); }
      else if (e.key === ' ' && (!onControl || onScrubber)) { e.preventDefault(); togglePlay(); }
      else if ((e.key === 'm' || e.key === 'M') && !(tag === 'INPUT' && !onScrubber)) { e.preventDefault(); toggleMute(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, go, last, togglePlay, toggleMute]);

  // Keep the current row in view inside the log pane, without moving anything
  // else — and if focus is in the log, move it along with the current row.
  useEffect(() => {
    const box = logRef.current;
    const row = box?.querySelector('.is-current');
    if (!box || !row) return;
    if (box.contains(document.activeElement) && document.activeElement !== row) row.focus({ preventScroll: true });
    if (box.scrollHeight <= box.clientHeight) return;
    const b = box.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (r.top < b.top + 28) box.scrollTop -= b.top + 28 - r.top;
    else if (r.bottom > b.bottom - 8) box.scrollTop += r.bottom - (b.bottom - 8);
  }, [at]);

  if (!frames.length) return null;

  const f = frames[at];
  const closing = shape.settleAt >= 0 && at >= shape.settleAt;
  const street = shape.streetOf(at);
  const atStart = at <= 0;
  const atEnd = at >= last;

  // Up to this step: chips collected (one entry per winner, side pots summed)
  // and who has turned their cards over.
  const winners = new Map();
  const revealed = new Set();
  for (let k = 0; k <= at; k++) {
    const ev = frames[k].ev;
    if (ev.action === 'collect') winners.set(ev.player, (winners.get(ev.player) || 0) + (ev.amount || 0));
    else if (ev.action === 'show') revealed.add(ev.player);
  }
  // What each known hand makes on the board as it stands now — never on cards
  // that are still to come.
  const handNames = new Map();
  if (f.board.length >= 3) {
    for (const p of f.players) {
      if (p.cards?.length !== 2) continue;
      const made = bestHand(p.cards, f.board);
      if (made?.name) handNames.set(p.name, plainHandName(made.name));
    }
  }

  const seatCount = f.players.length;
  const subtitle = (
    <span className="list-meta replay-meta">
      {context && <span>{context}</span>}
      <span>{plural(seatCount, 'player')}</span>
      {meta?.bbSize > 0 && <span>Big blind {fmtChips(meta.bbSize)}</span>}
      {heroName && typeof hand?.net === 'number' && <span className={`num ${netClass(hand.net)}`}>{heroName} {fmtNet(hand.net)}</span>}
    </span>
  );

  return (
    <Modal title={hand?.num != null ? `Hand #${hand.num}` : 'Hand replay'} subtitle={subtitle} size="xl" className="replay-modal" onClose={onClose}>
      <div className="replay" ref={rootRef}>
        <div className="replay-main">
          <ReplayTable frame={f} meta={meta} closing={closing} winners={winners} handNames={handNames} revealed={revealed} />

          <p className="replay-caption" aria-live="polite">
            <span className="badge">{STREET_LABEL[street] || street}</span>
            <span><strong>{f.ev.player}</strong> <ActionVerb ev={f.ev} /></span>
          </p>

          <div className="replay-seek">
            <div className="replay-streets" role="group" aria-label="Jump to a street">
              {shape.streets.map(s => (
                <button key={s.key} type="button" className="chip" aria-pressed={s.key === street} onClick={() => go(s.start)}>
                  {STREET_LABEL[s.key] || s.key}
                </button>
              ))}
            </div>
            <div className="replay-scrub">
              <input
                type="range"
                className="replay-range"
                min={0}
                max={Math.max(last, 0)}
                step={1}
                value={at}
                aria-label="Step through the hand"
                aria-valuetext={`Step ${at + 1} of ${frames.length}`}
                onChange={e => go(Number(e.target.value))}
              />
              <span className="replay-count num">{at + 1} / {frames.length}</span>
            </div>
          </div>

          <div className="replay-controls">
            <div className="replay-transport">
              <button type="button" className="btn btn-icon" aria-label="Back to the start" data-tip="Start (Home)" aria-disabled={atStart} onClick={() => { if (!atStart) go(0); }}>
                <Icon name="skip-back" />
              </button>
              <button type="button" className="btn btn-icon" aria-label="Previous step" data-tip="Previous (←)" aria-disabled={atStart} onClick={() => { if (!atStart) step(-1); }}>
                <Icon name="chevron-left" />
              </button>
              <button type="button" className="btn replay-play" data-autofocus="" onClick={togglePlay}>
                <Icon name={playing ? 'pause' : atEnd ? 'refresh' : 'play'} />
                {playing ? 'Pause' : atEnd ? 'Play again' : 'Play'}
              </button>
              <button type="button" className="btn btn-icon" aria-label="Next step" data-tip="Next (→)" aria-disabled={atEnd} onClick={() => { if (!atEnd) step(1); }}>
                <Icon name="chevron-right" />
              </button>
            </div>
            <div className="replay-options">
              <Segmented label="Playback speed" size="sm" options={SPEED_OPTIONS} value={speed} onChange={changeSpeed} />
              <button type="button" className={muted ? 'btn btn-sm replay-sound is-muted' : 'btn btn-sm replay-sound'} title={muted ? 'Unmute (M)' : 'Mute (M)'} onClick={toggleMute}>
                <Icon name={muted ? 'volume-off' : 'volume'} />
                {muted ? 'Sound off' : 'Sound on'}
              </button>
            </div>
          </div>
        </div>

        <aside className={`replay-log${logOpen ? ' is-open' : ''}`} aria-label="Action log">
          <div className="replay-log-title t-label">Action log</div>
          <button type="button" className="btn btn-ghost btn-block replay-log-toggle" aria-expanded={logOpen} onClick={() => setLogOpen(o => !o)}>
            Action log<Icon name="chevron-down" className="ico-chev" />
          </button>
          <div className="replay-log-body" ref={logRef}>
            <ActionLog log={log} heroName={heroName} current={at} onSelect={go} />
          </div>
        </aside>
      </div>
    </Modal>
  );
}
