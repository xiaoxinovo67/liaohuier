#!/usr/bin/env bash
# 聊会儿 · 一键公网分享（Cloudflare 免费临时隧道）
# 用法： bash scripts/share.sh            → 默认转发 http://localhost:3000
#        PORT=3100 bash scripts/share.sh  → 转发别的端口
# 做的事：如果本机没有 cloudflared 就自动下载一个到 tools/bin/，然后开一条
#         https://xxxx.trycloudflare.com 的公网链接（不用注册、不用绑卡、不用实名）。
# 注意：关掉这个窗口 / 电脑休眠，链接就失效；想长期在线用 README 里的 Render 方案。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN="$ROOT/tools/bin/cloudflared"
PORT="${PORT:-3000}"

if [ "$(uname -s)" = "Darwin" ]; then
  ASSET="cloudflared-darwin-amd64.tgz"
else
  ASSET="cloudflared-linux-amd64"
fi

if [ ! -x "$BIN" ]; then
  echo "[1/2]  downloading cloudflared ($ASSET) ..."
  mkdir -p "$(dirname "$BIN")"
  URL="https://github.com/cloudflare/cloudflared/releases/latest/download/$ASSET"
  if [ "${ASSET##*.}" = "tgz" ]; then
    curl -fsSL "$URL" -o "$ROOT/tools/cf.tgz"
    tar -xzf "$ROOT/tools/cf.tgz" -C "$ROOT/tools" cloudflared
    mv "$ROOT/tools/cloudflared" "$BIN"
    rm -f "$ROOT/tools/cf.tgz"
  else
    curl -fsSL "$URL" -o "$BIN"
  fi
  chmod +x "$BIN"
fi

echo "[2/2]  opening tunnel → http://localhost:$PORT"
echo "       公网链接就在下面输出（找 https://xxxx.trycloudflare.com 那一行），Ctrl+C 结束"
exec "$BIN" tunnel --no-autoupdate --url "http://localhost:$PORT"
