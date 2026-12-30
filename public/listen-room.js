/* 昕屿 · 一起听（同步音乐房）前端 */
(() => {
  'use strict';
  const root = document.getElementById('xyListen');
  if (!root) return;

  const API_BASE = String(window.LH_API_BASE || '').replace(/\/+$/, '');
  const IS_WEB = /^https?:$/.test(location.protocol);
  const store = { get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } } };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const apiUrl = (p) => API_BASE + p;
  const trackSrc = (t) => apiUrl('/' + String((t && t.url) || '').replace(/^\/+/, ''));

  let me = null, active = false, inited = false, initStarted = false;
  let room = null, stream = null, reconnectTimer = 0, lobbyTimer = 0, lobbyRooms = [];
  let meta = { tracks: [], reactions: ['❤️', '👏', '🔥', '🎵', '😭', '✨'], maxMembers: 24, maxQueue: 30 };
  let chatMsgs = [];
  let audio = null, currentSrc = '', stateRecvAt = 0, prevPlaying = false, prevTrackId = '', seekHold = false;
  let progressTimer = 0;
  let shellRoomId = '';
  let lastChatSig = '';

  const fmtTime = (s) => { s = Math.max(0, Math.floor(Number(s) || 0)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  function notify(msg) {
    const el = document.createElement('div'); el.className = 'og-toast'; el.textContent = msg; document.body.appendChild(el);
    setTimeout(() => el.classList.add('is-out'), 1900); setTimeout(() => el.remove(), 2300);
  }
  async function api(path, opts = {}) {
    const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    if (IS_WEB) headers['X-Requested-With'] = 'liaohuier-web';
    const savedToken = store.get('lh_token'); if (savedToken) headers.Authorization = 'Bearer ' + savedToken;
    const init = { method: opts.method || 'GET', headers, credentials: IS_WEB ? 'same-origin' : 'omit', cache: 'no-store' };
    if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    const res = await fetch(apiUrl(path), init);
    let data = null; try { data = await res.json(); } catch {}
    if (!res.ok || !data || data.ok === false) { const err = new Error((data && (data.msg || data.error)) || ('请求失败 ' + res.status)); err.code = data && data.code; err.status = res.status; throw err; }
    return data;
  }

  /* ---------------- 入口 ---------------- */
  function init() {
    if (initStarted) return; initStarted = true;
    root.innerHTML = '<div class="lt-loading">一起听加载中…</div>';
    (async () => {
      try { const d = await api('/api/auth/me'); me = d.user; }
      catch (e) { root.innerHTML = '<div class="lt-loading">' + esc(e.message || '请先登录') + '</div>'; initStarted = false; return; }
      try { const m = await api('/api/listen/meta'); meta = Object.assign(meta, m); } catch {}
      inited = true;
      if (room) { renderRoomShell(); updateRoomUI(true); connectStream(room.id); }
      else loadRooms(false).then(startLobbyPolling);
    })();
  }
  async function loadMetaIfNeeded() { if (!meta.tracks.length) { try { const m = await api('/api/listen/meta'); meta = Object.assign(meta, m); } catch {} } }
  function startLobbyPolling() {
    stopLobbyPolling();
    lobbyTimer = setTimeout(function loop() {
      if (!active || room) return;
      loadRooms(true).finally(() => { if (active && !room) lobbyTimer = setTimeout(loop, 5000); });
    }, 5000);
  }
  function stopLobbyPolling() { clearTimeout(lobbyTimer); lobbyTimer = 0; }

  async function loadRooms(silent) {
    try { const d = await api('/api/listen/rooms'); lobbyRooms = d.rooms || []; }
    catch (e) { lobbyRooms = []; if (!silent && !room) notify(e.message || '加载房间失败'); }
    if (!room) renderLobby();
  }

  function coverStyle(t) {
    const c = (t && Array.isArray(t.cover) && t.cover.length >= 2) ? t.cover : ['#5C7A6B', '#B7D2C4'];
    return 'background:linear-gradient(145deg,' + c[0] + ',' + c[1] + ')';
  }

  /* ---------------- 大厅 ---------------- */
  function renderLobby() {
    const trackPills = (meta.tracks || []).slice(0, 5).map((t) => `<span class="lt-style-pill" style="${coverStyle(t)}">${esc(t.title)}</span>`).join('');
    const cards = lobbyRooms.length ? lobbyRooms.map((r) => {
      const t = r.track;
      return `<div class="lt-lobby-card">
        <div class="lt-lobby-cover" style="${coverStyle(t)}"><span class="${r.playing ? 'is-spin' : ''}">♪</span></div>
        <div class="lt-lobby-info">
          <b>${esc(r.title)}</b>
          <span>房间 ${esc(r.id)} · 房主 ${esc(r.hostName)} · ${r.memberCount}/${r.maxMembers || 24} 人${r.locked ? ' · 🔒 密码房' : ''}</span>
          <em>${t ? (r.playing ? '正在播放 · ' : '已暂停 · ') + esc(t.title) + ' - ' + esc(t.artist) : '还没有选歌'}</em>
        </div>
        <button type="button" class="lt-btn lt-btn-primary lt-btn-sm" data-act="join-room" data-id="${esc(r.id)}">加入</button>
      </div>`;
    }).join('') : '<div class="lt-empty">还没有人开一起听房间，来开第一间吧。</div>';
    root.innerHTML = `
      <div class="lt-shell lt-lobby">
        <div class="lt-hero">
          <div>
            <p class="eyebrow">LISTEN TOGETHER</p>
            <h2>一起听 · 同步音乐房</h2>
            <p>建一个房间，所有人在同一秒听到同一句歌词。房主控制播放进度，大家可以一起点歌、聊天、发个表情回应。</p>
            <div class="lt-style-row">${trackPills}</div>
          </div>
          <form class="lt-create" id="ltCreateForm">
            <label for="ltTitle">给你的房间起个名字</label>
            <div class="lt-create-row"><input id="ltTitle" maxlength="24" placeholder="例如：深夜一起听民谣" autocomplete="off"><button class="lt-btn lt-btn-primary" type="submit">创建房间</button></div>
            <div class="lt-pass-row"><input id="ltPassword" type="password" maxlength="12" placeholder="房间密码（选填，4–12 位字母或数字）" autocomplete="off"><span>设了密码就是私密房，留空为公开房</span></div>
          </form>
        </div>
        <div class="lt-join-row">
          <div class="lt-join-box"><span>有房间号？</span><input id="ltJoinCode" inputmode="numeric" maxlength="8" placeholder="输入 6 位房间号" autocomplete="off"><button type="button" class="lt-btn lt-btn-ghost lt-btn-sm" data-act="join-code">加入</button></div>
          <button type="button" class="lt-btn lt-btn-ghost lt-btn-sm" data-act="refresh">刷新房间</button>
        </div>
        <div class="lt-section-head"><h3>正在进行的房间</h3><span>${lobbyRooms.length} 间</span></div>
        <div class="lt-lobby-list">${cards}</div>
      </div>`;
    const form = root.querySelector('#ltCreateForm');
    if (form) form.addEventListener('submit', (e) => { e.preventDefault(); const inp = root.querySelector('#ltTitle'); const pw = root.querySelector('#ltPassword'); createRoom(inp ? inp.value.trim() : '', pw ? pw.value.trim() : ''); });
  }

  async function createRoom(title, password) {
    const pw = password || '';
    if (pw && !/^[A-Za-z0-9]{4,12}$/.test(pw)) { notify('房间密码需要 4–12 位字母或数字'); return; }
    try {
      const d = await api('/api/listen/rooms', { method: 'POST', body: { title, password: pw } });
      enterRoom(d.room);
    } catch (e) { notify(e.message || '创建失败'); }
  }
  async function joinRoom(id, password) {
    const code = String(id || '').trim();
    if (!/^\d{4,10}$/.test(code)) { notify('请输入正确的房间号'); return; }
    try { const d = await api('/api/listen/rooms/' + code + '/join', { method: 'POST', body: password ? { password } : {} }); enterRoom(d.room); }
    catch (e) {
      if (e && e.code === 'ROOM_LOCKED' && password === undefined) {
        const pw = await window.LHPromptPassword({ title: '输入一起听房间密码', desc: '房间 ' + code + ' 是密码房，输入密码后才能进去一起听', placeholder: '4–12 位字母或数字' });
        if (pw === null) return;
        if (!pw) { notify('密码不能为空'); return; }
        return joinRoom(code, pw);
      }
      notify(e.message || '加入失败'); loadRooms(true);
    }
  }

  /* ---------------- 房间 ---------------- */
  function enterRoom(r) {
    stopLobbyPolling();
    if (!r || !r.id) return;
    room = r; chatMsgs = r.chat || []; lastChatSig = '';
    stateRecvAt = Date.now(); prevPlaying = !!r.playing; prevTrackId = r.track ? r.track.id : '';
    renderRoomShell(); updateRoomUI(true); connectStream(r.id);
  }

  function renderRoomShell() {
    if (!room || shellRoomId === room.id) return;
    shellRoomId = room.id;
    const reactions = (meta.reactions || ['❤️', '👏', '🔥', '🎵', '😭', '✨']).map((em) => `<button type="button" class="lt-react-btn" data-act="react" data-emoji="${em}">${em}</button>`).join('');
    const options = (meta.tracks || []).map((t) => `<option value="${esc(t.id)}">${esc(t.title)} - ${esc(t.artist)}</option>`).join('');
    root.innerHTML = `
      <div class="lt-room">
        <div class="lt-room-head">
          <button type="button" class="lt-btn lt-btn-ghost lt-btn-sm" data-act="leave">← 离开房间</button>
          <div class="lt-room-title"><span>一起听</span><button type="button" class="lt-code-chip" data-act="copy-id">房间 ${esc(room.id)}</button><span class="lt-sync-chip"><i></i>实时同步</span></div>
          <span class="lt-host-chip" id="ltHostChip">房主</span>
        </div>
        <div class="lt-dj-bar" id="ltDjBar">
          <div class="lt-dj-now" id="ltDjNow">DJ 空位 · 下一位就是你</div>
          <div class="lt-dj-actions">
            <select id="ltDjTracks" aria-label="担任 DJ 的歌曲数"><option value="1">1 首</option><option value="2" selected>2 首</option><option value="3">3 首</option></select>
            <button type="button" class="lt-btn lt-btn-primary lt-btn-sm" data-act="dj" id="ltDjBtn">排队当 DJ</button>
          </div>
        </div>
        <div class="lt-stage" id="ltStage">
          <div class="lt-glow" id="ltGlow"></div>
          <div class="lt-player">
            <div class="lt-disc-wrap">
              <div class="lt-disc" id="ltDisc"><div class="lt-disc-cover" id="ltCover"></div><span class="lt-disc-hole"></span></div>
              <span class="lt-arm"></span>
            </div>
            <div class="lt-now">
              <p class="lt-eyebrow">NOW PLAYING · 一起听</p>
              <h2 id="ltTrackTitle">还没有播放歌曲</h2>
              <p class="lt-track-artist" id="ltTrackArtist">从下方点歌台选一首开始吧</p>
              <div class="lt-members" id="ltMembers"></div>
              <div class="lt-progress-wrap">
                <input class="lt-seek" id="ltSeek" type="range" min="0" max="1000" value="0" step="1" aria-label="播放进度">
                <div class="lt-times"><span id="ltCur">00:00</span><span id="ltDur">--:--</span></div>
              </div>
              <div class="lt-controls">
                <button type="button" class="lt-ctrl" id="ltPrev" data-act="prev" aria-label="上一首">⏮</button>
                <button type="button" class="lt-play" id="ltPlayBtn" data-act="toggle" aria-label="播放/暂停">▶</button>
                <button type="button" class="lt-ctrl" id="ltNext" data-act="next" aria-label="下一首">⏭</button>
                <span class="lt-host-hint" id="ltHostHint"></span>
              </div>
              <div class="lt-reaction-bar">${reactions}</div>
            </div>
          </div>
          <button type="button" class="lt-sound-unlock" id="ltSoundUnlock" hidden>🔊 点此开启同步声音</button>
        </div>
        <div class="lt-bottom">
          <section class="lt-panel lt-queue-panel">
            <div class="lt-panel-head"><h3>点歌队列</h3><span id="ltQueueCount">0 首</span></div>
            <div class="lt-queue" id="ltQueueList"></div>
            <div class="lt-add-song">
              <select id="ltSongSelect" aria-label="选择歌曲">${options}</select>
              <button type="button" class="lt-btn lt-btn-primary lt-btn-sm" data-act="queue">＋ 点歌</button>
            </div>
          </section>
          <section class="lt-panel lt-chat-panel">
            <div class="lt-panel-head"><h3>房间聊天</h3><span>一起听的人都在这里</span></div>
            <div class="lt-chat-list" id="ltChatList"></div>
            <form class="lt-chat-form" id="ltChatForm"><input id="ltChatInput" maxlength="200" placeholder="说点什么…" autocomplete="off" aria-label="房间聊天"><button type="submit">发送</button></form>
          </section>
        </div>
        <audio id="ltAudio" preload="auto"></audio>
        <div class="lt-react-layer" id="ltReactLayer"></div>
      </div>`;
    audio = root.querySelector('#ltAudio');
    currentSrc = '';
    if (audio) {
      audio.volume = 0.85;
      audio.addEventListener('ended', () => { if (room && room.playing) { const host = room.myId === room.hostId; if (host) post('next').catch(() => {}); } });
      audio.addEventListener('loadedmetadata', () => { if (room && room.track) syncAudio(true); });
    }
    const seek = root.querySelector('#ltSeek');
    if (seek) {
      seek.addEventListener('pointerdown', () => { seekHold = true; });
      seek.addEventListener('input', () => { const t = room && room.track; const dur = (t && t.duration) || 0; const el = root.querySelector('#ltCur'); if (el) el.textContent = fmtTime((Number(seek.value) / 1000) * dur); });
      seek.addEventListener('change', () => { seekHold = false; if (!room || room.myId !== room.hostId || !room.track) return; const pos = (Number(seek.value) / 1000) * (room.track.duration || 0); post('seek', { position: pos }).catch((e) => notify(e.message || '调整进度失败')); });
    }
    const form = root.querySelector('#ltChatForm');
    if (form) form.addEventListener('submit', (e) => {
      e.preventDefault(); const inp = root.querySelector('#ltChatInput'); const text = (inp && inp.value || '').trim(); if (!text) return;
      inp.value = '';
      post('chat', { text }).catch((err) => { notify(err.message || '发送失败'); inp.value = text; });
    });
    startProgressLoop();
  }

  function targetPosition() {
    if (!room || !room.track) return 0;
    let pos = Number(room.position) || 0;
    if (room.playing) pos += Math.max(0, Date.now() - stateRecvAt) / 1000;
    return Math.max(0, Math.min(room.track.duration || 0, pos));
  }

  function syncAudio(force) {
    if (!room || !audio) return;
    const t = room.track;
    if (!t) { audio.pause(); return; }
    const src = trackSrc(t);
    if (currentSrc !== src) {
      currentSrc = src; audio.src = src; try { audio.load(); } catch {} force = true;
    }
    const target = targetPosition();
    if (force || Math.abs((audio.currentTime || 0) - target) > 1.3) { try { audio.currentTime = target; } catch {} }
    if (room.playing) {
      const p = audio.play();
      if (p && p.catch) p.catch(() => { const b = root.querySelector('#ltSoundUnlock'); if (b) b.hidden = false; });
      else { const b = root.querySelector('#ltSoundUnlock'); if (b) b.hidden = true; }
    } else audio.pause();
  }

  function updateRoomUI(initial) {
    if (!room || !root) return;
    if (shellRoomId !== room.id) renderRoomShell();
    const isHost = room.myId === room.hostId;
    const t = room.track;
    const title = root.querySelector('#ltTrackTitle'); if (title) title.textContent = t ? t.title : '还没有播放歌曲';
    const artist = root.querySelector('#ltTrackArtist'); if (artist) artist.textContent = t ? (t.artist + ' · ' + (t.mood || '音乐')) : '从下方点歌台选一首开始吧';
    const disc = root.querySelector('#ltDisc'); if (disc) disc.classList.toggle('is-playing', !!room.playing && !!t);
    const cover = root.querySelector('#ltCover'); if (cover) cover.style.cssText = coverStyle(t);
    const glow = root.querySelector('#ltGlow'); if (glow) glow.style.cssText = coverStyle(t);
    const hostChip = root.querySelector('#ltHostChip'); if (hostChip) hostChip.textContent = '房主 · ' + room.hostName + (isHost ? '（你）' : '');
    const djNow = root.querySelector('#ltDjNow');
    const djBtn = root.querySelector('#ltDjBtn');
    if (djNow) {
      const cur = room.djCurrent; const q = room.djQueue || [];
      djNow.innerHTML = cur
        ? `🎧 本轮 DJ：<b>${esc(cur.name)}</b>${cur.userId === room.myId ? '（你）' : ''} · 还剩 ${cur.remaining} 首${q.length ? ` · 后面 ${q.length} 人排队` : ''}`
        : (q.length ? `🎧 ${q.length} 位岛民排队当 DJ` : '🎧 DJ 空位 · 下一位就是你');
    }
    if (djBtn) {
      const cur = room.djCurrent; const inQueue = (room.djQueue || []).some((d) => d.userId === room.myId);
      const isCur = cur && cur.userId === room.myId;
      djBtn.textContent = inQueue || isCur ? '退出 DJ 队列' : '排队当 DJ';
      djBtn.dataset.leave = (inQueue || isCur) ? '1' : '0';
    }
    const playBtn = root.querySelector('#ltPlayBtn'); if (playBtn) { playBtn.textContent = room.playing ? '❚❚' : '▶'; playBtn.disabled = !isHost; playBtn.title = isHost ? (room.playing ? '暂停' : '播放') : '只有房主可以控制播放'; }
    const prev = root.querySelector('#ltPrev'), next = root.querySelector('#ltNext');
    if (prev) prev.disabled = !isHost; if (next) next.disabled = !isHost;
    const seek = root.querySelector('#ltSeek'); if (seek) { seek.disabled = !isHost; if (!seekHold) seek.value = String(Math.round((targetPosition() / Math.max(1, (t && t.duration) || 1)) * 1000)); }
    const durEl = root.querySelector('#ltDur'); if (durEl) durEl.textContent = t ? fmtTime(t.duration || 0) : '--:--';
    const hint = root.querySelector('#ltHostHint'); if (hint) hint.textContent = isHost ? '你是房主，可以切歌、暂停和拖动进度；成员也能点歌' : '只有房主可以切歌和拖动进度，你可以点歌、聊天和发回应';
    const members = root.querySelector('#ltMembers');
    if (members) members.innerHTML = (room.members || []).map((m) => `<span class="lt-member ${m.host ? 'is-host' : ''}" title="${esc(m.name)}${m.host ? '（房主）' : ''}"><i>${esc(String(m.name || '岛').slice(0, 1))}</i></span>`).join('') + `<span class="lt-member-count">${room.memberCount || (room.members || []).length} 人在听</span>`;
    renderQueue(); renderChat();
    const prevWasPlaying = prevPlaying, prevTid = prevTrackId;
    prevPlaying = !!room.playing; prevTrackId = t ? t.id : '';
    if (initial || prevWasPlaying !== prevPlaying || prevTid !== prevTrackId) syncAudio(true);
  }

  function renderQueue() {
    const box = root.querySelector('#ltQueueList'); if (!box) return;
    const q = room.queue || [];
    const cnt = root.querySelector('#ltQueueCount'); if (cnt) cnt.textContent = q.length + ' 首';
    if (!q.length) { box.innerHTML = '<div class="lt-empty sm">队列空空的，点一首想让大家听的歌吧。</div>'; return; }
    const isHost = room.myId === room.hostId;
    box.innerHTML = q.map((item, i) => `<div class="lt-queue-item"><span class="lt-queue-no">${i + 1}</span><div class="lt-queue-main"><b>${esc(item.title)}</b><span>${esc(item.artist)} · ${esc(item.addedByName)} 点歌</span></div>${(isHost || item.addedBy === room.myId) ? `<button type="button" class="lt-queue-del" data-act="unqueue" data-qid="${esc(item.id)}" aria-label="移除">×</button>` : ''}</div>`).join('');
  }
  function renderChat() {
    const box = root.querySelector('#ltChatList'); if (!box) return;
    const sig = chatMsgs.map((m) => m.id).join(',');
    if (sig === lastChatSig) return;
    lastChatSig = sig;
    if (!chatMsgs.length) { box.innerHTML = '<div class="lt-empty sm">还没有人说话，先打个招呼吧。</div>'; return; }
    box.innerHTML = chatMsgs.map((m) => `<div class="lt-chat-item ${m.userId === room.myId ? 'is-me' : ''}"><b>${esc(m.name)}</b><p>${esc(m.text)}</p></div>`).join('');
    box.scrollTop = box.scrollHeight;
  }
  function floatReaction(r) {
    const layer = root.querySelector('#ltReactLayer'); if (!layer || !r) return;
    const el = document.createElement('div'); el.className = 'lt-float-react'; el.innerHTML = `<span>${esc(r.emoji || '❤️')}</span><small>${esc(r.name || '')}</small>`;
    el.style.left = (12 + Math.random() * 70) + '%';
    layer.appendChild(el); setTimeout(() => el.remove(), 2400);
  }

  function startProgressLoop() {
    clearInterval(progressTimer);
    progressTimer = setInterval(() => {
      if (!room || !room.track) return;
      const t = room.track;
      const pos = targetPosition();
      // v3.6.3 P8：页面看不见（切到别的页签/退后台）时不写进度 DOM，下面同步音频的逻辑照常跑
      if (active && !document.hidden) {
        const cur = root.querySelector('#ltCur');
        const curTxt = fmtTime(pos);
        if (cur && cur.textContent !== curTxt) cur.textContent = curTxt;
        const seek = root.querySelector('#ltSeek');
        if (seek && !seekHold && room.myId === room.hostId) { const sv = String(Math.round((pos / Math.max(1, t.duration || 1)) * 1000)); if (seek.value !== sv) seek.value = sv; }
      }
      if (room.playing && audio && audio.paused && !root.querySelector('#ltSoundUnlock:not([hidden])')) {
        if (!audio.error) { const p = audio.play(); if (p && p.catch) p.catch(() => { const b = root.querySelector('#ltSoundUnlock'); if (b) b.hidden = false; }); }
      }
      if (room.playing && audio && !audio.paused && Math.abs((audio.currentTime || 0) - pos) > 1.8) { try { audio.currentTime = pos; } catch {} }
    }, 500);
  }
  function stopProgressLoop() { clearInterval(progressTimer); progressTimer = 0; }

  function applyState(r, initial) {
    if (!r || !r.id) return;
    if (room && r.id !== room.id) return;
    if (!room) { enterRoom(r); return; }
    const prevChat = new Map(chatMsgs.map((m) => [m.id, m]));
    const incomingChat = Array.isArray(r.chat) ? r.chat : [];
    const merged = incomingChat.slice();
    chatMsgs = merged;
    room = Object.assign({}, r, { chat: chatMsgs });
    stateRecvAt = Date.now();
    updateRoomUI(!!initial);
    void prevChat;
  }

  /* ---------------- SSE ---------------- */
  function handleSseFrame(raw) {
    let event = 'message'; const dataLines = [];
    for (const line of raw.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (!dataLines.length) return;
    let data; try { data = JSON.parse(dataLines.join('\n')); } catch { return; }
    if (event === 'listen:state') { const initial = !room; applyState(data, false); if (initial) enterRoom(data); }
    else if (event === 'listen:chat') {
      const m = data && data.message; if (!m) return;
      if (!chatMsgs.some((x) => x.id === m.id)) { chatMsgs.push(m); if (chatMsgs.length > 100) chatMsgs = chatMsgs.slice(-100); lastChatSig = ''; renderChat(); }
    } else if (event === 'listen:react' || event === 'listen:fx') floatReaction(data);
    else if (event === 'listen:toast') notify(data && data.text || '');
  }
  function connectStream(id) {
    stopStream();
    const ctrl = new AbortController(); const myStream = { ctrl, id }; stream = myStream;
    (async () => {
      const headers = { Accept: 'text/event-stream' };
      if (IS_WEB) headers['X-Requested-With'] = 'liaohuier-web';
      const savedToken = store.get('lh_token'); if (savedToken) headers.Authorization = 'Bearer ' + savedToken;
      let res;
      try { res = await fetch(apiUrl('/api/listen/rooms/' + id + '/events'), { headers, cache: 'no-store', credentials: IS_WEB ? 'same-origin' : 'omit', signal: ctrl.signal }); }
      catch { if (stream === myStream && !ctrl.signal.aborted) scheduleReconnect(id); return; }
      if (stream !== myStream || ctrl.signal.aborted) return;
      if (!res.ok || !res.body) { if (res.status === 403 || res.status === 404) { if (stream === myStream) leaveLocal('房间已解散或你已被移出'); } else if (stream === myStream) scheduleReconnect(id); return; }
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done || stream !== myStream || ctrl.signal.aborted) break;
          buf += dec.decode(value, { stream: true });
          let idx;
          while ((idx = buf.indexOf('\n\n')) >= 0) { const raw = buf.slice(0, idx); buf = buf.slice(idx + 2); handleSseFrame(raw); }
          if (buf.length > 512 * 1024) buf = '';
        }
      } catch {}
      if (stream === myStream && !ctrl.signal.aborted) scheduleReconnect(id);
    })();
  }
  function scheduleReconnect(id) { clearTimeout(reconnectTimer); reconnectTimer = setTimeout(() => { if (room && room.id === id) connectStream(id); }, 1600); }
  function stopStream() { clearTimeout(reconnectTimer); reconnectTimer = 0; if (stream) { try { stream.ctrl.abort(); } catch {} stream = null; } }

  /* ---------------- 操作 ---------------- */
  async function post(sub, body) {
    if (!room) return null;
    const d = await api('/api/listen/rooms/' + room.id + '/' + sub, { method: 'POST', body: body || {} });
    if (d && d.room) applyState(d.room, false);
    return d;
  }
  function leaveLocal(msg) {
    stopStream(); stopProgressLoop();
    if (audio) { try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch {} }
    audio = null; currentSrc = ''; room = null; shellRoomId = ''; chatMsgs = []; lastChatSig = '';
    if (msg) notify(msg);
    renderLobby();
    if (inited) loadRooms(true).then(startLobbyPolling);
  }
  async function leaveRoom() {
    const id = room && room.id;
    leaveLocal('');
    if (id) { try { await api('/api/listen/rooms/' + id + '/leave', { method: 'POST', body: {} }); } catch {} }
  }

  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'refresh') { loadRooms(false); return; }
    if (act === 'join-code') { const inp = root.querySelector('#ltJoinCode'); joinRoom(inp && inp.value); return; }
    if (act === 'join-room') { joinRoom(btn.dataset.id); return; }
    if (!room) return;
    if (act === 'leave') { leaveRoom(); return; }
    if (act === 'copy-id') { try { await navigator.clipboard.writeText(room.id); notify('房间号已复制'); } catch { notify('房间号：' + room.id); } return; }
    if (act === 'toggle') {
      if (room.myId !== room.hostId) { notify('只有房主可以控制播放哦'); return; }
      btn.disabled = true;
      try { if (room.playing) await post('pause'); else await post('play', room.track ? { trackId: room.track.id } : {}); }
      catch (err) { notify(err.message || '操作失败'); } finally { btn.disabled = false; }
      return;
    }
    if (act === 'prev') { try { await post('prev'); } catch (err) { notify(err.message || '切歌失败'); } return; }
    if (act === 'next') { try { await post('next'); } catch (err) { notify(err.message || '切歌失败'); } return; }
    if (act === 'queue') {
      const sel = root.querySelector('#ltSongSelect'); const trackId = sel && sel.value; if (!trackId) return;
      btn.disabled = true;
      try { await post('queue', { trackId }); notify('已加入点歌队列'); } catch (err) { notify(err.message || '点歌失败'); } finally { btn.disabled = false; }
      return;
    }
    if (act === 'dj') {
      btn.disabled = true;
      try {
        if (btn.dataset.leave === '1') { await post('dj', { leave: true }); notify('已退出 DJ 队列'); }
        else { const s = root.querySelector('#ltDjTracks'); await post('dj', { tracks: Number(s ? s.value : 2) || 2 }); notify('已加入 DJ 轮值，播完当前轮到你'); }
      } catch (err) { notify(err.message || 'DJ 队列操作失败'); } finally { btn.disabled = false; }
      return;
    }
    if (act === 'unqueue') { try { await api('/api/listen/rooms/' + room.id + '/queue/' + encodeURIComponent(btn.dataset.qid), { method: 'DELETE' }); } catch (err) { notify(err.message || '移除失败'); } return; }
    if (act === 'react') { try { await post('react', { emoji: btn.dataset.emoji }); } catch (err) { notify(err.message || '发送失败'); } return; }
  });
  document.addEventListener('click', (e) => {
    const unlock = e.target.closest && e.target.closest('#ltSoundUnlock');
    if (unlock && audio) { audio.play().then(() => { unlock.hidden = true; }).catch(() => {}); }
  });

  /* ---------------- 对外接口 ---------------- */
  function xyListenOpen() {
    active = true;
    if (!inited) { init(); return; }
    if (room) { if (!stream) connectStream(room.id); renderRoomShell(); updateRoomUI(true); }
    else loadRooms(true).then(startLobbyPolling);
  }
  function xyListenBlur() {
    active = false;
    stopLobbyPolling();
    // 离开页面但仍在房间里时继续播放；只有点“离开房间”才会真正退出
  }
  window.xyListenOpen = xyListenOpen;
  window.xyListenBlur = xyListenBlur;
  window.xyListenJoinRoom = (id) => { if (!inited) { init(); setTimeout(() => joinRoom(id), 800); } else joinRoom(id); };

  if (root && root.offsetParent !== null) { active = true; init(); }
})();
