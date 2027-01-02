/* ================= 昕屿 v3.4.0 · 9 项特色功能 ================= */
(() => {
  'use strict';
  const A = window.xyApp;
  if (!A) return;
  const { state, api, toast } = A;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let currentRoomId = state.currentRoomId || 'lobby';

  /* ---------------- 通用弹层 ---------------- */
  const modal = $('#v34Modal'), modalTitle = $('#v34ModalTitle'), modalSub = $('#v34ModalSub'), modalBody = $('#v34ModalBody');
  let whisperTimer = 0;
  function clearWhisperTimer() { if (whisperTimer) { clearInterval(whisperTimer); whisperTimer = 0; } }
  function openModal(title, sub, html) {
    clearWhisperTimer();
    modalTitle.textContent = title || '';
    modalSub.textContent = sub || '';
    modalSub.hidden = !sub;
    modalBody.innerHTML = html || '';
    modal.hidden = false;
    modalBody.scrollTop = 0;
  }
  function closeModal() {
    if (!modal) return;
    clearWhisperTimer();
    modal.hidden = true;
    modalBody.innerHTML = '';
    currentModalMode = '';
  }
  // v4.6.19（V4-22）：触屏手机打开输入弹层时不自动聚焦，避免键盘突然遮住内容；
  // 桌面鼠标保留打开即输入，手机点一下输入框仍会正常聚焦。
  function focusComposeOnOpen(el) {
    if (!el) return;
    try { if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) el.focus({ preventScroll: true }); } catch {}
  }
  let currentModalMode = '';
  $('#v34ModalClose')?.addEventListener('click', closeModal);
  modal?.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modal && !modal.hidden) closeModal(); });

  /* ---------------- 1. 情绪潮汐 ---------------- */
  let moodData = null, moodLast = 0, moodBusy = false;
  const MOODS = [
    { key: 'sunny', label: '晴', emoji: '☀️' },
    { key: 'cloudy', label: '多云', emoji: '⛅' },
    { key: 'rain', label: '小雨', emoji: '🌧️' },
    { key: 'storm', label: '风暴', emoji: '⛈️' },
  ];
  function initMoodDom() {
    const box = $('#moodTideCard'); if (!box || box.dataset.ready) return;
    box.innerHTML = `<span class="mood-tide-title">今日情绪潮汐 <b>匿名 · 每人一票</b></span>
      <div class="mood-options">${MOODS.map((m) => `<button type="button" class="mood-btn" data-mood="${m.key}" aria-pressed="false">${m.emoji} ${m.label}</button>`).join('')}</div>
      <span class="mood-sum" id="moodSum"></span>
      <div class="mood-bars" aria-hidden="true">${MOODS.map((m) => `<i class="m-${m.key}" data-mbar="${m.key}"></i>`).join('')}</div>`;
    box.dataset.ready = '1';
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mood]'); if (!b) return;
      voteMood(b.dataset.mood);
    });
  }
  function renderMood() {
    const box = $('#moodTideCard'); if (!box) return;
    box.hidden = state.view !== 'chat' || !moodData;
    if (!moodData) return;
    initMoodDom();
    const total = Math.max(0, moodData.total || 0);
    const counts = moodData.counts || {};
    box.querySelectorAll('[data-mood]').forEach((b) => {
      const on = moodData.myMood === b.dataset.mood;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.disabled = moodBusy;
    });
    const sum = $('#moodSum', box);
    if (sum) sum.textContent = total ? `${total} 位岛民投过票` : '还没人投，做第一个吧';
    MOODS.forEach((m) => {
      const c = Math.max(0, counts[m.key] || 0);
      const el = box.querySelector(`[data-mbar="${m.key}"]`);
      if (el) el.style.width = total && c ? Math.max(5, Math.round(c / total * 100)) + '%' : '0%';
      const btn = box.querySelector(`[data-mood="${m.key}"]`);
      if (btn) btn.title = `${m.label} · ${c} 人`;
    });
  }
  async function loadMood(force) {
    if (!state.me) return;
    if (!force && Date.now() - moodLast < 25000 && moodData) { renderMood(); return; }
    try {
      const d = await api('/api/mood/today');
      moodData = d; moodLast = Date.now(); renderMood();
    } catch { /* 静默失败，不影响聊天 */ }
  }
  async function voteMood(mood) {
    if (moodBusy) return;
    if (moodData && moodData.myMood === mood) return;
    moodBusy = true; renderMood();
    try {
      const d = await api('/api/mood', { method: 'POST', body: { mood } });
      moodData = { ...moodData, ...d }; moodLast = Date.now();
      toast('今天的海风记下了你的心情');
    } catch (e) { toast(e.message || '投票失败，稍后再试'); }
    finally { moodBusy = false; renderMood(); }
  }

  /* ---------------- 2. 海风提问卡 ---------------- */
  let cardData = null, cardRoomId = '', cardReq = 0, cardBusy = false;
  async function loadDailyCard(roomId) {
    if (!state.me || !roomId) return;
    const req = ++cardReq;
    try {
      const d = await api('/api/rooms/' + encodeURIComponent(roomId) + '/card');
      if (req !== cardReq || roomId !== currentRoomId) return;
      cardData = d; cardRoomId = roomId; renderDailyCard();
    } catch { if (req === cardReq) { cardData = null; renderDailyCard(); } }
  }
  function renderDailyCard() {
    const box = $('#dailyCard'); if (!box) return;
    const show = state.view === 'chat' && cardData && cardRoomId === currentRoomId;
    box.hidden = !show;
    if (!show) return;
    const d = cardData;
    box.innerHTML = `<span class="daily-mark" aria-hidden="true">🫧</span>
      <div class="daily-main"><b>海风提问卡 · 今日房间问题</b><p>${esc(d.question || '')}</p></div>
      <button type="button" class="daily-btn ${d.answered ? 'done' : ''}" data-card-open>${d.answered ? `看 ${Number(d.total) || 0} 个回答` : '答一题'}</button>
      ${d.answered && Array.isArray(d.answers) && d.answers.length ? `<div class="daily-answers">${d.answers.slice(-3).map((a) => `<div class="daily-answer"><b>${esc(a.name || '岛民')}${a.mine ? '（你）' : ''}</b><span>${esc(a.text || '')}</span></div>`).join('')}</div>` : ''}`;
    box.querySelector('[data-card-open]')?.addEventListener('click', openDailyCardModal);
  }
  function openDailyCardModal() {
    if (!cardData) return;
    const d = cardData;
    if (!d.answered) {
      openModal('海风提问卡', '今天的房间问题 · 匿名回答后会揭晓名字', `<div class="whisper-preview"><b>今日问题</b>${esc(d.question)}</div>
        <div class="v34-field"><span>你的回答（最多 200 字）</span><textarea id="v34CardInput" maxlength="200" rows="4" placeholder="写一句真实的回答…"></textarea></div>
        <div class="v34-row" style="justify-content:flex-end"><button type="button" class="v34-btn" id="v34CardSubmit">把回答交给海风</button></div>
        <p class="v34-hint">同一个问题每天只能回答一次，提交后就能看到其他人的回答。</p>`);
      const inp = $('#v34CardInput'); const btn = $('#v34CardSubmit');
      focusComposeOnOpen(inp);
      btn?.addEventListener('click', async () => {
        if (cardBusy) return;
        const text = (inp?.value || '').trim(); if (!text) { toast('先写一句回答吧'); inp?.focus(); return; }
        cardBusy = true; btn.disabled = true; btn.textContent = '正在交给海风…';
        try {
          const nd = await api('/api/rooms/' + encodeURIComponent(cardRoomId) + '/card', { method: 'POST', body: { text } });
          cardData = nd; renderDailyCard(); toast('回答已交给海风，看看大家怎么说');
          setTimeout(openDailyCardModal, 120);
        } catch (e) { toast(e.message || '提交失败'); btn.disabled = false; btn.textContent = '把回答交给海风'; }
        finally { cardBusy = false; }
      });
    } else {
      const answers = Array.isArray(d.answers) ? d.answers : [];
      openModal('今天的回答', '海风提问卡 · ' + (answers.length || 0) + ' 位岛民回答', `<div class="whisper-preview"><b>今日问题</b>${esc(d.question)}</div>
        ${answers.length ? `<div class="mem-list">${answers.map((a) => `<div class="mem-item"><span class="mem-ico">${a.mine ? '🫧' : '💬'}</span><div class="mem-main"><b>${esc(a.name || '岛民')}${a.mine ? '（你）' : ''}</b><p>${esc(a.text || '')}</p></div></div>`).join('')}</div>` : '<div class="v34-empty"><b>🌬️</b>还没有人回答，晚点再来看看</div>'}`);
    }
  }

  /* ---------------- 3. 悄悄话纸条 ---------------- */
  function openWhisperCompose(m) {
    if (!m || m.self || !m.userId) { toast('只能给房间里的其他人传纸条'); return; }
    const preview = m.kind === 'image' || (Array.isArray(m.images) && m.images.length) ? '（对方发了一张图片）' : (m.kind === 'voice' || m.kind === 'audio' ? '（对方发了一条语音）' : (m.text || '').slice(0, 100));
    openModal('悄悄话纸条', '只给 ' + (m.name || '对方') + ' 看 · 60 秒后自动消失', `<div class="whisper-preview"><b>${esc(m.name || '岛民')} 在房间里说</b>${esc(preview || '（一条消息）')}</div>
      <div class="v34-field"><span>写一张只给 TA 的纸条（最多 200 字）</span><textarea id="v34WhisperInput" maxlength="200" rows="3" placeholder="悄悄说一句，只有对方能看到…"></textarea></div>
      <div class="whisper-modal-actions"><button type="button" class="v34-btn ghost" id="v34WhisperCancel">算了</button><button type="button" class="v34-btn" id="v34WhisperSend">递纸条</button></div>
      <p class="v34-hint">纸条不会存进聊天记录，对方读完 60 秒后销毁；对方不在线时递不出去。</p>`);
    const inp = $('#v34WhisperInput'); focusComposeOnOpen(inp);
    $('#v34WhisperCancel')?.addEventListener('click', closeModal);
    $('#v34WhisperSend')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget; const text = (inp?.value || '').trim();
      if (!text) { toast('先写一句悄悄话吧'); inp?.focus(); return; }
      btn.disabled = true; btn.textContent = '正在递…';
      try {
        await api('/api/rooms/' + encodeURIComponent(currentRoomId) + '/whisper', { method: 'POST', body: { toUserId: m.userId, text } });
        closeModal(); toast('纸条已经悄悄递过去了，60 秒后消失');
      } catch (err) { toast(err.message || '纸条没递出去'); btn.disabled = false; btn.textContent = '递纸条'; }
    });
  }
  window.xyOpenWhisper = openWhisperCompose;

  function openWhisperReceived(item) {
    if (!item) return;
    currentModalMode = 'whisper';
    const exp = Number(item.expiresAt) || (Date.now() + 60000);
    openModal('收到一张悄悄话纸条', (item.fromName || '一位岛民') + ' · 来自「' + (item.roomName || '房间') + '」', `<div class="whisper-received"><b>💌 ${esc(item.fromName || '岛民')} 悄悄说</b><p>${esc(item.text || '')}</p><small id="v34WhisperLeft"></small></div>
      <div class="whisper-modal-actions"><button type="button" class="v34-btn ghost" id="v34WhisperOk">收好了</button></div>
      <p class="v34-hint">纸条只保存在你眼前，60 秒后自动销毁，不会进入聊天记录。</p>`);
    currentModalMode = 'whisper';
    const left = $('#v34WhisperLeft');
    const tick = () => {
      const sec = Math.max(0, Math.ceil((exp - Date.now()) / 1000));
      if (left) left.textContent = `还剩 ${sec} 秒自动销毁`;
      if (sec <= 0) { clearWhisperTimer(); whisperTimer = 0; if (currentModalMode === 'whisper' && !modal.hidden) closeModal(); }
    };
    $('#v34WhisperOk')?.addEventListener('click', closeModal);
    clearWhisperTimer(); tick(); whisperTimer = setInterval(tick, 1000);
  }

  /* ---------------- 4. 房间回忆墙 ---------------- */
  let memRoomId = '', memBusy = false;
  window.xyAddMemory = async (m) => {
    if (!m || !m.id) return;
    if (memBusy) return; memBusy = true;
    try {
      const d = await api('/api/rooms/' + encodeURIComponent(currentRoomId) + '/memories', { method: 'POST', body: { messageId: m.id } });
      if (d.duplicate) toast('这条已经在回忆墙里啦');
      else { toast('已收进房间回忆墙'); renderStrip(); }
    } catch (e) { toast(e.message || '收藏失败'); }
    finally { memBusy = false; }
  };
  async function openMemoryWall(roomId) {
    if (!roomId) return;
    memRoomId = roomId; currentModalMode = 'memory';
    openModal('房间回忆墙', '把舍不得删的瞬间留在房间里', '<div class="v34-empty"><b>🖼️</b>正在翻回忆墙…</div>');
    currentModalMode = 'memory';
    await refreshMemoryWall();
  }
  async function refreshMemoryWall() {
    if (currentModalMode !== 'memory' || !memRoomId) return;
    const rid = memRoomId;
    try {
      const d = await api('/api/rooms/' + encodeURIComponent(rid) + '/memories');
      if (currentModalMode !== 'memory' || memRoomId !== rid) return;
      const list = Array.isArray(d.memories) ? d.memories : [];
      const room = state.rooms.find((x) => x.id === rid);
      const me = state.me || {};
      const canDel = (mem) => me.role === 'admin' || (room && room.createdBy === me.id) || mem.addedBy === me.id;
      modalBody.innerHTML = `<p class="v34-hint" style="margin:0 0 10px">在聊天消息下面点「回忆」就能把那一刻收进来，最多 30 条。</p>
        ${list.length ? `<div class="mem-list">${list.slice().reverse().map((mem) => {
          const img = Array.isArray(mem.images) && mem.images[0] ? String(mem.images[0]) : (mem.kind === 'image' && typeof mem.media === 'string' ? mem.media : '');
          const text = mem.text || (mem.kind === 'image' || img ? '（一张图片）' : '（一条消息）');
          return `<div class="mem-item" data-mem-id="${esc(mem.id)}"><span class="mem-ico">${img ? '🖼️' : '💬'}</span><div class="mem-main"><b>${esc(mem.authorName || '岛民')} · ${esc(mem.addedByName || '')} 收进回忆</b><p>${esc(text)}</p>${img && /^(https?:|data:blob:|\/)/.test(img) ? `<img src="${esc(img)}" alt="回忆图片" loading="lazy" decoding="async">` : ''}<small>${fmtTime(mem.ts)}</small></div>${canDel(mem) ? `<button type="button" class="letter-del" data-mem-del="${esc(mem.id)}" aria-label="移除这条回忆">×</button>` : ''}</div>`;
        }).join('')}</div>` : '<div class="v34-empty"><b>🫧</b>回忆墙还空着<br>去聊天里给喜欢的消息点「回忆」吧</div>'}`;
      modalBody.querySelectorAll('[data-mem-del]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        try { await api('/api/rooms/' + encodeURIComponent(rid) + '/memories/' + encodeURIComponent(b.dataset.memDel), { method: 'DELETE' }); toast('已从回忆墙移除'); await refreshMemoryWall(); }
        catch (e) { toast(e.message || '移除失败'); b.disabled = false; }
      }));
    } catch (e) { modalBody.innerHTML = `<div class="v34-empty"><b>🌊</b>${esc(e.message || '回忆墙加载失败')}</div>`; }
  }
  $('#btnMemoryWall')?.addEventListener('click', () => openMemoryWall(currentRoomId));

  /* ---------------- 5. 时光邮筒 ---------------- */
  let lettersTab = 'self', lettersData = [], lettersBusy = false;
  function fmtTime(ts) {
    const d = new Date(Number(ts) || Date.now()); const now = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    return (sameDay ? '今天 ' : `${d.getMonth() + 1}月${d.getDate()}日 `) + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fmtDate(ts) { const d = new Date(Number(ts) || Date.now()); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`; }
  async function openLetters() {
    currentModalMode = 'letters'; lettersTab = 'self';
    openModal('时光邮筒', '写给未来的自己，或一位好友', '<div class="v34-empty"><b>📮</b>正在打开邮筒…</div>');
    currentModalMode = 'letters';
    renderLettersShell(); await loadLetters();
  }
  function renderLettersShell() {
    const friends = Array.isArray(state.friends) ? state.friends : [];
    modalBody.innerHTML = `<div class="v34-pill-tabs" id="letterTabs"><button type="button" data-ltab="self" class="${lettersTab === 'self' ? 'is-active' : ''}">写给未来的自己</button><button type="button" data-ltab="friend" class="${lettersTab === 'friend' ? 'is-active' : ''}">写给好友</button></div>
      <div class="v34-field" id="letterFriendField" ${lettersTab === 'friend' ? '' : 'hidden'}><span>寄给哪位好友</span><select id="letterFriend">${friends.length ? friends.map((f) => `<option value="${esc(f.id)}">${esc(f.nickname || f.name || '好友')}</option>`).join('') : '<option value="">还没有好友，先去加一个吧</option>'}</select></div>
      <div class="v34-field"><span>这封信什么时候寄出</span><select id="letterDays"><option value="1">1 天后</option><option value="7" selected>7 天后</option><option value="30">30 天后</option><option value="365">365 天后</option></select></div>
      <div class="v34-field"><span>写点什么（最多 800 字，到期后收信人会收到通知）</span><textarea id="letterText" maxlength="800" rows="5" placeholder="嘿，未来的你，现在过得好吗？"></textarea></div>
      <div class="v34-row"><button type="button" class="v34-btn" id="letterSend">封好，投进邮筒</button><span class="v34-hint" id="letterTip" style="margin:0">时间到了才会拆开</span></div>
      <div style="margin:16px 0 8px;display:flex;align-items:center;justify-content:space-between"><b style="font-size:12px;color:var(--v34-ink)">我的信件</b><button type="button" class="v34-btn ghost" id="letterRefresh" style="min-height:30px;padding:6px 11px;font-size:11px">刷新</button></div>
      <div class="letter-list" id="letterList"><div class="v34-empty"><b>✉️</b>正在翻信件…</div></div>`;
    const tabs = $('#letterTabs');
    tabs?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ltab]'); if (!b) return;
      lettersTab = b.dataset.ltab;
      tabs.querySelectorAll('button').forEach((x) => x.classList.toggle('is-active', x === b));
      const ff = $('#letterFriendField'); if (ff) ff.hidden = lettersTab !== 'friend';
    });
    $('#letterRefresh')?.addEventListener('click', loadLetters);
    $('#letterSend')?.addEventListener('click', sendLetter);
  }
  async function loadLetters() {
    const box = $('#letterList'); if (!box) return;
    try {
      const d = await api('/api/letters');
      lettersData = Array.isArray(d.letters) ? d.letters : [];
      renderLetters();
    } catch (e) { if (box) box.innerHTML = `<div class="v34-empty"><b>🌊</b>${esc(e.message || '信件加载失败')}</div>`; }
  }
  function renderLetters() {
    const box = $('#letterList'); if (!box) return;
    if (!lettersData.length) { box.innerHTML = '<div class="v34-empty"><b>✉️</b>邮筒里还没有信<br>写一封给未来的自己吧</div>'; return; }
    box.innerHTML = lettersData.map((L) => {
      const leftDays = Math.max(0, Math.ceil((Number(L.leftMs) || 0) / 86400000));
      const status = L.delivered ? '已寄达' : (L.locked ? '还没到拆信时间' : `还有 ${leftDays} 天寄出`);
      const icon = L.delivered ? '💌' : (L.locked ? '🔒' : '✉️');
      const title = L.self ? (L.mine ? '写给未来的自己' : '未来的你寄来的') : (L.mine ? `寄给 ${esc(L.toName || '好友')}` : `${esc(L.fromName || '好友')} 寄来的信`);
      return `<div class="letter-item ${L.locked ? 'is-locked' : ''}"><span class="letter-ico">${icon}</span><div class="letter-main"><b>${title}<span class="letter-tag ${L.delivered ? 'is-ready' : ''}">${L.locked ? status : (L.delivered ? '已寄达' : `将于 ${fmtDate(L.deliverAt)} 寄达`)}</span></b><p>${L.locked ? '这是一封还没到时间的信，到期后会自动解锁。' : esc(L.text || '')}</p><small>${L.delivered ? '寄达于 ' + fmtTime(L.deliveredAt || L.deliverAt) : '寄出时间：' + fmtDate(L.deliverAt)}${!L.locked && !L.delivered ? ' · 还有 ' + leftDays + ' 天' : ''}</small></div></div>`;
    }).join('');
  }
  async function sendLetter() {
    if (lettersBusy) return;
    const text = ($('#letterText')?.value || '').trim();
    if (!text) { toast('信里还没写内容呢'); $('#letterText')?.focus(); return; }
    const self = lettersTab === 'self';
    const friendId = $('#letterFriend')?.value || '';
    if (!self && !friendId) { toast('还没有好友可以寄信，先去认识一位岛民吧'); return; }
    const days = Number($('#letterDays')?.value || 7);
    const btn = $('#letterSend'); if (btn) { btn.disabled = true; btn.textContent = '正在封口…'; }
    lettersBusy = true;
    try {
      await api('/api/letters', { method: 'POST', body: { toSelf: self, toUserId: self ? undefined : friendId, days, text } });
      const inp = $('#letterText'); if (inp) inp.value = '';
      toast(self ? '信已经投进时光邮筒，未来的你会收到' : '信已经寄出，到期后好友会收到通知');
      await loadLetters();
    } catch (e) { toast(e.message || '寄信失败'); }
    finally { lettersBusy = false; if (btn) { btn.disabled = false; btn.textContent = '封好，投进邮筒'; } }
  }
  $('#btnLettersSide')?.addEventListener('click', openLetters);

  /* ---------------- 6. 夜航灯塔 ---------------- */
  let nightState = null;
  async function loadNight(force) {
    if (!state.me) return;
    if (!force && nightState && Date.now() - (nightState._at || 0) < 45000) { renderNight(); return; }
    try {
      const d = await api('/api/night/lighthouse');
      d._at = Date.now(); nightState = d; renderNight();
    } catch { nightState = null; renderNight(); }
  }
  function renderNight() {
    const box = $('#nightLighthouseCard'); if (!box) return;
    const on = state.view === 'chat' && nightState && nightState.active;
    box.hidden = !on;
    if (!on) return;
    const s = nightState;
    const text = !s.paired ? '海面还没有别的灯塔亮起，等一会儿再来看看' : (s.received ? `收到一句匿名晚安：「${String(s.received.text || '').slice(0, 26)}${String(s.received.text || '').length > 26 ? '…' : ''}」` : (s.sent ? '今晚的晚安已经寄出，等对方的灯塔回应' : '灯塔亮着，和一位匿名岛民互道一句晚安吧'));
    box.innerHTML = `<span class="night-ico" aria-hidden="true">🌙</span><div class="night-main"><b>夜航灯塔 · 23:00–05:00</b><p>${esc(text)}</p></div><button type="button" id="v34NightBtn">${s.sent ? '看看灯塔' : (s.paired ? '写一句晚安' : '再等等')}</button>`;
    $('#v34NightBtn', box)?.addEventListener('click', () => { if (nightState && nightState.paired) openNightModal(); else { loadNight(true); } });
  }
  function openNightModal() {
    if (!nightState || !nightState.paired) return;
    const s = nightState;
    openModal('夜航灯塔', '匿名互道晚安 · 只亮今晚', `${s.received ? `<div class="whisper-received"><b>🌙 对方从另一座灯塔传来</b><p>${esc(s.received.text || '')}</p><small>${fmtTime(s.received.ts)}</small></div>` : ''}
      ${s.sent ? '<div class="v34-empty"><b>🕯️</b>今晚的晚安已经寄出啦<br>明天夜里灯塔会再次亮起</div>' : `<div class="v34-field"><span>写一句晚安（最多 80 字，匿名寄给对方）</span><textarea id="nightText" maxlength="80" rows="3" placeholder="今天辛苦了，晚安，做个好梦。"></textarea></div><div class="v34-row" style="justify-content:flex-end"><button type="button" class="v34-btn" id="nightSend">让灯塔寄出去</button></div>`}
      <p class="v34-hint">灯塔只在每晚 23:00–05:00 点亮；双方身份保持匿名，消息 24 小时后随潮水消失。</p>`);
    $('#nightSend')?.addEventListener('click', async (e) => {
      const text = ($('#nightText')?.value || '').trim(); if (!text) { toast('写一句晚安再寄吧'); $('#nightText')?.focus(); return; }
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = '灯塔正在发光…';
      try {
        const d = await api('/api/night/lighthouse', { method: 'POST', body: { text } });
        nightState = { ...nightState, ...d, active: true, _at: Date.now() }; renderNight(); closeModal(); toast('晚安已经顺着灯塔的光寄出去了');
      } catch (err) { toast(err.message || '寄出失败'); btn.disabled = false; btn.textContent = '让灯塔寄出去'; }
    });
  }

  /* ---------------- 7. 房间海面音景（Web Audio 本地合成） ---------------- */
  const AMB_LABELS = { wave: '海浪', rain: '小雨', fire: '篝火', cafe: '咖啡馆' };
  const AMB_ICONS = { wave: '🌊', rain: '🌧️', fire: '🔥', cafe: '☕' };
  const Amb = {
    ctx: null, master: null, nodes: [], type: '', crackleTimer: 0, vol: (() => { try { return Number(localStorage.getItem('xy_ambient_vol') || 45); } catch { return 45; } })(),
    ensure() {
      if (this.ctx) return this.ctx;
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) throw new Error('当前浏览器不支持音景合成');
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.vol / 100 * 0.55;
      this.master.connect(this.ctx.destination);
      return this.ctx;
    },
    noiseBuffer() {
      const ctx = this.ctx; const len = ctx.sampleRate * 3; const buf = ctx.createBuffer(1, len, ctx.sampleRate); const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; data[i] = w * 0.7 + last * 1.6; }
      return buf;
    },
    source() { const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuffer(); s.loop = true; return s; },
    addNoise(filterType, freq, q, gainVal, lfoRate, lfoDepth) {
      const ctx = this.ctx; const src = this.source(); const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q || 0.7;
      const g = ctx.createGain(); g.gain.value = gainVal;
      src.connect(f); f.connect(g); g.connect(this.master); src.start(); this.nodes.push(src, f, g);
      if (lfoRate) {
        const lfo = ctx.createOscillator(); const lg = ctx.createGain(); lfo.frequency.value = lfoRate; lg.gain.value = lfoDepth || gainVal * 0.5;
        lfo.connect(lg); lg.connect(g.gain); lfo.start(); this.nodes.push(lfo, lg);
      }
    },
    stopAll() {
      if (this.crackleTimer) { clearInterval(this.crackleTimer); this.crackleTimer = 0; }
      for (const n of this.nodes) { try { if (n.stop) n.stop(); } catch {} try { n.disconnect(); } catch {} }
      this.nodes = []; this.type = '';
    },
    set(type) {
      if (!type) { this.stopAll(); return; }
      const ctx = this.ensure(); if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      this.stopAll(); this.type = type; this.master.gain.value = this.vol / 100 * 0.55;
      if (type === 'wave') {
        this.addNoise('lowpass', 520, 0.6, 0.16, 0.11, 0.085);
        this.addNoise('highpass', 1600, 0.5, 0.028, 0.11, 0.012);
      } else if (type === 'rain') {
        this.addNoise('highpass', 1400, 0.5, 0.075, 0.25, 0.012);
        this.addNoise('bandpass', 4200, 0.8, 0.04);
        this.addNoise('lowpass', 320, 0.5, 0.035, 0.18, 0.01);
      } else if (type === 'fire') {
        this.addNoise('lowpass', 420, 0.6, 0.12, 0.7, 0.03);
        this.addNoise('bandpass', 1100, 0.9, 0.025, 0.5, 0.01);
        this.crackleTimer = setInterval(() => {
          try {
            if (!this.ctx || this.type !== 'fire') return;
            if (Math.random() > 0.45) return;
            const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuffer();
            const f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1800 + Math.random() * 1600;
            const g = this.ctx.createGain(); const t = this.ctx.currentTime;
            g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07 + Math.random() * 0.05, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05 + Math.random() * 0.05);
            src.connect(f); f.connect(g); g.connect(this.master); src.start(t); src.stop(t + 0.14);
          } catch {}
        }, 180);
      } else if (type === 'cafe') {
        this.addNoise('bandpass', 850, 0.55, 0.05, 0.28, 0.018);
        this.addNoise('bandpass', 320, 0.7, 0.028, 0.17, 0.01);
        this.addNoise('lowpass', 180, 0.5, 0.018);
      }
    },
    setVol(v) {
      this.vol = Math.max(0, Math.min(100, Number(v) || 0));
      try { localStorage.setItem('xy_ambient_vol', String(this.vol)); } catch {}
      if (this.master) this.master.gain.value = this.vol / 100 * 0.55;
    },
  };
  let localAmbientType = '';
  function openAmbient() {
    const panel = $('#ambientPanel'); if (!panel) return;
    panel.hidden = false;
    const volInput = $('#ambientVol'); const volText = $('#ambientVolText');
    if (volInput) volInput.value = String(Amb.vol);
    if (volText) volText.textContent = Amb.vol + '%';
    renderAmbientPanel();
  }
  function closeAmbient() { const panel = $('#ambientPanel'); if (panel) panel.hidden = true; }
  function renderAmbientPanel() {
    const panel = $('#ambientPanel'); if (!panel) return;
    const room = state.rooms.find((x) => x.id === currentRoomId);
    const shared = room && room.ambient && room.ambient.type ? room.ambient : null;
    const activeType = localAmbientType || (shared ? shared.type : '');
    panel.querySelectorAll('[data-amb]').forEach((b) => b.classList.toggle('is-active', b.dataset.amb === activeType));
    const status = $('#ambientStatus');
    if (status) {
      if (localAmbientType) status.textContent = `正在播放：${AMB_ICONS[localAmbientType]} ${AMB_LABELS[localAmbientType]}（也同步给了房间）`;
      else if (shared) status.textContent = `房间里正在放 ${AMB_ICONS[shared.type]} ${AMB_LABELS[shared.type]}（${shared.name || '岛民'} 开启，本地未播放）`;
      else status.textContent = '未开启';
    }
    const stop = $('#ambientStop'); if (stop) stop.disabled = !localAmbientType;
  }
  async function applyAmbient(type) {
    const next = localAmbientType === type ? '' : type;
    try { if (next) { Amb.set(next); } else { Amb.stopAll(); } }
    catch (e) { toast(e.message || '音景开启失败'); return; }
    localAmbientType = next;
    renderAmbientPanel(); renderStrip();
    try {
      await api('/api/rooms/' + encodeURIComponent(currentRoomId) + '/ambient', { method: 'POST', body: { type: next } });
      const r = state.rooms.find((x) => x.id === currentRoomId);
      if (r) r.ambient = next ? { type: next, name: (state.me && (state.me.nickname || state.me.username)) || '你' } : null;
      renderStrip();
    } catch { /* 本地音景仍可继续播放 */ }
    if (next) toast('已开启 ' + AMB_ICONS[next] + ' ' + AMB_LABELS[next] + '，可和其他音景叠加在房间背景里'); else toast('海面音景已停止');
  }
  $('#btnAmbient')?.addEventListener('click', openAmbient);
  $('#ambientClose')?.addEventListener('click', closeAmbient);
  $('#ambientPanel')?.addEventListener('click', (e) => { if (e.target.id === 'ambientPanel') closeAmbient(); });
  $('#ambientChips')?.addEventListener('click', (e) => { const b = e.target.closest('[data-amb]'); if (b) applyAmbient(b.dataset.amb); });
  $('#ambientStop')?.addEventListener('click', () => { if (localAmbientType) applyAmbient(localAmbientType); });
  $('#ambientVol')?.addEventListener('input', (e) => {
    const v = Number(e.target.value) || 0; Amb.setVol(v);
    const vt = $('#ambientVolText'); if (vt) vt.textContent = v + '%';
  });
  $('#ambientTag')?.addEventListener('click', (e) => { if (e.target.closest('button')) openAmbient(); });

  /* ---------------- 8. 岛屿地图大厅 ---------------- */
  const islandOverlay = $('#islandOverlay'), islandStage = $('#islandStage');
  const SVGNS = 'http://www.w3.org/2000/svg';
  const FEATURES = [
    { id: 'listen', kind: 'feature', name: '一起听', sub: '同步听歌', emoji: '🎧', x: 64, y: 96, r: 36 },
    { id: 'voice', kind: 'feature', name: '语音厅', sub: '开麦聊天', emoji: '🎙️', x: 180, y: 78, r: 40 },
    { id: 'bottle', kind: 'feature', name: '漂流瓶', sub: '去海边看看', emoji: '🍾', x: 300, y: 232, r: 38 },
    { id: 'game', kind: 'feature', name: '游戏厅', sub: '联机小游戏', emoji: '🎲', x: 180, y: 378, r: 36 },
  ];
  const ROOM_SLOTS = {
    lobby: { x: 180, y: 230, r: 76, emoji: '🏝️' },
    tech: { x: 58, y: 232, r: 34, emoji: '💻' },
    share: { x: 296, y: 96, r: 34, emoji: '📮' },
    chill: { x: 68, y: 366, r: 36, emoji: '🐟' },
  };
  function extraSlot(i) { const col = i % 3; const row = Math.floor(i / 3); return { x: [60, 180, 300][col], y: 462 + row * 104, r: 30 }; }
  let islandBuiltIds = '', islandNodes = new Map(), islandBuilt = false, islandSig = '';
  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVGNS, tag);
    if (attrs) for (const k in attrs) if (attrs[k] != null) el.setAttribute(k, attrs[k]);
    return el;
  }
  function slotsForRooms() {
    const rooms = state.rooms || []; const map = new Map(); let extra = 0;
    rooms.forEach((room) => {
      const fixed = ROOM_SLOTS[room.id];
      const emoji = fixed ? fixed.emoji : '🏠';
      const pos = fixed || extraSlot(extra++);
      map.set(room.id, { ...pos, emoji, room });
    });
    return map;
  }
  function buildIslandMap() {
    if (!islandStage) return;
    const rooms = state.rooms || [];
    const roomSlots = slotsForRooms();
    const extraCount = [...roomSlots.values()].filter((x) => !ROOM_SLOTS[x.room.id]).length;
    const extraRows = Math.ceil(extraCount / 3);
    const viewH = extraRows ? 530 + Math.max(0, extraRows - 1) * 104 : 480;
    islandNodes = new Map();
    islandStage.innerHTML = '';
    const svg = svgEl('svg', { class: 'island-svg', viewBox: `0 0 360 ${viewH}`, role: 'img', 'aria-label': '岛屿大厅地图' });
    const defs = svgEl('defs'); defs.innerHTML = `<radialGradient id="islandGlow" cx="50%" cy="40%" r="62%"><stop offset="0%" stop-color="#FFFFFF" stop-opacity=".72"/><stop offset="60%" stop-color="#D8EEFB" stop-opacity=".22"/><stop offset="100%" stop-color="#B6DCF2" stop-opacity="0"/></radialGradient>`;
    svg.appendChild(defs);
    svg.appendChild(svgEl('ellipse', { cx: 180, cy: 232, rx: 186, ry: 226, fill: 'url(#islandGlow)' }));
    // 海面波纹
    [[34, 196, 34], [292, 176, 28], [248, 430, 36], [102, 444, 28], [198, 142, 22]].forEach(([x, y, w], i) => {
      const p = svgEl('path', { class: 'island-waves', d: `M${x} ${y} q ${w * 0.25} -6 ${w * 0.5} 0 t ${w * 0.5} 0`, opacity: 0.7 - i * 0.08 });
      svg.appendChild(p);
    });
    const all = [...FEATURES.map((f) => ({ ...f, kind: 'feature' })), ...[...roomSlots.values()].map((s) => ({ id: s.room.id, kind: 'room', name: s.room.name || '房间', sub: '', emoji: s.emoji, x: s.x, y: s.y, r: s.r, room: s.room }))];
    all.forEach((item, idx) => {
      const { x, y, r } = item;
      const g = svgEl('g', { class: 'island-g' + (item.kind === 'room' && item.id === currentRoomId ? ' is-current' : ''), 'data-island-id': item.id, 'data-island-kind': item.kind, tabindex: '0', role: 'button' });
      const bob = svgEl('g', { class: 'island-bob', style: `animation-delay:${(idx * -0.7).toFixed(2)}s` });
      g.appendChild(bob);
      bob.appendChild(svgEl('ellipse', { class: 'island-focus', cx: x, cy: y, rx: r + 9, ry: r * 0.62 + 8 }));
      bob.appendChild(svgEl('ellipse', { class: 'island-shadow', cx: x, cy: y + r * 0.2 + 7, rx: r * 1.04, ry: r * 0.52 }));
      bob.appendChild(svgEl('ellipse', { class: 'island-sand', cx: x, cy: y, rx: r, ry: r * 0.62 }));
      bob.appendChild(svgEl('ellipse', { class: 'island-grass', cx: x - r * 0.06, cy: y - r * 0.1, rx: r * 0.78, ry: r * 0.44 }));
      // 小树 / 小石头
      const treeColor = '#7FBF8C';
      for (let t = 0; t < (r > 48 ? 4 : 2); t++) {
        const ang = (t / (r > 48 ? 4 : 2)) * Math.PI * 2 + idx * 0.5;
        const tx = x + Math.cos(ang) * r * 0.58, ty = y + Math.sin(ang) * r * 0.32 - r * 0.05;
        bob.appendChild(svgEl('circle', { cx: tx.toFixed(1), cy: ty.toFixed(1), r: Math.max(2.4, r * 0.055).toFixed(1), fill: treeColor, opacity: 0.85 }));
      }
      if (item.kind === 'room' && item.id === currentRoomId) {
        bob.appendChild(svgEl('ellipse', { class: 'island-ring', cx: x, cy: y, rx: r + 4, ry: r * 0.62 + 4 }));
      }
      const emoji = svgEl('text', { x, y: y - r * 0.04, 'text-anchor': 'middle', 'font-size': Math.max(16, r * 0.42), style: 'user-select:none;pointer-events:none' });
      emoji.textContent = item.emoji; bob.appendChild(emoji);
      // 在线小徽标
      let badge = null, badgeText = null;
      if (item.kind === 'room') {
        const online = Number(item.room.online) || 0;
        if (online > 0) {
          badge = svgEl('circle', { class: 'island-badge-bg', cx: x + r * 0.72, cy: y - r * 0.42, r: 9 });
          badgeText = svgEl('text', { class: 'island-badge-text', x: x + r * 0.72, y: y - r * 0.42 + 3 });
          badgeText.textContent = online > 99 ? '99+' : String(online);
          bob.appendChild(badge); bob.appendChild(badgeText);
        }
      }
      // 标签胶囊
      const name = String(item.name || '房间'); const labelW = Math.max(76, Math.min(116, name.length * 13 + 26));
      const labelY = y + r * 0.62 + 8;
      bob.appendChild(svgEl('rect', { class: 'island-label-bg', x: x - labelW / 2, y: labelY, width: labelW, height: 34, rx: 17 }));
      const nameEl = svgEl('text', { class: 'island-name', x, y: labelY + 14 });
      nameEl.textContent = name.length > 6 ? name.slice(0, 6) + '…' : name; bob.appendChild(nameEl);
      const subEl = svgEl('text', { class: 'island-sub', x, y: labelY + 27 });
      subEl.textContent = item.kind === 'feature' ? item.sub : (item.id === currentRoomId ? '你现在在这里' : ((Number(item.room.online) || 0) ? `${item.room.online} 人在房间里` : '点我进去'));
      bob.appendChild(subEl);
      islandNodes.set(item.id, { g, subEl, badge, badgeText, item });
      svg.appendChild(g);
    });
    islandStage.appendChild(svg);
    islandBuilt = true;
  }
  function updateIslandInPlace() {
    if (!islandBuilt) return;
    const rooms = state.rooms || [];
    const sig = rooms.map((r) => `${r.id}:${r.online || 0}:${r.name}`).join('|') + '|' + currentRoomId;
    if (sig === islandSig) return;
    islandSig = sig;
    const idsNow = rooms.map((r) => r.id).join(',');
    if (idsNow !== islandBuiltIds) { islandBuiltIds = idsNow; buildIslandMap(); return; }
    islandNodes.forEach((node, id) => {
      const { item, subEl, badge, badgeText, g } = node;
      if (!subEl) return;
      if (item.kind === 'feature') return;
      const room = rooms.find((r) => r.id === id); if (!room) return;
      const online = Number(room.online) || 0;
      subEl.textContent = id === currentRoomId ? '你现在在这里' : (online ? `${online} 人在房间里` : '点我进去');
      g.classList.toggle('is-current', id === currentRoomId);
      const cur = g.querySelector('.island-ring');
      if (item.kind === 'room' && id === currentRoomId && !cur) {
        const ell = svgEl('ellipse', { class: 'island-ring', cx: item.x, cy: item.y, rx: item.r + 4, ry: item.r * 0.62 + 4 });
        g.querySelector('.island-bob')?.insertBefore(ell, g.querySelector('.island-bob')?.firstChild?.nextSibling || null);
      } else if (cur && id !== currentRoomId) cur.remove();
      if (online > 0) {
        if (!badge) {
          const b = svgEl('circle', { class: 'island-badge-bg', cx: item.x + item.r * 0.72, cy: item.y - item.r * 0.42, r: 9 });
          const t = svgEl('text', { class: 'island-badge-text', x: item.x + item.r * 0.72, y: item.y - item.r * 0.42 + 3 });
          t.textContent = online > 99 ? '99+' : String(online);
          g.querySelector('.island-bob')?.appendChild(b); g.querySelector('.island-bob')?.appendChild(t);
          node.badge = b; node.badgeText = t;
        } else if (badgeText) badgeText.textContent = online > 99 ? '99+' : String(online);
      } else if (badge) { badge.remove(); badgeText?.remove(); node.badge = null; node.badgeText = null; }
    });
  }
  function openIslandMap() {
    if (!islandOverlay || !islandStage) return;
    currentRoomId = state.currentRoomId || currentRoomId || 'lobby';
    const idsNow = (state.rooms || []).map((r) => r.id).join(',');
    if (!islandBuilt || idsNow !== islandBuiltIds) { islandBuiltIds = idsNow; buildIslandMap(); islandSig = ''; }
    else updateIslandInPlace();
    islandOverlay.hidden = false;
  }
  function closeIslandMap() { if (islandOverlay) islandOverlay.hidden = true; }
  $('#btnOpenIsland')?.addEventListener('click', openIslandMap);
  $('#btnIslandSide')?.addEventListener('click', openIslandMap);
  $('#islandClose')?.addEventListener('click', closeIslandMap);
  islandOverlay?.addEventListener('click', (e) => { if (e.target === islandOverlay) closeIslandMap(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && islandOverlay && !islandOverlay.hidden) closeIslandMap(); });
  islandStage?.addEventListener('pointerdown', (e) => {
    const g = e.target.closest && e.target.closest('.island-g'); if (g) g.classList.add('is-press');
  }, { passive: true });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((evt) => islandStage?.addEventListener(evt, (e) => {
    islandStage.querySelectorAll('.island-g.is-press').forEach((g) => g.classList.remove('is-press'));
  }, { passive: true }));
  islandStage?.addEventListener('click', (e) => {
    const g = e.target.closest && e.target.closest('.island-g'); if (!g) return;
    const id = g.getAttribute('data-island-id'); const kind = g.getAttribute('data-island-kind');
    closeIslandMap();
    if (kind === 'room') { if (id && typeof A.selectRoom === 'function') A.selectRoom(id); return; }
    if (id === 'voice' || id === 'listen' || id === 'game') { if (typeof A.setView === 'function') A.setView(id === 'game' ? 'game' : id === 'voice' ? 'voice' : 'listen'); }
    else if (id === 'bottle') { if (typeof A.showBottles === 'function') A.showBottles(); else document.querySelector('.side-link[data-view="bottles"]')?.click(); }
  });
  islandStage?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const g = e.target.closest && e.target.closest('.island-g'); if (!g) return;
    e.preventDefault(); g.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  /* ---------------- 9. 顶部特色条更新 / SSE ---------------- */
  function renderStrip() {
    const strip = $('#v34Strip'); if (!strip) return;
    renderMood();
    renderDailyCard();
    renderNight();
    // 回忆墙入口
    const memBtn = $('#btnMemoryWall'); const memCount = $('#memoryWallCount');
    const room = state.rooms.find((r) => r.id === currentRoomId);
    const showMem = state.view === 'chat' && !!room;
    if (memBtn) memBtn.hidden = !showMem;
    if (memBtn && showMem && memCount) memCount.textContent = String(Number(room.memoryCount) || 0);
    // 海面音景标签
    const tag = $('#ambientTag');
    if (tag) {
      const amb = room && room.ambient && room.ambient.type ? room.ambient : null;
      const type = amb ? amb.type : (localAmbientType || '');
      if (state.view !== 'chat' || !type) tag.hidden = true;
      else {
        tag.hidden = false;
        const narrow = window.matchMedia && window.matchMedia('(max-width: 720px)').matches;
        tag.innerHTML = narrow
          ? `<span>${AMB_ICONS[type] || '🌊'} 音景：<b>${esc(AMB_LABELS[type] || '海面')}</b>${amb && amb.name ? ` · ${esc(amb.name)}` : ' · 你'}</span><button type="button" id="ambientTagBtn">${amb && localAmbientType !== type ? '听' : '调'}</button>`
          : `<span>${AMB_ICONS[type] || '🌊'} 房间音景：<b>${esc(AMB_LABELS[type] || '海面')}</b>${amb && amb.name ? ` · ${esc(amb.name)} 开启` : ' · 你正在播放'}</span><button type="button" id="ambientTagBtn">${amb && localAmbientType !== type ? '听听' : '调节'}</button>`;
      }
    }
  }
  function handleSse({ type, data }) {
    if (!data) return;
    if (type === 'mood:today') {
      moodData = { ...(moodData || {}), ...data };
      if (!moodData.myMood) moodData.myMood = moodData.myMood || '';
      moodLast = Date.now(); renderMood();
    } else if (type === 'rooms:presence') {
      if (islandOverlay && !islandOverlay.hidden) updateIslandInPlace();
    } else if (type === 'room:ambient') {
      if (data.roomId === currentRoomId) { renderStrip(); renderAmbientPanel(); }
    } else if (type === 'room:memory' || type === 'room:memory:remove') {
      if (data.roomId === currentRoomId) {
        renderStrip();
        if (currentModalMode === 'memory' && memRoomId === data.roomId) refreshMemoryWall();
      }
    } else if (type === 'whisper') {
      openWhisperReceived(data);
    } else if (type === 'lighthouse:msg') {
      if (nightState && nightState.active) {
        nightState.received = data; renderNight();
        if (currentModalMode === 'night') openNightModal();
      }
      toast('🌙 灯塔传来一句匿名晚安：' + String(data.text || '').slice(0, 40));
    }
  }
  window.addEventListener('xy:sse', (e) => { try { handleSse(e.detail || {}); } catch (err) { console.warn('[v34] sse', err); } });

  function onViewChange(view) {
    renderStrip();
    if (view === 'chat') {
      currentRoomId = state.currentRoomId || currentRoomId;
      if (currentRoomId) { loadMood(); loadDailyCard(currentRoomId); loadNight(); }
    }
  }
  function onRoomChange(roomId) {
    currentRoomId = roomId || state.currentRoomId || 'lobby';
    cardData = null; cardRoomId = ''; renderStrip();
    if (state.view === 'chat') { loadMood(); loadDailyCard(currentRoomId); loadNight(); }
  }
  window.addEventListener('xy:view', (e) => { try { onViewChange((e.detail || {}).view); } catch {} });
  window.addEventListener('xy:room', (e) => { try { onRoomChange((e.detail || {}).roomId); } catch {} });

  window.xyOpenIslandMap = openIslandMap;
  window.xyOpenLetters = openLetters;

  /* ---------------- 启动 ---------------- */
  renderStrip();
  if (state.currentRoomId) onRoomChange(state.currentRoomId);
  setTimeout(() => { try { if (state.me && state.view === 'chat') loadMood(true); } catch {} }, 600);
})();
