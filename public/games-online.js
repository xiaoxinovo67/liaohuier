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
    { id: 'gomoku', name: '五子棋', glyph: '⚫', desc: '双人在线对弈 · 支持 13/15/19 路棋盘，先连五子获胜', players: '2 人' },
    { id: 'doudizhu', name: '斗地主', glyph: '🃏', desc: '三人斗地主 · 叫分抢地主，先出完手牌获胜', players: '3 人' },
    { id: 'undercover', name: '谁是卧底', glyph: '🕵️', desc: '4–8 人传词推理 · 轮流描述，投票找出卧底', players: '4–8 人' },
    { id: 'draw', name: '你画我猜', glyph: '🎨', desc: '2–8 人实时画板 · 轮流作画，抢答得分', players: '2–8 人' },
  ];
  const GAME_RULES = {
    gomoku: [
      { key: 'boardSize', label: '棋盘大小', default: 15, options: [
        { value: 13, label: '13×13 快棋' }, { value: 15, label: '15×15 标准' }, { value: 19, label: '19×19 大棋盘' },
      ] },
    ],
    doudizhu: [
      { key: 'bidMax', label: '叫分上限', default: 3, options: [
        { value: 1, label: '1 分封顶' }, { value: 2, label: '2 分封顶' }, { value: 3, label: '3 分封顶' },
      ] },
    ],
    undercover: [
      { key: 'rounds', label: '最多轮数', default: 4, options: [
        { value: 3, label: '3 轮' }, { value: 4, label: '4 轮' }, { value: 5, label: '5 轮' }, { value: 6, label: '6 轮' },
      ] },
      { key: 'undercoverCount', label: '卧底人数', default: 0, options: [
        { value: 0, label: '自动' }, { value: 1, label: '1 个' }, { value: 2, label: '2 个' },
      ] },
    ],
    draw: [
      { key: 'rounds', label: '作画轮数', default: 0, options: [
        { value: 0, label: '自动' }, { value: 2, label: '2 轮' }, { value: 3, label: '3 轮' }, { value: 4, label: '4 轮' }, { value: 5, label: '5 轮' },
      ] },
      { key: 'roundSeconds', label: '每轮时间', default: 60, options: [
        { value: 45, label: '45 秒' }, { value: 60, label: '60 秒' }, { value: 90, label: '90 秒' },
      ] },
    ],
  };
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
  let pendingInviteRoom = '';
  let inviteModal = null;
  let ruleModal = null;
  let pendingRule = null;
  let funModal = null;
  let funType = 'dice';
  let funBusy = false;
  let funResult = null;
  let funOptions = ['吃火锅', '看电影', '散步', '打游戏'];
  const FUN_TRUTHS = [
    '你最想删掉的一段聊天记录是什么？', '最近一次偷偷笑出声是因为什么？', '你手机里最舍不得删的一张照片是什么？',
    '如果明天醒来会一项技能，你选什么？', '你最近一次说谎是对谁说的？', '你理想中的周末是怎么过的？',
    '你做过最勇敢的一件事是什么？', '你最近单曲循环最多的是哪首歌？', '你最喜欢自己身上的哪个优点？',
    '如果只能带一样东西去荒岛，你带什么？', '你最近一次被感动是什么时候？', '你最想对一年前的自己说什么？',
  ];
  const FUN_DARES = [
    '用最夸张的语气念一句“今天也要开心呀”。', '给聊天列表里的第三个人发一句“在吗”。', '模仿一种动物叫三秒钟。',
    '用五个词形容你现在的心情。', '对着镜子夸自己三句。', '唱出你最近最常听的一句歌词。',
    '用方言说一句“我喜欢你”。', '摆一个你自认为最帅/最美的姿势保持五秒。', '把输入法第一页的第三个词念出来。',
    '给身边最近的人一个真诚的赞美。', '用播音腔说“晚安，好梦”。', '闭眼十秒，然后说出你最先想到的一个名字。',
  ];
  /* 游戏房连麦（WebRTC mesh） */
  let voiceOn = false;
  let voicePending = false;
  let voiceStream = null;
  let voicePeers = new Map();
  let voiceNeedsUnlock = false;
  let voiceRoomId = '';
  let voiceSink = null;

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
      if (pendingInviteRoom) {
        const inviteRoom = pendingInviteRoom; pendingInviteRoom = '';
        await joinRoom(inviteRoom);
        return;
      }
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
    closeInviteModal();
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
    stopGameVoice(false);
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
    stopGameVoice(true);
    active = false;
    stopStream();
    clearTimeout(lobbyTimer);
    closeFunModal();
  }
  window.xyGamesOpen = xyGamesOpen;
  window.xyGamesBlur = xyGamesBlur;
  window.xyGamesGetRoom = () => (room ? { id: room.id, game: room.game, gameName: room.gameName, status: room.status } : null);
  window.xyGamesJoinInvite = async (roomId) => {
    active = true;
    if (!inited) { pendingInviteRoom = String(roomId || ''); init(); return; }
    if (room && room.id === String(roomId)) { await refreshAndStream(); return; }
    if (room) { try { await leaveRoom(); } catch {} }
    await joinRoom(roomId);
  };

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
    else if (event === 'game:signal') handleVoiceSignal(data);
    else if (event === 'game:draw') handleIncomingStroke(data && data.stroke);
    else if (event === 'game:fun') handleFunBroadcast(data);
  }

  function applyRoom(r) {
    if (!r) return;
    if (room && r.id !== room.id) return;
    if (r.left) { stopGameVoice(false); room = null; store.del('xy_game_room'); loadLobby(); return; }
    room = r;
    syncVoiceWithRoom(r);
    renderRoom();
  }

  /* ---------------- 游戏房语音连麦 ---------------- */
  function voiceSinkEl() {
    if (!voiceSink) { voiceSink = document.createElement('div'); voiceSink.id = 'ogVoiceSink'; voiceSink.hidden = true; voiceSink.setAttribute('aria-hidden', 'true'); document.body.appendChild(voiceSink); }
    return voiceSink;
  }
  function attachVoiceAudio(peerId, stream) {
    const rec = voicePeers.get(peerId); if (!rec) return;
    rec.remoteStream = stream;
    let audio = rec.audio;
    if (!audio) { audio = document.createElement('audio'); audio.autoplay = true; audio.playsInline = true; audio.dataset.voicePeer = peerId; voiceSinkEl().appendChild(audio); rec.audio = audio; }
    try { audio.srcObject = stream; } catch {}
    try {
      const p = audio.play();
      if (p && p.catch) p.catch(() => { voiceNeedsUnlock = true; if (active && room) renderRoom(); });
    } catch { voiceNeedsUnlock = true; }
  }
  function safeSendSignal(peerId, data) {
    if (!room) return;
    api('/api/games/rooms/' + room.id + '/signal', { method: 'POST', body: { to: peerId, data } }).catch(() => {});
  }
  function dropVoicePeer(peerId, notifyBye) {
    const rec = voicePeers.get(peerId); if (!rec) return;
    voicePeers.delete(peerId);
    if (notifyBye && voiceOn) safeSendSignal(peerId, { type: 'bye' });
    try { rec.pc.ontrack = null; rec.pc.onicecandidate = null; rec.pc.onconnectionstatechange = null; rec.pc.close(); } catch {}
    try { if (rec.audio) { rec.audio.srcObject = null; rec.audio.remove(); } } catch {}
  }
  function createVoicePeer(peerId, initiator) {
    let rec = voicePeers.get(peerId); if (rec) return rec;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] });
    rec = { pc, pending: [], remoteStream: null, audio: null, initiator: !!initiator, offerStarted: false };
    voicePeers.set(peerId, rec);
    if (voiceStream) { try { voiceStream.getTracks().forEach((t) => pc.addTrack(t, voiceStream)); } catch {} }
    pc.onicecandidate = (e) => { if (e.candidate && voicePeers.get(peerId) === rec) safeSendSignal(peerId, { type: 'candidate', candidate: e.candidate }); };
    pc.ontrack = (e) => {
      if (voicePeers.get(peerId) !== rec) return;
      const st = (e.streams && e.streams[0]) || new MediaStream([e.track]);
      attachVoiceAudio(peerId, st);
    };
    pc.onconnectionstatechange = () => {
      if ((pc.connectionState === 'failed' || pc.connectionState === 'closed') && voicePeers.get(peerId) === rec) {
        dropVoicePeer(peerId, false);
      }
    };
    return rec;
  }
  async function startVoiceOffer(peerId) {
    const rec = createVoicePeer(peerId, true);
    if (rec.offerStarted) return; rec.offerStarted = true;
    try {
      const offer = await rec.pc.createOffer();
      await rec.pc.setLocalDescription(offer);
      safeSendSignal(peerId, { type: 'offer', sdp: offer.sdp });
    } catch { rec.offerStarted = false; }
  }
  async function handleVoiceSignal(msg) {
    if (!msg || !me || msg.to !== me.id || !room || !voiceOn) return;
    const from = String(msg.from || ''); const data = msg.data || {};
    if (!from || from === me.id) return;
    const type = data.type;
    if (type === 'offer') {
      const rec = createVoicePeer(from, false);
      try {
        await rec.pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        for (const c of rec.pending.splice(0)) { try { await rec.pc.addIceCandidate(c); } catch {} }
        const answer = await rec.pc.createAnswer();
        await rec.pc.setLocalDescription(answer);
        safeSendSignal(from, { type: 'answer', sdp: answer.sdp });
      } catch {}
    } else if (type === 'answer') {
      const rec = voicePeers.get(from); if (!rec) return;
      try {
        await rec.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
        for (const c of rec.pending.splice(0)) { try { await rec.pc.addIceCandidate(c); } catch {} }
      } catch {}
    } else if (type === 'candidate') {
      let rec = voicePeers.get(from);
      if (!rec) rec = createVoicePeer(from, false);
      if (rec.pc.remoteDescription && rec.pc.remoteDescription.type) { try { await rec.pc.addIceCandidate(data.candidate); } catch {} }
      else rec.pending.push(data.candidate);
    } else if (type === 'bye') {
      dropVoicePeer(from, false);
      if (active && room) renderRoom();
    }
  }
  function syncVoiceWithRoom(r) {
    if (!r || !me) return;
    if (voiceRoomId && voiceRoomId !== r.id) stopGameVoice(false);
    const myPlayer = (r.players || []).find((p) => p.id === me.id);
    if (!myPlayer || myPlayer.left) { if (voiceOn || voiceStream) stopGameVoice(false); return; }
    if (voiceOn && !myPlayer.voiceOn) { if (!voicePending) stopGameVoice(false); return; }
    if (!voiceOn) { for (const pid of [...voicePeers.keys()]) dropVoicePeer(pid, false); return; }
    const activeVoiceIds = new Set((r.players || []).filter((p) => !p.left && p.voiceOn && p.id !== me.id).map((p) => p.id));
    for (const pid of [...voicePeers.keys()]) if (!activeVoiceIds.has(pid)) dropVoicePeer(pid, false);
    for (const pid of activeVoiceIds) {
      if (!voicePeers.has(pid) && String(me.id) > String(pid)) startVoiceOffer(pid);
    }
  }
  function stopGameVoice(notifyServer) {
    const id = room && room.id;
    for (const pid of [...voicePeers.keys()]) dropVoicePeer(pid, true);
    voicePeers.clear();
    if (voiceStream) { try { voiceStream.getTracks().forEach((t) => t.stop()); } catch {} }
    voiceStream = null;
    const wasOn = voiceOn;
    voiceOn = false; voicePending = false; voiceNeedsUnlock = false; voiceRoomId = '';
    if (notifyServer && wasOn && id) {
      api('/api/games/rooms/' + id + '/voice', { method: 'POST', body: { on: false } }).then((d) => { if (room && room.id === id && d.room) applyRoom(d.room); }).catch(() => {});
    }
    if (room && active) renderRoom();
  }
  async function startGameVoice() {
    if (voiceOn || voicePending || !room) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { notify('这台设备不支持语音连麦'); return; }
    voicePending = true;
    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      } catch (e) {
        if (e && e.name === 'NotAllowedError') throw e;
        if (e && (e.name === 'NotReadableError' || e.name === 'OverconstrainedError' || e.name === 'TypeError' || e.name === 'AbortError')) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } else throw e;
      }
      if (!room) { try { stream.getTracks().forEach((t) => t.stop()); } catch {} voicePending = false; return; }
      voiceStream = stream; voiceOn = true; voiceRoomId = room.id; voiceNeedsUnlock = false;
      const d = await api('/api/games/rooms/' + room.id + '/voice', { method: 'POST', body: { on: true } });
      voicePending = false;
      if (d.room) applyRoom(d.room); else { syncVoiceWithRoom(room); renderRoom(); }
      notify('已开启语音连麦，戴耳机聊天更清楚哦', 'ok');
    } catch (e) {
      voicePending = false;
      if (voiceStream) { try { voiceStream.getTracks().forEach((t) => t.stop()); } catch {} }
      voiceStream = null; voiceOn = false;
      const msg = (e && e.name === 'NotAllowedError') ? '需要麦克风权限，请在系统弹窗点“允许”后重试' : ('语音连麦开启失败' + (e && e.message ? '：' + e.message : ''));
      notify(msg);
    }
  }
  function unlockVoiceAudio() {
    let ok = false;
    for (const rec of voicePeers.values()) {
      if (!rec.audio) continue;
      try { const p = rec.audio.play(); if (p && p.then) p.then(() => { voiceNeedsUnlock = false; if (active && room) renderRoom(); }).catch(() => {}); else ok = true; } catch {}
    }
    if (ok) voiceNeedsUnlock = false;
  }
  window.xyGamesVoiceState = () => ({
    on: voiceOn, pending: voicePending, stream: !!voiceStream,
    peers: Array.from(voicePeers.entries()).map(([id, rec]) => ({ id, connection: rec.pc.connectionState, hasRemote: !!(rec.remoteStream && rec.remoteStream.getAudioTracks().length) })),
  });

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
  async function joinRoom(code, password) {
    const id = String(code || '').trim();
    if (!/^\d{4,10}$/.test(id)) { notify('请输入正确的房间号'); return; }
    try {
      const d = await api('/api/games/rooms/' + id + '/join', { method: 'POST', body: password ? { password } : {} });
      stopStream();
      enterRoom(d.room);
    } catch (e) {
      if (e && e.code === 'ROOM_LOCKED' && password === undefined) {
        const pw = await window.LHPromptPassword({ title: '输入游戏房密码', desc: '房间 ' + id + ' 是密码房，输入密码后才能加入', placeholder: '4–12 位字母或数字' });
        if (pw === null) return;
        if (!pw) { notify('密码不能为空'); return; }
        return joinRoom(id, pw);
      }
      notify(e.message || '加入失败');
    }
  }
  async function createRoom(game, rules, password) {
    try {
      const body = { game, rules: rules || {} };
      if (password) body.password = password;
      const d = await api('/api/games/rooms', { method: 'POST', body });
      closeRuleModal();
      stopStream();
      enterRoom(d.room);
    } catch (e) { notify(e.message || '创建失败'); }
  }

  function closeRuleModal() {
    if (ruleModal) { try { ruleModal.remove(); } catch {} ruleModal = null; }
    pendingRule = null;
  }

  function openRuleModal(game) {
    const meta = GAMES.find((g) => g.id === game);
    const defs = GAME_RULES[game] || [];
    if (!meta || !defs.length) { createRoom(game, {}); return; }
    closeRuleModal();
    pendingRule = { game, values: {} };
    defs.forEach((d) => { pendingRule.values[d.key] = d.default; });
    ruleModal = document.createElement('div');
    ruleModal.className = 'og-rule-overlay';
    ruleModal.innerHTML = `
      <div class="og-rule-card" role="dialog" aria-modal="true" aria-label="设置房间规则">
        <div class="og-rule-head">
          <div><p class="eyebrow">ROOM RULES</p><h3>${meta.glyph} ${esc(meta.name)} · 房间规则</h3></div>
          <button type="button" class="og-btn og-btn-ghost og-btn-sm" data-rule-act="cancel">关闭</button>
        </div>
        ${defs.map((def) => `
          <div class="og-rule-row">
            <b>${esc(def.label)}</b>
            <div class="og-rule-opts">
              ${def.options.map((opt) => `<button type="button" class="og-rule-opt ${Number(opt.value) === Number(def.default) ? 'is-on' : ''}" data-rule-key="${esc(def.key)}" data-rule-value="${opt.value}">${esc(opt.label)}</button>`).join('')}
            </div>
          </div>`).join('')}
        <div class="og-rule-row">
          <b>房间密码（选填）</b>
          <input id="ogRoomPass" class="og-pass-input" type="password" maxlength="12" placeholder="4–12 位字母或数字；留空为公开房" autocomplete="off">
        </div>
        <p class="og-rule-tip">创建后所有进入房间的玩家都会按这套规则进行游戏；设置了密码就只有输入正确密码的人才能加入。</p>
        <div class="og-rule-actions">
          <button type="button" class="og-btn og-btn-ghost" data-rule-act="cancel">取消</button>
          <button type="button" class="og-btn og-btn-primary" data-rule-act="confirm">按这套规则创建房间</button>
        </div>
      </div>`;
    document.body.appendChild(ruleModal);
    ruleModal.addEventListener('click', (e) => {
      if (e.target === ruleModal) { closeRuleModal(); return; }
      const opt = e.target.closest('[data-rule-key]');
      if (opt && pendingRule) {
        const key = opt.dataset.ruleKey;
        const val = Number(opt.dataset.ruleValue);
        pendingRule.values[key] = val;
        ruleModal.querySelectorAll('[data-rule-key="' + key + '"]').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.ruleValue) === val));
        return;
      }
      const act = e.target.closest('[data-rule-act]');
      if (!act) return;
      if (act.dataset.ruleAct === 'cancel') { closeRuleModal(); return; }
      if (act.dataset.ruleAct === 'confirm' && pendingRule) {
        const gameId = pendingRule.game;
        const values = { ...pendingRule.values };
        const passEl = ruleModal && ruleModal.querySelector('#ogRoomPass');
        const pass = passEl ? passEl.value.trim() : '';
        if (pass && !/^[A-Za-z0-9]{4,12}$/.test(pass)) { notify('房间密码需要 4–12 位字母或数字'); return; }
        closeRuleModal();
        createRoom(gameId, values, pass);
      }
    });
  }

  /* ---------------- 休闲小游戏：骰子 / 转盘 / 真心话 / 大冒险 ---------------- */
  function closeFunModal() {
    if (funModal) { try { funModal.remove(); } catch {} funModal = null; }
  }
  function dieFace(n) { return ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][Math.max(1, Math.min(6, Number(n) || 1)) - 1] || '🎲'; }
  function funResultHtml() {
    if (!funResult) {
      if (funType === 'dice') return '<div class="og-fun-stage"><div class="og-fun-die">🎲</div><p>点下面的按钮掷一颗骰子</p></div>';
      if (funType === 'wheel') return '<div class="og-fun-stage"><div class="og-fun-wheel"><i></i><b>转</b></div><p>写好选项，点“转一下”让转盘帮你决定</p></div>';
      if (funType === 'truth') return '<div class="og-fun-stage"><div class="og-fun-card-mark">💭</div><p>抽一张真心话问题，认真回答它</p></div>';
      return '<div class="og-fun-stage"><div class="og-fun-card-mark">🔥</div><p>抽一张大冒险挑战，不要逃避哦</p></div>';
    }
    const f = funResult, t = f.type || funType;
    const by = f.byName ? '<small>' + esc(f.byName) + ' 的结果</small>' : '';
    if (t === 'dice') return '<div class="og-fun-stage is-result"><div class="og-fun-die is-live">' + dieFace(f.result) + '</div><b class="og-fun-result-text">掷出了 ' + esc(String(f.result)) + ' 点</b>' + by + '</div>';
    if (t === 'wheel') return '<div class="og-fun-stage is-result"><div class="og-fun-wheel is-result"><i></i><b>✓</b></div><b class="og-fun-result-text">转到：' + esc(String(f.result || '')) + '</b>' + by + '<p class="og-fun-opts-line">' + esc((f.options || funOptions).join(' · ')) + '</p></div>';
    return '<div class="og-fun-stage is-result"><div class="og-fun-card-mark">' + (t === 'truth' ? '💭' : '🔥') + '</div><b class="og-fun-result-text">' + (t === 'truth' ? '真心话' : '大冒险') + '</b><p class="og-fun-question">' + esc(String(f.result || '')) + '</p>' + by + '</div>';
  }
  function renderFunModal() {
    if (!funModal) return;
    const inRoom = !!room;
    const tabs = [['dice', '🎲 骰子'], ['wheel', '🎡 转盘'], ['truth', '💭 真心话'], ['dare', '🔥 大冒险']].map(([id, label]) => `<button type="button" class="og-fun-tab ${funType === id ? 'is-on' : ''}" data-fun-tab="${id}">${label}</button>`).join('');
    const actionLabel = funBusy ? '发送中…' : (inRoom ? '开始并同步给房间' : '开始');
    const optsRow = funType === 'wheel' ? `<div class="og-fun-opts"><label for="ogFunOpts">转盘选项（用逗号分隔，2–8 个）</label><input id="ogFunOpts" value="${esc(funOptions.join('，'))}" maxlength="120" autocomplete="off"></div>` : '';
    funModal.innerHTML = `<div class="og-fun-modal" role="dialog" aria-modal="true" aria-label="休闲小游戏">
      <div class="og-rule-head">
        <div><p class="eyebrow">MINI GAMES</p><h3>休闲小游戏</h3></div>
        <button type="button" class="og-btn og-btn-ghost og-btn-sm" data-fun-close>关闭</button>
      </div>
      <div class="og-fun-tabs">${tabs}</div>
      ${optsRow}
      ${funResultHtml()}
      <p class="og-fun-hint">${inRoom ? '结果会实时广播给房间里的所有人，大家都能看到。' : '当前在大厅，结果只显示给你；进入游戏房间后玩会自动广播给队友。'}</p>
      <div class="og-rule-actions">
        <button type="button" class="og-btn og-btn-ghost" data-fun-close>收起</button>
        <button type="button" class="og-btn og-btn-primary" data-fun-run ${funBusy ? 'disabled' : ''}>${actionLabel}</button>
      </div>
    </div>`;
  }
  function openFunModal(type) {
    if (['dice', 'wheel', 'truth', 'dare'].includes(type)) funType = type;
    funResult = null; funBusy = false;
    if (!funModal) {
      funModal = document.createElement('div');
      funModal.className = 'og-rule-overlay';
      document.body.appendChild(funModal);
      funModal.addEventListener('click', (e) => {
        if (e.target === funModal) { closeFunModal(); return; }
        const tab = e.target.closest('[data-fun-tab]');
        if (tab) { funType = tab.dataset.funTab; funResult = null; renderFunModal(); return; }
        if (e.target.closest('[data-fun-close]')) { closeFunModal(); return; }
        if (e.target.closest('[data-fun-run]')) { runFun(); return; }
      });
    }
    renderFunModal();
  }
  async function runFun() {
    if (funBusy) return;
    if (funType === 'wheel') {
      const inp = funModal && funModal.querySelector('#ogFunOpts');
      const raw = inp ? inp.value : funOptions.join(',');
      const opts = raw.split(/[,，、\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 8);
      if (opts.length < 2) { notify('转盘至少需要 2 个选项'); return; }
      funOptions = opts;
    }
    funBusy = true; funResult = null; renderFunModal();
    try {
      if (room) {
        const d = await api('/api/games/rooms/' + room.id + '/fun', { method: 'POST', body: { type: funType, options: funType === 'wheel' ? funOptions : undefined } });
        if (d && d.fun) { funResult = d.fun; renderFunModal(); }
      } else {
        let result = '';
        if (funType === 'dice') result = String(1 + Math.floor(Math.random() * 6));
        else if (funType === 'wheel') result = funOptions[Math.floor(Math.random() * funOptions.length)];
        else if (funType === 'truth') result = FUN_TRUTHS[Math.floor(Math.random() * FUN_TRUTHS.length)];
        else result = FUN_DARES[Math.floor(Math.random() * FUN_DARES.length)];
        funResult = { type: funType, result, options: funType === 'wheel' ? [...funOptions] : null, byName: '我' };
        renderFunModal();
      }
    } catch (e) { notify(e.message || '小游戏启动失败'); }
    finally { funBusy = false; renderFunModal(); }
  }
  function handleFunBroadcast(data) {
    if (!data || !data.type) return;
    funResult = data; funType = data.type;
    if (funModal) renderFunModal();
    const label = data.type === 'dice' ? '掷出了 ' + data.result + ' 点' : (data.type === 'wheel' ? '转到了「' + data.result + '」' : (data.type === 'truth' ? '真心话：' + data.result : '大冒险：' + data.result));
    notify((data.byName || '有人') + ' ' + label);
  }

  function closeInviteModal() {
    if (inviteModal) { try { inviteModal.remove(); } catch {} inviteModal = null; }
  }
  async function openInviteModal() {
    if (!room) return;
    const roomId = room.id;
    closeInviteModal();
    inviteModal = document.createElement('div');
    inviteModal.className = 'og-rule-overlay';
    inviteModal.innerHTML = `<div class="og-rule-card" role="dialog" aria-modal="true" aria-label="邀请好友组队">
      <div class="og-rule-head"><div><p class="eyebrow">TEAM UP</p><h3>邀请好友加入房间 ${esc(roomId)}</h3></div><button type="button" class="og-btn og-btn-ghost og-btn-sm" data-invite-act="close">关闭</button></div>
      <div class="og-invite-list" id="ogInviteList"><div class="og-empty">正在加载好友列表…</div></div>
      <p class="og-rule-tip">邀请会在对方屏幕上弹出，好友点“加入房间”就能直接进到这个房间；邀请 2 分钟内有效。</p>
    </div>`;
    document.body.appendChild(inviteModal);
    inviteModal.addEventListener('click', (e) => {
      if (e.target === inviteModal) { closeInviteModal(); return; }
      const act = e.target.closest('[data-invite-act="close"]'); if (act) { closeInviteModal(); return; }
      const btn = e.target.closest('[data-invite-uid]');
      if (!btn || btn.disabled) return;
      const uid = btn.dataset.inviteUid;
      btn.disabled = true;
      api('/api/games/rooms/' + encodeURIComponent(roomId) + '/invite', { method: 'POST', body: { userId: uid } })
        .then((d) => { btn.textContent = '已邀请'; notify(d.msg || '邀请已发送'); })
        .catch((err) => { btn.disabled = false; notify(err.message || '邀请失败'); });
    });
    try {
      const d = await api('/api/friends');
      const list = d.friends || [];
      const box = inviteModal && inviteModal.querySelector('#ogInviteList');
      if (!box) return;
      if (!list.length) { box.innerHTML = '<div class="og-empty">还没有好友，先去好友页加个好友吧。</div>'; return; }
      box.innerHTML = list.map((f) => `<div class="og-invite-item">${makeAvatarHtml(f.name, f.id)}<div><b>${esc(f.name)}</b><span>${f.online ? '在线' : '离线'}</span></div><button type="button" class="og-btn og-btn-primary og-btn-sm" data-invite-uid="${esc(f.id)}">邀请</button></div>`).join('');
    } catch (err) {
      const box = inviteModal && inviteModal.querySelector('#ogInviteList');
      if (box) box.innerHTML = '<div class="og-empty">' + esc(err.message || '加载好友失败') + '</div>';
    }
  }
  function makeAvatarHtml(name, uid) {
    const palette = ['#5C7A6B', '#6B7396', '#B47B63', '#8E6E8F', '#657E8C'];
    let h = 0; const s = String(uid || name || '岛民'); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    const ch = String(name || '岛').trim().slice(0, 1) || '岛';
    const avatar = me && me.avatarMap && uid && me.avatarMap[uid];
    return `<span class="og-invite-av" style="background:${palette[h % palette.length]}">${avatar ? `<img src="${esc(avatar)}" alt="" decoding="async">` : esc(ch)}</span>`;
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
        <div><b>${esc(r.gameName)}</b><span>房间 ${esc(r.id)} · ${r.playerCount}/${r.maxPlayers} 人 · 房主 ${esc(r.hostName)}${r.locked ? ' · 🔒 密码房' : ''}${r.rulesText ? ' · ' + esc(r.rulesText) : ''}</span></div>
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
          <div><b>语音厅 · 开麦聊天</b><span>开个房间，和朋友们上麦聊天，8 个麦位，最多 12 人一起连麦</span></div>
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
        <div class="og-fun-card">
          <div class="og-fun-head"><div><b>休闲小游戏</b><span>不用开局也能玩；在房间里玩会自动把结果同步给所有人</span></div></div>
          <div class="og-fun-grid">
            <button type="button" class="og-fun-tile" data-action="fun" data-fun="dice"><em>🎲</em><b>掷骰子</b><span>随机 1–6 点</span></button>
            <button type="button" class="og-fun-tile" data-action="fun" data-fun="wheel"><em>🎡</em><b>转盘决定</b><span>纠结吃什么就转它</span></button>
            <button type="button" class="og-fun-tile" data-action="fun" data-fun="truth"><em>💭</em><b>真心话</b><span>抽一张随机问题</span></button>
            <button type="button" class="og-fun-tile" data-action="fun" data-fun="dare"><em>🔥</em><b>大冒险</b><span>抽一张随机挑战</span></button>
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
    const myPlayer = me && (r.players || []).find((p) => p.id === me.id);
    const onCount = (r.players || []).filter((p) => !p.left && p.voiceOn).length;
    const mine = voiceOn || !!(myPlayer && myPlayer.voiceOn);
    return `
      <div class="og-room-head">
        <button class="og-btn og-btn-ghost og-btn-sm" data-action="leave">← 游戏厅</button>
        <div class="og-room-title">
          <span class="og-room-game">${glyphOf(r.game)} ${esc(r.gameName)}</span>
          <button class="og-code-chip" data-action="copy-code" title="点击复制">房间 ${esc(r.id)}</button>
          ${r.rulesText ? `<span class="og-code-chip" title="${esc(r.rulesText)}">${esc(r.rulesText.split(' · ')[0])}</span>` : ''}
        </div>
        <div class="og-room-head-end">
          <button class="og-voice-btn ${mine ? 'is-on' : ''}" type="button" data-action="voice-toggle" title="房间语音连麦"><span>${mine ? '🎙 语音已开' : '🎙 连麦'}</span><b>${onCount}</b></button>
          <span class="og-status ${r.status === 'playing' ? 'is-playing' : r.status === 'finished' ? 'is-finished' : ''}">${r.status === 'waiting' ? '等待中' : r.status === 'playing' ? '进行中' : '已结束'}</span>
        </div>
      </div>
      ${playersStrip(r)}
      ${(onCount > 0 || mine) ? `<div class="og-voice-bar ${voiceNeedsUnlock ? 'is-locked' : ''}">
        <span>🎧 ${mine ? '你正在连麦' : '房间语音连麦中'} · ${onCount} 人</span>
        ${voiceNeedsUnlock ? `<button type="button" class="og-voice-unlock" data-action="voice-unlock">🔊 点我听声音</button>` : ''}
        <em>${mine ? '再点连麦可关闭' : '点右上角「连麦」加入语音'}</em>
      </div>` : ''}`;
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
        ${r.rulesText ? `<p class="og-rule-line">房间规则：${esc(r.rulesText)}</p>` : ''}
        ${r.locked ? `<p class="og-rule-line">🔒 密码房 · 把房间号和密码一起告诉朋友</p>` : ''}
        <div class="og-wait-actions">
          ${isHost
            ? `<button class="og-btn og-btn-primary" data-action="start" ${enough ? '' : 'disabled'}>${isFinished ? '开始新一局' : '开始游戏'}</button>`
            : `<span class="og-hint">${enough ? '等待房主 ' + esc(seatName(r, r.players.find((p) => p.id === r.hostId)?.seat ?? 0)) + ' 开始游戏…' : '还差 ' + (r.minPlayers - activePlayers) + ' 人，把房间号发给朋友吧'}</span>`}
        </div>
        ${isHost && !enough ? `<p class="og-hint">还差 ${r.minPlayers - activePlayers} 人，把房间号发给朋友吧</p>` : ''}
        <div class="og-invite-row">
          <button class="og-btn og-btn-ghost og-btn-sm" type="button" data-action="invite-friends">＋ 邀请好友组队</button>
          <span class="og-hint">好友收到邀请后点一下就能进房间</span>
        </div>
        <div class="og-room-fun-row">
          <button class="og-btn og-btn-ghost og-btn-sm" type="button" data-action="fun" data-fun="dice">🎲 骰子</button>
          <button class="og-btn og-btn-ghost og-btn-sm" type="button" data-action="fun" data-fun="wheel">🎡 转盘</button>
          <button class="og-btn og-btn-ghost og-btn-sm" type="button" data-action="fun" data-fun="truth">💭 真心话</button>
          <button class="og-btn og-btn-ghost og-btn-sm" type="button" data-action="fun" data-fun="dare">🔥 大冒险</button>
        </div>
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
    const size = (r.rules && Number(r.rules.boardSize)) || 15;
    const pad = W * 0.075;
    const cell = (W - pad * 2) / (size - 1);
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--goban-bg').trim() || '#F4EBD8';
    const lineCol = getComputedStyle(document.documentElement).getPropertyValue('--goban-line').trim() || '#8F7E61';
    const starCol = getComputedStyle(document.documentElement).getPropertyValue('--goban-star').trim() || '#6F614A';
    ctx.clearRect(0, 0, W, H);
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, bg); grad.addColorStop(1, '#EADCC2');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = lineCol; ctx.lineWidth = size >= 19 ? 1 : 1.4;
    for (let i = 0; i < size; i++) {
      const pos = pad + i * cell;
      ctx.beginPath(); ctx.moveTo(pad, pos); ctx.lineTo(W - pad, pos); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pos, pad); ctx.lineTo(pos, H - pad); ctx.stroke();
    }
    ctx.fillStyle = starCol;
    const stars = size === 13 ? [3, 6, 9] : size === 19 ? [3, 9, 15] : size === 15 ? [3, 7, 11] : [];
    for (const y of stars) for (const x of stars) {
      ctx.beginPath(); ctx.arc(pad + x * cell, pad + y * cell, size >= 19 ? 3 : 3.6, 0, Math.PI * 2); ctx.fill();
    }
    const board = r.board || [];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const v = board[y * size + x];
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
      const bidMax = Number(r.bidMax) || 3;
      const bids = Array.from({ length: bidMax + 1 }, (_, v) => {
        const dis = !myTurn || (v > 0 && v <= highest);
        const label = v === 0 ? '不叫' : v + ' 分';
        return `<button class="og-btn ${v === bidMax ? 'og-btn-primary' : 'og-btn-ghost'} og-btn-sm" data-action="dz-bid" data-bid="${v}" ${dis ? 'disabled' : ''}>${label}</button>`;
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
    if (!room.deadline) { if (el.textContent) el.textContent = ''; return; }
    const left = Math.max(0, Math.ceil((room.deadline - Date.now()) / 1000));
    const txt = room.game === 'draw' && room.phase === 'roundEnd' ? '下一轮 ' + left + 's' : left + 's';
    // v3.6.3 P8：秒数没变就不写 DOM（原来每 500ms 写一次，同一秒会重复写两遍同样的字）
    if (el.textContent !== txt) el.textContent = txt;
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
          const size = (room.rules && Number(room.rules.boardSize)) || 15;
          const W = canvas.width, pad = W * 0.075, cell = (W - pad * 2) / (size - 1);
          const x = ((e.clientX - rect.left) / rect.width * W - pad) / cell;
          const y = ((e.clientY - rect.top) / rect.height * W - pad) / cell;
          const c = Math.round(x), r2 = Math.round(y);
          if (c < 0 || c > size - 1 || r2 < 0 || r2 > size - 1) return;
          const dist = Math.hypot(x - c, y - r2);
          if (dist > 0.48) return;
          postAction({ action: 'move', x: c, y: r2 });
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
    if (action === 'fun') { openFunModal(btn.dataset.fun || 'dice'); return; }
    if (action === 'invite-friends') { openInviteModal(); return; }
    if (action === 'create') { openRuleModal(btn.dataset.game); return; }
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
    if (action === 'voice-toggle') {
      if (voiceOn || voicePending) stopGameVoice(true); else startGameVoice();
      return;
    }
    if (action === 'voice-unlock') { unlockVoiceAudio(); return; }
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