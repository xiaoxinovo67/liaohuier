/* ============================================================
   聊会儿 · 前端逻辑（零框架，原生 JS）
   ------------------------------------------------------------
   和 server.js 的约定：
     GET  /api/bootstrap                    房间列表 + 在线成员
     GET  /api/rooms/:id/messages?limit=300 某个房间最近的消息
     POST /api/rooms/:id/messages           发消息
     DELETE /api/messages/:id?clientId=     删自己的消息
     POST /api/rooms                        新建房间
     POST /api/me                           登记 / 修改昵称
     POST /api/typing                       正在输入
     GET  /api/events（SSE）                 实时收到：
          presence / message / message:delete / room / typing
   ============================================================ */
(() => {
  'use strict';

  /* ================= 小工具 ================= */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s);
  const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };

  function uuid() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch {}
    return 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  /** 建 DOM 元素：el('div', 'cls', { text:'x', dataset:{id:'1'}, 'aria-label':'y' }) */
  function el(tag, cls, attrs) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'text') n.textContent = v;
        else if (k === 'dataset') Object.assign(n.dataset, v);
        else n.setAttribute(k, v === true ? '' : v);
      }
    }
    return n;
  }

  /** 建一个 <svg class="ico"><use href="#i-xxx"></use></svg> */
  function icon(id) {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('class', 'ico');
    const u = document.createElementNS(SVG_NS, 'use');
    u.setAttribute('href', '#' + id);
    s.appendChild(u);
    return s;
  }

  const hueOf = (str) => {
    let h = 0;
    for (const ch of String(str || '?')) h = (h * 31 + ch.codePointAt(0)) % 360;
    return h;
  };
  const firstChar = (name) => (Array.from(String(name || '?').trim())[0] || '?');

  /** 头像：和示例页一致的 .avatar 结构，--av 决定渐变色相 */
  function makeAvatar(name, extra = '') {
    const a = el('span', 'avatar' + (extra ? ' ' + extra : ''), { 'aria-hidden': 'true' });
    a.style.setProperty('--av', String(hueOf(name)));
    a.appendChild(el('i', 'av-t', { text: firstChar(name) }));
    return a;
  }

  const pad2 = (n) => String(n).padStart(2, '0');
  const fmtTime = (ts) => { const d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };

  function dayKey(ts) { const d = new Date(ts); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }

  function fmtDay(ts) {
    const d = new Date(ts), now = new Date();
    const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((startOf(now) - startOf(d)) / 86400000);
    const md = (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
    if (diff === 0) return '今天 · ' + md;
    if (diff === 1) return '昨天 · ' + md;
    if (d.getFullYear() === now.getFullYear()) return md;
    return d.getFullYear() + ' 年 ' + md;
  }

  function fmtRoomTime(ts) {
    if (!ts) return '';
    const d = new Date(ts), now = new Date();
    const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((startOf(now) - startOf(d)) / 86400000);
    if (diff === 0) return fmtTime(ts);
    if (diff === 1) return '昨天';
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  /* ================= 状态 ================= */
  const state = {
    clientId: (() => { let id = store.get('lh_client'); if (!id) { id = uuid(); store.set('lh_client', id); } return id; })(),
    name: store.get('lh_name') || '',
    rooms: [],
    online: [],
    currentRoomId: null,
    messages: [],
    unread: {},
    replyTo: null,
    typing: new Map(),     // clientId -> { clientId, name, roomId, until }
    nearBottom: true,
    pendingNew: 0,
    connected: false,
    booted: false,
    es: null,
    sending: false,
  };

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
    });
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok || !data || data.ok === false) {
      throw new Error((data && data.msg) || ('请求失败（' + res.status + '）'));
    }
    return data;
  }

  /* ================= 轻提示 ================= */
  function toast(text) {
    const box = $('#toasts');
    const t = el('div', 'toast');
    t.appendChild(icon('i-check'));
    t.appendChild(document.createTextNode(text));
    box.appendChild(t);
    setTimeout(() => { t.classList.add('is-leaving'); setTimeout(() => t.remove(), 240); }, 2200);
  }

  /* ================= 弹层 ================= */
  const modalName = $('#modalName'), modalRoom = $('#modalRoom'), modalSearch = $('#modalSearch');
  const allModals = [modalName, modalRoom, modalSearch];

  function openModal(m, focusSel) {
    for (const x of allModals) if (x !== m) x.hidden = true;
    m.hidden = false;
    if (focusSel) setTimeout(() => { const f = $(focusSel, m); if (f) f.focus(); }, 40);
  }
  function closeModal(m) { m.hidden = true; }

  document.addEventListener('click', (e) => {
    const closer = e.target.closest('[data-close]');
    if (closer) { const mm = closer.closest('.modal'); if (mm) closeModal(mm); }
  });

  /* ================= 自己（左下角） ================= */
  function renderMe() {
    const av = $('#meAvatar');
    av.style.setProperty('--av', String(hueOf(state.name || '?')));
    av.querySelector('.av-t').textContent = firstChar(state.name || '?');
    $('#meName').textContent = state.name || '还没起名';
    updateMeState();
  }

  function updateMeState() {
    const st = $('#meState');
    const txt = $('#meStateText');
    if (!state.connected) { st.className = 'me-state is-wait'; txt.textContent = '重连中…'; }
    else if (!state.name) { st.className = 'me-state is-wait'; txt.textContent = '等你起名'; }
    else { st.className = 'me-state is-on'; txt.textContent = '在线'; }
  }

  /* ================= 昵称弹层 ================= */
  let nameModalFirst = false;
  function openNameModal(first) {
    nameModalFirst = !!first;
    $('#modalNameTitle').textContent = first ? '给自己起个名字' : '改个昵称';
    $('#modalNameDesc').textContent = first
      ? '它会显示在你的消息旁边，最多 16 个字，随时可以在左下角修改。'
      : '改完立刻生效；以前发过的消息还是原来的名字。';
    $('#btnNameSubmit').textContent = first ? '进入聊天室' : '保存';
    const inp = $('#inputName');
    inp.value = state.name || '';
    $('#nameErr').hidden = true;
    inp.removeAttribute('aria-invalid');
    openModal(modalName, '#inputName');
  }

  function showNameErr(msg) {
    const err = $('#nameErr');
    err.textContent = msg;
    err.hidden = false;
    $('#inputName').setAttribute('aria-invalid', 'true');
  }

  $('#btnProfile').addEventListener('click', () => openNameModal(false));

  const RANDOM_NAMES = ['南栀', '小满', '青柠', '阿澈', '木野', '晚风', '夏至', '北岛', '拾光', '林檎', '星河', '阿雾', '山茶', '知夏', '月见', '眠眠'];
  $('#btnRandomName').addEventListener('click', () => {
    const taken = new Set(state.online.map((p) => p.name));
    const pool = RANDOM_NAMES.filter((n) => !taken.has(n));
    const pick = (pool.length ? pool : RANDOM_NAMES)[Math.floor(Math.random() * (pool.length || RANDOM_NAMES.length))];
    $('#inputName').value = pick;
    $('#inputName').focus();
    $('#nameErr').hidden = true;
  });

  $('#formName').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#inputName').value.trim().replace(/\s+/g, ' ').slice(0, 16);
    if (!name) { showNameErr('昵称不能为空，最多 16 个字。'); return; }
    const btn = $('#btnNameSubmit');
    btn.disabled = true;
    try {
      await api('/api/me', { method: 'POST', body: { clientId: state.clientId, name } });
      const first = !state.name;
      state.name = name;
      store.set('lh_name', name);
      renderMe();
      closeModal(modalName);
      toast(first ? '欢迎，' + name : '昵称已更新');
    } catch (err) {
      showNameErr(err.message || '没保存成功，再试一次');
    } finally {
      btn.disabled = false;
    }
  });

  /* ================= 房间列表 ================= */
  function sortedRooms() {
    return [...state.rooms].sort((a, b) => {
      const at = a.last ? a.last.ts : -1;
      const bt = b.last ? b.last.ts : -1;
      if (bt !== at) return bt - at;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  function renderRooms() {
    const list = $('#roomList');
    list.textContent = '';
    const rooms = sortedRooms();
    $('#roomCount').textContent = String(rooms.length);

    for (const r of rooms) {
      const active = r.id === state.currentRoomId;
      const btn = el('button', 'room' + (active ? ' is-active' : ''), {
        type: 'button',
        'aria-current': active ? 'true' : null,
        dataset: { room: r.id },
      });
      const hash = el('span', 'room-hash');
      hash.appendChild(el('i', '', { text: '#' }));
      btn.appendChild(hash);

      const body = el('span', 'room-body');
      body.appendChild(el('span', 'room-name', { text: r.name }));
      const prev = r.last ? (r.last.name + '：' + oneLine(r.last.text)) : (r.topic || '还没有消息');
      body.appendChild(el('span', 'room-prev', { text: prev }));
      btn.appendChild(body);

      const side = el('span', 'room-side');
      if (r.last) side.appendChild(el('time', 'room-time', { text: fmtRoomTime(r.last.ts) }));
      const n = state.unread[r.id] || 0;
      if (n > 0) side.appendChild(el('span', 'badge', { text: n > 99 ? '99+' : String(n) }));
      btn.appendChild(side);

      list.appendChild(btn);
    }
  }

  $('#roomList').addEventListener('click', (e) => {
    const btn = e.target.closest('.room');
    if (btn && btn.dataset.room && btn.dataset.room !== state.currentRoomId) openRoom(btn.dataset.room);
  });

  /* ================= 新建房间 ================= */
  $('#btnNewRoom').addEventListener('click', () => {
    $('#inputRoomName').value = '';
    $('#inputRoomTopic').value = '';
    $('#roomNameErr').hidden = true;
    $('#inputRoomName').removeAttribute('aria-invalid');
    openModal(modalRoom, '#inputRoomName');
  });

  $('#formRoom').addEventListener('submit', async (e) => {
    e.preventDefault();
    const roomName = $('#inputRoomName').value.trim().slice(0, 20);
    const topic = $('#inputRoomTopic').value.trim().slice(0, 40);
    if (!roomName) {
      const err = $('#roomNameErr');
      err.textContent = '请输入 1–20 个字的房间名称。';
      err.hidden = false;
      $('#inputRoomName').setAttribute('aria-invalid', 'true');
      return;
    }
    const btn = $('#btnRoomSubmit');
    btn.disabled = true;
    try {
      const d = await api('/api/rooms', { method: 'POST', body: { clientId: state.clientId, roomName, topic } });
      if (!state.rooms.some((r) => r.id === d.room.id)) state.rooms.push(d.room);
      closeModal(modalRoom);
      await openRoom(d.room.id);
      toast('房间「' + d.room.name + '」已创建');
    } catch (err) {
      const errEl = $('#roomNameErr');
      errEl.textContent = err.message || '创建失败';
      errEl.hidden = false;
      $('#inputRoomName').setAttribute('aria-invalid', 'true');
    } finally {
      btn.disabled = false;
    }
  });

  /* ================= 消息渲染 ================= */
  const messagesEl = $('#messages');
  const msgList = $('#msgList');

  function actBtn(act, label, iconId) {
    const b = el('button', 'icon-btn press', { type: 'button', 'aria-label': label, dataset: { act } });
    b.appendChild(icon(iconId));
    return b;
  }

  function truncate(s, n) {
    const t = oneLine(s);
    const arr = Array.from(t);
    return arr.length > n ? arr.slice(0, n).join('') + '…' : t;
  }

  function renderMessages(newId) {
    msgList.textContent = '';

    let lastDay = '';
    let prevKey = null;
    let prevBody = null;
    let prevTs = 0;

    for (const m of state.messages) {
      const dk = dayKey(m.ts);
      if (dk !== lastDay) {
        msgList.appendChild(el('div', 'day', { text: fmtDay(m.ts) }));
        lastDay = dk;
        prevKey = null;
        prevBody = null;
      }

      const mine = m.clientId === state.clientId;
      const key = m.clientId || ('name:' + m.name);

      // 同一个人 5 分钟以内连发 → 并进同一组（和示例页一样只有一条头像/名字行）
      if (key !== prevKey || m.ts - prevTs > 5 * 60 * 1000) {
        const g = el('div', 'msg-group' + (mine ? ' is-me' : ''));
        g.appendChild(makeAvatar(m.name));
        const body = el('div', 'msg-body');
        const meta = el('div', 'msg-meta');
        meta.appendChild(el('span', 'msg-name', { text: m.name }));
        meta.appendChild(el('time', 'msg-time', { text: fmtTime(m.ts) }));
        body.appendChild(meta);
        g.appendChild(body);
        msgList.appendChild(g);
        prevBody = body;
      }

      const row = el('div', 'row', { dataset: { id: m.id } });
      const bubble = el('div', 'bubble');

      if (m.replyTo) {
        const q = el('span', 'quote');
        q.appendChild(el('b', '', { text: m.replyTo.name }));
        q.appendChild(document.createTextNode(truncate(m.replyTo.text, 56)));
        bubble.appendChild(q);
      }
      bubble.appendChild(document.createTextNode(m.text));
      row.appendChild(bubble);

      const acts = el('div', 'msg-acts', { role: 'group', 'aria-label': '消息操作' });
      acts.appendChild(actBtn('reply', '回复', 'i-reply'));
      acts.appendChild(actBtn('copy', '复制', 'i-copy'));
      if (mine) acts.appendChild(actBtn('delete', '删除', 'i-trash'));
      row.appendChild(acts);

      prevBody.appendChild(row);
      prevKey = key;
      prevTs = m.ts;
    }

    renderTypingRows();
    $('#emptyState').hidden = state.messages.length > 0;

    if (newId) {
      const row = msgList.querySelector('.row[data-id="' + cssEscape(newId) + '"]');
      if (row) { const g = row.closest('.msg-group'); if (g) g.classList.add('is-new'); }
    }
  }

  function cssEscape(s) { return (window.CSS && CSS.escape) ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'); }

  function renderTypingRows() {
    $$('.typing-row', msgList).forEach((n) => n.remove());
    const typers = [...state.typing.values()].filter((t) => t.roomId === state.currentRoomId && t.clientId !== state.clientId && t.until > Date.now());
    if (!typers.length) return;
    const row = el('div', 'typing-row');
    row.appendChild(makeAvatar(typers[0].name, 'sm'));
    const bub = el('span', 'typing-bubble');
    bub.appendChild(el('i')); bub.appendChild(el('i')); bub.appendChild(el('i'));
    row.appendChild(bub);
    row.appendChild(el('span', 'typing-text', { text: typers.map((t) => t.name).join('、') + ' 正在输入…' }));
    msgList.appendChild(row);
  }

  /* -------- 消息操作：回复 / 复制 / 删除 -------- */
  msgList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const row = btn.closest('.row');
    if (!row) return;
    const m = state.messages.find((x) => x.id === row.dataset.id);
    if (!m) return;

    if (btn.dataset.act === 'reply') startReply(m);
    else if (btn.dataset.act === 'copy') copyText(m.text);
    else if (btn.dataset.act === 'delete') deleteMessage(m);
  });

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); toast('已复制'); return; }
      throw new Error('no clipboard');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch {}
      ta.remove();
      toast(ok ? '已复制' : '复制失败，请手动选中复制');
    }
  }

  async function deleteMessage(m) {
    try {
      await api('/api/messages/' + encodeURIComponent(m.id) + '?clientId=' + encodeURIComponent(state.clientId), { method: 'DELETE' });
      toast('已删除');
    } catch (err) {
      toast(err.message || '删除失败');
    }
  }

  /* -------- 回复栏 -------- */
  function startReply(m) {
    state.replyTo = { id: m.id, name: m.name, text: m.text };
    updateReplyBar();
    $('#input').focus();
  }
  function clearReply() { state.replyTo = null; updateReplyBar(); }
  function updateReplyBar() {
    const bar = $('#replyBar');
    if (!state.replyTo) { bar.hidden = true; return; }
    $('#replyWho').textContent = '回复 ' + state.replyTo.name;
    $('#replyText').textContent = truncate(state.replyTo.text, 60);
    bar.hidden = false;
  }
  $('#btnReplyClose').addEventListener('click', () => { clearReply(); $('#input').focus(); });

  /* ================= 滚动 / 新消息提示 ================= */
  function showJumpNew() {
    $('#jumpNewText').textContent = state.pendingNew + ' 条新消息';
    $('#btnJumpNew').hidden = false;
  }
  function hideJumpNew() { $('#btnJumpNew').hidden = true; }

  function scrollToBottom(smooth) {
    state.nearBottom = true;
    state.pendingNew = 0;
    hideJumpNew();
    messagesEl.scrollTo({ top: messagesEl.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }

  messagesEl.addEventListener('scroll', () => {
    const near = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 90;
    state.nearBottom = near;
    if (near) { state.pendingNew = 0; hideJumpNew(); }
  }, { passive: true });

  $('#btnJumpNew').addEventListener('click', () => scrollToBottom(true));

  /* ================= 输入框 ================= */
  const input = $('#input');
  const btnSend = $('#btnSend');
  const emojiPop = $('#emojiPop');
  const btnEmoji = $('#btnEmoji');

  function autoGrow() {
    input.style.height = 'auto';
    if (input.value) input.style.height = Math.min(Math.max(input.scrollHeight, 44), 148) + 'px';
  }
  function updateSendState() { btnSend.disabled = !input.value.trim(); }

  let lastTypingSent = 0, typingStopTimer = 0, typingIsOn = false;

  function onInputChanged() {
    autoGrow();
    updateSendState();
    if (!state.name || !state.currentRoomId) return;
    const now = Date.now();
    if (now - lastTypingSent > 1500) {
      lastTypingSent = now;
      typingIsOn = true;
      api('/api/typing', { method: 'POST', body: { clientId: state.clientId, name: state.name, roomId: state.currentRoomId, typing: true } }).catch(() => {});
    }
    clearTimeout(typingStopTimer);
    typingStopTimer = setTimeout(stopTypingNow, 2600);
  }

  function stopTypingNow() {
    clearTimeout(typingStopTimer);
    typingStopTimer = 0;
    if (!typingIsOn) return;
    typingIsOn = false;
    lastTypingSent = 0;
    api('/api/typing', { method: 'POST', body: { clientId: state.clientId, name: state.name, roomId: state.currentRoomId, typing: false } }).catch(() => {});
  }

  input.addEventListener('input', onInputChanged);

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendMessage();
    }
  });

  btnSend.addEventListener('click', sendMessage);

  async function sendMessage() {
    const text = input.value.trim();
    if (!text || state.sending) return;
    if (!state.name) { openNameModal(!state.name); return; }
    if (!state.currentRoomId) { toast('先选一个房间'); return; }

    state.sending = true;
    btnSend.disabled = true;
    const roomId = state.currentRoomId;
    const replyToId = state.replyTo ? state.replyTo.id : undefined;

    input.value = '';
    autoGrow();
    updateSendState();
    clearReply();
    stopTypingNow();

    try {
      const d = await api('/api/rooms/' + encodeURIComponent(roomId) + '/messages', {
        method: 'POST',
        body: { clientId: state.clientId, name: state.name, text, replyToId },
      });
      // 正常情况下 SSE 会把这条消息推回来；SSE 掉线时用接口返回值兜底
      if (!state.connected && d && d.message) {
        onMessageEvent({ roomId, message: d.message });
      }
    } catch (err) {
      input.value = text;
      autoGrow();
      updateSendState();
      toast(err.message || '发送失败，稍后再试');
    } finally {
      state.sending = false;
      updateSendState();
    }
  }

  /* -------- 表情面板 -------- */
  function toggleEmoji(show) {
    emojiPop.hidden = !show;
    btnEmoji.setAttribute('aria-expanded', show ? 'true' : 'false');
  }
  btnEmoji.addEventListener('click', () => toggleEmoji(emojiPop.hidden));

  emojiPop.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    insertAtCaret(b.textContent);
  });

  document.addEventListener('pointerdown', (e) => {
    if (!emojiPop.hidden && !e.target.closest('#emojiPop') && !e.target.closest('#btnEmoji')) toggleEmoji(false);
  });

  function insertAtCaret(str) {
    const start = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
    const end = typeof input.selectionEnd === 'number' ? input.selectionEnd : start;
    input.value = input.value.slice(0, start) + str + input.value.slice(end);
    const pos = start + str.length;
    input.selectionStart = input.selectionEnd = pos;
    input.focus();
    autoGrow();
    updateSendState();
  }

  /* ================= 在线成员 ================= */
  function renderHeadStack() {
    const box = $('#headStack');
    box.textContent = '';
    for (const p of state.online.slice(0, 3)) box.appendChild(makeAvatar(p.name, 'xs'));
  }

  function isTypingInRoom(clientId, roomId) {
    const t = state.typing.get(clientId);
    return !!(t && t.roomId === roomId && t.until > Date.now());
  }

  function renderMembers() {
    const list = $('#memberList');
    list.textContent = '';
    const online = state.online.filter((p) => p.name);
    // 自己排到最后，别人在前
    const sorted = [...online].sort((a, b) => (a.clientId === state.clientId ? 1 : 0) - (b.clientId === state.clientId ? 1 : 0));

    for (const p of sorted) {
      const typing = isTypingInRoom(p.clientId, state.currentRoomId);
      const li = el('li', 'member' + (typing ? ' is-typing' : ''));
      li.appendChild(makeAvatar(p.name, 'sm'));
      const body = el('span', 'member-body');
      body.appendChild(el('span', 'member-name', { text: p.name + (p.clientId === state.clientId ? '（你）' : '') }));
      const st = el('span', 'member-state');
      st.appendChild(el('i', 'dot'));
      st.appendChild(document.createTextNode(typing ? '正在输入…' : '在线'));
      body.appendChild(st);
      li.appendChild(body);
      list.appendChild(li);
    }

    $('#memberCount').textContent = online.length + ' 人';
    $('#whoText').textContent = online.length + ' 在线';
    renderHeadStack();
  }

  let typingPruneTimer = 0;
  function refreshTypingUI() {
    renderTypingRows();
    renderMembers();
  }
  function scheduleTypingPrune() {
    clearTimeout(typingPruneTimer);
    typingPruneTimer = setTimeout(() => {
      let changed = false;
      const now = Date.now();
      for (const [k, v] of state.typing) if (v.until <= now) { state.typing.delete(k); changed = true; }
      if (changed) refreshTypingUI();
      if (state.typing.size) scheduleTypingPrune();
    }, 1500);
  }

  /* ================= 打开某个房间 ================= */
  let roomSeq = 0;

  async function openRoom(id) {
    const seq = ++roomSeq;
    state.currentRoomId = id;
    store.set('lh_room', id);
    state.unread[id] = 0;
    state.pendingNew = 0;
    state.nearBottom = true;
    hideJumpNew();
    clearReply();
    stopTypingNow();

    const room = state.rooms.find((r) => r.id === id);
    $('#roomName').textContent = room ? room.name : '房间';
    $('#roomTopic').textContent = room ? (room.topic || '') : '';
    input.placeholder = '发消息到 #' + (room ? room.name : '');
    renderRooms();
    closeDrawers();

    try {
      const d = await api('/api/rooms/' + encodeURIComponent(id) + '/messages?limit=300');
      if (seq !== roomSeq) return;
      state.messages = d.messages || [];
      if (d.room) { const r = state.rooms.find((x) => x.id === id); if (r) Object.assign(r, d.room); }
      renderMessages();
      renderRooms();
      renderMembers();
      requestAnimationFrame(() => { messagesEl.scrollTop = messagesEl.scrollHeight; state.nearBottom = true; });
    } catch (err) {
      if (seq === roomSeq) toast(err.message || '加载消息失败');
    }
  }

  async function refreshRooms() {
    try {
      const d = await api('/api/rooms');
      state.rooms = d.rooms || [];
      renderRooms();
    } catch {}
  }

  /* ================= SSE 实时事件 ================= */
  function connectSSE() {
    if (state.es) { try { state.es.close(); } catch {} }
    const url = '/api/events?clientId=' + encodeURIComponent(state.clientId) + '&name=' + encodeURIComponent(state.name || '');
    const es = new EventSource(url);
    state.es = es;

    es.onopen = () => {
      const was = state.connected;
      state.connected = true;
      updateMeState();
      if (state.booted && !was) resync();
    };
    es.onerror = () => {
      state.connected = false;
      updateMeState();
    };

    es.addEventListener('presence', (e) => {
      try {
        const d = JSON.parse(e.data);
        state.online = d.online || [];
        renderMembers();
      } catch {}
    });

    es.addEventListener('message', (e) => {
      try { onMessageEvent(JSON.parse(e.data)); } catch {}
    });

    es.addEventListener('message:delete', (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.roomId === state.currentRoomId) {
          state.messages = state.messages.filter((m) => m.id !== d.id);
          renderMessages();
        }
        refreshRooms();
      } catch {}
    });

    es.addEventListener('room', (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.room && !state.rooms.some((r) => r.id === d.room.id)) {
          state.rooms.push(d.room);
          renderRooms();
        }
      } catch {}
    });

    es.addEventListener('typing', (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.clientId === state.clientId) return;
        if (d.typing && d.roomId) {
          state.typing.set(d.clientId, { clientId: d.clientId, name: d.name || '有人', roomId: d.roomId, until: Date.now() + 4600 });
          scheduleTypingPrune();
        } else {
          state.typing.delete(d.clientId);
        }
        refreshTypingUI();
      } catch {}
    });
  }

  function onMessageEvent(d) {
    const msg = d.message;
    if (!msg) return;

    const room = state.rooms.find((r) => r.id === d.roomId);
    if (room) room.last = { name: msg.name, text: msg.text.slice(0, 80), ts: msg.ts };

    // 这个人发消息了 → 不再显示“正在输入”
    if (state.typing.delete(msg.clientId)) refreshTypingUI();

    renderRooms();

    if (d.roomId === state.currentRoomId) {
      if (state.messages.some((m) => m.id === msg.id)) return;
      const wasNear = state.nearBottom;
      state.messages.push(msg);
      if (state.messages.length > 500) state.messages.splice(0, state.messages.length - 500);
      renderMessages(msg.id);

      if (msg.clientId === state.clientId || wasNear) {
        requestAnimationFrame(() => scrollToBottom(true));
      } else {
        state.pendingNew++;
        showJumpNew();
      }
    } else if (msg.clientId !== state.clientId) {
      state.unread[d.roomId] = (state.unread[d.roomId] || 0) + 1;
      renderRooms();
    }
  }

  async function resync() {
    try {
      const d = await api('/api/bootstrap?clientId=' + encodeURIComponent(state.clientId));
      state.rooms = d.rooms || [];
      state.online = d.online || [];
      renderRooms();
      renderMembers();
      if (state.currentRoomId) {
        const cur = await api('/api/rooms/' + encodeURIComponent(state.currentRoomId) + '/messages?limit=300');
        state.messages = cur.messages || [];
        renderMessages();
        renderMembers();
      }
    } catch {}
  }

  /* ================= 搜索 ================= */
  const inputSearch = $('#inputSearch');

  function openSearch() {
    const room = state.rooms.find((r) => r.id === state.currentRoomId);
    $('#searchDesc').textContent = '在当前房间「' + (room ? room.name : '') + '」里找，输入关键词即可。';
    inputSearch.value = '';
    renderSearch();
    openModal(modalSearch, '#inputSearch');
  }

  $('#btnSearch').addEventListener('click', openSearch);
  inputSearch.addEventListener('input', renderSearch);

  function appendHighlight(parent, text, q) {
    const lower = text.toLowerCase();
    let from = 0;
    while (true) {
      const at = lower.indexOf(q, from);
      if (at < 0) { parent.appendChild(document.createTextNode(text.slice(from))); break; }
      if (at > from) parent.appendChild(document.createTextNode(text.slice(from, at)));
      parent.appendChild(el('mark', '', { text: text.slice(at, at + q.length) }));
      from = at + q.length;
    }
  }

  function renderSearch() {
    const box = $('#searchResults');
    box.textContent = '';
    const q = inputSearch.value.trim().toLowerCase();
    if (!q) {
      box.appendChild(el('div', 'search-empty', { text: '输入关键词，马上就能搜到当前房间里的消息' }));
      return;
    }
    const hits = state.messages
      .filter((m) => m.text.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
      .slice(-40)
      .reverse();

    if (!hits.length) {
      box.appendChild(el('div', 'search-empty', { text: '没有找到相关消息，换个词试试' }));
      return;
    }

    for (const m of hits) {
      const btn = el('button', 'search-hit', { type: 'button' });
      btn.appendChild(makeAvatar(m.name, 'sm'));
      const body = el('span', 'search-hit-body');
      const meta = el('span', 'search-hit-meta');
      meta.appendChild(el('b', '', { text: m.name }));
      meta.appendChild(el('time', '', { text: fmtTime(m.ts) }));
      body.appendChild(meta);
      const txt = el('span', 'search-hit-text');
      appendHighlight(txt, oneLine(m.text), q);
      body.appendChild(txt);
      btn.appendChild(body);
      btn.addEventListener('click', () => { closeModal(modalSearch); jumpToMessage(m.id); });
      box.appendChild(btn);
    }
  }

  function jumpToMessage(id) {
    const row = msgList.querySelector('.row[data-id="' + cssEscape(id) + '"]');
    if (!row) { toast('这条消息不在已加载的记录里'); return; }
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    row.classList.add('show-acts');
    setTimeout(() => row.classList.remove('show-acts'), 1800);
  }

  /* ================= 移动端抽屉 ================= */
  const app = $('#app');
  const scrim = $('#scrim');

  function closeDrawers() {
    app.classList.remove('show-sidebar', 'show-members');
    scrim.hidden = true;
  }

  $('#btnMenu').addEventListener('click', () => {
    const open = app.classList.toggle('show-sidebar');
    if (open) { app.classList.remove('show-members'); scrim.hidden = false; }
    else if (!app.classList.contains('show-members')) scrim.hidden = true;
  });

  $('#btnMembers').addEventListener('click', () => {
    if (window.innerWidth >= 1280) { app.classList.toggle('members-hidden'); return; }
    const open = app.classList.toggle('show-members');
    if (open) { app.classList.remove('show-sidebar'); scrim.hidden = false; }
    else if (!app.classList.contains('show-sidebar')) scrim.hidden = true;
  });

  scrim.addEventListener('click', closeDrawers);

  window.addEventListener('resize', () => { if (window.innerWidth >= 1280) { app.classList.remove('show-sidebar'); } });

  /* ================= 全局键盘 ================= */
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); return; }
    if (e.key === 'Escape') {
      if (!emojiPop.hidden) { toggleEmoji(false); return; }
      const open = allModals.filter((m) => !m.hidden).pop();
      if (open) { closeModal(open); return; }
      if (app.classList.contains('show-sidebar') || app.classList.contains('show-members')) closeDrawers();
    }
  });

  /* ================= 启动 ================= */
  async function boot() {
    renderMe();
    updateMeState();

    try {
      const d = await api('/api/bootstrap?clientId=' + encodeURIComponent(state.clientId));
      state.rooms = d.rooms || [];
      state.online = d.online || [];
    } catch (err) {
      toast('连不上服务器，正在重试…');
    }

    renderRooms();
    renderMembers();

    const saved = store.get('lh_room');
    const first = sortedRooms().find((r) => r.id === saved) || sortedRooms()[0] || state.rooms[0] || null;
    if (first) await openRoom(first.id);

    connectSSE();
    state.booted = true;

    if (!state.name) openNameModal(true);
  }

  boot();
})();
