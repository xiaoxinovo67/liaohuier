/* ===== 昕屿 v4.1.0（V4-4）3D 小岛：每个人一块地（我的小屋 + AI 伴侣 + 3 位好友 + 3 块空地）+ 岛心大广场（灯塔 / 许愿树 / 公告牌 / 邮筒）=====
   按需加载：点「🏝️ 我的小岛」才注入 island3d.css + vendor/three.min.js + 本文件；首屏零负担。
   纯本机：不 fetch、不新增接口；只读取 xyApp.state 里已有的 me / ais / friends 来摆小屋；退出即停 rAF 省电。 */
(function () {
  'use strict';
  var root = document.getElementById('island3dRoot');
  if (!root) return;
  var A = window.xyApp || {};
  var W = window.innerWidth, H = window.innerHeight;
  var EVD_WH = 0;

  function reduced() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) || document.documentElement.hasAttribute('data-fx-off'); } catch (e) { return false; }
  }
  function lowEndDevice() {
    try {
      var hc = navigator.hardwareConcurrency || 8, dm = navigator.deviceMemory || 4;
      return hc <= 4 || dm <= 2;
    } catch (e) { return false; }
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function shortName(s, n) { var a = Array.from ? Array.from(String(s == null ? '' : s).trim()) : String(s == null ? '' : s).trim().split(''); return a.length <= n ? a.join('') : a.slice(0, n).join('') + '…'; }
  function autoMoodKey(d) { var h = (d || new Date()).getHours(); if (h >= 6 && h < 17) return 'day'; if (h >= 17 && h < 19) return 'dusk'; return 'night'; }

  var mounted = false, isOpenFlag = false, running = false, rafId = 0, frameNo = 0;
  var renderer = null, scene = null, camera = null, canvasEl = null, labelsEl = null, cardEl = null, spotsEl = null, subEl = null, weatherEl = null, toastEl = null, modesEl = null;
  var skyMat = null, hemi = null, sun = null, moonLight = null, sunMesh = null, moonMesh = null, starMat = null, seaGeo = null, seaMat = null, seaBase = null;
  var island = null, beam = null, beamMat = null, lampMat = null, wishDots = [], clouds = [], fireworks = [];
  var housesByKey = {}, labels = [], pickables = [], plotInfos = [], spotsDef = {}, worldSig = '';
  var currentSpot = 'plaza', mood = 'day', moodAuto = true, toastT = 0, staticDirty = true;
  var cam = { az: -0.22, pol: 1.30, dist: 34.0, tx: 0, ty: 3.5, tz: 0.3 };
  var GOALS = {
    me:     { az: -0.28, pol: 1.04, dist: 21, tx: 0, ty: 3.2, tz: 2.6 },
    ai:     { az: -0.70, pol: 1.04, dist: 20, tx: -2.3, ty: 3.2, tz: 1.8 },
    friend: { az: 0.55,  pol: 1.04, dist: 20, tx: 2.2, ty: 3.2, tz: 1.8 },
    plaza:  { az: -0.12, pol: 1.02, dist: 27, tx: 0, ty: 3.6, tz: 0 },
    tree:   { az: 0.5,   pol: 1.03, dist: 20, tx: 1.4, ty: 3.6, tz: -1.0 }
  };
  var camAnim = null, tSec = 0, lastTs = 0;

  /* ---------- 读现有数据（零新接口） ---------- */
  var meName = '我', aisList = [], friendsList = [];
  function refreshData() {
    var st = (window.xyApp && window.xyApp.state) || A.state || {};
    meName = (st.me && (st.me.nickname || st.me.username)) || '我';
    aisList = (st.ais || []).filter(function (a) { return a && !a.banned && !a.disabled; });
    friendsList = (st.friends || []).filter(function (f) { return f && f.id; }).slice(0, 3);
  }
  function sigNow() {
    return [meName, aisList[0] ? (aisList[0].id + ':' + (aisList[0].name || '')) : '-', friendsList.map(function (f) { return f.id + ':' + (f.note || f.name || ''); }).join(',')].join('|');
  }

  /* ---------- DOM 骨架（只建一次） ---------- */
  function mountDom() {
    root.innerHTML =
      '<canvas class="i3d-canvas" id="i3dCanvas" aria-label="昕屿 3D 小岛"></canvas>' +
      '<div class="i3d-labels" id="i3dLabels" aria-hidden="true"></div>' +
      '<div class="i3d-hud">' +
        '<div class="i3d-hud-top">' +
          '<div class="i3d-row">' +
            '<div class="i3d-glass i3d-title"><b>🏝️ 昕屿 · 我的小岛</b><span id="i3dSub">岛上风景加载中…</span></div>' +
            '<div class="i3d-top-right">' +
              '<div class="i3d-glass i3d-weather" id="i3dWeather">☀️ 晴 12°</div>' +
              '<button class="i3d-close" id="i3dClose" type="button" aria-label="关闭小岛">×</button>' +
            '</div>' +
          '</div>' +
          '<div class="i3d-modes" id="i3dModes">' +
            '<button class="i3d-mode" type="button" data-mood="day">☀️ 白天</button>' +
            '<button class="i3d-mode" type="button" data-mood="dusk">🌇 黄昏</button>' +
            '<button class="i3d-mode" type="button" data-mood="night">🌙 夜晚</button>' +
            '<button class="i3d-mode is-on" type="button" data-mood="auto">🕒 自动</button>' +
          '</div>' +
        '</div>' +
        '<div class="i3d-bottom">' +
          '<div class="i3d-hint">👆 单指拖动旋转 · 双指缩放 · 点小屋看看</div>' +
          '<div class="i3d-spots" id="i3dSpots"></div>' +
          '<div class="i3d-glass i3d-card" id="i3dCard"></div>' +
        '</div>' +
        '<div class="i3d-toast" id="i3dToast" aria-live="polite"></div>' +
      '</div>';
    canvasEl = root.querySelector('#i3dCanvas');
    labelsEl = root.querySelector('#i3dLabels');
    cardEl = root.querySelector('#i3dCard');
    spotsEl = root.querySelector('#i3dSpots');
    subEl = root.querySelector('#i3dSub');
    weatherEl = root.querySelector('#i3dWeather');
    toastEl = root.querySelector('#i3dToast');
    modesEl = root.querySelector('#i3dModes');
    root.querySelector('#i3dClose').addEventListener('click', function () { close(); });
    modesEl.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.i3d-mode'); if (!b) return;
      var k = b.dataset.mood;
      if (k === 'auto') { moodAuto = true; setMood(autoMoodKey(), true); toast3d('🕒 跟着真实时间走：' + moodWord(autoMoodKey())); }
      else { moodAuto = false; setMood(k, true); toast3d(moodWord(k)); }
    });
    spotsEl.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.i3d-spot'); if (!b) return;
      openSpot(b.dataset.spot, true);
    });
    cardEl.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-i3d-act]'); if (!b) return;
      runAct(b.dataset.i3dAct, currentSpot);
    });
    bindPointer();
  }

  /* ---------- three.js 场景（只建一次） ---------- */
  function initScene() {
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: !lowEndDevice(), alpha: false, powerPreference: 'high-performance' });
    } catch (e) { renderer = null; }
    if (!renderer) {
      root.innerHTML = '<div class="i3d-fallback"><b>这个设备暂时看不到 3D 小岛</b><span>可能是手机没开 WebGL。岛上其他功能都还在～</span><button type="button" id="i3dFallbackClose">返回昕屿</button></div>';
      var fb = root.querySelector('#i3dFallbackClose'); if (fb) fb.addEventListener('click', function () { close(); });
      return false;
    }
    var low = lowEndDevice();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1.5 : 2));
    W = window.innerWidth; H = window.innerHeight;
    renderer.setSize(W, H, false);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(52, W / H, 0.1, 900);

    /* 天空 */
    var skyGeo = new THREE.SphereGeometry(420, 32, 16);
    skyMat = new THREE.ShaderMaterial({
      uniforms: { top: { value: new THREE.Color('#3f9bf0') }, bottom: { value: new THREE.Color('#e8f6ff') }, expo: { value: 0.72 } },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; uniform float expo; varying vec3 vW; void main(){ float h = normalize(vW).y; gl_FragColor = vec4(mix(bottom, top, pow(max(h, 0.0), expo)), 1.0); }',
      side: THREE.BackSide, depthWrite: false
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    hemi = new THREE.HemisphereLight(0xcfeeff, 0x7fbf8f, 0.62); scene.add(hemi);
    sun = new THREE.DirectionalLight(0xfff2cc, 0.95); sun.position.set(14, 22, 10); scene.add(sun);
    moonLight = new THREE.DirectionalLight(0x9db4ff, 0); moonLight.position.set(-12, 16, -8); scene.add(moonLight);

    sunMesh = new THREE.Mesh(new THREE.SphereGeometry(9, 20, 14), new THREE.MeshBasicMaterial({ color: 0xfff4c8, fog: false }));
    sunMesh.position.set(120, 95, -300); scene.add(sunMesh);
    moonMesh = new THREE.Mesh(new THREE.SphereGeometry(6.5, 20, 14), new THREE.MeshBasicMaterial({ color: 0xf2f5ff, fog: false }));
    moonMesh.position.set(-95, 105, -290); moonMesh.visible = false; scene.add(moonMesh);

    /* 星星（低端机少粒子） */
    var starN = low ? 160 : 420;
    var starPos = [];
    for (var i = 0; i < starN; i++) {
      var a = Math.random() * Math.PI * 2, b = Math.acos(1 - Math.random() * 0.85), r = 380;
      starPos.push(r * Math.sin(b) * Math.cos(a), r * Math.cos(b), r * Math.sin(b) * Math.sin(a));
    }
    var starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
    starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
    var stars = new THREE.Points(starGeo, starMat); scene.add(stars);

    /* 海面 */
    var seg = low ? 28 : 44;
    seaGeo = new THREE.PlaneGeometry(420, 420, seg, seg);
    seaGeo.rotateX(-Math.PI / 2);
    seaMat = new THREE.MeshStandardMaterial({ color: 0x2394c9, roughness: 0.32, metalness: 0.18, flatShading: true, transparent: true, opacity: 0.97 });
    var sea = new THREE.Mesh(seaGeo, seaMat); sea.position.y = -0.36; scene.add(sea);
    seaBase = seaGeo.attributes.position.array.slice();

    /* 云 */
    function makeCloud(x, y, z, s) {
      var g = new THREE.Group(); g.position.set(x, y, z); g.scale.setScalar(s || 1); scene.add(g);
      var cm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
      [[0, 0, 0, 1.5], [1.3, 0.15, 0.2, 1.1], [-1.25, 0.05, -0.1, 1.05], [0.5, 0.45, -0.2, 0.95], [-0.5, 0.4, 0.25, 0.9]].forEach(function (c) {
        var m = new THREE.Mesh(new THREE.IcosahedronGeometry(c[3], 0), cm); m.position.set(c[0] * 1.4, c[1] * 1.2, c[2] * 1.4); g.add(m);
      });
      g.userData.mat = cm;
      clouds.push({ g: g, ang: Math.atan2(z, x), rad: Math.sqrt(x * x + z * z), y: y, sp: 0.02 + Math.random() * 0.02 });
      return g;
    }
    makeCloud(-30, 27, -72, 2.0); makeCloud(18, 29, -80, 2.1); makeCloud(28, 27, 55, 1.9); makeCloud(-32, 22, 50, 2.0);

    /* 烟花（夜晚才亮；低端机 2 朵 + 少粒子，静态模式不做） */
    if (low) {
      /* 低端机：只放 2 朵 + 少粒子，热闹还在、手机不卡 */
      [[-4, 15, -16, 0xffd166], [6, 16, -18, 0xff7eb6]].forEach(function (fw) { makeFirework(fw[0], fw[1], fw[2], fw[3], 56); });
    } else {
      [[-5, 15, -16, 0xffd166], [5, 17, -18, 0xff7eb6], [-1, 13, -11, 0x7ee8ff], [9, 12, -6, 0xffa94d]].forEach(function (fw) { makeFirework(fw[0], fw[1], fw[2], fw[3], 110); });
    }
    function makeFirework(x, y, z, color, n) {
      var pts = [];
      for (var i = 0; i < n; i++) {
        var u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, ss = Math.sqrt(1 - u * u), r = 0.9 + Math.random() * 0.9;
        pts.push(Math.cos(th) * ss * r, u * r, Math.sin(th) * ss * r);
      }
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      var m = new THREE.PointsMaterial({ color: color, size: 0.2, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
      var p = new THREE.Points(g, m); p.position.set(x, y, z); scene.add(p);
      fireworks.push({ p: p, phase: Math.random() * 4, speed: 0.55 + Math.random() * 0.3 });
    }
    return true;
  }

  /* ---------- 岛体 + 8 块地 + 广场（可随数据重建） ---------- */
  function M(color, extra) { var o = { color: color, roughness: 0.92, metalness: 0.0, flatShading: true }; if (extra) for (var k in extra) o[k] = extra[k]; return new THREE.MeshStandardMaterial(o); }
  function add(parent, geo, mat, x, y, z) { var m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; }

  function buildWorld() {
    refreshData();
    if (island) { try { scene.remove(island); } catch (e) {} }
    if (labelsEl) labelsEl.innerHTML = '';
    labs_reset();
    island = new THREE.Group(); scene.add(island);
    labels = []; pickables = []; housesByKey = {}; plotInfos = []; wishDots = []; spotsDef = {};
    worldSig = sigNow();

    /* 岛体 */
    add(island, new THREE.CylinderGeometry(8.0, 3.2, 4.8, 11), M(0x8d7362), 0, -2.5, 0);
    add(island, new THREE.CylinderGeometry(8.6, 9.0, 0.5, 12), M(0xead199), 0, 0.28, 0);
    add(island, new THREE.CylinderGeometry(7.3, 8.1, 1.05, 12), M(0x5fc082), 0, 1.32, 0);
    add(island, new THREE.CylinderGeometry(7.45, 7.75, 0.14, 12), M(0x57b579), 0, 1.90, 0);
    var TOP = 1.97;

    function mark(obj, key) { obj.traverse(function (o) { o.userData.pick = key; }); pickables.push(obj); }
    function addLabel(text, cls, x, y, z) {
      var d = document.createElement('div'); d.className = 'i3d-lab ' + (cls || ''); d.textContent = text;
      labelsEl.appendChild(d);
      labels.push({ el: d, x: x, y: y, z: z });
    }

    /* 岛心广场（大地方） */
    add(island, new THREE.CylinderGeometry(2.5, 2.62, 0.24, 28), M(0xf8ead0), 0, TOP - 0.02, 0);
    var plazaRing = add(island, new THREE.TorusGeometry(2.32, 0.09, 8, 40), M(0xf0c98a), 0, TOP + 0.11, 0);
    plazaRing.rotation.x = Math.PI / 2;

    /* 灯塔（全站活动入口） */
    var lh = new THREE.Group(); lh.position.set(0, TOP + 0.1, 0); island.add(lh);
    add(lh, new THREE.CylinderGeometry(0.62, 0.82, 0.4, 12), M(0xe2e8f0), 0, 0.2, 0);
    add(lh, new THREE.CylinderGeometry(0.5, 0.62, 1.5, 12), M(0xf7fafc), 0, 1.15, 0);
    add(lh, new THREE.CylinderGeometry(0.46, 0.5, 0.55, 12), M(0xe4524f), 0, 2.18, 0);
    add(lh, new THREE.CylinderGeometry(0.38, 0.46, 1.1, 12), M(0xf7fafc), 0, 3.0, 0);
    add(lh, new THREE.CylinderGeometry(0.62, 0.62, 0.14, 12), M(0x41566b), 0, 3.6, 0);
    lampMat = new THREE.MeshStandardMaterial({ color: 0xffe9a0, emissive: 0xffc94d, emissiveIntensity: 0.4, roughness: 0.3 });
    add(lh, new THREE.SphereGeometry(0.32, 12, 10), lampMat, 0, 3.94, 0);
    add(lh, new THREE.ConeGeometry(0.5, 0.62, 12), M(0xe4524f), 0, 4.5, 0);
    beamMat = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    beam = new THREE.Group(); beam.position.y = 3.94; lh.add(beam);
    for (var b = 0; b < 2; b++) {
      var cone = new THREE.Mesh(new THREE.ConeGeometry(1.15, 10, 14, 1, true), beamMat);
      cone.rotation.z = Math.PI / 2; cone.position.x = 4.7; cone.rotation.y = b * Math.PI;
      var holder = new THREE.Group(); holder.add(cone); holder.rotation.y = b * Math.PI; beam.add(holder);
    }
    mark(lh, 'lh');

    /* 许愿树（愿望墙入口） */
    var tree = new THREE.Group(); tree.position.set(1.55, TOP + 0.06, -1.15); island.add(tree);
    add(tree, new THREE.CylinderGeometry(0.2, 0.32, 1.5, 8), M(0x8a5a3c), 0, 0.75, 0);
    add(tree, new THREE.IcosahedronGeometry(1.05, 0), M(0x3fa874), 0, 2.35, 0);
    add(tree, new THREE.IcosahedronGeometry(0.72, 0), M(0x4bb983), -0.72, 1.95, 0.25);
    add(tree, new THREE.IcosahedronGeometry(0.62, 0), M(0x37996a), 0.68, 2.05, 0.3);
    for (var w = 0; w < 14; w++) {
      var ang = w * 1.9, rr = 0.45 + (w % 4) * 0.16;
      var wm = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xffb703, emissiveIntensity: 0.6, roughness: 0.3 }));
      wm.position.set(Math.cos(ang) * rr, 1.85 + (w % 5) * 0.28, Math.sin(ang) * rr * 0.8);
      tree.add(wm); wishDots.push(wm);
    }
    mark(tree, 'tree');

    /* 公告牌（动态广场入口）+ 邮筒（来信）+ 长椅 */
    var board = new THREE.Group(); board.position.set(-1.65, TOP + 0.06, -0.95); island.add(board);
    add(board, new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6), M(0x8a5a3c), -0.45, 0.6, 0);
    add(board, new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6), M(0x8a5a3c), 0.45, 0.6, 0);
    add(board, new THREE.BoxGeometry(1.25, 0.8, 0.1), M(0xfff3d6), 0, 1.2, 0);
    var paperCols = [0xffb3c7, 0xa8d8ff, 0xffe08a, 0xb8f0c8];
    for (var p = 0; p < 4; p++) add(board, new THREE.BoxGeometry(0.2, 0.26, 0.04), M(paperCols[p]), -0.38 + p * 0.25, 1.2 + (p % 2 ? -0.12 : 0.1), 0.07);
    mark(board, 'board');

    var box = new THREE.Group(); box.position.set(1.1, TOP + 0.06, 1.75); island.add(box);
    add(box, new THREE.CylinderGeometry(0.17, 0.17, 0.62, 10), M(0xe4524f), 0, 0.42, 0);
    add(box, new THREE.SphereGeometry(0.19, 10, 8), M(0xd5423f), 0, 0.76, 0);
    mark(box, 'mail');

    function bench(x, z, ry) {
      var g = new THREE.Group(); g.position.set(x, TOP + 0.05, z); g.rotation.y = ry; island.add(g);
      add(g, new THREE.BoxGeometry(0.95, 0.09, 0.32), M(0xb87a4b), 0, 0.36, 0);
      add(g, new THREE.BoxGeometry(0.95, 0.3, 0.08), M(0xb87a4b), 0, 0.56, -0.15);
      add(g, new THREE.BoxGeometry(0.08, 0.34, 0.08), M(0x6b4a34), -0.38, 0.17, 0);
      add(g, new THREE.BoxGeometry(0.08, 0.34, 0.08), M(0x6b4a34), 0.38, 0.17, 0);
      return g;
    }
    bench(-1.9, 0.55, 0.9); bench(1.95, 0.55, -0.9);

    /* ---------- 8 块地：我的小屋 + AI 伴侣 + 3 位好友 + 3 块空地 ---------- */
    function makeHouse(opts) {
      var g = new THREE.Group();
      var wall = M(opts.wall || 0xfff2d8), roof = M(opts.roof || 0xe4524f), door = M(0x8a5a3c);
      add(g, new THREE.BoxGeometry(1.15, 0.95, 1.05), wall, 0, 0.55, 0);
      var roofM = add(g, new THREE.ConeGeometry(0.95, 0.78, 4), roof, 0, 1.42, 0); roofM.rotation.y = Math.PI / 4;
      add(g, new THREE.BoxGeometry(0.26, 0.46, 0.04), door, 0, 0.36, 0.54);
      var winMat = new THREE.MeshStandardMaterial({ color: 0xffe9a0, emissive: 0xffc94d, emissiveIntensity: opts.win == null ? 0.25 : opts.win, roughness: 0.4 });
      add(g, new THREE.BoxGeometry(0.2, 0.2, 0.04), winMat, -0.35, 0.72, 0.54);
      add(g, new THREE.BoxGeometry(0.2, 0.2, 0.04), winMat, 0.35, 0.72, 0.54);
      if (opts.chimney) add(g, new THREE.BoxGeometry(0.16, 0.42, 0.16), M(0xb04a45), 0.3, 1.62, -0.22);
      g.userData.winMat = winMat;
      return g;
    }
    var ai0 = aisList[0] || null;
    var f0 = friendsList[0] || null, f1 = friendsList[1] || null, f2 = friendsList[2] || null;
    var PLOTS = [
      { key: 'me', name: '我的小屋', ang: 90, scale: 1.34, roof: 0xff6f9c, wall: 0xfff4f8, me: true, label: '🏠 我的小屋', labCls: 'is-me' },
      ai0 ? { key: 'ai', name: shortName(ai0.name, 6) + '的小屋', ang: 137, scale: 1.12, roof: 0xc77dff, wall: 0xfff5fb, ai: true, aiObj: ai0, label: '💗 ' + shortName(ai0.name || 'ta', 5), labCls: 'is-ai' }
          : { key: 'ai', ang: 137, empty: true, label: '＋ 空地块', labCls: 'is-empty' },
      f0 ? { key: 'f1', name: shortName(f0.note || f0.name, 6) + '的小屋', ang: 43, scale: 1.0, roof: 0x4ab3f0, wall: 0xf4fbff, friend: f0, label: '🏠 ' + shortName(f0.note || f0.name || '好友', 5), labCls: '' }
         : { key: 'f1', ang: 43, empty: true, label: '＋ 空地块', labCls: 'is-empty' },
      f1 ? { key: 'f2', name: shortName(f1.note || f1.name, 6) + '的小屋', ang: 180, scale: 0.98, roof: 0xffa64d, wall: 0xfff8ec, friend: f1, label: '🏠 ' + shortName(f1.note || f1.name || '好友', 5), labCls: '' }
         : { key: 'f2', ang: 180, empty: true, label: '＋ 空地块', labCls: 'is-empty' },
      f2 ? { key: 'f3', name: shortName(f2.note || f2.name, 6) + '的小屋', ang: 2, scale: 0.98, roof: 0x5ecfa0, wall: 0xf2fff7, friend: f2, label: '🏠 ' + shortName(f2.note || f2.name || '好友', 5), labCls: '' }
         : { key: 'f3', ang: 2, empty: true, label: '＋ 空地块', labCls: 'is-empty' },
      { key: 'empty1', ang: 225, empty: true, label: '＋ 空地块', labCls: 'is-empty' },
      { key: 'empty2', ang: 270, empty: true, label: '＋ 空地块', labCls: 'is-empty' },
      { key: 'empty3', ang: 318, empty: true, label: '＋ 空地块', labCls: 'is-empty' }
    ];
    PLOTS.forEach(function (pl) {
      var R = 4.95, rad = pl.ang * Math.PI / 180;
      var px = Math.cos(rad) * R, pz = Math.sin(rad) * R;
      plotInfos.push({ key: pl.key, label: pl.label, empty: !!pl.empty, me: !!pl.me, ai: !!pl.ai, friend: pl.friend || null, aiObj: pl.aiObj || null });
      if (pl.empty) {
        var post = new THREE.Group(); post.position.set(px, TOP - 0.04, pz); island.add(post);
        add(post, new THREE.CylinderGeometry(0.045, 0.045, 0.9, 6), M(0xb08b62), 0, 0.45, 0);
        add(post, new THREE.BoxGeometry(0.62, 0.3, 0.06), M(0xfff6e0), 0, 0.98, 0);
        post.rotation.y = -rad - Math.PI / 2;
        mark(post, 'empty');
        addLabel(pl.label, pl.labCls, px, TOP + 1.3, pz);
        return;
      }
      add(island, new THREE.CylinderGeometry(1.05, 1.12, 0.14, 12), M(0xf0e2c2), px, TOP - 0.02, pz);
      var h = makeHouse({ roof: pl.roof, wall: pl.wall, chimney: pl.ai || pl.me });
      h.position.set(px, TOP + 0.04, pz);
      h.scale.setScalar(pl.scale);
      h.rotation.y = Math.atan2(-px, -pz);
      island.add(h);
      housesByKey[pl.key] = h;
      mark(h, pl.key);
      addLabel(pl.label, pl.labCls, px, TOP + 0.04 + 1.95 * pl.scale + 0.12, pz);
      if (pl.me) {
        for (var k = 0; k < 8; k++) {
          var a2 = k / 8 * Math.PI * 2;
          var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 5), new THREE.MeshStandardMaterial({ color: 0xfff0a8, emissive: 0xffc300, emissiveIntensity: 0.9 }));
          bulb.position.set(px + Math.cos(a2) * 1.0, TOP + 0.16, pz + Math.sin(a2) * 1.0);
          island.add(bulb);
        }
      }
    });
    addLabel('🏮 岛心广场', 'is-plaza', 0, TOP + 5.6, 0);

    /* 树 / 石头 / 码头栈桥 */
    function treeAt(x, z, s, c) {
      var g = new THREE.Group(); g.position.set(x, 1.86, z); g.scale.setScalar(s); island.add(g);
      add(g, new THREE.CylinderGeometry(0.12, 0.19, 0.9, 6), M(0x7a4f37), 0, 0.45, 0);
      add(g, new THREE.IcosahedronGeometry(0.62, 0), M(c || 0x3fa874), 0, 1.3, 0);
      add(g, new THREE.IcosahedronGeometry(0.42, 0), M(c || 0x3fa874), 0.34, 1.05, 0.1);
      return g;
    }
    [[6.4, 0.9, 1.05], [-6.0, 1.9, 0.9], [5.7, -3.2, 0.85], [-5.4, -3.6, 1.0], [0.7, -6.6, 0.95], [-2.8, 6.2, 0.9], [2.2, 6.3, 0.82], [3.6, -6.0, 0.78]].forEach(function (t) { treeAt(t[0], t[1], t[2]); });
    [[-6.8, -0.2, 0.5], [1.4, -6.9, 0.42], [5.0, 4.8, 0.36]].forEach(function (r) {
      var rock = add(island, new THREE.DodecahedronGeometry(r[2], 0), M(0x9aa3ab), r[0], 1.95, r[1]); rock.rotation.set(r[0], r[1], 0);
    });
    var dock = new THREE.Group(); dock.position.set(0, 0.62, 0); dock.rotation.y = -0.42; island.add(dock);
    for (var d = 0; d < 6; d++) add(dock, new THREE.BoxGeometry(1.0, 0.08, 0.52), M(0xc79a6b), 0, 0, 8.6 + d * 0.56);
    add(dock, new THREE.CylinderGeometry(0.06, 0.06, 0.9, 6), M(0x8a5a3c), -0.45, 0.35, 10.6);
    add(dock, new THREE.CylinderGeometry(0.06, 0.06, 0.9, 6), M(0x8a5a3c), 0.45, 0.35, 10.6);

    /* 地点卡文案（真实跳转） */
    function friendDef(f) {
      var nm = (f.note || f.name || '好友');
      return { emoji: '🏠', name: nm + '的小屋', tag: f.online ? '好友 · 在线' : '好友', desc: '「' + nm + '」的小屋就在岛上。去串个门，打个招呼吧。', acts: [['去串门', 'go-friend'], ['私聊 ta', 'go-friend']], friend: f };
    }
    var emptyDef = { emoji: '＋', name: '空地块', tag: '等朋友来', desc: '这块地还空着。邀请一个朋友上岛，ta 就会有一间自己的小屋。', acts: [['邀请朋友', 'invite'], ['先看看', 'look']] };
    spotsDef = {
      me: { emoji: '🏠', name: '我的小屋', tag: '岛主', desc: '你的地块。发的消息越多、来的天数越多，小屋就会一点点长大 —— 现在是木屋，以后会长出二楼和小花园。', acts: [['进屋看看', 'me-in'], ['装扮小屋', 'me-dress']] },
      ai: ai0 ? { emoji: '💗', name: shortName(ai0.name, 8) + '的小屋', tag: 'AI 伴侣', desc: '「今天也来我家坐坐吗？我刚把窗台上的灯点亮。」', acts: [['去串门', 'go-ai'], ['私聊 ta', 'go-ai']], aiObj: ai0 }
              : { emoji: '💗', name: 'AI 伴侣的地块', tag: '等 ta 来', desc: '还没有 AI 伴侣好友。去「消息 → AI 好友」认识一个吧，ta 的小屋就会出现在这里。', acts: [['去认识 ta', 'go-ai'], ['先看看', 'look']] },
      f1: f0 ? friendDef(f0) : emptyDef,
      f2: f1 ? friendDef(f1) : emptyDef,
      f3: f2 ? friendDef(f2) : emptyDef,
      empty: emptyDef,
      plaza: { emoji: '🏮', name: '岛心广场', tag: '大地方', desc: '全岛人一起玩的地方：灯塔下是全站整点活动，许愿树挂着大家的愿望，公告牌是动态广场，邮筒能寄信。', acts: [['看看今晚活动', 'go-ny'], ['去许愿墙', 'go-wall']] },
      lh: { emoji: '🗼', name: '灯塔 · 全站活动', tag: '大地方', desc: '灯塔亮起来的时候，全岛会一起玩一场 3 分钟的整点赛（每天 20:00 / 21:00 / 22:00）。先去看看跨年活动吧。', acts: [['看看今晚活动', 'go-ny'], ['去许愿墙', 'go-wall']] },
      tree: { emoji: '🎋', name: '许愿树', tag: '许愿墙', desc: '树上挂着岛上所有人的愿望，晚上会亮起来。写下你的 2027 愿望，让它变成孔明灯升上夜空。', acts: [['写下新愿望', 'go-wall'], ['看看大家的愿望', 'go-wall']] },
      board: { emoji: '📌', name: '公告牌 · 动态广场', tag: '已上线', desc: '大家发的心情和照片会贴在这块牌子上，24 小时后自动消失。去看看今天岛上的人都在想什么吧。', acts: [['去动态广场', 'go-board'], ['先去漂流瓶', 'go-bottle']] },
      mail: { emoji: '📮', name: '邮筒 · 来信', tag: '来信', desc: '给未来的自己或朋友写一封信；也可以去和 ta 聊聊，元旦那封来信还在 ta 那里。', acts: [['打开时光邮筒', 'go-mail'], ['去和 ta 私聊', 'go-ai']] }
    };

    applyMoodVisuals();
    staticDirty = true;
  }
  function labs_reset() { /* 兼容占位：labels 重建时在 buildWorld 里清空 */ }

  /* ---------- 配色（白天 / 黄昏 / 夜晚；按真实时间自动） ---------- */
  var MOODS = {
    day:   { top: '#2f8fe8', bot: '#cdeeff', fog: 0xbfe6ff, hemiSky: 0xbfe6ff, hemiGnd: 0x5fae7c, hemiI: 0.62, sunI: 0.95, sunC: 0xfff2cc, moonI: 0, starO: 0, beamO: 0, sea: 0x2394c9, cloud: 0xffffff, win: 0.2, lamp: 0.35, w: '☀️ 晴 12°' },
    dusk:  { top: '#47327e', bot: '#ff9e66', fog: 0xe79972, hemiSky: 0xffb891, hemiGnd: 0x5c4f72, hemiI: 0.55, sunI: 0.95, sunC: 0xff9a55, moonI: 0.1, starO: 0.25, beamO: 0.16, sea: 0x345f9a, cloud: 0xffcfb2, win: 0.7, lamp: 0.8, w: '🌇 黄昏 9°' },
    night: { top: '#070d33', bot: '#1e2a63', fog: 0x16214a, hemiSky: 0x33478a, hemiGnd: 0x101830, hemiI: 0.5, sunI: 0.18, sunC: 0x8fa3ff, moonI: 0.8, starO: 0.95, beamO: 0.16, sea: 0x143466, cloud: 0x26376a, win: 1.4, lamp: 1.5, w: '🌙 夜晚 7°' }
  };
  function moodWord(k) { return k === 'day' ? '☀️ 白天' : (k === 'dusk' ? '🌇 黄昏' : '🌙 夜晚'); }
  function applyMoodVisuals() {
    var key = mood, m = MOODS[key]; if (!m || !skyMat) return;
    skyMat.uniforms.top.value.set(m.top); skyMat.uniforms.bottom.value.set(m.bot);
    scene.fog = new THREE.Fog(m.fog, 60, 260);
    hemi.color.setHex(m.hemiSky); hemi.groundColor.setHex(m.hemiGnd); hemi.intensity = m.hemiI;
    sun.intensity = m.sunI; sun.color.setHex(m.sunC);
    moonLight.intensity = m.moonI;
    sunMesh.visible = key !== 'night'; moonMesh.visible = key !== 'day';
    starMat.opacity = m.starO; if (beamMat) beamMat.opacity = m.beamO;
    seaMat.color.setHex(m.sea);
    clouds.forEach(function (c) { c.g.userData.mat.color.setHex(m.cloud); });
    if (weatherEl) weatherEl.textContent = m.w;
    root.classList.toggle('is-night', key === 'night');
    Object.keys(housesByKey).forEach(function (k) { var wm = housesByKey[k].userData.winMat; if (wm) wm.emissiveIntensity = m.win; });
    if (lampMat) lampMat.emissiveIntensity = m.lamp;
    if (modesEl) Array.prototype.forEach.call(modesEl.querySelectorAll('.i3d-mode'), function (b) {
      var on = (b.dataset.mood === 'auto') ? moodAuto : (!moodAuto && b.dataset.mood === key);
      b.classList.toggle('is-on', !!on);
    });
  }
  function setMood(key, manual) {
    if (!MOODS[key]) return;
    mood = key;
    applyMoodVisuals();
    if (staticDirty !== undefined) staticDirty = true;
    if (reduced()) renderStatic();
  }

  /* ---------- 地点卡 / 底部胶囊 ---------- */
  function toast3d(s) {
    if (!toastEl) return;
    toastEl.textContent = s; toastEl.classList.add('is-on');
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove('is-on'); }, 2200);
  }
  function spotDef(key) { return spotsDef[key] || spotsDef.plaza; }
  function pillList() {
    var ai0 = aisList[0] || null, f0 = friendsList[0] || null;
    return [
      ['plaza', '🏮 岛心广场'], ['me', '🏠 我的小屋'],
      ['ai', ai0 ? ('💗 ' + shortName(ai0.name || 'ta', 4)) : '💗 ta'],
      ['tree', '🎋 许愿树'],
      ['f1', f0 ? ('🏠 ' + shortName(f0.note || f0.name || '好友', 4)) : '🏠 好友']
    ];
  }
  function renderSpots() {
    if (!spotsEl) return;
    spotsEl.innerHTML = pillList().map(function (s) {
      return '<button type="button" class="i3d-spot' + (s[0] === currentSpot ? ' is-on' : '') + '" data-spot="' + s[0] + '">' + esc(s[1]) + '</button>';
    }).join('');
  }
  function renderCard(key) {
    var d = spotDef(key); if (!d || !cardEl) return;
    cardEl.innerHTML = '<div class="i3d-chead"><b>' + esc(d.emoji + ' ' + d.name) + '</b><span class="i3d-tag">' + esc(d.tag) + '</span></div>' +
      '<p>' + esc(d.desc) + '</p>' +
      '<div class="i3d-acts"><button type="button" class="i3d-primary" data-i3d-act="' + d.acts[0][1] + '">' + esc(d.acts[0][0]) + '</button>' +
      '<button type="button" class="i3d-ghost" data-i3d-act="' + d.acts[1][1] + '">' + esc(d.acts[1][0]) + '</button></div>';
  }
  function flyGoalFor(key) {
    if (key === 'me') return 'me';
    if (key === 'ai') return 'ai';
    if (key === 'f1' || key === 'f2' || key === 'f3') return 'friend';
    if (key === 'tree') return 'tree';
    return 'plaza';
  }
  function openSpot(key, fly) {
    var d = spotDef(key); if (!d) return;
    currentSpot = key;
    renderSpots(); renderCard(key);
    if (fly) {
      var gk = flyGoalFor(key), g = GOALS[gk];
      if (g) {
        if (reduced()) { cam.az = g.az; cam.pol = g.pol; cam.dist = g.dist; cam.tx = g.tx; cam.ty = g.ty; cam.tz = g.tz; camAnim = null; renderStatic(); }
        else camAnim = { t: 0, from: { az: cam.az, pol: cam.pol, dist: cam.dist, tx: cam.tx, ty: cam.ty, tz: cam.tz }, to: g };
      }
    }
  }

  /* ---------- 卡片按钮 → 真的去对应页面（复用现有入口，不新增接口） ---------- */
  function runAct(act, spotKey) {
    var d = spotDef(spotKey || currentSpot);
    if (act === 'me-in') { toast3d('🏠 这是你的小屋 · 常来岛上坐坐，小屋会一点点长大'); return; }
    if (act === 'me-dress') { close(); try { if (A.setView) A.setView('dress'); } catch (e) {} return; }
    if (act === 'go-ai') {
      close();
      try {
        if (d.aiObj && A.openAiChat) A.openAiChat(d.aiObj);
        else if (A.setView) { A.setView('messages'); }
      } catch (e) {}
      return;
    }
    if (act === 'go-friend') {
      var f = d.friend || (spotKey === 'f1' ? friendsList[0] : spotKey === 'f2' ? friendsList[1] : spotKey === 'f3' ? friendsList[2] : null);
      close();
      try {
        if (f && A.openDM) A.openDM({ id: f.id, name: f.note || f.name || '好友', avatar: f.avatar || '', online: !!f.online });
        else if (A.setView) A.setView('messages');
      } catch (e) {}
      return;
    }
    if (act === 'go-ny') { close(); try { if (window.xyNewYear && window.xyNewYear.open) window.xyNewYear.open(); } catch (e) {} return; }
    if (act === 'go-wall') {
      close();
      try {
        if (window.xyNewYear && window.xyNewYear.open) { window.xyNewYear.open(); setTimeout(function () { try { var b = document.querySelector('#xyNewYearRoot [data-action="wall"]'); if (b) b.click(); } catch (e) {} }, 40); }
      } catch (e) {}
      return;
    }
    if (act === 'go-mail') { close(); try { var mb = document.querySelector('#btnLettersSide'); if (mb) mb.click(); } catch (e) {} return; }
    if (act === 'go-bottle') { close(); try { if (A.showBottles) A.showBottles(); } catch (e) {} return; }
    if (act === 'go-board') { close(); try { if (A.setView) A.setView('plaza'); } catch (e) {} return; }
    if (act === 'invite') { toast3d('＋ 这块地还空着 · 去「好友」邀请一位朋友上岛吧'); return; }
    if (act === 'look') { toast3d('🏝️ 岛上每间小屋都能点开看看'); return; }
  }

  /* ---------- 交互：单指旋转 / 双指缩放 / 点小屋 ---------- */
  var ptrs = {}, drag = null, pinch0 = 0, dist0 = 0;
  function bindPointer() {
    canvasEl.addEventListener('pointerdown', function (e) {
      try { canvasEl.setPointerCapture && canvasEl.setPointerCapture(e.pointerId); } catch (er) {}
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(ptrs);
      if (ids.length === 1) drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false };
      else if (ids.length === 2) {
        var a = ptrs[ids[0]], b = ptrs[ids[1]];
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y); dist0 = cam.dist; drag = null;
      }
    });
    canvasEl.addEventListener('pointermove', function (e) {
      if (!ptrs[e.pointerId]) return;
      ptrs[e.pointerId].x = e.clientX; ptrs[e.pointerId].y = e.clientY;
      var ids = Object.keys(ptrs);
      if (ids.length === 2) {
        var a = ptrs[ids[0]], b = ptrs[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch0 > 0) { cam.dist = Math.max(12, Math.min(60, dist0 * pinch0 / Math.max(20, d))); camAnim = null; if (reduced()) renderStatic(); }
        return;
      }
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 6) drag.moved = true;
      cam.az -= dx * 0.006;
      cam.pol = Math.max(0.52, Math.min(1.3, cam.pol - dy * 0.004));
      drag.x = e.clientX; drag.y = e.clientY; camAnim = null;
      if (reduced()) renderStatic();
    });
    function endPtr(e) {
      var wasDrag = drag; delete ptrs[e.pointerId];
      if (wasDrag && !wasDrag.moved && !reduced()) tapAt(e.clientX, e.clientY);
      else if (wasDrag && !wasDrag.moved) tapAt(e.clientX, e.clientY);
      if (Object.keys(ptrs).length < 2) pinch0 = 0;
      if (Object.keys(ptrs).length === 0) drag = null;
    }
    canvasEl.addEventListener('pointerup', endPtr);
    canvasEl.addEventListener('pointercancel', endPtr);
    canvasEl.addEventListener('wheel', function (e) { e.preventDefault(); cam.dist = Math.max(12, Math.min(60, cam.dist + e.deltaY * 0.02)); camAnim = null; if (reduced()) renderStatic(); }, { passive: false });
  }
  var ray = null, ndc = null;
  function tapAt(x, y) {
    if (!renderer || !camera) return;
    if (!ray) { ray = new THREE.Raycaster(); ndc = new THREE.Vector2(); }
    ndc.x = (x / W) * 2 - 1; ndc.y = -(y / H) * 2 + 1;
    ray.setFromCamera(ndc, camera);
    var hits = ray.intersectObjects(pickables, true);
    if (hits.length) {
      var o = hits[0].object, key = null;
      while (o && !key) { if (o.userData && o.userData.pick) key = o.userData.pick; o = o.parent; }
      if (key) openSpot(key, true);
    }
  }

  /* ---------- 相机 ---------- */
  function applyCam() {
    if (!camera) return;
    var sp = Math.sin(cam.pol), cp = Math.cos(cam.pol);
    camera.position.set(cam.tx + cam.dist * sp * Math.sin(cam.az), cam.ty + cam.dist * cp, cam.tz + cam.dist * sp * Math.cos(cam.az));
    camera.lookAt(cam.tx, cam.ty, cam.tz);
  }
  var v3 = null;
  function updateLabels() {
    if (!v3) v3 = new THREE.Vector3();
    for (var i = 0; i < labels.length; i++) {
      var l = labels[i]; v3.set(l.x, l.y, l.z).project(camera);
      var x = (v3.x * 0.5 + 0.5) * W, y = (-v3.y * 0.5 + 0.5) * H;
      l.el.style.transform = 'translate(-50%, -100%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
      l.el.style.display = v3.z > 1 ? 'none' : '';
    }
  }

  /* ---------- 渲染循环（退出即停 rAF；静态模式只画一帧） ---------- */
  function stepAnim(dt) {
    tSec += dt;
    frameNo++;
    var t = tSec;
    /* 海浪（低端机隔帧更） */
    if (seaGeo && !(lowEndDevice() && (frameNo % 2))) {
      var pos = seaGeo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var x = seaBase[i * 3], z = seaBase[i * 3 + 2];
        pos.array[i * 3 + 1] = Math.sin(x * 0.09 + t * 1.05) * 0.34 + Math.cos(z * 0.11 + t * 0.82) * 0.26;
      }
      pos.needsUpdate = true;
    }
    if (beam) beam.rotation.y = t * 0.55;
    clouds.forEach(function (c) { c.ang += c.sp * 0.008; c.g.position.x = Math.cos(c.ang) * c.rad; c.g.position.z = Math.sin(c.ang) * c.rad; });
    if (wishDots.length) wishDots.forEach(function (w, idx) { w.material.emissiveIntensity = 0.3 + 0.55 * Math.abs(Math.sin(t * 1.6 + idx)); });
    fireworks.forEach(function (f) {
      f.phase += 0.006 * f.speed;
      if (f.phase > 1) f.phase -= 1;
      var ph = f.phase, sc, op;
      if (ph < 0.12) { sc = 0.15 + ph * 6; op = ph * 6; }
      else if (ph < 0.65) { sc = 0.9 + (ph - 0.12) * 1.35; op = 1 - (ph - 0.12) / 0.53; }
      else { sc = 1; op = 0; }
      f.p.scale.setScalar(Math.max(0.01, sc));
      f.p.material.opacity = (mood === 'night' ? 0.95 : (mood === 'dusk' ? 0.35 : 0)) * Math.max(0, op);
    });
    if (camAnim) {
      camAnim.t = Math.min(1, camAnim.t + dt * 4.2);
      var e = 1 - Math.pow(1 - camAnim.t, 3), f0 = camAnim.from, tg = camAnim.to;
      var da = tg.az - f0.az; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
      cam.az = f0.az + da * e; cam.pol = f0.pol + (tg.pol - f0.pol) * e; cam.dist = f0.dist + (tg.dist - f0.dist) * e;
      cam.tx = f0.tx + (tg.tx - f0.tx) * e; cam.ty = f0.ty + (tg.ty - f0.ty) * e; cam.tz = f0.tz + (tg.tz - f0.tz) * e;
      if (camAnim.t >= 1) camAnim = null;
    }
  }
  function draw() {
    if (!renderer || !scene || !camera) return;
    applyCam();
    updateLabels();
    renderer.render(scene, camera);
  }
  function renderStatic() {
    if (!renderer) return;
    if (camAnim) { cam.az = camAnim.to.az; cam.pol = camAnim.to.pol; cam.dist = camAnim.to.dist; cam.tx = camAnim.to.tx; cam.ty = camAnim.to.ty; cam.tz = camAnim.to.tz; camAnim = null; }
    /* 静态模式：水波定格在一个好看的相位，不放烟花 */
    if (seaGeo) {
      var pos = seaGeo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var x = seaBase[i * 3], z = seaBase[i * 3 + 2];
        pos.array[i * 3 + 1] = Math.sin(x * 0.09 + 1.2 * 1.05) * 0.34 + Math.cos(z * 0.11 + 1.2 * 0.82) * 0.26;
      }
      pos.needsUpdate = true;
    }
    fireworks.forEach(function (f) { f.p.material.opacity = 0; });
    if (beam) beam.rotation.y = 1.2 * 0.55;
    draw();
    staticDirty = false;
  }
  function loop(ts) {
    if (!running) return;
    rafId = requestAnimationFrame(loop);
    if (!lastTs) lastTs = ts;
    var dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000)); lastTs = ts;
    stepAnim(dt);
    draw();
  }
  function start() {
    if (!renderer) return;
    if (reduced()) { renderStatic(); return; }
    if (running) return;
    running = true; lastTs = 0;
    rafId = requestAnimationFrame(loop);
  }
  function stop() {
    running = false;
    if (rafId) { try { cancelAnimationFrame(rafId); } catch (e) {} rafId = 0; }
  }

  /* ---------- resize / 前后台 ---------- */
  function onResize() {
    W = window.innerWidth; H = window.innerHeight;
    if (!renderer || !camera) return;
    camera.aspect = W / H; camera.updateProjectionMatrix(); renderer.setSize(W, H, false);
    if (reduced() || !running) draw();
  }
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', function () {
    if (!isOpenFlag) return;
    if (document.hidden) stop();
    else start();
  });
  window.addEventListener('xy:auth-hidden', function () { close(); });

  /* ---------- 打开 / 关闭 ---------- */
  function refreshHud() {
    var n = 1 + (aisList[0] ? 1 : 0) + friendsList.length;
    var on = 1 + (aisList[0] ? 1 : 0) + friendsList.filter(function (f) { return !!f.online; }).length;
    if (subEl) subEl.textContent = '岛上有 ' + n + ' 位岛民 · ' + on + ' 人在线 · 2027 元旦';
  }
  function open(opts) {
    if (!root) return false;
    if (!mounted) {
      mountDom();
      if (!initScene()) { root.hidden = false; isOpenFlag = true; mounted = true; return true; }
      mounted = true;
    }
    if (!renderer) { root.hidden = false; isOpenFlag = true; return true; }
    refreshData();
    if (!island || worldSig !== sigNow()) buildWorld();
    if (reduced() || lowEndDevice()) renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lowEndDevice() ? 1.5 : 2));
    refreshHud();
    currentSpot = 'plaza';
    if (!(opts && opts.keepMood)) moodAuto = true;
    mood = moodAuto ? autoMoodKey() : mood;
    applyMoodVisuals();
    renderSpots(); renderCard('plaza');
    root.hidden = false; isOpenFlag = true;
    onResize();
    start();
    if (!reduced()) toast3d('👋 欢迎回到小岛 · 点小屋看看');
    return true;
  }
  function close() {
    stop();
    isOpenFlag = false;
    if (root) { root.hidden = true; }
  }

  /* ---------- 调试出口（探针用） ---------- */
  function info() {
    var c = canvasEl;
    return {
      exists: true, mounted: mounted, open: isOpenFlag, webgl: !!renderer, three: !!window.THREE,
      mood: mood, auto: moodAuto, static: reduced(), lowEnd: lowEndDevice(), raf: running, frames: frameNo, t: Math.round(tSec * 100) / 100,
      sub: subEl ? subEl.textContent : '', weather: weatherEl ? weatherEl.textContent : '', rootCls: root.className, rootHidden: !!root.hidden,
      plots: plotInfos.map(function (p) { return { key: p.key, label: p.label, empty: !!p.empty, me: !!p.me, ai: !!p.ai, friend: p.friend ? (p.friend.note || p.friend.name || '') : '', aiName: p.aiObj ? (p.aiObj.name || '') : '' }; }),
      labels: labels.map(function (l) { return { text: l.el.textContent, cls: l.el.className, x: l.el.style.transform, display: l.el.style.display }; }),
      spots: spotsEl ? Array.prototype.map.call(spotsEl.querySelectorAll('.i3d-spot'), function (b) { return { key: b.dataset.spot, text: b.textContent, on: b.classList.contains('is-on') }; }) : [],
      modes: modesEl ? Array.prototype.map.call(modesEl.querySelectorAll('.i3d-mode'), function (b) { return { mood: b.dataset.mood, on: b.classList.contains('is-on') }; }) : [],
      spot: currentSpot, cardText: cardEl ? (cardEl.innerText || '') : '', cardActs: cardEl ? Array.prototype.map.call(cardEl.querySelectorAll('[data-i3d-act]'), function (b) { return { act: b.dataset.i3dAct, text: b.textContent }; }) : [],
      canvas: c ? { w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight } : null,
      render: renderer ? { calls: renderer.info.render.calls, tris: renderer.info.render.triangles } : null,
      pickables: pickables.length, houses: Object.keys(housesByKey), stars: starMat ? starMat.opacity : -1, fireworks: fireworks.length, wishDots: wishDots.length,
      cam: { az: Math.round(cam.az * 1000) / 1000, pol: Math.round(cam.pol * 1000) / 1000, dist: Math.round(cam.dist * 100) / 100, tx: Math.round(cam.tx * 100) / 100, ty: Math.round(cam.ty * 100) / 100, tz: Math.round(cam.tz * 100) / 100 },
      toast: toastEl ? (toastEl.classList.contains('is-on') ? toastEl.textContent : '') : ''
    };
  }

  window.xyIsland3d = {
    open: open, close: close,
    isOpen: function () { return isOpenFlag; },
    setMood: function (k) { moodAuto = false; setMood(k); },
    setAutoMood: function () { moodAuto = true; setMood(autoMoodKey()); },
    openSpot: function (k, fly) { openSpot(k, !!fly); },
    rebuild: function () { if (mounted && renderer) { buildWorld(); refreshHud(); renderSpots(); renderCard(currentSpot); } },
    info: info
  };
})();
