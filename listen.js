'use strict';
/* ============================================================
   昕屿 · 一起听（同步音乐房）
   ------------------------------------------------------------
   · 房主控制播放/暂停/切歌/进度，所有成员按服务器时间同步播放
   · 成员可点歌排队、聊天、发送表情回应
   · 纯内存态，零依赖；SSE 推送房间状态
   ============================================================ */

const crypto = require('node:crypto');
function hashRoomPass(pw) { return crypto.createHash('sha256').update('xy-room:' + String(pw || '')).digest('hex').slice(0, 32); }
function normRoomPass(raw) { const v = String(raw == null ? '' : raw).trim(); if (!v) return ''; return /^[A-Za-z0-9]{4,12}$/.test(v) ? v : null; }

module.exports = function initListen(opts) {
  const { sendJson, readBody, requireAuth, COMMON_SEC_HEADERS, filterText } = opts;

  const MAX_MEMBERS = 24;
  const MAX_QUEUE = 30;
  const MAX_CHAT = 80;
  const OFFLINE_GRACE_MS = 12000;
  const REACTIONS = ['❤️', '👏', '🔥', '🎵', '😭', '✨'];

  const CATALOG = [
    { id: 'bi_haishishanmeng', title: '海誓山盟', artist: '王震', duration: 249.0, mood: '华语', cover: ['#2E6FD8', '#9CC7F5'], url: 'music/haishishanmeng.mp3' },
    { id: 'bi_ruguo_ne', title: '如果呢', artist: '郑润泽', duration: 257.6, mood: '华语', cover: ['#6E77C9', '#C9CEF4'], url: 'music/ruguo_ne.mp3' },
    { id: 'bi_jieyan', title: '戒烟', artist: '李荣浩', duration: 294.3, mood: '华语', cover: ['#586A82', '#B4C3D8'], url: 'music/jieyan.mp3' },
    { id: 'bi_woaini_huijia', title: '我爱你但是我要回家', artist: '未知歌手', duration: 194.3, mood: '华语', cover: ['#D77A8F', '#F3C6CF'], url: 'music/woaini_huijia.mp3' },
    { id: 'bi_everybody_dies', title: 'Everybody Dies In Their Nightmares', artist: 'XXXTENTACION', duration: 95.1, mood: '欧美', cover: ['#4B3D8F', '#9B86D9'], url: 'music/everybody_dies.mp3' },
    { id: 'bi_xiayutian', title: '下雨天', artist: '南拳妈妈', duration: 253.1, mood: '华语', cover: ['#4F7C8C', '#B7D8E0'], url: 'music/xiayutian.mp3' },
    { id: 'bi_ribuluo', title: '日不落', artist: '蔡依林', duration: 225.9, mood: '华语', cover: ['#E07A4F', '#F6C89C'], url: 'music/ribuluo.mp3' },
  ];
  const CAT_BY_ID = new Map(CATALOG.map((t) => [t.id, t]));

  const rooms = new Map();
  const streams = new Map(); // roomId -> Set<{res,userId}>
  const leaveTimers = new Map(); // `${roomId}:${userId}` -> timer
  const hits = new Map(); // userId -> [ts]
  let seq = 0;

  function cleanText(raw, max) {
    return String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }
  function userOf(a) {
    const u = a.user || {};
    return { id: String(u.id), name: cleanText(u.nickname || u.username || '岛民', 20) || '岛民', avatar: cleanText(u.avatar || '', 300) };
  }
  function rid(prefix) { return prefix + Date.now().toString(36) + (++seq).toString(36); }
  function makeRoomId() {
    for (let i = 0; i < 120; i++) { const id = String(Math.floor(100000 + Math.random() * 900000)); if (!rooms.has(id)) return id; }
    return String(Date.now()).slice(-6);
  }
  function hit(uid, max = 120, win = 10000) {
    const now = Date.now();
    const arr = (hits.get(uid) || []).filter((t) => now - t < win);
    arr.push(now); hits.set(uid, arr);
    if (hits.size > 5000) hits.delete(hits.keys().next().value);
    return arr.length > max;
  }
  function sseFrame(event, data) { return 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'; }
  function sendToRoom(room, event, data) {
    const set = streams.get(room.id); if (!set) return;
    const frame = sseFrame(event, data);
    for (const conn of set) { try { conn.res.write(frame); } catch {} }
  }
  function closeRoomStreams(roomId) {
    const set = streams.get(roomId); if (!set) return;
    for (const conn of set) { try { conn.res.end(); } catch {} }
    streams.delete(roomId);
  }

  function publicTrack(t) {
    if (!t) return null;
    return { id: t.id, title: t.title, artist: t.artist, duration: t.duration, mood: t.mood, cover: t.cover, url: t.url };
  }
  function currentPos(room, now) {
    if (!room.track) return 0;
    let pos = room.positionSec || 0;
    if (room.playing) pos += Math.max(0, now - room.playStartedAt) / 1000;
    return Math.max(0, Math.min(room.track.duration || 0, pos));
  }
  function setTrack(room, track, play, now) {
    room.track = track || null;
    room.positionSec = 0;
    room.playStartedAt = now;
    room.playing = !!track && play !== false;
    room.updatedAt = now;
  }
  function nextCatalogAfter(room) {
    const idx = CATALOG.findIndex((t) => t.id === (room.track && room.track.id));
    return CATALOG[(idx + 1) % CATALOG.length];
  }
  function ensureDjRoom(room) {
    if (!Array.isArray(room.djQueue)) room.djQueue = [];
    if (!('djCurrent' in room)) room.djCurrent = null;
  }
  function promoteNextDj(room, now) {
    ensureDjRoom(room);
    if (room.djCurrent) return;
    const nextDj = room.djQueue.shift();
    if (nextDj) {
      room.djCurrent = { userId: nextDj.userId, name: nextDj.name, tracks: nextDj.tracks, remaining: nextDj.tracks, startedAt: now };
      room.track = nextCatalogAfter(room);
      room.positionSec = 0; room.playStartedAt = now; room.playing = true; room.updatedAt = now;
    }
  }
  function advance(room, now, allowQueue) {
    ensureDjRoom(room);
    if (room.djCurrent) {
      room.djCurrent.remaining = Math.max(0, (Number(room.djCurrent.remaining) || 1) - 1);
      if (room.djCurrent.remaining <= 0) room.djCurrent = null;
      if (!room.djCurrent && room.djQueue.length) {
        const nextDj = room.djQueue.shift();
        room.djCurrent = { userId: nextDj.userId, name: nextDj.name, tracks: nextDj.tracks, remaining: nextDj.tracks, startedAt: now };
      }
      setTrack(room, nextCatalogAfter(room), true, now);
      return;
    }
    if (room.djQueue.length) {
      const nextDj = room.djQueue.shift();
      room.djCurrent = { userId: nextDj.userId, name: nextDj.name, tracks: nextDj.tracks, remaining: nextDj.tracks, startedAt: now };
      setTrack(room, nextCatalogAfter(room), true, now);
      return;
    }
    if (!room.track) { setTrack(room, CATALOG[0], true, now); return; }
    if (allowQueue !== false && room.queue.length) {
      const item = room.queue.shift();
      const t = CAT_BY_ID.get(item.trackId);
      if (t) { setTrack(room, t, true, now); return; }
    }
    setTrack(room, nextCatalogAfter(room), true, now);
  }
  function prevTrack(room, now) {
    const idx = CATALOG.findIndex((t) => t.id === (room.track && room.track.id));
    const prev = CATALOG[(idx <= 0 ? CATALOG.length - 1 : idx - 1)];
    setTrack(room, prev, true, now);
  }
  function roomState(room, viewerId) {
    const now = Date.now();
    return {
      id: room.id, title: room.title, hostId: room.hostId, hostName: room.hostName,
      locked: !!room.passHash,
      maxMembers: MAX_MEMBERS,
      members: [...room.members.values()].sort((a, b) => a.joinedAt - b.joinedAt).map((m) => ({ id: m.id, name: m.name, avatar: m.avatar || '', host: m.id === room.hostId, online: !!m.online })),
      memberCount: room.members.size,
      track: publicTrack(room.track),
      playing: !!room.playing,
      position: Math.round(currentPos(room, now) * 10) / 10,
      serverNow: now,
      queue: room.queue.map((q) => ({ ...q })),
      djCurrent: room.djCurrent ? { userId: room.djCurrent.userId, name: room.djCurrent.name, remaining: room.djCurrent.remaining, tracks: room.djCurrent.tracks } : null,
      djQueue: (room.djQueue || []).map((d) => ({ userId: d.userId, name: d.name, tracks: d.tracks })),
      chat: room.chat.slice(-40),
      myId: viewerId || '',
    };
  }
  function broadcastState(room) {
    const now = Date.now();
    const set = streams.get(room.id);
    if (!set || !set.size) return;
    for (const conn of set) {
      try { conn.res.write(sseFrame('listen:state', roomState(room, conn.userId))); } catch {}
    }
    void now;
  }
  function roomSummary(room) {
    const now = Date.now();
    return {
      id: room.id, title: room.title, hostName: room.hostName, hostId: room.hostId,
      locked: !!room.passHash,
      memberCount: room.members.size, maxMembers: MAX_MEMBERS,
      track: publicTrack(room.track), playing: !!room.playing,
      position: Math.round(currentPos(room, now) * 10) / 10, serverNow: now,
    };
  }
  function transferHost(room) {
    if (room.members.has(room.hostId)) return;
    const next = [...room.members.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0];
    if (next) { room.hostId = next.id; room.hostName = next.name; }
  }
  function leaveOtherRooms(userId, exceptId) {
    for (const room of [...rooms.values()]) {
      if (room.id === exceptId) continue;
      if (room.members.has(userId)) removeMember(room, userId);
    }
  }
  function removeMember(room, userId) {
    if (!room.members.has(userId)) return false;
    const wasHost = room.hostId === userId;
    room.members.delete(userId);
    if (Array.isArray(room.djQueue)) room.djQueue = room.djQueue.filter((d) => d.userId !== userId);
    if (room.djCurrent && room.djCurrent.userId === userId) { room.djCurrent = null; promoteNextDj(room, Date.now()); }
    const key = room.id + ':' + userId;
    const timer = leaveTimers.get(key);
    if (timer) { clearTimeout(timer); leaveTimers.delete(key); }
    if (!room.members.size) {
      rooms.delete(room.id);
      closeRoomStreams(room.id);
      return true;
    }
    if (wasHost) {
      transferHost(room);
      sendToRoom(room, 'listen:toast', { text: '房主已离开，' + room.hostName + ' 成为新房主' });
    }
    broadcastState(room);
    return true;
  }
  function roomError(msg) { const e = new Error(msg); e.status = 400; return e; }

  // 定期检查：播放结束自动下一首、离线宽限、清理
  function tick() {
    const now = Date.now();
    for (const room of [...rooms.values()]) {
      if (room.playing && room.track && currentPos(room, now) >= (room.track.duration || 0) - 0.05) {
        advance(room, now, true);
        broadcastState(room);
      }
      for (const m of [...room.members.values()]) {
        if (m.online) continue;
        if (now - (m.lastSeen || now) > OFFLINE_GRACE_MS) removeMember(room, m.id);
      }
    }
  }
  const tickTimer = setInterval(tick, 1000);
  if (tickTimer.unref) tickTimer.unref();
  const pingTimer = setInterval(() => {
    for (const set of streams.values()) for (const conn of set) { try { conn.res.write(': ping\n\n'); } catch {} }
  }, 15000);
  if (pingTimer.unref) pingTimer.unref();

  async function handleApi(req, res, url) {
    const p = url.pathname;
    const m = req.method;
    if (!p.startsWith('/api/listen')) return false;

    if (m === 'GET' && p === '/api/listen/meta') {
      sendJson(res, 200, { ok: true, tracks: CATALOG.map(publicTrack), reactions: REACTIONS, maxMembers: MAX_MEMBERS, maxQueue: MAX_QUEUE });
      return true;
    }

    if (p === '/api/listen/rooms') {
      const a = requireAuth(req, res, url);
      if (!a) return true;
      if (m === 'GET') {
        const list = [...rooms.values()].map(roomSummary).sort((x, y) => y.memberCount - x.memberCount || y.serverNow - x.serverNow).slice(0, 60);
        sendJson(res, 200, { ok: true, rooms: list });
        return true;
      }
      if (m === 'POST') {
        if (hit(a.user.id)) { sendJson(res, 429, { ok: false, msg: '操作太快了，慢一点' }); return true; }
        const b = await readBody(req);
        const u = userOf(a);
        const title = cleanText(b.title || (u.name + ' 的一起听房间'), 24) || '一起听房间';
        const pw = normRoomPass(b.password);
        if (pw === null) { sendJson(res, 400, { ok: false, msg: '房间密码需要 4–12 位字母或数字' }); return true; }
        leaveOtherRooms(u.id, null);
        const now = Date.now();
        const id = makeRoomId();
        const room = {
          id, title, hostId: u.id, hostName: u.name, createdAt: now, updatedAt: now,
          passHash: pw ? hashRoomPass(pw) : '',
          members: new Map([[u.id, { id: u.id, name: u.name, avatar: u.avatar, joinedAt: now, online: true, lastSeen: now }]]),
          track: CATALOG[0], playing: false, positionSec: 0, playStartedAt: now,
          queue: [], djQueue: [], djCurrent: null, chat: [],
        };
        rooms.set(id, room);
        sendJson(res, 200, { ok: true, room: roomState(room, u.id) });
        return true;
      }
    }

    const rm = /^\/api\/listen\/rooms\/(\d{4,10})(?:\/(events|join|leave|play|pause|seek|next|prev|queue|chat|react|fx|transfer|dj))?$/.exec(p);
    let qmatch = /^\/api\/listen\/rooms\/(\d{4,10})\/queue\/([A-Za-z0-9_\-]+)$/.exec(p);
    if (!rm && !qmatch) { sendJson(res, 404, { ok: false, msg: '接口不存在' }); return true; }
    const a = requireAuth(req, res, url);
    if (!a) return true;
    const id = rm ? rm[1] : qmatch[1];
    const room = rooms.get(id);
    if (!room) { sendJson(res, 404, { ok: false, msg: '房间不存在或已解散' }); return true; }
    const sub = rm ? (rm[2] || '') : '';
    const u = userOf(a);
    const member = room.members.get(u.id);

    if (m === 'GET' && sub === 'events') {
      if (!member) { sendJson(res, 403, { ok: false, msg: '你不在这个房间里' }); return true; }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        ...COMMON_SEC_HEADERS,
        ...(res._cors || { Vary: 'Origin' }),
      });
      res.write('retry: 2000\n\n');
      let set = streams.get(id);
      if (!set) { set = new Set(); streams.set(id, set); }
      const conn = { res, userId: u.id };
      set.add(conn);
      member.online = true; member.lastSeen = Date.now();
      const key = room.id + ':' + u.id;
      const timer = leaveTimers.get(key);
      if (timer) { clearTimeout(timer); leaveTimers.delete(key); }
      res.write(sseFrame('listen:state', roomState(room, u.id)));
      broadcastState(room);
      const cleanup = () => {
        const s = streams.get(id); if (s) { s.delete(conn); if (!s.size) streams.delete(id); }
        const mem = room.members.get(u.id);
        if (mem) {
          mem.online = false; mem.lastSeen = Date.now();
          const t = setTimeout(() => {
            leaveTimers.delete(key);
            const cur = rooms.get(id); if (cur && cur.members.has(u.id) && !cur.members.get(u.id).online) removeMember(cur, u.id);
          }, OFFLINE_GRACE_MS);
          if (t.unref) t.unref();
          leaveTimers.set(key, t);
        }
      };
      req.on('close', cleanup);
      return true;
    }

    if (m === 'GET' && !sub) {
      sendJson(res, 200, { ok: true, room: roomState(room, u.id) });
      return true;
    }

    if (m === 'POST' && sub === 'join') {
      if (hit(a.user.id)) { sendJson(res, 429, { ok: false, msg: '操作太快了，慢一点' }); return true; }
      if (!member && room.passHash) {
        let jb = {}; try { jb = await readBody(req); } catch {}
        if (hashRoomPass(jb && jb.password) !== room.passHash) { sendJson(res, 403, { ok: false, code: 'ROOM_LOCKED', msg: '这个一起听房间需要密码，密码不对进不去' }); return true; }
      }
      if (!member && room.members.size >= MAX_MEMBERS) { sendJson(res, 409, { ok: false, msg: '房间人数已满（最多 ' + MAX_MEMBERS + ' 人）' }); return true; }
      leaveOtherRooms(u.id, id);
      const now = Date.now();
      if (!member) room.members.set(u.id, { id: u.id, name: u.name, avatar: u.avatar, joinedAt: now, online: true, lastSeen: now });
      else { member.online = true; member.lastSeen = now; member.name = u.name; }
      room.updatedAt = now;
      broadcastState(room);
      sendJson(res, 200, { ok: true, room: roomState(room, u.id) });
      return true;
    }

    if (m === 'POST' && sub === 'leave') {
      removeMember(room, u.id);
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (!member) { sendJson(res, 403, { ok: false, msg: '你不在这个房间里' }); return true; }
    if (hit(a.user.id)) { sendJson(res, 429, { ok: false, msg: '操作太快了，慢一点' }); return true; }

    if (m === 'DELETE' && qmatch) {
      const qid = qmatch[2];
      const idx = room.queue.findIndex((q) => q.id === qid);
      if (idx < 0) { sendJson(res, 404, { ok: false, msg: '这首歌已经不在队列里了' }); return true; }
      const item = room.queue[idx];
      if (room.hostId !== u.id && item.addedBy !== u.id) { sendJson(res, 403, { ok: false, msg: '只能移除自己点的歌' }); return true; }
      room.queue.splice(idx, 1);
      broadcastState(room);
      sendJson(res, 200, { ok: true, room: roomState(room, u.id) });
      return true;
    }

    const hostOnly = ['play', 'pause', 'seek', 'next', 'prev'];
    if (hostOnly.includes(sub) && room.hostId !== u.id) { sendJson(res, 403, { ok: false, msg: '只有房主可以控制播放哦' }); return true; }

    const b = (m === 'POST' && ['play', 'pause', 'seek', 'next', 'prev', 'queue', 'chat', 'react', 'fx', 'transfer', 'dj'].includes(sub)) ? await readBody(req) : {};
    const now = Date.now();

    if (sub === 'play') {
      const tid = cleanText(b.trackId || '', 64);
      if (tid) {
        const t = CAT_BY_ID.get(tid);
        if (!t) { sendJson(res, 400, { ok: false, msg: '没有这首歌' }); return true; }
        if (!room.track || room.track.id !== t.id) setTrack(room, t, true, now);
        else { if (!room.playing) { room.playStartedAt = now - (room.positionSec || 0) * 1000; } room.playing = true; }
      } else if (room.track) {
        if (!room.playing) { room.playStartedAt = now - (room.positionSec || 0) * 1000; room.playing = true; }
      } else setTrack(room, CATALOG[0], true, now);
      room.updatedAt = now; broadcastState(room);
      sendJson(res, 200, { ok: true, room: roomState(room, u.id) });
      return true;
    }
    if (sub === 'pause') {
      room.positionSec = currentPos(room, now);
      room.playing = false; room.playStartedAt = now; room.updatedAt = now;
      broadcastState(room);
      sendJson(res, 200, { ok: true, room: roomState(room, u.id) });
      return true;
    }
    if (sub === 'seek') {
      if (!room.track) { sendJson(res, 400, { ok: false, msg: '还没有正在播放的歌' }); return true; }
      const pos = Number(b.position);
      if (!Number.isFinite(pos)) { sendJson(res, 400, { ok: false, msg: '进度不正确' }); return true; }
      room.positionSec = Math.max(0, Math.min(room.track.duration || 0, pos));
      room.playStartedAt = now; room.updatedAt = now;
      broadcastState(room);
      sendJson(res, 200, { ok: true, room: roomState(room, u.id) });
      return true;
    }
    if (sub === 'next') { advance(room, now, true); room.updatedAt = now; broadcastState(room); sendJson(res, 200, { ok: true, room: roomState(room, u.id) }); return true; }
    if (sub === 'prev') { prevTrack(room, now); room.updatedAt = now; broadcastState(room); sendJson(res, 200, { ok: true, room: roomState(room, u.id) }); return true; }
    if (sub === 'queue') {
      const tid = cleanText(b.trackId || '', 64);
      const t = CAT_BY_ID.get(tid);
      if (!t) { sendJson(res, 400, { ok: false, msg: '没有这首歌' }); return true; }
      if (room.queue.length >= MAX_QUEUE) { sendJson(res, 400, { ok: false, msg: '点歌队列已经满了，等放完几首再点吧' }); return true; }
      if (room.queue.some((q) => q.trackId === tid)) { sendJson(res, 400, { ok: false, msg: '这首歌已经在队列里了' }); return true; }
      room.queue.push({ id: rid('q'), trackId: t.id, title: t.title, artist: t.artist, duration: t.duration, addedBy: u.id, addedByName: u.name, ts: now });
      room.updatedAt = now; broadcastState(room);
      sendJson(res, 200, { ok: true, room: roomState(room, u.id) });
      return true;
    }
    if (sub === 'chat') {
      let text = cleanText(b.text, 200);
      if (text && typeof filterText === 'function') text = filterText(text);
      if (!text) { sendJson(res, 400, { ok: false, msg: '消息不能为空' }); return true; }
      const msg = { id: rid('lc'), userId: u.id, name: u.name, text, ts: now };
      room.chat.push(msg); if (room.chat.length > MAX_CHAT) room.chat = room.chat.slice(-MAX_CHAT);
      sendToRoom(room, 'listen:chat', { message: msg });
      sendJson(res, 200, { ok: true, message: msg });
      return true;
    }
    if (sub === 'react') {
      const emoji = String(b.emoji || '');
      if (!REACTIONS.includes(emoji)) { sendJson(res, 400, { ok: false, msg: '不支持的表情' }); return true; }
      const react = { id: rid('lr'), userId: u.id, name: u.name, emoji, ts: now };
      sendToRoom(room, 'listen:react', react);
      sendJson(res, 200, { ok: true, react });
      return true;
    }

    if (sub === 'fx') {
      const emoji = String(b.emoji || '');
      if (!['👏', '🎉', '❤️', '🔥', '✨', '😂', '🥳', '🌊', '👍', '🎵'].includes(emoji)) { sendJson(res, 400, { ok: false, msg: '不支持的表情' }); return true; }
      const fx = { id: rid('lfx'), userId: u.id, name: u.name, emoji, ts: now };
      sendToRoom(room, 'listen:fx', fx);
      sendJson(res, 200, { ok: true, fx });
      return true;
    }
    if (sub === 'dj') {
      ensureDjRoom(room);
      if (b.leave === true) {
        room.djQueue = room.djQueue.filter((d) => d.userId !== u.id);
        if (room.djCurrent && room.djCurrent.userId === u.id) {
          room.djCurrent = null;
          if (room.djQueue.length) promoteNextDj(room, now);
          else room.playing = true;
        }
        broadcastState(room);
        sendJson(res, 200, { ok: true, room: roomState(room, u.id) });
        return true;
      }
      const tracks = Math.max(1, Math.min(3, parseInt(b.tracks, 10) || 2));
      if (room.djQueue.some((d) => d.userId === u.id)) {
        const item = room.djQueue.find((d) => d.userId === u.id); item.tracks = tracks; item.name = u.name;
      } else if (!(room.djCurrent && room.djCurrent.userId === u.id)) {
        room.djQueue.push({ userId: u.id, name: u.name, tracks });
      }
      if (!room.djCurrent) promoteNextDj(room, now);
      room.updatedAt = now; broadcastState(room);
      sendJson(res, 200, { ok: true, room: roomState(room, u.id) });
      return true;
    }
    if (sub === 'transfer') {
      if (room.hostId !== u.id) { sendJson(res, 403, { ok: false, msg: '只有房主可以交接主持人' }); return true; }
      const tid = cleanText(b.userId, 64);
      const target = room.members.get(tid);
      if (!target || tid === u.id) { sendJson(res, 400, { ok: false, msg: '请选择房间里的其他成员' }); return true; }
      room.hostId = target.id; room.hostName = target.name; room.updatedAt = now;
      broadcastState(room);
      sendJson(res, 200, { ok: true, room: roomState(room, u.id) });
      return true;
    }

    sendJson(res, 404, { ok: false, msg: '接口不存在' });
    return true;
  }

  return { handleApi, _rooms: rooms };
};
