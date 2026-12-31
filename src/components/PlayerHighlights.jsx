import { BigPotCard, HoleCards } from './cardUI.jsx';
import { Icon, PlayerLabel, Segmented } from './ui.jsx';
import { fmtChips, fmtDateShort, overtakenStreet, plural } from '../format.js';
import { chipsLost, distinctHands, plainCase, takeHome } from '../playerHands.js';

// The Highlights section of the player view: the hands worth retelling. One
// switch picks the kind, one story card (BigPotCard) tells each of them, and no
// list shows more than five until asked.

const TOP = 5;

// Empty-state lines. The viewer gets the house humour; everyone else a plain fact.
const NO_BAD_BEATS = [
  'The poker gods smile upon you… for now.',
  'Either you run perfect or the real pain is still coming.',
  'But variance always collects what it’s owed.',
  'The river has a long memory.',
  'In poker, there’s no such thing as a free lunch.',
];
const NO_SUCK_OUTS = [
  'Your wins have been earned honestly.',
  'Pure skill, or just always ahead?',
  'Either you’re always ahead, or always behind.',
  'You haven’t stolen any pots from someone who deserved them.',
];
const pick = (list, name) => list[(name.charCodeAt(0) || 0) % list.length];

// BigPotCard prints the session date itself, without a year. When the hands on
// screen span more than one calendar year, its date is switched off (isMerged
// false) and this one, with the year, goes at the end of the card's detail line.
export function StoryDate({ date }) {
  return <span className="hl-extra hl-when">{fmtDateShort(date, { year: true })}</span>;
}

// What a hand was worth to the player, in words and chips. `result` is
// 'won' | 'lost' | 'split'; left out, it is read off the hand.
export function HandAmount({ h, result, withPot = false }) {
  const r = result || (h.isSplit ? 'split' : h.won ? 'won' : 'lost');
  const [tone, verb, value, note] = r === 'split'
    ? ['hl-amount-split', 'Took', takeHome(h), `of ${fmtChips(h.potSize)}`]
    : r === 'won'
      ? ['pos', 'Won', takeHome(h), null]
      : ['neg', 'Lost', chipsLost(h), withPot ? `pot ${fmtChips(h.potSize)}` : null];
  return (
    <span className={`hl-amount ${tone}`}>
      {verb} <span className="num">{fmtChips(value)}</span>
      {note && <span className="hl-amount-note num">{note}</span>}
    </span>
  );
}

// The opponent line of a story card: who, what they held, and how the hand turned.
export function Versus({ verb, name, cards, handName, verdict }) {
  return (
    <>
      <span className="hl-versus">
        <span>{verb}</span>
        <PlayerLabel name={name} dot />
        <HoleCards cards={cards} size="sm" />
        {handName && <span className="hl-versus-hand">{plainCase(handName)}</span>}
      </span>
      {verdict && <span className="hl-verdict">{verdict}</span>}
    </>
  );
}

const versusOf = (verb, e, verdict) => (
  <Versus verb={verb} name={e.oppName} cards={[e.oppC1, e.oppC2]} handName={e.oppHandName} verdict={verdict} />
);

function beatVerdict(aheadOn) {
  if (!aheadOn) return null; // recorded before street-by-street leads were tracked
  if (!aheadOn.length) return 'Never ahead after the flop: closer to a cooler than a bad beat.';
  const lostOn = overtakenStreet(aheadOn);
  return `Ahead on the ${aheadOn.join(' and ')}${lostOn ? `, beaten on the ${lostOn}` : ''}.`;
}

function suckOutVerdict(behindOn) {
  if (!behindOn?.length) return null;
  const gotThere = overtakenStreet(behindOn);
  return `Behind on the ${behindOn.join(' and ')}${gotThere ? `, got there on the ${gotThere}` : ''}.`;
}

