// Rollerz platform boundary.
//
// This is the ONLY module that talks to the Rollerz SDK, and the only
// place that knows what a round is worth. The rest of the game never
// computes a payout: it receives an outcome from here and narrates it.
//
// Flow per round:   play(stake) -> [game plays out] -> reportResult -> collect
//
// Every amount crossing this boundary is a whole number in MINOR UNITS
// (the SDK's convention). Format with formatAmount() before showing it.

export const ENGINE = 'SINGLE_SHOT';

// Single Shot preset. Its ladder of bands decides the spread of outcomes;
// 'ragency' is the widest one (0 … 49.98x), which suits a five-place
// tournament with a prize wheel. Everything downstream reads the ladder
// off the live result, so switching this needs no other change.
export const PREFERRED_PRESET = 'ragency';

// Session is over; every later call fails too.
export const SESSION_END_CODES = [
  'SESSION_EXPIRED',
  'PLAYER_UNAUTHORIZED',
  'SERVER_UNAUTHORIZED',
  'LAUNCH_CREDENTIAL_MISSING',
];

const PENDING_KEY = 'thecut-open-round';

let sdk = null;
let rag = null;
let session = null;
let cheatList = null;
let closed = false;

// ------------------------------------------------------------------
//  Amount formatting (mirrors @rollerz/framework's formatAmount, which
//  is npm-only; this game ships without a bundler)
// ------------------------------------------------------------------

export function formatAmount(minor, currency) {
  const c = currency || (session && session.currency) || {};
  const p = Number.isFinite(c.precision) ? c.precision : 2;
  const group = c.grouping != null ? c.grouping : ',';
  const dec = c.decimal != null ? c.decimal : '.';
  const n = Math.round(Number(minor) || 0);
  const neg = n < 0;
  const abs = Math.abs(n);
  const div = Math.pow(10, p);
  const whole = Math.floor(abs / div);
  let out = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, group);
  if (p > 0) out += dec + String(abs - whole * div).padStart(p, '0');
  return `${neg ? '-' : ''}${c.prefix || ''}${out}${c.suffix || ''}`;
}

// ------------------------------------------------------------------
//  Connect
// ------------------------------------------------------------------

export function sdkPresent() {
  return !!window.RollerzSDK;
}

export function ragencyPresent() {
  return !!window.ragency;
}

/**
 * init + openGame + preset + test outcomes. Throws on failure; the caller
 * shows the error screen and can call connect() again to retry.
 */
export async function connect({ platformEvents, enableLogging = false } = {}) {
  if (!window.RollerzSDK) {
    const e = new Error('Could not reach the Rollerz SDK. Check your connection and try again.');
    e.code = 'SDK_SCRIPT_MISSING';
    throw e;
  }
  sdk = window.RollerzSDK;
  rag = window.ragency || null;

  if (!session) {
    // init() throws if it already ran; a retry only needs openGame().
    try {
      await sdk.init({ engineId: sdk.Engines[ENGINE], enableLogging, platformEvents });
    } catch (err) {
      if (!/already initialized/i.test(err && err.message ? err.message : '')) throw err;
    }
  }

  session = await sdk.openGame();

  // Prefer the wide ladder when the engine publishes it.
  if (session.presets && session.presets[PREFERRED_PRESET] && session.preset !== PREFERRED_PRESET) {
    try {
      await sdk.setPreset(PREFERRED_PRESET);
      session = sdk.getSession() || session;
    } catch {
      // Not switchable here: carry on with the session's own preset.
    }
  }

  // Test outcomes exist only on demo launches of non-production servers.
  try {
    const res = await sdk.getCheats();
    cheatList = (res && res.cheats) || null;
  } catch {
    cheatList = null;
  }

  return session;
}

export function getSession() {
  return session;
}

export function getCurrency() {
  return session ? session.currency : null;
}

export function getMode() {
  return session ? session.mode : 'demo';
}

export function getPresetName() {
  return session ? session.preset || session.defaultPreset || null : null;
}

