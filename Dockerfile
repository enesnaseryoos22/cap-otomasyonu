# ÇAP/YDP Takip Otomasyonu: tek imajda arayüz (derlenmiş) ve sunucu.
# Kullanım ve ayarlar: README.md "Docker ile çalıştırma".

# 1) Arayüz derlenir (React + Vite)
FROM node:24-bookworm-slim AS arayuz
WORKDIR /uygulama/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# 2) Sunucu (Express + Prisma). Prisma'nın veritabanı motoru için openssl gerekir.
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /uygulama/server
COPY server/package.json server/package-lock.json ./
COPY server/prisma ./prisma
# Prisma komut satırı aracı (tablo kurulumu için) geliştirme bağımlılığıdır; bu yüzden tümü kurulur.
RUN npm ci
COPY server/src ./src
COPY --from=arayuz /uygulama/client/dist /uygulama/client/dist

ENV PORT=3000
EXPOSE 3000
USER node

# Her başlangıçta: tablolar güncellenir, eksik örnek veri ve ayarlar eklenir (var olan veriye dokunulmaz), sunucu açılır.
CMD ["sh", "-c", "npx prisma migrate deploy && node prisma/seed.js && node src/index.js"]
