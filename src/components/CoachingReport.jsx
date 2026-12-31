import { useState, useMemo, useCallback, useId, useRef } from 'react';
import { classifyHand } from '../parser.js';
import { bestHand } from '../handEval.js';
import { resolveAlias, resolveDisplayName } from '../playerConfig.js';
import { fmtChips, fmtNet, netClass, fmtPct, fmtAF, fmtDateLong, fmtDateShort, plural, spansYears } from '../format.js';
import { plainHandNames } from '../handLog.js';
import { Icon, Term, TabPanel } from './ui.jsx';
import { BigPotCard } from './cardUI.jsx';
import HandReplayer from './HandReplayer.jsx';

// Coaching report rendered for every player in the Deep Dive. Findings
// (VPIP/PFR/AF/W$SD/etc.) work for everyone since they're derived from action
// data. Per-hand action analysis is richer for the viewer (we know hole cards
// on every dealt hand) and limited to showdowns for everyone else.
//
// Heuristics use textbook 6-9 handed cash-game guidance:
//   VPIP 18-28% / PFR 12-22% / VPIP-PFR gap ≤ 5 = standard TAG profile
//   AF 1.5-4 is healthy. <1 = passive, >5 = bluff-heavy.
//   W$SD ≥ 50% suggests good river discipline.
// These are rules of thumb for live home games, not GTO solver output.

const CATEGORY_TRASH = new Set([
  'Speculative / Trash',
  'Weak Ace offsuit',
  'Weak Ace suited',
  'One-Gap Connector',
]);

function categoryFromCards(c1, c2) {
  if (!c1 || !c2) return null;
  return classifyHand(c1, c2);
}

function styleArchetype(p) {
  const tight = p.vpip < 22;
  const loose = p.vpip > 30;
  const passive = p.af !== 99 && p.af < 1.5;
  const aggro   = p.af === 99 || p.af > 2.5;

  if (loose && passive) return {
    name: 'Loose Passive (Calling Station)',
    body: 'You see lots of flops and rarely apply pressure. This is the hardest archetype to win with — you pay off value bets and miss thin value yourself.',
  };
  if (tight && passive) return {
    name: 'Tight Passive (Rock)',
    body: 'You wait for premium hands but don\'t press the advantage when you get them. Opponents fold to your bets so you only get paid when they bluff.',
  };
  if (loose && aggro) return {
    name: 'Loose Aggressive (LAG)',
    body: 'You play many hands and play them fast. High variance but +EV if your hand reading keeps up. Stay disciplined when you get called.',
  };
  if (tight && aggro) return {
    name: 'Tight Aggressive (TAG)',
    body: 'The textbook winning profile — selective preflop, decisive postflop. Watch out for becoming predictable to observant opponents.',
  };
  return {
    name: 'Balanced / Unclassified',
    body: 'Your numbers sit between archetypes. Look at the findings below for the specific levers to pull.',
  };
}

function buildFindings(p) {
  const findings = [];
  const handsDealt = p.handsDealt || 0;

  // ── VPIP ──
  if (handsDealt >= 30) {
    if (p.vpip > 35) {
      findings.push({
        kind: 'leak',
        title: `VPIP ${p.vpip}% — too loose`,
        body: `You're voluntarily entering about ${Math.round(p.vpip)}% of dealt hands. Solid 6-9 handed play sits around 20-25%. Tightening up preflop is usually the single biggest +EV adjustment — fewer marginal entries means fewer "second-best" hands on showdown.`,
      });
    } else if (p.vpip < 14) {
      findings.push({
        kind: 'leak',
        title: `VPIP ${p.vpip}% — too tight`,
        body: 'A range this narrow is exploitable: observant opponents fold every time you raise. Adding suited broadways, suited aces, and pocket pairs from late position pushes you toward a balanced 20% without sacrificing edge.',
      });
    } else if (p.vpip >= 18 && p.vpip <= 28) {
      findings.push({
        kind: 'good',
        title: `VPIP ${p.vpip}% — solid range`,
        body: 'Right in the textbook 18-28% band for tight-aggressive play. You\'re playing the hands worth playing.',
      });
    }
  }

  // ── PFR / limp gap ──
  const gap = +(p.vpip - p.pfr).toFixed(1);
  if (handsDealt >= 30) {
    if (gap > 12) {
      findings.push({
        kind: 'leak',
        title: `Limping ~${Math.round(gap)}% of entries`,
        body: `Your VPIP (${p.vpip}%) is well above your PFR (${p.pfr}%) — that gap is hands you entered without raising. Limping caps your range, lets blinds see free flops, and forfeits the initiative. Raise-or-fold preflop closes this leak.`,
      });
    } else if (gap >= 0 && gap < 5 && p.vpip >= 15) {
      findings.push({
        kind: 'good',
        title: `PFR-VPIP gap ${gap}% — raising your range`,
        body: 'Almost every hand you play is raised first in, which is exactly right. You take initiative preflop and define your range before the flop.',
      });
    }
  }

  // ── PFR magnitude ──
  if (handsDealt >= 30) {
    if (p.pfr < 6) {
      findings.push({
        kind: 'leak',
        title: `PFR ${p.pfr}% — passive preflop`,
        body: 'A PFR this low telegraphs only premium holdings. Open-raising more from late position (suited broadways, pocket pairs, suited connectors) wins more pots uncontested and balances your range.',
      });
    } else if (p.pfr > 32) {
      findings.push({
        kind: 'leak',
        title: `PFR ${p.pfr}% — opening too wide`,
        body: 'Many open-raises with marginal holdings. Solid opponents will 3-bet you wide and put you in tough spots out of position. Tighten early-position opens.',
      });
    }
  }

  // ── Aggression Factor ──
  if (handsDealt >= 30 && p.totalCalls + p.totalBetsRaises >= 20) {
    if (p.af !== 99 && p.af < 1) {
      findings.push({
        kind: 'leak',
        title: `AF ${p.af} — too passive postflop`,
        body: 'You\'re calling more than you\'re betting or raising. Passive play gives up the initiative: you don\'t fold opponents out and you don\'t extract value from weaker hands. When you have a made hand or a strong draw, bet it.',
      });
    } else if (p.af !== 99 && p.af >= 1.5 && p.af <= 4) {
      findings.push({
        kind: 'good',
        title: `AF ${p.af} — healthy aggression`,
        body: 'Right in the 1.5-4 sweet spot. You\'re betting for value and folding when behind, instead of bluff-catching every street.',
      });
    } else if (p.af === 99 || p.af > 5) {
      findings.push({
        kind: 'leak',
        title: `AF ${p.af === 99 ? '∞' : p.af} — aggression overweighted`,
        body: 'You\'re betting/raising far more than calling. Once opponents catch on they\'ll start calling down lighter and trapping you. Mix in some check-calls with medium-strength hands to balance.',
      });
    }
  }

  // ── 3-bet % ──
  if ((p.threeBetOpp ?? 0) >= 5) {
    const pct = Math.round(100 * (p.threeBets ?? 0) / p.threeBetOpp);
    if (pct < 3) {
      findings.push({
        kind: 'leak',
        title: `3-bet ${pct}% — rarely re-raising preflop`,
        body: `When you face an open raise, you 3-bet only ${pct}% of the time. A 5-10% rate keeps opponents from raising freely. Add re-raises with JJ+/AK for value and suited connectors from position as bluffs — this makes you much tougher to play against.`,
      });
    } else if (pct >= 5 && pct <= 12) {
      findings.push({
        kind: 'good',
        title: `3-bet ${pct}% — balanced re-raise frequency`,
        body: 'You\'re re-raising preflop at a healthy rate — enough to apply pressure with value hands while staying balanced. Hard to exploit.',
      });
    } else if (pct > 15) {
      findings.push({
        kind: 'leak',
        title: `3-bet ${pct}% — re-raising too frequently`,
        body: `3-betting ${pct}% means many of those re-raises are marginal hands. When called, you're often out of position with a thin range. Tighten from EP/MP and keep wider 3-bets reserved for the BTN and SB where you have positional cover.`,
      });
    }
  }

  // ── C-bet % ──
  if ((p.cbetOpp ?? 0) >= 5) {
    const pct = Math.round(100 * (p.cbets ?? 0) / p.cbetOpp);
    if (pct < 35) {
      findings.push({
        kind: 'leak',
        title: `C-bet ${pct}% — missing flop continuation bets`,
        body: `You only follow up preflop raises with a flop bet ${pct}% of the time. A 50-65% rate is standard — not betting enough signals weakness, lets opponents see free turn cards, and makes your c-bets easier to read when you do fire.`,
      });
    } else if (pct >= 50 && pct <= 70) {
      findings.push({
        kind: 'good',
        title: `C-bet ${pct}% — solid flop continuation betting`,
        body: 'You maintain initiative on most flops where you raised preflop — keeping opponents under pressure and picking up pots when they miss.',
      });
    } else if (pct > 80) {
      findings.push({
        kind: 'leak',
        title: `C-bet ${pct}% — auto-betting the flop`,
        body: `C-betting ${pct}% becomes mechanical and exploitable. Opponents will start floating or raising, knowing you bet regardless of the board. Check back on boards that miss your range (low, connected boards after EP opens) to keep opponents guessing.`,
      });
    }
  }

  // ── WTSD (went to showdown) ──
  if ((p.sawFlopHands ?? 0) >= 15) {
    const pct = Math.round(100 * (p.wtsdHands ?? 0) / p.sawFlopHands);
    if (pct > 38) {
      findings.push({
        kind: 'leak',
        title: `WTSD ${pct}% — calling down too often`,
        body: `You reach showdown ${pct}% of the time you see a flop. Above ~35% usually means calling multi-street bets with hands that won't win. When an opponent bets the turn and river, they typically have a strong holding — tighten your calling standards on later streets.`,
      });
    } else if (pct < 20 && (p.sawFlopHands ?? 0) >= 20) {
      findings.push({
        kind: 'leak',
        title: `WTSD ${pct}% — folding too easily postflop`,
        body: `Only ${pct}% of your seen flops make it to showdown. This low rate suggests opponents may be bluffing you off good hands with turn and river bets. Evaluate hand strength vs. pot odds before folding to aggression.`,
      });
    }
  }

  // ── Trash hand frequency in observed range ──
  const totalKnown = Object.values(p.handCategories || {}).reduce((s, n) => s + n, 0);
  const trashCount = Object.entries(p.handCategories || {})
    .filter(([cat]) => CATEGORY_TRASH.has(cat))
    .reduce((s, [, n]) => s + n, 0);
  if (totalKnown >= 15 && trashCount / totalKnown > 0.3) {
    const pct = Math.round((trashCount / totalKnown) * 100);
    findings.push({
      kind: 'leak',
      title: `${pct}% of observed hands are speculative/trash`,
      body: 'Weak aces and offsuit junk become "second-best" hands on showdown and bleed chips. Fold these from early position and only play them in position with deep stacks and good implied odds.',
    });
  }

  // ── Showdown discipline (W$SD) ──
  const sdHands = (p.handsHistory || []).filter(h => h.wasShown);
  const sdWon   = sdHands.filter(h => h.won).length;
  if (sdHands.length >= 8) {
    const wsd = sdWon / sdHands.length;
    if (wsd < 0.4) {
      findings.push({
        kind: 'leak',
        title: `Showdowns won ${Math.round(wsd * 100)}% — paying off too often`,
        body: 'Showing down losing hands means you\'re calling rivers too light. Rule of thumb: if your hand isn\'t strong enough to value-bet, it usually isn\'t strong enough to call a big river bet.',
      });
    } else if (wsd >= 0.55) {
      findings.push({
        kind: 'good',
        title: `Showdowns won ${Math.round(wsd * 100)}% — good river discipline`,
        body: 'When you reach showdown, you usually win. That means you\'re folding weaker hands earlier rather than paying off river bets.',
      });
    }
  }

  // ── Variance note (lots of bad beats) ──
  const bb = (p.badBeats || []).length;
  const so = (p.suckOuts || []).length;
  if (bb >= 3 && bb > so + 1) {
    findings.push({
      kind: 'variance',
      title: `${bb} bad beats logged`,
      body: 'You\'ve been on the wrong side of variance more than the right side. These are not skill issues — they\'re the cost of getting your money in good. Don\'t adjust strategy off small samples of bad runs.',
    });
  }

  return findings;
}

