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
    bottles: [],
    bottleQuery: '',
    settings: { announcement: '', allowRegister: true, readOnly: false },
    reports: [], reportFilter: 'pending',
    auth: { mode: 'password', setupToken: '', secret: '', otpauth: '' },
    pendingConfirm: null,
    ai: { data: null, filter: 'pending', query: '', mode: 'rules', scanMeta: null, loading: false, token: '', watch: null, configured: false },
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

  // 应用内输入/确认框：替代 window.prompt / window.confirm，避免安卓 WebView 原生 file:// 弹框
  function askOverlay({ title, desc, okText, cancelText, danger, input } = {}) {
    return new Promise((resolve) => {
      const wrap = el('div', 'modal');
      wrap.style.zIndex = '140';
      const scrim = el('div', 'modal-scrim');
      const card = el('div', 'modal-card');
      const head = el('div', 'modal-head');
      head.appendChild(el('h2', '', { text: title || '请确认' }));
      if (desc) head.appendChild(el('p', '', { text: desc }));
      card.appendChild(head);
      let inputEl = null;
      if (input) {
        inputEl = el('input', 'input', {
          type: input.type || 'text',
          placeholder: input.placeholder || '',
          autocomplete: input.autocomplete || 'off',
        });
        if (input.value) inputEl.value = input.value;
        card.appendChild(inputEl);
      }
      const actions = el('div', 'modal-actions');
      const cancelBtn = el('button', 'btn btn-ghost', { type: 'button', text: cancelText || '取消' });
      const okBtn = el('button', 'btn ' + (danger ? 'btn-danger' : 'btn-primary'), { type: 'button', text: okText || '确定' });
      actions.appendChild(cancelBtn);
      actions.appendChild(okBtn);
      card.appendChild(actions);
      wrap.appendChild(scrim);
      wrap.appendChild(card);
      document.body.appendChild(wrap);
      let done = false;
      const finish = (val) => {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey);
        wrap.remove();
        resolve(val);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') finish(input ? null : false);
        else if (e.key === 'Enter' && inputEl) { e.preventDefault(); finish(inputEl.value); }
      };
      document.addEventListener('keydown', onKey);
      cancelBtn.addEventListener('click', () => finish(input ? null : false));
      scrim.addEventListener('click', () => finish(input ? null : false));
      okBtn.addEventListener('click', () => finish(input ? inputEl.value : true));
      setTimeout(() => { if (inputEl) inputEl.focus(); else okBtn.focus(); }, 40);
    });
  }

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
    pill.classList.toggle('is-down', !ok);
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
        const pw = await askOverlay({
          title: '管理员身份验证',
          desc: '此操作涉及管理员权限，请输入当前管理员密码确认身份：',
          okText: '确认',
          input: { type: 'password', placeholder: '当前管理员密码', autocomplete: 'current-password' },
        });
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
    resetTotpUi();
    setAuthError(message || '');
    const last = store.get('lh_admin_last_user') || '';
    if (last && !$('#admUser').value) $('#admUser').value = last;
    setTimeout(() => { const f = $('#admUser').value ? $('#admPass') : $('#admUser'); f.focus(); }, 60);
  }

  function resetTotpUi() {
    state.auth.mode = 'password';
    state.auth.setupToken = '';
    state.auth.secret = '';
    state.auth.otpauth = '';
    const field = $('#admTotpField');
    const setup = $('#admTotpSetup');
    if (field) field.hidden = true;
    if (setup) setup.hidden = true;
    const input = $('#admTotp');
    if (input) input.value = '';
    const qr = $('#admTotpQr');
    if (qr) qr.textContent = '';
    const btn = $('#admLoginBtn');
    if (btn && !btn.disabled) btn.textContent = '进入管理后台';
  }

  function showTotpInput(message) {
    state.auth.mode = 'totp';
    $('#admTotpSetup').hidden = true;
    $('#admTotpField').hidden = false;
    $('#admTotp').value = '';
    setAuthError(message || '');
    const btn = $('#admLoginBtn');
    if (btn) btn.textContent = '验证并进入';
    setTimeout(() => $('#admTotp').focus(), 40);
  }

  function showTotpSetup(d) {
    state.auth.mode = 'setup';
    state.auth.setupToken = d.setupToken || '';
    state.auth.secret = d.secret || '';
    state.auth.otpauth = d.otpauth || '';
    $('#admTotpSetup').hidden = false;
    $('#admTotpField').hidden = false;
    $('#admTotp').value = '';
    $('#admTotpSecret').textContent = state.auth.secret;
    const qrBox = $('#admTotpQr');
    qrBox.textContent = '';
    try {
      if (window.qrcode && state.auth.otpauth) {
        const qr = window.qrcode(0, 'M');
        qr.addData(state.auth.otpauth);
        qr.make();
        qrBox.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true, alt: '管理员两步验证二维码' });
      } else {
        qrBox.textContent = '二维码加载失败，请使用下方密钥手动添加';
      }
    } catch (e) {
      qrBox.textContent = '二维码生成失败，请使用下方密钥手动添加';
    }
    setAuthError('');
    const btn = $('#admLoginBtn');
    if (btn) btn.textContent = '完成绑定并进入';
    setTimeout(() => { try { $('#admTotpSetup').scrollIntoView({ block: 'nearest' }); } catch {} $('#admTotp').focus(); }, 40);
  }

  function finishAdminLogin(d) {
    if (IS_WEB) {
      state.token = '';
    } else {
      state.token = d.token || '';
      if (state.token) store.set('lh_admin_token', state.token);
    }
    store.set('lh_admin_last_user', d.user.username);
    $('#admPass').value = '';
    resetTotpUi();
    enterShell(d.user);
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
    const totp = $('#admTotp').value.replace(/\D/g, '');
    if (state.auth.mode !== 'password' && !/^\d{6}$/.test(totp)) {
      setAuthError('请输入验证器里的 6 位数字');
      $('#admTotp').focus();
      return;
    }
    const btn = $('#admLoginBtn');
    btn.disabled = true;
    btn.textContent = state.auth.mode === 'setup' ? '绑定中…' : (state.auth.mode === 'totp' ? '验证中…' : '登录中…');
    setAuthError('');
    try {
      if (state.auth.mode === 'setup') {
        const d = await api('/api/auth/totp/setup', { method: 'POST', body: { setupToken: state.auth.setupToken, code: totp }, noAuthRedirect: true });
        finishAdminLogin(d);
        return;
      }
      const payload = { username, password };
      if (totp && state.auth.mode === 'totp') payload.totp = totp;
      const d = await api('/api/auth/login', { method: 'POST', body: payload, noAuthRedirect: true });
      if (d && d.mfa === 'totp_required') { showTotpInput(''); return; }
      if (d && d.mfa === 'totp_setup') { showTotpSetup(d); return; }
      if (!d.user || d.user.role !== 'admin') {
        try { await api('/api/auth/logout', { method: 'POST', body: {}, noAuthRedirect: true }); } catch {}
        setAuthError('这个账号不是管理员，请使用管理员账号登录');
        return;
      }
      finishAdminLogin(d);
    } catch (err) {
      setAuthError(err.message || '登录失败，请重试');
    } finally {
      btn.disabled = false;
      btn.textContent = state.auth.mode === 'setup' ? '完成绑定并进入' : (state.auth.mode === 'totp' ? '验证并进入' : '进入管理后台');
    }
  });

  $('#btnAdminLogout').addEventListener('click', async () => {
    try { await api('/api/auth/logout', { method: 'POST', noAuthRedirect: true }); } catch {}
    showLogin();
  });

  /* ================= 导航 ================= */
  const VIEW_META = {
    overview: { title: '概览', sub: '服务器实时状态与最近动态' },
    ai: { title: 'AI 审查', sub: '让本机规则与 AI 一起巡检违规内容' },
    users: { title: '用户管理', sub: '封号、禁言、管理员身份与账号操作' },
    reports: { title: '举报与记录', sub: '处理用户举报，查看房间禁言与踢人记录' },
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
      else if (view === 'ai') await loadAiReview(false);
      else if (view === 'users') await loadUsers();
      else if (view === 'messages') await loadMessagesView();
      else if (view === 'bottles') await loadBottles();
      else if (view === 'rooms') await loadRooms();
      else if (view === 'reports') await loadReports();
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
    'bottle.delete': { label: '删除漂流瓶', tone: 'danger' },
    'bottle.reply.delete': { label: '删除漂流瓶回复', tone: 'danger' },
    'ai.review.resolved': { label: 'AI 审查 · 标记已处理', tone: 'mint' },
    'ai.review.ignored': { label: 'AI 审查 · 忽略', tone: 'sky' },
    'ai.review.pending': { label: 'AI 审查 · 恢复待处理', tone: 'sky' },
    'ai.llm_review': { label: 'AI 深度审查', tone: 'sky' },
    'ai.import': { label: '导入 AI 审查结论', tone: 'sky' },
    'ai.token.rotate': { label: '生成/轮换 AI 审查令牌', tone: 'amber' },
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
    const heroSummary = $('#heroSummary');
    if (heroSummary) heroSummary.textContent = '当前共有 ' + s.users + ' 位用户，' + s.online + ' 人在线；今天新增 ' + s.messagesToday + ' 条消息。';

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
    refreshAiSummary(true);
  }

  async function refreshMeta() {
    try {
      const d = await api('/api/admin/overview');
      $('#navUserBadge').textContent = d.stats.users ? String(d.stats.users) : '';
      if (state.view === 'overview') renderOverview(d);
    } catch {}
    refreshAiSummary(true);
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
  let bottleTimer = 0;

  async function loadBottles() {
    const d = await api('/api/admin/bottles?limit=200');
    state.bottles = d.bottles || [];
    state.bottleTotal = d.total || 0;
    renderBottles();
  }

  function renderBottles() {
    const list = $('#bottleList');
    const q = (state.bottleQuery || '').trim().toLowerCase();
    const all = state.bottles || [];
    const bottles = q ? all.filter((b) => {
      const hay = [b.text, b.name, b.userId, ...(b.replyList || []).map((r) => (r.name || '') + ' ' + (r.text || ''))].join(' ').toLowerCase();
      return hay.includes(q);
    }) : all;
    $('#bottleTotal').textContent = q ? ('匹配 ' + bottles.length + ' / 共 ' + state.bottleTotal + ' 个') : (state.bottleTotal + ' 个');
    list.textContent = '';
    if (!bottles.length) { list.appendChild(el('div', 'mini-empty', { text: q ? '没有匹配的漂流瓶' : '还没有漂流瓶' })); return; }
    for (const b of bottles) {
      const item = el('div', 'msg-item');
      const top = el('div', 'msg-top');
      top.appendChild(el('span', 'msg-author', { text: b.name || '未知用户' }));
      top.appendChild(el('span', 'msg-handle', { text: b.userId || '' }));
      top.appendChild(el('span', 'msg-room', { text: (b.replies || 0) + ' 条回复' }));
      top.appendChild(el('time', 'msg-time', { text: fmtDateTime(b.ts) }));
      item.appendChild(top);
      item.appendChild(el('div', 'msg-text', { text: b.text || '' }));

      const views = document.createElement('div');
      views.id = 'breplies_' + b.id;
      const replyList = Array.isArray(b.replyList) ? b.replyList : [];
      if (replyList.length) {
        const box = el('div', 'reply-box');
        box.hidden = true;
        for (const r of replyList) {
          const row = el('div', 'reply-item');
          const main = el('div', 'reply-main');
          const meta = el('div', 'reply-meta');
          meta.appendChild(el('b', '', { text: r.name || '未知用户' }));
          meta.appendChild(el('span', '', { text: r.userId || '' }));
          meta.appendChild(el('span', '', { text: fmtDateTime(r.ts) }));
          main.appendChild(meta);
          main.appendChild(el('div', 'reply-text', { text: r.text || '' }));
          row.appendChild(main);
          const dr = makeBtn('删除', 'i-trash', 'btn-danger');
          dr.addEventListener('click', () => {
            confirmDialog({
              title: '删除这条回复',
              desc: '确认删除 ' + (r.name || '该用户') + ' 的回复？删除后不可恢复。',
              confirmText: '确认删除', danger: true,
              onConfirm: async () => {
                await api('/api/admin/bottles/' + encodeURIComponent(b.id) + '/replies/' + encodeURIComponent(r.id), { method: 'DELETE' });
                toast('回复已删除');
                await loadBottles();
              },
            });
          });
          row.appendChild(dr);
          box.appendChild(row);
        }
        views.appendChild(box);
      } else {
        views.appendChild(el('div', 'reply-empty', { text: '还没有人回复这个漂流瓶' }));
        views.style.display = 'none';
      }
      item.appendChild(views);

      const acts = el('div', 'msg-actions');
      if (replyList.length) {
        const tg = makeBtn('查看回复 (' + replyList.length + ')', 'i-eye', 'btn-ghost');
        tg.addEventListener('click', () => {
          const box = views.querySelector('.reply-box');
          if (!box) return;
          box.hidden = !box.hidden;
          tg.querySelector('span').textContent = box.hidden ? ('查看回复 (' + replyList.length + ')') : '收起回复';
        });
        acts.appendChild(tg);
      }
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

  const bottleSearchEl = $('#bottleSearch');
  if (bottleSearchEl) {
    bottleSearchEl.addEventListener('input', (e) => {
      state.bottleQuery = e.target.value;
      clearTimeout(bottleTimer);
      bottleTimer = setTimeout(renderBottles, 120);
    });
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
    try { const sd = await api('/api/admin/sensitive'); const ta = $('#setSensitive'); if (ta) ta.value = (sd.words || []).join('\n'); } catch {}
  }

  function fillSettings() {
    $('#setLobbyBanner').value = state.settings.lobbyBanner || '';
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
          lobbyBanner: $('#setLobbyBanner').value.replace(/\s+/g, ' ').trim(),
          announcement: $('#setAnn').value.trim(),
          allowRegister: $('#setReg').checked,
          readOnly: $('#setRo').checked,
        },
      });
      const sw = await api('/api/admin/sensitive', { method: 'POST', body: { words: ($('#setSensitive') ? $('#setSensitive').value : '') } });
      state.settings = d.settings || state.settings;
      fillSettings();
      if ($('#setSensitive')) $('#setSensitive').value = (sw.words || []).join('\n');
      toast('设置和敏感词已保存，并推送到所有在线客户端');
    } catch (err) {
      toast(err.message || '保存失败', true);
    } finally {
      btn.disabled = false;
    }
  });

  /* ================= 举报处理队列 & 管理记录 ================= */
  const REPORT_STATUS = { pending: '待处理', resolved: '已处理', dismissed: '已驳回' };
  const REPORT_TYPE = { user: '用户', message: '消息', bottle: '漂流瓶', room: '房间' };
  async function loadReports() {
    const d = await api('/api/admin/reports?status=' + encodeURIComponent(state.reportFilter || 'pending'));
    state.reports = d.reports || [];
    const badge = $('#navReportBadge'); if (badge) badge.textContent = d.pending ? String(d.pending) : '';
    $('#reportTotal').textContent = (d.total || 0) + ' 条 · 待处理 ' + (d.pending || 0) + ' 条';
    $$('#reportTabs [data-report-filter]').forEach((b) => { const on = b.dataset.reportFilter === state.reportFilter; b.classList.toggle('btn-primary', on); b.classList.toggle('btn-ghost', !on); });
    const box = $('#reportList'); box.textContent = '';
    if (!state.reports.length) box.appendChild(el('div', 'mini-empty', { text: '暂时没有举报记录' }));
    for (const r of state.reports) {
      const card = el('div', 'report-card');
      const head = el('div', 'report-head');
      head.appendChild(el('b', '', { text: '[' + (REPORT_TYPE[r.targetType] || r.targetType) + '] ' + (r.targetName || r.targetId) }));
      head.appendChild(el('span', 'pill ' + (r.status === 'pending' ? 'pill-banned' : 'pill-online'), { text: REPORT_STATUS[r.status] || r.status }));
      card.appendChild(head);
      card.appendChild(el('p', 'report-reason', { text: '原因：' + (r.reason || '') + (r.detail ? ' · ' + r.detail : '') }));
      card.appendChild(el('div', 'report-meta', { text: '举报人：' + (r.reporterName || '') + ' · ' + fmtDateTime(r.ts) + (r.handledBy ? ' · 处理人：' + r.handledBy : '') }));
      if (r.status === 'pending') {
        const acts = el('div', 'report-actions');
        const ok = el('button', 'btn btn-primary btn-sm', { text: '标记已处理' }); ok.type = 'button'; ok.dataset.reportAction = 'resolved'; ok.dataset.reportId = r.id;
        const no = el('button', 'btn btn-ghost btn-sm', { text: '驳回举报' }); no.type = 'button'; no.dataset.reportAction = 'dismissed'; no.dataset.reportId = r.id;
        acts.append(ok, no); card.appendChild(acts);
      }
      box.appendChild(card);
    }
    try {
      const ov = await api('/api/admin/overview');
      const logs = ov.moderationLogs || [];
      const lb = $('#moderationLogList'); lb.textContent = '';
      if (!logs.length) lb.appendChild(el('div', 'mini-empty', { text: '暂时没有禁言或踢人记录' }));
      else renderAuditRows(lb, logs);
    } catch {}
  }
  const reportTabs = $('#reportTabs');
  if (reportTabs) reportTabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-report-filter]'); if (!b) return;
    state.reportFilter = b.dataset.reportFilter; loadReports().catch((err) => toast(err.message || '加载失败', true));
  });
  const reportList = $('#reportList');
  if (reportList) reportList.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-report-action]'); if (!b) return;
    b.disabled = true;
    try { await api('/api/admin/reports/' + encodeURIComponent(b.dataset.reportId), { method: 'POST', body: { status: b.dataset.reportAction } }); toast('已更新举报状态'); await loadReports(); }
    catch (err) { toast(err.message || '操作失败', true); b.disabled = false; }
  });

  /* ================= 操作日志 ================= */
  async function loadAudit() {
    const d = await api('/api/admin/audit?limit=200');
    $('#auditTotal').textContent = (d.total || 0) + ' 条';
    renderAuditRows($('#auditList'), d.logs || []);
  }

  /* ================= AI 审查 ================= */
  const AI_LEVEL_TEXT = { high: '高风险', medium: '中风险', low: '低风险' };
  const AI_KIND_TEXT = { message: '聊天消息', bottle: '漂流瓶', bottle_reply: '漂流瓶回复' };
  const AI_STATUS_TEXT = { pending: '待处理', resolved: '已处理', ignored: '已忽略' };

  function aiScopeParams() {
    return { days: $('#aiScope').value, type: $('#aiType').value };
  }
  function fmtClock(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function updateNavAiBadge(counts) {
    const badge = $('#navAiBadge');
    if (!badge || !counts) return;
    const n = counts.pending || 0;
    badge.textContent = String(n);
    badge.classList.toggle('is-zero', n === 0);
  }
  function updateOverviewAiCard(d) {
    const text = $('#overviewAiText');
    const metrics = $('#overviewAiMetrics');
    if (!text || !metrics) return;
    const c = d.counts || { high: 0, medium: 0, low: 0, pending: 0 };
    text.textContent = c.pending === 0
      ? '最近 7 天没有发现可疑内容；已扫描 ' + d.scanned + ' 条消息和漂流瓶。'
      : '最近 7 天发现 ' + c.pending + ' 条待处理内容，其中高风险 ' + c.high + ' 条。';
    metrics.textContent = '';
    if (c.pending === 0) {
      metrics.appendChild(el('span', 'ai-mini-stat', { text: '暂无异常 · 已扫描 ' + d.scanned + ' 条' }));
    } else {
      metrics.appendChild(el('span', 'ai-mini-stat high', { text: '高风险 ' + c.high }));
      metrics.appendChild(el('span', 'ai-mini-stat medium', { text: '中风险 ' + c.medium }));
      metrics.appendChild(el('span', 'ai-mini-stat low', { text: '低风险 ' + c.low }));
    }
  }
  async function refreshAiSummary(silent) {
    try {
      const d = await api('/api/admin/ai-review?days=7&type=all');
      updateNavAiBadge(d.counts);
      updateOverviewAiCard(d);
      return d;
    } catch (err) {
      if (!silent) throw err;
      const text = $('#overviewAiText');
      if (text) text.textContent = 'AI 审查暂时无法加载，稍后再试。';
      return null;
    }
  }

  async function refreshAiAgentStrip() {
    try {
      const d = await api('/api/admin/ai-review/token');
      state.ai.hasToken = !!d.hasToken;
      const elx = $('#aiAgentText');
      if (elx) elx.textContent = d.hasToken
        ? '只读令牌已生成，可让小豆 / today 定时拉取审查结果并自动发消息汇报；它只能看，不能改数据。'
        : '还没生成只读令牌。点“查看接入说明”生成令牌，把你的小豆 / today 接进来定时巡检并自动汇报。';
    } catch {}
  }

  function renderAiStats(data) {
    const box = $('#aiStats');
    box.textContent = '';
    const c = (data && data.counts) || { high: 0, medium: 0, low: 0, pending: 0, resolved: 0 };
    const items = [
      { cls: 'is-high', label: '高风险待处理', val: c.high, sub: '优先处理' },
      { cls: 'is-medium', label: '中风险待处理', val: c.medium, sub: '建议复核' },
      { cls: 'is-low', label: '低风险待处理', val: c.low, sub: '提醒或忽略' },
      { cls: 'is-done', label: '已处理 / 忽略', val: c.resolved, sub: '已标记完成' },
    ];
    for (const it of items) {
      const card = el('div', 'ai-stat ' + it.cls);
      const h = el('h4');
      h.appendChild(el('i'));
      h.appendChild(el('span', '', { text: it.label }));
      card.appendChild(h);
      card.appendChild(el('b', '', { text: String(it.val || 0) }));
      card.appendChild(el('small', '', { text: it.sub }));
      box.appendChild(card);
    }
  }

  async function loadAiReview(showToast) {
    if (state.ai.loading) return;
    state.ai.loading = true;
    const sub = $('#aiSub');
    if (sub) sub.textContent = '正在扫描内容…';
    const scanBtn = $('#btnAiScan');
    if (scanBtn) { scanBtn.disabled = true; scanBtn.style.opacity = '0.7'; }
    try {
      const { days, type } = aiScopeParams();
      const d = await api('/api/admin/ai-review?days=' + encodeURIComponent(days) + '&type=' + encodeURIComponent(type));
      state.ai.data = d;
      state.ai.mode = 'rules';
      state.ai.model = '';
      state.ai.scanMeta = { days, type, scanned: d.scanned, scannedAt: d.scannedAt };
      renderAiStats(d);
      renderAi();
      updateNavAiBadge(d.counts);
      updateOverviewAiCard(d);
      refreshAiAgentStrip();
      if (showToast) toast('预审完成：扫描 ' + d.scanned + ' 条，发现 ' + (d.counts.pending || 0) + ' 条待处理');
    } catch (err) {
      if (sub) sub.textContent = '扫描失败：' + (err.message || '请稍后再试');
      if (showToast) toast(err.message || '预审失败', true);
      throw err;
    } finally {
      state.ai.loading = false;
      if (scanBtn) { scanBtn.disabled = false; scanBtn.style.opacity = ''; }
    }
  }

  function renderAi() {
    const data = state.ai.data;
    renderAiStats(data);
    const list = $('#aiFindings');
    const sub = $('#aiSub');
    if (!data) {
      list.textContent = '';
      list.appendChild(el('div', 'empty-state', { text: '还没有审查结果，点“重新预审”开始扫描。' }));
      return;
    }
    const modeText = state.ai.mode === 'ai'
      ? ('已合并 AI 结论' + (state.ai.model ? '（' + state.ai.model + '）' : '') + ' · AI 新标记 ' + (data.aiFlagged || 0) + ' 条')
      : '本机规则预审';
    if (sub) sub.textContent = modeText + ' · 已扫描 ' + data.scanned + ' 条 · 更新于 ' + fmtClock(data.scannedAt || Date.now());
    const filter = state.ai.filter;
    const q = (state.ai.query || '').trim().toLowerCase();
    const findings = (data.findings || []).filter((f) => {
      const st = f.status || 'pending';
      if (filter === 'pending' && st !== 'pending') return false;
      if ((filter === 'high' || filter === 'medium' || filter === 'low') && (st !== 'pending' || f.level !== filter)) return false;
      if (filter === 'done' && st === 'pending') return false;
      if (q) {
        const hay = [f.content, f.author, f.username, f.roomName, f.category, (f.categories || []).join(' '), f.reason, f.suggestion].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    list.textContent = '';
    if (!findings.length) {
      const msg = filter === 'done' ? '还没有已处理或忽略的内容' : (filter === 'pending' ? '当前范围没有待处理的可疑内容，继续保持。' : '这个筛选下没有匹配内容');
      list.appendChild(el('div', 'empty-state', { text: msg }));
      return;
    }
    for (const f of findings) list.appendChild(renderFinding(f));
  }

  function findingOwner(f) {
    return f.author || '未知用户';
  }

  async function resolveFinding(id, status, reload) {
    await api('/api/admin/ai-review/resolve', { method: 'POST', body: { id, status } });
    if (state.ai.data && state.ai.data.findings) {
      const f = state.ai.data.findings.find((x) => x.id === id);
      if (f) f.status = status;
    }
    if (reload) {
      await loadAiReview(false);
      refreshAiSummary(true);
    } else {
      renderAi();
    }
  }

  function deleteFindingTarget(f) {
    const kind = f.targetType;
    const title = kind === 'bottle' ? '删除这个漂流瓶' : kind === 'bottle_reply' ? '删除这条回复' : '删除这条消息';
    const desc = '确认删除 ' + findingOwner(f) + ' 的' + (AI_KIND_TEXT[kind] || '内容') + '？删除后所有在线客户端会立刻消失，且不可恢复。';
    confirmDialog({
      title, desc, confirmText: '确认删除', danger: true,
      onConfirm: async () => {
        if (kind === 'message') await api('/api/admin/messages/' + encodeURIComponent(f.targetId), { method: 'DELETE' });
        else if (kind === 'bottle') await api('/api/admin/bottles/' + encodeURIComponent(f.targetId), { method: 'DELETE' });
        else if (kind === 'bottle_reply') {
          const parts = String(f.targetId || '').split(':');
          await api('/api/admin/bottles/' + encodeURIComponent(parts[0] || '') + '/replies/' + encodeURIComponent(parts[1] || ''), { method: 'DELETE' });
        }
        await resolveFinding(f.id, 'resolved', false);
        toast('内容已删除并标记已处理');
        await loadAiReview(false);
        refreshAiSummary(true);
      },
    });
  }

  function punishFindingUser(f, action) {
    if (!f.userId) return;
    if (state.me && f.userId === state.me.id) { toast('不能对自己操作', true); return; }
    const isBan = action === 'ban';
    const title = (isBan ? '封禁 ' : '禁言 ') + findingOwner(f) + ' 7 天';
    const desc = '将处理 @' + (f.username || f.userId) + '，原因：' + f.category + ' - ' + String(f.reason || '').slice(0, 60) + '。操作会立即生效并记录到操作日志。';
    confirmDialog({
      title, desc, confirmText: isBan ? '确认封禁 7 天' : '确认禁言 7 天', danger: isBan,
      onConfirm: async () => {
        const reason = ('AI/规则审查：' + f.category + ' - ' + String(f.reason || '')).slice(0, 120);
        await api('/api/admin/users/' + encodeURIComponent(f.userId) + '/' + (isBan ? 'ban' : 'mute'), {
          method: 'POST', body: { minutes: 10080, permanent: false, reason },
        });
        await resolveFinding(f.id, 'resolved', false);
        toast((isBan ? '已封禁 ' : '已禁言 ') + '@' + (f.username || f.userId) + ' 7 天');
        await loadAiReview(false);
        refreshAiSummary(true);
      },
    });
  }

  function renderFinding(f) {
    const status = f.status || 'pending';
    const isDone = status !== 'pending';
    const card = el('article', 'finding is-' + f.level + (isDone ? ' is-done' : ''));
    const head = el('div', 'finding-head');
    head.appendChild(el('span', 'risk-badge ' + f.level, { text: AI_LEVEL_TEXT[f.level] || f.level }));
    head.appendChild(el('span', 'cat-chip', { text: f.category || '可疑内容' }));
    if (f.source === 'ai') head.appendChild(el('span', 'source-chip', { text: 'AI 标记' }));
    if (isDone) head.appendChild(el('span', 'status-chip is-done' + (status === 'ignored' ? ' is-ignored' : ''), { text: AI_STATUS_TEXT[status] || status }));
    head.appendChild(el('span', 'finding-time', { text: fmtDateTime(f.ts) }));
    card.appendChild(head);

    const meta = el('div', 'finding-meta');
    meta.appendChild(el('span', '', { text: AI_KIND_TEXT[f.targetType] || '内容' }));
    meta.appendChild(el('span', '', { text: '·' }));
    meta.appendChild(el('b', '', { text: f.author || '未知用户' }));
    if (f.username) meta.appendChild(el('span', '', { text: '@' + f.username }));
    meta.appendChild(el('span', '', { text: '· ' + (f.roomName || '未知位置') }));
    card.appendChild(meta);

    card.appendChild(el('div', 'finding-content', { text: f.content || '' }));
    const reason = el('p', 'finding-reason');
    reason.appendChild(el('b', '', { text: '判断依据：' }));
    reason.appendChild(document.createTextNode(f.reason || '命中审查规则'));
    card.appendChild(reason);
    if (f.suggestion) card.appendChild(el('p', 'finding-suggest', { text: '建议：' + f.suggestion }));

    const acts = el('div', 'finding-actions');
    if (!isDone) {
      const del = makeBtn(f.targetType === 'bottle_reply' ? '删除回复' : (f.targetType === 'bottle' ? '删除漂流瓶' : '删除消息'), 'i-trash', 'btn-danger');
      del.addEventListener('click', () => deleteFindingTarget(f));
      acts.appendChild(del);
      if (f.userId && !(state.me && f.userId === state.me.id)) {
        const mute = makeBtn('禁言 7 天', 'i-mute', 'btn-warn');
        mute.addEventListener('click', () => punishFindingUser(f, 'mute'));
        acts.appendChild(mute);
        const ban = makeBtn('封禁 7 天', 'i-ban', 'btn-danger');
        ban.addEventListener('click', () => punishFindingUser(f, 'ban'));
        acts.appendChild(ban);
      }
      const ignore = makeBtn('忽略', 'i-eye', 'btn-ghost');
      ignore.addEventListener('click', async () => {
        try { await resolveFinding(f.id, 'ignored', true); toast('已忽略这条审查项'); refreshAiSummary(true); }
        catch (err) { toast(err.message || '操作失败', true); }
      });
      acts.appendChild(ignore);
    } else {
      const reopen = makeBtn('恢复待处理', 'i-refresh', 'btn-ghost');
      reopen.addEventListener('click', async () => {
        try { await resolveFinding(f.id, 'pending', true); toast('已恢复到待处理'); refreshAiSummary(true); }
        catch (err) { toast(err.message || '操作失败', true); }
      });
      acts.appendChild(reopen);
    }
    card.appendChild(acts);
    return card;
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch {}
    const ta = el('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.focus(); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    return ok;
  }

  async function openAiPacket() {
    const { days, type } = aiScopeParams();
    const d = await api('/api/admin/ai-review/packet?days=' + encodeURIComponent(days) + '&type=' + encodeURIComponent(type));
    const text = d.markdown || '';
    if (!text) throw new Error('当前范围没有可审查的内容');
    openModal({
      title: '复制给 AI 的审查包',
      desc: '已整理 ' + d.count + ' 条待审内容。把下面整段发给任意 AI（或粘贴到小豆 / today），它就会按约定 JSON 格式返回违规结论。',
      confirmText: '复制全文',
      buildBody: (body) => {
        const ta = el('textarea', 'modal-textarea', { readonly: true, rows: '12' });
        ta.value = text;
        body.appendChild(ta);
        body.appendChild(el('p', 'hint', { text: '拿到 AI 返回的 JSON 后，点“导入 AI 结论”粘贴回来即可自动匹配。' }));
        setTimeout(() => { ta.scrollTop = 0; }, 80);
      },
      onConfirm: async () => {
        const ok = await copyText(text);
        if (!ok) throw new Error('复制失败，请手动全选文本框内容复制');
        closeModal();
        toast('审查包已复制，去发给 AI 吧');
      },
    });
  }

  function parseAiJson(raw) {
    let s = String(raw || '').trim();
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    try { return JSON.parse(s); } catch {}
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
    const c = s.indexOf('['), d = s.lastIndexOf(']');
    if (c >= 0 && d > c) { try { return JSON.parse(s.slice(c, d + 1)); } catch {} }
    return null;
  }

  function openAiImport() {
    let ta;
    openModal({
      title: '导入 AI 审查结论',
      desc: '把 AI 返回的 JSON 粘贴到这里。系统会按内容 ID 匹配，并合并显示在审查列表里；不会自动处罚任何用户。',
      confirmText: '导入并匹配',
      buildBody: (body) => {
        ta = el('textarea', 'modal-textarea', { placeholder: '{"findings":[{"id":"msg:xxxx","level":"high","category":"诈骗引流","reason":"原因","suggestion":"建议删除"}]}', spellcheck: 'false' });
        body.appendChild(ta);
        body.appendChild(el('p', 'hint', { text: '支持 {"findings":[...]} 或直接 [...]；level 只能是 high / medium / low。' }));
      },
      onConfirm: async () => {
        const parsed = parseAiJson(ta.value);
        const arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.findings) ? parsed.findings : null);
        if (!arr) throw new Error('格式不对：需要 JSON 对象 {"findings":[...]} 或数组');
        if (!arr.length) throw new Error('findings 是空的，没有可导入的结论');
        const { days, type } = aiScopeParams();
        const d = await api('/api/admin/ai-review/import', { method: 'POST', body: { findings: arr, days, type } });
        state.ai.data = { ok: true, scope: d.scope, counts: d.counts, scanned: d.scanned, scannedAt: d.scannedAt, findings: d.findings };
        state.ai.mode = 'ai';
        state.ai.model = '外部 AI 导入';
        state.ai.scanMeta = { days, type, scanned: d.scanned, scannedAt: d.scannedAt };
        state.ai.filter = 'pending';
        $$('#aiFilters button').forEach((b) => b.classList.toggle('is-active', b.dataset.aifilter === 'pending'));
        renderAi();
        updateNavAiBadge(d.counts);
        closeModal();
        toast('已导入 AI 结论：新匹配 ' + d.aiFlagged + ' 条');
        refreshAiSummary(true);
      },
    });
    setTimeout(() => { if (ta) ta.focus(); }, 80);
  }

  function aiAgentInstruction(inspectUrl, token) {
    return [
      '你是昕屿 XIN ISLE 社区的 AI 内容审查助手，请定期进入后台只读巡检违规内容，并在发现异常时发消息向管理员汇报。',
      '',
      '【只读接口】',
      'GET ' + inspectUrl,
      '请求头：X-AI-Review-Token: ' + token,
      '（也可以用 Authorization: Bearer <令牌>；每 5～10 分钟拉取一次即可，不要高频请求）',
      '',
      '【返回内容】',
      'JSON 中包含 counts（high / medium / low / pending / resolved）和 findings 列表。每条包含 id、level、category、reason、content、author、username、roomName、ts、suggestion、status。',
      '',
      '【汇报规则】',
      '1. 如果 counts.pending 为 0，或没有新增的待处理项：不用打扰管理员，最多简短回复“巡检正常”。',
      '2. 发现高风险：立刻汇报，写明风险等级、违规类别、原文、发言人和房间/漂流瓶位置，以及建议处理方式。',
      '3. 发现中/低风险：合并成一条简报，列清数量和典型例子，避免逐条刷屏。',
      '4. 涉及自伤风险的内容，只建议关怀核实，不要建议处罚。',
      '5. 你只有只读权限：不要尝试删除内容、禁言、封禁或修改任何设置；处理动作由管理员确认。',
      '',
      '【简报格式】',
      '昕屿巡检提醒：新增待处理 N 条（高 X / 中 Y / 低 Z）',
      '· [高风险/类别] 内容“……” — 用户 @xxx（房间） — 建议：……',
    ].join('\n');
  }

  async function openAiAgentModal() {
    let d = await api('/api/admin/ai-review/token');
    if (!d.token) d = await api('/api/admin/ai-review/token', { method: 'POST', body: {} });
    const token = d.token;
    state.ai.hasToken = true;
    const stripText = $('#aiAgentText');
    if (stripText) stripText.textContent = '只读令牌已生成，可让小豆 / today 定时拉取审查结果并自动发消息汇报；它只能看，不能改数据。';
    const inspectUrl = location.origin + '/api/ai-review/inspect?days=7&type=all';
    const instruction = aiAgentInstruction(inspectUrl, token);
    let ta;
    openModal({
      title: '接入个人 Agent（小豆 / today）',
      desc: '把你的个人 Agent 接进来定时巡检。令牌只有“读取审查结果”权限，不能删除内容、不能处罚用户、不能改设置；发现违规后它会自动发消息向你汇报。',
      confirmText: '复制接入说明',
      buildBody: (body) => {
        body.appendChild(el('p', 'field-label', { text: '接口地址' }));
        body.appendChild(el('code', 'modal-code', { text: inspectUrl }));
        body.appendChild(el('p', 'field-label', { text: '只读令牌' }));
        body.appendChild(el('code', 'modal-code', { text: token }));
        body.appendChild(el('p', 'hint', { text: '令牌相当于后台只读查看权，别发到公开群里；泄露了就回来重新生成。' }));
        body.appendChild(el('div', '', { style: 'height:12px' }));
        ta = el('textarea', 'modal-textarea', { readonly: true, rows: '9' });
        ta.value = instruction;
        body.appendChild(el('p', 'field-label', { text: '发给个人 Agent 的接入说明' }));
        body.appendChild(ta);
        const rotate = makeBtn('重新生成令牌（旧令牌立即失效）', 'i-refresh', 'btn-ghost btn-sm');
        rotate.style.marginTop = '8px';
        rotate.addEventListener('click', async () => {
          const yes = await askOverlay({
            title: '重新生成令牌？',
            desc: '重新生成后，旧令牌会立刻失效，正在使用旧令牌的 Agent 需要更新。确定继续吗？',
            okText: '继续',
            danger: true,
          });
          if (!yes) return;
          try {
            await api('/api/admin/ai-review/token', { method: 'POST', body: { rotate: true } });
            closeModal();
            toast('已生成新令牌');
            await openAiAgentModal();
          } catch (err) { modalError(err.message || '生成失败'); }
        });
        body.appendChild(rotate);
      },
      onConfirm: async () => {
        const ok = await copyText(instruction);
        if (!ok) throw new Error('复制失败，请手动全选文本框内容复制');
        closeModal();
        toast('接入说明已复制，发给你的个人 Agent 吧');
      },
    });
    setTimeout(() => { if (ta) { ta.scrollTop = 0; } }, 80);
  }

  function openAiLlmModal() {
    let ep, model, key;
    let saved = {};
    try { saved = JSON.parse(store.get('xy_admin_ai_cfg') || '{}') || {}; } catch {}
    openModal({
      title: 'AI 接口直连审查',
      desc: '填写任意兼容 OpenAI 格式的接口（如 DeepSeek、OpenAI、通义、硅基流动等），让 AI 直接审查当前范围的内容。API Key 只随本次请求发给自己的服务器转发，不会保存到数据库。',
      confirmText: '开始 AI 深度审查',
      buildBody: (body) => {
        ep = makeInput('text', 'aiLlmEndpoint', 'https://api.deepseek.com/v1', 300);
        ep.value = saved.endpoint || 'https://api.deepseek.com/v1';
        model = makeInput('text', 'aiLlmModel', 'deepseek-chat', 80);
        model.value = saved.model || 'deepseek-chat';
        key = makeInput('password', 'aiLlmKey', 'sk-...（只用于本次请求）', 300);
        body.appendChild(fieldWrap('接口地址（Base URL）', ep, '必须 https:// 开头；本地模型可用 http://localhost。'));
        body.appendChild(fieldWrap('模型名称', model, '例如 deepseek-chat、gpt-4o-mini、qwen-plus。'));
        body.appendChild(fieldWrap('API Key', key, '不会写入数据库；刷新页面后需要重新填写。'));
      },
      onConfirm: async () => {
        const endpoint = ep.value.trim();
        const mName = model.value.trim();
        const apiKey = key.value.trim();
        if (!endpoint) throw new Error('请填写接口地址');
        if (!mName) throw new Error('请填写模型名称');
        if (!apiKey) throw new Error('请填写 API Key');
        const { days, type } = aiScopeParams();
        const d = await api('/api/admin/ai-review/llm', {
          method: 'POST', body: { endpoint, apiKey, model: mName, days, type },
        });
        try { store.set('xy_admin_ai_cfg', JSON.stringify({ endpoint, model: mName })); } catch {}
        state.ai.data = { ok: true, scope: d.scope, counts: d.counts, scanned: d.scanned, scannedAt: d.reviewedAt, findings: d.findings, aiFlagged: d.aiFlagged };
        state.ai.mode = 'ai';
        state.ai.model = d.model;
        state.ai.scanMeta = { days, type, scanned: d.scanned, scannedAt: d.reviewedAt };
        state.ai.filter = 'pending';
        $$('#aiFilters button').forEach((b) => b.classList.toggle('is-active', b.dataset.aifilter === 'pending'));
        renderAi();
        updateNavAiBadge(d.counts);
        closeModal();
        toast('AI 深度审查完成：审查 ' + d.reviewed + ' 条，AI 标记 ' + d.aiFlagged + ' 条');
        refreshAiSummary(true);
      },
    });
  }

  $('#btnAiScan').addEventListener('click', () => { loadAiReview(true).catch(() => {}); });
  $('#btnAiPacket').addEventListener('click', () => { openAiPacket().catch((err) => toast(err.message || '生成失败', true)); });
  $('#btnAiImport').addEventListener('click', openAiImport);
  $('#btnAiAgent').addEventListener('click', () => { openAiAgentModal().catch((err) => toast(err.message || '加载失败', true)); });
  $('#btnAiAgent2').addEventListener('click', () => { openAiAgentModal().catch((err) => toast(err.message || '加载失败', true)); });
  $('#btnAiLlm').addEventListener('click', openAiLlmModal);
  $('#aiScope').addEventListener('change', () => { loadAiReview(false).catch(() => {}); });
  $('#aiType').addEventListener('change', () => { loadAiReview(false).catch(() => {}); });
  $('#aiFilters').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-aifilter]');
    if (!b) return;
    state.ai.filter = b.dataset.aifilter;
    $$('#aiFilters button').forEach((x) => x.classList.toggle('is-active', x === b));
    renderAi();
  });
  $('#aiSearch').addEventListener('input', (e) => {
    state.ai.query = e.target.value;
    renderAi();
  });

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