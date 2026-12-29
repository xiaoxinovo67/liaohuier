'use strict';
/* 昕屿 · 主题与装扮系统（主题 / 头像框 / 聊天气泡 / 自定义壁纸，服务端） */
const fs = require('fs');
const path = require('path');

const THEMES = [
  { id: 'mist', name: '蓝白毛绒', desc: '清透蓝白，默认主题，干净又温柔。', price: 0, swatch: ['#DCEAFB', '#FFFFFF', '#3F5F4E'] },
  { id: 'peach', name: '粉白毛绒', desc: '甜甜的粉白，软萌手账感。', price: 0, swatch: ['#FFE3E9', '#FFF8F7', '#EE7C9D'] },
  { id: 'ocean', name: '海盐汽水', desc: '清爽海盐蓝，像吹着海风聊天。', price: 90, swatch: ['#DDF1FF', '#F7FCFF', '#2B7BA8'] },
  { id: 'lavender', name: '香芋奶盖', desc: '柔和香芋紫，温柔又治愈。', price: 110, swatch: ['#EDE4FF', '#FBF9FF', '#7C5CBF'] },
  { id: 'mint', name: '薄荷奶绿', desc: '清爽薄荷与奶白，像夏天的一杯冰饮。', price: 120, swatch: ['#DDF8EC', '#F8FFFC', '#2E9C7C'] },
  { id: 'sunset', name: '橘子晚霞', desc: '暖橘与奶油色，像海边慢慢落下的晚霞。', price: 140, swatch: ['#FFE8D6', '#FFF9F2', '#D97742'] },
];
const FRAMES = [
  { id: 'none', name: '无框', desc: '简简单单的原生头像。', price: 0 },
  { id: 'glow', name: '柔光', desc: '头像外圈一层柔柔的呼吸光。', price: 0 },
  { id: 'star', name: '星环', desc: '金色星环围绕头像，亮眼不张扬。', price: 80 },
  { id: 'wave', name: '海风花环', desc: '青绿色海浪花环，像把海风戴在头像上。', price: 120 },
  { id: 'ring', name: '星云光环', desc: '紫粉渐变星云环，转动时像小行星带。', price: 160 },
  { id: 'aurora', name: '极光边框', desc: '青紫粉流动极光，头像像住在北极夜里。', price: 220 },
  { id: 'sakura', name: '樱花花环', desc: '粉白樱花绕着头像开了一圈，温柔又亮眼。', price: 200 },
];
const BUBBLES = [
  { id: 'classic', name: '经典气泡', desc: '圆润经典，默认样式。', price: 0 },
  { id: 'cloud', name: '云朵气泡', desc: '软绵绵的云朵边，聊天更可爱。', price: 100 },
  { id: 'note', name: '手账气泡', desc: '方角手账便签风，适合慢慢写。', price: 120 },
  { id: 'ocean', name: '海浪气泡', desc: '蓝色渐变海浪边，像把海风装进消息里。', price: 150 },
  { id: 'star', name: '星光气泡', desc: '带细闪星点的半透明气泡，亮晶晶但不刺眼。', price: 180 },
  { id: 'glass', name: '液态玻璃气泡', desc: '清透半透明玻璃质感，带一道柔和高光。', price: 220 },
];
const ENTRANCES = [
  { id: 'none', name: '普通进场', desc: '安静出现，不打扰别人。', price: 0 },
  { id: 'wave', name: '海浪进场', desc: '发消息时名字旁泛起一圈海浪波纹。', price: 90 },
  { id: 'sparkle', name: '星光进场', desc: '发言时头像旁会闪一下星星光点。', price: 140 },
  { id: 'heart', name: '心动进场', desc: '发言时飘出一颗小爱心特效。', price: 180 },
];
const KINDS = { theme: THEMES, frame: FRAMES, bubble: BUBBLES, entrance: ENTRANCES };
const FIELD = { theme: 'theme', frame: 'frame', bubble: 'bubble', entrance: 'entrance' };
const DEFAULTS = { theme: 'mist', frame: 'none', bubble: 'classic', entrance: 'none' };

