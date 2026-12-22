'use strict';
/* 昕屿 · 每日签到 / 每日任务 / 积分商城（服务端，零依赖） */

const TZ_MS = 8 * 3600 * 1000;

function dayKey(ts = Date.now()) { return new Date(ts + TZ_MS).toISOString().slice(0, 10); }
function dayMs(key) { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d); }
function prevKey(key) { return new Date(dayMs(key) - 86400000).toISOString().slice(0, 10); }
function gapDays(from, to) { return Math.round((dayMs(to) - dayMs(from)) / 86400000); }
function weekdayLabel(key) { return '周' + '日一二三四五六'[new Date(dayMs(key)).getUTCDay()]; }

const TASKS = [
  { id: 'chat', title: '说说话', desc: '在大厅或任意频道发 3 条消息', goal: 3, reward: 10, unit: '条' },
  { id: 'bottle', title: '海边散步', desc: '去漂流瓶里捡 1 次瓶子', goal: 1, reward: 8, unit: '次' },
  { id: 'dm', title: '悄悄话', desc: '给好友发 1 条私聊消息', goal: 1, reward: 12, unit: '条' },
];
const TASK_MAP = new Map(TASKS.map((t) => [t.id, t]));

const SHOP = [
  { id: 'double_card', name: '双倍积分卡', icon: '×2', desc: '下一次签到获得的积分翻倍，签到后自动使用。', price: 50, type: 'consumable' },
  { id: 'streak_shield', name: '连续签到保护卡', icon: '🛡', desc: '漏签 1 天时自动接上连续天数（7 天内有效），签到后自动使用。', price: 80, type: 'consumable' },
  { id: 'title_wave', name: '称号 · 海风听众', icon: '🌊', desc: '永久称号，购买后可以佩戴在个人资料里。', price: 120, type: 'title', title: '海风听众' },
  { id: 'title_bottle', name: '称号 · 漂流瓶收藏家', icon: '🍾', desc: '永久称号，购买后可以佩戴在个人资料里。', price: 160, type: 'title', title: '漂流瓶收藏家' },
  { id: 'title_star', name: '称号 · 守夜人', icon: '🌙', desc: '永久称号，送给总在深夜出现的人。', price: 200, type: 'title', title: '守夜人' },
  { id: 'title_whale', name: '称号 · 深海回声', icon: '🐋', desc: '永久称号，安静又有力量。', price: 240, type: 'title', title: '深海回声' },
];
const SHOP_MAP = new Map(SHOP.map((x) => [x.id, x]));

const WHEEL_COST = 20;
const WHEEL = [
  { id: 'p5', label: '5 积分', short: '5 分', kind: 'points', value: 5, weight: 26 },
  { id: 'p10', label: '10 积分', short: '10 分', kind: 'points', value: 10, weight: 22 },
  { id: 'double', label: '双倍积分卡 ×1', short: '双倍卡', kind: 'item', value: 'double_card', weight: 11 },
  { id: 'p30', label: '30 积分', short: '30 分', kind: 'points', value: 30, weight: 8 },
  { id: 'shell', label: '1 积分安慰奖', short: '1 分', kind: 'points', value: 1, weight: 18 },
  { id: 'shield', label: '连续签到保护卡 ×1', short: '保护卡', kind: 'item', value: 'streak_shield', weight: 8 },
  { id: 'p50', label: '50 积分', short: '50 分', kind: 'points', value: 50, weight: 3 },
  { id: 'title_wave', label: '称号 · 海风听众', short: '海风称号', kind: 'title', value: 'title_wave', weight: 4 },
];

