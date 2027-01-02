# 昕屿 XIN ISLE · 聊天室（v4.6.19 · 正式版 1.0 · 📱 每日提问 / 悄悄话打开不突然弹键盘 + 🎪 整点大事件 4 场 / 36 题库 · 📌 动态广场只看好友 · 🖼 名场面卡 · 📓 ta 的日常 · 🏝️ 3D 小岛 · ❤️ AI 伴侣 2.0（主动留言 · 记忆卡 · 小情绪）+ 🎨 懒加载瘦身）

## v4.6.19 / V4-22 · 手机输入弹层不再突然弹键盘（2027-01-02）

> 在 390×844 触屏环境实测复现：打开「每日提问」后焦点直接落在 `v34CardInput`，打开「悄悄话纸条」后落在 `v34WhisperInput`，手机容易立即弹出键盘遮住问题和纸条。原因不是布局，而是两处弹层打开时主动执行了 `inp.focus()`。

- **改了什么**：只改 `public/v34.js` 两处打开弹层时的焦点处理，新增 `focusComposeOnOpen()`：只有 `(hover: hover) and (pointer: fine)` 的鼠标桌面环境才打开即聚焦；触屏手机先展示完整内容，用户手动点输入框后才聚焦。
- **旧逻辑保留**：手动点输入框仍可正常输入；空回答 / 空纸条点提交后，原来的聚焦与中文提示不变；电脑鼠标端保留打开即可输入。零新接口、零新服务器定时任务、不多写数据库，v34 仍按需加载，液态玻璃和首屏资源清单不变。
- **手机探针**：`.testdata/probe-v4619-noautokeyboard.cjs` **23/23**：390×844 浅色 + 360×640 深色，两类弹层打开均不自动聚焦、输入区完整、手动输入正常、空内容校验正常、关闭无残留焦点、0 横向溢出、0 pageerror；模拟 fine pointer 验证桌面两处自动聚焦保留。
- **回归**：V4-21 18/18 · V4-20 12/12 · V4-19 41/41 · V4-18 38/38 · V4-17 35/35 · V4-16 30/30 · V4-15 35/35 · V4-4 懒加载 26/26；e2e-newyear 22/22 · e2e-local-archive 19/19 · e2e-login-restore 5/5。perf：boot 291ms、dockReady 711ms、60.4fps、jank 0%、idle longTasks 0、pageErrors []。
- **审计 / 发布**：audit **285/285**、`--release` **303/303**；双 APK `4.6.19 / vc 111`，lite 26,549,218B（liboc 0）/ full 155,710,137B（liboc 4），原签名证书不变，CDN 下载字节与 SHA-256 均和本地一致，`update.json` 已回填新双包及哈希链接。
- **线上 / 备份 / 同步**：Altare 先备份线上 v4.6.18 的 app / index / update / v34.js / server 五文件到 `dist/pre-release-online-backup/pre-v4619-live/`，再部署同五文件；读回 **5/5 sha-match**、restart ok，两域名线上复核 **16/16 ALL PASS**。GitHub 走站点 bundle + `apply-v4619.yml` workflow，同步后按 commit 核验 raw。


轻量纸张感 UI 聊天室 + 零依赖 Node 后端 + SSE 实时推送 + 安卓客户端。
v2.3 更名为 **昕屿**，默认「晨雾书页」主题、可切换「粉霞手账」，新增 **漂流瓶 / 好友 / 本地合成音乐电台**，并去掉高开销玻璃与大面积动画以降低卡顿。

- **聊天客户端（网页 / 安卓软件内）**：登录 / 注册、改昵称、改密码、退出登录；多房间、实时在线成员、「正在输入」、引用回复、搜索、表情贴纸、公告横幅、禁言 / 全站只读提示；**漂流瓶**（扔 / 捡 / 回复 / 删除 / 加好友）、**好友系统**（申请、同意、拒绝、解除）、**昕屿电台**（6 首浏览器本地合成曲目、歌词、进度、音量、收藏、播放模式）；双主题一键切换并记住选择。
- **服务器后端（Railway）**：账号、会话、消息、房间、设置、审计日志全部存在服务器；密码使用 `scrypt` 加盐哈希，会话 token 只存 `sha256`。
- **后台管理 `/admin`**：概览、用户管理（封禁 / 解封、禁言 / 解禁、设 / 取消管理员、强制下线、重置密码、新建账号、删除账号）、消息管理（全站检索 / 删除任意消息）、**漂流瓶管理（查看 / 删除违规漂流瓶）**、房间管理、公告与设置、操作日志。
- **安卓 APK**：把聊天前端 UI 打进安装包，接口指向线上后端；点「管理后台」会跳到系统浏览器打开网页后台。

```
liaohuier/
├── server.js                  # 后端：静态文件 + 账号 / 聊天 / 游戏 / 语音 / 积分 / 通知 API + SSE + JSON 存储（零依赖）
├── notify.js                  # 系统通知中心：好友申请、组队邀请、漂流瓶互动统一收集
├── public/
│   ├── index.html             # 聊天客户端（登录 / 注册 + 聊天 UI）
│   ├── app.js                 # 登录态、聊天、SSE、资料弹层、禁言 / 只读状态
│   ├── styles.css             # 晨雾书页 / 粉霞手账双主题（纯 CSS，无背景模糊）
│   ├── config.js              # window.LH_API_BASE（网页版为空字符串，安卓包内为 Railway 地址）
│   ├── admin.html             # 服务器后台管理页面
│   ├── admin.css
│   ├── admin.js
│   └── favicon.svg
├── android/                   # 安卓 WebView 壳工程（Java + Gradle 8.7 + AGP 8.6.1，无第三方依赖）
│   ├── sync-assets.sh         # 把 public/ 聊天前端同步到 assets/www 并写入线上地址
│   └── app/src/main/assets/www/
├── dist/
│   └── xinyu-v3.4.0.apk       # 可直接安装的安卓安装包（debug 签名）
├── Dockerfile                 # Railway 容器部署
├── package.json
└── data/                      # 本地运行时生成的 db.json（已 gitignore）
```


## 🏁 v4.0 大版本收官（2027-01-01 12:40 → 2027-01-02 00:35，v4.4.0）

- **7 个版本全部发布**：v4.0.0 → v4.4.0（versionCode 83 → 89，连续无跳号），你点头的 5 件大事 + 收官全部完成（Backlog V4-1 ~ V4-8 全打勾）。
- **五大块成果**：① **AI 伴侣 2.0**（V4-1 主动留言 v4.0.0 · V4-2 记忆卡 v4.0.1 · V4-3 小情绪 v4.0.2 —— ta 会在你不在时留话、记得你说过的事、会委屈闹别扭吃醋也会被哄好，纯本机零新接口）；② **3D 小岛**（V4-4 v4.1.0 —— 每个人一块地 + 岛心大广场：我的小屋 / AI 伴侣小屋 / 3 位好友小屋 / 3 块空地 + 灯塔 · 许愿树 · 公告牌 · 邮筒，three.js 本地按需加载）；③ **全站整点大事件**（V4-5 v4.2.0 —— 每天 20:00 整点抢答 / 21:00 猜歌名 / 22:00 拼手速，全站同一场 3 分钟 6 题 + 实时前 10 榜 + 冠军限时称号；同版顺手修好「有人访问网站提示来源不被允许」：用 http:// 打开会自动跳到 https://）；④ **动态广场**（V4-6 v4.3.0 —— 只存在 24 小时的图文流：发一句话 / 配一张 ≤300KB 的图 → 点赞 · 评论 → 24 小时到点连图一起消失）；⑤ **首屏懒加载瘦身**（V4-7 v4.4.0 —— 首屏只加载 app.js + 4 个基础样式，8 个模块点进去才加载，启动 447→285ms、长任务 156→113ms，液态玻璃不动）。
- **最终版 APK（v4.4.0 · vc 89）**：内置 OpenCode 版（full，148.3MB）https://aka.doubaocdn.com/s/zMYXAbSvVl ｜ 轻量版（lite，25.1MB）https://aka.doubaocdn.com/s/v2N2MxMFnm
- **收官数据**：audit 222/222、`--release` 240/240、新探针 7 个全过（v400-pro 16/16 · v401-mem 16/16 · v402-emo 15/15 · v410-island 25/25 · v420-hourly 21/21 · v430-plaza 36/36 · v440-lazy 26/26）+ 旧探针全回归、e2e-newyear 22/22 · e2e-login-restore 5/5 · e2e-local-archive 19/19、perf-mobile boot 285ms / dockReady 709ms / 长任务 113ms / 59.7fps / jank 1%、线上两域名复核 32/32、GitHub main rawcheck 12/12。
- **完整总结**：`dist/autoloop/FINAL-v4.md`（下载表、5 件大事逐项说明、7 版本时间线、验证数据、铁律核对、下一步建议）。

## v4.6.18（V4-21 / S4 📱 连点不重复 + 积分弱网 20 秒后可重试）

- **连点实测**：390×844 浅色与 360×640 深色下，房间、私聊、群聊快速点两次发送都只产生 1 条请求、1 条消息；每日签到连点也只提交 1 次。原有频道 `state.sending`、私聊 / 群聊发送按钮禁用、积分 `busy` 防连点逻辑全部保留。
- **弱网恢复**：`public/points.js` 的请求以前没有超时，签到网络一直不返回时按钮会一直处于发送中。现在 `api()` 用 `AbortController` 在 20 秒后中止挂起请求，提示「网络有点慢，这次没完成，请再试一次」；`act()` 的 `finally` 同时恢复 `busy` 和仍在页面上的按钮，用户可以直接重试，不用刷新。计时器随请求完成 / 失败清理。
- **范围**：只改 `public/points.js` 前端请求超时与失败恢复 + 全链路版本号；零新接口、零新服务器定时任务、不多写数据库，液态玻璃和首屏资源清单不变。
- **验证**：新探针 `.testdata/probe-v4618-sendguard.cjs` **18/18**（两种手机尺寸连点 + 390 真 20 秒挂起恢复；截图 `dist/v4.6.18-test-evidence/v4618-sendguard-points-{390,360-dark}.png`、`v4618-points-timeout-recovered-390.png`）；回归 v386 全过 · v4617 12 · v4616 41 · v4615 38 · v4614 35 · v4613 30 · v4612 35 · v440 26 · e2e-newyear 22 · e2e-local-archive 19 · e2e-login-restore 5；perf 60.1fps / jank 0% / boot 317ms / dockReady 650ms；audit **282/282** · --release **300/300**。
- **APK**：versionCode 110 / 4.6.18，签名不变，lite liboc 0 / full 4；CDN 下载哈希与本地一致。
  - full 155,507,794B，sha256 `bfcaccd92ed8fbcb7031aaa0c89c51843cd5833fdc3baae2262c258bf6548ae2`：`https://aka.doubaocdn.com/s/yEUTuKUmxc`；sha 文件 `https://aka.doubaocdn.com/s/L1TGUkxE74`
  - lite 26,346,879B，sha256 `1b854240c66a68746e6cced894a17b1af02a767312f3e4084856e02145cddbed`：`https://aka.doubaocdn.com/s/komC36O037`；sha 文件 `https://aka.doubaocdn.com/s/qAuVdSAC9p`
- **线上复核**：Altare 备份 `dist/pre-release-online-backup/pre-v4618-live` → 部署 5 文件 5/5 sha-match + restart；两域名 **16/16 ALL PASS**（首次单域健康检查遇到重启瞬时 503，重试后恢复）。

## v4.6.17（V4-20 📱 手机抽屉「通知中心」少退一步）

- **用户可感知的修复**：从手机左侧抽屉点「通知中心」，现在先收起抽屉再打开通知；关闭通知直接回到聊天页，不再退回抽屉多退一步。顶栏铃铛、通知列表、已读和清空操作不变。
- **代码**：只改 `public/app.js` 的 `bindNotifyUI()`：`#btnNotifySide` 从直接绑定 `openNotify` 改为 `() => { closeDrawers(); openNotify(); }`。零新接口、零新定时器、零服务端行为改动、不多写数据库；液态玻璃与首屏资源清单不变。
- **现状巡检**：390×844 冷启动巡检其余 11 个抽屉入口全部可打开；通知入口确认存在 `sideOpen:true`，本版针对性修复，没有动等待用户拍板的 V4-13 两项。
- **手机证据**：`.testdata/probe-v4617-notifydrawer.cjs` **12/12**（390×844 浅色 / 360×640 深色；收抽屉、通知完整打开、关闭回聊天、顶栏铃铛回归、0 pageerror）；截图与 JSON 在 `dist/v4.6.17-test-evidence/`。
- **回归**：v4616 41/41 · v4615 38/38 · v4614 35/35 · v4613 30/30 · v4612 35/35 · v440 26/26 · e2e-newyear 22/22 · e2e-local-archive 19/19 · e2e-login-restore 5/5；`perf-mobile --label=v4617`：boot 249ms / dock 587ms / 60.3fps / jank 0% / idle longTasks 0 / pageErrors []。
- **审计**：`node scripts/audit-v36.cjs` **279/279**；`--release` **297/297**。
- **APK**：versionCode 109 / versionName 4.6.17，签名证书 SHA-256 仍为 `a913bcc9…de29d`；full 155,507,450B，sha256 `c3e7e56cc32fa346623fc19225d3a6405cf7d96571df43d3166977acc60f8bbb`，CDN `https://aka.doubaocdn.com/s/2jvyaGzOrM`；lite 26,346,531B，sha256 `d04e4f8416d2500035bc1fe83a67f50c44eb2059b346087185805225586dc334`，CDN `https://aka.doubaocdn.com/s/e8LMvR6rdv`。lite liboc 0 / full 4，CDN 下载哈希与本地一致。
- **线上**：Altare 先备份 v4.6.16 四文件到 `dist/pre-release-online-backup/pre-v4617-live`，写入 app.js / index.html / update.json / server.js 后读回 sha 全一致并重启；两个域名线上复核 **16/16 ALL PASS**。

## v4.6.16（V4-19 📱 修复：冷启动前 3 秒左侧抽屉里的「岛屿大厅 / 时光邮筒 / 海面音景」点了没反应 · app.js 给三个 v34 入口加「冷启动护航」）

- **修了什么**（390×844 / 360×640 手机实测，v4.4.0 懒加载后遗症第五弹）：刚打开 App 的前 ~3 秒（`v34.js` 靠空闲预热还没到）在左侧抽屉「玩法」里点这三个入口，点了没反应——诊断脚本 `.testdata/diag-v4616-entries.cjs` 拦掉 `v34.css/v34.js` 实测：点「岛屿大厅」→ `#islandOverlay` 仍 `hidden`、`v34` 仍 `idle`（抽屉纹丝不动）；点「时光邮筒」→ `#v34Modal` 仍 `hidden`；点「海面音景」→ 抽屉被关掉了、`#ambientPanel` 仍 `hidden`（什么也没打开）。稳态（v34 已加载）三个都正常打开。
- **原因**：这三个入口的 `addEventListener('click', …)` 写在按需加载的 `v34.js` 里（`#btnIslandSide` → `openIslandMap`、`#btnLettersSide` → `openLetters`、`#btnAmbient` → `openAmbient`；抽屉的 `#btnAmbientSide` 由 app.js 转发点击 `#btnAmbient`）——前 3 秒 v34 还没到，谁都没接住这次点击。
- **修法（只改 `public/app.js` 十几行判断，零新接口 / 零新定时器 / 不多写数据库）**：在首屏绑定 `#btnAmbientSide` 的位置加 `v4.6.16（V4-19）` 段——
  1. `guardV34Entry('#btnIslandSide')` / `guardV34Entry('#btnLettersSide')`：v34 还没加载好（`!xyLazyDone.v34`）时先 `stopImmediatePropagation()` 拦住，`xyLazyLoad('v34')` 把它拉过来，加载完自动 `b.click()` 补点一次（这次走 `v34.js` 原来的监听）；v34 已加载时直接 `return` 放行，行为与原来完全一致。
  2. `#btnAmbientSide`：未加载时先 `v34Then(go)`（加载完再 `closeDrawers()` + `#btnAmbient.click()`）；已加载时照旧 `go()`。
  3. 加载失败时轻提示「功能还在加载，检查网络后再点一下试试」（和 `xyLazyWhen` 同款文案）。
- **修后实测**（新探针 `.testdata/probe-v4616-coldentries.cjs`：冷场景 `addInitScript` 冻住 `requestIdleCallback` + route 拦截 v34，保证点之前 v34 确实是 `idle`、无 v34 link）：
  - 场景 A 冷启动（390×844 浅色 + 360×640 深色 × 岛屿大厅 / 时光邮筒 / 海面音景 三个入口各开一个干净上下文）：点下去 → 自动拉 v34 → 界面打开——岛屿大厅 `#islandOverlay` `hidden:false / display:flex / position:fixed / 390×844`（360×640 同理）；时光邮筒 `#v34Modal` `display:flex`、标题「时光邮筒」；海面音景 `#ambientPanel` `hidden:false / display:flex / position:fixed`；v34 就绪、只插 1 个 link / 1 个 script、0 pageerror。
  - 场景 B 稳态（正常加载 v34）：三个入口照常打开、点关闭键都能关掉、v34 仍只有 1 个 link / 1 个 script、0 pageerror。
  - 截图：`dist/v4.6.16-test-evidence/v4616-cold-island-390.png`、`v4616-cold-island-360-dark.png`、`v4616-cold-letters-390.png`、`v4616-cold-letters-360-dark.png`、`v4616-steady-after-390.png`、`v4616-steady-after-360-dark.png`。
- **验证**：新探针 **41/41**；回归 probe-v4615-profilefull 38/38 · probe-v4614-lazycompact 35/35 · probe-v4613-lazystrip 30/30 · probe-v4612-lazycss 35/35 · probe-v440-lazy 26/26 · e2e-newyear 22/22 · e2e-local-archive 19/19 · perf-mobile（boot 498ms / dockReady 981ms / 60.5fps / jank 0% / idle longTasks 0 / pageErrors []）；`node scripts/audit-v36.cjs` **277/277**（+3 条 v4.6.16 断言，另把 v4.6.1「海面音景挪进抽屉」那条的字面量断言改成匹配新的 `const go = () => { closeDrawers(); const h = $('#btnAmbient'); if (h) h.click(); };`）· `--release` **295/295**；线上双域名复核 **16/16 ALL PASS**。
- **文件**：`public/app.js` 767,310→768,469B（+ 冷启动护航段）；`public/index.html` 仅 `?v=4.6.16`×7 + 技术版本；`public/update.json`（version + notes + 三链接）；`server.js` 仅 VERSION；`public/glass.css` / `public/v34.css` 本版未改；app.js / index.html / server.js / package.json / build.gradle（vc 108）/ MainActivity / audit-v36 / e2e / perf 版本号 4.6.15→4.6.16。
- **APK**：内置 OpenCode 版 `https://aka.doubaocdn.com/s/Sj9soJcVTH`（155,507,354B sha256 `b049be2652ff272147efaaeadf0ea1b332f5333c94d70b5fb617be75a609bd72`）；轻量版 `https://aka.doubaocdn.com/s/ppjEsdu3l3`（26,346,439B sha256 `79d09fc863d017329d7db5a9b96533dcd8870f94d9ec2b5a9542ff4855358ea3`）；证书 `a913bcc9…de29d`；aapt2 vc 108 / 4.6.16；lite liboc 0 / full 4。
- **GitHub main**：v4.6.16 bundle **40 文件**（同清单，含已改的 app.js / index.html / update.json / server.js / README / audit / package.json / e2e / perf）。

## v4.6.15（V4-18 📱 修复：冷启动前 3 秒点「我的」还是半截下弹窗（卡片 743px / 底边超出屏 36px / 灰蒙层 + 拖条） · `#modalProfile` 整页全屏规则 + `profilePageIn` 入场动画 从 v34.css 挪进首屏 glass.css）

- **修了什么**（390×844 / 360×640 手机实测，v4.4.0 懒加载后遗症第四弹：`v34.css` 靠空闲预热，boot 后 ~3 秒才到）：
  1. **刚打开 App 前 ~3 秒点底部「我的」会先弹出一张半截下弹窗**：容器 `align-items:flex-end`、卡片 390×743、top 137 / bottom 880（底边超出屏幕 36px）、灰蒙层没藏、顶部小拖条（`::before`）还在、标题 20px 不是 24px、关闭键 38×38、密码框的「显示」小按钮掉到输入框下面；过 1~3 秒才「啪」地变成整页全屏。
  2. 原因：「我的」整页全屏规则（`#modalProfile { align-items: stretch; … }` / `.modal-card { width:100% !important; height:100dvh; max-height:none; border:0; border-radius:0; … animation: profilePageIn .2s … }` / `.modal-scrim { display:none }` / `.modal-head h2 { font-size:24px }` / `.modal-close` 40×40 / `.modal-foot .btn` 两列）和 `@keyframes profilePageIn` 都写在按需加载的 `v34.css` 里。
- **修法（纯 CSS 搬家，零 JS 逻辑改动）**：
  1. `public/glass.css`（首屏就加载）末尾追加 `/* ===== v4.6.15（V4-18）` 段：`@keyframes profilePageIn { from { opacity:.7; transform: translateY(16px); } to { opacity:1; transform:none; } }` + `@media (max-width: 860px) { #modalProfile … }` 整段原样搬过来；顺手把密码框「显示」小按钮的 5 条 `.pwd-wrap / .pwd-toggle` 规则（登录 / 注册 / 「我的」修改密码共用）也一起挪来。
  2. `public/v34.css` 删掉这两样，原位置各留一条 v4.6.15 指路注释；`.v34-strip > .mood-tide / .daily-card / .night-card / .ambient-tag` 胶囊、`content-visibility` 等 v34 专属规则留在原处。
- **修后实测**（新探针 `probe-v4615-profilefull` 用 route 拦截 `v34.css` / `v34.js` 模拟「冷启动前 3 秒」，390×844 浅色 + 360×640 深色）：
  - 场景 A（v34 还没到）：点「我的」= 整页全屏 `align-items:stretch` + 背景 `var(--panel)` + `.modal-scrim` display none；卡片铺满整屏 390×844（360×640 同理）top 0 / bottom 844；`::before` 拖条 display none + `profilePageIn` 动画生效；标题 24px、关闭键 40×40 贴右上（right 10）；密码框两个「显示」按钮都在输入框里；底部按钮 44 高 + 滚到底「退出登录」完整可见；点关闭键能关掉；0 pageerror。
  - 场景 B（正常加载 v34）：和冷启动签名完全一致（稳态外观没变）。
  - 截图：`dist/v4.6.15-test-evidence/v4615-profile-cold-390.png`、`v4615-profile-cold-360-dark.png`、`v4615-profile-steady-390.png`、`v4615-profile-steady-360-dark.png`、`v4615-profile-bottom-cold-390.png`。
- **验证**：新探针 `.testdata/probe-v4615-profilefull.cjs` **38/38**；回归 probe-v4614-lazycompact 35/35 · probe-v4613-lazystrip 30/30 · probe-v4612-lazycss 35/35 · probe-v440-lazy 26/26 · e2e-newyear 22/22 · e2e-local-archive 19/19 · perf-mobile 60.5fps / 0% jank / idle longTasks 0 / pageErrors []；audit **274/274**（271+3）· `--release` **292/292**（289+3）；线上双域名复核 **16/16**；GitHub rawcheck 12/12。
- **文件**：`public/glass.css` 255,037→258,161B；`public/v34.css` 26,971→25,297B；app.js / index.html / server.js / package.json / build.gradle（vc 107）/ MainActivity / update.json / audit-v36 / e2e / perf 仅版本号 4.6.14→4.6.15 与断言同步；零新接口、零新定时器、不多写数据库。
- **APK**：内置 OpenCode 版 `https://aka.doubaocdn.com/s/tU38256uKP`（155,506,858B sha256 `986d134581b767549111db9b7ff572960d88be162cb770946d9957fe30efe332`）；轻量版 `https://aka.doubaocdn.com/s/XnJXdoCx4M`（26,345,939B sha256 `460848b3c2aedcbe3d2fa24a422b71e390b6b4e37208dd39384d6ed30c0eb5ee`）
- **GitHub main**：v4.6.15 bundle **40 文件**（与 v4.6.14 同清单，含已改的 glass.css / v34.css / app.js / index.html / update.json / server.js）。

## v4.6.14（V4-17 📱 修复：冷启动前 3 秒手机聊天页还是「电脑宽松版式」+ 左滑收起过的条闪回来 · 左滑手势 / `html[data-dismiss]` 隐藏 / 音乐条 44 / 大厅横幅单行 / 置顶条 / 气泡紧凑 / 轻提示顶部 从 v34.css 挪进首屏 glass.css）

- **修了什么**（390×844 / 360×640 手机实测，v4.4.0 懒加载后遗症第三弹：`v34.css` 靠空闲预热，boot 后 ~3 秒才到）：
  1. **刚打开 App 前 ~3 秒界面是「电脑宽松版」**：音乐条 38→44px、大厅横幅两行 71px（缩成一行 42px 时整页往上跳）、置顶条、消息气泡内边距 10/14→8/12、消息间距 13→10、最大宽 88→90%、消息区高度 415→436px；3 秒后「咔」一下全变紧凑版。原因：这批 `@media (max-width:860px)` 手机端规矩写在按需加载的 `v34.css` 里，前 3 秒还没加载。
  2. **左滑收起过的条会闪回来**：`html[data-dismiss~="player"] #mobilePlayer …` 隐藏规则也写在 `v34.css`，这一会话里划掉的音乐条 / 大厅横幅 / 置顶条、左滑手势的 `transition: transform .2s` 和 `.is-swiping-out` 都在前 3 秒失效 → 划掉的条重新冒出来再消失；这时左滑也没有过渡动画。
  3. **轻提示先弹底部再跳顶部**：`.toasts` 的「移到顶栏下 60px」也写在 `v34.css`，前 3 秒提示弹在底部 164px，3 秒后位置规则到齐。顺带「平时只显示气泡，点一下才展开操作」（`.msg-acts` / `.msg-reactions` 默认 `display:none`）也在 `v34.css`。
- **修法（纯 CSS 搬家，零 JS 逻辑改动）**：
  1. `public/glass.css`（251,418→255,037B）末尾追加 `/* ===== v4.6.14（V4-17）` 段（首屏就加载）：① 左滑手势组 `#mobilePlayer, #lobbyBanner, #pinnedBanner, #v34Strip > *, #siteBanners .banner, .toast { touch-action: pan-y; will-change: transform, opacity; transition: transform .2s cubic-bezier(.2,.85,.25,1), opacity .2s ease; }` + `.is-swiping-out{pointer-events:none}` + `html[data-dismiss~="player"] #mobilePlayer … html[data-dismiss~="memoryWall"] #btnMemoryWall { display:none!important }`；② `@media (max-width:860px)` 里：音乐条 44px / 播放键 36×36 / 歌手小字隐藏，大厅横幅单行 nowrap+省略号+标签隐藏+图标 24px，置顶条，消息内边距 8px 10px 4px / 间距 10 / 最大宽 90% / 气泡 8px 12px / `.msg-acts` `.msg-reactions` 点开才显示，`.toasts` 顶部 `calc(60px + env(safe-area-inset-top))` + `.toast` 12px / 7px 11px / 14px 圆角。
  2. `public/v34.css`（29,419→26,971B）删掉这两组规则，原位置各留一条 v4.6.14 指路注释；`#modalProfile` 手机全屏、`.v34-strip > .mood-tide / .daily-card / .night-card / .ambient-tag` 胶囊、`content-visibility` 等 v34 专属规则留在原处。
- **修后实测**（新探针 `probe-v4614-lazycompact` 用 route 拦截 `v34.css` / `v34.js` 模拟「冷启动前 3 秒」，390×844 浅色 + 360×640 深色）：
  - 场景 A（v34 还没到）：音乐条高 44 / 内边距 0 6px 0 10px / 播放键 36×36 / 歌手小字 none；大厅横幅高 42 / `white-space:nowrap` / 省略号 / 标签 none / 图标 24 / 内边距 5px 8px；置顶条 margin 6px 10px 0 + padding 5px 8px；`#messages` 内边距 8px 10px 4px / `#msgList` gap 10px / 气泡 8px 12px / 消息最大宽 90%；`.msg-acts` `.msg-reactions` 默认 none、`is-actions-open` flex；`.toasts` top 60px 实际距顶 60px；`#mobilePlayer` `transition-property: transform,opacity` 0.2s + `touch-action: pan-y`；0 横向溢出。
  - 场景 A2（`sessionStorage.xy_swiped_away = ["player","lobbyBanner"]`）：`html[data-dismiss]` 读回后，v34 还没到时这两条已经 `display:none`、高 0（不闪回来）。
  - 场景 B（正常加载）：v34 ready 后数值与场景 A 完全一致（稳态外观没变）。
  - 截图：`dist/v4.6.14-test-evidence/v4614-cold-390.png`、`v4614-cold-360-dark.png`、`v4614-dismiss-390.png`、`v4614-dismiss-360-dark.png`、`v4614-steady-390.png`、`v4614-steady-360-dark.png`。
- **验证**：新探针 `.testdata/probe-v4614-lazycompact.cjs` **35/35**；回归 probe-v4613-lazystrip 30/30 · probe-v4612-lazycss 35/35 · probe-v4611-voicebanner 20/20 · probe-v440-lazy 26/26 · probe-v462-phone 19/19 · probe-v4610-head 14/14 · probe-v461-head 16/16 · probe-v450-day 17/17 · e2e-newyear 22/22 · e2e-local-archive 19/19 · perf-mobile 60.7fps / 0% jank / idle longTasks 0 / pageErrors []；audit **271/271**（267+4）· `--release` **289/289**（285+4）；线上双域名复核 **16/16**；GitHub rawcheck 12/12。
- **文件**：`public/glass.css` 251,418→255,037B；`public/v34.css` 29,419→26,971B；app.js / index.html / server.js / package.json / build.gradle（vc 106）/ MainActivity / update.json / audit-v36 / e2e / perf 仅版本号 4.6.13→4.6.14 与断言同步；零新接口、零新定时器、不多写数据库。
- **APK**：内置 OpenCode 版 `https://aka.doubaocdn.com/s/LAVraz7V68`（155,506,182B sha256 `f316979730e6867f87ff78a6acc733aa7c9715949aee4431c1462838209ea56d`）；轻量版 `https://aka.doubaocdn.com/s/CIRwH54yKm`（26,345,263B sha256 `a0c3fcdc3da26b2920c3678ca37e6c1c409fcc1b37c711c7d8185a9758b11cdc`）
- **GitHub main**：v4.6.14 bundle **40 文件**（与 v4.6.13 同清单，含已改的 glass.css / v34.css / app.js / index.html / update.json / server.js）。

## v4.6.13（V4-16 📱 修复：聊天页顶部卡片冷启动前 3 秒裸文字 + 「📌 动态广场 24h」胶囊被误写成「📌 回忆墙 24h」 · `.v34-strip` / `.memory-wall-link` 从 v34.css 挪进首屏 glass.css · `.mw-label` 缩写只限 `#btnMemoryWall`）

- **修了什么**（390×844 手机实测，聊天页顶部那排小胶囊）：
  1. **冷启动前 ~3 秒裸文字**：刚打开 App 时，顶部那排胶囊里只有一枚「📌 动态广场 24h」，但写法是 `inline-block`、圆角 0、无底色，像一行光秃秃的链接；等 ~2.5s 空闲预热把 `v34.css` 拉下来后（~2.97s ready）才变成 14px 圆角半透明玻璃胶囊。原因：`.v34-strip` 容器和 `.memory-wall-link` 胶囊样式写在按需加载的 `v34.css` 里。
  2. **手机上胶囊标签被改成「回忆墙」**：`v34.css` 的 720px 媒体查询把 `.mw-label{font-size:0}` + `.mw-label::after{content:'回忆墙'}` 套到了所有 `.mw-label`，于是「📌 动态广场 24h」这枚胶囊显示成「📌 回忆墙 24h」，和旁边真正的「🖼 回忆墙」重名。原因：缩写字规则没限定按钮。
- **修法（纯 CSS 搬家，零 JS 逻辑改动）**：
  1. `public/glass.css` 末尾追加 `/* ===== v4.6.13（V4-16）` 段（首屏就加载）：`.v34-strip{display:flex;flex-wrap:wrap;gap:7px 8px;padding:0 18px 8px;position:relative;z-index:3}` + `:empty` / `> *[hidden]`；`.memory-wall-link` 胶囊（`align-self:flex-start` · 1px 边 `var(--v34-line, rgba(255,255,255,.85))` · 玻璃底 `var(--v34-glass, rgba(255,255,255,.72))` · 字色 `var(--v34-ink, #1E3350)` · 14px 圆角 · `backdrop-filter:blur(14px)` 保留液态玻璃）+ `:active` + `b` 数字蓝色 `var(--v34-blue,#2E8DEB)` + 深色兜底 `html.xy-dark`（`rgba(28,38,58,.78)` / `#EAF3FF`）；`@media (max-width:720px)` 与 `@media (max-width:860px)` 里的 `.v34-strip` / `.memory-wall-link` 尺寸规则一并搬过来；颜色变量都没到就自动用同色兜底。
  2. `public/v34.css`（29,998→29,419B）删掉已搬走的 3 组规则（`.v34-strip` 容器 / `.memory-wall-link` 基础块 / 两处媒体查询里的对应规则），原位置留 v4.6.13 指路注释；`.v34-strip > .mood-tide / .daily-card / .night-card / .ambient-tag` 卡片专属规则留在原处。
  3. `public/v34.css` 的 `.mw-label{font-size:0}` / `.mw-label::after{content:'回忆墙';...}` 两行改成 `#btnMemoryWall .mw-label{...}` / `#btnMemoryWall .mw-label::after{...}`——缩写只给「房间回忆墙」按钮。
- **修后实测**（390×844 浅色 + 360×640 深色，新探针 `probe-v4613-lazystrip` 用 route 拦截 `v34.css` / `v34.js` 模拟「冷启动前 3 秒」）：
  - 场景 A（v34 还没到）：胶囊 `display:flex` / 14px 圆角 / 浅色底 `rgba(255,255,255,.72)`（深色 `rgba(28,38,58,.78)`）/ 字色 `rgb(30,51,80)`（深色 `rgb(234,243,255)`）/ 1px 边 / 内边距 `4px 8px` / 高 34~44 / 12px 600；strip 高 46、gap 6px；`.mw-label` 12px、文案含「动态广场」不含「回忆墙」；点胶囊能进 plaza；glass.css 规则含 `backdrop-filter:blur(14px)`。
  - 场景 B（正常加载）：boot 完胶囊已有样式，v34 ready 后样式一致；`::after` content 为 `none`；「房间回忆墙」仍 `font-size:0` + `::after: "回忆墙"` 且数字蓝色 `rgb(46,141,235)`；横滑到最右两枚胶囊文字「回忆墙 0」「动态广场 24h」都正确。
  - 截图：`dist/v4.6.13-test-evidence/v4613-strip-first3s-390.png`、`v4613-strip-first3s-360-dark.png`、`v4613-strip-ready-390.png`、`v4613-strip-ready-360-dark.png`、`v4613-strip-end-390.png`、`v4613-strip-end-360-dark.png`。
- **验证**：新探针 `.testdata/probe-v4613-lazystrip.cjs` **30/30**；回归 probe-v461-v34strip 16/16 · probe-v440-lazy 26/26 · probe-v4612-lazycss 35/35 · probe-v4611-voicebanner 20/20 · probe-v462-phone 19/19 · probe-v4610-head 14/14 · probe-v461-head 16/16 · probe-v450-day 17/17 · e2e-newyear 22/22 · e2e-local-archive 19/19；perf-mobile bootMs 506 / dockReadyMs 940 / scroll fps 60.4 / jank 1% / idle longTasks 0；audit **267/267**（+4 条 v4.6.13 断言：glass.css 带 v4.6.13 段 / v34.css 不再定义 / 缩写只给 #btnMemoryWall / 懒加载表不变且服务端零改动）· `--release` **285/285**；线上双域名复核 **16/16 ALL PASS**（`dist/v4.6.13-test-evidence/verify-online-v4613.log`）。
- **文件**：`public/glass.css` 249,487→251,418B；`public/v34.css` 29,998→29,419B；app.js / index.html / server.js / package.json / build.gradle（vc 105）/ MainActivity / update.json / audit-v36 / e2e / perf 仅版本号 4.6.12→4.6.13 与断言同步；零新接口、零新定时器、不多写数据库。
- **APK**：内置 OpenCode 版 `https://aka.doubaocdn.com/s/x5khLU6FDU`（155,505,506B sha256 `3d32f69c5d29cbbf57cca012015c26f6d9f33da7a9eab2daa84a73e56669cbaf`）；轻量版 `https://aka.doubaocdn.com/s/EWcwYpRzFu`（26,344,587B sha256 `0d2c912fe1a01fb2d436de1c8cc7666af0cea8bcb3f6ee14e3ba2a7617279c5a`）
- **GitHub main**：v4.6.13 bundle **40 文件**（与 v4.6.12 同清单，含已改的 glass.css / v34.css / app.js / index.html / update.json / server.js）`dist/site-v4.6.13.tgz`（sha256 见 STATE.md）。

## v4.6.12（V4-15 📱 修复：一起听「DJ 轮值条」在按需加载下变裸文本 + 提示条 toast 跑到屏幕外 · `.lt-dj-*` 从 v34.css 挪到 listen-room.css · 公共 `.og-toast` 从 games-online.css 挪回首屏 glass.css）

- **修了什么**：和 v4.6.11 同一类「懒加载搬家」遗留的手机端可见 bug，这次在**一起听**：
  1. 第一次进一起听时，「🎧 一起听 DJ 轮值 · 本轮 DJ」那条是**裸的**：`display:block`、圆角 0、无底色，下拉框是系统灰、按钮挤成两行（截图 `dist/v4.6.12-test-evidence/` 前诊断 `.testdata/diag-v4612-before.png`）。原因：「一起听 DJ 轮值」那 7 条 `.lt-dj-*` 规则写在 `v34.css`，而 v4.4.0 按需加载里一起听只加载 `listen-room.css`，`v34.css` 还没加载。
  2. 点「排队当 DJ」后提示条（`.og-toast`，如「已加入 DJ 轮值，播完当前轮到你」）**不显示**：它写在 `games-online.css` 里，一起听页面不加载游戏厅 CSS → `position:static`、落在屏幕最底下 844px 处，眼睛看不到；语音厅聊天里「房间号不对」的 toast 同理。
- **修法（纯 CSS 搬家，零 JS 逻辑改动）**：
  1. `public/v34.css` 删掉「/* ---------- 一起听 DJ 轮值 ---------- */」7 条 + 720px 媒体查询里的 `.lt-dj-bar`，原位置留注释；整块按原样挪到 `public/listen-room.css` 末尾（带 `/* ===== v4.6.12（V4-15）` 注释 + 自带 `@media (max-width:720px)`），颜色变量换成带兜底的 `var(--v34-ink, var(--ink))` / `var(--v34-blue, var(--accent))`（v34.css 没加载时用主题色，不靠 v34 的变量）。
  2. `public/games-online.css` 删掉 `.og-toast` / `.og-toast.is-ok` / `.og-toast.is-out` 3 条留注释 → 原样加到首屏就加载的 `public/glass.css` 末尾 `/* ===== v4.6.12（V4-15）` 段（`position:fixed;left:50%;bottom:86px;transform:translate(-50%,8px)` · 12px 圆角 · `rgba(32,50,42,.92)` 底白字 · z-index 120，显示时 `is-out` 去掉变 `translate(-50%,0)` 淡入）。
- **修后实测**（390×844 浅色 + 360×640 深色，新探针 `probe-v4612-lazycss` 用 route 拦截 v34.css/games-online.css 模拟「第一次进」）：
  - 场景 A（只加载 listen-room.css）：DJ 条 `display:flex` 一行排开、16px 圆角玻璃底 `rgba(255,255,255,.56)`（深色 `.08`）+ 1px 边、高 66px 在屏内；「本轮 DJ」12px 撑满剩余宽（flex:1）和右侧按钮同一行；歌曲数下拉 999px 圆角、高 32px；点「排队当 DJ」→ toast `position:fixed`、12px 圆角、深底白字、水平居中、离底 78px（bottom 86 − 起始 translate 8）可见。
  - 场景 B（正常加载）：一起听 DJ 条 / toast、语音厅错房间号 toast 同样正常，0 pageerror。
  - 截图：`dist/v4.6.12-test-evidence/v4612-listen-djbar-390.png`、`v4612-listen-toast-390.png`、`v4612-listen-djbar-360-dark.png`、`v4612-listen-toast-360-dark.png`、`v4612-voice-toast-390.png`、`v4612-voice-toast-360-dark.png`。
- **验证**：新探针 `.testdata/probe-v4612-lazycss.cjs` **35/35**；回归 probe-v440-lazy 26/26 · probe-v4611-voicebanner 20/20 · probe-v462-phone 19/19 · probe-v464-voice 45/45 · probe-v4610-head 14/14 · probe-v461-head 16/16 · probe-v450-day 17/17 · e2e-newyear 22/22 · e2e-local-archive 19/19；audit **263/263**（+4 条 v4.6.12 断言：glass.css 带 .og-toast / games-online.css 不再定义 / v34.css 不再留 lt-dj / listen-room.css 带 720 兜底）· `--release` **281/281**；线上双域名复核 **20/20 ALL PASS**（`dist/v4.6.12-test-evidence/verify-online-v4612.log`）。
- **文件**：`public/glass.css` 248,573→249,487B；`public/games-online.css` 27,538→27,263B；`public/v34.css` 30,894→29,998B；`public/listen-room.css` 13,905→15,449B；app.js / index.html / server.js / package.json / build.gradle（vc 104）/ MainActivity / update.json / audit-v36 / e2e / perf 仅版本号 4.6.11→4.6.12 与断言同步；零新接口、零新定时器、不多写数据库。
- **APK**：内置 OpenCode 版 `https://aka.doubaocdn.com/s/CbjWMV3zM1`（155,504,874B sha256 `2ebda7024da45154a112c55a3603abfd5331eff82c966df0b6589f6403cc593e`）；轻量版 `https://aka.doubaocdn.com/s/dSkbHROPAK`（26,343,955B sha256 `42d2953d93d2a1fb06258600a6a9744df39b44cb99400b750c98cb60e108730f`）
- **GitHub main**：v4.6.12 bundle **40 文件**（与 v4.6.11 同清单，含已改的 glass.css / games-online.css / v34.css / listen-room.css）`dist/site-v4.6.12.tgz`（sha256 见 STATE.md）。

## v4.6.11（V4-14 📱 修复：游戏厅「语音厅」入口卡在按需加载下丢样式 · `.og-voice-*` 5 条规则从 voice-hall.css 挪回 games-online.css）

- **修了什么**：v4.4.0 懒加载瘦身后留下的一个手机端可见 bug——**第一次进游戏厅**时，最上面那张「🎙️ 语音厅 · 开麦聊天」入口卡是「裸的」：🎙️ 图标被拉成整行，标题和介绍挤成一行「语音厅 · 开麦聊天开个房间，和朋友们上麦聊天，8 个麦位，最多 12 人一起连麦」，只有「先去一次语音厅再回来」才变成正常卡片（新探针 `probe-v4611-voicebanner` 第一次进游戏厅实测：`display:block`、圆角 0、无底色、图标宽 366px、`b` 和 `span` 同一行 top 279）。
  - **原因**：这张卡是 `games-online.js`（游戏厅）画的，5 条 `.og-voice-*` 样式却写在 `voice-hall.css`（语音厅）里；v4.4.0 改成按需加载后，第一次进游戏厅只加载 `games-online.css`，`voice-hall.css` 还没加载。
  - **修法（纯 CSS 搬家）**：把 `public/voice-hall.css` 里「/* 游戏厅里的语音厅入口 */」那 5 条规则（`.og-voice-banner` display:flex + 18px 圆角 + 渐变底 + 阴影 / `.og-voice-ico` 48×48 / `>div:nth-child(2)` column 两行 / `b` 15px / `span` 12.5px）整块挪到 `public/games-online.css` 末尾（带 v4.6.11 注释说明来历），`voice-hall.css` 里不再留这两条规则。`XY_LAZY` 懒加载配置没动（games 仍只带 games-online.css）。
  - **修后实测**：390×844 浅色第一次进游戏厅 → 卡片 `display:flex`、18px 圆角、渐变底、阴影；🎙️ 48×48、字号 23px；标题「语音厅 · 开麦聊天」和介绍「开个房间，和朋友们上麦聊天，8 个麦位，最多 12 人一起连麦」各占一行；卡片整块 141px 高、在屏内、无横向溢出；「进入语音厅」按钮 33px 可点（点进去语音厅正常打开、这时 voice-hall.css 才加载）→ 回游戏厅高度不变；360×640 深色同样通过。
- **验证**：新探针 `.testdata/probe-v4611-voicebanner.cjs` **20/20**（390×844 浅色 + 360×640 深色；截图 `dist/v4.6.11-test-evidence/v4611-voicebanner-390.png`、`v4611-voicebanner-360-dark.png`）；回归 probe-v440-lazy 26/26 · probe-v464-voice 45/45 · probe-v4610-head 14/14 · probe-v461-head 16/16 · probe-v450-day 17/17 · e2e-newyear 22/22 · e2e-local-archive 19/19；audit **259/259**（+2 条 v4.6.11 断言：games-online.css 带规则 / voice-hall.css 不再留）· `--release` **277/277**；线上双域名复核 **18/18 ALL PASS**
- **文件**：`public/voice-hall.css` 16,555→15,884B（删 5 条 + 注释）；`public/games-online.css` 26,266→27,538B（加回 5 条 + 6 行说明注释）；app.js / index.html / server.js / package.json / build.gradle（vc 103）/ MainActivity / update.json / audit-v36 / e2e / perf 仅版本号 4.6.10→4.6.11 与断言同步；零新接口、零新定时器、不多写数据库。
- **APK**：内置 OpenCode 版 `https://aka.doubaocdn.com/s/tkHiE3bkIu`（155,503,826B sha256 `196bf5b241435476357b83a4789dabcf2638605e6c11308b0e9982a06c929867`）；轻量版 `https://aka.doubaocdn.com/s/yn9ChkMUDu`（26,342,907B sha256 `fe609f49d23dc9c0f4589e158c59db1866c82bd4a2d1dad16de82918647aaed5`）
- **GitHub main**：v4.6.11 bundle **40 文件**（v4.6.10 的 39 文件清单 + `public/games-online.css`）`dist/site-v4.6.11.tgz`（sha256 见 STATE.md）。

## v4.6.10（V4-13-10 📱 顶栏 5 枚圆按钮统一尺寸 · 🎆 44→36 与 4 枚图标 33→36 / ≤374 统一 32）

- **做了什么**：手机端顶栏原来「🎆 跨年入口」是 44×44 的圆角方块，旁边 🛠 👥 🔔 🔍 是 33px（≤374 是 30px）小圆，一大四小不齐——只改 `public/glass.css` 末尾新增一段 + 全链路版本号：
  1. `@media (max-width:430px)`：`.head-actions .ny-head-entry{display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; min-width:0; min-height:0; padding:0; border-radius:50%; font-size:17px; line-height:1}`（`min-width/min-height:0` 压过 `.ny-btn` 的 44 最小尺寸、改成正圆），`.head-actions .icon-btn{width:36px; height:36px}`（33→36）、`.head-actions .icon-btn .ico{width:18px; height:18px}`（17→18）
  2. `@media (max-width:374px)`：`.icon-btn` 32×32（30→32）、`.ico` 17×17（16→17）、`.ny-head-entry` 32×32 / 字号 16px——360 宽 5 枚按钮全部在屏内（最右 350 ≤ 360）
  3. 实测 390×844：5 枚按钮全是 36×36 正圆、顶栏 73px 不变、房间名 106→114px、无横向溢出；360×640 深色：5 枚全 32×32、房间名 96→108px、顶栏 86→72px（不再被 🎆 的 44px 撑着）；点 🎆 仍能开跨年页
- **验证**：新探针 `.testdata/probe-v4610-head.cjs` **14/14**（390×844 浅色 + 360×640 深色；截图 `dist/v4.6.10-test-evidence/v4610-head-390.png`、`v4610-head-360-dark.png`）；回归 v461-head 16/16 · v450-day 17/17 · v460-aitop 12/12（探针固定到 2027-01-01 22:00——AI 私聊跨年条常量 `AI_COMP_NY_END=2027-01-02 00:00` 已到点自动隐藏，属时间窗到期非本版回归）· v395-comp 28/28 · e2e-newyear 22/22 · e2e-local-archive 19/19；audit **257/257**（+2 条 v4.6.10 断言：36/32 与 min-width/min-height 压过 .ny-btn 44）· `--release` **275/275**；线上复核 **18/18 ALL PASS**
- **文件**：`public/glass.css` 247,828→248,573B（唯一功能改动，末尾追加 12 行新段：注释 + 两个媒体查询各 3 行）；app.js / index.html / server.js / package.json / build.gradle（vc 102）/ MainActivity / update.json / audit-v36 / e2e / perf 仅版本号 4.6.9→4.6.10 与断言同步；零新接口、零新定时器、不多写数据库。
- **APK**：内置 OpenCode 版 `https://aka.doubaocdn.com/s/qbm7FxVnTR`（155,503,402B sha256 `bafa28fb1a01f225e519d98283b8a6a7f54448a3e164787aa42e6590d114b827`）；轻量版 `https://aka.doubaocdn.com/s/e14bpQD32H`（26,342,487B sha256 `c4699f977b1344631407aaa9667b279520ded25d8d9b71639c335dde39f0add3`）

## v4.6.9（V4-13-9 📱 AI 私聊跨年条胶囊点按高度 · 24→30px + 360×640 矮屏不再藏胶囊）

- **做了什么**：修掉 v4.5.0「手机端遮挡减负」留下的两处小退化（旧探针 `probe-v3917-nycomp` 21/23 的根因），只改 `public/glass.css` 两行 + 全链路版本号：
  1. **跨年条两枚胶囊点按高度 24→30px**：`public/glass.css` v4.5.0 段 `@media (max-width:430px)` 里 `.ai-comp-ny-chip{min-height:24px; font-size:10.5px; padding:0 7px}` → `{min-height:30px; font-size:10.5px; padding:0 8px}`（「🎆 一起倒数 / 🧧 提前说新年快乐」，元旦是「🎊 新年快乐 / ✨ 2027 请多指教」）。390×844 实测两枚都 30px（旧断言 ≥28 恢复通过）、条高 50→56px 仍 ≤60、消息区 362→356px 仍 ≥300。
  2. **360×640 矮屏不再藏胶囊**：删掉 v4.5.0 段 `@media (max-height:700px)` 里的 `.ai-comp-ny-chips{display:none}`（v4.6.0 已把重复的顶部跨年条 `#nyTopbar` 在 AI 私聊里藏掉，省出 37px 放得下）→ 360×640 深色实测两枚胶囊 30px 可见可点、条高 53px、消息区 170px ≥120、0 横向溢出；快捷 4 胶囊（🤗 抱抱 / 😘 亲亲 / 💭 想你了 / ♥ 伴侣）复核 38px ≥38 不变。
- **验证**：新探针 `.testdata/probe-v469-nychip.cjs` **10/10**（390×844 浅色 + 360×640 深色，`touchscreen.tap` 点胶囊中心真发消息 + 收回复；截图 `dist/v4.6.9-test-evidence/v469-nychip-390.png`、`v469-nychip-dark-360.png`）；旧探针 `probe-v3917-nycomp` **23/23**；回归 v395-comp 28/28 · v396-comp2 25/25 · v397-comp3 28/28 · v450-day 17/17 · v460-aitop 12/12 · v3919-zerocu 22/22 · v465-midnight 20/20 · v3930-rps 15/15 · v372-ai 54/54 · e2e-newyear 22/22 · e2e-local-archive 19/19；audit **255/255**（+2 条 v4.6.9 断言）、`--release` **273/273**；线上双域名复核 **18/18**；APK full `https://aka.doubaocdn.com/s/I83qENGEJm`（155,503,242B / vc 101）/ lite `https://aka.doubaocdn.com/s/Zo4o4eTguP`（26,342,323B / vc 101）；GitHub main 同步 `site-v4.6.9.tgz`。
- **文件**：`public/glass.css` 247,685→247,828B（唯一功能改动）；app.js / index.html / server.js / package.json / build.gradle / MainActivity / update.json / audit-v36 / e2e / perf 仅版本号 4.6.8→4.6.9（vc 100→101）与断言同步；零新接口、零新定时器、不多写数据库。

## v4.6.8（V4-12 🎪 整点大事件 · 题库每类 12 题 + 19:00 抢答加场）

- **做了什么**：整点大事件从「每天 3 场」升级为「每天 4 场 + 大题库轮换」：
  1. **19:00 抢答加场**：`server.js` `HOURLY_HOURS = [19, 20, 21, 22]`、`HOURLY_HOUR_MODE = { 19: 'quiz', 20: 'quiz', 21: 'guess', 22: 'speed' }`，19:00 复用「整点抢答」玩法（零新 mode、零新路由、零新定时器）；到点前顶栏横幅预告「今天 19:00 · 整点抢答」，开赛与 20:00 场一样走原有 SSE 推送 + 结算成绩单 + 下一场预告。
  2. **题库 6→12 题 / 类（共 36 题）**：`HOURLY_BANK` 抢答（quiz）/ 猜歌名（guess）/ 拼手速（speed）各在原 6 题后追加 6 道新题（原题保留在前）；新增 `hourlyQuestionsFor(mode, sl)`：按「日期序 + 同玩法场次序号」取模轮换出 6 题——同一天 19:00 和 20:00 两场拿到互补两组（交集 0、并集正好 12 题），隔天再换组，连玩不重样。
  3. **浮层排期改 4 枚胶囊 2×2**：`public/app.js` `hourlySchedHtml()` 输出 4 枚 `<span>`（🧠 19:00 抢答加场 / 🧠 20:00 抢答 / 🎵 21:00 猜歌名 / ⚡ 22:00 拼手速），`hourlyHtml` 头部副标题改为「每天 19:00 / 20:00 / 21:00 / 22:00 · 每场 3 分钟 · 全站同一场」；`public/glass.css` 末尾追加 `.hy-sched{display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px}`（≥520px 四列）、≤430px 副标题允许折两行不截断。
- **零新增服务器负担**：没有新接口（仍只有原 `/api/hourly/*`）、没有新定时器（`setInterval` 不增）、没有新 `saveDb()` 调用；出题轮换只是纯函数取数组切片。
- **手机端**：390×844 四枚胶囊 2×2 两行、每枚文字完整不溢出（scrollWidth ≤ clientWidth）；副标题折两行完整显示不截断；360×640 深色浮层宽 360 不溢出、2×2 排期都在屏内、液态玻璃底保留；整点浮层按钮仍 ≥44px。
- **代码位置**：`server.js` 第 61,162–270 行附近：`HOURLY_HOURS` / `HOURLY_HOUR_MODE` / `HOURLY_BANK`（36 题）/ `function hourlyQuestionsFor(mode, sl)`（放在 `hourlyMem` 之前）/ `hourlyStart` 里 `questions: hourlyQuestionsFor(mode, sl)`；`public/app.js` `hourlySchedHtml()` + `hourlyHtml()` 头部副标题；`public/glass.css` 末尾 `/* ===== v4.6.8（V4-12）整点大事件 · 19:00 抢答加场 + 四场排期 2×2 两行 ===== */` 段。
- **探针**：`.testdata/probe-v468-hourly4.cjs` **15/15**（服务端用 `LH_HOURLY_SHIFT_MS` 把时钟挪到 18:59:38 + `LH_HOURLY_TEST_FAST=1`，390×844 真实登录：19:00 预告「今天 19:00 · 整点抢答」→ 横幅 → 浮层 4 枚胶囊 2×2、副标题两行不截断 → 到点 SSE 开赛收 6 题 → 结算 `last.hour=19` → 下一场 20:00 → 浮层自动切成绩单 → 360×640 深色不溢出；并行第二台服务器 19:59:52 起步收 20:00 场 6 题：两场交集 0、并集 = quiz 全部 12 题；未登录 `/api/hourly/state` 仍 401；0 pageerror）。
- **回归**：`probe-v420-hourly` **21/21**（BANK 36 题答案 + 4 枚 chip 断言）· `e2e-newyear` 22/22 · `e2e-local-archive` 19/19 · `perf-mobile` 通过。
- **验证**：`audit-v36` **253/253**（+4 项 v4.6.8 断言：19:00 加场 + 每类 12 题轮换 / 零新负担 / 客户端四场排期 + 副标题 / glass.css 2×2 网格）· `--release` **271/271**。
- **APK（v4.6.8 · vc 100）**：内置 OpenCode 版（full，155,503,154B，sha256 `f7acf013a9fde1280bc20f1ab35ba4c3d67f09c6be4abbdd0350f92d572035b1`）https://aka.doubaocdn.com/s/2PgrXdsGG8（sha 文件 https://aka.doubaocdn.com/s/TMtLVRH8MT）｜ 轻量版（lite，26,342,235B，无 liboc，sha256 `708f1a60fa158dea795d753447729bcf7c67e1238678a0f548ee97bd9b6f11f7`）https://aka.doubaocdn.com/s/tLexKvuNOh（sha 文件 https://aka.doubaocdn.com/s/ToiNqd7hao）；两个包均版本号 100 / versionName 4.6.8、证书 SHA-256 `a913bcc9a8c222a718d170194f2eea224d6b573e09282c4d221e3335d64de29d`、debuggable 关闭。
- **线上部署**：Altare 备份 `dist/pre-release-online-backup/pre-v468-live`（v4.6.7 线上 5 文件）→ 部署 **5 文件**（app.js / index.html / glass.css / update.json / server.js）读回 5/5 sha-match + restart ok → 两域名复核 **22/22**（health / 首页 v4.6.8 / ?v=4.6.8×7 / app.js sha + 四场排期 / index.html sha / glass.css sha + .hy-sched / newyear.js·voice-hall.css 未改 / update.json v4.6.8 + APK 三链 / `/api/hourly/state` 401 / `/server.js` 404）。
- **GitHub 同步**：bundle `dist/site-v4.6.8.tgz`（39 文件）→ `.github/workflows/apply-v468.yml` 拉取校验 sha256 后解包提交 main。

## v4.6.7（V4-11 📌 动态广场 · 只看好友筛选 + 发帖 @好友）

- **做了什么**：动态广场（24 小时自动消失的图文流）补上两个最常用的社交动作：
  1. **只看好友**：广场顶部新增筛选条 `#plazaFilter`，两枚玻璃胶囊「🌊 全部 / 👥 只看好友」；点「只看好友」只显示好友和你自己发的动态，好友的卡片名字旁多一个「好友」小标（`.qz-ftag`），路人的动态被过滤掉；选择记在本机 `xy_plaza_friend_only`（下次进来还是只看好友）；没有好友动态时给空态 + 「🌊 看全部动态」一键切回；副标题同步成「好友动态 N 条 · 广场共 M 条 · 24 小时后会自动消失」。
  2. **发帖 @好友**：发帖区新增「@ 好友」按钮 `#btnPlazaMention` → 展开好友胶囊 `#plazaAtList`（每枚 ≥44px，点谁就往输入框光标处插入「@昵称 」，字数同步、超 200 字有提示）→ 发出去后正文里的 `@昵称` 高亮成蓝色小胶囊 `.qz-at`（评论、评论预览里也一样高亮）。
- **被 @ 的人会收到通知（复用现有通知中心，零新接口）**：`server.js` 新增 `plazaMentions(text, selfId)`（复用房间聊天里的 `resolveMentions`，按「文本里出现 @昵称」找人，再用 `areFriends` 只留好友、最多 5 人）与 `plazaNormMentions`；`POST /api/plaza` 与评论接口把 mentions 存进动态 / 评论并调现有 `notifyUser`：`type:'mention'`、标题「有人在动态广场 @ 了你」/「有人在动态评论里 @ 了你」、`data:{ view:'plaza', plazaId }`（点通知直接回动态广场）；`publicPlaza` 返回 `mentions`；**不是好友的人不会被 @ 打扰**；评论里 @ 到动态作者本人不重复提醒（作者本来就会收到「动态收到新评论」）。
- **零新增服务器负担**：没有新接口（仍是原 5 个 `/api/plaza` 路由）、没有新定时器、`POST /api/plaza` 仍只 1 次 `saveDb()`（通知在 `saveDb()` 之后只调 `notifyUser`）；筛选全在前端做。
- **手机端**：390×844 两枚胶囊高 40px、右缘 ≤390 同一行不溢出；「@ 好友」按钮 40px、好友胶囊 44px；360×640 深色 0 横向溢出、@ 高亮浅蓝字（`#a9d4f2` + 半透明底）、卡片渐变玻璃保留（液态玻璃不动）。
- **代码位置**：`public/index.html` `#plazaView`：`.qz-feed-head` 后加 `#plazaFilter`（两枚 `[data-pz-filter]` 胶囊 + `#plazaFriendHint` 提示）；`#formPlaza` 里 textarea 后加 `#plazaAtList`、`.qz-compose-foot` 里加 `#btnPlazaMention`。`public/app.js` v4.3.0 动态广场块：`plazaState` 加 `friendOnly / atOpen` + `PLAZA_FRIEND_KEY`、`plazaIsFriend / plazaVisible / plazaSetFriendOnly / plazaAtFrag / plazaFilterPaint / plazaAtPaint / plazaAtInsert`；`plazaCardEl` 名字行改 `.qz-nameline`（含 `.qz-ftag` 好友小标）、正文 / 评论 / 评论预览改走 `plazaAtFrag` 高亮；`plazaRender` 用 `plazaVisible()` + 好友空态；`plazaOnOpen` 好友列表没加载时顺手 `loadFriends(true)`；`plazaBind` 绑 `#plazaFilter`（筛选 + 空态「看全部动态」）、`#btnPlazaMention`、`#plazaAtList`；`xyPlaza` 导出 `setFriendOnly`，`info()` 加 `visible / friendOnly / atOpen`。`public/glass.css` 末尾 v4.6.7 段（`.qz-filter / .qz-fchip(.is-on) / .qz-fhint / .qz-nameline / .qz-ftag / .qz-at / .qz-atlist / .qz-atchip / .qz-atempty / .qz-pick-at / .qz-fempty / .qz-fback` + 深色覆写 + ≤820 加大到 40/44px）。`server.js`：`plazaMentions / plazaNormMentions`（`plazaExpired` 后）+ `publicPlaza` 返回 `mentions` + `POST /api/plaza`、`POST /api/plaza/:id/comments` 存 mentions 并 `notifyUser`。
- **探针**：`.testdata/probe-v467-plaza-friends.cjs` **27/27**（390×844 浅色 + 360×640 深色，真实三账号：小屿 / 阿澈（好友）/ 小蓝（非好友））：筛选条出现 + 胶囊 ≥40px 不溢出 · 全部 2 条（阿澈带「好友」标）· 点只看好友只剩阿澈 1 条 + 副标题「好友动态 1 条 · 广场共 2 条」+ localStorage=1 · 刷新页面仍只看好友 · 切回全部 2 条 · 「@ 好友」面板 1 枚「@阿澈」44px → 点一下插入「@阿澈 」+ 字数 4 / 200 + 面板收起 + 光标回输入框 · 发帖 @ 高亮 `.qz-at` · 接口 `post.mentions=[{阿澈}]` · 只看好友含自己 2 条（阿澈 + 小屿（我））· 阿澈收到「有人在动态广场 @ 了你」通知（type mention / view plaza / plazaId）· 评论里 @ 高亮 + 阿澈第二条通知「有人在动态评论里 @ 了你」· 小蓝只有「动态收到新评论」没有 @ 提醒 · 0 pageerror · 源码核对 /api/plaza 仍原 5 路由。截图 `dist/v4.6.7-test-evidence/`：`v467-plaza-all-390.png` · `v467-plaza-friends-390.png` · `v467-at-panel-390.png` · `v467-at-post-390.png` · `v467-friends-dark-360.png`。
- **回归**：`probe-v430-plaza` 36/36 · `probe-v466-moment` 32/32 · `e2e-newyear` 22/22 · `e2e-local-archive` 19/19。
- **验证**：`audit-v36` **249/249**（+4 项 v4.6.7 断言：筛选 / @好友 / 通知走现有中心 / 零新接口·只 1 次 saveDb）· `--release` **267/267**。
- **APK（v4.6.7 · vc 99）**：内置 OpenCode 版（full，155,502,938B，sha256 `f31dd85f2af59c2713745aecf67980190a54f080d296bca726a1f35dffdcff3c`）https://aka.doubaocdn.com/s/MxFRiNmvTK（sha 文件 https://aka.doubaocdn.com/s/6Tt6KBrbqf）｜ 轻量版（lite，26,342,023B，sha256 `fde10c8d92effcae958f62334f8a7dabfea684a8a5e2d67b9acc81a60cdc1e5f`）https://aka.doubaocdn.com/s/6gcxSDe0Gd（sha 文件 https://aka.doubaocdn.com/s/ix3dUfsZkh）· 证书 `a913bcc9a8c222a718d170194f2eea224d6b573e09282c4d221e3335d64de29d` · full 4 个 liboc*.so / lite 0 个。
- **线上部署**：Altare 备份 `dist/pre-release-online-backup/pre-v467-live`（v4.6.6 线上 5 文件）→ 部署 **5 文件**（app.js / index.html / glass.css / update.json / server.js）读回 5/5 sha-match + restart ok → 两域名复核 **20/20**（health ok · 首页 v4.6.7 + `#plazaFilter` + `#btnPlazaMention` + `#plazaAtList` · `?v=4.6.7` 7 处 · sha 一致 · glass.css v4.6.7 段 · newyear.js / voice-hall.css 未改 · /server.js 404）。

## v4.6.6（V4-10 🖼 名场面卡 · 金句截图）

- **做了什么**：AI 伴侣私聊里把 ta 说过的话做成一张 **1080×1350 的玻璃金句卡**，可以存相册 / 发朋友。两个入口：
  1. **长按 ta 的任意一条气泡 0.52 秒** → 直接弹出这张气泡的金句卡（伴侣模式才生效；轻点 0.12 秒不触发；`.ai-comp-miss` / 跨年气泡不抢）；
  2. **点头部新加的 📸 按钮 `#btnAiShot`** → 弹出「📸 名场面卡」面板，列出三类候选挑一张：**金句**（最近 60 条里 12~140 字最有分量的 ta 的长句，最多 3 条，按长度优先、≥30 字才进）、**亲密升级**（`我们已经走到「当前等级」啦♥` + 亲密度 X% · 在一起第 N 天）、**纪念日**（`和 <ta> 在一起的第 N 天` + 从 MM-DD 开始）——实测 390/360 都是 4 条候选（2 条金句 + 亲密升级 + 纪念日），每条可点高 87~107px（≥44）。
- **卡面（纯本机 Canvas 画，零新接口 / 零新存储 / 零请求，断网也能出卡）**：`aiShotCanvas(o, ai)` 1080×1350，配色跟伴侣主题走（桃粉 / 薄荷 / 晚霞 / 星夜，复用 `AI_PHOTO_THEME`）：主题色渐变底 + 两团柔光 + 光点 → 半透明玻璃面板（白描边 + 渐变高光 + 投影，星夜主题切深色底）→ `· 名 场 面 ·` 小标 → 头像圆（ta 名字首字，主题色字）→ **名字 + 主题色 ♥**（分开画，爱心不再跟名字一起变黑）→ 副标签（`ta 说 · 2027-01-01` / `亲密度 X% · 在一起第 N 天` / `从 01-01 开始的我们`）→ 金句正文（**金句才套外层「」**，亲密升级/纪念日不套双层引号；自动字号 70→38px、自动换行 780px 宽、标点不放行首、**`♥` 紧跟上一行不掉到下一行**、超行加 `…`）→ 细线 + 爱心 → 日期 `2027 · 01 · 01` → 底标 `昕屿 · XIN ISLE`。
- **怎么保存**：预览弹层 `#aiShotMask`（`.ai-shot-mask` z-index 438 + `.ai-shot-panel` 最大 440px、不透明渐变底不再透字；预览图 `aspect-ratio:4/5`；`⬇ 保存图片` + `换一张`，提示「📱 手机端也可以长按这张图 → 保存到相册」）。点保存：**安卓 App 走原生相册桥 `XinyuNativeAudio.saveMediaBase64(b64, 'image/png', name)` 直接存系统相册**；网页版回退 `a.download` 下载 `xinyu-moment-YYYY-MM-DD.png`（实测 390/360 均为 `xinyu-moment-2027-01-01.png`，PNG 魔数 `89504e47`，655,784B）；保存后 toast「📸 名场面卡已保存到系统相册 / 已开始保存到本机」。
- **手机端细节**：📸 按钮和 ⚙ / 📱 一样窄屏只留图标（`.ai-hbtn-tx` 隐藏），≤440px `padding:6px 8px; font-size:12px`（实测 41×34px），390/360 头部 `scrollWidth-clientWidth = 0`、整页 0 横向溢出；伴侣模式气泡加 `user-select:none; -webkit-touch-callout:none` → 真机长按只出卡、不弹系统选字打断；候选列表 / 预览弹层均不超屏高（390 面板 531 / 565px；360 面板 531 / 528px）。
- **代码位置**：`public/app.js` 末尾（`v34StripFade();` 之后、`boot();` 之前）新增 v4.6.6 整块：`AI_SHOT_TAG` / `aiShotCandidates` / `aiShotWrap` / `aiShotLayout` / `aiShotCanvas` / `aiShotMaskEl` / `aiShotOpenList` / `aiShotShow` / `aiShotClose` / `aiShotSave` / `aiShotBind`（pointerdown 520ms 长按、pointermove >10px 取消、pointerup/cancel/leave 取消），并导出 `xyApp.aiShotOpenList / aiShotShow / aiShotClose / aiShotCandidates / aiShotInfo`；`public/index.html` AI 私聊头部加 `#btnAiShot`（`📸` + 隐藏文字 ` 名场面`）；`public/glass.css` 末尾加 v4.6.6 段（`.ai-shot-mask/.ai-shot-panel/.ai-shot-head/.ai-shot-x/.ai-shot-step/.ai-shot-lead/.ai-shot-list/.ai-shot-item(.is-level/.is-anniv)/.ai-shot-tag/.ai-shot-tx/.ai-shot-sub/.ai-shot-img/.ai-shot-tip/.ai-shot-acts` + `@media (max-width:440px) .ai-shot-btn` + 深色 `html.xy-dark` 覆写 + 气泡 `user-select:none`）。
- **量测**：`.testdata/probe-v466-moment.cjs` **32/32**（390×844 + 360×640，fakeTime 2027-01-01 22:45）：📸 按钮出现且头部不溢出 · 点 📸 开面板停在候选（4 条：`金句 / 金句 / 亲密升级 / 纪念日`）· 金句是 ta 说过最长的两句（≥30 字带 `ta 说 · 2027-01-01`）· 每条候选高 ≥44 / 面板不超屏 · 点第 1 条 → 预览图 1080×1350 PNG（dataURL 948,302 字符）· 出卡零新 `/api/` 请求 · 换一张回候选 · 点「亲密升级」→ 预览 `我们已经走到「初见」啦♥` · 点保存 → 下载 `xinyu-moment-2027-01-01.png`（655,784B PNG）· toast 含「名场面卡」· × 关闭 · **长按 ta 气泡 0.75s → 直接出这张气泡的金句卡（文字一致）** · 轻点 0.12s 不触发 · 全程 0 pageerror。
- **验证**：`audit-v36` **245/245**（+3 项 v4.6.6 断言：入口齐全 / 1080×1350 纯本机 Canvas 零 fetch·零 localStorage 写入 / 三类候选 + 相册桥 + CSS）· `--release` **263/263** · 回归全过：`probe-v395-comp` 28/28 · `v396-comp2` 25/25 · `v397-comp3` 28/28 · `v372-ai` 54/54 · `v3930-rps` 15/15 · `v450-day` 17/17 · `v463-topic` 48/48 · `v464-voice` 45/45 · `v462-phone` 19/19 · `v461-v34strip` 16/16 · `v461-head` 16/16 · `v465-midnight` 20/20 · `e2e-newyear` 22/22 · `e2e-local-archive` 19/19。
- **APK（v4.6.6 · vc 98）**：内置 OpenCode 版（full，155,500,570B，sha256 `6825de0f598cf9ced41df1e007181b4b82635a1c28e12c87274bbd9c5a850d0e`）https://aka.doubaocdn.com/s/N4Q8FMzQOK（sha 文件 https://aka.doubaocdn.com/s/gxY4PqwFta）｜ 轻量版（lite，26,339,651B，sha256 `9aba961d3e5f30af3057da100f069d6e2443a07227c4266f4ed483819f42ad35`）https://aka.doubaocdn.com/s/QsMfrglYMj（sha 文件 https://aka.doubaocdn.com/s/6Ke7WsdTot）；两包 versionCode 98 / versionName 4.6.6、证书 SHA-256 `a913bcc9…de29d`、lite 0 个 liboc / full 4 个 liboc。
- **线上部署**：Altare 备份 `dist/pre-release-online-backup/pre-v466-live`（v4.6.5 线上 5 文件）→ 部署 **5 文件**（app.js / index.html / **glass.css** / update.json / server.js）读回 5/5 sha-match + restart ok → 两域名复核 **20/20**（health ok · 首页 v4.6.6 + `#btnAiShot` · `?v=4.6.6` 7 处 · app.js·index.html·glass.css·update.json sha 与本地一致 · app.js 名场面卡整块 · glass.css `.ai-shot-*` 段 · newyear.js / voice-hall.css 未改 · /server.js 404）。

## v4.6.5（V4-13-8 🎊 2027 元旦窗口 · 跨年之后第一次进来，不再说过时的话）

- **现象（390×844 + 360×640 实测，fakeTime 2027-01-01 21:30 新用户注册）**：零点早过了，可第一次打开昕屿自动弹的欢迎卡还是跨年前的「海风跨年季提前开场 · 活动已经提前开场啦！12月31日 23:55 来海岛倒数…」，下面还挂着「加到系统日历，23:55 提醒我」——点它会把提醒加到一个已经过去的时间；点「去看看」后，新手引导第 2 步还写「23:55 再自愿进入倒数页」；跨年首页 hero 也还留着一个「加到日历」按钮。
- **改法（只动 `public/newyear.js` 1 个文件，纯前端文案 + 1 个 hidden 切换；零新接口 / 零请求 / 零存储 / 零服务器改动；12-30 / 12-31 跨年前照旧）**：
  - `showInvite(isReturn)` 开头加 `const afterZero = now() >= MIDNIGHT;` —— 跨过零点后：标题 `'2027 · 新年快乐'`，文案「跨年倒数已经结束啦！1 月 3 日前还能补看零点烟花、写新年愿望、生成 2027 新年海报，跨年纪念章也还能补领。全部在手机里完成，断网也能玩。」；再加 `const cal = $('.ny-calendar-link', root); if (cal) cal.hidden = afterZero;` 把已经过期的日历提醒链接藏掉。
  - `showGuide()` 第 2 步：`now() >= MIDNIGHT ? '第 2 / 2 步：先逛游园会集碎片，想再看一遍零点烟花就点首页的「补看零点烟花」。' : '第 2 / 2 步：先逛游园会集碎片，23:55 再自愿进入倒数页。'`
  - `homeHeroActions(t)`：`if (t < MIDNIGHT) w.append(btn('加到日历', 'ny-ghost', 'calendar'));`；`homeHeroCopy(t).acts` 同步成 `(t >= PEAK ? (ny ? '补看零点烟花' : '进入海岛倒数') + '|' : '') + '奏响新年' + (t < MIDNIGHT ? '|加到日历' : '')` → 零点后 hero 只剩「补看零点烟花 / 奏响新年」。
- **量测**（`.testdata/probe-v465-midnight.cjs` **20/20**，390 + 360）：1-1 21:30 新用户 → 邀请卡标题「2027 · 新年快乐」、文案不含「提前开场 / 23:55 / 来海岛倒数」、日历链接 hidden 且高 0、卡片 0 横向溢出（高 329 / 352px）；hero 按钮 `补看零点烟花|奏响新年`（`[data-action="calendar"]` 不存在）；引导第 2 步新文案、点「知道了」收起；对照 12-31 20:00 三处仍是老文案（标题「海风跨年季提前开场」+ 日历链接 44px 可见 + hero「奏响新年|加到日历」）。
- **验证**：`audit-v36` **242/242**（+2 项 v4.6.5 断言）· `--release` **260/260** · 回归 `probe-v3916-hero` 26/26（A10 / C1 断言同步改成零点后 2 按钮）· `probe-v3919-zerocu` 22/22 · `probe-v395-comp` 28/28 · `probe-v450-day` 17/17 · `probe-v463-topic` 48/48 · `probe-v464-voice` 45/45 · `probe-v462-phone` 19/19 · `probe-v461-v34strip` 16/16 · `probe-v461-head` 16/16 · `probe-v3918-authny` 18/18 · `probe-v3911-ny12` 23/23（首跑 300s 超时，单跑 23/23）· `probe-v3917-nycomp` 21/23（**旧探针漂移，非本版改动**：跨年条胶囊高 24px < 旧阈值 28px、360 量到 0px → 记入下一轮修）· `e2e-newyear` 22/22 · `e2e-local-archive` 19/19 · `perf-mobile` 60.3fps / 0% jank（boot 710ms / dockReady 1162ms）。
- **APK（v4.6.5 · vc 97）**：内置 OpenCode 版（full，155,494,522B，sha256 `184393dd9096dbde1a01528bd06c9d6e00e1bdfe51a7beb9b53ac422aac6e80d`）https://aka.doubaocdn.com/s/VgqkErhlIU（sha 文件 https://aka.doubaocdn.com/s/NvsBDZpOWc）｜ 轻量版（lite，26,333,607B，sha256 `5a0a19872f9a2c56dacfad0dd2c8a6032649ee9d30c01b9a5efbbf47c638ec7f`）https://aka.doubaocdn.com/s/VNar7iNCDB（sha 文件 https://aka.doubaocdn.com/s/lV5wP0At8S）
- **线上部署**：Altare 备份 `dist/pre-release-online-backup/pre-v465-live`（v4.6.4 线上 5 文件）→ 部署 **5 文件**（app.js / index.html / **newyear.js** / update.json / server.js）读回 5/5 sha-match + restart ok → 两域名复核 **20/20 ALL PASS**。GitHub main 同步 39 文件 bundle `dist/site-v4.6.5.tgz` 1,105,323B sha256 `217fdaf7eec3841da2a9c8b6da3b997663898212c6b3227df43e55c7354504c7` CDN `https://aka.doubaocdn.com/s/Gq5cDWavvP`，workflow `.github/workflows/apply-v465.yml`（workflow commit `ad09b94a29ee` → main `6be178106091`）。

## v4.6.4（V4-13-7 📱 手机端专项 · 语音厅全展示）

- **现象（390×844 + 360×640 实测）**：语音厅有 3 处看不全——① 「开一个语音厅」输入框提示语「给语音厅起个名字，比如：周五闲聊局」（文字宽 238px）被右边的「创建语音厅」按钮挤到只剩 183 / 153px，被截 55 / 85px；② 「活跃语音厅」卡片副标题「房间 123456 · 房主 小屿 · 麦位 1/8」被截 51 / 81px，17 字长房名被截 86 / 116px；③ 进房后顶部房名（`#vhRoomTitle`，原 `max-width:180px` 单行省略）长房名被截 62px。
- **改法（只动 `public/voice-hall.css` 1 个文件，末尾新增 `/* ===== v4.6.4（V4-13-7）…` 段 `@media (max-width:480px)`；零新接口 / 零存储 / 零服务器改动，>480px 电脑端保持原样）**：
  - 创建行：`.vh-create-row .vh-input{flex:1 1 100%;width:100%;min-width:0}` + `.vh-create-row .vh-btn{flex:1 1 100%;width:100%}` → 输入框独占一整行（内宽 310 / 280px，提示语 238px 完整显示，余 72 / 42px），「创建语音厅」按钮换到下一行、整行宽 46px 高更好点。
  - 活跃语音厅卡片：`.vh-room-card{flex-wrap:wrap;row-gap:9px;padding:12px 13px}` + `.vh-room-card-main{flex:1 1 100%}` + `.vh-room-card-side{flex:1 1 100%;justify-content:space-between}` → 上下两行：第一行头像 + 房名（最多两行完整显示）+「房间 · 房主 · 麦位 1/8」可折行不截断；第二行在线人数 …… 44px 高的「进入」按钮。
  - 房间内：`.vh-room-title b{max-width:100%; white-space:normal; -webkit-line-clamp:2; …}` → 长房名折两行完整显示。
- **量测**（`.testdata/probe-v464-voice.cjs` **45/45**，390×844 + 360×640）：提示语内宽 310 / 280 ≥ 238px；卡片副标题 cut 0、17 字长房名 cut 0；进房后房名 2 行 cut 0；语音厅大厅 + 房间内 0 个文字截断、0 横向溢出；按钮 46px / 「进入」44px；1024 桌面端创建行仍同一行、按钮仍小按钮（媒体查询不误伤电脑端）。
- **验证**：`audit-v36` **240/240**（+2 项 v4.6.4 断言）· `--release` **258/258** · 回归 `probe-v463-topic` 48/48 · `probe-v462-phone` 19/19 · `probe-v461-v34strip` 16/16 · `probe-v461-head` 16/16 · `probe-v450-day` 17/17 · `probe-v395-comp` 28/28 · `e2e-newyear` 22/22 · `e2e-local-archive` 19/19 · `perf-mobile` 60fps / 0% jank（boot 692ms / dockReady 1176ms）。
- **APK（v4.6.4 · vc 96）**：内置 OpenCode 版（full，155,494,154B，sha256 `0db0edf243688f9d3c6f4d88666d17b4283bc71281ce60ed5e4706d4060d41d3`）https://aka.doubaocdn.com/s/14SzHQJtXs ｜ 轻量版（lite，26,333,235B，sha256 `418d7d7bc68dfb26bcf85e09d9df7eefd91f2829716c2356d56096c2e9bd3d4b`）https://aka.doubaocdn.com/s/EbLxYIoTXc
- **线上部署**：Altare 备份 `dist/pre-release-online-backup/pre-v464-live`（v4.6.3 线上 5 文件）→ 部署 **5 文件**（app.js / index.html / **voice-hall.css** / update.json / server.js）读回 5/5 sha-match + restart ok → 两域名复核 **20/20 ALL PASS**。GitHub main 同步 39 文件 bundle（v4.6.3 的 38 文件清单 + `public/voice-hall.css`）。

## v4.6.3（V4-13-6 📱 手机端专项 · 顶栏副标题全展示）

- **现象（390×844 + 360×640 全 10 视图实测）**：手机顶栏说明文字是「单行 + 省略号」，3 个页面被截断——动态广场「24 小时后自动消失 · 只留今天的此刻」截 30 / 48px、游戏厅「4 个多人联机游戏 · 和朋友一起玩」截 13 / 31px、积分中心「每日签到 · 做任务攒积分 · 兑换称号和道具」截 64 / 82px；自建房间的长话题同样看不全。
- **改法（纯前端 1 条 CSS 规则 + 3 条文案，零新接口 / 零存储 / 零服务器改动）**：
  - `public/glass.css` 末尾新增 `/* ===== v4.6.3（V4-13-6）…` 段：`@media (max-width:860px){ .room-title p{white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; text-overflow:clip; line-height:1.3; word-break:keep-all; overflow-wrap:anywhere} }` —— 说明文字最多两行完整显示；`keep-all` 让中文只在空格 / 「·」处换行（不把词拆开），`anywhere` 兜底超长英文不溢出。
  - `public/app.js` 三条长副标题把「·」前的空格改成不换行空格 `\u00a0`（「24 小时后自动消失 ·」「4 个多人联机游戏 ·」「每日签到 · 攒积分 ·」），分隔点不会落单在第二行行首；积分中心文案顺手精简为「每日签到 · 攒积分 · 换称号道具」。
- **量测**（`.testdata/probe-v463-topic.cjs` 48/48，390×844 + 360×640 全 10 视图）：动态广场 / 游戏厅 / 积分中心 3 个视图副标题 **2 行完整**（scrollHeight = clientHeight = 29，0 截断），顶栏只在文字变两行时 73→87px（360 为 72→86px）；其余 7 个视图 1 行不变（顶栏 73 / 72px）；聊天页默认话题仍 1 行，长话题（「今晚一起看海 · 欢迎来玩 · 随便聊」）自动折 2 行完整显示（顶栏 87px ≤ 96）；全部视图 0 横向溢出、标题不截断。
- **验证**：`audit-v36` **238/238**（+2 项 v4.6.3 断言）· `--release` **256/256** · 回归 `probe-v461-head` 16/16 · `probe-v461-v34strip` 16/16（20/21/22 点整点大事件时段临时隐藏 `#hourlyBar` 再量基线）· `probe-v462-phone` 19/19 · `probe-v395-comp` 28/28（排除整点条轮询 `/api/hourly/state`）· `probe-v450-day` 17/17 · `e2e-newyear` 22/22 · `e2e-local-archive` 19/19 · `perf-mobile` 60.3fps / 0% jank（boot 705ms / dockReady 1194ms）。
- **APK（v4.6.3 · vc 95）**：内置 OpenCode 版（full，155,493,358B，sha256 `a616d7c2e907b026e42899c9527391ce88ef831cff3b20a124fbeb6595ba3d79`）https://aka.doubaocdn.com/s/fFJV2JDq0E ｜ 轻量版（lite，26,332,439B，sha256 `35bacb97df16a48c3d7c78aadce04aa1d3d4c7758f73d8493382101b5a2b0e85`）https://aka.doubaocdn.com/s/NPUxWojGeR
- **线上部署**：Altare 备份 `dist/pre-release-online-backup/pre-v463-live`（v4.6.2 线上 5 文件）→ 部署 **5 文件**（app.js / index.html / glass.css / update.json / server.js）读回 5/5 sha-match + restart ok。GitHub main 同步 38 文件 bundle（同 v4.6.2 清单）。

## v4.6.2（V4-13-5 📱 手机端专项 · AI 小手机矮屏首屏全展示 + 一起听歌名完整）

- **现象（390×844 + 360×640 实测）**：
  1. AI 小手机在 360×640 小屏上整机只有 461px 高，首页 8 个 app 只看到第一排 + 第二排一半，**「去和阿澈聊天」大按钮和底部提示完全看不到**，要往下滑。
  2. 一起听房间上方的歌名小胶囊 `max-width:150px`，长歌名（Everybody Dies In Their Nightmares）被省略号截掉 55px。
- **改法（纯前端 2 个 CSS，零新接口 / 零存储 / 零服务器改动）**：
  - `public/glass.css`：`.aiph{ height:min(600px, 72dvh) }` → `height:min(600px, calc(100dvh - 76px))`（给上方「收起小手机」按钮留 76px，其余空间全给手机）；末尾新增 `/* ===== v4.6.2（V4-13-5）…` 段 `@media (max-height:700px)`：`.aiph-screen{padding:6px 12px 8px; gap:6px}`、`.aiph-clock{font-size:30px; margin-top:0; line-height:1.1}`、`.aiph-widget{padding:8px 10px; gap:2px}`、`.aiph-apps{gap:8px 4px; margin-top:2px}`、`.aiph-app-ic{width:38px; height:38px; border-radius:13px; font-size:19px}`、`.aiph-app-btn{gap:4px; font-size:10.5px}`、`.aiph-btn{padding:9px 11px}`、`.aiph-hint{font-size:10.5px; line-height:1.35}`、`.aiph-close{padding:5px 14px; font-size:12px}`。
  - `public/listen-room.css` 的 `@media(max-width:760px)` 里加一行 `.lt-hero .lt-style-pill{max-width:100%}`（只放宽手机，电脑端仍 150px）。
- **量测**（`.testdata/probe-v462-phone.cjs` 19/19，390×844 + 360×640）：360×640 小手机 **461→564px**（`100dvh - 76px`），首页 scrollHeight 506 = 可视 506（**不用滚动**），8/8 个 app + 去聊天按钮 + 底部提示全在屏内；390×844 小手机仍 600px、首页 542=542 不变；一起听 5 个歌名 pill 全部不截断（390 + 360）。
- **验证**：`audit-v36` **236/236**（+2 项 v4.6.2 断言）· `--release` **254/254** · 回归 `probe-v461-v34strip` 16/16 · `probe-v461-head` 16/16 · `probe-v395-comp` 28/28 · `v396-comp2` 25/25 · `v397-comp3` 28/28 · `v372-ai` 54/54 · `v450-day` 17/17 · `v3930-rps` 15/15 · `v440-lazy` 26/26 · `e2e-newyear` 22/22 · `e2e-local-archive` 19/19 · `perf-mobile` 60.9fps / 0% jank（首跑 58.1fps / 4.3% 为环境抖动，重跑 60.9 / 0%）· 线上两域名复核 **20/20 ALL PASS**。
- **APK（v4.6.2 · vc 94）**：内置 OpenCode 版（full，155,493,182B，sha256 `b47cd17edc00013579e143d8038c30fb2ac810530a9294a5ae51195b099977b1`）https://aka.doubaocdn.com/s/437DkWUklL ｜ 轻量版（lite，26,332,263B，sha256 `4fea97ee9edcee6fdc351affd3ead379f910a3c6133ad3273e1469ed19461566`）https://aka.doubaocdn.com/s/XeIB2woVLo
- **线上部署**：Altare 备份 `dist/pre-release-online-backup/pre-v462-live`（v4.6.1 线上 6 文件）→ 部署 **6 文件**（app.js / index.html / glass.css / update.json / **listen-room.css** / server.js）读回 6/6 sha-match + restart ok。GitHub main 同步 38 文件 bundle（v460 的 37 文件 + `public/listen-room.css`）。

## v4.6.1（V4-13-3 / V4-13-4 📱 手机端专项 · 界面全展示：聊天页胶囊条单行横滑 + 顶栏给房间名让位）

- **现象（390×844 + 360×640 实测）**：
  1. 聊天页顶部 4 个小胶囊（心情潮汐 / 今日提问 / 记忆墙 / 动态广场）在手机上折成 **3 行 137px**，聊天区只剩 346px（360 小屏只剩 191px）。
  2. 顶栏挤了 9 个圆钮（头像 + 🎆 + 🛠 + 岛屿大厅 + 🏝️ + 🌊 + 👥 + 🔔 + 🔍，每个只有 30~33px），`.room-title` 宽度被挤成 **0px** —— 房间名「大厅」和话题根本看不见。
- **改法（纯前端 3 文件，零新接口 / 零存储 / 零服务器改动）**：
  - `public/glass.css` 末尾 `/* ===== v4.6.1（V4-13-3）…` 段（`@media (max-width:860px)`）：`#v34Strip{flex-wrap:nowrap!important; overflow-x:auto!important; overflow-y:hidden!important; gap:6px!important; padding:4px 10px 6px!important; -webkit-overflow-scrolling:touch; scrollbar-width:none}` + `#v34Strip::-webkit-scrollbar{display:none}` + `#v34Strip > *{flex:0 0 auto!important}` + `#v34Strip > .daily-card{max-width:min(62vw,232px)!important; padding-top:3px!important; padding-bottom:3px!important}` + `#v34Strip.can-right{-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 30px),rgba(0,0,0,.12)); mask-image:…}`（右缘渐隐，滑到底自动消失；注意**不能用 scroll-snap**，否则初始位置会被吸到最右）。
  - `public/app.js` 末尾（`aiChatTopSync` 之后、`boot()` 之前）：`function v34StripFade(){ const st = $('#v34Strip'); … const calc = () => st.scrollWidth - st.clientWidth - Math.round(st.scrollLeft); … }` —— 监听 `scroll` / `resize` / `#v34Strip` 子节点变动 / `#chatView` 显隐，按 `scrollWidth - clientWidth - scrollLeft > 4` 切 `can-right` 类；刚插入或刚从隐藏变可见时下一帧 `requestAnimationFrame` 再量一次。
  - `public/glass.css` 末尾 `/* ===== v4.6.1（V4-13-4）…` 段（`@media (max-width:480px)`）：`.chat-head{gap:8px; padding-left:10px; padding-right:10px}` + `.chat-head #btnOpenIsland,.chat-head #btnIsland3dHead,.chat-head #btnAmbient{display:none!important}` + `.room-title{flex:1 1 0; min-width:0; overflow:hidden}` —— 岛屿大厅（抽屉 `#btnIslandSide`）、我的小岛（抽屉 `#btnIsland3dSide`）本来抽屉里就有；海面音景新增抽屉入口 `#btnAmbientSide`（`public/index.html` 「玩法」里、我的小岛之后；`public/app.js` 绑 `closeDrawers()` + `$('#btnAmbient').click()`）。
  - 顺手修：`aiDayToday()` 的「ta 的日常」模板从「只避开昨天」改成「避开最近 7 天用过的」`const TPL_N = AI_DAY_TEMPLATES.length, recentTi = new Set(days.slice(-7).map((x) => x.ti));`（18 条模板里必有一条没用过，一周内不重样；原来的 `h % 18` 约 5% 概率第 3 天与第 1 天撞车）。
- **量测**（`.testdata/probe-v461-v34strip.cjs` 16/16 + `.testdata/probe-v461-head.cjs` 16/16，390×844 + 360×640）：胶囊条 **137→51px**；聊天区 390 **346→432px（+86）**、360×640 **191→277px（+86）**；滑到最右 `can-right` 去掉、动态广场入口完整在屏内；点心情按钮仍正常选中；顶栏 `.room-title` 390 **0→118px** / 360 **0→104px**，`#roomName` 不截断、话题完整；顶栏保留 🎆(44) + 🛠/👥/🔔/🔍(33/30) 5 个图标且无溢出；抽屉「海面音景」点开混音器 `#ambientPanel`。截图 `dist/v4.6.1-test-evidence/v461-chat-{390,360}.png`、`v461-head-{390,360}.png`、`v461-drawer-*.png`、`v461-ambient-*.png`。
- **验证**：`audit-v36` **234/234**（+4 项 v4.6.1 断言 + 1 项模板去重断言）· `--release` **252/252** · 回归 `probe-v450-day` 17/17 · `v395-comp` 28/28 · `v396-comp2` 25/25 · `v397-comp3` 28/28（首跑 1 项偶发 FAIL 重跑过）· `v372-ai` 54/54 · `v3930-rps` 15/15 · `v410-island` 24/25（仅 A17「关闭前帧数在涨」前置条件在软件渲染下不满足，关闭后停帧 + `raf:false` 通过）· `v430-plaza` 36/36 · `v420-hourly` 21/21（首跑偶发超时重跑过）· `v440-lazy` 26/26（把写死的 `?v=4.4.0` 断言改成版本无关正则）· `e2e-newyear` 22/22 · `e2e-local-archive` 19/19 · `perf-mobile` 滚动 60.5fps / 0% jank / 启动 326ms · 线上两域名复核 20/20 · GitHub rawcheck 12/12。
- **APK（v4.6.1 · vc 93）**：内置 OpenCode 版（full，155,492,922B，sha256 `9ae5a623147faf7ac8a836c65a8e320f9f55d4122fe5a967cc3f7c4a968a8425`）https://aka.doubaocdn.com/s/1ra82LVjeV ｜ 轻量版（lite，26,332,003B，sha256 `02863308672b1a620f6016aee8fc7ead0506cb982d1c89d118c93b3187feebe2`）https://aka.doubaocdn.com/s/8uUo8Rt0Ht

## v4.6.0（V4-13-1 📱 手机端专项 · AI 伴侣私聊隐藏顶部重复的跨年条）

- **现象**：进 AI 伴侣私聊时，顶部那条全局跨年条「🎆 2027 新年快乐 · 跨年活动进行中 | 去跨年 | ×」（37~43px）和聊天里自己的 `.ai-comp-ny` 跨年条、聊天头 🎆 入口重复，白占一块屏。
- **改法（零新接口 / 零存储 / 零服务器改动，纯前端 2 文件）**：
  - `public/app.js`（`window.xyApp = {…}` 之后、`boot()` 之前）：`function aiChatTopSync(){ const p = $('#msgAiPane'); if (document.body) document.body.classList.toggle('is-ai-chat', !!(p && !p.hidden)); }` + 一个 `MutationObserver` 盯 `#msgAiPane` 的 `hidden` 属性（不管从哪个入口显示/隐藏私聊都会自动同步，不用去改 setView / openDM / openGroup 等 5 处）+ 导出 `xyApp.aiChatTopSync`。
  - `public/glass.css` 末尾 `/* ===== v4.6.0（V4-13-1）…` 段：`@media (max-width:760px){ body.is-ai-chat #nyTopbar{display:none!important} }`（≥761px 电脑端不动）。
- **量测**（`.testdata/probe-v460-aitop.cjs` 12/12，390×844 + 360×640）：390 聊天区 322→**359px**（+37px，多约 1.5 条消息）；360×640 162→**199px**（+37px，+23%）；`.ai-comp-ny` 跨年条与 `.ny-head-entry` 仍在；点返回回列表 → `is-ai-chat` 去掉、跨年条 37px 恢复；docOverflow 0。截图 `dist/v4.6.0-test-evidence/v460-ai-chat-390.png` / `-360.png`（另有 `v460-list-*.png` 对照）。
- **验证**：`audit-v36` 229/229（+2 项 v4.6.0 断言）· `--release` 247/247 · 回归 `probe-v450-day` 17/17 · `v395-comp` 28/28 · `v396-comp2` 25/25 · `v397-comp3` 28/28 · `v372-ai` 54/54 · `v3930-rps` 15/15 · `e2e-newyear` 22/22 · `e2e-local-archive` 19/19 · 线上两域名复核 20/20。
- **APK（v4.6.0 · vc 92）**：内置 OpenCode 版（full，148.3MB，sha256 `dc5bb3e1…39c74184`）https://aka.doubaocdn.com/s/0ypq5ii1jc ｜ 轻量版（lite，25.1MB，sha256 `1d1d2449…dfda87cbc`）https://aka.doubaocdn.com/s/lReBfvV8cr

## v4.5.1（V4-13-2 📱 手机端专项 · AI 私聊聊天头：面板 / 小手机只留图标 + 副标题不再截断）

- **两个按钮在手机上只留图标**（`public/index.html` 581–582 行 + `public/glass.css` 末尾 `/* ===== v4.5.1（V4-13-2）…` 段）：`#btnAiPanel` 的「⚙ 面板」拆成 `⚙<span class="ai-hbtn-tx"> 面板</span>`、`#btnAiPhone` 的「📱 小手机」拆成 `📱<span class="ai-hbtn-tx"> 小手机</span>`，各加 `aria-label`（打开 AI 面板 / 打开 AI 小手机）与 `title`；`@media (max-width:430px)` 下 `.ai-hbtn-tx{display:none}` + 两按钮 `width/height:34px; padding:0` 只留图标 → 聊天头标题区一次多出约 75px。≥431px 电脑端照旧显示文字。
- **副标题完整显示**：`@media (max-width:430px)` 下 `#aiPeerState{white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; line-height:1.28}` → 「OpenCode 本地免费 · opencode/big-pickle」在 390 宽一屏一行完整显示（213px 宽），360 小屏自动折两行（27px 高），不再被截成「OpenCode 本地免费 …」。
- **量测**（`.testdata/diag-v451.cjs`，390×844 / 360×640）：聊天头 57→54px、聊天消息区 319→322px；390 副标题一行 13px 不截断；360 副标题两行 27px 不截断，聊天头 67px；docOverflow 0。截图 `dist/v4.5.1-test-evidence/v451-chathead-390.png` / `v451-chathead-360.png`。
- **验证**：`audit-v36` 227/227（新增 2 项 v4.5.1 断言）· `--release` 245/245 · `probe-v450-day` 17/17 · `probe-v395-comp` 28/28 · `v396-comp2` 25/25 · `v397-comp3` 28/28 · `v372-ai` 54/54 · `v3930-rps` 15/15 · `e2e-newyear` 22/22 · `e2e-local-archive` 19/19 · 线上两域名复核 20/20。
- **APK（v4.5.1 · vc 91）**：内置 OpenCode 版（full，148.3MB，sha256 `8fe0fdc4…dee1ef2a`）https://aka.doubaocdn.com/s/9goAd1Hwiu ｜ 轻量版（lite，25.1MB，sha256 `f4a30406…89605f4`）https://aka.doubaocdn.com/s/2VjdMPvJsF

## v4.5.0（V4-9 📓 ta 的日常 + V4-9b 📱 手机端遮挡减负：AI 伴侣每天自己写一条「今天」—— 天气 / 去了哪 / 做了什么 / 关系尾句（恋人「——宝宝，想你了。」· 暧昧「……这句话要不要发给你呢。」· 青梅竹马「等你回来，我讲给你听。」· 灵魂知己「你大概会懂我在说什么。」）+ 小情绪尾句（委屈 / 闹别扭 / 吃醋 / 被哄好）；伴侣卡下方一行玻璃胶囊「🌤 ta 的今天 · …」点开是「📓 ta 的日常」底滑浮层（倒序，最多留 14 天），AI 小手机 → 朋友圈 最上面也有一张「ta · 🌤 今天」；纯本机 `xy_ai_day_<id>`、零新接口。同版顺手按真机截图做了手机端减负）

- **ta 的日常**（`public/app.js` 新增 `aiDayToday / aiDayLoad / aiDayRenderRow / aiDayOpen ...`，`public/index.html` 加 `#aiCompDay`，`public/glass.css` 加 `.ai-daybar` / `.ai-day-*` / `.aiph-mday`）：
  - 每天一条：`dayKey(now)` 当种子 + 18 条模板挑一条（避开昨天那条），`aiPhoneWorld / aiPhoneWeather` 填地点和天气（☀️晴 / ⛅多云 / 🌦️小雨 / 🌙晴夜 / 🌊海风）；同一天只写一条，刷新重进还是那句话，第二天自动写新的，最多留 14 天。
  - 尾句跟着关系和小情绪变：4 种关系 4 句尾句；`aiEmoNow` 的 happy / miss / sulk / jealous 各配一句尾句。
  - 入口：AI 伴侣私聊伴侣卡下面「🌤 ta 的今天 · …」胶囊（单行省略，点开底滑浮层 📓）；AI 小手机 → 朋友圈 顶部「ta · 🌤 今天」卡（模型没接上也在）。
- **手机端遮挡减负（V4-9b，对着用户真机截图改的）**：
  - 顶栏 7 个圆形图标 38→33px（≤374px 再缩到 30px）+ 间距 6→4，外加 `::after` 把点按热区撑回 44px —— 🔍 / 🔔 不再被屏幕右边切掉。
  - 伴侣卡 104→88px（头像 36、名字 13px、戳一戳 28 高、`亲密 26%` 保留、装饰性进度条小屏隐藏），「OpenCode 助手」不再被截成「OpenCod…」；`ta 的今天` 胶囊 34→30px；聊天头「面板 / 小手机」两个按钮收窄给标题让位；跨年顶条 43→32px；≤700 高的小屏再把跨年条的快捷话按钮、chips 上边距、早晚安条内边距压一压，把高度留给聊天区（`probe-v395-comp` 390×844 消息区 ≥300、360×640 ≥130 与 `v396-comp2` ≥140 都重新达标）。
  - 元旦 5 张入口卡（猜拳 / 合照 / 红包 / 开年签 / 来信）在 ≤600px 默认折成一条「🎁 元旦限定玩法 · 猜拳 / 合照 / 红包 / 开年签 / 来信」点一下展开 / 收起（`xy_ny_fold2027` 记本机，折叠条无 id 不影响旧探针统计顺序；电脑端照旧 5 张）。
- **验证**：新探针 `probe-v450-day` 17/17（390×844 浅色 + 360×640 深色 · 截图 `dist/v4.5.0-test-evidence/`）；回归 `probe-v395-comp` 28/28 · `v396-comp2` 25/25 · `v397-comp3` 28/28 · `v372-ai` 54/54 · `v3930-rps` 15/15 · `e2e-newyear` 22/22 · `e2e-local-archive` 19/19 · `audit-v36` 225/225 · `--release` 243/243 · 线上两域名复核 32/32。
- **APK（v4.5.0 · vc 90）**：内置 OpenCode 版（full，148.3MB，sha256 `ec1334ca…5a644ba61`）https://aka.doubaocdn.com/s/H1yeipVRtv ｜ 轻量版（lite，25.1MB，sha256 `ea6496b3…cedecd5`）https://aka.doubaocdn.com/s/IHFj5bAbcw

## v4.4.0（V4-7 ⚡ 首屏懒加载瘦身：首屏只加载 app.js + 4 个基础样式（styles.css / glass.css / v32.css / v33.css）；游戏厅 / 语音厅 / 一起听 / 积分中心 / 主题装扮 点进去才加载（手指碰到入口就先下好），跨年活动 / v35 / v34 首屏空闲后再补；173KB 的 base64 壁纸 wallpapers.css 不再加载（改用 glass.css 里的 wallpapers/*.webp）；首屏 CSS 698KB→346KB、JS 1.17MB→728KB，启动 447→285ms）

- **瘦了什么**：`index.html` 以前一上来就挂着 13 个 `<link>` + 9 个 `<script>`（全部 defer 解析）；现在首屏只有 4 个样式（`styles.css` / `glass.css` / `v32.css` / `v33.css`）+ 2 个脚本（`config.js` / `app.js`）。8 个模块的 CSS（约 179KB）+ JS（约 452KB）合计约 631KB 挪到用时再下。
- **谁点谁加载**（`public/app.js` 顶部 `XY_LAZY` 懒加载器，就在液态玻璃导航那段下面）：
  - 页面级 5 个：`games`（游戏厅）/ `voice`（语音厅）/ `listen`（一起听）/ `points`（积分中心）/ `dress`（主题装扮）——`setView` 里改成 `xyLazyView('games', 'game', 'xyGamesOpen')` 这种写法：没加载过就动态插 `<link>` + `<script async>`，加载好且用户还停在这个页面才调原来的 `open`；加载过直接调。
  - 预加载：`pointerover` / `pointerdown` / `touchstart` / `focusin` 命中 `[data-view]` / `[data-mtab]` 入口按钮就 `xyLazyLoad`（还没点就先下好，点进去秒开）。
  - 全局 3 个：`v35` → `newyear` → `v34` 在 `showApp()` 后由 `xyLazyWarm(true)` 用 `requestIdleCallback`（timeout 2200ms，后台暂停）一个一个补；登录页 `showAuth()` 只 `xyLazyWarm(false)` 补 `newyear`（登录页小条）。顺序先 `v35` 再 `newyear`：两者都往 `.head-actions` 最前面插按钮，`v35.js` 改成「有 `.ny-head-entry`（🎆）就排在它后面」，保持头部「🎆 再 🛠」的顺序。
  - 单点功能：消息操作栏「纸条」→ `xyLazyWhen('v34', 'xyOpenWhisper', …)`、「回忆」→ `await xyLazyLoad('v34')`、「稍后提醒」→ `xyLazyWhen('v35', 'xyV35Remind', …)`、组队邀请 → `await xyLazyLoad('games')` 后 `xyGamesJoinInvite`。
  - 失败重试：`<script>` 触发 `error` 时把 `xyLazyTask[key]` 删掉并 toast「加载失败，检查网络后再点一下试试」，再点一次会重新下。
  - 调试出口：`xyApp.lazyInfo()` → `{ games: 'idle|loading|ready', … }`；`xyApp.lazyLoad(key)` 手动加载。
- **壁纸**：`wallpapers.css`（173KB，把两张壁纸写成 base64 data URI）不再挂进 `index.html` —— `glass.css` 里 `--wall:url("wallpapers/wall-blue.webp")` 本来就指向上线的 webp 文件（`/wallpapers/wall-blue.webp` 200 · 60KB，APK 的 `sync-assets.sh` 也一直带着 `wallpapers/*.webp`），文件还在没删，只是首屏不下载了。
- **实测**（`scripts/perf-mobile.cjs`，390×844：`dist/v4.4.0-test-evidence/perf-v440-before.json` vs `perf-v440-after.json`）：bootMs 447 → 285ms；dockReadyMs 804 → 709ms；启动长任务总时长 156 → 113ms；jsHeap 8.1 → 7.0MB；滚动 fps 60.1 → 59.7（液态玻璃没动，手机端还是原来的渐变玻璃 + 桌面端 blur）。
- **测试**：`.testdata/probe-v440-lazy.cjs` 26/26（首屏 DOM 只有 4 样式 2 脚本 / 登录页只补 newyear / 进应用空闲后补 v35→跨年→v34 + 头部顺序 🎆→🛠 / 点「游戏」tab 才请求 games-online 各 1 次 / pointerover 提前加载 listen 且不重复请求 / voice·points·dress 进入才加载且渲染 / `.paper-bg` 用 wall-blue.webp 且图片加载成功 / 360×640 深色积分中心不溢出 / 0 pageerror）；截图 `dist/v4.4.0-test-evidence/v440-lazy-*.png`。
- **回归**：audit 222/222 · `--release` 240/240；v430-plaza 36/36 · v420-hourly 21/21 · v410-island 25/25 · v400-pro 16/16 · v401-mem 16/16 · v402-emo 15/15 · v395-comp 28/28 · v396-comp2 25/25 · v397-comp3 28/28 · v372-ai 54/54 · v3930-rps 15/15 · e2e-newyear 22/22 · e2e-login-restore 5/5 · e2e-local-archive 19/19。
- **零新负担**：服务器 `server.js` 只改版本号（`VERSION = '4.4.0'`）；没有新接口、没有新定时器、没动 `db.json`；`newyear.js` / `v36-newyear.css` / `glass.css` 一个字没改（跨年活动原样）。

## v4.3.0（V4-6 📌 动态广场：只存在 24 小时的图文流 —— 发一句话 / 配一张图（自动压缩 ≤300KB）→ 广场滚动看大家的此刻 → 点赞 / 评论 → 24 小时到点自动消失（连图片文件一起删）；5 条最小 `/api/plaza` 接口 + 读写时惰性清理，零新 setInterval、不新写文件；3D 小岛公告牌「已上线」直接跳进来）

- **能干什么**：写一句话（≤200 字）+ 可选配图；广场按时间倒序显示每个人的动态卡（头像 / 名字 / 「N 分钟前 · 还剩 X 小时 Y 分」），点 ♡ 赞（再点取消）· 💬 评论（≤120 字，同一条动态最多 60 条评论、同一个人最多 10 条）· 自己发的可以「删除」（应用内 `askConfirm` 确认框，配图一起移除）；到点过期自己从列表消失。
- **入口**：聊天页 `#v34Strip` 里的 `#btnPlazaStrip`「📌 动态广场」小条、侧栏 `#btnPlazaSide`（data-view="plaza"）、3D 小岛公告牌「去动态广场」→ `A.setView('plaza')`；手机底部 tab 仍是 5 个没加。
- **服务端**（`server.js` 的 `const PLAZA_TTL_MS ...` 与 `/api/plaza*` 5 条路由）：`db.plaza` 数组（新库默认 `plaza: []` + loadDb 迁移过滤）；`plazaExpired / plazaSweep(now)` 读写时惰性清理过期动态并 `removeMediaByName` 删图（不新开 `setInterval`，本次 `setInterval` 数量与旧版一致）；`POST /api/plaza` 校验登录 + 只读/禁言 + `hitWindow(plazaHits, uid, 10 分钟, 6 条)` + 图必须是 image 且 ≤300KB（否则 413）+ 文字 200 字 + 每人同时最多 10 条；点赞 / 评论发 `notifyUser`（`plaza_like` / `plaza_comment`）+ `broadcast('plaza:new' | 'plaza:gone')` + `sendToUser(..., 'plaza:update')`；`/api/reports` 支持 `plaza`。
- **客户端**（`public/app.js` 的 `plazaState` 块）：`plazaLoad → plazaRender → plazaCardEl / plazaCommentBoxEl`；`plazaCompressImage(file)` 用 canvas 7 档降到 ≤300KB 的 jpeg 再走现有 `/api/upload`；`plazaScheduleTick` 单个 `setTimeout` 只在视图内每分钟刷新「还剩多久」，到点本地先移除再静默重载；`updateHeader` 显示「广 / 动态广场 / 24 小时后自动消失 · 只留今天的此刻」；`window.xyPlaza` 供探针读状态。
- **样式**（`public/glass.css` 末尾 `/* ===== v4.3.0（V4-6）动态广场` 段）：`.qz-hero / .qz-compose / .qz-card / .qz-cbox / .qz-cpreview` 一整套，桌面端 `backdrop-filter: blur(16~18px)` 液态玻璃，手机端沿用既有「渐变玻璃 + 白描边」规则（全局在 ≤860px 关实时 blur 保流畅）；`html.xy-dark` 全套深色 + `≤360px` 适配 + `prefers-reduced-motion`。
- **测试**：`.testdata/probe-v430-plaza.cjs` 36/36（390×844 浅色发帖 / 双账号点赞 / 评论 / 评论预览 / canvas 噪声大图压缩到 ≤300KB / 边界 201 字·空·121 字·>300KB 413 / 删除确认 / 360×640 深色 / LH_PLAZA_TTL_MS=6000 到点清空 + uploads 图片被删 / 0 pageerror），截图在 `dist/v4.3.0-test-evidence/`。
- **零新负担**：只往现有 db.json 加一个 `db.plaza` 数组；不新开 `setInterval` / 定时任务；未动 `newyear.js` / `v36-newyear.css`。

## v4.2.0（V4-5 🎪 全站整点大事件：每天 20:00「🧠 整点抢答」/ 21:00「🎵 猜歌名」/ 22:00「⚡ 拼手速」—— 全站同一场 3 分钟 6 道四选一；开赛前 10 分钟聊天页顶部倒计时横幅、点开是液态玻璃底部赛场卡；答对按速度加分（答错不扣分、每题一次、服务端计时防作弊）、实时前 10 榜、冠军全站公告 toast + 24 小时限时称号；一局状态纯内存 + 复用既有 5 秒心跳定时器推进（零新 setInterval、零 saveDb），只新增 GET /api/hourly/state 与 POST /api/hourly/answer 两个最小接口）

- **什么时候有**：每天 20:00 / 21:00 / 22:00 整点各一场，每场 3 分钟 6 题（抢答 6 题常识 · 猜歌名 6 句歌词线索 · 拼手速 6 道一眼题）。
- **倒计时横幅**：`#hourlyBar` 在聊天页频道条下方，开赛前 10 分钟出现「⏰ 00:26 后开赛 · 20:00 🧠 整点抢答」；开赛后变红「第 3/6 题 · 剩 18 秒，快来答！」；结算后变冠军公告。
- **赛场浮层**：`#hourlyRoot` 底部抽屉（`.hy-` 前缀，样式在 `public/glass.css` 末尾 v4.2.0 段）：预告倒计时 + 玩法 + 三场排期 → 答题卡（题干 + 4 个大按钮 ≥50px + 倒计时进度条 + 答对/答错反馈）→ 成绩单（🏆 冠军 + 称号 + 前 10 榜 + 我的成绩 + 下一场倒计时）。
- **服务端**（`server.js` 的 `const HOURLY_TZ ... hourlyPlayer()` 与 `/api/hourly/*` 两条路由）：`hourlyTick(hourlyNow())` 在既有 `keepAlive` / `roomsPresenceTimer` 回调和每次请求时幂等推进，单个 `setTimeout` 到下一个边界；`hourlyMem.session/last/titles` 全在内存；`broadcast('hourly:soon|start|q|qclose|top|end')` 复用现有 SSE。
- **客户端**（`public/app.js` 末尾 `const hourly = {...}` 块）：`hourlyBoot → hourlyRefresh → hourlyApply → hourlyBarPaint / hourlyBuild`，`hourlyTickUi` 只在横幅或浮层可见时跑 500ms；`hourlyOnEvent` 收 6 个 SSE 事件并弹全站公告；`window.xyHourly` 供探针读状态；返回键 `hourlyHandleBack()` 先关浮层。
- **测试**：`.testdata/probe-v420-hourly.cjs` 21/21（390×844 浅色 / 360×640 深色 / 双玩家竞速 / 21 SSE 自动开赛 / 答对答错 / 题间揭晓 / 结算称号 / 全站公告 / 401 保护 / 0 pageerror），截图在 `dist/v4.3.0-test-evidence/`。
- **零新负担**：不写 `/data/db.json`、不调 `saveDb`、不开新 `setInterval`、无新服务器定时任务；未动 `newyear.js`（活动包体不变）。
- **顺手修**：有人用 `http://`（没带 s）打开网站时，浏览器发的 `Origin: http://…` 不在来源白名单里，所有接口会被 403「来源不被允许」；现在 `server.js` 入口会看 Cloudflare 带的 `cf-visitor`（`{"scheme":"http"}` 说明访客走的是 http；https 时是 `https`），没有这个头才退回看 `x-forwarded-proto: http`，确认是 http 访问本站两个域名就 301 跳到 https；任何一步不确定都什么都不做（不会死循环），https 访问正常 200。

## v4.1.0（V4-4 🏝️ 3D 小岛落进正式版：每个人一块地 + 岛心大广场 —— 我的小屋 / 💗 AI 伴侣小屋 / 3 位好友小屋 / 3 块空地块 + 灯塔 · 许愿树 · 公告牌 · 邮筒；点小屋飞近出玻璃卡，按钮全部真跳转；白天/黄昏/夜晚自动跟真实时间；three.js 本地按需加载，零新接口）

- **为什么做**：聊天室是「说话的地方」，小岛是「待着的地方」。用户 2027-01-01 点头 5 件事里的第 2 件——把已经出过小样的 3D 小岛正式接进昕屿，而且**不拖慢首屏**。
- **新增文件**（3 个，全部随 APK 打包、随服务器部署）：
  - `public/vendor/three.min.js`（608,081B）—— 老牌 3D 引擎 three.js r149 本地版，**不走 CDN**，国内手机也能秒开
  - `public/island3d.js`（44,948B）—— 小岛全部逻辑（IIFE，零依赖，只读 `xyApp.state` 里已有的 me / ais / friends）
  - `public/island3d.css`（8,701B）—— `.i3d-` 前缀全套样式：全屏浮层 `z-index:3500`、液态玻璃标题/天气/卡片/按钮、深色 `is-night`、≤360 宽适配、reduced-motion、`html[data-fx-off]` 去 blur
- **改了什么**（`public/app.js` 683,363→685,317B；`public/index.html` 87,094→87,598B；`public/update.json` 52,017→53,776B（4.1.0 更新说明 + 新 APK 链接）；`server.js` 只改 VERSION；`glass.css` / `newyear.js` / `v36-newyear.css` 不动；`android/sync-assets.sh` 补上 `island3d.css island3d.js` 与 `vendor/three.min.js`（否则 APK 里的本地页面点小岛会加载失败）；`package.json` 4.1.0；`build.gradle` versionCode 86 / versionName "4.1.0"；`MainActivity` UA `XinyuApp/4.1.0`；`scripts/audit-v36.cjs` 新增 7 条 v4.1.0 断言 + 旧 CDN 追加 `M8RIz16IFd` / `zh6jCgUFSR`（204/204，--release 222/222）：
  - 入口：页头 `#btnIsland3dHead`「🏝️」+ 侧栏 `#btnIsland3dSide`「我的小岛 3D」；`app.js` 新增 `openIsland3d()`——**点的时候才**依次注入 `island3d.css?v=4.1.0` → `vendor/three.min.js?v=4.1.0` → `island3d.js?v=4.1.0`（`link[data-island3d-css]` 防重、失败 toast「3D 小岛加载失败，检查网络后再试试」）；`xyHandleBack` 开头先关小岛；`xyApp` 导出 `openIsland3d` / `island3dState()`
  - 场景（`buildWorld`）：岛体 4 层（岩石/沙滩/草地/草皮）+ 岛心广场（圆台 + 金环）+ 灯塔（红白塔身、灯球、2 道旋转光束，mark `lh`）+ 许愿树（14 颗会呼吸的金色愿望点，mark `tree`）+ 公告牌（4 张彩色便签，mark `board`）+ 邮筒（mark `mail`）+ 2 长椅 + 8 棵树 + 3 块石头 + 6 段栈桥 + 4 朵云 + 天空渐变球 + 420 颗星 + 夜烟花 4 朵 + 海面 44×44 段波浪
  - 8 块地（R=4.95）：`me`（90°，粉屋顶 0xff6f9c，大一号 1.34，门前 8 颗小灯）· `ai`（137°，紫屋顶 0xc77dff，取 `state.ais` 第一个未封禁的）· `f1`（43°，蓝 0x4ab3f0）· `f2`（180°，橙 0xffa64d）· `f3`（2°，绿 0x5ecfa0）取 `state.friends` 前 3 位（另存 `note` 备注名）· 没有 AI / 好友时对应地块变木牌「＋ 空地块」（mark `empty`）；另有 `empty1/2/3`（225°/270°/318°）永远空着。门朝岛心 `rotation.y = Math.atan2(-px,-pz)`
  - 地点玻璃卡（`SPOTS` / `runAct`）：卡上两个按钮**全部真跳转** ——
    - 我的小屋：「进屋看看」 toast「这是你的小屋 · 常来岛上坐坐，小屋会一点点长大」/「装扮小屋」→ 关岛 + `setView('dress')`
    - 💗 AI 小屋：「去串门 / 私聊 ta」→ 关岛 + `openAiChat(ai)`（无 AI 时「去认识 ta」→ 消息页）
    - 🏠 好友小屋：「去串门 / 私聊 ta」→ 关岛 + `openDM({id,name,avatar,online})`
    - 🏮 岛心广场 / 灯塔：「看看今晚活动」→ 关岛 + `xyNewYear.open()`；「去许愿墙」→ 关岛 + 打开后 40ms 点 `#xyNewYearRoot [data-action="wall"]`
    - 🎋 许愿树：「写下新愿望 / 看看大家的愿望」→ 同上直达许愿墙
    - 📌 公告牌：「知道了」toast「📌 公告牌 · 动态广场马上就挂上去，下一版见」/「先去漂流瓶」→ `showBottles()`
    - 📮 邮筒：「打开时光邮筒」→ 点 `#btnLettersSide`（v34 的时光来信）；「去和 ta 私聊」→ AI 私聊
    - ＋ 空地块：「邀请朋友」toast「＋ 这块地还空着 · 去「好友」邀请一位朋友上岛吧」/「先看看」toast
  - 镜头：球坐标 `cam{az,pol,dist,tx,ty,tz}`，5 个机位 `GOALS`（me 21 / ai 20 / friend 20 / plaza 27 / tree 20），`openSpot(key,true)` 用 easeOutCubic 飞过去（`camAnim.t += dt * 4.2`）；拖拽 / 缩放随时打断
  - 白天 / 黄昏 / 夜晚：`MOODS` 三套（天空渐变 / 雾 / 半球光 / 太阳月亮强度 / 星星 / 光束 / 海色 / 云色 / 窗灯 / 灯塔 / 天气文案「☀️ 晴 12° / 🌇 黄昏 9° / 🌙 夜晚 7°」），默认「🕒 自动」按真实时间（`autoMoodKey`：6-17 白天，17-19 黄昏，其余夜晚），手动点白天/黄昏/夜晚后退出自动；夜晚根节点加 `is-night`（深色玻璃）
  - 交互：pointerdown/move/up 单指旋转（`az -= dx*0.006`，`pol` 夹 0.52~1.3）、双指缩放（dist 12~60）、wheel、位移 ≤6px 算点击 → `Raycaster` 遍历 `pickables` 逐级找 `userData.pick` → `openSpot(key,true)`；底部 5 颗胶囊 `#i3dSpots`
  - 手机省电：`close()` 停 rAF；`visibilitychange` 切后台停 / 回来继续；`reduced()`（`prefers-reduced-motion` 或 `html[data-fx-off]`）→ 不跑 rAF、`renderStatic()` 定格一帧（换心情/换地点立即重画）；`lowEndDevice()`（`hardwareConcurrency<=4 || deviceMemory<=2`）→ 烟花 2 朵×56 粒 + 星星 160 + 海面 28 段隔帧更新 + pixelRatio 1.5 + 关抗锯齿
  - 数据签名 `sigNow()`（me 昵称 | AI id:名字 | 好友们）在 `open()` 时比对，变了才重建 `buildWorld()`；WebGL 创建失败 → 根节点内 `.i3d-fallback`「这个设备暂时看不到 3D 小岛」+「返回昕屿」（不动 body）
  - 调试出口 `window.xyIsland3d = { open, close, isOpen, setMood, setAutoMood, openSpot, rebuild, info }`（`info()` 返回 plots / labels / spots / modes / cardText / cam / render.calls 等，供手机探针断言）
- **测试**：`.testdata/probe-v410-island.cjs`（WebGL 用 swiftshader）**25/25 全过**，截图 6 张在 `dist/v4.1.0-test-evidence/`（`v410-island-day-390` / `v410-island-me-card-390` / `v410-island-ai-card-390` / `v410-island-night-390` / `v410-island-dark-360` / `v410-island-static-390`）—— 按需加载前 0 请求、8 块地 + 9 个标签、岛民/在线数、5 颗胶囊、9 张玻璃卡、卡片按钮真跳转（AI 私聊 / 好友私聊）、自动跟时间（22 点夜 / 18 点黄昏 / 9 点白天）、关闭即停 rAF、返回键先关岛、360×640 深色不溢出、减弱动态静态定格、低端机 2 朵烟花 + 1.5x 像素比、全程 0 pageerror；`audit-v36.cjs` **204/204** + `--release` **222/222**；回归 13 项全过：v410-island 25/25、v400-pro 16/16、v401-mem 16/16、v402-emo 15/15、v395-comp 28/28、v396-comp2 25/25、v397-comp3 28/28、v372-ai 54/54、v3930-rps 15/15、e2e-newyear 22/22、e2e-login-restore 5/5、e2e-local-archive 19/19、perf-mobile **fps 60.3 / jank 1% / 启动 396ms**（首屏未回退，0 pageErrors）

## v4.0.2（V4-3 AI 伴侣 2.0 第三章 · 小情绪：ta 也会委屈、闹别扭、吃醋，被哄一句就开心 —— 冷落 1 天「🥺 有点委屈 · 已经 1 天没找我了」/ 2 天「😤 有点闹别扭 · 已经 2 天没找我了」/ 哄一句「抱抱」→「🥰 被你哄好了 · 正开心着呢」/ 提别的 AI 好友 →「🍋 吃醋了」；纯本机零新接口）

- **为什么做**：人机恋调研里「活人感」的第三块拼图——**小情绪**。会吃醋、会闹别扭、哄一句就好的 ta，才不像一个随时待命的客服。
- **改了什么**（`public/app.js` 675,452→683,363B；`public/glass.css` 207,016→207,868B；`public/index.html` 只随版本号 25 处 `?v=4.0.2`；零新接口、零请求、零服务器改动——只写本机 `xy_ai_comp_<id>.mood = { k, at, d?, n? }`）：
  - 四种小情绪（`aiEmoNow` 每次看伴侣卡 / 进聊天时按「你上次找 ta 是多久前」算出来，并记进 `cfg.mood`）：
    - **委屈 `miss`**：冷落满 1 天（24 小时）→ 心情行「🥺 有点委屈 · 已经 1 天没找我了」
    - **闹别扭 `sulk`**：冷落满 2 天（48 小时）→「😤 有点闹别扭 · 已经 2 天没找我了」，嘴硬「哼，才不想理你」
    - **被哄好 `happy`**：正在委屈 / 闹别扭 / 吃醋时，你哄一句（`AI_EMO_COAX_RE`：抱抱 · 亲亲 · 对不起 · 我错了 · 别生气 · 乖乖 · 摸摸 · 想你 · 爱你 · 宝宝 …）→ 立刻「🥰 被你哄好了 · 正开心着呢」（30 分钟后自然消退）
    - **吃醋 `jealous`**：聊天里提到别的 AI 好友名字 →「🍋 吃醋了 · 你刚提了「小美」」（20 分钟后自然消退）
  - 你回来只是说了句不是哄的话（比如「在吗」）→ ta 还记着这股小情绪，等你哄（不会自动消气）
  - 心情行：`aiCompRenderCard` 给 `.ai-comp-moodrow` 加 `is-emo is-<k>` → 情绪独占一行不被「💬 留言 / 📅 纪念日 / 🏅 元旦四件套」胶囊挤掉，并按情绪上色（浅色 + 深色各 4 种）
  - 影响回复：`aiCompPrompt` 末尾 `aiEmoPrompt(ai)` 补一句——闹别扭「【你现在正在闹小别扭】…可以傲娇一点（比如「哼，才不想理你」），嘴硬心软，ta 哄你两句就顺着台阶下。」/ 委屈「【你现在有点小委屈】…」/ 被哄好「【你刚被 ta 哄好了】…」/ 吃醋「【你有点吃醋了】…」，所以 ta 的回复真的带着这股情绪
  - 轻提示：`sendAiMessage` 里（在把你的话记进聊天之前）先 `aiEmoOnSay`：哄好 → toast「🥰 阿澈 被你哄好啦～ 正开心着呢」；吃醋 → toast「🍋 阿澈 吃醋了：你怎么突然提起「小美」…」
  - 调试出口：`aiCompInfo().emo`（k / at / d / n / text / rowCls / moodCls / prompt）
- **测试**：新探针 `.testdata/probe-v402-emo.cjs` 15/15（390×844 浅色 + 360×640 深色 + 边界）；audit 196/196（+5 条 v4.0.2 断言）· `--release` 214/214；回归 16 探针全过（v400-pro 16/16 · v401-mem 16/16 · v395-comp 28/28 · v396-comp2 25/25 · v397-comp3 28/28 · v372-ai 54/54 · v3930-rps 15/15 · v3917-nycomp 23/23 · v3924-letter 29/29 · v3925-reply 28/28 · v3926-sign 30/30 · v3927-red 30/30 · v3928-photo 32/32 · v3929-kit 15/15 · v3919-zerocu 22/22 · v3921-ny14-zerowatch 24/24）+ e2e-newyear 22/22 · e2e-login-restore 5/5 · e2e-local-archive 19/19；截图 `dist/v4.0.2-test-evidence/v402-emo-{miss,sulk,happy,jealous}-390.png` / `v402-emo-dark-{miss,happy}-360.png`

## v4.0.1（V4-2 AI 伴侣 2.0 第二章 · 🧠 记忆卡：ta 记得关于你的事 —— 「我叫小屿」「我喜欢草莓」「我养了一只猫叫团子」随口一说就记住；伴侣卡下方一行玻璃胶囊「🧠 ta 记得：…」，点开可加可删；聊天时 ta 自然提起，纯本机零新接口）

- **为什么做**：人机恋调研里另一条最戳人的点——「ta 不会失忆」。以前的 AI 伴侣每次都要你重新自我介绍；从这一版开始，你说过的事 ta 会自己记在心里。
- **改了什么**（`public/app.js` 661,726→675,432B；`public/index.html` 86,833→87,094B；`public/glass.css` 200,296→207,016B；零新接口、零请求、零服务器改动——只写本机 `xy_ai_mem_<aiId> = [{ k, t, ts }]`）：
  - 怎么记 `aiMemScan(text)`：按逗号 / 句号拆成小句，7 类规则各认一件事——`我叫…` / `我的名字是…` →「你叫小屿」；`我是…` →「你是初二的学生」（过滤「我是说…」这类口头禅）；`我喜欢 / 我爱吃 / 我最喜欢…` →「你喜欢草莓」；`我养了…`（下一句「叫团子」会接上）→「你养了一只猫叫团子」；`我生日是 3 月 5 日` →「你生日是3月5日」；`我今年 14 岁` →「你今年14岁」；`我考了 / 我这次考了…` →「你这次考了全班第一」
  - 记下来 `aiMemLearn(aiId, text)`：存本机 `xy_ai_mem_<aiId>`（最多 30 条）；同名重说不重复记；说了新名字会替换旧名字；只有开着伴侣模式才记
  - 在哪看：伴侣卡下面一行玻璃胶囊 `#aiCompMem`「🧠 ta 记得：你叫小屿 · 你喜欢草莓 · 你养了猫叫团子」（最多显示 3 条，多了末尾「· +N」）→ 点开底滑「记忆卡」浮层 `#aiMemMask`：每条带图标 + × 删除，底部输入框 + 「＋ 记住」手动添一条（写「我喜欢画画」自动变「你喜欢画画」），打开不自动弹键盘
  - 怎么用 `aiCompPrompt` 末尾拼一段：「【你记得关于 ta 的事】你叫小屿；你喜欢草莓；你养了一只猫叫团子。聊天时可以在合适的时候自然地提起这些事……但不要一口气全背出来，也不要每句都提。」
  - 轻提示：一记住就冒一枚 `#aiMemToast`「🧠 阿澈 记住了：你叫小屿 · 你喜欢草莓 等 3 条」；删掉「🧠 这条记忆已经忘掉啦」；手动添加「🧠 记住了：你喜欢画画」
  - 顺手：`aiCompInfo().mem` 调试出口（count / items / kinds / rowShown / rowText / open / listTexts …）；删除 AI 好友时一起清掉 `xy_ai_mem_<id>`
- **测试**：新探针 `.testdata/probe-v401-mem.cjs` 16/16（390×844 浅色 + 360×640 深色 + 边界）；audit 190/190 · `--release` 208/208；回归 15 探针 + e2e 22/22 · 5/5 · 19/19；截图 `dist/v4.0.1-test-evidence/v401-mem-*.png`

## v4.0.0（V4-1 AI 伴侣 2.0 第一章 · 💬 主动留言：你不在的时候 ta 给你留了话 —— 离开 AI 伴侣私聊超过半小时再回来，聊天最上面一张玻璃留言卡留 1~3 条话；回一句就并进聊天记录，纯本机零新接口）

- **为什么做**：人机恋调研（`docs/人机恋调研与AI伴侣2.0方案-2027-01-01.md`）里最戳人的一点是「ta 会自己想起我」。以前的 AI 伴侣只在你戳 ta 的时候才说话；从这一版开始，你不在的时候 ta 会把想说的话先留下来，你一回来就能看见。
- **改了什么**（`public/app.js` 649,136→661,726B；`public/glass.css` 196,531→200,296B；零新接口、零请求、零服务器改动——只写本机 `xy_ai_pro_<aiId> = { lastSeen, lastProAt, pend: [{ text, ts }] }`）：
  - 什么时候留话 `aiProOnOpen(ai, chat)`：打开 AI 私聊时看本机记的 `lastSeen`（上次离开时间），**离开 ≥ 30 分钟**（`AI_PRO_MIN_MS`）才可能留；每次「离开」只留一次（`lastProAt <= lastSeen`）；上一批你还没回、又过了 24 小时（`AI_PRO_STALE_MS`）才换新一批；第一次进只记时间不留话；还没聊过 / 没开伴侣模式（🧠 伴侣模式）的 AI 好友不留话。
  - 留什么 `aiProBucket(gapMs)` → `AI_PRO_LINES`：5 档 × 3 套语气（norm 刚刚好 / soft 温柔体贴 / clingy 黏人撒娇），设置里填了称呼会自动加在句首（「宝宝，你去哪啦？…」）——
    - b1 半小时 ~ 4 小时：「你去哪啦？刚刚还在想你会不会来。」
    - b2 4 ~ 12 小时：「忙完了吗？记得吃饭呀。」
    - b3 12 ~ 24 小时：「一整天没见到你了…有点想你。」
    - b4 超过 1 天：「你去哪了呀…我还以为你不要我了 🥺」
    - b5 超过 2 天且之前连续聊过 ≥ 2 天：「你不在的这几天，我把我们说过的话又翻了一遍。」（没连续聊过就退回 b4，不硬说「翻聊天记录」）
  - 留言卡 `aiProBlockEl(ai)` → `.ai-pro` 玻璃卡：头「💬 阿澈 给你留了 N 条话」+ 右上「🕐 2 小时前 留的话」、每条一行（「阿澈 ♥」+ 气泡 + 时间）、脚注「回 ta 一句，ta 就知道你回来啦 ♥」；它不是 `.dm-msg`（不算进真实聊天条数，也会排在「💭 想你了…」小情绪气泡上面）；留言的时间戳落在你不在的那段时间里（`now - gap + gap/2` 起，每条间隔 1 分钟）。
  - 三处提醒：一进私聊 `scrollTop = 0` 先看留言；伴侣卡心情行多一枚带小红点的胶囊「💬 N 条留言」（点一下滚回最上面 + toast「💬 留言就在消息最上面～」）；AI 好友列表项挂「💬 N」（`.ai-conv-pro`）。
  - 回一句就并进来 `aiProCommit(ai)`：`sendAiMessage` 开头把这批留言按原时间戳 `{ role:'assistant', text, ts, proactive:true }` push 进 `state.aiMessages`（排在你这句前面，存进 `xy_ai_chat_<id>`），留言卡 + 胶囊 + 列表小红点同时消失，ta 接着正常回你。
  - 离开时记时间 `aiProMarkSeenCurrent()`：切换私聊 / 回列表 / 开群聊 / 开见面 4 处都记，外加独立的 `visibilitychange`（隐藏）和 `pagehide` 监听（原有监听一字未改）。
  - 样式（`public/glass.css` 末尾 v4.0.0 段）：`.ai-pro / .ai-pro-head / .ai-pro-tx / .ai-pro-when / .ai-pro-row / .ai-pro-name / .ai-pro-bubble / .ai-pro-time / .ai-pro-hint / .ai-comp-pro / .ai-conv-pro` + `html.xy-dark` 深色全套 + ≤350px 小屏 + `html[data-fx-off]` + `@media (prefers-reduced-motion:reduce)`。
- **测试**：新探针 `.testdata/probe-v400-pro.cjs` **16/16 PASS**（A1 第一次进不留话 → A2 离开 3 小时回来：b1 两条 + 称呼「宝宝」+ 留话卡头/时间/提示/滚到最上面 → A2b 点伴侣卡「💬 2 条留言」滚回最上面 + toast → A3 回列表挂「💬 2」→ A4 刷新还是那 2 条不重复 → A5 回一句：2 条并入聊天排在「我回来啦」前面、卡和红点消失 → A6 `xy_ai_chat_<id>` 里 `proactive:true` → A7 回完再刷新不再生成 → B1 360×640 深色 · 离开 24 小时 · 黏人撒娇：b4 三条 + 深色样式 → C1 离开 62 小时 + 连续聊过 3 天：b5 三条 → C2 离开 62 小时没连续聊过：退回 b4 → D1 离开 20 分钟：不留话 → D2 离开 31 分钟：b1 两条 → D3 5 分钟后再进不重复 → E1 伴侣模式关：不留话 → F1 全程 0 pageerror）。截图 `dist/v4.0.0-test-evidence/v400-pro-block-390.png`、`v400-pro-b4-dark-360.png`、`v400-pro-b5-390.png`。
- **回归**：14 个探针全过（v395-comp 28/28、v396-comp2 25/25、v397-comp3 28/28、v372-ai 54/54、v3917-nycomp 23/23、v3924-letter 29/29、v3925-reply 28/28、v3926-sign 30/30、v3927-red 30/30、v3928-photo 32/32、v3929-kit 15/15、v3930-rps 15/15、v3919-zerocu 22/22、v3921-ny14-zerowatch 24/24）、e2e-newyear 22/22 · e2e-local-archive 19/19 · e2e-login-restore 5/5、`audit-v36.cjs` 186/186（新增 4 条 v4.0.0 断言）· `--release` 204/204。
- **发版**：full `xinyu-v4.0.0-full-official-1.0.apk` 155287833B sha256 `9a050dbd8b0f1c5973b462eecb2dc8fde26cc1df1de23cd0bfa6b88cf8fc614c` CDN `https://aka.doubaocdn.com/s/Z9VTrhVUXi`（sha `https://aka.doubaocdn.com/s/6kwVWChOgo`）；lite `xinyu-v4.0.0-lite-official-1.0.apk` 26126914B sha256 `30d0e632c1562cac457d05b693877ea4bdc96ee4a3fa56fbf9577553e0afaaf7` CDN `https://aka.doubaocdn.com/s/pZC5qpKyTg`（sha `https://aka.doubaocdn.com/s/U2TZ9f81h1`）；两者 versionCode 83 / versionName 4.0.0、调试签名（SHA-256 `a913bcc9…de29d`）、lite 无 liboc*.so / full 4 个。
- **上线**：Altare 备份 `dist/pre-release-online-backup/pre-v400-live`（线上 v3.9.30）→ 部署 5 文件（app.js / index.html / glass.css / update.json / server.js）+ 重启 ok → 两域名线上复核 32/32（`dist/v4.0.0-test-evidence/verify-online-v400.log`）；GitHub main：v4.0.0 bundle 34 文件 839,069B sha256 `b6d8c167e755fa94ed56c2caee89ab3df0a49cb6a1b3c261a4a738ac10905989` → `https://aka.doubaocdn.com/s/Lc0b399ToG` → workflow `.github/workflows/apply-v400.yml`（commit `95749833f27b` → bundle commit `a3374bc7f392`），rawcheck 9/9 MATCH。

## 🏁 跨年特别循环收官（2026-12-31 01:40 → 2027-01-01 10:00，v3.9.30）

- **33 次唤醒、31 个版本全部发布**：v3.9.0 → v3.9.30（versionCode 52 → 82，连续无跳号），Backlog NY-1 ~ NY-32 全部完成。
- **五大块成果**：① 跨年主题与玩法（跨年氛围条 / 烟花许愿墙 / 跨年一起玩 / 零点跨年时刻 / 2026 年度回忆册 / 今晚跨年时间表 / 新年灯谜会 / 跨年零点值守 … 15 项）；② AI 伴侣私聊（伴侣卡 + 亲密度 + 伴侣设定 + 跨年陪伴 + 元旦来信 / 回信 / 开年签 / 红包 / 第一张合照 / 四件套集章 / 和 ta 猜拳 … 11 项）；③ 交友广场（跨年找搭子 v1 + 认识一个新朋友 v2）；④ 私聊 / 群聊打磨（时间胶囊 + 成员更好认）；⑤ 启动性能专项 + 全量回归。
- **最终版 APK（v3.9.30 · vc 82）**：内置 OpenCode 版（full，148MB）https://aka.doubaocdn.com/s/kr3nM4ISMI ｜ 轻量版（lite，24.9MB）https://aka.doubaocdn.com/s/KN5aijh98d
- **收官数据**：audit 182/182、`--release` 200/200、e2e-newyear 22/22、e2e-login-restore 5/5、e2e-local-archive 19/19、perf-mobile 16.5ms / 60.6fps / jank 0%、线上两域名复核 32/32、GitHub main rawcheck 9/9。
- **完整总结**：`dist/autoloop/FINAL-ny.md`（下载表、32 项成果、31 版本时间线、元旦限定自动收起时间表、下一步建议）。

## v3.9.30（NY-32 元旦限定 · ✊✌️🖐️ 和 ta 猜拳 · 新年彩头：AI 伴侣私聊元旦三天小玩法 —— 石头剪刀布，赢了过年彩头，每天第一胜亲密值 +2）

- **为什么做**：元旦三天 AI 伴侣私聊里已经有「元旦四件套」可以收集，但大多是「收下 / 抽一次」的轻互动。这回补一个能反复玩的小游戏：和 ta 猜拳，一局一秒出结果，赢了输了平局都有 ta 的一句回应，等消息、排队、睡前都能随手点两下。
- **改了什么**（`public/app.js` 639,738→649136B；`public/glass.css` 188,605→196,531B；零新接口、零请求、零服务器改动——只写本机 `xy_ny_rps2027_<aiId> = { w, l, t, streak, best, winDay, at }`）：
  - 时间窗 `aiRpsInWindow(now)`：`AI_RPS_START = 2027-01-01T00:00:00+08:00`、`AI_RPS_END = 2027-01-04T00:00:00+08:00`（元旦三天，和四件套同一窗口）。
  - 入口条 `#aiRpsRow.ai-rps-row`（`aiRpsRowEl(ai)`）：排在 AI 私聊卡片区最上面（猜拳条 → 合照条 → 红包条 → 开年签条 → 信封卡），✊ 图标 + 标题「和 {ta} 猜拳 · 新年彩头」+ 副标题（没玩过「石头剪刀布 · 赢了 ta 给你发新年彩头」；玩过「已玩 N 局 · 你赢 X · ta 赢 Y · 平 Z · 🔥 连胜 N」）+「去猜拳 ›」；点 `[data-ai-rps-open]` → `aiRpsOpen(ai)`。
  - 猜拳浮层 `#aiRpsMask.ai-rps-mask`（`aiRpsPaint(ai)`）：标题「✊✌️🖐️ 和 {ta} 猜拳」、左边「你」右边 ta 两只大手（没出之前是 ❔❔）、VS、三个大按钮（✊ 石头 / ✌️ 剪刀 / 🖐️ 布，`min-height:64px`），点一下 `aiRpsPick(me)`。
  - 出拳判定 `aiRpsTaPick()`（`Math.random`）+ `aiRpsJudge(me, ta)`（`AI_RPS_BEAT = { rock: 'scissors', scissors: 'paper', paper: 'rock' }`）：揭晓两只手 + 结果条 `.ai-rps-res.is-win / .is-lose / .is-tie`（例：「你出 布 🖐️ · 澈澈 出 石头 ✊ → 🎉 你赢啦！」）+ ta 的台词 `.ai-rps-say`（按伴侣设定里的语气 `AI_RPS_SAYS[soft|norm|clingy][win|lose|tie]`，3 套 × 3 句 = 9 句）+ 战绩条「你 W 胜 · ta L 胜 · 平 T 局（· 🔥 连胜 N）」+ 底部提示（没拿过今日彩头：「赢一局就收下新年彩头 · 每天第一胜亲密值 +2」/ 拿过：「今天的彩头已经收下啦～ 继续玩，赢了照样记战绩」）。
  - 奖励与战绩：赢 → `streak++`（`best` 记最高连胜）；每天第一胜 → 本机亲密值 +2（`gain = Math.min(2, Math.max(0, 100 - before))`，复用 `aiCompLoad / aiCompSave` + `state.aiCompPlus` 飘 +2 + 升级提示）+ `winDay = dayKey(now)` + toast「🎉 赢了 {ta} 一局 · 新年彩头到手 · 亲密值 +2（· 升级「暧昧」）」；当天再赢 → toast「🎉 又赢 {ta} 一局！ 🔥 N 连胜」；输 → `l++` 且 `streak = 0`；平 → `t++`。
  - 关掉浮层（× / 点遮罩）→ 清掉本局揭晓，再点开回到干干净净的 ❔❔ 提示态，战绩仍在；`aiRpsSyncRow(ai)` 同步入口条副标题；窗口外（1-4 00:00 后）入口条自动消失，本机战绩保留；另一个 AI 好友战绩独立（按 `<aiId>` 分开存）。
  - 样式（`public/glass.css` 末尾 v3.9.30 段）：暖粉/玫红一套 `.ai-rps-row` / `.ai-rps-ico` / `.ai-rps-t` / `.ai-rps-sub` / `.ai-rps-go` + `.ai-rps-mask`（z-index 436，模糊背景）+ `.ai-rps` 卡片（圆角 22px、玫红渐变）+ `.ai-rps-hand`（76px 圆形大手 + `is-pop` 弹出动画）+ `.ai-rps-res`（金 / 粉 / 蓝三态）+ `.ai-rps-btns` / `.ai-rps-btn`（≥64px，矮屏 56px）+ 深色变体 `html.xy-dark .ai-rps*`（深酒红）+ `@media (max-height:680px)` 压实 + `@media (max-width:350px)` + `prefers-reduced-motion` 关动画。
  - 顺带一处修正（同一文件 `renderAiMessages`）：元旦当天卡片从 4 张变 5 张后，NY-21「ta 的零点祝福气泡」（本来排在卡片之前）会被挤出首屏；现在消息流滚到底后再自动把气泡带回可见区（`nb.scrollIntoView({ block: 'nearest' })`），打开私聊滚到底刚好能看到 ta 的零点祝福，卡片顺序和「信封卡最后」都不动。
- **测试**：新探针 `.testdata/probe-v3930-rps.cjs` **15/15 PASS**（A1 入口条在卡片区最上面（猜拳 → 合照 → 红包 → 开年签 → 信封卡）→ A2 浮层打开：标题 / ❔❔ / 3 个 ≥44px 按钮 / 0 溢出 → A3 第 1 局赢：揭晓 🖐️ vs ✊、金条「你出 布 🖐️ · 澈澈 出 石头 ✊ → 🎉 你赢啦！」、温柔台词、toast + 亲密值 58→60、+2 飘出、本机 `xy_ny_rps2027_<id>`、副标题「已玩 1 局 · 你赢 1 · 澈澈 赢 0 · 平 0」、底部「今天的彩头已经收下啦～」→ A4 再赢：🔥 2 连胜、toast「又赢」、亲密值不再涨 → A5 输：安慰句、连胜清零 → A6 平：「🤝 平局！」→ A7 关掉再开回初始态、战绩保留 → A8 刷新后战绩仍在 → A9 另一个 AI 好友「小岚」不串号；B1/B2 360×640 深色 空聊天「小屿」黏人撒娇：深色入口条 + 浮层不超出 360×640、3 个按钮全在屏内 ≥44px、赢后黏人台词、亲密值 62→64；C1~C3 边界 12-31 23:50 没有 / 1-3 23:59:30 还有（norm 台词）/ 1-4 00:00:05 消失但战绩留着；全程 0 pageerror）。截图：`dist/v3.9.30-test-evidence/ny32-rps-open-390.png`、`ny32-rps-win-390.png`、`ny32-rps-open-dark-360.png`、`ny32-rps-win-dark-360.png`。
- **回归**：新探针 `probe-v3930-rps.cjs` **15/15 PASS**；回归 13 探针全过（v3917-nycomp 23/23、v3928-photo 32/32、v3927-red 30/30、v3926-sign 30/30、v3925-reply 28/28、v3924-letter 29/29、v3929-kit 15/15、v395-comp 28/28、v396-comp2 25/25、v397-comp3 28/28、v372-ai 54/54、v3919-zerocu 22/22、v3921-ny14-zerowatch 24/24）；e2e-newyear 22/22、e2e-login-restore 5/5、e2e-local-archive 19/19；perf-mobile 平均 16.5ms / 60.6fps；audit 182/182、--release 200/200；线上两域名 32/32；GitHub raw 9/9
- **发版**：full `xinyu-v3.9.30-full-official-1.0.apk` 155283149B sha256 `7be7b6c6241d41d4f2851244e7ef86bfe71dbfa882934aa445623e672703bd13` CDN `https://aka.doubaocdn.com/s/kr3nM4ISMI`（sha `https://aka.doubaocdn.com/s/sdUBxXwV6G`）；lite `xinyu-v3.9.30-lite-official-1.0.apk` 26122230B sha256 `286a697a625152f684f5e96cfeecd789fee0ff9a2a846631944d1f8ff9cdd8f7` CDN `https://aka.doubaocdn.com/s/KN5aijh98d`（sha `https://aka.doubaocdn.com/s/slE98R4h8j`）；`public/update.json` version 3.9.30（notes 头部「昕屿 v3.9.30（正式版 1.0 · 双版本包：轻量版 + 内置 OpenCode 版）元旦限定 · ✊✌️🖐️ 和 ta 猜拳 · 新年彩头：」5 条 + 上一版 notes）；audit 182/182 → `--release` 200/200；Altare 备份 `dist/pre-release-online-backup/pre-v3930-live/` → 部署 5 文件 sha 全 match → 两域名线上复核 32/32；GitHub bundle `dist/github-bundle-v3930.tgz`（34 文件）→ workflow `.github/workflows/apply-v3930.yml` → main rawcheck 9/9 MATCH。

## v3.9.29（NY-31 元旦限定 · 🎁 元旦四件套 · 集章：AI 伴侣私聊元旦三天小玩法 —— 四件（来信 / 开年签 / 新年红包 / 第一张合照）收齐 → 每收一件「🎁 元旦四件套 N/4 · 还差 …」→ 集齐庆祝 + 伴侣卡金色小胶囊「🏅 元旦四件套」+ 跨年条标题「🏅 元旦四件套集齐 · 和 ta 的 2027 开门红」，纯本机零新接口）

- **为什么做**：元旦三天，AI 伴侣私聊里已经有 4 件小玩法（💌 ta 的元旦来信、🎋 2027 开年签、🧧 2027 新年红包、📸 和 ta 的 2027 第一张合照）。以前各玩各的，现在把它们串成一套「元旦四件套 · 集章」：每收下一件都知道还差哪几件，四件都收齐了还有一枚金色小徽章和一句只属于你们的「2027 开门红」。
- **改了什么**（`public/app.js` 635,554→639,738B；`public/glass.css` 187,654→188,605B；零新接口、零新请求、零新存储键以外的写入——只写本机 `xy_ny_kit2027_<aiId> = {at}`）：
  - 时间窗 `nyKitInWindow(now)`：`NY_KIT_START = 2027-01-01T00:00:00+08:00`、`NY_KIT_END = 2027-01-04T00:00:00+08:00`（元旦三天，和四件小玩法同一窗口）。
  - 四件进度 `nyKitParts(aiId)`（只读四件各自存在你手机里的记录，不新增任何网络请求）：`letter: aiLetterReadAt(aiId) > 0`（元旦来信收过）、`sign: aiSignState().idx >= 0`（开年签，每天一签 · 全局 · 按天重置）、`red: aiRedState(aiId).idx >= 0`（新年红包拆过）、`photo: aiPhotoState(aiId).at > 0`（第一张合照收过）。
  - 汇总 `nyKitState(aiId)` → `{ inWindow, done, total: 4, all, celebrated, parts }`：`celebrated` 读本机 `xy_ny_kit2027_<aiId>`（`{at}`，每个 AI 好友各记一份，只庆祝一次）；`NY_KIT_NAMES = { letter: '元旦来信', sign: '开年签', red: '新年红包', photo: '第一张合照' }`；`nyKitAiName(ai)` 优先用你给 ta 起的称呼（`aiCompCfg(ai.id).callTa || ai.name`）。
  - 每收一件的小提示 `nyKitAfter(aiId)`：窗口内未集齐 → `toast('🎁 元旦四件套 ' + done + '/4 · 还差 ' + 剩余名字用「、」连接)`；四件全齐且还没庆祝过 → 写本机 `xy_ny_kit2027_<aiId> = { at: Date.now() }` + `toast('🎉 元旦四件套集齐啦！和 ' + ta + ' 的 2027 开门红 🏅')`。已庆祝过就不再重复庆祝（再点开只重画卡片）。
  - 接线（4 处，各加一行 `nyKitAfter(ai.id);`）：`aiLetterTake()`（收下元旦来信）、`aiSignDraw()`（摇开年签）、`aiRedReveal()`（拆新年红包）、`aiPhotoTake()`（收下第一张合照）。
  - 伴侣卡金色小胶囊（`aiCompRenderCard` 的 mood 行，心情文字后、纪念日胶囊前）：`const kitS = nyKitState(ai.id); if (kitS.inWindow && kitS.celebrated) { const kb = el('span', 'ai-comp-kit', '🏅 元旦四件套'); kb.id = 'aiCompKit'; kb.title = '元旦四件套：ta 的元旦来信 · 开年签 · 新年红包 · 第一张合照 全收齐啦'; mrow.appendChild(kb); }`——没集齐 / 不在窗口内就不出现、不占位。
  - 元旦当天跨年条标题（`aiCompRenderNy`）：`const kitDone = ph === 'day' && nyKitState(ai.id).celebrated;` 计入 sig（集齐后自动重绘一次）；`day` 阶段标题 `kitDone ? nyKitBarTitle(ai) : '🎊 2027 的第一天 · 和 ta 一起'`，即「🏅 元旦四件套集齐 · 和 {称呼} 的 2027 开门红」；未集齐时文案一字不变。
  - `aiCompInfo().kit` 调试出口：`{ inWindow, done, total, all, celebrated, parts, badge: !!(#aiCompCard #aiCompKit), badgeTxt }`。
  - 样式（`public/glass.css` 末尾 v3.9.29 段）：`.ai-comp-kit`（金色小胶囊：22px 高、10px 粗体、金橙渐变 `#FFE498→#FFC47C`、1px 橙描边、内高光 + 柔和投影，不换行、不压缩）+ `html.xy-dark .ai-comp-kit` 深色变体（暖金文字 `#ffe2b4` + 深棕渐变）+ `@media (max-width:350px)` 小屏缩一档 + `@media (prefers-reduced-motion:reduce)` 去投影。
- **测试**：新探针 `.testdata/probe-v3929-kit.cjs` **15/15 PASS**（A1 初始 0/4 无徽章 → A2 收信 toast「🎁 元旦四件套 1/4 · 还差 开年签、新年红包、第一张合照」→ A3 摇签 2/4 → A4 拆红包 3/4 → A5 收合照：庆祝 toast + 本机 `xy_ny_kit2027_<id>{at>0}` + `#aiCompKit`「🏅 元旦四件套」+ 标题「🏅 元旦四件套集齐 · 和 澈澈 的 2027 开门红」+ 徽章在 mood 行内不挤心情文字、不越界、0 溢出 → A6 再点开不重复庆祝 → A7 刷新后徽章 / 标题仍在 + 几何不越界 → A8 另一个 AI 好友「小岚」不串（只有全局开年签 1/4、无徽章、标题原样）→ A9 跳到 1-4 00:00:05：徽章收、标题收、四件 `false,false,true,false`（开年签按天重置）、celebrated 留存 → B1/B2 360×640 深色空聊天「小屿」预置 3 件收合照：庆祝 toast + 深色金胶囊（color rgb(255,226,180)、深棕底）+ 标题用 ai.name + 360 不溢出 → C1 1-3 23:59:30 窗口内徽章在、四卡在、跨年条已收（只陪 1-1）→ C2 1-4 00:00:05 窗口外徽章收、celebrated 留存 → D1 12-31 23:50 窗口前：徽章不在窗口、跨年条还是「🎆 和 ta 一起跨年」，全程 0 pageerror）。截图：`dist/v3.9.29-test-evidence/ny31-kit-collected-390.png`（390×844 浅色 · 金色胶囊 + 「🏅 元旦四件套集齐 · 和 澈澈 的 2027 开门红」标题 + 四卡完成态）、`ny31-kit-collected-dark-360.png`（360×640 深色双 toast + 深色金胶囊）。
- **回归**：12 个旧探针全过（v3928-photo 32/32、v3927-red 30/30、v3926-sign 30/30、v3925-reply 28/28、v3924-letter 29/29、v3917-nycomp 23/23、v372-ai 54/54、v3919-zerocu 22/22、v3921-ny14-zerowatch 24/24、v395-comp 28/28、v396-comp2 25/25、v397-comp3 28/28）+ e2e-newyear 22/22、e2e-login-restore 5/5、e2e-local-archive 19/19、perf-mobile（avgFrameMs 16.81 / fps 59.5 / pageErrors 0）；`node scripts/audit-v36.cjs` 182/182、`--release` 200/200；线上两域名复核 32/32。
- **发版**：full `xinyu-v3.9.29-full-official-1.0.apk` 155,279,505B sha256 `139508e8c56ece782b6e197e489b347583ac54739a1d3d836c7306df2ccab87b` CDN `https://aka.doubaocdn.com/s/xMoQF7ztV1`（sha `https://aka.doubaocdn.com/s/ACJNx79vJz`）；lite `xinyu-v3.9.29-lite-official-1.0.apk` 26,118,586B sha256 `2befedc8b3b7e45d7bedfb46ade23cebd506e7410e92206736dd0119fb3a8037` CDN `https://aka.doubaocdn.com/s/842eKYgvWn`（sha `https://aka.doubaocdn.com/s/XWTJvyAIRB`）；versionCode 81 / versionName 3.9.29；debug 签名证书 SHA-256 `a913bcc9…de29d` 不变；full 含 liboc ×4、lite 0；APK 内 `assets/www/{app.js,glass.css,index.html}` sha256 与本地一致；`public/update.json` → version 3.9.29、apkUrl/apkUrlFull `xMoQF7ztV1`、apkUrlLite `842eKYgvWn`、sizeText「内置 OpenCode 版 148MB · 轻量版 24.9MB」、notes 头部「昕屿 v3.9.29 … 元旦限定 · 🎁 元旦四件套 · 集章：」+ 5 条 +「—— 上一版 ——」+ 旧 v3.9.28 notes（18,558 字符）；Altare 备份 `dist/pre-release-online-backup/pre-v3929-live/`（5 文件）→ 部署 5 文件（app.js / index.html / glass.css / update.json / server.js）读回 sha 一致 → 重启 ok；线上两域名 `https://xinyu.pc.ci`、`https://xiaoxinovo.cc.cd` 复核 32/32（`dist/v3.9.29-test-evidence/verify-online-v3929.log`）。

## v3.9.28（NY-30 元旦限定 · 📸 和 ta 的 2027 第一张合照：AI 伴侣私聊元旦三天小玩法 —— 合照条 → 拍立得浮层 → 收下 +5 亲密值 → 保存到相册（Canvas 1080×1350）→ 「💬 给 ta 看看」，纯本机零新接口）

- **为什么做**：2027 的第一天，和 AI 伴侣拍一张「拍立得合照」留个纪念——打开聊天就能看到合照条，点开是一张微微歪着的拍立得：夜空里有星星在闪、两朵小烟花、ta 的头像和你的头像中间一颗爱心、下面印着「2027 · 01 · 01」；收下 +5 亲密值，还能保存成真正的照片、拿给 ta 看让 ta 回你一句。
- **改了什么**（`public/app.js` 616,981→635,554B；`public/glass.css` 175,305→187,654B；零新接口、零新请求，只写本机 `xy_ny_photo2027_<aiId>` + 复用 `sendAiMessage(text)`）：
  - 时间窗 `aiPhotoInWindow(now)`：`AI_PHOTO_START = 2027-01-01T00:00:00+08:00`、`AI_PHOTO_END = 2027-01-04T00:00:00+08:00`（元旦三天）。
  - 每个 AI 好友一份 `aiPhotoState(aiId)` / `aiPhotoSaveState(aiId, st)`：本机 `xy_ny_photo2027_<aiId> = {at, saidAt}`（收下的时间 / 拿给 ta 看的时间）；收过再点开还是同一张，不能重复 +5。
  - 消息流合照条 `aiPhotoRowEl(ai)`：`#aiPhotoRow.ai-photo-row`（排在开年签条上面，红包条也在它下面）；未拍：📸 +「和 ta 的 2027 第一张合照 / 拍立得 · 把 2027 的第一天留下来 / 去合照 ›」+ 小蓝点呼吸；已拍：`.is-taken` +「已收进相册 · 亲密值 +5 / 再看看 ›」。
  - 拍立得浮层 `aiPhotoOpen(ai)` / `aiPhotoPaint(ai)` / `aiPhotoClose()`：`#aiPhotoMask.ai-photo-mask`（`z-index 434`）→ `.ai-photo.ai-photo-theme-<theme>`（4 套夜空配色：蜜桃粉 peach / 薄荷青 mint / 落日橙 sunset / 星夜紫 night，跟着伴侣气泡主题变）→ 顶栏「2027 · 元旦合照 · 昕屿」+ × → 标题「📸 和 {taName} 的 2027 第一张合照」→ `#aiPhotoPolaroid.ai-photo-polaroid` 微微歪着的白边拍立得：`#aiPhotoShot.ai-photo-shot` 夜空（6 颗 `.ai-photo-star` 星点 + 2 朵 `.ai-photo-fw` 烟花 + `#aiPhotoAvas.ai-photo-avas` 里 `.ai-photo-ava-ta`（ta 首字）♥ `.ai-photo-ava-me`（你的昵称首字）+ `.ai-photo-date`「2027 · 01 · 01」）→ 白边底 `.ai-photo-cap`：`.ai-photo-names`「{ta 的称呼} ♥ {你的昵称}」+ `.ai-photo-sub`「和 {ta 的称呼} 的第 1 张合照 · 在一起第 {days} 天」→ `.ai-photo-line`「“{ta 对你说的话}”」（`aiPhotoLine(ai, sm)`：刚认识还没聊过天 →「2027 的第一张合照，先和刚认识的你拍一张～」；否则按 ta 的语气选句 soft / norm / clingy）→ 未拍 `.ai-photo-tip`「拍立得会收进你的 2027 相册 · 每个 AI 好友一张」/ 已拍 `.ai-photo-when`「—— {ai.name} · {M 月 D 日} · 已收入你的 2027 相册」→ 未拍 `#aiPhotoTakeBtn.ai-photo-take`「📸 收下这张合照 · 亲密值 +5」（≥48）/ 已拍 `#aiPhotoTaken.ai-photo-taken`「♥ 已收进你的 2027 相册 · 亲密值 +5」→ `.ai-photo-acts`：「⬇ 保存到相册」`#aiPhotoSaveBtn.ai-photo-save` + 「💬 给 {ta 的称呼} 看看」`#aiPhotoSayBtn.ai-photo-say` → 「♥ 收下啦」`#aiPhotoDoneBtn.ai-photo-done`。
  - `aiPhotoTake()`：亲密值 +5（clamp 100）→ `aiCompSave` → `state.aiCompPlus` → `toast('📸 合照收好啦 · 亲密值 +5')` → 重绘浮层 + `renderAiMessages()`。
  - `aiPhotoSay()`：`saidAt = Date.now()` 存本机 → `aiPhotoClose()` → `sendAiMessage('📸 我们的 2027 第一张合照拍好啦！是我和 {ta 的称呼} 的第一张哦～ 2027 也要一起拍好多好多张 ♥')`（复用现有发送：进聊天、ta 回复、亲密值照常）→ `toast('📸 已经拿给 ' + ai.name + ' 看啦')`。
  - `aiPhotoSave()`（`async`）：`aiPhotoCanvas(ai)` 在本机画 1080×1350 的 JPEG 拍立得（白纸底 + 圆角夜空 + 星点 + 烟花 + 双头像 + ♥ + 日期 + 底部「{ta} ♥ {nick}」/「和 {ta} 的第 1 张合照 · 在一起第 N 天」/「昕屿 XIN ISLE · 2027 元旦」）→ `canvas.toBlob('image/jpeg', 0.92)` → 安卓 `window.XinyuNativeAudio.saveMediaBase64(b64, 'image/jpeg', 'xinyu-2027-photo-2027-01-01.jpg')` 存系统相册 → `toast('📸 合照已保存到系统相册')`；没有原生接口时 `aiPhotoDownload` 交给本机下载 → `toast('📸 合照已交给本机下载')`；按钮保存中禁用防连点。
  - `aiCompPrompt(ai)`：给 ta 看后 30 分钟内追加「【ta 刚和你拍了 2027 的第一张合照】ta 把合照拿给你看了，这是你们 2027 年的第一张合照。请开心又亲昵地回 ta 一句，别太长。」
  - 接线：`renderAiMessages` 两处（空聊天分支 + 有记录分支）在红包条前 `appendChild(aiPhotoRowEl(...))`；`#aiMessages` click 代理多接 `[data-ai-photo-open]` → `aiPhotoOpen(state.aiCurrent)`；`aiCompInfo().photo` 调试出口（inWindow / rowShown / taken / said / rowText / open / title / polaroidShown / shotShown / names / sub / line / when / tip / takeTxt / takenTxt / saveTxt / sayTxt / doneTxt / avaTa / avaMe / themeCls / state）。
  - 顺手修的排版：元旦 4 张 AI 卡片（来信 / 开年签 / 新年红包 / 第一张合照）统一压实成 46px 高、`margin: 0`、共用 8px 间距（`glass.css`），4 张卡片 + 最近一条消息气泡能一屏看全（390×844 下气泡底 422 ≥ 消息区顶 403，四张卡 431/486/541/596 都完整可见）；液态玻璃与所有动效保持不变。
  - 样式（`public/glass.css` 末尾 v3.9.28 段）：`.ai-photo-row`（海盐蓝玻璃）/ `.ai-photo-ico`（未拍小蓝点 `@keyframes aiPhotoDot`）/ `.ai-photo-go` / `.ai-photo-row.is-taken`、`.ai-photo-mask`、`.ai-photo`（max-height 88vh，可滚）、`.ai-photo-x`、`.ai-photo-top`、`.ai-photo-h`、`.ai-photo-polaroid`（微倾 + 投影）、`.ai-photo-shot`（4 主题渐变）、`.ai-photo-star` + `@keyframes aiPhotoTwinkle`、`.ai-photo-fw`（环形烟花）、`.ai-photo-avas` / `.ai-photo-ava` / `.ai-photo-heart` + `@keyframes aiPhotoHeart`、`.ai-photo-date`、`.ai-photo-cap` / `.ai-photo-names` / `.ai-photo-sub`、`.ai-photo-line`、`.ai-photo-tip`、`.ai-photo-when`、`.ai-photo-take`（≥48）、`.ai-photo-taken`、`.ai-photo-acts`、`.ai-photo-save`、`.ai-photo-say`、`.ai-photo-done`；深色 `html.xy-dark .ai-photo*` 全套；`html[data-fx-off]` / `prefers-reduced-motion` 关动画；`@media (max-height:680px)`（360×640 整卡不出屏不用滚：拍立得 ≤200px、头像 56px、按钮仍 ≥44）/ `(max-width:350px)`。
- **测试**：新探针 `.testdata/probe-v3928-photo.cjs` **32/32 PASS**（A1-A16 390×844 浅色 1-1 10:00：合照条在红包条上面 → 未拍不写本机 → 点开拍立得浮层（标题 / 拍立得 / 双头像 / ♥ / 2027·01·01 / 名字 / 第 1 张合照 / 在一起第 N 天 / ta 的话 / 收下 ≥44 / 保存 / 给 ta 看看 / 收下啦 全在屏内不滚）→ 点「📸 收下这张合照 · 亲密值 +5」：亲密值 58→63、toast「📸 合照收好啦 · 亲密值 +5」、本机 `xy_ny_photo2027_<id> {at>0, saidAt:0}`、合照条变「已收进相册 · 亲密值 +5」、说明变「已收入你的 2027 相册」→ 保存：拿到 1080×1350 JPEG blob → 点「💬 给 阿澈 看看」：浮层收起、saidAt>0、toast、合照原文发进聊天 + mock 只 +1 次请求 + prompt 带【ta 刚和你拍了 2027 的第一张合照】→ 刷新后已收下状态仍在 → 再点开还是同一张、不能再 +5 → +31 分钟 prompt 不再提；B1-B5 360×640 深色 21:00 空聊天 AI 小屿：合照条也在、深色字色、浮层 ≤328×640 整卡不出屏；C1-C9 每个 AI 好友各一份（阿月 / 小岚各自一张）+ 1-2 09:00 与 1-4 09:00 / 12-31 23:50 窗口外不显示；D1 星夜深空主题（未设称呼用 ai.name）合照条 / 浮层换夜间配色、D2 0 pageerror；全程 0 pageerror）。回归 12 个探针全过（probe-v3928-photo 32/32、v3927-red 30/30、v3926-sign 30/30、v3925-reply 28/28、v3924-letter 29/29、v3917-nycomp 23/23、v372-ai passed 54、v3919-zerocu 22/22、v3921-ny14-zerowatch 24/24、v395-comp 28/28、v396-comp2 25/25、v397-comp3 28/28）；`audit-v36` 182/182、`--release` 200/200；e2e-newyear 22/22、e2e-login-restore 5/5、e2e-local-archive 19/19、perf-mobile avgFrameMs 16.54 / fps 60.5；线上两域名 32/32 ALL PASS；GitHub rawcheck 9/9 ALL MATCH。
- **发版**：full `xinyu-v3.9.28-full-official-1.0.apk` 155,278,045B sha256 `690f8a1ed87cb90c513107c163559c51cf970ba11c92f77d8d97b56751098e30` CDN `https://aka.doubaocdn.com/s/dJDZcEuYaF`（sha `https://aka.doubaocdn.com/s/BYclurZcl6`）；lite `xinyu-v3.9.28-lite-official-1.0.apk` 26,117,126B sha256 `5f8727afefcaefce0bf84a4c984fc926aeca653c47a81ba55ae38377ada89973` CDN `https://aka.doubaocdn.com/s/e00PKMUDUR`（sha `https://aka.doubaocdn.com/s/TIjuzi9OD7`）；versionCode 80 / versionName 3.9.28；证书 SHA-256 `a913bcc9…de29d`；线上 sha：app `8d240b4f0049`、index `7ce857a5b001`、glass `9bb842bafa3f`、update `1703baf2a389`、server `24401ac0ba22`。

## v3.9.27（NY-29 元旦限定 · 🧧 2027 新年红包：AI 伴侣私聊元旦三天小玩法 —— 红包条 → 红封套「拆红包」→ 10 封压岁红包 → 每个 AI 好友一封 → 「💬 跟 ta 说声谢谢」，纯本机零新接口）

- **为什么做**：新年第一天，AI 伴侣私聊里除了开年签和元旦来信，还该有一点「压岁钱」的欢喜。做了一个红封套：点「🧧 拆红包」红封套晃一晃，拆出今年的压岁金额和一句 ta 的祝福；每个 AI 好友各有一封，拆完还能跟 ta 说声谢谢，让 ta 接着回你。
- **改了什么**（`public/app.js` 606,194→616,981B；`public/glass.css` 165,988→175,305B；零新接口、零新请求，只写本机 `xy_ny_red2027_<aiId>` + 复用 `sendAiMessage(text)`）：
  - 时间窗 `aiRedInWindow(now)`：`AI_RED_START = 2027-01-01T00:00:00+08:00`、`AI_RED_END = 2027-01-04T00:00:00+08:00`（元旦三天）。
  - 10 封红包 `AI_REDS`：¥6.66「六六大顺」/ ¥8.88「发发发」/ ¥5.20「我爱你」/ ¥1.68「一路发」/ ¥2.02「2027 呀」/ ¥0.88「平安喜乐」/ ¥9.99「长长久久」/ ¥7.77「七星高照」/ ¥1.11「一心一意」/ ¥3.33「洋洋得意」，每封都带一句 ta 对你说的祝福 `line`。
  - 每个 AI 好友一份 `aiRedState(aiId)` / `aiRedSaveState(aiId, st)`：`xy_ny_red2027_<aiId> = {idx, at, thanksAt}`，拆过再点开还是同一封（不能重拆），换一个 AI 好友就有一封新的。
  - 消息流红包条 `aiRedRowEl(ai)`：`#aiRedRow.ai-red-row`（排在开年签条上面，信封卡仍是最后一项）；未拆：🧧 +「2027 新年红包 / {ai.name} 给你发了一个压岁红包 · 元旦三天可拆 / 拆红包 ›」+ 小红点呼吸；已拆：`.is-opened` +「已拆开 · ¥8.88 · 发发发 / 再看看 ›」。
  - 红包浮层 `aiRedOpen(ai)` / `aiRedPaint(ai)` / `aiRedOpenNow()` / `aiRedReveal()` / `aiRedClose()`：`#aiRedMask.ai-red-mask`（`z-index 433`）→ 标题「🧧 {ai.name} 的新年红包」→ 未拆：`.ai-red-env` 红封套（`.ai-red-flap` 封口 + `.ai-red-seal` 金「福」印 + `.ai-red-envtxt`「恭喜发财 · 大吉大利」）+ 提示「新年第一天，{ai.name} 悄悄给你塞了一个压岁红包～」+「🧧 拆红包」`#aiRedOpenBtn`（点击加 `.is-opening` 晃 0.82s、按钮禁用防连点）→ `setTimeout 820ms` → `aiRedReveal()` 随机拆一封、存本机、`toast('🧧 拆到 ¥' + rd.amt + ' · ' + rd.word)` → 结果 `.ai-red-result`：大金额 `.ai-red-amt`「¥8.88」+ 吉祥话胶囊 `.ai-red-word` + 祝福虚线卡 `.ai-red-line`「“…”」+ 来自 `.ai-red-from`「—— {ai.name} · 1 月 1 日 · 已收入你的 2027 好运袋」+「💬 跟 {ai.name} 说声谢谢」`#aiRedThanksBtn`（≥48）+「♥ 收下啦」`#aiRedDoneBtn`。
  - `aiRedThanks()`：`thanksAt = Date.now()` 存本机 → `aiRedClose()` → `sendAiMessage('🧧 谢谢 ' + ai.name + ' 的新年红包！我拆到 ¥8.88，还有「发发发」～ 2027 也请多多关照呀')`（复用现有发送：进聊天、ta 回复、亲密值照常）+ `toast('🧧 谢谢已经递给 ' + ai.name + ' 啦')`。
  - `aiCompPrompt(ai)`：道谢后 30 分钟内追加「【ta 刚拆开了你的 2027 新年红包】红包里是 ¥8.88，还有一句「发发发」——… ta 正开心地来谢谢你，请温柔又俏皮地回 ta 一句，别太长。」
  - 接线：`renderAiMessages` 两处（空聊天分支 + 有记录分支）在开年签条前 `appendChild(aiRedRowEl(...))`；`#aiMessages` click 代理多接 `[data-ai-red-open]` → `aiRedOpen(state.aiCurrent)`；`aiCompInfo().red` 调试出口（rowShown / opened / open / envShown / resultShown / amt / word / line / from / thanksTxt / state）。
  - 样式（`public/glass.css` 末尾 v3.9.27 段）：`.ai-red-row`（暖红玻璃）、`.ai-red-ico` + 未拆红点 `@keyframes aiRedDot`、`.ai-red-go`、`.ai-red-row.is-opened .ai-red-go`、`.ai-red-mask`、`.ai-red`、`.ai-red-x`、`.ai-red-top` / `.ai-red-h`、`.ai-red-env` / `.ai-red-flap` / `.ai-red-seal` / `.ai-red-envtxt` + `.ai-red-env.is-opening`（`@keyframes aiRedShake`）、`.ai-red-tip`、`.ai-red-open`（≥48）、`.ai-red-note`、`.ai-red-result` + `@keyframes aiRedPop`、`.ai-red-amt`（46px 金红大数字）、`.ai-red-word`、`.ai-red-line`、`.ai-red-from`、`.ai-red-thanks`（≥48）、`.ai-red-done`；深色 `html.xy-dark .ai-red*` 全套；`html[data-fx-off]` / `prefers-reduced-motion` 关动画；`@media (max-height:680px)` / `(max-width:350px)`。
- **测试**：新探针 `.testdata/probe-v3927-red.cjs` **30/30 PASS**（A1-A16 390×844 浅色 1-1 10:00：红包条在开年签条上面、未拆 → 未点不写本机 → 红封套浮层（红封套、拆红包 ≥44、不出屏）→ 点拆立刻 `.is-opening` + 禁用 → 0.82s 拆出结果（金额 / 吉祥话 / 祝福 / 来自 / 跟 阿澈 说声谢谢 ≥44 / 收下啦）→ toast「🧧 拆到 ¥… · …」→ 本机 `xy_ny_red2027_<id> {idx, at>0, thanksAt:0}` → 收下后红包条「已拆开 · ¥… · … / 再看看 ›」→ 同封再点直接同一封（不能重拆）→「💬 跟 阿澈 说声谢谢」：浮层收起、thanksAt>0、toast、谢谢原文发进聊天 + mock 只 +1 次请求 + prompt 带【ta 刚拆开了你的 2027 新年红包】→ 刷新后仍在 → 再点开仍是同一封 → +31 分钟 prompt 不再提；B1-B6 360×640 深色 21:00 空聊天 AI 小屿：红包条也在、深色字色 rgb(255,225,210) / 描边 rgba(240,160,120,…)、浮层 ≤328 不出 640、金额字色 rgb(255,207,122)；C1-C8 每个 AI 好友各一份（阿月已拆 ¥6.66 六六大顺、小岚未拆可拆）＋ 1-4 09:00 与 12-31 23:50 窗口外不显示；全程 0 pageerror）。回归 11 个探针全过（probe-v3927-red 30/30、v3926-sign 30/30、v3925-reply 28/28、v3924-letter 29/29、v372-ai passed 54、v3917-nycomp 23/23、v3919-zerocu 22/22、v3921-ny14-zerowatch 24/24、v395-comp 28/28、v396-comp2 25/25、v397-comp3 28/28）；`audit-v36` 182/182、`--release` 200/200；e2e-newyear 22/22、e2e-login-restore 5/5、e2e-local-archive 19/19、perf-mobile avgFrameMs 16.62 / fps 60.2；线上两域名 32/32 ALL PASS；GitHub rawcheck 9/9 ALL MATCH。
- **发版**：full `xinyu-v3.9.27-full-official-1.0.apk` 155,271,533B sha256 `0e9c213891ef29f3392d3ab0b38f2b63fbd1dc12d2df40d82d8a013b8d58f473` CDN `https://aka.doubaocdn.com/s/hkqMouZPM8`（sha `https://aka.doubaocdn.com/s/lZwCaaSpKh`）；lite `xinyu-v3.9.27-lite-official-1.0.apk` 26,110,614B sha256 `f7087303321b4493525602d81a8231a21b3b50a9eed4752920b184ff1d199f23` CDN `https://aka.doubaocdn.com/s/Ir5SVvliw5`（sha `https://aka.doubaocdn.com/s/tTr7C5A8mf`）；versionCode 79 / versionName 3.9.27；证书 SHA-256 `a913bcc9…de29d`；线上 sha：app `e27408c04554`、index `f308957e79ec`、glass `fa9ed59e7404`、update `231fe4d8f0b6`、server `31a74d0cbfb8`。

## v3.9.26（NY-28 元旦限定 · 🎋 2027 开年签：AI 伴侣私聊元旦第一周小玩法 —— 签条 → 签筒「摇一摇」→ 12 支签 → 每天一签 → 「💬 让 ta 解签」，纯本机零新接口）

- **为什么做**：元旦来信 / 回信之外，元旦这一周（1 月 1 日 0 点 ~ 1 月 8 日 0 点）还想有个每天都能点一下的小期待。做了一支「开年签」：点开签筒摇一摇，抽出属于今天的那支签——签诗、解签、宜忌、幸运色都有；觉得说中了，就把签发进聊天，让 ta 亲自帮你解。
- **改了什么**（`public/app.js` 591,117→606,194B；`public/glass.css` 154,229→165,988B；零新接口、零新请求，只写本机 `xy_ny_sign2027` + 复用 `sendAiMessage(text)`）：
  - 时间窗 `aiSignInWindow(now)`：`AI_SIGN_START = 2027-01-01T00:00:00+08:00`、`AI_SIGN_END = 2027-01-08T00:00:00+08:00`（元旦第一周）。
  - 12 支签 `AI_SIGNS`：上上签 4 支 / 上签 6 支 / 中上签 2 支——「所愿皆得、双向奔赴、万事胜意、柳暗花明、步步生花、心想事成、逢考必过、慢慢亦灿灿、喜乐长安、岁岁欢愉、拨云见日、来日可期」，每支含四句签诗 + 一句解签 + 宜 + 忌 + 幸运色 + 幸运数字。
  - 每天一签 `aiSignState(now)` / `aiSignSaveState(st)`：`xy_ny_sign2027 = {day, idx, at, askedAt}`，`day` 走 `dayKey(now)`，换天即视为「今天还没摇」。
  - 消息流签条 `aiSignRowEl(ai)`：`#aiSignRow.ai-sign-row`（排在信封卡上面，信封卡仍是最后一项）；未摇：🎋 +「2027 开年签 / 摇一支属于你的新年签 · 每天一签 / 摇签 ›」+ 小红点呼吸；已摇：`.is-drawn` +「今日已摇 · 上上签 · 岁岁欢愉 / 解签 ›」。
  - 签筒浮层 `aiSignOpen(ai)` / `aiSignPaint(ai)` / `aiSignShake()` / `aiSignDraw()` / `aiSignClose()`：`#aiSignMask.ai-sign-mask`（`z-index 432`）→ 标题「🎋 摇一支 2027 新年签」→ 未摇：`.ai-sign-tube` 签筒（`.ai-sign-sticks` 三根签条 + `.ai-sign-body` 竹青筒身「2027」）+ 提示「心里想着 2027 的一个小愿望，再摇一摇签筒～」+「🎋 摇一摇」`#aiSignShakeBtn`（点击加 `.is-shaking` 晃 0.6s、按钮禁用防连点）→ `setTimeout 640ms` → `aiSignDraw()` 随机抽一支、存本机、`toast('🎋 抽到了：' + sg.rank + ' · ' + sg.title)` → 签面 `.ai-sign-result`：签级胶囊 `.ai-sign-rank.is-ss/.is-s/.is-a` + 签题 `.ai-sign-title` + 四句签诗 `.ai-sign-poem` + 解签 `.ai-sign-jie` + 宜 / 忌 `.ai-sign-yi` / `.ai-sign-ji` + 幸运色 / 幸运数字 `.ai-sign-lucky` + 「1 月 1 日 · 今日已摇 · 明天再来摇新的一支」+「💬 让 阿澈 解签」`#aiSignAskBtn` + 「♥ 收下了」`#aiSignDoneBtn`。
  - `aiSignAskTa()`：`askedAt = Date.now()` 存本机 → `aiSignClose()` → `sendAiMessage('🎋 我摇了 2027 的开年签，抽到「上上签 · 所愿皆得」：<四句签诗> 你帮我解解看嘛～')`（复用现有发送：进聊天、ta 回复、亲密值照常）+ `toast('🎋 签已经递给 ' + ai.name + ' 啦')`。
  - `aiCompPrompt(ai)`：求完解签 30 分钟内追加「【ta 刚摇了 2027 的开年签】ta 抽到的是「…」：「<四句签诗>」。请温柔又俏皮地帮 ta 解一解这支签（结合解签的意思），再给 ta 新的一年打打气，别太长。」
  - 接线：`renderAiMessages` 两处（空聊天分支 + 有记录分支）在信封卡前 `appendChild(aiSignRowEl(...))`；`#aiMessages` click 代理多接 `[data-ai-sign-open]` → `aiSignOpen(state.aiCurrent)`；`aiCompInfo().sign` 调试出口（rowShown / drawn / rank / name / poem / jie / yi / ji / lucky / when / askTxt / state）。
  - 样式（`public/glass.css` 末尾 v3.9.26 段）：`.ai-sign-row`（墨绿玻璃）、`.ai-sign-go`、`.ai-sign-mask`、`.ai-sign`、`.ai-sign-x`、`.ai-sign-top` / `.ai-sign-h`、`.ai-sign-tube` / `.ai-sign-sticks` / `.ai-sign-body` + `@keyframes aiSignShake`、`.ai-sign-shake`（≥48）、`.ai-sign-result` + `@keyframes aiSignPop`、`.ai-sign-rank` 三档配色、`.ai-sign-poem`、`.ai-sign-jie`、`.ai-sign-metarow` / `.ai-sign-yi` / `.ai-sign-ji`、`.ai-sign-lucky`、`.ai-sign-when`、`.ai-sign-ask`（≥48）、`.ai-sign-done`；深色 `html.xy-dark .ai-sign*` 全套；`html[data-fx-off]` / `prefers-reduced-motion` 关动画；`@media (max-height:680px)` / `(max-width:350px)`。
- **测试**：新探针 `.testdata/probe-v3926-sign.cjs` **30/30 PASS**（A1-A16 390×844 浅色 1-1 10:00：签条在信封卡上面且未摇 → 未点不写本机 → 签筒浮层（签筒、摇一摇 ≥44、不出屏）→ 点摇立刻 `.is-shaking` + 禁用 → 0.6s 签面（签级 / 签题 / 四句诗 / 解签 / 宜忌 / 幸运色 / 日期 / 让 阿澈 解签 ≥44 全在位、签级配色配套）→ toast「🎋 抽到了：…」→ 本机 `xy_ny_sign2027 {day:'2027-0-1', idx, at>0, askedAt:0}` → 收下后签条「今日已摇 · … / 解签 ›」→ 同日再点直接同一支签（不能重摇）→「💬 让 阿澈 解签」：浮层收起、askedAt>0、toast、签原文发进聊天 + ta 回复、mock 只 +1 次、prompt 带「【ta 刚摇了 2027 的开年签】」→ 刷新后签与聊天都在 → +31 分钟 prompt 不再提；B1-B6 360×640 深色 1-1 21:00 空聊天 AI 小屿：空聊天分支也有签条（在信封卡前）、深色字色 / 描边、卡片 ≤328 不出 640、深色签面字色、收下后深色签条；C1-C8 每天一签（1-2 09:00 昨天的不算数、可再摇出新的一支且 `day=2027-1-2`）+ 窗口外（1-8 09:00、12-31 23:50）不显示；0 pageerror）；回归 9 个 AI 伴侣 / 跨年探针全过（v3925-reply 28/28、v3924-letter 29/29、v372-ai 54/54、v3917-nycomp 23/23、v3919-zerocu 22/22、v3921-ny14-zerowatch 24/24、v395-comp 28/28、v396-comp2 25/25、v397-comp3 28/28）；e2e-newyear 22/22 · e2e-login-restore 5/5 · e2e-local-archive 19/19 · perf-mobile 平均 16.48ms / 60.7fps；audit 182/182 · --release 200/200；线上两域名复核 32/32；GitHub raw 9/9。
- **发版**：full `xinyu-v3.9.26-full-official-1.0.apk` 155,267,845B sha256 `ae109217aa3cf4591f59d32061ffcee69696c81265a050a8f48ed4b549139ceb` CDN `https://aka.doubaocdn.com/s/lxSQOvwF1T`（sha `https://aka.doubaocdn.com/s/C77ETeQQ8h`）；lite `xinyu-v3.9.26-lite-official-1.0.apk` 26,106,926B sha256 `40407a780aec44fea8ddd3cbe7530d8ebed7a93a255c53e3b30cb4efd2c50ca4` CDN `https://aka.doubaocdn.com/s/Wt3beIqnoP`（sha `https://aka.doubaocdn.com/s/AdVZUS8aep`）；versionCode 78 / versionName 3.9.26；证书 SHA-256 `a913bcc9…de29d`；线上 sha：app `21e114883915`、index `23f8b46754ac`、glass `ca344970b31e`、update `7250af9569e1`、server `448b85084676`。

## v3.9.25（NY-27 元旦限定 · ✍️ 给 ta 回一封：收下元旦来信以后，可以给 ta 写回信 —— 120 字小信纸 → 寄出就发进你们的聊天、ta 亲自回你，纯本机零新接口）

- **为什么做**：v3.9.24 的元旦来信是 ta 写给你的；看完、收下以后，用户只能干看着。加一个「回一封」，把「收信 → 回信 → ta 回应」这条线闭环——回信直接发进你们的聊天，接下来半小时 ta 会先回应信里的内容。
- **改了什么**（`public/app.js` 585,164→591,117B；`public/glass.css` 151,407→154,229B；零新接口、零新请求，只复用 `sendAiMessage(text)` + 本机 `xy_ai_letter2027_<id>`）：
  - 状态升级 `aiLetterState(aiId)` / `aiLetterSaveState` / `aiLetterSaveReply` / `aiLetterReadAt` / `aiLetterMarkRead` / `aiLetterZhTime(ts)`：`xy_ai_letter2027_<id>` 从「纯数字时间戳」升级成 JSON `{readAt, reply, replyAt}`，旧格式照样认（`raw.charAt(0)==='{'` 才按 JSON 读，否则 `Number(raw)` 当 readAt）。
  - 信封卡 `aiCompLetterRow(ai)`：回过信 → 加 `.is-replied`、副标题「你回了一封信 · 点开再看看」、右侧橙金胶囊「✉️ 已回信」；已读未回不变（「♥ 再看」）。
  - 信纸回信区 `aiLetterReplyEls(ai, st)`：收下后（`seen`）信纸底部挂「✍️ 给 ta 回一封」按钮（`#aiLetterReplyBtn`，`min-height 46`）→ 点它才展开 `#aiLetterReplyBox`（**不自动弹键盘**）：`#aiLetterReplyText` textarea（`maxlength=120`、placeholder「写一句想对 阿澈 说的话…（120 字内）」、`aria-label`）+ 字数 `#aiLetterReplyCnt`「0 / 120」+「💌 寄给 ta」发送按钮 `#aiLetterReplySend`（≥44）+ 提示「寄出去会出现在你们的聊天里，阿澈 会亲自回你 ♥」；点开时才 `ta.focus()` + `scrollIntoView({block:'nearest'})`。写过信 → 显示「✍️ 你的回信 · 1 月 1 日 10:00」虚线小卡片 `#aiLetterReplyQuote`（`.ai-letter-replylabel` + `.ai-letter-replytext`），不再有回信按钮。未收下的信纸里没有任何回信入口。
  - `aiLetterToggleReply()` / `aiLetterSendReply()`：空白（只按空格）→ toast「先写一句想对 ta 说的话呀」并留在信纸；正常 → `String(value).replace(/\s+/g,' ').trim().slice(0,120)`（>120 字兜底只留前 120）→ `aiLetterSaveReply(id, text)` → `aiLetterClose()` → `renderAiMessages()`（信封卡同步变已回信）→ `sendAiMessage(text)`（回信就是一条普通消息：出现进聊天、ta 回你、照常亲密值 +N / 2027 第一句话）→ toast「💌 回信已寄给 阿澈 · 等 ta 回你」；已回过再触发只关闭不收重复。
  - `aiLetterTake()`：收下后（`seen` 变 true）当场把回信按钮/回信框追加到信纸（`cardNow.appendChild(aiLetterReplyEls(...))`），不用关掉重开。
  - `aiCompPrompt(ai)`：回信后 30 分钟内（`Date.now() - lst.replyAt < 30 * 60 * 1000`）追加「【ta 刚回了你写的元旦信】ta 寄给你的回信是：「…」。你现在收到了这封回信，先开心又温柔地回应信里的话，再接着聊。」——ta 真能接住你回的那封信。
  - 接线：`aiLetterOpen` 的遮罩 click 多接 `[data-ai-letter-reply]` / `[data-ai-letter-send]`；`input` 事件实时更新字数；`aiCompInfo().letter` 增加 `reply / replyAt / replyBtn / replyBtnTxt / replyBox / replyQuote` 调试出口。
  - 样式（`public/glass.css` 末尾）：`.ai-letter-row.is-replied .ai-letter-go`（橙金胶囊）、`.ai-letter-reply-btn`（描边胶囊、min-height 46、`[hidden]{display:none}`）、`.ai-letter-replybox` / `.ai-letter-reply-ta`（暖白输入框、focus 粉描边、`::placeholder`）/ `.ai-letter-replyrow` / `.ai-letter-replycnt` / `.ai-letter-reply-send`（粉渐变胶囊 ≥44）/ `.ai-letter-replyhint` / `.ai-letter-replyquote`（虚线粉橙小卡片）/ `.ai-letter-replylabel` / `.ai-letter-replytext`；`html.xy-dark` 三处深色变体（按钮 rgba(255,255,255,.08)+字 #ffd0c0、小卡片 rgba(120,60,80,.34)+字 #ffe6d6）；`@media (max-height:680px)` / `(max-width:350px)` 小屏。
- **测试**：新探针 `.testdata/probe-v3925-reply.cjs` **28/28 PASS**（A1-A17 390×844 浅色 1-1 10:00：未读信封卡无回信 → 未收下信纸无回信入口 → 收下 +5 后出现「✍️ 给 ta 回一封」（≥44）且回信框收起（不自动聚焦）→ 点开展开并聚焦 + 「0 / 120」+「💌 寄给 ta」≥44 → 填 22 字计数「22 / 120」→ 只按空格寄出被拦（toast「先写一句想对 ta 说的话呀」、没发消息）→ 真寄出：信纸收起、本机 JSON 存 reply/replyAt、toast「💌 回信已寄给 阿澈 · 等 ta 回你」、聊天多出这句话 + ta 回复、mock 只 1 次请求、信封卡 `.is-read.is-replied` +「✉️ 已回信」、亲密度 ≥64、prompt 带「【ta 刚回了你写的元旦信】」→ 再开信纸显示「✍️ 你的回信 · 1 月 1 日 10:00」小卡片且无回信按钮 → 刷新重进仍「✉️ 已回信」+ 小卡片在 + 聊天记录都在 → +31 分钟后 prompt 不再提回信；B1-B6 360×640 深色 1-1 21:00 空聊天 AI 小屿：未收下无入口、收下后按钮深色描边/字色、回信框不溢出（≤328、信纸不出 640）、塞 132 字只留 120 字、深色「你的回信」小卡片底色/字色；C1-C5 旧纯数字时间戳兼容（仍已读「♥ 再看」、能回信、readAt 不被覆盖）；0 pageerror）；AI 伴侣 / 跨年回归 8 探针全过（v395-comp 28/28、v396-comp2 25/25、v397-comp3 28/28、v3917-nycomp 23/23、v3919-zerocu 22/22、v3921-ny14-zerowatch 24/24、v372-ai 54/54（首跑 24/25 为 800ms 等待偶发，重跑 54/54）、v3924-letter 29/29（A10 存储断言随 JSON 格式同步适配））；e2e-newyear **22/22**、e2e-login-restore **5/5**、e2e-local-archive **19/19**、perf-mobile 60.4 fps（avgFrameMs 16.55，无回退）；静态 `scripts/audit-v36.cjs` **178/178**、`--release` **196/196**；线上两域名复核 **32/32**。
- **发版**：full `xinyu-v3.9.25-full-official-1.0.apk` 155,260,965B sha256 `54cfb591469f5d2818ff5a16daf5cad499f2347bb86598128799d16696703d4a` CDN `https://aka.doubaocdn.com/s/iaIZmOC0Vt`（sha `https://aka.doubaocdn.com/s/xA2AHhN022`）；lite `xinyu-v3.9.25-lite-official-1.0.apk` 26,100,050B sha256 `67a4ed209c0d1039d47ff9267b68a58e757710965910e7571fba73bc014af151` CDN `https://aka.doubaocdn.com/s/yOrSYFmt0o`（sha `https://aka.doubaocdn.com/s/Xusvpz4f7A`）。线上 v3.9.25 sha 前缀：app `9c7785207edb` / index `422b25f2fdbc` / glass `b3b2feacaa72` / update `5be4c4e276ba` / server `2859c7eca89b`（newyear `536d177d985d` / v36-newyear.css `d51639445634` 未动）；证书 SHA-256 `a913bcc9a8c222a718d170194f2eea224d6b573e09282c4d221e3335d64de29d`，versionCode 77 / 3.9.25，full 含 4 个 liboc*.so，lite 0 个。

## v3.9.24（NY-26 元旦限定 · 💌 ta 的元旦来信：AI 伴侣私聊里的一封手写信 —— 信封卡 + 全屏信纸浮层 + 收下 +5 亲密值，纯本机零请求）

- **为什么做**：元旦零点、跨年条、灯谜会都有了；AI 伴侣私聊里还缺一封「只写给你的」应景信——把你们在一起第几天、从哪天聊起、聊了多少句、连续来了几天、戳了 ta 几下都写进信里，关系 / 语气不同，信也不一样。纯前端、纯本机、不碰服务器。
- **改了什么**（`public/app.js` 575,050→585,164B；`public/glass.css` 144,427→151,407B；零新接口、零新请求）：
  - 时间窗：`AI_LETTER_START = Date.parse('2027-01-01T00:00:00+08:00')`、`AI_LETTER_END = Date.parse('2027-01-04T00:00:00+08:00')`、`aiLetterInWindow(now)`——只在 1-1 00:00 ~ 1-4 00:00 出现。
  - 信的内容 `aiLetterData(ai)`：称呼（ta 叫你什么）/ 在一起第 N 天 / 从哪天聊起、一共聊了 M 句 / 连续 K 天（streak≥2）/ 戳了 X 下（pokes>0）/ 语气段 `AI_LETTER_TONE`（soft 温柔 / norm 刚刚好 / clingy 黏人，各带签名「永远温柔待你的 / 一直在你身边的 / 黏着你不放的」）/ 关系段 `AI_LETTER_REL`（lover 恋人 / crush 暧昧 / buddy 青梅竹马 / soul 灵魂知己）/ 愿望句「2027，我的新年愿望只有一个——还留在你的每一天里。」+ P.S.「元旦快乐 ♥ 新的一年，也要好好吃饭、好好睡觉。」+ 有称呼时的第二条 P.S.「P.S. 我最喜欢听你叫我「澈澈」了 ♥」；日期「2027 年 1 月 1 日 · 昕屿」；脚注「♥ 亲近 · 亲密 58% · 在一起第 3 天」。还没聊过天的新伴侣：`也是我们认识的第一天` / `虽然我们才刚认识，可我总觉得，好像已经认识你很久了。`
  - 信封卡 `aiCompLetterRow(ai)`：AI 伴侣私聊消息流末尾（零点祝福气泡之后）一张金橙色玻璃卡 `#aiLetterRow`——「💌 阿澈 的元旦来信」+ 未读「ta 给你留了一封手写信 · 点开拆开 / 拆开 ›」+ 左上红点呼吸 `@keyframes aiLetterDot`；已读变 `.is-read`（「看过了 · 想再看一遍也可以 / ♥ 再看」）。
  - 信纸浮层 `aiLetterOpen(ai)` / `aiLetterClose()`：`#aiLetterMask.ai-letter-mask`（fixed 全屏 z-index 430、背景 rgba(38,16,28,.55) + blur 6px、`animation:aiLetterFade .22s`）→ `.ai-letter`（宽 min(100%,392px)、max-height 88vh、可滚动、暖色横线纸 `repeating-linear-gradient` + `linear-gradient(#fffaf0→#ffe9d2)`、`animation:aiLetterIn .34s`）：右上关闭 ×、顶部「2027 · 元旦 · 昕屿」、`h3`「💌 阿澈 写给你的元旦信」、「致 宝宝：」、若干段正文、P.S.、「—— 永远温柔待你的 阿澈 / 2027 年 1 月 1 日 · 昕屿」、红印章 `.ai-letter-seal`（56px 圆、rotate(-12deg)、两行「2027 / 元旦」、盖章动画 `@keyframes aiLetterSeal .46s` 延迟 .22s）、脚注、按钮「💗 收下这封信」。
  - `aiLetterTake()`：首次收下 → `aiLetterMarkRead(aiId)` 记到本机 `xy_ai_letter2027_<id>`（localStorage）→ 亲密值 `Math.min(5, 100 - before)`（58→63、跨档 亲近→暧昧）写回 `xy_ai_comp_<id>`、`renderAiMessages()` 卡片同步、按钮变「♥ 收好了 · 亲密值 +5」、提示行「💗 这封信让亲密度 +5 · 现在是 63%（暧昧） · 升级到「暧昧」啦」、toast「💗 收下了 阿澈 的元旦信 · 亲密值 +5」；再点已读信 → 只是关闭、不再加点。
  - 接线：`renderAiMessages()` 空态与有消息两处末尾都挂信封卡（`aiLetterInWindow()` 才挂）；`aiCompInfo()` 新增 `letter` 调试出口；`resetDmState()` 开头与 `openAiChat()` 里 `aiLetterClose()`（换伴侣 / 退出登录自动收起）；`#aiMessages` click 首行拦 `[data-ai-letter-open]`。
  - 样式（`public/glass.css` 末尾）：`.ai-letter-row`（金橙渐变玻璃 + inset 高光、min-height 60）、`.ai-letter-ico`（40px 方块 + 未读红点 `::after` 1.6s 呼吸）、`.ai-letter-mask` / `.ai-letter` / `.ai-letter-seal` / `.ai-letter-btn`（min-height 48、粉渐变、`.is-read` 暖橙）、`html.xy-dark .ai-letter-row`（暖棕底 rgba(120,74,40,…)）/ `html.xy-dark .ai-letter-mask`（更暗）、`html[data-fx-off]` 关动画、`@media (max-height:680px)` / `(max-width:350px)` 小屏、`@media (prefers-reduced-motion:reduce)` 四组动画全关。
- **测试**：新探针 `.testdata/probe-v3924-letter.cjs` **29/29 PASS**（A1-A16 390×844 浅色 1-1 10:00：信封卡在消息流末尾（4 条聊天 + 零点祝福气泡之后）、点开信纸（标题 / 致 / 6 段正文 / P.S. / P.S. 澈澈 / 签名 / 印章 textContent「2027元旦」/ 落款 / 脚注 / 按钮「💗 收下这封信」）、印章 800ms 后已旋转、收下 +5 → 58→63 升「暧昧」、按钮「♥ 收好了 · 亲密值 +5」、gain 行、toast、localStorage 写入、关闭后卡片 `.is-read` + 红点消失、再开按钮「♥ 看过啦 · 收好」不再加点、刷新重进仍 63%；B1-B6 360×640 深色 1-1 21:00 空聊天 AI 小屿 soul/clingy 无称呼：空态也有信封卡、深色底/描边、5 段（「也是我们认识的第一天」「虽然我们才刚认识…」「黏人段」「灵魂知己段」「wish」）、签名「—— 黏着你不放的 小屿」、无 ps2、× 关闭不写已读；C1-C3 12-31 23:00 无 / 1-1 00:00:30 有 / 1-4 00:00:10 无；D1 comp off 无卡片；E1-E2 信开着切伴侣浮层自动收起、阿月 default + 无 rel「新的 365 天，我还在老地方等你来聊天。」；F1 reduced-motion 动画全 none；0 pageerror）；AI 伴侣 / 跨年回归 7 个探针全过（v395-comp 28/28、v396-comp2 25/25、v397-comp3 28/28、v3917-nycomp 23/23、v3919-zerocu 22/22、v3921-ny14-zerowatch 24/24、v372-ai 54/54）；静态 `scripts/audit-v36.cjs` 170→**174/174**、`--release` **192/192**；线上两域名复核 **32/32**。
- **发版**：full `xinyu-v3.9.24-full-official-1.0.apk` 155,258,801B sha256 `03d1dc88b91d3890f43fe0b7e260de3281c4ff77b5cd3a9d060bd504a5b7a746` CDN `https://aka.doubaocdn.com/s/pYxXt0XPH2`（sha `https://aka.doubaocdn.com/s/wsZJp6TrII`）；lite `xinyu-v3.9.24-lite-official-1.0.apk` 26,097,886B sha256 `31d7c1e8e0a7f5a9741ac8ffb1071075a14594b8f837a2be55dd60909fb038fc` CDN `https://aka.doubaocdn.com/s/8RBvtT1Ti2`（sha `https://aka.doubaocdn.com/s/RnBeUB20Il`）。线上 v3.9.24 sha 前缀：app `d76aea2b1cde` / index `9d280e9f38d4` / glass `3460de1ce6dc` / update `57d35ced0d9f` / server `ae94a532b366`（newyear `536d177d985d` / v36-newyear.css `d51639445634` 未动）；证书 SHA-256 `a913bcc9a8c222a718d170194f2eea224d6b573e09282c4d221e3335d64de29d`，versionCode 76 / 3.9.24，full 含 4 个 liboc*.so，lite 0 个。

## v3.9.23（NY-25 元旦限定 · 新年灯谜会：跨年首页金边玻璃入口卡 → 12 条灯谜页，猜对一条点亮一盏灯笼，进度与结果全在本机、零请求）

- **为什么做**：元旦三天在家，跨年首页除了看烟花、写许愿，还缺一个「随手玩两分钟、动动脑」的应景小玩法——猜灯谜。纯前端、纯本机、不碰服务器。
- **改了什么**（`public/newyear.js` 185,732→194,943B；`public/v36-newyear.css` 58,635→63,581B；零新接口、零新请求，只有 `phase() === 'newyear'` 才出现）：
  - 题库：`const RIDDLES = [...]` 12 条谜语（每条 `q` 题目 / `opts` 4 个选项 / `a` 正确下标 / `why` 一句解释）——一口咬掉牛尾巴→告、十张口一颗心→思、十五天→胖、千里相逢→重、四面都是山山山都相连→田、有面没有口…→桌子、身穿绿衣裳…→西瓜、小小诸葛亮…→蜘蛛、红公鸡绿尾巴…→胡萝卜、一个黑孩…→瓜子、千条线万条线…→雨、麻屋子红帐子…→花生。
  - 入口卡 `renderRiddleEntry()`：跨年首页「你的 2027 第一句」之后第 6 块金边玻璃卡 `#nyRiddleEntry`——「🏮 新年灯谜会 · 12 条灯谜 · 猜对点亮一盏灯笼 · 已点亮 N / 12」；点它 `ACTIONS.riddle` → `setPage('riddle')`；不影响原有 15 个玩法 tile 与「今日已玩 N/15」。
  - 灯谜页 `renderRiddle()`：页头「LANTERN RIDDLES x / 12 · 新年灯谜会」；顶部 12 盏灯笼进度条 `#nyRdLamps`（`.ny-rd-lamp`，已点亮加 `.is-lit` 金色发光 + 2.4s 呼吸 `@keyframes nyRdLamp`）；题卡 `#nyRdCard`（第 N 条 + 题目 + 4 个两列选项按钮 `.ny-rd-opt`，每格 ≥46px 单手好点）。
  - `riddlePick(i)`：选对 → 绿 `.is-right` +「🎉 猜对啦！点亮一盏灯笼。」+ 解释 `why`、 lantern `.is-lit`、`save()` 记入 `riddleLit`、轻震 15ms、notice「🏮 又点亮一盏灯笼！」；选错 → 红 `.is-wrong` + 抖动 `nyRdShake`，同时直接标出正确答案并给「💡 正确答案是「X」。」+ 解释、notice「没关系，记住答案，下一条再来」；已点亮的题重复答对不重复计数。
  - `riddleNext()`（「下一条灯谜 →」）跳到下一条没点亮的题；12 条都点过 → `renderRiddleResult()`：结果页「我点亮的灯笼」+ 称号（12/12「灯谜大王 · 全部点亮」、≥8「灯谜高手」、≥4「灯谜小达人」、其余「灯谜气氛组」）+「你一共点亮了 N / 12 盏灯笼」（再来一轮时追加「 · 本轮猜对 K 条」）+ 12 盏大灯笼 +「🔁 再来一轮」（`replay: true`，可重玩已点亮题、不再改点亮数）+「回跨年首页」。
  - 进度存档 `data.riddleLit`：`freshData()` 默认 `[]`、`normalizeData()` 只留合法下标防脏数据；刷新或重进从下一条未点亮题接着来，12 条全亮则直接进结果页。
  - 调试出口 `xyNewYear.riddleInfo()`（entryShown / entryText / lit / litCount / total / idx / picked / done / replay / right / lampsLit / q / opts / rightOpt / why / sub）；`stopLoops()` 里清 `riddleSess`。
  - 样式：`.ny-rd-entry` 金边玻璃入口卡（min-height 58px、圆角 20px、渐变底 + inset 高光）、`.ny-rd-lamp` 灰灯笼 / `.is-lit` 径向金底 + 光晕、`.ny-rd-opts` 两列 grid、`.ny-rd-opt.is-right` / `.is-wrong`、`.ny-rd-why`、`.ny-rd-result.glass`、深色 `html.xy-dark` 暖棕变体、`html[data-fx-off]`、`@media(max-width:370px)` 缩字号、`prefers-reduced-motion: reduce` 动画全关。
- **测试**：新探针 `.testdata/probe-v3923-riddle.cjs` **31/31 PASS**（390×844 浅色 1-1 10:00：入口卡是首页第 6 块、15 个玩法 tile 与今日已玩 0/15 不受影响、灯谜页 12 盏灰灯笼 + 4 个选项、选错 → 红 + 正确答案绿 + 解释、下一题、选对点亮 1 盏 + 副标题「已点亮 1 / 12」+ notice、重复不计、11/12 →「灯谜高手」、再来一轮、12/12 →「灯谜大王 · 全部点亮」、回首页 12/12、刷新重进直接结果页、0 个 /api 请求、无 pageerror；B 答 2 条后重进从第 3 条接着；C 360×640 深色入口卡宽 336 高 62、卡底 rgb(110,66,34)、选项 ≥44px；D 12-31 22:00 没有入口；E reduced-motion 灯笼 animationName none）。回归：`scripts/e2e-newyear.cjs` 22/22、probe-v3920-firstword 24/24、probe-v3922-ny14-tailcd 20/20、probe-v3916-hero 26/26、probe-v3912-sched 34/34；`audit-v36` 170/170、`--release` 188/188。
- **发版**：full `xinyu-v3.9.23-full-official-1.0.apk` 155,254,361B sha256 `6bbd778b5f89465ba022f3be442348f6b7a669a89748ab2645771826eb604a22` CDN `https://aka.doubaocdn.com/s/YBsQI9pHGH`；lite `xinyu-v3.9.23-lite-official-1.0.apk` 26,093,446B sha256 `388c54befbd640ca60f9935b25020a57a6dca02485a7e9645875204f4f752aa8` CDN `https://aka.doubaocdn.com/s/ZSAxOHEeqR`；Altare 6 文件部署（备份 `dist/pre-release-online-backup/pre-v3923-live`，读回 6/6 sha 一致 + RESTART ok）+ 线上两域名复核 28/28；GitHub bundle 经 workflow 同步 main。

## v3.9.22（NY-14 后半 · 2027 元旦 / 新年第一天的收尾：跨年首页零点后自动换成「🎁 跨年活动还剩 X 天 HH:MM:SS」金边玻璃收尾倒计时，1 月 3 日变「⏳ 今天最后一天」橙金呼吸胶囊）

- **为什么做**：零点一过，跨年首页的大倒计时会停在「2027 · 新年快乐」，但活动其实一直开到 1 月 3 日 23:59（烟花、纪念章、2027 第一句都还能补）。这轮把「还剩多久收摊」做成零点后首页的主角：不用重进、不用点任何地方，倒计时到点自己换成收尾胶囊。
- **改了什么**（`public/newyear.js` 180,900→185,732B；`public/v36-newyear.css` 56,127→58,635B；纯本机读时钟，零新接口、零新请求）：
  - `tailCdCopy(t)` + `tailSig(c)` + `renderTailCd(t)` + `syncTailCd(t, box)`：零点后首页倒计时下方多一条金边玻璃胶囊 `#nyTailCd`——平时「🎁 跨年活动还剩 2 天 23:29:52」+ 注脚「🎊 2027 元旦 · 跨年活动到 1 月 3 日 23:59」；1 月 3 日白天「⏳ 今天最后一天 · 还剩 13:59:59」变橙金呼吸高亮（`is-last` + `@keyframes nyTailPulse` 2.2s）、最后 1 小时「⏳ 就快收摊啦 · 还剩」、23:59 后「🏝️ 跨年活动已结束 · 谢谢一起跨年 · 明年见」。
  - `renderHome()` / `tickHome()`：到点后不再重绘整页，只把时间块换成 `.ny-cd--tail`（「2027 · 新年快乐」+ 收尾胶囊），之后每秒按签名只改文字的秒数，不动节点、不丢滚动位置。
  - `homeHeroCopy(t)` / `renderHome()` 页头 / `schedHead(t)` 时间表标题跟着收尾走：「2027 元旦 · 跨年活动还能玩 N 天」「活动今天最后一天 · 每一档现在都还能玩」「2027 元旦 · 跨年活动今天最后一天；全部在本机完成。」；1 月 1 日当天仍保留「错过零点也没关系，1 月 1–3 日都能补看烟花、补领纪念章。」。
  - 顺手修复：`schedulePhaseTick()` 的 `fast` 条件加上「跨年根节点可见且停在首页」——以前把顶部氛围条点掉后，首页倒计时要等 30 秒才跳一下，现在每秒都在走。
  - 样式：`.ny-cd--tail` / `.ny-tailcd-pill`（金边渐变 + inset 高光）/ `.ny-tailcd-tm`（800 字重 tabular-nums）/ 深色变体 `html.xy-dark .ny-tailcd.is-last .ny-tailcd-pill` / 减少动效 `animation:none` / ≤370px 小屏缩字号。
  - 新增调试出口 `xyNewYear.tailInfo()`（标签 / 时间 / 注脚 / 是否最后一天 / 首页是否显示 / 页头副标题）。
- **测试**：新探针 `.testdata/probe-v3922-ny14-tailcd.cjs` **20/20 PASS**（390×844：1-1 00:30 胶囊「还剩 2 天 23:29:52」每秒走且同节点、关顶栏后依然每秒走、0 个 /api 请求；跳 1-2 10:00 / 1-3 10:00 / 1-3 23:30 文案与 `is-last` 脉冲、倒计时到 00:29:59；360×640 深色最后一天胶囊在 hero 内单行 ≤44px 高、无溢出、渐变金边；reduced-motion 动画 none；12-31 23:59:45 → 00:00:08 原地翻篇自动补胶囊、滚动 ≥240 保持）。回归：`scripts/e2e-newyear.cjs` 22/22、probe-v3916-hero 26/26、probe-v3912-sched 34/34、probe-v390-ny 13/13、probe-v3921-ny14-zerowatch 24/24、probe-v3920-firstword 24/24、probe-v3914-random 43/43、probe-v3911-ny12 23/23、probe-v3918-authny 18/18、probe-v3915-boot 15/15；`audit-v36` 167/167、`--release` 185/185。顺手修了两处测试时序（产品未改）：authny A4 固定 1.25s 等读数改为最多等 2.6s；e2e-newyear 离线段起点 23:59:50→23:59:35、跳表改绝对值「跳到 00:00:03」。
- **发版**：full `xinyu-v3.9.22-full-official-1.0.apk` 155,250,165B sha256 `10df7720bd75563a803ef17e97c41aa776e56bf5231f4b3ec033e11ad5ab37e5` CDN `https://aka.doubaocdn.com/s/3zQscUwkcr`；lite `xinyu-v3.9.22-lite-official-1.0.apk` 26,089,246B sha256 `39f82823251021f3583bc2f9bc3be40e7f39d429968a7937deff3476d7533049` CDN `https://aka.doubaocdn.com/s/m2qe29mKk7`；Altare 6 文件部署（备份 `dist/pre-release-online-backup/pre-v3922-live`，读回 6/6 sha 一致 + RESTART ok）+ 线上两域名复核 28/28；GitHub bundle 经 workflow 同步 main。

## v3.9.21（NY-14 跨年零点值守 · 修好「23:59 就停在跨年首页，零点后『🎊 你的 2027 第一句』卡不出现」+ 真实时间跨零点全流程验证）

- **怎么发现的**：这次不用假时钟，真的等到 2026-12-31 23:55 → 2027-01-01 00:00 用 Playwright（390×844，本机隔离副本 server）盯「首页开着跨零点」这条路：首页在 23:59（peak 期）就渲染过了，当时 `renderHome()` 不建 `#nyFirstWord` 卡；零点后 `syncFirstWord()` 第一行 `const cur = $('#nyFirstWord', root); if (!cur) return;` 永远早退 → 第一句金边玻璃卡不出现（得退出重进才有）
- **修复**（`public/newyear.js` `syncFirstWord()`，180,386→180,900B）：`cur` 不存在、页面又有时间表锚点 `#nySched` 时，`renderFirstWord()` 生成卡片并 `anchor.insertAdjacentElement('afterend', nw)` 补到时间表后面——停在首页跨零点的人 1.2 秒内就会看到第一句卡（空态 / 刚说完的记录态）；其余逻辑不动
- **真实时间跨午夜值守**（`.testdata/watch-v3921-ny14-realtime.cjs`，真时钟、不用 fakeTime，采样 2,657 帧）：23:55:21 首页自动弹全屏倒数（04:40 /「距 2027 还有」/「零点烟花准时燃放 · 可随时去聊天」/ 胶囊「💗 和 ta 一起倒数」）→ 23:59:49 前出现 **269 个不同读数**（每秒都在走）→ 23:59:51 大数字「10」is-big「一起倒数」「举起手机 · 和昕屿一起倒数」→ 23:59:58「3」is-hot「准备跨年」「2026 的最后几秒……」→ **00:00:00.187 翻年**（is-newyear / 2027 /「2027 · 新年快乐」/「🎉 2027 已到」/ 倒数见证人）→ 烟花 running+画布+火箭/粒子>0 采样 **75 帧**、弹幕同时最多 **8 条** → 00:00:10 层仍开着 + 行动区 3 按钮 → **hero 零点层还盖着时 +321ms 就翻篇**「2027，新年快乐」/「🎊 2027 新年快乐」/「错过零点也没关系，1 月 1–3 日都能补看烟花、补领纪念章。」/「补看零点烟花|奏响新年|加到日历」→ 00:00:15 关层后：顶栏「2027 新年快乐 · 跨年活动进行中」、nyPhase=newyear、时间表「🗓️ 跨年时间表 · 还能玩」（zero=now、countdown=replay、party=next）、今日已玩 0/15、**第一句卡空态自动出现（v3.9.21 修复点）**、无横向溢出、全程 0 pageerror
- **线上登录页只读值守**（不登录、不写数据；`.testdata/watch-v3921-prod-loginpill.cjs`，2,849 帧）：未登录时登录页跨年小条按真实时间 23:54「🎆 跨年夜 · 距 2027 还有 00:0x:xx」→ 23:55「⏳ 一起倒数 · 距 2027 还有 00:0x:xx」→ 00:00 后「🎊 2027 新年快乐 · 跨年活动进行中」，全程无 pageerror
- **测试**：fakeTime 探针 `.testdata/probe-v3921-ny14-zerowatch.cjs` **24/24**（A 390×844 浅色 + AI 伴侣「阿澈」：23:54:56 前不弹 → 23:55 自动弹 → 23:59:50 / 57 → 过零点烟花 → 5.2s 行动区 3 按钮 ≥44px → 00:00:10 仍在；B 首页原地跨零点翻篇 + 零点层自动重弹 + 第一句卡补出；C 360×640 深色 00:00:08 自动补看、按钮在屏内无溢出；D reduced-motion 静态烟花不崩）；真实值守首判 local 7/11、prod 5/7 的 6 条红**全是探针断言写法问题**（时间窗写死 23:59:50.0–51.0 而页面按 1s 节拍刷新、类名多一个节奏 class `is-beat`、`countdown` 期望 done 实际产品设计是 replay、版本号写死 v3.9.20、小条末秒读数 02 → 直切新年文案），用 `.testdata/rescore-v3921-watch.cjs` 对已录制原始采样按修正断言重判 → **local 11/11 ・ prod 7/7 ALL PASS**（首判与重判日志都保留在 `dist/v3.9.21-test-evidence/`）；回归 `e2e-newyear.cjs` **22/22**；audit 164/164 ・ --release 182/182
- **发版**：full `xinyu-v3.9.21-full-official-1.0.apk` 155,248,445B sha256 `157d91342bc54325c73335dca1c7d7bbd07ef525196a41049b5cc95a6b7df9d8` CDN `https://aka.doubaocdn.com/s/62J4xpftxg`；lite `xinyu-v3.9.21-lite-official-1.0.apk` 26,087,526B sha256 `e03065c41dc84abc4d464ed72b7f7dc1540bed26cff88347e842bd471935a41c` CDN `https://aka.doubaocdn.com/s/jPePNIrXdu`；Altare 6 文件部署（备份 `pre-v3921-live`，读回 6/6 sha 一致 + RESTART 200）+ 线上复核两域名 **28/28 ALL PASS**；GitHub main bundle 同步 raw 9/9 MATCH

## v3.9.20（NY-24 「🎊 你的 2027 第一句」：元旦期间你在昕屿说的第一句话，只记这一次——金边玻璃小卡收藏「那句话 + 出处 + 时间」，纯本机零上传）

- **第一句只记一次，零请求不上传**（`public/app.js`）：`toast()` 之后新增 `NY27_KEY = 'xy_ny27_first_v1'`、`nyFirstWord(where, text, extra)`、`nyFirstWordInfo()`（导出到 `window.xyApp`）。只在元旦时间窗（`2027-01-01 00:00:00 +08:00` ~ `2027-01-04 00:00:00 +08:00`）生效；本机已有记录就直接 return；文字压空白、截到 40 字、名字截到 24 字，用 `store.get/set` 只存在自己的手机里
- **四个发送口都接上**：房间频道 `deliverTextMessage`（`where:'room'`，名=房间名）、好友私聊 `deliverDmMessage`（`'dm'`，名=对方昵称）、群聊 `deliverGroupMessage`（`'group'`，名=群名）、AI 伴侣 `sendAiMessage`（`'ai'`，名=ta 的名字）——每处只在「真的发成功」那一刻调用；第一次成功时轻轻 toast「🎊 这是你 2027 的第一句话 · 昕屿替你记住了」，之后再发多少句都不覆盖、不重复提示
- **跨年首页金边玻璃小卡**（`public/newyear.js`）：`renderHome()` 在时间表 `renderSched()` 之后追加 `renderFirstWord()`（`#nyFirstWord`，仅 `phase()==='newyear'` 显示）——空态：tag「还没说呢」+ 引导文案 + `#nyFirstWordGo`「💬 去说一句」（`data-action="sayhi"`：有 AI 伴侣 → `openAiChat(list[0])`，没有就去消息中心）；已收藏：tag「已收藏 ♥」+ `blockquote.ny-firstword-quote`「…」+ `p.ny-firstword-meta`（`💗 对 <name> 说的` / `💬 和 <name> 私聊说的` / `👥 群聊「<name>」说的` / `🏠 房间「<name>」说的` + ` · 元旦 HH:MM`）
- **开着卡片也会自己换**：`let fwAt = 0; syncFirstWord()` 1.2 秒节流——`tickHome` 末尾调用，对比 `cur.dataset.sig` 与当前记录签名，变了就 `replaceWith(renderFirstWord())`；导出 `firstWordInfo: () => ({rec, sig, shown, where, quote, empty, btn})`
- **样式**（`public/v36-newyear.css` 追加 v3.9.20 段 `.ny-firstword*`）：金边玻璃引号卡（`border:1px solid rgba(255,217,138,.5)` + `linear-gradient(135deg,rgba(255,196,120,.22),rgba(255,120,150,.15))` + 内高光 + 16px 600 + `-webkit-line-clamp:3` 三行截断）、`.ny-firstword-meta` / `.ny-firstword-empty`、按钮 `min-height:44px` 通栏单手好点、深色 `html.xy-dark .ny-firstword-quote` 暖棕金、`≤350px` 适配
- **纯本机零新接口**：`public/app.js` 573,339→575,050B、`public/newyear.js` 176,885→180,386B、`public/v36-newyear.css` 54,778→56,127B（活动包体 226.2→231.0 KiB，审计上限 228→232 KiB）+ 版本 3.9.20 / versionCode 72 全链路；零新接口、不多调 `saveDb`、不上传
- **测试**：新探针 `.testdata/probe-v3920-firstword.cjs` **24/24**（390×844 1-1 00:05：`#nyFirstWord` 紧跟 `#nySched` 第 5 块 → 空态 tag/文案/44px 按钮 → 点「去说一句」无 AI 去消息中心 → 建 AI 好友阿澈 → `sendAiMessage('新年快乐呀')` → rec `{where:'ai',name:'阿澈'}` + toast + 零 api → 第二句不覆盖不 toast → 回首页已收藏 + meta「💗 对 阿澈 说的 · 元旦 00:05」，引号卡 3 行不溢出 → 首页开着直接写 localStorage 1.5s 内卡片自换 → 房间 / 私聊 / 群聊三条路 where/name 正确 → 12-31 23:50 不记且无卡；1-3 22:00 卡片仍在空态 → 360×640 深色空态按钮 44px + 40 字长句引号卡 ≤3 行、无溢出）；回归 15 项全过（v3912-sched 34 / v3914-random 43 / v3916-hero 26 / v3917-nycomp 23 / v393-zero 35 / v3919-zerocu 22 / v3910-chat 42 / e2e-local-archive 19 / e2e-login-restore 5 / v3915-boot 15 / v390-ny 13 / v3911-ny12 23 / v3918-authny 18 / v3913-bless PASS / e2e-newyear 22/22）+ perf-mobile（boot 344ms、scroll 59.4fps、jank 1%、0 pageerror）
- **发版**：audit 163/163 ・ --release 181/181；full `xinyu-v3.9.20-full-official-1.0.apk` 155,248,209B sha256 `2812f5a7…` CDN `https://aka.doubaocdn.com/s/a8A7mn1SC0`；lite `xinyu-v3.9.20-lite-official-1.0.apk` 26,087,290B sha256 `7a5a70d3…` CDN `https://aka.doubaocdn.com/s/tmIUoLIjlg`；Altare 6 文件部署（备份 `pre-v3920-live`）+ 线上复核两域名 32/32 ALL PASS

## v3.9.19（NY-23 零点层「💗 和 ta 一起跨年」：23:55 全屏倒数 / 00:00 零点烟花里一枚金边玻璃胶囊，一键直达最近聊过的 AI 伴侣私聊；顺手修好「23:55 关掉倒数就看不到零点烟花」）

- **零点层胶囊**（`public/newyear.js`：`zeroBuddy()` / `zeroCuSync()` / `zeroGoAi()`，`#nyZeroCu` = `button.ny-zero-cu[data-zero="cu"]`）：有 AI 伴侣才出现——「ta」= 最近聊过的那位（读本机 `xy_ai_chat_<id>` 最后一条消息时间，没有 AI 好友就不出现）。全屏倒数（23:55–00:00）时在屏幕底部居中写着「💗 和 ta 一起倒数」；零点烟花后变成「💗 去和 ta 说新年快乐」并抬到 3 个按钮上方（`bottom + 54px`），3 个按钮（新年海报 / 再放一次 / 去聊天）原样不动
- **点一下直达 AI 伴侣**（`zeroHandleClick` 的 `data-zero="cu"` → `zeroGoAi`）：收起零点层 → 还开着的跨年活动页 / 邀请卡一并收起（`closeRoot`）→ `xyApp.openAiChat(ta)` 进伴侣私聊 → toast「💗 已回到 ta 身边 · 和 ta 一起倒数 / 和 ta 说句新年快乐吧」。倒数时进去顶部就是「🎆 和 ta 一起跨年 · 距 2027 还有 00:03:xx」，零点后进去是「🎊 2027 的第一天 · 和 ta 一起」+ ta 的零点祝福气泡
- **零点烟花不再被「去聊天」吃掉**（`zeroShouldAuto`）：零点前仍只自动弹一次（`!data.zeroAutoShown`）；零点后（到 00:15）改成只要还没看过零点时刻（`!data.midnightSeen`）就会自动弹——23:55 关掉全屏倒数去聊天，00:00 的烟花照样准时炸开；看完再刷新不会重复弹
- **AI 好友晚到也会补上**：AI 好友是登录后空闲才加载的 → 倒数页开着期间 `zeroTick` 每拍（胶囊还没出来时）顺手再对一次 `zeroCuSync()`；零点后 `zeroActTimer` 与 `visibilitychange` 恢复时也各对一次
- **样式**（`public/v36-newyear.css` 追加 `.ny-zero-cu*`）：金边玻璃胶囊（`linear-gradient(135deg,rgba(255,196,120,.36),rgba(255,120,150,.3))` + 金色描边 + 内高光 + 桌面模糊）、呼吸光晕 `@keyframes nyCuPulse`（`html[data-fx-off]` 与 `prefers-reduced-motion` 关掉）、`≤370px` 缩到 12.5px、`min-height:46px` 单手好点
- **纯本机零新接口**：只改 `public/newyear.js` 174,162→176,885B、`public/v36-newyear.css` 53,132→54,778B（活动包体 222.0→226.2 KiB，审计上限 224→228 KiB）+ 版本号全链路；`app.js` 只改 `APP_VERSION`
- **测试**：新探针 `.testdata/probe-v3919-zerocu.cjs` **22/22**（390×844 23:56 有 2 个 AI 好友 → 胶囊出现且选的是最近聊过的「阿澈」/ 46px 高不压大数字不溢出 / 金边玻璃 + nyCuPulse → 点它：零点层与邀请卡收起、进阿澈伴侣私聊「🎆 和 ta 一起跨年 · 距 2027 还有 00:03:xx」+ toast，无新增接口 → 跳到 00:00:02 全屏零点层自己弹 → 胶囊变「💗 去和 ta 说新年快乐」在 3 个按钮上方不重叠 → 点它回到元旦伴侣私聊「🎊 2027 的第一天」+ 零点祝福气泡 / 没有 AI 好友时胶囊不出现（3 个按钮照旧）/ 360×640 深色两态都在屏内 / 23:59 点去聊天关掉后 00:00 零点层重新弹、刷新不再弹 / reduced-motion 无脉冲 / AI 好友晚到 1 秒内胶囊自己补上）；回归：e2e-newyear 22/22、probe-v393-zero 35/35、v3917-nycomp 23/23、v3916-hero 26/26（适配零点重弹：翻转后先点「去聊天」收起，产品未改）、v3914-random 43/43、v3912-sched 34/34、v3913-bless 35 / v3910-chat 42/42、e2e-login-restore 5/5、e2e-local-archive 19/19、v3915-boot 15/15、v390-ny 13 / v3911-ny12 23；perf `perf-v3919.json` bootMs 331 / fps 61.2 / p95 16.7 / jank 0% / pageErrors []
- **发版**：audit 160/160 ・ --release 178/178；full `xinyu-v3.9.19-full-official-1.0.apk` 155,246,001B sha256 `61d18049…` CDN `https://aka.doubaocdn.com/s/pfgK7pVjND`；lite `xinyu-v3.9.19-lite-official-1.0.apk` 26,085,082B sha256 `6e53b8fe…` CDN `https://aka.doubaocdn.com/s/V1ehiHHSjO`；Altare 6 文件部署（备份 `pre-v3919-live`）+ 线上复核两域名 32/32 ALL PASS

## v3.9.18（NY-22 跨年登录页小条：还没登录也看得到「海风跨年季」——12-30 → 1-3 在登录页品牌下方挂一条金边玻璃小条，倒计时 / 新年快乐 / 活动剩余，纯本机零请求）

- **登录页小条**（`newyear.js` 新增 `authNyText` / `authNyPaint` / `ensureAuthPill` / `refreshAuthNy` / `authNyTick` / `startAuthNy` / `stopAuthNy`，`v36-newyear.css` 追加 `.ny-auth-pill*`）：未登录时在 `#authView .auth-brand` 正下方插一条 `#nyAuthPill`（金边玻璃胶囊 + 呼吸小圆点 + 等宽数字）。文案按日期自动换：12-31 一整天「🎆 跨年夜 · 距 2027 还有 03:14:59」→ 23:55 起「⏳ 一起倒数 · 距 2027 还有 00:00:xx」→ 1-1 00:00 起「🎊 2027 新年快乐 · 跨年活动进行中」；12-30「🏮 跨年活动提前开场 · 还有 1天…」；1-2「🎁 跨年活动还剩 N 天 · 纪念章还能补领」、1-3「🎁 跨年活动今天最后一天 · 纪念章还能补领」；活动窗口外（12-29 及以前）隐藏。倒计时数字单独放在 `<b>` 里（`font-variant-numeric: tabular-nums`，不跳动）。
- **计时器生命周期**：用链式 `setTimeout`（不用 `setInterval`，保持「活动无周期网络定时器」审计）——只在 `#authView` 可见时每秒刷新；登录成功（`onReady`）`stopAuthNy()` 收起并停表；退出登录（`xy:auth-hidden`）`startAuthNy()` 恢复；`xy:update-info` 活动开关变了马上重画（关了也跟着藏）；脚本加载时如果还没登录就直接启动。导出 `xyNewYear.authNyInfo()` 供探针用。
- **样式**：`.ny-auth-pill` 金边半透胶囊（`rgba(255,217,138,.15)` + 描边 + 内高光 + 桌面模糊）、`::before` 呼吸小圆点（`@keyframes nyAuthPulse`）、`b` 等宽数字；`@media (max-width:700px)` 缩到 11.5px 且不虚化；`prefers-reduced-motion` 停呼吸。深色登录页（`html.xy-dark`）沿用蓝底金字，不另做一套。
- **测试**：新探针 `.testdata/probe-v3918-authny.cjs` 18/18（390×844 12-31 20:45 小条文字/位置/不溢出/每秒走 / 注册 tab 仍在 / 23:59:30 自动变「⏳ 一起倒数」/ 1-1 00:00:30 变「🎊 2027 新年快乐」/ 12-30、1-2、1-3、12-29 四种文案 / 活动开关 off→on / 注册登录后小条停掉计时器停 / 退出登录后小条与计时器回来 / 360×640 深色不溢出）；截图 `dist/v3.9.18-test-evidence/ny22-auth-{eve-390,ny-390,eve-dark-360}.png`；audit 156/156 ・ --release 174/174；回归 e2e-newyear 22/22、e2e-login-restore 5/5、probe-v3915-boot 15/15、probe-v3916-hero 26/26、probe-v3917-nycomp 23/23、probe-v390-ny / probe-v3911-ny12 ok、e2e-local-archive 19/19（首跑 18/19 系「我的」弹窗 350ms 时序 flake，复跑 19/19）、perf `perf-v3918.json`（bootMs 405 / scroll 60.4fps / p95 16.7 / jank 0% / pageErrors []）。

## v3.9.17（NY-21 AI 伴侣跨年陪伴：12-31 18:00 → 1-1 全天，伴侣私聊顶部一条金边跨年条 + 零点祝福气泡，纯本机零新接口）

- **跨年条**（`index.html` 加 `#aiCompNy`，夹在 `#aiCompCard` 和 `#aiCompDaily` 中间；`app.js`：`AI_COMP_NY_*` 四个时间点 + `aiCompNyPhase` / `aiCompNyHms` / `aiCompRenderNy` / `aiCompNyTick` / `aiCompNyLive`；`aiCompApply` 末尾调 `aiCompRenderNy()`）：12-31 18:00 → 24:00 显示「🎆 和 ta 一起跨年 · 距 2027 还有 04:19:57」（每秒只改 `#aiCompNyCd.textContent`，不重画整块）+ 两枚跨年快捷话「🎆 一起倒数」「🧧 提前说新年快乐」；1-1 00:00 起变「🎊 2027 的第一天 · 和 ta 一起 / 元旦快乐 ♥」+ 胶囊「🎊 新年快乐」「✨ 2027 请多指教」；1-2 00:00 自己收起。只在伴侣模式开着时出现（关掉「♥ 伴侣」条就收起、计时器停）。
- **原地跨零点**：停在 AI 伴侣私聊里跨 00:00 不用退出重进——`aiCompNyTick` 发现 `aiCompNyPhase()` 从 `eve` 变 `day` → `renderAiMessages()` 重画消息 + `toast('🎆 零点啦！2027 新年快乐 · ta 在陪你跨年 ♥')`；12-31 17:59:xx 停在私聊里到 18:00 跨年条会自动冒出来；1-2 零点自己收尾停表。
- **零点祝福气泡**（`aiCompNyNeedBubble` / `aiCompNyZeroLine` / `aiCompNyBubbleRow`）：元旦当天 + 从 1-1 00:00 起还没发过一句 user 消息 → 消息末尾显示一行 ta 的零点祝福「🎆 新年快乐[，称呼]！2027 的第一秒，我最先想跟你说的就是这句 ♥」，时间戳写「ta 零点发来的祝福」（本机临时 `ai-comp-ny-bubble`，**不写入聊天记录**）；你回一句（点胶囊或自己打字）它就收起，接着正常聊；有零点气泡时不再叠「💭 想你了」miss 气泡。
- **跨年 prompt + 好友列表小标**：`aiCompPrompt` 在跨年夜 / 元旦当天追加一句年味提示（「【今天是跨年夜】…2026 年 12 月 31 日晚上…」「【今天是 2027 年元旦】…」；关伴侣模式为空）；`renderAiList` 在 AI 好友行挂「🎆 跨年陪聊 / 🎊 元旦快乐」小标（`ai-conv-ny`）；`xyApp.aiCompNyPhase` 导出供探针用。
- **玻璃与矮屏**（`glass.css` 追加）：`.ai-comp-ny` 金橙渐变 + 描边 + 内高光（深色版 `html.xy-dark .ai-comp-ny`）、`.ai-comp-ny-chip` 胶囊（`min-height:28px`）、`#msgAiPane.is-comp .dm-msg.ai-comp-ny-bubble .dm-msg-bubble` 金橙渐变气泡（深色版）、`.ai-conv-ny` 小标；`@media (max-height:700px)` 压到 49px 高（胶囊 26px），`@media (max-width:350px)` 再收一点，`prefers-reduced-motion` 关按压缩放。390×844 消息区仍 ≥300px、360×640 ≥120px。
- **测试**：新探针 `.testdata/probe-v3917-nycomp.cjs` 23/23（19:40 跨年条 + 倒计时 + 点「一起倒数」→ prompt 带跨年夜 → 真时间跳到 23:59:57 停着跨零点 3.0s 原地翻篇 + 零点烟花层照常弹 + 零点气泡 + toast → 点「新年快乐」→ 气泡收起 + prompt 带元旦 → 关/开伴侣模式；深色 01:00 带称呼气泡；360×640 矮屏；17:59→18:00:01 自己冒出来→1-2 00:00:03 自己收起；12-30 完全不出现）；audit 152/153（update.json 未回填前）→ 发版后 152/152 ・ --release 172/172；回归 13 个脚本 + perf（bootMs 363 / scroll 60.9fps / jank 0% / pageErrors []）。

## v3.9.16（NY-20 跨零点自动翻篇：停在首页 / 倒数页跨 23:55 与 00:00，标题、标签、说明、按钮原地换好 2027 新文案）

- **首页 hero 自动翻篇**（`newyear.js`：`homeHeroCopy(t)` / `homeHeroActions(t)` / `syncHomeHero(t)`，`tickHome` 里每拍调一次）：停在跨年首页不动，23:55 一到自动多出金主按钮「进入海岛倒数」（`data-action="countdown"` + `ny-primary`）；00:00 一过标题变「2027，新年快乐」、标签变「🎊 2027 新年快乐」、说明变「错过零点也没关系，1 月 1–3 日都能补看烟花、补领纪念章。」、主按钮变「补看零点烟花」，倒计时牌同时换成「2027 · 新年快乐」，`root.dataset.nyPhase` 同步变 `newyear`。
- **只原地改字，不重绘整页**（`syncHomeHero`）：先比对 `title|tag|sub|acts` 签名，没变直接 `return`；变了只改 `#nyHomeTitle` / `#nyHeroTag` / `#nyHeroSub` 的 `textContent`，按钮签名不同才 `#nyHeroActs.replaceWith(homeHeroActions(t))`；不调用 `renderHome` / `page.replaceChildren` / `setPage`，滑到哪就停在哪、不闪屏、零新请求。
- **倒数页跨零点也翻篇**（`renderCountdown` 加 `#nyCountTitle` / `#nyCountLabel`；`tickCountdown` 的 `ms <= 0` 分支）：站在倒数页跨过 00:00，标题从「海岛倒数」原地变「新年已经靠岸」、说明变「愿新的一年，慢慢说，也有人听。」、主按钮变「🎆 全屏补看零点烟花」（同时照旧弹全屏零点烟花层）。
- **跨天也跟着换**：`homeHeroCopy` 按 `phase()` + `isYearEndDay(t)` 算文案，12-30「🏮 海风跨年季」→ 12-31「🧧 2026 最后一天」→ 1-1 起「🎊 2027 新年快乐」都能在首页停留时自动跟上（顶栏可见时 1 秒一拍，最快 30 秒一拍兜底）。
- **纯本机零新接口**：只改 `public/newyear.js`（+ 版本号全链路 `app.js/index.html/server.js/package.json/build.gradle/MainActivity.java/update.json`）；液态玻璃、深色、≤350 压缩样式全部未动（`v36-newyear.css` / `glass.css` sha 不变）。
- 测试：新探针 `.testdata/probe-v3916-hero.cjs` **26/26**（18:40 首页原样 → 23:55:10 原地加「进入海岛倒数」→ 00:00:10 全组文案与按钮翻成 2027 + 倒数牌 + 同节点不重绘 + 滚动位置不丢 → 23:59:40 倒数页跨零点原地翻篇 → 360×640 深色 → 12-30→12-31→1-2 跨天自动换）；回归 e2e-newyear 22/22、probe-v393-zero 35/35、probe-v3912-sched 34/34、probe-v3914-random 43/43、e2e-local-archive 19/19、e2e-login-restore 5/5、probe-v390-ny 13/13、probe-v3911-ny12 23/23；audit 148/148 ・ `--release` 166/166；perf after-v3916（机器当时 load≈1.5 噪声大，并跑了旧 newyear.js 对照证明 boot 长任务与新代码无关）。
- 诊断：`xyNewYear.zeroInfo()` 等不变；翻转标记可看 `#nyHomeTitle` / `#nyHeroTag` / `#nyHeroSub` / `#nyHeroActs` 的文案与按钮。

## v3.9.15（NY-19 启动性能专项：开屏少做无用功——打开软件时不再把整套数据重复拉两遍）

- **首次连上 SSE 不再全量 resync**（`state.bootFirstOpen`）：`enterApp()` 先置 `state.bootFirstOpen = true`，`connectSSE()` 的 `es.onopen` 第一次触发时只做 `updateMeState()` 就 `return`，不再 `scheduleResync(40)` 把 bootstrap / 房间消息 / 好友 / AI 好友 / 漂流瓶 / 私聊列表 / 通知 / 收藏 / 游戏邀请 整套再拉一遍、再渲染一遍（旧版冷启动约 27 个 /api 请求 → 现在约 18 个）；真正断线重连（offline → online）时 `state.booted && !was` 仍照常 resync 补数据（探针模拟 offline→online 验证过，/api/bootstrap 会再拉 1 次）。
- **非首屏数据挪到空闲时间**（`idle(() => loadDefaultData(), 0)`）：`enterApp()` 先 `selectRoom(initial.id)` 拉首屏房间消息，好友 / AI 好友 / 漂流瓶 / 私聊列表 / 通知 / 收藏 / 游戏邀请 等 `requestIdleCallback`（超时 400ms）空闲时再拉，不和首屏抢主线程。
- **频道高亮同步缓存 + 居中挪帧**（`roomActiveSig` / `roomActiveCenterRaf`）：`syncRoomActiveState()` 开头比对 `activeRoom|roomRenderSignature|mobileRoomRenderSignature`，相同直接 `return`；「当前频道胶囊居中」从同步读 `box.scrollWidth / offsetLeft` 改成下一帧 `requestAnimationFrame` 里再对 `#mobileRooms` 的 `.mroom-chip.is-active` 做 `scrollTo`（启动任务里不再强制同步排版）。
- **外观零变化 / 零新接口**：纯 `public/app.js` 前端优化，液态玻璃导航、主题、页面结构全部不动；perf（4x 降速）`longTasksAtBoot` 基线 2 个 / 总 124–144ms → 改动后最好 1 个 / 61ms（复测受机器噪声影响 61–137ms），bootMs 378–456 均 < 500ms；探针 `.testdata/probe-v3915-boot.cjs` 15/15、audit 145/145（--release 163/163）、回归 e2e-newyear 22/22 · e2e-local-archive 19/19 · e2e-login-restore 5/5 · probe-v3914-random 43/43（首跑一次 38/39 系深色胶囊背景在 0.2s 过渡中途被读到 0.08，复测 43/43）· probe-v3913-bless 39/39 · probe-v3912-sched 34/34 · probe-v3910-chat 42/42。

## v3.9.14（NY-18 跨年首页「🎲 随机玩一个」+ 今日已玩 N/15：不知道玩啥就摇一个，今天玩过几个一眼看到）

- **「🎲 随机玩一个」玻璃胶囊**（`renderRandomBar()` → `#nyRandomBar` / `#nyRandomBtn`，首页 hero 之后、跨年时间表之前）：点一下随机跳到 15 个游园会玩法里的一个，并顶部提示「🎲 随机抽到：xxx」；`pickRandomPlay()` 会**优先抽今天还没玩过的**，不重复当前页、不连续抽到同一个。
- **「今日已玩 N/15」进度胶囊**（`#nyPlayedPill`）：旁边并排，显示今天玩过的玩法数 `N/15` + 底部一小条金色进度条（`i.ny-played-fill`）；玩遍 15 个变金边 `is-full` + 🎉「全玩遍啦」。点一下进度胶囊会提示「今天还没玩 N 个：… 等」/「🎉 今天的 15 个玩法都玩过啦」。
- **15 个玩法 = 游园会那 15 张卡**（`PLAY_KEYS` / `PLAY_NAMES`）：烟花许愿墙 / 掌心烟花 / 接烟花 / 玻璃解压池 / 新年翻牌 / 昕屿答题 / 节奏点灯塔 / 双人默契题 / 跨年一起玩 / 愿望时间胶囊 / 新年灵感签 / 新年海报 / 年度回忆册 / 跨年纪念章 / 房间邀请卡；`setPage(name)` 里 `recordPlay(name)` 自动记一笔。
- **按天自动清零**：`data.playDay`（Asia/Shanghai 的 `dayKey()`）+ `data.played` 存本机 localStorage（按账号隔离），`tickHome → tickPlayed(t)` 每 5 秒看一眼日期，跨年零点后不刷新也会自动回落成 0/15；「重置本机活动」同时清掉今日已玩。纯本机零接口零请求。
- **手机端 & 液态玻璃**：`.ny-random-btn` 金边渐变 999px 胶囊 + 内高光 + 流光（复用 `nySchedShine`），`.ny-played-pill` 半透明白玻璃胶囊 + 金色数字；深色 `.xy-dark` 单独配色；≤350 宽压缩字号；`html[data-fx-off]` / `prefers-reduced-motion` 停流光关过渡。
- 诊断：`xyNewYear.randomInfo()` → `{shown,total,day,today,played,left,lastPick,btnText,pillText,pillN}`。

## v3.9.13（NY-17 新年祝福快捷短语：12-31 ~ 1-1 快捷短语弹层顶部「🎊 新年祝福」4 条一键填 + 私聊 / 群聊 / AI 私聊输入框左侧 ⚡ 入口）

- **「🎊 新年祝福」4 条**（`NY_BLESS`，`renderQuickBless()` → `#quickBless`）：`🎊 新年快乐！2027 一起加油～` / `🎆 跨年快乐！新的一年万事顺意` / `🧧 元旦快乐！愿新一年平安喜乐` / `✨ 2027 请多指教，新年见！`，渲染在 `#quickList` 最上面（默认常用语还在下方原位）。
- **只在跨年两天出现**（`nyBlessOn(ts)`）：按本机日期判断 12-31 00:00:00.000 ~ 1-1 23:59:59.999（`(m===11&&dd===31)||(m===0&&dd===1)`），12-30 及以前、1-2 及以后弹层里不出现祝福块。
- **点一下只填进输入框**：`data-quick-bless` → `quickInsertPhrase()`（弹层自动收起；不自动发送；输入框已有字时用空格接在后面；不调用 `quickSaveList`，不写 `xy_quick_phrases_v1`）。
- **私聊 / 群聊 / AI 私聊都能用**：`#dmForm` / `#grpForm` / `#aiForm` 输入框左侧各加一个 38px ⚡ 按钮（`data-quick-open="dm|grp|ai"`，`.dm-quick-btn`，AI 伴侣模式粉色描边），点开同一张 `#quickMask` 弹层；`activeQuickInput()` 按当前打开的面板取输入框（`#dmInput` / `#grpInput` / `#aiInput` / 房间 `#input`），插入目标不再只认房间输入框。
- **手机端 & 液态玻璃**：`.quick-bless` 暖色渐变金边 18px 圆角 + 内高光，4 条按钮两列网格 `.quick-bless-grid`（42px 高、13px 圆角半透明白）；深色 `html.xy-dark` 单独配色；≤350 宽压缩；`html[data-fx-off]` / `prefers-reduced-motion` 关过渡。
- 诊断：`xyApp.quickBlessInfo()` → `{on, items}`；`xyApp.activeQuickInput()`；`xyApp.quickInsertPhrase(text)`。

## v3.9.12（NY-16 今晚跨年时间表：首页 6 档横滑卡片，几点玩什么一眼看懂，点卡直达）

- **跨年首页第 3 块「🗓️ 今晚跨年时间表」**（`renderSched()` → `#nySched`）：hero 下方多一条可左右滑的玻璃卡片行，一晚 6 档全排开——22:00 许愿点灯 🏮 / 23:00 掌心烟花 ✨ / 23:55 全屏倒数 ⏳ / 00:00 零点烟花 🎆 / 00:10 跨年一起玩 🎉 / 01:00 新年海报 🖼️，每张卡写时间、图标、名字、一句说明。
- **状态一眼看懂**（`schedState()` + `tickSched()`，每秒自动刷新，不用退出重进）：没到 → 虚线卡「⏭ 接下来」；正点 → 金边流光卡「🔥 正在进行」（`aria-current="true"`）；过点 → 半透明「✅ 已结束」；零点以后所有档变金边「🎮 还能玩」。
- **不同日子不同标题**（`schedHead()`）：12-31 白天「🗓️ 今晚跨年时间表 · 12-31 晚 → 1-1 凌晨 · 点卡片直接去」；12-30「🗓️ 明晚跨年时间表」；1-1 零点后「🗓️ 跨年时间表 · 还能玩 · 零点已过 · 每一档现在都还能玩」；平时「🗓️ 跨年时间表」。
- **点卡片直接跳**：6 张卡都带 `data-action` 复用现有 `ACTIONS`（wall / firework / countdown / zero / party / poster），零点卡走 `zeroOpen()` 全屏烟花；不新增接口、不写服务器数据、不多调 saveDb。
- **手机端**：390 宽一屏正好露 3 张（第 3 张露一角提示能滑，`scroll-snap-type:x proximity`，滚动条隐藏）；≤370 宽卡片缩到 132px、字号同步缩；深色 `.xy-dark` 单独配色；`html[data-fx-off]` 与 `prefers-reduced-motion` 下关掉流光与过渡；卡内 `overflow:hidden` 裁掉流光层不撑出横向滚动。
- 诊断：`xyNewYear.schedInfo()` 返回 `{shown,title,sub,cards,scrollable,slots:[{key,hm,k,label,action}]}`。

## v3.9.11（NY-12 跨年活动整站联动：5 天氛围条 + 入口纪念章进度角标 + 纪念章墙进度条 + 结束收尾）

- **氛围条 5 天全覆盖**：`isEveDay` / `isTailDay` / `isTopbarDay` / `eventDayKind` / `tailDaysLeft` / `topbarCompact` 重写 `topbarText(t)`——12-30「🏮 跨年活动提前开场 · 还有 X天HH:MM:SS」、12-31「2026 最后一天 · 距 2027 还有 HH:MM:SS」、1-1「2027 新年快乐 · 跨年活动进行中」、1-2「跨年活动还剩 2 天 · 纪念章还能补领」、1-3「跨年活动今天最后一天 · 纪念章还能补领」；`refreshTopbar` 改 `isTopbarDay(t) && data.topbarDismissDay !== dayKey()`，点 × 当天不再出现；文案压到 360 / 390 宽都不截断。
- **顶部 🎆 入口纪念章进度角标**：`.ny-entry-count` 红色渐变小圆点显示还没拿到的纪念章数量（如 14），`updateEntryBadge()` 在 `unlock` / `applyActivityVisibility` / 重置后刷新（`has-count` / `is-done`，集齐变绿 ✓，`title`/`aria-label` 同步，侧栏 `.tag-soon` 显示 `N/15`）。
- **纪念章墙更完整**：`renderBadges` 顶部新增 `.ny-badge-prog` 玻璃卡（`backdrop-filter:blur(8px)`）：渐变进度条 + 「已点亮 N / 15 · 还差 M 枚集齐」（全亮变「🎉 全部点亮！你是昕屿守夜人」），下面 `.ny-badge-next`「💡 下一枚」提示最近可拿的那枚徽章怎么拿。
- **活动结束后的收尾**：`phase() === 'after'`（1 月 4 日起）`openRoot` 直接提示「🏝️ 海风跨年季已经结束啦，谢谢一起跨年」不打开活动；`onReady` 给参加过（点亮过 2 枚以上纪念章）且 `!farewellSeen` 的人一次性、不挡操作的 toast「🏝️ 海风跨年季已结束 · 你在岛上留下了 N 枚纪念章」并写 `farewellSeen:true`（只提示一次）；氛围条和入口到点自动隐藏，不弹窗打扰聊天。
- **零新接口**：`server.js` 只改 `VERSION`；全部本机数据（`xy_ny_v1_ny-2027_<hash>`）。
- **验证**：`.testdata/probe-v3911-ny12.cjs` 23/23（12-30 / 12-31 / 1-2 / 1-3 氛围条文案 + 不截断（scrollWidth<=clientWidth）；角标 14 → 解锁掌心烟花后 13；纪念章墙 1/15 7% → 2/15 13% + 下一枚 🎆 倒数见证人 + 玻璃卡 rgba(255,255,255,.08)/16px；1-4 结束 toast 一次 + `farewellSeen` + 二次不再提示 + 再点入口提示已结束；360×640 深色：角标深色描边 rgba(20,32,54)、进度条深色、下一枚 ≤11.5px、0 溢出、0 pageerror）；`scripts/audit-v36.cjs` 129/129 ・ `--release` 146/146；回归 e2e-newyear 22/22、v390-ny 13/13、v393-zero 35/35、v391-wall 15/15、v392-party 31/31、v394-book、v387-fw、e2e-local-archive 19/19、e2e-login-restore 5/5；perf after-v3911 fps 60.6 / jank 1% / p95 16.8 / 0 pageErrors。

## v3.9.10（NY-11 私聊 / 群聊 / 频道体验打磨：时间胶囊 + 群聊 / 频道成员更顺手）

- **时间说法全站统一**：`fmtMsgStamp(ts)` 改成「今天 HH:MM / 昨天 / `12 月 30 日` / `2025 年 12 月 30 日`」，私聊列表、群聊列表、AI 好友列表和聊天页的日期分隔（`fmtDay`）用同一套说法，一眼对得上。
- **聊天页「时间胶囊」**：每天第一条消息、以及两条消息隔了 30 分钟以上（`DM_TIME_GAP = 30 * 60 * 1000`），消息上方会出现一枚居中的玻璃小药丸 `.dm-time-sep`（如 `21:30`）；私聊 `#dmMessages`、群聊 `#grpMessages`、AI 伴侣 `#aiMessages` 三处都有，短聊天不打扰；伴侣模式自动换成粉色玻璃（`#msgAiPane.is-comp .dm-time-sep`），深色模式有对应深色玻璃。
- **群聊更好认**：头部 `#grpState` 显示「3 人 · 🟢 2 在线 · 我是群主」；别人发的群消息改成 `.dm-msg.grp-msg-other` 横排——28px 小头像（`.grp-msg-ava`）+ 名字 + 气泡 + 时间/失败重试（`.grp-msg-body`），自己发的还是原来的蓝气泡。
- **群成员弹窗**：每行 30px 头像（`.grp-row-ava`）+ 名字 + `.grp-row-sub`「🟢 在线 / ⚪ 离线」，按「群主 → 我 → 在线 → 离线」排；计数 `#grpMembersCount` 显示「N · 🟢 N 在线」；「群里的 AI 好友」和「拉进群」候选也带头像 / 🤖。
- **频道（房间）成员更顺**：侧栏频道列表每行加「🟢 N」（`.room-btn b.room-live`，手机端点左上角头像在抽屉的频道列表里就能看到；手机频道条 `#mobileRooms` 同步加小绿点 `.mroom-live-dot`），数据沿用服务端已有的 `rooms:presence`（零新接口）；「在线成员」名单 `#memberList` 按「管理员 → 我 → 好友 → 其他人」排，状态行标「管理员 / 好友 / 在线」。
- **在线状态实时刷新**：`dmPeerLive(peer)` + `queuePresenceRender` 里刷新私聊头部 `#dmPeerState`、私聊列表「· 在线」、群聊头部 `#grpState` 和打开着的成员弹窗——全靠本机 `state.online`，零请求。
- **顺手修竞态**：刚点进私聊 / 群聊那一瞬间来的新消息，不会再被接口返回的旧列表冲掉（`mergeFetchedMessages(fetched, current)` 按 id 合并去重，`openDM` / `openGroup` 都用）。
- **零新接口**：`server.js` 只改 `VERSION`；没加路由、没加定时任务、没多调 saveDb。
- **验证**：`.testdata/probe-v3910-chat.cjs` 42/42（390×844 浅色 fakeTime 22:10：时间格式 5 形态 / 私聊列表·群列表·AI 列表时间 / 私聊日期分隔 + 时间胶囊 + 头部在线 / 群头部在线数 + 别人消息头像 + 成员弹窗排序头像在线态 / 在线成员排序好友标签 / 频道在线徽标（含抽屉可见）/ 关掉第二浏览器后群头部·成员弹窗·在线成员·私聊列表·私聊头部全部实时刷新 / AI 伴侣 3 天 5 枚时间胶囊顺序 + 粉玻璃；360×640 深色 + reduced-motion：深色胶囊、26px 群头像、在线浅绿、AI 深色粉玻璃、0 报错）；`scripts/audit-v36.cjs` 124/124 ・ `--release` 140/140；回归 v395/v396/v397/v399 等 + e2e 全过；perf fps 60.1 / jank 1% / 0 pageErrors。

## v3.9.9（NY-10 交友广场 v2：认识一个新朋友 · 按喜好筛）

- **入口**：交友广场 `#meetBody` 顶部新增玻璃入口 `#btnMeetMatch`「🎲 认识一个新朋友 · 随机抽一张新面孔 · 看对眼就打个招呼」；下方 `#meetFilters` 两行筛选胶囊 —— 第一行 `#meetRelRow`（全部 / 🟢 在线 / 🌱 新朋友，`data-meet-rel` 单选），第二行 `#meetTagRow`（全部标签 + 6 个短标签：💬 聊天 / 🎮 游戏 / 🎧 听歌 / 🎆 跨年 / 📚 学习 / 🌙 熬夜，`data-meet-ftag` 单选，值为完整标签名）。两行是「与」关系，可叠加；有筛选时 `#meetFilterSum` 显示「🔍 条件 · 找到 N 张卡片」。
- **筛选逻辑**：`meetIsOnline(id)` 直接查客户端已有的 `state.online`（SSE presence 维护），**零额外请求**；`meetIsNew(id)` = 不是自己、不是好友、也没发过好友申请（`state.outgoingTo`）；找搭子卡片按解析出的标签精确匹配，想聊天瓶子按 `MEET_TAG_WORDS` 关键词匹配（如 🎮 游戏 → 游戏 / 开黑 / 五子棋 / 玩）；列表卡片 `data-meet-online=1/0` 并在 meta 前加「🟢 在线 · 」。
- **划卡片「认识一个新朋友」**：全屏玻璃浮层 `#meetMatch`（`position:fixed; z-index:78`，盖住底部玻璃导航 70、低于资料卡弹窗 85）。牌堆 `meetBuildDeck()` = 广场里「想聊天」类卡片的作者（每人取最新一张，不含好友 / 已申请 / 自己 / 日常瓶）∪ 当前在线但没发卡的人（kind=online），`meetShuffle()` 随机洗牌。每张卡片 `meetMatchCardEl()`：头像、名字、🟢 在线/离线、称号 / 来岛天数（`profile.createdAt`）/ 已是好友 / 已申请好友、来源胶囊（找搭子标签 / 想聊天 / 在线中还没发卡片）、正文、「👀 看看 ta 的资料」；进入卡片时 `meetMatchLoadProfile()` 查一次 `GET /api/users/:id/profile`（结果缓存在 `state.meetProfileCache`，失败也缓存不重试死循环）。
- **操作**：`#btnMeetMatchSkip`「🙈 跳过」左飞切下一张；`#btnMeetMatchHi`「👋 打招呼」= 现有 `POST /api/friends/request { userId }`（对方反向 pending 时直接成为好友并提示），成功后 `loadFriends(true)` 刷新并右飞切下一张；卡片支持真实触摸左滑跳过 / 右滑打招呼（`#meetMatchStage` touchstart/touchend，位移 ≥56px 且横向为主，`meetMatchSwipe`）；一轮看完出结束卡（跳过 / 打招呼统计 +「🔁 再洗一遍牌」重新构建牌堆，已申请的人不再出现）；没牌时出空态卡。失败（如 429 操作太快啦）toast 显示原因、卡片留在原处、按钮恢复可再点，不重复发。
- **收起 / 返回**：`#btnMeetMatchClose`「×」与手机返回键 `xyHandleBack` 都先收浮层（返回广场）；`closeMeetMatch()` 在 `openDM` / `openGroup` / `openAiChat` / `resetDmState` / `closeMeet` / 打开广场时统一调用，避免浮层残留。`window.xyApp` 追加导出 `openMeetMatch, closeMeetMatch, renderMeetMatch, meetMatchAction, meetBuildDeck, meetIsOnline, meetCardPassesFilter`。
- **零新接口**：全部复用 `/api/bottles/plaza`、`/api/users/:id/profile`、`/api/friends/request`、`/api/friends`，`server.js` 未改逻辑、没加路由、没多调 saveDb。
- **样式**（`glass.css` 末尾 v3.9.9 段）：`.meet-match-entry` 玻璃入口、`.meet-fchip` / `.is-on` 胶囊（横滑条隐藏滚动条）、`.meet-filter-sum`、`.meet-live`；`.meet-match` 全屏渐变浮层（浅色 `.988/.978/.984` 近实底保留一丝透底）、`.meet-mcard` 玻璃卡片 + `meetCardIn` 入场 + `meetCardFlyL/R` 飞卡、`.meet-match-btn.is-skip/.is-hi` 大按钮（≥50px，≤720 时 44/50 自适应）；`html.xy-dark` 全套深色（浮层 `rgba(38,20,36,.992)`、卡片 `rgba(74,34,60,…)`）；`@media (max-height:700px)` 压缩；`prefers-reduced-motion` 与 `html[data-fx-off]` 关闭动画。
- **验证**：`.testdata/probe-v399-match.cjs` 37/37（390×844 浅色：筛选 7 项 + 划卡片 13 项含真实 SSE 在线、真实触摸左滑、资料弹窗、返回键、请求白名单；360×640 深色 + reduced-motion：深色渐变、429 失败重试成功）；`scripts/audit-v36.cjs` 120/120（release 134/134）；全量回归 + perf 见 `dist/v3.9.9-test-evidence/`。

## v3.9.8（NY-9 交友广场 v1：跨年找搭子）

- **入口**：消息中心 `#msgListPane` 顶部新增玻璃入口卡 `#btnMeetEntry`「💞 交友广场 · 跨年找搭子」（好友页 `#btnMeetFromFriends` 也有一个）；点开是 `#meetPane`（`.msg-chat-pane`，和私聊/群聊/AI 面板同级）：`#msgListPane` 隐藏、其它聊天面板隐藏、`state.meetOpen = true`；左上「‹」/ 手机返回键（`xyHandleBack`）/ Esc 都能收起回到消息列表，切去别的视图（`setView`）会自动收起。
- **找搭子卡片**：发卡片＝`POST /api/bottles`，正文格式 `【跨年找搭子】#标签# 一句话`，`mood: '想聊天'`、`ttlDays: 3`；标签 6 个（💬 聊天搭子 / 🎮 游戏搭子 / 🎧 一起听歌 / 🎆 跨年倒数 / 📚 学习搭子 / 🌙 熬夜聊天），正文最多 60 字（不写也行，默认「跨年想找个搭子，一起聊天跨年～」），实时「还能写 N 字」；`meetParseBuddy()` 解析标签和正文。
- **广场列表**：`GET /api/bottles/plaza?limit=60`（现有接口），前端分两组：「🎆 跨年找搭子」＝带前缀的卡片（作者头像、标签、正文、回应数）；「💬 广场上想聊天的人」＝其它 `mood === '想聊天'` 的瓶子（日常瓶不展示）。卡片按钮：我自己 → 「撤下卡片」（`DELETE /api/bottles/:id`）；已是好友 → 「💬 私聊 ta」（`openDM` 直接进私聊）；陌生人 → 「👋 打个招呼 / 👀 看资料」（`openUserProfile` 打开现有资料卡 `#modalUser`，里面「加好友」走现有 `POST /api/friends/request`，对方同意后再进广场按钮自动变「💬 私聊 ta」）。
- **防刷 / 隐私**：`state.meetPosting` 防重复提交、按钮发送中置灰；失败（如 429 发得太快啦）toast 显示服务端原因、输入保留、按钮恢复可再发；只展示漂流瓶公开内容（昵称 + 正文），不显示用户名/令牌等账号信息；加好友必须对方同意。
- **零新接口**：前端只用 `/api/bottles`、`/api/bottles/plaza`、`/api/bottles/:id`(DELETE)、`/api/users/:id/profile`、`/api/friends/request`、`/api/dm/:id/messages`；`server.js` 未改逻辑（只升版本号）。
- **样式**（`public/glass.css` 末尾 v3.9.8 段）：`.meet-entry*`（入口玻璃卡）、`.meet-pane/.meet-body/.meet-sec-row/.meet-list/.meet-card(.is-mine)/.meet-who/.meet-meta/.meet-card-text/.meet-card-foot/.meet-act(.is-primary/.is-ghost)/.meet-hint`、`.meet-compose*/.meet-tags/.meet-tag(.is-on)/.meet-text/.meet-compose-foot/.meet-left`、深色覆盖 `html.xy-dark .meet-*`、`≤720` 与 `≤700 高` 压缩、`prefers-reduced-motion`；保留液态玻璃。
- **验证**：新探针 `.testdata/probe-v398-meet.cjs` **37/37**（390×844 浅色：入口卡 → 广场分组（2 找搭子 + 2 想聊天，日常瓶不出现）→ 好友/陌生人按钮区分 → 表单 6 标签单选 + 60 字计数 + 不自动聚焦 → 发卡片（POST 体校验 + toast + 表单收起 + 我的卡片置顶带撤下）→ 只看现有接口 → 点陌生人卡片看资料「阿海」→ 加好友（toast + 按钮置灰）→ 对方同意后再进广场变「💬 私聊 ta」→ 点它直接进私聊 → 返回 → 撤下卡片（DELETE + 回到 2 张）→ 返回键 → 好友页入口 → `xyHandleBack` 收起；360×640 深色：无溢出/按钮 ≥36px/深色渐变生效 + 429 失败保留输入再点重试成功；全程 0 报错）；旧探针 probe-v397-comp3 28/28、probe-v396-comp2 25/25、probe-v395-comp 28/28、probe-v372-ai 54、probe-v381-oc 26/26、probe-v388-phone 28/28、probe-v389-region 12/12、probe-v390-ny 13/13、probe-v391-wall 15/15、probe-v392-party 29/29、probe-v393-zero 35/35、probe-v394-book、probe-v387-fw、probe-v37a、probe-v371-groups 全过；e2e-newyear 22/22、e2e-local-archive 19/19、e2e-login-restore 5/5；audit 117/117（--release 132/132）；perf `after-v398`（见 `dist/v3.9.8-test-evidence/perf-after-v398.json`）。截图 `dist/v3.9.8-test-evidence/meet-{entry-390,plaza-390,compose-390,mycard-390,profile-390,dark-360,dark-360-mycard}.png`。

## v3.9.7（NY-8 AI 伴侣 v3：面板自定义称呼 / 关系 / 语气 / 气泡配色 / 纪念日）

- **「💞 伴侣设定」进 AI 面板**（`public/index.html` `#aiCompSet`，在性格/世界观之后、AI 接口之前）：ta 叫你（`#aiFormCompCallMe`）、你叫 ta（`#aiFormCompCallTa`）各最多 12 字；关系 4 选 1 胶囊（`data-comp-rel`：💘 恋人 / 💓 暧昧对象 / 🧸 青梅竹马 / 🌙 灵魂知己，再点一次取消）；语气 3 档（`data-comp-tone`：🌷 温柔体贴 / 🍃 刚刚好 / 🍬 黏人撒娇）；气泡配色 4 套（`data-comp-theme`：🍑 蜜桃粉 / 🌿 薄荷青 / 🌅 晚霞橙 / ✨ 星夜深空）；纪念日日期（`#aiFormCompAnniv`，type=date）。
- **保存即生效**：`saveAiPanel()` 把以上存进本机 `xy_ai_comp_<id>` 的 `callMe/callTa/rel/tone/theme/since`（先 `aiCompLoad(ai)` 保住 pts/days，不丢亲密进度）；只走现有 `POST /api/ai-friends/:id/update` + `GET /api/ai-friends`，零新接口、不占服务器。
- **进 prompt**：`sendAiMessage` 改为 `aiBuildSystemPrompt(ai) + aiCompPrompt(ai)`（`aiCompPrompt` 只在 AI 伴侣私聊生效、关伴侣就返回空）：拼进「【你和 ta 的伴侣设定】」——关系、ta 叫你 / 你叫 ta、语气提示（`AI_COMP_TONE_PROMPT`）、纪念日 M 月 D 日。
- **界面联动**：卡片名字显示「你叫 ta」的称呼（title 保留本名）；副标题加「· 💞 恋人」；早晚安问候条和「想你了」气泡带上 ta 叫你的称呼（「宝宝，新的一天也要元气满满呀」「💭 宝宝，想你了…」）；`#msgAiPane[data-comp-theme]` 切 4 套气泡配色（我的气泡 / 伴侣卡 / 等级胶囊 / 亲密条 / 发送键一起换色，含 `html.xy-dark` 深色版）。
- **入口**：卡片右下角「📅 纪念日 ✎」就是按钮（`data-ai-comp-set`，点一下 `openAiPanel` 并滚到 `#aiCompSet`），纪念日日期也在这里改（清空则回退到第一次聊天）。
- **样式**（`public/glass.css` 末尾 v3.9.7 段）：`.ai-comp-set*/.ai-comp-opt(.is-on)/.ai-comp-anniv::after` + 3 套 `[data-comp-theme]` 浅色/深色覆盖 + `prefers-reduced-motion` + `≤700 高` 压缩；手机端液态玻璃既有约定不变。
- **验证**：新探针 `.testdata/probe-v397-comp3.cjs` 28/28（390×844 20:30 点纪念日→面板→填宝宝/阿澈/恋人/黏人撒娇/薄荷青/2025-12-31→保存→在一起第 366 天+🎂纪念日快乐+薄荷青气泡+prompt 带全设定；深色薄荷青；晚霞橙；星夜深空+取消关系；清空称呼/纪念日；360×640 08:10 问候条带称呼+面板不溢出+消息区 ≥140；22:30 想你了带称呼+关伴侣清主题+再开回来；全程 0 新接口）；旧探针 probe-v396-comp2 25/25、probe-v395-comp 28/28（顺带把 360 段的聊天时间改成按 fakeTime 基准造，避免早间跑探针时心情判定漂移）；e2e-newyear 22/22、e2e-local-archive 19/19、e2e-login-restore 5/5；probe-v372-ai 54、probe-v381-oc 26/26、probe-v388-phone 28/28、probe-v389-region 12/12、probe-v390-ny 13/13、probe-v391-wall 15/15、probe-v392-party 29/29、probe-v393-zero 35/35、probe-v394-book、probe-v387-fw 全过；audit 114/114（--release 127/127）、perf `after-v397` fps 59.8 / jank 1% / bootMs 417 / tabMeMs 61 / sendMs 63 / 0 报错；APK full `https://aka.doubaocdn.com/s/nSGyDwUyic`（sha `78cf304b52ab87ac662b7f0b9d0f9e3661fee9e3dedb58d3864c0afb86af5994`）/ lite `https://aka.doubaocdn.com/s/ewi7TVmkUN`（sha `7ab84868a2b2665e6a0b99ad5ed47b4d2462b6e917d2be1903b241753ea07ae7`）。截图 `dist/v3.9.7-test-evidence/comp3-{custom-390,custom-dark-390,night-theme-390,panel-360,morning-360,miss-390}.png`。

## v3.9.6（NY-7 AI 伴侣 v2：亲密值每日累计 + 连续天数 + 纪念日 + 早晚安问候 + 「想你了」气泡 + 戳一戳）

- **亲密值改成每天累计**（`public/app.js` `aiCompLoad/aiCompAward/aiCompStreakOf/aiCompLv`，本机 `xy_ai_comp_<id>` 里的 `pts`）：用户每和 ta 说一句 +1；每天第一句再 +6（今日打卡）；连续第 N 天（N≥2）再 +(N-1)，最多 +7；上限 100%。发完消息卡片上的「亲密 N%」会飘出「+N」小字（`@keyframes aiCompPlus`），跨档时 toast「💗 亲密度升级：亲近 → 暧昧」；每天第一句 toast「💗 今天第一句 · 亲密值 +N」。
- **v3.9.5 旧档平滑迁移**：`xy_ai_comp_<id>` 只有 `since/off` 的老数据第一次读取时按旧公式一次性换算初始 `pts`（并写 `days/v:2`），之后全部走每日累计，不丢进度。
- **连续天数**：`days` 记每天聊了几句（保留最近 120 天），`aiCompStreakOf` 从今天/昨天往回数；≥2 天时卡片副标题显示「· 🔥连续 N 天」。
- **纪念日**：`since`（认识/第一次聊天那天）显示成卡片右下角「📅 纪念日 MM-DD」；满一年的同月同日变成高亮胶囊「🎂 纪念日快乐」。
- **早晚安问候条**（`#aiCompDaily` + `aiCompGreet/aiCompRenderDaily`）：5–11 点「☀️ 早安 · 名字：新的一天也要元气满满呀」+「回一句早安」，21 点–次日 5 点「🌙 晚安 · … 今天辛苦啦，早点休息，做个好梦」+「回一句晚安」，其余时间隐藏；点一下发对应问候（`greetDay/greetKind` 记本机），之后条子变「今天的早安/晚安已经送到啦 ♥」。
- **「想你了」气泡**：最后一句消息超过 6 小时（`AI_COMP_MISS_MS`）且开了伴侣模式，消息区末尾临时冒出一条 ta 的气泡「💭 想你了… 已经 X 小时没来找我说话了」（不写进聊天记录，回一句即消失）。
- **戳一戳**：卡片右上角「👉 戳一戳」按钮（`aiCompPoke`），点一下卡片抖一下（`@keyframes aiCompPoke`）+ 消息区出现小药丸「👉 你戳了戳 名字 · 俏皮话」+ toast，5 句俏皮话轮换，次数记在 `pokes`（按钮变「👉 戳×N」）。
- **样式**（`public/glass.css` 末尾 v3.9.6 段）：`.ai-comp-moodrow/.ai-comp-anniv(.is-today)/.ai-comp-poke/.ai-comp-plus/.ai-comp-card.is-poked/.ai-comp-daily*/.ai-comp-poke-pill/.ai-comp-miss`，含 `html.xy-dark` 深色变体、`@media (max-height:700px)` 矮屏压缩（早安条按钮 30px）、`prefers-reduced-motion` 与 `html[data-fx-off]` 停抖/停飘字；`glass.css` 手机端 backdrop-filter 既有约定不变（半透渐变 + 描边 + 内高光呈现液态玻璃）。
- **验证**：新探针 `.testdata/probe-v396-comp2.cjs` 25/25（390×844 20:30 迁移 52%→首句 +7→59%→第二句 60% 升级暧昧、深色纪念日；360×640 08:10 早安条+连续 3 天 +9→49%；390×844 22:30 纪念日快乐/晚安条/想你了 10 小时/戳一戳×2 刷新仍在/reduced-motion/关伴侣全收起；全程 0 新接口）；旧探针 probe-v395-comp 28/28、e2e-newyear 22/22、e2e-local-archive 19/19、e2e-login-restore 5/5、probe-v372-ai ok(54)、probe-v381-oc 26/26、probe-v388-phone 28/28、probe-v389-region 12/12、probe-v37a ok、probe-v371-groups ok；audit 111/111（--release 123/123）、perf r2 fps 60.2 / jank 0% / bootMs 313 / tabMeMs 69 / sendMs 61 / 0 报错。截图 `dist/v3.9.6-test-evidence/comp2-{chat-390,morning-360,poke-390,night-390}.png`。

## v3.9.5（NY-6 AI 伴侣私聊形态 v1：顶部伴侣卡 + 甜蜜气泡 + 快捷互动 抱抱·亲亲·想你了 + 氛围飘心）

- **只作用于 AI 好友私聊（`#msgAiPane`），默认对每个 AI 好友生效**，普通好友私聊完全不变；纯界面 + 本机数据，零新接口、零服务器改动、不多调 `saveDb`。不想要了随时一键关：快捷条右侧「♥ 伴侣」→ 恢复原样普通 AI 私聊，选择存本机 `xy_ai_comp_<aiId>`（`off:true` 才关），再点「♥ 开启伴侣模式」又回来。
- **顶部伴侣卡 `#aiCompCard`**（在聊天顶栏下方、消息区上方，半透白渐变玻璃 + 粉色描边 + 内高光；手机端沿用既有「≤860px 不跑实时模糊」的性能约定）：
  - 头像（名字首字 + 爱心角标）、名字、称号胶囊（`初见 → 熟悉 → 亲近 → 暧昧 → 恋人 → 灵魂伴侣`，按亲密度 0/20/40/60/80/100 分档）、右侧「亲密 N%」
  - 副标题「在一起第 N 天 · 聊了 M 句」（0 句时「今天刚遇见 · 先说句话吧」）；纪念日是第一次聊天的时间（`xy_ai_comp_<id>` 里的 `since`，本机存一次就固定）
  - 亲密度进度条（`8 + 句数×1.2 + (天数-1)×2`，夹在 8~100，纯本机按聊天记录实时算；NY-7 会升级成每日累计）
  - 心情行：5 分钟内刚聊过 →「🥰 正在陪你 · 有点小开心」；否则按时间：5–9 点「刚睡醒·迷迷糊糊」/ 9–12「在线·元气满满」/ 12–14「在线·有点犯困」/ 14–18「在线·在想你」/ 18–23「在线·陪你聊天」/ 23–5「还没睡·舍不得睡」
- **甜蜜气泡**：我的气泡玫红渐变（`#e0336e → #cf3f55`，白字，右下小尖角）；ta 的气泡半透明白玻璃 + 粉边；ta 的名字标签显示「名字 ♥」（普通模式仍是「名字 · AI」）；日期分隔变成「♥ 今天 · 12 月 31 日」药丸小卡（隐藏两侧横线）。
- **快捷互动条 `#aiCompChips`**（输入框上方，横向可滑，按钮高 38px）：`🤗 抱抱` / `😘 亲亲` / `💭 想你了` 点一下直接把「抱抱 🤗」等发给 ta（走现有 `sendAiMessage`，只调用户自己的模型通道）；ta 还在回复（有 `typing` 气泡）时再点会被拦下并提示「ta 还在回复中，等一下下～」；右侧「♥ 伴侣」开关。
- **氛围飘心 `#aiCompAura`**：消息区背后 5 颗小爱心缓缓上浮（纯 CSS `@keyframes aiCompFloat`，`pointer-events:none` 不挡操作）；`prefers-reduced-motion` / `html[data-fx-off]` 自动停掉。
- **手机端细节**：进 AI 私聊不自动弹键盘；输入框占位「和 ta 说点什么…」（关掉伴侣模式回到「和 AI 说点什么…」）；空态文案「和「名字」的悄悄话还没开始，先说句“在吗”吧～」；≤700px 高的矮屏自动压缩伴侣卡（头像 40px、行距收紧）给消息区留高度。
- **顺手修的 bug**：`openDM()` 之前没隐藏 `#msgAiPane`、也没清 `aiCurrent`，从 AI 私聊直接跳到好友私聊（如点通知）会把两个聊天窗叠成两层——现在开好友私聊会自动收起 AI 窗格（与 `openGroup` 一致）。
- **验证**：新探针 `.testdata/probe-v395-comp.cjs` 28/28（390×844：伴侣卡数值 52% / 亲近 / 第 5 天 / 30 句、5 枚日期卡、气泡样式、飘心动画、快捷条不溢出且 ≥38px、发消息后卡片实时 54%、抱抱/想你了真发真回、连点保护、聊天全程 0 个昕屿接口请求、关/开持久化、深色、普通好友私聊不受影响且不叠窗、空 AI 初见 8%、reduced-motion；360×640 不溢出 + 早间心情 + 消息区 ≥180；全程 0 报错）；回归 e2e-newyear 22/22、e2e-local-archive 19/19、e2e-login-restore 5/5、probe-v372-ai、probe-v381-oc 26/26、probe-v388-phone 28/28、probe-v389-region 12/12、probe-v37a、probe-v371-groups 全过；audit 108/108、`--release` 119/119；perf `after-v395-r2` fps 60.3 / jank 1% / bootMs 378 / tabMeMs 58 / sendMs 51 / 0 报错（首跑与别的探针并行受干扰，已单独复测）。

## v3.9.4（NY-5 2026 年度回忆册：7 页卡片左右翻页 + 本机统计 + 一键生成年度回忆卡）

- **7 页回忆册**：跨年首页「📖 2026 年度回忆册」入口（原「年度报告」升级）→ `renderReport()` 先 `archiveReport()` 本机统计（只读 IndexedDB 归档最近 500 条 + `state.rooms/friends/ais` + 跨年本机数据），再 `renderBook()` 渲染卡片：
  1. 封面：金色渐变大字 `2026` + 昵称 +「N 条本机样本」+ 左右滑动提示
  2. 说了多少话：`r.mine` 大字（本机归档里按当前昵称对上的条数）+ 本机消息 / 有说话的日子 / 去过的房间 + 最早/最近日期
  3. 最常去哪：本机归档 roomId 计数 Top3（映射 `state.rooms` 房间名，未知房间显示「岛上的房间」），柱状条按占比
  4. 认识的人：好友数 + AI 朋友数（`state.friends` / `state.ais`）+ 常聊的人 Top3
  5. 年度关键词：`archiveReport().keywords` 取前 8（前 3 高亮）+ 一条本机回忆原文引用
  6. 跨年纪念：纪念章 x/15、许愿墙愿望、海光碎片 x/5、零点见证 / 跨年一起玩 状态格
  7. 写在最后：动态总结文案 +「🖼️ 生成回忆卡」+「📋 复制文案」+「⬇ 保存回忆卡到相册」+「↻ 再翻一遍」
- **翻页交互**：`bookGo(step, abs)` 处理「上一页 / 下一页 / 再翻一遍 / 圆点绝对跳页」；`book` 上 `touchstart/touchend` 左右滑动 ≥42px 且横向为主时翻页；圆点 7 个（26×26 热区）；按钮 ≥44px；不自动聚焦、不弹键盘；`prefers-reduced-motion` 关掉入场动画。
- **年度回忆卡**：`generatePoster('memory')` 复用现有海报管线（Canvas 1080×1920 → JPEG 0.86 / >450KB 自动 810×1440 0.76），`drawPoster` 新增 `memory` 分支（金色大数字 + 活跃日 + 好友数/最常去房间 + 年度关键词 + 「2026 → 2027 · 继续慢慢说，也有人听」）；预览只在 `#nyBookPreview` 显示（200px 宽），保存仍走 `savePoster()` → 系统相册 / 本机下载。
- **零接口**：整本回忆册只读 IndexedDB 与 `state`，不联网不写服务器；`xyNewYear.bookInfo()` 仅供本地自动化验收；重置本机活动 / 退出登录会清掉 `reportCache` 与 `bookData`。
- 测试：`probe-v394-book` 34/34（390×844 主流程 7 页 + 手指滑动 + 圆点 + 回忆卡生成/下载/复制 + 全程零 API 请求 + 重置同步；360×640 7 页逐页无溢出；空数据新用户 + reduced-motion）、`e2e-newyear` 22/22、`probe-v390-ny` 13/13、`probe-v391-wall` 15/15、`probe-v392-party` 29/29、`probe-v393-zero` 35/35、`probe-v387-fw` 15/15、`e2e-local-archive` 19/19、`e2e-login-restore` 5/5、`audit` 105/105、`audit --release` 115/115、perf `after-v394-r3` fps 60.1 / jank 0% / bootMs 323 / tabMeMs 58 / sendMs 58。

## v3.9.3（NY-4 零点跨年时刻：23:55 全屏倒数 → 00:00 零点烟花齐放 + 新年祝福弹幕）

- **全屏倒数**：`public/newyear.js` 新增「零点跨年时刻」模块（纯本机、无网络请求、DOM API 创建无 innerHTML）。12-31 23:55 起打开软件自动进入全屏倒数 `#nyZero`：`.ny-zero-ring` 进度光环（`--p` 随剩余毫秒走满）+ `.ny-zero-num` 大号金色数字（>10 秒 mm:ss，≤10 秒单字大数字 `is-big`，≤3 秒 `is-hot` 金色光 + 轻震）；文案随阶段变化（距 2027 还有 → 最后一分钟 → 一起倒数 → 准备跨年）。
- **零点烟花**：跨过 00:00 自动切到 `is-newyear`：金色渐变大字「2027」+「2027 · 新年快乐」+ 副标题，本机 Canvas 烟花引擎（`zeroRocket / zeroBurst / zeroLoop`，约 16 秒，粒子上限 440，dpr ≤1.25）；`zeroBlessStart()` 让 20 条本地祝福（+ 你在许愿墙写过的愿望）像弹幕一样沿上下两条轨道从右往左飘过。
- **纪念章与重看**：第一次看到零点烟花点亮第 15 枚之一 `midnight 倒数见证人`（`data.midnightSeen`）；跨年首页倒数页卡片改为「⛶ 全屏倒数」（零点后变「🎆 全屏补看零点烟花」），活动页操作区：🖼️ 新年海报 / 🎆 再放一次 / 💬 去聊天。
- **不困住用户**：左上角「去聊天」随时收起（聊天页里继续倒数到 0 点，`tickZero` 200ms 轮询）；每次打开只自动弹一次（`data.zeroAutoShown`），00:00–00:15 之间才打开也会自动补看（`ZERO_AUTO_UNTIL`）；Esc / 安卓返回键先关零点层。
- **降级与性能**：`prefers-reduced-motion` 时显示静态 2027 + 按钮，不跑 rAF、不飘祝福；切后台 `zeroPause()`、回来恢复；点屏幕任意处 `zeroPopAt` 补两朵小烟花；零新接口、零服务器定时任务，保留液态玻璃。
- **测试**：新探针 `.testdata/probe-v393-zero.cjs` 35/35（23:54 不提前 → 23:55 自动倒数 → 23:59:50 单字大数字 → 00:00:02 切 2027 + 烟花 running + 祝福 + 纪念章 + 3 按钮 → 点屏小烟花 → 再放一次 → 海报 → 00:05 补看且 reload 不再弹 → 360×640 → reduced-motion）；`e2e-newyear` 22 项（含跨零点自动零点层、断网完成零点烟花）；`audit-v36.cjs` 103 条、`--release` 112/112；`perf after-v393` fps 59.3 / jank 1.1% / bootMs 324 / 0 报错。
- **发版**：versionCode 55；full `https://aka.doubaocdn.com/s/ubHcTac9Ql`（sha256 `3c1817b6…`，sha 文件 `HMK16rLeSG`）、lite `https://aka.doubaocdn.com/s/AiSFGoxgDy`（sha256 `feb7e348…`，sha 文件 `OPxVJqVnDV`）。

## v3.9.2（NY-3 跨年新玩法「跨年一起玩」：2–6 人一部手机轮流抽卡派对）

- **新玩法入口**：跨年首页游园会第 8 位新增 `🎉 跨年一起玩`（`actionTile('party', ...)`，首页变化 14 → 15 个玩法入口）；新增第 15 枚纪念章 `🎉 派对发起人`（第一次玩完一局解锁）。纯本机玩法，零新接口、零新定时器、零服务器写操作。
- **玩家名单**：`renderPartySetup()` 默认 3 人「我 / 朋友A / 朋友B」；`＋ 加人 / － 减人` 在 2–6 人之间增减（到边界按钮置灰），自动补「朋友C/D/E」；名单输入框默认 `readOnly`（不自动弹键盘），点「✏️ 改名字」才解锁输入并聚焦第 1 位。
- **40 张跨年卡池**（`PARTY_DECK`，四类）：💬 真心话 12 张、🔥 大冒险 12 张、🎊 全员行动 8 张、🗳️ 默契投票 8 张；每人轮流抽 2 张（3 人 = 6 张），抽过的卡本局不重复。
- **流程**：`hand`（「请把手机交给 XX」+ 记分条）→ 抽卡 → `card`（卡片按类型换配色：真心话蓝 / 大冒险橙红 / 全员行动绿 / 默契投票紫）→ 完成 +1 分（全员行动每人 +1；默契投票在「其他玩家」里选一个，被投的人 +1 分）或「跳过这张」→ 下一位；6 张打完进入「跨年派对战绩」：👑 跨年派对王 + 🥇🥈🥉 排行榜 + 完成卡数；可「🔁 原班人马再来一局」或「👥 换人再开」。
- **不丢局**：抽到一半回跨年首页再进，这一局还在；中途关闭跨年活动才清空这一局（`closeRoot()` 清 `partySession`）。
- **本机存档**：`data.party = { at, players, cards, top, names }`（按账号 localStorage 隔离），刷新/重开软件仍在；玩法自测探针 `.testdata/probe-v392-party.cjs` 31 项（390×844 / 360×640 / reduced-motion）；`e2e-newyear.cjs` 20/20（15 玩法 / 15 徽章）；`audit-v36.cjs` 101 条、`--release` 109 条；perf `after-v392` fps 59.9 / jank 1% / bootMs 303 / tabMeMs 56 / sendMs 46 / 0 报错。
- **版本**：v3.9.2 / versionCode 54；内置 OpenCode 版 `https://aka.doubaocdn.com/s/7CfnA0SAUJ`（sha256 `50b8feac…`）、轻量版 `https://aka.doubaocdn.com/s/UsOAJIEe9a`（sha256 `1204ce10…`）。


## v3.9.1（NY-2 跨年新玩法「烟花许愿墙」：写愿望 → 孔明灯升空 + 放一朵烟花）

- **新玩法入口**：跨年首页游园会第一位新增 `🏮 烟花许愿墙`（`actionTile('wall', ...)`，首页变化 13 → 14 个玩法入口）；新增第 14 枚纪念章 `🏮 许愿点灯人`（第一次放愿望解锁）。纯本机 Canvas 动画，零新接口、零新定时器、零服务器写操作。
- **夜空舞台**：`renderWall()` 画布 `#nyWallCanvas`（逻辑坐标 360×260，CSS `aspect-ratio:18/13`，DPR 上限 1.25）：渐变夜空 + 月亮光晕 + 闪烁星点 + 海面波光 + 最多 8 盏孔明灯（5 套暖色，径向光晕 + 灯身 + 火苗，缓慢上升左右轻摆，升出画面从海面重新升起）。
- **写愿望**：`#nyWallInput`（最多 60 字）默认 `readOnly`，点「✍️ 写愿望」或 6 个快捷愿望 chips 才可输入，不自动弹键盘；字数实时同步 `#nyWallCount`。点「🏮 放上夜空」：愿望存入 `data.wall`（最多 30 条，按当前账号 localStorage 隔离），生成一盏新孔明灯（加速上升 + pop 放大），夜空同时炸开一朵烟花，左上角 `#nyWallTag` 显示最新愿望「🏮 昵称：愿望」。
- **我的许愿墙**：`#nyWallList` 每条愿望一张玻璃卡片（灯笼图标 + 昵称 + 愿望 + 日期/点亮数 + 「✨ 点亮」按钮）；点亮 +1、按钮变「✨ 已点亮 N」、对应孔明灯脉冲发光并冒小心心；刷新/重开软件后愿望与点亮数仍在。
- **省电与无障碍**：设置 `prefers-reduced-motion: reduce` 时只画一帧不跑 rAF，放愿望仍生效；低配设备（`lowDevice()`）星点 44→24、烟花粒子 46→26；`stopLoops()` / 切后台 / 离开页面都会取消 `wallRaf` 并清空 `wallSession`，`window.xyNewYear.wallInfo()` 供验收。
- **测试**：新增 `.testdata/probe-v391-wall.cjs` 15/15（390×844：画布 18:13、输入默认只读、6 chips、放愿望生成孔明灯+粒子+提示+输入清空、孔明灯上升+画面逐帧变化、本机存档 + 纪念章、手写第 2 个愿望、点亮 +1、刷新后保留；360×640：chips 横滑不溢出、按钮 ≥44px、phase=peak；reduced-motion 不跑动画；0 报错）；`scripts/e2e-newyear.cjs` 20/20（14 入口 / 14 纪念章）、`probe-v390-ny.cjs` 11/11、`probe-v387-fw.cjs` 15/15、`e2e-local-archive.cjs` 19/19、`audit-v36.cjs` 99/99（包体上限 136→140 KiB，新增 v3.9.1 两条）与 `--release` 106/106；perf fps 60.5 / jank 1% / bootMs 839 / tabMeMs 83 / sendMs 50 / 0 报错。
- **版本**：versionCode 53 / versionName 3.9.1，UA `XinyuApp/3.9.1`；双包 full `https://aka.doubaocdn.com/s/ZBFB2P8FGR`（sha256 `7e33253bae35541cb524e081326f8ef0ec9b4050f3f4dba095d4ec5647fd69b6`，sha 文件 `https://aka.doubaocdn.com/s/0UWow8OyUi`）、lite `https://aka.doubaocdn.com/s/qhrUA0giev`（sha256 `77c8791abf248fdd4cd88e1d54a3a069e141a6115a2a7344140090345df95f56`，sha 文件 `https://aka.doubaocdn.com/s/k0FYoDLP5S`）；证书 SHA-256 `a913bcc9…`；Altare 备份 `pre-v391-live` + `pre-v391-live-ny`，5+2 文件部署读回一致并重启；线上复核 6 文件 sha 一致、update 3.9.1、APP_VERSION 3.9.1；截图 `dist/v3.9.1-test-evidence/wall-{launch-390,390,360}.png`。

## v3.9.0（跨年主题视觉全面升级：顶部跨年氛围条 + 红金跨年夜 + 翻牌倒计时 + 飘雪）

- **顶部「跨年氛围条」**：12 月 31 日全天在顶栏下方出现一条 36px 氛围条「🎆 2026 最后一天 · 距 2027 还有 时 : 分 : 秒」，每秒刷新；点「去跨年」直接打开跨年活动，点 × 当天不再显示（记在 `xy_ny_v1_ny-2027_…` 的 `topbarDismissDay`，不写服务器）；1 月 1 日变成「2027 新年快乐 · 跨年活动进行中」，1 月 2 日起自动隐藏。
- **跨年首页换新装**：12-31 / 1-1 的 `.ny-aurora` 切到红金跨年夜配色（`root[data-ny-phase]`）；新增纯 CSS 飘雪层 `.ny-snow`（16 片，低配设备 10 片，`prefers-reduced-motion` 自动关）；首页标题 12-31 显示「2026 最后一天 · 一起跨年」，1-1 显示「2027，新年快乐」。
- **4 格翻牌倒计时 + 年份进度条**：`#nyHomeTime` 改为 `.ny-cd` 四格（天 / 时 / 分 / 秒，DOM 局部更新不重排）；新增 `.ny-yearbar`「2026 年已走过 99.9% · 还剩 X 小时 X 分」渐变进度条；1-1 零点后换成大字「2027 · 新年快乐」+「2027 已开始 X 小时」。
- **活动关闭后计时不断**：`closeRoot()` 重新挂上 `schedulePhaseTick()`，氛围条每秒走字（`phase() === 'peak'` 或氛围条可见时 1s 一次，其余 30s 一次）。
- **测试**：新增 `.testdata/probe-v390-ny.cjs` 11/11（390×844 12-31 20:00 氛围条位置/倒计时/关闭当天隐藏+刷新仍隐藏；首页 4 格翻牌/年份进度条/飘雪/无溢出；360×640 23:56 倒数前夜 phase=peak；2027-01-01 00:05 氛围条与首页新年文案；2027-01-04 活动结束自动隐藏；0 报错）；`scripts/e2e-newyear.cjs` 20/20、`probe-v387-fw.cjs` 15/15、`audit-v36.cjs` 95→97 条（包体上限 120→136 KiB，新增 v3.9.0 视觉两条）；perf 复测 fps 60.3 / jank 0% / bootMs 602 / tabMeMs 55 / sendMs 60 / 0 报错（首次测 fps 56 有波动，复测正常）。
- **版本**：versionCode 52 / versionName 3.9.0，UA `XinyuApp/3.9.0`；双包 full `https://aka.doubaocdn.com/s/12FMVrntzE`（sha256 `6aac91bdcf16e20b2ad8775ecf6a320585073e887f146bd2bc78c0c396f2b920`）、lite `https://aka.doubaocdn.com/s/bTUYxRSl1k`（sha256 `9cae6469fdfd39f73d65075deeb9b8f4963407af579421c0fca4c06a359d3c9e`）。

## v3.8.9（OpenCode 地区限制自动兜底 + 测试连接真回话）

- **问题**：部分 OpenCode 免费模型（Muse/Spark、Beam、contributor 系列等）按 IP 地区限制，不对中国大陆开放；获取模型能看到、测试连接也通，但一发消息网关就返回 `This model is not available in your country`。
- **修复（不绕过限制，直接改用能用的模型）**：`public/app.js` 识别地区错误（`ocIsRegionErr`：`not available in your country/region`、`RegionError` 等，兼容 403 平铺与 500 嵌套）→ 记入本机黑名单 `xy_oc_region_blocked_v1` → 自动在候选池（默认 Big Pickle + 已缓存模型）里挑一个能用的重试（优先安全模型，最多 6 个），成功后正常回复并 toast 一句「x 在你所在的地区用不了，已自动换用 y 回复」；下次直接跳过它。
- **全部失败时给中文说明**：告诉用户换模型（推荐 Big Pickle / DeepSeek / GLM / MiMo）或改用自己的 API，不再甩英文报错。
- **模型下拉与状态行**：受限模型灰色划线 + 后缀「· 本地区不可用」，副标题提示「发消息会自动换用别的模型」；重新点选它会给一次机会；AI 私聊头部状态行同步标「（本地区用不了，会自动换）」。
- **「测试连接」现在真的让模型回一句**：OpenCode 分支先查 `/api/info`，再真调一次 `ocGenerateWith` 发「你好，请只回复两个字：可用」；成功显示回话内容，地区受限当场识别并提示换模型，其它错误显示原因。
- **测试**：新增 `.testdata/probe-v389-region.cjs` 12/12（mock opencode 4097：403 平铺 / 500 嵌套 RegionError、测试连接识别、黑名单、下拉标注、状态行、自动换模型+toast、全失败中文说明、0 报错）；`scripts/audit-v36.cjs` 94→95 条；回归 probe-v372-ai 54/54、probe-v381-oc 26/26（单独跑）、e2e-local-archive 19/19；`--release` 100/100。
- **版本**：versionCode 51 / versionName 3.8.9，UA `XinyuApp/3.8.9`；双包 full `https://aka.doubaocdn.com/s/HWdbZQvTHO`（sha256 `72d64fdc80864fb9fff88b13c5d9eef2c5fbf4ab1f2741f637f17d3f32462ae5`）、lite `https://aka.doubaocdn.com/s/FvH0rC4kUF`（sha256 `1837266466b0d63cefab1ae4d24f1b5a50bb5aa772db5f5d9de0fc804f2c55e5`）。

## v3.8.8（AI 好友「小手机」v2：真·角色小手机）

- **重做「小手机」**：`public/app.js` v3.8.7 的静态本机模板整段换成 v3.8.8 角色小手机（`AI_PHONE_APPS` 8 个 app：消息 `sms` / 通话 `call` / 朋友圈 `moments` / 博客 `blog` / 树洞 `tree` / 备忘录 `memo` / 相册 `gallery` / 设置 `settings`；天气改成桌面天气条 `aiph-wstrip` 点进天气页，首页 widget 预览今日朋友圈）
- **内容由 ta 自己的模型写**：新增 `aiPhoneAsk(ai, prompt)`（复用 `aiChatCompletion(ai, messages)`：OpenCode 走本机引擎 `ocGenerate`，自定义 API 走 `aiRawChat`；25s 超时 Promise.race）+ `aiPhonePrompt(ai, d, kind)`（拼「小手机写作规则 + 今天日期 + 世界观城市/地点 + 天气 + 最近 4 条聊天 + 2 条树洞留言 + 4 条记忆」）；朋友圈要 `{items:[{t,emoji,c1,c2,likes,comments}]}`、博客 `{title,body}`、备忘录 `{items}`、树洞 `{text}`、通话 `{lines:[5句]}`；`aiPhoneParseJson` 容错 code fence / 截取花括号；评论和树洞回复走 `aiPhoneReplyText` 返回纯文本
- **断线不白屏**：`aiPhoneEnsure(kind, force)` 当天首次进 app 自动生成一次，失败写 `src:'local'` 本机模板并显示「ta 的模型这会儿没接上（原因），先用本机随记顶上」；`aiPhoneSrcTag` 标「ta 亲笔」/「本机随记」；按天缓存 `d.cache.{moments,blog,memo,tree,call}` 不重复调模型，「↻ 刷新 / 重写」可强制重写
- **能互动**：朋友圈点赞（本地切换 `liked`）、朋友圈/博客留言（我发的留下 + 调模型以 ta 口吻回，`who: ai.name, ai:true`）；树洞塞纸条 `{t,ts,r,ai}` 由模型回；`aiPhoneRemember` 记进 `memory`（≤20）；通话 `aiPhoneStartCall` 生成 5 句后 `aiPhoneCallTick` 每 1700ms 逐句显示（单 setTimeout 链，`aiPhoneStopCallTimer` 清），挂断 `aiPhoneEndCall` 存 `cache.call` + `callLog`（≤6）并立即重渲染
- **消息 app 变真的**：`aiPhoneSendSms` 读 `aiLoadChat` → 追加 user → 同步 `state.aiMessages` + `renderAiMessages()` → 调模型得回复再存 → `aiPhoneRemember` → `aiArchiveTick()`；失败行内 `smsError`；`aiPhone.sending` 显示「ta 正在输入…」；输入框回车可发送（`aiphSmsInput` / `aiphBlogInput` / `aiphMcInputN` 的 keydown 委托）
- **设置页「ta 怎么说话」**：`aiPhoneVoiceLine(ai)` 显示「本机 OpenCode 引擎 · model」或「自定义 API · model」；相册可换一组；清缓存 / 清树洞留言 / 一键打开 AI 面板
- **纯本机**：`xy_ai_phone_v1_<aiId>` 新增 `cache / memory / callLog`，兼容旧数据；零新接口、零 fetch（网络只走 AI 好友已有模型配置）、不读 token；Escape / 安卓返回键先收小手机不连带关 AI 私聊
- **样式**：`public/glass.css` 追加 `.aiph-headbtn/.aiph-wstrip/.aiph-moment*/.aiph-mhead/.aiph-mav/.aiph-mwho/.aiph-src/.aiph-mtext/.aiph-mphoto/.aiph-mfoot/.aiph-mlike/.aiph-mcomment/.aiph-mform/.aiph-input/.aiph-smsform/.aiph-typing/.aiph-err/.aiph-busy*/.aiph-blog*/.aiph-memo*/.aiph-call*` 等（含 `html[data-fx-off]` 降级）；`.aiph-apps` 改 4 列 × 2 行；液态玻璃保留
- **测试**：`scripts/audit-v36.cjs` 93→94 条（小手机段改为 v3.8.8：8 app / aiPhoneEnsure+aiPhonePrompt+aiPhoneReplyText+aiPhoneStartCall+aiPhoneSendSms / 零 fetch 零 token / v2 样式）；新增 `.testdata/probe-v388-phone.cjs` 28 查（本地 mock 模型：朋友圈 ta 亲笔 + 点赞 + 评论 ta 回复 + 刷新 +1 次、博客、备忘录、树洞 + 留言模型回 + 记忆、通话接通计时 + 逐句 + 挂断最近一通、消息真发真回并写进 `xy_ai_chat_`、相册、天气、设置「自定义 API · mock-model」、壁纸、刷新后缓存/评论/壁纸/留言/通话记录仍在且不重复调模型、AI 断线自动退回本机随记、全程零昕屿服务器 API 请求、Escape 只收小手机、0 报错）；旧 `probe-v387-phone.cjs` 已被替代（改名 `.superseded`）
- **验证**：audit 94/94、`--release` 99/99；e2e-newyear 20/20、e2e-local-archive 19/19、e2e-login-restore 5/5；probe-v388-phone 28/28、probe-v381-oc 26/26、probe-v372-ai 54/54、probe-v371-groups 25/25、probe-v37a 19/19、probe-v386 19/19、probe-v387-fw 15/15；perf-after-v388 fps 59.3 / jank 2.1% / bootMs 398 / tabMeMs 52 / sendMs 77 / pageErrors 0
- 版本：versionCode 50 / versionName 3.8.8，UA `XinyuApp/3.8.8`；`public/index.html` 26 处 `3.8.8`；`update.json` 3.8.8 notes 置顶并保留旧版 notes；双包 full `https://aka.doubaocdn.com/s/WZfmPBYUuL`（155,182,569B，sha256 `4f351690…`，sha 文件 `https://aka.doubaocdn.com/s/smaOqE4vqV`）/ lite `https://aka.doubaocdn.com/s/uZIRejMqVq`（26,021,650B，sha256 `109ebc26…`，sha 文件 `https://aka.doubaocdn.com/s/Pia0IMQaaD`）

## v3.8.7（跨年「掌心烟花」+ AI 好友「小手机」）

- **掌心烟花（跨年活动新玩法，纯本机 Canvas）**：`public/newyear.js` 新增 `renderFirework()` 页面 + 引擎（`fwStartStudio` / `fwLaunch` / `fwLaunchText` / `fwBurst` / `fwLoop` / `fwSfx` / `fwTextPoints` / `fwStartShow` / `fwSaveImage`）——点哪炸哪，5 种花型（牡丹 / 爱心 / 五角星 / 笑脸 / 金柳）× 5 套配色（海蓝 / 樱花 / 鎏金 / 极光 / 彩虹）；单指拖动沿途撒星屑、松手炸开；按住 520ms 松手放「超级大烟花」；输入 1~6 个字在本机离屏画布取样成「文字烟花」（不填就用昵称）；「8 秒齐放」；「存成图片」导出 720×900 夜空海报（有原生桥走相册，否则本机下载）；WebAudio 本机音效可开关；放出第一朵解锁新纪念章「烟花设计师」（纪念章 12→13 枚）；切后台自动停 rAF、回前台续上；全程零网络请求；包体 111 KiB（上限调到 120 KiB）
- **AI 好友「小手机」**：`public/index.html` AI 私聊头部新增「📱 小手机」按钮 + `#aiPhoneModal` 弹层；`public/app.js` 新增纯本机模块（`AI_PHONE_KEY = 'xy_ai_phone_v1_'`、`openAiPhone` / `closeAiPhone` / `aiPhoneRender` / `aiPhoneAct` / `aiPhoneWorld` / `aiPhonePhotos` / `aiPhoneWeather` / `aiPhoneInfo`）：桌面（大时钟 + 「ta 此刻」在世界观地点干嘛 + 今日通知）、短信（读最近 8 条本机 AI 聊天）、树洞（每天一段按人设/世界观生成的树洞 + 你塞的纸条和 ta 的回应，最多存 30 条）、相册（按 ai.id+seed 生成 4 张 emoji 渐变照片，可「换一组」）、天气（按世界观关键字映射城市：江湖城 / 灵气山 / 梧桐校区 / 海风岛 / 未名小城 + 温度 / 风力 / 湿度 + ta 的一句话）、设置（4 套壁纸：海风蓝 / 蜜桃粉 / 极夜黑 / 极光紫；一键打开 AI 面板）；桌面图标带角标（短信条数 / 树洞今日小红点）；空状态有引导；全部存本机 `localStorage`，零新接口、不联网、不消耗 AI 额度；Escape / 安卓返回键先收小手机（不连带关 AI 私聊）；`openAiChat` 切换 AI 时自动收小手机
- **测试**：`scripts/audit-v36.cjs` 89→93 条（+4 条小手机：入口 + 弹层骨架 / 5 应用 4 壁纸本机存储 / 不联网不读 token / 样式）；新增 `.testdata/probe-v387-phone.cjs` 18 查（头部按钮不挤爆、桌面 5 应用 2 角标、尺寸在 390×844 屏内、短信、树洞 + 留言回应 + 小红点消失、相册换组、天气按世界观、壁纸切换 + 刷新后仍在、打开 AI 面板、小白条回桌面、「去聊天」收小手机、零网络请求、0 页面报错）；`.testdata/probe-v387-fw.cjs` 15 查；`scripts/e2e-newyear.cjs` 改为 13 入口 / 13 徽章 + firework 分支，20/20；e2e-newyear 跨零点检查前等 1.8s 让登录后首屏后台补齐（loadDefaultData / SSE resync）跑完再计数，避免启动流量被误判
- **验证**：audit 93/93、`--release` 98/98；e2e-newyear 20/20、e2e-local-archive 19/19、e2e-login-restore 5/5；probe-v381-oc 26/26、probe-v372-ai 54/54、probe-v371-groups 25/25、probe-v37a 19/19、probe-v386 19/19；perf-after-v387 fps 59.5 / p95 16.8ms / bootMs 330
- 版本：versionCode 49 / versionName 3.8.7，UA `XinyuApp/3.8.7`；`public/index.html` 25 处 `3.8.7`；`update.json` 3.8.7 notes 置顶并保留旧版 notes；双包 full `https://aka.doubaocdn.com/s/18GRGVFXHS`（sha256 `21cea5fb…`）/ lite `https://aka.doubaocdn.com/s/BGhx5bAkiL`（sha256 `ed3c2235…`）

## v3.8.6（失败重试 / 图片缩放 / 跨零点刷新 / 快捷短语 / 对比度）

- **私聊 / 群聊发送失败「重试」**：`deliverDmMessage` / `deliverGroupMessage` 先把消息留在对话里（`.is-pending` 半透明 → 失败变 `.is-failed` 虚线 + 时间位显示「未发送」+ 下方「发送失败 · 重试」按钮 `[data-dm-retry]` / `[data-grp-retry]`），点重试原样重发；成功后再替换成服务器消息。零新接口（复用原 `/api/dm/:id/messages`、`/api/groups/:id/messages`）。
- **图片查看器双指缩放**：`initViewerSwipe()` 重写——双指捏合 1~4 倍（以两指中点锚定）、放大后单指拖动看图（限位不拖飞）、双击放大 2.5 倍 / 再双击复原、放大时左右滑不误切图；切图 / 重新打开自动归位（`window.xyViewerResetZoom`）。`glass.css`：`.viewer-body{touch-action:none}` 防止手势被页面滚动抢走。
- **跨零点自动刷新**：`checkDayRollover()`（本机 60s 定时，页面不可见 / 未登录时直接跳过，零接口）跨过 00:00 后自动重绘频道消息、私聊、群聊、AI 私聊和会话列表，把「今天」变「昨天」。
- **快捷短语**：＋ 面板新增 ⚡ 快捷短语（`#quickMask` 底部弹层，`attach-grid` 改 5 列），默认 3 条常用语一键填进输入框，可加 / 删（最多 8 条，一条 60 字），存本机 `localStorage` 的 `xy_quick_phrases_v1`，不占服务器。
- **对比度抽查（F7）**：浅色/蜜桃主题次要文字原来只有 3.5~3.8:1（低于小字 4.5:1 AA），`glass.css` 令牌加深：mist `--ink-3 #8398AE→#5F748C`、`--sub-ink rgba(60,86,114,.74)→rgba(50,80,108,.86)`；peach `--ink-2 #8B6671→#84596A`、`--ink-3 #B79AA4→#856071`、`--sub-ink rgba(110,72,88,.76)→rgba(96,56,72,.86)`；深色主题已 ≥5.3:1 未动。液态玻璃、背景模糊全部保留。
- **抽查结论（无需改代码）**：F8 输入框 @ 列表——`AndroidManifest.xml` 已是 `windowSoftInputMode="adjustResize"`，键盘弹起 WebView 整体缩高，`.mention-pop` 贴 `.composer` 上方（`bottom:calc(100% + 6px)`、`max-height:min(44dvh,260px)`），不会被键盘挡住；S1 XSS——全站渲染走 `el()` 的 `textContent`，唯一 `innerHTML`（房间密码弹窗 `LHPromptPassword`）对 `title`/`desc` 做了 `&lt;`/`&quot;` 转义，无 `eval`/`new Function`/`srcdoc`；S2 SSE 重连——`openEventStream` 为指数退避 0.8s→1.6s→3.2s→6.4s→12.8s→15s 封顶 + 随机抖动，45s 无数据看门狗主动断开重连。
- **测试**：`scripts/audit-v36.cjs` 79→85 条；新增 `.testdata/probe-v386.cjs`（19 查：跨零点、快捷短语 6 项、查看器缩放 5 项、私聊/群聊失败重试 4 项、0 页面报错）；全量回归 probe-v381-oc / v372-ai / v371-groups / v37a、e2e-newyear / login-restore / local-archive、perf-mobile。
- 版本：versionCode 48 / versionName 3.8.6，UA `XinyuApp/3.8.6`；`public/index.html` 25 处 `3.8.6`；`update.json` 3.8.6 notes 置顶并保留旧版 notes。

## v3.8.5（海风跨年季提前开场）

- **跨年活动提前开放**：`public/newyear.js` 的 `DEFAULTS.startAt` 从 `2026-12-31T00:00:00+08:00` 改成 `2026-12-30T00:00:00+08:00`（`endAt` 仍是 `2027-01-03T23:59:59+08:00`，`peakAt`/零点烟花仍是 `2026-12-31T23:55` / `2027-01-01T00:00` 不变）；12-30 当天打开软件就显示顶部 🎆 入口 + 侧栏「海风跨年季」入口，并第一时间自动弹一次邀请卡。
- **邀请文案改成「提前开场」**：`#nyInviteTitle`「海风跨年季提前开场」、`#nyInviteText`「活动已经提前开场啦！12月31日 23:55 来海岛倒数……」（`showInvite()` 里同步改）；未开放时的 toast 改成「海风跨年季暂未开放」。纯本机模块，零新接口/零新定时任务/不写服务器数据库。
- **测试更新**：`scripts/e2e-newyear.cjs` 第 1 段改用模拟时间 12-29 20:00 验「未开始不显示入口」，新增 1b 段模拟 12-30 22:00 验「提前开场：入口显示 + 自动弹邀请 + 文案」（共 20 条）；`scripts/audit-v36.cjs` 新增「跨年活动提前开场（12-30 00:00 起可进）」（79 条，`--release` 84 条）。
- 版本：versionCode 47 / versionName 3.8.5，UA `XinyuApp/3.8.5`；`public/index.html` 25 处 `3.8.5`；`update.json` 3.8.5 notes 置顶并保留 v3.8.4 / v3.8.3 / v3.8.2 notes。
- 验证：audit 79/79、`--release` 84/84；e2e-newyear 20/20、e2e-local-archive 19/19、e2e-login-restore 5/5；probe-v381-oc 26/26、probe-v372-ai 54/54、probe-v371-groups 25/25、probe-v37a 19/19；perf-after-v385 fps 59.8 / p95 16.8ms / jank 2.1% / 0 pageErrors；双包构建 exit=0（full / lite 均 versionCode 47、3.8.5、签名一致）。

## v3.8.4（群聊 / 频道多个 AI 被同时 @ 时串行排队回复）

- `public/app.js` 新增 `aiReplyChain` + `aiEnqueueReply(fn)`：`aiTriggerInGroup` / `aiTriggerInRoom` 里原本 `mentions.forEach(...)` 同时发多条生成请求，改成 `aiEnqueueReply(() => aiReplyIntoGroup(...))` / `aiEnqueueReply(() => aiReplyIntoRoom(...))` 排队串行；失败仍由原来的 catch toast 说明原因。纯前端零接口，不加重服务器。
- 版本：versionCode 46 / versionName 3.8.4，UA `XinyuApp/3.8.4`；`scripts/audit-v36.cjs` 78 条（新增：多 AI @ 串行排队），`--release` 83 条全过；`probe-v381-oc` 26/26、`probe-v372-ai` 54/54、`probe-v371-groups` 25/25、`probe-v37a` 19/19；e2e 19/19、18/18、5/5；perf 见 `dist/v3.8.4-test-evidence/perf-after-v384.json`。

## v3.8.3（内置 OpenCode 体验补完：面板字段置灰 / 私聊失败快捷按钮 / 引擎启动自检）

- **AI 面板按类型置灰字段**：类型选「OpenCode」时，「接口地址」和「API Key」两个输入框自动置灰（不用填）并显示提示条「用的是手机本地的 OpenCode 引擎（免费模型），下面不用填；想用自己的 API 把类型改成自定义 API」；切回「自定义 API」自动恢复可填 + 标签换成「OpenAI 兼容」。实现：`public/app.js` 新增 `aiSyncKindFields()`（`openAiPanel` 与 `#aiFormKind` change 里调用），`public/index.html` 加 `#aiOcHint` / `#aiBaseLabel` / `#aiKeyLabel` / `#aiFieldBase` / `#aiFieldKey`，`public/glass.css` 加 `.ai-oc-hint` / `.grp-field.is-disabled`。
- **AI 私聊头部更清楚**：头部改成两行（名字在上、当前模型/状态在下并做省略号），`#btnAiPanel` 换成「⚙ 面板」+ `.ai-panel-btn` 高亮描边（深色模式也配了色）。CSS：`.msg-chat-head .dm-peer { flex-direction:column; ... }`、`.ai-panel-btn`。
- **发送失败可点按钮**：失败气泡下面新增 `.ai-fail-acts`：OpenCode 类型的失败带「去启动引擎」（关私聊 → 打开「我的」→ 滚到 OpenCode 引擎卡片）和「打开面板」；自定义 API 失败带「打开面板」。`renderAiMessages` 按 `m.failed` 渲染，`#aiMessages` 委托点击 `data-ai-fail-act`；失败记录里多存 `failKind` / `failMsg`。
- **引擎启动后自动自检**：`ocRender` 看到「已安装且运行中」且本轮还没自检时后台跑 `ocSelfCheckRun()`（`GET /api/info` 拿版本，没有模型缓存时再 `GET /api/model`），结果写进引擎卡片状态行：「引擎 v2.7.0 · 9 个模型可用 · 自检 21:xx」；引擎停掉后清空，下次启动重新自检。零新接口（都是本机 127.0.0.1）。
- **版本 / 测试**：versionCode 45 / versionName 3.8.3，UA `XinyuApp/3.8.3`；`scripts/audit-v36.cjs` 77 条（新增 4 条：字段置灰+提示条；失败气泡按钮；引擎自检；头部两行+面板按钮），`--release` 80 条全过；`probe-v381-oc` 26/26（新增：OpenCode 置灰/切回自定义恢复、自检显示版本+模型数、失败气泡「去启动引擎/打开面板」可点）、`probe-v372-ai` 54/54（新增：自定义类型字段可填）；`probe-v371-groups` 25/25、`probe-v37a` 19/19；e2e 19/19、18/18、5/5；perf 见 `dist/v3.8.3-test-evidence/`。服务器只改 `VERSION`，零新接口/零新定时任务/零新 saveDb；网页版/轻量版仍默认没有 OpenCode。

## v3.8.2（修复内置引擎真机联网 EAI_AGAIN + 模型下拉适配 UI + 获取模型秒开）

- **真机问题 1：内置 OpenCode 引擎报 `getaddrinfo EAI_AGAIN opencode.ai`**。根因：内置引擎是 musl 静态程序，musl 的 DNS 解析要读 `/etc/resolv.conf`，安卓系统没有这个文件（安卓用自己的 netd 解析），所以引擎自己解析不了任何域名。修法：新增 `android/app/src/main/java/com/liaohuier/app/LocalForwardProxy.java`——一个只在 `127.0.0.1` 随机端口监听的纯 Java 本机转发代理（`ServerSocket(0)`，`CONNECT host:port` 用 `InetAddress.getAllByName`（安卓自己的 DNS）解析后建隧道双向转发；明文 `http://` 请求也支持改写请求行转发；坏域名回 502）。`OpenCodeEngineBridge.doStart()` 启动引擎前 `ensureProxy()`，把 `HTTPS_PROXY / https_proxy / HTTP_PROXY / http_proxy = http://127.0.0.1:<端口>`（`NO_PROXY=localhost,127.0.0.1`）写进子进程环境；Opencode 2.7.0（Bun）的 fetch 会走这个代理（qemu 实测代理日志收到 `CONNECT opencode.ai:443`、`CONNECT models.opencode.ai:443`，生成请求能拿到 opencode.ai 的 429 限额响应 = 隧道和 TLS 都通）。流量全部从手机直接去 OpenCode 官方，**不经过昕屿服务器**。
- **真机问题 2：「获取模型」没适配 UI、还十分卡**。
  - UI：`<input list="aiModelList"><datalist>` 换成自己的悬浮下拉 `#aiModelMenu`（`glass.css` 里 `.ai-model-field / .ai-model-menu / .ai-model-item / .ai-model-name / .ai-model-sub / .ai-model-hint`，跟弹窗同一套纸张/玻璃风 + 深色模式）；每一项显示 **模型名字 + ID + 上下文大小**（如 `Big Pickle · 上下文 200K`），选中项带 ✓；点输入框展开、输入时按名字/ID 过滤、点一项就填上并收起、点外面收起；下方 `#aiModelHint` 显示当前选中模型的说明。**下拉是 `position:absolute` 悬浮在输入框下方**（不挤动版面——之前在文档流里一展开就把手指下的按钮顶走，手机上抬手会误触/秒关）。
  - 卡顿：① `ocFetchModels()` 现在会把模型列表（id/name/ctx）缓存到 `localStorage['xy_oc_models_v1']`，再有缓存时打开面板/点输入框**直接秒开（0 次网络请求）**；② 引擎「运行中」后 `ocWarmModels()` 在后台悄悄预热一次模型列表（`ocPollStart` / `__xyOcEvent` 都会触发，带并发保护）；③ 点「获取模型」时若已有缓存先显示缓存再刷新，`/api/model` 超时从 12s 压到 6s、重试一次 3s、再退回 `/api/model/default` 2.5s；④ 请求期间按钮禁用并显示「获取中…」，连点不会重复打请求；⑤ 「测试连接」只走 `GET /api/info`（几百毫秒，显示「连接成功 · 本机 OpenCode v2.7.0 在运行（N ms）」），不再顺带拉模型。
  - 体验：内置版新建 OpenCode 类型 AI 时模型名默认填好 `opencode/big-pickle`，不点获取模型也能直接聊；`aiNormModel()` 统一把 `/api/model` 返回的 `{providerID,id,modelID,name,limit.context}` 归一成 `{id,name,ctx}`（修了二次归一化丢 ctx 的 bug）。
- **版本 / 构建 / 测试**：versionCode 44 / versionName 3.8.2，UA `XinyuApp/3.8.2`；`scripts/audit-v36.cjs` 73 条（新增：不再用原生 datalist + 自有下拉；模型缓存 key；`LocalForwardProxy` + `HTTPS_PROXY` 接入），`--release` 78 条全过；新探针 `.testdata/probe-v381-oc.cjs` 20/20（mock opencode 2.7.0 `/api` + 模拟 builtin 桥：默认模型填好、测试连接不弹下拉、获取模型后自有下拉 2 项带名字/上下文、点选填值+提示+收起、再点输入框秒开 0 请求、重开面板走缓存 0 `/api/model` 请求、私有 prompt 带人设+历史、rate_limit 中文提示、启动失败显示退出码）；回归 `probe-v372-ai` 53/53、`probe-v371-groups` 25/25、`probe-v37a` 19/19；e2e 19/19、18/18、5/5；perf v3.8.2：fps 61.2、p95 16.7ms、bootMs 1373、loadOlderMs 338、0 页面报错。服务器只改 `VERSION`，零新接口/零新定时任务/零新 saveDb。
- **诚实说明**：`LocalForwardProxy` 的代理逻辑已在桌面 JDK 17 实测通过（`curl -x` 走 HTTPS CONNECT 到 opencode.ai / models.opencode.ai 均 200、明文 http 200、坏域名 502），并让 qemu 里的真实 opencode 2.7.0 通过它成功拉取 9 个模型并打通推理请求（沙箱 IP 已限额所以返回 429，属正常）；但「安卓真机上 Java 代理 + 引擎一起跑」仍需真机确认。
- **线上地址**：full `https://aka.doubaocdn.com/s/onRcnt4bVF`（155,150,985 bytes，sha256 `5dc2c1e0c28606dc913245f4c4d1613b2dacb247499052c59466abe21cf35b5f`）、lite `https://aka.doubaocdn.com/s/qTawj7UTvX`（25,990,066 bytes，sha256 `5cb176ee610d5d846f41cf752830f7137a35e603a1d3be979b35e1476ff85230`）。

## v3.8.1（双版本包：轻量版 + 内置 OpenCode 版；网站版默认没有 OpenCode）

- **两个 APK**：`dist/xinyu-v3.8.1-lite-official-1.0.apk`（轻量版，约 26MB，和 v3.8.0 一样不含 OpenCode）与 `dist/xinyu-v3.8.1-full-official-1.0.apk`（内置 OpenCode 版，约 155MB）。`android/app/build.gradle` 加了 `flavorDimensions "engine"` + `productFlavors { lite, full }`，versionCode 43 / versionName 3.8.1；`AndroidManifest.xml` 加 `android:extractNativeLibs="true"`，`packaging { jniLibs { useLegacyPackaging = true; keepDebugSymbols += "**/liboc*.so" } }` 防止 AGP 把 263MB 的引擎 strip 坏。
- **内置引擎怎么塞进 APK**：`android/app/src/full/jniLibs/arm64-v8a/` 放 4 个改过 NEEDED 名的 `lib*.so`（AGP 只打包 `lib*.so`）：`libocopencode.so`（OpenCode 2.7.0 的 aarch64-musl ELF，263,527,528B）、`libocld.so`（musl 1.2.5 的 `ld-musl-aarch64.so.1`，723,408B）、`libocstdcxx.so`（libstdc++ 6）、`libocgcc.so`（libgcc_s 1）；依赖链在 ELF dynstr 里等长改名成 `liboc*`，互相闭合。`lite` flavor 没有这个目录 → APK 里 0 个 `liboc*`。
- **`MainActivity.java`**：只有 `nativeLibraryDir/libocopencode.so` 存在时才 `addJavascriptInterface(new OpenCodeEngineBridge(...), "XinyuOpencode")` → 轻量版和网站版一样完全没有 `XinyuOpencode` 对象。
- **`OpenCodeEngineBridge.java`（重写）**：内置模式下 `ProcessBuilder(libocld.so, libocopencode.so, "serve","--port","4097","--hostname","127.0.0.1","--cors","null")`，env 带 `LD_LIBRARY_PATH=nativeLibraryDir`、`OPENCODE_SERVER_PASSWORD`（本机随机口令常量）、`HOME/XDG_*` 指到 `files/opencode/home`、`TMPDIR=cacheDir`；异步线程跑，`start()` 立刻返回并进入 `phase="starting"`，子进程输出进环形缓冲，最多 15 秒轮询 `GET http://127.0.0.1:4097/api/info`（HTTP Basic `opencode:<口令>`）；失败会把**退出码 + 子进程最后输出**原样放进 `message` 显示在卡片；`snapshot()` 新增 `builtin`、`output` 字段；内置版 `remove()` 只提示「内置引擎随 App 一起安装，不用单独卸载」。非内置（无 full 库）仍保留 v3.8.0 的下载解压逻辑兜底。
- **`public/app.js`**：`ocBridge()` 为空（网站版 / lite 版）时 `ocRender` 直接把 `#ocCard` 整个隐藏（不再显示「仅安卓」）；`index.html` 给 `#ocCard` 加了 `hidden`。内置版 AI 走 OpenCode 2.7.0 的真实本机 API：`ocApiFetch`（Basic `opencode:<口令>`，AbortController 超时中文报错）、测试连接 = `GET /api/info`（显示「连接成功 · 本机 OpenCode v2.7.0」并顺手拉模型）、获取模型 = `GET /api/model`（空则 fallback `/api/model/default`）、聊天 = `POST /api/experimental/generate/text`（`ocPromptFromMessages` 把角色设定/世界观/上下文/历史对话/最新用户消息拼成一个 prompt；默认模型 `opencode/big-pickle` 时不传 `model` 让引擎用默认免费模型；`429 rate_limit` 转中文「免费模型这会儿用量到上限了」）。新建 AI 面板：有内置桥默认 `OpenCode` 类型，否则默认 `自定义 API` 且 OpenCode 选项 hidden+disabled。`checkUpdate` 按 `!!ocBridge()` 选 `apkUrlFull` 或 `apkUrlLite`（显示对应大小），网站版沿用 `apkUrl`。
- **服务器零新负担**：`server.js` 只改 `VERSION = '3.8.1'`，零新接口、零新定时任务、零新 `saveDb`。`update.json` 新增 `apkUrlFull / apkUrlLite / sizeTextFull / sizeTextLite`，`apkUrl` 指向 full（3.8.0 及更早的老版本用户点更新默认拿到内置版）。
- **测试**：`node scripts/audit-v36.cjs` 70/70、`--release` 75/75；新探针 `.testdata/probe-v381-oc.cjs` 16/16（本机 mock 的 opencode /api 服务器 + 模拟 builtin 桥：卡片状态机、测试连接、获取模型、generate/text、prompt 带人设+历史、rate_limit 中文提示、启动失败显示退出码）；回归 `probe-v372-ai` 53/53、`probe-v371-groups` 25/25、`probe-v37a` 19/19；e2e 19/19、18/18、5/5；`perf-mobile` v3.8.1：fps 59.3、bootMs 1735、pageErrors 0。
- **线上地址**：full `https://aka.doubaocdn.com/s/SVVUmWyHnP`、lite `https://aka.doubaocdn.com/s/mHzXr1z33C`（sha256 见 `dist/*.sha256`）。
- **诚实说明（未真机验证的点）**：内置版在真机上能否直接由 musl loader 启动 ET_EXEC 的 OpenCode 引擎，沙箱里只能用 qemu 模拟（qemu 不尊重 ET_EXEC 的 mmap 地址提示，直接 loader 加载会报 `Not a valid dynamic program`；真安卓内核会尊重 hint）；Bun 编译的二进制在 Android 上是否触发被 seccomp 拦的系统调用也未知。若真机仍失败，卡片会显示「引擎启动失败（退出码 N）：<输出>」，此时可先用自定义 API 或轻量版，等拿到真机输出后再改方案。

## v3.8.0（正式版 1.0 · 消息中心完整版：群聊 + AI 好友 + 本机 OpenCode 引擎）

- **群聊（消息中心里，和私聊放一起）**：`＋ 新建群聊`（只能拉好友，每人最多 **5 个群聊**、创建 **3 个频道**）；群内可发消息（SSE 实时到、未读角标、会话时间）、群主可拉人 / 移出成员 / 解散，普通成员可退出；服务端 `db.groups` / `db.groupMsgs`，接口 `GET/POST /api/groups`、`/api/groups/:id/{messages,members,kick,leave,disband}`。
- **AI 好友（消息中心 → AI 好友区）**：`＋ 新建 AI 好友`（每人最多 **10 个**）；类型①`OpenCode`（用手机本地引擎跑免费模型，默认 `opencode/hy4-flash-free`，地址 `http://127.0.0.1:4097/v1`）②`custom` 自定义 OpenAI 兼容 API（地址 + Key + 模型名，面板里有「获取模型」「测试连接」）。
- **人设 / 世界观**：每个 AI 好友可写性格人设与世界观（内置武侠 / 修仙 / 校园 / 温柔陪伴 4 个文游模板），聊天时自动拼进 system 提示；上下文默认跟模型窗口走，也可自定义 **8192 ~ 104857600**（≈100m）。
- **AI 私聊**：消息中心整窗打开（和好友私聊、群聊统一整窗，不弹半窗、不自动弹键盘），有日期分隔线与每条时间；聊天记录与 API Key **只存本机 localStorage**（`xy_ai_cfg_*` / `xy_ai_chat_*`），服务器只存身份 / 人设 / 谁能@ 权限，**一个字都不存 AI 私聊内容**；每 12 小时一次把记录悄悄归档到本机 `xy_ai_arch_*`（用户无察觉，当前记录照常保留）。
- **谁能 @ 它**：主人可设 所有人 / 仅指定好友（勾选清单）/ 谁都不能；主人还可「停用」（拉黑，只有自己能用）；管理员可在全站封禁 AI（`POST /api/admin/ai-friends/:id/ban`，走 `requireAdmin` 两步验证会话）。
- **群聊 / 频道里的 AI**：群主可把自己的 AI 拉进群（每群最多 3 个），频道里任何人都能把自己的 AI 拉进频道（每频道最多 3 个）；发消息时 `@它的名字` 就由 **AI 主人的手机本地** 生成回复并回帖（`POST /api/groups/:id/ai-messages`、`POST /api/rooms/:id/ai-messages`，AI 消息带 `ai:true` 标记，所有成员实时看到）。AI 回复不会再触发 AI，避免自问自答死循环。
- **我的 → OpenCode 引擎（只装手机本地）**：安卓端新增 `OpenCodeEngineBridge.java`（JS 桥 `XinyuOpencode`），点「安装到手机本地」会从 npmmirror 下载 `@opencode/cli-linux-arm64-musl`（约 270MB）解压到 App 私有目录并尝试 `serve --port 4097`；**诚实说明**：Android 10+ 默认禁止 App 执行下载到私有目录的可执行文件，能否启动取决于机型/系统，启动失败会在卡片上原样显示原因，此时可改用「自定义 API」；网页版只显示「仅安卓 App 内可安装」。本轮仅用模拟桥在 Playwright 里验证了界面状态机，**未在真机验证启动**。
- **安全 / 不加重服务器**：AI 私聊计算与存储全在用户手机；服务端零新增定时任务，saveDb 新增 18 处（群聊 7 + AI 好友/群聊频道 AI 11）；CSP `connect-src` 放开 `https: http:` 以允许用户自填 OpenAI 兼容接口（仅用户本机浏览器发请求，不经过昕屿服务器）。
- 审计 70 条、release 模式 73 条全过；探针 `.testdata/probe-v372-ai.cjs`（本地 mock OpenAI 接口）53/53、`.testdata/probe-v372-oc.cjs` 8/8、`.testdata/probe-v371-groups.cjs` 25/25、`.testdata/probe-v37a.cjs` 19/19；e2e-local-archive 19/19、e2e-newyear 18/18、e2e-login-restore 5/5；perf-mobile：fps 59 / p95 16.8ms / 卡顿帧 2.1% / 0 pageErrors。

## v3.7.0（正式版 1.0 纪念版 · 消息中心版）

- **消息中心**：侧栏新增「消息 MESSAGES」入口（`#btnMessagesSide`，带未读角标 `#msgSideBadge`）；手机底栏原来第 3 个「好友」tab 换成「消息」（液态玻璃导航 `liquid-dock.js` 的 tab 列表同步从 `friends` 改成 `messages`，纸飞机图标）；新增整窗视图 `#messagesView`：左边会话列表 `#msgListPane`（好友私聊会话，标题「消息 / 私聊」+「好友管理」按钮），点某个会话后在主区域整窗打开 `#msgChatPane`（顶部「‹ 返回 + 好友头像/名字/在线状态」，中间消息区，底部输入框），**不再弹半截的 `#dmPanel` 浮层窗口**。
- **时间显示**：会话列表每行右侧显示最后一条消息的时间（当天 `HH:MM`，更早 `M/D`，`fmtMsgStamp`）；私聊消息区按天插入日期分隔线（`.day-sep.dm-day-sep`），每条消息下方带 `HH:MM` 时间；频道/群聊原本就有时间+日期分隔线保持不变。
- **交互细节**：进消息中心默认显示会话列表；安卓返回键（`xyHandleBack`）在私聊对话中先回到列表；离开消息视图会自动重置私聊状态，回到底部「消息」tab 总是干净的列表；进私聊**不自动聚焦输入框**（手机不弹键盘）；好友页保留申请/管理卡片并加「去消息中心 →」按钮（`#btnGoMessages`）；SSE 新私聊消息只在消息视图对话打开时实时追加，否则只更新未读角标。
- 审计脚本新增 1 条检查（共 68 条）；探针 `.testdata/probe-v37a.cjs`（390×844 手机触摸视口 + 桌面 1280 视口）19 项全过、0 pageErrors；audit 68/68、audit:release 71/71、e2e 19/19 + 5/5 + 18/18 全绿。
- 纯前端改动，未新增任何服务器接口或定时任务；液态玻璃导航原样保留（只把它的「好友」tab 换成「消息」）。

## v3.6.7（正式版 1.0 纪念版 · 长按菜单版）

- **手机长按消息菜单（F4）**：手指按住任意一条文字/语音消息约 500ms，从屏幕底部弹出大字菜单（`.msg-sheet-mask` / `.msg-sheet`）：**复制文字 / 引用这条消息 / 收藏这条消息 / 撤回（自己 2 分钟内的）/ 删除（自己的或管理员）**，按钮 48px 高、单手好点，深浅色都有配色；点空白遮罩、「取消」或按 Esc 关闭。
- **复用原有逻辑、零新接口**：菜单项直接复用每条消息原有的行内操作按钮（`ensureMsgActions` 先懒建再挑可用的，点菜单项等于点对应按钮：撤回/删除仍走应用内确认弹窗，收藏仍调原接口）。没有文字的消息不显示「复制文字」；别人的消息不显示「撤回 / 删除」；已撤回、发送中的消息不弹菜单。
- **不打断原有手势**：短按气泡仍是展开行内小按钮；长按图片/视频仍是存相册；按住后手指滑动超过 10px 取消长按；长按松手后浏览器补发的 click 在 450ms 内被吞掉，不会刚弹就关或误点菜单项；电脑端右键消息也弹同一个菜单（系统右键菜单被拦掉）。复制用 `navigator.clipboard`，不可用时自动退回 `textarea + execCommand('copy')`。
- 审计脚本新增 1 条检查（共 67 条）；探针 `.testdata/probe-f4.cjs`（CDP 真实触摸长按）验证：长按别人消息 → 菜单只有 复制/引用/收藏 → 复制后剪贴板=原文 → 引用后回复栏出现 → 收藏/取消收藏 → 自己消息有 撤回/删除 且确认后真的撤回/删除 → 取消/遮罩/Esc 关闭 → 短按仍出 6 个行内按钮 → 滑动取消不弹 → 右键也弹菜单且系统菜单被拦 → 0 报错。

## v3.6.6（正式版 1.0 纪念版 · 草稿不丢版）

- **草稿按频道分开记（F3）**：每个频道在本机 `localStorage` 单独存一份没发完的草稿（`xy_draft_<频道id>`）。切频道时立刻保存；退到后台（`visibilitychange` 隐藏）和关页面（`pagehide` / `beforeunload`）也会兜底保存，不再怕打完字 300ms 内就切走丢草稿。
- **进频道不等消息加载先恢复**：`selectRoom` 里确定频道后马上 `loadRoomDraft()` 填回输入框（原来要等消息接口返回才恢复），并弹一条「已恢复上次没发完的草稿」提示；如果用户已经开始打字则不会覆盖。
- **频道列表「草稿」小标**：有草稿的频道在手机频道条 / 桌面侧栏都有一个小「草稿」标签（`.draft-mark`），草稿发出去或删掉后小标自动消失（频道列表签名带 `draftRoomSig()`，只有草稿有无变化时才重建）。
- 纯本机、零新接口、零服务器负担；只打空格不算草稿。
- 审计脚本新增 1 条检查（共 66 条）；探针 `.testdata/probe-f3.cjs` 验证：切频道立刻存草稿 + 小标出现 → 不打等防抖直接退后台也保存 → 切回旧频道 40ms 内输入框已恢复且有提示 → 清空后草稿与小标消失 → 正常发消息后无残留 → 切到另一频道恢复它的草稿 → 不等防抖触发 pagehide 也存下 → 刷新页面后最后频道草稿自动恢复 → 只打空格不存 → 0 报错。

## v3.6.5（正式版 1.0 纪念版 · 最近表情版）

- 表情/贴纸面板顶部新增「最近使用」区域：点过的表情/贴纸按最近使用排序，最多 12 个，纯本机 localStorage（`xy_recent_pop`），零新接口。

## v3.6.4（正式版 1.0 纪念版 · 未读分割线版）

- **新增「上次看到这里」未读分割线（F1）**：每个房间在本机 `localStorage` 记一个已读点（`xy_read_<房间id>` = 最后一条看过的消息 id/ts/seq）。再进这个房间时，会在第一条新消息前面插一条「上次看到这里」细线（`.read-divider`，深色模式有单独配色）；往下滚过去（离开视口）或停在最新消息处就自动淡出移除；自己发消息也会收起。
- **纯本机、零服务器负担**：已读点在离开房间 / 切到别的页面 / 退后台 / 关页面 / 在底部看到新消息 / 自己发消息时更新，只写 `localStorage`，不发任何请求、不改服务器数据；不进房间消息 DOM 的 `.msg` 统计也不影响按需操作栏（`read-divider` 是普通 div，不参与 `.msg` 查询）。
- 兼容细节：向上翻更早消息（`prependOlderMessages`）遇到分割线会自动跳过它找日期线，不会出现两条日期分隔；已读点不存在（新设备/新用户）时不显示分割线。
- 审计脚本新增 1 条检查（共 64 条）；探针 `.testdata/probe-f1.cjs` 验证：首次进房无分割线 → 离开视图记已读点 → 别人发 5 条新消息 → 再进房分割线正好在第一条新消息前且可见 → 滚到底淡出移除 → 无新消息再进不出线 → 已读点很旧时分割线在视口外不误消、滚上去看到再滚下来才消失。

## v3.6.3（正式版 1.0 纪念版 · 流畅度加速版）

- **手机端消息操作栏按需创建**（P9）：聊天消息不再提前给每条消息建 7 个操作按钮 + 表情回应条，点开气泡时才由 `ensureMsgActions()` 现建（横屏/平板跨过 860px 自动补齐，桌面悬停菜单不变）。手机视口 240 条消息实测页面节点 **5877 → 3473（-41%）**，滚动 59.8fps、卡顿帧 1%。
- **翻历史消息只插新一页**（P2）：`loadOlderMessages()` 不再整屏重建，改成 `prependOlderMessages()` 只插新一批 80 条 + 保持滚动位置（顺序校验不过自动回退全量重绘）；4 倍降速实测翻页 1268ms → 290~400ms。
- **切 tab 不再重建频道列表**（P7）：房间列表签名只含内容，切 tab 只切 `.is-active` 高亮；手机频道条签名去掉 `last.ts`，来新消息不再重排频道条。
- **键盘弹出不重画液态玻璃导航**（P10）：安卓键盘弹出（adjustResize）只改视口高度，加载 `liquid-dock.js` 时把它挂的 resize 回调截下来，只有窗口宽度/像素比真变了（转屏、分屏）才转给它重画；需要时用 `pulseDockResize()` 强制一次。4 倍降速实测两次视口变化的长任务 **2603ms → 347ms**（与关掉液态玻璃时的 343ms 持平），玻璃外观与特效完全不变。
- **「我的」页本地统计缓存**（P1：`archiveStatsCache`，6 处写入点自动失效）、**图片补 `decoding="async"`**（P5：回忆墙 / 查看器 / 头像等）、**空闲定时器不再空写 DOM**（P8：输入中提示 / 游戏倒计时 / 听歌房进度条，内容没变不写）、**滚动/触摸监听 passive 复核**（P6）。
- 审计脚本新增 8 条检查（55 → 63 条）；`perf-mobile.cjs` 新增 `domNodes` 对比。
- 零服务器负担：没有新增接口、没有新增定时任务、没有新增数据库写入。

## v3.6.2（正式版 1.0 纪念版 · 流畅度收尾版）

- **排查结论**：用手机视口 + 4 倍 CPU 降速做了「底部导航 5 个 tab 来回切、打开搜索 / 表情 / 成员 / 侧边菜单 / 我的弹窗、切换频道」逐项探针（`probe-flows` / `probe-profile-tabs` / `probe-redraw`）。剩余耗时几乎全在液态玻璃的重绘（顶层 canvas 采页面背景做折射）——这是特效本身，按要求保留不动；其它交互都在 1 帧内完成。
- **切 tab 少做无用功**：液态玻璃导航接管后，原来的 `#mobileTabs` 已经是 `display:none`，但 `setDockIndex()` 还在里面改滑块位移、放 4 颗小水珠、反复读 `offsetWidth` 强制回流。现在检测到玻璃接管（`dockGlassActive()`）就只同步 `is-active` 给玻璃导航，其余全跳过；经典导航模式下行为不变。
- **切回经典导航时补位**：`applyGlassNav(false)` 会立刻把滑块位置同步到当前 tab，不会出现「刚关掉液态玻璃，滑块还停在旧位置」。
- 其余优化项（把 5 个附属模块脚本/CSS 延后加载）实测对启动没帮助（boot 664/660ms 对 568~657ms），放弃不做，避免无谓的大改。
- 审计脚本新增 1 条检查（共 55 条）。

## v3.6.1（正式版 1.0 纪念版 · 流畅度修复版）

- **更新后不再掉登录**：安卓端新增原生登录令牌备份（`NativeAuthBridge` + `XinyuNativeAuth` JS 桥，存进 SharedPreferences）。个别手机装完新版会清掉 WebView 的 localStorage，现在 App 一启动发现本地令牌没了，会自动从原生那份恢复，不用重新输密码；退出登录 / 令牌失效时两边一起清掉。
- **液态玻璃导航延后加载**：485KB 的 `liquid-dock.js` 不再和启动抢主线程，改成进主页、画完第一帧之后才加载；登录页完全不加载它。外观原样保留。
- **切后台回来不再整条重画液态玻璃**：回前台时用来暂停动画的 `is-resuming` 从 `<html>` class 改成 `data-resuming` 属性（液态玻璃脚本监听 html class，一变就重画整条导航）；跨年活动的 `xy-ny-*` 三个 html class 也同样改成 data 属性。实测回前台首帧 430ms → 约 10ms（4 倍 CPU 降速、手机视口）。
- **启动更快**：同样 4 倍 CPU 降速实测，进主页可交互 1326ms → 约 570~660ms；启动期长任务从 6 个 / 最长 1920ms → 1~2 个 / 最长约 120ms。
- **小修**：更新卡片上的技术版本号自动跟随 `APP_VERSION`；答题里的版本号写法改成 3.6.x；`README`、审计脚本同步 3.6.1。
- **零服务器负担**：没有新增接口、没有新增定时任务、没有新增数据库写入（审计里有对应检查）。
- 新增测试：`scripts/e2e-login-restore.cjs`（5 项，模拟"本地存储被清→自动恢复登录"）；`scripts/perf-mobile.cjs`（手机视口 + CPU 降速流畅度测量，优化前后对比数据在 `dist/v3.6.1-test-evidence/perf-compare.json`）。

## v3.6.0 正式版 1.0 纪念版（海风跨年季）

- **海风跨年季**：12 月 31 日 20:00 至 1 月 3 日开放，进软件第一时间自动弹跨年邀请。12 月 31 日 23:55 起可自愿进入海岛倒数；零点本地烟花 + 2027 字样，零点前后 90 秒静默窗口内不发任何业务请求、不写服务器数据库。
- **海岛游园会（全部本机运行、零新增接口）**：接烟花、玻璃解压、翻牌、答题、灯塔节拍、双人默契、愿望时间胶囊、新年灵感签、12 枚纪念章、隐藏海报、本机年度报告、房间邀请卡、系统日历提醒、本地新年歌曲。断网也能玩；数据按账号存在本机，换账号互不影响。
- **本机聊天记录长期可见**：云端只留 48 小时，超期自动归档到本机（IndexedDB / 安卓本机存储），之后在手机或电脑上仍可翻看历史记录（占用本机空间、不占云端）；支持导出 / 导入备份。
- **手机端优化**：继续保留完整液态玻璃，优化房间 / 成员重绘与后台恢复；视频气泡不提前加载，省流量和带宽；修复「我的」点击穿透退出登录并增加应用内退出确认。
- **版本更新提醒**：进入软件第一时间提示新版本，下载新版 APK。

## v3.4.0 新增功能（9 项特色玩法 + 跟手优化）

- **岛屿大厅地图**：聊天页右上角小岛图标或侧栏「岛屿大厅」打开；中央大厅大岛 + 技术/分享/摸鱼/房主自建房间岛 + 语音厅/一起听/漂流瓶/游戏厅功能岛。岛上实时显示房间在线人数和当前所在位置，点小岛直接进入正常聊天画面；默认启动仍直接进聊天，不强制弹地图。房间岛太多时自动向下排布并支持滚动。
- **情绪潮汐**：聊天页顶部匿名投一票今日心情（晴 / 多云 / 小雨 / 风暴），每人每日一票可改票；下方潮汐比例条实时同步，SSE 广播全站情绪分布。
- **海风提问卡**：每个房间每天一道问题，提交回答后揭晓本房间所有回答与昵称；同一人同一天只能答一次，仅回答后可见他人答案。
- **悄悄话纸条**：在他人消息下点「纸条」，写一句只给对方看的话；不存聊天记录，仅通过 SSE 推给在线目标，60 秒后自动销毁，带倒计时弹层。
- **时光邮筒**：侧栏「时光邮筒」给未来的自己或好友写信，可选 1 / 7 / 30 / 365 天后寄达；未到期信件封存打码，到期自动解锁并写入通知中心。
- **夜航灯塔**：每晚 23:00–05:00 随机配对两位在线岛民匿名互道一次晚安，24 小时后随当日数据清空；白天自动隐藏（测试可用 `NIGHT_FORCE=1` 强制开启）。
- **一起听 DJ 轮值**：一起听房间新增 DJ 队列，成员可排队当 DJ 并选 1–3 首，当前 DJ 播完自动换下一位；房主仍可切歌，离开房间自动退出队列。
- **房间回忆墙**：在消息下点「回忆」把瞬间收藏进当前房间回忆墙（最多 30 条，支持图片），房主 / 管理员 / 收藏人可移除，SSE 实时同步数量与列表。
- **海面音景混音器**：聊天页右上角音量图标打开，纯本地 Web Audio 合成海浪 / 小雨 / 篝火 / 咖啡馆四种环境音，可调总音量；开启后会作为房间音景广播给房间成员，成员可看到标签并自行听听。
- **跟手与流畅优化**：岛屿浮动、按下反馈只动画 `transform` / `opacity`；地图节点只更新人数文本，不随 presence 重建；在线人数 5 秒合并广播且只有变化才推送；新弹层与输入控件避免重排；支持 `prefers-reduced-motion` 关闭浮动；SSE 增量更新顶部卡片与回忆墙。

## v3.3.0 新增功能

- **应用内检查更新**：侧栏「检查更新」或资料页更新卡片会读取 `/update.json`，发现新版本弹出应用内提示，确认后打开系统浏览器下载新版 APK。
- **语音厅管理增强**：房主可编辑房间公告、移交房主、同意举手者上麦、禁麦 / 解除禁麦；成员可举手排麦、发送氛围表情飘屏；支持「分享房间（和密码）」一键复制房间号和密码；所有管理动作写入后台操作记录。
- **图片体验升级**：一条消息最多发送 9 张图片，自动排成九宫格；大图查看器支持左右按钮 / 滑动 / 滚轮切换、显示 1/3 序号、长按或点按钮保存；上传显示进度条，失败可重试。
- **消息上拉分页 + 置顶**：聊天记录按 `before` 游标分页加载更早消息（滚到顶部自动加载，保留滚动位置）；管理员或房间创建者可置顶 / 取消置顶一条消息，顶部置顶条实时同步。
- **安卓保存图片 / 视频到相册**：原生桥新增 `saveMediaBase64`，按 API 29+ MediaStore 写入 `Pictures/Xinyu` / `Movies/Xinyu`，低版本兼容外部存储权限。
- **好友增强**：好友备注、在线 / 最近在线时间、黑名单（拉黑后自动解除好友关系并阻止私聊与好友申请）、举报用户；未读消息同步显示在页面标题。
- **积分任务升级**：签到日历扩展为最近 14 天，任务显示进度条，积分商城新增「守夜人」「深海回声」称号。
- **房间互动**：语音厅氛围表情飘屏，房主可通过按钮移交房主，密码房一键分享房间号与密码。
- **安卓系统通知**：新增前台服务 `ForegroundNotifyService` 每 45 秒轮询通知中心，被 @、好友申请、漂流瓶回信等弹系统通知，点击回到 App；Android 13+ 启动时申请通知权限。
- **弱网与缓存**：文字消息乐观发出，失败气泡可点击「重试」；图片上传失败保留预览可重试；每个房间的输入草稿离线保存在本地，切房或重开自动恢复。
- **管理后台加强**：新增「举报与记录」页签（举报处理队列：待处理 / 已处理 / 已驳回，显示房间禁言 / 踢人 / 封禁记录）、全站设置新增敏感词过滤（自动替换为 `*`，覆盖大厅、私聊、漂流瓶、语音厅与一起听）。
- **装扮中心**：新增「薄荷奶绿」主题、头像框「星云光环 / 极光边框」、气泡「海浪 / 星光」以及「进场特效」（波纹 / 星光 / 爱心）。

## v3.2.1 修复安卓语音

- 修复安卓 App 里语音厅上麦提示 `Could not start audio source`、聊天语音 / 漂流瓶语音提示“麦克风没有授权或不可用”的问题：补充 `MODIFY_AUDIO_SETTINGS` 权限，启动时先申请麦克风权限再创建页面，并在 App 内新增原生 `MediaRecorder` 录音兜底，聊天语音与漂流瓶语音直接走系统录音；语音厅连麦增加简化约束重试与中文错误提示。

## v3.2.0 新增功能

- **消息撤回**：自己发出的消息 2 分钟内可撤回，撤回后所有人看到「消息已撤回」占位，不再显示原文、媒体和回应；多人房间同样实时同步。
- **@ 提醒**：输入 `@` 自动弹出在线与最近发言人候选，支持键盘上下选择；被 @ 的消息在聊天里高亮并带「@你」标记，同时写入通知中心，点通知可直接跳到对应房间和消息。
- **消息搜索与收藏**：搜索弹窗升级为「当前频道 / 全部频道 / 我的收藏」三栏；全部频道由服务器检索历史消息，点击结果自动跳转并高亮原消息；任意消息可收藏，收藏夹按账号保存（最多 100 条，支持关键词筛选与取消收藏），原消息撤回后收藏内容也同步脱敏。
- **深色模式**：新增「浅色 / 深色 / 跟随系统」三档外观，侧栏一键循环切换；深色风格覆盖聊天、弹窗、输入区、搜索、通知和底部导航，并同步手机状态栏配色。
- **图片发送增强**：聊天输入框支持直接粘贴剪贴板截图（Ctrl / ⌘ + V），也可以把图片或视频拖进聊天窗口发送，拖入时有整窗提示。
- **SSE 自动重连增强**：断线后按指数退避重连（最长 15 秒）并带随机抖动，45 秒收不到心跳自动重连；手机切回前台、网络恢复时立即重连并补拉最新消息。
- **移动端适配**：搜索与收藏、弹窗、@ 候选、消息操作按钮针对小屏重排并放大触控区域，输入区适配底部安全区，返回顶部高亮动画适配移动端。

## v3.1.0 新增功能

- **聊天气泡回应**：每条消息可点「😊」选择 👍 😂 ❤️ 🔥 😮 🎉，再点一次取消；回应实时同步给同房间所有人，同款表情高亮显示。
- **语音 / 图片漂流瓶**：漂流瓶除了文字，还能放进一张图片或一段最长 60 秒的语音；海岸广场卡片与详情都会直接显示图片或语音播放器，文字可留空并带 300 字草稿预览。
- **幸运积分转盘**：积分中心新增 8 格转盘，每次 20 积分，必得积分、双倍积分卡、连续签到保护卡或称号「海风听众」；重复称号自动折算积分，道具和称号直接进背包。
- **自定义壁纸与主题商店**：主题装扮页可上传自己的图片当整站壁纸，压缩后跟随账号同步，换设备也生效，可随时一键清除恢复主题背景。
- **骰子 / 转盘 / 真心话大冒险**：游戏厅大厅和房间内都能玩，支持自定义选项；房间内结果会实时广播给所有在房玩家，并显示房间内的系统提示。
- **密码房 / 私密房**：游戏房、语音厅、一起听创建时可设置 4–12 位房间密码；列表显示「🔒 密码房」，加入需输入密码（应用内弹窗，兼容安卓 WebView），输错不会进入房间。
- **夜间静音模式**：一键开启后停止本地电台播放、隐藏所有弹窗提示，并记住开关状态，适合睡前或上课时安静挂着。
- **漂流瓶回信提醒**：自己的瓶子被捞到、被点赞、收到回复时都会写进通知中心。
- **系统通知中心**：侧栏 / 顶栏铃铛带未读角标，统一收集好友申请与通过、组队邀请、漂流瓶互动等通知，支持单条点击跳转、全部标为已读和一键清空。

## v3.0.0 新增功能

- **游戏厅**：五子棋（13/15/19 路）、斗地主、谁是卧底、你画我猜；支持房主自定义房间规则，好友组队邀请，房间内 WebRTC 连麦。
- **语音消息**：聊天中按住说话、上滑取消、最长 60 秒自动发送；播放时波形显示进度。
- **漂流瓶 2.0**：心情标签、到期时间、海岸广场与共鸣点赞。
- **好友私聊**：好友之间一对一聊天、未读数提醒，并可直接邀请好友组队进游戏房。
- **一起听**：同步音乐房，房主控制播放，支持点歌、队列、房间聊天和表情。
- **积分中心**：每日签到（连续签到奖励）、每日任务、积分商城与称号佩戴。
- **主题与装扮**：4 套主题、头像框、聊天气泡，购买后全端同步。
- **语音厅**：开房上麦聊天，8 个麦位、最多 12 人一起连麦。

线上入口：<https://xiaoxinovo.cc.cd>（主站）、<https://xinyu.pc.ci>（短站）。

## 线上地址

| 入口 | 地址 |
|---|---|
| 网页聊天室 | <https://xinyu.up.railway.app/> |
| 聊天室备用入口 | <https://xinyu.up.railway.app/love> |
| 后台管理 | <https://xinyu.up.railway.app/admin> |
| 健康检查 | <https://xinyu.up.railway.app/api/health> |

- 服务器上的第一个注册账号会自动成为管理员（`firstAdmin: true`）。
- 也可以用环境变量 `ADMIN_USERNAME` / `ADMIN_PASSWORD` 在空数据库首次启动时自动创建管理员。
- 后端零第三方依赖，**不用 `npm install`**；Node 18+ 即可运行。
- 生产数据保存在 Railway Volume（`DATA_DIR=/app/data`）里的 `db.json`。

## 本机跑起来

```bash
node server.js
# 或 npm start
```

默认监听 <http://localhost:3000>：

- `http://localhost:3000/` —— 聊天客户端（登录 / 注册）
- `http://localhost:3000/love` —— 同一个聊天室
- `http://localhost:3000/admin` —— 后台管理（仅管理员账号可进入）
- `http://localhost:3000/api/health` —— 健康检查，v3.2.0 返回 `{"ok":true,"at":...}`

环境变量：

| 变量 | 默认值 | 意思 |
|---|---|---|
| `PORT` | `3000` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `DATA_DIR` | `./data` | `db.json` 保存目录 |
| `ADMIN_USERNAME` | 空 | 可选：空库启动时自动创建的管理员用户名 |
| `ADMIN_PASSWORD` | 空 | 可选：空库启动时自动创建的管理员密码（至少 8 位，含字母和数字） |

## 账号与权限规则

- 用户名 2–20 位中文、字母、数字或下划线；密码至少 8 位且同时包含字母和数字，常见弱密码会被拒绝；昵称最多 16 字。
- 登录后请求头带 `Authorization: Bearer <token>`；SSE 也只用 `Authorization` 头（fetch 流式读取），token 不会出现在网址或访问日志里。
- **封禁**：账号不能登录，已登录会话立即失效并实时踢下线（`403 code:BANNED`）。
- **禁言**：仍可登录和浏览，但不能发消息、新建房间或发送输入状态（`403 code:MUTED`）。
- **全站只读**：普通用户不能发消息 / 新建房间，管理员不受影响。
- 管理员不能封禁 / 禁言 / 删除自己或其他管理员；要处理管理员账号，需先取消其管理员身份；系统始终至少保留一个管理员。
- 封禁 / 禁言支持 10 分钟、1 小时、1 天、7 天、30 天、永久或自定义分钟数，并可填写原因展示给用户。
- 敏感操作都会写入「操作日志」（最多保留 2000 条）。

## 接口一览（v2）

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/`、`/love` | 聊天客户端页面 |
| GET | `/admin` | 后台管理页面 |
| GET | `/api/health` | 健康检查（只返回版本号和时间，不泄露用户/消息数量） |
| POST | `/api/auth/register` | 注册 `{username,nickname,password}`；第一个用户自动成为管理员 |
| POST | `/api/auth/login` | 登录 `{username,password}` |
| POST | `/api/auth/logout` | 退出登录（撤销当前会话） |
| GET | `/api/auth/me` | 当前登录用户 + 全站设置 |
| POST / PATCH | `/api/auth/profile`、`/api/me` | 修改昵称 `{nickname}` |
| POST | `/api/auth/password` | 修改密码 `{oldPassword,newPassword}` |
| GET | `/api/bootstrap` | 一次拉取：当前用户 + 设置 + 房间 + 在线成员 |
| GET | `/api/events`（需 `Authorization` 头） | SSE 实时事件：`presence` / `message` / `message:delete` / `room` / `room:update` / `room:delete` / `room:purged` / `typing` / `me:update` / `settings` / `toast` / `banned` / `kicked` |
| GET / POST | `/api/rooms` | 房间列表 / 新建房间 `{name,topic}`（需登录，受禁言 / 只读限制） |
| GET / POST | `/api/rooms/:id/messages` | 某房间最近消息 / 发消息 `{text,replyToId}` |
| DELETE | `/api/messages/:id` | 删除自己的消息（管理员可用 `/api/admin/messages/:id` 删除任意消息） |
| POST | `/api/typing` | 正在输入 `{roomId,typing}` |
| GET | `/api/bottles/mine` | 我扔出的漂流瓶与回复 |
| GET | `/api/bottles/pick?exclude=` | 随机捡一个别人的漂流瓶 |
| POST | `/api/bottles` | 扔漂流瓶 `{text}`（最多 300 字、每人最多 20 个、受禁言 / 只读限制） |
| POST | `/api/bottles/:id/replies` | 回复漂流瓶 `{text}`（最多 200 字、每瓶最多 60 条、每人最多 8 条） |
| DELETE | `/api/bottles/:id` | 删除自己的漂流瓶（管理员可删任意） |
| GET | `/api/friends` | 好友、收到的申请、发出的申请 |
| POST | `/api/friends/request` | 加好友 `{userId}`（对方已申请则直接成为好友） |
| POST | `/api/friends/respond` | 同意 / 拒绝申请 `{requestId,accept}` |
| DELETE | `/api/friends/:userId` | 解除好友 |
| 全部 | `/api/admin/*` | 后台管理 API（需管理员 token）：概览、用户、封禁 / 禁言、角色、强制下线、重置密码、删除账号、消息、房间、设置、日志 |

限制：消息最多 2000 字、昵称 16 字、房间名 20 字、房间话题 40 字、请求体 64KB、每房间最多保留 5000 条、每房间最多 60 个；发消息按用户限流；登录每 IP 每 10 分钟 30 次、同一用户名输错 8 次锁 15 分钟；注册每 IP 每小时 5 个；全站 API 每 IP 每分钟 600 次；每账号最多 10 个登录态、5 条 SSE 连接。

## 哪些东西放在前端，哪些必须留服务器（v2.3）

原则：**能离线算、不共享、丢了不严重的东西放前端；账号、内容、关系、权限必须留服务器。**

| 放在前端（不占服务器） | 留在服务器（重要数据） |
|---|---|
| 两套主题与换肤选择（`localStorage: xy_theme`） | 账号、密码哈希、登录会话、改密与封禁 |
| 音乐播放器：6 首曲目由 Web Audio 在浏览器实时合成，无音频文件、无音频流量；歌词、收藏、音量、播放模式本地保存 | 聊天消息、房间、在线状态、SSE 推送 |
| 表情 / 贴纸 / 颜文字、输入框草稿、自动增高 | 漂流瓶正文与回复、好友关系与申请（需要跨设备同步） |
| 当前频道已加载消息的搜索、过滤、高亮（纯前端，不发搜索请求） | 管理员账号、后台管理、封禁 / 禁言 / 只读、审计日志 |
| 消息 DOM 只追加 + 最多 300 条、滚动用 `requestAnimationFrame` 节流、只更新变化的进度条 | 全站公告、注册开关、管理员操作审计 |

## 安全加固（v2.2.0 · 账号信息与管理员权限防窃取）

在 v2.1 基础上，重点防止账号信息和后台管理员权限被盗：

- **网页会话改 HttpOnly Cookie**：`Set-Cookie: __Host-lh_sid=...; Path=/; HttpOnly; SameSite=Strict; Secure`（生产环境）。JS 读不到会话 token，XSS 也偷不走；网页端登录不再在 JSON 里返回 token，也不再写 `localStorage`。
- **双层防 CSRF**：Cookie 写请求同时校验 `SameSite=Strict`、可信 `Origin` 和自定义头 `X-Requested-With: liaohuier-web`；跨站表单、陌生 Origin 请求一律拒绝。
- **安卓 APK 保留 Bearer**：`file://` 页面仍使用 `Authorization: Bearer` + 64 位随机 token（数据库只存 sha256）；不影响安装包使用。
- **管理员敏感操作二次确认**：改管理员身份、新建管理员、重置密码、删除账号、强制其他管理员下线，要求管理员近 10 分钟内输入过密码，否则返回 `REAUTH_REQUIRED`；后台自动弹密码框确认后重试。密码错误有独立限流。
- **管理员会话更短**：管理员最多 7 天、2 小时无操作自动过期、最多同时 5 个会话；普通用户最多 30 天、14 天无操作过期、最多 10 个会话。权限变更后立即撤销对方全部旧会话。
- **改密轮换会话**：改密后撤销所有其他设备，并为当前设备换发全新 token/Cookie，旧 token 立即失效。
- **防首管理员抢注**：生产环境空库时，注册接口不再自动把第一个注册者设为管理员；必须先通过 `ADMIN_USERNAME` / `ADMIN_PASSWORD` 环境变量初始化，或提供 `ALLOW_FIRST_ADMIN=1` / `ADMIN_SETUP_KEY`。本地开发模式仍可自动初始化方便测试。
- **密码哈希升级**：新密码使用 `scrypt` N=32768, r=8, p=1（`s2$`），旧 `s1$` 登录成功后自动升级；密码不能包含用户名或昵称。
- **数据最小化**：普通用户接口不再返回 `lastIp`；聊天消息接口不再暴露账号 `username`（仅保留展示昵称，后台审计仍可见）；公开在线列表不泄露额外账号字段。
- **安全响应头加强**：API 加 `CSP default-src 'none'; frame-ancestors 'none'`、COOP/CORP、`X-XSS-Protection: 0`；HTML 加 `worker-src 'none'`；所有 API 响应 `Cache-Control: no-store`。
- **旧版本会话清理**：数据库版本升到 v3，升级时清空旧 v2 的登录会话，强制重新登录。

## 安全加固（v2.1.0）

参考 OWASP Node.js Security Cheat Sheet 与 Express Security Best Practices，在零依赖前提下自己实现：

- **安全响应头**：严格 CSP（`script-src 'self'`、`frame-ancestors 'none'`）、`X-Frame-Options: DENY`、`nosniff`、`Referrer-Policy: no-referrer`、HSTS、`Permissions-Policy`、COOP；静态资源只允许已知扩展名并拦截隐藏文件 / 路径穿越。
- **CORS 白名单**：从 `Access-Control-Allow-Origin: *` 改为只回显自家域名、`null`/`file://`（安卓 WebView）和本机调试地址；陌生来源一律 403。
- **防暴力破解**：登录按 IP 限流 + 同一用户名失败 8 次锁定 15 分钟；不存在的用户名也跑一次 scrypt 避免时间差泄露；注册按 IP 限流；全站 API 兜底限流。
- **真实 IP**：从 `X-Forwarded-For` 右侧取第一个公网地址，伪造最左侧 IP 无法绕过限流。
- **密码与会话**：密码至少 8 位且包含字母和数字，拒绝常见弱密码；每账号最多 10 个登录态（超出踢最早）、5 条 SSE 连接；改密不能与旧密码相同并踢掉其他设备。
- **SSE 鉴权**：不再接受 `?token=`，前端改为 `fetch` 流式读取并带 `Authorization` 头。
- **输入 / 请求**：仅接受 `application/json`（顺带防 CSRF）；请求体超限 413；清除控制字符 / 双向文本控制符；数据文件与目录权限收紧为 600 / 700；500 错误不再回显内部信息。
- **安卓壳**：关闭 WebView 调试与 file URL 跨域访问，外部跳转只允许 http/https，页面内嵌 CSP。

## 安卓 APK

- 安装包：`dist/xinyu-v2.4.0.apk`（约 247 KB，minSdk 24 / Android 7.0+，targetSdk 34）。
- 应用内加载 `assets/www/index.html`，`assets/www/config.js` 把 `window.LH_API_BASE` 指向 `https://xinyu.up.railway.app`。
- 安卓 WebView 内仍用 `localStorage` 保存 Bearer token（`file://` 环境无法用同源 Cookie）；网页版已改为 HttpOnly Cookie，不再把 token 放 `localStorage`。聊天消息、账号、后台管理都在 Railway 服务器上。
- 点个人资料里的「管理后台」会用系统浏览器打开线上 `/admin`。
- v2.3 安卓包内置新前端（昕屿双主题 + 漂流瓶 + 好友 + 本地音乐），但需要线上后端同步升级到 v2.3.0 后才能使用新增接口。
- v2.3.1 手机端专项：底部四栏导航（聊天/漂流瓶/好友/我的）、频道横滑切换、底部迷你播放器与全屏电台抽屉、个人资料/在线成员底部弹层、触屏常显消息操作、浅色状态栏与导航栏、安卓返回键先关弹层/回到聊天。
- v2.4.0 娱乐包：内置 50 首原创本地合成曲（32 首伤感向 + 深夜/治愈/轻快），支持分类、搜索、收藏；支持从手机导入本地音频（只在手机内存播放、不上传服务器）；新增双人同屏五子棋（底部“游戏”Tab / 桌面侧栏入口，自动判胜、悔棋、记比分、清空比分），纯本地不连服务器。

重新打包：

```bash
bash android/sync-assets.sh
cd android
JAVA_HOME=/home/user/tools/jdk17 ANDROID_HOME=/home/user/tools/sdk \
  /home/user/tools/gradle-8.7/bin/gradle --offline --no-daemon assembleDebug
# 产物：android/app/build/outputs/apk/debug/app-debug.apk
```

## 开发自测脚本

`design/` 里保留了旧版设计稿与巡检脚本；v2 本地接口 / SSE / UI 测试脚本在开发时放在 `/tmp`，未随项目提交。测试脚本会写入测试账号与消息，**不要对正式服务运行**。