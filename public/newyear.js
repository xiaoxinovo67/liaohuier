/* 昕屿 · 海风跨年季 / 正式版 1.0
 * 纯本机活动模块：不读取令牌、不上传聊天、不新增业务请求、不写服务器数据库。
 * 所有动态文本使用 textContent 或 Canvas.fillText，避免把昵称、愿望当作 HTML。
 */
(() => {
  'use strict';

  const DEFAULTS = {
    enabled: true,
    startAt: '2026-12-30T00:00:00+08:00',
    peakAt: '2026-12-31T23:55:00+08:00',
    endAt: '2027-01-03T23:59:59+08:00',
    maxParticles: 48,
    fxDprCap: 1.25,
    midnightFetch: false,
    midnightBroadcast: false,
    autoShowBannerOnce: true,
  };
  const config = window.XY_NEWYEAR = Object.assign({}, DEFAULTS, window.XY_NEWYEAR || {});
  const START = Date.parse(config.startAt);
  const PEAK = Date.parse(config.peakAt);
  const END = Date.parse(config.endAt);
  const MIDNIGHT = Date.parse('2027-01-01T00:00:00+08:00');
  const EVENT_ID = 'ny-2027';
  const PREFIX = 'xy_ny_v1_' + EVENT_ID + '_';
  const SHARDS = ['visit', 'catch', 'wish', 'poster', 'share'];
  // v3.9.14（NY-18）今日已玩：跨年首页「海岛游园会」15 个玩法（顺序同首页网格），本机按天记录玩过哪些
  const PLAY_KEYS = ['wall', 'firework', 'catch', 'bubbles', 'blindbox', 'quiz', 'rhythm', 'match', 'party', 'wish', 'sign', 'poster', 'report', 'badges', 'invite'];
  const PLAY_NAMES = { wall: '烟花许愿墙', firework: '掌心烟花', catch: '接烟花', bubbles: '玻璃解压池', blindbox: '新年翻牌', quiz: '昕屿答题', rhythm: '节奏点灯塔', match: '双人默契题', party: '跨年一起玩', wish: '愿望时间胶囊', sign: '新年灵感签', poster: '新年海报', report: '2026 年度回忆册', badges: '跨年纪念章', invite: '房间邀请卡' };
  const SIGN_COLORS = ['#78C8FF', '#8EE6D0', '#C6B8FF', '#FFD98A', '#FFB9CC', '#A7D8FF'];
  const app = () => window.xyApp || null;
  const $ = (s, r = document) => r.querySelector(s);
  const de = document.documentElement; // v3.6.1：html class 改成 data 属性，避免触发液态玻璃导航整条重画
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const now = () => Date.now();
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const lowDevice = () => {
    const c = navigator.connection || {};
    return !!c.saveData || /(^|-)2g/.test(c.effectiveType || '') || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
  };
  const motionOK = () => !reducedMotion() && !lowDevice();
  const activeAt = (t = now()) => t >= START && t <= END;
  const zeroQuiet = (t = now()) => Math.abs(t - MIDNIGHT) <= 90000;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function btn(text, cls, action, dataset) {
    const b = el('button', 'ny-btn ' + (cls || ''), text);
    b.type = 'button';
    if (action) b.dataset.action = action;
    if (dataset) Object.assign(b.dataset, dataset);
    return b;
  }
  function hash(text) {
    let h = 2166136261;
    for (const ch of String(text || '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(-7);
  }
  function safeJson(raw, fallback) { try { const v = JSON.parse(raw); return v && typeof v === 'object' ? v : fallback; } catch { return fallback; } }
  function readLocal(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : safeJson(v, fallback); } catch { return fallback; } }
  function writeLocal(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }
  function dayKey(t = now()) {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t)); }
    catch { return new Date(t).toISOString().slice(0, 10); }
  }
  function fmtDate(t) {
    try { return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(t)); }
    catch { return new Date(t).toLocaleDateString(); }
  }
  function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }
  function randomIndex(max) {
    try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % max; }
    catch { return Math.floor(Math.random() * max); }
  }
  function idle(fn, timeout = 900) {
    if ('requestIdleCallback' in window) return requestIdleCallback(fn, { timeout });
    return setTimeout(fn, Math.min(300, timeout));
  }

  let dataKey = '';
  let data = null;
  let mounted = false;
  let ready = false;
  let runtimeEnabled = config.enabled !== false;
  let root = null;
  let page = null;
  let headButton = null;
  let sideButton = null;
  let topBar = null;
  let tickTimer = 0;
  let phaseTimer = 0;
  let fxRaf = 0;
  let gameRaf = 0;
  let quizTimer = 0;
  let rhythmRaf = 0;
  let fwRaf = 0;
  let fwSession = null;
  let wallRaf = 0;
  let wallSession = null;
  let noticeTimer = 0;
  let resetTimer = 0;
  let posterUrl = '';
  let posterBlob = null;
  let audioCtx = null;
  let nyMusic = null;
  let lastActionAt = 0;
  let particles = [];
  let fxStartedAt = 0;
  let fxBursts = 0;
  let gameSession = null;
  let quizSession = null;
  let rhythmSession = null;
  let matchSession = null;
  let reportCache = null;
  let previousBack = null;
  /* v3.9.3 零点跨年时刻（全屏倒数 / 零点烟花 / 祝福刷屏）运行态 */
  let zero = null, zeroTimer = 0, zeroRaf = 0, zeroBlessTimer = 0, zeroActTimer = 0;
  let zeroMode = 'idle', zeroLoopMode = 'show', zeroLastSec = -1, zeroLastTs = 0, zeroShowStart = 0, zeroNextLaunch = 0;
  let zeroParts = [], zeroRockets = [], zeroW = 0, zeroH = 0, zeroAuto = false, zeroBlessSeq = 0;

  function freshData() {
    return {
      version: 1,
      shards: [], badges: [], invited: false, guideSeen: false, midnightSeen: false, zeroAutoShown: false,
      lastSeenAt: 0, lastReturnCardDay: '', draws: {}, games: {}, capsule: null, wall: [], party: null,
      latestSign: null, commemorativeBubble: false, hiddenPoster: false, farewellSeen: false,
      playDay: '', played: [], riddleLit: [],
    };
  }
  function normalizeData(raw) {
    const d = Object.assign(freshData(), raw || {});
    d.shards = Array.isArray(d.shards) ? d.shards.filter((x) => SHARDS.includes(x)) : [];
    d.badges = Array.isArray(d.badges) ? d.badges.filter((x) => typeof x === 'string').slice(0, 16) : [];
    d.draws = d.draws && typeof d.draws === 'object' ? d.draws : {};
    d.games = d.games && typeof d.games === 'object' ? d.games : {};
    d.wall = Array.isArray(d.wall) ? d.wall.filter((w) => w && typeof w.text === 'string' && w.text.trim()).slice(0, 30) : [];
    d.playDay = typeof d.playDay === 'string' ? d.playDay : '';
    d.played = Array.isArray(d.played) ? d.played.filter((x) => PLAY_KEYS.includes(x)) : [];
    d.riddleLit = Array.isArray(d.riddleLit) ? d.riddleLit.filter((x) => Number.isInteger(x) && x >= 0 && x < RIDDLES.length).slice(0, RIDDLES.length) : [];
    return d;
  }
  function loadForUser() {
    const me = app() && app().state && app().state.me;
    if (!me || !me.id) return false;
    const nextKey = PREFIX + hash(me.id);
    if (dataKey && dataKey !== nextKey && root && !root.hidden) closeRoot();
    dataKey = nextKey;
    reportCache = null;
    data = normalizeData(readLocal(dataKey, freshData()));
    ready = true;
    return true;
  }
  function save() { if (ready && dataKey) writeLocal(dataKey, data); }
  function toast(text, warn = false) {
    const a = app();
    if (a && typeof a.toast === 'function') { a.toast(text, warn ? 'warn' : 'ok'); return; }
    notice(text);
  }
  function notice(text) {
    if (!root) return;
    const n = $('#nyNotice', root);
    if (!n) return;
    n.textContent = String(text || ''); n.hidden = !text;
    clearTimeout(noticeTimer);
    if (text) noticeTimer = setTimeout(() => { n.hidden = true; }, 2400);
  }
  function safe(fn) {
    return function guarded(...args) {
      try { const out = fn.apply(this, args); if (out && typeof out.catch === 'function') out.catch((e) => { console.warn('newyear async', e); notice('这个玩法暂时开小差，聊天不受影响'); }); return out; }
      catch (e) { console.warn('newyear', e); notice('这个玩法暂时开小差，聊天不受影响'); return undefined; }
    };
  }
  function throttled(fn, wait = 350) {
    return safe((...args) => {
      const t = now(); if (t - lastActionAt < wait) return;
      lastActionAt = t; return fn(...args);
    });
  }

  const BADGES = [
    { id: 'arrive', icon: '⛵', name: '跨年登岛', desc: '打开海风跨年季' },
    { id: 'midnight', icon: '🎆', name: '倒数见证人', desc: '在零点见证新年' },
    { id: 'catch', icon: '🌟', name: '拾光高手', desc: '接烟花单局达到 8 分' },
    { id: 'bubble', icon: '🫧', name: '泡泡收藏家', desc: '点完一整池玻璃球' },
    { id: 'quiz', icon: '🧭', name: '海岛老司机', desc: '答题至少答对 4 题' },
    { id: 'rhythm', icon: '💡', name: '灯塔节拍师', desc: '节奏挑战命中 8 次' },
    { id: 'sync', icon: '🤝', name: '默契同频', desc: '完成一次双人默契题' },
    { id: 'wish', icon: '💌', name: '未来写信人', desc: '封存一个愿望胶囊' },
    { id: 'poster', icon: '🖼️', name: '新年设计师', desc: '生成一张本地海报' },
    { id: 'firework', icon: '🎇', name: '烟花设计师', desc: '在掌心烟花放出一朵烟花' },
    { id: 'lantern', icon: '🏮', name: '许愿点灯人', desc: '在烟花许愿墙放上一个愿望' },
    { id: 'party', icon: '🎉', name: '派对发起人', desc: '完成一局跨年一起玩' },
    { id: 'share', icon: '📮', name: '海风邮差', desc: '保存海报或复制邀请' },
    { id: 'shards', icon: '💎', name: '五光齐聚', desc: '集齐五片海光碎片' },
    { id: 'all', icon: '🏝️', name: '昕屿守夜人', desc: '获得其余全部纪念章' },
  ];
  // v3.9.11（NY-12）顶部 🎆 入口的纪念章进度角标：显示「还差几枚」，全部集齐变 ✓；侧栏入口同步显示 N/15
  function updateEntryBadge() {
    if (!data) return;
    const total = BADGES.length, got = data.badges.length, left = Math.max(0, total - got);
    if (headButton) {
      const cnt = headButton.querySelector('.ny-entry-count');
      if (cnt) cnt.textContent = left > 0 ? String(left) : '✓';
      headButton.classList.toggle('has-count', left > 0);
      headButton.classList.toggle('is-done', left === 0);
      const tip = left > 0 ? '海风跨年季 · 还差 ' + left + ' 枚纪念章集齐' : '海风跨年季 · 纪念章已全部点亮';
      headButton.title = tip; headButton.setAttribute('aria-label', tip);
    }
    if (sideButton) { const t = sideButton.querySelector('.tag-soon'); if (t) t.textContent = got + '/' + total; }
  }
  function unlock(id) {
    if (!ready || !BADGES.some((b) => b.id === id) || data.badges.includes(id)) return;
    data.badges.push(id);
    if (data.badges.length === BADGES.length - 1 && !data.badges.includes('all')) data.badges.push('all');
    save();
    updateEntryBadge();
    const b = BADGES.find((x) => x.id === id);
    if (b) notice('获得纪念章：' + b.icon + ' ' + b.name);
  }
  function markShard(id) {
    if (!ready || !SHARDS.includes(id)) return;
    if (!data.shards.includes(id)) data.shards.push(id);
    if (data.shards.length === SHARDS.length) { data.hiddenPoster = true; unlock('shards'); }
    save();
    updateShardUI();
  }
  function updateShardUI() {
    if (!root || !ready) return;
    const count = $('#nyShardCount', root); if (count) count.textContent = data.shards.length + ' / 5';
    $$('[data-shard]', root).forEach((n) => n.classList.toggle('is-on', data.shards.includes(n.dataset.shard)));
  }

  const STATIC_MARKUP = `
    <div class="ny-aurora" aria-hidden="true"></div>
    <canvas id="nyFxCanvas" class="ny-fx-canvas" aria-hidden="true" hidden></canvas>
    <section class="ny-shell" role="dialog" aria-modal="true" aria-labelledby="nyTitle">
      <header class="ny-head">
        <button type="button" class="ny-icon-btn" data-action="home" aria-label="返回跨年首页">‹</button>
        <div class="ny-head-copy"><span>XIN ISLE · OFFICIAL 1.0</span><h2 id="nyTitle">海风跨年季</h2></div>
        <button type="button" class="ny-icon-btn" data-action="close" aria-label="关闭跨年活动">×</button>
      </header>
      <main class="ny-page" id="nyPage"></main>
      <div class="ny-notice" id="nyNotice" role="status" hidden></div>
    </section>
    <section class="ny-invite" id="nyInvite" role="dialog" aria-modal="true" aria-labelledby="nyInviteTitle" hidden>
      <div class="ny-invite-card">
        <span class="ny-invite-spark" aria-hidden="true">🎆</span>
        <p class="ny-eyebrow">海风跨年季 · 正式版 1.0</p>
        <h2 id="nyInviteTitle">海风跨年季提前开场</h2>
        <p id="nyInviteText">活动已经提前开场啦！12月31日 23:55 来海岛倒数，烟花、许愿和新年海报都在你的手机里完成，断网也能参加。</p>
        <div class="ny-invite-actions"><button type="button" class="ny-btn ny-primary" data-invite="open">去看看</button><button type="button" class="ny-btn ny-ghost" data-invite="later">稍后再看</button></div>
        <button type="button" class="ny-calendar-link" data-invite="calendar">加到系统日历，23:55 提醒我</button>
      </div>
    </section>`;

  function mount() {
    if (mounted) return;
    mounted = true;
    root = el('div', 'ny-root'); root.id = 'xyNewYearRoot'; root.hidden = true;
    root.innerHTML = STATIC_MARKUP;
    if (!reducedMotion()) {
      const snow = el('div', 'ny-snow'); snow.setAttribute('aria-hidden', 'true');
      const flakes = lowDevice() ? 10 : 16;
      for (let i = 0; i < flakes; i++) {
        const f = document.createElement('i');
        f.style.left = Math.round((i * 61 + 7) % 100) + '%';
        f.style.setProperty('--sz', (4 + (i % 3) * 2) + 'px');
        f.style.setProperty('--dur', (8 + (i % 5) * 1.8).toFixed(1) + 's');
        f.style.setProperty('--dl', '-' + ((i * 1.3) % 9).toFixed(1) + 's');
        f.style.setProperty('--drift', ((i % 2 ? 1 : -1) * (14 + (i % 4) * 10)) + 'px');
        snow.appendChild(f);
      }
      root.insertBefore(snow, root.firstChild);
    }
    document.body.appendChild(root);
    page = $('#nyPage', root);
    root.addEventListener('click', (e) => {
      const invite = e.target.closest('[data-invite]');
      if (invite) { handleInvite(invite.dataset.invite); return; }
      const b = e.target.closest('[data-action]');
      if (!b || b.disabled) return;
      const fn = ACTIONS[b.dataset.action];
      if (fn) fn(b);
    });
    root.addEventListener('input', (e) => {
      if (e.target.id === 'nyWishInput') $('#nyWishCount', root).textContent = e.target.value.length + ' / 180';
      if (e.target.id === 'nyWallInput') { const wc = $('#nyWallCount', root); if (wc) wc.textContent = e.target.value.length + ' / 60'; }
    });
    root.addEventListener('pointerdown', (e) => {
      if (rhythmSession && e.target.closest('[data-action="rhythm-hit"]')) rhythmHit();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (zero && !zero.hidden) { e.preventDefault(); e.stopImmediatePropagation(); closeZero(); return; }
      if (!root || root.hidden) return;
      const invite = $('#nyInvite', root); if (invite && !invite.hidden) { invite.hidden = true; return; }
      e.preventDefault(); e.stopImmediatePropagation(); goHome();
    }, true);
    previousBack = window.xyHandleBack;
    window.xyHandleBack = function nyBack() {
      if (zero && !zero.hidden) { closeZero(); return true; }
      if (root && !root.hidden) {
        const invite = $('#nyInvite', root); if (invite && !invite.hidden) { invite.hidden = true; return true; }
        if (root.dataset.page && root.dataset.page !== 'home') { goHome(); return true; }
        closeRoot(); return true;
      }
      return previousBack ? previousBack.apply(this, arguments) : false;
    };
    window.addEventListener('resize', () => { if (fxRaf) resizeFx(); if (wallSession && root && root.dataset.page === 'wall') wallStart(); if (zeroRaf && zero && !zero.hidden) zeroResize(); });
    applyActivityVisibility();
  }

  function addEntryButtons() {
    if (!headButton) {
      headButton = btn('🎆', 'ny-head-entry', 'open');
      headButton.type = 'button'; headButton.setAttribute('aria-label', '海风跨年季'); headButton.title = '海风跨年季';
      headButton.addEventListener('click', () => openRoot('home'));
      const cnt = el('span', 'ny-entry-count'); cnt.id = 'nyEntryCount'; cnt.setAttribute('aria-hidden', 'true');
      headButton.append(cnt);
      const actions = $('.head-actions');
      if (actions) actions.insertBefore(headButton, actions.firstChild);
    }
    if (!sideButton) {
      sideButton = el('button', 'side-link ny-side-entry'); sideButton.type = 'button';
      sideButton.append(el('span', 'ny-side-spark', '🎆'), el('span', '', '海风跨年季'), el('b', 'tag-soon', '1.0'));
      sideButton.addEventListener('click', () => openRoot('home'));
      const nav = $('.side-nav'); if (nav && nav.firstChild) nav.insertBefore(sideButton, nav.firstChild);
    }
    if (!topBar) {
      const head = $('#chatHead');
      if (head && head.parentNode) {
        topBar = el('div', 'ny-topbar'); topBar.id = 'nyTopbar'; topBar.hidden = true;
        const tx = el('span', 'ny-topbar-text', '🎆 跨年倒计时'); tx.id = 'nyTopbarText';
        const go = el('button', 'ny-topbar-go', '去跨年'); go.type = 'button';
        const x = el('button', 'ny-topbar-x', '×'); x.type = 'button'; x.setAttribute('aria-label', '今天不再显示');
        go.addEventListener('click', () => openRoot('home'));
        x.addEventListener('click', () => { data.topbarDismissDay = dayKey(); save(); refreshTopbar(); });
        topBar.append(tx, go, x);
        head.parentNode.insertBefore(topBar, head.nextSibling);
      }
    }
    applyActivityVisibility();
  }
  function applyActivityVisibility() {
    const show = runtimeEnabled && activeAt() && ready;
    de.toggleAttribute('data-ny-active', show);
    de.toggleAttribute('data-ny-bubble', !!(show && data && data.commemorativeBubble));
    if (headButton) headButton.hidden = !show;
    if (sideButton) sideButton.hidden = !show;
    if (root) root.dataset.nyPhase = phase();
    refreshTopbar();
    updateEntryBadge();
    if (!show && root && !root.hidden) closeRoot();
  }
  function isYearEndDay(t) { const d = new Date(t); return d.getMonth() === 11 && d.getDate() === 31; }
  function isNewYearDay(t) { const d = new Date(t); return d.getFullYear() === 2027 && d.getMonth() === 0 && d.getDate() === 1; }
  // v3.9.11（NY-12）整站联动：氛围条从 2 天扩到 5 天（12-30 提前开场 → 12-31 倒数 → 1-1 新年 → 1-2 / 1-3 收尾），每天一句不同文案，仍可点 × 当天不再出现
  function isEveDay(t) { const d = new Date(t); return d.getMonth() === 11 && d.getDate() === 30; }
  function isTailDay(t) { return t > MIDNIGHT && t <= END && !isNewYearDay(t); }
  function isTopbarDay(t) { return !!(isYearEndDay(t) || isNewYearDay(t) || isEveDay(t) || isTailDay(t)); }
  function eventDayKind(t) { if (isYearEndDay(t)) return 'yearend'; if (isNewYearDay(t)) return 'newyear'; if (isEveDay(t)) return 'eve'; if (isTailDay(t)) return 'tail'; return ''; }
  function tailDaysLeft(t) { return Math.max(1, Math.ceil((END - t) / 86400000)); }
  function topbarCompact(ms) { return countdownText(ms).replace(/ : /g, ':').replace(/ 天 /g, '天'); }
  function topbarText(t) {
    if (t >= MIDNIGHT && isNewYearDay(t)) return '2027 新年快乐 · 跨年活动进行中';
    if (t >= MIDNIGHT && isTailDay(t)) { const left = tailDaysLeft(t); return left <= 1 ? '跨年活动今天最后一天 · 纪念章还能补领' : '跨年活动还剩 ' + left + ' 天 · 纪念章还能补领'; }
    if (isEveDay(t)) return '🏮 跨年活动提前开场 · 还有 ' + topbarCompact(MIDNIGHT - t);
    return '2026 最后一天 · 距 2027 还有 ' + topbarCompact(MIDNIGHT - t);
  }
  function refreshTopbar() {
    if (!topBar) return;
    const t = now();
    const show = !!(runtimeEnabled && activeAt(t) && ready && isTopbarDay(t) && data.topbarDismissDay !== dayKey());
    topBar.hidden = !show;
    if (show) { const n = $('#nyTopbarText', topBar); if (n) n.textContent = topbarText(t); }
  }
  function phase() {
    const t = now();
    if (t < START) return 'before';
    if (t > END) return 'after';
    if (t >= MIDNIGHT) return 'newyear';
    if (t >= PEAK) return 'peak';
    return 'festival';
  }
  function updateConfig(info) {
    if (!info || typeof info.newYearEnabled !== 'boolean') return;
    runtimeEnabled = info.newYearEnabled;
    config.enabled = runtimeEnabled;
    applyActivityVisibility();
    if (authTimer) refreshAuthNy();
  }

  /* v3.9.18（NY-22）跨年登录页：还没登录也能看到的海风跨年季玻璃小条（纯本机 1 秒计时，零请求）
   * 只在 #authView 可见时跑计时器；登录成功（onReady）停掉，退出登录（xy:auth-hidden）再恢复。 */
  let authPill = null, authTimer = 0;
  function authNyText(t) {
    if (!runtimeEnabled || !activeAt(t)) return '';
    if (t >= MIDNIGHT && isNewYearDay(t)) return '🎊 2027 新年快乐 · 跨年活动进行中';
    if (t >= MIDNIGHT && isTailDay(t)) { const left = tailDaysLeft(t); return left <= 1 ? '🎁 跨年活动今天最后一天 · 纪念章还能补领' : '🎁 跨年活动还剩 ' + left + ' 天 · 纪念章还能补领'; }
    if (isEveDay(t)) return '🏮 跨年活动提前开场 · 还有 ' + topbarCompact(MIDNIGHT - t);
    if (t >= PEAK) return '⏳ 一起倒数 · 距 2027 还有 ' + topbarCompact(MIDNIGHT - t);
    return '🎆 跨年夜 · 距 2027 还有 ' + topbarCompact(MIDNIGHT - t);
  }
  function authNyPaint(t) {
    if (!authPill) return;
    const txt = authNyText(t);
    authPill.hidden = !txt;
    if (!txt) { authPill.textContent = ''; return; }
    const seg = txt.split(' '), last = seg[seg.length - 1];
    if (/\d/.test(last)) {
      authPill.textContent = seg.slice(0, -1).join(' ') + ' ';
      const b = document.createElement('b'); b.textContent = last; authPill.appendChild(b);
    } else authPill.textContent = txt;
  }
  function ensureAuthPill() {
    if (authPill && authPill.isConnected) return authPill;
    const av = document.getElementById('authView'); if (!av) return null;
    authPill = document.getElementById('nyAuthPill');
    if (!authPill) {
      authPill = el('div', 'ny-auth-pill'); authPill.id = 'nyAuthPill'; authPill.hidden = true; authPill.setAttribute('role', 'status');
      const brand = av.querySelector('.auth-brand');
      if (!brand || !brand.parentNode) { authPill = null; return null; }
      brand.parentNode.insertBefore(authPill, brand.nextSibling);
    }
    return authPill;
  }
  function refreshAuthNy() {
    const av = document.getElementById('authView');
    if (!av || av.hidden) return false;
    if (!ensureAuthPill()) return false;
    authNyPaint(now());
    return true;
  }
  function authNyTick() {
    authTimer = 0;
    if (!refreshAuthNy()) return; // 登录页不可见就停（登录成功 onReady 里也会 stopAuthNy）
    authTimer = setTimeout(authNyTick, 1000);
  }
  function startAuthNy() {
    if (authTimer) { clearTimeout(authTimer); authTimer = 0; }
    authNyTick();
  }
  function stopAuthNy() {
    if (authTimer) { clearTimeout(authTimer); authTimer = 0; }
    if (authPill) { authPill.hidden = true; authPill.textContent = ''; }
  }

  function onReady() {
    stopAuthNy();
    if (!loadForUser()) return;
    idle(() => {
      mount(); addEntryButtons(); unlock('arrive'); applyActivityVisibility();
      if (!runtimeEnabled || !activeAt()) {
        // v3.9.11（NY-12）活动结束收尾：给参加过的人（点亮过 2 枚以上纪念章）一次不挡操作的本机提示，只提示一次
        if (runtimeEnabled && phase() === 'after' && data.badges.length > 1 && !data.farewellSeen) {
          data.farewellSeen = true; save();
          setTimeout(() => { if (ready && phase() === 'after') toast('🏝️ 海风跨年季已结束 · 你在岛上留下了 ' + data.badges.length + ' 枚纪念章'); }, 1500);
        }
        return;
      }
      schedulePhaseTick();
      const isReturn = data.lastSeenAt && now() - data.lastSeenAt > 86400000 && data.lastReturnCardDay !== dayKey();
      if (config.autoShowBannerOnce && (!data.invited || isReturn)) showInvite(isReturn);
      data.lastSeenAt = now(); save();
    });
  }
  function schedulePhaseTick() {
    clearTimeout(phaseTimer);
    if (document.hidden || !runtimeEnabled || !activeAt()) return;
    const t0 = now();
    const fast = phase() === 'peak' || !!(topBar && !topBar.hidden) || !!(root && !root.hidden && root.dataset.page === 'home') || zeroShouldAuto(t0) || (t0 < PEAK && PEAK - t0 < 61000);
    phaseTimer = setTimeout(() => {
      phaseTimer = 0; applyActivityVisibility();
      if (root) root.dataset.nyPhase = phase();
      refreshTopbar();
      tickZero();
      if (root && !root.hidden && root.dataset.page === 'home') tickHome();
      if (activeAt()) schedulePhaseTick();
    }, fast ? 1000 : 30000);
  }
  function showInvite(isReturn) {
    if (!root || document.hidden) return;
    /* v4.6.5（V4-13-8）元旦窗口：跨过零点后首次弹的邀请卡不再说 12-30/12-31 的「提前开场 · 23:55 来倒数」，
       改成 2027 新年版（补看烟花 / 纪念章还能补领），并把已经过期的「加到系统日历 · 23:55 提醒我」藏掉（纯本机，零请求） */
    const afterZero = now() >= MIDNIGHT;
    $('#nyInviteTitle', root).textContent = isReturn ? '新年好，回来看看海' : (afterZero ? '2027 · 新年快乐' : '海风跨年季提前开场');
    $('#nyInviteText', root).textContent = isReturn
      ? '跨年纪念章和新年海报还可以补领。所有内容只保存在这台手机，不上传聊天记录。'
      : afterZero
        ? '跨年倒数已经结束啦！1 月 3 日前还能补看零点烟花、写新年愿望、生成 2027 新年海报，跨年纪念章也还能补领。全部在手机里完成，断网也能玩。'
        : '活动已经提前开场啦！12月31日 23:55 来海岛倒数，烟花、许愿和新年海报都在你的手机里完成，断网也能参加。';
    const cal = $('.ny-calendar-link', root); if (cal) cal.hidden = afterZero;
    $('#nyInvite', root).hidden = false;
    root.hidden = false; root.dataset.page = 'invite';
    data.invited = true;
    if (isReturn) data.lastReturnCardDay = dayKey();
    save();
  }
  function handleInvite(action) {
    $('#nyInvite', root).hidden = true;
    if (action === 'open') openRoot('home');
    else if (action === 'calendar') downloadCalendar();
    else closeRoot();
  }

  function openRoot(target = 'home') {
    if (!ready) { toast('正在准备跨年活动，请稍等一下'); return; }
    if (phase() === 'after') { toast('🏝️ 海风跨年季已经结束啦，谢谢一起跨年'); return; }
    if (!runtimeEnabled || !activeAt()) { toast('海风跨年季暂未开放'); return; }
    $('#nyInvite', root).hidden = true;
    root.hidden = false;
    if (root) root.dataset.nyPhase = phase();
    setPage(target);
    unlock('arrive');
    if (!data.guideSeen && target === 'home') showGuide();
  }
  function closeRoot() {
    stopLoops();
    partySession = null;
    if (root) { root.hidden = true; root.dataset.page = ''; }
    de.removeAttribute('data-ny-countdown-open');
    if (ready) { data.lastSeenAt = now(); save(); }
    revokePoster();
    if (runtimeEnabled && activeAt() && ready) schedulePhaseTick();
  }
  function goHome() {
    const invite = $('#nyInvite', root); if (invite) invite.hidden = true;
    if (root.dataset.page === 'home') { closeRoot(); return; }
    setPage('home');
  }
  function stopLoops() {
    clearTimeout(phaseTimer); phaseTimer = 0;
    clearTimeout(tickTimer); tickTimer = 0;
    clearTimeout(quizTimer); quizTimer = 0;
    clearTimeout(resetTimer); resetTimer = 0;
    cancelAnimationFrame(fxRaf); fxRaf = 0;
    cancelAnimationFrame(gameRaf); gameRaf = 0;
    cancelAnimationFrame(rhythmRaf); rhythmRaf = 0;
    cancelAnimationFrame(fwRaf); fwRaf = 0; if (fwSession) clearTimeout(fwSession.holdTimer); fwSession = null;
    cancelAnimationFrame(wallRaf); wallRaf = 0; wallSession = null;
    particles = []; fxBursts = 0; gameSession = null; quizSession = null; rhythmSession = null; riddleSess = null;
    const canvas = root && $('#nyFxCanvas', root); if (canvas) { canvas.hidden = true; clearCanvas(canvas); }
    de.removeAttribute('data-ny-countdown-open');
    if (nyMusic) { try { nyMusic.pause(); } catch {} }
  }
  function setPage(name) {
    stopLoops();
    revokePoster();
    root.dataset.page = name;
    recordPlay(name);
    window.scrollTo(0, 0);
    const render = PAGES[name] || renderHome;
    render();
    page.scrollTop = 0;
    schedulePhaseTick();
  }
  function pageHead(kicker, title, desc) {
    const h = el('section', 'ny-page-head');
    h.append(el('p', 'ny-eyebrow', kicker), el('h1', '', title));
    if (desc) h.append(el('p', 'ny-page-desc', desc));
    return h;
  }
  function actionTile(action, icon, title, desc) {
    const b = btn('', 'ny-tile', action);
    b.append(el('span', 'ny-tile-icon', icon), el('b', '', title), el('span', '', desc));
    return b;
  }
  function section(title, subtitle) {
    const s = el('section', 'ny-section');
    const h = el('div', 'ny-section-head'); h.append(el('h2', '', title));
    if (subtitle) h.append(el('span', '', subtitle));
    s.append(h); return s;
  }

  function showGuide() {
    data.guideSeen = true; save();
    const guide = el('div', 'ny-guide');
    const text = el('p', '', '第 1 / 2 步：所有玩法都在本机运行，不耗服务器，也不会上传聊天内容。');
    const next = btn('下一步', 'ny-primary');
    const skip = btn('跳过', 'ny-text');
    const actions = el('div', 'ny-inline-actions'); actions.append(skip, next); guide.append(text, actions);
    page.prepend(guide);
    let step = 1;
    const done = () => guide.remove();
    skip.addEventListener('click', done);
    next.addEventListener('click', () => {
      if (step === 1) { step = 2; text.textContent = now() >= MIDNIGHT ? '第 2 / 2 步：先逛游园会集碎片，想再看一遍零点烟花就点首页的「补看零点烟花」。' : '第 2 / 2 步：先逛游园会集碎片，23:55 再自愿进入倒数页。'; next.textContent = '知道了'; }
      else done();
    });
  }

  // v3.9.12（NY-16）今晚跨年时间表：跨年首页可横滑的 6 档玻璃卡；按本机时间自动标 已结束 / 正在进行 / 接下来，零点后切「还能玩」；点卡片直达对应玩法
  const SCHED = [
    { key: 'wall', start: Date.parse('2026-12-31T22:00:00+08:00'), end: Date.parse('2026-12-31T23:00:00+08:00'), hm: '22:00', icon: '🏮', name: '许愿点灯', desc: '写个 2027 愿望 · 放上夜空', action: 'wall' },
    { key: 'firework', start: Date.parse('2026-12-31T23:00:00+08:00'), end: Date.parse('2026-12-31T23:55:00+08:00'), hm: '23:00', icon: '✨', name: '掌心烟花', desc: '点哪炸哪 · 写下你的名字', action: 'firework' },
    { key: 'countdown', start: Date.parse('2026-12-31T23:55:00+08:00'), end: MIDNIGHT, hm: '23:55', icon: '⏳', name: '全屏倒数', desc: '最后一分钟 · 一起倒数跨年', action: 'countdown' },
    { key: 'zero', start: MIDNIGHT, end: Date.parse('2027-01-01T00:10:00+08:00'), hm: '00:00', icon: '🎆', name: '零点烟花 · 新年祝福', desc: '2027 新年快乐 · 烟花齐放', action: 'zero' },
    { key: 'party', start: Date.parse('2027-01-01T00:10:00+08:00'), end: Date.parse('2027-01-01T01:00:00+08:00'), hm: '00:10', icon: '🎉', name: '跨年一起玩', desc: '2–6 人传手机抽卡派对', action: 'party' },
    { key: 'poster', start: Date.parse('2027-01-01T01:00:00+08:00'), end: Date.parse('2027-01-01T02:00:00+08:00'), hm: '01:00', icon: '🖼️', name: '新年海报', desc: '生成 2027 第一张海报 · 存相册', action: 'poster' },
  ];
  function schedState(slot, t = now()) {
    if (t < slot.start) return { k: 'next', cls: 'is-next', label: '⏭ 接下来' };
    if (t < slot.end) return { k: 'now', cls: 'is-now', label: '🔥 正在进行' };
    if (t >= MIDNIGHT) return { k: 'replay', cls: 'is-replay', label: '🎮 还能玩' };
    return { k: 'done', cls: 'is-done', label: '✅ 已结束' };
  }
  function schedHead(t = now()) {
    if (t >= MIDNIGHT) {
      if (t <= END && !isNewYearDay(t)) { const tl = tailDaysLeft(t); return { title: '🗓️ 跨年时间表 · 还能玩', sub: (tl <= 1 ? '活动今天最后一天' : '活动还剩 ' + tl + ' 天') + ' · 每一档现在都还能玩' }; }
      return { title: '🗓️ 跨年时间表 · 还能玩', sub: '零点已过 · 每一档现在都还能玩' };
    }
    if (isYearEndDay(t)) return { title: '🗓️ 今晚跨年时间表', sub: '12-31 晚 → 1-1 凌晨 · 点卡片直接去' };
    if (isEveDay(t)) return { title: '🗓️ 明晚跨年时间表', sub: '12-31 晚 → 1-1 凌晨 · 明晚见' };
    return { title: '🗓️ 跨年时间表', sub: '12-31 晚 → 1-1 凌晨' };
  }
  function renderSched() {
    const t = now(), hd = schedHead(t);
    const wrap = el('section', 'ny-section ny-sched'); wrap.id = 'nySched';
    const head = el('div', 'ny-section-head');
    const h2 = el('h2', '', hd.title); h2.id = 'nySchedTitle';
    const sb = el('span', '', hd.sub); sb.id = 'nySchedSub';
    head.append(h2, sb);
    const row = el('div', 'ny-sched-row'); row.id = 'nySchedRow';
    SCHED.forEach((slot) => {
      const st = schedState(slot, t);
      const c = el('button', 'ny-sched-card ' + st.cls); c.type = 'button';
      c.dataset.action = slot.action; c.dataset.sched = slot.key; c.dataset.schedState = st.k;
      if (st.k === 'now') c.setAttribute('aria-current', 'true');
      c.setAttribute('aria-label', slot.hm + ' ' + slot.name + ' · ' + st.label);
      const top = el('span', 'ny-sched-top');
      top.append(el('b', 'ny-sched-time', slot.hm), el('em', 'ny-sched-st', st.label));
      c.append(top, el('span', 'ny-sched-ico', slot.icon), el('b', 'ny-sched-name', slot.name), el('span', 'ny-sched-desc', slot.desc));
      row.append(c);
    });
    wrap.append(head, row, el('p', 'ny-sched-hint', '← 左右滑一滑 · 点卡片直接过去 →'));
    return wrap;
  }
  function tickSched(t) {
    const wrap = root && $('#nySched', root); if (!wrap) return;
    const hd = schedHead(t);
    const h2 = $('#nySchedTitle', wrap), sb = $('#nySchedSub', wrap);
    if (h2 && h2.textContent !== hd.title) h2.textContent = hd.title;
    if (sb && sb.textContent !== hd.sub) sb.textContent = hd.sub;
    SCHED.forEach((slot) => {
      const c = wrap.querySelector('[data-sched="' + slot.key + '"]'); if (!c) return;
      const st = schedState(slot, t);
      if (c.dataset.schedState === st.k) return;
      c.dataset.schedState = st.k;
      c.classList.remove('is-next', 'is-now', 'is-done', 'is-replay');
      c.classList.add(st.cls);
      if (st.k === 'now') c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current');
      const s = c.querySelector('.ny-sched-st'); if (s) s.textContent = st.label;
      c.setAttribute('aria-label', slot.hm + ' ' + slot.name + ' · ' + st.label);
    });
  }

  // v3.9.14（NY-18）🎲 随机玩一个 + 今日已玩 N/15：纯本机 localStorage（存 data.playDay / data.played），零接口零请求
  function playedToday(t = now()) {
    if (!data) return [];
    if (data.playDay !== dayKey(t)) return [];
    return data.played.filter((x) => PLAY_KEYS.includes(x));
  }
  function recordPlay(name) {
    if (!ready || !PLAY_KEYS.includes(name)) return;
    const k = dayKey();
    if (data.playDay !== k) { data.playDay = k; data.played = []; }
    if (!data.played.includes(name)) { data.played.push(name); save(); }
  }
  let lastRandomKey = '';
  function pickRandomPlay() {
    const cur = (root && root.dataset.page) || '';
    let pool = PLAY_KEYS.filter((k) => k !== cur);
    const played = playedToday();
    const fresh = pool.filter((k) => !played.includes(k));
    if (fresh.length) pool = fresh;
    if (pool.length > 1 && lastRandomKey) pool = pool.filter((k) => k !== lastRandomKey);
    if (!pool.length) pool = PLAY_KEYS.filter((k) => k !== cur);
    if (!pool.length) pool = PLAY_KEYS.slice();
    const pick = pool[Math.floor(Math.random() * pool.length)] || '';
    lastRandomKey = pick;
    return pick;
  }
  function updatePlayedPill(pill) {
    if (!pill) pill = root && $('#nyPlayedPill', root);
    if (!pill || !data) return;
    const k = dayKey(), played = playedToday(), n = played.length, total = PLAY_KEYS.length;
    pill.dataset.day = k; pill.dataset.n = String(n);
    pill.classList.toggle('is-full', n >= total);
    pill.replaceChildren();
    const fill = el('i', 'ny-played-fill'); fill.style.width = Math.round(n / total * 100) + '%';
    pill.append(el('span', 'ny-played-label', '今日已玩 '), el('b', 'ny-played-num', n + '/' + total), el('span', 'ny-played-ico', n >= total ? '🎉' : '🎯'), fill);
    const tip = '今日已玩 ' + n + ' / ' + total + ' 个玩法' + (n >= total ? '，全玩遍啦 🎉' : '，点一下看今天还没玩什么');
    pill.setAttribute('aria-label', tip); pill.title = tip;
  }
  function renderRandomBar() {
    const bar = el('section', 'ny-random-bar'); bar.id = 'nyRandomBar';
    const rb = el('button', 'ny-random-btn', '🎲 随机玩一个'); rb.type = 'button'; rb.id = 'nyRandomBtn'; rb.dataset.action = 'random';
    rb.setAttribute('aria-label', '随机玩一个 · 优先抽今天还没玩的玩法');
    const pill = el('button', 'ny-played-pill'); pill.type = 'button'; pill.id = 'nyPlayedPill'; pill.dataset.action = 'played';
    bar.append(rb, pill); updatePlayedPill(pill);
    return bar;
  }
  let playedTickAt = 0;
  function tickPlayed(t) {
    const pill = root && $('#nyPlayedPill', root); if (!pill) return;
    if (t - playedTickAt < 5000) return; playedTickAt = t;
    if (pill.dataset.day !== dayKey(t)) updatePlayedPill(pill);
  }

  /* v3.9.22（NY-14 后半）2027 元旦第一天 & 收尾倒计时：零点后首页 #nyHomeTime 除了大字「2027 · 新年快乐」，
     下面多一条金边玻璃胶囊「🎁 跨年活动还剩 2 天 23:59:58」每秒自己走（倒向活动结束 1 月 3 日 23:59:59）；
     1 月 3 日最后一天变「⏳ 今天最后一天 · 还剩 HH:MM:SS」高亮，最后 1 小时变「⏳ 就快收摊啦 · 还剩」。纯本机读时钟，零请求。 */
  function tailCdCopy(t = now()) {
    const ms = END - t;
    if (ms <= 0) return { label: '🏝️ 跨年活动已结束', time: '', note: '谢谢一起跨年 · 明年见', last: true };
    const total = Math.max(0, Math.ceil(ms / 1000));
    const d = Math.floor(total / 86400);
    const hms = String(Math.floor(total % 86400 / 3600)).padStart(2, '0') + ':' + String(Math.floor(total % 3600 / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
    if (d > 0) return { label: '🎁 跨年活动还剩', time: d + ' 天 ' + hms, note: isNewYearDay(t) ? '🎊 2027 元旦 · 跨年活动到 1 月 3 日 23:59' : '1 月 3 日 23:59 收摊 · 纪念章还能补领', last: false };
    if (ms <= 3600000) return { label: '⏳ 就快收摊啦 · 还剩', time: hms, note: '今晚 23:59 收摊 · 最后 1 小时，纪念章还能补领', last: true };
    return { label: '⏳ 今天最后一天 · 还剩', time: hms, note: '今晚 23:59 收摊 · 纪念章还能补领', last: true };
  }
  function tailSig(c) { return c.label + '|' + c.time + '|' + (c.last ? 1 : 0) + '|' + c.note; }
  function renderTailCd(t = now()) {
    const c = tailCdCopy(t);
    const w = el('div', 'ny-tailcd' + (c.last ? ' is-last' : '')); w.id = 'nyTailCd';
    const pill = el('div', 'ny-tailcd-pill');
    const lb = el('span', 'ny-tailcd-lb', c.label); lb.id = 'nyTailLb';
    const tm = el('b', 'ny-tailcd-tm', c.time); tm.id = 'nyTailTm'; tm.hidden = !c.time;
    const nt = el('p', 'ny-tailcd-note', c.note); nt.id = 'nyTailNote';
    pill.append(lb, tm); w.append(pill, nt); w.dataset.sig = tailSig(c);
    return w;
  }
  function syncTailCd(t, box) {
    box = box || (root && $('#nyHomeTime', root));
    if (!box) return;
    let w = $('#nyTailCd', box);
    if (!w) {
      box.classList.add('ny-cd--tail');
      if (!$('.ny-cd-done', box)) box.replaceChildren(el('div', 'ny-cd-done', '2027 · 新年快乐'));
      box.append(renderTailCd(t));
      return;
    }
    const c = tailCdCopy(t), sig = tailSig(c);
    if (w.dataset.sig === sig) return;
    w.dataset.sig = sig;
    w.classList.toggle('is-last', !!c.last);
    const lb = $('#nyTailLb', w); if (lb && lb.textContent !== c.label) lb.textContent = c.label;
    const tm = $('#nyTailTm', w); if (tm) { tm.hidden = !c.time; if (tm.textContent !== c.time) tm.textContent = c.time; }
    const nt = $('#nyTailNote', w); if (nt && nt.textContent !== c.note) nt.textContent = c.note;
  }
  // v3.9.16（NY-20）跨零点自动翻篇：首页 hero 的标题/标签/说明/主按钮以前只在 renderHome 时按 phase() 算一次 →
  // 停在首页跨过 23:55 看不到「进入海岛倒数」、跨过 00:00 还写着「2026 最后一天」。现在 tickHome 每秒比对签名，
  // 变了就原地换文案/换按钮（不整页重绘、不丢滚动位置、不重新请求）
  let homeHeroSig = '';
  function homeHeroCopy(t) {
    const ny = phase() === 'newyear', ye = isYearEndDay(t);
    const nyd = ny && isNewYearDay(t), tl = ny ? tailDaysLeft(t) : 0;
    return {
      title: ny ? '2027，新年快乐' : (ye ? '2026 最后一天 · 一起跨年' : '一起点亮昕屿'),
      tag: ny ? '🎊 2027 新年快乐' : (ye ? '🧧 2026 最后一天' : '🏮 海风跨年季'),
      sub: ny ? (nyd ? '错过零点也没关系，1 月 1–3 日都能补看烟花、补领纪念章。' : (tl <= 1 ? '跨年活动今天最后一天 · 烟花、纪念章和 2027 第一句，今晚 23:59 收摊前都还能补。' : '跨年活动还剩 ' + tl + ' 天 · 零点烟花、纪念章，还有你的 2027 第一句都还能补。')) : '12 月 31 日 23:55 全屏倒数 · 零点烟花齐放',
      desc: ny ? (tl <= 1 ? '2027 元旦 · 跨年活动今天最后一天；全部在本机完成。' : '2027 元旦 · 跨年活动还能玩 ' + tl + ' 天；全部在本机完成。') : '新玩法：烟花许愿墙 + 跨年一起玩；全部在本机完成。',
      /* v4.6.5（V4-13-8）：跨过零点后「加到日历 · 23:55 提醒我」已经是过去的时间 → 不再出现在 hero 按钮里 */
      acts: (t >= PEAK ? (ny ? '补看零点烟花' : '进入海岛倒数') + '|' : '') + '奏响新年' + (t < MIDNIGHT ? '|加到日历' : ''),
    };
  }
  function homeHeroActions(t) {
    const w = el('div', 'ny-inline-actions'); w.id = 'nyHeroActs';
    if (t >= PEAK) w.append(btn(phase() === 'newyear' ? '补看零点烟花' : '进入海岛倒数', 'ny-primary', 'countdown'));
    w.append(btn('奏响新年', 'ny-ghost', 'music'));
    if (t < MIDNIGHT) w.append(btn('加到日历', 'ny-ghost', 'calendar'));
    return w;
  }
  function syncHomeHero(t) {
    const c = homeHeroCopy(t);
    const sig = c.title + '|' + c.tag + '|' + c.sub + '|' + c.desc + '|' + c.acts;
    if (!homeHeroSig) { homeHeroSig = sig; return; }
    if (homeHeroSig === sig) return;
    homeHeroSig = sig;
    if (!root || root.dataset.page !== 'home') return;
    const h1 = $('#nyHomeTitle', root); if (h1 && h1.textContent !== c.title) h1.textContent = c.title;
    const tg = $('#nyHeroTag', root); if (tg && tg.textContent !== c.tag) tg.textContent = c.tag;
    const sb = $('#nyHeroSub', root); if (sb && sb.textContent !== c.sub) sb.textContent = c.sub;
    const ds = $('#nyHomeDesc', root); if (ds && ds.textContent !== c.desc) ds.textContent = c.desc;
    const ac = $('#nyHeroActs', root);
    if (ac && $$('button', ac).map((b) => b.textContent.trim()).join('|') !== c.acts) ac.replaceWith(homeHeroActions(t));
  }

  /* v3.9.20（NY-24）「🎊 你的 2027 第一句」：元旦期间（phase()==='newyear'，1-1 00:00 ~ 1-3 23:59）跨年首页多一张小玻璃卡——
     显示你在 2027 说的第一句话（app.js 四个发送口成功发出第一句时写本机 xy_ny27_first_v1：房间 / 私聊 / 群聊 / AI 伴侣）。
     纯本机读 localStorage，零请求；说之前显示引导卡「去说一句」→ 优先去 AI 伴侣、没有伴侣就去消息中心。 */
  const FW_KEY = 'xy_ny27_first_v1';
  function firstWordRec() { try { const r = JSON.parse(localStorage.getItem(FW_KEY) || 'null'); if (r && typeof r === 'object' && r.text) return r; } catch {} return null; }
  function firstWordSig(r) { return r ? (r.t + '|' + r.where + '|' + (r.name || '') + '|' + r.text) : ''; }
  function firstWordWhere(r) {
    if (r.where === 'ai') return '💗 对 ' + (r.name || 'ta') + ' 说的';
    if (r.where === 'dm') return r.name ? ('💬 和 ' + r.name + ' 私聊说的') : '💬 私聊说的';
    if (r.where === 'group') return '👥 群聊' + (r.name ? '「' + r.name + '」' : '') + '说的';
    return '🏠 房间' + (r.name ? '「' + r.name + '」' : '') + '说的';
  }
  function firstWordHm(t) { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function renderFirstWord() {
    if (phase() !== 'newyear') return null;
    const r = firstWordRec();
    const sec = el('section', 'ny-section ny-firstword'); sec.id = 'nyFirstWord'; sec.dataset.sig = firstWordSig(r);
    const head = el('div', 'ny-section-head');
    head.append(el('h2', '', '🎊 你的 2027 第一句'));
    if (r) {
      head.append(el('span', 'ny-firstword-tag', '已收藏 ♥'));
      sec.append(head, el('blockquote', 'ny-firstword-quote', '「' + r.text + '」'), el('p', 'ny-firstword-meta', firstWordWhere(r) + ' · 元旦 ' + firstWordHm(r.t)));
    } else {
      head.append(el('span', 'ny-firstword-tag', '还没说呢'));
      const go = btn('💬 去说一句', 'ny-ghost', 'sayhi'); go.id = 'nyFirstWordGo';
      sec.append(head, el('p', 'ny-firstword-empty', '2027 的第一句话还没说出口——去房间、私聊、群聊，或对 ta 说一句，昕屿就替你记住它。'), go);
    }
    return sec;
  }
  let fwAt = 0;
  function syncFirstWord() {
    if (!root || root.hidden || root.dataset.page !== 'home' || phase() !== 'newyear') return;
    if (now() - fwAt < 1200) return; fwAt = now();
    const cur = $('#nyFirstWord', root);
    if (!cur) {
      /* v3.9.21（NY-14 跨零点值守发现）：23:59 就停在首页的人，renderHome 是在 peak 期跑的 → 零点后首页不会重绘，
         第一句卡一直不出现。这里零点后把它补插到时间表 #nySched 后面（和重新进首页看到的位置一致；不重绘整页、不丢滚动位置） */
      const anchor = $('#nySched', root);
      const nw = anchor ? renderFirstWord() : null;
      if (anchor && nw) anchor.insertAdjacentElement('afterend', nw);
      return;
    }
    const sig = firstWordSig(firstWordRec());
    if (cur.dataset.sig === sig) return;
    const nw = renderFirstWord(); if (nw) cur.replaceWith(nw);
  }

  function renderHome() {
    page.replaceChildren();
    homeHeroSig = '';
    const hc = homeHeroCopy(now());
    const head = pageHead('HAI FENG COUNTDOWN', hc.title, hc.desc);
    const titleEl = head.querySelector('h1'); if (titleEl) titleEl.id = 'nyHomeTitle';
    const descEl = head.querySelector('.ny-page-desc'); if (descEl) descEl.id = 'nyHomeDesc';
    page.append(head);
    const nyPh = phase();
    const hero = el('section', 'ny-hero glass ny-hero--festive');
    const tag = el('div', 'ny-hero-tag', hc.tag); tag.id = 'nyHeroTag';
    const badge = el('span', 'ny-version-badge', '正式版 1.0 纪念版');
    const time = el('div', 'ny-cd'); time.id = 'nyHomeTime'; time.setAttribute('role', 'timer');
    const tn0 = now();
    if (tn0 >= MIDNIGHT) { time.classList.add('ny-cd--tail'); time.append(...countdownCells(0), renderTailCd(tn0)); }
    else time.append(...countdownCells(MIDNIGHT - tn0));
    const year = el('div', 'ny-yearbar');
    const track = el('div', 'ny-yearbar-track'); const fill = el('div', 'ny-yearbar-fill'); fill.id = 'nyYearFill';
    track.append(fill); const ytext = el('p', 'ny-yearbar-text'); ytext.id = 'nyYearText';
    year.append(track, ytext);
    const sub = el('p', '', hc.sub); sub.id = 'nyHeroSub';
    hero.append(tag, badge, time, year, sub);
    const heroActions = homeHeroActions(now());
    hero.append(heroActions); page.append(hero);
    page.append(renderRandomBar());
    page.append(renderSched());
    const fw = renderFirstWord(); if (fw) page.append(fw);
    const rdEntry = renderRiddleEntry(); if (rdEntry) page.append(rdEntry);

    const shard = section('海光碎片', '集齐 5 片解锁隐藏海报');
    const row = el('div', 'ny-shard-row');
    const names = { visit: '登岛', catch: '拾光', wish: '许愿', poster: '海报', share: '分享' };
    SHARDS.forEach((id) => { const x = el('span', 'ny-shard' + (data.shards.includes(id) ? ' is-on' : ''), '◆ ' + names[id]); x.dataset.shard = id; row.append(x); });
    const count = el('b', 'ny-shard-count', data.shards.length + ' / 5'); count.id = 'nyShardCount';
    shard.querySelector('.ny-section-head').append(count); shard.append(row); page.append(shard); markShard('visit');

    const play = section('海岛游园会', '全部离线可玩');
    const grid = el('div', 'ny-grid');
    grid.append(
      actionTile('wall', '🏮', '烟花许愿墙', '写愿望 · 放上天 · 点亮夜空'),
      actionTile('firework', '✨', '掌心烟花', '点哪炸哪 · 写你的名字'),
      actionTile('catch', '🎇', '接烟花', '15 秒触控拾光'),
      actionTile('bubbles', '🫧', '玻璃解压池', '12 颗回弹玻璃球'),
      actionTile('blindbox', '🎁', '新年翻牌', '每天 3 次本地盲盒'),
      actionTile('quiz', '🧭', '昕屿答题', '30 题题库 · 10 秒一题'),
      actionTile('rhythm', '💡', '节奏点灯塔', '踩准 500ms 节拍'),
      actionTile('match', '🤝', '双人默契题', '同一手机轮流作答'),
      actionTile('party', '🎉', '跨年一起玩', '2–6 人传手机抽卡派对'),
      actionTile('wish', '💌', '愿望时间胶囊', '写给 30 天后的自己'),
      actionTile('sign', '🌊', '新年灵感签', '40 条祝福与小行动'),
      actionTile('poster', '🖼️', '新年海报', '本地生成 · 保存相册'),
      actionTile('report', '📖', '2026 年度回忆册', '左右翻页 · 本机统计 · 存回忆卡'),
      actionTile('badges', '🏝️', '跨年纪念章', data.badges.length + ' / ' + BADGES.length + ' 已点亮'),
      actionTile('invite', '📮', '房间邀请卡', '手动复制 · 不读剪贴板')
    );
    play.append(grid); page.append(play);

    const tools = section('跨年小工具');
    const toolRow = el('div', 'ny-tool-row');
    toolRow.append(btn('去正常签到', 'ny-ghost', 'points'), btn(data.commemorativeBubble ? '关闭纪念气泡' : '开启纪念气泡', 'ny-ghost', 'skin'), btn('重置本机活动', 'ny-danger-text', 'reset'));
    tools.append(toolRow, el('p', 'ny-privacy', '隐私说明：愿望、勋章、海报和报告仅存本机。积分不翻倍、不自动签到；活动出错也不会清除登录态。'));
    page.append(tools);
    tickHome();
  }
  function countdownCells(ms) {
    if (ms <= 0) return [el('div', 'ny-cd-done', '2027 · 新年快乐')];
    const total = Math.max(0, Math.ceil(ms / 1000));
    const vals = [Math.floor(total / 86400), Math.floor(total % 86400 / 3600), Math.floor(total % 3600 / 60), total % 60];
    const labels = ['天', '时', '分', '秒'];
    return labels.map((label, i) => {
      const c = el('div', 'ny-cd-cell'); c.dataset.unit = label;
      c.append(el('b', '', String(vals[i]).padStart(2, '0')), el('span', '', label));
      return c;
    });
  }
  function updateYearBar(t) {
    const fill = $('#nyYearFill', root), tx = $('#nyYearText', root); if (!fill || !tx) return;
    const Y0 = Date.parse('2026-01-01T00:00:00+08:00'), N1 = Date.parse('2028-01-01T00:00:00+08:00');
    let pct, label;
    if (t < MIDNIGHT) {
      pct = Math.min(100, Math.max(0, (t - Y0) / (MIDNIGHT - Y0) * 100));
      const left = Math.max(0, MIDNIGHT - t), lh = Math.floor(left / 3600000), lm = Math.floor(left % 3600000 / 60000);
      label = '2026 年已走过 ' + Math.min(99.9, pct).toFixed(1) + '% · 还剩 ' + lh + ' 小时 ' + lm + ' 分';
    } else {
      pct = Math.min(100, Math.max(0, (t - MIDNIGHT) / (N1 - MIDNIGHT) * 100));
      const hrs = Math.floor((t - MIDNIGHT) / 3600000);
      label = '2027 已开始 ' + hrs + ' 小时 · 新的一年 ' + pct.toFixed(2) + '%';
    }
    fill.style.width = pct.toFixed(2) + '%';
    tx.textContent = label;
  }
  function tickHome() {
    if (!root || root.hidden || root.dataset.page !== 'home') return;
    const box = $('#nyHomeTime', root); if (!box) return;
    const t = now(), ms = MIDNIGHT - t;
    if (ms <= 0) {
      if (!box.querySelector('.ny-cd-done') || !$('#nyTailCd', box)) {
        box.classList.add('ny-cd--tail');
        box.replaceChildren(...countdownCells(0), renderTailCd(t));
      }
      syncTailCd(t, box);
    } else {
      const cells = box.querySelectorAll('.ny-cd-cell');
      if (cells.length !== 4) box.replaceChildren(...countdownCells(ms));
      else {
        const total = Math.max(0, Math.ceil(ms / 1000));
        const vals = [Math.floor(total / 86400), Math.floor(total % 86400 / 3600), Math.floor(total % 3600 / 60), total % 60];
        cells.forEach((c, i) => { const b = c.querySelector('b'); const v = String(vals[i]).padStart(2, '0'); if (b && b.textContent !== v) b.textContent = v; });
      }
    }
    updateYearBar(t);
    tickSched(t);
    tickPlayed(t);
    syncHomeHero(t);
    syncFirstWord();
  }

  function countdownText(ms) {
    if (ms <= 0) return '2027 · 新年快乐';
    const total = Math.max(0, Math.ceil(ms / 1000));
    const d = Math.floor(total / 86400), h = Math.floor(total % 86400 / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
    return (d ? d + ' 天 ' : '') + String(h).padStart(2, '0') + ' : ' + String(m).padStart(2, '0') + ' : ' + String(s).padStart(2, '0');
  }
  function renderCountdown() {
    celebratedThisOpen = false; lastCountSecond = -1;
    const after = now() >= MIDNIGHT;
    const cdHead = pageHead('ZERO O’CLOCK', after ? '新年已经靠岸' : '海岛倒数', '这一页没有输入框，不会自动弹键盘；切后台会暂停动画与声音。');
    const cdTitle = cdHead.querySelector('h1'); if (cdTitle) cdTitle.id = 'nyCountTitle';
    page.replaceChildren(cdHead);
    const stage = el('section', 'ny-countdown glass');
    const ring = el('div', 'ny-count-ring');
    const num = el('div', 'ny-count-number'); num.id = 'nyCountNumber';
    const label = el('p', '', after ? '愿新的一年，慢慢说，也有人听。' : '最后 10 秒，光环会每秒亮起一次'); label.id = 'nyCountLabel';
    ring.append(num); stage.append(ring, label);
    const actions = el('div', 'ny-inline-actions');
    actions.append(btn(after ? '🎆 全屏补看零点烟花' : '⛶ 全屏倒数', 'ny-primary', 'zero'), btn('奏响本地新年歌曲', 'ny-ghost', 'music'), btn('生成新年海报', 'ny-ghost', 'poster'));
    stage.append(actions); page.append(stage);
    de.setAttribute('data-ny-countdown-open', '1');
    unlockAudio();
    tickCountdown(true);
  }
  let lastCountSecond = -1;
  let celebratedThisOpen = false;
  function tickCountdown(first = false) {
    if (!root || root.hidden || root.dataset.page !== 'countdown' || document.hidden) return;
    const ms = MIDNIGHT - now();
    const n = $('#nyCountNumber', root); if (!n) return;
    if (ms > 0) {
      const sec = Math.ceil(ms / 1000);
      if (first || sec !== lastCountSecond) {
        lastCountSecond = sec;
        n.textContent = sec > 60 ? countdownText(ms) : String(sec);
        n.classList.remove('ny-beat'); void n.offsetWidth; n.classList.add('ny-beat');
        if (sec === 3) vibrate([30, 40, 60]);
      }
      tickTimer = setTimeout(() => tickCountdown(), 200);
    } else {
      n.textContent = '2027';
      // v3.9.16（NY-20）停在倒数页跨零点：标题/说明/主按钮也翻成元旦文案（原地改，不重绘整页）
      const tH = $('#nyCountTitle', root); if (tH && tH.textContent !== '新年已经靠岸') tH.textContent = '新年已经靠岸';
      const tL = $('#nyCountLabel', root); if (tL && tL.textContent !== '愿新的一年，慢慢说，也有人听。') tL.textContent = '愿新的一年，慢慢说，也有人听。';
      const tZ = root.querySelector('.ny-countdown [data-action="zero"]'); if (tZ && tZ.textContent !== '🎆 全屏补看零点烟花') tZ.textContent = '🎆 全屏补看零点烟花';
      if (!celebratedThisOpen) { celebratedThisOpen = true; celebrate(false); }
    }
  }
  function unlockAudio() {
    if (audioCtx) { try { audioCtx.resume(); } catch {} return; }
    try { const AC = window.AudioContext || window.webkitAudioContext; if (AC) audioCtx = new AC(); } catch {}
  }
  function bell() {
    if (!audioCtx || document.hidden) return;
    try {
      const t = audioCtx.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, i) => {
        const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
        osc.type = 'sine'; osc.frequency.value = freq;
        gain.gain.setValueAtTime(0, t + i * 0.12); gain.gain.linearRampToValueAtTime(0.07, t + i * 0.12 + 0.02); gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.12 + 1.4);
        osc.connect(gain); gain.connect(audioCtx.destination); osc.start(t + i * 0.12); osc.stop(t + i * 0.12 + 1.5);
      });
    } catch {}
  }
  function vibrate(pattern) { try { if (navigator.vibrate) navigator.vibrate(pattern); } catch {} }
  function playLocalMusic() {
    unlockAudio();
    try {
      if (!nyMusic) { nyMusic = new Audio('music/haishishanmeng.mp3'); nyMusic.preload = 'none'; nyMusic.volume = 0.5; }
      if (nyMusic.paused) { nyMusic.play().then(() => notice('新年歌曲已奏响 · 内置本地音乐')).catch(() => notice('请再点一次播放，手机需要先解锁声音')); }
      else { nyMusic.pause(); notice('新年歌曲已暂停'); }
    } catch { notice('当前手机暂时无法播放，倒数和烟花不受影响'); }
  }
  function celebrate(replay) {
    if (!replay) zeroMarkSeen();
    bell(); vibrate([40, 50, 80]);
    zeroOpen(true, !!replay);
  }
  function resizeFx() {
    const c = $('#nyFxCanvas', root); if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, Number(config.fxDprCap) || 1.25);
    c.width = Math.max(1, Math.round(innerWidth * dpr)); c.height = Math.max(1, Math.round(innerHeight * dpr));
    c.style.width = innerWidth + 'px'; c.style.height = innerHeight + 'px';
    const ctx = c.getContext('2d'); if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function clearCanvas(c) { try { const ctx = c.getContext('2d'); if (ctx) ctx.clearRect(0, 0, c.width, c.height); } catch {} }
  function startFireworks() {
    const c = $('#nyFxCanvas', root); if (!c || document.hidden) return;
    if (!motionOK()) { notice('已按当前手机设置显示静态新年祝福'); nStaticFirework(); return; }
    cancelAnimationFrame(fxRaf); particles = []; fxBursts = 0; fxStartedAt = performance.now();
    c.hidden = false; resizeFx();
    fxRaf = requestAnimationFrame(drawFireworks);
  }
  function nStaticFirework() {
    const n = $('#nyCountNumber', root); if (n) { n.textContent = '🎆 2027 🎆'; n.classList.add('ny-static-celebration'); }
  }
  function drawFireworks(ts) {
    const c = $('#nyFxCanvas', root); if (!c || document.hidden) { fxRaf = 0; return; }
    const elapsed = ts - fxStartedAt;
    const ctx = c.getContext('2d'); if (!ctx) { fxRaf = 0; c.hidden = true; return; }
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const cap = lowDevice() ? 20 : clamp(Number(config.maxParticles) || 48, 1, 48);
    const due = Math.min(9, Math.floor(elapsed / 400) + 1);
    while (fxBursts < due && elapsed < 3600) {
      const cx = innerWidth * (0.18 + randomIndex(65) / 100), cy = innerHeight * (0.12 + randomIndex(34) / 100);
      const color = SIGN_COLORS[fxBursts % SIGN_COLORS.length];
      for (let i = 0; i < 7 && particles.length < cap; i++) {
        const a = (Math.PI * 2 * i / 7) + randomIndex(20) / 100, speed = 1.2 + randomIndex(18) / 10;
        particles.push({ x: cx, y: cy, px: cx, py: cy, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed - 0.5, born: elapsed, color });
      }
      fxBursts++;
    }
    particles = particles.filter((p) => elapsed - p.born <= 700);
    for (const p of particles) {
      p.px = p.x; p.py = p.y; p.x += p.vx; p.y += p.vy; p.vy += 0.035;
      const alpha = Math.max(0, 1 - (elapsed - p.born) / 700);
      ctx.globalAlpha = alpha; ctx.strokeStyle = p.color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (elapsed >= 3600) { particles = []; c.hidden = true; clearCanvas(c); fxRaf = 0; return; }
    fxRaf = requestAnimationFrame(drawFireworks);
  }

  /* ================= v3.9.3 零点跨年时刻（12-31 23:55 全屏倒数 → 00:00 零点烟花齐放 + 祝福刷屏；纯本机，不联网） ================= */
  const ZERO_AUTO_UNTIL = MIDNIGHT + 15 * 60000;
  const ZERO_PAL = ['#FFD98A', '#FFB84D', '#FF7A9C', '#7BD88F', '#6EC6FF', '#C39BFF', '#8EE6D0', '#FFF3D0'];
  const ZERO_BLESS = [
    '🎉 2027 新年快乐！', '愿所求皆如愿，所行皆坦途', '新的一年，慢慢说，也有人听 🌊', '2027，请多多关照 ✨',
    '愿你在昕屿，遇见温暖的人', '跨年快乐！明年也要开开心心 🎆', '把 2026 的遗憾，都留在昨夜', '愿你 2027 的每一天，都有人陪你说晚安',
    '新年好呀，岛民们 🏝️', '愿新的一年，有钱有闲有人陪', '2027，一起去更远的海 ⛵', '愿所有美好，都如约而至 🎊',
    '新年第一句祝福：平安喜乐 🧧', '愿你的 2027，比烟花还绚烂', '零点已到，新的一年请满怀期待', '2026 再见，2027 你好 👋',
    '愿新年，胜旧年 🔥', '祝你所遇皆良人，所行皆花路 🌸', '跨过今晚，我们都是新一年的人啦', '愿新年的海风，把好运吹向你 🍃',
  ];
  function zeroBuild() {
    if (zero) return zero;
    zero = el('section', 'ny-zero'); zero.id = 'nyZero'; zero.hidden = true;
    zero.setAttribute('role', 'dialog'); zero.setAttribute('aria-modal', 'true'); zero.setAttribute('aria-label', '跨年零点倒数');
    const sky = el('div', 'ny-zero-sky'); sky.setAttribute('aria-hidden', 'true');
    const canvas = el('canvas', 'ny-zero-canvas'); canvas.id = 'nyZeroCanvas'; canvas.setAttribute('aria-hidden', 'true'); canvas.hidden = true;
    const bless = el('div', 'ny-zero-bless'); bless.id = 'nyZeroBless'; bless.setAttribute('aria-hidden', 'true');
    const top = el('div', 'ny-zero-top');
    const chip = el('span', 'ny-zero-chip', '🎆 2026 → 2027'); chip.id = 'nyZeroChip';
    const min = el('button', 'ny-zero-min', '去聊天'); min.id = 'nyZeroMin'; min.type = 'button'; min.dataset.zero = 'min'; min.setAttribute('aria-label', '关闭全屏倒数，先去聊天');
    top.append(chip, min);
    const main = el('div', 'ny-zero-main');
    const ring = el('div', 'ny-zero-ring'); ring.id = 'nyZeroRing'; ring.setAttribute('aria-hidden', 'true');
    const kicker = el('p', 'ny-zero-kicker', '距 2027 还有'); kicker.id = 'nyZeroKicker';
    const num = el('div', 'ny-zero-num', '05:00'); num.id = 'nyZeroNum'; num.setAttribute('role', 'timer');
    const sub = el('p', 'ny-zero-sub', '零点烟花准时燃放 · 可随时去聊天'); sub.id = 'nyZeroSub';
    main.append(ring, kicker, num, sub);
    const acts = el('div', 'ny-zero-actions'); acts.id = 'nyZeroActions'; acts.hidden = true;
    acts.append(btn('🖼️ 新年海报', 'ny-primary', null, { zero: 'poster' }), btn('🎆 再放一次', 'ny-ghost', null, { zero: 'again' }), btn('💬 去聊天', 'ny-ghost', null, { zero: 'min' }));
    /* v3.9.19（NY-23）零点层「和 ta 一起跨年」：有 AI 伴侣才出现，点了直接进 ta 的伴侣私聊 */
    const cu = el('button', 'ny-zero-cu', '💗 和 ta 一起倒数'); cu.id = 'nyZeroCu'; cu.type = 'button'; cu.dataset.zero = 'cu'; cu.hidden = true;
    zero.append(sky, canvas, bless, top, main, acts, cu);
    zero.addEventListener('click', zeroHandleClick);
    document.body.appendChild(zero);
    return zero;
  }
  /* v3.9.19（NY-23）零点层的「ta」= 最近聊过的 AI 好友（读本机 xy_ai_chat_ 最后一条，零请求）；没有 AI 好友就不出现 */
  function zeroBuddy() {
    const list = (app() && app().state && app().state.ais) || [];
    if (!list.length) return null;
    let best = null, bestTs = -1;
    for (const ai of list) {
      if (!ai || ai.id == null) continue;
      let ts = 0;
      try { const arr = JSON.parse(localStorage.getItem('xy_ai_chat_' + ai.id) || '[]'); if (Array.isArray(arr) && arr.length) ts = Number(arr[arr.length - 1].ts) || 0; } catch {}
      if (ts > bestTs) { bestTs = ts; best = ai; }
    }
    return best || list[0];
  }
  function zeroCuSync() {
    const cu = zero && $('#nyZeroCu', zero); if (!cu) return;
    const b = zeroBuddy();
    if (!b) { cu.hidden = true; return; }
    const txt = zero.classList.contains('is-newyear') ? '💗 去和 ta 说新年快乐' : '💗 和 ta 一起倒数';
    if (cu.textContent !== txt) cu.textContent = txt;
    cu.dataset.cu = b.name || 'ta';
    cu.hidden = false;
  }
  function zeroGoAi() {
    const b = zeroBuddy(), a = app();
    if (!b || !a || typeof a.openAiChat !== 'function') { toast('还没有 AI 伴侣 · 先去消息中心新建一个'); return; }
    const ny = now() >= MIDNIGHT;
    closeZero();
    if (root && !root.hidden) closeRoot(); /* 跨年活动页 / 邀请卡还开着的话一并收起，别挡着 ta 的聊天 */
    a.openAiChat(b);
    toast(ny ? ('💗 已回到 ' + (b.name || 'ta') + ' 身边 · 和 ta 说句新年快乐吧') : ('💗 已回到 ' + (b.name || 'ta') + ' 身边 · 和 ta 一起倒数'));
  }
  function zeroMarkSeen() {
    if (!ready || !data || data.midnightSeen) return false;
    data.midnightSeen = true; save(); unlock('midnight');
    return true;
  }
  function zeroShouldAuto(t = now()) {
    if (!(ready && runtimeEnabled && !document.hidden && data && !(zero && !zero.hidden))) return false;
    /* v3.9.19（NY-23）：23:55 的倒数弹过一次后，就算中途「去聊天」关掉，零点烟花也会为 ta 再准时炸开（只要还没看过零点时刻） */
    if (t >= MIDNIGHT) return t <= ZERO_AUTO_UNTIL && !data.midnightSeen;
    return t >= PEAK && !data.zeroAutoShown;
  }
  function tickZero() {
    if (!zeroShouldAuto()) return;
    zeroOpen(true);
  }
  function zeroOpen(auto = false, replay = false) {
    if (!ready || !runtimeEnabled || !activeAt()) return false;
    zeroBuild();
    if (auto && data && !data.zeroAutoShown) { data.zeroAutoShown = true; save(); }
    zero.hidden = false;
    zeroAuto = !!auto;
    de.setAttribute('data-ny-zero-open', '1');
    if (now() >= MIDNIGHT) {
      if (!replay && data && !data.midnightSeen) { zeroMarkSeen(); zeroEnterNewyear('零点烟花为你绽放 · 点亮纪念章「倒数见证人」'); }
      else zeroEnterNewyear(replay ? '再放一次零点烟花 · 2027 新年快乐' : '零点烟花为你绽放 · 2027 新年快乐');
    } else zeroEnterCount();
    return true;
  }
  function zeroEnterCount() {
    zeroMode = 'count'; zeroLoopMode = 'show';
    zero.classList.remove('is-newyear', 'is-static'); zero.dataset.fx = '';
    cancelAnimationFrame(zeroRaf); zeroRaf = 0; zeroLastTs = 0; zeroParts = []; zeroRockets = [];
    clearTimeout(zeroBlessTimer); zeroBlessTimer = 0; clearTimeout(zeroActTimer); zeroActTimer = 0;
    const c = $('#nyZeroCanvas', zero); if (c) { c.hidden = true; clearCanvas(c); }
    const box = $('#nyZeroBless', zero); if (box) box.replaceChildren();
    const acts = $('#nyZeroActions', zero); if (acts) acts.hidden = true;
    const chip = $('#nyZeroChip', zero); if (chip) chip.textContent = '🎆 2026 → 2027';
    const ring = $('#nyZeroRing', zero); if (ring) ring.style.setProperty('--p', '0');
    const num = $('#nyZeroNum', zero); if (num) num.className = 'ny-zero-num';
    zeroLastSec = -1;
    zeroTick(true);
    zeroCuSync();
  }
  function zeroLookNewyear(subText) {
    zero.classList.remove('is-static'); zero.dataset.fx = '';
    zero.classList.add('is-newyear');
    const chip = $('#nyZeroChip', zero); if (chip) chip.textContent = '🎉 2027 已到';
    const kicker = $('#nyZeroKicker', zero); if (kicker) kicker.textContent = '2027 · 新年快乐';
    const num = $('#nyZeroNum', zero);
    if (num) { num.className = 'ny-zero-num'; void num.offsetWidth; num.classList.add('is-year', 'is-beat'); num.textContent = '2027'; }
    const sub = $('#nyZeroSub', zero); if (sub) sub.textContent = subText;
    const acts = $('#nyZeroActions', zero); if (acts) acts.hidden = true;
    zeroCuSync();
    clearTimeout(zeroActTimer);
    zeroActTimer = setTimeout(() => { const a = zero && $('#nyZeroActions', zero); if (a && zero && !zero.hidden && zeroMode === 'newyear') a.hidden = false; zeroCuSync(); }, reducedMotion() ? 900 : 5200);
  }
  function zeroEnterNewyear(subText) {
    zeroMode = 'newyear';
    clearTimeout(zeroTimer); zeroTimer = 0;
    zeroLookNewyear(subText || '零点烟花为你绽放 · 2027 新年快乐');
    zeroStartShow();
    zeroBlessStart();
  }
  function zeroTick(first = false) {
    if (!zero || zero.hidden || document.hidden) return;
    /* v3.9.19：AI 好友是登录后空闲时才补齐的 → 倒数页开着期间，胶囊还没出来就顺手再对一次（出来之后就不再算了） */
    const cu0 = $('#nyZeroCu', zero); if (cu0 && cu0.hidden) zeroCuSync();
    clearTimeout(zeroTimer); zeroTimer = 0;
    const ms = MIDNIGHT - now();
    if (ms > 0) {
      const total = Math.max(0, Math.ceil(ms / 1000));
      if (first || total !== zeroLastSec) { zeroLastSec = total; zeroPaintCount(total, ms); }
      zeroTimer = setTimeout(() => zeroTick(), 200);
    } else zeroMidnight();
  }
  function zeroPaintCount(total, ms) {
    const num = $('#nyZeroNum', zero); if (!num) return;
    const single = total <= 10;
    const txt = single ? String(total) : String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
    if (num.textContent !== txt) num.textContent = txt;
    num.classList.toggle('is-big', single);
    num.classList.toggle('is-hot', total <= 3);
    if (single) { num.classList.remove('is-beat'); void num.offsetWidth; num.classList.add('is-beat'); }
    const kicker = $('#nyZeroKicker', zero); if (kicker) kicker.textContent = total > 60 ? '距 2027 还有' : (total > 10 ? '最后一分钟' : (total > 3 ? '一起倒数' : '准备跨年'));
    const sub = $('#nyZeroSub', zero); if (sub) sub.textContent = total > 60 ? '零点烟花准时燃放 · 可随时去聊天' : (total > 3 ? '举起手机 · 和昕屿一起倒数' : '2026 的最后几秒……');
    const ring = $('#nyZeroRing', zero); if (ring) ring.style.setProperty('--p', clamp(1 - Math.max(0, ms) / (MIDNIGHT - PEAK), 0, 1).toFixed(3));
    if (total === 3) vibrate([30, 40, 60]);
  }
  function zeroMidnight() {
    clearTimeout(zeroTimer); zeroTimer = 0;
    const first = zeroMarkSeen();
    bell(); vibrate([40, 50, 80, 50, 120]);
    zeroEnterNewyear(first ? '零点烟花为你绽放 · 点亮纪念章「倒数见证人」' : '零点烟花为你绽放 · 2027 新年快乐');
  }
  function zeroResize() {
    const c = zero && $('#nyZeroCanvas', zero); if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, Number(config.fxDprCap) || 1.25);
    zeroW = Math.max(1, innerWidth); zeroH = Math.max(1, innerHeight);
    c.width = Math.round(zeroW * dpr); c.height = Math.round(zeroH * dpr);
    const ctx = c.getContext('2d'); if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function zeroRocket() {
    return { x: zeroW * (0.12 + randomIndex(76) / 100), y: zeroH + 12, ty: zeroH * (0.14 + randomIndex(26) / 100), vx: (randomIndex(9) - 4) * 0.14, vy: -(zeroH * (0.0085 + randomIndex(22) / 10000)), color: ZERO_PAL[randomIndex(ZERO_PAL.length)] };
  }
  function zeroBurst(x, y, color, low) {
    const cap = low ? 200 : 440, n = low ? 18 : 34;
    if (zeroParts.length + n > cap) zeroParts.splice(0, zeroParts.length + n - cap);
    const bi = Math.max(0, ZERO_PAL.indexOf(color));
    for (let i = 0; i < n; i++) {
      const a = Math.PI * 2 * i / n + randomIndex(14) / 100;
      const sp = (1.8 + randomIndex(26) / 10) * (i % 2 ? 1 : 0.6);
      zeroParts.push({ x, y, px: x, py: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.25, age: 0, life: 40 + randomIndex(26), color: i % 4 === 0 ? '#FFF7DE' : ZERO_PAL[(bi + (i % 3)) % ZERO_PAL.length], w: i % 3 === 0 ? 2.6 : 1.7 });
    }
  }
  function zeroStartShow() {
    const c = zero && $('#nyZeroCanvas', zero); if (!c) return;
    if (reducedMotion()) { zero.classList.add('is-static'); zero.dataset.fx = 'static'; return; }
    cancelAnimationFrame(zeroRaf); zeroRaf = 0;
    zeroParts = []; zeroRockets = [];
    c.hidden = false; zeroResize();
    zeroLoopMode = 'show'; zeroShowStart = performance.now(); zeroLastTs = 0; zeroNextLaunch = 0;
    zero.dataset.fx = 'running';
    zeroRaf = requestAnimationFrame(zeroLoop);
  }
  function zeroAmbientStart() {
    if (zeroRaf || reducedMotion()) return;
    const c = zero && $('#nyZeroCanvas', zero); if (!c) return;
    c.hidden = false; zeroResize();
    zeroLoopMode = 'ambient'; zeroLastTs = 0; zero.dataset.fx = 'ambient';
    zeroRaf = requestAnimationFrame(zeroLoop);
  }
  function zeroLoop(ts) {
    const c = zero && $('#nyZeroCanvas', zero);
    if (!c || !zero || zero.hidden || document.hidden) { zeroRaf = 0; return; }
    const ctx = c.getContext('2d'); if (!ctx) { zeroRaf = 0; return; }
    const show = zeroLoopMode === 'show';
    if (!zeroLastTs) zeroLastTs = ts;
    const dt = Math.min(2.2, Math.max(0.3, (ts - zeroLastTs) / 16.667)); zeroLastTs = ts;
    const elapsed = show ? ts - zeroShowStart : 99999, low = lowDevice();
    if (show && elapsed < 16000 && ts >= zeroNextLaunch) {
      zeroRockets.push(zeroRocket());
      if (elapsed < 600) zeroRockets.push(zeroRocket(), zeroRocket());
      zeroNextLaunch = ts + (elapsed < 6500 ? 230 + randomIndex(110) : 850 + randomIndex(500));
    }
    ctx.clearRect(0, 0, zeroW, zeroH);
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (let i = zeroRockets.length - 1; i >= 0; i--) {
      const r = zeroRockets[i];
      r.x += r.vx * dt; r.y += r.vy * dt; r.vy += 0.1 * dt;
      ctx.globalAlpha = 0.9; ctx.strokeStyle = r.color; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(r.x, r.y + 16 * dt); ctx.lineTo(r.x, r.y); ctx.stroke();
      if (r.y <= r.ty || r.vy >= -1) { zeroRockets.splice(i, 1); zeroBurst(r.x, r.y, r.color, low); }
    }
    for (let i = zeroParts.length - 1; i >= 0; i--) {
      const p = zeroParts[i];
      p.px = p.x; p.py = p.y;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const drag = Math.pow(0.985, dt);
      p.vx *= drag; p.vy = p.vy * drag + 0.055 * dt; p.age += dt;
      if (p.age >= p.life) { zeroParts.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, 1 - p.age / p.life) * 0.95; ctx.strokeStyle = p.color; ctx.lineWidth = p.w;
      ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if ((!zeroRockets.length && !zeroParts.length && (!show || elapsed > 16500)) || (show && elapsed > 28000)) {
      zeroRaf = 0; zeroLastTs = 0; ctx.clearRect(0, 0, zeroW, zeroH); c.hidden = true;
      zero.dataset.fx = 'done';
      return;
    }
    zeroRaf = requestAnimationFrame(zeroLoop);
  }
  function zeroPopAt(x, y) {
    if (reducedMotion()) return;
    const low = lowDevice();
    zeroBurst(x, y, ZERO_PAL[randomIndex(ZERO_PAL.length)], low);
    zeroBurst(x + randomIndex(30) - 15, y - 14, ZERO_PAL[randomIndex(ZERO_PAL.length)], low);
    if (zero && !zeroRaf) zeroAmbientStart();
  }
  function zeroBlessPool() {
    const pool = ZERO_BLESS.slice();
    if (data && data.wall && data.wall.length) data.wall.slice(0, 6).forEach((w) => { if (w && w.text) pool.unshift('🏮 你的愿望：' + String(w.text).slice(0, 24)); });
    return pool;
  }
  function zeroBlessSpawn(pool, delay) {
    const box = zero && $('#nyZeroBless', zero); if (!box) return;
    while (box.children.length >= 8) box.removeChild(box.firstChild);
    const item = el('span', 'ny-zero-msg ny-zero-msg--' + ['g', 'p', 'b'][randomIndex(3)], pool[zeroBlessSeq % pool.length]);
    zeroBlessSeq++;
    const lane = zeroBlessSeq % 8; item.style.top = (lane < 4 ? 8 + lane * 5 : 66 + (lane - 4) * 4) + (randomIndex(3) - 1) + '%';
    item.style.animationDuration = (7.5 + randomIndex(30) / 10).toFixed(1) + 's';
    if (delay) item.style.animationDelay = delay.toFixed(2) + 's';
    box.appendChild(item);
  }
  function zeroBlessStart() {
    const box = zero && $('#nyZeroBless', zero); if (!box) return;
    clearTimeout(zeroBlessTimer); zeroBlessTimer = 0; box.replaceChildren(); zeroBlessSeq = 0;
    if (reducedMotion()) return;
    const pool = zeroBlessPool();
    for (let i = 0; i < 4; i++) zeroBlessSpawn(pool, i * 0.18);
    const next = () => {
      if (!zero || zero.hidden || document.hidden || zeroMode !== 'newyear') { zeroBlessTimer = 0; return; }
      zeroBlessSpawn(pool, 0);
      zeroBlessTimer = setTimeout(next, 480 + randomIndex(420));
    };
    zeroBlessTimer = setTimeout(next, 700);
  }
  function zeroHandleClick(e) {
    const b = e.target.closest('[data-zero]');
    if (b) {
      const act = b.dataset.zero;
      if (act === 'min') closeZero();
      else if (act === 'cu') { zeroGoAi(); return; }
      else if (act === 'again') { if (zeroMode === 'newyear' && zero) { zeroStartShow(); zeroBlessStart(); const a = $('#nyZeroActions', zero); if (a) a.hidden = false; } }
      else if (act === 'poster') { closeZero(); openRoot('poster'); }
      return;
    }
    if (zeroMode === 'newyear') zeroPopAt(e.clientX, e.clientY);
  }
  function closeZero() {
    if (!zero || zero.hidden) return;
    zero.hidden = true;
    de.removeAttribute('data-ny-zero-open');
    clearTimeout(zeroTimer); zeroTimer = 0;
    clearTimeout(zeroBlessTimer); zeroBlessTimer = 0;
    clearTimeout(zeroActTimer); zeroActTimer = 0;
    cancelAnimationFrame(zeroRaf); zeroRaf = 0; zeroLastTs = 0;
    zeroParts = []; zeroRockets = [];
    const c = $('#nyZeroCanvas', zero); if (c) { c.hidden = true; clearCanvas(c); }
    const box = $('#nyZeroBless', zero); if (box) box.replaceChildren();
    zero.classList.remove('is-newyear', 'is-static');
    zeroMode = 'idle';
  }
  function zeroPause() {
    cancelAnimationFrame(zeroRaf); zeroRaf = 0; zeroLastTs = 0;
    clearTimeout(zeroTimer); zeroTimer = 0;
    clearTimeout(zeroBlessTimer); zeroBlessTimer = 0;
  }

  /* ================= v3.8.7 掌心烟花（纯本机 Canvas 小游戏：点哪炸哪 / 拖动画星河 / 长按大烟花 / 文字烟花 / 8 秒齐放 / 存图） ================= */
  const FW_W = 360, FW_H = 450;
  const FW_PALETTES = [
    { id: 'sea', name: '海蓝', colors: ['#7FD0FF', '#B8ECFF', '#4CA6FF', '#EAF8FF'] },
    { id: 'sakura', name: '樱花', colors: ['#FFB3CB', '#FF8FB1', '#FFE0EB', '#FFC9B0'] },
    { id: 'gold', name: '鎏金', colors: ['#FFD98A', '#FFEBB8', '#FFB84D', '#FFF7DE'] },
    { id: 'aurora', name: '极光', colors: ['#8EE6D0', '#C6B8FF', '#7FD0FF', '#B8FF9E'] },
    { id: 'candy', name: '彩虹', colors: ['#FF7A9C', '#FFD166', '#7BD88F', '#6EC6FF', '#C39BFF'] },
  ];
  const FW_PATTERNS = [['peony', '牡丹'], ['heart', '爱心'], ['star', '五角星'], ['smile', '笑脸'], ['willow', '金柳']];

  function renderFirework() {
    page.replaceChildren(pageHead('PALM FIREWORKS', '掌心烟花 · 自己放', '全部在这台手机里燃烧：不联网、不加积分、不写服务器。'));
    const wrap = section('烟花工坊', '点一下天空就开一朵');
    const stage = el('div', 'ny-fw-stage');
    const c = el('canvas', 'ny-fw-canvas'); c.id = 'nyFwCanvas'; c.width = 720; c.height = 900; c.setAttribute('aria-label', '掌心烟花画布');
    const hint = el('div', 'ny-fw-hint', '点天空 → 放一朵 · 按住拖 → 画星河 · 长按松手 → 超级大烟花');
    stage.append(c, hint);
    const patRow = el('div', 'ny-fw-row');
    FW_PATTERNS.forEach(([id, name], i) => {
      const b = el('button', 'ny-chip ny-fw-chip' + (i === 0 ? ' is-on' : ''), name); b.type = 'button';
      b.dataset.action = 'fw-pattern'; b.dataset.fwPattern = id; patRow.append(b);
    });
    const palRow = el('div', 'ny-fw-row ny-fw-pals');
    FW_PALETTES.forEach((p, i) => {
      const b = el('button', 'ny-chip ny-fw-chip ny-fw-pal' + (i === 0 ? ' is-on' : ''), p.name); b.type = 'button';
      b.dataset.action = 'fw-palette'; b.dataset.fwPalette = p.id; b.style.setProperty('--dot', p.colors[0]); palRow.append(b);
    });
    const textRow = el('div', 'ny-fw-textrow');
    const ti = el('input', 'ny-text-input ny-fw-input'); ti.id = 'nyFwText'; ti.type = 'text'; ti.maxLength = 6; ti.placeholder = '写 1~6 个字，放到天上（不填就用昵称）';
    ti.setAttribute('aria-label', '文字烟花内容'); ti.autocomplete = 'off';
    const tb = btn('✨ 放上天空', 'ny-primary', 'fw-text');
    textRow.append(ti, tb);
    const actRow = el('div', 'ny-inline-actions ny-fw-acts');
    actRow.append(btn('🎆 8 秒齐放', 'ny-primary', 'fw-show'), btn('💾 存成图片', 'ny-ghost', 'fw-save'), btn('🔊 音效：开', 'ny-ghost', 'fw-sound'));
    wrap.append(stage, patRow, palRow, textRow, actRow, el('p', 'ny-privacy', '提示：烟花只画在屏幕画布上；「存成图片」保存到系统下载/相册，不会上传。'));
    page.append(wrap);
    fwStartStudio();
  }

  function fwStartStudio() {
    const c = $('#nyFwCanvas', root); if (!c) return;
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    const s = fwSession = { c, ctx, rockets: [], parts: [], lastTs: 0, pattern: 'peony', palette: 0, sound: true, bursts: 0, firstBurst: false,
      drag: null, holdTimer: 0, holdBig: false, showUntil: 0, nextShow: 0, noise: null };
    const pts = (e) => { const r = c.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) * FW_W / r.width, 6, FW_W - 6), y: clamp((e.clientY - r.top) * FW_H / r.height, 6, FW_H - 6) }; };
    c.onpointerdown = (e) => {
      if (s.drag) return;
      unlockAudio();
      const p = pts(e); try { c.setPointerCapture(e.pointerId); } catch {}
      s.drag = { id: e.pointerId, sx: p.x, sy: p.y, x: p.x, y: p.y, moved: false, lastSpark: 0 };
      s.holdBig = false; clearTimeout(s.holdTimer);
      s.holdTimer = setTimeout(() => { if (s.drag && !s.drag.moved) { s.holdBig = true; vibrate(20); notice('松手，放一朵超级大烟花'); } }, 520);
    };
    c.onpointermove = (e) => {
      const d = s.drag; if (!d || d.id !== e.pointerId) return;
      const p = pts(e); d.x = p.x; d.y = p.y;
      if (Math.hypot(p.x - d.sx, p.y - d.sy) > 14) { d.moved = true; clearTimeout(s.holdTimer); s.holdBig = false; }
      if (!d.moved) return;
      const t = now(); if (t - d.lastSpark < 26) return; d.lastSpark = t;
      const pal = FW_PALETTES[s.palette] || FW_PALETTES[0];
      for (let i = 0; i < 3 && s.parts.length < 300; i++) s.parts.push({ x: p.x + (Math.random() - .5) * 6, y: p.y + (Math.random() - .5) * 6, px: p.x, py: p.y, vx: (Math.random() - .5) * .8, vy: .28 + Math.random() * .55, age: 0, life: 520 + randomIndex(380), size: 1.4 + Math.random() * 1.4, color: pal.colors[randomIndex(pal.colors.length)], drag: .97, grav: .012 });
    };
    const end = (e) => {
      const d = s.drag; if (!d || d.id !== e.pointerId) return;
      s.drag = null; clearTimeout(s.holdTimer);
      if (e.type === 'pointercancel') return;
      const p = pts(e);
      if (d.moved) { fwBurst(s, p.x, p.y, s.pattern, 0.72); fwSfx(s, 'boom'); }
      else if (s.holdBig) { fwBurst(s, p.x, p.y, 'willow', 1.25); fwBurst(s, p.x, p.y, s.pattern, 1); fwSfx(s, 'big'); }
      else { fwLaunch(s, p.x, p.y, s.pattern, ''); fwSfx(s, 'launch'); }
    };
    c.onpointerup = end; c.onpointercancel = end;
    fwRaf = requestAnimationFrame(fwLoop);
  }

  function fwLaunch(s, tx, ty, pattern, text) {
    if (!s || s.rockets.length >= 5) return;
    const x0 = clamp(FW_W / 2 + (tx - FW_W / 2) * .22 + (randomIndex(21) - 10) * 3, 26, FW_W - 26), y0 = FW_H - 4;
    s.rockets.push({ x0, y0, x: x0, y: y0, px: x0, py: y0, tx, ty, t: 0, dur: 500 + randomIndex(220), pattern: pattern || 'peony', text: text || '' });
  }

  function fwTextPoints(text) {
    const chars = String(text || '').trim().slice(0, 6); if (!chars) return [];
    try {
      const oc = document.createElement('canvas'); oc.width = 300; oc.height = 100;
      const g = oc.getContext('2d'); if (!g) return [];
      let size = 78, font = (z) => '900 ' + z + 'px "PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif';
      g.font = font(size);
      const w = g.measureText(chars).width; if (w > 292) { size = Math.max(26, Math.floor(size * 292 / w)); g.font = font(size); }
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(chars, 150, 52);
      const img = g.getImageData(0, 0, 300, 100).data, step = lowDevice() ? 5 : 4, pts = [];
      for (let yy = 2; yy < 100; yy += step) for (let xx = 0; xx < 300; xx += step) if (img[(yy * 300 + xx) * 4 + 3] > 120) pts.push({ x: (xx - 150) * .82, y: (yy - 52) * .82 });
      if (pts.length > 180) { const keep = [], r = pts.length / 180; for (let i = 0; i < 180; i++) keep.push(pts[Math.floor(i * r)]); return keep; }
      return pts;
    } catch { return []; }
  }

  function fwBurst(s, x, y, pattern, scale, text) {
    if (!s) return;
    s.bursts++;
    if (!s.firstBurst) { s.firstBurst = true; unlock('firework'); }
    scale = scale || 1;
    const pal = FW_PALETTES[s.palette] || FW_PALETTES[0], cols = pal.colors, cap = lowDevice() ? 180 : 330;
    const push = (o) => { if (s.parts.length < cap) s.parts.push(Object.assign({ x, y, px: x, py: y, vx: 0, vy: 0, age: 0, life: 1000 + randomIndex(360), size: 1.8, drag: .972, grav: .024, color: cols[randomIndex(cols.length)] }, o)); };
    if (pattern === 'text') {
      const pts = fwTextPoints(text || '2027'); const cy = y - 12; let ok = pts.length > 0;
      if (ok) { pts.forEach((p, i) => push({ sx: x + (Math.random() - .5) * 8, sy: cy + (Math.random() - .5) * 8, tx: x + p.x, ty: cy + p.y, life: 2500, size: 2.3, color: i % 3 === 0 ? '#FFFFFF' : cols[i % cols.length], seed: i * .7 })); return; }
      pattern = 'peony';
    }
    const n0 = lowDevice() ? 28 : 52;
    if (pattern === 'heart') {
      for (let i = 0; i < n0; i++) {
        const t = Math.PI * 2 * i / n0, hx = 16 * Math.pow(Math.sin(t), 3), hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
        push({ vx: hx * .085 * scale, vy: hy * .085 * scale, grav: .012, drag: .958, life: 1250 + randomIndex(320), size: 2.2, color: i % 4 === 0 ? '#FFEAF2' : cols[i % cols.length] });
      }
    } else if (pattern === 'star') {
      const v = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 7 : 17; v.push([Math.cos(a) * r, Math.sin(a) * r]); }
      for (let i = 0; i < 10; i++) { const a = v[i], b = v[(i + 1) % 10]; for (let k = 0; k < 3; k++) { const f = k / 3, px = a[0] + (b[0] - a[0]) * f, py = a[1] + (b[1] - a[1]) * f; push({ vx: px * .105 * scale, vy: py * .105 * scale, grav: .016, drag: .96, life: 1150 + randomIndex(300), size: 2.1, color: i % 2 ? cols[1] : cols[0] }); } }
    } else if (pattern === 'smile') {
      for (let i = 0; i < 24; i++) { const a = Math.PI * 2 * i / 24; push({ vx: Math.cos(a) * 1.9 * scale, vy: Math.sin(a) * 1.9 * scale, grav: .014, drag: .96, life: 1150, size: 2, color: cols[0] }); }
      push({ vx: -.55 * scale, vy: -.85 * scale, grav: .01, drag: .96, life: 1150, size: 3, color: '#FFFFFF' }); push({ vx: .55 * scale, vy: -.85 * scale, grav: .01, drag: .96, life: 1150, size: 3, color: '#FFFFFF' });
      for (let i = 0; i < 9; i++) { const a = Math.PI * .2 + i * Math.PI * .067; push({ vx: Math.cos(a) * 1.15 * scale, vy: Math.sin(a) * 1.15 * scale, grav: .012, drag: .96, life: 1150, size: 2.1, color: cols[1] }); }
    } else if (pattern === 'willow') {
      const n = lowDevice() ? 30 : 48;
      for (let i = 0; i < n; i++) { const a = Math.PI * 2 * i / n + Math.random() * .2, sp = (1.3 + Math.random() * 2.1) * scale; push({ vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - .5, grav: .045, drag: .985, life: 1900 + randomIndex(700), size: 2.4, color: ['#FFD98A', '#FFE9B0', '#FFF4D6', '#FFC766'][i % 4] }); }
    } else {
      for (let i = 0; i < n0; i++) { const a = Math.PI * 2 * i / n0 + Math.random() * .1, sp = (.9 + randomIndex(4) * .62) * scale; push({ vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, grav: .026, drag: .972, life: 950 + randomIndex(420), size: 1.9 }); }
    }
    push({ vx: 0, vy: 0, life: 160, size: 7, color: '#FFFFFF', drag: 1, grav: 0 });
  }

  function fwLoop(ts) {
    const s = fwSession; if (!s) { fwRaf = 0; return; }
    if (document.hidden) { fwRaf = 0; return; }
    if (!s.lastTs) s.lastTs = ts;
    const dt = clamp(ts - s.lastTs, 0, 48); s.lastTs = ts;
    const k = dt / 16.67, ctx = s.ctx;
    if (s.showUntil) {
      if (ts >= s.showUntil) { s.showUntil = 0; notice('齐放结束，接着自己放'); }
      else if (ts >= s.nextShow) {
        s.nextShow = ts + 220 + randomIndex(200);
        fwLaunch(s, 40 + randomIndex(FW_W - 80), 48 + randomIndex(170), ['peony', 'heart', 'star', 'smile', 'willow'][randomIndex(5)], '');
        if (s.showUntil - ts < 900 && randomIndex(2) === 0) fwBurst(s, 70 + randomIndex(FW_W - 140), 70 + randomIndex(150), 'peony', 1.1);
        fwSfx(s, 'launch');
      }
    }
    ctx.clearRect(0, 0, FW_W, FW_H);
    ctx.lineCap = 'round'; ctx.globalCompositeOperation = 'lighter';
    // 粒子
    for (const p of s.parts) {
      p.age += dt;
      if (p.tx !== undefined) {
        if (p.age < 300) { const f = 1 - Math.pow(1 - p.age / 300, 3); p.x = p.sx + (p.tx - p.sx) * f; p.y = p.sy + (p.ty - p.sy) * f; }
        else if (p.age < 1250) { p.x = p.tx + Math.sin((p.age + p.seed) / 170) * .45; p.y = p.ty + Math.cos((p.age + p.seed) / 200) * .45; }
        else { p.vx += (p.seed - 30) * .00006 * k; p.vy = Math.min(1.4, p.vy + .05 * k); p.x += p.vx * k; p.y += p.vy * k; }
      } else {
        p.px = p.x; p.py = p.y; p.vx *= Math.pow(p.drag, k); p.vy = p.vy * Math.pow(p.drag, k) + p.grav * k; p.x += p.vx * k; p.y += p.vy * k;
      }
    }
    s.parts = s.parts.filter((p) => p.age < p.life);
    for (const p of s.parts) {
      const a = p.tx !== undefined ? (p.age > 1700 ? Math.max(0, 1 - (p.age - 1700) / 800) : 1) : Math.max(0, 1 - p.age / p.life);
      ctx.globalAlpha = a; ctx.strokeStyle = p.color; ctx.fillStyle = p.color; ctx.lineWidth = p.size;
      ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke();
      if (p.tx !== undefined || p.size >= 2.2) ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    // 升空的烟花弹
    for (const r of s.rockets) {
      r.t += dt; const f = Math.min(1, r.t / r.dur), e = 1 - Math.pow(1 - f, 2);
      r.px = r.x; r.py = r.y; r.x = r.x0 + (r.tx - r.x0) * e; r.y = r.y0 + (r.ty - r.y0) * e;
      const pal = FW_PALETTES[s.palette] || FW_PALETTES[0], rc = pal.colors[0];
      for (let i = 0; i < 2 && s.parts.length < 320; i++) s.parts.push({ x: r.x + (Math.random() - .5) * 3, y: r.y + Math.random() * 4, px: r.x, py: r.y, vx: (Math.random() - .5) * .4, vy: .5 + Math.random() * .7, age: 0, life: 360 + randomIndex(240), size: 1.5, color: rc, drag: .96, grav: .01 });
      ctx.globalAlpha = .95; ctx.strokeStyle = rc; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(r.px, r.py); ctx.lineTo(r.x, r.y); ctx.stroke();
      ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(r.x, r.y, 2.4, 0, Math.PI * 2); ctx.fill();
      if (f >= 1) { r.done = true; fwBurst(s, r.tx, r.ty, r.pattern, 1, r.text); fwSfx(s, r.pattern === 'text' ? 'big' : 'boom'); }
    }
    s.rockets = s.rockets.filter((r) => !r.done);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    fwRaf = requestAnimationFrame(fwLoop);
  }

  function fwSfx(s, kind) {
    if (!s || !s.sound) return;
    unlockAudio();
    if (!audioCtx || audioCtx.state === 'suspended') { try { audioCtx && audioCtx.resume(); } catch {} }
    if (!audioCtx || document.hidden) return;
    try {
      const t = audioCtx.currentTime;
      if (kind === 'launch') {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(280, t); o.frequency.exponentialRampToValueAtTime(920, t + .42);
        g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.04, t + .06); g.gain.exponentialRampToValueAtTime(.0001, t + .45);
        o.connect(g); g.connect(audioCtx.destination); o.start(t); o.stop(t + .5);
      } else {
        if (!s.noise) { const len = Math.floor(audioCtx.sampleRate * .5), buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2); s.noise = buf; }
        const big = kind === 'big';
        const src = audioCtx.createBufferSource(); src.buffer = s.noise;
        const f = audioCtx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(big ? 1600 : 2400, t); f.frequency.exponentialRampToValueAtTime(260, t + .45);
        const g = audioCtx.createGain(); g.gain.setValueAtTime(big ? .2 : .1, t); g.gain.exponentialRampToValueAtTime(.0001, t + .5);
        src.connect(f); f.connect(g); g.connect(audioCtx.destination); src.start(t);
        if (big) { const o = audioCtx.createOscillator(), g2 = audioCtx.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(38, t + .5); g2.gain.setValueAtTime(.22, t); g2.gain.exponentialRampToValueAtTime(.0001, t + .6); o.connect(g2); g2.connect(audioCtx.destination); o.start(t); o.stop(t + .62); }
      }
    } catch {}
  }

  function fwLaunchText() {
    const s = fwSession; if (!s) return;
    const inp = $('#nyFwText', root); let t = ((inp && inp.value) || '').trim().slice(0, 6);
    if (!t) t = String((app() && app().state && app().state.me && app().state.me.nickname) || '2027').trim().slice(0, 6) || '2027';
    if (inp) inp.value = t;
    unlockAudio();
    fwLaunch(s, FW_W / 2, 145 + randomIndex(40), 'text', t);
    fwSfx(s, 'launch');
    notice('文字烟花升空：' + t);
  }

  function fwStartShow() {
    const s = fwSession; if (!s) return;
    unlockAudio();
    s.showUntil = performance.now() + 8000; s.nextShow = 0;
    notice('8 秒齐放，开始！');
  }

  function fwSaveImage() {
    const s = fwSession; if (!s) return;
    try {
      const out = document.createElement('canvas'); out.width = 720; out.height = 900;
      const g = out.getContext('2d'); if (!g) return;
      const sky = g.createLinearGradient(0, 0, 0, 900); sky.addColorStop(0, '#07182F'); sky.addColorStop(.55, '#0E2F55'); sky.addColorStop(1, '#17617F');
      g.fillStyle = sky; g.fillRect(0, 0, 720, 900);
      for (let i = 0; i < 70; i++) { g.globalAlpha = .25 + (i % 5) * .12; g.fillStyle = '#EAF6FF'; g.fillRect((i * 197) % 720, (i * 89) % 500, 2, 2); }
      g.globalAlpha = 1;
      g.fillStyle = 'rgba(9,32,58,.9)'; g.beginPath(); g.moveTo(0, 762); g.quadraticCurveTo(160, 718, 300, 752); g.quadraticCurveTo(420, 778, 520, 744); g.quadraticCurveTo(620, 712, 720, 756); g.lineTo(720, 900); g.lineTo(0, 900); g.closePath(); g.fill();
      g.globalCompositeOperation = 'lighter'; g.drawImage(s.c, 0, 0, 720, 900); g.globalCompositeOperation = 'source-over';
      g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,.92)';
      g.font = '700 32px "PingFang SC","Microsoft YaHei",sans-serif'; g.fillText('昕屿 · 海风跨年季', 360, 92);
      g.font = '900 74px "PingFang SC","Microsoft YaHei",sans-serif'; g.fillText('2027', 360, 176);
      g.font = '500 22px "PingFang SC","Microsoft YaHei",sans-serif'; g.fillStyle = 'rgba(214,236,255,.8)'; g.fillText('我在掌心放了一朵烟花 · ' + fmtDate(now()), 360, 856);
      const name = 'xinyu-firework-2027-' + dayKey() + '.png';
      out.toBlob(async (blob) => {
        if (!blob) { notice('保存失败，请再试一次'); return; }
        const bridge = window.XinyuNativeAudio;
        if (bridge && typeof bridge.saveMediaBase64 === 'function') {
          try { const b64 = await blobToBase64(blob); if (bridge.saveMediaBase64(b64, 'image/png', name)) { notice('烟花图片已保存到系统相册'); return; } } catch {}
        }
        downloadBlob(blob, name); notice('烟花图片已交给本机下载');
      }, 'image/png');
    } catch { notice('当前手机暂时无法导出图片'); }
  }

  function renderCatch() {
    page.replaceChildren(pageHead('15 SECOND GAME', '接住新年的光', '左右拖动小舟接住烟花；15 秒后只在本机记录最好成绩。'));
    const wrap = section('接烟花', '达到 8 分解锁纪念章');
    const info = el('p', 'ny-game-info', '点击开始后，拖动底部小舟。'); info.id = 'nyCatchInfo';
    const c = el('canvas', 'ny-game-canvas'); c.id = 'nyCatchCanvas'; c.width = 360; c.height = 420; c.setAttribute('aria-label', '接烟花游戏画布');
    const start = btn('开始 15 秒挑战', 'ny-primary', 'catch-start');
    wrap.append(info, c, start); page.append(wrap);
  }
  function startCatch() {
    if (gameSession) return;
    const c = $('#nyCatchCanvas', root); if (!c) return;
    const ctx = c.getContext('2d'); if (!ctx) return;
    const start = performance.now();
    gameSession = { start, lastSpawn: 0, drops: [], score: 0, x: 180, ended: false };
    const move = (e) => { if (!gameSession) return; const r = c.getBoundingClientRect(); gameSession.x = clamp((e.clientX - r.left) * 360 / r.width, 24, 336); };
    c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); move(e); }; c.onpointermove = move;
    const startBtn = $('[data-action="catch-start"]', root); if (startBtn) startBtn.disabled = true;
    const loop = (ts) => {
      const g = gameSession; if (!g || document.hidden) { gameRaf = 0; return; }
      const elapsed = ts - g.start;
      if (elapsed - g.lastSpawn >= 350) { g.lastSpawn = elapsed; g.drops.push({ x: 18 + randomIndex(324), y: -10, speed: 2.1 + randomIndex(15) / 10 }); }
      ctx.clearRect(0, 0, 360, 420);
      const sea = ctx.createLinearGradient(0, 0, 0, 420); sea.addColorStop(0, '#102C56'); sea.addColorStop(1, '#176F91'); ctx.fillStyle = sea; ctx.fillRect(0, 0, 360, 420);
      ctx.fillStyle = '#D7F4FF'; ctx.beginPath(); ctx.moveTo(g.x - 30, 390); ctx.lineTo(g.x + 30, 390); ctx.lineTo(g.x + 20, 404); ctx.lineTo(g.x - 20, 404); ctx.closePath(); ctx.fill();
      g.drops.forEach((d) => { d.y += d.speed; ctx.fillStyle = '#FFD98A'; ctx.beginPath(); ctx.arc(d.x, d.y, 6, 0, Math.PI * 2); ctx.fill(); });
      g.drops = g.drops.filter((d) => {
        if (d.y > 374 && d.y < 400 && Math.abs(d.x - g.x) < 34) { g.score++; return false; }
        return d.y < 425;
      });
      ctx.fillStyle = '#FFFFFF'; ctx.font = '600 18px sans-serif'; ctx.fillText('得分 ' + g.score + ' · ' + Math.max(0, Math.ceil((15000 - elapsed) / 1000)) + 's', 16, 28);
      if (elapsed >= 15000) { finishCatch(g.score); gameRaf = 0; return; }
      gameRaf = requestAnimationFrame(loop);
    };
    gameRaf = requestAnimationFrame(loop);
  }
  function finishCatch(score) {
    gameSession = null;
    data.games.catchBest = Math.max(Number(data.games.catchBest) || 0, score);
    save(); markShard('catch'); if (score >= 8) unlock('catch');
    const info = $('#nyCatchInfo', root); if (info) info.textContent = '本局 ' + score + ' 分 · 本机最佳 ' + data.games.catchBest + ' 分';
    const start = $('[data-action="catch-start"]', root); if (start) { start.disabled = false; start.textContent = '再玩一次'; }
  }

  function renderBubbles() {
    page.replaceChildren(pageHead('GLASS POP', '玻璃解压池', '点一颗，回弹一颗。没有积分排名，只有 12 次轻松。'));
    const wrap = section('点完这一池', '全部点完解锁纪念章');
    const pool = el('div', 'ny-bubble-pool'); let popped = 0;
    for (let i = 0; i < 12; i++) {
      const b = btn('', 'ny-pop-bubble'); b.type = 'button'; b.setAttribute('aria-label', '玻璃球 ' + (i + 1));
      b.style.setProperty('--i', i);
      b.addEventListener('click', () => {
        if (b.classList.contains('is-popped')) return;
        b.classList.add('is-popped'); popped++; vibrate(12);
        if (popped === 12) { data.games.bubbleDone = true; save(); unlock('bubble'); notice('一整池都轻松了'); }
      });
      pool.append(b);
    }
    wrap.append(pool); page.append(wrap);
  }

  const BOX_REWARDS = [
    ['🐳', '蓝鲸贴纸', '愿你拥有很大的梦，也有很轻的心情。'],
    ['🌙', '月色配色', '今晚不必急着回答所有问题。'],
    ['⛵', '小船贴纸', '慢慢走，也会到达自己的岛。'],
    ['🍊', '橘子晚霞', '把今天的疲惫留在昨天。'],
    ['🫧', '泡泡祝福', '愿你说的话，都有人认真听。'],
    ['🌟', '隐藏海光', '新的一年，允许自己重新开始。'],
  ];
  function trimDaily(map) {
    const keys = Object.keys(map).sort(); while (keys.length > 10) delete map[keys.shift()];
  }
  function renderBlindbox() {
    page.replaceChildren(pageHead('DAILY LITTLE LUCK', '新年翻牌盲盒', '每天三次，奖品是本地贴纸、配色和祝福，不消耗积分。'));
    const day = dayKey(), used = clamp(Number(data.draws[day]) || 0, 0, 3);
    const wrap = section('六张玻璃卡', '今天还可抽 ' + (3 - used) + ' 次');
    const grid = el('div', 'ny-box-grid'); const result = el('div', 'ny-box-result', '选一张翻开');
    BOX_REWARDS.forEach((r, i) => {
      const b = btn('?', 'ny-box-card'); b.setAttribute('aria-label', '翻开第 ' + (i + 1) + ' 张卡');
      b.addEventListener('click', throttled(() => {
        const d = dayKey(), count = clamp(Number(data.draws[d]) || 0, 0, 3);
        if (count >= 3) { notice('今天的三次已经用完，明天再来'); return; }
        data.draws[d] = count + 1; trimDaily(data.draws); save();
        const reward = BOX_REWARDS[randomIndex(BOX_REWARDS.length)];
        b.textContent = reward[0]; b.classList.add('is-open'); result.replaceChildren(el('b', '', reward[1]), el('p', '', reward[2]));
        wrap.querySelector('.ny-section-head span').textContent = '今天还可抽 ' + (3 - count - 1) + ' 次';
      }));
      grid.append(b);
    });
    wrap.append(grid, result); page.append(wrap);
  }

  const QUIZ = [
    ['昕屿的聊天消息云端默认保留多久？', ['24 小时', '48 小时', '7 天', '永久'], 1],
    ['昕屿底部导航的核心视觉是什么？', ['纯色塑料', '液态玻璃', '黑白线条', '拟物皮革'], 1],
    ['想听同一首歌，应该去哪里？', ['漂流瓶', '一起听', '积分中心', '通知中心'], 1],
    ['把心事交给海，对应哪个玩法？', ['漂流瓶', '房间周报', '语音厅', '答题'], 0],
    ['昕屿跨年的烟花在哪里计算？', ['服务器定时任务', '外部网站', '手机本机', '管理员电脑'], 2],
    ['跨年愿望胶囊默认保存在哪里？', ['服务器数据库', '手机本机', '公开频道', '剪贴板'], 1],
    ['想和朋友开麦聊天，应该去？', ['语音厅', '积分商城', '设置', '日记'], 0],
    ['手机端打开“我的”会自动弹出键盘吗？', ['会', '不会', '只在零点', '只在断网时'], 1],
    ['正式版 1.0 的内部技术版本号是？', ['1.0.0', '2.0.0', '3.6.x', '10.0'], 2],
    ['旧版客户端为什么不会把 1.0.0 当升级？', ['数字版本比较', '名字太短', '颜色不同', '服务器拒绝'], 0],
    ['跨年零点活动会主动上传海报吗？', ['会', '不会', '只上传昵称', '只上传烟花'], 1],
    ['昕屿消息可以保存到哪里减少云端压力？', ['本机归档', '服务器日志', '管理员邮箱', '公共网页'], 0],
    ['本地音乐需要占用服务器存储吗？', ['需要', '不需要', '每首都占', '只在元旦占'], 1],
    ['昕屿的英文名称是什么？', ['SEA CHAT', 'XIN ISLE', 'BLUE ROOM', 'MOON ISLAND'], 1],
    ['想换主题和气泡，应该打开？', ['主题装扮', '房间公告', '成员列表', '消息搜索'], 0],
    ['跨年的五片海光碎片包括哪一项？', ['许愿', '充值', '实名', '看广告'], 0],
    ['年度报告最多读取本机最近多少条消息？', ['50', '100', '500', '5000'], 2],
    ['海报默认会带上私聊原文吗？', ['会', '不会，需主动勾选', '总是全部', '只带密码'], 1],
    ['邀请口令如何读取？', ['自动读剪贴板', '手动粘贴', '读取通讯录', '读取定位'], 1],
    ['切到后台时，跨年动画会怎样？', ['继续满速运行', '暂停', '自动发消息', '自动签到'], 1],
    ['昕屿可以发送哪类内容？', ['图片和语音', '只能文字', '只能视频', '只能表情'], 0],
    ['跨年积分是否自动翻倍？', ['是', '否', '翻十倍', '零点清空'], 1],
    ['想撤回自己的新消息，应该？', ['打开消息操作', '退出登录', '清缓存', '重启服务器'], 0],
    ['手机端关键触控按钮建议至少多大？', ['12px', '24px', '44px', '100px'], 2],
    ['液态玻璃为了跨年活动被删除了吗？', ['删除了', '完整保留', '换成纯色', '仅电脑保留'], 1],
    ['断网时可以参加本地倒数吗？', ['可以', '不可以', '只看广告后可以', '需要管理员批准'], 0],
    ['跨年活动勋章会影响服务器积分吗？', ['会加分', '会扣分', '不影响', '会清零'], 2],
    ['如果要远程关闭活动，配置放在哪个现有文件？', ['update.json', 'db.json', '密码文件', '聊天记录'], 0],
    ['新年海报生成后会上传聊天记录吗？', ['会', '不会', '只上传密码', '只上传令牌'], 1],
    ['昕屿跨年活动延续到哪一天？', ['1 月 1 日', '1 月 3 日', '1 月 15 日', '2 月 1 日'], 1],
  ];
  function renderQuiz() {
    page.replaceChildren(pageHead('XIN ISLE QUIZ', '你是海岛新朋友，还是老司机？', '每次随机 5 题，每题 10 秒；答对 4 题解锁纪念章。'));
    const wrap = section('准备出发', '不设公开排行榜');
    wrap.append(btn('开始答题', 'ny-primary', 'quiz-start')); page.append(wrap);
  }
  function startQuiz() {
    const pool = QUIZ.map((q, i) => i).sort(() => Math.random() - 0.5).slice(0, 5);
    quizSession = { pool, index: 0, score: 0, answered: false };
    drawQuizQuestion();
  }
  function drawQuizQuestion() {
    const s = quizSession; if (!s) return;
    const q = QUIZ[s.pool[s.index]];
    page.replaceChildren(pageHead('QUESTION ' + (s.index + 1) + ' / 5', q[0], '每题 10 秒 · 当前 ' + s.score + ' 分'));
    const wrap = section('选择一个答案'); const timer = el('b', 'ny-quiz-timer', '10'); timer.id = 'nyQuizTimer';
    wrap.querySelector('.ny-section-head').append(timer);
    const opts = el('div', 'ny-quiz-options');
    q[1].forEach((text, i) => {
      const b = btn(text, 'ny-quiz-option'); b.addEventListener('click', () => answerQuiz(i, b)); opts.append(b);
    });
    wrap.append(opts); page.append(wrap);
    s.answered = false; s.deadline = performance.now() + 10000;
    clearTimeout(quizTimer); tickQuiz();
  }
  function tickQuiz() {
    const s = quizSession; if (!s || s.answered || document.hidden) return;
    const left = Math.max(0, Math.ceil((s.deadline - performance.now()) / 1000));
    const t = $('#nyQuizTimer', root); if (!t) return;
    t.textContent = left + 's';
    if (left <= 0) { answerQuiz(-1, null); return; }
    quizTimer = setTimeout(tickQuiz, 250);
  }
  function answerQuiz(choice, clicked) {
    const s = quizSession; if (!s || s.answered) return;
    s.answered = true; clearTimeout(quizTimer);
    const q = QUIZ[s.pool[s.index]], right = q[2]; if (choice === right) s.score++;
    $$('.ny-quiz-option', root).forEach((b, i) => { b.disabled = true; if (i === right) b.classList.add('is-right'); });
    if (clicked && choice !== right) clicked.classList.add('is-wrong');
    const next = btn(s.index === 4 ? '查看成绩' : '下一题', 'ny-primary'); next.style.marginTop = '16px';
    next.addEventListener('click', () => { s.index++; if (s.index >= 5) finishQuiz(); else drawQuizQuestion(); });
    page.querySelector('.ny-section').append(el('p', 'ny-quiz-answer', (choice === right ? '答对了！' : '正确答案：' + q[1][right])), next);
  }
  function finishQuiz() {
    const score = quizSession ? quizSession.score : 0; quizSession = null;
    data.games.quizBest = Math.max(Number(data.games.quizBest) || 0, score); save();
    if (score >= 4) unlock('quiz');
    page.replaceChildren(pageHead('QUIZ COMPLETE', score >= 4 ? '海岛老司机' : '海岛新朋友', '本次答对 ' + score + ' / 5 · 本机最佳 ' + data.games.quizBest + ' / 5'));
    page.append(btn('再挑战一次', 'ny-primary', 'quiz-start'));
  }

  function renderRhythm() {
    page.replaceChildren(pageHead('LIGHTHOUSE RHYTHM', '把灯塔点亮在节拍上', '每 500ms 一次呼吸，亮到中心时点击大灯塔。'));
    const stage = section('12 次节拍', '命中 8 次解锁纪念章');
    const light = btn('💡', 'ny-lighthouse', 'rhythm-hit'); light.id = 'nyLighthouse';
    const info = el('p', 'ny-game-info', '准备好后开始'); info.id = 'nyRhythmInfo';
    stage.append(light, info, btn('开始节奏挑战', 'ny-primary', 'rhythm-start')); page.append(stage);
  }
  function startRhythm() {
    if (rhythmSession) return;
    rhythmSession = { start: performance.now() + 800, hits: 0, taps: 0 };
    const b = $('[data-action="rhythm-start"]', root); if (b) b.disabled = true;
    const loop = (ts) => {
      const s = rhythmSession; if (!s || document.hidden) { rhythmRaf = 0; return; }
      const elapsed = ts - s.start, beat = Math.max(0, elapsed % 500), strength = Math.max(0, 1 - beat / 250);
      const light = $('#nyLighthouse', root); if (light) { light.style.transform = 'scale(' + (1 + strength * 0.1) + ')'; light.style.opacity = String(0.65 + strength * 0.35); }
      const info = $('#nyRhythmInfo', root); if (info) info.textContent = '命中 ' + s.hits + ' · 点击 ' + s.taps + ' / 12';
      if (elapsed >= 6500 || s.taps >= 12) { finishRhythm(); rhythmRaf = 0; return; }
      rhythmRaf = requestAnimationFrame(loop);
    };
    rhythmRaf = requestAnimationFrame(loop);
  }
  function rhythmHit() {
    const s = rhythmSession; if (!s || s.taps >= 12) return;
    const elapsed = performance.now() - s.start; if (elapsed < 0) return;
    const phase = elapsed % 500, delta = Math.min(phase, 500 - phase);
    s.taps++; if (delta <= 160) { s.hits++; vibrate(15); }
  }
  function finishRhythm() {
    const s = rhythmSession; rhythmSession = null;
    const light = $('#nyLighthouse', root); if (light) { light.style.transform = ''; light.style.opacity = ''; }
    if (!s) return;
    data.games.rhythmBest = Math.max(Number(data.games.rhythmBest) || 0, s.hits); save();
    if (s.hits >= 8) unlock('rhythm');
    const info = $('#nyRhythmInfo', root); if (info) info.textContent = '完成：命中 ' + s.hits + ' / 12 · 本机最佳 ' + data.games.rhythmBest;
    const b = $('[data-action="rhythm-start"]', root); if (b) { b.disabled = false; b.textContent = '再玩一次'; }
  }

  const MATCH_Q = [
    ['跨年夜更想做什么？', ['看烟花', '听海风', '和朋友聊天']],
    ['选一个此刻的颜色', ['海蓝', '暖金', '雾紫']],
    ['新的一年更想收获？', ['勇气', '松弛', '陪伴']],
  ];
  function renderMatch() {
    matchSession = null;
    page.replaceChildren(pageHead('TWO PEOPLE · ONE PHONE', '双人同屏默契题', 'A 先答 3 题，再把手机交给 B；答案不会显示给下一位，也不保存。'));
    page.append(btn('A 开始作答', 'ny-primary', 'match-start'));
  }
  function startMatch() { matchSession = { who: 'A', index: 0, a: [], b: [] }; drawMatch(); }
  function drawMatch() {
    const s = matchSession; if (!s) return;
    if (s.index >= 3) {
      if (s.who === 'A') {
        page.replaceChildren(pageHead('HAND OVER', '请把手机交给 B', 'A 的答案已经收好，B 看不到；准备好后由 B 继续。'));
        const b = btn('B 开始作答', 'ny-primary'); b.addEventListener('click', () => { s.who = 'B'; s.index = 0; drawMatch(); }); page.append(b); return;
      }
      const same = s.a.filter((v, i) => v === s.b[i]).length, percent = Math.round(same / 3 * 100);
      matchSession = null; unlock('sync');
      page.replaceChildren(pageHead('SAME FREQUENCY', '默契度 ' + percent + '%', same === 3 ? '三个答案完全一样，今晚很适合一起倒数。' : '答案不必完全一样，愿意了解彼此就很珍贵。'));
      page.append(btn('再测一次', 'ny-primary', 'match-start')); return;
    }
    const q = MATCH_Q[s.index];
    page.replaceChildren(pageHead(s.who + ' · QUESTION ' + (s.index + 1) + ' / 3', q[0], '只凭第一感觉选择'));
    const wrap = el('div', 'ny-quiz-options');
    q[1].forEach((text, i) => { const b = btn(text, 'ny-quiz-option'); b.addEventListener('click', throttled(() => { (s.who === 'A' ? s.a : s.b).push(i); s.index++; drawMatch(); })); wrap.append(b); });
    page.append(wrap);
  }

  function renderWish() {
    page.replaceChildren(pageHead('A LETTER TO THE FUTURE', '愿望时间胶囊', '只写在这台手机里，默认 30 天后打开；不会公开，也不会上传。'));
    const wrap = section('给未来的自己');
    if (data.capsule && data.capsule.text) {
      const c = data.capsule, canOpen = now() >= Number(c.openAfter || 0);
      if (c.opened || canOpen) {
        wrap.append(el('p', 'ny-capsule-date', '写于 ' + fmtDate(c.createdAt)), el('blockquote', 'ny-capsule-text', c.text));
        if (!c.opened) { c.opened = true; save(); }
      } else {
        wrap.append(el('div', 'ny-sealed', '🔒'), el('h3', '', '胶囊还在海风里沉睡'), el('p', '', '计划于 ' + fmtDate(c.openAfter) + ' 后开启。'));
        const early = btn('我想提前打开', 'ny-ghost');
        early.addEventListener('click', () => { c.opened = true; save(); renderWish(); });
        wrap.append(early);
      }
    } else {
      const ta = el('textarea', 'ny-wish-input'); ta.id = 'nyWishInput'; ta.maxLength = 180; ta.rows = 5; ta.readOnly = true; ta.placeholder = '点击“开始写愿望”后再输入，不会自动弹键盘'; ta.setAttribute('aria-label', '写给 30 天后的自己');
      const count = el('span', 'ny-char-count', '0 / 180'); count.id = 'nyWishCount';
      const edit = btn('开始写愿望', 'ny-ghost');
      edit.addEventListener('click', () => { ta.readOnly = false; ta.focus(); edit.remove(); });
      const saveBtn = btn('封存 30 天', 'ny-primary');
      saveBtn.addEventListener('click', throttled(() => {
        const text = ta.value.trim(); if (!text) { notice('先写下一句话吧'); return; }
        data.capsule = { text, createdAt: now(), openAfter: now() + 30 * 86400000, opened: false };
        save(); markShard('wish'); unlock('wish'); renderWish();
      }));
      const actions = el('div', 'ny-inline-actions'); actions.append(edit, saveBtn); wrap.append(ta, count, actions);
    }
    page.append(wrap);
  }

  const SIGNS = [
    '适合给老朋友发一句新年快乐。', '今天可以先完成一件很小的事。', '把语速放慢，答案会自己浮上来。', '适合整理一张最喜欢的照片。',
    '今天的勇气，足够说一句真心话。', '允许自己早点休息，不必一直在线。', '给未来的自己留一个温柔的约定。', '适合听一首很久没听的老歌。',
    '把房间收拾一角，也收拾一下心情。', '今天不必成为谁，只做自己就好。', '适合出门走走，看看真实的天空。', '可以给家人多发一个表情。',
    '把“我不行”改成“我先试试”。', '今天适合原谅一次小小的失误。', '别急着比较，你的潮汐有自己的时间。', '适合写下三件值得感谢的小事。',
    '有些答案可以留给明天。', '今天的好运，是愿意重新开始。', '给一个想念的人留一张小纸条。', '喝杯水，再继续往前走。',
    '你不需要时时刻刻都很坚强。', '适合把手机放下五分钟，听一听周围。', '把期待变小一点，把行动变具体一点。', '今天适合认真夸奖自己一次。',
    '不必赶路的时候，就看看海。', '给复杂的事情画一条最简单的第一步。', '可以拒绝让自己不舒服的安排。', '今天的你，也值得被温柔对待。',
    '把没说完的话，找一个愿意听的人说。', '适合尝试一种新的颜色。', '今天的目标：比昨天多喜欢自己一点。', '让一个重要的人知道“我在”。',
    '今天不用证明什么，也可以很闪亮。', '适合收藏一段让你安心的声音。', '别担心慢，船也有自己的风向。', '把一个小愿望拆成明天能做的一步。',
    '今天适合清理一条不再需要的负担。', '可以去看看日落，不一定要拍照。', '你的感受值得被认真听见。', '新年第一天，也可以从普通的一天开始。',
  ];
  function renderSign() {
    page.replaceChildren(pageHead('INSPIRATION, NOT FORTUNE', '新年灵感签', '只是祝福、配色和今日小行动，不做命运预测。'));
    const wrap = section('抽一缕海风'); const card = el('div', 'ny-sign-card');
    const draw = () => {
      const index = randomIndex(SIGNS.length), color = SIGN_COLORS[randomIndex(SIGN_COLORS.length)];
      data.latestSign = { text: SIGNS[index], color, day: dayKey() }; save();
      card.style.setProperty('--sign-color', color); card.replaceChildren(el('span', '', '今日幸运色'), el('i', 'ny-color-dot'), el('h2', '', SIGNS[index]));
    };
    if (data.latestSign) {
      card.style.setProperty('--sign-color', data.latestSign.color); card.replaceChildren(el('span', '', '今日幸运色'), el('i', 'ny-color-dot'), el('h2', '', data.latestSign.text));
    } else draw();
    wrap.append(card, btn('再抽一缕海风', 'ny-primary')); wrap.querySelector('button').addEventListener('click', throttled(draw)); page.append(wrap);
  }

  /* v3.9.23（NY-25）新年灯谜会：元旦限定（phase()==='newyear'，1-1 00:00 ~ 1-3 23:59）跨年首页入口卡 + 灯谜页。
     12 条灯谜（字谜 + 物谜）：点选项即判对错——猜对点亮一盏灯笼（🏮 从灰变亮），猜错亮出正确答案 + 一句解释。
     进度只存本机 data.riddleLit（已点亮的题号），零接口零请求；不改变 15 个游园会玩法与纪念章的计数。 */
  let riddleSess = null;
  const RIDDLES = [
    { q: '一口咬掉牛尾巴（打一字）', opts: ['先', '生', '告', '件'], a: 2, why: '「牛」字去掉下面那一竖（尾巴），再添一个「口」，就是「告」。' },
    { q: '十张口，一颗心（打一字）', opts: ['思', '恩', '想', '念'], a: 0, why: '把「十」放进「口」里成了「田」，下面再放一颗「心」，就是「思」。' },
    { q: '十五天（打一字）', opts: ['胖', '半', '朋', '朝'], a: 0, why: '十五天正好是「半个月」——「半」+「月」=「胖」。' },
    { q: '千里相逢（打一字）', opts: ['逢', '程', '远', '重'], a: 3, why: '「千」和「里」上下叠在一起，就是「重」。' },
    { q: '四面都是山，山山都相连（打一字）', opts: ['出', '田', '山', '川'], a: 1, why: '四个「山」字围成一圈、山脚相连，中间就成了「田」。' },
    { q: '有面没有口，有脚没有手，虽有四只脚，自己不会走（打一物）', opts: ['冰箱', '椅子', '桌子', '书架'], a: 2, why: '有桌面没有口，有四只脚却不会走——说的是桌子。' },
    { q: '身穿绿衣裳，肚里水汪汪，生的子儿多，个个黑脸膛（打一水果）', opts: ['苹果', '葡萄', '西瓜', '草莓'], a: 2, why: '绿皮、红瓤、黑籽——夏天的西瓜。' },
    { q: '小小诸葛亮，独坐军中帐，摆成八卦阵，专抓飞来将（打一动物）', opts: ['蜜蜂', '蜘蛛', '壁虎', '螳螂'], a: 1, why: '在网里坐着等飞虫的，就是蜘蛛。' },
    { q: '红公鸡，绿尾巴，身体钻到地底下，又甜又脆营养大（打一蔬菜）', opts: ['西红柿', '胡萝卜', '黄瓜', '红薯'], a: 1, why: '红根绿缨的胡萝卜，长在泥土里。' },
    { q: '一个黑孩，从不开口，要是开口，掉出舌头（打一食物）', opts: ['瓜子', '芝麻', '核桃', '花生'], a: 0, why: '黑黑的壳，一开口就掉出瓜子仁——说的是瓜子。' },
    { q: '千条线，万条线，掉到水里看不见（打一自然现象）', opts: ['雪', '雨', '雾', '冰雹'], a: 1, why: '雨丝像千条万条线，落进水里就看不见了。' },
    { q: '麻屋子，红帐子，里面住着白胖子（打一食物）', opts: ['荔枝', '花生', '核桃', '石榴'], a: 1, why: '壳是「麻屋子」，皮是「红帐子」，仁是「白胖子」——花生。' },
  ];
  function riddleLit() { return data && Array.isArray(data.riddleLit) ? data.riddleLit : []; }
  function riddleNextUnlit() { const lit = riddleLit(); for (let i = 0; i < RIDDLES.length; i++) if (!lit.includes(i)) return i; return 0; }
  function renderRiddleEntry() {
    if (phase() !== 'newyear') return null;
    const lit = riddleLit().length, total = RIDDLES.length;
    const b = btn('', 'ny-rd-entry', 'riddle'); b.id = 'nyRiddleEntry';
    const tx = el('span', 'ny-rd-entry-tx'); tx.append(el('b', '', '新年灯谜会'), el('span', '', '12 条灯谜 · 猜对点亮一盏灯笼'));
    b.append(el('span', 'ny-rd-entry-ico', '🏮'), tx, el('span', 'ny-rd-entry-st', '已点亮 ' + lit + ' / ' + total));
    b.setAttribute('aria-label', '新年灯谜会 · 已点亮 ' + lit + ' / ' + total + ' 盏灯笼');
    return b;
  }
  function renderRiddle() {
    if (!riddleSess) riddleSess = { idx: riddleNextUnlit(), picked: -1, right: 0, done: riddleLit().length >= RIDDLES.length, replay: false };
    const s = riddleSess, n = RIDDLES.length, lit = riddleLit();
    if (s.done) { renderRiddleResult(); return; }
    const r = RIDDLES[s.idx];
    page.replaceChildren(pageHead('LANTERN RIDDLES ' + (s.idx + 1) + ' / ' + n, '新年灯谜会', '元旦限定 · 猜对一条点亮一盏灯笼 · 全部在本机，零请求'));
    const wrap = section('点亮灯笼', '已点亮 ' + lit.length + ' / ' + n);
    const lamps = el('div', 'ny-rd-lamps'); lamps.id = 'nyRdLamps';
    RIDDLES.forEach((_, i) => { const l = el('span', 'ny-rd-lamp' + (lit.includes(i) ? ' is-lit' : ''), '🏮'); l.dataset.lamp = String(i); lamps.append(l); });
    const card = el('div', 'ny-rd-card'); card.id = 'nyRdCard';
    card.append(el('span', 'ny-rd-no', '第 ' + (s.idx + 1) + ' 条'), el('p', 'ny-rd-q', r.q));
    const opts = el('div', 'ny-rd-opts'); opts.id = 'nyRdOpts';
    r.opts.forEach((text, i) => { const b = btn(text, 'ny-rd-opt'); b.dataset.rdOpt = String(i); b.addEventListener('click', () => riddlePick(i)); opts.append(b); });
    card.append(opts);
    wrap.append(lamps, card);
    page.append(wrap);
  }
  function riddlePick(i) {
    const s = riddleSess; if (!s || s.done || s.picked >= 0) return;
    const r = RIDDLES[s.idx]; if (!r || i < 0 || i >= r.opts.length) return;
    s.picked = i;
    const right = i === r.a;
    const card = root && $('#nyRdCard', root); if (!card) return;
    $$('.ny-rd-opt', card).forEach((b, k) => { b.disabled = true; if (k === r.a) b.classList.add('is-right'); if (k === i && !right) b.classList.add('is-wrong'); });
    if (right) {
      if (!data.riddleLit.includes(s.idx)) { data.riddleLit.push(s.idx); save(); }
      s.right++;
      const lamp = root.querySelector('.ny-rd-lamp[data-lamp="' + s.idx + '"]'); if (lamp) lamp.classList.add('is-lit');
      const sub = root.querySelector('.ny-section-head span'); if (sub) sub.textContent = '已点亮 ' + riddleLit().length + ' / ' + RIDDLES.length;
      vibrate(15);
    }
    card.append(el('p', 'ny-rd-why' + (right ? ' is-right' : ''), (right ? '🎉 猜对啦！点亮一盏灯笼。' : '💡 正确答案是「' + r.opts[r.a] + '」。') + r.why));
    const nb = btn(s.idx >= RIDDLES.length - 1 ? '看看我点亮了几盏 →' : '下一条灯谜 →', 'ny-primary'); nb.id = 'nyRdNext';
    nb.addEventListener('click', throttled(riddleNext));
    (card.parentNode || root).append(nb);
    notice(right ? '🏮 又点亮一盏灯笼！' : '没关系，记住答案，下一条再来');
  }
  function riddleNext() {
    const s = riddleSess; if (!s || s.done) return;
    const n = RIDDLES.length, lit = riddleLit();
    let i = s.idx + 1;
    if (!s.replay) { while (i < n && lit.includes(i)) i++; }
    if (i >= n) { s.done = true; renderRiddleResult(); return; }
    s.idx = i; s.picked = -1;
    renderRiddle();
  }
  function renderRiddleResult() {
    const s = riddleSess || { right: 0 };
    const lit = riddleLit().length, n = RIDDLES.length;
    const title = lit >= n ? '灯谜大王 · 全部点亮' : (lit >= 8 ? '灯谜高手' : (lit >= 4 ? '灯谜小达人' : '灯谜气氛组'));
    page.replaceChildren(pageHead('LANTERNS ' + lit + ' / ' + n, title, '你一共点亮了 ' + lit + ' / ' + n + ' 盏灯笼' + (s.replay ? ' · 本轮猜对 ' + s.right + ' 条' : '')));
    const card = el('section', 'ny-rd-result glass');
    const lamps = el('div', 'ny-rd-lamps is-big');
    RIDDLES.forEach((_, i) => lamps.append(el('span', 'ny-rd-lamp' + (riddleLit().includes(i) ? ' is-lit' : ''), '🏮')));
    card.append(lamps, el('p', 'ny-rd-rtext', lit >= n ? '12 盏灯笼全亮啦，2027 年的第一份聪明属于你！' : '还有 ' + (n - lit) + ' 盏没亮，再来一轮就能全部点亮。'));
    page.append(card);
    const row = el('div', 'ny-inline-actions');
    const again = btn('🔁 再来一轮', 'ny-ghost'); again.id = 'nyRdAgain';
    again.addEventListener('click', throttled(() => { riddleSess = { idx: 0, picked: -1, right: 0, done: false, replay: true }; renderRiddle(); }));
    row.append(again, btn('回跨年首页', 'ny-primary', 'home'));
    page.append(row);
  }

  function downloadCalendar() {
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//XIN ISLE//New Year 2027//CN', 'BEGIN:VEVENT', 'UID:ny-2027@xinyu.local', 'DTSTAMP:20261229T000000Z', 'DTSTART:20261231T155500Z', 'DTEND:20261231T160500Z', 'SUMMARY:昕屿海风跨年倒数', 'DESCRIPTION:23:55 打开昕屿，自愿进入本地倒数页。无需联网即可看烟花。', 'BEGIN:VALARM', 'TRIGGER:-PT5M', 'ACTION:DISPLAY', 'DESCRIPTION:昕屿跨年倒数快开始了', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    downloadBlob(new Blob([ics], { type: 'text/calendar;charset=utf-8' }), 'xinyu-countdown-2027.ics');
    notice('日历文件已生成，用手机日历打开即可');
  }
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob), a = el('a'); a.href = url; a.download = filename; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result || '').split(',')[1] || ''); fr.onerror = () => reject(new Error('读取海报失败')); fr.readAsDataURL(blob); });
  }
  async function savePoster() {
    if (!posterBlob) { notice('先生成一张海报'); return; }
    const name = 'xinyu-newyear-' + dayKey() + '.jpg';
    const bridge = window.XinyuNativeAudio;
    if (bridge && typeof bridge.saveMediaBase64 === 'function') {
      try { const b64 = await blobToBase64(posterBlob); if (bridge.saveMediaBase64(b64, 'image/jpeg', name)) { markShard('share'); unlock('share'); notice('海报已保存到系统相册'); return; } } catch {}
    }
    downloadBlob(posterBlob, name); markShard('share'); unlock('share'); notice('海报已交给本机下载');
  }
  function copyText(text) {
    const done = () => { markShard('share'); unlock('share'); notice('已复制，去你想分享的地方粘贴吧'); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else fallbackCopy(text, done);
  }
  function fallbackCopy(text, done) {
    const ta = el('textarea'); ta.value = text; ta.readOnly = true; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { if (document.execCommand('copy')) done(); else notice('复制失败，请长按文字手动复制'); } catch { notice('复制失败，请长按文字手动复制'); }
    ta.remove();
  }

  async function archiveReport() {
    if (reportCache) return reportCache;
    await new Promise((resolve) => idle(resolve, 500));
    const a = app(); let messages = [];
    if (a && typeof a.archiveRecent === 'function') { try { messages = await a.archiveRecent(500); } catch {} }
    const counts = new Map(), stop = new Set(['我们', '你们', '他们', '自己', '一个', '没有', '什么', '就是', '现在', '今天', '明天', '知道', '还是', '可以', '这个', '那个', '真的', '不是', '因为', '所以', '时候', '消息', '图片', '哈哈', '然后', '已经', '觉得']);
    for (const m of messages) {
      const t = String(m && m.text || '').replace(/https?:\/\/\S+/g, ' ').trim(); if (!t || t.startsWith('[')) continue;
      const chunks = t.match(/[\u4e00-\u9fff]{2,8}|[A-Za-z]{3,12}/g) || [];
      for (const chunk of chunks) {
        if (/^[A-Za-z]/.test(chunk)) { const w = chunk.toLowerCase(); if (!stop.has(w)) counts.set(w, (counts.get(w) || 0) + 1); continue; }
        for (let size = 2; size <= Math.min(4, chunk.length - 1); size++) for (let i = 0; i + size <= chunk.length; i++) {
          const w = chunk.slice(i, i + size); if (stop.has(w)) continue; counts.set(w, (counts.get(w) || 0) + 1);
        }
      }
    }
    const keywords = [...counts.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).filter(([w], i, arr) => !arr.slice(0, i).some(([x]) => x.includes(w))).slice(0, 8).map(([word, count]) => ({ word, count }));
    const memories = messages.filter((m) => m && m.text && String(m.text).trim().length >= 4).slice(-4).reverse().map((m) => ({ text: String(m.text).trim().slice(0, 60), ts: m.ts, name: String(m.name || '岛民').slice(0, 16) }));
    const days = new Set(messages.map((m) => dayKey(Number(m.ts))));
    // v3.9.4 年度回忆册：只在这台手机统计，不联网、不写服务器
    const st = (a && a.state) || {}, me = st.me || {};
    const myNames = new Set([me.nickname, me.username].filter(Boolean).map(String));
    const roomCount = new Map(), nameCount = new Map(); let mine = 0;
    for (const m of messages) {
      const nm = String(m && m.name || '').trim();
      if (nm && myNames.has(nm)) mine++;
      if (m && m.roomId) roomCount.set(m.roomId, (roomCount.get(m.roomId) || 0) + 1);
      if (nm && !myNames.has(nm)) nameCount.set(nm, (nameCount.get(nm) || 0) + 1);
    }
    const rooms = Array.isArray(st.rooms) ? st.rooms : [];
    const topRooms = [...roomCount.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([id, n]) => ({ name: String((rooms.find((r) => r && r.id === id) || {}).name || (id === 'lobby' ? '大厅' : '岛上的房间')).slice(0, 14), n }));
    const topPeople = [...nameCount.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([name, n]) => ({ name: name.slice(0, 14), n }));
    reportCache = {
      count: messages.length, keywords, memories, activeDays: days.size, firstAt: messages.length ? messages[0].ts : 0, lastAt: messages.length ? messages[messages.length - 1].ts : 0,
      mine, topRooms, roomsTouched: roomCount.size, topPeople,
      friends: Array.isArray(st.friends) ? st.friends.length : 0, ais: Array.isArray(st.ais) ? st.ais.length : 0,
      badges: data && data.badges ? data.badges.length : 0, wallN: data && data.wall ? data.wall.length : 0, shardsN: data && data.shards ? data.shards.length : 0,
      partyDone: !!(data && data.party), midnightSeen: !!(data && data.midnightSeen), nick: String(me.nickname || me.username || '岛民').slice(0, 16),
    };
    return reportCache;
  }
  let bookIdx = 0, bookData = null;
  const BOOK_PAGES = 7;
  function renderReport() {
    page.replaceChildren(pageHead('LOCAL MEMORY BOOK', '2026 年度回忆册', '根据这台手机里已归档的聊天、好友和房间记录生成；不上传、不调用 AI，左右滑动翻页。'));
    const wrap = section('正在翻开回忆册', '请稍等'); wrap.id = 'nyReportWrap'; page.append(wrap);
    archiveReport().then((r) => {
      if (root.dataset.page !== 'report') return;
      bookData = r; bookIdx = 0; renderBook();
    }).catch(() => { wrap.textContent = '本机回忆册暂时整理失败，聊天和登录不受影响。'; });
  }
  function bookTitle(kick, title) { return [el('p', 'ny-book-kick', kick), el('h2', 'ny-book-title', title)]; }
  function bookStat(v, label) { const n = el('div', ''); n.append(el('b', '', v), el('span', '', label)); return n; }
  function bookGo(step, abs) {
    if (step === 'restart') bookIdx = 0;
    else if (abs) bookIdx = clamp(Number(step) || 0, 0, BOOK_PAGES - 1);
    else bookIdx = clamp(bookIdx + Number(step || 0), 0, BOOK_PAGES - 1);
    renderBook();
  }
  function onBookClick(e) {
    const nav = e.target.closest('[data-book-nav]');
    if (nav) { bookGo(nav.dataset.bookNav === 'next' ? (bookIdx >= BOOK_PAGES - 1 ? 'restart' : 1) : -1); return; }
    const dot = e.target.closest('[data-book-dot]');
    if (dot) bookGo(Number(dot.dataset.bookDot) || 0, true);
  }
  function renderBook() {
    const wrap = root && $('#nyReportWrap', root), r = bookData; if (!wrap || !r) return;
    bookIdx = clamp(bookIdx, 0, BOOK_PAGES - 1);
    wrap.replaceChildren();
    const book = el('div', 'ny-book'); book.id = 'nyBook';
    const stage = el('div', 'ny-book-stage');
    const card = el('article', 'ny-book-card ny-book-p' + bookIdx); card.dataset.bookPage = String(bookIdx);
    if (bookIdx === 0) {
      card.classList.add('is-cover');
      card.append(el('p', 'ny-book-kick', 'XIN ISLE · 2026 MEMORY BOOK'), el('div', 'ny-book-year', '2026'), el('h2', 'ny-book-title', '昕屿年度回忆册'));
      card.append(el('p', 'ny-book-lead', r.nick + '，这一年你在这座岛上留下了 ' + r.count + ' 条本机样本。'), el('p', 'ny-book-hint', '← 左右滑动翻页 →'));
    } else if (bookIdx === 1) {
      card.append(...bookTitle('01 · 说了多少话', '你是岛上的话痨吗？'));
      card.append(el('div', 'ny-book-bignum', String(r.mine)), el('p', 'ny-book-lead', '条消息是你说的'), el('p', 'ny-book-note', '本机归档最近 ' + r.count + ' 条消息里，按你现在的昵称对上 ' + r.mine + ' 条。'));
      const g = el('div', 'ny-book-mini'); g.append(bookStat(r.count, '本机消息'), bookStat(r.activeDays, '有说话的日子'), bookStat(r.roomsTouched, '去过的房间')); card.append(g);
      if (r.firstAt) card.append(el('p', 'ny-book-foot', '最早一条：' + fmtDate(r.firstAt) + ' · 最近一条：' + fmtDate(r.lastAt)));
    } else if (bookIdx === 2) {
      card.append(...bookTitle('02 · 最常去哪', '你的常驻小岛'));
      if (r.topRooms.length) {
        const list = el('div', 'ny-book-bars'), max = r.topRooms[0].n || 1;
        r.topRooms.forEach((x, i) => {
          const row = el('div', 'ny-book-bar');
          const top = el('div', 'ny-book-bar-top'); top.append(el('b', '', (i === 0 ? '🥇 ' : i === 1 ? '🥈 ' : '🥉 ') + x.name), el('span', '', x.n + ' 条'));
          const track = el('div', 'ny-book-track'), fill = el('i'); fill.style.width = Math.max(12, Math.round(x.n / max * 100)) + '%'; track.append(fill);
          row.append(top, track); list.append(row);
        });
        card.append(list);
      } else card.append(el('p', 'ny-book-note', '还没有房间聊天记录，去大厅说句话，明年就有啦。'));
    } else if (bookIdx === 3) {
      card.append(...bookTitle('03 · 认识的人', '岛上的朋友'));
      const g = el('div', 'ny-book-mini'); g.append(bookStat(r.friends, '好友'), bookStat(r.ais, 'AI 朋友'), bookStat(r.topPeople.length, '常聊的人')); card.append(g);
      if (r.topPeople.length) {
        const list = el('div', 'ny-book-people');
        r.topPeople.forEach((p) => { const row = el('div', 'ny-book-person'); row.append(el('span', 'ny-book-avatar', p.name.slice(0, 1)), el('b', '', p.name), el('i', '', p.n + ' 条')); list.append(row); });
        card.append(el('p', 'ny-book-note', '本机归档里和你说话最多的人：'), list);
      } else card.append(el('p', 'ny-book-note', '还没遇到常聊天的人，2027 去漂流瓶或交友广场认识一位吧。'));
    } else if (bookIdx === 4) {
      card.append(...bookTitle('04 · 年度关键词', '这一年你常说的话'));
      const keys = el('div', 'ny-keywords ny-book-keys');
      if (r.keywords.length) r.keywords.forEach((k, i) => { const s = el('span', 'ny-book-key' + (i < 3 ? ' is-top' : ''), k.word); s.append(el('i', '', '×' + k.count)); keys.append(s); });
      else keys.append(el('p', '', '样本还太少，再多留一些本机回忆吧。'));
      card.append(keys);
      if (r.memories.length) card.append(el('blockquote', 'ny-book-quote', '「' + r.memories[0].text + '」'));
    } else if (bookIdx === 5) {
      card.append(...bookTitle('05 · 跨年纪念', '2026 → 2027 的仪式感'));
      const g = el('div', 'ny-book-mini ny-book-mini2'); g.append(bookStat(r.badges + '/' + BADGES.length, '纪念章'), bookStat(r.wallN, '许愿墙愿望'), bookStat(r.shardsN + '/5', '海光碎片')); card.append(g);
      const g2 = el('div', 'ny-book-mini ny-book-mini2'); g2.append(bookStat(r.midnightSeen ? '✓' : '—', '零点见证'), bookStat(r.partyDone ? '✓' : '—', '跨年一起玩')); card.append(g2);
      card.append(el('p', 'ny-book-note', '没点亮的纪念章，1 月 3 日前都还来得及。'));
    } else {
      card.append(...bookTitle('06 · 写在最后', '2027，继续慢慢说'));
      card.append(el('p', 'ny-book-lead', '2026 的昕屿，有 ' + r.count + ' 条本机回忆、' + r.activeDays + ' 个有声的日子。2027，愿你还是愿意慢慢说，也一直有人听。'));
      const row = el('div', 'ny-inline-actions');
      const saveCard = btn('🖼️ 生成回忆卡', 'ny-primary'); saveCard.id = 'nyBookCard'; saveCard.addEventListener('click', throttled(() => generatePoster('memory'), 800));
      const copyBtn = btn('📋 复制文案', 'ny-ghost'); copyBtn.id = 'nyBookCopy';
      copyBtn.addEventListener('click', () => copyText('我的 2026 昕屿年度回忆册：' + r.count + ' 条本机回忆 · ' + r.activeDays + ' 个有说话的日子 · 好友 ' + r.friends + ' 位 · 年度关键词「' + (r.keywords.map((k) => k.word).slice(0, 5).join('、') || '慢慢生活') + '」。2027 继续慢慢说，也有人听。'));
      row.append(saveCard, copyBtn); card.append(row);
      const pv = el('div', 'ny-poster-preview'); pv.id = 'nyBookPreview';
      const sb = btn('⬇ 保存回忆卡到相册', 'ny-ghost'); sb.id = 'nyBookSave'; sb.addEventListener('click', throttled(savePoster, 800));
      card.append(pv, sb);
    }
    stage.append(card); book.append(stage);
    const dots = el('div', 'ny-book-dots');
    for (let i = 0; i < BOOK_PAGES; i++) {
      const d = el('button', 'ny-book-dot' + (i === bookIdx ? ' is-on' : '')); d.type = 'button'; d.dataset.bookDot = String(i);
      d.setAttribute('aria-label', '翻到第 ' + (i + 1) + ' 页'); d.setAttribute('aria-current', i === bookIdx ? 'true' : 'false'); dots.append(d);
    }
    book.append(dots);
    const nav = el('div', 'ny-book-nav');
    const prev = btn('‹ 上一页', 'ny-ghost'); prev.dataset.bookNav = 'prev'; prev.disabled = bookIdx === 0;
    const cnt = el('span', 'ny-book-count', (bookIdx + 1) + ' / ' + BOOK_PAGES);
    const next = btn(bookIdx === BOOK_PAGES - 1 ? '↻ 再翻一遍' : '下一页 ›', 'ny-primary'); next.dataset.bookNav = 'next';
    prev.setAttribute('aria-label', '上一页'); next.setAttribute('aria-label', bookIdx === BOOK_PAGES - 1 ? '回到第一页' : '下一页');
    nav.append(prev, cnt, next); book.append(nav);
    book.addEventListener('click', onBookClick);
    let sx = 0, sy = 0, st0 = 0;
    book.addEventListener('touchstart', (e) => { const t = e.touches[0]; if (!t) return; sx = t.clientX; sy = t.clientY; st0 = now(); }, { passive: true });
    book.addEventListener('touchend', (e) => {
      const t = e.changedTouches[0]; if (!t || !st0) return;
      const dx = t.clientX - sx, dy = t.clientY - sy, ok = now() - st0 < 800 && Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.3;
      st0 = 0; if (!ok) return;
      if (dx < 0 && bookIdx < BOOK_PAGES - 1) bookGo(1); else if (dx > 0 && bookIdx > 0) bookGo(-1);
    }, { passive: true });
    wrap.append(book, el('p', 'ny-privacy', '隐私说明：本册只读取这台手机已归档的消息、好友与房间信息，不联网、不写服务器；聊天原文不会写进回忆卡。'));
  }

  function renderBadges() {
    page.replaceChildren(pageHead('LOCAL KEEPSAKES', '跨年纪念章墙', '只保存在当前账号的本机空间，不加积分、不写服务器。'));
    const wrap = section(BADGES.length + ' 枚纪念章', data.badges.length + ' / ' + BADGES.length); const grid = el('div', 'ny-badge-grid');
    // v3.9.11（NY-12）收集更完整：进度条 + 已点亮 N / 总 M · 还差 X 枚 + 「💡 下一枚」最近可拿的徽章提示
    const gotN = data.badges.length, totN = BADGES.length, pct = Math.round(gotN / totN * 100);
    const prog = el('div', 'ny-badge-prog');
    const ptrack = el('div', 'ny-badge-prog-track'); const pfill = el('i', 'ny-badge-prog-fill'); pfill.style.width = pct + '%'; ptrack.append(pfill);
    const ptext = el('p', 'ny-badge-prog-text', gotN >= totN ? '🎉 全部点亮！你是昕屿守夜人' : '已点亮 ' + gotN + ' / ' + totN + ' · 还差 ' + (totN - gotN) + ' 枚集齐');
    prog.append(ptrack, ptext);
    const nextB = BADGES.find((b) => b.id !== 'all' && !data.badges.includes(b.id));
    if (nextB) {
      const hint = el('div', 'ny-badge-next');
      hint.append(el('span', 'ny-badge-next-k', '💡 下一枚'), el('b', '', nextB.icon + ' ' + nextB.name), el('small', '', nextB.desc));
      prog.append(hint);
    }
    wrap.append(prog);
    BADGES.forEach((b) => {
      const on = data.badges.includes(b.id), item = el('div', 'ny-badge' + (on ? ' is-on' : ''));
      item.append(el('span', '', on ? b.icon : '◇'), el('b', '', b.name), el('small', '', b.desc)); grid.append(item);
    });
    wrap.append(grid);
    if (data.hiddenPoster) wrap.append(btn('生成隐藏版玻璃海报', 'ny-primary', 'hidden-poster'));
    page.append(wrap);
  }

  function inviteCode(roomId) { return 'XY-' + hash(EVENT_ID + ':' + roomId).slice(0, 7); }
  function currentInvite() {
    const a = app(), s = a && a.state, room = s && (s.rooms || []).find((r) => r.id === s.currentRoomId) || (s && s.rooms && s.rooms[0]);
    const roomId = room && room.id || 'lobby', name = room && room.name || '大厅';
    return { roomId, name, code: inviteCode(roomId), text: '昕屿房间邀请｜房间：' + name + '｜口令：' + inviteCode(roomId) + '｜12月31日23:55，一起在海风里倒数。' };
  }
  function renderInvite() {
    page.replaceChildren(pageHead('ROOM INVITATION', '做一张房间邀请卡', '不调用外链服务，不读取剪贴板；复制和粘贴都由你主动完成。'));
    const invite = currentInvite(), wrap = section('当前房间', invite.name);
    const card = el('div', 'ny-invite-preview'); card.append(el('span', '', '⛵ 昕屿 · ' + invite.name), el('b', '', invite.code), el('p', '', '今晚 23:55，一起在海风里倒数。'));
    wrap.append(card);
    const actions = el('div', 'ny-inline-actions'); actions.append(btn('复制邀请口令', 'ny-primary'), btn('生成邀请海报', 'ny-ghost', 'invite-poster'));
    actions.firstChild.addEventListener('click', () => copyText(invite.text)); wrap.append(actions);
    const sticker = btn('发送一张新年贴纸到当前房间', 'ny-ghost');
    sticker.addEventListener('click', throttled(sendSticker)); wrap.append(sticker, el('p', 'ny-privacy', '只有点击上面的发送按钮，才会走一次原有发消息接口；不会自动群发。'));
    const parse = section('收到口令？手动粘贴预览'); const input = el('input', 'ny-text-input'); input.type = 'text'; input.maxLength = 180; input.placeholder = '粘贴包含 XY-XXXXXXX 的邀请文字'; input.setAttribute('aria-label', '手动粘贴邀请口令');
    const preview = el('p', 'ny-parse-result', '不会自动读取你的剪贴板。'); const parseBtn = btn('预览口令', 'ny-ghost');
    parseBtn.addEventListener('click', () => {
      const value = input.value.trim(), match = value.match(/XY-[A-Z0-9]{4,10}/i), roomMatch = value.match(/房间[：:]\s*([^｜\n]{1,30})/);
      if (!match) { preview.textContent = '没有识别到有效口令，请检查后再试'; return; }
      preview.textContent = '识别到口令 ' + match[0].toUpperCase() + (roomMatch ? ' · 房间「' + roomMatch[1].trim() + '」' : '') + '。仅作本地预览，不跳转外部链接。';
    });
    parse.append(input, parseBtn, preview); page.append(wrap, parse);
  }
  async function sendSticker() {
    const a = app(), s = a && a.state;
    if (!a || typeof a.sendText !== 'function' || !s.currentRoomId) { notice('请先进入一个聊天房间'); return; }
    const ok = await a.sendText({ roomId: s.currentRoomId, text: '[昕屿跨年贴纸] 🎆 新年快乐！今晚 23:55，一起在海风里倒数。' });
    if (ok) { closeRoot(); toast('新年贴纸已发送'); }
  }

  function renderPoster() {
    page.replaceChildren(pageHead('LOCAL POSTER STUDIO', '新年第一张海报', 'Canvas 在本机绘制，保存到相册；图片和聊天内容都不会上传。'));
    const wrap = section('选择海报内容');
    const types = el('div', 'ny-poster-types');
    [['newyear', '2027 新年'], ['memory', '年度回忆册'], ['personal', '个人身份卡'], ['report', '年度报告'], ['invite', '房间邀请']].forEach(([id, label], i) => {
      const b = btn(label, 'ny-chip' + (i === 0 ? ' is-on' : '')); b.dataset.posterType = id;
      b.addEventListener('click', () => { $$('.ny-chip', types).forEach((x) => x.classList.remove('is-on')); b.classList.add('is-on'); }); types.append(b);
    });
    const privacy = el('label', 'ny-check'); const check = el('input'); check.type = 'checkbox'; check.id = 'nyIncludeMemories';
    privacy.append(check, el('span', '', '年度报告海报包含聊天原文（默认关闭，分享前请检查）'));
    const generate = btn('生成海报', 'ny-primary'); generate.id = 'nyGeneratePoster';
    generate.addEventListener('click', throttled(() => generatePoster(), 800));
    const preview = el('div', 'ny-poster-preview'); preview.id = 'nyPosterPreview';
    const saveBtn = btn('保存到相册 / 本机', 'ny-ghost'); saveBtn.addEventListener('click', throttled(savePoster, 800));
    const shareBtn = btn('复制分享文案', 'ny-ghost'); shareBtn.addEventListener('click', () => copyText('2027，我在昕屿给你留了一张新年海报。愿新的一年，慢慢说，也有人听。'));
    const actions = el('div', 'ny-inline-actions'); actions.append(generate, saveBtn, shareBtn);
    wrap.append(types, privacy, actions, preview, el('p', 'ny-privacy', 'JPEG 优先 0.86 质量；超过 450KB 自动降到 0.76，必要时缩到 810×1440。')); page.append(wrap);
  }
  function selectedPosterType() { const b = $('.ny-chip.is-on', root); return b ? b.dataset.posterType : 'newyear'; }
  function roundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 4) {
    const chars = Array.from(String(text || '')), lines = []; let line = '';
    for (const ch of chars) {
      if (ch === '\n' || ctx.measureText(line + ch).width > maxWidth) { if (line) lines.push(line); line = ch === '\n' ? '' : ch; if (lines.length >= maxLines) break; }
      else line += ch;
    }
    if (lines.length < maxLines && line) lines.push(line);
    if (chars.length && lines.length === maxLines && lines.join('').length < chars.join('').length) lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…';
    lines.forEach((l, i) => ctx.fillText(l, x, y + i * lineHeight)); return lines.length;
  }
  async function generatePoster(forceType) {
    const type = forceType || selectedPosterType();
    const generate = $('#nyGeneratePoster', root); if (generate) generate.disabled = true;
    try {
      const a = app(), me = a && a.state && a.state.me || {};
      const report = (type === 'report' || type === 'memory') ? await archiveReport() : null;
      const includeMemories = !!($('#nyIncludeMemories', root) && $('#nyIncludeMemories', root).checked);
      const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
      const ctx = c.getContext('2d'); if (!ctx) throw new Error('当前手机无法创建海报画布');
      drawPoster(ctx, c, { type, me, report, includeMemories, invite: currentInvite(), number: 'XY-2027-' + hash((me.id || 'guest') + EVENT_ID), sign: data.latestSign || { text: SIGNS[0], color: SIGN_COLORS[0] }, hidden: type === 'hidden' });
      let blob = await canvasBlob(c, 0.86);
      if (blob.size > 450 * 1024) {
        const small = document.createElement('canvas'); small.width = 810; small.height = 1440;
        const sc = small.getContext('2d'); sc.drawImage(c, 0, 0, 810, 1440); c.width = 1; c.height = 1;
        blob = await canvasBlob(small, 0.76); small.width = 1; small.height = 1;
      } else { c.width = 1; c.height = 1; }
      revokePoster(); posterBlob = blob; posterUrl = URL.createObjectURL(blob);
      const preview = $('#nyPosterPreview', root); if (preview) { const img = el('img'); img.alt = '本地生成的新年海报预览'; img.src = posterUrl; preview.replaceChildren(img, el('span', '', Math.round(blob.size / 1024) + ' KB · 本机生成')); }
      const bookPrev = $('#nyBookPreview', root); if (bookPrev && type === 'memory') { const bimg = el('img'); bimg.alt = '本地生成的年度回忆卡预览'; bimg.src = posterUrl; bookPrev.replaceChildren(bimg, el('span', '', Math.round(blob.size / 1024) + ' KB · 本机生成')); }
      markShard('poster'); unlock('poster'); notice('海报已生成，保存前可以检查预览');
    } catch (e) { console.warn('poster', e); notice(e.message || '海报生成失败，请稍后再试'); }
    finally { if (generate) generate.disabled = false; }
  }
  function canvasBlob(c, quality) { return new Promise((resolve, reject) => c.toBlob((b) => b ? resolve(b) : reject(new Error('海报编码失败')), 'image/jpeg', quality)); }
  function revokePoster() { if (posterUrl) { try { URL.revokeObjectURL(posterUrl); } catch {} } posterUrl = ''; posterBlob = null; }
  function drawPoster(ctx, c, o) {
    const g = ctx.createLinearGradient(0, 0, 1080, 1920); g.addColorStop(0, o.hidden ? '#251B5A' : '#102C56'); g.addColorStop(0.58, '#176F91'); g.addColorStop(1, '#82D5D0'); ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1920);
    const seed = parseInt(hash(o.number).slice(0, 5), 36) || 7;
    for (let i = 0; i < 90; i++) { const x = (seed * (i + 17) * 31) % 1040 + 20, y = (seed * (i + 7) * 47) % 900 + 20; ctx.globalAlpha = 0.25 + (i % 5) * 0.1; ctx.fillStyle = i % 3 ? '#FFFFFF' : '#FFD98A'; ctx.beginPath(); ctx.arc(x, y, 1.5 + i % 3, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(255,255,255,.13)'; roundedRect(ctx, 70, 100, 940, 1670, 64); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.38)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.textAlign = 'center'; ctx.fillStyle = '#EAF8FF'; ctx.font = '500 30px "PingFang SC", "Microsoft YaHei", sans-serif'; ctx.fillText('XIN ISLE · OFFICIAL 1.0', 540, 190);
    ctx.font = '700 88px "PingFang SC", "Microsoft YaHei", sans-serif';
    const title = o.type === 'personal' ? '我的海岛身份卡' : o.type === 'report' ? '我的昕屿年度报告' : o.type === 'memory' ? '我的年度回忆册' : o.type === 'invite' ? '来这座岛一起倒数' : o.hidden ? '五光齐聚 · 隐藏纪念' : '2027 · 新年快乐';
    wrapCanvasText(ctx, title, 540, 330, 820, 100, 2);
    ctx.font = '400 38px "PingFang SC", "Microsoft YaHei", sans-serif'; ctx.fillStyle = '#D7F4FF';
    wrapCanvasText(ctx, o.sign.text, 540, 530, 780, 62, 3);
    ctx.fillStyle = '#FFD98A'; ctx.font = '600 38px "PingFang SC", "Microsoft YaHei", sans-serif';
    if (o.type === 'personal') {
      ctx.fillText(String(o.me.nickname || o.me.username || '海岛新朋友'), 540, 760);
      ctx.fillStyle = '#FFFFFF'; ctx.font = '400 30px sans-serif'; ctx.fillText('跨年纪念编号', 540, 850); ctx.font = '600 42px monospace'; ctx.fillText(o.number, 540, 915);
    } else if (o.type === 'report') {
      const r = o.report || { count: 0, activeDays: 0, keywords: [], memories: [] };
      ctx.font = '700 64px sans-serif'; ctx.fillText(r.count + ' 条本机回忆 · ' + r.activeDays + ' 个活跃日', 540, 740);
      ctx.font = '400 36px "PingFang SC", sans-serif'; ctx.fillStyle = '#FFFFFF';
      wrapCanvasText(ctx, '年度关键词：' + (r.keywords.map((k) => k.word).slice(0, 6).join(' · ') || '慢慢生活'), 540, 840, 800, 62, 3);
      if (o.includeMemories) {
        ctx.font = '400 28px "PingFang SC", sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.84)';
        r.memories.slice(0, 4).forEach((m, i) => wrapCanvasText(ctx, '「' + m.text + '」', 540, 1040 + i * 120, 780, 42, 2));
      } else { ctx.font = '400 28px sans-serif'; ctx.fillText('隐私模式：未把聊天原文写入海报', 540, 1110); }
    } else if (o.type === 'memory') {
      const m = o.report || {};
      ctx.fillStyle = '#FFD98A'; ctx.font = '700 104px "PingFang SC", "Microsoft YaHei", sans-serif'; ctx.fillText(String(m.count || 0), 540, 800);
      ctx.fillStyle = '#FFFFFF'; ctx.font = '400 34px "PingFang SC", "Microsoft YaHei", sans-serif'; ctx.fillText('条本机回忆 · ' + (m.activeDays || 0) + ' 个有说话的日子', 540, 860);
      ctx.font = '600 40px "PingFang SC", "Microsoft YaHei", sans-serif';
      wrapCanvasText(ctx, '好友 ' + (m.friends || 0) + ' 位 · 最常去：' + (((m.topRooms || [])[0] || {}).name || '还没出门'), 540, 960, 800, 56, 2);
      ctx.fillStyle = '#D7F4FF'; ctx.font = '400 36px "PingFang SC", "Microsoft YaHei", sans-serif';
      wrapCanvasText(ctx, '年度关键词：' + ((m.keywords || []).map((k) => k.word).slice(0, 6).join(' · ') || '慢慢生活'), 540, 1080, 800, 60, 3);
      ctx.fillStyle = 'rgba(255,255,255,.84)'; ctx.font = '400 28px sans-serif'; ctx.fillText('2026 → 2027 · 继续慢慢说，也有人听', 540, 1290);
    } else if (o.type === 'invite') {
      ctx.fillStyle = '#FFFFFF'; ctx.font = '700 68px "PingFang SC", sans-serif'; ctx.fillText(o.invite.name, 540, 750);
      ctx.fillStyle = '#FFD98A'; ctx.font = '700 58px monospace'; ctx.fillText(o.invite.code, 540, 875);
      ctx.fillStyle = '#FFFFFF'; ctx.font = '400 32px sans-serif'; ctx.fillText('12月31日 23:55 · 昕屿海风倒数', 540, 990);
    } else {
      ctx.font = '700 180px "PingFang SC", sans-serif'; ctx.fillText('2027', 540, 820);
      ctx.font = '400 38px "PingFang SC", sans-serif'; ctx.fillStyle = '#FFFFFF'; ctx.fillText('愿新的一年，慢慢说，也有人听。', 540, 960);
    }
    ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,.72)'; ctx.font = '400 26px "PingFang SC", sans-serif';
    ctx.fillText('本机生成 · 不上传聊天内容', 120, 1660); ctx.fillText(fmtDate(now()), 120, 1705);
  }

  /* v3.9.1 烟花许愿墙：写下 2027 愿望 → 变成孔明灯升上夜空 + 放一朵烟花；全部本机完成，零新接口 */
  const WALL_W = 360, WALL_H = 260;
  const WALL_COLORS = [['#FFD98A', '#FF9E5A'], ['#FFB3CB', '#FF7FA8'], ['#9BE8FF', '#5AB8FF'], ['#C6B8FF', '#8F8BFF'], ['#9BF0C8', '#4ED3A0']];
  const WALL_CHIPS = ['2027 一切顺利', '暴富暴美', '天天开心', '上岸成功', '见到想见的人', '家人平安健康'];
  function wallColor(w) { return WALL_COLORS[Math.abs(Number(w && w.color) || 0) % WALL_COLORS.length]; }
  function renderWall() {
    page.replaceChildren(pageHead('WISH LANTERN WALL', '烟花许愿墙', '写下 2027 的愿望，它会变成一盏孔明灯升上夜空，还会为你放一朵烟花。愿望只存在这台手机，断网也能放。'));
    const stage = el('div', 'ny-wall-stage');
    const c = el('canvas', 'ny-wall-canvas'); c.id = 'nyWallCanvas'; c.setAttribute('aria-label', '烟花许愿墙夜空');
    const tag = el('div', 'ny-wall-tag'); tag.id = 'nyWallTag';
    stage.append(c, tag);
    const wrap = section('写一个愿望', '最多 60 字');
    const chips = el('div', 'ny-wall-chips');
    WALL_CHIPS.forEach((t) => {
      const b = el('button', 'ny-wall-chip', t); b.type = 'button';
      b.addEventListener('click', () => { const ta = $('#nyWallInput', root); if (!ta) return; ta.readOnly = false; ta.value = t; const n = $('#nyWallCount', root); if (n) n.textContent = t.length + ' / 60'; });
      chips.append(b);
    });
    const ta = el('textarea', 'ny-wish-input ny-wall-input'); ta.id = 'nyWallInput'; ta.maxLength = 60; ta.rows = 2; ta.readOnly = true; ta.placeholder = '点“写愿望”或上面的一句话，再写你自己的愿望（不会自动弹键盘）'; ta.setAttribute('aria-label', '写下你的 2027 愿望');
    const count = el('span', 'ny-char-count', '0 / 60'); count.id = 'nyWallCount';
    const edit = btn('✍️ 写愿望', 'ny-ghost');
    edit.addEventListener('click', () => { ta.readOnly = false; ta.focus(); });
    const actions = el('div', 'ny-inline-actions'); actions.append(edit, btn('🏮 放上夜空', 'ny-primary', 'wall-launch'));
    wrap.append(chips, ta, count, actions);
    const wall = section('我的许愿墙', '点亮愿望，沾沾喜气');
    const total = el('b', 'ny-shard-count'); total.id = 'nyWallTotal';
    wall.querySelector('.ny-section-head').append(total);
    const list = el('div', 'ny-wall-list'); list.id = 'nyWallList';
    wall.append(list, el('p', 'ny-privacy', '隐私说明：愿望和点亮次数只保存在当前账号的本机空间，不上传、不发给任何人，也不占服务器。'));
    page.append(stage, wrap, wall);
    const last = data.wall[0];
    tag.textContent = last ? '🏮 ' + (last.nick || '岛民') + '：' + last.text : '🏮 夜空还很安静，写下第一个愿望吧';
    renderWallList();
    wallStart();
  }
  function renderWallList() {
    const box = root && $('#nyWallList', root); if (!box) return;
    const total = $('#nyWallTotal', root); if (total) total.textContent = data.wall.length + ' 个愿望';
    box.replaceChildren();
    if (!data.wall.length) { box.append(el('p', 'ny-wall-empty', '夜空还很安静，写下第一个愿望吧 🏮')); return; }
    data.wall.forEach((w) => {
      const cols = wallColor(w), item = el('div', 'ny-wall-item'); item.dataset.wallId = w.id;
      const dot = el('span', 'ny-wall-dot', '🏮'); dot.style.setProperty('--c', cols[0]);
      const copy = el('div', 'ny-wall-copy');
      copy.append(el('b', '', (w.nick || '岛民') + ' 的愿望'), el('p', '', w.text), el('small', '', fmtDate(w.at) + ' · 已点亮 ' + (w.lit || 0) + ' 次'));
      const light = btn(w.lit ? '✨ 已点亮 ' + w.lit : '✨ 点亮', 'ny-wall-light' + (w.lit ? ' is-on' : ''), 'wall-light', { wallId: w.id });
      item.append(dot, copy, light); box.append(item);
    });
  }
  function wallLight(b) {
    const w = data.wall.find((x) => x.id === b.dataset.wallId); if (!w) return;
    w.lit = Math.min(9999, (Number(w.lit) || 0) + 1); save();
    b.classList.add('is-on'); b.textContent = '✨ 已点亮 ' + w.lit;
    const small = b.closest('.ny-wall-item') && b.closest('.ny-wall-item').querySelector('small');
    if (small) small.textContent = fmtDate(w.at) + ' · 已点亮 ' + w.lit + ' 次';
    notice('为这个愿望点亮了一盏灯 ✨');
    if (wallSession) wallPulse(wallSession, w.id);
  }
  function wallLaunch() {
    const ta = root && $('#nyWallInput', root); if (!ta) return;
    const text = String(ta.value || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!text) { notice('先写下一个愿望吧'); return; }
    const me = (app() && app().state && app().state.me) || {};
    const w = { id: 'w' + now().toString(36) + randomIndex(999), text, nick: String(me.nickname || me.username || '岛民').slice(0, 16), at: now(), lit: 0, color: data.wall.length % WALL_COLORS.length };
    data.wall.unshift(w); if (data.wall.length > 30) data.wall.length = 30;
    save(); unlock('lantern');
    ta.value = ''; ta.readOnly = true; const cnt = $('#nyWallCount', root); if (cnt) cnt.textContent = '0 / 60';
    const tag = $('#nyWallTag', root); if (tag) tag.textContent = '🏮 ' + w.nick + '：' + w.text;
    renderWallList();
    if (wallSession) {
      wallSession.lanterns.push({ id: w.id, cols: wallColor(w), x0: 126 + randomIndex(108), y: WALL_H - 16, vr: 11, phase: randomIndex(7), pop: 1, fresh: true });
      if (wallSession.lanterns.length > 8) wallSession.lanterns.shift();
      if (!wallSession.reduced) wallBurst(wallSession, 100 + randomIndex(160), 58 + randomIndex(26), wallColor(w));
      else wallDraw(wallSession, 0);
    }
    notice('愿望已放上夜空 🎆');
  }
  function wallStart() {
    const c = root && $('#nyWallCanvas', root); if (!c) return;
    const ctx = c.getContext('2d'); if (!ctx) return;
    const rect = c.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, config.fxDprCap || 1.25);
    c.width = Math.max(1, Math.round((rect.width || 340) * dpr));
    c.height = Math.max(1, Math.round(c.width * WALL_H / WALL_W));
    ctx.setTransform(c.width / WALL_W, 0, 0, c.height / WALL_H, 0, 0);
    const s = wallSession = { c, ctx, sky: null, seaG: null, lanterns: [], parts: [], stars: [], last: 0, reduced: reducedMotion(), low: lowDevice() };
    const n = s.low ? 24 : 44;
    for (let i = 0; i < n; i++) s.stars.push({ x: (i * 83 + 19) % WALL_W, y: (i * 47 + 7) % (WALL_H * 0.6), r: 0.5 + (i % 3) * 0.45, p: i * 0.7 });
    data.wall.slice(0, 6).forEach((w, i) => s.lanterns.push({ id: w.id, cols: wallColor(w), x0: 26 + ((i * 59 + 23) % (WALL_W - 52)), y: WALL_H * 0.7 - i * 24, vr: 5 + (i % 3) * 1.5, phase: i * 1.9, pop: 0, fresh: false }));
    wallDraw(s, 0);
    if (!s.reduced) { s.last = 0; cancelAnimationFrame(wallRaf); wallRaf = requestAnimationFrame(wallLoop); }
  }
  function wallBurst(s, x, y, cols) {
    const n = s.low ? 26 : 46, cap = s.low ? 130 : 230;
    for (let i = 0; i < n && s.parts.length < cap; i++) {
      const a = Math.PI * 2 * i / n + Math.random() * 0.12, sp = 0.7 + Math.random() * 2.1;
      s.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, age: 0, life: 760 + randomIndex(420), size: 1.4 + Math.random() * 1.2, color: i % 4 === 0 ? '#FFFFFF' : cols[i % cols.length] });
    }
    s.parts.push({ x, y, vx: 0, vy: 0, age: 0, life: 140, size: 6, color: '#FFFFFF' });
  }
  function wallPulse(s, id) {
    const l = s.lanterns.find((x) => x.id === id); if (!l) return;
    l.pop = 1;
    for (let i = 0; i < 10 && s.parts.length < 240; i++) { const a = Math.PI * 2 * i / 10; s.parts.push({ x: l.x0, y: l.y, vx: Math.cos(a) * 0.9, vy: Math.sin(a) * 0.9 - 0.3, age: 0, life: 520 + randomIndex(200), size: 1.3, color: l.cols[0] }); }
    if (s.reduced) wallDraw(s, 0);
  }
  function wallLoop(ts) {
    const s = wallSession;
    if (!s || !root || root.hidden || root.dataset.page !== 'wall' || document.hidden) { wallRaf = 0; return; }
    const dt = s.last ? Math.min(48, ts - s.last) : 16.7; s.last = ts;
    const k = dt / 16.67, sec = dt / 1000;
    for (const l of s.lanterns) {
      l.y -= l.vr * sec * (l.fresh ? 2.2 : 1);
      if (l.fresh && l.y < WALL_H * 0.42) l.fresh = false;
      if (l.pop > 0) l.pop = Math.max(0, l.pop - sec * 1.1);
      if (l.y < -20) { l.y = WALL_H + 8; l.x0 = 24 + randomIndex(WALL_W - 48); l.fresh = false; }
    }
    if (s.parts.length) s.parts = s.parts.filter((p) => { p.age += dt; if (p.age >= p.life) return false; p.x += p.vx * k; p.y += p.vy * k; p.vx *= Math.pow(0.975, k); p.vy = p.vy * Math.pow(0.975, k) + 0.022 * k; return true; });
    wallDraw(s, ts);
    wallRaf = requestAnimationFrame(wallLoop);
  }
  function wallDraw(s, t) {
    const ctx = s.ctx, W = WALL_W, H = WALL_H, sea = H * 0.74;
    if (!s.sky) {
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0a1030'); g.addColorStop(0.42, '#241a4c'); g.addColorStop(0.72, '#4a2352'); g.addColorStop(1, '#122c55'); s.sky = g;
      const sg = ctx.createLinearGradient(0, sea, 0, H); sg.addColorStop(0, 'rgba(255,190,120,.34)'); sg.addColorStop(0.25, 'rgba(90,140,210,.28)'); sg.addColorStop(1, 'rgba(8,24,54,.9)'); s.seaG = sg;
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.fillStyle = s.sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,236,190,.16)'; ctx.beginPath(); ctx.arc(W - 52, 46, 26, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#ffeebe'; ctx.beginPath(); ctx.arc(W - 52, 46, 12, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#fff';
    for (const st of s.stars) { ctx.globalAlpha = 0.3 + 0.45 * (0.5 + 0.5 * Math.sin(t / 650 + st.p)); ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, 6.2832); ctx.fill(); }
    ctx.globalAlpha = 1;
    ctx.fillStyle = s.seaG; ctx.fillRect(0, sea, W, H - sea);
    ctx.strokeStyle = 'rgba(255,224,170,.32)'; ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) { const yy = sea + 8 + i * 11 + Math.sin(t / 900 + i) * 1.2; ctx.globalAlpha = 0.36 - i * 0.09; ctx.beginPath(); ctx.moveTo(W * 0.5 - 60 + Math.sin(t / 1200 + i) * 12, yy); ctx.lineTo(W * 0.5 + 60 - Math.cos(t / 1300 + i) * 10, yy); ctx.stroke(); }
    ctx.globalAlpha = 1;
    for (const l of s.lanterns) {
      const x = l.x0 + Math.sin(t / 1700 + l.phase) * 9, y = l.y, k = 1 + l.pop * 0.55;
      const glow = ctx.createRadialGradient(x, y, 1, x, y, 32 * k); glow.addColorStop(0, l.cols[0] + 'cc'); glow.addColorStop(1, l.cols[0] + '00');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, 32 * k, 0, 6.2832); ctx.fill();
      ctx.fillStyle = l.cols[0]; ctx.beginPath(); ctx.ellipse(x, y, 10.5 * k, 13.5 * k, 0, 0, 6.2832); ctx.fill();
      ctx.fillStyle = l.cols[1]; ctx.beginPath(); ctx.ellipse(x, y + 2 * k, 6.2 * k, 7.6 * k, 0, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#3a1f12'; ctx.fillRect(x - 4.5 * k, y + 12.5 * k, 9 * k, 2.2 * k);
      ctx.fillStyle = '#fff6d8'; ctx.beginPath(); ctx.arc(x, y + 10 * k, 2.1 * k, 0, 6.2832); ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const p of s.parts) { const f = 1 - p.age / p.life; if (f <= 0) continue; ctx.globalAlpha = Math.max(0, f); ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.4, p.size * (0.5 + f * 0.5)), 0, 6.2832); ctx.fill(); }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }

  /* v3.9.2 跨年一起玩：2–6 人一机传阅抽卡派对（纯本机，零新接口） */
  const PARTY_DEFAULT_NAMES = ['我', '朋友A', '朋友B', '朋友C', '朋友D', '朋友E'];
  const PARTY_MAX = 6, PARTY_MIN = 2, PARTY_TURNS = 2;
  const PARTY_TYPES = {
    truth: { icon: '💬', label: '真心话' }, dare: { icon: '🔥', label: '大冒险' },
    group: { icon: '🎊', label: '全员行动' }, vote: { icon: '🗳️', label: '默契投票' },
  };
  const PARTY_DECK = [
    { type: 'truth', text: '2026 年最开心的一天是哪一天？发生了什么？' },
    { type: 'truth', text: '2026 年你最想感谢的人是谁？想对 TA 说什么？' },
    { type: 'truth', text: '2027 年最想实现的一个愿望是什么？' },
    { type: 'truth', text: '你今年做过最勇敢的一件事是什么？' },
    { type: 'truth', text: '手机相册里最近一张照片拍了什么？说说它的故事' },
    { type: 'truth', text: '最近单曲循环的一首歌是什么？为什么喜欢它？' },
    { type: 'truth', text: '2026 年学会的一个新技能或小本领是什么？' },
    { type: 'truth', text: '你最喜欢自己身上的哪一个优点？' },
    { type: 'truth', text: '如果明天突然放假一天，你最想做什么？' },
    { type: 'truth', text: '今年最想重来一次的事情是什么？' },
    { type: 'truth', text: '说一件最近让你偷偷开心的小事' },
    { type: 'truth', text: '2027 年你最想和谁一起完成什么心愿？' },
    { type: 'dare', text: '用最夸张的语气对大家说一句：新年快乐！' },
    { type: 'dare', text: '学一声小猫叫，并说：喵，2027 请多关照' },
    { type: 'dare', text: '单脚站立 10 秒，成功就算完成' },
    { type: 'dare', text: '夸在场每一位玩家一句真心话' },
    { type: 'dare', text: '唱出最近最洗脑的一句歌词' },
    { type: 'dare', text: '模仿一个动物或表情包，让大家猜是什么' },
    { type: 'dare', text: '用播音腔念出今天的日期和天气' },
    { type: 'dare', text: '给大家表演一个 5 秒的舞蹈动作' },
    { type: 'dare', text: '对旁边的人说：2027 也要一起玩！' },
    { type: 'dare', text: '闭眼 5 秒后说出你现在最想吃的东西' },
    { type: 'dare', text: '用最搞笑的语气说一遍：新年快乐，万事顺意' },
    { type: 'dare', text: '做一个你觉得最酷的表情，保持 3 秒' },
    { type: 'group', text: '全场一起倒数：5、4、3、2、1 —— 新年快乐！🎉' },
    { type: 'group', text: '每个人说一个 2027 的新年愿望，说完一起鼓掌' },
    { type: 'group', text: '所有人同时比一个爱心，定格 3 秒 📸' },
    { type: 'group', text: '每人说一句对 2026 的告别语' },
    { type: 'group', text: '全员一起喊：2027，我们来了！' },
    { type: 'group', text: '每个人夸右手边的人一句' },
    { type: 'group', text: '所有人一起深呼吸 3 次，把 2026 的烦恼呼出去' },
    { type: 'group', text: '全场一起比「耶」，拍一张跨年合照' },
    { type: 'vote', text: '2027 年谁最可能暴富？' },
    { type: 'vote', text: '谁最有可能成为大明星？' },
    { type: 'vote', text: '谁最可能是熬夜冠军？' },
    { type: 'vote', text: '谁最会讲冷笑话？' },
    { type: 'vote', text: '谁最有可能环游世界？' },
    { type: 'vote', text: '谁最会安慰人？' },
    { type: 'vote', text: '谁最可能成为学霸？' },
    { type: 'vote', text: '谁最可能是隐藏的吃货？' },
  ];
  let partySession = null;
  let partyNames = PARTY_DEFAULT_NAMES.slice(0, 3);
  let partyEditing = false;
  function partyOwnerIndex(s) { return s.turn % s.players.length; }
  function partyRoster() {
    const out = [];
    for (let i = 0; i < partyNames.length; i++) out.push(String(partyNames[i] || '').trim() || ('玩家 ' + (i + 1)));
    return out;
  }
  function renderParty() {
    if (partySession && partySession.stage !== 'done') { renderPartyStage(); return; }
    partySession = null;
    renderPartySetup();
  }
  function renderPartySetup() {
    partyEditing = false;
    page.replaceChildren(pageHead('NEW YEAR PARTY · 一机多人', '跨年一起玩', '2–6 个人，一部手机轮流抽卡：真心话 · 大冒险 · 全员行动 · 默契投票，玩完出「跨年派对战绩」。'));
    const sec = section('玩家名单', PARTY_MIN + '–' + PARTY_MAX + ' 人 · 按名单顺序轮流抽卡');
    const list = el('div', 'ny-party-names'); list.id = 'nyPartyNames';
    const drawNames = () => {
      list.replaceChildren();
      partyNames.forEach((name, i) => {
        const row = el('div', 'ny-party-namerow');
        row.append(el('span', 'ny-party-num', String(i + 1)));
        const input = el('input', 'ny-party-name');
        input.type = 'text'; input.maxLength = 8; input.value = name; input.readOnly = !partyEditing;
        input.setAttribute('aria-label', '第 ' + (i + 1) + ' 位玩家昵称');
        input.placeholder = '玩家 ' + (i + 1);
        input.addEventListener('input', () => { partyNames[i] = input.value.slice(0, 8); });
        row.append(input); list.append(row);
      });
    };
    drawNames();
    const tools = el('div', 'ny-inline-actions ny-party-tools');
    const add = btn('＋ 加人', 'ny-ghost'); add.disabled = partyNames.length >= PARTY_MAX;
    const del = btn('－ 减人', 'ny-ghost'); del.disabled = partyNames.length <= PARTY_MIN;
    const syncCount = () => { add.disabled = partyNames.length >= PARTY_MAX; del.disabled = partyNames.length <= PARTY_MIN; };
    add.addEventListener('click', throttled(() => {
      if (partyNames.length >= PARTY_MAX) { notice('最多 6 个人一起玩'); return; }
      partyNames.push(PARTY_DEFAULT_NAMES[partyNames.length] || ('朋友' + partyNames.length));
      drawNames(); syncCount();
    }));
    del.addEventListener('click', throttled(() => {
      if (partyNames.length <= PARTY_MIN) { notice('至少 2 个人才能开派对'); return; }
      partyNames.pop(); drawNames(); syncCount();
    }));
    const edit = btn('✏️ 改名字', 'ny-ghost');
    edit.addEventListener('click', throttled(() => {
      partyEditing = !partyEditing; drawNames();
      edit.textContent = partyEditing ? '✔️ 改好了' : '✏️ 改名字';
      if (partyEditing) { const inp = list.querySelector('input'); if (inp) { inp.readOnly = false; inp.focus(); } }
    }));
    tools.append(add, del, edit);
    sec.append(list, tools);
    page.append(sec);
    const go = btn('🎉 开始派对', 'ny-primary');
    go.addEventListener('click', throttled(() => startParty()));
    page.append(go);
    page.append(el('p', 'ny-privacy', '玩法：每人轮流抽 ' + PARTY_TURNS + ' 张卡；真心话 / 大冒险 / 全员行动 完成后 +1 分，默契投票 被投到的人 +1 分。全部在这台手机里进行，不联网、不上传。'));
  }
  function startParty(roster) {
    const names = Array.isArray(roster) && roster.length >= PARTY_MIN ? roster.slice(0, PARTY_MAX) : partyRoster();
    (partyNames = names);
    partySession = {
      players: names.map((n) => ({ name: n, score: 0 })), turn: 0, total: names.length * PARTY_TURNS,
      stage: 'hand', card: null, used: {}, completed: 0, lastVote: -1, ranked: null,
    };
    renderPartyStage();
  }
  function drawPartyCard() {
    const s = partySession; if (!s || s.stage !== 'hand') return;
    if (Object.keys(s.used).length >= PARTY_DECK.length) s.used = {};
    let idx = randomIndex(PARTY_DECK.length), guard = 0;
    while (s.used[idx] && guard++ < 200) idx = randomIndex(PARTY_DECK.length);
    s.used[idx] = 1;
    const c = PARTY_DECK[idx];
    s.card = { type: c.type, text: c.text };
    s.stage = 'card';
    renderPartyStage();
  }
  function partyNextTurn() {
    const s = partySession; if (!s) return;
    s.turn += 1; s.card = null; s.lastVote = -1;
    if (s.turn >= s.total) { finishParty(); return; }
    s.stage = 'hand'; renderPartyStage();
  }
  function partyDone() {
    const s = partySession; if (!s || s.stage !== 'card' || !s.card || s.card.type === 'vote') return;
    if (s.card.type === 'group') s.players.forEach((p) => { p.score += 1; });
    else s.players[partyOwnerIndex(s)].score += 1;
    s.completed += 1;
    partyNextTurn();
  }
  function partySkip() {
    const s = partySession; if (!s || s.stage !== 'card') return;
    partyNextTurn();
  }
  function partyVote(target) {
    const s = partySession; if (!s || s.stage !== 'card' || !s.card || s.card.type !== 'vote') return;
    if (!(target >= 0 && target < s.players.length) || target === partyOwnerIndex(s)) return;
    s.players[target].score += 1; s.lastVote = target; s.completed += 1; s.stage = 'voteresult';
    renderPartyStage();
  }
  function finishParty() {
    const s = partySession; if (!s) return;
    s.stage = 'done'; s.at = now();
    const ranked = s.players.map((p, i) => ({ name: p.name, score: p.score, i })).sort((a, b) => b.score - a.score || a.i - b.i);
    s.ranked = ranked;
    data.party = { at: s.at, players: s.players.length, cards: s.completed, top: ranked[0] ? ranked[0].name : '', names: s.players.map((p) => p.name) };
    save();
    unlock('party');
    renderPartyResult(s);
  }
  function renderPartyStage() {
    const s = partySession; if (!s) { renderPartySetup(); return; }
    if (s.stage === 'done') { renderPartyResult(s); return; }
    const owner = s.players[partyOwnerIndex(s)];
    if (s.stage === 'hand') {
      page.replaceChildren(pageHead('TURN ' + (s.turn + 1) + ' / ' + s.total, '请把手机交给 ' + owner.name, '轮到 ' + owner.name + ' 抽一张跨年卡；其他人先转开视线，不许偷看答案。'));
      const scores = el('div', 'ny-party-scores');
      s.players.forEach((p, i) => { const c = el('span', 'ny-party-chip' + (i === partyOwnerIndex(s) ? ' is-now' : '')); c.append(el('b', '', p.name), el('i', '', p.score + ' 分')); scores.append(c); });
      const draw = btn('🎴 抽一张跨年卡', 'ny-primary');
      draw.addEventListener('click', throttled(drawPartyCard));
      page.append(scores, draw);
      return;
    }
    if (s.stage === 'voteresult') {
      const target = s.players[s.lastVote] || owner;
      page.replaceChildren(pageHead('VOTE IN', '这一票投给了 ' + target.name, target.name + ' +1 分，跨年默契值 +1。'));
      const next = btn('下一位 →', 'ny-primary');
      next.addEventListener('click', throttled(partyNextTurn));
      page.append(next); return;
    }
    const c = s.card || PARTY_DECK[0], meta = PARTY_TYPES[c.type] || PARTY_TYPES.truth;
    page.replaceChildren(pageHead('CARD ' + (s.turn + 1) + ' / ' + s.total, meta.icon + ' ' + meta.label, '轮到 ' + owner.name + ' · 已完成 ' + s.completed + ' 张'));
    const cardEl = el('section', 'ny-party-card ny-party-t-' + c.type);
    cardEl.append(el('span', 'ny-party-badge', meta.icon + ' ' + meta.label), el('p', 'ny-party-text', c.text), el('small', '', '抽卡人：' + owner.name));
    page.append(cardEl);
    if (c.type === 'vote') {
      page.append(el('p', 'ny-party-hint', owner.name + ' 来选一个：谁最符合上面这句话？'));
      const wrap = el('div', 'ny-party-votes');
      s.players.forEach((p, i) => {
        if (i === partyOwnerIndex(s)) return;
        const b = btn(p.name, 'ny-party-vote'); b.dataset.voter = String(i);
        b.addEventListener('click', throttled(() => partyVote(i)));
        wrap.append(b);
      });
      page.append(wrap);
    } else {
      const row = el('div', 'ny-inline-actions');
      const skip = btn('跳过这张', 'ny-ghost'); skip.addEventListener('click', throttled(partySkip));
      const ok = btn(c.type === 'group' ? '全员完成 ✓ 每人 +1' : '完成了 ✓ +1 分', 'ny-primary'); ok.addEventListener('click', throttled(partyDone));
      row.append(skip, ok); page.append(row);
    }
    page.append(el('p', 'ny-privacy', '本机进行中 · 关闭跨年活动后本局清空'));
  }
  function renderPartyResult(s) {
    const ranked = s.ranked || [];
    const topScore = ranked.length ? ranked[0].score : 0;
    page.replaceChildren(pageHead('PARTY OVER', '跨年派对战绩', '一共完成 ' + s.completed + ' 张跨年卡，' + s.players.length + ' 位玩家一起跨进 2027。'));
    const card = el('section', 'ny-party-result glass');
    card.append(el('div', 'ny-party-crown', '👑'));
    card.append(el('b', 'ny-party-top', ranked[0] ? ranked[0].name : '跨年派对王'), el('span', 'ny-party-topmeta', '最高分 ' + topScore + ' 分 · 跨年派对王'));
    const rank = el('div', 'ny-party-rank');
    ranked.forEach((r, i) => {
      const row = el('div', 'ny-party-rankrow' + (i === 0 ? ' is-top' : ''));
      row.append(el('span', 'ny-party-medal', i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : String(i + 1)), el('b', '', r.name), el('i', '', r.score + ' 分'));
      rank.append(row);
    });
    card.append(rank, el('small', 'ny-party-date', '战绩只存在这台手机 · 新纪念章「派对发起人」已点亮'));
    page.append(card);
    const row = el('div', 'ny-inline-actions');
    const other = btn('👥 换人再开', 'ny-ghost'); other.addEventListener('click', throttled(() => { partySession = null; renderPartySetup(); }));
    const again = btn('🔁 原班人马再来一局', 'ny-primary'); again.addEventListener('click', throttled(() => startParty(s.players.map((p) => p.name))));
    row.append(other, again); page.append(row);
  }

  const PAGES = {
    home: renderHome, countdown: renderCountdown, catch: renderCatch, bubbles: renderBubbles,
    blindbox: renderBlindbox, quiz: renderQuiz, rhythm: renderRhythm, match: renderMatch,
    wish: renderWish, sign: renderSign, poster: renderPoster, report: renderReport,
    badges: renderBadges, invite: renderInvite, firework: renderFirework, wall: renderWall,
    party: renderParty, riddle: renderRiddle,
  };
  const ACTIONS = {
    open: () => openRoot('home'), close: closeRoot, home: goHome,
    countdown: () => setPage('countdown'), music: playLocalMusic, calendar: downloadCalendar,
    catch: () => setPage('catch'), 'catch-start': startCatch,
    bubbles: () => setPage('bubbles'), blindbox: () => setPage('blindbox'),
    quiz: () => setPage('quiz'), 'quiz-start': startQuiz,
    rhythm: () => setPage('rhythm'), 'rhythm-start': startRhythm, 'rhythm-hit': () => {},
    match: () => setPage('match'), 'match-start': startMatch,
    wish: () => setPage('wish'), sign: () => setPage('sign'), poster: () => setPage('poster'),
    report: () => setPage('report'), badges: () => setPage('badges'), invite: () => setPage('invite'),
    points: () => { closeRoot(); if (app()) app().setView('points'); },
    skin: () => { data.commemorativeBubble = !data.commemorativeBubble; save(); applyActivityVisibility(); renderHome(); },
    reset: (b) => {
      if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = '再点一次，确认清空本机活动'; resetTimer = setTimeout(() => { b.dataset.confirm = ''; b.textContent = '重置本机活动'; }, 3000); return; }
      const fresh = freshData(); data = fresh; save(); revokePoster(); partySession = null; reportCache = null; bookData = null; bookIdx = 0; notice('当前账号的本机活动进度已重置'); renderHome(); updateEntryBadge();
    },
    'hidden-poster': () => { setPage('poster'); generatePoster('hidden'); },
    'invite-poster': () => { setPage('poster'); generatePoster('invite'); },
    firework: () => setPage('firework'),
    wall: () => setPage('wall'), 'wall-launch': wallLaunch, 'wall-light': (b) => wallLight(b),
    party: () => setPage('party'), riddle: () => setPage('riddle'),
    random: () => { const k = pickRandomPlay(); if (!k) return; setPage(k); notice('🎲 随机抽到：' + (PLAY_NAMES[k] || k)); },
    sayhi: () => { const a = app(), list = (a && a.state && a.state.ais) || []; closeRoot(); if (list.length && typeof a.openAiChat === 'function') a.openAiChat(list[0]); else if (a && typeof a.setView === 'function') a.setView('messages'); },
    played: () => {
      const played = playedToday(), left = PLAY_KEYS.filter((k) => !played.includes(k));
      if (!left.length) { notice('🎉 今天的 ' + PLAY_KEYS.length + ' 个玩法都玩过啦'); return; }
      const names = left.slice(0, 3).map((k) => PLAY_NAMES[k] || k).join('、');
      notice('今天还没玩 ' + left.length + ' 个：' + names + (left.length > 3 ? ' 等' : ''));
    },
    zero: () => zeroOpen(false, now() >= MIDNIGHT),
    'fw-pattern': (b) => { if (!fwSession) return; fwSession.pattern = b.dataset.fwPattern || 'peony'; $$('[data-fw-pattern]', root).forEach((x) => x.classList.toggle('is-on', x === b)); },
    'fw-palette': (b) => { if (!fwSession) return; fwSession.palette = Math.max(0, FW_PALETTES.findIndex((p) => p.id === b.dataset.fwPalette)); $$('[data-fw-palette]', root).forEach((x) => x.classList.toggle('is-on', x === b)); },
    'fw-text': fwLaunchText, 'fw-show': fwStartShow, 'fw-save': fwSaveImage,
    'fw-sound': (b) => { if (!fwSession) return; fwSession.sound = !fwSession.sound; b.textContent = fwSession.sound ? '🔊 音效：开' : '🔇 音效：关'; },
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTimeout(phaseTimer); phaseTimer = 0; clearTimeout(tickTimer); tickTimer = 0; clearTimeout(quizTimer); quizTimer = 0;
      cancelAnimationFrame(fxRaf); fxRaf = 0; cancelAnimationFrame(gameRaf); gameRaf = 0; cancelAnimationFrame(rhythmRaf); rhythmRaf = 0;
      cancelAnimationFrame(fwRaf); fwRaf = 0; if (fwSession) { clearTimeout(fwSession.holdTimer); fwSession.drag = null; }
      if (nyMusic) { try { nyMusic.pause(); } catch {} }
      zeroPause();
      return;
    }
    applyActivityVisibility();
    if (zero && !zero.hidden) {
      if (zeroMode === 'newyear') { const a = $('#nyZeroActions', zero); if (a) a.hidden = false; zeroStartShow(); zeroBlessStart(); zeroCuSync(); }
      else { zeroLastSec = -1; zeroTick(true); }
    }
    if (root && !root.hidden) {
      if (root.dataset.page === 'countdown') tickCountdown(true);
      else if (root.dataset.page === 'home') tickHome();
      else if (root.dataset.page === 'quiz' && quizSession && !quizSession.answered) { quizSession.deadline = performance.now() + 10000; tickQuiz(); }
      else if (root.dataset.page === 'catch' && gameSession) { const info = $('#nyCatchInfo', root); if (info) info.textContent = '切回来啦，请重新开始这一局'; gameSession = null; const b = $('[data-action="catch-start"]', root); if (b) { b.disabled = false; b.textContent = '重新开始'; } }
      else if (root.dataset.page === 'firework' && fwSession) { fwSession.lastTs = 0; fwRaf = requestAnimationFrame(fwLoop); }
      else if (root.dataset.page === 'rhythm' && rhythmSession) { rhythmSession = null; const b = $('[data-action="rhythm-start"]', root); if (b) { b.disabled = false; b.textContent = '重新开始'; } }
    }
    schedulePhaseTick();
  });
  window.addEventListener('xy:app-ready', onReady);
  window.addEventListener('xy:update-info', (e) => updateConfig(e.detail));
  window.addEventListener('xy:auth-hidden', () => {
    stopLoops();
    closeZero();
    if (root) { root.hidden = true; root.dataset.page = ''; }
    ready = false; data = null; dataKey = ''; reportCache = null; bookData = null; bookIdx = 0; partySession = null;
    de.removeAttribute('data-ny-active'); de.removeAttribute('data-ny-bubble'); de.removeAttribute('data-ny-countdown-open');
    if (headButton) headButton.hidden = true; if (sideButton) sideButton.hidden = true;
    revokePoster();
    startAuthNy();
  });
  window.addEventListener('pagehide', () => { stopLoops(); zeroPause(); });

  window.xyNewYear = {
    open: () => openRoot('home'), close: closeRoot,
    isZeroQuiet: zeroQuiet,
    openZero: () => zeroOpen(false, now() >= MIDNIGHT),
    zeroInfo: () => (zero ? {
      exists: true, open: !zero.hidden, mode: zeroMode, auto: zeroAuto, fx: zeroRaf ? 1 : 0, fxState: zero.dataset.fx || '',
      num: ($('#nyZeroNum', zero) || {}).textContent || '', kicker: ($('#nyZeroKicker', zero) || {}).textContent || '', sub: ($('#nyZeroSub', zero) || {}).textContent || '',
      rockets: zeroRockets.length, particles: zeroParts.length, blessings: $$('.ny-zero-msg', zero).length,
      actionsShown: !!($('#nyZeroActions', zero) && !$('#nyZeroActions', zero).hidden), newyear: zero.classList.contains('is-newyear'),
      cuShown: !!($('#nyZeroCu', zero) && !$('#nyZeroCu', zero).hidden), cuText: (($('#nyZeroCu', zero) || {}).textContent) || '', cuName: ((($('#nyZeroCu', zero) || {}).dataset) || {}).cu || '',
      reduced: reducedMotion(), static: zero.classList.contains('is-static'),
      autoShown: !!(data && data.zeroAutoShown), midnightSeen: !!(data && data.midnightSeen),
    } : { exists: false, open: false }),
    bookInfo: () => (bookData ? { show: !!(root && root.dataset.page === 'report'), page: bookIdx, total: BOOK_PAGES, count: bookData.count, mine: bookData.mine, activeDays: bookData.activeDays, friends: bookData.friends, ais: bookData.ais, topRooms: bookData.topRooms.map((x) => x.name + ':' + x.n), topPeople: bookData.topPeople.map((x) => x.name + ':' + x.n), keywords: bookData.keywords.map((k) => k.word), badges: bookData.badges, wallN: bookData.wallN, shardsN: bookData.shardsN, partyDone: bookData.partyDone, midnightSeen: bookData.midnightSeen, card: !!(posterBlob && posterUrl), cardImg: !!(root && $('#nyBookPreview img', root)) } : null),
    wallInfo: () => (wallSession ? { running: !!wallRaf, lanterns: wallSession.lanterns.length, parts: wallSession.parts.length, wishes: data ? data.wall.length : 0, reduced: wallSession.reduced, ys: wallSession.lanterns.map((l) => Math.round(l.y)) } : null),
    partyInfo: () => (partySession ? { stage: partySession.stage, turn: partySession.turn, total: partySession.total, completed: partySession.completed, type: partySession.card ? partySession.card.type : '', players: partySession.players.map((p) => ({ name: p.name, score: p.score })), ranked: partySession.ranked ? partySession.ranked.map((r) => r.name + ':' + r.score) : null, saved: !!(data && data.party) } : null),
    fireworkInfo: () => (fwSession ? { running: !!fwRaf, rockets: fwSession.rockets.length, particles: fwSession.parts.length, pattern: fwSession.pattern, palette: (FW_PALETTES[fwSession.palette] || FW_PALETTES[0]).id, show: fwSession.showUntil > 0, bursts: fwSession.bursts, sound: fwSession.sound, badges: data ? data.badges.length : 0 } : null),
    randomInfo: () => { const played = data ? playedToday() : [], bar = root && $('#nyRandomBar', root); return { shown: !!(bar && !root.hidden && root.dataset.page === 'home'), total: PLAY_KEYS.length, day: data ? data.playDay : '', today: dayKey(), played: played.slice(), left: PLAY_KEYS.filter((k) => !played.includes(k)), lastPick: lastRandomKey, btnText: (($('#nyRandomBtn', root) || {}).textContent) || '', pillText: (($('#nyPlayedPill', root) || {}).textContent) || '', pillN: (($('#nyPlayedPill', root) || {}).dataset || {}).n || '' }; },
    schedInfo: () => { const t = now(), w = root && $('#nySched', root); const hd = schedHead(t); return { shown: !!(w && !root.hidden && root.dataset.page === 'home'), title: hd.title, sub: hd.sub, cards: w ? $$('.ny-sched-card', w).length : 0, scrollable: w ? (() => { const r = $('#nySchedRow', w); return r ? r.scrollWidth - r.clientWidth : 0; })() : 0, slots: SCHED.map((s) => ({ key: s.key, hm: s.hm, k: schedState(s, t).k, label: schedState(s, t).label, action: s.action })) }; },
    getDiagnostics: () => ({ mounted, ready, enabled: runtimeEnabled, active: activeAt(), phase: phase(), rootOpen: !!(root && !root.hidden), particles: particles.length, fxRunning: !!fxRaf, gameRunning: !!gameRaf, quizTimer: !!quizTimer, dataKeyPrefix: PREFIX, localOnly: true }),
    authNyInfo: () => ({ pill: !!authPill, shown: !!(authPill && authPill.isConnected && !authPill.hidden), text: authPill ? authPill.textContent : '', timer: !!authTimer, enabled: runtimeEnabled, phase: phase() }),
    firstWordInfo: () => { const r = firstWordRec(), w = root && $('#nyFirstWord', root); return { rec: r, sig: w ? w.dataset.sig : '', shown: !!(w && !root.hidden && root.dataset.page === 'home'), where: w ? ((w.querySelector('.ny-firstword-meta') || {}).textContent || '') : '', quote: w ? ((w.querySelector('.ny-firstword-quote') || {}).textContent || '') : '', empty: !!(w && w.querySelector('.ny-firstword-empty')), btn: !!(w && w.querySelector('#nyFirstWordGo')) }; },
    tailInfo: () => { const w = root && $('#nyTailCd', root), t = now(), c = tailCdCopy(t); return { shown: !!(w && !root.hidden && root.dataset.page === 'home'), label: c.label, time: c.time, note: c.note, last: !!c.last, ms: Math.max(0, END - t), domLabel: w ? (($('#nyTailLb', w) || {}).textContent || '') : '', domTime: w ? (($('#nyTailTm', w) || {}).textContent || '') : '', domNote: w ? (($('#nyTailNote', w) || {}).textContent || '') : '', cls: w ? w.className : '', heroSub: (($('#nyHeroSub', root) || {}).textContent || ''), desc: (($('#nyHomeDesc', root) || {}).textContent || '') }; },
    riddleInfo: () => { const s = riddleSess, lit = riddleLit(), e = root && $('#nyRiddleEntry', root), c = root && $('#nyRdCard', root); return { entryShown: !!(e && !root.hidden && root.dataset.page === 'home'), entryText: e ? (e.innerText || '').replace(/\s+/g, ' ').trim() : '', lit: lit.slice(), litCount: lit.length, total: RIDDLES.length, idx: s ? s.idx : -1, picked: s ? s.picked : -1, done: !!(s && s.done), replay: !!(s && s.replay), right: s ? s.right : 0, lampsLit: root ? $$('.ny-rd-lamp.is-lit', root).length : 0, q: (root && $('.ny-rd-q', root) || {}).textContent || '', opts: c ? $$('.ny-rd-opt', c).map((b) => b.textContent) : [], rightOpt: c ? (($('.ny-rd-opt.is-right', c) || {}).textContent || '') : '', why: (root && $('.ny-rd-why', root) || {}).textContent || '', sub: (root && $('.ny-section-head span', root) || {}).textContent || '' }; },
    // 仅供本地自动化验收：通过 Playwright 固定系统时钟，不提供服务器或账号测试后门。
    replay: () => celebrate(true),
  };
  if (app() && app().state && app().state.booted) onReady(); else startAuthNy();
})();
