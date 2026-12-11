# ScamTracker worker

BullMQ worker for the foundation, evidence scan, and image redaction jobs. Run `pnpm install --frozen-lockfile`, `pnpm build` and `pnpm start` on Node.js 24.14.1. The BE repository provides the shared Compose environment and cross-service smoke test.

For local evidence processing, configure `.env` using `.env.example` and run `node --env-file=.env dist/src/main.js` after building. Set the same Redis and private R2 bucket as the API, configure the restricted worker database role using BE's `deploy/reports-grants.sql`, and point `CLAMAV_HOST` and `CLAMAV_PORT` at a private `clamd` listener with current signatures and a stream limit of at least 20 MiB. Use `node --test dist/src/*.test.js` to run the worker tests after building.
