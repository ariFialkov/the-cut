// DOM layer: menus, HUD, lobby, leaderboard, results. main.js drives it.

import { fmtDist, yd } from './clubs.js';
import { formatAmount } from './rollerz.js';

export function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

const $ = (id) => document.getElementById(id);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Inline SVG icons (fill: currentColor) — no emoji anywhere in the UI.
export const ICO = {
  flag: '<svg class="ico" viewBox="0 0 24 24"><path d="M6 2h2v20H6zM8 3.5l11 3.2L8 10z"/></svg>',
  wet: '<svg class="ico" viewBox="0 0 24 24"><path d="M12 2s-6 7.4-6 12a6 6 0 0 0 12 0c0-4.6-6-12-6-12z"/></svg>',
  coin: '<span class="coin"></span>',
};

export class UI {
  constructor() {
    this.el = {
      menu: $('menu'),
      hud: $('hud'),
      howto: $('howto'),
      lobby: $('lobby'),
      lobbyList: $('lobby-list'),
      lobbyStatus: $('lobby-status'),
      board: $('board'),
      boardTitle: $('board-title'),
      boardList: $('board-list'),
      cutLine: $('cut-line'),
      banner: $('banner'),
      bannerBig: $('banner-big'),
      bannerSub: $('banner-sub'),
      results: $('results'),
      feedback: $('feedback'),
      shotResult: $('shot-result'),
      stepper: $('stepper'),
      swingHint: $('swing-hint'),
      aimLeft: $('aim-left'),
      aimRight: $('aim-right'),
      clubPrev: $('club-prev'),
      clubNext: $('club-next'),
      styleRow: $('style-row'),
      ffwd: $('ffwd'),
      btnPlay: $('btn-play'),
      toast: $('toast'),
      trail: $('trail'),
      conn: $('conn'),
      connMsg: $('conn-msg'),
      connSpinner: $('conn-spinner'),
      connRetry: $('conn-retry'),
      connLobby: $('conn-lobby'),
      devPanel: $('devpanel'),
      devCheat: $('dev-cheat'),
    };
    this.trailCtx = this.el.trail.getContext('2d');
    this._sizeTrail();
    addEventListener('resize', () => this._sizeTrail());

    $('btn-howto').addEventListener('click', () => this.el.howto.classList.remove('hidden'));
    $('btn-howto-close').addEventListener('click', () => this.el.howto.classList.add('hidden'));

    // Stakes and balance are the platform's, in minor units. Nothing is
    // known until the session opens.
    this.stakes = [];
    this.bet = 0;
    this.balance = 0;
    this.currency = null;
    this._buildStepper();
    this._buildJoystick();
  }