function initPoints({ db, saveDb, saveDbNow, sendJson, readBody, requireAuth, sendToUser }) {
  function ensureUser(u) {
    if (!u || typeof u !== 'object') return u;
    if (!Number.isFinite(u.points) || u.points < 0) u.points = 0;
    u.points = Math.floor(u.points);
    if (!u.inventory || typeof u.inventory !== 'object' || Array.isArray(u.inventory)) u.inventory = {};
    for (const k of Object.keys(u.inventory)) {
      const n = Number(u.inventory[k]);
      u.inventory[k] = Number.isFinite(n) && n > 0 ? Math.min(99, Math.floor(n)) : 0;
    }
    if (!u.checkin || typeof u.checkin !== 'object' || Array.isArray(u.checkin)) u.checkin = {};
    if (!Array.isArray(u.checkin.days)) u.checkin.days = [];
    if (typeof u.checkin.lastDate !== 'string') u.checkin.lastDate = '';
    u.checkin.streak = Math.max(0, Math.floor(Number(u.checkin.streak) || 0));
    u.checkin.totalDays = Math.max(0, Math.floor(Number(u.checkin.totalDays) || 0));
    if (typeof u.title !== 'string') u.title = '';
    const today = dayKey();
    if (!u.daily || typeof u.daily !== 'object' || Array.isArray(u.daily) || u.daily.date !== today) {
      u.daily = { date: today, tasks: {}, claimed: {} };
    }
    if (!u.daily.tasks || typeof u.daily.tasks !== 'object' || Array.isArray(u.daily.tasks)) u.daily.tasks = {};
    if (!u.daily.claimed || typeof u.daily.claimed !== 'object' || Array.isArray(u.daily.claimed)) u.daily.claimed = {};
    return u;
  }

  function summaryOf(u) {
    ensureUser(u);
    const today = dayKey();
    const c = u.checkin;
    const daysSet = new Set(c.days || []);
    const week = [];
    for (let i = 13; i >= 0; i--) {
      const key = new Date(dayMs(today) - i * 86400000).toISOString().slice(0, 10);
      week.push({ date: key, label: weekdayLabel(key), day: Number(key.slice(8, 10)), checked: daysSet.has(key), today: key === today });
    }
    const tasks = TASKS.map((t) => {
      const progress = Math.min(t.goal, Math.max(0, Math.floor(Number(u.daily.tasks[t.id]) || 0)));
      const claimed = !!u.daily.claimed[t.id];
      return {
        id: t.id, title: t.title, desc: t.desc, progress, goal: t.goal, reward: t.reward, unit: t.unit,
        claimed, canClaim: !claimed && progress >= t.goal,
      };
    });
    const shop = SHOP.map((it) => {
      const owned = Math.max(0, Math.floor(Number(u.inventory[it.id]) || 0));
      const isTitle = it.type === 'title';
      return {
        id: it.id, name: it.name, icon: it.icon, desc: it.desc, price: it.price, type: it.type,
        title: it.title || '', owned, equipped: !!(isTitle && u.title && u.title === it.title),
        canBuy: u.points >= it.price && !(isTitle && owned > 0),
      };
    });
    return {
      ok: true,
      points: u.points,
      title: u.title || '',
      serverDate: today,
      checkin: {
        checkedToday: c.lastDate === today,
        lastDate: c.lastDate || '',
        streak: c.streak || 0,
        totalDays: c.totalDays || 0,
        week,
      },
      tasks,
      shop,
      inventory: Object.assign({}, u.inventory),
      wheel: {
        cost: WHEEL_COST,
        canSpin: u.points >= WHEEL_COST,
        prizes: WHEEL.map((w, i) => ({ index: i, id: w.id, label: w.label, short: w.short, kind: w.kind })),
      },
    };
  }

  function pushUpdate(user, extra) {
    try {
      const payload = Object.assign({ summary: summaryOf(user) }, extra || {});
      sendToUser(user.id, 'points:update', payload);
    } catch {}
  }

  function recordTask(userId, taskId, delta = 1) {
    const user = findUser(userId);
    if (!user) return;
    const t = TASK_MAP.get(taskId);
    if (!t) return;
    ensureUser(user);
    const cur = Math.max(0, Math.floor(Number(user.daily.tasks[taskId]) || 0));
    if (cur >= t.goal) return;
    const next = Math.min(t.goal, cur + Math.max(1, Math.floor(Number(delta) || 1)));
    user.daily.tasks[taskId] = next;
    saveDb();
    const extra = next >= t.goal && cur < t.goal ? { completedTask: { id: t.id, title: t.title, reward: t.reward } } : {};
    pushUpdate(user, extra);
  }

  function findUser(userId) { return (db.users || []).find((u) => u && u.id === userId) || null; }

  async function handleApi(req, res, url) {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const u = a.user;
    ensureUser(u);
    const m = req.method;
    const p = url.pathname;

    if (m === 'GET' && p === '/api/points/summary') {
      return sendJson(res, 200, summaryOf(u));
    }

    if (m === 'POST' && p === '/api/points/checkin') {
      req.resume && req.resume();
      const today = dayKey();
      const c = u.checkin;
      if (c.lastDate === today) {
        return sendJson(res, 400, { ok: false, code: 'ALREADY_CHECKED', msg: '今天已经签过到啦，明天再来', summary: summaryOf(u) });
      }
      const yesterday = prevKey(today);
      const prevStreak = c.streak || 0;
      let streak = 1;
      let shieldUsed = false;
      if (c.lastDate === yesterday) {
        streak = prevStreak + 1;
      } else if (prevStreak >= 2 && c.lastDate && gapDays(c.lastDate, today) <= 7 && (u.inventory.streak_shield || 0) > 0) {
        u.inventory.streak_shield -= 1;
        streak = prevStreak + 1;
        shieldUsed = true;
      }
      const base = 10;
      const bonus = streak % 7 === 0 ? 20 : (streak % 3 === 0 ? 5 : 0);
      let reward = base + bonus;
      let doubled = false;
      if ((u.inventory.double_card || 0) > 0) {
        u.inventory.double_card -= 1;
        reward *= 2;
        doubled = true;
      }
      c.lastDate = today;
      c.streak = streak;
      c.totalDays = (c.totalDays || 0) + 1;
      if (!c.days.includes(today)) c.days.push(today);
      c.days = c.days.filter((d) => typeof d === 'string' && gapDays(d, today) <= 120).slice(-120);
      u.points += reward;
      saveDbNow();
      const result = { reward, base, bonus, doubled, shieldUsed, streak };
      pushUpdate(u, { result });
      return sendJson(res, 200, Object.assign(summaryOf(u), { result }));
    }

    let tm = p.match(/^\/api\/points\/tasks\/([a-z_]+)\/claim$/);
    if (tm && m === 'POST') {
      req.resume && req.resume();
      const t = TASK_MAP.get(tm[1]);
      if (!t) return sendJson(res, 404, { ok: false, msg: '没有这个任务' });
      const progress = Math.max(0, Math.floor(Number(u.daily.tasks[t.id]) || 0));
      if (progress < t.goal) return sendJson(res, 400, { ok: false, msg: '这个任务还没完成，再努努力' });
      if (u.daily.claimed[t.id]) return sendJson(res, 400, { ok: false, msg: '今天的奖励已经领过了' });
      u.daily.claimed[t.id] = true;
      u.points += t.reward;
      saveDbNow();
      const result = { taskId: t.id, reward: t.reward };
      pushUpdate(u, { result });
      return sendJson(res, 200, Object.assign(summaryOf(u), { result }));
    }

    let sm = p.match(/^\/api\/points\/shop\/([a-z_]+)\/buy$/);
    if (sm && m === 'POST') {
      req.resume && req.resume();
      const it = SHOP_MAP.get(sm[1]);
      if (!it) return sendJson(res, 404, { ok: false, msg: '商品不存在' });
      const owned = Math.max(0, Math.floor(Number(u.inventory[it.id]) || 0));
      if (it.type === 'title' && owned > 0) return sendJson(res, 400, { ok: false, msg: '这个称号已经拥有了' });
      if (it.type === 'consumable' && owned >= 99) return sendJson(res, 400, { ok: false, msg: '这个道具最多囤 99 个' });
      if (u.points < it.price) return sendJson(res, 400, { ok: false, msg: '积分不够，去做做任务或签到吧' });
      u.points -= it.price;
      u.inventory[it.id] = owned + 1;
      saveDbNow();
      const result = { itemId: it.id, name: it.name, price: it.price };
      pushUpdate(u, { result });
      return sendJson(res, 200, Object.assign(summaryOf(u), { result }));
    }

    if (m === 'POST' && p === '/api/points/wheel') {
      req.resume && req.resume();
      if (u.points < WHEEL_COST) return sendJson(res, 400, { ok: false, msg: '积分不够抽一次啦（每次 ' + WHEEL_COST + ' 积分），去做任务或签到攒一点吧', summary: summaryOf(u) });
      u.points -= WHEEL_COST;
      const total = WHEEL.reduce((n, w) => n + w.weight, 0);
      let roll = Math.random() * total, idx = WHEEL.length - 1;
      for (let i = 0; i < WHEEL.length; i++) { roll -= WHEEL[i].weight; if (roll < 0) { idx = i; break; } }
      const prize = WHEEL[idx];
      let label = prize.label, note = '';
      if (prize.kind === 'points') {
        u.points += prize.value;
      } else if (prize.kind === 'item') {
        const cur = Math.max(0, Math.floor(Number(u.inventory[prize.value]) || 0));
        if (cur >= 99) { u.points += 20; note = '道具已满，折算为 20 积分'; } else u.inventory[prize.value] = cur + 1;
      } else if (prize.kind === 'title') {
        const owned = Math.max(0, Math.floor(Number(u.inventory[prize.value]) || 0));
        if (owned > 0) { u.points += 30; label = '30 积分（称号已拥有）'; note = '这个称号已经有了，自动换成 30 积分'; }
        else u.inventory[prize.value] = 1;
      }
      saveDbNow();
      const result = { cost: WHEEL_COST, prizeId: prize.id, label, kind: prize.kind, value: prize.value, index: idx, note };
      pushUpdate(u, { result });
      return sendJson(res, 200, Object.assign(summaryOf(u), { result }));
    }

    if (m === 'POST' && p === '/api/points/title') {
      const b = await readBody(req);
      const id = typeof b.itemId === 'string' ? b.itemId : '';
      if (!id) {
        u.title = '';
        saveDbNow();
        pushUpdate(u);
        return sendJson(res, 200, summaryOf(u));
      }
      const it = SHOP_MAP.get(id);
      if (!it || it.type !== 'title') return sendJson(res, 400, { ok: false, msg: '这个称号不存在' });
      if ((u.inventory[it.id] || 0) <= 0) return sendJson(res, 400, { ok: false, msg: '还没有拥有这个称号' });
      u.title = it.title;
      saveDbNow();
      pushUpdate(u);
      return sendJson(res, 200, summaryOf(u));
    }

    return sendJson(res, 404, { ok: false, msg: '接口不存在' });
  }

  return { handleApi, recordTask, ensureUser, summaryOf, _tasks: TASKS, _shop: SHOP, _wheel: WHEEL };
}

module.exports = initPoints;
