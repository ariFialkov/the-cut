# ⛳ The Cut

A 3D golf betting game for the **Rollerz platform**, playable on mobile and
desktop. All money is settled by the platform's Single Shot math engine; the
game only narrates the outcome.

Five golfers tee it up on five procedurally generated par-3s. Each hole is a
closest-to-the-pin contest — the golfer furthest from the pin **misses the cut**
and is eliminated. Outlast the field and take the top prize.

## Running it

The game is a fully static site — no build step. Serve the repo root with any
static server and open it:

```bash
python3 -m http.server 8000
# -> http://localhost:8000
```

Opened with no launch parameters against the **testing** SDK environment, the
page runs as a demo session with a play balance, so local development needs
nothing else. Production refuses an unlaunched page: there, the platform
launches the game in an iframe.

Everything except the SDK is served locally (Three.js is vendored in `lib/`).
The two Rollerz scripts in `index.html` must point at the same environment:

```html
<script src="https://test.rollerz.dev/sdk/sdk.global.js"></script>
<script src="https://test.rollerz.dev/ragency/ragency.global.js"></script>
```

Swap `test.rollerz.dev` for `prod.rollerz.dev` before shipping. That is the
only change needed to go live.

> Requires a browser with import-map support (Chrome 89+, Safari 16.4+, Firefox 108+).

## How to play

| Action | Mobile | Desktop |
|---|---|---|
| Aim | hold the left / right edge of the screen | `A` / `D` |
| Change club | ‹ › buttons | `Q` / `E` (or buttons) |
| Swing | drag **down**, then push **up** through the ball in one motion | click-drag, same motion |

The caddie pre-selects a club from the pin distance, elevation change and wind —
you can always override it. The forward stroke is graded on four axes:

- **Straightness** — a stroke skewed right slices, skewed left hooks.
- **Cleanliness** — wobbles and zig-zags bleed carry distance.
- **Pace** — too fast hits a low screamer, too slow balloons the ball.
- **Smoothness** — jerky speed changes spray your aim inside a scatter cone.

Wind, elevated or sunken greens, island greens, forced carries, canyons and
bunker complexes are all generated per hole — most holes want a moment of
thought before you pull a club.

Each hole of a game is a different contest:

1. **Closest to the pin** — one swing, furthest from the pin is cut.
2. **Stroke play** — a full hole (usually a par 4): play until you hole out
   (1.1 m gimme, water costs a penalty drop). Most strokes is cut; ties go to
   the longest tee shot.
3. **Time race** — a full par 4 against the clock, and between shots you
   **drive a golf cart** to your ball (virtual joystick on mobile, W-A-S-D on
   desktop: throttle, steer, brake; water slows you down). Once you reach the
   green the cart parks and the last stretch is on foot. Slowest to hole out
   is cut. No fast-forward here — time is the score.
4. **Head-to-head** — closest to the pin; the semifinal winner hits second.
5. **The Wheel** — the champion's shot at the prize wheel, which carries the
   round's multiplier. It plays like a dart board: balls stick where they
   land, and the wheel brakes so the paying sector stops under the ball.

## The betting model

**The platform decides every payout. This game never computes money.**

Each round is one play on the Rollerz **Single Shot** engine
(`sdk.Engines.SINGLE_SHOT`), a single-request engine: the stake goes to the
server, and the result comes back with the multiple it pays. The five-hole
tournament is pure presentation layered on that one number.

```
TEE OFF -> sdk.play(stake) -> multiple
             |
             +-- map to a finishing position, play 5 holes to reach it
             |
        ragency.reportResult(what the screen showed)
             |
        sdk.collect(roundId)  <- this is what pays the win
```

The outcome mapping (`src/economy.js`) is monotone, so a better finish always
pays more:

| Paid multiple | Finish | Story |
|---|---|---|
| `>= 2` | 1st | survives to the wheel, which shows the multiple |
| `[1, 2)` | 2nd | cut in the head-to-head (hole 4) |
| `(0, 1)` | 3rd | cut in the time race (hole 3) |
| `0` | 4th or 5th | cut on hole 2 or hole 1 |

The thresholds pick the *story* only. Every number shown to the player comes
from the exact multiple the round paid, so the two can never disagree:

- **The wheel is the champion's multiplier**, not a bonus on a base. Its
  sectors are the preset's champion-range bands, and the sector the ball stops
  on carries the exact multiple paid. The wheel brakes to land it there.
