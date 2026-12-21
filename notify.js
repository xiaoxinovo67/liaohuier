'use strict';
/* 昕屿 · 系统通知中心（服务端，零依赖） */

function initNotify({ db, saveDb, sendJson, readBody, requireAuth, sendToUser }) {
  const MAX_PER_USER = 80;
  const MAX_TOTAL = 3000;

  function ensure() {
    if (!Array.isArray(db.notifications)) db.notifications = [];
    return db.notifications;
  }
  function unreadOf(userId) {
    return ensure().filter((n) => n && n.userId === userId && !n.read).length;
  }
  function listOf(userId) {
    return ensure()
      .filter((n) => n && n.userId === userId)
      .sort((a, b) => (b.ts || 0) - (a.ts || 0))
      .slice(0, MAX_PER_USER);
  }
  function trim(userId) {
    const arr = ensure();
    const mine = arr.filter((n) => n.userId === userId);
    if (mine.length > MAX_PER_USER) {
      const drop = new Set(mine.sort((a, b) => (a.ts || 0) - (b.ts || 0)).slice(0, mine.length - MAX_PER_USER).map((n) => n.id));
      db.notifications = arr.filter((n) => !drop.has(n.id));
    }
    if (db.notifications.length > MAX_TOTAL) db.notifications = db.notifications.slice(-MAX_TOTAL);
  }
  function push(userId, item) {
    if (!userId) return null;
    const it = item && typeof item === 'object' ? item : {};
    const n = {
      id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      userId,
      type: String(it.type || 'system').slice(0, 24),
      title: String(it.title || '新通知').slice(0, 60),
      body: String(it.body || '').slice(0, 200),
      data: it.data && typeof it.data === 'object' ? it.data : {},
      ts: Date.now(),
      read: false,
    };
    ensure().push(n);
    trim(userId);
    try { saveDb(); } catch {}
    try { sendToUser(userId, 'notify:new', { notification: n, unread: unreadOf(userId) }); } catch {}
    return n;
  }

  async function handleApi(req, res, url) {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const p = url.pathname, m = req.method, uid = a.user.id;

    if (m === 'GET' && p === '/api/notifications') {
      return sendJson(res, 200, { ok: true, notifications: listOf(uid), unread: unreadOf(uid) });
    }
    if (m === 'POST' && p === '/api/notifications/read') {
      let b = {};
      try { b = await readBody(req); } catch {}
      const ids = Array.isArray(b.ids) ? new Set(b.ids.map(String)) : null;
      let changed = false;
      for (const n of ensure()) {
        if (!n || n.userId !== uid || n.read) continue;
        if (b.all === true || !ids || ids.has(n.id)) { n.read = true; changed = true; }
      }
      if (changed) {
        saveDb();
        try { sendToUser(uid, 'notify:read', { unread: unreadOf(uid) }); } catch {}
      }
      return sendJson(res, 200, { ok: true, unread: unreadOf(uid), notifications: listOf(uid) });
    }
    if (m === 'POST' && p === '/api/notifications/clear') {
      let b = {}; try { b = await readBody(req); } catch {}
      let changed = false;
      if (b.readOnly === true) {
        const keep = ensure().filter((n) => n && !(n.userId === uid && n.read));
        if (keep.length !== db.notifications.length) { db.notifications = keep; changed = true; }
      } else {
        const keep = ensure().filter((n) => n && n.userId !== uid);
        if (keep.length !== db.notifications.length) { db.notifications = keep; changed = true; }
      }
      if (changed) saveDb();
      try { sendToUser(uid, 'notify:read', { unread: unreadOf(uid) }); } catch {}
      return sendJson(res, 200, { ok: true, unread: unreadOf(uid), notifications: listOf(uid) });
    }
    return sendJson(res, 404, { ok: false, msg: '接口不存在' });
  }

  return { push, unreadOf, listOf, handleApi };
}

module.exports = initNotify;