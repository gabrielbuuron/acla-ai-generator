# Worker de renderização do ACLA: Node 24 (roda TypeScript direto) + ffmpeg.
# Build a partir da raiz do repositório:
#   docker build -f worker/Dockerfile -t acla-render-worker .
FROM node:24-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app/worker
COPY worker/package.json worker/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY lib/factory /app/lib/factory
COPY worker/*.ts ./
ENV NODE_ENV=production \
    ACLA_FONT_FILE=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
USER node
CMD ["node", "index.ts"]
