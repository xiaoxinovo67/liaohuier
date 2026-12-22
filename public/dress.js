/* 昕屿 · 主题与装扮中心（主题 / 头像框 / 聊天气泡）前端 */
(() => {
  'use strict';
  const root = document.getElementById('xyDress');
  if (!root) return;

  const API_BASE = String(window.LH_API_BASE || '').replace(/\/+$/, '');
  const IS_WEB = /^https?:$/.test(location.protocol);
  const store = { get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } } };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const apiUrl = (p) => API_BASE + p;
  let data = null, active = false, started = false, busy = false, wallBusy = false;

  function notify(msg) {
    if (document.documentElement.classList.contains('xy-quiet')) return;
    let box = document.getElementById('drToastBox');
    if (!box) { box = document.createElement('div'); box.id = 'drToastBox'; box.className = 'dr-toast-box'; document.body.appendChild(box); }
    const el = document.createElement('div'); el.className = 'dr-toast'; el.textContent = msg; box.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-show'));
    setTimeout(() => { el.classList.remove('is-show'); setTimeout(() => el.remove(), 240); }, 2100);
  }

  async function api(path, opts = {}) {
    const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    if (IS_WEB) headers['X-Requested-With'] = 'liaohuier-web';
    const token = store.get('lh_token'); if (token) headers.Authorization = 'Bearer ' + token;
    const init = { method: opts.method || 'GET', headers, credentials: IS_WEB ? 'same-origin' : 'omit', cache: 'no-store' };
    if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    const res = await fetch(apiUrl(path), init);
    let out = null; try { out = await res.json(); } catch {}
    if (!res.ok || !out || out.ok === false) { const err = new Error((out && (out.msg || out.error)) || ('请求失败 ' + res.status)); err.status = res.status; throw err; }
    return out;
  }

  function applyToApp(d) {
    if (!d || typeof window.xyApplyDress !== 'function') return;
    try { window.xyApplyDress({ theme: d.theme, frame: d.frame, bubble: d.bubble, entrance: d.entrance || 'none', wallpaper: d.wallpaper || '' }); } catch {}
  }

  async function load(silent) {
    if (!data) root.innerHTML = '<div class="dr-loading">装扮中心加载中…</div>';
    try {
      data = await api('/api/dress/catalog');
      applyToApp(data);
      render();
    } catch (e) {
      if (!silent) root.innerHTML = '<div class="dr-loading">' + esc(e.message || '加载失败') + '</div>';
    }
  }

  function actionBtn(type, item) {
    if (item.active) return '<button type="button" class="dr-btn dr-btn-ghost" disabled>使用中 ✓</button>';
    if (item.owned) return `<button type="button" class="dr-btn dr-btn-primary" data-equip="${type}" data-id="${esc(item.id)}">使用</button>`;
    return `<button type="button" class="dr-btn ${item.canBuy ? 'dr-btn-primary' : 'dr-btn-ghost'}" data-buy="${type}" data-id="${esc(item.id)}" ${item.canBuy ? '' : 'disabled'}>兑换 ${item.price} 积分</button>`;
  }

  function render() {
    if (!data) return;
    const themeCards = (data.themes || []).map((t) => {
      const sw = t.swatch || ['#DCEAFB', '#FFFFFF', '#3F5F4E'];
      return `<div class="dr-card ${t.active ? 'is-active' : ''} ${t.owned ? '' : 'is-locked'}">
        <div class="dr-theme-prev" style="background:linear-gradient(135deg,${esc(sw[0])},${esc(sw[1])})">
          <span class="dr-tp-dot" style="background:${esc(sw[2])}"></span>
          <i style="background:${esc(sw[2])}"></i><i></i><i></i>
          <em style="color:${esc(sw[2])}">Aa 昕屿</em>
        </div>
        <div class="dr-card-main">
          <b>${esc(t.name)}${t.price > 0 ? `<small>${t.price} 积分</small>` : '<small>免费</small>'}</b>
          <p>${esc(t.desc)}</p>
          ${actionBtn('theme', t)}
        </div>
      </div>`;
    }).join('');
    const frameCards = (data.frames || []).map((f) => `
      <div class="dr-card ${f.active ? 'is-active' : ''} ${f.owned ? '' : 'is-locked'}">
        <div class="dr-frame-prev"><span class="avatar dr-frame-avatar frame-${esc(f.id)}"><i>屿</i></span></div>
        <div class="dr-card-main">
          <b>${esc(f.name)}${f.price > 0 ? `<small>${f.price} 积分</small>` : '<small>免费</small>'}</b>
          <p>${esc(f.desc)}</p>
          ${actionBtn('frame', f)}
        </div>
      </div>`).join('');
    const bubbleCards = (data.bubbles || []).map((b) => `
      <div class="dr-card ${b.active ? 'is-active' : ''} ${b.owned ? '' : 'is-locked'}">
        <div class="dr-bubble-demo b-${esc(b.id)}">
          <span class="bub self">今晚一起听歌吗？</span>
          <span class="bub other">好呀，我马上来～</span>
        </div>
        <div class="dr-card-main">
          <b>${esc(b.name)}${b.price > 0 ? `<small>${b.price} 积分</small>` : '<small>免费</small>'}</b>
          <p>${esc(b.desc)}</p>
          ${actionBtn('bubble', b)}
        </div>
      </div>`).join('');
    const entranceCards = (data.entrances || []).map((en) => `
      <div class="dr-card ${en.active ? 'is-active' : ''} ${en.owned ? '' : 'is-locked'}">
        <div class="dr-entrance-prev ent-${esc(en.id)}"><span class="dr-ent-avatar">屿</span><span class="dr-ent-name">发消息时的小特效 ${esc(en.id === 'wave' ? '〰' : en.id === 'sparkle' ? '✨' : en.id === 'heart' ? '💗' : '')}</span></div>
        <div class="dr-card-main">
          <b>${esc(en.name)}${en.price > 0 ? `<small>${en.price} 积分</small>` : '<small>免费</small>'}</b>
          <p>${esc(en.desc)}</p>
          ${actionBtn('entrance', en)}
        </div>
      </div>`).join('');
    const wallUrl = data.wallpaper ? apiUrl(data.wallpaper) : '';
    root.innerHTML = `<div class="dr-shell">
      <section class="dr-hero">
        <div>
          <p class="dr-eyebrow">DRESS UP</p>
          <h2>把昕屿布置成你喜欢的样子</h2>
          <p>换主题、头像框和聊天气泡，所有装扮都跟着账号走，换设备也会自动同步。</p>
        </div>
        <div class="dr-balance"><span>我的积分</span><b>${data.points}</b><em>和好友一起做任务、签到攒积分</em></div>
      </section>
      <section class="dr-section">
        <div class="dr-sec-head"><h3>主题</h3><span>整站配色和壁纸氛围</span></div>
        <div class="dr-grid dr-grid-theme">${themeCards}</div>
      </section>
      <section class="dr-section">
        <div class="dr-sec-head"><h3>自定义壁纸</h3><span>上传一张自己的聊天背景，所有设备同步</span></div>
        <div class="dr-wall-card">
          <div class="dr-wall-prev ${wallUrl ? 'has-wall' : ''}" id="drWallPrev" style="${wallUrl ? `background-image:url('${esc(wallUrl)}')` : ''}">
            ${wallUrl ? '' : '<span>当前使用主题自带壁纸</span>'}
          </div>
          <div class="dr-wall-main">
            <b>${wallUrl ? '正在使用自定义壁纸' : '还没有自定义壁纸'}</b>
            <p>支持 JPG / PNG / WebP，上传后会自动压缩，只对自己的账号生效；想换回主题壁纸随时可以恢复。</p>
            <div class="dr-wall-actions">
              <button type="button" class="dr-btn dr-btn-primary" data-wallpick ${wallBusy ? 'disabled' : ''}>${wallBusy ? '上传中…' : (wallUrl ? '更换壁纸' : '上传壁纸')}</button>
              ${wallUrl ? '<button type="button" class="dr-btn dr-btn-ghost" data-wallclear>恢复主题壁纸</button>' : ''}
            </div>
            <input type="file" id="drWallInput" accept="image/jpeg,image/png,image/webp" hidden>
          </div>
        </div>
      </section>
      <section class="dr-section">
        <div class="dr-sec-head"><h3>头像框</h3><span>戴在头像外圈的小装饰</span></div>
        <div class="dr-grid">${frameCards}</div>
      </section>
      <section class="dr-section">
        <div class="dr-sec-head"><h3>聊天气泡</h3><span>换一种气泡形状和质感</span></div>
        <div class="dr-grid">${bubbleCards}</div>
      </section>
      <section class="dr-section">
        <div class="dr-sec-head"><h3>进场特效</h3><span>你发消息时，头像和名字旁的小动画</span></div>
        <div class="dr-grid">${entranceCards}</div>
      </section>
    </div>`;
  }

  async function act(url, body, btn, okMsg) {
    if (busy) return; busy = true; if (btn) btn.disabled = true;
    try {
      const d = await api(url, { method: 'POST', body });
      data = d;
      applyToApp(d);
      render();
      notify((d.result && d.result.bought ? '兑换成功：' : '已切换：') + (d.result ? d.result.name : okMsg || ''));
    } catch (e) { notify(e.message || '操作失败'); }
    finally { busy = false; }
  }

  function compressWallpaper(file) {
    return new Promise((resolve, reject) => {
      if (!file || !(file.type || '').startsWith('image/')) { reject(new Error('请选择一张图片')); return; }
      const img = new Image(); const u = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(u);
        const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        if (!w || !h) { reject(new Error('图片读取失败，换一张试试')); return; }
        const maxSide = 1440; const scale = Math.min(1, maxSide / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = ch;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch); ctx.drawImage(img, 0, 0, cw, ch);
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('壁纸处理失败，换一张试试')), 'image/jpeg', 0.84);
      };
      img.onerror = () => { URL.revokeObjectURL(u); reject(new Error('图片读取失败，换一张试试')); };
      img.src = u;
    });
  }
  async function uploadWallpaper(file) {
    if (wallBusy) return;
    wallBusy = true; render();
    try {
      const blob = await compressWallpaper(file);
      const headers = { 'Content-Type': 'image/jpeg' };
      if (IS_WEB) headers['X-Requested-With'] = 'liaohuier-web';
      const token = store.get('lh_token'); if (token) headers.Authorization = 'Bearer ' + token;
      const res = await fetch(apiUrl('/api/upload'), { method: 'POST', headers, body: blob, cache: 'no-store', credentials: IS_WEB ? 'same-origin' : 'omit' });
      let up = null; try { up = await res.json(); } catch {}
      if (!res.ok || !up || up.ok === false) throw new Error((up && (up.msg || up.error)) || ('上传失败 ' + res.status));
      const d = await api('/api/dress/wallpaper', { method: 'POST', body: { mediaId: up.mediaId } });
      data = d; applyToApp(d); render(); notify('自定义壁纸已生效');
    } catch (e) { notify(e.message || '壁纸上传失败'); }
    finally { wallBusy = false; if (active) render(); }
  }
  root.addEventListener('click', (e) => {
    const wp = e.target.closest('[data-wallpick]');
    if (wp) { const inp = root.querySelector('#drWallInput'); if (inp) inp.click(); return; }
    const wc = e.target.closest('[data-wallclear]');
    if (wc) { act('/api/dress/wallpaper', { mediaId: '' }, wc, '已恢复主题壁纸'); return; }
    const eq = e.target.closest('[data-equip]');
    if (eq) { act('/api/dress/equip', { type: eq.dataset.equip, id: eq.dataset.id }, eq, '已切换'); return; }
    const buy = e.target.closest('[data-buy]');
    if (buy) { act('/api/dress/buy', { type: buy.dataset.buy, id: buy.dataset.id }, buy, '兑换成功'); }
  });

  root.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'drWallInput') {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) uploadWallpaper(f);
    }
  });
  function init() { if (started) return; started = true; load(false); }
  window.xyDressOpen = function () { active = true; if (!started) init(); else load(true); };
  window.xyDressBlur = function () { active = false; };
  window.xyDressUpdate = function (payload) {
    if (payload && payload.themes) { data = payload; applyToApp(data); if (active) render(); }
    else if (active) load(true);
  };
})();
