FROM node:24-bookworm-slim

WORKDIR /app

COPY server.mjs package.json README.md ./
COPY public ./public

RUN mkdir -p /app/data && chown -R node:node /app
USER node

ENV NODE_ENV=production
ENV DAYMARK_HOST=0.0.0.0
ENV PORT=3000

VOLUME ["/app/data"]
EXPOSE 3000

CMD ["node", "server.mjs"]