export function getCheats() {
  return cheatList;
}

export function getChoice() {
  return (session && session.defaultChoice) || 'shot';
}

/** Stake amounts the session allows, in minor units. */
export function getPlayAmounts() {
  if (!sdk || !session) return [];
  try {
    return sdk.getPlayAmounts();
  } catch {
    return [];
  }
}

/** Balance in minor units, kept in step with every play/collect. */
let balance = 0;
export function getBalance() {
  return balance;
}
function setBalance(v) {
  if (Number.isFinite(v)) balance = v;
  return balance;
}

export async function refreshBalance() {
  if (!sdk || !session) return balance;
  try {
    const player = await sdk.getPlayer();
    return setBalance(player.balance);
  } catch {
    return balance;
  }
}

// ------------------------------------------------------------------
//  The payout ladder (for display only — never for computing a win)
// ------------------------------------------------------------------

function findLadder(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 3) return null;
  const keys = ['payouts', 'bands', 'ladder', 'multiples', 'multipliers'];
  for (const k of keys) {
    const v = obj[k];
    if (Array.isArray(v) && v.length > 1 && v.every((n) => typeof n === 'number')) {
      return v.slice().sort((a, b) => a - b);
    }
  }
  for (const v of Object.values(obj)) {
    const nested = findLadder(v, depth + 1);
    if (nested) return nested;
  }
  return null;
}

let ladderCache = null;

/** The preset's bands, lowest to highest, or null if not discoverable. */
export function getLadder() {
  if (ladderCache) return ladderCache;
  const name = getPresetName();
  if (session && session.presets && name && session.presets[name]) {
    ladderCache = findLadder(session.presets[name]);
  }
  return ladderCache;
}

function rememberLadder(roundData) {
  if (!ladderCache && roundData && roundData.params) {
    ladderCache = findLadder(roundData.params);
  }
}

// ------------------------------------------------------------------
//  Rounds
// ------------------------------------------------------------------

function savePending(roundId) {
  try {
    if (roundId) localStorage.setItem(PENDING_KEY, roundId);
    else localStorage.removeItem(PENDING_KEY);
  } catch {}
}

function readPending() {
  try {
    return localStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
}

/**
 * A round left open by a reload or a crash blocks the next play. Collect
 * it quietly on startup. Always safe: collect is idempotent.
 */
export async function settleAbandonedRound() {
  const id = readPending();
  if (!id || !sdk || !session) return null;
  try {
    const collected = await sdk.collect(id);
    savePending(null);
    setBalance(collected.balance);
    return collected;
  } catch {
    savePending(null); // not ours to collect any more
    return null;
  }
}

// A session closes after ~900s idle. One round of this game spans five
// holes and makes no SDK calls in between, so a slow player could outlive
// it and lose the collect. A cheap read keeps it warm while a round is
// open; if it expires anyway, the collect path says so and the round is
// still settled server-side.
const KEEPALIVE_MS = 240000;
let keepAlive = null;

function startKeepAlive() {
  stopKeepAlive();
  keepAlive = setInterval(() => {
    if (sdk && session) sdk.getPlayer().catch(() => {});
  }, KEEPALIVE_MS);
}

function stopKeepAlive() {
  if (keepAlive) clearInterval(keepAlive);
  keepAlive = null;
}

/**
 * Play one round. The stake is committed on the server here, and the
 * result decides everything the game will show.
 *
 * @returns {{roundId, stake, multiple, payout, band, totalWinAmount, balance, mode}}
 */
export async function playRound(stake, { cheat } = {}) {
  if (!sdk || !session) throw new Error('Not connected');
  const opts = { choice: getChoice() };
  if (cheat) opts.cheat = cheat;

  const result = await sdk.play(stake, opts);
  startKeepAlive();
  savePending(result.roundId);
  setBalance(result.balance);
  rememberLadder(result.data);

  const d = result.data || {};
  const multiple = Number(d.multiple != null ? d.multiple : d.payout) || 0;
  return {
    roundId: result.roundId,
    stake: result.playAmount != null ? result.playAmount : stake,
    multiple,
    payout: Number(d.payout) || 0,
    band: Number(d.band) || 0,
    totalWinAmount: result.totalWinAmount || 0,
    balance: result.balance,
    mode: session.mode,
  };
}

/**
 * End the round and pay the win. Retried internally: a repeat collect for
 * the same round is safe and the SDK shares an in-flight call.
 */
export async function collectRound(roundId, { attempts = 3 } = {}) {
  if (!sdk) throw new Error('Not connected');
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const collected = await sdk.collect(roundId);
      stopKeepAlive();
      savePending(null);
      setBalance(collected.balance);
      return collected;
    } catch (err) {
      lastErr = err;
      if (isSessionEnd(err)) break;
      await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
  }
  throw lastErr;
}