// Positional coaching — separate from the main findings so they can be
// shown as a dedicated section and fed into next-session focus independently.
function buildPositionalFindings(p) {
  const findings = [];
  const ps = p.posStats || {};
  const pct = (v, h) => (h ?? 0) >= 5 ? Math.round(100 * (v ?? 0) / h) : null;

  const epVpip  = pct(ps.EP?.v,  ps.EP?.h);
  const btnVpip = pct(ps.BTN?.v, ps.BTN?.h);
  const sbVpip  = pct(ps.SB?.v,  ps.SB?.h);

  if (epVpip !== null && epVpip > 22) {
    findings.push({
      kind: 'leak',
      title: `EP VPIP ${epVpip}% — playing too wide from early position`,
      body: `From early position you're out of position against most of the table for every street. Stick to your strongest hands (TT+, AK, AQs) and fold the rest. Playing ${epVpip}% from EP creates dominated spots on almost every flop.`,
    });
  }

  if (btnVpip !== null && (ps.BTN?.h ?? 0) >= 5) {
    const epRef = epVpip ?? 0;
    if (btnVpip < epRef + 12) {
      findings.push({
        kind: 'leak',
        title: `Button underused — VPIP only ${btnVpip}% (${Math.max(0, btnVpip - epRef)}% wider than EP)`,
        body: `You act last on every postflop street from the button, yet your VPIP is barely wider than from early position. Add suited connectors, small pairs, and suited aces to your BTN opening range — the positional advantage more than compensates for weaker cards.`,
      });
    } else if (btnVpip >= epRef + 18) {
      findings.push({
        kind: 'good',
        title: `Button well-utilised — VPIP ${btnVpip}% (${btnVpip - epRef}% wider than EP)`,
        body: 'You correctly widen up from the button, exploiting your positional advantage.',
      });
    }
  }

  if (sbVpip !== null && sbVpip > 45 && (ps.SB?.h ?? 0) >= 8) {
    findings.push({
      kind: 'leak',
      title: `SB VPIP ${sbVpip}% — completing too often from the small blind`,
      body: `The small blind is the worst seat — you're out of position postflop and have already committed half the BB. At ${sbVpip}% you're completing with too many marginal hands. Default to folding or 3-betting from the SB; avoid completing with hands that play poorly out of position.`,
    });
  }

  return findings;
}

// Extract this player's stats from each raw session object. Matches by
// display name with alias fallback so renames and multi-name players resolve.
function getPerSessionStats(sessions, playerName, playerConfig) {
  if (!sessions || !sessions.length) return [];
  const result = [];
  for (const s of sessions) {
    let sp = null;
    for (const [rawName, stats] of Object.entries(s.stats?.players || {})) {
      const canonical = resolveAlias(rawName, playerConfig);
      const display   = resolveDisplayName(canonical, playerConfig);
      if (rawName === playerName || canonical === playerName || display === playerName) {
        sp = stats;
        break;
      }
    }
    if (!sp || !sp.handsDealt) continue;
    const threeBetOpp = sp.threeBetOpp ?? 0;
    const cbetOpp     = sp.cbetOpp ?? 0;
    const sawFlop     = sp.sawFlopHands ?? 0;
    result.push({
      date:      s.gameDate,
      fileName:  s.fileName,
      id:        s.id,
      handsDealt: sp.handsDealt || 0,
      vpip:      sp.vpip      ?? null,
      pfr:       sp.pfr       ?? null,
      af:        sp.af        ?? null,
      netChips:  sp.netChips  ?? null,
      winRate:   sp.winRate   ?? null,
      threeBetPct: threeBetOpp > 3 ? Math.round(100 * (sp.threeBets ?? 0) / threeBetOpp) : null,
      cbetPct:     cbetOpp     > 3 ? Math.round(100 * (sp.cbets    ?? 0) / cbetOpp)     : null,
      wtsdPct:     sawFlop     > 3 ? Math.round(100 * (sp.wtsdHands ?? 0) / sawFlop)    : null,
    });
  }
  result.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  return result;
}

// Compare the most-recent session against the prior average and generate
// coaching observations for notable stat shifts.
function buildSessionNarratives(sessionStats) {
  if (!sessionStats || sessionStats.length < 2) return [];
  const last = sessionStats[sessionStats.length - 1];
  const prev = sessionStats.slice(0, -1);
  const narratives = [];

  const avgOf = (key) => {
    const vals = prev.map(s => s[key]).filter(v => v != null && !Number.isNaN(v));
    return vals.length ? +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1) : null;
  };

  const enough = last.handsDealt >= 12;

  // VPIP shift
  if (enough && last.vpip != null) {
    const avg = avgOf('vpip');
    if (avg != null) {
      const diff = +(last.vpip - avg).toFixed(1);
      if (diff > 8) {
        narratives.push({
          kind: 'alert', metric: 'VPIP',
          title: `Played more hands last session: ${avg}% → ${last.vpip}% VPIP`,
          body: `You entered ${diff}% more pots than your average across previous sessions. This can signal tilt, boredom, or a read on table weakness — but also just variance. Ask: were those extra hands profitable, or did they put you in tough "second-best" spots?`,
          focus: `Aim to stay near your ${avg}% baseline. Before calling a preflop raise, make sure you'd also raise this hand yourself.`,
        });
      } else if (diff < -8) {
        narratives.push({
          kind: 'positive', metric: 'VPIP',
          title: `Tightened up last session: ${avg}% → ${last.vpip}% VPIP`,
          body: `You played ${Math.abs(diff)}% fewer hands than your average — a disciplined session. If it was intentional (aggressive table, out-of-position spots), that's quality adjustment. Check whether late-position steal opportunities were also passed up.`,
          focus: null,
        });
      }
    }
  }

  // Limping (VPIP-PFR gap)
  if (enough && last.vpip != null && last.pfr != null) {
    const lastGap = +(last.vpip - last.pfr).toFixed(1);
    const prevGaps = prev
      .filter(s => s.vpip != null && s.pfr != null)
      .map(s => +(s.vpip - s.pfr).toFixed(1));
    const avgGap = prevGaps.length
      ? +(prevGaps.reduce((a, b) => a + b, 0) / prevGaps.length).toFixed(1)
      : null;
    if (avgGap != null && lastGap - avgGap > 7) {
      narratives.push({
        kind: 'alert', metric: 'Limping',
        title: `More limping last session: VPIP-PFR gap ${avgGap}% → ${lastGap}%`,
        body: `The gap between how often you entered a pot and how often you raised grew by ${+(lastGap - avgGap).toFixed(1)}%. That extra gap is limps — entering pots passively. Limping gives up initiative, invites multi-way pots, and makes postflop play harder.`,
        focus: 'Default to raise-or-fold preflop. If a hand isn\'t worth raising, it\'s rarely worth calling.',
      });
    }
  }

  // AF drop
  if (enough && last.af != null && last.af !== 99) {
    const avg = avgOf('af');
    if (avg != null && avg !== 99) {
      const diff = +(last.af - avg).toFixed(2);
      if (diff < -1.2) {
        narratives.push({
          kind: 'alert', metric: 'Aggression',
          title: `Less aggressive postflop last session: AF ${avg} → ${last.af}`,
          body: `Your aggression factor dropped noticeably. This often means more calling and checking when you should be betting for value or protection. Passive play donates value — when you have a made hand, make your opponents pay to draw.`,
          focus: 'When you connect with the board, bet. Don\'t let opponents see free cards that could beat you.',
        });
      } else if (diff > 1.5) {
        narratives.push({
          kind: 'positive', metric: 'Aggression',
          title: `More aggressive last session: AF ${avg} → ${last.af}`,
          body: `You applied more pressure postflop. If backed by good hand reading this is a positive shift — just ensure you're mixing in some check-calls so you're not purely mechanical with your betting.`,
          focus: null,
        });
      }
    }
  }

  // C-bet shift
  if (enough && last.cbetPct != null) {
    const avg = avgOf('cbetPct');
    if (avg != null) {
      const diff = last.cbetPct - avg;
      if (diff < -20) {
        narratives.push({
          kind: 'alert', metric: 'C-bet',
          title: `C-bet dropped last session: ${avg}% → ${last.cbetPct}%`,
          body: `You continuation-bet significantly less often. If you were adjusting to opponents who call too much, that's a smart read. But a sharp drop usually means giving up initiative and letting opponents take pots with air after your preflop raises.`,
          focus: 'Follow up your preflop raises more consistently on flops that fit your range.',
        });
      } else if (diff > 20) {
        narratives.push({
          kind: 'positive', metric: 'C-bet',
          title: `C-bet increased last session: ${avg}% → ${last.cbetPct}%`,
          body: `You followed up preflop raises with more flop bets. More c-betting keeps opponents under pressure — just make sure you're picking good boards where your range has an advantage.`,
          focus: null,
        });
      }
    }
  }

  // WTSD shift
  if (enough && last.wtsdPct != null) {
    const avg = avgOf('wtsdPct');
    if (avg != null && last.wtsdPct - avg > 12) {
      narratives.push({
        kind: 'alert', metric: 'WTSD',
        title: `Went to showdown more last session: ${avg}% → ${last.wtsdPct}% WTSD`,
        body: `You reached showdown ${+(last.wtsdPct - avg).toFixed(0)}% more often than usual. This typically means calling more turn and river bets with marginal hands. When opponents fire multiple barrels, they usually have something — be more selective about which hands you take to showdown.`,
        focus: 'Ask yourself before calling a river bet: "Am I calling because I have a good hand, or because I can\'t let go?"',
      });
    }
  }

  // Net chips result
  if (enough && last.netChips != null && last.netChips < -400) {
    narratives.push({
      kind: 'alert', metric: 'Result',
      title: `Losing session: ${fmtNet(last.netChips)} chips`,
      body: `Losing sessions happen to everyone — the key question is why. Bad beats and coolers are variance; calling down too light, playing too many hands, or missing value are decisions. Look at your key hands to separate the two before drawing conclusions.`,
      focus: 'After a big loss, review the 2-3 biggest pots you lost. Were they unavoidable, or were there earlier decision points you can improve?',
    });
  }

  return narratives;
}

