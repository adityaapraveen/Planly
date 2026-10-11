FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl poppler-utils tesseract-ocr tesseract-ocr-eng graphicsmagick ghostscript && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/prisma ./prisma
COPY backend/prisma.build.config.ts ./
RUN npx prisma generate --config prisma.build.config.ts
COPY backend/src ./src
COPY backend/prisma.config.ts ./
COPY shared /app/shared
COPY deploy/start-api.sh /app/start-api.sh
RUN mkdir -p uploads/drawings uploads/rendered-pages uploads/rendered-regions && chown -R node:node uploads && chmod +x /app/start-api.sh
USER node
ENV NODE_ENV=prod PORT=3000
EXPOSE 3000
CMD ["/app/start-api.sh"]
