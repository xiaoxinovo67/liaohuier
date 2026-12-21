'use strict';
/* ============================================================
   昕屿 · 多人游戏后端（零依赖）
   - 房间制：五子棋 / 斗地主 / 谁是卧底 / 你画我猜
   - 状态全部服务器权威校验，SSE 按房间推送
   - 只保存活跃房间到 DATA_DIR/games.json（防抖写盘）
   ============================================================ */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

class GameError extends Error {}

function hashRoomPass(pw) {
  return crypto.createHash('sha256').update('xy-room:' + String(pw || '')).digest('hex').slice(0, 32);
}
function normRoomPass(raw) {
  const v = String(raw == null ? '' : raw).trim();
  if (!v) return '';
  return /^[A-Za-z0-9]{4,12}$/.test(v) ? v : null;
}
const FUN_TRUTHS = [
  '你最想删掉的一段聊天记录是什么？', '最近一次偷偷笑出声是因为什么？', '你手机里最舍不得删的一张照片是什么？',
  '如果明天醒来会一项技能，你选什么？', '你最近一次说谎是对谁说的？', '你理想中的周末是怎么过的？',
  '你做过最勇敢的一件事是什么？', '你最近单曲循环最多的是哪首歌？', '你最喜欢自己身上的哪个优点？',
  '如果只能带一样东西去荒岛，你带什么？', '你最近一次被感动是什么时候？', '你最想对一年前的自己说什么？',
];
const FUN_DARES = [
  '用最夸张的语气念一句“今天也要开心呀”。', '给聊天列表里的第三个人发一句“在吗”。', '模仿一种动物叫三秒钟。',
  '用五个词形容你现在的心情。', '对着镜子夸自己三句。', '唱出你最近最常听的一句歌词。',
  '用方言说一句“我喜欢你”。', '摆一个你自认为最帅/最美的姿势保持五秒。', '把输入法第一页的第三个词念出来。',
  '给身边最近的人一个真诚的赞美。', '用播音腔说“晚安，好梦”。', '闭眼十秒，然后说出你最先想到的一个名字。',
];

const META = {
  gomoku: { name: '五子棋', min: 2, max: 2, desc: '双人在线对弈 · 15×15 棋盘' },
  doudizhu: { name: '斗地主', min: 3, max: 3, desc: '三人斗地主 · 叫分抢地主' },
  undercover: { name: '谁是卧底', min: 4, max: 8, desc: '4–8 人传词推理 · 找出卧底' },
  draw: { name: '你画我猜', min: 2, max: 8, desc: '2–8 人实时画板 · 轮流作画' },
};

const RULE_DEFS = {
  gomoku: [
    { key: 'boardSize', label: '棋盘大小', default: 15, options: [
      { value: 13, label: '13×13 快棋' }, { value: 15, label: '15×15 标准' }, { value: 19, label: '19×19 大棋盘' },
    ] },
  ],
  doudizhu: [
    { key: 'bidMax', label: '叫分上限', default: 3, options: [
      { value: 1, label: '1 分封顶' }, { value: 2, label: '2 分封顶' }, { value: 3, label: '3 分封顶' },
    ] },
  ],
  undercover: [
    { key: 'rounds', label: '最多轮数', default: 4, options: [
      { value: 3, label: '3 轮' }, { value: 4, label: '4 轮' }, { value: 5, label: '5 轮' }, { value: 6, label: '6 轮' },
    ] },
    { key: 'undercoverCount', label: '卧底人数', default: 0, options: [
      { value: 0, label: '自动' }, { value: 1, label: '1 个' }, { value: 2, label: '2 个' },
    ] },
  ],
  draw: [
    { key: 'rounds', label: '作画轮数', default: 0, options: [
      { value: 0, label: '自动' }, { value: 2, label: '2 轮' }, { value: 3, label: '3 轮' }, { value: 4, label: '4 轮' }, { value: 5, label: '5 轮' },
    ] },
    { key: 'roundSeconds', label: '每轮时间', default: 60, options: [
      { value: 45, label: '45 秒' }, { value: 60, label: '60 秒' }, { value: 90, label: '90 秒' },
    ] },
  ],
};

function normalizeRules(game, raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const def of (RULE_DEFS[game] || [])) {
    const pick = def.options.find((o) => String(o.value) === String(src[def.key]));
    out[def.key] = pick ? Number(pick.value) : def.default;
  }
  return out;
}

function ruleTextFor(game, rules) {
  const defs = RULE_DEFS[game] || [];
  const r = normalizeRules(game, rules);
  return defs.map((def) => {
    const opt = def.options.find((o) => Number(o.value) === Number(r[def.key]));
    return def.label + '：' + (opt ? opt.label : r[def.key]);
  }).join(' · ');
}

const UNDERCOVER_WORDS = [
  ['豆浆', '牛奶'], ['可乐', '雪碧'], ['火锅', '烧烤'], ['猫', '狗'], ['苹果', '梨'],
  ['西瓜', '冬瓜'], ['咖啡', '奶茶'], ['蛋糕', '面包'], ['面条', '米粉'], ['雪人', '雪糕'],
  ['空调', '风扇'], ['雨伞', '阳伞'], ['电影院', '剧院'], ['公交车', '地铁'], ['飞机', '火箭'],
  ['月亮', '太阳'], ['筷子', '叉子'], ['书包', '背包'], ['口红', '唇膏'], ['洗发水', '沐浴露'],
  ['篮球', '排球'], ['乒乓球', '羽毛球'], ['医生', '护士'], ['警察', '保安'], ['老师', '教练'],
  ['微信', 'QQ'], ['键盘', '鼠标'], ['耳机', '音响'], ['沙发', '床'], ['枕头', '抱枕'],
  ['生日', '纪念日'], ['春节', '元宵节'], ['暑假', '寒假'], ['牛奶糖', '巧克力'], ['薯条', '薯片'],
  ['橙子', '橘子'], ['草莓', '樱桃'], ['企鹅', '海豚'], ['蝴蝶', '蜜蜂'], ['乌龟', '王八'],
];

const DRAW_WORDS = [
  '太阳', '月亮', '星星', '彩虹', '雨伞', '雪人', '大树', '花朵', '苹果', '香蕉',
  '西瓜', '草莓', '蛋糕', '冰淇淋', '汉堡', '薯条', '火锅', '烤串', '奶茶', '咖啡',
  '小猫', '小狗', '熊猫', '长颈鹿', '大象', '企鹅', '海豚', '蝴蝶', '蜜蜂', '乌龟',
  '汽车', '自行车', '飞机', '火箭', '轮船', '火车', '热气球', '房子', '城堡', '灯塔',
  '桥', '摩天轮', '电视', '手机', '电脑', '耳机', '吉他', '钢琴', '篮球', '足球',
  '雨伞', '口罩', '眼镜', '手表', '帽子', '鞋子', '书包', '铅笔', '书本', '闹钟',
  '蜡烛', '气球', '礼物', '风筝', '秋千', '滑板', '地球', '云朵', '闪电', '雪花',
];