// Pick the top 3 most actionable coaching items for the next session,
// prioritising session-specific alerts over chronic overall leaks.
function buildNextSessionFocus(findings, positionalFindings, sessionNarratives) {
  const items = [];

  // Session-specific alerts with a concrete action come first
  for (const n of sessionNarratives) {
    if (items.length >= 3) break;
    if (n.kind === 'alert' && n.focus) {
      items.push({ badge: n.metric, title: n.title, action: n.focus, from: 'session', source: n });
    }
  }

  // Fill remaining slots with top overall leaks
  const leaks = [...findings, ...positionalFindings].filter(f => f.kind === 'leak');
  for (const leak of leaks) {
    if (items.length >= 3) break;
    // Use the first sentence of the body as the action
    const action = leak.body.split('. ')[0].trim() + '.';
    items.push({ badge: 'Overall', title: leak.title, action, from: 'overall', source: leak });
  }

  return items.slice(0, 3);
}

// ─── Per-action analysis (pot odds + hand-strength heuristics) ──────────────

const STREET_LABEL = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };

function equityNeeded(toCall, potBefore) {
  if (toCall <= 0) return 0;
  return toCall / (potBefore + toCall);
}

function fmtOdds(toCall, potBefore) {
  if (toCall <= 0) return '';
  const ratio = potBefore / toCall;
  return `${ratio.toFixed(1)}:1`;
}

function fmtEqPct(toCall, potBefore) {
  return `${Math.round(equityNeeded(toCall, potBefore) * 100)}%`;
}

function preflopVerdict({ action, toCall, potBefore, facingRaise, holeCards }) {
  const cat = holeCards ? classifyHand(holeCards[0], holeCards[1]) : null;
  const premium = cat && (cat.startsWith('Premium') || cat === 'Strong Pair (QQ/JJ)');
  const strong  = premium || cat === 'Strong Ace (AQs/AJs)' || cat === 'Strong Ace (AQo/AJo)' || cat === 'Medium Pair (TT-88)';
  const trash   = cat === 'Speculative / Trash';
  const smallPair = cat === 'Small Pair (77-55)' || cat === 'Micro Pair (44-22)';
  const tag = cat ? ` (${cat})` : '';

  if (action === 'fold') {
    if (premium) return { tone: 'leak', text: `Folded${tag} preflop. Folding a premium is almost never correct — even facing a 4-bet you should at least flat.` };
    if (trash)   return { tone: 'good', text: `Folded${tag}. Disciplined — these hands lose money over time.` };
    return { tone: 'neutral', text: `Folded${tag}. Saves chips on a marginal holding.` };
  }
  if (action === 'check') {
    return { tone: 'neutral', text: 'Free flop in the BB.' };
  }
  if (action === 'call') {
    if (toCall === 0) {
      return { tone: 'neutral', text: `Limped${tag}. Modern theory prefers raise-or-fold — limping caps your range and surrenders preflop initiative.` };
    }
    const odds = fmtOdds(toCall, potBefore);
    const eq = fmtEqPct(toCall, potBefore);
    if (premium) return { tone: 'neutral', text: `Flat-called${tag} (pot odds ${odds}). Consider 3-betting instead — keeps your range strong and builds the pot when ahead.` };
    if (smallPair) return { tone: 'neutral', text: `Set-mining${tag} at pot odds ${odds}. Profitable only if effective stacks ≥ ~15× the call (implied odds).` };
    if (trash)   return { tone: 'leak', text: `Called a raise with${tag} (needs ${eq} equity). These rarely flop strong enough to continue — fold preflop.` };
    return { tone: 'neutral', text: `Called${tag}. Pot odds ${odds}, needs ${eq} equity to break even.` };
  }
  if (action === 'bet' || action === 'raise') {
    if (facingRaise) {
      if (premium) return { tone: 'good', text: `3-bet for value${tag}. Builds the pot when ahead and folds out weaker hands.` };
      if (strong)  return { tone: 'neutral', text: `3-bet${tag}. Reasonable for value/isolation; watch out for 4-bets that crush this range.` };
      if (trash)   return { tone: 'leak', text: `3-bet bluff${tag}. Rarely +EV unless the opponent folds way too often.` };
      return { tone: 'neutral', text: `3-bet${tag}. Polarised move — either value or a bluff with equity.` };
    }
    if (premium) return { tone: 'good', text: `Open-raised${tag} — standard value raise.` };
    if (strong)  return { tone: 'good', text: `Open-raised${tag}. Solid opening range.` };
    if (trash)   return { tone: 'leak', text: `Open-raised with${tag} — opens you up to 3-bets and dominated postflop spots.` };
    return { tone: 'neutral', text: `Open-raised${tag}.` };
  }
  return null;
}

function postflopVerdict({ board, action, delta, potBefore, toCall, holeCards }) {
  const ev = (holeCards && board?.length >= 3) ? bestHand(holeCards, board) : null;
  const rank = ev?.rank ?? -1;
  const name = ev?.name ?? null;

  if (action === 'check') {
    if (rank >= 3) return { tone: 'neutral', text: `Checked with ${name} — slow-playing. Risky on draw-heavy boards (gives free turns).` };
    if (rank === 2) return { tone: 'neutral', text: `Checked with ${name}. Pot-control / showdown-value play; fine out of position.` };
    if (rank === 1) return { tone: 'neutral', text: `Checked with ${name}. Reasonable for pot control or to induce a bluff.` };
    if (rank === 0) return { tone: 'neutral', text: `Checked with no made hand — free card or give-up.` };
    return { tone: 'neutral', text: 'Checked.' };
  }
  if (action === 'fold') {
    const odds = fmtOdds(toCall, potBefore);
    const eq = fmtEqPct(toCall, potBefore);
    if (rank >= 3) return { tone: 'leak', text: `Folded ${name} (pot odds ${odds}). Very rarely correct with a hand this strong.` };
    if (rank === 2) return { tone: 'neutral', text: `Folded ${name} (pot odds ${odds}). Reasonable on scary boards; sometimes too tight when getting a price.` };
    if (rank === 1) return { tone: 'neutral', text: `Folded ${name} (needs ${eq} equity). Right vs a polarised range that crushes you; wrong if opponent bluffs enough.` };
    if (rank === 0) return { tone: 'good', text: `Folded a weak hand (pot odds ${odds}). Disciplined escape — no need to bluff-catch with nothing.` };
    return { tone: 'good', text: `Folded (pot odds ${odds}).` };
  }
  if (action === 'call') {
    const odds = fmtOdds(toCall, potBefore);
    const eq = fmtEqPct(toCall, potBefore);
    if (rank >= 4) return { tone: 'leak', text: `Just called with ${name} (pot odds ${odds}). Raise for value — flat-calling lets opponents off the hook and leaves money on the table.` };
    if (rank === 3) return { tone: 'neutral', text: `Called with ${name}. Strong hand; consider raising for value unless trapping is part of the plan.` };
    if (rank === 2) return { tone: 'neutral', text: `Called with ${name} (pot odds ${odds}, needs ${eq}). Standard on dry boards; consider raising on draw-heavy ones.` };
    if (rank === 1) return { tone: 'neutral', text: `Called with ${name} (pot odds ${odds}, needs ${eq}). Bluff-catch — fine vs aggressive opponents, leaks vs tight ones.` };
    if (rank === 0) return { tone: 'neutral', text: `Called with no made hand (pot odds ${odds}, needs ${eq}). Only +EV with a strong draw or strong bluff-catcher read.` };
    return { tone: 'neutral', text: `Called (pot odds ${odds}, needs ${eq}).` };
  }
  if (action === 'bet' || action === 'raise') {
    const sizing = potBefore > 0 ? delta / potBefore : 1;
    const sizeStr = potBefore > 0 ? `${Math.round(sizing * 100)}% pot` : 'opening bet';
    const overbet = sizing > 1.05;
    const small = sizing < 0.4;
    const isRaise = action === 'raise';
    const verb = isRaise ? 'Raised' : 'Bet';

    if (rank >= 4) return { tone: 'good', text: `${verb} ${sizeStr} with ${name}. Big value — get chips in while you're ahead.` };
    if (rank === 3) return { tone: 'good', text: `${verb} ${sizeStr} with ${name}. Standard value bet — protect against draws and extract from worse pairs.` };
    if (rank === 2) return { tone: 'good', text: `${verb} ${sizeStr} with ${name}. Charge draws and thin value; size up on wet boards.` };
    if (rank === 1) {
      if (overbet) return { tone: 'neutral', text: `${verb} ${sizeStr} with ${name}. Overbetting one pair is polarised — strong if balanced with bluffs, leaky if always done with this strength.` };
      if (small)   return { tone: 'neutral', text: `${verb} ${sizeStr} with ${name}. Small sizing for thin value / range-bet — fine.` };
      return { tone: 'neutral', text: `${verb} ${sizeStr} with ${name}. Thin value / protection — risky if check-raised.` };
    }
    if (rank === 0) {
      if (small)   return { tone: 'neutral', text: `${verb} ${sizeStr} as a small bluff. Cheap to fold out air; loses value if called.` };
      return { tone: 'neutral', text: `${verb} ${sizeStr} as a ${isRaise ? 'bluff-raise' : 'bluff/semi-bluff'}. Needs fold equity to be +EV — pick boards your range hits hardest.` };
    }
    return { tone: 'neutral', text: `${verb} ${sizeStr}.` };
  }
  return null;
}

function verdictFor(ctx) {
  if (ctx.street === 'preflop') return preflopVerdict(ctx);
  return postflopVerdict(ctx);
}

