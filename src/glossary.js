// The single source of term definitions. <Term k="vpip"> (src/components/ui.jsx)
// reads one entry; the Glossary dialog in the top bar lists them all, in this
// order. Plain data, no JSX, so component files can import it freely.
//
// Entry shape:
//   key      stable id used in code: <Term k="vpip">
//   term     the label as it appears in the UI ("VPIP", "W$SD")
//   full     what the abbreviation stands for (optional)
//   desc     the definition
//   scale    how the number is derived or read (optional; shown under the definition)
//   radar    how the value maps onto the style radar's 0–100 axis (optional;
//            shown by <Term radar> and in the full glossary)
//   aliases  other spellings lookupTerm() accepts (optional)
//   group    section of the full glossary: 'stats' | 'styles' | 'advanced' | 'hands'
//
// Wording is consolidated, unchanged, from the three places it used to live:
// the dashboard's glossary wall, the radar chart's axis notes (PlayerDetail)
// and the Advanced Stats tiles. Where two of them defined the same term, the
// fuller definition was kept. The notable-hand terms say what the analyser
// (src/stats.js) actually counts.

export const GLOSSARY_GROUPS = [
  { id: 'stats', label: 'Core stats' },
  { id: 'styles', label: 'Playing styles' },
  { id: 'advanced', label: 'Advanced stats' },
  { id: 'hands', label: 'Notable hands' },
];

