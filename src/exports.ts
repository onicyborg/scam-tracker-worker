import { createHash } from 'node:crypto';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Worker } from 'bullmq';
import { zipSync } from 'fflate';
import type { Logger } from 'pino';
import { z } from 'zod';
import { exportJob, exportQueue, type ExportDocument, type ExportFormat } from '../contracts/phase07-v1';
import { renderCase } from './export-render';
import { redisConnection } from './redis';

const configSchema = z.object({
  EXPORT_WORKER_TOKEN: z.string().min(32), EXPORT_INTERNAL_ORIGIN: z.url({ protocol: /^https?$/ }),
  R2_ENDPOINT: z.url({ protocol: /^https?$/ }), R2_BUCKET: z.string().min(1),
  R2_ACCESS_KEY_ID: z.string().min(1), R2_SECRET_ACCESS_KEY: z.string().min(1),
});
const jobInput = z.object({ id: z.uuidv7() }).strict();
const maxBytes = 32 * 1024 * 1024;
const suffixes: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'application/pdf': 'pdf' };
type Claim = { render: false } | { render: true; format: ExportFormat; object: string; data: ExportDocument };
type Dependencies = {
  claim(id: string): Promise<Claim>;
  finish(id: string, succeeded: boolean): Promise<void>;
  get(key: string, limit: number): Promise<Buffer>;
  put(key: string, body: Buffer): Promise<void>;
};

export async function processExport(id: string, deps: Dependencies) {
  const claim = await deps.claim(id);
  if (!claim.render) return;
  if (!/^(?:dev\/)?exports\/[a-f0-9-]{36}\.zip$/.test(claim.object) || !claim.object.endsWith('/' + id + '.zip')) {
    throw new Error('Invalid export object');
  }
  const document = await renderCase(claim.format, claim.data);
  const files: Record<string, Uint8Array> = { ['dokumentasi.' + claim.format]: document };
  let bytes = document.length;
  for (const [index, evidence] of claim.data.evidence.entries()) {
    if (!evidence.key) continue;
    if (!/^(?:dev\/)?(?:originals|derivatives)\/[a-zA-Z0-9_./-]+$/.test(evidence.key) || evidence.key.includes('..')) {
      throw new Error('Invalid evidence key');
    }
    const content = await deps.get(evidence.key, maxBytes - bytes);
    if (!evidence.redacted && createHash('sha256').update(content).digest('hex') !== evidence.sha256) {
      throw new Error('Evidence hash mismatch');
    }
    bytes += content.length;
    if (bytes > maxBytes) throw new Error('Export exceeds size limit');
    files['bukti-' + (index + 1) + '.' + (suffixes[evidence.mime] ?? 'bin')] = content;
  }
  const archive = Buffer.from(zipSync(files, { mtime: new Date(claim.data.generatedAt), level: 1 }));
  await deps.put(claim.object, archive);
  await deps.finish(id, true);
}

export function startExportWorker(redisUrl: string, logger: Logger, env = process.env) {
  if (!env.EXPORT_WORKER_TOKEN) return;
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) throw new Error('Invalid export worker configuration: ' + parsed.error.issues.map(issue => issue.path.join('.')).join(', '));
  const config = parsed.data;
  const s3 = new S3Client({
    endpoint: config.R2_ENDPOINT, region: 'auto', forcePathStyle: true, maxAttempts: 2,
    credentials: { accessKeyId: config.R2_ACCESS_KEY_ID, secretAccessKey: config.R2_SECRET_ACCESS_KEY },
  });
  const call = async (id: string, action: string, body: object) => {
    const url = new URL('/internal/exports/' + id + '/' + action, config.EXPORT_INTERNAL_ORIGIN);
    const res = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + config.EXPORT_WORKER_TOKEN,
      'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000), redirect: 'error' });
    if (!res.ok) throw new Error('Export authorization endpoint unavailable');
    return res.json();
  };
  const deps: Dependencies = {
    claim: id => call(id, 'claim', {}),
    finish: async (id, succeeded) => { await call(id, 'finish', { succeeded }); },
    async get(key, limit) {
      if (limit <= 0) throw new Error('Export exceeds size limit');
      const result = await s3.send(new GetObjectCommand({ Bucket: config.R2_BUCKET, Key: key }), { abortSignal: AbortSignal.timeout(15000) });
      if (!result.Body || (result.ContentLength ?? 0) > limit) throw new Error('Evidence exceeds size limit');
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of result.Body as AsyncIterable<Uint8Array>) {
        total += chunk.byteLength;
        if (total > limit) throw new Error('Evidence exceeds size limit');
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    },
    async put(key, body) {
      const sha256 = createHash('sha256').update(body).digest('hex');
      try {
        await s3.send(new PutObjectCommand({ Bucket: config.R2_BUCKET, Key: key, Body: body, IfNoneMatch: '*',
          ContentType: 'application/zip', CacheControl: 'no-store', Metadata: { sha256 } }), { abortSignal: AbortSignal.timeout(20000) });
      } catch (error) {
        if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 412) throw error;
        const previous = await s3.send(new HeadObjectCommand({ Bucket: config.R2_BUCKET, Key: key }), { abortSignal: AbortSignal.timeout(5000) });
        if (!previous.Metadata?.sha256) throw new Error('Existing export artifact is invalid');
      }
    },
  };
  const worker = new Worker(exportQueue, async job => {
    const parsed = jobInput.safeParse(job.data);
    if (!parsed.success || job.name !== exportJob || parsed.data.id !== job.id) throw new Error('Invalid export job');
    try { await processExport(parsed.data.id, deps); }
    catch (error) {
      if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) await deps.finish(parsed.data.id, false);
      throw error;
    }
  }, { connection: redisConnection(redisUrl), concurrency: 1 });
  worker.on('error', () => logger.error('Export worker unavailable'));
  worker.on('failed', () => logger.error('Export job did not finish'));
  return async () => { await worker.close(); s3.destroy(); };
}
