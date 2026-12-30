# The app for an internet server (Linux). See "Put it on the internet" in README.md.
FROM node:22-bookworm-slim

# chromium makes the transmittal PDFs; mongodb-database-tools makes the nightly backup.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg chromium fonts-liberation \
 && curl -fsSL https://pgp.mongodb.com/server-8.0.asc | gpg --dearmor -o /usr/share/keyrings/mongodb.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/mongodb.gpg] https://repo.mongodb.org/apt/debian bookworm/mongodb-org/8.0 main" > /etc/apt/sources.list.d/mongodb.list \
 && apt-get update && apt-get install -y --no-install-recommends mongodb-database-tools \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts/hosting-build.mjs scripts/
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && mkdir -p /data/app /data/projects /data/backups && chown -R node:node /data

USER node
CMD ["node", "server/dist/index.js"]
