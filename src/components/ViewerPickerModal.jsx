import { useState } from 'react';
import { fmtDateLong } from '../format.js';
import { Icon, Modal, Avatar } from './ui.jsx';

// Shown after a log is added when the app cannot tell whose log it is. PokerNow
// records hole cards ("Your hand is …") only for whoever downloaded the log, so
// the user picks that player and the cards land on the right person.
//
// Props (from the shell, one modal per waiting file)
//   fileName      the stored session name (poker-MM-DD-YYYY) — a fallback title
//   gameDate      "YYYY-MM-DD" → the title shown
//   sourceName    the file as it was called on disk
//   playerNames   everyone named in the log
//   position      where this file stands among the ones its batch has to ask
//   total         about, for "File 2 of 3". The numbering is fixed when the
//                 batch is staged: files an earlier answer settles drop out
//                 without the rest being renumbered
//   canRemember   false when a "this is me" player is already configured
//   onConfirm(name, { remember })   onCancel()   (skips this file)
// (The shell also passes `remaining`, the queue length across batches; unused here.)

export default function ViewerPickerModal({
  fileName, gameDate, sourceName, playerNames, onConfirm, onCancel,
  position = 1, total = 1, canRemember = true,
}) {
  const [selected, setSelected] = useState(null); // nobody preselected: a wrong guess puts the cards on the wrong player
  const [remember, setRemember] = useState(true);

  const dated = fmtDateLong(gameDate);
  const title = dated === '—' ? (fileName || sourceName || 'This log') : dated;
  const fileLine = (
    <div className="well picker-file">
      <Icon name="file" />
      <span className="picker-file-name">
        <b>{title}</b>
        {sourceName && <span className="t-caption truncate" title={sourceName}>{sourceName}</span>}
      </span>
      {total > 1 && <span className="muted nowrap num">File {position} of {total}</span>}
    </div>
  );

  if (playerNames.length === 0) {
    return (
      <Modal
        title="This doesn’t look like a PokerNow log"
        size="sm"
        onClose={onCancel}
        closeOnBackdrop={false}
        footer={<button type="button" className="btn btn-primary" onClick={onCancel}>Skip this file</button>}
      >
        <div className="stack">
          {fileLine}
          <p className="muted">No player names were found in it. Use the full log that PokerNow downloads as a CSV file.</p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title="Which player are you?"
      size="sm"
      onClose={onCancel}
      closeOnBackdrop={false}
      footer={(
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>Skip this file</button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!selected}
            onClick={() => onConfirm(selected, { remember: canRemember && remember })}
          >
            Continue
          </button>
        </>
      )}
    >
      <div className="stack">
        <p className="muted">
          PokerNow records hole cards only for whoever downloaded the log. Choose that player so the cards land on the right person.
        </p>
        {fileLine}
        <div className="cluster picker-names" role="group" aria-label="Players in this log">
          {playerNames.map(name => (
            <button
              key={name}
              type="button"
              className="chip"
              aria-pressed={selected === name}
              onClick={() => setSelected(name)}
            >
              <Avatar name={name} size="xs" decorative />
              {name}
              {/* not colour alone: the chosen name also carries a tick */}
              {selected === name && <Icon name="check" />}
            </button>
          ))}
        </div>
        {canRemember && (
          <label className="check-row">
            <input type="checkbox" className="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
            This is me — remember for future uploads
          </label>
        )}
      </div>
    </Modal>
  );
}