export const GLOSSARY = [
  // ── Core stats ──────────────────────────────────────────────────────────────
  {
    key: 'vpip', group: 'stats',
    term: 'VPIP', full: 'Voluntarily Put $ In Pot',
    desc: '% of hands where a player called or raised preflop. Blinds excluded. High = loose range.',
    radar: 'Direct %. 50% VPIP → 50 on chart.',
  },
  {
    key: 'pfr', group: 'stats',
    term: 'PFR', full: 'Preflop Raise %',
    desc: '% of hands with a preflop raise. Always ≤ VPIP. High = aggressive preflop player.',
    radar: 'Direct %. 30% PFR → 30 on chart.',
  },
  {
    key: 'af', group: 'stats', aliases: ['Aggression', 'Aggression Factor'],
    term: 'AF', full: 'Aggression Factor',
    desc: '(Bets + Raises) ÷ Calls post-flop. >2 = aggressive, 1–2 = balanced, <1 = passive.',
    radar: 'AF × 20, capped at 100. An AF of 5 fills the axis.',
  },
  {
    key: 'winRate', group: 'stats', aliases: ['Win', 'Win %', 'Win Rate'],
    term: 'Win%', full: 'Win Rate',
    desc: '% of dealt hands where the player collected the pot.',
    radar: 'Direct %. 40% win rate → 40 on chart.',
  },
  {
    key: 'foldPct', group: 'stats', aliases: ['Fold', 'Fold %', 'Preflop Fold', 'preflopFoldPct'],
    term: 'Fold%', full: 'Preflop Fold %',
    desc: '% of hands folded before seeing the flop.',
  },
  {
    key: 'netChips', group: 'stats', aliases: ['Net'],
    term: 'Net Chips', full: 'Net Profit/Loss',
    desc: 'Cash-out minus total buy-ins across all sessions loaded.',
  },
  {
    key: 'luck', group: 'stats', aliases: ['Luckiness', 'Luck'],
    term: 'Luck', full: 'Luckiness Proxy',
    desc: "% of a player's observed hands that were premium (AA/KK/QQ/JJ/AK). Measures how often they have been dealt strong cards.",
    radar: '% × 2, capped at 100. 50% premium rate fills the axis.',
  },
  {
    key: 'tightness', group: 'stats',
    term: 'Tightness',
    desc: 'Inverse of VPIP — how selectively a player plays hands. High score = tight range, low score = loose.',
    scale: '100 − VPIP. A 20% VPIP player scores 80.',
  },

  // ── Playing styles ──────────────────────────────────────────────────────────
  {
    key: 'tight', group: 'styles',
    term: 'Tight', full: 'Tight (VPIP < 20%)',
    desc: 'Plays only strong hands, folds most hands preflop.',
  },
  {
    key: 'semi', group: 'styles', aliases: ['Semi-Loose'],
    term: 'Semi', full: 'Semi-Loose (VPIP 20–50%)',
    desc: 'Plays a moderate range, in between tight and loose.',
  },
  {
    key: 'loose', group: 'styles',
    term: 'Loose', full: 'Loose (VPIP > 50%)',
    desc: 'Plays the majority of dealt hands preflop.',
  },
  {
    key: 'passive', group: 'styles',
    term: 'Passive', full: 'Passive (AF < 1)',
    desc: 'Prefers calling over betting/raising. Check-call tendency.',
  },
  {
    key: 'aggressive', group: 'styles', aliases: ['Agg'],
    term: 'Agg', full: 'Aggressive (AF > 2)',
    desc: 'Frequently bets and raises, putting pressure on opponents.',
  },

  // ── Advanced stats ──────────────────────────────────────────────────────────
  // The tiles only ever carried a two- or three-word caption (kept as `full`);
  // `desc` spells out what the analyser counts (src/stats.js).
  {
    key: 'bb100', group: 'advanced', aliases: ['bb/100', 'bb per 100'],
    term: 'bb / 100', full: 'Win rate',
    desc: 'Net chips won or lost per 100 hands dealt, measured in big blinds.',
    scale: 'Uses the big blind size the player was dealt in most often.',
  },
  {
    key: 'wtsd', group: 'advanced',
    term: 'WTSD', full: 'Went to showdown',
    desc: '% of the hands where the player saw a flop that they took all the way to showdown.',
  },
  {
    key: 'wsd', group: 'advanced', aliases: ['W$SD', 'WSD'],
    term: 'W$SD', full: 'Won at showdown',
    desc: '% of the hands the player took to showdown that they won.',
  },
  {
    key: 'threeBet', group: 'advanced', aliases: ['3-Bet', '3bet'],
    term: '3-Bet', full: 'Preflop re-raise',
    desc: '% of the times the player faced a single preflop raise and re-raised it.',
  },
  {
    key: 'cbet', group: 'advanced', aliases: ['C-Bet', 'Continuation bet'],
    term: 'C-Bet', full: 'Flop, as aggressor',
    desc: '% of the flops where the player, as the last preflop raiser, made the first bet (a continuation bet).',
  },

  // ── Notable hands ───────────────────────────────────────────────────────────
  // What stats.js records at a showdown where both players' cards are known.
  // "Two pair or better" and "three of a kind or better" are its thresholds.
  {
    key: 'badBeat', group: 'hands', aliases: ['Bad beats'],
    term: 'Bad beat',
    desc: 'A showdown lost while holding two pair or better.',
  },
  {
    key: 'suckOut', group: 'hands', aliases: ['Suck-outs', 'Suckout', 'Suckouts'],
    term: 'Suck-out',
    desc: 'A showdown won against an opponent who held two pair or better.',
    scale: 'Counted once per opponent beaten, so one hand can count more than once.',
  },
  {
    key: 'cooler', group: 'hands', aliases: ['Coolers'],
    term: 'Cooler',
    desc: 'A showdown between two strong hands: the loser held two pair or better and the winner three of a kind or better.',
    scale: 'Counted for both players, whoever won.',
  },
];

// Lookup is forgiving about case, spacing and punctuation, so "W$SD", "wsd",
// "Win Rate" and "win%" all land on their entries.
const normalise = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

const INDEX = new Map();
for (const entry of GLOSSARY) {
  // Later spellings never displace an earlier entry's own key or term.
  for (const name of [entry.key, entry.term, ...(entry.aliases || [])]) {
    const id = normalise(name);
    if (id && !INDEX.has(id)) INDEX.set(id, entry);
  }
}

// The glossary entry for a key, term or alias — or null when there isn't one.
export function lookupTerm(k) {
  if (k == null) return null;
  return INDEX.get(normalise(k)) || null;
}
