# syntax=docker/dockerfile:1
FROM node:20-alpine

ENV NODE_ENV=production \
    PORT=3000 \
    ACCOUNTS_DIR=/app/data/accounts

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --chown=node:node . .

# All runtime state lives in /app/data (mount a persistent volume there in Coolify).
# The app writes these files next to the code, so link them into the data dir.
RUN mkdir -p /app/data/accounts /app/data/logs \
 && rm -rf logs webhooks.json tracked-payments.json webhook-retries.json \
 && ln -s /app/data/logs logs \
 && ln -s /app/data/webhooks.json webhooks.json \
 && ln -s /app/data/tracked-payments.json tracked-payments.json \
 && ln -s /app/data/webhook-retries.json webhook-retries.json \
 && chmod +x docker-entrypoint.sh \
 && chown -R node:node /app/data

USER node

VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" || exit 1

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
