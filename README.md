# ScamTracker worker

BullMQ worker for the foundation, evidence scan, and image redaction jobs. Run `pnpm install --frozen-lockfile`, `pnpm build` and `pnpm start` on Node.js 24.24.0. The BE repository provides the shared Compose environment and cross-service smoke test.

For local development, configure `.env` using `.env.example` and run `pnpm run start:dev`. The command compiles TypeScript, starts the worker with `.env`, and restarts it after successful changes. Set the same Redis and private R2 bucket as the API, configure the restricted worker database role using BE's `deploy/reports-grants.sql`, and point `CLAMAV_HOST` and `CLAMAV_PORT` at a private `clamd` listener with current signatures and a stream limit of at least 20 MiB. Run `pnpm test` after building to run the worker tests.

Enable `DRAFT_RETENTION_ENABLED=true` only after the API migrations and `deploy/operations-grants.sql` have been applied. The worker schedules reminders for eligible drafts and deletes evidence belonging solely to expired, unsubmitted drafts after checking holds and active scans. Failed object deletions stay in the database for retry.

## Ekspor kasus

Setel `EXPORT_WORKER_TOKEN` dari secret yang sama dengan backend dan `EXPORT_INTERNAL_ORIGIN` ke HTTP internal API. Worker memakai kredensial R2 dengan akses baca `originals/` dan `derivatives/` serta tulis dan baca metadata `exports/` untuk environment tersebut. Worker tidak membutuhkan akses database untuk ekspor.

PDF dirender secara lokal oleh PDFKit. CSV, XLSX, JSON, dan PDF memakai kontrak snapshot yang sama. Hasil dikemas ke arsip ZIP privat dengan bukti yang diizinkan. Replay memakai ID job dan object key tetap serta penulisan bersyarat S3.
