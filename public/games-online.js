/* 昕屿 · 多人游戏厅前端（五子棋 / 斗地主 / 谁是卧底 / 你画我猜） */
(() => {
  'use strict';
  const root = document.getElementById('xyGames');
  if (!root) return;

  const API_BASE = String(window.LH_API_BASE || '').replace(/\/+$/, '');
  const IS_WEB = /^https?:$/.test(location.protocol);
  const store = {
    get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };

  const GAMES = [
    { id: 'gomoku', name: '五子棋', glyph: '⚫', desc: '双人在线对弈 · 15×15 棋盘，先连五子获胜', players: '2 人' },
    { id: 'doudizhu', name: '斗地主', glyph: '🃏', desc: '三人斗地主 · 叫分抢地主，先出完手牌获胜', players: '3 人' },
    { id: 'undercover', name: '谁是卧底', glyph: '🕵️', desc: '4–8 人传词推理 · 轮流描述，投票找出卧底', players: '4–8 人' },
    { id: 'draw', name: '你画我猜', glyph: '🎨', desc: '2–8 人实时画板 · 轮流作画，抢答得分', players: '2–8 人' },
  ];
  const GAME_DESC = Object.fromEntries(GAMES.map((g) => [g.id, g.desc]));
  const RANK_NAMES = { 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王' };
  const SUITS = ['♠', '♥', '♣', '♦'];
  const COMBO_NAMES = { single: '单张', pair: '对子', triple: '三张', triple_single: '三带一', triple_pair: '三带二', straight: '顺子', pair_straight: '连对', airplane: '飞机', airplane_single: '飞机带单', airplane_pair: '飞机带对', four_two_single: '四带二', four_two_pair: '四带两对', bomb: '炸弹', rocket: '王炸' };

  let me = null;
  let active = false;
  let inited = false;
  let initStarted = false;
  let room = null;
  let stream = null;
  let reconnectTimer = 0;
  let lobbyTimer = 0;
  let lobbyRooms = [];
  let selectedCards = new Set();
  let drawColor = '#1f2b26';
  let drawWidth = 6;
  let drawPts = [];
  let drawDrawing = false;
  let drawLastFlush = 0;
  let timerTick = 0;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const apiUrl = (p) => API_BASE + p;

  function notify(msg, kind) {
    const el = document.createElement('div');
    el.className = 'og-toast' + (kind === 'ok' ? ' is-ok' : '');
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => { el.classList.add('is-out'); }, 1900);
    setTimeout(() => el.remove(), 2300);
  }

  // 应用内确认框：不用 window.confirm，避免安卓 WebView 弹出“网址为 file:// 的网页显示”
  async function askGameConfirm(title, desc, okText) {
    if (typeof window.LHAskConfirm === 'function') {
      return !!(await window.LHAskConfirm({
        title: title || '确认操作？',
        desc: desc || '',
        okText: okText || '确定',
        cancelText: '取消',
        danger: true,
      }));
    }
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(22,32,26,.36);';
      const card = document.createElement('div');
      card.style.cssText = 'width:min(360px,100%);padding:20px;border-radius:20px;background:#f7fbf8;color:#1f2b26;box-shadow:0 24px 60px rgba(20,35,25,.25);font-family:inherit;';
      const h = document.createElement('div');
      h.style.cssText = 'font-size:17px;font-weight:700;margin-bottom:6px;';
      h.textContent = title || '确认操作？';
      card.appendChild(h);
      if (desc) {
        const d = document.createElement('div');
        d.style.cssText = 'font-size:13px;color:#63756a;line-height:1.6;margin-bottom:14px;';
        d.textContent = desc;
        card.appendChild(d);
      }
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;';
      const cancel = document.createElement('button');
      cancel.type = 'button'; cancel.textContent = '取消';
      cancel.style.cssText = 'border:0;border-radius:12px;padding:10px 16px;background:#e8efea;color:#31443a;font-size:14px;';
      const ok = document.createElement('button');
      ok.type = 'button'; ok.textContent = okText || '确定';
      ok.style.cssText = 'border:0;border-radius:12px;padding:10px 16px;background:#c6483d;color:#fff;font-size:14px;font-weight:600;';
      row.appendChild(cancel); row.appendChild(ok); card.appendChild(row); wrap.appendChild(card); document.body.appendChild(wrap);
      const done = (v) => { wrap.remove(); resolve(v); };
      cancel.onclick = () => done(false);
      ok.onclick = () => done(true);
      wrap.onclick = (e) => { if (e.target === wrap) done(false); };
    });
  }

  async function api(path, opts = {}) {
    const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    if (IS_WEB) headers['X-Requested-With'] = 'liaohuier-web';
    const savedToken = store.get('lh_token');
    if (savedToken) headers.Authorization = 'Bearer ' + savedToken;
    const init = { method: opts.method || 'GET', headers, credentials: IS_WEB ? 'same-origin' : 'omit', cache: 'no-store' };
    if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    const res = await fetch(apiUrl(path), init);
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok || !data || data.ok === false) {
      const err = new Error((data && (data.msg || data.error)) || ('请求失败 ' + res.status));
      err.code = data && data.code;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /* ---------------- 入口与房间切换 ---------------- */
  function init() {
    if (initStarted) return;
    initStarted = true;
    root.innerHTML = '<div class="og-loading">游戏厅加载中…</div>';
    (async () => {
      try {
        const d = await api('/api/auth/me');
        me = d.user;
      } catch (e) {
        root.innerHTML = '<div class="og-loading">' + esc(e.message || '请先登录') + '</div>';
        initStarted = false;
        return;
      }
      inited = true;
      const saved = store.get('xy_game_room');
      if (saved && /^\d{4,10}$/.test(saved)) {
        try {
          const d = await api('/api/games/rooms/' + saved);
          if (d.room && !d.room.left) { enterRoom(d.room); return; }
        } catch {}
        store.del('xy_game_room');
      }
      await loadLobby();
    })();
  }

  async function loadLobby() {
    clearTimeout(lobbyTimer);
    if (!root) return;
    if (!room) root.innerHTML = '<div class="og-loading">加载房间列表…</div>';
    try {
      const d = await api('/api/games/rooms');
      lobbyRooms = d.rooms || [];
    } catch (e) {
      lobbyRooms = [];
      if (!room) root.innerHTML = '<div class="og-loading">' + esc(e.message || '加载失败') + '</div>';
      lobbyTimer = setTimeout(() => { if (active && !room) loadLobby(); }, 5000);
      return;
    }
    if (!room) renderLobby();
    lobbyTimer = setTimeout(() => { if (active && !room) loadLobby(); }, 5000);
  }

  function enterRoom(r) {
    clearTimeout(lobbyTimer);
    room = r;
    selectedCards.clear();
    stopDraw();
    if (room && room.id) store.set('xy_game_room', room.id);
    renderRoom();
    connectRoomStream(room.id);
  }

  function stopStream() {
    clearTimeout(reconnectTimer);
    if (stream) {
      try { stream.ctrl.abort(); } catch {}
      stream = null;
    }
  }

  async function leaveRoom() {
    const id = room && room.id;
    stopStream();
    room = null;
    selectedCards.clear();
    stopDraw();
    store.del('xy_game_room');
    if (id) { try { await api('/api/games/rooms/' + id + '/leave', { method: 'POST' }); } catch {} }
    await loadLobby();
  }

  function xyGamesOpen() {
    active = true;
    if (!inited) { init(); return; }
    if (room) refreshAndStream();
    else loadLobby();
  }
  function xyGamesBlur() {
    active = false;
    stopStream();
    clearTimeout(lobbyTimer);
  }
  window.xyGamesOpen = xyGamesOpen;
  window.xyGamesBlur = xyGamesBlur;

  async function refreshAndStream() {
    if (!room) return;
    const id = room.id;
    try {
      const d = await api('/api/games/rooms/' + id);
      if (!d.room || d.room.left) { room = null; store.del('xy_game_room'); await loadLobby(); return; }
      room = d.room;
      renderRoom();
      connectRoomStream(id);
    } catch (e) {
      if (e.status === 404) { room = null; store.del('xy_game_room'); await loadLobby(); }
      else scheduleReconnect(id);
    }
  }

  function scheduleReconnect(id) {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      if (!active || !room || room.id !== id) return;
      refreshAndStream();
    }, 1500);
  }

  function connectRoomStream(id) {
    stopStream();
    const ctrl = new AbortController();
    const myStream = { ctrl, closed: false };
    stream = myStream;
    (async () => {
      const headers = { Accept: 'text/event-stream' };
      if (IS_WEB) headers['X-Requested-With'] = 'liaohuier-web';
      const savedToken = store.get('lh_token');
      if (savedToken) headers.Authorization = 'Bearer ' + savedToken;
      let res;
      try {
        res = await fetch(apiUrl('/api/games/rooms/' + id + '/events'), { headers, cache: 'no-store', credentials: IS_WEB ? 'same-origin' : 'omit', signal: ctrl.signal });
      } catch { if (stream === myStream && !ctrl.signal.aborted) scheduleReconnect(id); return; }
      if (stream !== myStream || ctrl.signal.aborted) return;
      if (!res.ok || !res.body) { scheduleReconnect(id); return; }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done || stream !== myStream || ctrl.signal.aborted) break;
          buf += dec.decode(value, { stream: true });
          let idx;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            const raw = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            handleSseFrame(raw);
          }
          if (buf.length > 512 * 1024) buf = '';
        }
      } catch {}
      if (stream === myStream && !ctrl.signal.aborted) scheduleReconnect(id);
    })();
  }

  function handleSseFrame(raw) {
    let event = 'message';
    const dataLines = [];
    for (const line of raw.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (!dataLines.length) return;
    let data;
    try { data = JSON.parse(dataLines.join('\n')); } catch { return; }
    if (event === 'game:state') applyRoom(data);
    else if (event === 'game:draw') handleIncomingStroke(data && data.stroke);
  }

  function applyRoom(r) {
    if (!r) return;
    if (room && r.id !== room.id) return;
    if (r.left) { room = null; store.del('xy_game_room'); loadLobby(); return; }
    room = r;
    renderRoom();
  }

  /* ---------------- 操作 ---------------- */
  async function postAction(body, opts = {}) {
    if (!room) return null;
    try {
      const d = await api('/api/games/rooms/' + room.id + '/action', { method: 'POST', body });
      if (d.room) applyRoom(d.room);
      return d;
    } catch (e) {
      if (!opts.silent) notify(e.message || '操作失败');
      if (e.status === 404) { room = null; store.del('xy_game_room'); loadLobby(); }
      return null;
    }
  }
  async function startGame() {
    if (!room) return;
    try {
      const d = await api('/api/games/rooms/' + room.id + '/start', { method: 'POST' });
      if (d.room) applyRoom(d.room);
    } catch (e) { notify(e.message || '开始失败'); }
  }
  async function joinRoom(code) {
    const id = String(code || '').trim();
    if (!/^\d{4,10}$/.test(id)) { notify('请输入正确的房间号'); return; }
    try {
      const d = await api('/api/games/rooms/' + id + '/join', { method: 'POST', body: {} });
      stopStream();
      enterRoom(d.room);
    } catch (e) { notify(e.message || '加入失败'); }
  }
  async function createRoom(game) {
    try {
      const d = await api('/api/games/rooms', { method: 'POST', body: { game } });
      stopStream();
      enterRoom(d.room);
    } catch (e) { notify(e.message || '创建失败'); }
  }

  /* ---------------- 大厅 ---------------- */
  function renderLobby() {
    const cards = GAMES.map((g) => `
      <div class="og-game-tile" data-tile="${g.id}">
        <div class="og-tile-glyph">${g.glyph}</div>
        <div class="og-tile-main">
          <div class="og-tile-head"><b>${g.name}</b><span>${g.players}</span></div>
          <p>${g.desc}</p>
          <button class="og-btn og-btn-primary og-btn-sm" data-action="create" data-game="${g.id}">创建房间</button>
        </div>
      </div>`).join('');
    const list = lobbyRooms.length ? lobbyRooms.map((r) => `
      <div class="og-room-row">
        <div><b>${esc(r.gameName)}</b><span>房间 ${esc(r.id)} · ${r.playerCount}/${r.maxPlayers} 人 · 房主 ${esc(r.hostName)}</span></div>
        <button class="og-btn og-btn-ghost og-btn-sm" data-action="join-code" data-code="${esc(r.id)}">加入</button>
      </div>`).join('') : '<div class="og-empty">还没有活跃房间，选一个游戏开一桌吧。</div>';
    root.innerHTML = `
      <div class="og-shell">
        <div class="og-hero">
          <div>
            <p class="eyebrow">ISLAND ARCADE</p>
            <h2>昕屿游戏厅</h2>
            <p class="og-hero-sub">4 个多人联机游戏 · 创建房间后，把 6 位房间号发给朋友一起玩</p>
          </div>
          <button class="og-btn og-btn-ghost og-btn-sm" data-action="refresh">刷新</button>
        </div>
        <div class="og-voice-banner">
          <div class="og-voice-ico" aria-hidden="true">🎙️</div>
          <div><b>语音厅 · 开麦聊天</b><span>像 TT 语音一样开房间、上麦聊天，8 个麦位，最多 12 人一起连麦</span></div>
          <button class="og-btn og-btn-primary og-btn-sm" data-action="open-voice">进入语音厅</button>
        </div>
        <div class="og-game-grid">${cards}</div>
        <div class="og-join-card">
          <div><b>有房间号？</b><span>输入朋友发来的 6 位房间号直接加入</span></div>
          <div class="og-join-row">
            <input id="ogJoinCode" inputmode="numeric" maxlength="8" placeholder="6 位房间号" autocomplete="off">
            <button class="og-btn og-btn-primary" data-action="join-code">加入房间</button>
          </div>
        </div>
        <div class="og-lobby-list">
          <div class="og-section-head"><b>活跃房间</b><span>每 5 秒自动刷新</span></div>
          ${list}
        </div>
      </div>`;
  }

  /* ---------------- 房间界面 ---------------- */
  function seatName(r, seat) {
    const p = r.players.find((x) => x.seat === seat);
    return p ? p.nickname : '玩家';
  }
  function isMe(r, p) { return me && p.id === me.id; }
  function glyphOf(game) { return (GAMES.find((g) => g.id === game) || {}).glyph || '🎮'; }

  function playersStrip(r) {
    return `<div class="og-players-strip">` + r.players.filter((p) => !p.left).map((p) => {
      let tag = '';
      if (r.game === 'gomoku') tag = (p.score || 0) + ' 胜';
      else if (r.game === 'doudizhu') tag = (r.landlord >= 0 ? (r.landlord === p.seat ? '地主' : '农民') + ' · ' : '') + (p.score || 0) + ' 胜';
      else if (r.game === 'undercover') tag = (r.alive && r.alive.length ? (r.alive[p.seat] ? '存活' : '淘汰') : '') + (r.phase === 'finished' ? ' · ' + (p.score || 0) + ' 胜' : '');
      else if (r.game === 'draw') tag = (p.score || 0) + ' 分';
      const turn = r.status === 'playing' && ((r.game === 'draw' && r.drawerSeat === p.seat) || (r.game !== 'draw' && r.turn === p.seat && r.phase !== 'vote'));
      return `<span class="og-player-chip ${turn ? 'is-turn' : ''} ${p.online ? '' : 'is-offline'}"><i>${esc((p.nickname || '玩').slice(0, 1))}</i><span><b>${esc(p.nickname)}${isMe(r, p) ? '（你）' : ''}</b>${tag ? `<em>${esc(tag)}</em>` : ''}</span></span>`;
    }).join('') + `</div>`;
  }

  function roomHeader(r) {
    return `
      <div class="og-room-head">
        <button class="og-btn og-btn-ghost og-btn-sm" data-action="leave">← 游戏厅</button>
        <div class="og-room-title">
          <span class="og-room-game">${glyphOf(r.game)} ${esc(r.gameName)}</span>
          <button class="og-code-chip" data-action="copy-code" title="点击复制">房间 ${esc(r.id)}</button>
        </div>
        <span class="og-status ${r.status === 'playing' ? 'is-playing' : r.status === 'finished' ? 'is-finished' : ''}">${r.status === 'waiting' ? '等待中' : r.status === 'playing' ? '进行中' : '已结束'}</span>
      </div>
      ${playersStrip(r)}`;
  }

  function waitingPanel(r) {
    const activePlayers = r.players.filter((p) => !p.left).length;
    const enough = activePlayers >= r.minPlayers;
    const isHost = me && r.hostId === me.id;
    const isFinished = r.status === 'finished';
    return `
      <div class="og-wait-card">
        <div class="og-wait-glyph">${glyphOf(r.game)}</div>
        <h3>${esc(r.gameName)} · ${isFinished ? '再来一局' : '等待玩家加入'}</h3>
        <p>${esc(GAME_DESC[r.game] || '')}</p>
        <div class="og-code-big">房间号 <strong>${esc(r.id)}</strong></div>
        <p class="og-sub">${activePlayers}/${r.maxPlayers} 人 · 至少 ${r.minPlayers} 人开始</p>
        <div class="og-wait-actions">
          ${isHost
            ? `<button class="og-btn og-btn-primary" data-action="start" ${enough ? '' : 'disabled'}>${isFinished ? '开始新一局' : '开始游戏'}</button>`
            : `<span class="og-hint">${enough ? '等待房主 ' + esc(seatName(r, r.players.find((p) => p.id === r.hostId)?.seat ?? 0)) + ' 开始游戏…' : '还差 ' + (r.minPlayers - activePlayers) + ' 人，把房间号发给朋友吧'}</span>`}
        </div>
        ${isHost && !enough ? `<p class="og-hint">还差 ${r.minPlayers - activePlayers} 人，把房间号发给朋友吧</p>` : ''}
        <p class="og-tip">同房间玩家进入后会同时自动刷新，不用手动刷新页面。</p>
      </div>`;
  }

  function finishedCommon(r, inner) {
    const isHost = me && r.hostId === me.id;
    return `
      <div class="og-game-card">
        ${inner}
        <div class="og-finished-bar">
          ${isHost ? `<button class="og-btn og-btn-primary" data-action="start">${r.game === 'gomoku' ? '再来一局' : '再开一局'}</button>` : `<span class="og-hint">等待房主开始新一局…</span>`}
          <button class="og-btn og-btn-ghost" data-action="leave">离开房间</button>
        </div>
      </div>`;
  }

  function renderRoom() {
    if (!room) { renderLobby(); return; }
    const r = room;
    let body = '';
    if (r.status === 'waiting') {
      body = waitingPanel(r);
    } else if (r.game === 'gomoku') {
      body = gomokuBody(r);
    } else if (r.game === 'doudizhu') {
      body = doudizhuBody(r);
    } else if (r.game === 'undercover') {
      body = undercoverBody(r);
    } else if (r.game === 'draw') {
      body = drawBody(r);
    }
    root.innerHTML = `<div class="og-shell og-room-shell">${roomHeader(r)}${body}</div>`;
    afterRender();
  }

  /* ---------------- 五子棋 ---------------- */
  function gomokuBody(r) {
    const p0 = r.players.find((p) => p.seat === 0);
    const p1 = r.players.find((p) => p.seat === 1);
    const playing = r.status === 'playing';
    const finished = r.status === 'finished';
    const myReady = (r.readyNext || []).includes(me.id);
    let title = '';
    if (finished) {
      if (r.winner === 'draw') title = '平局';
      else title = seatName(r, r.winner) + (r.winner === r.mySeat ? '（你）' : '') + ' 获胜';
    }
    const turnName = seatName(r, r.turn);
    const amTurn = r.turn === r.mySeat;
    const pill = (p, seat, cls) => `
      <div class="og-playerpill ${playing && r.turn === seat ? 'is-turn' : ''} ${r.winner === seat ? 'is-winner' : ''}">
        <span class="og-stone ${seat === 0 ? 'black' : 'white'}"></span>
        <div><b>${esc(p ? p.nickname : (seat === 0 ? '黑棋' : '白棋'))}${p && isMe(r, p) ? '（你）' : ''}</b><span>${seat === 0 ? '黑棋 · 先手' : '白棋 · 后手'} · ${(p && p.score) || 0} 胜</span></div>
      </div>`;
    return `
      <div class="og-game-card og-gomoku-card">
        <div class="og-match">${pill(p0, 0)}<span class="og-vs">VS</span>${pill(p1, 1)}</div>
        <div class="og-board-wrap">
          <canvas id="ogGoban" width="720" height="720" aria-label="五子棋棋盘"></canvas>
          ${finished ? `<div class="og-result-overlay"><b>${esc(title)}</b><span>${r.winner === 'draw' ? '棋盘下满了，势均力敌' : '五子连珠，漂亮！'}</span></div>` : ''}
        </div>
        <div class="og-turn-line">${playing ? (amTurn ? '轮到你落子' : '等待 ' + esc(turnName) + ' 落子') : (finished ? (myReady ? '你已准备，等待对方…' : '点击“再来一局”继续') : '')}</div>
        ${finished ? `<div class="og-actions-row"><button class="og-btn og-btn-primary" data-action="gomoku-rematch" ${myReady ? 'disabled' : ''}>${myReady ? '已准备 (' + (r.readyNext || []).length + '/2)' : '再来一局 (' + (r.readyNext || []).length + '/2)'}</button></div>` : ''}
        ${playing ? `<div class="og-actions-row"><button class="og-btn og-btn-ghost og-btn-sm" data-action="gomoku-resign">认输</button></div>` : ''}
      </div>`;
  }

  function drawGomokuBoard(r) {
    const canvas = document.getElementById('ogGoban');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const pad = W * 0.075;
    const cell = (W - pad * 2) / 14;
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--goban-bg').trim() || '#F4EBD8';
    const lineCol = getComputedStyle(document.documentElement).getPropertyValue('--goban-line').trim() || '#8F7E61';
    const starCol = getComputedStyle(document.documentElement).getPropertyValue('--goban-star').trim() || '#6F614A';
    ctx.clearRect(0, 0, W, H);
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, bg); grad.addColorStop(1, '#EADCC2');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = lineCol; ctx.lineWidth = 1.4;
    for (let i = 0; i < 15; i++) {
      const pos = pad + i * cell;
      ctx.beginPath(); ctx.moveTo(pad, pos); ctx.lineTo(W - pad, pos); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pos, pad); ctx.lineTo(pos, H - pad); ctx.stroke();
    }
    ctx.fillStyle = starCol;
    for (const y of [3, 7, 11]) for (const x of [3, 7, 11]) {
      ctx.beginPath(); ctx.arc(pad + x * cell, pad + y * cell, 3.6, 0, Math.PI * 2); ctx.fill();
    }
    const board = r.board || [];
    for (let y = 0; y < 15; y++) for (let x = 0; x < 15; x++) {
      const v = board[y * 15 + x];
      if (!v) continue;
      const cx = pad + x * cell, cy = pad + y * cell, rad = cell * 0.42;
      const g = ctx.createRadialGradient(cx - rad * 0.35, cy - rad * 0.35, rad * 0.1, cx, cy, rad * 1.05);
      if (v === 1) { g.addColorStop(0, '#66706B'); g.addColorStop(0.45, '#26312C'); g.addColorStop(1, '#101512'); }
      else { g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.55, '#F1F4F0'); g.addColorStop(1, '#C9D1C9'); }
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = v === 1 ? 'rgba(0,0,0,.28)' : 'rgba(70,90,75,.25)'; ctx.lineWidth = 1; ctx.stroke();
    }
    if (Array.isArray(r.winLine) && r.winLine.length) {
      ctx.strokeStyle = '#E0644F'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath();
      r.winLine.forEach((q, i) => {
        const cx = pad + q.c * cell, cy = pad + q.r * cell;
        if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
      });
      ctx.stroke();
    }
  }

  /* ---------------- 斗地主 ---------------- */
  function renderCard(c, extra = '') {
    const red = c.r <= 15 && (c.s === 1 || c.s === 3);
    const suit = c.r <= 15 ? SUITS[c.s] : '';
    const name = RANK_NAMES[c.r] || String(c.r);
    return `<button type="button" class="og-card ${red ? 'is-red' : ''} ${extra}" data-card="${esc(c.id)}"><span>${esc(name)}</span>${suit ? `<em>${suit}</em>` : ''}</button>`;
  }

  function doudizhuBody(r) {
    const phase = r.phase;
    const mySeat = r.mySeat;
    const hand = r.hand || [];
    for (const id of [...selectedCards]) if (!hand.some((c) => c.id === id)) selectedCards.delete(id);
    const seats = [0, 1, 2].map((seat) => {
      const p = r.players.find((x) => x.seat === seat);
      const isTurn = phase !== 'finished' && r.turn === seat;
      let role = '';
      if (r.landlord >= 0) role = r.landlord === seat ? '地主' : '农民';
      const count = (r.counts && r.counts[seat]) || 0;
      return `<div class="og-dz-seat ${isTurn ? 'is-turn' : ''} ${seat === mySeat ? 'is-me' : ''}">
        <span class="og-dz-seat-name">${seat === r.landlord ? '👑 ' : ''}${esc(p ? p.nickname : '玩家')}${p && isMe(r, p) ? '（你）' : ''}</span>
        <span class="og-dz-seat-meta">${role || '待定'} · 剩 ${count} 张</span>
      </div>`;
    }).join('');

    let main = '';
    if (phase === 'bid') {
      const myTurn = r.turn === mySeat;
      const highest = r.highestBid || 0;
      const bids = [0, 1, 2, 3].map((v) => {
        const dis = !myTurn || (v > 0 && v <= highest);
        const label = v === 0 ? '不叫' : v + ' 分';
        return `<button class="og-btn ${v === 3 ? 'og-btn-primary' : 'og-btn-ghost'} og-btn-sm" data-action="dz-bid" data-bid="${v}" ${dis ? 'disabled' : ''}>${label}</button>`;
      }).join('');
      const bidLine = [0, 1, 2].map((s) => {
        const b = r.bids && r.bids[s];
        return b === null || b === undefined ? '' : `${esc(seatName(r, s))}：${b ? b + ' 分' : '不叫'}`;
      }).filter(Boolean).join(' · ');
      main = `
        <div class="og-bid-panel">
          <h3>叫地主</h3>
          <p>当前最高：<b>${highest ? highest + ' 分（' + esc(seatName(r, r.highestBidder)) + '）' : '还没人叫'}</b></p>
          <div class="og-bid-btns">${bids}</div>
          <p class="og-turn-line">${myTurn ? '轮到你叫分' : '等待 ' + esc(seatName(r, r.turn)) + ' 叫分'}</p>
          ${bidLine ? `<p class="og-sub">${bidLine}</p>` : ''}
        </div>`;
    } else if (phase === 'play') {
      const lp = r.lastPlay;
      const lastHtml = lp
        ? `<div class="og-lastplay"><span>${esc(seatName(r, lp.seat))} 出了 ${COMBO_NAMES[lp.combo.type] || '牌'}</span><div class="og-mini-cards">${lp.cards.map((c) => renderCard(c, 'is-mini')).join('')}</div></div>`
        : `<div class="og-lastplay"><span>新一轮 · 请先出牌</span></div>`;
      const myTurn = r.turn === mySeat;
      main = `
        <div class="og-lastplay-wrap">${lastHtml}${r.bottom && r.bottom.length ? `<div class="og-bottom-cards"><span>地主底牌</span>${r.bottom.map((c) => renderCard(c, 'is-mini')).join('')}</div>` : ''}</div>
        <div class="og-hand-wrap">
          <div class="og-hand-label">你的手牌（${hand.length} 张）${myTurn ? ' · 轮到你出牌' : ''}</div>
          <div class="og-hand">${hand.length ? hand.map((c) => renderCard(c, selectedCards.has(c.id) ? 'is-selected' : '')).join('') : '<span class="og-hint">手牌已出完</span>'}</div>
        </div>
        <div class="og-actions-row">
          <button class="og-btn og-btn-primary" data-action="dz-play" ${myTurn ? '' : 'disabled'}>出牌${selectedCards.size ? ' (' + selectedCards.size + ')' : ''}</button>
          <button class="og-btn og-btn-ghost" data-action="dz-pass" ${myTurn && r.lastPlay ? '' : 'disabled'}>不出</button>
        </div>
        ${r.message ? `<p class="og-sub">${esc(r.message)}</p>` : ''}`;
    } else {
      const winSide = r.winnerSide;
      const iAmLandlord = r.landlord === mySeat;
      const myWin = winSide === 'landlord' ? iAmLandlord : (winSide === 'farmers' ? !iAmLandlord : null);
      const title = winSide ? (winSide === 'landlord' ? '地主获胜' : '农民获胜') : '本局结束';
      const allHands = r.allHands ? [0, 1, 2].map((seat) => `<div class="og-reveal-row"><b>${esc(seatName(r, seat))}${seat === mySeat ? '（你）' : ''}</b><div class="og-mini-cards">${(r.allHands[seat] || []).map((c) => renderCard(c, 'is-mini')).join('') || '<span class="og-hint">已出完</span>'}</div></div>`).join('') : '';
      main = `<div class="og-result-text"><h3>${title}</h3><p>${myWin === null ? '有玩家离开，本局结束' : myWin ? '你赢了这一局 🎉' : '这局输了，下局再来'}</p></div>${allHands ? `<div class="og-reveal">${allHands}</div>` : ''}`;
    }
    return `<div class="og-game-card og-dz-card">
      <div class="og-dz-seats">${seats}</div>
      ${main}
    </div>`;
  }

  /* ---------------- 谁是卧底 ---------------- */
  function undercoverBody(r) {
    if (r.phase === 'finished' || r.status === 'finished') {
      const win = r.winner;
      const title = win === 'civilians' ? '平民获胜 🎉' : win === 'undercover' ? '卧底获胜 🕵️' : '本局结束';
      const rev = r.reveal;
      const rows = rev ? r.players.filter((p) => !p.left).map((p) => {
        const role = rev.roles[p.seat] === 'undercover' ? '卧底' : '平民';
        return `<div class="og-reveal-row"><b>${esc(p.nickname)}${isMe(r, p) ? '（你）' : ''}</b><span>${role} · 词：${esc(rev.words[p.seat] || '')}</span></div>`;
      }).join('') : '';
      return finishedCommon(r, `
        <div class="og-result-text"><h3>${title}</h3><p>${r.message ? esc(r.message) : '本局推理结束，看看每个人的身份吧'}</p></div>
        ${rows ? `<div class="og-reveal">${rows}</div>` : ''}`);
    }
    const aliveCount = (r.alive || []).filter(Boolean).length;
    const myAlive = r.alive && r.alive[r.mySeat];
    const clues = (r.clues || []).map((c) => `<div class="og-clue ${c.skip ? 'is-skip' : ''}"><b>${esc(c.name)}：</b><span>${esc(c.text)}</span></div>`).join('');
    let phaseHtml = '';
    if (r.phase === 'speak') {
      const amSpeaker = r.speakerSeat === r.mySeat;
      phaseHtml = amSpeaker
        ? `<div class="og-input-row"><input id="ogClueInput" maxlength="60" placeholder="用一句话描述你的词，别太明显…" autocomplete="off"><button class="og-btn og-btn-primary og-btn-sm" data-action="uc-speak">发言</button><button class="og-btn og-btn-ghost og-btn-sm" data-action="uc-skip">跳过</button></div>`
        : `<p class="og-turn-line">等待 <b>${esc(seatName(r, r.speakerSeat))}</b> 描述自己的词…</p>`;
    } else if (r.phase === 'vote') {
      if (!myAlive) phaseHtml = `<p class="og-turn-line">你已被淘汰，等待本轮投票结果…</p>`;
      else if (r.votedByMe) phaseHtml = `<p class="og-turn-line">你已投票（${r.votesCount}/${aliveCount}），等待其他人…</p>`;
      else {
        const btns = r.players.filter((p) => !p.left && r.alive[p.seat] && p.seat !== r.mySeat).map((p) => `<button class="og-btn og-btn-ghost og-btn-sm" data-action="uc-vote" data-seat="${p.seat}">投 ${esc(p.nickname)}</button>`).join('');
        phaseHtml = `<div class="og-vote-box"><p>谁最像卧底？投票淘汰一人（已投 ${r.votesCount}/${aliveCount}）</p><div class="og-vote-btns">${btns}</div></div>`;
      }
    }
    const lastRes = r.lastResult ? `<div class="og-round-result">${r.lastResult.tie ? '上一轮投票平票，无人淘汰' : `上一轮淘汰：<b>${esc(seatName(r, r.lastResult.eliminatedSeat))}</b>${r.lastResult.role ? '（' + (r.lastResult.role === 'undercover' ? '卧底' : '平民') + '）' : ''}`}</div>` : '';
    return `<div class="og-game-card og-uc-card">
      <div class="og-uc-top">
        <span class="og-round-chip">第 ${r.round}/${r.maxRounds} 轮</span>
        <span class="og-status ${r.phase === 'vote' ? 'is-playing' : ''}">${r.phase === 'speak' ? '描述阶段' : '投票阶段'}</span>
        <span class="og-sub">存活 ${aliveCount} 人</span>
      </div>
      <div class="og-word-card"><span>你的词</span><b>${esc(r.myWord || '—')}</b><small>不要直接说出这个词</small></div>
      ${lastRes}
      <div class="og-clue-list">${clues || '<div class="og-empty">还没有人发言，轮到你时描述一下自己的词吧。</div>'}</div>
      ${phaseHtml}
      <div id="ogTimer" class="og-timer-line"></div>
    </div>`;
  }

  /* ---------------- 你画我猜 ---------------- */
  function drawBody(r) {
    if (r.phase === 'finished' || r.status === 'finished') {
      const sorted = r.players.filter((p) => !p.left).slice().sort((a, b) => (b.score || 0) - (a.score || 0));
      const rows = sorted.map((p, i) => `<div class="og-reveal-row"><b>${i + 1}. ${esc(p.nickname)}${isMe(r, p) ? '（你）' : ''}</b><span>${p.score || 0} 分</span></div>`).join('');
      return finishedCommon(r, `<div class="og-result-text"><h3>你画我猜 · 游戏结束</h3><p>看看这局的画手和猜题王</p></div><div class="og-reveal">${rows}</div>`);
    }
    const isDrawer = r.mySeat === r.drawerSeat;
    const wordLine = r.word
      ? `<span class="og-word-label">答案</span><b>${esc(r.word)}</b>`
      : `<span class="og-word-label">提示</span><b>${esc(r.wordMask || '')}</b><small>共 ${r.wordLength || 0} 个字</small>`;
    const swatches = ['#1f2b26', '#e0644f', '#e39a3b', '#3f8f5f', '#3b78c9', '#9b59b6', '#ffffff'].map((c) => `<button type="button" class="og-swatch ${drawColor === c ? 'is-on' : ''}" style="background:${c}" data-color="${c}" aria-label="颜色 ${c}"></button>`).join('');
    const widths = [3, 6, 10, 16].map((w) => `<button type="button" class="og-width-btn ${drawWidth === w ? 'is-on' : ''}" data-width="${w}">${w === 3 ? '细' : w === 6 ? '中' : w === 10 ? '粗' : '特粗'}</button>`).join('');
    const tools = isDrawer && r.phase === 'playing'
      ? `<div class="og-draw-tools"><div class="og-tool-row">${swatches}${widths}</div><div class="og-tool-row"><button class="og-btn og-btn-ghost og-btn-sm" data-action="draw-undo">撤销一笔</button><button class="og-btn og-btn-ghost og-btn-sm" data-action="draw-clear">清空画板</button></div><p class="og-tip">在画板上按住拖动即可作画</p></div>`
      : '';
    let guessArea = '';
    if (r.phase === 'playing') {
      if (isDrawer) guessArea = `<p class="og-turn-line">你是画手，把「${esc(r.word || '')}」画出来让其他人猜！</p>`;
      else if ((r.guessed || []).includes(r.mySeat)) guessArea = `<p class="og-guess-ok">你已经猜对了，等其他人继续猜…</p>`;
      else guessArea = `<div class="og-input-row"><input id="ogGuessInput" maxlength="40" placeholder="猜猜画的是什么…" autocomplete="off"><button class="og-btn og-btn-primary og-btn-sm" data-action="draw-guess">猜答案</button></div>`;
    } else if (r.phase === 'roundEnd') {
      guessArea = `<p class="og-turn-line">本轮结束，下一轮马上开始…</p>`;
    }
    const guessedNames = (r.guessed || []).map((seat) => esc(seatName(r, seat))).join('、');
    const logs = (r.logs || []).slice(-10).map((l) => `<div class="og-log ${l.system ? 'is-system' : ''}">${l.system ? esc(l.text) : `<b>${esc(l.name)}：</b>${esc(l.text)}`}</div>`).join('');
    return `<div class="og-game-card og-draw-card">
      <div class="og-draw-top">
        <div><span class="og-round-chip">第 ${r.round}/${r.totalRounds} 轮</span><b>${esc(seatName(r, r.drawerSeat))}${r.drawerSeat === r.mySeat ? '（你）' : ''} 作画</b></div>
        <span id="ogTimer" class="og-timer"></span>
      </div>
      <div class="og-word-line">${wordLine}</div>
      <div class="og-canvas-wrap">
        <canvas id="ogDrawCanvas" width="900" height="600" aria-label="你画我猜画板"></canvas>
        ${r.phase === 'roundEnd' ? `<div class="og-result-overlay"><b>本轮答案：${esc(r.word || '')}</b><span>下一轮马上开始…</span></div>` : ''}
      </div>
      ${tools}
      ${guessArea}
      ${guessedNames ? `<p class="og-sub">已猜对：${guessedNames}</p>` : ''}
      <div class="og-log-list">${logs}</div>
    </div>`;
  }

  /* ---------------- 画板与定时器 ---------------- */
  function drawStrokeOnCanvas(canvas, s) {
    if (!canvas || !s || !Array.isArray(s.p) || !s.p.length) return;
    const ctx = canvas.getContext('2d');
    const sx = canvas.width / 1000, sy = canvas.height / 1000;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = s.c || '#1f2b26'; ctx.fillStyle = s.c || '#1f2b26';
    ctx.lineWidth = Math.max(1, Number(s.w) || 6);
    if (s.p.length === 1) {
      ctx.beginPath(); ctx.arc(s.p[0][0] * sx, s.p[0][1] * sy, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill();
      return;
    }
    ctx.beginPath();
    s.p.forEach((pt, i) => {
      const x = pt[0] * sx, y = pt[1] * sy;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  function stopDraw() {
    drawDrawing = false;
    drawPts = [];
  }

  function setupDrawCanvas() {
    const canvas = document.getElementById('ogDrawCanvas');
    if (!canvas || !room || room.game !== 'draw') return;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const s of room.strokes || []) drawStrokeOnCanvas(canvas, s);
    if (!room.canDraw || room.phase !== 'playing') return;
    const getPt = (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * 1000;
      const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) * 1000;
      return [Math.round(x), Math.round(y)];
    };
    const flush = (final) => {
      if (!room || !room.canDraw || !room.id) { drawPts = []; return; }
      if (!drawPts.length) return;
      if (drawPts.length === 1 && !final) return;
      const pts = drawPts.slice(0, 60);
      drawPts = [pts[pts.length - 1]];
      const stroke = { c: drawColor, w: drawWidth, p: pts };
      if (room.strokes) room.strokes.push(stroke);
      drawStrokeOnCanvas(canvas, stroke);
      const rid = room.id;
      api('/api/games/rooms/' + rid + '/action', { method: 'POST', body: { action: 'draw', stroke } }).catch(() => {});
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (!room || !room.canDraw || room.phase !== 'playing') return;
      e.preventDefault();
      drawDrawing = true; drawPts = [getPt(e)]; drawLastFlush = Date.now();
      try { canvas.setPointerCapture(e.pointerId); } catch {}
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawDrawing) return;
      e.preventDefault();
      const now = Date.now();
      drawPts.push(getPt(e));
      if (now - drawLastFlush >= 150 || drawPts.length >= 16) { drawLastFlush = now; flush(false); }
    });
    const end = (e) => {
      if (!drawDrawing) return;
      drawDrawing = false;
      try { if (e && e.pointerId !== undefined) canvas.releasePointerCapture(e.pointerId); } catch {}
      drawPts.push(drawPts.length ? drawPts[drawPts.length - 1] : [0, 0]);
      flush(true);
      drawPts = [];
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointerleave', (e) => { if (drawDrawing && e.buttons === 0) end(e); });
  }

  function handleIncomingStroke(stroke) {
    if (!room || room.game !== 'draw' || !stroke) return;
    if (stroke.seat === room.mySeat) return;
    if (!Array.isArray(room.strokes)) room.strokes = [];
    if (!room.strokes.some((s) => s.id === stroke.id)) room.strokes.push(stroke);
    const canvas = document.getElementById('ogDrawCanvas');
    if (canvas && room.phase === 'playing') drawStrokeOnCanvas(canvas, stroke);
  }

  function updateTimerEl() {
    if (!room) return;
    const el = document.getElementById('ogTimer');
    if (!el) return;
    if (!room.deadline) { el.textContent = ''; return; }
    const left = Math.max(0, Math.ceil((room.deadline - Date.now()) / 1000));
    el.textContent = room.game === 'draw' && room.phase === 'roundEnd' ? '下一轮 ' + left + 's' : left + 's';
  }

  function afterRender() {
    if (!room) return;
    if (room.game === 'gomoku') {
      drawGomokuBoard(room);
      const canvas = document.getElementById('ogGoban');
      if (canvas) {
        canvas.addEventListener('click', (e) => {
          if (!room || room.status !== 'playing' || room.turn !== room.mySeat) return;
          const rect = canvas.getBoundingClientRect();
          const W = canvas.width, pad = W * 0.075, cell = (W - pad * 2) / 14;
          const x = ((e.clientX - rect.left) / rect.width * W - pad) / cell;
          const y = ((e.clientY - rect.top) / rect.height * W - pad) / cell;
          const c = Math.round(x), r = Math.round(y);
          if (c < 0 || c > 14 || r < 0 || r > 14) return;
          const dist = Math.hypot(x - c, y - r);
          if (dist > 0.48) return;
          postAction({ action: 'move', x: c, y: r });
        });
      }
    } else if (room.game === 'draw') {
      setupDrawCanvas();
    }
    updateTimerEl();
    if (!timerTick) {
      timerTick = setInterval(() => { if (active && room) updateTimerEl(); }, 500);
    }
  }

  /* ---------------- 点击/输入事件 ---------------- */
  root.addEventListener('click', async (e) => {
    const card = e.target.closest('[data-card]');
    if (card && card.dataset.card) {
      if (!room || room.game !== 'doudizhu' || room.phase !== 'play') return;
      const id = card.dataset.card;
      if (selectedCards.has(id)) selectedCards.delete(id); else selectedCards.add(id);
      card.classList.toggle('is-selected', selectedCards.has(id));
      const btn = root.querySelector('[data-action="dz-play"]');
      if (btn) btn.textContent = '出牌' + (selectedCards.size ? ' (' + selectedCards.size + ')' : '');
      return;
    }
    const colorBtn = e.target.closest('[data-color]');
    if (colorBtn) {
      drawColor = colorBtn.dataset.color;
      root.querySelectorAll('[data-color]').forEach((b) => b.classList.toggle('is-on', b.dataset.color === drawColor));
      return;
    }
    const widthBtn = e.target.closest('[data-width]');
    if (widthBtn) {
      drawWidth = Number(widthBtn.dataset.width) || 6;
      root.querySelectorAll('[data-width]').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.width) === drawWidth));
      return;
    }
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'refresh') { loadLobby(); return; }
    if (action === 'create') { createRoom(btn.dataset.game); return; }
    if (action === 'join-code') {
      const code = btn.dataset.code || (document.getElementById('ogJoinCode') && document.getElementById('ogJoinCode').value);
      joinRoom(code);
      return;
    }
    if (action === 'leave') { leaveRoom(); return; }
    if (action === 'copy-code') {
      if (!room) return;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(room.id);
        else throw new Error('no clipboard');
        notify('已复制房间号 ' + room.id, 'ok');
      } catch { notify('房间号：' + room.id); }
      return;
    }
    if (action === 'open-voice') { if (typeof window.LHSetView === 'function') window.LHSetView('voice'); return; }
    if (action === 'start') { startGame(); return; }
    if (action === 'gomoku-rematch') { postAction({ action: 'rematch' }); return; }
    if (action === 'gomoku-resign') {
      if (!room) return;
      const ok = await askGameConfirm('确定要认输吗？', '认输后本局会直接判负。', '认输');
      if (ok) postAction({ action: 'resign' });
      return;
    }
    if (action === 'dz-bid') { postAction({ action: 'bid', bid: Number(btn.dataset.bid) }); return; }
    if (action === 'dz-play') {
      if (!selectedCards.size) { notify('请先点击选择要出的牌'); return; }
      const cards = [...selectedCards];
      const res = await postAction({ action: 'play', cards });
      if (res) selectedCards.clear();
      return;
    }
    if (action === 'dz-pass') { const res = await postAction({ action: 'pass' }); if (res) selectedCards.clear(); return; }
    if (action === 'uc-speak') {
      const input = document.getElementById('ogClueInput');
      const text = input ? input.value.trim() : '';
      if (!text) { notify('先说一句话再提交'); return; }
      const res = await postAction({ action: 'speak', text });
      if (res) selectedCards.clear();
      return;
    }
    if (action === 'uc-skip') { postAction({ action: 'skip' }); return; }
    if (action === 'uc-vote') { postAction({ action: 'vote', target: Number(btn.dataset.seat) }); return; }
    if (action === 'draw-clear') { postAction({ action: 'draw', op: 'clear' }); return; }
    if (action === 'draw-undo') { postAction({ action: 'draw', op: 'undo' }); return; }
    if (action === 'draw-guess') {
      const input = document.getElementById('ogGuessInput');
      const text = input ? input.value.trim() : '';
      if (!text) { notify('输入你猜的答案'); return; }
      const res = await postAction({ action: 'guess', text });
      if (res && input) input.value = '';
      return;
    }
  });

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const id = e.target && e.target.id;
    if (id === 'ogJoinCode') { e.preventDefault(); joinRoom(e.target.value); }
    else if (id === 'ogClueInput') { e.preventDefault(); const b = root.querySelector('[data-action="uc-speak"]'); if (b) b.click(); }
    else if (id === 'ogGuessInput') { e.preventDefault(); const b = root.querySelector('[data-action="draw-guess"]'); if (b) b.click(); }
  });

  /* 页面加载时如果已经停在游戏页，自动打开 */
  if (root && root.offsetParent !== null) {
    active = true;
    init();
  }
})();