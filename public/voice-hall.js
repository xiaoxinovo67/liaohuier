/* 昕屿 · 语音厅前端（多人语音房） */
(() => {
  'use strict';
  const root = document.getElementById('xyVoice');
  if (!root) return;

  const API_BASE = String(window.LH_API_BASE || '').replace(/\/+$/, '');
  const IS_WEB = /^https?:$/.test(location.protocol);
  const store = {
    get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const apiUrl = (p) => API_BASE + p;

  let me = null;
  let myId = '';
  let active = false;
  let inited = false;
  let initStarted = false;
  let room = null;
  let roomPass = '';
  const FX_LIST = ['👏', '🎉', '❤️', '🔥', '✨', '😂', '🥳', '🌊', '👍', '🎵'];
  let stream = null;
  let reconnectTimer = 0;
  let lobbyTimer = 0;
  let lobbyRooms = [];
  let chatMsgs = [];
  let meta = { seatCount: 8, maxMembers: 12, iceServers: [{ urls: ['stun:stun.qq.com:3478', 'stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }] };

  /* 音频 / WebRTC 状态 */
  let localStream = null;
  let pcs = new Map();        // connId -> { pc, connId, role, remoteId, pending, audioSender }
  let outTargets = new Map(); // remoteUserId -> connId
  let audioEls = new Map();   // connId -> HTMLAudioElement
  let pcSeq = 0;
  let audioCtx = null;
  let audioBlocked = false;
  const meters = new Map();       // meterKey -> { timer, source, analyser, ... }
  const speakingMap = new Map();  // userId -> Map(key -> bool)

  /* ---------------- 基础 UI ---------------- */
  function notify(msg, kind) {
    const el = document.createElement('div');
    el.className = 'og-toast' + (kind === 'ok' ? ' is-ok' : '');
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => { el.classList.add('is-out'); }, 1900);
    setTimeout(() => el.remove(), 2300);
  }

  async function askConfirm(title, desc, okText) {
    if (typeof window.LHAskConfirm === 'function') {
      try {
        return !!(await window.LHAskConfirm({ title: title || '确认操作？', desc: desc || '', okText: okText || '确定', cancelText: '取消', danger: true }));
      } catch {}
    }
    // 兜底：不调用 window.confirm，避免安卓 WebView 弹出 file:// 原生对话框
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(22,32,26,.36);';
      const card = document.createElement('div');
      card.style.cssText = 'width:min(360px,100%);padding:20px;border-radius:20px;background:var(--panel,#f7fbf8);color:var(--ink,#1f2b26);box-shadow:0 24px 60px rgba(20,35,25,.25);font-family:inherit;';
      const h = document.createElement('div'); h.style.cssText = 'font-size:17px;font-weight:700;margin-bottom:6px;'; h.textContent = title || '确认操作？'; card.appendChild(h);
      if (desc) { const d = document.createElement('div'); d.style.cssText = 'font-size:13px;color:#63756a;line-height:1.6;margin-bottom:14px;'; d.textContent = desc; card.appendChild(d); }
      const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;';
      const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = '取消'; cancel.style.cssText = 'border:0;border-radius:12px;padding:10px 16px;background:#e8efea;color:#31443a;font-size:14px;';
      const ok = document.createElement('button'); ok.type = 'button'; ok.textContent = okText || '确定'; ok.style.cssText = 'border:0;border-radius:12px;padding:10px 16px;background:#c6483d;color:#fff;font-size:14px;font-weight:600;';
      row.appendChild(cancel); row.appendChild(ok); card.appendChild(row); wrap.appendChild(card); document.body.appendChild(wrap);
      const done = (v) => { wrap.remove(); resolve(v); };
      cancel.onclick = () => done(false); ok.onclick = () => done(true); wrap.onclick = (e) => { if (e.target === wrap) done(false); };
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

  /* ---------------- 初始化与大厅 ---------------- */
  async function init() {
    if (initStarted || inited) return;
    initStarted = true;
    root.innerHTML = '<div class="vh-loading">语音厅加载中…</div>';
    try {
      const d = await api('/api/auth/me');
      me = d.user;
      myId = String(me.id);
      try {
        const m = await api('/api/voice/meta');
        if (m && m.seatCount) meta = Object.assign(meta, m);
      } catch {}
      inited = true;
      initStarted = false;
      if (!room) { showLobby(); await loadRooms(); startLobbyPolling(); }
    } catch (e) {
      initStarted = false;
      root.innerHTML = `<div class="vh-login-tip"><b>先登录，再上麦</b><span>语音厅需要登录账号才能创建房间和和朋友聊天。</span><button type="button" class="vh-btn vh-btn-primary" data-act="go-login">去聊天页登录</button></div>`;
    }
  }

  function xyVoiceOpen() {
    active = true;
    if (!inited) { init(); return; }
    if (room) {
      if (!stream) connectStream(room.id);
      applyState(room, true);
    } else {
      if (!root.querySelector('#vhRoomList')) showLobby();
      loadRooms(true);
      startLobbyPolling();
    }
  }
  function xyVoiceBlur() {
    active = false;
    stopLobbyPolling();
    // 不主动退出语音房：切到聊天/游戏时继续保持连麦与收听
  }
  window.xyVoiceOpen = xyVoiceOpen;
  window.xyVoiceBlur = xyVoiceBlur;

  function startLobbyPolling() {
    stopLobbyPolling();
    lobbyTimer = setInterval(() => {
      if (active && !room && root.querySelector('#vhRoomList') && !document.hidden) loadRooms(true);
    }, 5000);
  }
  function stopLobbyPolling() { clearInterval(lobbyTimer); lobbyTimer = 0; }

  function showLobby() {
    chatMsgs = [];
    root.innerHTML = `
      <div class="vh-shell">
        <div class="vh-hero">
          <div>
            <p class="vh-eyebrow">XINYOO VOICE HALL</p>
            <h2>语音厅</h2>
            <p class="vh-hero-sub">开个房间，和朋友们上麦聊天 · 8 个麦位，最多 12 人</p>
          </div>
          <div class="vh-hero-art" aria-hidden="true">🎙️</div>
        </div>
        <div class="vh-lobby-grid">
          <div class="vh-card">
            <div class="vh-card-title"><b>开一个语音厅</b><span>创建后你就是房主</span></div>
            <div class="vh-create-row">
              <input class="vh-input" id="vhTitle" maxlength="24" placeholder="给语音厅起个名字，比如：周五闲聊局" autocomplete="off">
              <button type="button" class="vh-btn vh-btn-primary vh-btn-lg" data-act="create">创建语音厅</button>
            </div>
            <div class="vh-pass-row">
              <input class="vh-input" id="vhPassword" type="password" maxlength="12" placeholder="房间密码（选填，4–12 位字母或数字）" autocomplete="off">
              <span>留空就是公开房，设了密码只有输入正确的人才能进</span>
            </div>
            <p class="vh-create-tip">房主默认坐 1 号麦（静音），进入后点“开麦”就能说话；可禁麦、请下麦、请出房间或关闭房间。</p>
          </div>
          <div class="vh-card">
            <div class="vh-card-title"><b>有房间号？</b><span>输入 6 位房间号加入</span></div>
            <div class="vh-join-row">
              <input class="vh-input" id="vhJoinCode" inputmode="numeric" maxlength="8" placeholder="6 位房间号" autocomplete="off">
              <button type="button" class="vh-btn vh-btn-ghost vh-btn-lg" data-act="join-code">加入</button>
            </div>
            <p class="vh-create-tip">建议戴耳机进入语音厅，避免外放产生回声。游客只能旁听，登录后才能上麦。</p>
          </div>
        </div>
        <div class="vh-card">
          <div class="vh-card-title"><b>活跃语音厅</b><span>每 5 秒自动刷新</span></div>
          <div id="vhRoomList" class="vh-room-list"><div class="vh-empty">加载中…</div></div>
        </div>
      </div>`;
  }

  async function loadRooms(silent) {
    if (!root.querySelector('#vhRoomList')) return;
    try {
      const d = await api('/api/voice/rooms');
      lobbyRooms = d.rooms || [];
      renderRoomList();
    } catch (e) {
      if (!silent) {
        const el = root.querySelector('#vhRoomList');
        if (el) el.innerHTML = `<div class="vh-empty">${esc(e.message || '加载失败')}</div>`;
      }
    }
  }
  function renderRoomList() {
    const el = root.querySelector('#vhRoomList');
    if (!el) return;
    if (!lobbyRooms.length) {
      el.innerHTML = '<div class="vh-empty">还没有活跃的语音厅，开第一个房间叫朋友来上麦吧。</div>';
      return;
    }
    el.innerHTML = lobbyRooms.map((r) => `
      <div class="vh-room-card">
        <div class="vh-room-card-main">
          <div class="vh-room-orb">${esc((r.title || '厅').slice(0, 1))}</div>
          <div class="vh-room-card-info">
            <b>${esc(r.title)}</b>
            <span>房间 ${esc(r.id)} · 房主 ${esc(r.hostName)} · 麦位 ${r.speakerCount}/${r.seatCount}${r.locked ? ' · 🔒 密码房' : ''}</span>
          </div>
        </div>
        <div class="vh-room-card-side">
          <span class="vh-live-dot"><i></i>${r.memberCount}/${meta.maxMembers || 12}</span>
          <button type="button" class="vh-btn vh-btn-primary vh-btn-sm" data-act="join-room" data-id="${esc(r.id)}">进入</button>
        </div>
      </div>`).join('');
  }

  async function createRoom() {
    const input = root.querySelector('#vhTitle');
    const title = input ? input.value.trim() : '';
    const pwInput = root.querySelector('#vhPassword');
    const password = pwInput ? pwInput.value.trim() : '';
    if (password && !/^[A-Za-z0-9]{4,12}$/.test(password)) { notify('房间密码需要 4–12 位字母或数字'); return; }
    try {
      const d = await api('/api/voice/rooms', { method: 'POST', body: { title, password } });
      roomPass = password || '';
      enterRoom(d.room);
      // 创建按钮本身是用户手势：尝试直接申请麦克风并开麦
      try {
        await ensureMic();
        const m = selfMember();
        if (m && m.seat != null) {
          const res = await api('/api/voice/rooms/' + room.id + '/seat/mute', { method: 'POST', body: { muted: false } });
          if (res.room) applyState(res.room);
        }
      } catch (e) {
        notify('房间已创建，点“开麦”就能说话（需要允许麦克风）');
      }
    } catch (e) {
      notify(e.message || '创建失败');
    }
  }

  async function joinRoom(id, password) {
    const code = String(id || '').trim();
    if (!/^\d{4,10}$/.test(code)) { notify('请输入正确的房间号'); return; }
    try {
      const body = password ? { password } : {};
      const d = await api('/api/voice/rooms/' + code + '/join', { method: 'POST', body });
      roomPass = password || '';
      enterRoom(d.room);
    } catch (e) {
      if (e && e.code === 'ROOM_LOCKED' && password === undefined) {
        const pw = await window.LHPromptPassword({ title: '输入语音厅密码', desc: '房间 ' + code + ' 是密码房，输入密码后才能进入', placeholder: '4–12 位字母或数字' });
        if (pw === null) return;
        if (!pw) { notify('密码不能为空'); return; }
        return joinRoom(code, pw);
      }
      notify(e.message || '加入失败');
      loadRooms(true);
    }
  }

  /* ---------------- 进入 / 离开房间 ---------------- */
  function enterRoom(r) {
    stopLobbyPolling();
    room = r;
    chatMsgs = [];
    renderRoomShell();
    applyState(r, true);
    if (!stream) connectStream(r.id);
  }

  function stopStream() {
    clearTimeout(reconnectTimer);
    reconnectTimer = 0;
    if (stream) {
      try { stream.ctrl.abort(); } catch {}
      stream = null;
    }
  }

  function leaveLocal(msg) {
    stopStream();
    closeAllRtc();
    stopLocalMic();
    room = null;
    roomPass = '';
    chatMsgs = [];
    if (msg) notify(msg);
    showLobby();
    if (inited) { loadRooms(true); if (active) startLobbyPolling(); }
  }

  async function leaveRoom(skipPost) {
    const id = room && room.id;
    leaveLocal('');
    if (id && !skipPost) {
      try { await api('/api/voice/rooms/' + id + '/leave', { method: 'POST', body: {} }); } catch {}
    }
  }

  function connectStream(id) {
    stopStream();
    const ctrl = new AbortController();
    const myStream = { ctrl, id };
    stream = myStream;
    (async () => {
      const headers = { Accept: 'text/event-stream' };
      if (IS_WEB) headers['X-Requested-With'] = 'liaohuier-web';
      const savedToken = store.get('lh_token');
      if (savedToken) headers.Authorization = 'Bearer ' + savedToken;
      let res;
      try {
        res = await fetch(apiUrl('/api/voice/rooms/' + id + '/events'), { headers, cache: 'no-store', credentials: IS_WEB ? 'same-origin' : 'omit', signal: ctrl.signal });
      } catch { if (stream === myStream && !ctrl.signal.aborted) scheduleReconnect(id); return; }
      if (stream !== myStream || ctrl.signal.aborted) return;
      if (!res.ok || !res.body) {
        if (res.status === 403 || res.status === 404) {
          if (stream === myStream) leaveLocal('语音厅已关闭或你已被移出');
        } else if (stream === myStream) scheduleReconnect(id);
        return;
      }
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

  function scheduleReconnect(id) {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      if (room && room.id === id) connectStream(id);
    }, 1500);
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
    if (event === 'voice:state') applyState(data);
    else if (event === 'voice:signal') handleSignal(data);
    else if (event === 'voice:chat') appendChat(data);
    else if (event === 'voice:kicked') leaveLocal(data.reason || '你已被房主请出语音厅');
    else if (event === 'voice:closed') leaveLocal('房主关闭了语音厅');
    else if (event === 'voice:toast') notify(data.msg || '');
    else if (event === 'voice:forceMute') { notify('房主把你静音了'); applyLocalMute(true); }
    else if (event === 'voice:fx') showVoiceFx(data);
  }

  /* ---------------- 房间 DOM ---------------- */
  function renderRoomShell() {
    root.innerHTML = `
      <div class="vh-shell">
        <div class="vh-room-top">
          <button type="button" class="vh-btn vh-btn-ghost vh-btn-sm" data-act="back">← 大厅</button>
          <div class="vh-room-title">
            <b id="vhRoomTitle">${esc(room.title)}</b>
            <button type="button" class="vh-code" data-act="copy" title="点击复制房间号">房间 ${esc(room.id)}</button>
            <span class="vh-count" id="vhRoomCount"></span>
          </div>
          <button type="button" class="vh-btn vh-btn-ghost vh-btn-sm" data-act="leave">退出</button>
        </div>
        <div class="vh-stage">
          <div class="vh-stage-head">
            <b id="vhStageTitle">麦位</b>
            <span>点空麦位直接上麦 · 戴耳机效果更好 · 切到其他页面也会保持连麦</span>
          </div>
          <div class="vh-notice" id="vhNotice" hidden><b>📢 房间公告</b><p id="vhNoticeText"></p></div>
          <div class="vh-seats" id="vhSeats"></div>
          <div class="vh-fx-bar" id="vhFxBar" aria-label="氛围表情">${FX_LIST.map((e) => `<button type="button" class="vh-fx-btn" data-act="fx" data-emoji="${e}" aria-label="发送表情 ${e}">${e}</button>`).join('')}</div>
          <div class="vh-controls" id="vhControls"></div>
          <div class="vh-fx-layer" id="vhFxLayer" aria-hidden="true"></div>
        </div>
        <div class="vh-room-grid">
          <div class="vh-panel">
            <div class="vh-panel-head"><b>房间成员</b><span id="vhMemberCount"></span></div>
            <div class="vh-member-list" id="vhMembers"></div>
          </div>
          <div class="vh-panel vh-chat-panel">
            <div class="vh-panel-head"><b>房间聊天</b><span>只有厅里的人能看到</span></div>
            <div class="vh-chat" id="vhChat"></div>
            <form class="vh-chat-form" id="vhChatForm" autocomplete="off">
              <input class="vh-input" id="vhChatInput" maxlength="200" placeholder="和厅里的小伙伴说点什么…">
              <button type="submit" class="vh-btn vh-btn-primary">发送</button>
            </form>
          </div>
        </div>
        <p class="vh-foot-tip">语音通过 WebRTC 点对点传输，服务器只负责房间、麦位与信令，不保存你的声音。遇到听不到声音请先检查浏览器/系统的麦克风权限。</p>
        <div class="vh-audio-sink" id="vhAudioSink" aria-hidden="true"></div>
      </div>`;
  }

  function selfMember() {
    if (!room || !Array.isArray(room.members)) return null;
    return room.members.find((m) => m.id === myId) || null;
  }
  function selfSeat() {
    const m = selfMember();
    return m && m.seat != null ? m.seat : null;
  }
  function selfSeatObj() {
    const i = selfSeat();
    return i == null ? null : (room.seats && room.seats[i]);
  }
  function isHost() { return !!(room && room.hostId === myId); }
  function seatKey(r) {
    if (!r || !Array.isArray(r.members)) return '';
    return r.members.filter((m) => m.seat != null).map((m) => m.id + ':' + m.seat).sort().join('|');
  }

  function avatarHtml(name, avatar, cls) {
    const initial = esc(String(name || '岛').slice(0, 1));
    return `<span class="vh-avatar ${cls || ''}">${avatar ? `<img src="${esc(avatar)}" alt="" decoding="async">` : initial}</span>`;
  }

  function renderSeats() {
    const box = root.querySelector('#vhSeats');
    if (!box || !room) return;
    const total = room.seatCount || 8;
    const seats = room.seats || [];
    let html = '';
    for (let i = 0; i < total; i++) {
      const s = seats[i];
      if (!s) {
        html += `<button type="button" class="vh-seat is-empty" data-act="seat" data-seat="${i}">
          <span class="vh-avatar is-empty">+</span>
          <span class="vh-seat-name">空麦位</span>
          <span class="vh-seat-sub">点击上麦</span>
          <span class="vh-seat-no">${i + 1}号麦</span>
        </button>`;
        continue;
      }
      const isSelf = s.userId === myId;
      const isOwner = s.userId === room.hostId;
      const speaking = isSpeakingUser(s.userId);
      html += `<button type="button" class="vh-seat ${isSelf ? 'is-self' : ''} ${speaking ? 'is-speaking' : ''}" data-act="seat" data-seat="${i}" data-user-id="${esc(s.userId)}">
        ${isOwner ? '<span class="vh-seat-tag">房主</span>' : ''}
        ${avatarHtml(s.name, s.avatar)}
        <span class="vh-seat-name">${esc(s.name)}${isSelf ? '（你）' : ''}</span>
        <span class="vh-seat-sub">${s.muted ? '<span class="vh-mic-off">🔇 已静音</span>' : (speaking ? '<span class="vh-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span> 正在说话' : '在麦上')}</span>
        <span class="vh-seat-no">${i + 1}号麦</span>
      </button>`;
    }
    box.innerHTML = html;
  }

  function renderMembers() {
    const box = root.querySelector('#vhMembers');
    if (!box || !room) return;
    const host = isHost();
    const members = room.members || [];
    box.innerHTML = members.map((m) => {
      const seat = m.seat != null ? (room.seats || [])[m.seat] : null;
      const handUp = Array.isArray(room.hands) && room.hands.some((h) => h && h.id === m.id);
      const roleText = m.isOwner ? '房主' : (m.seat != null ? (m.seat + 1) + ' 号麦' : (handUp ? '听众 · ✋ 举手排麦中' : '听众'));
      const isSelf = m.id === myId;
      const muted = seat && seat.muted;
      let actions = '';
      if (host && !isSelf) {
        if (m.seat != null) {
          actions += muted
            ? `<button type="button" class="vh-mini-btn" data-act="unmute" data-user="${esc(m.id)}">解除禁麦</button>`
            : `<button type="button" class="vh-mini-btn" data-act="mute" data-user="${esc(m.id)}">禁麦</button>`;
          actions += `<button type="button" class="vh-mini-btn" data-act="seatdown" data-user="${esc(m.id)}">下麦</button>`;
        }
        if (handUp) actions += `<button type="button" class="vh-mini-btn is-ok" data-act="approve" data-user="${esc(m.id)}">同意上麦</button>`;
        actions += `<button type="button" class="vh-mini-btn" data-act="transfer" data-user="${esc(m.id)}" data-name="${esc(m.name)}">移交房主</button>`;
        actions += `<button type="button" class="vh-mini-btn danger" data-act="kick" data-user="${esc(m.id)}">请出</button>`;
      }
      return `<div class="vh-member-row" data-member-id="${esc(m.id)}">
        ${avatarHtml(m.name, m.avatar)}
        <div class="vh-member-main"><b>${esc(m.name)}${isSelf ? '（你）' : ''}${m.isOwner ? ' 👑' : ''}</b><span>${roleText}${muted ? ' · 已静音' : ''}${m.online ? '' : ' · 离线中'}</span></div>
        ${actions ? `<div class="vh-member-actions">${actions}</div>` : ''}
      </div>`;
    }).join('');
    const mc = root.querySelector('#vhMemberCount');
    if (mc) mc.textContent = members.length + ' / ' + (room.maxMembers || meta.maxMembers || 12);
    const rc = root.querySelector('#vhRoomCount');
    if (rc) rc.textContent = members.length + ' 人在厅里';
    const st = root.querySelector('#vhStageTitle');
    if (st) st.textContent = '麦位 ' + room.seats.filter(Boolean).length + ' / ' + (room.seatCount || 8);
    const rt = root.querySelector('#vhRoomTitle');
    if (rt) rt.textContent = room.title;
    const nb = root.querySelector('#vhNotice'), nt = root.querySelector('#vhNoticeText');
    if (nb && nt) { nb.hidden = !room.notice; nt.textContent = room.notice || ''; }
  }

  function renderControls() {
    const box = root.querySelector('#vhControls');
    if (!box || !room) return;
    const seatIdx = selfSeat();
    const seat = selfSeatObj();
    const hasEmpty = (room.seats || []).some((s) => !s);
    let html = '';
    if (audioBlocked) html += `<button type="button" class="vh-ctl is-primary" data-act="unmute-audio">🔊 点此开启声音</button>`;
    if (seatIdx == null) {
      const handUp = Array.isArray(room.hands) && room.hands.some((h) => h && h.id === myId);
      html += `<button type="button" class="vh-ctl is-primary" data-act="take-seat" ${hasEmpty ? '' : 'disabled'}>${hasEmpty ? '🎙 上麦' : '麦位已满'}</button>`;
      html += `<button type="button" class="vh-ctl ${handUp ? 'is-muted' : ''}" data-act="hand">${handUp ? '✋ 已举手，点击取消' : '✋ 举手排麦'}</button>`;
      html += `<button type="button" class="vh-ctl" data-act="copy">📋 复制房间号</button>`;
    } else {
      const muted = !!(seat && seat.muted);
      html += `<button type="button" class="vh-ctl ${muted ? 'is-muted' : ''}" data-act="toggle-mute">${muted ? '🎤 开麦' : '🔇 静音'}</button>`;
      html += `<button type="button" class="vh-ctl" data-act="leave-seat">下麦</button>`;
      html += `<button type="button" class="vh-ctl" data-act="copy">📋 复制房间号</button>`;
    }
    html += `<button type="button" class="vh-ctl" data-act="share">🔗 分享房间${roomPass ? '和密码' : ''}</button>`;
    html += `<button type="button" class="vh-ctl is-live" data-act="leave">退出房间</button>`;
    if (isHost()) html += `<button type="button" class="vh-ctl" data-act="edit-notice">📢 编辑公告</button>`;
    if (isHost()) html += `<button type="button" class="vh-ctl is-live" data-act="close-room">关闭房间</button>`;
    box.innerHTML = html;
  }

  function renderChat() {
    const box = root.querySelector('#vhChat');
    if (!box) return;
    if (!chatMsgs.length) {
      box.innerHTML = '<div class="vh-chat-empty">还没有人说话，先打个招呼吧 👋</div>';
      return;
    }
    box.innerHTML = chatMsgs.map((m) => {
      const isSelf = m.userId === myId;
      return `<div class="vh-chat-msg ${isSelf ? 'is-self' : ''}">
        ${avatarHtml(m.name, m.avatar)}
        <div class="vh-chat-bubble"><div class="vh-chat-meta">${esc(m.name)}${isSelf ? '（你）' : ''}</div>${esc(m.text)}</div>
      </div>`;
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  function appendChat(m) {
    if (!m || !m.id) return;
    if (chatMsgs.some((x) => x.id === m.id)) return;
    chatMsgs.push(m);
    chatMsgs.sort((a, b) => a.ts - b.ts);
    if (chatMsgs.length > 80) chatMsgs = chatMsgs.slice(-80);
    renderChat();
  }
  function mergeMessages(list) {
    const map = new Map(chatMsgs.map((m) => [m.id, m]));
    for (const m of list || []) if (m && m.id) map.set(m.id, m);
    chatMsgs = [...map.values()].sort((a, b) => a.ts - b.ts).slice(-80);
    renderChat();
  }

  /* ---------------- 状态应用 ---------------- */
  function applyState(r, force) {
    if (!r || !room) return;
    if (r.id !== room.id) return;
    const prevKey = seatKey(room);
    const prevSeat = selfSeat();
    const wasSeated = prevSeat != null;
    room = r;
    const newKey = seatKey(room);
    if (prevKey !== newKey) {
      // 麦位成员变化：重建所有点对点连接，确保每个人声路一致
      closeAllRtc();
    }
    const seatIdx = selfSeat();
    const seat = selfSeatObj();
    if (seatIdx == null) {
      if (localStream) stopLocalMic();
    } else {
      applyLocalMute(!!(seat && seat.muted));
      if (wasSeated && localStream) syncLocalTrackToPcs();
      if (!wasSeated && !force && localStream) syncLocalTrackToPcs();
    }
    renderSeats();
    renderMembers();
    renderControls();
    if (Array.isArray(r.messages)) mergeMessages(r.messages);
    else renderChat();
    // 重新渲染麦位后，把正在说话的高亮补回来
    for (const uid of speakingMap.keys()) refreshSpeakingDom(uid, isSpeakingUser(uid));
    reconcileRtc();
  }

  /* ---------------- 麦克风 ---------------- */
  function ensureAudioCtx() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    } catch { return null; }
  }

  async function ensureMic() {
    if (localStream) return localStream;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('当前浏览器不支持麦克风采集');
    }
    ensureAudioCtx();
    let s;
    try {
      s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        video: false,
      });
    } catch (e) {
      if (e && e.name === 'NotAllowedError') throw new Error('需要麦克风权限，请在系统弹窗点“允许”后重试');
      if (e && (e.name === 'NotReadableError' || e.name === 'OverconstrainedError' || e.name === 'TypeError' || e.name === 'AbortError')) {
        try { s = await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); }
        catch (e2) {
          if (e2 && e2.name === 'NotAllowedError') throw new Error('需要麦克风权限，请在系统弹窗点“允许”后重试');
          throw new Error('麦克风被占用或系统未放行，请检查昕屿的麦克风权限后重试');
        }
      } else throw e;
    }
    localStream = s;
    const seat = selfSeatObj();
    applyLocalMute(!!(seat && seat.muted));
    syncLocalTrackToPcs();
    startMeter('local', s, myId);
    ensureAudioCtx();
    return localStream;
  }

  function stopLocalMic() {
    stopMeter('local');
    if (localStream) {
      try { localStream.getTracks().forEach((t) => t.stop()); } catch {}
      localStream = null;
    }
    // 下麦后关闭所有发出去的连接；听众连接由 reconcileRtc 清理
    for (const [target, connId] of [...outTargets]) closePc(connId);
  }

  function applyLocalMute(muted) {
    if (!localStream) return;
    try { localStream.getAudioTracks().forEach((t) => { t.enabled = !muted; }); } catch {}
  }

  function syncLocalTrackToPcs() {
    const track = localStream ? localStream.getAudioTracks()[0] : null;
    for (const rec of pcs.values()) {
      if (!rec.audioSender) continue;
      try { rec.audioSender.replaceTrack(track || null).catch(() => {}); } catch {}
    }
  }

  async function takeSeat(seatIdx) {
    if (!room) return;
    const s = (room.seats || [])[seatIdx];
    if (s && s.userId !== myId) return;
    try {
      await ensureMic();
    } catch (e) {
      notify('麦克风没打开：' + (e && e.message ? e.message : '请允许使用麦克风'));
      return;
    }
    try {
      const d = await api('/api/voice/rooms/' + room.id + '/seat', { method: 'POST', body: { seat: seatIdx } });
      if (d.room) applyState(d.room);
    } catch (e) {
      notify(e.message || '上麦失败');
      if (selfSeat() == null) stopLocalMic();
    }
  }

  async function leaveSeat() {
    if (!room || selfSeat() == null) return;
    try {
      const d = await api('/api/voice/rooms/' + room.id + '/seat/leave', { method: 'POST', body: {} });
      stopLocalMic();
      if (d.room) applyState(d.room);
    } catch (e) { notify(e.message || '下麦失败'); }
  }

  async function toggleMute() {
    if (!room) return;
    const seat = selfSeatObj();
    if (!seat) return;
    const nextMuted = !seat.muted;
    try {
      if (!nextMuted) await ensureMic();
      const d = await api('/api/voice/rooms/' + room.id + '/seat/mute', { method: 'POST', body: { muted: nextMuted } });
      if (d.room) applyState(d.room);
      applyLocalMute(nextMuted);
    } catch (e) {
      notify(e.message || '操作失败');
    }
  }

  /* ---------------- WebRTC ---------------- */
  function rtcConfig() {
    const list = meta && Array.isArray(meta.iceServers) && meta.iceServers.length ? meta.iceServers : [{ urls: ['stun:stun.qq.com:3478', 'stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
    return { iceServers: list, iceCandidatePoolSize: 0 };
  }

  function sendSignal(to, data) {
    if (!room || !to) return;
    api('/api/voice/rooms/' + room.id + '/signal', { method: 'POST', body: { to, data } }).catch(() => {});
  }

  function makeConnId() {
    pcSeq += 1;
    return 'c_' + myId.replace(/[^A-Za-z0-9]/g, '').slice(-6) + '_' + pcSeq + '_' + Math.random().toString(36).slice(2, 6);
  }

  function attachAudio(connId, streamObj, remoteId) {
    if (!streamObj) return;
    const sink = root.querySelector('#vhAudioSink');
    if (!sink) return;
    let el = audioEls.get(connId);
    if (!el || !el.isConnected) {
      el = document.createElement('audio');
      el.autoplay = true;
      el.setAttribute('playsinline', '');
      el.dataset.conn = connId;
      sink.appendChild(el);
      audioEls.set(connId, el);
    }
    try { el.srcObject = streamObj; } catch {}
    const p = el.play();
    if (p && p.catch) p.catch(() => {
      audioBlocked = true;
      if (room) renderControls();
    });
    startMeter(connId, streamObj, remoteId);
  }

  function removeAudio(connId) {
    const el = audioEls.get(connId);
    if (el) {
      try { el.pause(); el.srcObject = null; } catch {}
      try { el.remove(); } catch {}
      audioEls.delete(connId);
    }
    stopMeter(connId);
  }

  function createPc(connId, role, remoteId) {
    let pc;
    try { pc = new RTCPeerConnection(rtcConfig()); }
    catch (e) { notify('当前浏览器不支持语音通话'); throw e; }
    const rec = { pc, connId, role, remoteId, pending: [], audioSender: null };
    pcs.set(connId, rec);
    pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      const c = e.candidate;
      sendSignal(remoteId, {
        type: 'candidate',
        connId,
        candidate: {
          candidate: c.candidate,
          sdpMid: c.sdpMid,
          sdpMLineIndex: c.sdpMLineIndex,
          usernameFragment: c.usernameFragment || null,
        },
      });
    };
    pc.ontrack = (e) => {
      const streamObj = e.streams && e.streams[0] ? e.streams[0] : new MediaStream([e.track]);
      attachAudio(connId, streamObj, remoteId);
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState || pc.iceConnectionState;
      if (st === 'failed') {
        closePc(connId);
        setTimeout(() => { if (room) reconcileRtc(); }, 900);
      }
    };
    return rec;
  }

  function closePc(connId) {
    const rec = pcs.get(connId);
    if (!rec) return;
    pcs.delete(connId);
    if (rec.role === 'out' && rec.remoteId && outTargets.get(rec.remoteId) === connId) outTargets.delete(rec.remoteId);
    try { rec.pc.onicecandidate = null; rec.pc.ontrack = null; rec.pc.onconnectionstatechange = null; rec.pc.close(); } catch {}
    removeAudio(connId);
  }

  function closeAllRtc() {
    for (const id of [...pcs.keys()]) closePc(id);
    outTargets.clear();
    for (const id of [...audioEls.keys()]) removeAudio(id);
    const sink = root.querySelector('#vhAudioSink');
    if (sink) sink.innerHTML = '';
    audioBlocked = false;
  }

  async function startOutbound(remoteId) {
    if (!room || selfSeat() == null) return;
    if (outTargets.has(remoteId)) return;
    const connId = makeConnId();
    outTargets.set(remoteId, connId);
    let rec;
    try { rec = createPc(connId, 'out', remoteId); }
    catch { outTargets.delete(remoteId); return; }
    try {
      const trans = rec.pc.addTransceiver('audio', { direction: 'sendrecv' });
      rec.audioSender = trans.sender;
      const track = localStream ? localStream.getAudioTracks()[0] : null;
      if (track) { try { await trans.sender.replaceTrack(track); } catch {} }
      const offer = await rec.pc.createOffer();
      await rec.pc.setLocalDescription(offer);
      sendSignal(remoteId, { type: 'offer', connId, sdp: rec.pc.localDescription.sdp });
    } catch (e) {
      closePc(connId);
    }
  }

  function flushCandidates(rec) {
    if (!rec || !rec.pending.length) return;
    const list = rec.pending.splice(0);
    for (const c of list) {
      try { rec.pc.addIceCandidate(c).catch(() => {}); } catch {}
    }
  }

  async function handleSignal(msg) {
    if (!msg || !msg.data || !room) return;
    const from = msg.from;
    const data = msg.data;
    if (!from || from === myId) return;
    const connId = String(data.connId || '');
    if (!connId) return;

    if (data.type === 'offer') {
      if (pcs.has(connId)) closePc(connId);
      let rec;
      try { rec = createPc(connId, 'in', from); } catch { return; }
      try {
        await rec.pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        // 如果我也在麦上，这条连接要双向传声音
        if (selfSeat() != null) {
          const trans = rec.pc.getTransceivers().find((t) => t.receiver && t.receiver.track && t.receiver.track.kind === 'audio') || rec.pc.getTransceivers()[0];
          if (trans) {
            try { trans.direction = 'sendrecv'; } catch {}
            rec.audioSender = trans.sender;
            const track = localStream ? localStream.getAudioTracks()[0] : null;
            if (track) { try { await trans.sender.replaceTrack(track); } catch {} }
          }
        }
        flushCandidates(rec);
        const answer = await rec.pc.createAnswer();
        await rec.pc.setLocalDescription(answer);
        sendSignal(from, { type: 'answer', connId, sdp: rec.pc.localDescription.sdp });
      } catch (e) {
        closePc(connId);
      }
      return;
    }

    const rec = pcs.get(connId);
    if (!rec) return;

    if (data.type === 'answer') {
      try {
        await rec.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
        flushCandidates(rec);
      } catch { closePc(connId); }
    } else if (data.type === 'candidate') {
      const c = data.candidate;
      if (!c) return;
      if (rec.pc.remoteDescription && rec.pc.remoteDescription.type) {
        try { rec.pc.addIceCandidate(c).catch(() => {}); } catch {}
      } else {
        rec.pending.push(c);
      }
    } else if (data.type === 'bye') {
      closePc(connId);
    }
  }

  function shouldInitiate(target) {
    // 我在麦上：对听众由我发起；对方也在麦上时，按用户 id 小的发起，避免双向重复连接
    if (selfSeat() == null) return false;
    if (target.seat == null) return true;
    return myId < target.id;
  }

  function reconcileRtc() {
    if (!room) return;
    const members = room.members || [];
    const byId = new Map(members.map((m) => [m.id, m]));
    const mySeated = selfSeat() != null;

    if (mySeated) {
      const desired = new Set();
      for (const m of members) {
        if (m.id === myId) continue;
        if (shouldInitiate(m)) desired.add(m.id);
      }
      for (const target of [...outTargets.keys()]) {
        if (!desired.has(target)) {
          const cid = outTargets.get(target);
          if (cid) closePc(cid);
        }
      }
      for (const target of desired) {
        if (!outTargets.has(target)) startOutbound(target);
      }
    } else {
      for (const cid of [...outTargets.values()]) closePc(cid);
      outTargets.clear();
    }

    // 清理已经离开房间 / 不再在麦上的连接
    for (const rec of [...pcs.values()]) {
      const m = byId.get(rec.remoteId);
      if (!m) { closePc(rec.connId); continue; }
      // 我是听众时，只接收麦上的人发来的连接；对方下麦就断开
      if (!mySeated && m.seat == null) closePc(rec.connId);
      // 我在麦上时，对方是听众也应保持连接（由我发起），所以不关
    }
  }

  /* ---------------- 音量检测（说话高亮） ---------------- */
  function startMeter(key, streamObj, userId) {
    if (!streamObj || !userId) return;
    stopMeter(key);
    try {
      const ctx = ensureAudioCtx();
      if (!ctx) return;
      const source = ctx.createMediaStreamSource(streamObj);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.65;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const state = { source, analyser, data, userId, timer: 0, speaking: false };
      state.timer = setInterval(() => {
        try {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
          const rms = Math.sqrt(sum / data.length);
          const on = rms > 0.045;
          if (on !== state.speaking) {
            state.speaking = on;
            setSpeaking(key, userId, on);
          }
        } catch {}
      }, 140);
      meters.set(key, state);
    } catch {}
  }

  function stopMeter(key) {
    const st = meters.get(key);
    if (!st) return;
    clearInterval(st.timer);
    try { st.source.disconnect(); } catch {}
    try { st.analyser.disconnect(); } catch {}
    meters.delete(key);
    setSpeaking(key, st.userId, false);
  }

  function setSpeaking(key, userId, on) {
    let map = speakingMap.get(userId);
    if (!map) { map = new Map(); speakingMap.set(userId, map); }
    map.set(key, !!on);
    refreshSpeakingDom(userId, isSpeakingUser(userId));
  }

  function isSpeakingUser(userId) {
    const map = speakingMap.get(userId);
    if (!map) return false;
    for (const v of map.values()) if (v) return true;
    return false;
  }

  function refreshSpeakingDom(userId, on) {
    if (!root) return;
    root.querySelectorAll('.vh-seat').forEach((el) => {
      if (el.dataset.userId === userId) el.classList.toggle('is-speaking', !!on);
    });
  }

  /* ---------------- 房主管理 ---------------- */
  async function hostAction(action, userId) {
    if (!room) return;
    try {
      const d = await api('/api/voice/rooms/' + room.id + '/moderate', { method: 'POST', body: { action, userId } });
      if (d.room) applyState(d.room);
      else if (action === 'mute') notify('已禁麦');
      else if (action === 'unmute') notify('已解除禁麦');
      else if (action === 'seatdown') notify('已请下麦');
      else if (action === 'kick') notify('已请出房间');
      else if (action === 'approve') notify('已同意对方上麦');
      else if (action === 'transfer') notify('房主已移交');
    } catch (e) { notify(e.message || '操作失败'); }
  }

  async function toggleHand() {
    if (!room) return;
    try {
      const d = await api('/api/voice/rooms/' + room.id + '/hand', { method: 'POST', body: {} });
      if (d.room) applyState(d.room);
      notify(d.up ? '已举手排麦，等房主同意或看看空麦位' : '已取消举手');
    } catch (e) { notify(e.message || '操作失败'); }
  }
  async function editNotice() {
    if (!room || !isHost()) return;
    const v = await askInput({ title: '编辑房间公告', desc: '公告会显示在语音厅顶部，最多 120 个字；留空表示清空公告。', placeholder: '例如：今晚 9 点一起唱歌，欢迎新朋友～', value: room.notice || '', maxLength: 120 });
    if (v === null) return;
    try {
      const d = await api('/api/voice/rooms/' + room.id + '/moderate', { method: 'POST', body: { action: 'notice', notice: v } });
      if (d.room) applyState(d.room); else notify(v ? '公告已更新' : '公告已清空');
    } catch (e) { notify(e.message || '更新公告失败'); }
  }
  function askInput(opts) {
    const o = opts || {};
    return new Promise((resolve) => {
      const modal = document.createElement('div'); modal.className = 'modal vh-input-modal'; modal.style.display = 'flex';
      const card = document.createElement('div'); card.className = 'modal-card'; card.innerHTML = `<div class="modal-head"><h2>${esc(o.title || '请输入')}</h2>${o.desc ? `<p>${esc(o.desc)}</p>` : ''}</div>`;
      const input = document.createElement('input'); input.className = 'input'; input.type = 'text'; input.maxLength = o.maxLength || 120; input.placeholder = o.placeholder || ''; input.value = o.value || '';
      const actions = document.createElement('div'); actions.className = 'modal-actions';
      const cancel = document.createElement('button'); cancel.className = 'btn btn-ghost'; cancel.type = 'button'; cancel.textContent = '取消';
      const ok = document.createElement('button'); ok.className = 'btn btn-primary'; ok.type = 'button'; ok.textContent = '保存';
      actions.append(cancel, ok); card.append(input, actions); modal.appendChild(card); document.body.appendChild(modal);
      const done = (v) => { modal.remove(); resolve(v); };
      cancel.addEventListener('click', () => done(null));
      ok.addEventListener('click', () => done(input.value.trim()));
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(input.value.trim()); } });
      setTimeout(() => { try { input.focus(); } catch {} }, 30);
    });
  }
  async function shareRoom() {
    if (!room) return;
    const lines = ['来「昕屿」语音厅一起聊天吧～', '房间号：' + room.id, '房间名：' + room.title];
    if (roomPass) lines.push('房间密码：' + roomPass);
    const text = lines.join('\n');
    try {
      if (navigator.share) { await navigator.share({ title: '昕屿语音厅', text }); return; }
      throw new Error('no share');
    } catch {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); notify('已复制房间邀请和密码，发给好友就能进', 'ok'); }
        else throw new Error('no clipboard');
      } catch { notify(text); }
    }
  }
  function showVoiceFx(fx) {
    const layer = root && root.querySelector('#vhFxLayer'); if (!layer || !fx || !fx.emoji) return;
    const span = document.createElement('span'); span.className = 'vh-fx-item';
    span.textContent = fx.emoji + (fx.name ? ' ' + fx.name : '');
    span.style.left = (8 + Math.random() * 68) + '%';
    span.style.animationDelay = (Math.random() * 0.12) + 's';
    layer.appendChild(span);
    setTimeout(() => span.remove(), 2800);
  }
  async function sendFx(emoji) {
    if (!room) return;
    try { await api('/api/voice/rooms/' + room.id + '/fx', { method: 'POST', body: { emoji } }); }
    catch (e) { notify(e.message || '发送失败'); }
  }

  async function closeRoom() {
    if (!room) return;
    const ok = await askConfirm('关闭语音厅？', '关闭后厅里所有成员都会被请出，房间号也会失效。', '关闭房间');
    if (!ok) return;
    try {
      await api('/api/voice/rooms/' + room.id + '/moderate', { method: 'POST', body: { action: 'close' } });
    } catch (e) { notify(e.message || '关闭失败'); return; }
    leaveLocal('语音厅已关闭');
  }

  async function sendChat() {
    const input = root.querySelector('#vhChatInput');
    if (!input || !room) return;
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    try {
      const d = await api('/api/voice/rooms/' + room.id + '/chat', { method: 'POST', body: { text } });
      if (d.message) appendChat(d.message);
    } catch (e) {
      input.value = text;
      notify(e.message || '发送失败');
    }
  }

  /* ---------------- 事件委托 ---------------- */
  root.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'go-login') { if (typeof window.LHSetView === 'function') window.LHSetView('chat'); return; }
    if (act === 'refresh') { loadRooms(); return; }
    if (act === 'create') { createRoom(); return; }
    if (act === 'join-code') {
      const inp = root.querySelector('#vhJoinCode');
      joinRoom(inp ? inp.value : '');
      return;
    }
    if (act === 'join-room') { joinRoom(el.dataset.id); return; }
    if (act === 'back') { await leaveRoom(); return; }
    if (act === 'leave') { await leaveRoom(); return; }
    if (act === 'copy') {
      if (!room) return;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(room.id);
        else throw new Error('no clipboard');
        notify('已复制房间号 ' + room.id, 'ok');
      } catch { notify('房间号：' + room.id); }
      return;
    }
    if (act === 'hand') { await toggleHand(); return; }
    if (act === 'edit-notice') { await editNotice(); return; }
    if (act === 'share') { await shareRoom(); return; }
    if (act === 'fx') { await sendFx(el.dataset.emoji || '👏'); return; }
    if (act === 'approve') { const uid = el.dataset.user; if (uid) await hostAction('approve', uid); return; }
    if (act === 'transfer') {
      const uid = el.dataset.user; if (!uid || !room) return;
      const ok = await askConfirm('把房主移交给「' + (el.dataset.name || '对方') + '」？', '移交后你变成普通成员，对方可以管理麦位、公告和关闭房间。', '移交房主');
      if (ok) await hostAction('transfer', uid);
      return;
    }
    if (act === 'seat' || act === 'take-seat') {
      if (!room) return;
      let idx;
      if (act === 'seat') {
        idx = Number(el.dataset.seat);
        const s = (room.seats || [])[idx];
        if (s) {
          if (s.userId === myId) toggleMute();
          return;
        }
      } else {
        idx = (room.seats || []).findIndex((s) => !s);
        if (idx < 0) { notify('麦位已满，可以先旁听等空位'); return; }
      }
      await takeSeat(idx);
      return;
    }
    if (act === 'unmute-audio') {
      ensureAudioCtx();
      audioBlocked = false;
      for (const el of audioEls.values()) { try { const p = el.play(); if (p && p.catch) p.catch(() => {}); } catch {} }
      renderControls();
      notify('声音已开启', 'ok');
      return;
    }
    if (act === 'leave-seat') { await leaveSeat(); return; }
    if (act === 'toggle-mute') { await toggleMute(); return; }
    if (act === 'close-room') { await closeRoom(); return; }
    if (act === 'mute' || act === 'unmute' || act === 'seatdown' || act === 'kick') {
      const uid = el.dataset.user;
      if (!uid) return;
      if (act === 'kick') {
        const ok = await askConfirm('请出这个成员？', '对方会被移出语音厅，之后可以重新输入房间号加入。', '请出');
        if (!ok) return;
      }
      await hostAction(act, uid);
      return;
    }
  });

  root.addEventListener('submit', (e) => {
    if (e.target && e.target.id === 'vhChatForm') {
      e.preventDefault();
      sendChat();
    }
  });

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const id = e.target && e.target.id;
    if (id === 'vhJoinCode') { e.preventDefault(); joinRoom(e.target.value); }
    else if (id === 'vhTitle') { e.preventDefault(); createRoom(); }
  });

  // 页面加载时如果语音厅已经显示，自动初始化
  if (root.offsetParent !== null) {
    active = true;
    init();
  }
})();