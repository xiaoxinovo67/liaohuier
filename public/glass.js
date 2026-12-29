/* ============================================================
   聊会儿 · Liquid Glass 引擎
   ------------------------------------------------------------
   改自 liquid-glass-craft（GaoYangHeng，MIT）。
   它做的事只有两件：

   ① 折射：给每个 .glass 元素按它的真实尺寸生成一张「位移图」
      （圆角矩形 SDF → 边缘剖面 → 斯涅尔定律 → RGB 编码位移矢量），
      再通过 SVG <filter> + backdrop-filter 让浏览器把玻璃背后的
      真实像素按这张图重新采样 —— 所以背景在玻璃边缘会被「掰弯」，
      不是被糊掉。

   ② 指针高光：光跟着鼠标走，按像素算亮度（高斯衰减 × 菲涅尔边缘增益），
      再套同一张位移图，光走到边缘会被一起掰弯。

   和原版的差别：每个元素可以用 data-* 单独调参数（data-edge / data-mag …），
   没写的就落回 <html> 上的全局值。这样侧栏（大）和输入框（小）可以
   各自用最合适的「边缘弯折强度」。
   ============================================================ */
(() => {
  'use strict';

  // 手机端跳过逐像素 SVG 折射/高光引擎，避免滚动和打字时掉帧
  try {
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const narrow = window.matchMedia && window.matchMedia('(max-width: 900px)').matches;
    const save = navigator.connection && navigator.connection.saveData;
    if (coarse || narrow || save) { document.documentElement.classList.add('no-glassfx'); return; }
  } catch {}

  const ROOT = document.documentElement.dataset;
  const IOR = 1.52;

  const DEFAULTS = {
    edge: 52, mag: 8, thick: 0.32, thickmax: 22,
    blur: 2.2, sat: 1.32, lift: 1.04, lift0: 0.008, spec: 1,
    gnear: 0.18, gfar: 0, gshift: 0.62, gstretch: 1.16, glag: 0.20, ggainpx: 118
  };
  const KEYS = Object.keys(DEFAULTS);

  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  function paramsFor(node) {
    const d = node.dataset;
    const p = {};
    for (const k of KEYS) {
      const a = d[k];
      if (a !== undefined && a !== '') { p[k] = +a; continue; }
      const b = ROOT[k];
      if (b !== undefined && b !== '') { p[k] = +b; continue; }
      p[k] = DEFAULTS[k];
    }
    return p;
  }

  function sdRoundBox(px, py, bx, by, r) {
    const qx = Math.abs(px) - bx + r;
    const qy = Math.abs(py) - by + r;
    return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
  }

  /* ---------- ① 位移场 ---------- */
  function field(w, h, radius, p) {
    const bx = w * 0.5;
    const by = h * 0.5;
    const rr = Math.min(radius, bx, by);
    const thick = Math.max(9, Math.min(Math.min(bx, by) * p.thick, p.thickmax));

    const dxs = new Float32Array(w * h);
    const dys = new Float32Array(w * h);
    const spec = new Float32Array(w * h);

    const Lx = -0.78, Ly = -0.62;
    const Fx = 0.12, Fy = 0.99;

    let maxAbs = 0;

    for (let y = 0; y < h; y++) {
      const py = y + 0.5 - by;
      for (let x = 0; x < w; x++) {
        const px = x + 0.5 - bx;
        const ins = -sdRoundBox(px, py, bx, by, rr);
        const i = y * w + x;

        if (ins < -2) continue;

        let dx = (px / bx) * p.mag;
        let dy = (py / by) * p.mag;

        if (ins < thick) {
          const e = 0.75;
          const gx = sdRoundBox(px + e, py, bx, by, rr) - sdRoundBox(px - e, py, bx, by, rr);
          const gy = sdRoundBox(px, py + e, bx, by, rr) - sdRoundBox(px, py - e, bx, by, rr);
          const len = Math.hypot(gx, gy) || 1;

          const k = clamp01(1 - Math.max(ins, 0) / thick);
          const thI = Math.asin(clamp01(k * k));
          const thT = Math.asin(Math.min(1, Math.sin(thI) / IOR));
          const amp = Math.tan(thI - thT) * p.edge;

          dx -= (gx / len) * amp;
          dy -= (gy / len) * amp;

          const nx = gx / len;
          const ny = gy / len;
          const d1 = nx * Lx + ny * Ly;
          const d2 = nx * Fx + ny * Fy;
          const t = ins / thick;
          const w0 = Math.exp(-Math.pow((t - 0.17) / 0.34, 2));
          const rim = clamp01((ins - 1.0) / 3.0);
          const s1 = Math.pow(Math.max(0, d1), 3.6) * 0.28;
          const s2 = Math.pow(Math.max(0, d2), 5.5) * 0.08;
          spec[i] = clamp01((s1 + s2) * w0 * rim) * p.spec;
        }

        dxs[i] = dx;
        dys[i] = dy;
        const m = Math.max(Math.abs(dx), Math.abs(dy));
        if (m > maxAbs) maxAbs = m;
      }
    }
    return { dxs, dys, spec, maxAbs };
  }

  function buildMap(w, h, radius, p) {
    const { dxs, dys, spec, maxAbs } = field(w, h, radius, p);
    const scale = Math.max(8, Math.ceil(maxAbs * 2 * 1.06));

    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(w, h);
    const data = img.data;

    const sv = document.createElement('canvas');
    sv.width = w; sv.height = h;
    const sctx = sv.getContext('2d');
    const simg = sctx.createImageData(w, h);
    const sdata = simg.data;

    for (let i = 0, n = w * h; i < n; i++) {
      const o = i * 4;
      data[o] = 128 + (dxs[i] / scale) * 255;
      data[o + 1] = 128 + (dys[i] / scale) * 255;
      data[o + 2] = 0;
      data[o + 3] = 255;

      const s = Math.round(spec[i] * 255);
      sdata[o] = s; sdata[o + 1] = s; sdata[o + 2] = s; sdata[o + 3] = 255;
    }

    ctx.putImageData(img, 0, 0);
    sctx.putImageData(simg, 0, 0);
    return { url: cv.toDataURL('image/png'), specUrl: sv.toDataURL('image/png'), scale };
  }

  const NS = 'http://www.w3.org/2000/svg';
  const defs = document.createElementNS(NS, 'svg');
  defs.setAttribute('width', '0');
  defs.setAttribute('height', '0');
  defs.setAttribute('aria-hidden', 'true');
  defs.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  document.body.appendChild(defs);

  const mk = (name, attrs, parent) => {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };

  /* ---------- ② 指针高光 ---------- */
  function buildGlareField(w, h, radius, p, S) {
    const gw = Math.max(6, Math.round(w / S));
    const gh = Math.max(6, Math.round(h / S));
    const bx = w * 0.5;
    const by = h * 0.5;
    const rr = Math.min(radius, bx, by);
    const thick = Math.max(9, Math.min(Math.min(bx, by) * p.thick, p.thickmax));
    const band = Math.max(18, thick * 2.4);

    const E = new Float32Array(gw * gh);
    for (let y = 0; y < gh; y++) {
      const py = (y + 0.5) * S - by;
      for (let x = 0; x < gw; x++) {
        const px = (x + 0.5) * S - bx;
        const ins = -sdRoundBox(px, py, bx, by, rr);
        const t = clamp01(1 - ins / band);
        E[y * gw + x] = t * t;
      }
    }
    return { gw, gh, E };
  }

  function setupGlare(node, w, h, radius, p) {
    const host = node.querySelector('.glare');
    if (!host) return null;

    let cv = host.querySelector('canvas');
    if (!cv) {
      cv = document.createElement('canvas');
      cv.className = 'glare-cv';
      host.appendChild(cv);
    }

    const S = Math.min(w, h) < 90 ? 1 : 2;
    const f = buildGlareField(w, h, radius, p, S);

    cv.width = f.gw;
    cv.height = f.gh;

    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(f.gw, f.gh);
    const d = img.data;
    for (let i = 0, n = f.gw * f.gh; i < n; i++) {
      const o = i * 4;
      d[o] = 255; d[o + 1] = 251; d[o + 2] = 243; d[o + 3] = 0;
    }

    return {
      cv, ctx, img,
      gw: f.gw, gh: f.gh, S, w, h, E: f.E, p,
      acc: new Float32Array(f.gw * f.gh),
      sigma: Math.min(46, Math.max(18, Math.min(w, h) * 0.30)),
      mx: null, my: null, tx: null, ty: null
    };
  }

  function paintGlare(g) {
    const { ctx, img, gw, gh, S, E, w, h, acc, p } = g;
    const d = img.data;
    acc.fill(0);

    if (g.mx !== null) {
      const cx = w * 0.5, cy = h * 0.5;

      let vx = cx - g.mx, vy = cy - g.my;
      const vl = Math.hypot(vx, vy) || 1;
      vx /= vl; vy /= vl;

      const fx = cx + (cx - g.mx) * p.gshift;
      const fy = cy + (cy - g.my) * p.gshift;

      const sN = g.sigma * 0.9;
      const sF = g.sigma;
      const invN = 1 / (2 * sN * sN);
      const invF = 1 / (2 * sF * sF);
      const st = p.gstretch;
      const st2 = st * st;
      const useFar = p.gfar > 0.001;

      const nx0 = g.mx - cx;
      const ny0 = g.my - cy;
      const fxo = fx - cx;
      const fyo = fy - cy;

      for (let y = 0; y < gh; y++) {
        const py = (y + 0.5) * S - cy;
        for (let x = 0; x < gw; x++) {
          const px = (x + 0.5) * S - cx;
          const i = y * gw + x;
          const e = E[i];

          const dx0 = px - nx0;
          const dy0 = py - ny0;
          const near = Math.exp(-(dx0 * dx0 + dy0 * dy0) * invN) * p.gnear * (0.72 + 0.45 * e);

          let far = 0;
          if (useFar) {
            const dx1 = px - fxo;
            const dy1 = py - fyo;
            const along = dx1 * vx + dy1 * vy;
            const across = -dx1 * vy + dy1 * vx;
            const q = (along * along) / st2 + across * across;
            far = Math.exp(-q * invF) * p.gfar * (0.62 + 0.26 * e);
          }
          acc[i] = near + far;
        }
      }
    }

    for (let i = 0, n = gw * gh; i < n; i++) {
      const a = acc[i] * p.ggainpx;
      d[i * 4 + 3] = a > 255 ? 255 : a;
    }
    ctx.putImageData(img, 0, 0);
  }

  let gRaf = 0;
  const gNodes = [];

  function syncGlareList() {
    gNodes.length = 0;
    for (const n of nodes) if (n.__glare) gNodes.push(n.__glare);
  }

  function tickGlare() {
    gRaf = 0;
    let moving = false;
    for (let i = 0; i < gNodes.length; i++) {
      const g = gNodes[i];
      if (!g || g.tx === null) continue;
      if (g.mx === null) { g.mx = g.tx; g.my = g.ty; }

      const dx = g.tx - g.mx;
      const dy = g.ty - g.my;
      if (Math.abs(dx) > 0.35 || Math.abs(dy) > 0.35) {
        g.mx += dx * g.p.glag;
        g.my += dy * g.p.glag;
        moving = true;
      } else {
        g.mx = g.tx; g.my = g.ty;
      }
      paintGlare(g);
    }
    if (moving) gRaf = requestAnimationFrame(tickGlare);
  }

  function queueGlare() {
    if (!gRaf) gRaf = requestAnimationFrame(tickGlare);
  }

  function onMove(e) {
    const node = e.currentTarget;
    const g = node.__glare;
    if (!g) return;
    const r = node.getBoundingClientRect();
    g.tx = e.clientX - r.left;
    g.ty = e.clientY - r.top;
    queueGlare();
  }

  /* ---------- 主流程 ---------- */
  const cache = new WeakMap();
  let seq = 0;
  let nodes = [];

  function applyTo(node) {
    if (node.dataset.glass === 'off') return;
    const w = Math.round(node.offsetWidth);
    const h = Math.round(node.offsetHeight);
    if (w < 8 || h < 8) return;

    // 没有 .glare 的玻璃，自动补一层高光宿主
    if (node.dataset.glare !== 'off' && !node.querySelector('.glare')) {
      const g = document.createElement('div');
      g.className = 'glare';
      g.setAttribute('aria-hidden', 'true');
      node.prepend(g);
    }

    const radius = parseFloat(getComputedStyle(node).borderTopLeftRadius) || 999;
    const p = paramsFor(node);
    const sig = w + '|' + h + '|' + radius + '|' + KEYS.map((k) => p[k]).join(',');

    const prev = cache.get(node);
    if (prev && prev.sig === sig) return;

    const { url, specUrl, scale } = buildMap(w, h, radius, p);
    const id = 'lgv' + seq++;
    const gid = 'lgg' + seq++;

    const filter = mk('filter', {
      id, x: '-10%', y: '-10%', width: '120%', height: '120%',
      filterUnits: 'objectBoundingBox', primitiveUnits: 'userSpaceOnUse',
      'color-interpolation-filters': 'sRGB'
    });
    mk('feImage', { href: url, x: '0', y: '0', width: String(w), height: String(h), preserveAspectRatio: 'none', result: 'map' }, filter);
    mk('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: String(scale), xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' }, filter);
    mk('feGaussianBlur', { in: 'bent', stdDeviation: String(p.blur), result: 'soft' }, filter);
    mk('feColorMatrix', { in: 'soft', type: 'saturate', values: String(p.sat) }, filter);
    const ft = mk('feComponentTransfer', { in: 'sat', result: 'tone' }, filter);
    for (const c of ['R', 'G', 'B']) {
      mk('feFunc' + c, { type: 'linear', slope: String(p.lift), intercept: String(p.lift0) }, ft);
    }

    if (p.spec > 0) {
      mk('feImage', { href: specUrl, x: '0', y: '0', width: String(w), height: String(h), preserveAspectRatio: 'none', result: 'spec' }, filter);
      mk('feBlend', { in: 'tone', in2: 'spec', mode: 'screen' }, filter);
    }

    if (prev && prev.filter) prev.filter.remove();
    if (prev && prev.gfilter) prev.gfilter.remove();
    defs.appendChild(filter);

    const gfilter = mk('filter', {
      id: gid, x: '0', y: '0', width: '100%', height: '100%',
      filterUnits: 'objectBoundingBox', primitiveUnits: 'userSpaceOnUse',
      'color-interpolation-filters': 'sRGB'
    });
    mk('feImage', { href: url, x: '0', y: '0', width: String(w), height: String(h), preserveAspectRatio: 'none', result: 'gmap' }, gfilter);
    mk('feDisplacementMap', { in: 'SourceGraphic', in2: 'gmap', scale: String(scale), xChannelSelector: 'R', yChannelSelector: 'G', result: 'gbent' }, gfilter);
    mk('feGaussianBlur', { in: 'gbent', stdDeviation: '0.6' }, gfilter);
    defs.appendChild(gfilter);

    const glareHost = node.querySelector('.glare');
    if (glareHost) glareHost.style.filter = `url(#${gid})`;

    const css = `url(#${id})`;
    node.style.backdropFilter = css;
    node.style.webkitBackdropFilter = css;

    node.__glare = setupGlare(node, w, h, radius, p);
    syncGlareList();

    cache.set(node, { sig, filter, gfilter });
  }

  if (!(window.CSS && CSS.supports && CSS.supports('backdrop-filter', 'url(#a)'))) {
    document.documentElement.classList.add('no-glassfx');
  }

  function bindNode(n) {
    if (n.__boundGlass) return;
    n.__boundGlass = true;
    n.addEventListener('pointermove', onMove, { passive: true });
    n.addEventListener('pointerenter', onMove, { passive: true });
  }

  function refresh() {
    nodes.forEach((n) => { if (n.offsetWidth >= 8) applyTo(n); });
  }

  const ro = new ResizeObserver((list) => {
    for (const e of list) if (e.target.offsetWidth >= 8) applyTo(e.target);
  });

  function scan() {
    nodes = [...document.querySelectorAll('.glass')];
    nodes.forEach((n) => { bindNode(n); ro.observe(n); });
    refresh();
  }

  scan();
  window.addEventListener('resize', () => requestAnimationFrame(refresh));
  window.addEventListener('load', refresh);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refresh);

  window.__glass = {
    refresh,
    scan,
    glare(node) { return node.__glare; }
  };
})();