// ------------------------------------------------------------------
//  Ragency — reports what the PLAYER SEES, computed from the game's own
//  state, so the platform can verify the show matches the result.
// ------------------------------------------------------------------

export function ragencyUpdate(win) {
  if (!rag) return;
  try {
    rag.updateWin(win);
  } catch {}
}

export function ragencyReset() {
  if (!rag) return;
  try {
    rag.updateWin({ winAmount: 0 });
  } catch {}
}

export function ragencyReport(win) {
  if (!rag) return null;
  try {
    return rag.reportResult(win);
  } catch {
    return null;
  }
}

export function ragencyLogging(on) {
  if (!rag || !rag.setLogging) return;
  try {
    rag.setLogging(on);
  } catch {}
}

// ------------------------------------------------------------------
//  Telemetry
// ------------------------------------------------------------------

export function log(level, event, data) {
  if (!sdk || !sdk.log) return;
  try {
    sdk.log(level, event, data);
  } catch {}
}

export function logScore(data) {
  if (!sdk || !sdk.log || !sdk.log.score) return;
  try {
    sdk.log.score(data);
  } catch {}
}

// ------------------------------------------------------------------
//  Errors
// ------------------------------------------------------------------

export function isSessionEnd(err) {
  return !!(err && err.code && SESSION_END_CODES.includes(err.code));
}

/** Send the player back to the platform lobby after a session-end error. */
export function exitToLobby(err) {
  const url = (err && err.lobbyUrl) || null;
  if (!url) return false;
  try {
    window.open(url, err.exitTarget === 'parent' ? '_parent' : '_self');
    return true;
  } catch {
    return false;
  }
}

/** A player-facing sentence for any thrown error. */
export function describeError(err) {
  if (!err) return 'Something went wrong.';
  switch (err.code) {
    case 'SDK_SCRIPT_MISSING':
    case 'BRIDGE_READY_TIMEOUT':
    case 'BRIDGE_NOT_READY':
      return 'Could not connect to the game server.';
    case 'OPEN_TIMEOUT':
      return 'Opening the game took too long.';
    case 'ROUND_OPEN':
      return 'A previous round is still open. Please reload the game.';
    case 'PLAY_IN_PROGRESS':
      return 'Still finishing the last request — one moment.';
    case 'LAUNCH_KEY_IN_USE':
      return 'The game is already open in another window.';
    case 'BLOCKED_TERRITORY':
      return err.message || 'This game is not available from your location.';
    case 'ENGINE_NOT_AVAILABLE':
      return 'This game’s math engine is unavailable right now.';
    case 'RECOVER_REQUIRED':
    case 'CLIENT_TIMEOUT':
      return 'We lost track of that request. Please reload the game.';
    default:
      return (err && err.message) || 'Something went wrong.';
  }
}

/** True when retrying the same action is sensible. */
export function isRetryable(err) {
  if (!err || !err.code) return true;
  return !['BLOCKED_TERRITORY', 'RECOVER_REQUIRED', 'ROUND_OPEN', ...SESSION_END_CODES].includes(
    err.code
  );
}

export async function closeGame() {
  if (!sdk || closed) return;
  closed = true;
  try {
    await sdk.close();
  } catch {}
}
