FROM node:20-alpine
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9.7.1 --activate

# Make curl and jq available for the command tile
RUN apk add --no-cache curl jq

COPY package.json pnpm-lock.yaml tsconfig.json ./
RUN pnpm install

COPY src ./src

EXPOSE 8000
CMD ["pnpm", "dev"]
