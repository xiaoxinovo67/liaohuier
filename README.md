# 聊会儿 · 液态玻璃风公网聊天室

一个打开链接就能聊的网页聊天室：液态玻璃 UI + 零依赖 Node 后端 + SSE 实时推送。
支持多房间、实时「正在输入」、在线成员、引用回复、Ctrl/⌘+K 搜索、表情、改昵称。

```
liaohuier/
├── server.js            # 后端：静态文件 + REST API + SSE 实时推送 + JSON 存储（零依赖）
├── public/              # 前端：页面 / 样式 / 交互 / 液态玻璃引擎
│   ├── index.html
│   ├── app.js
│   ├── styles.css
│   ├── glass.js
│   └── favicon.svg
├── package.json         # npm start = node server.js
├── Dockerfile           # 容器部署用（Render / 其他支持 Docker 的平台）
├── render.yaml          # Render 一键部署蓝图（免费档）
├── scripts/share.sh     # 临时公网链接（Cloudflare 免费隧道，本机临时用）
├── data/                # 聊天记录 db.json（自动生成，已 gitignore）
└── design/              # 设计稿、示例页、截图、测试脚本（不参与部署）
```

## 一、本机跑起来

需要 Node 18 或更高版本，**不用 `npm install`**（没有任何第三方依赖）。

```bash
node server.js
# 或 npm start
```

看到 `聊会儿已启动： http://localhost:3000` 就好了：

- `http://localhost:3000/` —— 聊天室
- `http://localhost:3000/love` —— 同一个聊天室（和 `zhaozhao.fjqwm.cn/love` 一样的“/love 入口”）
- `http://localhost:3000/api/health` —— 健康检查，返回 `{"ok":true,"rooms":4,"messages":0,"online":0,...}`

可用环境变量：

| 变量 | 默认值 | 意思 |
|---|---|---|
| `PORT` | `3000` | 监听端口（云平台一般会自动给） |
| `HOST` | `0.0.0.0` | 监听地址 |
| `DATA_DIR` | `./data` | 聊天记录 `db.json` 存哪儿 |

## 二、免费上线（GitHub 登录，不绑卡，不年付）

### 方案 1：Render 免费档（推荐）

1. 把本文件夹推到你的 GitHub 仓库（比如 `liaohuier`）。
2. 打开 <https://dashboard.render.com>，用 GitHub 登录（不需要信用卡）。
3. 点 **New → Blueprint**，选这个仓库 —— Render 会自动读取 `render.yaml`；
   或者点 **New → Web Service** 选仓库，设置：Runtime `Node`，Build Command 留空（或 `echo ok`），Start Command `node server.js`，Plan 选 **Free**，环境变量 `DATA_DIR=/tmp/liaohuier-data`。
4. 等 1~2 分钟部署完成，右上角会出现链接：`https://<你的服务名>.onrender.com`（可加 `/love`）。

免费档要知道的三件事：

- **15 分钟没人访问会休眠**，下次打开要等约 1 分钟冷启动。有人在线聊天时不会睡。
- **免费档没有持久磁盘**：服务重启/重新部署后，`db.json` 里的聊天记录会清空。
- 每月 750 实例小时、5GB 流量；在免费额度内不会扣费，也**不需要绑卡**。

### 方案 2：本机临时公网链接（Cloudflare 免费隧道）

适合临时给朋友看：本机先 `node server.js`，另开一个终端：

```bash
bash scripts/share.sh        # 默认转发 localhost:3000；换端口：PORT=3100 bash scripts/share.sh
```

脚本会自动下载 cloudflared，然后输出一个 `https://xxxx.trycloudflare.com` 链接。
不用注册、不用绑卡；**关掉终端链接就失效**。

## 三、接口一览

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/`、`/love` | 聊天室页面 |
| GET | `/api/health` | 健康检查 |
| GET | `/api/bootstrap?clientId=` | 一次性拉取：房间 + 成员 + 我的昵称 |
| POST | `/api/me` | 起名 / 改昵称 `{clientId,name}` |
| GET | `/api/events?clientId=&name=` | SSE 实时事件：`presence` / `message` / `message:delete` / `room` / `typing` |
| GET / POST | `/api/rooms` | 房间列表 / 新建房间 `{clientId,roomName,topic}` |
| GET / POST | `/api/rooms/:id/messages` | 某房间最近 300 条 / 发消息 `{clientId,name,text,replyToId}` |
| DELETE | `/api/messages/:id?clientId=` | 删除自己的消息 |
| POST | `/api/typing` | 正在输入 `{clientId,name,roomId,typing}` |

限制：消息最多 2000 字、昵称 16 字、房间名 20 字、房间话题 40 字、请求体 64KB、每房间最多保留 5000 条、同一人 5 秒内最多 10 条（超出 429）。

## 四、开发自测脚本（design/ 里）

```bash
node design/e2e.mjs      http://127.0.0.1:3000/love   # 页面功能巡检 31 项
node design/e2e-live.mjs http://127.0.0.1:3000        # 双人实时联动 10 项
```

（这两个脚本只做开发验证，会往当前运行的服务里写入测试消息，别对正式服务跑。）