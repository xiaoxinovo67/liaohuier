# 聊会儿 · 账号制液态玻璃聊天室（v2.0.0）

液态玻璃 UI 聊天室 + 零依赖 Node 后端 + SSE 实时推送。
v2 在原来的匿名聊天室升级为 **账号登录 + 服务器后台管理 + 安卓客户端**：

- **聊天客户端（网页 / 安卓软件内）**：登录 / 注册、改昵称、改密码、退出登录；多房间、实时在线成员、「正在输入」、引用回复、搜索、表情、公告横幅、禁言 / 全站只读提示；管理员可从个人资料里进入后台。
- **服务器后端（Railway）**：账号、会话、消息、房间、设置、审计日志全部存在服务器；密码使用 `scrypt` 加盐哈希，会话 token 只存 `sha256`。
- **后台管理 `/admin`**：概览、用户管理（封禁 / 解封、禁言 / 解禁、设 / 取消管理员、强制下线、重置密码、新建账号、删除账号）、消息管理（全站检索 / 删除任意消息）、房间管理（新建 / 编辑 / 清空 / 删除）、公告与设置（公告、开放注册、全站只读）、操作日志。
- **安卓 APK**：把聊天前端 UI 打进安装包，接口指向线上后端；点「管理后台」会跳到系统浏览器打开网页后台。

```
liaohuier/
├── server.js                  # 后端 v2：静态文件 + 账号 / 聊天 / 管理 API + SSE + JSON 存储（零依赖）
├── public/
│   ├── index.html             # 聊天客户端（登录 / 注册 + 聊天 UI）
│   ├── app.js                 # 登录态、聊天、SSE、资料弹层、禁言 / 只读状态
│   ├── styles.css             # 液态玻璃 / 极光样式
│   ├── glass.js               # 液态玻璃引擎
│   ├── config.js              # window.LH_API_BASE（网页版为空字符串，安卓包内为 Railway 地址）
│   ├── admin.html             # 服务器后台管理页面
│   ├── admin.css
│   ├── admin.js
│   └── favicon.svg
├── android/                   # 安卓 WebView 壳工程（Java + Gradle 8.7 + AGP 8.6.1，无第三方依赖）
│   ├── sync-assets.sh         # 把 public/ 聊天前端同步到 assets/www 并写入线上地址
│   └── app/src/main/assets/www/
├── dist/
│   └── liaohuier-v2.0.0.apk   # 可直接安装的安卓安装包（debug 签名）
├── Dockerfile                 # Railway 容器部署
├── package.json
└── data/                      # 本地运行时生成的 db.json（已 gitignore）
```

## 线上地址

| 入口 | 地址 |
|---|---|
| 网页聊天室 | <https://liaohuier-production.up.railway.app/> |
| 聊天室备用入口 | <https://liaohuier-production.up.railway.app/love> |
| 后台管理 | <https://liaohuier-production.up.railway.app/admin> |
| 健康检查 | <https://liaohuier-production.up.railway.app/api/health> |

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
- `http://localhost:3000/api/health` —— 健康检查，v2 返回 `{"ok":true,"version":"2.0.0",...}`

环境变量：

| 变量 | 默认值 | 意思 |
|---|---|---|
| `PORT` | `3000` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `DATA_DIR` | `./data` | `db.json` 保存目录 |
| `ADMIN_USERNAME` | 空 | 可选：空库启动时自动创建的管理员用户名 |
| `ADMIN_PASSWORD` | 空 | 可选：空库启动时自动创建的管理员密码（至少 6 位） |

## 账号与权限规则

- 用户名 2–20 位中文、字母、数字或下划线；密码至少 6 位；昵称最多 16 字。
- 登录后请求头带 `Authorization: Bearer <token>`；SSE 用 `?token=<token>`。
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
| GET | `/api/health` | 健康检查（含版本号、用户数、房间数、消息数、在线数） |
| POST | `/api/auth/register` | 注册 `{username,nickname,password}`；第一个用户自动成为管理员 |
| POST | `/api/auth/login` | 登录 `{username,password}` |
| POST | `/api/auth/logout` | 退出登录（撤销当前会话） |
| GET | `/api/auth/me` | 当前登录用户 + 全站设置 |
| POST / PATCH | `/api/auth/profile`、`/api/me` | 修改昵称 `{nickname}` |
| POST | `/api/auth/password` | 修改密码 `{oldPassword,newPassword}` |
| GET | `/api/bootstrap` | 一次拉取：当前用户 + 设置 + 房间 + 在线成员 |
| GET | `/api/events?token=` | SSE 实时事件：`presence` / `message` / `message:delete` / `room` / `room:update` / `room:delete` / `room:purged` / `typing` / `me:update` / `settings` / `toast` / `banned` / `kicked` |
| GET / POST | `/api/rooms` | 房间列表 / 新建房间 `{name,topic}`（需登录，受禁言 / 只读限制） |
| GET / POST | `/api/rooms/:id/messages` | 某房间最近消息 / 发消息 `{text,replyToId}` |
| DELETE | `/api/messages/:id` | 删除自己的消息（管理员可用 `/api/admin/messages/:id` 删除任意消息） |
| POST | `/api/typing` | 正在输入 `{roomId,typing}` |
| 全部 | `/api/admin/*` | 后台管理 API（需管理员 token）：概览、用户、封禁 / 禁言、角色、强制下线、重置密码、删除账号、消息、房间、设置、日志 |

限制：消息最多 2000 字、昵称 16 字、房间名 20 字、房间话题 40 字、请求体 64KB、每房间最多保留 5000 条、每房间最多 60 个；发消息按用户限流；登录 / 注册按 IP 限流。

## 安卓 APK

- 安装包：`dist/liaohuier-v2.0.0.apk`（约 230 KB，minSdk 24 / Android 7.0+，targetSdk 34）。
- 应用内加载 `assets/www/index.html`，`assets/www/config.js` 把 `window.LH_API_BASE` 指向 `https://liaohuier-production.up.railway.app`。
- 登录 token 存在 WebView 的 `localStorage`；聊天消息、账号、后台管理都在 Railway 服务器上。
- 点个人资料里的「管理后台」会用系统浏览器打开线上 `/admin`。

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