// A capped list of story cards with its own heading.
function StoryList({ id, title, sub, lead, items, empty, showAll, onShowAll, renderCard, className }) {
  const shown = showAll ? items : items.slice(0, TOP);
  return (
    <section className={`hl-list${className ? ` ${className}` : ''}`} aria-labelledby={`${id}-title`}>
      <div className="section-head">
        <div>
          <h3 className="section-heading" id={`${id}-title`}>{title}</h3>
          {sub && <p className="section-sub">{sub}</p>}
        </div>
      </div>
      {items.length > 0 && lead}
      {items.length === 0 ? (
        <p className="empty-inline">{empty}</p>
      ) : (
        <div className="panel panel-flush">
          {shown.map((item, i) => renderCard(item, i))}
          {items.length > TOP && (
            <div className="hl-more">
              <button type="button" className="btn btn-ghost btn-sm" aria-expanded={!!showAll} onClick={onShowAll}>
                {showAll ? `Show top ${TOP}` : `Show all ${fmtChips(items.length)}`}
                <Icon name="chevron-down" className="ico-chev" />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// "37 suck-outs across 25 hands": entries are per opponent, so one hand can
// appear more than once. Say so instead of letting two counts disagree.
function countLine(entries, one, many) {
  const hands = distinctHands(entries);
  const n = plural(entries.length, one, many);
  return hands !== entries.length ? `${n} across ${plural(hands, 'hand')}` : n;
}

export default function PlayerHighlights({ player: p, hands, isMerged = false, isViewer = false, showYear = false, view, onViewChange, getLog, onReplay }) {
  const set = (patch) => onViewChange?.({ ...view, ...patch });
  const kind = view.kind;
  const who = isViewer ? 'you' : p.name;
  const ownDate = isMerged && showYear;   // see StoryDate
  const card = (key, h, { extraDetails, ...props }) => (
    <BigPotCard
      key={key}
      h={h.myHandName ? { ...h, myHandName: plainCase(h.myHandName) } : h}
      isMerged={isMerged && !ownDate}
      expanded={view.expanded === key}
      onToggle={() => set({ expanded: view.expanded === key ? null : key })}
      log={getLog(h)}
      onReplay={() => onReplay(h)}
      extraDetails={ownDate && h.sessionDate ? <>{extraDetails}<StoryDate date={h.sessionDate} /></> : extraDetails}
      {...props}
    />
  );
  const listProps = (id) => ({
    id: `hl-${id}`,
    showAll: !!view.all[id],
    onShowAll: () => set({ all: { ...view.all, [id]: !view.all[id] }, expanded: null }),
  });

  const { wins, losses, splits, badBeats, suckOuts, coolers, premium, premiumRecord } = hands;
  const options = [
    { value: 'pots', label: 'Big pots' },
    { value: 'badbeats', label: <>Bad beats <span className="chip-count">{fmtChips(badBeats.length)}</span></> },
    { value: 'suckouts', label: <>Suck-outs <span className="chip-count">{fmtChips(suckOuts.length)}</span></> },
    { value: 'coolers', label: <>Coolers <span className="chip-count">{fmtChips(coolers.length)}</span></> },
    { value: 'premium', label: <>Premium <span className="chip-count">{fmtChips(premium.length)}</span></> },
  ];

  return (
    <div className="hl">
      <div className="hl-switch">
        <Segmented label="Kind of highlight" options={options} value={kind} onChange={(k) => set({ kind: k, expanded: null })} />
      </div>

      {kind === 'pots' && (
        wins.length + losses.length + splits.length === 0 ? (
          <div className="empty-state">
            <Icon name="chips" />
            <p className="empty-title">No pots won or lost yet</p>
            <p className="empty-body">Big pots show up here once {who} {isViewer ? 'have' : 'has'} played a hand to the end.</p>
          </div>
        ) : (
          <div className="hl-cols">
            <StoryList
              {...listProps('wins')}
              title="Biggest pots won"
              sub={`Top ${Math.min(TOP, wins.length) || TOP} by chips won.`}
              items={wins}
              empty="No pots won yet."
              renderCard={(h, i) => card(`win-${i}`, h, { kind: 'win', rank: i + 1, amountNode: <HandAmount h={h} result="won" /> })}
            />
            <StoryList
              {...listProps('losses')}
              title="Biggest pots lost"
              sub={`Top ${Math.min(TOP, losses.length) || TOP} by chips lost.`}
              items={losses}
              empty="No chips lost in a pot yet."
              renderCard={(h, i) => card(`loss-${i}`, h, {
                kind: 'loss', rank: i + 1, amountNode: <HandAmount h={h} result="lost" withPot />,
                extraDetails: h.winnerHandName && <span className="hl-extra">against {plainCase(h.winnerHandName)}</span>,
              })}
            />
            {splits.length > 0 && (
              <StoryList
                {...listProps('splits')}
                className="hl-wide"
                title="Biggest pots split"
                sub={`Top ${Math.min(TOP, splits.length)} by chips taken home.`}
                items={splits}
                renderCard={(h, i) => card(`split-${i}`, h, {
                  kind: 'split', rank: i + 1, amountNode: <HandAmount h={h} result="split" />,
                  extraDetails: h.splitWith?.length > 0 && <span className="hl-extra">split with {h.splitWith.join(', ')}</span>,
                })}
              />
            )}
          </div>
        )
      )}

      {kind === 'badbeats' && (
        <StoryList
          {...listProps('badbeats')}
          title={countLine(badBeats, 'bad beat')}
          sub="Showdowns lost with two pair or better, the strongest losing hand first."
          items={badBeats}
          empty={isViewer ? `No bad beats on record. ${pick(NO_BAD_BEATS, p.name)}` : `No bad beats on record for ${p.name}.`}
          renderCard={(bb, i) => card(`badbeat-${i}`, bb, {
            kind: 'loss',
            amountNode: <HandAmount h={bb} result="lost" />,
            versus: versusOf('lost to', bb, beatVerdict(bb.aheadOn)),
          })}
        />
      )}

      {kind === 'suckouts' && (
        <StoryList
          {...listProps('suckouts')}
          title={countLine(suckOuts, 'suck-out')}
          sub={`Hands ${who} won after being behind, the strongest beaten hand first.`}
          items={suckOuts}
          empty={isViewer ? `No suck-outs on record. ${pick(NO_SUCK_OUTS, p.name)}` : `No suck-outs on record for ${p.name}.`}
          renderCard={(so, i) => card(`suckout-${i}`, so, {
            kind: 'win',
            amountNode: <HandAmount h={so} result="won" />,
            versus: versusOf('beat', so, suckOutVerdict(so.behindOn)),
          })}
        />
      )}

      {kind === 'coolers' && (
        <StoryList
          {...listProps('coolers')}
          title={countLine(coolers, 'cooler')}
          sub="Both players held strong hands and one had to lose, the strongest pair of hands first."
          items={coolers}
          empty="No coolers detected. No unavoidable collisions yet."
          renderCard={(c, i) => card(`cooler-${i}`, c, {
            kind: c.won ? 'win' : 'loss',
            amountNode: <HandAmount h={c} result={c.won ? 'won' : 'lost'} />,
            versus: versusOf(c.won ? 'beat' : 'lost to', c),
          })}
        />
      )}

      {kind === 'premium' && (
        <StoryList
          {...listProps('premium')}
          title={plural(premium.length, 'premium showdown')}
          sub="AA, KK, QQ and suited AK that were shown down or won the pot."
          lead={(
            <div className="hl-record" role="group" aria-label="Record with each premium hand">
              {Object.entries(premiumRecord).map(([label, rec]) => (
                <span key={label} className="badge hl-record-item">
                  {label}
                  <span className="num"><span className="pos">{rec.wins}W</span>–<span className="neg">{rec.losses}L</span></span>
                </span>
              ))}
            </div>
          )}
          items={premium}
          empty={`No premium hands shown down yet${isViewer ? '' : ` by ${p.name}`}.`}
          renderCard={(h, i) => card(`premium-${i}`, h, {
            kind: h.won ? 'win' : 'loss',
            amountNode: <HandAmount h={h} result={h.won ? 'won' : 'lost'} />,
          })}
        />
      )}

    </div>
  );
}