- Opponent prizes on the standings are flavour, clearly derived from the
  ladder; only the player's own prize is real.
- Balance comes from the session, then from each `play`/`collect` result.
  Nothing is stored locally.

### RTP is the preset's, not the game's

RTP now belongs to the platform. Single Shot publishes its ladders in
`session.presets`, and the game reads whichever is in force — switching
presets needs no other code change. `PREFERRED_PRESET` in `src/rollerz.js`
selects one:

| Preset | Bands | RTP |
|---|---|---|
| `classic` | 0, 0.5, 1, 2, 5, 20 | 0.95 |
| `steady` | 0, 0.5, 1, 1.5, 2, 3 | 0.95 |
| `spiky` | 0, 1, 2, 5, 20, 100 | 0.95 |
| `always-pays` | 0.2, 0.5, 1, 2, 5 | 0.95 |
| `ragency` (current) | 0, 0.25, 0.5, 0.8, 1, 1.2, 1.5, 2, 5, 10, 25, 49.98 | **~0.99** |

`ragency` is the current default: its 12 bands give the richest wheel and the
finest spread of finishes. Note its published probabilities put ~99% RTP and a
middle-heavy shape on the game — with it, the player finishes 2nd or 3rd about
90% of rounds, is cut early only ~6%, and wins the tournament ~4%. A 95%
preset such as `classic` makes eliminations far more dramatic. Confirm the
intended preset with the Rollerz team before launch.

### Ragency

`ragency.global.js` verifies that what the game showed matches what the server
settled. The game reports **its own** computation of the shown payout — the
wheel's sector value times the stake — never a copy of the result, so a
mismatch would be a real bug. `updateWin` fires as the round progresses, and
`reportResult` once before `collect`. A mismatch is logged (and surfaced as
`client_ragency_mismatch`); the player is still paid the server's amount.

One non-obvious detail: report the multiplier as **`winAmount / stake`**, not
the engine's raw `data.multiple`. Ragency derives what it expects from the
rounded payout, so a band paying `24991` on a `500` stake is `49.982x` even
though `data.multiple` reads `49.98112964…`. Sending the raw multiple is
flagged as a payout mismatch even when the money is exactly right.

### Errors and recovery

`src/rollerz.js` is the only module that touches the SDK. It handles the codes
the docs call out: session-end codes send the player to `err.lobbyUrl`,
connection failures get a retry button, `collect` retries with backoff (a
repeat collect for the same round is safe), and a round left open by a reload
is collected on the next startup so it cannot block the next play.

### Testing a specific outcome

On a demo launch off production, the server offers test outcomes. The game
shows a picker (top centre) listing `NO_WIN`, `TOP_BAND` and `BAND_0`…
`BAND_11`; pick one and the next round lands in that band. The picker only
appears where `sdk.getCheats()` answers, so it is absent in production.

## Code map

```
index.html            shell, DOM for all screens, import map
styles.css            all UI styling
sw.js                 asset cache (network-first; the backend is live)
manifest.json         PWA manifest
lib/three.module.js   vendored Three.js
src/
  main.js       orchestrator: renderer, camera rig, game state machine
  course.js     procedural hole generation (terrain, hazards, dressing)
  physics.js    ball flight (drag/lift/curve/wind), bounce & roll, club calibration
  swing.js      swing gesture capture + stroke analysis → shot parameters
  golfer.js     low-poly golfer construction + pose/animation rig
  cart.js       golf cart / boat transform
  rollerz.js    the ONLY module that talks to the Rollerz SDK (money lives here)
  economy.js    maps the paid multiple to a finishing position + wheel layout
  ui.js         DOM manipulation for every screen
  sfx.js        WebAudio synth (no audio assets)
  rng.js        seeded RNG + value noise
tools/gen_icons.py    regenerates the PWA icons (stdlib only)
```

### Debug hooks

Append `?debug` for console logging of the round, the rigged script and
per-hole results (and Ragency's own `[Ragency]` lines). `?seed=N` pins course
generation. `window.__thecut` exposes `phase`, `balance`, `round`, `stakes`,
`cheats`, `setCheat(name)`, `autoSwing(quality)`, `autopilot` and
`startGame(stake)` for automated testing. There is no way to force a payout
from the client: the outcome is the server's, so use a test outcome instead.
