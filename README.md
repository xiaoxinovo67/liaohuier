# 昕屿 XIN ISLE · 聊天室（v3.1.0）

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
│   └── xinyu-v3.1.0.apk       # 可直接安装的安卓安装包（debug 签名）
├── Dockerfile                 # Railway 容器部署
├── package.json
└── data/                      # 本地运行时生成的 db.json（已 gitignore）
```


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
- `http://localhost:3000/api/health` —— 健康检查，v3.1.0 返回 `{"ok":true,"version":"3.1.0","at":...}`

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