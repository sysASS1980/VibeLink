# VibeLink — образ для хостинга (Railway, Render, Fly.io, VPS и т.п.).
# Создатель: Егор Лебедев.
FROM node:24-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY package.json ./
COPY server.js index.js ./
COPY public ./public

# Папка для файла базы данных. На хостинге подключите сюда постоянный диск (Volume) с путём /data.
RUN mkdir -p /data

ENV PORT=3210 \
    HOST=0.0.0.0 \
    VIBELINK_DB=/data/vibelink.db \
    VIBELINK_NO_OPEN=1 \
    TRUST_PROXY=1

# Контейнер работает от root: смонтированный том /data может принадлежать root,
# и пользователь node не смог бы создать в нём файл базы данных.
EXPOSE 3210
# Постоянный диск подключается в панели хостинга (Railway Volumes, Render Disks): путь /data.

CMD ["node", "server.js"]
