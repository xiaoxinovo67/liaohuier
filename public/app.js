/* ============================================================
   聊会儿 · 前端逻辑 v2（零框架，原生 JS）
   ------------------------------------------------------------
   和 server.js 的约定：
     POST /api/auth/register                 注册（第一个账号自动成为管理员）
     POST /api/auth/login                    登录
     POST /api/auth/logout                   退出
     GET  /api/auth/me                       当前登录用户
     POST /api/auth/profile                  修改昵称
     POST /api/auth/password                 修改密码
     GET  /api/bootstrap                     房间列表 + 在线成员 + 公告设置
     GET  /api/rooms/:id/messages?limit=300  某个房间最近的消息
     POST /api/rooms/:id/messages            发消息
     DELETE /api/messages/:id                删自己的消息
     POST /api/rooms                         新建房间
     POST /api/typing                        正在输入
     GET  /api/events（SSE，token 只放 Authorization 头）  实时事件
   ============================================================ */
(() => {
  'use strict';

  const API_BASE = String(window.LH_API_BASE || '').replace(/\/+$/, '');
  const apiUrl = (path) => API_BASE + path;
  // 网页端：会话在 HttpOnly Cookie 里，前端不碰 token；安卓 file:// 包：继续用 Bearer token
  const IS_WEB = /^https?:$/.test(location.protocol);
  if (IS_WEB) { try { localStorage.removeItem('lh_token'); localStorage.removeItem('lh_admin_token'); } catch {} }

  /* ================= 小工具 ================= */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s);
  const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  // 和服务端保持一致的密码规则：至少 8 位，同时有字母和数字
  function passwordIssue(p) {
    if (!p || p.length < 8) return '密码至少 8 位';
    if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return '密码要同时包含字母和数字';
    return '';
  }
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, String(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };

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

  function fmtDateTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  const fmtUntil = (until) => until ? fmtDateTime(until) + ' 前' : '永久';

  /* ================= 状态 ================= */
  const state = {
    token: IS_WEB ? '' : (store.get('lh_token') || ''),
    me: null,
    settings: { announcement: '', allowRegister: true, readOnly: false },
    rooms: [],
    online: [],
    currentRoomId: null,
    messages: [],
    unread: {},
    replyTo: null,
    typing: new Map(),     // userId -> { userId, name, roomId, until }
    nearBottom: true,
    pendingNew: 0,
    connected: false,
    booted: false,
    es: null,
    sending: false,
  };

  async function api(path, opts = {}) {
    const headers = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (IS_WEB) headers['X-Requested-With'] = 'liaohuier-web';
    else if (state.token) headers.Authorization = 'Bearer ' + state.token;
    let res;
    try {
      res = await fetch(API_BASE + path, {
        method: opts.method || 'GET',
        headers: Object.keys(headers).length ? headers : undefined,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        cache: 'no-store',
        credentials: IS_WEB ? 'same-origin' : 'omit',
      });
    } catch {
      const e = new Error('网络连接失败，请检查网络后再试');
      e.network = true;
      throw e;
    }
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok || !data || data.ok === false) {
      const err = new Error((data && data.msg) || ('请求失败（' + res.status + '）'));
      err.code = data && data.code;
      err.status = res.status;
      err.data = data;
      if ((IS_WEB || state.token) && !opts.noAuthRedirect && (err.code === 'UNAUTH' || err.code === 'BANNED')) {
        handleAuthLost(err);
      }
      throw err;
    }
    return data;
  }

  /* ================= 轻提示 ================= */
  function toast(text, kind) {
    const box = $('#toasts');
    if (!box) return;
    const t = el('div', 'toast');
    const ic = icon(kind === 'warn' ? 'i-bell' : 'i-check');
    if (kind === 'warn') ic.classList.add('is-warn');
    t.appendChild(ic);
    t.appendChild(document.createTextNode(text));
    box.appendChild(t);
    setTimeout(() => { t.classList.add('is-leaving'); setTimeout(() => t.remove(), 240); }, 2600);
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

  function closeAllModals() { for (const x of allModals) x.hidden = true; }

  document.addEventListener('click', (e) => {
    const closer = e.target.closest('[data-close]');
    if (closer) { const mm = closer.closest('.modal'); if (mm) closeModal(mm); }
  });

  /* ================= 登录 / 注册 ================= */
  const authView = $('#authView');
  const bootScreen = $('#bootScreen');

  function setAuthError(id, msg) {
    const box = $(id);
    if (!msg) { box.hidden = true; box.textContent = ''; return; }
    box.textContent = msg;
    box.hidden = false;
  }

  function switchAuthTab(tab) {
    for (const b of $$('[data-auth-tab]')) {
      const on = b.dataset.authTab === tab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    $('#formLogin').hidden = tab !== 'login';
    $('#formRegister').hidden = tab !== 'register';
    setAuthError('#loginErr', '');
    setAuthError('#regErr', '');
    const focusSel = tab === 'login' ? '#loginUsername' : '#regNickname';
    setTimeout(() => { const f = $(focusSel); if (f) f.focus(); }, 40);
  }

  function showAuth(message) {
    if (state.es) { try { state.es.close(); } catch {} state.es = null; }
    bootScreen.hidden = true;
    $('#app').hidden = true;
    authView.hidden = false;
    document.body.classList.add('auth-mode');
    closeDrawers();
    closeAllModals();
    switchAuthTab('login');
    const last = store.get('lh_last_user');
    if (last) $('#loginUsername').value = last;
    if (message) setAuthError('#loginErr', message);
  }

  function hideAuth() {
    authView.hidden = true;
    document.body.classList.remove('auth-mode');
  }

  let authLostLock = false;
  function handleAuthLost(err) {
    if (authLostLock) return;
    authLostLock = true;
    setTimeout(() => { authLostLock = false; }, 600);
    forceLogout(err && err.message ? err.message : '登录已失效，请重新登录');
  }

  function forceLogout(message) {
    if (state.es) { try { state.es.close(); } catch {} state.es = null; }
    state.token = '';
    state.me = null;
    state.connected = false;
    state.booted = false;
    state.rooms = [];
    state.online = [];
    state.messages = [];
    state.currentRoomId = null;
    state.replyTo = null;
    state.typing.clear();
    store.del('lh_token');
    showAuth(message || '');
    $('#app').hidden = true;
  }

  async function logout() {
    if (state.es) { try { state.es.close(); } catch {} state.es = null; }
    state.connected = false;
    try { await api('/api/auth/logout', { method: 'POST', noAuthRedirect: true }); } catch {}
    forceLogout();
  }

  /* ================= 启动后进入聊天 ================= */
  async function enterApp(d) {
    if (IS_WEB) {
      state.token = '';
      store.del('lh_token');
    } else {
      state.token = d.token || '';
      if (state.token) store.set('lh_token', state.token);
    }
    store.set('lh_last_user', d.user.username);
    state.me = d.user;
    state.settings = d.settings || state.settings;
    bootScreen.hidden = true;
    hideAuth();
    $('#app').hidden = false;
    renderMe();
    applySettings();
    await startChat();
  }

  async function startChat() {
    try {
      const d = await api('/api/bootstrap');
      if (d.user) state.me = d.user;
      if (d.settings) state.settings = d.settings;
      state.rooms = d.rooms || [];
      state.online = d.online || [];
    } catch (err) {
      if (state.me) toast(err.message || '连不上服务器，正在重试…', 'warn');
    }
    renderMe();
    applySettings();
    renderRooms();
    renderMembers();
    const saved = store.get('lh_room');
    const first = sortedRooms().find((r) => r.id === saved) || sortedRooms()[0] || null;
    if (first) await openRoom(first.id);
    connectSSE();
    state.booted = true;
    if (state.settings.announcement) {
      toast('公告：' + state.settings.announcement.slice(0, 60), 'warn');
    }
  }

  $$('[data-auth-tab]').forEach((b) => {
    b.addEventListener('click', () => switchAuthTab(b.dataset.authTab));
  });

  $('#formLogin').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = $('#loginUsername').value.trim();
    const password = $('#loginPassword').value;
    if (!username || !password) { setAuthError('#loginErr', '请输入用户名和密码'); return; }
    const btn = $('#btnLogin');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = '登录中…';
    setAuthError('#loginErr', '');
    try {
      const d = await api('/api/auth/login', { method: 'POST', body: { username, password }, noAuthRedirect: true });
      $('#loginPassword').value = '';
      await enterApp(d);
    } catch (err) {
      setAuthError('#loginErr', err.message || '登录失败，请重试');
    } finally {
      btn.disabled = false;
      btn.textContent = '登录';
    }
  });

  $('#formRegister').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nickname = $('#regNickname').value.trim().replace(/\s+/g, ' ');
    const username = $('#regUsername').value.trim();
    const password = $('#regPassword').value;
    const password2 = $('#regPassword2').value;
    if (!nickname) { setAuthError('#regErr', '请填写昵称'); return; }
    if (!/^[A-Za-z0-9_\u4e00-\u9fa5]{2,20}$/.test(username)) { setAuthError('#regErr', '用户名需为 2–20 位中文、字母、数字或下划线'); return; }
    const pwdErr = passwordIssue(password);
    if (pwdErr) { setAuthError('#regErr', pwdErr); return; }
    if (password !== password2) { setAuthError('#regErr', '两次输入的密码不一样'); return; }
    const btn = $('#btnRegister');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = '注册中…';
    setAuthError('#regErr', '');
    try {
      const d = await api('/api/auth/register', { method: 'POST', body: { nickname, username, password }, noAuthRedirect: true });
      $('#regPassword').value = '';
      $('#regPassword2').value = '';
      await enterApp(d);
      if (d.firstAdmin) {
        setTimeout(() => toast('你是第一位注册用户，已自动成为管理员'), 400);
      } else {
        setTimeout(() => toast('注册成功，欢迎加入聊会儿'), 400);
      }
    } catch (err) {
      setAuthError('#regErr', err.message || '注册失败，请重试');
    } finally {
      btn.disabled = false;
      btn.textContent = '注册并进入';
    }
  });

  /* ================= 公告 / 禁言 / 全站只读 ================= */
  function composerBlocked() {
    if (!state.me) return true;
    if (state.me.mute) return true;
    if (state.settings.readOnly && state.me.role !== 'admin') return true;
    return false;
  }

  function refreshComposerState() {
    const blocked = composerBlocked();
    input.disabled = blocked;
    btnEmoji.disabled = blocked;
    $('#composer').classList.toggle('is-blocked', blocked);
    const room = state.rooms.find((r) => r.id === state.currentRoomId);
    if (!state.me) input.placeholder = '请先登录';
    else if (state.me.mute) input.placeholder = '你已被禁言，暂时不能发言';
    else if (state.settings.readOnly && state.me.role !== 'admin') input.placeholder = '全站维护中，暂时不能发言';
    else input.placeholder = '发消息到 #' + (room ? room.name : '房间');
    updateSendState();
  }

  function applySettings() {
    const ann = state.settings.announcement || '';
    const ro = !!state.settings.readOnly;
    const mute = state.me && state.me.mute;
    $('#annBanner').hidden = !ann;
    if (ann) $('#annText').textContent = ann;
    $('#roBanner').hidden = !ro;
    if (ro) {
      $('#roText').textContent = (state.me && state.me.role === 'admin')
        ? '全站只读已开启：普通用户暂时不能发言（管理员不受影响）'
        : '全站维护中：暂时只能浏览，不能发言';
    }
    $('#muteBanner').hidden = !mute;
    if (mute) {
      $('#muteText').textContent = '你已被禁言：' + fmtUntil(mute.until) + (mute.reason ? ' · 原因：' + mute.reason : '');
    }
    $('#siteBanners').hidden = !ann && !ro && !mute;
    refreshComposerState();
  }

  /* ================= 自己（左下角） ================= */
  function renderMe() {
    const name = state.me ? state.me.nickname : '未登录';
    const av = $('#meAvatar');
    av.style.setProperty('--av', String(hueOf(name || '?')));
    av.querySelector('.av-t').textContent = firstChar(name || '?');
    $('#meName').textContent = name || '未登录';
    updateMeState();
  }

  function updateMeState() {
    const st = $('#meState');
    const txt = $('#meStateText');
    if (!state.me) { st.className = 'me-state is-wait'; txt.textContent = '未登录'; }
    else if (!state.connected) { st.className = 'me-state is-wait'; txt.textContent = '重连中…'; }
    else { st.className = 'me-state is-on'; txt.textContent = state.me.role === 'admin' ? '在线 · 管理员' : '在线'; }
  }

  /* ================= 个人资料 / 账号设置弹层 ================= */
  function openProfileModal() {
    if (!state.me) return;
    $('#profileWho').textContent = '@' + state.me.username;
    const role = $('#profileRole');
    role.textContent = state.me.role === 'admin' ? '管理员' : '普通用户';
    role.classList.toggle('is-admin', state.me.role === 'admin');
    $('#btnAdminPanel').hidden = state.me.role !== 'admin';
    $('#inputName').value = state.me.nickname || '';
    $('#nameErr').hidden = true;
    $('#pwdErr').hidden = true;
    $('#inputOldPwd').value = '';
    $('#inputNewPwd').value = '';
    $('#inputName').removeAttribute('aria-invalid');
    openModal(modalName, '#inputName');
  }

  function showNameErr(msg) {
    const err = $('#nameErr');
    err.textContent = msg;
    err.hidden = false;
    $('#inputName').setAttribute('aria-invalid', 'true');
  }

  $('#btnProfile').addEventListener('click', openProfileModal);

  const RANDOM_NAMES = ['南栀', '小满', '青柠', '阿澈', '木野', '晚风', '夏至', '北岛', '拾光', '林檎', '星河', '阿雾', '山茶', '知夏', '月见', '眠眠'];
  $('#btnRandomName').addEventListener('click', () => {
    const taken = new Set(state.online.map((p) => p.name));
    const pool = RANDOM_NAMES.filter((n) => !taken.has(n));
    const pick = (pool.length ? pool : RANDOM_NAMES)[Math.floor(Math.random() * (pool.length || RANDOM_NAMES.length))];
    $('#inputName').value = pick;
    $('#inputName').focus();
    $('#nameErr').hidden = true;
    $('#inputName').removeAttribute('aria-invalid');
  });

  $('#formName').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#inputName').value.trim().replace(/\s+/g, ' ').slice(0, 16);
    if (!name) { showNameErr('昵称不能为空，最多 16 个字。'); return; }
    const btn = $('#btnNameSubmit');
    btn.disabled = true;
    try {
      const d = await api('/api/auth/profile', { method: 'POST', body: { nickname: name } });
      if (d.user) state.me = d.user;
      renderMe();
      updateMeState();
      closeModal(modalName);
      toast('昵称已更新');
    } catch (err) {
      showNameErr(err.message || '没保存成功，再试一次');
    } finally {
      btn.disabled = false;
    }
  });

  $('#formPassword').addEventListener('submit', async (e) => {
    e.preventDefault();
    const oldPassword = $('#inputOldPwd').value;
    const newPassword = $('#inputNewPwd').value;
    const errEl = $('#pwdErr');
    errEl.hidden = true;
    if (!oldPassword) {
      errEl.textContent = '请输入原密码。';
      errEl.hidden = false;
      return;
    }
    const pwdIssue = passwordIssue(newPassword);
    if (pwdIssue) {
      errEl.textContent = '新' + pwdIssue + '。';
      errEl.hidden = false;
      return;
    }
    const btn = $('#btnChangePwd');
    btn.disabled = true;
    try {
      const d = await api('/api/auth/password', { method: 'POST', body: { oldPassword, newPassword } });
      if (!IS_WEB && d && d.token) {
        state.token = d.token;
        store.set('lh_token', d.token);
      }
      $('#inputOldPwd').value = '';
      $('#inputNewPwd').value = '';
      toast('密码已修改，其他设备已全部下线');
      closeModal(modalName);
      // 旧实时连接已失效，立刻用新会话重新连接
      connectSSE();
    } catch (err) {
      errEl.textContent = err.message || '修改失败，请重试';
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  $('#btnLogout').addEventListener('click', () => { closeModal(modalName); logout(); });
  $('#btnAdminPanel').addEventListener('click', () => {
    closeModal(modalName);
    window.location.href = apiUrl('/admin');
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
    if (composerBlocked()) {
      if (state.me && state.me.mute) toast('你已被禁言，暂时不能新建房间', 'warn');
      else if (state.settings.readOnly) toast('全站维护中，暂时不能新建房间', 'warn');
      return;
    }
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
      const d = await api('/api/rooms', { method: 'POST', body: { roomName, topic } });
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

  function isMine(m) {
    return !!(state.me && m && m.userId && m.userId === state.me.id);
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

      const mine = isMine(m);
      const key = m.userId || m.clientId || ('name:' + m.name);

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
    const typers = [...state.typing.values()].filter((t) => t.roomId === state.currentRoomId && (!state.me || t.userId !== state.me.id) && t.until > Date.now());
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
      await api('/api/messages/' + encodeURIComponent(m.id), { method: 'DELETE' });
      toast('已删除');
    } catch (err) {
      toast(err.message || '删除失败');
    }
  }

  /* -------- 回复栏 -------- */
  function startReply(m) {
    state.replyTo = { id: m.id, name: m.name, text: m.text };
    updateReplyBar();
    if (!composerBlocked()) $('#input').focus();
  }
  function clearReply() { state.replyTo = null; updateReplyBar(); }
  function updateReplyBar() {
    const bar = $('#replyBar');
    if (!state.replyTo) { bar.hidden = true; return; }
    $('#replyWho').textContent = '回复 ' + state.replyTo.name;
    $('#replyText').textContent = truncate(state.replyTo.text, 60);
    bar.hidden = false;
  }
  $('#btnReplyClose').addEventListener('click', () => { clearReply(); if (!composerBlocked()) $('#input').focus(); });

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
  function updateSendState() { btnSend.disabled = composerBlocked() || !input.value.trim(); }

  let lastTypingSent = 0, typingStopTimer = 0, typingIsOn = false;

  function onInputChanged() {
    autoGrow();
    updateSendState();
    if (!state.me || !state.currentRoomId || composerBlocked()) return;
    const now = Date.now();
    if (now - lastTypingSent > 1500) {
      lastTypingSent = now;
      typingIsOn = true;
      api('/api/typing', { method: 'POST', body: { roomId: state.currentRoomId, typing: true }, noAuthRedirect: true }).catch(() => {});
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
    if (!state.me || !state.currentRoomId) return;
    api('/api/typing', { method: 'POST', body: { roomId: state.currentRoomId, typing: false }, noAuthRedirect: true }).catch(() => {});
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
    if (composerBlocked()) {
      if (state.me && state.me.mute) toast('你已被禁言，暂时不能发言', 'warn');
      else if (state.settings.readOnly) toast('全站维护中，暂时不能发言', 'warn');
      return;
    }
    const text = input.value.trim();
    if (!text || state.sending) return;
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
        body: { text, replyToId },
      });
      if (!state.connected && d && d.message) {
        onMessageEvent({ roomId, message: d.message });
      }
    } catch (err) {
      input.value = text;
      autoGrow();
      updateSendState();
      toast(err.message || '发送失败，稍后再试', 'warn');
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
  btnEmoji.addEventListener('click', () => { if (!composerBlocked()) toggleEmoji(emojiPop.hidden); });

  emojiPop.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    insertAtCaret(b.textContent);
  });

  document.addEventListener('pointerdown', (e) => {
    if (!emojiPop.hidden && !e.target.closest('#emojiPop') && !e.target.closest('#btnEmoji')) toggleEmoji(false);
  });

  function insertAtCaret(str) {
    if (composerBlocked()) return;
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

  function isTypingInRoom(userId, roomId) {
    const t = state.typing.get(userId);
    return !!(t && t.roomId === roomId && t.until > Date.now());
  }

  function renderMembers() {
    const list = $('#memberList');
    list.textContent = '';
    const online = state.online.filter((p) => p.name);
    const myId = state.me ? state.me.id : '';
    const sorted = [...online].sort((a, b) => (a.id === myId ? 1 : 0) - (b.id === myId ? 1 : 0));

    for (const p of sorted) {
      const typing = isTypingInRoom(p.id, state.currentRoomId);
      const li = el('li', 'member' + (typing ? ' is-typing' : ''));
      li.appendChild(makeAvatar(p.name, 'sm'));
      const body = el('span', 'member-body');
      body.appendChild(el('span', 'member-name', { text: p.name + (p.id === myId ? '（你）' : '') + (p.role === 'admin' ? ' · 管理员' : '') }));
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
    refreshComposerState();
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
      if (seq === roomSeq && state.me) toast(err.message || '加载消息失败', 'warn');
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
  let lastAuthCheck = 0;

  // 用 fetch 流式读取 SSE：可以把 token 放在 Authorization 请求头里，不会出现在网址和访问日志中
  function openEventStream(url, token) {
    let closed = false;
    let controller = null;
    let retryTimer = 0;
    const listeners = new Map();
    const stream = {
      onopen: null,
      onerror: null,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      close() {
        closed = true;
        if (retryTimer) { clearTimeout(retryTimer); retryTimer = 0; }
        if (controller) { try { controller.abort(); } catch {} controller = null; }
      },
    };

    function emit(type, data) {
      const list = listeners.get(type);
      if (!list) return;
      const ev = { type, data };
      for (const fn of [...list]) { try { fn(ev); } catch {} }
    }

    function handleFrame(raw) {
      let type = 'message';
      const data = [];
      for (const line of raw.split('\n')) {
        if (!line || line.startsWith(':')) continue;
        const c = line.indexOf(':');
        const field = c < 0 ? line : line.slice(0, c);
        let val = c < 0 ? '' : line.slice(c + 1);
        if (val.startsWith(' ')) val = val.slice(1);
        if (field === 'event') type = val;
        else if (field === 'data') data.push(val);
      }
      if (data.length) emit(type, data.join('\n'));
    }

    function scheduleRetry() {
      if (closed || retryTimer) return;
      retryTimer = setTimeout(() => { retryTimer = 0; connect(); }, 2000);
    }

    async function connect() {
      if (closed) return;
      if (!IS_WEB && !token) return;
      controller = new AbortController();
      try {
        const headers = { Accept: 'text/event-stream' };
        if (IS_WEB) headers['X-Requested-With'] = 'liaohuier-web';
        else headers.Authorization = 'Bearer ' + token;
        const res = await fetch(url, {
          headers,
          cache: 'no-store',
          credentials: IS_WEB ? 'same-origin' : 'omit',
          signal: controller.signal,
        });
        if (closed) return;
        if (!res.ok || !res.body) {
          if (stream.onerror) stream.onerror({ status: res.status });
          scheduleRetry();
          return;
        }
        if (stream.onopen) stream.onopen();
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done || closed) break;
          buf += decoder.decode(value, { stream: true });
          if (buf.length > 256 * 1024) buf = '';
          let idx;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            const raw = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            handleFrame(raw);
            if (closed) break;
          }
        }
        if (!closed) {
          if (stream.onerror) stream.onerror({});
          scheduleRetry();
        }
      } catch (err) {
        if (closed) return;
        if (stream.onerror) stream.onerror(err);
        scheduleRetry();
      }
    }

    connect();
    return stream;
  }

  function connectSSE() {
    if (state.es) { try { state.es.close(); } catch {} state.es = null; }
    if (!IS_WEB && !state.token) return;
    const es = openEventStream(apiUrl('/api/events'), state.token);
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
      if (!IS_WEB && !state.token) return;
      const now = Date.now();
      if (now - lastAuthCheck > 8000) {
        lastAuthCheck = now;
        const meAt = state.me && state.me.id;
        api('/api/auth/me', { noAuthRedirect: false }).then((d) => {
          if (state.me && state.me.id === meAt && d.user) {
            state.me = d.user;
            state.settings = d.settings || state.settings;
            renderMe();
            applySettings();
          }
        }).catch(() => {});
      }
    };

    es.addEventListener('presence', (e) => {
      try {
        const d = JSON.parse(e.data);
        state.online = d.online || [];
        renderMembers();
      } catch {}
    });

    es.addEventListener('me:update', (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.user) state.me = d.user;
        if (d.settings) state.settings = d.settings;
        renderMe();
        applySettings();
        renderMembers();
      } catch {}
    });

    es.addEventListener('settings', (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.settings) state.settings = d.settings;
        applySettings();
      } catch {}
    });

    es.addEventListener('toast', (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.text) toast(d.text, 'warn');
      } catch {}
    });

    es.addEventListener('banned', (e) => {
      let msg = '账号已被封禁';
      try { const d = JSON.parse(e.data); if (d.msg) msg = d.msg; } catch {}
      forceLogout(msg);
    });

    es.addEventListener('kicked', (e) => {
      let msg = '你已被强制下线，请重新登录';
      try { const d = JSON.parse(e.data); if (d.reason) msg = d.reason; if (d.msg) msg = d.msg; } catch {}
      forceLogout(msg);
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

    es.addEventListener('room:update', (e) => {
      try {
        const d = JSON.parse(e.data);
        const r = d.room;
        if (!r) return;
        const i = state.rooms.findIndex((x) => x.id === r.id);
        if (i >= 0) state.rooms[i] = r; else state.rooms.push(r);
        if (state.currentRoomId === r.id) {
          $('#roomName').textContent = r.name;
          $('#roomTopic').textContent = r.topic || '';
          refreshComposerState();
        }
        renderRooms();
      } catch {}
    });

    es.addEventListener('room:delete', (e) => {
      try {
        const d = JSON.parse(e.data);
        state.rooms = state.rooms.filter((r) => r.id !== d.roomId);
        renderRooms();
        if (state.currentRoomId === d.roomId) {
          state.currentRoomId = null;
          state.messages = [];
          renderMessages();
          const next = sortedRooms()[0];
          if (next) { openRoom(next.id); toast('当前房间已被管理员删除，已切换到「' + next.name + '」', 'warn'); }
          else { $('#roomName').textContent = '房间'; $('#roomTopic').textContent = ''; }
        }
      } catch {}
    });

    es.addEventListener('room:purged', (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.room) {
          const i = state.rooms.findIndex((x) => x.id === d.roomId);
          if (i >= 0) state.rooms[i] = d.room;
        } else {
          const r = state.rooms.find((x) => x.id === d.roomId);
          if (r) r.last = null;
        }
        if (state.currentRoomId === d.roomId) {
          state.messages = [];
          renderMessages();
          requestAnimationFrame(() => { messagesEl.scrollTop = 0; });
        }
        renderRooms();
      } catch {}
    });

    es.addEventListener('typing', (e) => {
      try {
        const d = JSON.parse(e.data);
        if (!state.me || d.userId === state.me.id) return;
        if (d.typing && d.roomId) {
          state.typing.set(d.userId, { userId: d.userId, name: d.name || '有人', roomId: d.roomId, until: Date.now() + 4600 });
          scheduleTypingPrune();
        } else {
          state.typing.delete(d.userId);
        }
        refreshTypingUI();
      } catch {}
    });
  }

  function onMessageEvent(d) {
    const msg = d.message;
    if (!msg) return;

    const room = state.rooms.find((r) => r.id === d.roomId);
    if (room) room.last = { userId: msg.userId || '', name: msg.name, text: msg.text.slice(0, 80), ts: msg.ts };

    if (msg.userId && state.typing.delete(msg.userId)) refreshTypingUI();

    renderRooms();

    const mine = isMine(msg);
    if (d.roomId === state.currentRoomId) {
      if (state.messages.some((m) => m.id === msg.id)) return;
      const wasNear = state.nearBottom;
      state.messages.push(msg);
      if (state.messages.length > 500) state.messages.splice(0, state.messages.length - 500);
      renderMessages(msg.id);

      if (mine || wasNear) {
        requestAnimationFrame(() => scrollToBottom(true));
      } else {
        state.pendingNew++;
        showJumpNew();
      }
    } else if (!mine) {
      state.unread[d.roomId] = (state.unread[d.roomId] || 0) + 1;
      renderRooms();
    }
  }

  async function resync() {
    try {
      const d = await api('/api/bootstrap');
      if (d.user) state.me = d.user;
      if (d.settings) state.settings = d.settings;
      state.rooms = d.rooms || [];
      state.online = d.online || [];
      renderMe();
      applySettings();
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
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (state.me) openSearch(); return; }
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

    if (IS_WEB || state.token) {
      try {
        const d = await api('/api/auth/me', { noAuthRedirect: true });
        if (d && d.user) {
          state.me = d.user;
          state.settings = d.settings || state.settings;
          bootScreen.hidden = true;
          hideAuth();
          $('#app').hidden = false;
          renderMe();
          applySettings();
          await startChat();
          return;
        }
      } catch (err) {
        bootScreen.hidden = true;
        if (err && err.network) {
          showAuth('暂时连不上服务器，请检查网络后重试');
          return;
        }
        if (err && (err.code === 'UNAUTH' || err.status === 401)) {
          showAuth();
          return;
        }
        showAuth(err && err.message ? err.message : '登录已失效，请重新登录');
        return;
      }
    }

    showAuth();
  }

  boot();
})();