# Worker image: Node 22 + Chromium (Playwright's base image matches our Playwright version).
FROM mcr.microsoft.com/playwright:v1.63.0-noble
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
COPY . .
RUN pnpm install --frozen-lockfile --filter @plug/worker...
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
CMD ["pnpm", "--filter", "@plug/worker", "start"]
