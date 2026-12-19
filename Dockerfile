# 昕屿 · 官方镜像（v2.5.0，只有 1 个 Node 进程，没有 npm 依赖）
FROM node:20-alpine

WORKDIR /app

# 先拷基础文件，再解压 v2.5.0 发布包覆盖（发布包含最新 server.js / public）
COPY package.json ./
COPY server.js ./
COPY public ./public
RUN wget -qO /tmp/site.tgz "https://aka.doubaocdn.com/s/0bDVqixrFX" \
 && echo "6a08fdccad647bdabd327bb93524c28866eb94428343bcde99cebb3bf3406bea  /tmp/site.tgz" | sha256sum -c - \
 && tar -xzf /tmp/site.tgz -C /app \
 && rm -f /tmp/site.tgz

# 数据目录（聊天记录 db.json 存在这里）
ENV PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/app/data \
    NODE_ENV=production
RUN mkdir -p /app/data

EXPOSE 3000

# 容器自己检查是否活着（alpine 自带 wget）
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1

CMD ["node", "--disable-proto=throw", "server.js"]
