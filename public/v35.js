/* ================= 昕屿 v3.5.0 · 房间管理 / 定时提醒 / 海风日记 / 房间周报 / 听歌猜曲 / 自动免打扰 ================= */
(() => {
  'use strict';
  const A = window.xyApp; if (!A) return;
  const { state, api, toast } = A;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  const store = { get(k, d = '') { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, String(v)); } catch {} } };
  function fmtTime(ts) { const d = new Date(Number(ts) || 0); const p = (n) => String(n).padStart(2, '0'); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }

  /* ---------- 注入入口按钮 ---------- */
  const headActions = $('.head-actions');
  if (headActions && !$('#btnV35Tools')) {
    const b = el('button', 'icon-btn v35-tools-btn'); b.id = 'btnV35Tools'; b.type = 'button'; b.title = '房间工具'; b.setAttribute('aria-label', '房间公告与房管');
    b.textContent = '🛠'; b.addEventListener('click', () => openPanel('room'));
    /* v4.4.0（V4-7）：v35 改成懒加载后，和跨年活动按钮（🎆）的加载先后不定 —— 有 🎆 就排在它后面，保持头部「🎆 再 🛠」的固定顺序 */
    const nyEntry = headActions.querySelector('.ny-head-entry');
    if (nyEntry && nyEntry.parentNode === headActions) headActions.insertBefore(b, nyEntry.nextSibling); else headActions.insertBefore(b, headActions.firstChild);
  }
  const sideNav = $('.side-nav');
  function addSide(id, icon, label, tag, fn) {
    if (!sideNav || $('#' + id)) return;
    const b = el('button', 'side-link'); b.type = 'button'; b.id = id;
    b.innerHTML = '<span style="width:20px;text-align:center">' + icon + '</span><span>' + label + '</span><b class="tag-soon">' + tag + '</b>';
    b.addEventListener('click', fn); sideNav.appendChild(b);
  }
  addSide('btnV35Diary', '📔', '海风日记', '每日', () => openPanel('diary'));
  addSide('btnV35Song', '🎧', '听歌猜曲', '新玩法', () => openPanel('song'));
  addSide('btnV35Remind', '⏰', '稍后提醒', '定时', () => openPanel('remind'));
  // 手机端“我的”页面快捷入口
  const profileCard = $('#modalProfile .modal-card');
  if (profileCard && !$('#v35ProfileLinks')) {
    const box = el('div', 'v35-profile-links'); box.id = 'v35ProfileLinks';
    [['📔 海风日记', 'diary'], ['🎧 听歌猜曲', 'song'], ['⏰ 稍后提醒', 'remind'], ['🛠 房间公告与房管', 'room']].forEach(([t, tab]) => {
      const b = el('button', 'v35-quick-link', t); b.type = 'button'; b.addEventListener('click', () => { const p = $('#modalProfile'); if (p) p.hidden = true; openPanel(tab); });
      box.appendChild(b);
    });
    const foot = profileCard.querySelector('.modal-foot') || profileCard.lastElementChild;
    if (foot && foot.parentElement === profileCard) profileCard.insertBefore(box, foot); else profileCard.appendChild(box);
  }

  /* ---------- 房间公告横幅 ---------- */
  let annBanner = null;
  function ensureAnnBanner() {
    if (annBanner) return annBanner;
    annBanner = el('div', 'pinned-banner v35-room-ann'); annBanner.id = 'v35RoomAnnBanner'; annBanner.hidden = true;
    annBanner.innerHTML = '<span class="pinned-mark" aria-hidden="true">📢</span><div class="pinned-body"><b>房间公告</b><p id="v35RoomAnnText"></p></div><button class="pinned-unpin" id="v35RoomAnnEdit" type="button">管理</button>';
    const pin = $('#pinnedBanner');
    if (pin && pin.parentElement) pin.parentElement.insertBefore(annBanner, pin.nextSibling); else document.body.appendChild(annBanner);
    annBanner.addEventListener('click', (e) => { if (e.target.closest('button')) return; openPanel('room'); });
    annBanner.querySelector('#v35RoomAnnEdit').addEventListener('click', (e) => { e.stopPropagation(); openPanel('room'); });
    return annBanner;
  }
  function refreshAnnBanner() {
    const b = ensureAnnBanner(); const room = state.rooms.find((r) => r.id === state.currentRoomId);
    const text = room && room.announcement && state.view === 'chat' ? room.announcement : '';
    b.hidden = !text; const t = $('#v35RoomAnnText'); if (t) t.textContent = text || '';
  }
  window.addEventListener('xy:view', () => setTimeout(refreshAnnBanner, 0));
  window.addEventListener('xy:room', () => setTimeout(refreshAnnBanner, 0));
  window.addEventListener('xy:roomupdate', () => { setTimeout(refreshAnnBanner, 0); if (panel && panel.dataset.tab === 'room') renderRoomTab(); });

  /* ---------- 通用面板 ---------- */
  let panel = null;
  function ensurePanel() {
    if (panel) return panel;
    panel = el('div', 'modal v35-overlay'); panel.id = 'v35Panel'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true');
    panel.innerHTML = '<div class="modal-scrim" data-v35-close></div><div class="modal-card v35-card"><button class="icon-btn modal-close" type="button" data-v35-close aria-label="关闭">✕</button><div class="v35-head"><h2 id="v35Title">工具</h2><p id="v35Sub"></p></div><div class="v35-body" id="v35Body"></div></div>';
    document.body.appendChild(panel);
    panel.addEventListener('click', (e) => { if (e.target.closest('[data-v35-close]')) closePanel(); });
    return panel;
  }
  function closePanel() { if (panel) panel.hidden = true; }
  function openPanel(tab, opts = {}) {
    ensurePanel(); panel.hidden = false; panel.dataset.tab = tab;
    const titles = { room: ['房间公告与房管', '房主 / 房管可以公告、任命房管、禁言和清屏'], remind: ['稍后提醒与定时消息', '到点提醒你，或者帮你在指定时间发一句话'], diary: ['海风日记', '每天写一点，慢慢攒成自己的小岛'], song: ['听歌猜曲', '听 15 秒猜歌名，每天一首，猜对 +5 积分'] };
    const t = titles[tab] || ['', '']; $('#v35Title').textContent = t[0]; $('#v35Sub').textContent = t[1];
    const body = $('#v35Body'); body.replaceChildren();
    if (tab === 'room') renderRoomTab();
    else if (tab === 'remind') renderRemindTab(opts);
    else if (tab === 'diary') renderDiaryTab();
    else if (tab === 'song') renderSongTab();
  }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel && !panel.hidden) closePanel(); });

  /* ---------- 房间管理 ---------- */
  function roomPower(room) {
    const me = state.me; if (!me || !room) return false;
    if (me.role === 'admin' || room.createdBy === me.id) return true;
    return Array.isArray(room.admins) && room.admins.some((x) => (x && x.id === me.id) || x === me.id);
  }
  function ownerPower(room) { const me = state.me; return !!(me && room && (me.role === 'admin' || room.createdBy === me.id)); }
  function renderRoomTab() {
    const body = $('#v35Body'); if (!body) return;
    const room = state.rooms.find((r) => r.id === state.currentRoomId);
    if (!room) { body.innerHTML = '<p class="v35-empty">先进入一个房间再打开这里</p>'; return; }
    const canEdit = roomPower(room), isOwner = ownerPower(room);
    body.innerHTML =
      '<section class="v35-sec"><h3>📢 房间公告</h3>' +
      '<textarea id="v35AnnInput" class="v35-input" maxlength="300" rows="3" placeholder="写一条公告，房间里的岛民都能看到…" ' + (canEdit ? '' : 'readonly') + '>' + esc(room.announcement || '') + '</textarea>' +
      (canEdit ? '<div class="v35-row"><button class="btn btn-primary v35-btn" id="v35AnnSave" type="button">保存公告</button><button class="v35-ghost" id="v35AnnClear" type="button">清空</button></div>' : '<p class="v35-tip">只有房主、房管或管理员可以修改公告</p>') +
      '</section>' +
      '<section class="v35-sec"><h3>🛡 房管（' + ((room.admins || []).length) + '/5）</h3>' +
      '<div class="v35-chip-list" id="v35AdminList">' + ((room.admins || []).length ? (room.admins || []).map((x) => '<span class="v35-chip">' + esc(x.name || '房管') + (isOwner ? ' <button type="button" data-v35-adm-rm="' + esc(x.id) + '">×</button>' : '') + '</span>').join('') : '<span class="v35-tip">还没有房管</span>') + '</div>' +
      (isOwner ? '<div class="v35-row"><select id="v35AdminPick" class="v35-input v35-select"></select><button class="btn btn-primary v35-btn" id="v35AdminAdd" type="button">设为房管</button></div>' : '') +
      '</section>' +
      '<section class="v35-sec"><h3>🔇 房间禁言</h3>' +
      '<div class="v35-chip-list" id="v35MutedList">' + ((room.mutedUsers || []).length ? room.mutedUsers.map((m) => '<span class="v35-chip">' + esc(m.name) + (m.until ? ' · ' + fmtTime(m.until) : '') + (canEdit ? ' <button type="button" data-v35-unmute="' + esc(m.id) + '">解除</button>' : '') + '</span>').join('') : '<span class="v35-tip">当前没有被禁言的岛民</span>') + '</div>' +
      (canEdit ? '<div class="v35-row"><select id="v35MutePick" class="v35-input v35-select"></select><input id="v35MuteMin" class="v35-input v35-min" type="number" min="1" max="10080" value="10" aria-label="禁言分钟数"><button class="v35-danger" id="v35MuteBtn" type="button">禁言</button></div>' : '') +
      '</section>' +
      '<section class="v35-sec"><h3>🧹 房间清理</h3>' + (canEdit ? '<button class="v35-danger" id="v35ClearRoom" type="button">清空本房间全部消息</button>' : '<p class="v35-tip">只有房主、房管或管理员可以清理房间</p>') + '</section>' +
      '<section class="v35-sec"><h3>📊 房间周报</h3><div id="v35ReportBox"><button class="btn btn-primary v35-btn" id="v35ReportBtn" type="button">生成本周房间周报</button></div></section>';

    const people = (state.online || []).filter((u) => u.id !== (state.me && state.me.id));
    const fillPick = (sel) => { if (!sel) return; const list = people.length ? people : (state.online || []); sel.innerHTML = list.map((u) => '<option value="' + esc(u.id) + '">' + esc(u.name) + '</option>').join('') || '<option value="">暂无在线岛民</option>'; };
    fillPick($('#v35AdminPick')); fillPick($('#v35MutePick'));

    const saveAnn = async (text) => {
      try { const d = await api('/api/rooms/' + encodeURIComponent(room.id) + '/announcement', { method: 'POST', body: { announcement: text } }); Object.assign(room, d.room || {}); refreshAnnBanner(); renderRoomTab(); toast(text ? '房间公告已更新' : '房间公告已清空'); }
      catch (e) { toast(e.message || '保存失败', 'warn'); }
    };
    if ($('#v35AnnSave')) $('#v35AnnSave').addEventListener('click', () => saveAnn($('#v35AnnInput').value.trim()));
    if ($('#v35AnnClear')) $('#v35AnnClear').addEventListener('click', () => saveAnn(''));
    if ($('#v35AdminAdd')) $('#v35AdminAdd').addEventListener('click', async () => {
      const uid = $('#v35AdminPick').value; if (!uid) return;
      try { const d = await api('/api/rooms/' + encodeURIComponent(room.id) + '/admins', { method: 'POST', body: { userId: uid, action: 'add' } }); Object.assign(room, d.room || {}); renderRoomTab(); toast('已任命房管'); } catch (e) { toast(e.message || '操作失败', 'warn'); }
    });
    $$('[data-v35-adm-rm]', body).forEach((b) => b.addEventListener('click', async () => {
      try { const d = await api('/api/rooms/' + encodeURIComponent(room.id) + '/admins', { method: 'POST', body: { userId: b.dataset.v35AdmRm, action: 'remove' } }); Object.assign(room, d.room || {}); renderRoomTab(); toast('已取消房管'); } catch (e) { toast(e.message || '操作失败', 'warn'); }
    }));
    if ($('#v35MuteBtn')) $('#v35MuteBtn').addEventListener('click', async () => {
      const uid = $('#v35MutePick').value; if (!uid) return;
      try { const d = await api('/api/rooms/' + encodeURIComponent(room.id) + '/mod', { method: 'POST', body: { action: 'mute', userId: uid, minutes: Number($('#v35MuteMin').value) || 10, reason: '违反房间秩序' } }); Object.assign(room, d.room || {}); renderRoomTab(); toast('已在本房间禁言'); } catch (e) { toast(e.message || '操作失败', 'warn'); }
    });
    $$('[data-v35-unmute]', body).forEach((b) => b.addEventListener('click', async () => {
      try { const d = await api('/api/rooms/' + encodeURIComponent(room.id) + '/mod', { method: 'POST', body: { action: 'unmute', userId: b.dataset.v35Unmute } }); Object.assign(room, d.room || {}); renderRoomTab(); toast('已解除禁言'); } catch (e) { toast(e.message || '操作失败', 'warn'); }
    }));
    if ($('#v35ClearRoom')) $('#v35ClearRoom').addEventListener('click', async () => {
      const ok = await A.askConfirm({ title: '清空房间消息？', desc: '会删除 #' + room.name + ' 里最近的全部消息和媒体，无法恢复。', okText: '清空', cancelText: '取消' });
      if (!ok) return;
      try { await api('/api/rooms/' + encodeURIComponent(room.id) + '/mod', { method: 'POST', body: { action: 'clear' } }); closePanel(); } catch (e) { toast(e.message || '清空失败', 'warn'); }
    });
    if ($('#v35ReportBtn')) $('#v35ReportBtn').addEventListener('click', loadReport);
  }
  async function loadReport() {
    const room = state.rooms.find((r) => r.id === state.currentRoomId); const box = $('#v35ReportBox'); if (!room || !box) return;
    box.innerHTML = '<p class="v35-tip">正在生成周报…</p>';
    try {
      const d = await api('/api/rooms/' + encodeURIComponent(room.id) + '/report');
      box.innerHTML = '<p class="v35-report-summary">' + esc(d.summary) + '</p>' +
        '<div class="v35-stats"><span><b>' + d.total + '</b>条消息</span><span><b>' + d.activeDays + '</b>天活跃</span><span><b>' + d.reactions + '</b>个回应</span><span><b>' + d.media + '</b>张图/视频</span></div>' +
        (d.posters && d.posters.length ? '<div class="v35-posters"><b>本周活跃岛民</b>' + d.posters.map((p, i) => '<span>' + (i === 0 ? '👑 ' : '') + esc(p.name) + ' · ' + p.count + ' 条</span>').join('') + '</div>' : '') +
        (d.topMessage ? '<div class="v35-topmsg"><b>最受欢迎的发言</b><p>' + esc(d.topMessage.name) + '：' + esc(d.topMessage.text) + '（' + d.topMessage.rc + ' 个回应）</p></div>' : '') +
        '<button class="v35-ghost" id="v35ReportAgain" type="button">重新生成</button>';
      const again = $('#v35ReportAgain'); if (again) again.addEventListener('click', loadReport);
    } catch (e) { box.innerHTML = '<p class="v35-tip">周报生成失败：' + esc(e.message || '请稍后再试') + '</p>'; }
  }

  /* ---------- 稍后提醒 / 定时消息 ---------- */
  let remindOpts = {};
  function defaultRemindTime(mins = 10) { const d = new Date(Date.now() + mins * 60000); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  async function renderRemindTab(opts = {}) {
    remindOpts = opts || {};
    const body = $('#v35Body'); if (!body) return;
    const room = state.rooms.find((r) => r.id === state.currentRoomId);
    body.innerHTML =
      '<section class="v35-sec"><h3>✍️ 新建提醒 / 定时消息</h3>' +
      '<textarea id="v35RemText" class="v35-input" maxlength="500" rows="2" placeholder="想提醒自己的事，或到点要发到房间的一句话…">' + esc(opts.text || '') + '</textarea>' +
      '<div class="v35-row"><select id="v35RemKind" class="v35-input v35-select"><option value="remind">到点提醒我</option><option value="message">到点发到当前房间</option></select></div>' +
      '<div class="v35-row"><input id="v35RemTime" class="v35-input" type="datetime-local" value="' + esc(defaultRemindTime(opts.minutes || 10)) + '"><button class="btn btn-primary v35-btn" id="v35RemSave" type="button">保存</button></div>' +
      '<p class="v35-tip" id="v35RemHint">' + (opts.messageId ? '会关联你点的那条消息，到点提醒你回来看' : '到点会进通知中心，手机在后台也会收到系统通知') + '</p></section>' +
      '<section class="v35-sec"><h3>⏰ 我的定时</h3><div id="v35RemList"><p class="v35-tip">加载中…</p></div></section>';
    if (opts.kind === 'message') { const k = $('#v35RemKind'); if (k) k.value = 'message'; }
    if (!room) { const k = $('#v35RemKind'); if (k) { k.value = 'remind'; Array.from(k.options).forEach((o) => { if (o.value === 'message') o.disabled = true; }); } }
    $('#v35RemSave').addEventListener('click', async () => {
      const text = $('#v35RemText').value.trim(); if (!text) { toast('写点内容再保存吧', 'warn'); return; }
      const kind = $('#v35RemKind').value; const t = new Date($('#v35RemTime').value).getTime();
      if (!t || t < Date.now() + 3000) { toast('提醒时间要在 3 秒以后', 'warn'); return; }
      try {
        await api('/api/reminders', { method: 'POST', body: { kind, text, remindAt: t, roomId: kind === 'message' && room ? room.id : '', messageId: remindOpts.messageId || '' } });
        toast(kind === 'message' ? '已设置定时消息' : '已设置提醒'); renderRemindTab(); loadRemindList();
      } catch (e) { toast(e.message || '保存失败', 'warn'); }
    });
    loadRemindList();
  }
  async function loadRemindList() {
    const box = $('#v35RemList'); if (!box) return;
    try {
      const d = await api('/api/reminders'); const list = d.reminders || [];
      if (!list.length) { box.innerHTML = '<p class="v35-tip">还没有定时，先设一个吧</p>'; return; }
      box.innerHTML = list.map((r) => '<div class="v35-item"><div class="v35-item-main"><b>' + (r.kind === 'message' ? '📨 定时消息' : '⏰ 提醒') + ' · ' + fmtTime(r.remindAt) + '</b><p>' + esc(r.text) + '</p>' + (r.sent ? '<em>已发送</em>' : '') + '</div><button class="v35-ghost" data-v35-rem-del="' + esc(r.id) + '" type="button">删除</button></div>').join('');
      $$('[data-v35-rem-del]', box).forEach((b) => b.addEventListener('click', async () => {
        try { await api('/api/reminders/' + encodeURIComponent(b.dataset.v35RemDel), { method: 'DELETE' }); loadRemindList(); toast('已删除'); } catch (e) { toast(e.message || '删除失败', 'warn'); }
      }));
    } catch (e) { box.innerHTML = '<p class="v35-tip">加载失败：' + esc(e.message || '请稍后再试') + '</p>'; }
  }
  window.xyV35Remind = function (m) {
    if (!m) return;
    const txt = (m.text || '[消息]').slice(0, 120);
    openPanel('remind', { text: '回来看 ' + (m.name || '岛民') + ' 的消息：' + txt, messageId: m.id, minutes: 10 });
  };

  /* ---------- 海风日记 ---------- */
  async function renderDiaryTab() {
    const body = $('#v35Body'); if (!body) return;
    body.innerHTML = '<p class="v35-tip">加载中…</p>';
    try {
      const d = await api('/api/diary');
      body.innerHTML =
        '<section class="v35-sec"><h3>🌊 今日海风 · ' + esc(d.date) + '</h3><p class="v35-prompt">' + esc(d.prompt) + '</p>' +
        '<textarea id="v35DiaryText" class="v35-input" maxlength="600" rows="5" placeholder="写下今天的一句话…">' + esc((d.today && d.today.text) || '') + '</textarea>' +
        '<div class="v35-row"><button class="btn btn-primary v35-btn" id="v35DiarySave" type="button">' + (d.today ? '更新今天' : '保存今天') + '</button><span class="v35-tip">一天一篇，随时可改</span></div></section>' +
        '<section class="v35-sec"><h3>📚 我的日记</h3><div id="v35DiaryList">' + ((d.diaries || []).length ? (d.diaries || []).map((x) => '<div class="v35-item"><div class="v35-item-main"><b>' + esc(x.date) + '</b><p>' + esc(x.text) + '</p></div></div>').join('') : '<p class="v35-tip">还没有日记，从今天开始吧</p>') + '</div></section>';
      $('#v35DiarySave').addEventListener('click', async () => {
        const text = $('#v35DiaryText').value.trim(); if (!text) { toast('写一点今天的心情吧', 'warn'); return; }
        try { await api('/api/diary', { method: 'POST', body: { text } }); toast('今天的日记已保存'); renderDiaryTab(); } catch (e) { toast(e.message || '保存失败', 'warn'); }
      });
    } catch (e) { body.innerHTML = '<p class="v35-tip">日记加载失败：' + esc(e.message || '请稍后再试') + '</p>'; }
  }

  /* ---------- 听歌猜曲 ---------- */
  let songAudio = null;
  async function renderSongTab(stateData) {
    const body = $('#v35Body'); if (!body) return;
    if (!stateData) { body.innerHTML = '<p class="v35-tip">加载中…</p>'; try { stateData = await api('/api/song-guess'); } catch (e) { body.innerHTML = '<p class="v35-tip">加载失败：' + esc(e.message || '请稍后再试') + '</p>'; return; } }
    const d = stateData;
    body.innerHTML =
      '<section class="v35-sec v35-song-game"><h3>🎵 今日歌曲 · ' + esc(d.date) + '</h3>' +
      '<div class="v35-song-player"><button class="btn btn-primary v35-btn" id="v35SongPlay" type="button">▶ 播放 15 秒</button><span class="v35-tip">歌手：' + esc(d.song.artist) + '</span></div>' +
      '<div class="v35-song-options" id="v35SongOptions">' + (d.options || []).map((o) => '<button class="v35-option" type="button" data-v35-guess="' + esc(o) + '" ' + (d.answered ? 'disabled' : '') + '>' + esc(o) + '</button>').join('') + '</div>' +
      (d.answered ? '<p class="v35-result ' + (d.correct ? 'is-ok' : 'is-no') + '">' + (d.correct ? '✅ 猜对啦！答案：' : '❌ 你选了「' + esc(d.answered) + '」，正确答案：') + esc(d.answer) + '</p>' : '<p class="v35-tip">点一个选项提交答案，猜对 +5 积分</p>') +
      '<p class="v35-tip">我累计猜对 <b>' + (d.myScore || 0) + '</b> 首</p></section>' +
      '<section class="v35-sec"><h3>🏆 猜歌榜</h3>' + ((d.leaderboard || []).length ? d.leaderboard.map((x, i) => '<div class="v35-rank"><span>' + (i + 1) + '</span><b>' + esc(x.name) + '</b><em>' + x.score + ' 首</em></div>').join('') : '<p class="v35-tip">还没有人上榜，快来当第一名</p>') + '</section>';
    const play = $('#v35SongPlay');
    play.addEventListener('click', () => {
      try { if (songAudio) { songAudio.pause(); songAudio = null; } } catch {}
      songAudio = new Audio(d.song.url); songAudio.currentTime = 0; songAudio.play(); play.textContent = '🔊 播放中…'; setTimeout(() => { if (songAudio) { songAudio.pause(); songAudio = null; } if (play.isConnected) play.textContent = '▶ 再听 15 秒'; }, 15000);
      setTimeout(() => { try { songAudio && songAudio.pause(); songAudio = null; } catch {} }, 15200);
    });
    $$('[data-v35-guess]', body).forEach((b) => b.addEventListener('click', async () => {
      if (b.disabled) return;
      $$('[data-v35-guess]', body).forEach((x) => { x.disabled = true; });
      try { const r = await api('/api/song-guess', { method: 'POST', body: { guess: b.dataset.v35Guess } }); toast(r.correct ? '猜对了！+5 积分' : '没猜中，明天再来', r.correct ? 'ok' : 'warn'); stateData = null; renderSongTab(); } catch (e) { toast(e.message || '提交失败', 'warn'); $$('[data-v35-guess]', body).forEach((x) => { x.disabled = false; }); }
    }));
  }

  /* ---------- SSE：房间清屏 / 房管操作 ---------- */
  window.addEventListener('xy:sse', (e) => {
    const d = e.detail || {};
    if (d.type === 'room:cleared') {
      const data = d.data || {};
      if (data.roomId === state.currentRoomId) {
        state.messages.length = 0; const list = $('#msgList'); if (list) list.replaceChildren(); const empty = $('#emptyState'); if (empty) empty.hidden = false;
        const es = state.msgEls; if (es && es.clear) es.clear();
      }
      toast((data.by || '房管') + ' 清理了房间消息', 'warn');
      if (panel && !panel.hidden && panel.dataset.tab === 'room') renderRoomTab();
    } else if (d.type === 'room:mod') {
      const data = d.data || {};
      if (data.action === 'mute' && data.userId === (state.me && state.me.id)) toast('你已被房管禁言 ' + data.minutes + ' 分钟', 'warn');
      else if (data.action === 'mute') toast(data.name + ' 被房管禁言', 'warn');
    }
  });

  /* ---------- 自动免打扰时段 ---------- */
  const AQ_KEY = 'xy_quiet_auto_v1';
  function loadAQ() { try { return JSON.parse(store.get(AQ_KEY, '{}')) || {}; } catch { return {}; } }
  function saveAQ(v) { store.set(AQ_KEY, JSON.stringify(v)); }
  function aqInject() {
    const card = $('#quietToggle') && $('#quietToggle').closest('.nav-switch-card');
    if (!card || $('#v35AutoQuiet')) return;
    const box = el('div', 'v35-aq'); box.innerHTML = '<label class="v35-aq-row"><input type="checkbox" id="v35AutoQuiet"><span>自动免打扰时段</span></label><div class="v35-aq-times"><input type="time" id="v35AqStart" value="23:00"><span>至</span><input type="time" id="v35AqEnd" value="07:00"></div><p class="v35-tip">到点自动开启夜间静音，结束后自动关闭（手动开关优先）</p>';
    card.appendChild(box);
    const cfg = loadAQ();
    $('#v35AutoQuiet').checked = !!cfg.enabled; if (cfg.start) $('#v35AqStart').value = cfg.start; if (cfg.end) $('#v35AqEnd').value = cfg.end;
    const save = () => saveAQ({ enabled: $('#v35AutoQuiet').checked, start: $('#v35AqStart').value || '23:00', end: $('#v35AqEnd').value || '07:00' });
    ['#v35AutoQuiet', '#v35AqStart', '#v35AqEnd'].forEach((s) => $(s).addEventListener('change', () => { save(); autoQuietTick(true); }));
  }
  function inQuietRange(start, end) {
    const now = new Date(); const cur = now.getHours() * 60 + now.getMinutes();
    const parse = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
    const s = parse(start), e = parse(end);
    return s === e ? false : (s < e ? (cur >= s && cur < e) : (cur >= s || cur < e));
  }
  let quietAutoBusy = false;
  function autoQuietTick(force) {
    const cfg = loadAQ(); if (!cfg.enabled) return;
    const want = inQuietRange(cfg.start, cfg.end);
    const now = Date.now(); let meta = {}; try { meta = JSON.parse(store.get('xy_quiet_auto_meta', '{}')) || {}; } catch {}
    if (meta.manualUntil && meta.manualUntil > now) return;
    if (!!state.quiet === want) { if (force) {} return; }
    const cb = $('#quietToggle'); if (!cb) return;
    quietAutoBusy = true; cb.checked = want; cb.dispatchEvent(new Event('change')); quietAutoBusy = false;
    toast(want ? '已进入自动免打扰时段' : '自动免打扰时段结束');
  }
  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'quietToggle' && !quietAutoBusy) { store.set('xy_quiet_auto_meta', JSON.stringify({ manualUntil: Date.now() + 30 * 60000 })); }
  }, true);
  setInterval(() => { try { autoQuietTick(); } catch {} }, 30000);
  window.addEventListener('xy:view', () => { try { aqInject(); autoQuietTick(); } catch {} });

  /* ---------- 离线缓存：保存最近房间与消息，断网时至少能看最近内容 ---------- */
  let cacheTimer = 0;
  function saveOfflineCache() {
    if (!state.me) return;
    try {
      const uid = state.me.id; const key = 'xy_offline_cache_' + uid;
      const data = { ts: Date.now(), rooms: (state.rooms || []).map((r) => ({ id: r.id, name: r.name, topic: r.topic, announcement: r.announcement || '', last: r.last || null })), currentRoomId: state.currentRoomId || '', messages: (state.messages || []).slice(-60).map((m) => ({ id: m.id, roomId: m.roomId, userId: m.userId, name: m.name, text: String(m.text || '').slice(0, 300), ts: m.ts, kind: m.kind || 'text', replyTo: m.replyTo || null })) };
      store.set(key, JSON.stringify(data));
    } catch {}
  }
  window.addEventListener('xy:sse', () => { clearTimeout(cacheTimer); cacheTimer = setTimeout(saveOfflineCache, 1500); });
  window.addEventListener('beforeunload', saveOfflineCache);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveOfflineCache(); });

  // 启动时挂接公告与自动免打扰
  setTimeout(() => { try { ensureAnnBanner(); refreshAnnBanner(); aqInject(); autoQuietTick(); } catch {} }, 600);
  window.addEventListener('xy:view', () => { try { if (state.view === 'chat') refreshAnnBanner(); } catch {} });
})();
