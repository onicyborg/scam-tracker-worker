FROM node:24.14.1-bookworm-slim
WORKDIR /app
ENV COREPACK_HOME=/app/.corepack
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build
RUN chown -R node:node /app
USER node
CMD ["pnpm", "start"]
