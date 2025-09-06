FROM node:20-alpine
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9.7.1 --activate

# Copy manifests first for better layer caching
COPY package.json pnpm-lock.yaml tsconfig.json vite.config.ts index.html ./
COPY public ./public

RUN pnpm install

# App sources
COPY src ./src

EXPOSE 3000
CMD ["pnpm", "dev", "--host", "0.0.0.0", "--port", "3000"]
