# 聊会儿 · 官方镜像（只有 1 个 Node 进程，没有 npm 依赖）
FROM node:20-alpine

WORKDIR /app

# 只拷运行需要的三个东西：清单、后端、前端
COPY package.json ./
COPY server.js ./
COPY public ./public

# 数据目录（聊天记录 db.json 存在这里）
# 注意：Render / ClawCloud Run 的免费档挂载磁盘有限制，不挂载时容器重建会清空记录
ENV PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/app/data \
    NODE_ENV=production
RUN mkdir -p /app/data
# 注意：Railway 不允许 Dockerfile 里写 VOLUME，持久盘要在 Railway 面板里单独挂 Railway Volume

EXPOSE 3000

# 容器自己检查是否活着（alpine 自带 wget）
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1

CMD ["node", "--disable-proto=throw", "server.js"]