const DOUDIZHU_RANK_NAMES = { 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王' };

function makeDeck() {
  const deck = [];
  let id = 0;
  for (let r = 3; r <= 15; r++) for (let s = 0; s < 4; s++) deck.push({ id: 'c' + (id++), r, s });
  deck.push({ id: 'c' + (id++), r: 16, s: 4 });
  deck.push({ id: 'c' + (id++), r: 17, s: 4 });
  return deck;
}
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function sortHand(h) { h.sort((a, b) => b.r - a.r || a.s - b.s); return h; }

function analyzeCombo(cards) {
  if (!cards || !cards.length) return null;
  const n = cards.length;
  const ranks = cards.map((c) => c.r).sort((a, b) => a - b);
  const cnt = {};
  ranks.forEach((r) => { cnt[r] = (cnt[r] || 0) + 1; });
  const keys = Object.keys(cnt).map(Number).sort((a, b) => a - b);
  if (n === 2 && cnt[16] === 1 && cnt[17] === 1) return { type: 'rocket', main: 100, len: 1 };
  if (n === 4 && keys.length === 1) return { type: 'bomb', main: keys[0], len: 1 };
  if (n === 1) return { type: 'single', main: keys[0], len: 1 };
  if (n === 2 && keys.length === 1) return { type: 'pair', main: keys[0], len: 1 };
  if (n === 3 && keys.length === 1) return { type: 'triple', main: keys[0], len: 1 };
  if (n === 4) { const t = keys.find((k) => cnt[k] === 3); if (t !== undefined) return { type: 'triple_single', main: t, len: 1 }; }
  if (n === 5) { const t = keys.find((k) => cnt[k] === 3); const p = keys.find((k) => cnt[k] === 2); if (t !== undefined && p !== undefined) return { type: 'triple_pair', main: t, len: 1 }; }
  if (n === 6) { const f = keys.find((k) => cnt[k] === 4); if (f !== undefined) return { type: 'four_two_single', main: f, len: 1 }; }
  if (n === 8) { const f = keys.find((k) => cnt[k] === 4); if (f !== undefined) { const rest = keys.filter((k) => k !== f); if (rest.length === 2 && rest.every((k) => cnt[k] === 2)) return { type: 'four_two_pair', main: f, len: 1 }; } }
  if (n >= 5 && keys.length === n && keys[keys.length - 1] <= 14 && keys.every((k, i) => i === 0 || k === keys[i - 1] + 1)) return { type: 'straight', main: keys[keys.length - 1], len: n };
  if (n >= 6 && n % 2 === 0 && keys.length === n / 2 && keys.every((k) => cnt[k] === 2) && keys[keys.length - 1] <= 14 && keys.every((k, i) => i === 0 || k === keys[i - 1] + 1)) return { type: 'pair_straight', main: keys[keys.length - 1], len: keys.length };
  const triples = keys.filter((k) => cnt[k] >= 3 && k <= 14);
  const runs = []; let cur = [];
  for (const k of triples) {
    if (cur.length && k === cur[cur.length - 1] + 1) cur.push(k);
    else { if (cur.length) runs.push(cur); cur = [k]; }
  }
  if (cur.length) runs.push(cur);
  for (const run of runs) {
    for (let len = 2; len <= run.length; len++) {
      for (let s = 0; s + len <= run.length; s++) {
        const seq = run.slice(s, s + len);
        const rem = { ...cnt }; seq.forEach((k) => { rem[k] -= 3; });
        const remKeys = Object.keys(rem).map(Number).filter((k) => rem[k] > 0);
        const remTotal = Object.values(rem).reduce((a, b) => a + b, 0);
        const main = seq[seq.length - 1];
        if (n === 3 * len && remTotal === 0) return { type: 'airplane', main, len };
        if (n === 4 * len && remTotal === len && remKeys.length === len && remKeys.every((k) => rem[k] === 1)) return { type: 'airplane_single', main, len };
        if (n === 5 * len && remTotal === 2 * len && remKeys.length === len && remKeys.every((k) => rem[k] === 2)) return { type: 'airplane_pair', main, len };
      }
    }
  }
  return null;
}

function comboBeats(a, b) {
  if (!b) return true;
  if (a.type === 'rocket') return b.type !== 'rocket';
  if (b.type === 'rocket') return false;
  if (a.type === 'bomb' && b.type !== 'bomb') return true;
  if (a.type !== 'bomb' && b.type === 'bomb') return false;
  if (a.type !== b.type) return false;
  if (a.len !== b.len) return false;
  return a.main > b.main;
}

module.exports = function initGames(opts) {
  const { DATA_DIR, sendJson, readBody, requireAuth, COMMON_SEC_HEADERS, sendToUser, areFriends, findUser, notify } = opts;
  const rooms = new Map();
  const roomSse = new Map(); // roomId -> Set<{res,userId}>
  const actionHits = new Map();
  const inviteHits = new Map();
  const pendingInvites = new Map();
  const file = path.join(DATA_DIR, 'games.json');
  let saveTimer = 0;

  function persistNow() {
    try {
      const active = [];
      for (const r of rooms.values()) if (r.status !== 'finished' || Date.now() - r.updatedAt < 10 * 60 * 1000) active.push(r);
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, rooms: active }), 'utf8');
      fs.renameSync(tmp, file);
    } catch {}
  }
  function saveSoon() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = 0; persistNow(); }, 800);
    if (saveTimer.unref) saveTimer.unref();
  }
  function loadSaved() {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const r of (raw && raw.rooms) || []) {
        if (!r || !r.id || !META[r.game] || r.status === 'finished') continue;
        if (Date.now() - Number(r.updatedAt || 0) > 12 * 3600 * 1000) continue;
        r.players = Array.isArray(r.players) ? r.players : [];
        r.players.forEach((p) => { p.online = false; p.voiceOn = false; });
        if (!r.players.length) continue;
        rooms.set(r.id, r);
      }
    } catch {}
  }
  loadSaved();

  function sseFrame(event, data) { return 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'; }
  function gameError(message) { return new GameError(message); }
  function okUser(u) { return { id: u.id, name: u.nickname || u.username || '玩家' }; }
  function findPlayer(room, userId) { return room.players.find((p) => p.id === userId) || null; }
  function playerName(room, seat) { const p = room.players.find((x) => x.seat === seat); return p ? p.nickname : '玩家'; }
  function makeRoomId() {
    for (let i = 0; i < 80; i++) { const id = String(crypto.randomInt(100000, 1000000)); if (!rooms.has(id)) return id; }
    throw gameError('房间太多了，请稍后再试');
  }
  function seatPlayers(room) { room.players.forEach((p, i) => { p.seat = i; }); }

  function publicPlayers(room) {
    return room.players.map((p) => ({ id: p.id, nickname: p.nickname, seat: p.seat, online: !!p.online, left: !!p.left, score: p.score || 0, voiceOn: !!p.voiceOn }));
  }
  function roleName(room, seat) {
    if (room.game !== 'doudizhu') return '';
    if (room.data && room.data.landlord === seat) return '地主';
    if (room.data && room.data.landlord >= 0) return '农民';
    return '';
  }

  function stateFor(room, userId) {
    const me = findPlayer(room, userId);
    const base = {
      id: room.id, game: room.game, gameName: META[room.game].name, hostId: room.hostId,
      status: room.status, players: publicPlayers(room), myId: userId, mySeat: me ? me.seat : -1,
      minPlayers: META[room.game].min, maxPlayers: META[room.game].max,
      rules: normalizeRules(room.game, room.rules), rulesText: ruleTextFor(room.game, room.rules),
      locked: !!room.passHash, isHost: room.hostId === userId,
    };
    if (!me) return { ...base, left: true };
    const d = room.data || {};
    if (room.game === 'gomoku') {
      return { ...base, board: d.board || [], turn: d.turn, winner: d.winner === undefined ? null : d.winner, winLine: d.winLine || [], moves: d.moves || 0, readyNext: d.readyNext || [] };
    }
    if (room.game === 'doudizhu') {
      const reveal = d.phase === 'finished';
      return {
        ...base, phase: d.phase, turn: d.turn, landlord: d.landlord, bids: d.bids || [null, null, null],
        bidMax: (base.rules && base.rules.bidMax) || 3,
        highestBid: d.highestBid || 0, highestBidder: d.highestBidder >= 0 ? d.highestBidder : null,
        hand: (d.hands && d.hands[me.seat]) || [], counts: (d.hands || []).map((h) => h.length),
        bottom: d.landlord >= 0 ? (d.bottom || []) : null,
        lastPlay: d.lastPlay ? { seat: d.lastPlay.seat, combo: d.lastPlay.combo, cards: d.lastPlay.cards } : null,
        passCount: d.passCount || 0, winnerSide: d.winnerSide || null, winnerSeat: d.winnerSeat === undefined ? null : d.winnerSeat,
        message: d.message || '', allHands: reveal ? d.hands : null,
      };
    }
    if (room.game === 'undercover') {
      return {
        ...base, phase: d.phase, round: d.round || 1, maxRounds: d.maxRounds || 4,
        myWord: d.words ? d.words[me.seat] : '', alive: d.alive || [], speakerSeat: d.phase === 'speak' && d.clueOrder ? d.clueOrder[d.speakerIdx] : null,
        clues: d.clues || [], votesCount: Object.keys(d.votes || {}).length, votedByMe: !!(d.votes && Object.prototype.hasOwnProperty.call(d.votes, me.seat)),
        lastResult: d.lastResult || null, winner: d.winner || null, deadline: d.deadline || 0,
        reveal: d.phase === 'finished' ? { roles: d.roles || [], words: d.words || [], undercoverSeats: d.undercoverSeats || [] } : null,
        message: d.message || '',
      };
    }
    if (room.game === 'draw') {
      const isDrawer = me.seat === d.drawerSeat;
      const revealWord = isDrawer || d.phase === 'roundEnd' || d.phase === 'finished';
      return {
        ...base, phase: d.phase, round: d.round || 1, totalRounds: d.totalRounds || 2, roundSeconds: d.roundSeconds || 60, drawerSeat: d.drawerSeat,
        word: revealWord ? (d.word || '') : null,
        wordLength: d.word ? Array.from(d.word).length : 0,
        wordMask: d.word ? Array.from(d.word).map(() => '＿').join(' ') : '',
        strokes: d.strokes || [], guessed: d.guessed || [], logs: d.logs || [], deadline: d.deadline || 0,
        roundWinner: d.roundWinner || null, lastWord: d.lastWord || '', canDraw: isDrawer && d.phase === 'playing',
        message: d.message || '',
      };
    }
    return base;
  }

  function broadcastState(room) {
    const set = roomSse.get(room.id);
    if (!set || !set.size) return;
    for (const conn of set) {
      try { conn.res.write(sseFrame('game:state', stateFor(room, conn.userId))); } catch {}
    }
  }
  function broadcastEvent(room, event, data) {
    const set = roomSse.get(room.id);
    if (!set || !set.size) return;
    const frame = sseFrame(event, data);
    for (const conn of set) { try { conn.res.write(frame); } catch {} }
  }
  function closeRoomSse(id) {
    const set = roomSse.get(id);
    if (!set) return;
    for (const conn of set) { try { conn.res.end(); } catch {} }
    roomSse.delete(id);
  }
  function roomSummary(room) {
    return { id: room.id, game: room.game, gameName: META[room.game].name, status: room.status, playerCount: room.players.length, maxPlayers: META[room.game].max, hostName: playerName(room, room.players.find((p) => p.id === room.hostId)?.seat ?? 0), rules: normalizeRules(room.game, room.rules), rulesText: ruleTextFor(room.game, room.rules), locked: !!room.passHash };
  }
  function leaveOtherRooms(userId, exceptId) {
    for (const room of [...rooms.values()]) {
      if (room.id === exceptId) continue;
      const p = findPlayer(room, userId);
      if (p) removePlayer(room, userId);
    }
  }
  function transferHost(room) {
    if (room.players.some((p) => p.id === room.hostId && !p.left)) return;
    const next = room.players.find((p) => !p.left) || room.players[0];
    if (next) room.hostId = next.id;
  }
  function removePlayer(room, userId) {
    const idx = room.players.findIndex((p) => p.id === userId);
    if (idx < 0) return false;
    if (room.status === 'playing') {
      const p = room.players[idx];
      p.left = true; p.online = false; p.voiceOn = false;
      if (room.game === 'gomoku') {
        const other = room.players.find((x) => x.seat !== p.seat && !x.left);
        room.data.winner = other ? other.seat : p.seat;
        room.data.winLine = [];
        room.status = 'finished';
      } else {
        room.status = 'finished';
        room.data.phase = 'finished';
        room.data.message = '有玩家离开了房间，本局结束';
        if (room.game === 'draw') room.data.deadline = 0;
        if (room.game === 'undercover') room.data.winner = null;
        if (room.game === 'doudizhu') room.data.winnerSide = null;
      }
      const active = room.players.filter((x) => !x.left).length;
      if (active === 0) { rooms.delete(room.id); closeRoomSse(room.id); saveSoon(); return true; }
      transferHost(room);
      saveSoon(); broadcastState(room);
      return true;
    }
    room.players.splice(idx, 1);
    seatPlayers(room);
    if (room.status === 'finished') { room.status = 'waiting'; room.data = {}; }
    if (!room.players.length) { rooms.delete(room.id); closeRoomSse(room.id); saveSoon(); return true; }
    transferHost(room);
    saveSoon(); broadcastState(room);
    return true;
  }

  /* ---------- 初始化各游戏 ---------- */
  function initGameData(room) {
    const rules = normalizeRules(room.game, room.rules);
    if (room.game === 'gomoku') {
      const size = rules.boardSize || 15;
      room.data = { size, board: Array(size * size).fill(0), turn: 0, winner: null, winLine: [], moves: 0, readyNext: [] };
    } else if (room.game === 'doudizhu') {
      room.data = newDoudizhuData();
    } else if (room.game === 'undercover') {
      room.data = newUndercoverData(room);
    } else if (room.game === 'draw') {
      room.players.forEach((p) => { p.score = 0; });
      const totalRounds = rules.rounds > 0 ? Math.min(rules.rounds, 8) : Math.min(Math.max(2, room.players.length), 4);
      const roundSeconds = rules.roundSeconds || 60;
      room.data = { phase: 'playing', round: 1, totalRounds, roundSeconds, drawerSeat: 0, word: '', strokes: [], guessed: [], logs: [], deadline: 0, roundWinner: null, lastWord: '', strokeSeq: 0, message: '' };
      startDrawRound(room);
    }
  }
  function newDoudizhuData() {
    const deck = shuffle(makeDeck());
    const hands = [[], [], []];
    for (let i = 0; i < 51; i++) hands[i % 3].push(deck[i]);
    hands.forEach(sortHand);
    const bottom = deck.slice(51);
    return {
      phase: 'bid', hands, bottom, bids: [null, null, null], highestBid: 0, highestBidder: -1, bidCount: 0,
      landlord: -1, turn: crypto.randomInt(3), lastPlay: null, passCount: 0, winnerSide: null, winnerSeat: null, message: '',
    };
  }
  function newUndercoverData(room) {
    const n = room.players.length;
    const rules = normalizeRules('undercover', room.rules);
    const pair = UNDERCOVER_WORDS[crypto.randomInt(UNDERCOVER_WORDS.length)];
    const swap = crypto.randomInt(2) === 1;
    const civilianWord = swap ? pair[1] : pair[0];
    const undercoverWord = swap ? pair[0] : pair[1];
    const order = shuffle(Array.from({ length: n }, (_, i) => i));
    const autoCount = n >= 7 ? 2 : 1;
    const wanted = rules.undercoverCount > 0 ? rules.undercoverCount : autoCount;
    const maxUndercover = Math.max(1, Math.floor((n - 1) / 2));
    const uCount = Math.max(1, Math.min(wanted, maxUndercover));
    const undercoverSeats = order.slice(0, uCount);
    const roles = Array.from({ length: n }, (_, i) => undercoverSeats.includes(i) ? 'undercover' : 'civilian');
    const words = roles.map((r) => r === 'undercover' ? undercoverWord : civilianWord);
    return {
      phase: 'speak', round: 1, maxRounds: rules.rounds || 4, alive: Array.from({ length: n }, () => true), roles, words,
      clueOrder: Array.from({ length: n }, (_, i) => i), speakerIdx: 0, clues: [], votes: {}, lastResult: null,
      winner: null, undercoverSeats, deadline: Date.now() + 60000, message: '',
    };
  }
  function startDrawRound(room) {
    const d = room.data;
    d.phase = 'playing'; d.roundWinner = null; d.strokes = []; d.guessed = []; d.strokeSeq = 0;
    let pool = DRAW_WORDS.filter((w) => w !== d.lastWord);
    d.word = pool[crypto.randomInt(pool.length)];
    d.logs = [{ system: true, text: '本轮由 ' + playerName(room, d.drawerSeat) + ' 作画，其他人来猜！' }];
    d.deadline = Date.now() + (d.roundSeconds || 60) * 1000;
    room.status = 'playing';
  }
  function endDrawRound(room, allGuessed) {
    const d = room.data;
    if (d.phase !== 'playing') return;
    d.phase = 'roundEnd'; d.roundWinner = allGuessed ? 'players' : 'timeout';
    d.lastWord = d.word; d.deadline = Date.now() + 5000;
    d.logs.push({ system: true, text: '本轮答案：「' + d.word + '」' });
    if (d.logs.length > 40) d.logs = d.logs.slice(-40);
  }
  function nextDrawRound(room) {
    const d = room.data;
    if (d.round >= d.totalRounds) {
      d.phase = 'finished'; room.status = 'finished'; d.deadline = 0;
      d.logs.push({ system: true, text: '游戏结束！' });
      return;
    }
    d.round += 1;
    d.drawerSeat = (d.drawerSeat + 1) % room.players.length;
    startDrawRound(room);
  }

  /* ---------- 五子棋 ---------- */
  function gomokuWin(board, r, c, p, size) {
    size = size || 15;
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (const [dr, dc] of dirs) {
      const cells = [{ r, c }];
      for (const sign of [1, -1]) {
        let rr = r + dr * sign, cc = c + dc * sign;
        while (rr >= 0 && rr < size && cc >= 0 && cc < size && board[rr * size + cc] === p) { cells.push({ r: rr, c: cc }); rr += dr * sign; cc += dc * sign; }
      }
      if (cells.length >= 5) { cells.sort((a, b) => a.r - b.r || a.c - b.c); return cells; }
    }
    return [];
  }
  function gomokuAction(room, player, b) {
    const d = room.data;
    const size = d.size || 15;
    if (b.action === 'move') {
      if (room.status !== 'playing') throw gameError('这一局已经结束');
      if (player.seat !== d.turn) throw gameError('还没轮到你');
      const x = Number(b.x), y = Number(b.y);
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > size - 1 || y < 0 || y > size - 1) throw gameError('落子位置不对');
      const idx = y * size + x;
      if (d.board[idx]) throw gameError('这里已经有棋子了');
      const piece = player.seat + 1;
      d.board[idx] = piece; d.moves += 1;
      const line = gomokuWin(d.board, y, x, piece, size);
      if (line.length >= 5) {
        d.winner = player.seat; d.winLine = line.map((q) => ({ ...q, p: piece }));
        room.status = 'finished'; player.score = (player.score || 0) + 1;
      } else if (d.moves >= size * size) {
        d.winner = 'draw'; room.status = 'finished';
      } else {
        d.turn = 1 - d.turn;
      }
      return { room: true };
    }
    if (b.action === 'resign') {
      if (room.status !== 'playing') throw gameError('现在不能认输');
      const other = room.players.find((p) => p.seat !== player.seat);
      d.winner = other ? other.seat : player.seat; d.winLine = []; room.status = 'finished';
      if (other) other.score = (other.score || 0) + 1;
      return { room: true };
    }
    if (b.action === 'rematch') {
      if (room.status !== 'finished') throw gameError('这一局还没结束');
      if (!room.players.some((p) => p.id === player.id)) throw gameError('你不在房间里');
      const list = Array.isArray(d.readyNext) ? d.readyNext : (d.readyNext = []);
      if (!list.includes(player.id)) list.push(player.id);
      const active = room.players.filter((p) => !p.left);
      if (active.length >= 2 && active.every((p) => list.includes(p.id))) {
        const size = d.size || 15;
        d.board = Array(size * size).fill(0); d.turn = 0; d.winner = null; d.winLine = []; d.moves = 0; d.readyNext = [];
        room.status = 'playing';
      }
      return { room: true };
    }
    throw gameError('未知操作');
  }

  /* ---------- 斗地主 ---------- */
  function finishBid(room) {
    const d = room.data;
    const landlord = d.highestBidder;
    if (landlord < 0) { Object.assign(d, newDoudizhuData()); d.message = '三家都不叫，重新发牌'; return; }
    d.landlord = landlord;
    d.bottom = d.bottom || [];
    d.hands[landlord].push(...d.bottom);
    sortHand(d.hands[landlord]);
    d.phase = 'play'; d.turn = landlord; d.lastPlay = null; d.passCount = 0; d.bids = d.bids || [null, null, null];
    d.message = playerName(room, landlord) + ' 成为地主';
  }
  function finishDoudizhu(room, winnerSeat) {
    const d = room.data;
    const isLandlordWin = winnerSeat === d.landlord;
    d.winnerSide = isLandlordWin ? 'landlord' : 'farmers';
    d.winnerSeat = winnerSeat; d.phase = 'finished'; room.status = 'finished';
    room.players.forEach((p) => {
      const isWinner = isLandlordWin ? p.seat === d.landlord : p.seat !== d.landlord;
      if (isWinner) p.score = (p.score || 0) + 1;
    });
  }
  function doudizhuAction(room, player, b) {
    const d = room.data;
    if (b.action === 'bid') {
      if (d.phase !== 'bid') throw gameError('现在不是叫地主阶段');
      if (player.seat !== d.turn) throw gameError('还没轮到你叫分');
      const bidMax = (room.rules && Number(room.rules.bidMax)) || 3;
      const bid = Number(b.bid);
      if (!Number.isInteger(bid) || bid < 0 || bid > bidMax) throw gameError('叫分只能是 0–' + bidMax);
      if (bid > 0 && bid <= (d.highestBid || 0)) throw gameError('叫分必须比当前更高');
      d.bids[player.seat] = bid;
      if (bid > (d.highestBid || 0)) { d.highestBid = bid; d.highestBidder = player.seat; }
      if (bid === bidMax) { finishBid(room); return { room: true }; }
      d.bidCount = (d.bidCount || 0) + 1;
      if (d.bidCount >= 3) {
        if (d.highestBidder >= 0) finishBid(room);
        else {
          const fresh = newDoudizhuData();
          fresh.message = '三家都不叫，重新发牌';
          room.data = fresh;
        }
        return { room: true };
      }
      d.turn = (d.turn + 1) % 3;
      return { room: true };
    }
    if (d.phase !== 'play') throw gameError('现在不能出牌');
    if (player.seat !== d.turn) throw gameError('还没轮到你出牌');
    if (b.action === 'pass') {
      if (!d.lastPlay) throw gameError('你是本轮先手，必须出牌');
      d.passCount = (d.passCount || 0) + 1;
      if (d.passCount >= 2) { d.turn = d.lastPlay.seat; d.lastPlay = null; d.passCount = 0; }
      else d.turn = (d.turn + 1) % 3;
      return { room: true };
    }
    if (b.action === 'play') {
      const ids = Array.isArray(b.cards) ? b.cards : [];
      if (!ids.length) throw gameError('请先选牌');
      const hand = d.hands[player.seat];
      const picked = [];
      const seen = new Set();
      for (const id of ids) {
        if (seen.has(id)) throw gameError('选牌重复了');
        seen.add(id);
        const card = hand.find((c) => c.id === id);
        if (!card) throw gameError('手牌里没有这张牌');
        picked.push(card);
      }
      const combo = analyzeCombo(picked);
      if (!combo) throw gameError('这组牌不是合法牌型');
      if (d.lastPlay && d.lastPlay.seat !== player.seat && !comboBeats(combo, d.lastPlay.combo)) throw gameError('这手牌管不上上家');
      d.hands[player.seat] = hand.filter((c) => !seen.has(c.id));
      sortHand(d.hands[player.seat]);
      d.lastPlay = { seat: player.seat, combo, cards: picked.map((c) => ({ id: c.id, r: c.r, s: c.s })) };
      d.passCount = 0;
      if (!d.hands[player.seat].length) { finishDoudizhu(room, player.seat); return { room: true }; }
      d.turn = (d.turn + 1) % 3;
      return { room: true };
    }
    throw gameError('未知操作');
  }

  /* ---------- 谁是卧底 ---------- */
  function aliveSeats(d) { return d.alive.map((v, i) => v ? i : -1).filter((i) => i >= 0); }
  function undercoverAdvance(room) {
    const d = room.data;
    d.speakerIdx += 1;
    if (d.speakerIdx >= d.clueOrder.length) {
      d.phase = 'vote'; d.votes = {}; d.deadline = Date.now() + 45000;
    } else {
      d.deadline = Date.now() + 60000;
    }
  }
  function undercoverTally(room) {
    const d = room.data;
    const alive = aliveSeats(d);
    const counts = {};
    alive.forEach((s) => { counts[s] = 0; });
    Object.values(d.votes || {}).forEach((target) => { if (counts[target] !== undefined) counts[target] += 1; });
    let max = 0; let top = [];
    alive.forEach((s) => { if (counts[s] > max) { max = counts[s]; top = [s]; } else if (counts[s] === max && max > 0) top.push(s); });
    let eliminated = top.length === 1 && max > 0 ? top[0] : null;
    d.lastResult = { round: d.round, eliminatedSeat: eliminated, role: eliminated !== null ? d.roles[eliminated] : null, tie: eliminated === null, counts };
    if (eliminated !== null) d.alive[eliminated] = false;
    const aliveNow = aliveSeats(d);
    const aliveUndercover = aliveNow.filter((s) => d.roles[s] === 'undercover').length;
    const aliveCiv = aliveNow.length - aliveUndercover;
    if (aliveUndercover === 0) { d.winner = 'civilians'; d.phase = 'finished'; room.status = 'finished'; }
    else if (aliveUndercover >= aliveCiv) { d.winner = 'undercover'; d.phase = 'finished'; room.status = 'finished'; }
    else if (d.round >= d.maxRounds) { d.winner = 'undercover'; d.phase = 'finished'; room.status = 'finished'; }
    else {
      d.round += 1; d.phase = 'speak'; d.clues = []; d.votes = {};
      d.clueOrder = aliveSeats(d); d.speakerIdx = 0; d.deadline = Date.now() + 60000;
    }
    d.deadline = d.phase === 'finished' ? 0 : d.deadline;
  }
  function undercoverAction(room, player, b) {
    const d = room.data;
    if (d.phase === 'speak') {
      const speaker = d.clueOrder[d.speakerIdx];
      if (player.seat !== speaker) throw gameError('还没轮到你发言');
      let text = '';
      if (b.action !== 'skip') {
        if (b.action !== 'speak') throw gameError('未知操作');
        text = String(b.text || '').replace(/\s+/g, ' ').trim().slice(0, 60);
        if (!text) throw gameError('发言不能为空');
      } else {
        text = '（跳过）';
      }
      d.clues.push({ seat: player.seat, name: player.nickname, text, skip: b.action === 'skip' });
      undercoverAdvance(room);
      return { room: true };
    }
    if (d.phase === 'vote') {
      if (b.action !== 'vote') throw gameError('现在请投票');
      if (!d.alive[player.seat]) throw gameError('你已经被淘汰了');
      if (d.votes && Object.prototype.hasOwnProperty.call(d.votes, player.seat)) throw gameError('你已经投过票了');
      const target = Number(b.target);
      if (!Number.isInteger(target) || target === player.seat || !d.alive[target]) throw gameError('请选择一名存活的其他玩家');
      d.votes = d.votes || {};
      d.votes[player.seat] = target;
      if (Object.keys(d.votes).length >= aliveSeats(d).length) undercoverTally(room);
      return { room: true };
    }
    throw gameError('当前阶段不能操作');
  }

  /* ---------- 你画我猜 ---------- */
  function drawAction(room, player, b) {
    const d = room.data;
    if (d.phase !== 'playing') {
      if (b.action === 'guess') return { ok: true, room: true };
      throw gameError('现在不是作画时间');
    }
    if (b.action === 'draw') {
      if (player.seat !== d.drawerSeat) throw gameError('这一轮不是你画');
      if (b.op === 'clear') { d.strokes = []; return { room: true }; }
      if (b.op === 'undo') { d.strokes.pop(); return { room: true }; }
      const s = b.stroke || {};
      const rawPts = Array.isArray(s.pts) ? s.pts : (Array.isArray(s.p) ? s.p : []);
      const pts = rawPts.slice(0, 60);
      if (!pts.length) throw gameError('画笔数据为空');
      const cleanPts = [];
      for (const pt of pts) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const x = Number(pt[0]), y = Number(pt[1]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        cleanPts.push([Math.max(0, Math.min(1000, Math.round(x))), Math.max(0, Math.min(1000, Math.round(y)))]);
      }
      if (!cleanPts.length) throw gameError('画笔数据错误');
      const rawColor = String(s.color || s.c || '');
      const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#1f2b26';
      const width = Math.max(1, Math.min(24, Number(s.width != null ? s.width : s.w) || 6));
      d.strokeSeq = (d.strokeSeq || 0) + 1;
      const stroke = { id: d.strokeSeq, c: color, w: width, p: cleanPts };
      d.strokes.push(stroke);
      if (d.strokes.length > 1200) d.strokes = d.strokes.slice(-1000);
      broadcastEvent(room, 'game:draw', { stroke: { ...stroke, seat: player.seat } });
      return { ok: true, stroke: true };
    }
    if (b.action === 'guess') {
      if (player.seat === d.drawerSeat) throw gameError('画手不能猜哦');
      if (d.guessed.includes(player.seat)) throw gameError('你已经猜对了，等其他人吧');
      const text = String(b.text || '').replace(/\s+/g, '').trim().slice(0, 40);
      if (!text) throw gameError('请输入答案');
      const answer = String(d.word || '').replace(/\s+/g, '');
      if (text.toLowerCase() === answer.toLowerCase()) {
        d.guessed.push(player.seat);
        player.score = (player.score || 0) + 10;
        const drawer = room.players.find((p) => p.seat === d.drawerSeat);
        if (drawer) drawer.score = (drawer.score || 0) + 5;
        d.logs.push({ system: true, text: player.nickname + ' 猜对了！' });
        if (d.logs.length > 40) d.logs = d.logs.slice(-40);
        if (d.guessed.length >= room.players.filter((p) => !p.left).length - 1) endDrawRound(room, true);
        return { room: true };
      }
      d.logs.push({ name: player.nickname, text: text, wrong: true });
      if (d.logs.length > 40) d.logs = d.logs.slice(-40);
      return { room: true };
    }
    throw gameError('未知操作');
  }

  /* ---------- 定时推进（超时/下一轮） ---------- */
  function tick() {
    const now = Date.now();
    for (const room of [...rooms.values()]) {
      if (room.status !== 'playing' || !room.data) continue;
      if (room.game === 'undercover') {
        const d = room.data;
        if (!d.deadline || now < d.deadline) continue;
        if (d.phase === 'speak') {
          const speaker = d.clueOrder[d.speakerIdx];
          if (speaker !== undefined) d.clues.push({ seat: speaker, name: playerName(room, speaker), text: '（超时跳过）', skip: true });
          undercoverAdvance(room);
          broadcastState(room); saveSoon();
        } else if (d.phase === 'vote') {
          undercoverTally(room); broadcastState(room); saveSoon();
        }
      } else if (room.game === 'draw') {
        const d = room.data;
        if (!d.deadline || now < d.deadline) continue;
        if (d.phase === 'playing') { endDrawRound(room, false); broadcastState(room); saveSoon(); }
        else if (d.phase === 'roundEnd') { nextDrawRound(room); broadcastState(room); saveSoon(); }
      }
    }
    if (rooms.size > 300) {
      const list = [...rooms.values()].filter((r) => r.status === 'finished' && now - r.updatedAt > 10 * 60 * 1000);
      list.forEach((r) => { rooms.delete(r.id); closeRoomSse(r.id); });
    }
  }
  const tickTimer = setInterval(tick, 1000);
  if (tickTimer.unref) tickTimer.unref();
  const pingTimer = setInterval(() => {
    for (const set of roomSse.values()) for (const conn of set) { try { conn.res.write(': ping\n\n'); } catch {} }
  }, 20000);
  if (pingTimer.unref) pingTimer.unref();

  function gameMeta() { return Object.entries(META).map(([id, m]) => ({ id, ...m, rules: RULE_DEFS[id] || [] })); }

  function rateLimit(userId) {
    const now = Date.now();
    const arr = (actionHits.get(userId) || []).filter((t) => now - t < 2000);
    arr.push(now);
    actionHits.set(userId, arr);
    if (actionHits.size > 2000) actionHits.delete(actionHits.keys().next().value);
    return arr.length > 34;
  }

  async function handleApi(req, res, url) {
    const p = url.pathname;
    const m = req.method;
    if (!p.startsWith('/api/games')) return false;

    if (m === 'GET' && p === '/api/games/meta') {
      return sendJson(res, 200, { ok: true, games: gameMeta() }), true;
    }

    if (m === 'GET' && p === '/api/games/invites') {
      const a = requireAuth(req, res, url);
      if (!a) return true;
      const now = Date.now();
      const list = (pendingInvites.get(a.user.id) || []).filter((inv) => {
        const r = rooms.get(inv.roomId);
        return inv.expiresAt > now && r && r.status === 'waiting';
      });
      if (list.length) pendingInvites.set(a.user.id, list); else pendingInvites.delete(a.user.id);
      sendJson(res, 200, { ok: true, invites: list });
      return true;
    }

    let gim = /^\/api\/games\/invites\/([A-Za-z0-9]+)\/dismiss$/.exec(p);
    if (gim && m === 'POST') {
      const a = requireAuth(req, res, url);
      if (!a) return true;
      const list = (pendingInvites.get(a.user.id) || []).filter((x) => x.id !== gim[1]);
      if (list.length) pendingInvites.set(a.user.id, list); else pendingInvites.delete(a.user.id);
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (p === '/api/games/rooms') {
      const a = requireAuth(req, res, url);
      if (!a) return true;
      if (m === 'GET') {
        const list = [...rooms.values()].filter((r) => r.status !== 'finished' && r.players.filter((x) => !x.left).length > 0).map(roomSummary).slice(0, 60);
        sendJson(res, 200, { ok: true, rooms: list });
        return true;
      }
      if (m === 'POST') {
        const b = await readBody(req);
        const game = String(b.game || '');
        if (!META[game]) { sendJson(res, 400, { ok: false, msg: '没有这个游戏' }); return true; }
        const pw = normRoomPass(b.password);
        if (pw === null) { sendJson(res, 400, { ok: false, msg: '房间密码需要 4–12 位字母或数字' }); return true; }
        leaveOtherRooms(a.user.id, null);
        const id = makeRoomId();
        const u = okUser(a.user);
        const room = {
          id, game, hostId: a.user.id, status: 'waiting', players: [],
          rules: normalizeRules(game, b.rules),
          passHash: pw ? hashRoomPass(pw) : '',
          createdAt: Date.now(), updatedAt: Date.now(), data: {},
        };
        room.players.push({ id: u.id, nickname: u.name, seat: 0, online: true, left: false, score: 0, voiceOn: false });
        rooms.set(id, room);
        saveSoon();
        sendJson(res, 200, { ok: true, room: stateFor(room, a.user.id) });
        return true;
      }
    }

    const match = /^\/api\/games\/rooms\/([A-Za-z0-9]{4,10})(?:\/(events|join|leave|start|action|invite|voice|signal|fun))?$/.exec(p);
    if (!match) { sendJson(res, 404, { ok: false, msg: '接口不存在' }); return true; }
    const id = match[1], sub = match[2] || '';

    if (m === 'GET' && sub === 'events') {
      const a = requireAuth(req, res, url);
      if (!a) return true;
      const room = rooms.get(id);
      if (!room) { sendJson(res, 404, { ok: false, msg: '房间不存在或已结束' }); return true; }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        ...COMMON_SEC_HEADERS,
        ...(res._cors || { Vary: 'Origin' }),
      });
      res.write('retry: 2000\n\n');
      let set = roomSse.get(id);
      if (!set) { set = new Set(); roomSse.set(id, set); }
      const conn = { res, userId: a.user.id };
      set.add(conn);
      res.write(sseFrame('game:state', stateFor(room, a.user.id)));
      const cleanup = () => {
        const s = roomSse.get(id);
        if (!s) return;
        s.delete(conn);
        if (!s.size) roomSse.delete(id);
        const stillHere = s && Array.from(s).some((c) => c.userId === a.user.id);
        const cur = rooms.get(id);
        if (cur && !stillHere) {
          const pl = findPlayer(cur, a.user.id);
          if (pl && pl.voiceOn) { pl.voiceOn = false; broadcastState(cur); }
        }
      };
      req.on('close', cleanup);
      return true;
    }

    const a = requireAuth(req, res, url);
    if (!a) return true;
    const room = rooms.get(id);
    if (!room) { sendJson(res, 404, { ok: false, msg: '房间不存在或已结束' }); return true; }
    const player = findPlayer(room, a.user.id);

    if (m === 'GET' && !sub) {
      sendJson(res, 200, { ok: true, room: stateFor(room, a.user.id) });
      return true;
    }
    if (m === 'POST' && sub === 'join') {
      if (player && !player.left) { sendJson(res, 200, { ok: true, room: stateFor(room, a.user.id) }); return true; }
      if (room.passHash) {
        let jb = {}; try { jb = await readBody(req); } catch {}
        if (hashRoomPass(jb && jb.password) !== room.passHash) { sendJson(res, 403, { ok: false, code: 'ROOM_LOCKED', msg: '这个房间需要密码，密码不对进不去' }); return true; }
      }
      if (room.status === 'playing') { sendJson(res, 409, { ok: false, msg: '游戏已经开始了，等下一局吧' }); return true; }
      if (room.players.filter((x) => !x.left).length >= META[room.game].max) { sendJson(res, 409, { ok: false, msg: '房间人数已满' }); return true; }
      leaveOtherRooms(a.user.id, room.id);
      const u = okUser(a.user);
      const existing = room.players.find((x) => x.id === a.user.id);
      if (existing) { existing.left = false; existing.online = true; existing.nickname = u.name; }
      else {
        const used = new Set(room.players.map((x) => x.seat));
        let seat = 0; while (used.has(seat)) seat++;
        room.players.push({ id: u.id, nickname: u.name, seat, online: true, left: false, score: 0, voiceOn: false });
        seatPlayers(room);
      }
      room.updatedAt = Date.now(); saveSoon(); broadcastState(room);
      sendJson(res, 200, { ok: true, room: stateFor(room, a.user.id) });
      return true;
    }
    if (m === 'POST' && sub === 'invite') {
      if (!player || player.left) { sendJson(res, 403, { ok: false, msg: '你不在房间里' }); return true; }
      if (room.status !== 'waiting') { sendJson(res, 400, { ok: false, msg: '游戏已经开始了，等下一局再邀请好友吧' }); return true; }
      const b = await readBody(req);
      const targetId = String(b.userId || '').slice(0, 64);
      if (!targetId) { sendJson(res, 400, { ok: false, msg: '请选择要邀请的好友' }); return true; }
      if (targetId === a.user.id) { sendJson(res, 400, { ok: false, msg: '不能邀请自己' }); return true; }
      const target = typeof findUser === 'function' ? findUser(targetId) : null;
      if (!target || target.ban) { sendJson(res, 404, { ok: false, msg: '对方账号不存在或不可用' }); return true; }
      if (typeof areFriends !== 'function' || !areFriends(a.user.id, targetId)) { sendJson(res, 403, { ok: false, msg: '只能邀请好友组队哦' }); return true; }
      const already = findPlayer(room, targetId);
      if (already && !already.left) { sendJson(res, 400, { ok: false, msg: '对方已经在房间里了' }); return true; }
      const activeCount = room.players.filter((x) => !x.left).length;
      if (activeCount >= META[room.game].max) { sendJson(res, 400, { ok: false, msg: '房间人数已满，先让一位玩家离开吧' }); return true; }
      const now = Date.now();
      const hits = (inviteHits.get(a.user.id) || []).filter((t) => now - t < 10000);
      if (hits.length >= 8) { sendJson(res, 429, { ok: false, msg: '邀请发得太快啦，歇一会儿再试' }); return true; }
      hits.push(now); inviteHits.set(a.user.id, hits);
      const fromName = okUser(a.user).name;
      const invite = {
        id: 'gi' + now.toString(36) + crypto.randomBytes(2).toString('hex'),
        roomId: room.id, game: room.game, gameName: META[room.game].name,
        fromId: a.user.id, fromName, ts: now, expiresAt: now + 120000,
        rulesText: ruleTextFor(room.game, room.rules),
        playerCount: activeCount, maxPlayers: META[room.game].max,
      };
      const list = (pendingInvites.get(targetId) || []).filter((x) => x.expiresAt > now && x.roomId !== room.id);
      list.push(invite);
      pendingInvites.set(targetId, list.slice(-20));
      if (typeof sendToUser === 'function') sendToUser(targetId, 'game:invite', { invite });
      if (typeof notify === 'function') notify(targetId, { type: 'invite', title: '组队邀请', body: fromName + ' 邀请你加入「' + META[room.game].name + '」房间 ' + room.id, data: { roomId: room.id, game: room.game, view: 'game' } });
      sendJson(res, 200, { ok: true, invite, msg: '已邀请 ' + (target.nickname || target.username) + ' 加入房间' });
      return true;
    }
    if (m === 'POST' && sub === 'fun') {
      if (!player || player.left) { sendJson(res, 403, { ok: false, msg: '你不在房间里' }); return true; }
      const b = await readBody(req);
      const type = ['dice', 'wheel', 'truth', 'dare'].includes(b.type) ? b.type : '';
      if (!type) { sendJson(res, 400, { ok: false, msg: '不支持的小游戏类型' }); return true; }
      let result = '', options = null;
      if (type === 'dice') result = String(crypto.randomInt(1, 7));
      else if (type === 'truth') result = FUN_TRUTHS[crypto.randomInt(FUN_TRUTHS.length)];
      else if (type === 'dare') result = FUN_DARES[crypto.randomInt(FUN_DARES.length)];
      else {
        options = Array.isArray(b.options) ? b.options.map((x) => String(x || '').trim().slice(0, 16)).filter(Boolean).slice(0, 8) : [];
        if (options.length < 2) { sendJson(res, 400, { ok: false, msg: '转盘至少需要 2 个选项' }); return true; }
        result = options[crypto.randomInt(options.length)];
      }
      const u = okUser(a.user);
      const fun = { id: 'fun' + Date.now().toString(36), type, result, options, byId: u.id, byName: u.name, ts: Date.now() };
      broadcastEvent(room, 'game:fun', fun);
      sendJson(res, 200, { ok: true, fun });
      return true;
    }
    if (m === 'POST' && sub === 'voice') {
      if (!player || player.left) { sendJson(res, 403, { ok: false, msg: '你不在房间里' }); return true; }
      const b = await readBody(req);
      player.voiceOn = !!b.on;
      room.updatedAt = Date.now(); saveSoon();
      broadcastState(room);
      sendJson(res, 200, { ok: true, room: stateFor(room, a.user.id) });
      return true;
    }
    if (m === 'POST' && sub === 'signal') {
      if (!player || player.left) { sendJson(res, 403, { ok: false, msg: '你不在房间里' }); return true; }
      const b = await readBody(req);
      const toId = String(b.to || '').slice(0, 64);
      const target = findPlayer(room, toId);
      if (!target || target.left) { sendJson(res, 404, { ok: false, msg: '对方不在房间里' }); return true; }
      if (toId === a.user.id) { sendJson(res, 400, { ok: false, msg: '不能发给自己' }); return true; }
      const data = b.data;
      let encoded = '';
      try { encoded = JSON.stringify(data || null); } catch { encoded = ''; }
      if (!data || typeof data !== 'object' || !encoded || encoded.length > 32000) {
        sendJson(res, 400, { ok: false, msg: '语音信令格式不对' }); return true;
      }
      broadcastEvent(room, 'game:signal', { from: a.user.id, to: toId, data });
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (m === 'POST' && sub === 'leave') {
      removePlayer(room, a.user.id);
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (m === 'POST' && sub === 'start') {
      if (!player || player.left) { sendJson(res, 403, { ok: false, msg: '你不在房间里' }); return true; }
      if (room.hostId !== a.user.id) { sendJson(res, 403, { ok: false, msg: '只有房主可以开始游戏' }); return true; }
      const min = META[room.game].min;
      const active = room.players.filter((p) => !p.left);
      if (active.length < min) { sendJson(res, 400, { ok: false, msg: '还需要 ' + (min - active.length) + ' 名玩家才能开始' }); return true; }
      room.players = active; seatPlayers(room);
      room.status = 'playing'; room.updatedAt = Date.now();
      if (room.game === 'gomoku') room.players.forEach((p) => { p.score = p.score || 0; });
      initGameData(room);
      saveSoon(); broadcastState(room);
      sendJson(res, 200, { ok: true, room: stateFor(room, a.user.id) });
      return true;
    }
    if (m === 'POST' && sub === 'action') {
      if (!player || player.left) { sendJson(res, 403, { ok: false, msg: '你不在房间里' }); return true; }
      if (rateLimit(a.user.id)) { sendJson(res, 429, { ok: false, msg: '操作太快了，慢一点' }); return true; }
      const b = await readBody(req);
      try {
        let result;
        if (room.game === 'gomoku') result = gomokuAction(room, player, b);
        else if (room.game === 'doudizhu') result = doudizhuAction(room, player, b);
        else if (room.game === 'undercover') result = undercoverAction(room, player, b);
        else if (room.game === 'draw') result = drawAction(room, player, b);
        else throw gameError('未知游戏');
        room.updatedAt = Date.now(); saveSoon();
        if (result && result.stroke) { sendJson(res, 200, { ok: true }); return true; }
        broadcastState(room);
        sendJson(res, 200, { ok: true, room: stateFor(room, a.user.id) });
      } catch (e) {
        if (e instanceof GameError) sendJson(res, 400, { ok: false, msg: e.message });
        else throw e;
      }
      return true;
    }
    sendJson(res, 404, { ok: false, msg: '接口不存在' });
    return true;
  }

  return { handleApi, _rooms: rooms };
};