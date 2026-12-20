/* 昕屿 · 积分中心（每日签到 / 每日任务 / 积分商城）前端 */
(() => {
  'use strict';
  const root = document.getElementById('xyPoints');
  if (!root) return;

  const API_BASE = String(window.LH_API_BASE || '').replace(/\/+$/, '');
  const IS_WEB = /^https?:$/.test(location.protocol);
  const store = { get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } } };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const apiUrl = (p) => API_BASE + p;

  let data = null, active = false, started = false, busy = false;

  function notify(msg) {
    let box = document.getElementById('ptToastBox');
    if (!box) { box = document.createElement('div'); box.id = 'ptToastBox'; box.className = 'pt-toast-box'; document.body.appendChild(box); }
    const el = document.createElement('div'); el.className = 'pt-toast'; el.textContent = msg; box.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-show'));
    setTimeout(() => { el.classList.remove('is-show'); setTimeout(() => el.remove(), 240); }, 2200);
  }

  async function api(path, opts = {}) {
    const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    if (IS_WEB) headers['X-Requested-With'] = 'liaohuier-web';
    const savedToken = store.get('lh_token'); if (savedToken) headers.Authorization = 'Bearer ' + savedToken;
    const init = { method: opts.method || 'GET', headers, credentials: IS_WEB ? 'same-origin' : 'omit', cache: 'no-store' };
    if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    const res = await fetch(apiUrl(path), init);
    let out = null; try { out = await res.json(); } catch {}
    if (!res.ok || !out || out.ok === false) {
      const err = new Error((out && (out.msg || out.error)) || ('请求失败 ' + res.status)); err.status = res.status; err.data = out; throw err;
    }
    return out;
  }

  function refreshBadge() {
    if (!data) return;
    const side = document.getElementById('pointsNavBadge');
    if (side) side.textContent = data.points + ' 分';
    const pp = document.getElementById('profilePoints');
    if (pp) pp.textContent = data.points + ' 积分';
    const pt = document.getElementById('profileTitleBadge');
    if (pt) { pt.textContent = data.title || ''; pt.hidden = !data.title; }
    const mt = document.getElementById('meTitle');
    if (mt) { mt.textContent = data.title || ''; mt.hidden = !data.title; }
  }

  function skeleton() {
    if (data) { render(); return; }
    root.innerHTML = '<div class="pt-loading">积分中心加载中…</div>';
  }

  async function load(silent) {
    if (!silent && !data) skeleton();
    try {
      data = await api('/api/points/summary');
      render(); refreshBadge();
    } catch (e) {
      if (!silent) root.innerHTML = '<div class="pt-loading">' + esc(e.message || '加载失败') + '</div>';
    }
  }

  function render() {
    if (!data) { skeleton(); return; }
    const c = data.checkin || { week: [], streak: 0, totalDays: 0 };
    const nextReward = (() => {
      const s = (c.streak || 0) + 1;
      return 10 + (s % 7 === 0 ? 20 : (s % 3 === 0 ? 5 : 0));
    })();
    const days = (c.week || []).map((d) => `
      <div class="pt-day ${d.checked ? 'is-on' : ''} ${d.today ? 'is-today' : ''}">
        <span>${esc(d.label)}</span><b>${esc(d.day)}</b><i>${d.checked ? '✓' : ''}</i>
      </div>`).join('');
    const tasks = (data.tasks || []).map((t) => {
      const pct = Math.min(100, Math.round((t.progress / t.goal) * 100));
      let btn;
      if (t.claimed) btn = '<button type="button" class="pt-btn pt-btn-ghost" disabled>已领取</button>';
      else if (t.canClaim) btn = `<button type="button" class="pt-btn pt-btn-primary" data-claim="${esc(t.id)}">领取 +${t.reward}</button>`;
      else btn = `<button type="button" class="pt-btn pt-btn-ghost" disabled>${t.progress}/${t.goal} ${esc(t.unit)}</button>`;
      return `<div class="pt-task ${t.canClaim ? 'is-ready' : ''}">
        <div class="pt-task-top"><b>${esc(t.title)}</b><span>+${t.reward} 积分</span></div>
        <p>${esc(t.desc)}</p>
        <div class="pt-task-foot">
          <div class="pt-bar"><i style="width:${pct}%"></i></div>
          <em>${t.progress}/${t.goal}</em>
          ${btn}
        </div>
      </div>`;
    }).join('');
    const shop = (data.shop || []).map((it) => {
      let action;
      if (it.type === 'title') {
        if (it.owned > 0) {
          action = it.equipped
            ? `<button type="button" class="pt-btn pt-btn-ghost" data-equip="">摘下称号</button>`
            : `<button type="button" class="pt-btn pt-btn-primary" data-equip="${esc(it.id)}">佩戴称号</button>`;
        } else {
          action = `<button type="button" class="pt-btn ${it.canBuy ? 'pt-btn-primary' : 'pt-btn-ghost'}" data-buy="${esc(it.id)}" ${it.canBuy ? '' : 'disabled'}>兑换 ${it.price} 积分</button>`;
        }
      } else {
        action = `<button type="button" class="pt-btn ${it.canBuy ? 'pt-btn-primary' : 'pt-btn-ghost'}" data-buy="${esc(it.id)}" ${it.canBuy ? '' : 'disabled'}>兑换 ${it.price} 积分</button>`;
      }
      const ownLine = it.type === 'title'
        ? (it.owned > 0 ? `<span class="pt-owned">已拥有${it.equipped ? ' · 佩戴中' : ''}</span>` : '')
        : `<span class="pt-owned">背包 ${it.owned || 0} 个</span>`;
      return `<div class="pt-shop-item">
        <span class="pt-shop-icon">${esc(it.icon)}</span>
        <div class="pt-shop-main"><b>${esc(it.name)}</b><p>${esc(it.desc)}</p>${ownLine}</div>
        ${action}
      </div>`;
    }).join('');
    root.innerHTML = `<div class="pt-shell">
      <section class="pt-hero">
        <div class="pt-balance">
          <span class="pt-coin">✦</span>
          <div><p>我的积分</p><b id="ptPoints">${data.points}</b></div>
          <span class="pt-title-chip ${data.title ? '' : 'is-empty'}">${data.title ? esc(data.title) : '还没有佩戴称号'}</span>
        </div>
        <div class="pt-checkin">
          <div class="pt-checkin-head">
            <div>
              <h2>每日签到</h2>
              <p>已连续签到 <b>${c.streak}</b> 天 · 累计 <b>${c.totalDays}</b> 天</p>
              <em>每天 +10 积分，连续第 3 天额外 +5，第 7 天额外 +20</em>
            </div>
            ${c.checkedToday
              ? '<button type="button" class="pt-btn pt-btn-ghost pt-checkin-btn" disabled>今日已签到 ✓</button>'
              : `<button type="button" class="pt-btn pt-btn-primary pt-checkin-btn" data-checkin>立即签到 +${nextReward}</button>`}
          </div>
          <div class="pt-week">${days}</div>
        </div>
      </section>
      <div class="pt-grid">
        <section class="pt-card">
          <div class="pt-card-head"><h3>今日任务</h3><span>每天 0 点刷新</span></div>
          <div class="pt-tasks">${tasks}</div>
        </section>
        <section class="pt-card">
          <div class="pt-card-head"><h3>积分商城</h3><span>攒积分换道具和称号</span></div>
          <div class="pt-shop">${shop}</div>
        </section>
      </div>
      <p class="pt-tips">积分和道具都跟着账号走；签到、任务、兑换记录会实时同步到你的所有设备。</p>
    </div>`;
  }

  async function act(fn, btn) {
    if (busy) return;
    busy = true;
    if (btn) btn.disabled = true;
    try { await fn(); }
    catch (e) {
      notify(e.message || '操作失败');
      if (e.data && e.data.summary) { data = e.data.summary; render(); refreshBadge(); }
    }
    finally { busy = false; }
  }

  root.addEventListener('click', (e) => {
    const checkBtn = e.target.closest('[data-checkin]');
    if (checkBtn) {
      act(async () => {
        const d = await api('/api/points/checkin', { method: 'POST' });
        const r = d.result || {};
        data = d; render(); refreshBadge();
        let msg = '签到成功，积分 +' + r.reward;
        if (r.doubled) msg += '（双倍卡生效）';
        if (r.shieldUsed) msg += ' · 保护卡接上了连续签到';
        if (r.bonus) msg += ' · 连续奖励 +' + r.bonus;
        notify(msg);
      }, checkBtn);
      return;
    }
    const claimBtn = e.target.closest('[data-claim]');
    if (claimBtn) {
      act(async () => {
        const d = await api('/api/points/tasks/' + encodeURIComponent(claimBtn.dataset.claim) + '/claim', { method: 'POST' });
        data = d; render(); refreshBadge();
        notify('任务奖励已领取，积分 +' + (d.result ? d.result.reward : 0));
      }, claimBtn);
      return;
    }
    const buyBtn = e.target.closest('[data-buy]');
    if (buyBtn) {
      act(async () => {
        const d = await api('/api/points/shop/' + encodeURIComponent(buyBtn.dataset.buy) + '/buy', { method: 'POST' });
        data = d; render(); refreshBadge();
        notify('兑换成功：' + (d.result ? d.result.name : '') + '，剩余 ' + d.points + ' 积分');
      }, buyBtn);
      return;
    }
    const equipBtn = e.target.closest('[data-equip]');
    if (equipBtn) {
      act(async () => {
        const id = equipBtn.dataset.equip || '';
        const d = await api('/api/points/title', { method: 'POST', body: { itemId: id } });
        data = d; render(); refreshBadge();
        notify(id ? '已佩戴称号：' + (d.title || '') : '已摘下称号');
      }, equipBtn);
    }
  });

  function init() {
    if (started) return; started = true;
    load(false);
  }
  window.xyPointsOpen = function () { active = true; if (!started) init(); else if (active) load(true); };
  window.xyPointsBlur = function () { active = false; };
  window.xyPointsUpdate = function (payload) {
    if (payload && payload.summary) {
      data = payload.summary;
      if (active) render();
      refreshBadge();
      if (payload.completedTask && !payload.result) notify('任务完成：' + payload.completedTask.title + '，可以领取 ' + payload.completedTask.reward + ' 积分啦');
    } else if (active) load(true);
  };
})();
