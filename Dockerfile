FROM node:20-slim

# FFmpeg does the mastering and preview rendering.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production
# Hosts inject PORT (Fly.io via fly.toml, Railway automatically).
CMD ["node", "server.js"]
