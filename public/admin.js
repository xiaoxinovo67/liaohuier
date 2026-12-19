/* ============================================================
   昕屿 · 管理后台逻辑（零框架）
   ------------------------------------------------------------
   页面：/admin  （管理员账号登录）
   功能：概览 / 用户（封号、禁言、解禁、角色、踢下线、重置密码、删除）
         消息（检索、删除）/ 房间（新建、编辑、清空、删除）
         全站设置（公告、关闭注册、全站只读）/ 操作日志
   ============================================================ */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const SVG_NS = 'http://www.w3.org/2000/svg';
  // 管理后台网页端只用 HttpOnly Cookie 会话，JS 里不保存 token（防 XSS 偷管理员登录态）
  const IS_WEB = /^https?:$/.test(location.protocol);
  if (IS_WEB) { try { localStorage.removeItem('lh_token'); localStorage.removeItem('lh_admin_token'); } catch {} }

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, String(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };

  const state = {
    token: IS_WEB ? '' : (store.get('lh_admin_token') || ''),
    me: null,
    view: 'overview',
    userFilter: 'all',
    userQuery: '',
    rooms: [],
    settings: { announcement: '', allowRegister: true, readOnly: false },
    pendingConfirm: null,
  };

  /* ================= 工具 ================= */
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

  function icon(id) {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('class', 'ico');
    const u = document.createElementNS(SVG_NS, 'use');
    u.setAttribute('href', '#' + id);
    s.appendChild(u);
    return s;
  }

  const iconSvg = (id) => '<svg class="ico"><use href="#' + id + '"></use></svg>';

  const hueOf = (str) => {
    let h = 0;
    for (const ch of String(str || '?')) h = (h * 31 + ch.codePointAt(0)) % 360;
    return h;
  };
  const firstChar = (name) => (Array.from(String(name || '?').trim())[0] || '?');

  function makeAvatar(name, small) {
    const a = el('span', 'avatar' + (small ? ' sm' : ''), { 'aria-hidden': 'true' });
    a.style.setProperty('--av', String(hueOf(name)));
    a.appendChild(el('i', '', { text: firstChar(name) }));
    return a;
  }

  const pad2 = (n) => String(n).padStart(2, '0');
  function fmtDateTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtDate(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  const fmtUntil = (until) => until ? fmtDateTime(until) + ' 到期' : '永久';

  function makeBtn(label, iconId, cls) {
    const b = el('button', 'btn ' + (cls || 'btn-ghost'), { type: 'button' });
    if (iconId) b.appendChild(icon(iconId));
    b.appendChild(el('span', '', { text: label }));
    return b;
  }

  function toast(text, isError) {
    const box = $('#toasts');
    const t = el('div', 'toast' + (isError ? ' is-error' : ''));
    t.appendChild(icon(isError ? 'i-ban' : 'i-check'));
    t.appendChild(document.createTextNode(text));
    box.appendChild(t);
    setTimeout(() => { t.classList.add('is-leaving'); setTimeout(() => t.remove(), 200); }, 2600);
  }

  function setHealth(ok) {
    const pill = $('#healthPill');
    if (!pill) return;
    pill.classList.toggle('is-offline', !ok);
    const span = pill.querySelector('span');
    if (span) span.textContent = ok ? '已连接' : '连接断开';
  }

  /* ================= API ================= */
  async function api(path, opts = {}) {
    const headers = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (IS_WEB) headers['X-Requested-With'] = 'liaohuier-web';
    else if (state.token) headers.Authorization = 'Bearer ' + state.token;
    let res;
    try {
      res = await fetch(path, {
        method: opts.method || 'GET',
        headers: Object.keys(headers).length ? headers : undefined,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        cache: 'no-store',
        credentials: IS_WEB ? 'same-origin' : 'omit',
      });
    } catch {
      setHealth(false);
      const e = new Error('连不上服务器，请检查网络后再试');
      e.network = true;
      throw e;
    }
    setHealth(true);
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok || !data || data.ok === false) {
      const err = new Error((data && data.msg) || ('请求失败（' + res.status + '）'));
      err.code = data && data.code;
      err.status = res.status;
      // 敏感操作需要管理员再次输入密码：提示确认后自动重试原操作
      if (err.code === 'REAUTH_REQUIRED' && !opts._reauthTried) {
        if (!IS_WEB) throw err;
        const pw = window.prompt('此操作涉及管理员权限，请输入当前管理员密码确认身份：');
        if (!pw) throw err;
        const vr = await fetch('/api/auth/verify-password', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'liaohuier-web' },
          body: JSON.stringify({ password: pw }),
        });
        let vd = null;
        try { vd = await vr.json(); } catch {}
        if (!vr.ok || !vd || vd.ok === false) {
          const msg = (vd && vd.msg) || '管理员身份确认失败';
          toast(msg, true);
          const ve = new Error(msg);
          ve.code = vd && vd.code;
          throw ve;
        }
        return api(path, { ...opts, _reauthTried: true });
      }
      if (err.code !== 'REAUTH_REQUIRED' && err.code !== 'CSRF' && !opts.noAuthRedirect && (res.status === 401 || err.code === 'UNAUTH' || err.code === 'FORBIDDEN')) {
        showLogin(err.code === 'FORBIDDEN' ? '这个账号不是管理员，请换管理员账号登录' : (err.message || '登录已过期，请重新登录'));
      }
      throw err;
    }
    return data;
  }

  /* ================= 登录 ================= */
  function setAuthError(msg) {
    const err = $('#admErr');
    if (!msg) { err.hidden = true; err.textContent = ''; return; }
    err.textContent = msg;
    err.hidden = false;
  }

  function showLogin(message, keepSession) {
    $('#bootScreen').hidden = true;
    $('#adminShell').hidden = true;
    $('#adminAuth').hidden = false;
    closeNav();
    if (!keepSession) {
      state.token = '';
      state.me = null;
      store.del('lh_admin_token');
    }
    if (IS_WEB) { try { localStorage.removeItem('lh_admin_token'); localStorage.removeItem('lh_token'); } catch {} }
    $('#admPass').value = '';
    setAuthError(message || '');
    const last = store.get('lh_admin_last_user') || '';
    if (last && !$('#admUser').value) $('#admUser').value = last;
    setTimeout(() => { const f = $('#admUser').value ? $('#admPass') : $('#admUser'); f.focus(); }, 60);
  }

  function renderAdminMe() {
    if (!state.me) return;
    const name = state.me.nickname || state.me.username;
    const av = $('#admAvatar');
    av.style.setProperty('--av', String(hueOf(name)));
    av.querySelector('i').textContent = firstChar(name);
    $('#admName').textContent = name;
    $('#admWho').textContent = '@' + state.me.username;
  }

  function enterShell(user) {
    state.me = user;
    $('#bootScreen').hidden = true;
    $('#adminAuth').hidden = true;
    $('#adminShell').hidden = false;
    renderAdminMe();
    navigate('overview');
  }

  $('#adminLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = $('#admUser').value.trim();
    const password = $('#admPass').value;
    if (!username || !password) { setAuthError('请输入用户名和密码'); return; }
    const btn = $('#admLoginBtn');
    btn.disabled = true;
    btn.textContent = '登录中…';
    setAuthError('');
    try {
      const d = await api('/api/auth/login', { method: 'POST', body: { username, password }, noAuthRedirect: true });
      if (!d.user || d.user.role !== 'admin') {
        try { await api('/api/auth/logout', { method: 'POST', body: {}, noAuthRedirect: true }); } catch {}
        setAuthError('这个账号不是管理员，请使用管理员账号登录');
        return;
      }
      if (IS_WEB) {
        state.token = '';
      } else {
        state.token = d.token || '';
        if (state.token) store.set('lh_admin_token', state.token);
      }
      store.set('lh_admin_last_user', d.user.username);
      $('#admPass').value = '';
      enterShell(d.user);
    } catch (err) {
      setAuthError(err.message || '登录失败，请重试');
    } finally {
      btn.disabled = false;
      btn.textContent = '进入管理后台';
    }
  });

  $('#btnAdminLogout').addEventListener('click', async () => {
    try { await api('/api/auth/logout', { method: 'POST', noAuthRedirect: true }); } catch {}
    showLogin();
  });

  /* ================= 导航 ================= */
  const VIEW_META = {
    overview: { title: '概览', sub: '服务器实时状态与最近动态' },
    users: { title: '用户管理', sub: '封号、禁言、管理员身份与账号操作' },
    messages: { title: '消息管理', sub: '检索全站消息，删除违规内容' },
    rooms: { title: '房间管理', sub: '新建、编辑、清空或删除房间' },
    settings: { title: '公告与设置', sub: '公告、注册开关、全站维护模式' },
    bottles: { title: '漂流瓶管理', sub: '查看并删除违规漂流瓶' },
    audit: { title: '操作日志', sub: '管理员操作审计记录' },
  };

  function openNav() {
    $('#adminShell').classList.add('nav-open');
    $('#navScrim').hidden = false;
  }
  function closeNav() {
    $('#adminShell').classList.remove('nav-open');
    $('#navScrim').hidden = true;
  }
  $('#btnOpenNav').addEventListener('click', openNav);
  $('#btnCloseNav').addEventListener('click', closeNav);
  $('#navScrim').addEventListener('click', closeNav);

  function navigate(view) {
    if (!VIEW_META[view]) view = 'overview';
    state.view = view;
    $$('.nav-item').forEach((b) => b.classList.toggle('is-active', b.dataset.view === view));
    $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + view; });
    $('#viewTitle').textContent = VIEW_META[view].title;
    $('#viewSub').textContent = VIEW_META[view].sub;
    closeNav();
    loadView(view);
  }

  async function loadView(view) {
    try {
      if (view === 'overview') await loadOverview();
      else if (view === 'users') await loadUsers();
      else if (view === 'messages') await loadMessagesView();
      else if (view === 'bottles') await loadBottles();
      else if (view === 'rooms') await loadRooms();
      else if (view === 'settings') await loadSettings();
      else if (view === 'audit') await loadAudit();
    } catch (err) {
      if (!err || !err.status) toast(err.message || '加载失败', true);
    }
  }

  $$('.nav-item').forEach((b) => b.addEventListener('click', () => navigate(b.dataset.view)));
  $$('[data-goto]').forEach((b) => b.addEventListener('click', () => navigate(b.dataset.goto)));
  $('#btnRefresh').addEventListener('click', () => loadView(state.view));

  /* ================= 弹层 ================= */
  function openModal({ title, desc, buildBody, confirmText, confirmClass, onConfirm }) {
    $('#modalTitle').textContent = title;
    $('#modalDesc').textContent = desc || '';
    const body = $('#modalBody');
    body.textContent = '';
    const err = $('#modalErr');
    err.hidden = true;
    err.textContent = '';
    const btn = $('#modalConfirm');
    btn.textContent = confirmText || '确定';
    btn.className = 'btn ' + (confirmClass || 'btn-primary');
    btn.disabled = false;
    state.pendingConfirm = onConfirm;
    if (buildBody) buildBody(body);
    $('#modal').hidden = false;
    setTimeout(() => {
      const f = body.querySelector('input:not([type=radio]):not([type=checkbox]), textarea, select');
      if (f) f.focus();
    }, 60);
  }

  function closeModal() {
    $('#modal').hidden = true;
    state.pendingConfirm = null;
  }

  function modalError(msg) {
    const err = $('#modalErr');
    err.textContent = msg;
    err.hidden = false;
  }

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-modal-close]')) closeModal();
  });

  $('#modalConfirm').addEventListener('click', async () => {
    if (!state.pendingConfirm) return;
    const btn = $('#modalConfirm');
    if (btn.disabled) return;
    btn.disabled = true;
    $('#modalErr').hidden = true;
    try {
      await state.pendingConfirm();
    } catch (err) {
      modalError(err.message || '操作失败，请重试');
    } finally {
      btn.disabled = false;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#modal').hidden) closeModal();
      else if ($('#adminShell').classList.contains('nav-open')) closeNav();
    }
  });

  function confirmDialog({ title, desc, confirmText, danger, onConfirm }) {
    openModal({
      title, desc,
      confirmText: confirmText || '确定',
      confirmClass: danger ? 'btn-danger' : 'btn-primary',
      onConfirm: async () => {
        await onConfirm();
        closeModal();
      },
    });
  }

  function fieldWrap(labelText, inputEl, hint) {
    const f = el('div', 'field');
    const lab = el('label', '', { text: labelText });
    if (inputEl.id) lab.setAttribute('for', inputEl.id);
    f.appendChild(lab);
    f.appendChild(inputEl);
    if (hint) f.appendChild(el('span', 'hint', { text: hint }));
    return f;
  }

  function makeInput(type, id, placeholder, maxLength) {
    return el('input', 'input', { type, id, placeholder: placeholder || '', maxlength: maxLength || null, autocomplete: 'off' });
  }

  /* ================= 审计日志渲染 ================= */
  const ACTION_MAP = {
    'user.ban': { label: '封禁用户', tone: 'danger' },
    'user.unban': { label: '解除封禁', tone: 'mint' },
    'user.mute': { label: '禁言用户', tone: 'amber' },
    'user.unmute': { label: '解除禁言', tone: 'mint' },
    'user.role': { label: '修改管理员身份', tone: 'sky' },
    'user.kick': { label: '强制下线', tone: 'amber' },
    'user.reset_password': { label: '重置密码', tone: 'amber' },
    'user.delete': { label: '删除账号', tone: 'danger' },
    'user.create': { label: '新建账号', tone: 'mint' },
    'message.delete': { label: '删除消息', tone: 'danger' },
    'room.create': { label: '新建房间', tone: 'mint' },
    'room.update': { label: '修改房间', tone: 'sky' },
    'room.delete': { label: '删除房间', tone: 'danger' },
    'room.purge': { label: '清空房间', tone: 'amber' },
    'settings.update': { label: '修改全站设置', tone: 'sky' },
  };

  function renderAuditRows(container, logs) {
    container.textContent = '';
    if (!logs || !logs.length) {
      container.appendChild(el('div', 'mini-empty', { text: '还没有操作记录' }));
      return;
    }
    for (const log of logs) {
      const info = ACTION_MAP[log.action] || { label: log.action || '未知操作', tone: 'mint' };
      const row = el('div', 'audit-row');
      row.appendChild(el('span', 'audit-dot' + (info.tone && info.tone !== 'mint' ? ' tone-' + info.tone : '')));
      const main = el('div', 'audit-main');
      const title = el('div', 'audit-title');
      title.appendChild(el('span', '', { text: info.label }));
      if (log.targetName) title.appendChild(el('span', 'pill pill-role', { text: log.targetName }));
      const actor = log.actorName || log.actorUsername || '管理员';
      title.appendChild(el('span', 'audit-actor', { text: '操作人：' + actor + (log.actorUsername ? ' (@' + log.actorUsername + ')' : '') }));
      main.appendChild(title);
      if (log.detail && log.detail !== info.label && log.detail !== (log.targetName || '')) main.appendChild(el('div', 'audit-detail', { text: log.detail }));
      row.appendChild(main);
      row.appendChild(el('time', 'audit-time', { text: fmtDateTime(log.ts) }));
      container.appendChild(row);
    }
  }

  /* ================= 概览 ================= */
  function renderOverview(d) {
    const s = d.stats;
    $('#navUserBadge').textContent = s.users ? String(s.users) : '';

    const cards = [
      { label: '注册用户', value: s.users, sub: '今日新增 ' + s.newUsersToday + ' · 管理员 ' + s.admins, tone: 'mint' },
      { label: '当前在线', value: s.online, sub: '实时连接人数', tone: 'green' },
      { label: '封禁中', value: s.banned, sub: '点此查看封禁列表', tone: 'danger', goto: 'banned' },
      { label: '禁言中', value: s.muted, sub: '点此查看禁言列表', tone: 'amber', goto: 'muted' },
      { label: '房间数', value: s.rooms, sub: '最多 60 个房间', tone: 'sky' },
      { label: '消息总数', value: s.messages, sub: '今日新增 ' + s.messagesToday + ' 条', tone: 'violet' },
    ];
    const grid = $('#statsGrid');
    grid.textContent = '';
    for (const c of cards) {
      const card = el('div', 'stat-card tone-' + c.tone);
      const lab = el('div', 'stat-label');
      lab.appendChild(el('span', 'stat-dot'));
      lab.appendChild(el('span', '', { text: c.label }));
      card.appendChild(lab);
      card.appendChild(el('div', 'stat-value', { text: String(c.value) }));
      card.appendChild(el('div', 'stat-sub', { text: c.sub }));
      if (c.goto) {
        card.style.cursor = 'pointer';
        card.addEventListener('click', () => {
          state.userFilter = c.goto;
          state.userQuery = '';
          $('#userSearch').value = '';
          $$('#userFilters button').forEach((b) => b.classList.toggle('is-active', b.dataset.filter === c.goto));
          navigate('users');
        });
      }
      grid.appendChild(card);
    }

    const recent = $('#recentUsers');
    recent.textContent = '';
    if (!d.recentUsers || !d.recentUsers.length) {
      recent.appendChild(el('div', 'mini-empty', { text: '还没有注册用户' }));
    } else {
      for (const u of d.recentUsers) {
        const row = el('div', 'mini-row');
        row.appendChild(makeAvatar(u.nickname || u.username, true));
        const main = el('div', 'mini-main');
        const name = el('div', 'mini-name');
        name.appendChild(el('span', '', { text: u.nickname || u.username }));
        if (u.role === 'admin') name.appendChild(el('span', 'pill pill-admin', { text: '管理员' }));
        if (u.ban) name.appendChild(el('span', 'pill pill-banned', { text: '已封禁' }));
        main.appendChild(name);
        main.appendChild(el('div', 'mini-meta', { text: '@' + u.username + ' · 注册 ' + fmtDateTime(u.createdAt) }));
        row.appendChild(main);
        row.appendChild(el('span', 'mini-right', { text: u.online ? '在线' : '' }));
        recent.appendChild(row);
      }
    }

    const online = $('#onlineList');
    online.textContent = '';
    $('#onlineCount').textContent = (d.online || []).length + ' 人';
    if (!d.online || !d.online.length) {
      online.appendChild(el('div', 'mini-empty', { text: '目前没有人在线' }));
    } else {
      for (const p of d.online) {
        const row = el('div', 'mini-row');
        row.appendChild(makeAvatar(p.name, true));
        const main = el('div', 'mini-main');
        main.appendChild(el('div', 'mini-name', { text: p.name }));
        main.appendChild(el('div', 'mini-meta', { text: p.role === 'admin' ? '管理员' : '普通用户' }));
        row.appendChild(main);
        row.appendChild(el('span', 'pill pill-online', { text: '在线' }));
        online.appendChild(row);
      }
    }

    renderAuditRows($('#recentAudit'), d.recentAudit || []);
  }

  async function loadOverview() {
    const d = await api('/api/admin/overview');
    state.settings = d.settings || state.settings;
    state.rooms = d.rooms || state.rooms;
    renderOverview(d);
  }

  async function refreshMeta() {
    try {
      const d = await api('/api/admin/overview');
      $('#navUserBadge').textContent = d.stats.users ? String(d.stats.users) : '';
      if (state.view === 'overview') renderOverview(d);
    } catch {}
  }

  /* ================= 用户管理 ================= */
  let userSearchTimer = 0;

  async function loadUsers() {
    const q = state.userQuery.trim();
    const filter = state.userFilter;
    const url = '/api/admin/users?q=' + encodeURIComponent(q) + '&filter=' + encodeURIComponent(filter) + '&limit=300';
    const d = await api(url);
    renderUsers(d.users || [], d.total || 0);
  }

  function statusPills(u) {
    const wrap = [];
    if (u.role === 'admin') wrap.push(el('span', 'pill pill-admin', { text: '管理员' }));
    if (u.online) wrap.push(el('span', 'pill pill-online', { text: '在线' }));
    else wrap.push(el('span', 'pill pill-role', { text: '离线' }));
    if (u.mute) wrap.push(el('span', 'pill pill-muted', { text: '禁言中 · ' + fmtUntil(u.mute.until) }));
    if (u.ban) wrap.push(el('span', 'pill pill-banned', { text: '封禁中 · ' + fmtUntil(u.ban.until) }));
    return wrap;
  }

  function renderUsers(users, total) {
    $('#userTotal').textContent = total + ' 人';
    const list = $('#userList');
    list.textContent = '';
    if (!users.length) {
      list.appendChild(el('div', 'mini-empty', { text: '没有匹配的用户' }));
      return;
    }
    for (const u of users) {
      const row = el('div', 'user-row');
      const main = el('div', 'user-main');
      main.appendChild(makeAvatar(u.nickname || u.username));

      const info = el('div', 'user-info');
      const line = el('div', 'user-line');
      line.appendChild(el('span', 'user-name', { text: u.nickname || u.username }));
      line.appendChild(el('span', 'user-handle', { text: '@' + u.username }));
      for (const p of statusPills(u)) line.appendChild(p);
      info.appendChild(line);

      const metaParts = [
        '注册 ' + fmtDateTime(u.createdAt),
        '最后登录 ' + (u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : '从未'),
        '消息 ' + (u.messageCount || 0) + ' 条',
      ];
      if (u.lastIp) metaParts.push('IP ' + u.lastIp);
      info.appendChild(el('div', 'user-meta', { text: metaParts.join(' · ') }));
      if (u.ban) info.appendChild(el('div', 'user-meta', { text: '封禁原因：' + (u.ban.reason || '未填写') }));
      if (u.mute) info.appendChild(el('div', 'user-meta', { text: '禁言原因：' + (u.mute.reason || '未填写') }));
      main.appendChild(info);
      row.appendChild(main);

      if (u.id === (state.me && state.me.id)) {
        row.appendChild(el('div', 'user-note', { text: '当前登录的管理员账号（不能对自己封禁、禁言或改身份）' }));
        list.appendChild(row);
        continue;
      }

      const actions = el('div', 'user-actions');
      if (u.role !== 'admin') {
        actions.appendChild(makeBtn(u.mute ? '解除禁言' : '禁言', u.mute ? 'i-check' : 'i-mute', u.mute ? 'btn-ghost' : 'btn-warn'))
          .addEventListener('click', () => toggleMute(u));
        actions.appendChild(makeBtn(u.ban ? '解除封禁' : '封禁', u.ban ? 'i-check' : 'i-ban', u.ban ? 'btn-ghost' : 'btn-danger'))
          .addEventListener('click', () => toggleBan(u));
        actions.appendChild(makeBtn('设为管理员', 'i-shield', 'btn-ghost')).addEventListener('click', () => setRole(u, 'admin'));
      } else {
        actions.appendChild(makeBtn('取消管理员', 'i-shield', 'btn-ghost')).addEventListener('click', () => setRole(u, 'user'));
      }
      actions.appendChild(makeBtn('强制下线', 'i-logout', 'btn-ghost')).addEventListener('click', () => kickUser(u));
      actions.appendChild(makeBtn('重置密码', 'i-lock', 'btn-ghost')).addEventListener('click', () => resetPassword(u));
      if (u.role !== 'admin') {
        actions.appendChild(makeBtn('删除账号', 'i-trash', 'btn-danger')).addEventListener('click', () => deleteUser(u));
      }
      row.appendChild(actions);
      list.appendChild(row);
    }
  }

  $('#userSearch').addEventListener('input', (e) => {
    state.userQuery = e.target.value;
    clearTimeout(userSearchTimer);
    userSearchTimer = setTimeout(() => { loadUsers().catch(() => {}); }, 260);
  });

  $('#userFilters').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-filter]');
    if (!b) return;
    state.userFilter = b.dataset.filter;
    $$('#userFilters button').forEach((x) => x.classList.toggle('is-active', x === b));
    loadUsers().catch(() => {});
  });

  function buildDurationPicker(body, defaultChoice) {
    const wrap = el('div', '');
    wrap.appendChild(el('span', 'field-label', { text: '时长' }));
    const chips = el('div', 'radio-chips');
    const options = [
      ['10', '10 分钟'], ['60', '1 小时'], ['1440', '1 天'],
      ['10080', '7 天'], ['43200', '30 天'], ['0', '永久'], ['custom', '自定义'],
    ];
    for (const [val, label] of options) {
      const lab = el('label', 'chip');
      const input = el('input', '', { type: 'radio', name: 'duration', value: val });
      if (val === String(defaultChoice)) input.checked = true;
      lab.appendChild(input);
      lab.appendChild(el('span', '', { text: label }));
      chips.appendChild(lab);
    }
    wrap.appendChild(chips);

    const custom = el('div', 'field custom-duration');
    custom.hidden = String(defaultChoice) !== 'custom';
    const inp = el('input', 'input', { type: 'number', min: '1', max: '525600', step: '1', id: 'customMinutes', placeholder: '输入分钟数，比如 120' });
    custom.appendChild(fieldWrap('自定义时长（分钟）', inp));
    wrap.appendChild(custom);

    chips.addEventListener('change', () => {
      const val = (chips.querySelector('input[name="duration"]:checked') || {}).value;
      custom.hidden = val !== 'custom';
      if (!custom.hidden) setTimeout(() => inp.focus(), 30);
    });

    const reason = makeInput('text', 'modReason', '比如：刷屏 / 广告 / 人身攻击（选填）', 120);
    wrap.appendChild(el('div', '', { style: 'height:16px' }));
    wrap.appendChild(fieldWrap('原因（选填，会展示给被处理的用户）', reason));
    body.appendChild(wrap);

    return {
      getMinutes() {
        const checked = chips.querySelector('input[name="duration"]:checked');
        const val = checked ? checked.value : String(defaultChoice);
        if (val === 'custom') {
          const n = Number(inp.value);
          if (!Number.isFinite(n) || n < 1) throw new Error('请输入大于 0 的分钟数');
          return Math.round(n);
        }
        return Number(val);
      },
      getReason() { return reason.value.trim(); },
    };
  }

  function openBanModal(user) {
    let picker;
    openModal({
      title: '封禁 ' + (user.nickname || user.username),
      desc: '封禁后 @' + user.username + ' 会被立刻踢下线、登录状态全部失效，无法登录和发消息，直到解封或到期。',
      confirmText: '确认封号',
      confirmClass: 'btn-danger',
      buildBody: (body) => { picker = buildDurationPicker(body, '1440'); },
      onConfirm: async () => {
        const minutes = picker.getMinutes();
        await api('/api/admin/users/' + encodeURIComponent(user.id) + '/ban', {
          method: 'POST',
          body: { minutes, permanent: minutes === 0, reason: picker.getReason() },
        });
        closeModal();
        toast('已封禁 @' + user.username);
        await loadUsers();
        refreshMeta();
      },
    });
  }

  function openMuteModal(user) {
    let picker;
    openModal({
      title: '禁言 ' + (user.nickname || user.username),
      desc: '禁言后 @' + user.username + ' 仍可登录和浏览消息，但不能发消息、不能新建房间；到期自动解除，也可以随时手动解除。',
      confirmText: '确认禁言',
      confirmClass: 'btn-warn',
      buildBody: (body) => { picker = buildDurationPicker(body, '60'); },
      onConfirm: async () => {
        const minutes = picker.getMinutes();
        await api('/api/admin/users/' + encodeURIComponent(user.id) + '/mute', {
          method: 'POST',
          body: { minutes, permanent: minutes === 0, reason: picker.getReason() },
        });
        closeModal();
        toast('已禁言 @' + user.username);
        await loadUsers();
        refreshMeta();
      },
    });
  }

  function toggleBan(u) {
    if (u.ban) {
      confirmDialog({
        title: '解除封禁',
        desc: '确认解除 @' + u.username + ' 的封禁？解除后该用户可以重新登录。',
        confirmText: '确认解封',
        onConfirm: async () => {
          await api('/api/admin/users/' + encodeURIComponent(u.id) + '/unban', { method: 'POST', body: {} });
          toast('已解除 @' + u.username + ' 的封禁');
          await loadUsers();
          refreshMeta();
        },
      });
    } else {
      openBanModal(u);
    }
  }

  function toggleMute(u) {
    if (u.mute) {
      confirmDialog({
        title: '解除禁言',
        desc: '确认解除 @' + u.username + ' 的禁言？解除后该用户马上可以发言。',
        confirmText: '确认解除',
        onConfirm: async () => {
          await api('/api/admin/users/' + encodeURIComponent(u.id) + '/unmute', { method: 'POST', body: {} });
          toast('已解除 @' + u.username + ' 的禁言');
          await loadUsers();
          refreshMeta();
        },
      });
    } else {
      openMuteModal(u);
    }
  }

  function setRole(u, role) {
    confirmDialog({
      title: role === 'admin' ? '设为管理员' : '取消管理员身份',
      desc: role === 'admin'
        ? '确认把 @' + u.username + ' 设为管理员？管理员可以进入后台，封号、禁言、删消息、改设置。'
        : '确认取消 @' + u.username + ' 的管理员身份？取消后对方将无法进入后台。',
      confirmText: role === 'admin' ? '设为管理员' : '取消管理员',
      danger: role !== 'admin',
      onConfirm: async () => {
        await api('/api/admin/users/' + encodeURIComponent(u.id) + '/role', { method: 'POST', body: { role } });
        toast(role === 'admin' ? '已设为管理员' : '已取消管理员身份');
        await loadUsers();
        refreshMeta();
      },
    });
  }

  function kickUser(u) {
    confirmDialog({
      title: '强制下线',
      desc: '确认让 @' + u.username + ' 立刻下线？对方所有设备的登录状态会失效，需要重新输入密码登录。',
      confirmText: '强制下线',
      danger: true,
      onConfirm: async () => {
        await api('/api/admin/users/' + encodeURIComponent(u.id) + '/kick', { method: 'POST', body: {} });
        toast('已让 @' + u.username + ' 强制下线');
        await loadUsers();
        refreshMeta();
      },
    });
  }

  function resetPassword(u) {
    let input;
    openModal({
      title: '重置密码',
      desc: '为 @' + u.username + ' 设置一个新密码。保存后该用户所有设备会被强制下线，需要用新密码重新登录。',
      confirmText: '保存新密码',
      buildBody: (body) => {
        input = makeInput('text', 'resetPwdInput', '输入新密码（至少 8 位，含字母和数字）', 128);
        body.appendChild(fieldWrap('新密码', input, '请把新密码告诉该用户，让他登录后自行修改。'));
      },
      onConfirm: async () => {
        const newPassword = input.value;
        if (newPassword.length < 8) throw new Error('新密码至少 8 位');
        if (!/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) throw new Error('新密码要同时包含字母和数字');
        await api('/api/admin/users/' + encodeURIComponent(u.id) + '/reset-password', { method: 'POST', body: { newPassword } });
        closeModal();
        toast('已重置 @' + u.username + ' 的密码');
        await loadUsers();
      },
    });
  }

  function deleteUser(u) {
    confirmDialog({
      title: '删除账号',
      desc: '确认删除 @' + u.username + '？该账号将无法再登录，登录状态立即清空。已发出的聊天记录会保留。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: async () => {
        await api('/api/admin/users/' + encodeURIComponent(u.id), { method: 'DELETE' });
        toast('已删除账号 @' + u.username);
        await loadUsers();
        refreshMeta();
      },
    });
  }

  $('#btnNewUser').addEventListener('click', () => {
    let nick, uname, pass, roleSel;
    openModal({
      title: '新建账号',
      desc: '管理员可以直接创建普通用户或管理员账号；新账号创建后就可以在客户端登录。',
      confirmText: '创建账号',
      buildBody: (body) => {
        nick = makeInput('text', 'newUserNick', '比如：南栀', 16);
        uname = makeInput('text', 'newUserUser', '2–20 位中文、字母、数字或下划线', 20);
        pass = makeInput('text', 'newUserPass', '至少 8 位，含字母和数字', 128);
        roleSel = el('select', 'select', { id: 'newUserRole' });
        roleSel.appendChild(el('option', '', { value: 'user', text: '普通用户' }));
        roleSel.appendChild(el('option', '', { value: 'admin', text: '管理员' }));
        body.appendChild(fieldWrap('昵称', nick));
        body.appendChild(fieldWrap('用户名', uname));
        body.appendChild(fieldWrap('初始密码', pass, '创建后请告诉用户，并提醒他登录后修改密码。'));
        body.appendChild(fieldWrap('身份', roleSel));
      },
      onConfirm: async () => {
        const nickname = nick.value.trim();
        const username = uname.value.trim();
        const password = pass.value;
        if (!nickname) throw new Error('请填写昵称');
        if (!/^[A-Za-z0-9_\u4e00-\u9fa5]{2,20}$/.test(username)) throw new Error('用户名需为 2–20 位中文、字母、数字或下划线');
        if (password.length < 8) throw new Error('密码至少 8 位');
        if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) throw new Error('密码要同时包含字母和数字');
        await api('/api/admin/users', { method: 'POST', body: { nickname, username, password, role: roleSel.value } });
        closeModal();
        toast('账号 @' + username + ' 已创建');
        await loadUsers();
        refreshMeta();
      },
    });
  });

  /* ================= 消息管理 ================= */
  let msgSearchTimer = 0;

  function fillRoomSelect(rooms) {
    const sel = $('#msgRoomFilter');
    const current = sel.value;
    sel.textContent = '';
    sel.appendChild(el('option', '', { value: '', text: '全部房间' }));
    for (const r of rooms) {
      sel.appendChild(el('option', '', { value: r.id, text: '#' + r.name }));
    }
    if (current && rooms.some((r) => r.id === current)) sel.value = current;
  }

  async function loadMessagesView() {
    let rooms = state.rooms;
    try {
      const d = await api('/api/admin/rooms');
      rooms = d.rooms || [];
      state.rooms = rooms;
    } catch {}
    fillRoomSelect(rooms);
    await loadMessages();
  }

  async function loadMessages() {
    const q = $('#msgSearch').value.trim();
    const roomId = $('#msgRoomFilter').value;
    const d = await api('/api/admin/messages?limit=300&q=' + encodeURIComponent(q) + '&roomId=' + encodeURIComponent(roomId));
    renderMessages(d.messages || [], d.total || 0);
  }

  function renderMessages(messages, total) {
    $('#msgTotal').textContent = total + ' 条';
    const list = $('#msgList');
    list.textContent = '';
    if (!messages.length) {
      list.appendChild(el('div', 'mini-empty', { text: '没有找到消息' }));
      return;
    }
    for (const m of messages) {
      const item = el('div', 'msg-item');
      const top = el('div', 'msg-top');
      top.appendChild(el('span', 'msg-room', { text: '#' + (m.roomName || '未知房间') }));
      top.appendChild(el('span', 'msg-author', { text: m.name || '未知用户' }));
      top.appendChild(el('span', 'msg-handle', { text: m.username ? '@' + m.username : (m.userId ? m.userId : '旧版消息') }));
      top.appendChild(el('time', 'msg-time', { text: fmtDateTime(m.ts) }));
      item.appendChild(top);
      const kindLabel = m.media ? ({ image: '🖼 图片', video: '🎬 视频', audio: '🎙 语音' }[m.kind] || '📎 媒体') + ' · ' : '';
      item.appendChild(el('div', 'msg-text', { text: kindLabel + (m.text || '') }));

      const acts = el('div', 'msg-actions');
      const del = makeBtn('删除消息', 'i-trash', 'btn-danger');
      del.addEventListener('click', () => {
        confirmDialog({
          title: '删除这条消息',
          desc: '确认删除 ' + (m.name || '该用户') + ' 的消息？删除后所有在线客户端会立刻消失，且不可恢复。',
          confirmText: '确认删除',
          danger: true,
          onConfirm: async () => {
            await api('/api/admin/messages/' + encodeURIComponent(m.id), { method: 'DELETE' });
            toast('消息已删除');
            await loadMessages();
          },
        });
      });
      acts.appendChild(del);
      item.appendChild(acts);
      list.appendChild(item);
    }
  }

  $('#msgSearch').addEventListener('input', () => {
    clearTimeout(msgSearchTimer);
    msgSearchTimer = setTimeout(() => { loadMessages().catch(() => {}); }, 280);
  });
  $('#btnMsgFilter').addEventListener('click', () => { loadMessages().catch(() => {}); });
  $('#msgRoomFilter').addEventListener('change', () => { loadMessages().catch(() => {}); });
  $('#btnMsgCleanup').addEventListener('click', () => {
    const days = Number($('#msgCleanDays').value);
    const roomId = $('#msgRoomFilter').value;
    const roomName = roomId ? (($('#msgRoomFilter').selectedOptions[0] || {}).textContent || '该房间') : '全站';
    confirmDialog({
      title: '清理旧消息',
      desc: '将永久删除「' + roomName + '」里 ' + days + ' 天前的全部消息，以及对应的图片、视频和语音文件。云端删除后不可恢复（用户手机上已归档的记录不受影响）。',
      confirmText: '确认清理',
      danger: true,
      onConfirm: async () => {
        const d = await api('/api/admin/messages/cleanup', { method: 'POST', body: { days, roomId } });
        toast('已清理 ' + (d.removed || 0) + ' 条消息，释放 ' + (d.files || 0) + ' 个媒体文件');
        await loadMessages();
      },
    });
  });

  /* ================= 漂流瓶管理 ================= */
  async function loadBottles() {
    const d = await api('/api/admin/bottles?limit=200');
    $('#bottleTotal').textContent = (d.total || 0) + ' 个';
    const list = $('#bottleList');
    list.textContent = '';
    const bottles = d.bottles || [];
    if (!bottles.length) { list.appendChild(el('div', 'mini-empty', { text: '还没有漂流瓶' })); return; }
    for (const b of bottles) {
      const item = el('div', 'msg-item');
      const top = el('div', 'msg-top');
      top.appendChild(el('span', 'msg-author', { text: b.name || '未知用户' }));
      top.appendChild(el('span', 'msg-handle', { text: b.userId || '' }));
      top.appendChild(el('span', 'msg-room', { text: (b.replies || 0) + ' 条回复' }));
      top.appendChild(el('time', 'msg-time', { text: fmtDateTime(b.ts) }));
      item.appendChild(top);
      item.appendChild(el('div', 'msg-text', { text: b.text || '' }));
      const acts = el('div', 'msg-actions');
      const del = makeBtn('删除漂流瓶', 'i-trash', 'btn-danger');
      del.addEventListener('click', () => {
        confirmDialog({
          title: '删除这个漂流瓶',
          desc: '确认删除 ' + (b.name || '该用户') + ' 的漂流瓶？删除后所有回复也会一起消失，且不可恢复。',
          confirmText: '确认删除', danger: true,
          onConfirm: async () => {
            await api('/api/admin/bottles/' + encodeURIComponent(b.id), { method: 'DELETE' });
            toast('漂流瓶已删除');
            await loadBottles();
          },
        });
      });
      acts.appendChild(del);
      item.appendChild(acts);
      list.appendChild(item);
    }
  }

  /* ================= 房间管理 ================= */
  async function loadRooms() {
    const d = await api('/api/admin/rooms');
    state.rooms = d.rooms || [];
    renderRooms();
  }

  function renderRooms() {
    const grid = $('#roomGrid');
    grid.textContent = '';
    if (!state.rooms.length) {
      grid.appendChild(el('div', 'mini-empty', { text: '还没有房间' }));
      return;
    }
    for (const r of state.rooms) {
      const card = el('div', 'room-card');
      const head = el('div', 'room-card-head');
      head.appendChild(el('span', 'room-hash', { text: '#' }));
      head.appendChild(el('span', 'room-name', { text: r.name }));
      card.appendChild(head);
      card.appendChild(el('div', 'room-topic', { text: r.topic || '暂无话题' }));
      const stats = el('div', 'room-stats');
      stats.appendChild(el('span', '', { text: (r.messageCount || 0) + ' 条消息' }));
      stats.appendChild(el('span', '', { text: '创建于 ' + fmtDate(r.createdAt) }));
      if (r.last) stats.appendChild(el('span', '', { text: '最后发言 ' + fmtDateTime(r.last.ts) }));
      card.appendChild(stats);

      const acts = el('div', 'room-actions');
      acts.appendChild(makeBtn('编辑', 'i-edit', 'btn-ghost')).addEventListener('click', () => openRoomModal(r));
      acts.appendChild(makeBtn('清空消息', 'i-trash', 'btn-warn')).addEventListener('click', () => purgeRoom(r));
      acts.appendChild(makeBtn('删除', 'i-ban', 'btn-danger')).addEventListener('click', () => deleteRoom(r));
      card.appendChild(acts);
      grid.appendChild(card);
    }
  }

  function openRoomModal(room) {
    let nameInput, topicInput;
    const editing = !!room;
    openModal({
      title: editing ? '编辑房间' : '新建房间',
      desc: editing ? '修改房间名称和话题，保存后所有在线客户端立刻更新。' : '输入房间名称和话题，创建后所有用户都能看到。',
      confirmText: editing ? '保存修改' : '创建房间',
      buildBody: (body) => {
        nameInput = makeInput('text', 'roomNameInput', '房间名称（最多 20 个字）', 20);
        topicInput = makeInput('text', 'roomTopicInput', '话题（选填，最多 40 个字）', 40);
        nameInput.value = room ? room.name : '';
        topicInput.value = room ? (room.topic || '') : '';
        body.appendChild(fieldWrap('房间名称', nameInput));
        body.appendChild(fieldWrap('话题（选填）', topicInput));
      },
      onConfirm: async () => {
        const name = nameInput.value.trim();
        const topic = topicInput.value.trim();
        if (!name) throw new Error('请输入房间名称');
        if (editing) {
          await api('/api/admin/rooms/' + encodeURIComponent(room.id), { method: 'PATCH', body: { name, topic } });
        } else {
          await api('/api/admin/rooms', { method: 'POST', body: { name, topic } });
        }
        closeModal();
        toast(editing ? '房间已更新' : '房间已创建');
        await loadRooms();
      },
    });
  }

  function purgeRoom(room) {
    confirmDialog({
      title: '清空房间消息',
      desc: '确认清空「#' + room.name + '」里的全部 ' + (room.messageCount || 0) + ' 条消息？清空后不可恢复，房间本身会保留。',
      confirmText: '确认清空',
      danger: true,
      onConfirm: async () => {
        const d = await api('/api/admin/rooms/' + encodeURIComponent(room.id) + '/purge', { method: 'POST', body: {} });
        toast('已清空 ' + (d.removed || 0) + ' 条消息');
        await loadRooms();
      },
    });
  }

  function deleteRoom(room) {
    confirmDialog({
      title: '删除房间',
      desc: '确认删除「#' + room.name + '」？房间里的全部消息也会一起删除，不可恢复。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: async () => {
        await api('/api/admin/rooms/' + encodeURIComponent(room.id), { method: 'DELETE' });
        toast('房间已删除');
        await loadRooms();
      },
    });
  }

  $('#btnNewRoom').addEventListener('click', () => openRoomModal(null));

  /* ================= 全站设置 ================= */
  async function loadSettings() {
    const d = await api('/api/admin/settings');
    state.settings = d.settings || state.settings;
    fillSettings();
  }

  function fillSettings() {
    $('#setAnn').value = state.settings.announcement || '';
    $('#setReg').checked = state.settings.allowRegister !== false;
    $('#setRo').checked = !!state.settings.readOnly;
  }

  $('#settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#btnSaveSettings');
    btn.disabled = true;
    try {
      const d = await api('/api/admin/settings', {
        method: 'PUT',
        body: {
          announcement: $('#setAnn').value.trim(),
          allowRegister: $('#setReg').checked,
          readOnly: $('#setRo').checked,
        },
      });
      state.settings = d.settings || state.settings;
      fillSettings();
      toast('设置已保存，并推送到所有在线客户端');
    } catch (err) {
      toast(err.message || '保存失败', true);
    } finally {
      btn.disabled = false;
    }
  });

  /* ================= 操作日志 ================= */
  async function loadAudit() {
    const d = await api('/api/admin/audit?limit=200');
    $('#auditTotal').textContent = (d.total || 0) + ' 条';
    renderAuditRows($('#auditList'), d.logs || []);
  }

  /* ================= 启动 ================= */
  async function boot() {
    if (!IS_WEB && !state.token) {
      showLogin();
      return;
    }
    try {
      const d = await api('/api/auth/me', { noAuthRedirect: true });
      if (!d.user || d.user.role !== 'admin') {
        if (d.user) { try { await api('/api/auth/logout', { method: 'POST', body: {}, noAuthRedirect: true }); } catch {} }
        showLogin('这个账号不是管理员，请使用管理员账号登录');
        return;
      }
      enterShell(d.user);
    } catch (err) {
      if (err && err.network) {
        showLogin('暂时连不上服务器，请检查网络后重试', true);
        return;
      }
      if (err && (err.status === 401 || err.code === 'UNAUTH')) {
        showLogin();
        return;
      }
      showLogin(err && err.message ? err.message : '登录已失效，请重新登录');
    }
  }

  // 每 30 秒静默刷新一次在线/统计角标（切到后台不跑）
  setInterval(() => {
    const authed = IS_WEB ? !!state.me : !!state.token;
    if (document.hidden || !authed || $('#modal').hidden === false) return;
    refreshMeta();
  }, 30000);

  boot();
})();