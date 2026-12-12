import { Worker } from 'bullmq';
import pino from 'pino';
import { z } from 'zod';
import contract from '../contracts/smoke-v1.json';
import { smokeJob } from './job';
import { redisConnection } from './redis';
import { startEvidenceWorker } from './evidence';
import { startExportWorker } from './exports';

const logger = pino();
const config = z.string().refine(value => URL.canParse(value) && ['redis:', 'rediss:'].includes(new URL(value).protocol)).safeParse(process.env.REDIS_URL);
if (!config.success) {
  logger.error('Invalid configuration: REDIS_URL');
  process.exit(1);
}

const closeEvidence = process.env.EVIDENCE_WORKER_ENABLED === 'true' ? startEvidenceWorker(config.data, logger) : undefined;
const closeExports = startExportWorker(config.data, logger);

const worker = new Worker(contract.queue, async job => {
  const { data } = smokeJob.parse(job);
  logger.info({ jobId: job.id, requestId: data.requestId }, 'foundation job completed');
  return { requestId: data.requestId, version: contract.version };
}, { connection: redisConnection(config.data) });

worker.on('ready', () => logger.info('worker ready'));
worker.on('error', () => logger.error('worker connection error'));
worker.on('failed', job => logger.error({ jobId: job?.id }, 'foundation job failed'));
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => { await Promise.all([worker.close(), closeEvidence?.(), closeExports?.()]); });
}
