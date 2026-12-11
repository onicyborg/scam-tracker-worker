# ScamTracker worker

BullMQ worker for the versioned foundation job published by BE. Run `pnpm install --frozen-lockfile`, `pnpm build` and `pnpm start` on Node.js 24.14.1. Configure `REDIS_URL` from `.env.example`. The BE repository provides the shared Compose environment and cross-service smoke test.
