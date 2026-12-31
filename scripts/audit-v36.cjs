#!/usr/bin/env node
/* 昕屿 3.9.8 / 正式版 1.0 发布前静态审计（零第三方依赖） */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const results = [];
function check(name, condition, detail = '') {
  results.push({ name, ok: !!condition, detail });
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' · ' + detail : ''));
}
function compareVer(a, b) {
  const pa = String(a).replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b).replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}
const app = read('public/app.js');
const ny = read('public/newyear.js');
const css = read('public/v36-newyear.css');
const html = read('public/index.html');
const gradle = read('android/app/build.gradle');
const main = read('android/app/src/main/java/com/liaohuier/app/MainActivity.java');
const sync = read('android/sync-assets.sh');
const update = JSON.parse(read('public/update.json'));
const pkg = JSON.parse(read('package.json'));
const releaseMode = process.argv.includes('--release');

check('技术版本递增', app.includes("APP_VERSION = '3.9.8'") && pkg.version === '3.9.8' && update.version === '3.9.8');
check('服务端版本号同步', read('server.js').includes("const VERSION = '3.9.8'"));
check('安卓 versionCode/versionName', /versionCode\s+60/.test(gradle) && /versionName\s+"3\.9\.8"/.test(gradle));
check('WebView UA 同步', main.includes('XinyuApp/3.9.8'));
check('旧版能识别升级', compareVer('3.9.8', '3.9.7') > 0 && compareVer('3.9.7', '3.9.8') < 0);
check('不会错误改成 1.0.0 技术版本', compareVer('1.0.0', '3.5.0') < 0);
check('正式版 1.0 对外标识', html.includes('正式版 1.0 纪念版') && update.officialName.includes('正式版 1.0'));
check('活动 CSS/JS 接入页面', html.includes('v36-newyear.css?v=3.9.8') && html.includes('newyear.js?v=3.9.8'));
// v3.8.7 跨年活动提前开场：12-30 00:00 起就能进（倒数/零点烟花仍在 12-31 23:55），邀请文案改成「提前开场」
check('跨年活动提前开场（12-30 00:00 起可进）', ny.includes("startAt: '2026-12-30T00:00:00+08:00'") && ny.includes('海风跨年季提前开场') && ny.includes('活动已经提前开场啦') && ny.includes("endAt: '2027-01-03T23:59:59+08:00'"));
// v3.8.7 跨年活动「掌心烟花」：本机 Canvas 小游戏（点哪炸哪 / 拖动画星河 / 长按大烟花 / 文字烟花 / 8 秒齐放 / 存图）
const nycss = read('public/v36-newyear.css');
check('掌心烟花引擎（点哪炸哪 + 5 种花型 + 5 套配色）', ny.includes('function renderFirework()') && ny.includes('function fwStartStudio()') && ny.includes('function fwBurst(s, x, y, pattern, scale, text)') && ny.includes('function fwLoop(ts)') && ny.includes('FW_PALETTES') && ny.includes("['peony', '牡丹'], ['heart', '爱心'], ['star', '五角星'], ['smile', '笑脸'], ['willow', '金柳']"));
check('掌心烟花：文字烟花（本机取样）+ 8 秒齐放 + 存成图片 + 本地音效', ny.includes('function fwTextPoints(text)') && ny.includes('function fwLaunchText()') && ny.includes('function fwStartShow()') && ny.includes('function fwSaveImage()') && ny.includes('function fwSfx(s, kind)') && ny.includes('将画布背景与烟花合成') === false && ny.includes("downloadBlob(blob, name); notice('烟花图片已交给本机下载')"));
check('掌心烟花入口 + Canvas 样式 + 新纪念章「烟花设计师」（共 13 枚）', ny.includes("actionTile('firework', '✨', '掌心烟花'") && ny.includes("id: 'firework', icon: '🎇', name: '烟花设计师'") && ny.includes("BADGES.length + ' 枚纪念章'") && nycss.includes('.ny-fw-canvas{') && nycss.includes('aspect-ratio:4/5') && nycss.includes('touch-action:none'));
check('掌心烟花不偷偷联网 / 不读 token（沿用活动模块约束）', !/XMLHttpRequest|EventSource|sendBeacon|WebSocket\s*\(/.test(ny) && !/lh_token|Authorization|document\.cookie/.test(ny));
// v3.8.8 AI 好友「小手机」v2：角色专属小手机（消息 / 通话 / 朋友圈 / 博客 / 树洞 / 备忘录 / 相册 / 设置）
const aiphSeg = app.slice(app.indexOf("const AI_PHONE_KEY = 'xy_ai_phone_v1_'"), app.indexOf('function aiPhoneInfo()'));
check('AI 小手机入口 + 弹层骨架（AI 私聊头部「📱 小手机」→ #aiPhoneModal）', html.includes('id="btnAiPhone"') && html.includes('id="aiPhoneModal"') && html.includes('id="aiphScreen"') && html.includes('id="aiphClose"') && app.includes('function openAiPhone(ai)') && app.includes('function aiPhoneRender()') && app.includes("$('#btnAiPhone') && $('#btnAiPhone').addEventListener"));
check('AI 小手机 v2：8 个应用（消息/通话/朋友圈/博客/树洞/备忘录/相册/设置）+ 4 套壁纸 + 本机存储 xy_ai_phone_v1_', aiphSeg.length > 20000 && app.includes("const AI_PHONE_KEY = 'xy_ai_phone_v1_'") && app.includes("theme: 'sea'") && app.includes("id: 'sakura'") && app.includes("id: 'night'") && app.includes("id: 'aurora'") && ['sms', 'call', 'moments', 'blog', 'tree', 'memo', 'gallery', 'settings'].every((k) => app.includes("id: '" + k + "'")) && app.includes('function aiPhoneWorld(ai)') && app.includes('localStorage.setItem(AI_PHONE_KEY + aiPhone.ai.id'));
check('AI 小手机 v2：内容由 ta 自己的模型写（复用 aiChatCompletion，零新接口）+ 断线退回本机随记', aiphSeg.includes('function aiPhoneEnsure(') && aiphSeg.includes('aiPhonePrompt(') && aiphSeg.includes('aiChatCompletion(ai,') && aiphSeg.includes('function aiPhoneReplyText(') && aiphSeg.includes('function aiPhoneStartCall(') && aiphSeg.includes('function aiPhoneSendSms(') && aiphSeg.includes("src: 'local'") && aiphSeg.includes("src: 'ai'") && aiphSeg.includes("aiPhone.callTimer = setTimeout(") && aiphSeg.includes('function aiPhoneEndCall('));
check('AI 小手机 v2 不直连网络 / 不读 token / 不碰服务端数据（网络只复用 AI 好友的模型配置，零新接口）', aiphSeg.length > 20000 && !/fetch\(|XMLHttpRequest|EventSource|sendBeacon|WebSocket\s*\(|xyApp\.api|\bapi\('/.test(aiphSeg) && !/lh_token|Authorization|document\.cookie/.test(aiphSeg) && !/saveDb|\.testdata|altare/.test(aiphSeg));
const glassCss = read('public/glass.css');
check('AI 小手机样式（手机外壳 + 桌面图标 + 相册 + 壁纸 chip + v2 朋友圈/通话/输入框 + 隐藏规则）', glassCss.includes('.aiph{width:min(') && glassCss.includes('.aiph-apps{') && glassCss.includes('.aiph-photo{') && glassCss.includes('.aiph-chip{') && glassCss.includes('.aiph-moment{') && glassCss.includes('.aiph-call-av{') && glassCss.includes('.aiph-wstrip{') && glassCss.includes('.aiph-input{') && glassCss.includes('#aiPhoneModal[hidden]{display:none!important}'));
check('模型列表是自定义下拉（不再用原生 datalist）', app.includes('aiModelMenu') && app.includes('ai-model-item') && html.includes('id="aiModelMenu"') && !html.includes('<datalist') && !app.includes("list=\"aiModelList\""));
check('模型列表有本机缓存（秒开）', app.includes('OC_MODELS_CACHE_KEY') && app.includes('xy_oc_models_v1'));
check('OpenCode 地区限制自动兜底（识别 RegionError → 记黑名单 → 自动换可用模型 → 中文说明）', app.includes("OC_REGION_BLOCKED_KEY = 'xy_oc_region_blocked_v1'") && app.includes('function ocIsRegionErr(') && app.includes('function ocGenerateWith(') && app.includes('er.regionBlocked = true') && app.includes('not available in your (country|region)') && app.includes('已自动换用') && app.includes('在你所在的地区用不了') && app.includes('function ocRegionBlockedDel(') && read('public/glass.css').includes('.ai-model-item.is-region-no'));
check('内置引擎走本机转发代理（修 EAI_AGAIN）', read('android/app/src/main/java/com/liaohuier/app/OpenCodeEngineBridge.java').includes('LocalForwardProxy') && read('android/app/src/main/java/com/liaohuier/app/OpenCodeEngineBridge.java').includes('HTTPS_PROXY') && read('android/app/src/main/java/com/liaohuier/app/LocalForwardProxy.java').includes('CONNECT'));
check('OpenCode 类型：接口地址 / Key 置灰 + 提示条（切换类型恢复）', app.includes('function aiSyncKindFields()') && app.includes('base.disabled = isOc') && app.includes('aiSyncKindFields();') && html.includes('id="aiOcHint"') && read('public/glass.css').includes('.grp-field.is-disabled'));
check('AI 私聊失败气泡带「去启动引擎 / 打开面板」按钮', app.includes("'ai-fail-btn'") && app.includes("aiFailAct = 'engine'") && app.includes("'去启动引擎'") && app.includes("'打开面板'") && app.includes("dataset.aiFailAct = 'panel'") && read('public/glass.css').includes('.ai-fail-btn'));
check('引擎启动后自动自检（版本 + 模型数 + 时间写进卡片）', app.includes('function ocSelfCheckRun()') && app.includes('function ocSelfCheckLine()') && app.includes("ocApiFetch('/api/info'") && app.includes('个模型可用') && app.includes('ocSelfCheckRun();'));
check('AI 私聊头部显示当前模型且「面板」按钮更显眼', html.includes('ai-panel-btn') && read('public/glass.css').includes('.ai-panel-btn') && read('public/glass.css').includes('.msg-chat-head .dm-peer { flex-direction:column') && app.includes("(ai.kind === 'opencode' ? 'OpenCode 本地免费' : '自定义 API') + (model ? ' · ' + model : '')"));
check('群聊/频道多个 AI 被同时 @ 时串行排队回复', app.includes('let aiReplyChain = Promise.resolve();') && app.includes('function aiEnqueueReply(fn)') && app.includes('aiEnqueueReply(() => aiReplyIntoGroup(ai, g.id, message.text))') && app.includes('aiEnqueueReply(() => aiReplyIntoRoom(ai, roomId, message.text))'));
check('活动资源进入 APK', sync.includes('v36-newyear.css') && sync.includes('newyear.js'));
check('活动远程开关复用 update.json', update.newYearEnabled === true && app.includes("xy:update-info") && ny.includes('newYearEnabled'));
check('登录成功才初始化活动', app.includes("xy:app-ready") && ny.includes("xy:app-ready"));
check('退出登录清理活动', app.includes("xy:auth-hidden") && ny.includes("xy:auth-hidden"));
check('液态玻璃导航仍接入', app.includes("l.href = 'liquid-dock.css") && app.includes("s.src = 'liquid-dock.js") && app.includes("get: () => 1.5") && !ny.includes('liquid-dock'));
check('活动包体不超过 204 KiB（v3.9.4 年度回忆册 +14KB；v3.9.5 / v3.9.6 / v3.9.7 / v3.9.8 未改活动文件）', Buffer.byteLength(ny) + Buffer.byteLength(css) <= 204 * 1024, ((Buffer.byteLength(ny) + Buffer.byteLength(css)) / 1024).toFixed(1) + ' KiB');
check('v3.9.0 跨年视觉：顶部氛围条 + 翻牌倒计时 + 年份进度条 + 飘雪', ny.includes("'ny-topbar'") && ny.includes('function refreshTopbar()') && ny.includes('function countdownCells(ms)') && ny.includes('function updateYearBar(t)') && ny.includes("'ny-snow'") && css.includes('.ny-topbar{') && css.includes('.ny-cd-cell b{') && css.includes('.ny-yearbar-fill{') && css.includes('.ny-snow i{'));
check('v3.9.0 氛围条只在 12-31 / 1-1 显示、可当天关闭、零新接口', ny.includes('function isYearEndDay(t)') && ny.includes('function isNewYearDay(t)') && ny.includes('data.topbarDismissDay !== dayKey()') && ny.includes("isYearEndDay(t) || isNewYearDay(t)") && !/topbar[^\n]{0,80}fetch/.test(ny));
check('v3.9.2 烟花许愿墙：写愿望 → 孔明灯升空 + 烟花（Canvas 本机动画、零新接口）', ny.includes('function renderWall()') && ny.includes('function wallLaunch()') && ny.includes('function wallLoop(ts)') && ny.includes('function wallDraw(s, t)') && ny.includes('function wallLight(b)') && ny.includes("actionTile('wall', '🏮', '烟花许愿墙'") && ny.includes("id: 'lantern', icon: '🏮', name: '许愿点灯人'") && ny.includes('data.wall.unshift(w)') && ny.includes("wall: renderWall") && nycss.includes('.ny-wall-canvas{') && nycss.includes('.ny-wall-item{') && nycss.includes('.ny-wall-chip{') && ny.includes('wallInfo: () =>'));
check('v3.9.2 烟花许愿墙：不自动弹键盘（textarea 默认只读 + 快捷愿望 chips）、本机存档上限 30 条', ny.includes("ta.id = 'nyWallInput'; ta.maxLength = 60; ta.rows = 2; ta.readOnly = true") && ny.includes('WALL_CHIPS') && ny.includes('if (data.wall.length > 30) data.wall.length = 30') && ny.includes('slice(0, 30)'));
check('v3.9.2 跨年一起玩：2–6 人传手机抽卡派对（真心话/大冒险/全员行动/默契投票，本机零接口）', ny.includes('const PARTY_DECK = [') && ny.includes('function renderPartySetup()') && ny.includes('function drawPartyCard()') && ny.includes('function partyVote(target)') && ny.includes('function finishParty()') && ny.includes('function renderPartyResult(s)') && ny.includes("actionTile('party', '🎉', '跨年一起玩'") && ny.includes("id: 'party', icon: '🎉', name: '派对发起人'") && ny.includes("party: renderParty") && ny.includes('partyInfo: () =>') && nycss.includes('.ny-party-card{') && nycss.includes('.ny-party-vote{') && nycss.includes('.ny-party-rankrow{'));
check('v3.9.2 跨年一起玩：名单默认只读不弹键盘、2–6 人上限、战绩只存本机', ny.includes("const PARTY_MAX = 6, PARTY_MIN = 2, PARTY_TURNS = 2") && ny.includes('input.readOnly = !partyEditing') && ny.includes('data.party = { at: s.at') && ny.includes('战绩只存在这台手机') && !/party[^\n]{0,60}fetch/.test(ny));
check('v3.9.3 零点跨年时刻：23:55 起全屏倒数 → 00:00 零点烟花齐放 + 祝福刷屏（纯本机）', ny.includes('const ZERO_AUTO_UNTIL = MIDNIGHT + 15 * 60000') && ny.includes('function zeroOpen(') && ny.includes('function zeroMidnight()') && ny.includes('function zeroStartShow()') && ny.includes('function zeroLoop(ts)') && ny.includes('function zeroBlessStart()') && ny.includes('function zeroPaintCount(') && ny.includes("'ny-zero'") && ny.includes('zeroInfo: () =>') && ny.includes("zero: () => zeroOpen(false, now() >= MIDNIGHT)") && ny.includes("'⛶ 全屏倒数', 'ny-primary', 'zero'") && css.includes('.ny-zero{position:fixed') && css.includes('.ny-zero-canvas{') && css.includes('@keyframes nyZeroFlow{') && css.includes('.ny-zero-num.is-year{'));
check('v3.9.3 零点跨年时刻：可随时去聊天不困住用户、自动只弹一次、祝福池纯本机、reduced-motion 静态降级', ny.includes("min.dataset.zero = 'min'") && ny.includes('data.zeroAutoShown = true') && ny.includes('!(zero && !zero.hidden)') && ny.includes('if (zero && !zero.hidden) { closeZero(); return true; }') && css.includes('html[data-ny-zero-open] #composer{visibility:hidden}') && css.includes('@media(prefers-reduced-motion:reduce){.ny-zero-bless{display:none}') && !/zero[^\n]{0,80}fetch/.test(ny));
check('v3.9.4 年度回忆册：7 页卡片（封面/话痨/最常去哪/认识的人/关键词/跨年纪念/写在最后）+ 本机统计零接口', ny.includes('const BOOK_PAGES = 7') && ny.includes('function renderBook()') && ny.includes('function bookGo(') && ny.includes('function onBookClick(') && ny.includes('function renderReport()') && ny.includes("actionTile('report', '📖', '2026 年度回忆册'") && ny.includes('bookInfo: () =>') && ny.includes('archiveReport') && nycss.includes('.ny-book-card{') && nycss.includes('.ny-book-dot{') && nycss.includes('.ny-book-nav{') && nycss.includes('.ny-book-track i{'));
check('v3.9.4 年度回忆册：左右滑动翻页 + 按钮 ≥44px + 回忆卡 Canvas 本机生成（memory）+ 默认不写聊天原文', ny.includes("book.addEventListener('touchstart'") && ny.includes("book.addEventListener('touchend'") && nycss.includes('min-height:44px') && ny.includes("generatePoster('memory')") && ny.includes("type === 'memory'") && ny.includes('我的年度回忆册') && ny.includes("nyBookSave") && ny.includes("nyBookPreview") && ny.includes('2026 的昕屿'));

// v3.9.5（NY-6）AI 伴侣私聊形态 v1：顶部伴侣卡 / 甜蜜气泡 / 快捷互动 / 氛围飘心（纯界面 + 本机数据，零新接口）
check('v3.9.5 AI 伴侣私聊：顶部伴侣卡（头像/称号/亲密度/在一起天数/心情）+ 快捷互动 抱抱·亲亲·想你了 + 飘心氛围', app.includes("const AI_COMP_PREFIX = 'xy_ai_comp_'") && app.includes("const AI_COMP_LEVELS = [[0, '初见'], [20, '熟悉'], [40, '亲近'], [60, '暧昧'], [80, '恋人'], [100, '灵魂伴侣']]") && app.includes("const AI_COMP_SAYS = [['抱抱 🤗', '🤗 抱抱'], ['亲亲 😘', '😘 亲亲'], ['想你了 💭', '💭 想你了']]") && app.includes('function aiCompRenderCard()') && app.includes('function aiCompStats(ai)') && app.includes('function aiCompMood(ai)') && app.includes('function aiCompApply()') && app.includes('function aiCompToggle()') && html.includes('id="aiCompCard"') && html.includes('id="aiCompAura"') && html.includes('id="aiCompChips"') && (html.match(/<i>♥<\/i>/g) || []).length === 5 && read('public/glass.css').includes('.ai-comp-card{') && read('public/glass.css').includes('.ai-comp-aura i{') && read('public/glass.css').includes('.ai-comp-chip{') && read('public/glass.css').includes('#msgAiPane.is-comp .dm-msg.is-me .dm-msg-bubble{') && read('public/glass.css').includes('position:absolute; bottom:-16px; left:var(--x,10%)') && read('public/glass.css').includes('@keyframes aiCompFloat{'));
check('v3.9.5 伴侣私聊：默认对 AI 好友生效、可一键关（本机 xy_ai_comp_）恢复普通 AI 私聊、普通好友私聊不受影响、零新接口', app.includes('function aiCompOn(ai) { return !!(ai && aiCompCfg(ai.id).off !== true); }') && app.includes("inp.placeholder = on ? '和 ta 说点什么…' : '和 AI 说点什么…'") && app.includes("if (t.dataset.aiCompToggle != null) { aiCompToggle(); return; }") && app.includes('localStorage.removeItem(AI_COMP_PREFIX + aiEditingId)') && app.includes("const list = $('#msgListPane'), pane = $('#msgChatPane'), gpane = $('#msgGroupPane'), apane = $('#msgAiPane'), mpane = $('#meetPane');") && app.includes('if (apane) apane.hidden = true;') && !/\bfetch\s*\(|XMLHttpRequest|EventSource|sendBeacon/.test(app.slice(app.indexOf('const AI_COMP_PREFIX'), app.indexOf('function aiCompInfo()'))) && !/XMLHttpRequest|EventSource|sendBeacon/.test(app.slice(app.indexOf('function aiCompInfo()'), app.indexOf('function aiBuildSystemPrompt'))));
check('v3.9.5 伴侣私聊保留液态玻璃 + 深色/降级：半透白渐变玻璃卡 + 玫红气泡 + 深色玻璃配色 + reduced-motion / fx-off 停飘心', read('public/glass.css').includes('html.xy-dark .ai-comp-card{') && read('public/glass.css').includes('html.xy-dark #msgAiPane.is-comp .dm-msg.is-me .dm-msg-bubble{') && read('public/glass.css').includes('html.xy-dark #msgAiPane.is-comp .dm-msg.ai-msg .dm-msg-bubble{') && read('public/glass.css').includes('html[data-fx-off] .ai-comp-aura{display:none}') && read('public/glass.css').includes('@media (prefers-reduced-motion:reduce){ .ai-comp-aura{display:none}') && read('public/glass.css').includes('@media (max-height:700px){') && app.includes("const comp = !!(state.aiCurrent && aiCompOn(state.aiCurrent));") && app.includes("comp ? (state.aiCurrent.name + ' ♥') : (state.aiCurrent.name + ' · AI')"));
// v3.9.6（NY-7）AI 伴侣 v2：亲密度每日累计 / 纪念日 / 早晚安问候 / 想你了气泡 / 戳一戳（全本机 localStorage，零新接口）
check('v3.9.6 伴侣 v2 亲密度：每日累计（每句 +1 / 每天第一句 +6 打卡 / 连续第 N 天 +(N-1) 最多 +7 / 上限 100）+ 称号 + 升级提示 + v3.9.5 旧档平滑迁移', app.includes("const AI_COMP_MISS_MS = 6 * 3600 * 1000;") && app.includes("const AI_COMP_POKE_LINES = ['呜哇！被戳到了～'") && app.includes('function aiCompLoad(ai)') && app.includes('if (cfg.pts == null) {') && app.includes('cfg.v = 2;') && app.includes('function aiCompStreakOf(cfg, now)') && app.includes('function aiCompAward(ai)') && app.includes('if (firstToday) want += 6;') && app.includes('if (firstToday && streak >= 2) want += Math.min(7, streak - 1);') && app.includes('cfg.days[dk] = n + 1;') && app.includes('compAward.lvUp') && app.includes("toast('💗 亲密度升级：' + compAward.prevLv + ' → ' + compAward.lv)") && app.includes('function aiCompLv(pct)') && app.includes('annivToday') && app.includes("'📅 纪念日 '") && app.includes("'🎂 纪念日快乐'") && app.includes("subTxt += ' · 🔥连续 ' + s.streak + ' 天'"));
check('v3.9.6 伴侣日常：早晚安问候条（5–11 早安 / 21–5 晚安，回一句一键发送）+ 6 小时没聊「想你了」气泡（临时显示不写聊天记录）+ 戳一戳（卡片抖一下 + 俏皮话 + 次数本机累计）', html.includes('id="aiCompDaily"') && app.includes('function aiCompGreet(now)') && app.includes('function aiCompRenderDaily()') && app.includes("if (h >= 5 && h < 11) return { kind: 'morning'") && app.includes("if (h >= 21 || h < 5) return { kind: 'night'") && app.includes("'[data-ai-comp-greet]'") && app.includes("'[data-ai-comp-poke]'") && app.includes('function aiCompPoke()') && app.includes("'想你了… 已经 ' + st.missHrs + ' 小时没来找我说话了'") && app.includes('ai-comp-poke-pill') && app.includes('cfg.pokes = (Number(cfg.pokes) || 0) + 1;') && app.includes("toast('👉 你戳了戳 ' + ai.name + ' · ' + line)"));
check('v3.9.6 伴侣 v2 保留液态玻璃 + 深色 + 短屏压缩 + 降级：早晚安条 / 戳一戳 / 纪念日 / 想你了气泡 / +N 飘字 / 抖一下 样式 + 深色变体 + ≤700 高压缩 + reduced-motion 停抖', read('public/glass.css').includes('.ai-comp-moodrow{') && read('public/glass.css').includes('.ai-comp-anniv{') && read('public/glass.css').includes('.ai-comp-poke{') && read('public/glass.css').includes('.ai-comp-daily-in{') && read('public/glass.css').includes('@keyframes aiCompPlus{') && read('public/glass.css').includes('@keyframes aiCompPoke{') && read('public/glass.css').includes('.ai-comp-miss .dm-msg-bubble{') && read('public/glass.css').includes('.ai-comp-poke-pill{flex:none;') && read('public/glass.css').includes('html.xy-dark .ai-comp-daily-in{') && read('public/glass.css').includes('html.xy-dark .ai-comp-anniv{') && read('public/glass.css').includes('.ai-comp-daily-btn{min-height:30px') && read('public/glass.css').includes('@media (prefers-reduced-motion:reduce){ .ai-comp-card.is-poked{animation:none}') && read('public/glass.css').includes('html[data-fx-off] .ai-comp-card.is-poked{animation:none}'));
// v3.9.7（NY-8）AI 伴侣 v3：面板自定义（称呼/关系/语气/气泡配色/纪念日）+ 保存即生效 + 进 prompt（纯本机 + 现有接口，零新接口）
check('v3.9.7 伴侣 v3 面板自定义：💞 伴侣设定（ta 叫你 / 你叫 ta / 关系 4 选 1 可取消 / 语气 3 档 / 气泡配色 4 套 / 纪念日日期）存本机 xy_ai_comp_<id>，保存即生效、只走现有接口', html.includes('id="aiCompSet"') && html.includes('id="aiFormCompCallMe"') && html.includes('id="aiFormCompCallTa"') && html.includes('id="aiFormCompAnniv"') && (html.match(/data-comp-rel="/g) || []).length === 4 && (html.match(/data-comp-tone="/g) || []).length === 3 && (html.match(/data-comp-theme="/g) || []).length === 4 && app.includes("const AI_COMP_RELS = [['lover', '恋人'], ['crush', '暧昧对象'], ['buddy', '青梅竹马'], ['soul', '灵魂知己']]") && app.includes("const AI_COMP_TONES = [['soft', '温柔体贴'], ['norm', '刚刚好'], ['clingy', '黏人撒娇']]") && app.includes("const AI_COMP_THEMES = [['peach', '蜜桃粉'], ['mint', '薄荷青'], ['sunset', '晚霞橙'], ['night', '星夜深空']]") && app.includes('function aiCompSyncSetUI()') && app.includes("cc.callMe = (($('#aiFormCompCallMe') || {}).value || '').trim().slice(0, 12)") && app.includes("cc.callTa = (($('#aiFormCompCallTa') || {}).value || '').trim().slice(0, 12)") && app.includes("if (/^\\d{4}-\\d{2}-\\d{2}$/.test(av))") && app.includes('aiCompSave(ai.id, cc);') && app.includes("const sb = e.target.closest('[data-ai-comp-set]')") && app.includes("$('#aiCompSet') && $('#aiCompSet').addEventListener('click'"));
check('v3.9.7 伴侣 v3 进 prompt + 称呼联动：伴侣设定只拼在 AI 伴侣私聊（sendAiMessage）的 system prompt 里，卡片名/副标题/问候/想你了 跟着变，关伴侣就不进 prompt', app.includes("const sysText = aiBuildSystemPrompt(ai) + aiCompPrompt(ai);") && (app.match(/aiBuildSystemPrompt\(ai\) \+ aiCompPrompt\(ai\)/g) || []).length === 1 && app.includes('function aiCompPrompt(ai)') && app.includes("【你和 ta 的伴侣设定】") && app.includes("你平时叫 ta「' + callTa + '」。") && app.includes("ta 叫你「' + callMe + '」。") && app.includes('AI_COMP_TONE_PROMPT[tone]') && app.includes('你们的纪念日是 ') && app.includes("el('b', 'ai-comp-name', callTa || ai.name)") && app.includes("if (relName) subTxt += ' · 💞 ' + relName;") && app.includes("(callMe ? callMe + '，' : '') + g.line") && app.includes("(callMe ? callMe + '，' : '') + '想你了… 已经 '") && app.includes("if (!ai || !aiCompOn(ai)) return '';") && app.includes("pane.setAttribute('data-comp-theme', aiCompThemeOf(aiCompCfg(ai.id)))"));
check('v3.9.7 伴侣 v3 保留液态玻璃 + 深色 + 短屏：4 套气泡配色（蜜桃粉 / 薄荷青 / 晚霞橙 / 星夜深空）各自浅色 + 深色卡片/我的气泡/等级胶囊/进度条/发送键，面板选项玻璃胶囊 + 深色 + ≤700 压缩', read('public/glass.css').includes('#msgAiPane.is-comp[data-comp-theme="mint"] .dm-msg.is-me .dm-msg-bubble{') && read('public/glass.css').includes('html.xy-dark #msgAiPane.is-comp[data-comp-theme="mint"] .ai-comp-card{') && read('public/glass.css').includes('#msgAiPane.is-comp[data-comp-theme="sunset"] .dm-msg.is-me .dm-msg-bubble{') && read('public/glass.css').includes('html.xy-dark #msgAiPane.is-comp[data-comp-theme="sunset"] .ai-comp-card{') && read('public/glass.css').includes('#msgAiPane.is-comp[data-comp-theme="night"] .dm-msg.is-me .dm-msg-bubble{') && read('public/glass.css').includes('html.xy-dark #msgAiPane.is-comp[data-comp-theme="night"] .ai-comp-card{') && read('public/glass.css').includes('.ai-comp-opt.is-on{') && read('public/glass.css').includes('html.xy-dark .ai-comp-opt{') && read('public/glass.css').includes('.ai-comp-anniv::after{content:') && read('public/glass.css').includes('.ai-comp-set-row{display:flex;') && read('public/glass.css').includes('.ai-comp-opt{min-height:34px;'));
// v3.9.8（NY-9）交友广场 v1：跨年找搭子（消息中心入口 + 找搭子卡片 + 看资料/加好友/私聊；纯前端 + 现有接口，零新接口）
check('v3.9.8 交友广场 v1 入口与面板：消息中心「交友广场 · 跨年找搭子」入口（好友页也有）+ #meetPane 面板（找搭子列表 / 想聊天的人 / 发卡片表单 6 标签 + 60 字 + 计数）', html.includes('id="btnMeetEntry"') && html.includes('id="btnMeetFromFriends"') && html.includes('id="meetPane"') && html.includes('id="meetBuddyList"') && html.includes('id="meetChatList"') && html.includes('id="meetCompose"') && html.includes('id="meetText"') && html.includes('data-meet-tag="🎆 跨年倒数"') && (html.match(/data-meet-tag=/g) || []).length === 6);
check('v3.9.8 交友广场 v1 逻辑：只用现有接口（/api/bottles 发卡片带标签、/api/bottles/plaza?limit=60、/api/users/:id/profile、/api/bottles/:id DELETE）+ 互斥打开面板 + 返回键 + 防重复提交', app.includes("const MEET_TAG_PREFIX = '【跨年找搭子】';") && app.includes('function meetParseBuddy(text)') && app.includes('function renderMeet()') && app.includes('async function openMeet()') && app.includes('function closeMeet()') && app.includes('async function meetPostCard()') && app.includes("api('/api/bottles/plaza?limit=60')") && app.includes("api('/api/bottles', { method: 'POST', body: { text, mood: '想聊天', ttlDays: 3 } })") && app.includes('if (state.meetPosting) return;') && app.includes('openUserProfile(pf.dataset.meetProfile') && app.includes('state.meetOpen') && app.includes('if (state.view === \'messages\' && state.meetOpen) { closeMeet(); return true; }') && !app.includes('/api/meet') && !read('server.js').includes('/api/meet'));
check('v3.9.8 交友广场 v1 保留液态玻璃 + 深色 + 手机端：入口玻璃卡 / 找搭子卡片 / 标签胶囊选中 / 表单 / 深色覆盖 / ≤720 与 ≤700 高压缩', read('public/glass.css').includes('.meet-entry{') && read('public/glass.css').includes('.meet-card{') && read('public/glass.css').includes('.meet-tag.is-on{') && read('public/glass.css').includes('html.xy-dark .meet-card{') && read('public/glass.css').includes('html.xy-dark .meet-entry{') && read('public/glass.css').includes('@media (max-width:720px){\n  .meet-body{') && read('public/glass.css').includes('@media (max-height:700px){\n  .meet-body{') && read('public/glass.css').includes('@media (prefers-reduced-motion:reduce){ .meet-entry:active{transform:none} }'));


check('活动无网络请求 API', !/\bfetch\s*\(|XMLHttpRequest|EventSource|sendBeacon|WebSocket\s*\(/.test(ny));
check('活动不读取令牌或 Cookie', !/lh_token|Authorization|document\.cookie|state\.token/.test(ny));
check('活动不写服务器数据库', !/\/data\/db|\/api\/admin|\/api\/auth|saveDb\s*\(/.test(ny));
check('活动无周期网络定时器', !/setInterval\s*\(/.test(ny));
check('活动无原生弹窗', !/\b(alert|confirm|prompt)\s*\(/.test(ny));
check('活动仅一处静态模板 innerHTML', (ny.match(/\.innerHTML\s*=/g) || []).length === 1 && ny.includes('root.innerHTML = STATIC_MARKUP'));
check('倒数固定北京时间', ny.includes("Date.parse('2027-01-01T00:00:00+08:00')"));
check('烟花性能上限', ny.includes('maxParticles: 48') && ny.includes('fxDprCap: 1.25') && ny.includes('elapsed >= 3600'));
check('后台暂停与恢复', (ny.match(/visibilitychange/g) || []).length >= 1 && ny.includes('document.hidden'));
check('减少动态效果支持', css.includes('@media(prefers-reduced-motion:reduce)') && ny.includes('prefers-reduced-motion: reduce'));
check('本地音乐资源存在', fs.existsSync(path.join(ROOT, 'public/music/haishishanmeng.mp3')));
check('视频气泡不预载', app.includes("v.preload = 'none'"));
check('房间列表签名去重', app.includes('roomListSignature()') && app.includes('mobileRoomRenderSignature'));
check('在线成员 80ms 合并', app.includes('queuePresenceRender(80)') && app.includes('presencePendingSig'));
check('输入框高度合帧', app.includes('autoGrowRaf = requestAnimationFrame'));
function fnBody(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) return '';
  let i = src.indexOf('(', start), paren = 0, mode = '';
  for (; i < src.length; i++) {
    const ch = src[i], nx = src[i + 1];
    if (mode === 'line') { if (ch === '\n') mode = ''; continue; }
    if (mode === 'block') { if (ch === '*' && nx === '/') { mode = ''; i++; } continue; }
    if (mode) { if (ch === '\\') { i++; continue; } if (ch === mode) mode = ''; continue; }
    if (ch === '/' && nx === '/') { mode = 'line'; i++; continue; }
    if (ch === '/' && nx === '*') { mode = 'block'; i++; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { mode = ch; continue; }
    if (ch === '(') paren++;
    else if (ch === ')') { paren--; if (!paren) { i++; break; } }
  }
  const open = src.indexOf('{', i);
  if (open < 0) return '';
  let depth = 0;
  mode = '';
  for (let j = open; j < src.length; j++) {
    const ch = src[j], nx = src[j + 1];
    if (mode === 'line') { if (ch === '\n') mode = ''; continue; }
    if (mode === 'block') { if (ch === '*' && nx === '/') { mode = ''; j++; } continue; }
    if (mode) { if (ch === '\\') { j++; continue; } if (ch === mode) mode = ''; continue; }
    if (ch === '/' && nx === '/') { mode = 'line'; j++; continue; }
    if (ch === '/' && nx === '*') { mode = 'block'; j++; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { mode = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (!depth) return src.slice(start, j + 1); }
  }
  return '';
}
const srv = read('server.js');
const oldSrv = read('dist/pre-local-archive-backup/server.js');
const bridge = read('android/app/src/main/java/com/liaohuier/app/NativeAudioBridge.java');
const recentFn = fnBody(app, 'archiveRecent');
const olderFn = fnBody(app, 'loadOlderMessages');
const bulkDelFn = fnBody(app, 'onMessagesBulkDeleted');
const clearFn = fnBody(app, 'clearLocalArchive');
const manyFn = fnBody(app, 'archiveMany');
check('本机报告最多 500 条且不整表 getAll', recentFn.includes('openCursor(ownerRange(owner), \'prev\')') && recentFn.includes('out.length >= cap') && !recentFn.includes('.getAll('));
check('本机归档按账号隔离', app.includes("createObjectStore('user_messages', { keyPath: 'key' })") && app.includes("['ownerId', 'roomId']") && app.includes("['ownerId', 'ts']") && app.includes('msgStoreKey(owner, rec.id)'));
check('清空本机只清当前账号', clearFn.includes('ownerRange(owner)') && clearFn.includes('IDBKeyRange.only(owner)') && !clearFn.includes('.clear()'));
check('切账号清空内存归档与媒体 URL', app.includes('resetArchiveSessionView()') && fnBody(app, 'resetArchiveSessionView').includes('clearMediaObjectUrls()'));
check('云端到期清理标记 cloudOnly', srv.includes('cloudOnly: true') && srv.includes("reason: 'retention'"));
check('云端批量清理不删本机屏幕记录', bulkDelFn.includes('computeHasMoreOlder()') && !bulkDelFn.includes('.remove()') && !bulkDelFn.includes('state.messages.filter'));
check('切后台回来不覆盖本机记录且保持阅读位置', !app.includes('state.messages = list;') && app.includes('const prevById = new Map(state.messages.map') && app.includes('keepScroll: !state.nearBottom'));
check('向上翻优先读本地且不被 300 条截断', olderFn.includes('localMsgsBefore(first)') && olderFn.includes('slice(-80)') && !olderFn.includes('.slice(-300)') && olderFn.includes('preloadMediaUrls'));
check('本机批量写入合并为单事务', manyFn.includes("db.transaction('user_messages', 'readwrite')") && manyFn.includes('for (const rec of clean) st.put(rec)') && !manyFn.includes('archiveMessage('));
check('本地记录包含多图字段', fnBody(app, 'archiveCleanRecord').includes('images = m.images.map(cleanMediaItem)') && fnBody(app, 'preloadMediaUrls').includes('m.images'));
check('导出导入界面与安卓原生分块桥接入', html.includes('id="btnExportLocal"') && html.includes('id="btnImportLocal"') && html.includes('id="inputArchiveFile"') && bridge.includes('beginBackupFile') && bridge.includes('appendBackupChunk') && bridge.includes('MediaStore.Downloads.EXTERNAL_CONTENT_URI') && main.includes('accept.contains("zip")'));
check('备份文件不含登录令牌', !fnBody(app, 'exportLocalArchive').includes('state.token') && !fnBody(app, 'exportLocalArchive').includes('lh_token'));
check('按钮绑定有防重复保护', fnBody(app, 'bindV25Inputs').includes('bindV25Inputs.done') && fnBody(app, 'bindDock').includes('bindDock.done'));
const countRe = (s, re) => (s.match(re) || []).length;
check('服务端未新增定时任务（saveDb 次数只允许 v3.7 群聊/成员管理/AI 好友新增的 ≤30 处）', countRe(srv, /setInterval\s*\(/g) === countRe(oldSrv, /setInterval\s*\(/g) && countRe(srv, /saveDb\(/g) <= countRe(oldSrv, /saveDb\(/g) + 30, 'saveDb ' + countRe(srv, /saveDb\(/g) + ' vs old ' + countRe(oldSrv, /saveDb\(/g));
check('安卓返回键先处理活动', ny.includes('window.xyHandleBack = function nyBack'));
check('页面本地引用均存在', (() => {
  const refs = [...html.matchAll(/(?:src|href)="([^"?]+)(?:\?[^" ]*)?"/g)].map((m) => m[1]).filter((x) => !/^(?:https?:|data:|#)/.test(x));
  return refs.every((x) => fs.existsSync(path.join(ROOT, 'public', x)));
})());
check('CSS 大括号平衡', (css.match(/\{/g) || []).length === (css.match(/\}/g) || []).length);
// v3.6.1 登录态原生备份（装新版后 WebView 本地存储被清也能自动恢复登录）
const authBridge = read('android/app/src/main/java/com/liaohuier/app/NativeAuthBridge.java');
check('原生登录令牌备份桥已接入', main.includes('new NativeAuthBridge(this)') && main.includes('"XinyuNativeAuth"') && authBridge.includes('@JavascriptInterface') && authBridge.includes('SharedPreferences'));
check('前端接入原生登录备份', app.includes('window.XinyuNativeAuth') && app.includes('nativeAuth.restore()') && app.includes('nativeAuth.save(d.token)') && app.includes('nativeAuth.clear()'));
check('原生备份不打印令牌', !/System\.out|println|Log\.[dvewi]/.test(authBridge));
// v3.6.1 流畅度优化
const v34css = read('public/v34.css');
check('液态玻璃导航延后到主界面首帧之后加载', app.includes('queueLiquidDockLoad') && app.includes('appShownOnce = true;') && app.includes('if (appShownOnce) queueLiquidDockLoad(60);'));
check('回前台暂停动画改用 data 属性（不触发液态玻璃重绘）', app.includes("root.setAttribute('data-resuming', '1')") && !app.includes('is-resuming') && v34css.includes('html[data-resuming]'));
check('跨年活动改用 data 属性（不触发液态玻璃重绘）', ny.includes("toggleAttribute('data-ny-active'") && css.includes('html[data-ny-active]') && !ny.includes("classList.toggle('xy-ny-active'"));
check('更新卡片版本号动态跟随 APP_VERSION', app.includes('update-card-copy em') && app.includes("'技术版本 v' + APP_VERSION"));
check('更新地址使用 HTTPS', /^https:\/\//.test(update.apkUrl));
// v3.6.2 液态玻璃接管时跳过隐藏旧导航的无用动画（不触发强制回流）
check('液态玻璃接管时跳过隐藏旧导航动画', app.includes('function dockGlassActive()') && app.includes('if (dockGlassActive()) {') && app.includes('syncDockForView(false)'));
// v3.6.x 「我的」页本地统计缓存：同一账号无写入时不重复逐条扫 IndexedDB，所有写入点会失效缓存
check('本机统计有缓存且写入点会失效', app.includes('archiveStatsCache') && app.includes('function invalidateArchiveStats()') && (app.match(/invalidateArchiveStats\(\)/g) || []).length >= 6);
// v3.6.x 翻历史消息增量插入顶部（只建新批次节点，不重建已有 DOM；顺序不对自动回退全量重绘）
check('翻历史消息增量插入顶部', app.includes('function prependOlderMessages(batch)') && app.includes('if (!prependOlderMessages(batch)) renderMessages({ keepScroll: true });') && app.includes('msgList.insertBefore(frag, msgList.firstChild);'));
// v3.6.x 图片解码提示：回忆墙图片/大图查看器/头像 img 带 decoding=async（不堵主线程）
check('图片带异步解码提示', read('public/v34.js').includes('alt="回忆图片" loading="lazy" decoding="async"') && app.includes("node.className = 'viewer-img'; node.decoding = 'async';") && read('public/games-online.js').includes('alt="" decoding="async"') && read('public/voice-hall.js').includes('alt="" decoding="async"'));
// v3.6.x 滚动监听 passive：消息列表 scroll 回调不阻塞滚动线程
check('消息列表滚动监听 passive', /messagesEl\.addEventListener\('scroll',[\s\S]{0,700}?\{ passive: true \}\)/.test(app));
// v3.6.x 切视图/切房间不重建频道列表：签名只含内容，仅切高亮 class；手机频道条签名不含 last.ts
check('切视图不重建频道列表', app.includes('function syncRoomActiveState()') && app.includes('if (signature === roomRenderSignature) { syncRoomActiveState(); return; }') && app.includes('function mobileRoomSignature()'));
// v3.6.x 空闲定时器不重复写 DOM：输入中提示/游戏倒计时/听歌房进度内容没变就不碰页面
check('空闲定时器不重复写 DOM', app.includes("if (!line.hidden || line.textContent) { line.hidden = true; line.textContent = ''; }") && read('public/games-online.js').includes("if (el.textContent !== txt) el.textContent = txt;") && read('public/listen-room.js').includes('if (active && !document.hidden) {'));
// v3.6.x 手机端消息操作栏按需创建：气泡平时不建 7 个按钮 + 表情回应，点开才建
check('手机端消息操作栏按需创建', app.includes("body.dataset.lazyActs = '1'") && app.includes('function ensureMsgActions(row, m)') && app.includes('if (willOpen) ensureMsgActions(row, state.messages.find((x) => x.id === row.dataset.id));'));
// v3.6.x 键盘只改高度不重画液态玻璃导航：截下 dock 的 resize 回调，宽度/像素比没变就跳过（转屏/开关照常重画）
check('键盘弹起不重画液态玻璃导航', app.includes('function pulseDockResize()') && app.includes("if (type === 'resize' && typeof fn === 'function')") && app.includes('dockResizeGate.w === w && dockResizeGate.dpr === dpr'));
// v3.6.4 F1 本机未读分割线：每房间记已读点（localStorage），进房按标记插「上次看到这里」，滚动经过自动淡出，零新接口
check('本机未读分割线（上次看到这里）', app.includes("function readMarkKey(roomId) { return 'xy_read_' + roomId; }") && app.includes('function firstUnreadIndex(msgs, mark)') && app.includes('function dismissUnreadDivider()') && app.includes("const d = el('div', 'read-divider', '上次看到这里');") && app.includes('const dividerIdx = state.unreadDividerMark ? firstUnreadIndex(state.messages, state.unreadDividerMark) : -1;') && app.includes('checkUnreadDividerScroll();') && app.includes('else if (visible && state.unreadDividerSeen && nearBottom()) dismissUnreadDivider();') && read('public/glass.css').includes('.read-divider{') && read('public/glass.css').includes('html.xy-dark .read-divider{'));
// v3.6.x F2 表情最近使用：本地记最近 12 个表情/贴纸（xy_recent_pop），面板顶部「最近使用」一行，零接口
check('表情最近使用（本机 12 个）', app.includes("const RECENT_POP_KEY = 'xy_recent_pop', RECENT_POP_MAX = 12;") && app.includes('function getRecentPop()') && app.includes('function rememberPop(kind, val)') && app.includes("frag.appendChild(el('div', 'pop-recent-label', '最近使用'));") && app.includes("rememberPop(popMode, btn.dataset.insert);") && read('public/glass.css').includes('.pop-recent-label{') && read('public/glass.css').includes('.pop-recent{'));
// v3.6.6 F3 草稿按房间：切房间/退后台/关页面都保存（xy_draft_<房间id>），进房不等消息加载先恢复并提示，频道列表打「草稿」小标，零接口
check('草稿按房间（切后台保存 + 进房即恢复 + 草稿小标）', app.includes("function draftKeyFor(roomId) { return 'xy_draft_' + roomId; }") && app.includes('function hasRoomDraft(roomId)') && app.includes('function draftRoomSig()') && app.includes("if (loadRoomDraft(id)) toast('已恢复上次没发完的草稿');") && app.includes("dk = el('span', 'draft-mark', '草稿')") && app.includes("if (document.hidden) { lastHiddenAt = Date.now(); try { markRoomRead(state.currentRoomId); } catch {} try { saveRoomDraft(); } catch {} return; }") && app.includes("window.addEventListener('pagehide', () => { try { markRoomRead(state.currentRoomId); } catch {} try { saveRoomDraft(); } catch {} });") && read('public/glass.css').includes('.draft-mark{') && read('public/glass.css').includes('.mroom-chip .draft-mark{'));
// v3.6.7 F4 手机长按消息菜单：长按 500ms 底部弹大按钮菜单（复制文字 / 引用 / 收藏 / 撤回 / 删除），复用现有操作栏按钮，零接口
check('手机长按消息菜单（复制 / 引用 / 收藏 / 撤回）', app.includes('const MSG_LP_MS = 500;') && app.includes('function openMsgSheet(row, m)') && app.includes("addItem('复制文字', 'copy')") && app.includes("addItem('引用这条消息', 'reply')") && app.includes('async function copyMessageText(text)') && app.includes("msgList.addEventListener('touchstart', (e) => {") && app.includes('function copyTextFallback(text)') && read('public/glass.css').includes('.msg-sheet-mask{') && read('public/glass.css').includes('.msg-sheet-item{') && read('public/glass.css').includes('html.xy-dark .msg-sheet{'));
// v3.7.0 ① 消息中心：私聊改整窗（不再弹半窗口）+ 会话/消息时间显示，侧栏与手机底栏「消息」入口
check('消息中心私聊整窗（不再弹半窗口 + 时间显示）', html.includes('id="messagesView"') && html.includes('id="msgChatPane"') && html.includes('id="btnMsgBack"') && !html.includes('id="dmPanel"') && html.includes('data-mtab="messages"') && app.includes('async function showMessages()') && app.includes('function resetDmState()') && app.includes('function fmtMsgStamp(ts)') && app.includes("frag.appendChild(el('div', 'day-sep dm-day-sep', fmtDay(m.ts)));") && app.includes("const top = el('div', 'dm-conv-top');") && read('public/glass.css').includes('.messages-view{') && read('public/glass.css').includes('.msg-chat-head{'));
// v3.7 ② 群聊：消息中心里的群聊（建群/拉人/移出/退群/解散 + 群消息落库走 SSE + 每人最多 5 个群聊/3 个频道）
check('群聊（建群/成员/解散 + 配额 5 群 3 频道）', read('server.js').includes("const MAX_GROUPS_PER_USER = 5;") && read('server.js').includes("const MAX_ROOMS_PER_USER = 3;") && read('server.js').includes("if (m === 'GET' && p === '/api/groups')") && read('server.js').includes("if (m === 'POST' && p === '/api/groups')") && read('server.js').includes("/^\\/api\\/groups\\/([A-Za-z0-9_\\-]+)\\/messages$/") && read('server.js').includes("/^\\/api\\/groups\\/([A-Za-z0-9_\\-]+)\\/(members|kick|leave|disband)$/") && read('server.js').includes("sendToUser(uid, 'group:message'") && read('server.js').includes("db.rooms.filter((r) => r.createdBy === a.user.id).length >= MAX_ROOMS_PER_USER") && html.includes('id="msgGroups"') && html.includes('id="msgGroupPane"') && html.includes('id="grpCreateModal"') && html.includes('id="grpMembersModal"') && app.includes('async function loadGroups(silent)') && app.includes('async function openGroup(g)') && app.includes('function renderGroupList()') && app.includes('async function submitGroupCreate()') && app.includes('async function groupKickMember(uid)') && app.includes('async function groupLeave()') && app.includes('async function groupDisband()') && app.includes("es.addEventListener('group:message'") && read('public/glass.css').includes('.grp-modal{') && read('public/glass.css').includes('.grp-row{'));
// v3.7 ③ AI 好友：服务器只存身份/人设/谁能@（配置与聊天记录只存本机），群聊/频道可拉 AI，@它由主人手机本地跑
check('AI 好友（服务器身份 + 本地配置/聊天 + 12h 归档 + 谁能@ + 群聊/频道@AI）', read('server.js').includes("const MAX_AI_FRIENDS = 10;") && read('server.js').includes("if (m === 'GET' && p === '/api/ai-friends')") && read('server.js').includes("/^\\/api\\/ai-friends\\/([A-Za-z0-9_\\-]+)\\/(update|delete|block)$/") && read('server.js').includes("/^\\/api\\/admin\\/ai-friends\\/([A-Za-z0-9_\\-]+)\\/ban$/") && read('server.js').includes("/^\\/api\\/groups\\/([A-Za-z0-9_\\-]+)\\/ai$/") && read('server.js').includes("/^\\/api\\/groups\\/([A-Za-z0-9_\\-]+)\\/ai-messages$/") && read('server.js').includes("/^\\/api\\/rooms\\/([A-Za-z0-9_\\-]+)\\/ai$/") && read('server.js').includes("/^\\/api\\/rooms\\/([A-Za-z0-9_\\-]+)\\/ai-messages$/") && read('server.js').includes('function aiAtAllowed(ai, userId)') && read('server.js').includes('ai: !!m.ai,') && read('server.js').includes('aiMembers: (Array.isArray(room.aiMembers)') && html.includes('id="msgAis"') && html.includes('id="msgAiPane"') && html.includes('id="aiPanelModal"') && html.includes('id="roomAiModal"') && html.includes('id="btnRoomAi"') && html.includes('id="roomAiChips"') && app.includes("const AI_ARC_EVERY = 12 * 3600 * 1000") && app.includes('function aiArchiveTick()') && app.includes('async function sendAiMessage(text)') && app.includes('async function aiFetchModels(base, key)') && app.includes('async function aiPanelTest()') && app.includes('function aiCanAt(ai, userId)') && app.includes('function aiTriggerInGroup(g, message)') && app.includes('function aiTriggerInRoom(roomId, message)') && app.includes("const AI_OC_DEFAULT_BASE = 'http://127.0.0.1:4097/v1'") && app.includes('AI_CTX_MIN = 8192, AI_CTX_MAX = 104857600') && read('public/glass.css').includes('.ai-avatar-sm {') && !read('server.js').includes('ai.baseUrl') && !read('server.js').includes('ai.apiKey') && !read('server.js').includes('aiChat'));
// v3.8.7 ① 私聊/群聊发送失败「重试」气泡（零新接口，复用原发消息接口）
check('私聊失败气泡 + 重试（deliverDmMessage）', app.includes('async function deliverDmMessage(text)') && app.includes('pend._pending = false; pend._failed = true;') && app.includes('data-dm-retry') && app.includes("' is-failed'") && html.includes('id="dmMessages"'));
check('群聊失败气泡 + 重试（deliverGroupMessage）', app.includes('async function deliverGroupMessage(text)') && app.includes('data-grp-retry') && app.includes('#grpMessages'));
// v3.8.7 ② 图片查看器双指缩放 / 双击 / 放大后拖动
check('图片查看器支持双指缩放 + 双击放大复原', app.includes('function initViewerSwipe()') && app.includes('window.xyViewerResetZoom') && app.includes('touchstart') && app.includes('is-zoomed') && read('public/glass.css').includes('.viewer-body{touch-action:none}'));
// v3.8.7 ③ 跨零点自动刷新日期分隔（本机定时器 60s，零接口）
check('跨零点日期分隔自动刷新', app.includes('function checkDayRollover()') && app.includes('setInterval(checkDayRollover, 60000)') && app.includes('let lastDayKey = dayKey(Date.now());'));
// v3.8.7 ④ 快捷短语（本机 localStorage，最多 8 条）
check('快捷短语（本机 8 条 + ＋面板入口）', app.includes("QUICK_KEY = 'xy_quick_phrases_v1'") && app.includes('QUICK_MAX = 8') && app.includes('function openQuickSheet()') && html.includes('data-attach="quick"') && html.includes('id="quickMask"') && html.includes('id="quickList"'));
// v3.8.7 ⑤ 浅色/蜜桃主题次要文字对比度提升（sub-ink / ink-3 加深，深色不变）
check('浅色/蜜桃次要文字对比度达标（≥4.5）', read('public/glass.css').includes('--ink-3:#5F748C;') && read('public/glass.css').includes('--sub-ink:rgba(50,80,108,.86);') && read('public/glass.css').includes('--ink-3:#856071;') && read('public/glass.css').includes('--sub-ink:rgba(96,56,72,.86);'));
if (releaseMode) {
  check('正式包不再指向 v3.9.7（AI 伴侣 v3 面板自定义）的旧 CDN', update.apkUrl !== 'https://aka.doubaocdn.com/s/nSGyDwUyic' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/nSGyDwUyic' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/ewi7TVmkUN' && update.apkUrl !== 'https://aka.doubaocdn.com/s/ewi7TVmkUN');
  check('正式包不再指向 v3.9.6（AI 伴侣 v2 亲密度与日常）的旧 CDN', update.apkUrl !== 'https://aka.doubaocdn.com/s/qcTyedMfKG' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/qcTyedMfKG' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/pVVHfr6Vsv' && update.apkUrl !== 'https://aka.doubaocdn.com/s/pVVHfr6Vsv');
  check('正式包不再指向 v3.9.5（AI 伴侣私聊形态 v1）的旧 CDN', update.apkUrl !== 'https://aka.doubaocdn.com/s/KZJ6gs0jF9' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/KZJ6gs0jF9' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/W8pyxxs9Zw' && update.apkUrl !== 'https://aka.doubaocdn.com/s/W8pyxxs9Zw');
  check('正式包不再指向 v3.9.4（2026 年度回忆册）的旧 CDN', update.apkUrl !== 'https://aka.doubaocdn.com/s/XURKgl8iFO' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/XURKgl8iFO' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/IBTGgyiU5N' && update.apkUrl !== 'https://aka.doubaocdn.com/s/IBTGgyiU5N');
  check('正式包不再指向 v3.9.3（零点跨年时刻）的旧 CDN', update.apkUrl !== 'https://aka.doubaocdn.com/s/ubHcTac9Ql' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/ubHcTac9Ql' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/AiSFGoxgDy' && update.apkUrl !== 'https://aka.doubaocdn.com/s/AiSFGoxgDy');
  check('正式包不再指向 v3.9.2（跨年一起玩）的旧 CDN', update.apkUrl !== 'https://aka.doubaocdn.com/s/7CfnA0SAUJ' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/7CfnA0SAUJ' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/UsOAJIEe9a' && update.apkUrl !== 'https://aka.doubaocdn.com/s/UsOAJIEe9a');
  check('正式包不再指向 v3.9.2 的旧 CDN', update.apkUrl !== 'https://aka.doubaocdn.com/s/ZBFB2P8FGR' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/ZBFB2P8FGR' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/qhrUA0giev' && update.apkUrl !== 'https://aka.doubaocdn.com/s/qhrUA0giev');
  check('正式包不再指向 v3.9.2 的旧 CDN', update.apkUrl !== 'https://aka.doubaocdn.com/s/12FMVrntzE' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/12FMVrntzE' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/bTUYxRSl1k' && update.apkUrl !== 'https://aka.doubaocdn.com/s/bTUYxRSl1k');
  check('正式包不再指向 v3.8.9 的旧 CDN', update.apkUrl !== 'https://aka.doubaocdn.com/s/HWdbZQvTHO' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/FvH0rC4kUF');
  check('正式包不再指向旧 3.5.0 ~ 3.8.3 的 CDN', update.apkUrl !== 'https://aka.doubaocdn.com/s/OvYk2xVOWO' && update.apkUrl !== 'https://aka.doubaocdn.com/s/cVHktldxBU' && update.apkUrl !== 'https://aka.doubaocdn.com/s/8ZRkE2yrUl' && update.apkUrl !== 'https://aka.doubaocdn.com/s/D6ky26klBN' && update.apkUrl !== 'https://aka.doubaocdn.com/s/MfkkQ9of6t' && update.apkUrl !== 'https://aka.doubaocdn.com/s/jXX9G2PVjL' && update.apkUrl !== 'https://aka.doubaocdn.com/s/6Hk3gso6KC' && update.apkUrl !== 'https://aka.doubaocdn.com/s/rRcYEEJont' && update.apkUrl !== 'https://aka.doubaocdn.com/s/KJzRAOKLlk' && update.apkUrl !== 'https://aka.doubaocdn.com/s/SVVUmWyHnP' && update.apkUrl !== 'https://aka.doubaocdn.com/s/mHzXr1z33C' && update.apkUrl !== 'https://aka.doubaocdn.com/s/onRcnt4bVF' && update.apkUrl !== 'https://aka.doubaocdn.com/s/qTawj7UTvX' && update.apkUrl !== 'https://aka.doubaocdn.com/s/0VixwC38XU' && update.apkUrl !== 'https://aka.doubaocdn.com/s/9GYH6xef4e' && update.apkUrl !== 'https://aka.doubaocdn.com/s/KuLuRPupKr' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/rRcYEEJont' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/KJzRAOKLlk' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/SVVUmWyHnP' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/mHzXr1z33C' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/onRcnt4bVF' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/qTawj7UTvX' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/0VixwC38XU' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/9GYH6xef4e' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/5u7pvPvKv7' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/rRcYEEJont' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/KJzRAOKLlk' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/SVVUmWyHnP' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/mHzXr1z33C' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/onRcnt4bVF' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/qTawj7UTvX' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/0VixwC38XU' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/9GYH6xef4e' && update.apkUrl !== 'https://aka.doubaocdn.com/s/tb8Fa5DMwq' && update.apkUrl !== 'https://aka.doubaocdn.com/s/ZmJ1HB8Oxc' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/tb8Fa5DMwq' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/ZmJ1HB8Oxc' && update.apkUrl !== 'https://aka.doubaocdn.com/s/QruHVfCHhJ' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/QruHVfCHhJ' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/vlNRYVPfY5' && update.apkUrl !== 'https://aka.doubaocdn.com/s/18GRGVFXHS' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/18GRGVFXHS' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/BGhx5bAkiL' && update.apkUrl !== 'https://aka.doubaocdn.com/s/BGhx5bAkiL' && update.apkUrl !== 'https://aka.doubaocdn.com/s/WZfmPBYUuL' && update.apkUrlFull !== 'https://aka.doubaocdn.com/s/WZfmPBYUuL' && update.apkUrlLite !== 'https://aka.doubaocdn.com/s/uZIRejMqVq' && update.apkUrl !== 'https://aka.doubaocdn.com/s/uZIRejMqVq');
  /* v3.8.1 起双版本包：轻量版（无 OpenCode） + 内置 OpenCode 版（full，内置 4 个 liboc*.so） */
  const apkLite = path.join(ROOT, 'dist/xinyu-v3.9.8-lite-official-1.0.apk');
  const apkFull = path.join(ROOT, 'dist/xinyu-v3.9.8-full-official-1.0.apk');
  check('轻量版 APK 已生成（不含 OpenCode）', fs.existsSync(apkLite) && fs.statSync(apkLite).size > 1000000 && fs.statSync(apkLite).size < 60 * 1024 * 1024, fs.existsSync(apkLite) ? fs.statSync(apkLite).size + ' bytes' : 'missing');
  check('内置 OpenCode 版 APK 已生成（约 260MB 级）', fs.existsSync(apkFull) && fs.statSync(apkFull).size > 60 * 1024 * 1024, fs.existsSync(apkFull) ? fs.statSync(apkFull).size + ' bytes' : 'missing');
  for (const [nm, apk] of [['lite', apkLite], ['full', apkFull]]) {
    if (!fs.existsSync(apk)) continue;
    const sha = crypto.createHash('sha256').update(fs.readFileSync(apk)).digest('hex');
    const manifest = path.join(ROOT, 'dist/xinyu-v3.9.8-' + nm + '-official-1.0.sha256');
    check('APK SHA256 校验文件（' + nm + '）', fs.existsSync(manifest) && read('dist/xinyu-v3.9.8-' + nm + '-official-1.0.sha256').includes(sha), sha);
  }
}
const failed = results.filter((x) => !x.ok);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
if (failed.length) { console.error('Static audit failed: ' + failed.map((x) => x.name).join(', ')); process.exit(1); }
