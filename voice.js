'use strict';
/* ============================================================
   昕屿 · 语音厅（多人语音房）
   ------------------------------------------------------------
   · 5–6 位房间号、8 个麦位、最多 12 人（8 麦 + 4 听众）
   · HTTP POST 信令 + 房间 SSE 事件流，音频走 WebRTC P2P（服务端不混音）
   · 房主可禁麦 / 解除禁麦 / 请下麦 / 请出房间 / 关闭房间
   · 零依赖 Node 18+，内存态（服务重启房间自动解散）
   ============================================================ */

const crypto = require('node:crypto');
function hashRoomPass(pw) { return crypto.createHash('sha256').update('xy-room:' + String(pw || '')).digest('hex').slice(0, 32); }
function normRoomPass(raw) { const v = String(raw == null ? '' : raw).trim(); if (!v) return ''; return /^[A-Za-z0-9]{4,12}$/.test(v) ? v : null; }

module.exports = function initVoice(opts) {
  const { sendJson, readBody, requireAuth, COMMON_SEC_HEADERS, filterText, onAudit } = opts;
  const FX_EMOJIS = ['👏', '🎉', '❤️', '🔥', '✨', '😂', '🥳', '🌊', '👍', '🎵'];

  const SEAT_COUNT = 8;
  const MAX_MEMBERS = 12;
  const MAX_CHAT = 60;
  const OFFLINE_GRACE_MS = 9000;
  const HEARTBEAT_MS = 15000;

  /** roomId -> room */
  const rooms = new Map();
  /** roomId -> Set<{ res, userId, alive }> */
  const streams = new Map();
  /** `${roomId}:${userId}` -> timeout */
  const leaveTimers = new Map();
  /** userId -> [ts] */
  const actionHits = new Map();

  let chatSeq = 0;

  function cleanText(raw, max) {
    return String(raw == null ? '' : raw)
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);
  }

  function userOf(a) {
    const u = a.user || {};
    const name = cleanText(u.nickname || u.username || '岛民', 20) || '岛民';
    return { id: String(u.id), name, avatar: cleanText(u.avatar || '', 300) };
  }

  function makeRoomId() {
    for (let i = 0; i < 120; i++) {
      const id = String(Math.floor(100000 + Math.random() * 900000));
      if (!rooms.has(id)) return id;
    }
    return String(Date.now()).slice(-6);
  }

  function hit(uid, max = 180, win = 10000) {
    const now = Date.now();
    const arr = (actionHits.get(uid) || []).filter((t) => now - t < win);
    arr.push(now);
    actionHits.set(uid, arr);
    if (actionHits.size > 5000) actionHits.delete(actionHits.keys().next().value);
    return arr.length > max;
  }

  function publicSeat(seat, idx) {
    if (!seat) return null;
    return {
      seat: idx,
      userId: seat.userId,
      name: seat.name,
      avatar: seat.avatar || '',
      muted: !!seat.muted,
    };
  }

  function roomState(room) {
    return {
      id: room.id,
      title: room.title,
      hostId: room.hostId,
      hostName: room.hostName,
      locked: !!room.passHash,
      seatCount: SEAT_COUNT,
      maxMembers: MAX_MEMBERS,
      seats: room.seats.map((s, i) => publicSeat(s, i)),
      members: [...room.members.values()]
        .sort((a, b) => {
          const as = a.seat == null ? 99 : a.seat;
          const bs = b.seat == null ? 99 : b.seat;
          return as - bs || a.joinedAt - b.joinedAt;
        })
        .map((m) => ({
          id: m.id,
          name: m.name,
          avatar: m.avatar || '',
          seat: m.seat,
          isOwner: m.id === room.hostId,
          online: !!m.online,
        })),
      messages: room.messages.slice(-40),
      notice: room.notice || '',
      hands: (room.hands || []).map((id) => { const m = room.members.get(id); return m ? { id: m.id, name: m.name } : null; }).filter(Boolean),
      forcedMute: [...(room.forcedMute || [])],
      createdAt: room.createdAt,
    };
  }

  function roomSummary(room) {
    return {
      id: room.id,
      title: room.title,
      hostId: room.hostId,
      hostName: room.hostName,
      locked: !!room.passHash,
      memberCount: room.members.size,
      seatCount: SEAT_COUNT,
      notice: room.notice || '',
      speakerCount: room.seats.filter(Boolean).length,
      createdAt: room.createdAt,
    };
  }

  function frame(event, data) {
    return 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  }

  function writeSse(conn, event, data) {
    if (!conn || !conn.alive) return;
    try { conn.res.write(frame(event, data)); } catch {}
  }

  function eachConn(roomId, fn) {
    const set = streams.get(roomId);
    if (!set) return;
    for (const conn of [...set]) fn(conn);
  }

  function notifyUser(roomId, userId, event, data) {
    eachConn(roomId, (conn) => { if (conn.userId === userId) writeSse(conn, event, data); });
  }

  function broadcast(room, event, data) {
    eachConn(room.id, (conn) => writeSse(conn, event, data));
  }

  function broadcastState(room) {
    broadcast(room, 'voice:state', roomState(room));
  }

  function hasConn(roomId, userId) {
    const set = streams.get(roomId);
    if (!set) return false;
    for (const conn of set) if (conn.userId === userId && conn.alive) return true;
    return false;
  }

  function clearLeaveTimer(roomId, userId) {
    const key = roomId + ':' + userId;
    const t = leaveTimers.get(key);
    if (t) { clearTimeout(t); leaveTimers.delete(key); }
  }

  function scheduleOfflineRemoval(room, userId) {
    if (hasConn(room.id, userId)) return;
    const key = room.id + ':' + userId;
    clearLeaveTimer(room.id, userId);
    const t = setTimeout(() => {
      leaveTimers.delete(key);
      const r = rooms.get(room.id);
      if (!r || hasConn(r.id, userId)) return;
      removeMember(r, userId);
    }, OFFLINE_GRACE_MS);
    if (typeof t.unref === 'function') t.unref();
    leaveTimers.set(key, t);
  }

  function closeRoom(room) {
    broadcast(room, 'voice:closed', { roomId: room.id });
    rooms.delete(room.id);
    const set = streams.get(room.id);
    if (set) {
      for (const conn of [...set]) {
        conn.alive = false;
        try { conn.res.end(); } catch {}
      }
      streams.delete(room.id);
    }
    for (const key of [...leaveTimers.keys()]) {
      if (key.startsWith(room.id + ':')) {
        clearTimeout(leaveTimers.get(key));
        leaveTimers.delete(key);
      }
    }
  }

  function removeMember(room, userId) {
    if (!room.members.has(userId)) return;
    const m = room.members.get(userId);
    if (m && m.seat != null && room.seats[m.seat] && room.seats[m.seat].userId === userId) {
      room.seats[m.seat] = null;
    }
    room.members.delete(userId);
    if (Array.isArray(room.hands)) room.hands = room.hands.filter((id) => id !== userId);
    if (room.forcedMute) room.forcedMute.delete(userId);
    clearLeaveTimer(room.id, userId);

    if (room.hostId === userId) {
      const next = [...room.members.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (!next) { closeRoom(room); return; }
      room.hostId = next.id;
      room.hostName = next.name;
      broadcast(room, 'voice:toast', { msg: '房主离开了，' + next.name + ' 成为新房主' });
    }
    broadcastState(room);
  }

  function leaveOtherRooms(userId, exceptRoomId) {
    for (const r of [...rooms.values()]) {
      if (r.id !== exceptRoomId && r.members.has(userId)) removeMember(r, userId);
    }
  }

  function requireMember(room, uid) {
    return room.members.get(uid) || null;
  }

  function takeSeatInRoom(room, member, seat) {
    if (!Number.isInteger(seat) || seat < 0 || seat >= SEAT_COUNT) {
      return { error: [400, '麦位不存在'] };
    }
    const cur = room.seats[seat];
    if (cur && cur.userId !== member.id) return { error: [409, '这个麦位已经有人了'] };
    // 离开原来的麦位
    if (member.seat != null && member.seat !== seat) {
      const old = room.seats[member.seat];
      if (old && old.userId === member.id) room.seats[member.seat] = null;
    }
    if (!cur) {
      room.seats[seat] = { userId: member.id, name: member.name, avatar: member.avatar || '', muted: false };
    }
    member.seat = seat;
    if (Array.isArray(room.hands)) room.hands = room.hands.filter((id) => id !== member.id);
    if (room.forcedMute) room.forcedMute.delete(member.id);
    return { ok: true };
  }

  function clearSeat(room, member) {
    if (member.seat == null) return;
    const s = room.seats[member.seat];
    if (s && s.userId === member.id) room.seats[member.seat] = null;
    member.seat = null;
  }

  /* ---------------- SSE ---------------- */
  function openEvents(req, res, room, user) {
    const cors = res._cors || { Vary: 'Origin' };
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...COMMON_SEC_HEADERS,
      ...cors,
    });
    try { res.write('retry: 2000\n\n'); } catch {}

    const conn = { res, userId: user.id, alive: true };
    let set = streams.get(room.id);
    if (!set) { set = new Set(); streams.set(room.id, set); }
    set.add(conn);

    clearLeaveTimer(room.id, user.id);
    const m = room.members.get(user.id);
    if (m) m.online = true;

    writeSse(conn, 'voice:state', roomState(room));

    const hb = setInterval(() => {
      if (!conn.alive) return;
      try { res.write(': ping\n\n'); } catch {}
    }, HEARTBEAT_MS);
    if (typeof hb.unref === 'function') hb.unref();

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      conn.alive = false;
      clearInterval(hb);
      const s = streams.get(room.id);
      if (s) {
        s.delete(conn);
        if (!s.size) streams.delete(room.id);
      }
      const r = rooms.get(room.id);
      if (!r) return;
      const rm = r.members.get(user.id);
      if (rm) rm.online = false;
      scheduleOfflineRemoval(r, user.id);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
  }

  /* ---------------- 路由 ---------------- */
  async function handleApi(req, res, url) {
    const p = url.pathname;
    const m = req.method;

    if (!p.startsWith('/api/voice')) return false;

    if (m === 'GET' && p === '/api/voice/meta') {
      return sendJson(res, 200, {
        ok: true,
        seatCount: SEAT_COUNT,
        maxMembers: MAX_MEMBERS,
        iceServers: [
          { urls: ['stun:stun.qq.com:3478', 'stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
        ],
      }), true;
    }

    const a = requireAuth(req, res, url);
    if (!a) return true;
    const me = userOf(a);
    if (hit(me.id)) return sendJson(res, 429, { ok: false, msg: '操作太快啦，歇一会儿再试' }), true;

    /* 房间列表 */
    if (p === '/api/voice/rooms' && m === 'GET') {
      const list = [...rooms.values()]
        .map(roomSummary)
        .sort((x, y) => y.memberCount - x.memberCount || y.createdAt - x.createdAt)
        .slice(0, 40);
      return sendJson(res, 200, { ok: true, rooms: list }), true;
    }

    /* 创建房间 */
    if (p === '/api/voice/rooms' && m === 'POST') {
      let body;
      try { body = await readBody(req); } catch (e) { return sendJson(res, e.status || 400, { ok: false, msg: e.message || '请求格式不对' }), true; }
      const title = cleanText(body.title, 24) || (me.name + '的语音厅');
      const pw = normRoomPass(body.password);
      if (pw === null) return sendJson(res, 400, { ok: false, msg: '房间密码需要 4–12 位字母或数字' }), true;
      leaveOtherRooms(me.id, null);
      const id = makeRoomId();
      const now = Date.now();
      const room = {
        id,
        title,
        hostId: me.id,
        hostName: me.name,
        passHash: pw ? hashRoomPass(pw) : '',
        seats: new Array(SEAT_COUNT).fill(null),
        members: new Map(),
        messages: [],
        notice: '',
        hands: [],
        forcedMute: new Set(),
        createdAt: now,
      };
      const host = { id: me.id, name: me.name, avatar: me.avatar, seat: 0, online: false, joinedAt: now };
      room.members.set(me.id, host);
      // 房主默认坐 1 号麦（静音状态，点“开麦”后才采集麦克风）
      room.seats[0] = { userId: me.id, name: me.name, avatar: me.avatar, muted: true };
      rooms.set(id, room);
      return sendJson(res, 200, { ok: true, room: roomState(room) }), true;
    }

    const mm = /^\/api\/voice\/rooms\/([A-Za-z0-9]{3,12})(?:\/(events|join|leave|seat|seat\/leave|seat\/mute|moderate|signal|chat|hand|fx))?$/.exec(p);
    if (!mm) return sendJson(res, 404, { ok: false, msg: '接口不存在' }), true;
    const roomId = mm[1];
    const sub = mm[2] || '';
    const room = rooms.get(roomId);
    if (!room) return sendJson(res, 404, { ok: false, code: 'ROOM_GONE', msg: '语音厅不存在或已关闭' }), true;

    /* 房间 SSE */
    if (m === 'GET' && sub === 'events') {
      if (!room.members.has(me.id)) return sendJson(res, 403, { ok: false, code: 'NOT_IN_ROOM', msg: '你不在这个语音厅里' }), true;
      openEvents(req, res, room, me);
      return true;
    }

    /* 获取房间状态 */
    if (m === 'GET' && !sub) {
      return sendJson(res, 200, { ok: true, room: roomState(room) }), true;
    }

    /* 加入 */
    if (m === 'POST' && sub === 'join') {
      let existing = room.members.get(me.id);
      if (!existing) {
        if (room.passHash) {
          let jb = {}; try { jb = await readBody(req); } catch {}
          if (hashRoomPass(jb && jb.password) !== room.passHash) return sendJson(res, 403, { ok: false, code: 'ROOM_LOCKED', msg: '这个语音厅需要密码，密码不对进不去' }), true;
        }
        if (room.members.size >= MAX_MEMBERS) {
          return sendJson(res, 409, { ok: false, msg: '语音厅满员了（最多 ' + MAX_MEMBERS + ' 人）' }), true;
        }
        leaveOtherRooms(me.id, room.id);
        existing = { id: me.id, name: me.name, avatar: me.avatar, seat: null, online: false, joinedAt: Date.now() };
        room.members.set(me.id, existing);
      } else {
        existing.name = me.name;
        existing.avatar = me.avatar;
      }
      broadcastState(room);
      return sendJson(res, 200, { ok: true, room: roomState(room) }), true;
    }

    /* 退出 */
    if (m === 'POST' && sub === 'leave') {
      removeMember(room, me.id);
      return sendJson(res, 200, { ok: true }), true;
    }

    const member = requireMember(room, me.id);
    if (!member) return sendJson(res, 403, { ok: false, code: 'NOT_IN_ROOM', msg: '你不在这个语音厅里' }), true;

    /* 上麦 / 换麦位 */
    if (m === 'POST' && sub === 'seat') {
      let body;
      try { body = await readBody(req); } catch (e) { return sendJson(res, e.status || 400, { ok: false, msg: e.message || '请求格式不对' }), true; }
      const seat = Number(body.seat);
      const r = takeSeatInRoom(room, member, seat);
      if (r.error) return sendJson(res, r.error[0], { ok: false, msg: r.error[1] }), true;
      broadcastState(room);
      return sendJson(res, 200, { ok: true, room: roomState(room) }), true;
    }

    /* 下麦 */
    if (m === 'POST' && sub === 'seat/leave') {
      clearSeat(room, member);
      broadcastState(room);
      return sendJson(res, 200, { ok: true, room: roomState(room) }), true;
    }

    /* 自己静音 / 开麦 */
    if (m === 'POST' && sub === 'seat/mute') {
      let body;
      try { body = await readBody(req); } catch (e) { return sendJson(res, e.status || 400, { ok: false, msg: e.message || '请求格式不对' }), true; }
      if (member.seat == null) return sendJson(res, 400, { ok: false, msg: '你还没有上麦' }), true;
      const s = room.seats[member.seat];
      if (!s || s.userId !== me.id) return sendJson(res, 400, { ok: false, msg: '麦位状态已变化，请重试' }), true;
      if (body.muted === false && room.forcedMute && room.forcedMute.has(me.id)) return sendJson(res, 403, { ok: false, msg: '你被房主禁麦了，等房主解除后再开麦' }), true;
      s.muted = !!body.muted;
      broadcastState(room);
      return sendJson(res, 200, { ok: true, room: roomState(room) }), true;
    }

    /* 房主管理 */
    if (m === 'POST' && sub === 'moderate') {
      if (room.hostId !== me.id) return sendJson(res, 403, { ok: false, msg: '只有房主可以管理语音厅' }), true;
      let body;
      try { body = await readBody(req); } catch (e) { return sendJson(res, e.status || 400, { ok: false, msg: e.message || '请求格式不对' }), true; }
      const action = String(body.action || '');
      const targetId = String(body.userId || '');

      if (action === 'close') { if (typeof onAudit === 'function') onAudit(me, 'voice.moderate', room.id, room.title, '关闭语音厅'); closeRoom(room); return sendJson(res, 200, { ok: true }), true; }

      if (action === 'notice') {
        const notice = cleanText(body.notice, 120);
        room.notice = notice;
        broadcast(room, 'voice:toast', { msg: notice ? '房主更新了房间公告' : '房主清空了房间公告' });
        broadcastState(room);
        if (typeof onAudit === 'function') onAudit(me, 'voice.moderate', room.id, room.title, notice ? ('更新公告：' + notice.slice(0, 60)) : '清空公告');
        return sendJson(res, 200, { ok: true }), true;
      }

      if (action === 'title') {
        const title = cleanText(body.title, 24);
        if (!title) return sendJson(res, 400, { ok: false, msg: '房间名不能为空' }), true;
        room.title = title;
        broadcastState(room);
        return sendJson(res, 200, { ok: true }), true;
      }

      const target = room.members.get(targetId);
      if (!target) return sendJson(res, 404, { ok: false, msg: '对方已经不在房间里了' }), true;
      if (target.id === me.id && action !== 'seatDown') return sendJson(res, 400, { ok: false, msg: '不能对自己执行这个操作' }), true;
      const ts = target.seat != null ? room.seats[target.seat] : null;

      if (action === 'transfer') {
        room.hostId = target.id;
        room.hostName = target.name;
        broadcast(room, 'voice:toast', { msg: '房主已移交给 ' + target.name });
        broadcastState(room);
        if (typeof onAudit === 'function') onAudit(me, 'voice.moderate', room.id, room.title, '移交房主给 ' + target.name);
        return sendJson(res, 200, { ok: true }), true;
      }
      if (action === 'approve') {
        if (!Array.isArray(room.hands) || !room.hands.includes(target.id)) return sendJson(res, 400, { ok: false, msg: '对方没有在举手排麦' }), true;
        const idx = room.seats.findIndex((x) => !x);
        if (idx < 0) return sendJson(res, 400, { ok: false, msg: '麦位已经满了' }), true;
        takeSeatInRoom(room, target, idx);
        room.hands = room.hands.filter((id) => id !== target.id);
        notifyUser(room.id, target.id, 'voice:toast', { msg: '房主同意你上麦啦，点开麦就能说话' });
        broadcastState(room);
        if (typeof onAudit === 'function') onAudit(me, 'voice.moderate', room.id, room.title, '同意 ' + target.name + ' 上麦');
        return sendJson(res, 200, { ok: true }), true;
      }
      if (action === 'mute') {
        if (!ts || ts.userId !== target.id) return sendJson(res, 400, { ok: false, msg: '对方不在麦上' }), true;
        ts.muted = true;
        room.forcedMute.add(target.id);
        notifyUser(room.id, target.id, 'voice:forceMute', { seat: target.seat });
        broadcastState(room);
        if (typeof onAudit === 'function') onAudit(me, 'voice.moderate', room.id, room.title, '禁麦 ' + target.name);
        return sendJson(res, 200, { ok: true }), true;
      }
      if (action === 'unmute') {
        if (!ts || ts.userId !== target.id) return sendJson(res, 400, { ok: false, msg: '对方不在麦上' }), true;
        ts.muted = false;
        room.forcedMute.delete(target.id);
        broadcastState(room);
        if (typeof onAudit === 'function') onAudit(me, 'voice.moderate', room.id, room.title, '解除禁麦 ' + target.name);
        return sendJson(res, 200, { ok: true }), true;
      }
      if (action === 'seatDown') {
        clearSeat(room, target);
        notifyUser(room.id, target.id, 'voice:toast', { msg: '房主把你请下了麦' });
        broadcastState(room);
        if (typeof onAudit === 'function') onAudit(me, 'voice.moderate', room.id, room.title, '请下麦 ' + target.name);
        return sendJson(res, 200, { ok: true }), true;
      }
      if (action === 'kick') {
        notifyUser(room.id, target.id, 'voice:kicked', { roomId: room.id, reason: '房主把你请出了语音厅' });
        if (typeof onAudit === 'function') onAudit(me, 'voice.moderate', room.id, room.title, '请出房间 ' + target.name);
        removeMember(room, target.id);
        return sendJson(res, 200, { ok: true }), true;
      }
      return sendJson(res, 400, { ok: false, msg: '未知操作' }), true;
    }

    /* 举手排麦 */
    if (m === 'POST' && sub === 'hand') {
      let body; try { body = await readBody(req); } catch { body = {}; }
      if (!Array.isArray(room.hands)) room.hands = [];
      const has = room.hands.includes(me.id);
      let up;
      if (body && body.up === false) up = false;
      else if (body && body.up === true) up = true;
      else up = !has;
      if (up) {
        if (member.seat != null) return sendJson(res, 400, { ok: false, msg: '你已经在麦上了' }), true;
        if (!room.hands.includes(me.id)) room.hands.push(me.id);
      } else room.hands = room.hands.filter((id) => id !== me.id);
      broadcastState(room);
      if (up && room.hostId !== me.id) notifyUser(room.id, room.hostId, 'voice:toast', { msg: me.name + ' 举手想上麦' });
      return sendJson(res, 200, { ok: true, up, room: roomState(room) }), true;
    }

    /* 房间氛围表情飘屏 */
    if (m === 'POST' && sub === 'fx') {
      let body; try { body = await readBody(req); } catch { body = {}; }
      const emoji = cleanText(body.emoji, 8);
      if (!FX_EMOJIS.includes(emoji)) return sendJson(res, 400, { ok: false, msg: '这个表情不支持飘屏' }), true;
      const fx = { id: 'fx_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6), userId: me.id, name: me.name, emoji, ts: Date.now() };
      broadcast(room, 'voice:fx', fx);
      return sendJson(res, 200, { ok: true, fx }), true;
    }

    /* WebRTC 信令转发 */
    if (m === 'POST' && sub === 'signal') {
      let body;
      try { body = await readBody(req); } catch (e) { return sendJson(res, e.status || 400, { ok: false, msg: e.message || '请求格式不对' }), true; }
      const to = String(body.to || '');
      if (!to || to === me.id) return sendJson(res, 400, { ok: false, msg: '信令目标不对' }), true;
      if (!room.members.has(to)) return sendJson(res, 200, { ok: true, delivered: false }), true;
      const data = body.data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return sendJson(res, 400, { ok: false, msg: '信令格式不对' }), true;
      const type = String(data.type || '');
      if (!['offer', 'answer', 'candidate', 'bye'].includes(type)) return sendJson(res, 400, { ok: false, msg: '不支持的信令类型' }), true;
      const connId = String(data.connId || '').slice(0, 80);
      if (!connId) return sendJson(res, 400, { ok: false, msg: '缺少连接编号' }), true;
      let out;
      if (type === 'offer' || type === 'answer') {
        const sdp = typeof data.sdp === 'string' ? data.sdp : '';
        if (!sdp || sdp.length > 30000) return sendJson(res, 400, { ok: false, msg: 'SDP 内容不对' }), true;
        out = { type, connId, sdp };
      } else if (type === 'candidate') {
        const c = data.candidate;
        if (!c || typeof c !== 'object') return sendJson(res, 400, { ok: false, msg: '候选地址不对' }), true;
        const cand = {
          candidate: String(c.candidate || '').slice(0, 1200),
          sdpMid: c.sdpMid == null ? null : String(c.sdpMid).slice(0, 40),
          sdpMLineIndex: Number.isInteger(c.sdpMLineIndex) ? c.sdpMLineIndex : null,
          usernameFragment: c.usernameFragment == null ? null : String(c.usernameFragment).slice(0, 80),
        };
        if (!cand.candidate) return sendJson(res, 400, { ok: false, msg: '候选地址为空' }), true;
        out = { type, connId, candidate: cand };
      } else {
        out = { type, connId };
      }
      notifyUser(room.id, to, 'voice:signal', { from: me.id, fromName: me.name, data: out });
      return sendJson(res, 200, { ok: true, delivered: true }), true;
    }

    /* 房间聊天 */
    if (m === 'POST' && sub === 'chat') {
      let body;
      try { body = await readBody(req); } catch (e) { return sendJson(res, e.status || 400, { ok: false, msg: e.message || '请求格式不对' }), true; }
      let text = cleanText(body.text, 200);
      if (text && typeof filterText === 'function') text = filterText(text);
      if (!text) return sendJson(res, 400, { ok: false, msg: '说点什么吧' }), true;
      const msg = {
        id: 'vc_' + Date.now().toString(36) + '_' + (++chatSeq).toString(36),
        userId: me.id,
        name: me.name,
        avatar: me.avatar,
        text,
        ts: Date.now(),
      };
      room.messages.push(msg);
      if (room.messages.length > MAX_CHAT) room.messages.splice(0, room.messages.length - MAX_CHAT);
      broadcast(room, 'voice:chat', msg);
      return sendJson(res, 200, { ok: true, message: msg }), true;
    }

    return sendJson(res, 404, { ok: false, msg: '接口不存在' }), true;
  }

  return { handleApi };
};