function initDress({ db, saveDb, saveDbNow, sendJson, readBody, requireAuth, sendToUser, uploadDir }) {
  function findUser(id) { return (db.users || []).find((u) => u && u.id === id) || null; }
  function keyOf(type, id) { return 'dress_' + type + '_' + id; }
  function ensureUser(u) {
    if (!u || typeof u !== 'object') return u;
    if (!Number.isFinite(u.points) || u.points < 0) u.points = 0;
    u.points = Math.floor(u.points);
    if (!u.inventory || typeof u.inventory !== 'object' || Array.isArray(u.inventory)) u.inventory = {};
    for (const type of Object.keys(KINDS)) {
      const field = FIELD[type];
      const valid = KINDS[type].map((x) => x.id);
      if (!valid.includes(u[field])) u[field] = DEFAULTS[type];
    }
    if (typeof u.wallpaper !== 'string' || (u.wallpaper && !/^\/media\/i_[a-f0-9]{24}\.[a-z0-9]{2,5}$/.test(u.wallpaper))) u.wallpaper = '';
    return u;
  }
  function owns(u, type, item) {
    if (!item) return false;
    if (item.price <= 0) return true;
    return Math.max(0, Math.floor(Number(u.inventory[keyOf(type, item.id)]) || 0)) > 0;
  }
  function catalog(u) {
    ensureUser(u);
    const out = { ok: true, points: u.points, theme: u.theme, frame: u.frame, bubble: u.bubble, entrance: u.entrance || 'none', wallpaper: u.wallpaper || '' };
    for (const type of Object.keys(KINDS)) {
      out[type + 's'] = KINDS[type].map((it) => {
        const owned = owns(u, type, it);
        return {
          id: it.id, name: it.name, desc: it.desc, price: it.price, swatch: it.swatch || null,
          owned, active: u[FIELD[type]] === it.id, canBuy: !owned && u.points >= it.price,
        };
      });
    }
    return out;
  }
  function pushUpdate(u) {
    try { sendToUser(u.id, 'dress:update', catalog(u)); } catch {}
  }

  async function handleApi(req, res, url) {
    const a = requireAuth(req, res, url);
    if (!a) return;
    const u = a.user;
    ensureUser(u);
    const m = req.method, p = url.pathname;

    if (m === 'GET' && p === '/api/dress/catalog') {
      return sendJson(res, 200, catalog(u));
    }

    if (m === 'POST' && (p === '/api/dress/buy' || p === '/api/dress/equip')) {
      const b = await readBody(req);
      const type = typeof b.type === 'string' ? b.type : '';
      const id = typeof b.id === 'string' ? b.id : '';
      const list = KINDS[type];
      if (!list) return sendJson(res, 400, { ok: false, msg: '装扮类型不对' });
      const item = list.find((x) => x.id === id);
      if (!item) return sendJson(res, 404, { ok: false, msg: '这个装扮不存在' });
      const field = FIELD[type];
      if (p === '/api/dress/buy') {
        if (item.price <= 0) return sendJson(res, 400, { ok: false, msg: '这个装扮是免费的，直接使用就好' });
        if (owns(u, type, item)) return sendJson(res, 400, { ok: false, msg: '已经拥有这个装扮了' });
        if (u.points < item.price) return sendJson(res, 400, { ok: false, msg: '积分不够，去做做任务或签到吧' });
        u.points -= item.price;
        u.inventory[keyOf(type, id)] = 1;
        u[field] = id;
        saveDbNow();
        const result = { bought: true, type, id, name: item.name, price: item.price };
        const out = Object.assign(catalog(u), { result });
        pushUpdate(u);
        return sendJson(res, 200, out);
      }
      if (!owns(u, type, item)) return sendJson(res, 403, { ok: false, msg: '还没有拥有这个装扮，先用积分兑换吧' });
      u[field] = id;
      saveDbNow();
      const result = { equipped: true, type, id, name: item.name };
      const out = Object.assign(catalog(u), { result });
      pushUpdate(u);
      return sendJson(res, 200, out);
    }

    if (m === 'POST' && p === '/api/dress/wallpaper') {
      const b = await readBody(req);
      const mediaId = typeof b.mediaId === 'string' ? b.mediaId.trim() : '';
      if (!mediaId) {
        u.wallpaper = '';
        saveDbNow();
        const out = Object.assign(catalog(u), { result: { wallpaper: true, cleared: true, name: '默认主题壁纸' } });
        pushUpdate(u);
        return sendJson(res, 200, out);
      }
      if (!/^i_[a-f0-9]{24}\.[a-z0-9]{2,5}$/.test(mediaId)) return sendJson(res, 400, { ok: false, msg: '壁纸文件格式不对，请重新上传图片' });
      const fp = uploadDir ? path.join(uploadDir, mediaId) : '';
      let st = null;
      try { st = fp ? fs.statSync(fp) : null; } catch {}
      if (!st || !st.isFile() || st.size <= 0) return sendJson(res, 400, { ok: false, msg: '壁纸图片已过期，请重新上传' });
      u.wallpaper = '/media/' + mediaId;
      saveDbNow();
      const out = Object.assign(catalog(u), { result: { wallpaper: true, name: '自定义壁纸', url: u.wallpaper } });
      pushUpdate(u);
      return sendJson(res, 200, out);
    }

    return sendJson(res, 404, { ok: false, msg: '接口不存在' });
  }

  return { handleApi, ensureUser, _themes: THEMES, _frames: FRAMES, _bubbles: BUBBLES, _entrances: ENTRANCES };
}

module.exports = initDress;