function analyzeHandActions(hand, playerName, log = hand.actionLog) {
  if (!log) return [];
  const holeCards = (hand.c1 && hand.c2) ? [hand.c1, hand.c2] : null;

  const steps = [];
  let street = 'preflop';
  let streetBoard = [];
  let pot = 0;
  let betToMatch = 0;
  let contrib = {};
  let raisesThisStreet = 0;

  for (const e of log) {
    if (e.type === 'street') {
      street = e.street;
      streetBoard = e.board || [];
      betToMatch = 0;
      contrib = {};
      raisesThisStreet = 0;
      continue;
    }
    if (e.type !== 'action') continue;

    const isPlayer = e.player === playerName;
    const before = contrib[e.player] || 0;
    const potBefore = pot;
    const toCall = Math.max(0, betToMatch - before);
    const facingRaise = raisesThisStreet > 0;

    let delta;
    if (e.action === 'post-sb' || e.action === 'post-bb') {
      delta = e.amount || 0;
      betToMatch = Math.max(betToMatch, before + delta);
    } else if (e.action === 'check' || e.action === 'fold') {
      delta = 0;
    } else if (e.action === 'call') {
      delta = Math.max(0, (e.amount || 0) - before);
    } else if (e.action === 'bet') {
      delta = e.amount || 0;
      betToMatch = before + delta;
      raisesThisStreet++;
    } else if (e.action === 'raise') {
      delta = Math.max(0, (e.amount || 0) - before);
      betToMatch = e.amount || 0;
      raisesThisStreet++;
    } else if (e.action === 'return') {
      // Uncalled bet handed back — it was never matched, so it leaves the pot.
      pot = Math.max(0, pot - (e.amount || 0));
      contrib[e.player] = Math.max(0, before - (e.amount || 0));
      continue;
    } else if (e.action === 'post-dead-sb') {
      // Dead money (missing small blind): joins the pot but doesn't count
      // toward the poster's street contribution or the price to call.
      pot += e.amount || 0;
      continue;
    } else {
      continue;
    }

    if (isPlayer && ['call', 'fold', 'check', 'bet', 'raise'].includes(e.action)) {
      const verdict = verdictFor({
        street, board: streetBoard, action: e.action,
        delta, potBefore, toCall, facingRaise, holeCards,
      });
      steps.push({
        street, board: streetBoard.slice(),
        action: e.action, amount: e.amount, delta,
        potBefore, toCall, verdict,
      });
    }

    pot += delta;
    contrib[e.player] = before + delta;
  }

  return steps;
}

function rankKeyHands(p, getLog) {
  const hh = p.handsHistory || [];
  const scored = [];

  for (const h of hh) {
    if (!h.c1 || !h.c2) continue;
    if (!h.potSize) continue;

    const cat = categoryFromCards(h.c1, h.c2);
    const myActions = (getLog(h) || []).filter(a => a.player === p.name);
    const enteredVoluntarily = myActions.some(a => a.street === 'preflop' && ['call', 'raise', 'bet'].includes(a.action));
    const folded = !h.wasShown && !h.won;

    let score = h.potSize;
    const tags = [];

    if (h.isBadBeat) {
      score *= 1.3;
      tags.push({ kind: 'variance', text: 'Bad beat — chips lost to variance, not to a mistake. The math was on your side.' });
    } else if (h.isSuckOut) {
      score *= 1.05;
      tags.push({ kind: 'variance', text: 'Suck-out — you got there on a late street. Good result, but don\'t plan on it happening twice.' });
    } else if (h.isSplit) {
      tags.push({ kind: 'good', text: `Split the pot${h.wonAmount ? ` (${fmtNet(h.wonAmount)} chips)` : ''}${h.myHandName ? ` with ${h.myHandName}` : ''}.` });
    } else if (h.won) {
      tags.push({ kind: 'good', text: `Won the pot${h.wonAmount ? ` (${fmtNet(h.wonAmount)} chips)` : ''}${h.myHandName ? ` with ${h.myHandName}` : ''}.` });
    } else if (h.wasShown) {
      tags.push({ kind: 'leak', text: `Lost at showdown${h.winnerHandName ? ` to ${h.winnerHandName}` : ''}${h.myHandName ? ` (you held ${h.myHandName})` : ''}.` });
    }

    if (CATEGORY_TRASH.has(cat) && enteredVoluntarily && !h.isBadBeat) {
      score *= 1.35;
      tags.push({ kind: 'leak', text: `Entered preflop with ${cat}. These hands are -EV from most positions — fold preflop unless you're in late position with deep stacks.` });
    }

    if (h.wasShown && !h.won && (cat === 'Medium Pair (TT-88)' || cat === 'Small Pair (77-55)') && h.board?.length >= 3) {
      score *= 1.15;
      tags.push({ kind: 'leak', text: 'Middle pair beaten at showdown — when the pot gets big and the board has overcards, mid-pair is rarely good enough to call a river bet.' });
    }

    if (folded && enteredVoluntarily && h.potSize > 0) {
      tags.push({ kind: 'neutral', text: 'You folded after putting chips in. Sometimes correct, sometimes a spot to revisit — check the action log.' });
    }

    scored.push({ h, score, tags });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 5);
}

// ─── Hand search ─────────────────────────────────────────────────────────────

const _RANK_ALIAS = { t: '10', T: '10' };
const normRank = (r) => _RANK_ALIAS[r] ?? r.toUpperCase();

