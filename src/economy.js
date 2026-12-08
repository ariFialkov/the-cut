// Outcome mapping.
//
// The server decides what a round pays; this module decides how the game
// TELLS that story. Nothing here computes money. Given the exact multiple
// the Rollerz Single Shot engine returned, it picks the finishing
// position, who gets cut on which hole, and what the prize wheel shows —
// then the existing choreography (bots hitting around the player, the
// wheel braking) makes that outcome happen on screen.
//
//   multiple >= 2    -> 1st: survives to the wheel, which shows the multiple
//   1 <= multiple < 2 -> 2nd: cut in the head-to-head (hole 4)
//   0 <  multiple < 1 -> 3rd: cut in the time race (hole 3)
//   multiple == 0     -> 4th or 5th: cut on hole 2 or hole 1
//
// The thresholds pick the story only. Every number the player is shown
// comes from the exact multiple, so the two can never disagree.

import { shuffle } from './rng.js';

export const CHAMPION_MIN = 2; // at or above this, the player wins the tournament
export const RUNNER_UP_MIN = 1; // [1, 2) is a runner-up finish

// Used only when the live preset's ladder cannot be read off the session.
const FALLBACK_LADDER = [0, 0.25, 0.5, 0.8, 1, 1.2, 1.5, 2, 5, 10, 25, 49.98];

export const WHEEL_SECTORS = 12;

export function finishFromMultiple(multiple, rng) {
  if (multiple >= CHAMPION_MIN) return 1;
  if (multiple >= RUNNER_UP_MIN) return 2;
  if (multiple > 0) return 3;
  return rng() < 0.5 ? 4 : 5;
}

/**
 * The script for one game, derived from the round's paid multiple.
 * botFinish[i] is the finishing position of bot i (0..3).
 */
export function makeRigFromMultiple(multiple, rng) {
  const playerFinish = finishFromMultiple(multiple, rng);
  const rest = [1, 2, 3, 4, 5].filter((p) => p !== playerFinish);
  // Finals honors: the player may only take the semifinal when they are
  // scripted to lose the final, so the bot can open with a shot the
  // player provably cannot beat.
  const semiWinnerIsPlayer = playerFinish === 2 ? rng() < 0.5 : false;
  return { playerFinish, botFinish: shuffle(rng, rest), semiWinnerIsPlayer, multiple };
}

/** Full standings (positions 1..5): 'P' for the player, 0..3 for bots. */
export function finalStandings(rig) {
  const arr = [{ id: 'P', pos: rig.playerFinish }];
  rig.botFinish.forEach((pos, i) => arr.push({ id: i, pos }));
  return arr.sort((a, b) => a.pos - b.pos);
}

// ------------------------------------------------------------------
//  Prize wheel (hole 5)
// ------------------------------------------------------------------

function championValues(ladder) {
  const src = Array.isArray(ladder) && ladder.length ? ladder : FALLBACK_LADDER;
  const vals = src.filter((v) => v >= CHAMPION_MIN).sort((a, b) => a - b);
  return vals.length ? vals : FALLBACK_LADDER.filter((v) => v >= CHAMPION_MIN);
}

/**
 * Lay out the wheel for a champion's bonus shot. The sectors are the
 * preset's champion-range bands (commonest at the bottom of the ladder),
 * and the sector the ball will stop on carries the EXACT multiple the
 * round paid — so the wheel never shows a number the payout contradicts.
 */
export function buildWheelSectors(ladder, exactMultiple, rng, n = WHEEL_SECTORS) {
  const vals = championValues(ladder);
  // weight the ladder so low bands fill most of the wheel
  const weights = vals.map((_, i) => vals.length - i);
  const total = weights.reduce((a, b) => a + b, 0);

  let sectors = [];
  vals.forEach((v, i) => {
    const count = Math.max(1, Math.round((weights[i] / total) * n));
    for (let k = 0; k < count; k++) sectors.push(v);
  });
  while (sectors.length > n) sectors.splice(sectors.lastIndexOf(vals[0]), 1);
  while (sectors.length < n) sectors.push(vals[0]);

  sectors = shuffle(rng, sectors);
  const winIdx = Math.floor(rng() * n) % n;
  sectors[winIdx] = exactMultiple;
  return { sectors, winIdx };
}

// ------------------------------------------------------------------
//  Cosmetic opponent prizes
// ------------------------------------------------------------------

function pickInRange(ladder, lo, hi, rng) {
  const src = Array.isArray(ladder) && ladder.length ? ladder : FALLBACK_LADDER;
  const band = src.filter((v) => v >= lo && v < hi);
  if (!band.length) return lo;
  return band[Math.floor(rng() * band.length) % band.length];
}

/**
 * What an OPPONENT's prize is shown as. Flavour only — no opponent is a
 * real wallet, and the player's own prize always comes from the round.
 */
export function cosmeticMultiple(pos, ladder, rng) {
  if (pos === 1) return pickInRange(ladder, CHAMPION_MIN, Infinity, rng);
  if (pos === 2) return pickInRange(ladder, RUNNER_UP_MIN, CHAMPION_MIN, rng);
  if (pos === 3) return pickInRange(ladder, 0.01, RUNNER_UP_MIN, rng);
  return 0;
}

// ------------------------------------------------------------------
//  Per-hole bot choreography (unchanged: distances only, never money)
// ------------------------------------------------------------------

/**
 * Given the player's actual distance this round, produce each alive bot's
 * scripted distance so the right golfer misses the cut.
 * round: 0..3 (round r eliminates finishing position 5-r).
 */
export function botDistances(rig, round, playerDist, aliveBotIdxs, rng) {
  const elimPos = 5 - round;
  const P = Math.max(playerDist, 0.6);
  const out = new Map();

  if (rig.playerFinish === elimPos) {
    // Player's story ends here: every remaining bot sneaks inside them.
    const fracs = aliveBotIdxs.map(() => 0.2 + rng() * 0.68).sort((a, b) => a - b);
    aliveBotIdxs.forEach((bi, k) => {
      out.set(bi, Math.max(0.3, fracs[k] * P * 0.93));
    });
    return out;
  }

  // Otherwise the scripted bot blows it; everyone else lands around the player.
  const outDist = P * (1.12 + rng() * 0.3) + 1.5 + rng() * 4;
  for (const bi of aliveBotIdxs) {
    if (rig.botFinish[bi] === elimPos) {
      out.set(bi, outDist);
    } else {
      let d = P * (0.5 + rng() * 0.58);
      d = Math.min(d, outDist - 1.2);
      d = Math.max(d, 0.3);
      out.set(bi, d);
    }
  }
  return out;
}