  // virtual joystick for cart driving: x = steer, y = throttle (+1 fwd)
  _buildJoystick() {
    this.joy = { x: 0, y: 0, active: false };
    const base = $('joystick');
    const knob = $('joy-knob');
    const R = 42;
    const setKnob = (dx, dy) => {
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    };
    const update = (e) => {
      const r = base.getBoundingClientRect();
      let dx = e.clientX - (r.left + r.width / 2);
      let dy = e.clientY - (r.top + r.height / 2);
      const len = Math.hypot(dx, dy);
      if (len > R) {
        dx = (dx / len) * R;
        dy = (dy / len) * R;
      }
      setKnob(dx, dy);
      const dead = (v) => (Math.abs(v) < 0.14 ? 0 : v);
      this.joy.x = dead(dx / R);
      this.joy.y = dead(-dy / R);
    };
    base.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.joy.active = true;
      try {
        base.setPointerCapture(e.pointerId);
      } catch {}
      update(e);
    });
    base.addEventListener('pointermove', (e) => {
      if (this.joy.active) update(e);
    });
    const end = () => {
      this.joy.active = false;
      this.joy.x = 0;
      this.joy.y = 0;
      setKnob(0, 0);
    };
    base.addEventListener('pointerup', end);
    base.addEventListener('pointercancel', end);
  }

  showJoystick(v) {
    $('joystick').classList.toggle('hidden', !v);
    if (!v) {
      this.joy.active = false;
      this.joy.x = 0;
      this.joy.y = 0;
      $('joy-knob').style.transform = 'translate(-50%, -50%)';
    }
  }

  _sizeTrail() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.el.trail.width = innerWidth * dpr;
    this.el.trail.height = innerHeight * dpr;
    this.trailCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ---------- menu ----------
  money(minor) {
    return formatAmount(minor, this.currency);
  }

  /** Stakes come from the session; the chips are built once it is open. */
  setStakes(amounts, currency, defaultAmount) {
    this.currency = currency;
    this.stakes = Array.isArray(amounts) ? amounts.slice().sort((a, b) => a - b) : [];
    this.bet = this.stakes.includes(defaultAmount) ? defaultAmount : this.stakes[0] || 0;
    const row = $('bet-row');
    row.innerHTML = '';
    for (const amount of this.stakes) {
      const chip = document.createElement('div');
      chip.className = 'bet-chip';
      chip.textContent = this.money(amount);
      chip.dataset.bet = String(amount);
      chip.addEventListener('click', () => {
        if (amount > this.balance) return;
        this.bet = amount;
        this._refreshChips();
        this.onBetChange && this.onBetChange(amount);
      });
      row.appendChild(chip);
    }
    this._refreshChips();
  }

  _refreshChips() {
    document.querySelectorAll('.bet-chip').forEach((c) => {
      const v = Number(c.dataset.bet);
      c.classList.toggle('sel', v === this.bet);
      c.classList.toggle('broke', v > this.balance);
    });
  }

  setBalance(b) {
    this.balance = b;
    $('menu-balance').textContent = this.money(b);
    $('hud-balance').textContent = this.money(b);
    // keep the selection affordable
    const affordable = this.stakes.filter((x) => x <= b);
    if (this.bet > b) this.bet = affordable.length ? affordable[affordable.length - 1] : this.stakes[0] || 0;
    this._refreshChips();
    const broke = !this.stakes.length || b < this.stakes[0];
    this.el.btnPlay.disabled = broke;
    this.el.btnPlay.textContent = broke ? 'NOT ENOUGH BALANCE' : 'TEE OFF';
  }

  setPaytable(html) {
    const el = $('paytable');
    if (el) el.innerHTML = html;
  }

  /** Lock the menu while a play request is in flight. */
  setPlayBusy(busy, label) {
    this.el.btnPlay.disabled = busy || !this.stakes.length || this.balance < (this.stakes[0] || 0);
    if (busy) this.el.btnPlay.textContent = label || 'DEALING IN…';
    else this.setBalance(this.balance);
  }

  // ---------- connection / fatal ----------
  showConnecting(msg = 'Connecting…') {
    this.el.conn.classList.remove('hidden');
    this.el.connSpinner.classList.remove('hidden');
    this.el.connMsg.textContent = msg;
    this.el.connRetry.classList.add('hidden');
    this.el.connLobby.classList.add('hidden');
  }

  showConnError(msg, { onRetry, onLobby } = {}) {
    this.el.conn.classList.remove('hidden');
    this.el.connSpinner.classList.add('hidden');
    this.el.connMsg.textContent = msg;
    this.el.connRetry.classList.toggle('hidden', !onRetry);
    this.el.connLobby.classList.toggle('hidden', !onLobby);
    this.el.connRetry.onclick = onRetry || null;
    this.el.connLobby.onclick = onLobby || null;
  }

  hideConn() {
    this.el.conn.classList.add('hidden');
  }

  /** Test-outcome picker; only shown where the server offers cheats. */
  buildDevPanel(outcomes) {
    if (!outcomes || !outcomes.length) return;
    this.el.devPanel.classList.remove('hidden');
    this.el.devCheat.innerHTML = '<option value="">Random</option>';
    for (const name of outcomes) {
      const o = document.createElement('option');
      o.value = name;
      o.textContent = name;
      this.el.devCheat.appendChild(o);
    }
  }

  getCheat() {
    const v = this.el.devCheat && this.el.devCheat.value;
    return v || undefined;
  }

  setMenuHoleInfo(text) {
    $('menu-hole-info').textContent = text;
  }

  showMenu() {
    this.el.menu.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
    this.el.results.classList.add('hidden');
    this.el.board.classList.add('hidden');
  }

  // ---------- lobby ----------
  async runLobby(roster, ourIdx) {
    this.el.menu.classList.add('hidden');
    this.el.lobby.classList.remove('hidden');
    this.el.lobbyList.innerHTML = '';
    this.el.lobbyStatus.textContent = 'Searching…';
    const add = (p, you) => {
      const li = document.createElement('li');
      li.innerHTML = `<span class="dot" style="background:${p.shirt}"></span><span class="${you ? 'you' : ''}">${p.name}${you ? ' (you)' : ''}</span>`;
      this.el.lobbyList.appendChild(li);
    };
    add(roster[ourIdx], true);
    await sleep(500);
    for (let i = 0; i < roster.length; i++) {
      if (i === ourIdx) continue;
      add(roster[i], false);
      this.el.lobbyStatus.textContent = `${this.el.lobbyList.children.length} / 5 players`;
      await sleep(340 + Math.random() * 420);
    }
    this.el.lobbyStatus.textContent = 'Lobby full — good luck!';
    await sleep(900);
    this.el.lobby.classList.add('hidden');
  }

  // ---------- HUD ----------
  _buildStepper() {
    this.el.stepper.innerHTML = '';
    const labels = ['1', '2', '3', '4', ICO.flag];
    for (let i = 0; i < 5; i++) {
      const d = document.createElement('div');
      d.className = 'step';
      d.innerHTML = labels[i];
      this.el.stepper.appendChild(d);
    }
  }

  setStep(cur, playerDeadAt = -1) {
    [...this.el.stepper.children].forEach((d, i) => {
      d.className = 'step';
      if (playerDeadAt >= 0 && i >= playerDeadAt) d.classList.add('dead');
      else if (i < cur) d.classList.add('done');
      else if (i === cur) d.classList.add('cur');
    });
  }

  showHud() {
    this.el.hud.classList.remove('hidden');
    this.el.menu.classList.add('hidden');
  }

  setHole(num, name, lengthM, par = 3) {
    $('hud-hole-num').textContent = `HOLE ${num}`;
    $('hud-hole-name').textContent = `“${name}” · par ${par} · ${yd(lengthM)} yd`;
  }

  // "STROKE 2" line under the hole name (null hides)
  setStrokeInfo(text) {
    const el = $('hud-stroke');
    el.classList.toggle('hidden', !text);
    if (text) el.textContent = text;
  }

  // running race clock in seconds (null hides)
  setRaceTimer(sec) {
    const el = $('race-timer');
    el.classList.toggle('hidden', sec === null);
    if (sec !== null) el.textContent = fmtTime(sec);
  }

  // right-side status rows: [{color, text, done}] (null hides)
  setStatusRows(rows) {
    const el = $('race-status');
    el.classList.toggle('hidden', !rows);
    if (!rows) return;
    el.innerHTML = '';
    for (const r of rows) {
      const d = document.createElement('div');
      d.className = 'rs-row' + (r.done ? ' in' : '');
      d.innerHTML = `<span class="rs-dot" style="background:${r.color}"></span>${r.text}`;
      el.appendChild(d);
    }
  }

  setPinDist(m) {
    $('hud-pin').textContent = yd(m);
  }

  // relDeg: wind direction relative to camera forward, degrees.
  // The arrow glyph points up (away from camera) at 0.
  setWind(mph, relDeg) {
    $('hud-wind').textContent = Math.round(mph);
    $('wind-arrow').style.transform = `rotate(${relDeg}deg)`;
    $('pill-wind').style.opacity = mph < 1 ? 0.45 : 1;
  }

  // carryM: style-adjusted landing distance; for the putter pass the pin
  // distance and it reads as the line length
  setClub(club, carryM, styleLabel) {
    $('club-name').textContent = club.name.toUpperCase();
    $('club-carry').textContent =
      club.id === 'PT'
        ? `${fmtDist(carryM)} putt`
        : `${yd(carryM)} yd${styleLabel ? ' · ' + styleLabel.toLowerCase() : ''}`;
  }

  // styleKey shows + highlights the wedge style row; null hides it
  setStyleRow(styleKey, onPick) {
    const row = this.el.styleRow;
    row.classList.toggle('hidden', !styleKey);
    if (!styleKey) return;
    row.querySelectorAll('.style-btn').forEach((b) => {
      b.classList.toggle('sel', b.dataset.style === styleKey);
      b.onclick = () => onPick(b.dataset.style);
    });
  }

  showFfwd(v) {
    this.el.ffwd.classList.toggle('hidden', !v);
    if (!v) this.el.ffwd.classList.remove('held');
  }

  setControlsVisible(v) {
    const method = v ? 'remove' : 'add';
    this.el.aimLeft.classList[method]('hidden');
    this.el.aimRight.classList[method]('hidden');
    document.querySelector('.club-select').classList[method]('hidden');
    this.el.swingHint.classList[method]('hidden');
    document.querySelector('.hud-pills').classList[method]('hidden');
    if (!v) this.el.styleRow.classList.add('hidden');
  }

  showFeedback(text, color = '#fff', ms = 1300) {
    const f = this.el.feedback;
    f.textContent = text;
    f.style.color = color;
    f.classList.remove('hidden');
    // retrigger animation
    f.style.animation = 'none';
    void f.offsetWidth;
    f.style.animation = '';
    clearTimeout(this._fbT);
    this._fbT = setTimeout(() => f.classList.add('hidden'), ms);
  }

  showShotResult(html, ms = 2400) {
    const s = this.el.shotResult;
    s.innerHTML = html;
    s.classList.remove('hidden');
    clearTimeout(this._srT);
    this._srT = setTimeout(() => s.classList.add('hidden'), ms);
  }

  async showBanner(big, sub = '', ms = 1600) {
    this.el.bannerBig.textContent = big;
    this.el.bannerSub.textContent = sub;
    this.el.banner.classList.remove('hidden');
    this.el.banner.style.animation = 'none';
    void this.el.banner.offsetWidth;
    this.el.banner.style.animation = '';
    await sleep(ms);
    this.el.banner.classList.add('hidden');
  }

  toast(text, ms = 1800) {
    this.el.toast.textContent = text;
    this.el.toast.classList.remove('hidden');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => this.el.toast.classList.add('hidden'), ms);
  }

  // ---------- swing trail ----------
  drawTrail(pts, phase) {
    const ctx = this.trailCtx;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (!pts || pts.length < 2) return;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = phase === 'fwd' ? 'rgba(53,224,124,0.9)' : 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    // ball marker at the start point
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  clearTrail() {
    this.trailCtx.clearRect(0, 0, innerWidth, innerHeight);
  }

  // ---------- leaderboard ----------
  // rows: [{name, color, label, isPlayer, cut}] pre-sorted; label is HTML
  async showBoard(title, rows, showCutLine) {
    this.el.boardTitle.textContent = title;
    this.el.board.classList.remove('hidden');
    this.el.cutLine.classList.add('hidden');
    const list = this.el.boardList;
    list.innerHTML = '';
    const items = rows.map((r, i) => {
      const li = document.createElement('li');
      if (r.isPlayer) li.classList.add('me');
      if (r.cut) li.classList.add('cutrow');
      li.innerHTML = `<span class="rank">${i + 1}</span><span class="dot" style="background:${r.color}"></span><span>${r.name}</span><span class="dist">${r.label}</span>`;
      list.appendChild(li);
      return li;
    });
    for (const li of items) {
      await sleep(230);
      li.classList.add('show');
    }
    if (showCutLine) {
      await sleep(450);
      this.el.cutLine.classList.remove('hidden');
    }
  }

  hideBoard() {
    this.el.board.classList.add('hidden');
  }

  // ---------- results ----------
  // Amounts here are minor units straight off the round result.
  showResults({ pos, win, stake, multiple, balance, standings, wheel, onAgain, onMenu }) {
    const r = this.el.results;
    r.classList.remove('hidden');
    const ordinal = ['1st', '2nd', '3rd', '4th', '5th'][pos - 1];
    $('results-title').textContent = win > 0 ? (pos === 1 ? 'CHAMPION' : 'IN THE MONEY') : 'CUT';
    const posEl = $('results-pos');
    posEl.textContent = ordinal;
    posEl.className = 'results-pos ' + (pos === 1 ? 'win' : win > 0 ? '' : 'lose');
    const wheelEl = $('results-wheel');
    wheelEl.classList.toggle('hidden', !wheel);
    if (wheel) wheelEl.textContent = `WHEEL ×${fmtMult(wheel)}`;
    $('results-payout').innerHTML =
      win > 0
        ? `+${this.money(win)} <span class="dim">· ×${fmtMult(multiple)} on ${this.money(stake)}</span>`
        : `${this.money(stake)} stake lost`;
    const ul = $('results-standings');
    ul.innerHTML = '';
    standings.forEach((s) => {
      const li = document.createElement('li');
      if (s.isPlayer) li.classList.add('me');
      li.innerHTML = `<span class="pos">${['1st', '2nd', '3rd', '4th', '5th'][s.pos - 1]}</span><span class="dot" style="background:${s.color};width:12px;height:12px;border-radius:50%;align-self:center;flex:none"></span><span>${s.name}</span><span class="prize">${s.prize > 0 ? '+' + this.money(s.prize) : ''}</span>`;
      ul.appendChild(li);
    });
    $('results-balance').textContent = this.money(balance);
    $('btn-again').onclick = () => {
      r.classList.add('hidden');
      onAgain();
    };
    $('btn-menu').onclick = () => {
      r.classList.add('hidden');
      onMenu();
    };
  }
}

/** Trim a multiple for display: 2, 1.25, 49.98 — never 2.00 or 4.8700. */
export function fmtMult(m) {
  const n = Number(m) || 0;
  return String(Math.round(n * 100) / 100);
}