// Parse the user's query into a typed descriptor. Supports:
//   "#42" / "42"   → hand number lookup
//   "AA" / "AKs"   → hole-card match (optional s/o suffix for suited/offsuit)
function parseHandQuery(raw) {
  const q = raw.trim();
  if (!q) return null;
  const numM = q.match(/^#?(\d{1,4})$/);
  if (numM) return { type: 'num', num: parseInt(numM[1], 10) };
  const RANK = '(10|[2-9TJQKAtjqka])';
  const cardM = q.match(new RegExp(`^${RANK}${RANK}(s|o)?$`, 'i'));
  if (cardM) return { type: 'cards', r1: normRank(cardM[1]), r2: normRank(cardM[2]), suitedness: cardM[3]?.toLowerCase() ?? null };
  return null;
}

function matchesHandQuery(h, parsed) {
  if (!parsed) return false;
  if (parsed.type === 'num') return h.num === parsed.num;
  if (parsed.type === 'cards') {
    if (!h.c1 || !h.c2) return false;
    const { r1, r2, suitedness } = parsed;
    const rankMatch = (h.c1.rank === r1 && h.c2.rank === r2) || (h.c1.rank === r2 && h.c2.rank === r1);
    if (!rankMatch) return false;
    const suited = h.c1.suit === h.c2.suit;
    if (suitedness === 's') return suited;
    if (suitedness === 'o') return !suited;
    return true;
  }
  return false;
}

// Build coaching tags for any hand (used by search results, which span the
// full history rather than just the top-ranked key hands).
function tagsForHand(h, playerName, getLog) {
  const cat = h.c1 && h.c2 ? categoryFromCards(h.c1, h.c2) : null;
  const log = getLog(h);
  const myPreflop = log.filter(e => e.type === 'action' && e.street === 'preflop' && e.player === playerName);
  const enteredVoluntarily = myPreflop.some(a => ['call', 'raise', 'bet'].includes(a.action));
  const tags = [];

  if (h.isBadBeat) {
    tags.push({ kind: 'variance', text: 'Bad beat — you got your money in good. Variance, not a mistake.' });
  } else if (h.isSuckOut) {
    tags.push({ kind: 'variance', text: 'Suck-out — you were behind and got there. Good result; don\'t rely on it repeating.' });
  } else if (h.isSplit) {
    tags.push({ kind: 'good', text: `Split the pot${h.wonAmount ? ` (${fmtNet(h.wonAmount)} chips)` : ''}${h.myHandName ? ` with ${h.myHandName}` : ''}.` });
  } else if (h.won) {
    tags.push({ kind: 'good', text: `Won${h.wonAmount ? ` ${fmtNet(h.wonAmount)} chips` : ''}${h.myHandName ? ` with ${h.myHandName}` : ''}.` });
  } else if (h.wasShown) {
    tags.push({ kind: 'leak', text: `Lost at showdown${h.winnerHandName ? ` to ${h.winnerHandName}` : ''}${h.myHandName ? ` (held ${h.myHandName})` : ''}.` });
  } else if (enteredVoluntarily) {
    tags.push({ kind: 'neutral', text: 'Folded after entering the pot — either a disciplined laydown or a spot worth reviewing. Check the action below.' });
  } else {
    tags.push({ kind: 'neutral', text: 'Folded preflop — no chips invested.' });
  }

  if (cat && CATEGORY_TRASH.has(cat) && enteredVoluntarily && !h.isBadBeat) {
    tags.push({ kind: 'leak', text: `Entered preflop with ${cat} — a hand that bleeds chips from most positions.` });
  }
  if (h.wasShown && !h.won && (cat === 'Medium Pair (TT-88)' || cat === 'Small Pair (77-55)') && (h.board?.length ?? 0) >= 3) {
    tags.push({ kind: 'leak', text: 'Middle pair beaten at showdown — when facing multi-street bets with overcards on board, mid-pair rarely holds up.' });
  }
  if (!h.c1 || !h.c2) {
    tags.push({ kind: 'neutral', text: 'Hole cards not recorded for this hand — coaching is limited to the action log.' });
  }

  return tags;
}

// ─── Presentation helpers (no heuristics below this line) ────────────────────

// Prose → sentences. A sentence ends at . ! ? followed by whitespace and then a
// capital, a digit, a quote or a bracket, so "vs. pot odds" and "1.5-4" survive.
function sentences(text) {
  const out = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (!'.!?'.includes(text[i])) continue;
    let end = i + 1;
    while (end < text.length && /["”’')\]]/.test(text[end])) end++;
    if (end >= text.length || !/\s/.test(text[end])) continue;
    let next = end;
    while (next < text.length && /\s/.test(text[next])) next++;
    if (next < text.length && /[A-Z0-9"“(]/.test(text[next])) {
      out.push(text.slice(start, end).trim());
      start = next;
      i = next - 1;
    }
  }
  const tail = text.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

// "VPIP 61.6% — too loose" → the number and what it means, same words.
function splitTitle(title) {
  const at = title.indexOf(' — ');
  return at < 0 ? { stat: title, verdict: null } : { stat: title.slice(0, at), verdict: title.slice(at + 3) };
}

// Which sentence of a finding's body tells you what to do. It is the closing
// sentence in every leak but the early-position one, where it sits in the middle.
const INSTRUCTION_AT = [[/^EP VPIP/, 1]];
function instructionOf(finding) {
  const all = sentences(finding.body);
  const rule = INSTRUCTION_AT.find(([re]) => re.test(finding.title));
  return all[rule ? Math.min(rule[1], all.length - 1) : all.length - 1] || finding.body;
}

// ─── Voice ───────────────────────────────────────────────────────────────────
// The heuristics above are written to the player ("you"). A report about
// somebody else — the scouting report — reads in the third person. Sentences
// whose advice or whose "they" would point at the wrong person when the pronouns
// are simply swapped are written out by hand here, keyed by the sentence as the
// viewer reads it; every other sentence only has its pronouns changed. The
// viewer's own wording is never touched.
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exact = (s) => new RegExp(`^${esc(s)}$`);
const THIRD_PERSON = [
  // Style
  [exact('Opponents fold to your bets so you only get paid when they bluff.'), (m, N) => `Opponents fold to ${N}'s bets, so ${N} only gets paid when they bluff.`],
  [exact('Stay disciplined when you get called.'), (m, N) => `${N} needs to stay disciplined when called.`],
  [exact('Watch out for becoming predictable to observant opponents.'), () => 'The risk is becoming predictable to observant opponents.'],
  // Findings
  [exact('A range this narrow is exploitable: observant opponents fold every time you raise.'), (m, N) => `A range this narrow is exploitable: observant opponents fold every time ${N} raises.`],
  [exact('Tighten early-position opens.'), (m, N) => `${N} should tighten early-position opens.`],
  [exact('When you have a made hand or a strong draw, bet it.'), (m, N) => `With a made hand or a strong draw, ${N} should bet it.`],
  [exact("Once opponents catch on they'll start calling down lighter and trapping you."), (m, N) => `Once opponents catch on they'll start calling down lighter and trapping ${N}.`],
  [exact('Mix in some check-calls with medium-strength hands to balance.'), (m, N) => `${N} should mix in some check-calls with medium-strength hands to balance.`],
  [exact('Add re-raises with JJ+/AK for value and suited connectors from position as bluffs — this makes you much tougher to play against.'), (m, N) => `${N} should add re-raises with JJ+/AK for value and suited connectors from position as bluffs — this makes them much tougher to play against.`],
  [exact('Tighten from EP/MP and keep wider 3-bets reserved for the BTN and SB where you have positional cover.'), (m, N) => `${N} should tighten from EP/MP and keep wider 3-bets reserved for the BTN and SB, where they have positional cover.`],
  [exact('Opponents will start floating or raising, knowing you bet regardless of the board.'), (m, N) => `Opponents will start floating or raising, knowing ${N} bets regardless of the board.`],
  [exact('Check back on boards that miss your range (low, connected boards after EP opens) to keep opponents guessing.'), (m, N) => `${N} should check back on boards that miss their range (low, connected boards after EP opens) to keep opponents guessing.`],
  [exact('When an opponent bets the turn and river, they typically have a strong holding — tighten your calling standards on later streets.'), (m, N) => `When an opponent bets the turn and river, that opponent typically has a strong holding — ${N} should tighten their calling standards on later streets.`],
  [exact('Evaluate hand strength vs. pot odds before folding to aggression.'), (m, N) => `${N} should evaluate hand strength vs. pot odds before folding to aggression.`],
  [exact('Fold these from early position and only play them in position with deep stacks and good implied odds.'), (m, N) => `${N} should fold these from early position and only play them in position with deep stacks and good implied odds.`],
  [exact("Rule of thumb: if your hand isn't strong enough to value-bet, it usually isn't strong enough to call a big river bet."), () => "Rule of thumb: if a hand isn't strong enough to value-bet, it usually isn't strong enough to call a big river bet."],
  [exact("Don't adjust strategy off small samples of bad runs."), (m, N) => `No reason for ${N} to adjust strategy off small samples of bad runs.`],
  // Position
  [exact('Stick to your strongest hands (TT+, AK, AQs) and fold the rest.'), (m, N) => `${N} should stick to their strongest hands (TT+, AK, AQs) and fold the rest.`],
  [exact('Add suited connectors, small pairs, and suited aces to your BTN opening range — the positional advantage more than compensates for weaker cards.'), (m, N) => `${N} should add suited connectors, small pairs, and suited aces to their BTN opening range — the positional advantage more than compensates for weaker cards.`],
  [exact('Default to folding or 3-betting from the SB; avoid completing with hands that play poorly out of position.'), (m, N) => `${N} should default to folding or 3-betting from the SB, and avoid completing with hands that play poorly out of position.`],
  // What changed last session
  [exact('Ask: were those extra hands profitable, or did they put you in tough "second-best" spots?'), (m, N) => `Ask: were those extra hands profitable, or did they put ${N} in tough "second-best" spots?`],
  [/^Aim to stay near your (.+)% baseline\.$/, (m, N) => `${N} should aim to stay near their ${m[1]}% baseline.`],
  [exact("Before calling a preflop raise, make sure you'd also raise this hand yourself."), (m, N) => `Before calling a preflop raise, ${N} should be sure they'd also raise the hand themselves.`],
  [exact('Check whether late-position steal opportunities were also passed up.'), () => 'Worth checking whether late-position steal opportunities were also passed up.'],
  [exact('Default to raise-or-fold preflop.'), (m, N) => `${N} should default to raise-or-fold preflop.`],
  [exact('Passive play donates value — when you have a made hand, make your opponents pay to draw.'), (m, N) => `Passive play donates value — with a made hand, ${N} should make opponents pay to draw.`],
  [exact('When you connect with the board, bet.'), (m, N) => `When ${N} connects with the board, they should bet.`],
  [exact("Don't let opponents see free cards that could beat you."), (m, N) => `Opponents shouldn't get to see free cards that could beat ${N}.`],
  [exact("If backed by good hand reading this is a positive shift — just ensure you're mixing in some check-calls so you're not purely mechanical with your betting."), () => "If backed by good hand reading this is a positive shift — as long as they're mixing in some check-calls so they're not purely mechanical with their betting."],
  [exact('Follow up your preflop raises more consistently on flops that fit your range.'), (m, N) => `${N} should follow up their preflop raises more consistently on flops that fit their range.`],
  [exact("More c-betting keeps opponents under pressure — just make sure you're picking good boards where your range has an advantage."), () => "More c-betting keeps opponents under pressure — as long as they're picking good boards where their range has an advantage."],
  [exact('When opponents fire multiple barrels, they usually have something — be more selective about which hands you take to showdown.'), (m, N) => `When opponents fire multiple barrels, they usually have something — ${N} should be more selective about which hands to take to showdown.`],
  [/^Ask yourself before calling a river bet: (.+)$/, (m, N) => `Before calling a river bet, ${N} should ask: ${m[1]}`],
  [exact('After a big loss, review the 2-3 biggest pots you lost.'), (m, N) => `After a big loss, ${N} should review the 2-3 biggest pots lost.`],
  [exact('Were they unavoidable, or were there earlier decision points you can improve?'), () => 'Were they unavoidable, or were there earlier decision points to improve?'],
  // Hands
  [exact('Consider 3-betting instead — keeps your range strong and builds the pot when ahead.'), () => '3-betting instead keeps their range strong and builds the pot when ahead.'],
  [exact('These rarely flop strong enough to continue — fold preflop.'), () => 'These rarely flop strong enough to continue — better folded preflop.'],
  [exact("Big value — get chips in while you're ahead."), () => 'Big value — getting chips in while ahead.'],
  [exact('Needs fold equity to be +EV — pick boards your range hits hardest.'), () => 'Needs fold equity to be +EV — best on boards their range hits hardest.'],
  [exact("These hands are -EV from most positions — fold preflop unless you're in late position with deep stacks."), () => 'These hands are -EV from most positions — better folded preflop unless in late position with deep stacks.'],
  [exact("Good result, but don't plan on it happening twice."), () => 'Good result, but not one to plan on happening twice.'],
  [exact("Good result; don't rely on it repeating."), () => 'Good result; not one to rely on repeating.'],
  [exact("Pot odds and equity targets are exact; verdicts are heuristics from general TAG theory — they don't know your opponent or table dynamic."), () => "Pot odds and equity targets are exact; verdicts are heuristics from general TAG theory — they don't know the opponent or the table dynamic."],
  [exact('Your stats per session — spot trends and inconsistencies across dates.'), (m, N) => `${N}'s stats per session — spot trends and inconsistencies across dates.`],
];

// The fallback for every sentence not written out above: pronouns only. "you"
// becomes "they" (or "them" where it is the object), "your" becomes "their".
const OBJECT_AFTER = /^(pushes|put|puts|trapping|makes|bluffing|opens|crushes|3-bet|beat|beats|against|for|to|on|off|with|gives|give|let|lets|cost|costs|pay|pays)$/i;
const THEY = { "you're": "they're", "you've": "they've", "you'd": "they'd", "you'll": "they'll", yourself: 'themselves', yours: 'theirs', your: 'their' };
function swapPronouns(text) {
  const keepCase = (from, to) => (from[0] === from[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to);
  return text.replace(/\b(you['’]re|you['’]ve|you['’]d|you['’]ll|yourself|yours|your|you)\b/gi, (m, _g, at, str) => {
    const word = m.toLowerCase().replace('’', "'");
    if (THEY[word]) return keepCase(m, THEY[word]);
    const before = str.slice(0, at).match(/([A-Za-z0-9'-]+)\s*$/)?.[1] || '';
    const after = str.slice(at + m.length);
    const isObject = OBJECT_AFTER.test(before) || /^\s*([.;,:!?)]|$)/.test(after);
    return keepCase(m, isObject ? 'them' : 'they');
  });
}

function thirdPerson(text, name) {
  if (!text) return text;
  return sentences(text).map(sentence => {
    for (const [pattern, write] of THIRD_PERSON) {
      const m = sentence.match(pattern);
      if (m) return write(m, name);
    }
    return swapPronouns(sentence);
  }).join(' ');
}

// How the report speaks to this reader: as written for the viewer, in the third
// person about anybody else — and, for everyone, with made hands in sentence
// case ("Two pair") like the rest of the app.
function voiceFor(isViewer, name) {
  return isViewer ? (text) => plainHandNames(text) : (text) => plainHandNames(thirdPerson(text, name));
}

// Stat names in a title or chip, each explained where it is read.
const STAT_TERMS = [
  ['Showdowns won', { k: 'wsd' }],
  ['VPIP', { k: 'vpip' }],
  ['PFR', { k: 'pfr' }],
  ['AF', { k: 'af' }],
  ['3-bet', { k: 'threeBet' }],
  ['C-bet', { k: 'cbet' }],
  ['WTSD', { k: 'wtsd' }],
  ['W$SD', { k: 'wsd' }],
  ['Limping', { help: 'Entering a pot before the flop by calling the big blind rather than raising: the gap between VPIP and PFR.' }],
  ['limping', { help: 'Entering a pot before the flop by calling the big blind rather than raising: the gap between VPIP and PFR.' }],
  ['EP', { help: 'Early position: the first seats to act before the flop, with most of the table still to act behind.' }],
  ['SB', { help: 'Small blind: the seat to the left of the button. It posts half a big blind and acts first after the flop.' }],
];
const STAT_RE = new RegExp(`(${STAT_TERMS.map(([w]) => w.replace(/[$-]/g, '\\$&')).join('|')})(?![A-Za-z])`, 'g');

// Each term is its own control: it opens on its own hover or focus, never
// because something around it was focused.
function StatText({ text }) {
  const parts = String(text).split(STAT_RE);
  return parts.map((part, i) => {
    const term = i % 2 === 1 && STAT_TERMS.find(([w]) => w === part);
    if (!term) return part;
    return <Term key={i} {...term[1]} label={term[1].k ? undefined : part}>{part}</Term>;
  });
}

// One focus item, ready to print: the instruction leads, the number that
// prompted it follows, and the reasoning is the full original text.
function focusView(item, speak, lastSession) {
  if (item.from === 'session') {
    return {
      key: item.title,
      headline: speak(item.action),
      stat: speak(item.title),
      verdict: null,
      scope: lastSession ? `Last session, ${lastSession}` : 'Last session',
      metric: item.badge,
      why: speak(item.source.body),
    };
  }
  const { stat, verdict } = splitTitle(item.title);
  return {
    key: item.title,
    headline: speak(instructionOf(item.source)),
    stat: speak(stat),
    verdict: verdict && speak(verdict),
    scope: null,
    metric: null,
    why: speak(item.source.body),
  };
}

// Everything the report says about one player, derived once per render pass.
function buildCoachModel(player, sessions, playerConfig) {
  const perSessionStats    = getPerSessionStats(sessions, player.name, playerConfig);
  const findings           = buildFindings(player);
  const positionalFindings = buildPositionalFindings(player);
  const narratives         = buildSessionNarratives(perSessionStats);
  // Short dates carry the year only when this player's hands span more than one.
  const showYear = spansYears((player.handsHistory || []).map(h => h.sessionDate));
  const last = perSessionStats[perSessionStats.length - 1];
  return {
    perSessionStats,
    archetype: styleArchetype(player),
    narratives,
    focus:    buildNextSessionFocus(findings, positionalFindings, narratives),
    positional: new Set(positionalFindings),
    wins:     [...findings, ...positionalFindings].filter(f => f.kind === 'good'),
    leaks:    [...findings, ...positionalFindings].filter(f => f.kind === 'leak'),
    variance: findings.filter(f => f.kind === 'variance'),
    showYear,
    lastSession: last?.date ? fmtDateShort(last.date, { year: showYear }) : null,
  };
}

// Below this many hands there is no report. The stat checks above only run from
// FULL_SAMPLE hands, and the showdown check from MIN_SHOWDOWNS showdowns.
const MIN_HANDS = 10;
const FULL_SAMPLE = 30;
const MIN_SHOWDOWNS = 8;

const TONE_ICON = { good: 'check', positive: 'check', leak: 'alert', alert: 'alert', variance: 'dice' };
const TONE_CLASS = { good: 'callout-good', positive: 'callout-good', leak: 'callout-leak', alert: 'callout-warn', variance: 'callout-warn' };

// A tone's icon, or a quiet dot for a neutral note.
function ToneIcon({ tone }) {
  return TONE_ICON[tone] ? <Icon name={TONE_ICON[tone]} /> : <span className="tone-dot" aria-hidden="true" />;
}

function FocusStat({ view }) {
  if (view.scope) {
    return (
      <div className="focus-stat">
        <span className="badge badge-outline">{view.scope}</span>
        {view.metric && <span className="badge">{view.metric}</span>}
        <span><StatText text={view.stat} /></span>
      </div>
    );
  }
  return (
    <div className="focus-stat">
      <span className="badge"><span><StatText text={view.stat} /></span></span>
      {view.verdict && <span>{view.verdict}</span>}
    </div>
  );
}

// Compact teaser for the player Overview: up to three things to work on, and a
// way into the full report. Same data props as CoachingReport, plus `onOpen`.
// Renders nothing when there is nothing to say.
export function CoachFocus({ player, isViewer = false, sessions = [], playerConfig = null, onOpen }) {
  const model = useMemo(() => buildCoachModel(player, sessions, playerConfig), [player, sessions, playerConfig]);
  if (!player || (player.handsDealt || 0) < MIN_HANDS || model.focus.length === 0) return null;
  const speak = voiceFor(isViewer, player.name);
  const views = model.focus.map(item => focusView(item, speak, model.lastSession));
  return (
    <section className="coach-focus" aria-label={isViewer ? 'Your next session' : `${player.name}'s next session`}>
      <div className="section-head">
        <div>
          <h3 className="section-heading">{isViewer ? 'Your next session' : `${player.name}'s next session`}</h3>
          <p className="section-sub">
            {isViewer ? 'The changes most likely to help, from the coaching report.' : `The changes most likely to help ${player.name}, from the scouting report.`}
          </p>
        </div>
        {onOpen && (
          <button type="button" className="btn btn-sm" onClick={onOpen}>
            {isViewer ? 'Full report' : 'Full scouting report'}<Icon name="arrow-right" />
          </button>
        )}
      </div>
      <ol className="focus-list focus-list-compact">
        {views.map((view, i) => (
          <li key={view.key} className="focus-item">
            <span className="focus-num num" aria-hidden="true">{i + 1}</span>
            <div className="focus-body">
              <p className="focus-headline">{view.headline}</p>
              <FocusStat view={view} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

// The report's own version of the same three items: each can show its reasoning.
function NextSession({ views, heading }) {
  const [openKey, setOpenKey] = useState(null);
  const baseId = useId();
  return (
    <section className="coach-block" aria-labelledby={`${baseId}-h`}>
      <h3 className="coach-h" id={`${baseId}-h`}>{heading}</h3>
      <ol className="focus-list">
        {views.map((view, i) => {
          const open = openKey === view.key;
          const whyId = `${baseId}-why-${i}`;
          return (
            <li key={view.key} className="focus-item">
              <span className="focus-num num" aria-hidden="true">{i + 1}</span>
              <div className="focus-body">
                <p className="focus-headline">{view.headline}</p>
                <div className="focus-meta">
                  <FocusStat view={view} />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-expanded={open}
                    aria-controls={open ? whyId : undefined}
                    onClick={() => setOpenKey(open ? null : view.key)}
                  >
                    Why?<span className="sr-only"> {view.stat}</span><Icon name="chevron-down" className="ico-chev" />
                  </button>
                </div>
                {open && <p className="focus-why" id={whyId}>{view.why}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ─── Scorecard ───────────────────────────────────────────────────────────────
// The player's numbers against the textbook bands in this file's header
// (VPIP 18-28, PFR 12-22, VPIP-PFR gap ≤ 5, AF 1.5-4, W$SD ≥ 50). `max` only
// sets where a value falls along the track. A number is only called above,
// below or in range once the sample is big enough for the checks above to have
// judged it; W$SD is not shown at all before then, as it never was.
const GAP_HELP = 'VPIP minus PFR: the share of hands entered without raising. A small gap means most hands played were raised.';
const SCORE = [
  { key: 'vpip', label: <Term k="vpip">VPIP</Term>, name: 'VPIP', lo: 18, hi: 28, max: 100, range: '18–28%', fmt: fmtPct },
  { key: 'pfr', label: <Term k="pfr">PFR</Term>, name: 'PFR', lo: 12, hi: 22, max: 60, range: '12–22%', fmt: fmtPct },
  { key: 'gap', label: <Term help={GAP_HELP} label="VPIP–PFR gap">VPIP–PFR gap</Term>, name: 'VPIP–PFR gap', lo: 0, hi: 5, max: 60, range: '5% or less', fmt: fmtPct },
  { key: 'af', label: <Term k="af">AF</Term>, name: 'AF', lo: 1.5, hi: 4, max: 6, range: '1.5–4', fmt: fmtAF },
  { key: 'wsd', label: <Term k="wsd">W$SD</Term>, name: 'W$SD', lo: 50, hi: 100, max: 100, range: '50% or more', fmt: fmtPct },
];

function scoreValues(p) {
  const shown = (p.handsHistory || []).filter(h => h.wasShown);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const enoughHands = (p.handsDealt || 0) >= FULL_SAMPLE;
  const enoughShowdowns = shown.length >= MIN_SHOWDOWNS;
  return {
    showdowns: shown.length,
    vpip: { v: num(p.vpip), judged: enoughHands },
    pfr: { v: num(p.pfr), judged: enoughHands },
    gap: { v: num(p.vpip) != null && num(p.pfr) != null ? +(p.vpip - p.pfr).toFixed(1) : null, judged: enoughHands },
    af: { v: num(p.af), judged: enoughHands && (p.totalCalls || 0) + (p.totalBetsRaises || 0) >= 20 },
    wsd: { v: enoughShowdowns ? 100 * shown.filter(h => h.won).length / shown.length : null, judged: enoughShowdowns },
  };
}

function Scorecard({ player }) {
  const values = scoreValues(player);
  return (
    <div className="score-grid">
      {SCORE.map(m => {
        const { v, judged } = values[m.key];
        const state = v == null ? 'none' : !judged ? 'early' : v < m.lo ? 'below' : v > m.hi ? 'above' : 'in';
        const at = v == null ? 0 : Math.max(0, Math.min(100, (m.key === 'af' && v === 99 ? 1 : v / m.max) * 100));
        const text = v == null ? '—' : m.fmt(v);
        const few = m.key === 'wsd' ? `${plural(values.showdowns, 'showdown')} so far` : 'Too few hands to judge';
        const words = {
          none: m.key === 'wsd' ? few : 'no data yet',
          early: `too few hands to judge against the textbook range of ${m.range}`,
          below: `below the textbook range of ${m.range}`,
          above: `above the textbook range of ${m.range}`,
          in: `inside the textbook range of ${m.range}`,
        }[state];
        return (
          <div key={m.key} className="score">
            <div className="score-top">
              <span className="stat-label">{m.label}</span>
              <span className="score-val num">{text}</span>
            </div>
            <div className="score-meter" role="img" aria-label={`${m.name} ${text}, ${words}`}>
              <span className="score-band" style={{ '--from': `${(m.lo / m.max) * 100}%`, '--w': `${((m.hi - m.lo) / m.max) * 100}%` }} />
              {v != null && <span className="score-mark" style={{ '--at': `${at}%` }} />}
            </div>
            <div className="score-foot">
              <span>Textbook {m.range}</span>
              {state === 'in' && <span className="score-state score-in"><Icon name="check" />In range</span>}
              {state === 'above' && <span className="score-state"><Icon name="arrow-up" />Above</span>}
              {state === 'below' && <span className="score-state"><Icon name="arrow-down" />Below</span>}
              {(state === 'early' || (state === 'none' && m.key === 'wsd')) && <span>{few}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Findings ────────────────────────────────────────────────────────────────

// A list of titles; each opens to its reasoning. The toggle is a button whose
// hit area covers the row; the stat names in the title are separate controls
// above it, so each explains itself on its own hover or focus only.
function FindingList({ findings, tone, openSet, onToggle, speak }) {
  const baseId = useId();
  return (
    <ul className="finding-list">
      {findings.map((f, i) => {
        const open = openSet.has(f.title);
        const bodyId = `${baseId}-b${i}`;
        const titleId = `${baseId}-t${i}`;
        return (
          <li key={f.title} className={`finding ${TONE_CLASS[tone] || ''}`}>
            <div className="finding-head">
              <button
                type="button"
                className="finding-toggle"
                aria-expanded={open}
                aria-controls={open ? bodyId : undefined}
                aria-labelledby={titleId}
                onClick={() => onToggle(f.title)}
              >
                <Icon name="chevron-down" className="ico-chev" />
              </button>
              <ToneIcon tone={tone} />
              <span className="finding-title" id={titleId}><StatText text={speak(f.title)} /></span>
            </div>
            {open && <p className="finding-body" id={bodyId}>{speak(f.body)}</p>}
          </li>
        );
      })}
    </ul>
  );
}

// ─── Sessions ────────────────────────────────────────────────────────────────

function SessionTable({ rows, sessionId }) {
  const newestFirst = rows.slice().reverse();
  const latestId = rows[rows.length - 1]?.id;
  const pct = (v, dp) => (v == null ? '—' : fmtPct(v, dp));
  return (
    <div className="table-wrap">
      <table className="data-table data-table-compact">
        <thead>
          <tr>
            <th className="col-sticky">Session</th>
            <th className="num">Net</th>
            <th className="num">Hands</th>
            <th className="num"><Term k="vpip">VPIP</Term></th>
            <th className="num"><Term k="pfr">PFR</Term></th>
            <th className="num"><Term k="af">AF</Term></th>
            <th className="num"><Term k="threeBet">3-Bet</Term></th>
            <th className="num"><Term k="cbet">C-Bet</Term></th>
            <th className="num"><Term k="wtsd">WTSD</Term></th>
          </tr>
        </thead>
        <tbody>
          {newestFirst.map((s, i) => {
            const current = sessionId != null && s.id === sessionId;
            return (
              <tr key={s.id || i} className={current ? 'is-selected' : undefined}>
                <td className="col-sticky">
                  <span className="coach-session-name">{s.date ? fmtDateLong(s.date) : s.fileName}</span>
                  {current && <span className="badge badge-accent">This session</span>}
                  {s.id === latestId && <span className="badge badge-outline">Latest</span>}
                </td>
                <td className={`num ${netClass(s.netChips)}`}>{fmtNet(s.netChips)}</td>
                <td className="num">{fmtChips(s.handsDealt)}</td>
                <td className="num">{pct(s.vpip)}</td>
                <td className="num">{pct(s.pfr)}</td>
                <td className="num">{s.af == null ? '—' : fmtAF(s.af)}</td>
                <td className="num">{pct(s.threeBetPct, 0)}</td>
                <td className="num">{pct(s.cbetPct, 0)}</td>
                <td className="num">{pct(s.wtsdPct, 0)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SessionsPanel({ rows, narratives, sessionId, speak }) {
  const last = rows[rows.length - 1];
  return (
    <div className="coach-stack">
      {/* With one note or none, it sits beside the heading rather than under it. */}
      <section className={narratives.length <= 1 ? 'coach-split' : undefined}>
        <div>
          <h4 className="coach-h">What changed last session</h4>
          <p className="coach-sub">
            {last?.date ? fmtDateLong(last.date) : 'The latest session'} against the average of the {plural(rows.length - 1, 'session')} before it.
          </p>
        </div>
        {narratives.length === 0 ? (
          <p className="empty-inline">No stat moved far enough from that average to call out.</p>
        ) : (
          <ul className="note-list">
            {narratives.map(n => (
              <li key={n.title} className={`callout ${TONE_CLASS[n.kind] || ''}`}>
                <ToneIcon tone={n.kind} />
                <div className="callout-body">
                  <div className="callout-title"><StatText text={speak(n.title)} /></div>
                  <p>{speak(n.body)}</p>
                  {n.focus && (
                    <p className="note-next">
                      <span className="note-next-label">Next time<span className="sr-only">: </span></span>
                      {speak(n.focus)}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h4 className="coach-h">Session by session</h4>
        <p className="coach-sub">{speak('Your stats per session — spot trends and inconsistencies across dates.')}</p>
        <SessionTable rows={rows} sessionId={sessionId} />
      </section>
    </div>
  );
}

// ─── Hands to review ─────────────────────────────────────────────────────────

const STEP_VERB = { fold: 'folded', check: 'checked', call: 'called', bet: 'bet', raise: 'raised to' };

function stepLine(step) {
  const verb = STEP_VERB[step.action] || step.action;
  if (step.action === 'fold' || step.action === 'check') return verb;
  return `${verb} ${fmtChips(step.amount ?? step.delta ?? 0)}`;
}

function stepContext(step) {
  if (step.toCall > 0 && step.action !== 'check') return `facing ${fmtChips(step.toCall)} into ${fmtChips(step.potBefore)} pot`;
  if (step.toCall === 0 && (step.action === 'bet' || step.action === 'raise') && step.potBefore > 0) return `into ${fmtChips(step.potBefore)} pot`;
  return null;
}

function HandSteps({ steps, speak }) {
  if (!steps.length) return <p className="empty-inline">No detailed action log captured for this hand.</p>;
  return (
    <div className="hand-steps">
      <div className="t-label">Action-by-action breakdown</div>
      <ol className="step-list">
        {steps.filter(s => s.verdict).map((step, i) => {
          const context = stepContext(step);
          return (
            <li key={i} className={`callout ${TONE_CLASS[step.verdict.tone] || ''}`}>
              <ToneIcon tone={step.verdict.tone} />
              <div className="callout-body">
                <div className="step-head">
                  <span className="badge badge-outline">{STREET_LABEL[step.street] || step.street}</span>
                  <span className="step-action num">{stepLine(step)}</span>
                  {context && <span className="step-context num">{context}</span>}
                </div>
                <p>{speak(step.verdict.text)}</p>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="t-caption hand-steps-note">
        {speak("Pot odds and equity targets are exact; verdicts are heuristics from general TAG theory — they don't know your opponent or table dynamic.")}
      </p>
    </div>
  );
}

// A hand worth a second look, told with the shared story card: the player's own
// result beside the pot, what the coach noticed, and the graded actions inside.
function ReviewHand({ h, tags, who, isMerged, showYear, expanded, onToggle, log, steps, onReplay, speak }) {
  const result = (
    <span className="hand-result">
      {typeof h.net === 'number' && <span className={`hand-net num ${netClass(h.net)}`}>{who} {fmtNet(h.net)}</span>}
      {h.potSize > 0 && <span className="hand-pot num">pot {fmtChips(h.potSize)}</span>}
    </span>
  );
  const notes = tags.length > 0 && (
    <ul className="hand-notes">
      {tags.map((t, i) => (
        <li key={i} className={`callout ${TONE_CLASS[t.kind] || ''}`}>
          <ToneIcon tone={t.kind} />
          <span className="callout-body">{speak(t.text)}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <BigPotCard h={h} isMerged={isMerged} showYear={showYear} amountNode={result} versus={notes} expanded={expanded} onToggle={onToggle} log={log} onReplay={onReplay}>
      {expanded && <HandSteps steps={steps} speak={speak} />}
    </BigPotCard>
  );
}

const SEARCH_LIMIT = 10;
// Newest session first, then in the order the hands were played.
const byNewest = (a, b) => (b.sessionDate || '').localeCompare(a.sessionDate || '') || a.num - b.num;

function HandsPanel({ player, isMerged, isViewer, showYear, getLog, onReplay, onOpenHands, speak }) {
  const [showAll, setShowAll] = useState(false);
  const [openKey, setOpenKey] = useState(null);
  const [query, setQuery] = useState('');
  const searchId = useId();
  const inputRef = useRef(null);

  const keyHands = useMemo(() => rankKeyHands(player, getLog), [player, getLog]);
  const parsed = useMemo(() => parseHandQuery(query), [query]);
  const matches = useMemo(
    () => (parsed ? (player.handsHistory || []).filter(h => matchesHandQuery(h, parsed)).sort(byNewest) : []),
    [parsed, player.handsHistory],
  );

  const who = isViewer ? 'You' : player.name;
  const searching = query.trim().length > 0;
  const rows = searching
    ? matches.slice(0, SEARCH_LIMIT).map(h => ({ h, tags: tagsForHand(h, player.name, getLog) }))
    : (showAll ? keyHands : keyHands.slice(0, 3));
  const handKey = (h) => `${h.sessionId ?? ''}_${h.num}`;
  const clear = () => { setQuery(''); setOpenKey(null); inputRef.current?.focus(); };
  // What a screen reader hears as the list changes under the search box.
  const status = !searching ? '' : !parsed ? 'Unrecognised query.' : matches.length === 0 ? 'No matching hands found.' : `${plural(matches.length, 'matching hand')}.`;

  return (
    <div className="coach-stack">
      <div className="hands-head">
        <div>
          <h4 className="coach-h">{searching ? 'Search results' : 'Key hands'}</h4>
          <p className="coach-sub">
            {searching
              ? 'Any hand, by number or hole cards, with the same coaching breakdown.'
              : 'Highest-impact hands, weighted by pot size and misplays. Open a hand for the action-by-action breakdown with pot odds.'}
          </p>
        </div>
        <div className="hands-search">
          <label className="sr-only" htmlFor={searchId}>Find a hand by number or hole cards</label>
          <span className="input-wrap">
            <Icon name="search" />
            <input
              ref={inputRef}
              id={searchId}
              className="input"
              type="text"
              inputMode="search"
              autoComplete="off"
              placeholder="Hand 42, or cards: AA, AKs, KQ"
              value={query}
              onChange={e => { setQuery(e.target.value); setOpenKey(null); }}
            />
          </span>
          {searching && (
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Clear search" onClick={clear}>
              <Icon name="x" />
            </button>
          )}
          {onOpenHands && (
            <button type="button" className="btn" onClick={() => onOpenHands(parsed?.type === 'num' ? `#${parsed.num}` : (query.trim() || undefined))}>
              All hands<Icon name="arrow-right" />
            </button>
          )}
        </div>
      </div>
      <p className="sr-only" role="status" aria-live="polite">{status}</p>

      {searching && !parsed && (
        <p className="empty-inline">
          Unrecognised query — try a hand number like <code>42</code>, or hole cards like <code>AA</code>, <code>AKs</code>, <code>KQ</code>.
        </p>
      )}
      {searching && parsed && matches.length === 0 && <p className="empty-inline">No matching hands found.</p>}
      {!searching && keyHands.length === 0 && (
        <p className="empty-inline">
          No hands with known hole cards yet — {isViewer ? 'play more hands' : 'this player needs to reach showdown'} for a per-hand breakdown.
        </p>
      )}

      {rows.length > 0 && (
        <div className="hand-list">
          {rows.map(({ h, tags }) => {
            const key = handKey(h);
            const log = getLog(h);
            const expanded = openKey === key;
            return (
              <ReviewHand
                key={key}
                h={h}
                tags={tags}
                who={who}
                isMerged={isMerged}
                showYear={showYear}
                expanded={expanded}
                onToggle={() => setOpenKey(expanded ? null : key)}
                log={log}
                steps={expanded ? analyzeHandActions(h, player.name, log) : []}
                onReplay={() => onReplay(h, log)}
                speak={speak}
              />
            );
          })}
        </div>
      )}

      {searching && matches.length > SEARCH_LIMIT && (
        <p className="t-caption">Showing the first {SEARCH_LIMIT} of {plural(matches.length, 'matching hand')}.</p>
      )}
      {!searching && keyHands.length > 3 && (
        <div>
          <button type="button" className="btn btn-sm" onClick={() => setShowAll(v => !v)}>
            {showAll ? 'Show fewer' : `Show ${keyHands.length - 3} more`}
          </button>
        </div>
      )}
    </div>
  );
}

// ─── The report ──────────────────────────────────────────────────────────────

// The report's own sections. Two rows of tabs already sit above this point (the
// session's and the player's) and chips already mean "player" and "filter" on
// this screen, so this is a full-width segmented switch: one thumb on a track,
// equal cells. It is a tablist all the same — one tab stop, arrows / Home / End
// move and select. Counts are dropped on a phone (the lists repeat them).
function SectionSwitch({ id, label, tabs, value, onChange }) {
  const listRef = useRef(null);
  function onKeyDown(e) {
    const at = tabs.findIndex(t => t.id === value);
    let to;
    if (e.key === 'ArrowRight') to = (at + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') to = (at - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = tabs.length - 1;
    else return;
    e.preventDefault();
    onChange(tabs[to].id);
    listRef.current?.querySelector(`[data-tab="${tabs[to].id}"]`)?.focus();
  }
  return (
    <div ref={listRef} role="tablist" aria-label={label} className="seg coach-switch" onKeyDown={onKeyDown}>
      {tabs.map(t => {
        const selected = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`${id}-tab-${t.id}`}
            data-tab={t.id}
            className={selected ? 'seg-btn is-active' : 'seg-btn'}
            aria-selected={selected}
            aria-controls={selected ? `${id}-panel-${t.id}` : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => { if (!selected) onChange(t.id); }}
          >
            {t.label}
            {t.count != null && <span className="coach-switch-count only-wide">{fmtChips(t.count)}</span>}
          </button>
        );
      })}
    </div>
  );
}

function Report({ player, isMerged, isViewer, handActionLogs, sessions, playerConfig, sessionId, onOpenHands }) {
  const model = useMemo(() => buildCoachModel(player, sessions, playerConfig), [player, sessions, playerConfig]);
  const [tab, setTab] = useState('work');
  // Strengths and the variance note are short, so they start open; leaks start
  // as a scannable list of titles.
  const [openFindings, setOpenFindings] = useState(() => new Set([...model.wins, ...model.variance].map(f => f.title)));
  const [replay, setReplay] = useState(null);
  const tabsId = useId();

  const getLog = useCallback(
    (h) => handActionLogs[h.sessionId ? `${h.sessionId}_${h.num}` : h.num] ?? h.actionLog ?? [],
    [handActionLogs],
  );
  const toggleFinding = (title) => setOpenFindings(prev => {
    const next = new Set(prev);
    if (next.has(title)) next.delete(title); else next.add(title);
    return next;
  });

  const name = player.name;
  const speak = useMemo(() => voiceFor(isViewer, name), [isViewer, name]);
  const title = isViewer ? 'Coaching report' : 'Scouting report';
  const intro = (
    <>
      How {isViewer ? 'you' : name} played — and what poker theory says about it.
      {isMerged && ' Numbers are aggregated across the selected sessions.'}{' '}
      {isViewer
        ? 'Every hand dealt to this player is in the dataset, so preflop entry decisions are graded too.'
        : "Action-by-action breakdowns are only available for hands this player took to showdown — preflop folds don't reveal cards."}
    </>
  );

  if ((player.handsDealt || 0) < MIN_HANDS) {
    return (
      <div className="coach">
        <header className="coach-head">
          <h2 className="section-heading">{title}</h2>
        </header>
        <div className="empty-state">
          <Icon name="target" />
          <div className="empty-title">Not enough hands yet ({fmtChips(player.handsDealt || 0)} dealt)</div>
          <p className="empty-body">
            {isViewer
              ? `Coaching feedback needs at least ${MIN_HANDS} hands to be meaningful — play more or merge more sessions to populate this view.`
              : `Coaching feedback needs at least ${MIN_HANDS} hands to be meaningful — this view fills in once ${name} has played more, or more sessions are merged.`}
          </p>
        </div>
      </div>
    );
  }

  const views = model.focus.map(item => focusView(item, speak, model.lastSession));
  const mainLeaks = model.leaks.filter(f => !model.positional.has(f));
  const seatLeaks = model.leaks.filter(f => model.positional.has(f));
  const hasSessions = model.perSessionStats.length >= 2;
  const smallSample = (player.handsDealt || 0) < FULL_SAMPLE;

  const tabs = [
    { id: 'work', label: 'Work on', count: model.leaks.length },
    { id: 'well', label: 'Doing well', count: model.wins.length },
    ...(hasSessions ? [{ id: 'sessions', label: 'Sessions', count: model.perSessionStats.length }] : []),
    { id: 'hands', label: 'Hands' },
  ];
  const activeTab = tabs.some(t => t.id === tab) ? tab : 'work';

  return (
    <div className="coach">
      {replay && (
        <HandReplayer
          log={replay.log}
          hand={replay.hand}
          heroName={name}
          heroCards={replay.heroCards}
          context={replay.hand.sessionDate ? fmtDateLong(replay.hand.sessionDate) : null}
          onClose={() => setReplay(null)}
        />
      )}

      <header className="coach-head">
        <h2 className="section-heading">{title}</h2>
        <p className="section-sub">{intro}</p>
      </header>

      <div className="coach-top">
        {views.length > 0 && <NextSession views={views} heading={isViewer ? 'Your next session' : `${name}'s next session`} />}
        <section className="coach-block">
          <h3 className="coach-h">{isViewer ? 'Your style' : `${name}'s style`}</h3>
          <p className="coach-style-name">{model.archetype.name}</p>
          <p className="coach-prose">{speak(model.archetype.body)}</p>
          <div className="score-head">
            <span className="t-label">Against the textbook</span>
            <span className="t-caption">Rules of thumb for 6–9 handed home games, not solver output.</span>
          </div>
          <Scorecard player={player} />
          {smallSample && (
            <p className="t-caption">Based on {plural(player.handsDealt, 'hand')}: most checks need at least {FULL_SAMPLE}, so read these as a rough guide.</p>
          )}
        </section>
      </div>

      <SectionSwitch id={tabsId} label={`${title} sections`} tabs={tabs} value={activeTab} onChange={setTab} />

      <TabPanel tabs={tabsId} value={activeTab} className="coach-panel">
        {activeTab === 'work' && (
          <div className="coach-stack">
            {model.leaks.length === 0 ? (
              <p className="empty-inline">No major leaks detected — numbers are within healthy bands. Focus on hand-reading and position from here.</p>
            ) : (
              <>
                {mainLeaks.length > 0 && <FindingList findings={mainLeaks} tone="leak" openSet={openFindings} onToggle={toggleFinding} speak={speak} />}
                {seatLeaks.length > 0 && (
                  <section>
                    <h4 className="coach-h">By position</h4>
                    <FindingList findings={seatLeaks} tone="leak" openSet={openFindings} onToggle={toggleFinding} speak={speak} />
                  </section>
                )}
              </>
            )}
            {model.variance.length > 0 && (
              <section>
                <h4 className="coach-h">Variance, not a leak</h4>
                <FindingList findings={model.variance} tone="variance" openSet={openFindings} onToggle={toggleFinding} speak={speak} />
              </section>
            )}
          </div>
        )}

        {activeTab === 'well' && (
          model.wins.length === 0
            ? <p className="empty-inline">No clear strengths jumped out yet. With more hands the picture sharpens.</p>
            : <FindingList findings={model.wins} tone="good" openSet={openFindings} onToggle={toggleFinding} speak={speak} />
        )}

        {activeTab === 'sessions' && hasSessions && (
          <SessionsPanel rows={model.perSessionStats} narratives={model.narratives} sessionId={sessionId} speak={speak} />
        )}

        {activeTab === 'hands' && (
          <HandsPanel
            player={player}
            isMerged={isMerged}
            isViewer={isViewer}
            showYear={model.showYear}
            getLog={getLog}
            onReplay={(hand, log) => setReplay({ hand, log, heroCards: hand.c1 && hand.c2 ? [hand.c1, hand.c2] : null })}
            onOpenHands={onOpenHands}
            speak={speak}
          />
        )}
      </TabPanel>
    </div>
  );
}

// The coaching report for one player — a scouting report when it is not the
// viewer. Renders flat (no panel of its own).
//   player, isMerged, isViewer, handActionLogs, sessions, playerConfig   as before
//   sessionId     the open session's id in a single-session view → "This session"
//   onOpenHands   (query?) => void: opens the player's Hands section
export default function CoachingReport({
  player,
  isMerged = false,
  isViewer = false,
  handActionLogs = {},
  sessions = [],
  playerConfig = null,
  sessionId = null,
  onOpenHands = null,
}) {
  if (!player) return null;
  // Keyed by player: open rows, the active tab and the search start fresh for each person.
  return (
    <Report
      key={player.name}
      player={player}
      isMerged={isMerged}
      isViewer={isViewer}
      handActionLogs={handActionLogs}
      sessions={sessions}
      playerConfig={playerConfig}
      sessionId={sessionId}
      onOpenHands={onOpenHands}
    />
  );
}
