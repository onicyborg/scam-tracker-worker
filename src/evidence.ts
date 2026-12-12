import { createHash } from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Queue, Worker } from 'bullmq';
import { Pool } from 'pg';
import sharp from 'sharp';
import { z } from 'zod';
import { evidenceJob, evidenceLimit, evidenceQueue, redactionJob, type RedactionRectangle } from '../contracts/reports-v1';
import { scanFile } from './clamav';
import { redisConnection } from './redis';

const jobData = z.object({ resourceId: z.uuid(), version: z.literal(1) }).strict();

export async function redactImage(bytes: Buffer, rectangles: RedactionRectangle[]) {
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'warning' });
  const { width, height } = await image.metadata();
  if (!width || !height || rectangles.length < 1 || rectangles.length > 30 || rectangles.some(rectangle =>
    Object.values(rectangle).some(value => !Number.isInteger(value) || value < 0) ||
    !rectangle.width || !rectangle.height || rectangle.left + rectangle.width > width || rectangle.top + rectangle.height > height)) {
    return undefined;
  }
  const overlays = await Promise.all(rectangles.map(async ({ left, top, width: w, height: h }) => ({
    left, top, input: await sharp({ create: { width: w, height: h, channels: 3, background: '#000000' } }).png().toBuffer(),
  })));
  return image.composite(overlays).png().toBuffer();
}
const configSchema = z.object({
  EVIDENCE_DATABASE_URL: z.string().url(),
  R2_ENDPOINT: z.string().url().refine(value => value.startsWith('https://') || /^http:\/\/127\.0\.0\.1:\d+$/.test(value)),
  R2_BUCKET: z.string().min(1), R2_ACCESS_KEY_ID: z.string().min(1), R2_SECRET_ACCESS_KEY: z.string().min(1),
  CLAMAV_HOST: z.string().min(1), CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
});

type Evidence = { id: string; mime: string; size: number; quarantine_key: string; sha256: string };
type Log = { info(data: { requestId?: string; jobId?: string }, msg: string): void; error(msg: string): void };

export function magicType(bytes: Buffer) {
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (/^%PDF-1\.[0-9]|^%PDF-2\.0/.test(bytes.toString('ascii', 0, 8)) && /%%EOF\s*$/.test(bytes.subarray(-1024).toString('latin1'))) return 'application/pdf';
}

export async function safeDerivative(bytes: Buffer) {
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'warning', animated: false });
  const meta = await image.metadata();
  if ((meta.pages ?? 1) !== 1) throw new Error('Animated image');
  return image.rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
}

export function startEvidenceWorker(redis: string, log: Log) {
  const settings = configSchema.safeParse(process.env);
  if (!settings.success) throw new Error('Invalid evidence worker configuration: ' + settings.error.issues.map(issue => issue.path.join('.')).join(', '));
  const config = settings.data;
  const pool = new Pool({ connectionString: config.EVIDENCE_DATABASE_URL, connectionTimeoutMillis: 5000 });
  const client = new S3Client({ endpoint: config.R2_ENDPOINT, region: 'auto', forcePathStyle: true,
    maxAttempts: 2, credentials: { accessKeyId: config.R2_ACCESS_KEY_ID, secretAccessKey: config.R2_SECRET_ACCESS_KEY } });
  const bucket = config.R2_BUCKET;
  const connection = redisConnection(redis);
  const queue = new Queue(evidenceQueue, { connection: { ...connection, enableOfflineQueue: false, maxRetriesPerRequest: 1 } });
  queue.on('error', () => log.error('Evidence queue unavailable'));
  pool.on('error', () => log.error('Evidence database unavailable'));

  async function clearQuarantine(key: string) {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: AbortSignal.timeout(8000) })
      .catch(() => log.error('Evidence quarantine cleanup needs retry'));
  }

  async function finish(item: Evidence, state: 'CLEAN' | 'REJECTED', reason: string | null, original?: string, derivative?: string) {
    await pool.query(`
      UPDATE public.report_evidence SET state=$2, reason=$3, original_key=$4, derivative_key=$5
      WHERE id=$1 AND state='QUEUED' AND sha256=$6
    `, [item.id, state, reason, original ?? null, derivative ?? null, item.sha256]);
    await clearQuarantine(item.quarantine_key);
  }

  async function write(key: string, data: Buffer, mime: string) {
    try {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: data,
        ContentType: mime, CacheControl: 'no-store', IfNoneMatch: '*' }), { abortSignal: AbortSignal.timeout(15000) });
    } catch (cause) {
      if ((cause as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 412) throw cause;
    }
  }

  async function redact(id: string) {
    const found = await pool.query<{derivative_key: string; rectangles: RedactionRectangle[]; report_state: string}>(`
      SELECT e.derivative_key, d.rectangles, r.state AS report_state
      FROM public.evidence_redactions d JOIN public.report_evidence e ON e.id=d.evidence_id
      JOIN public.reports r ON r.id=e.report_id WHERE d.id=$1 AND d.state='QUEUED' AND e.state='CLEAN'
    `, [id]);
    const row = found.rows[0];
    if (!row) return;
    if (row.report_state === 'RETRACTED') {
      await pool.query("UPDATE public.evidence_redactions SET state='REJECTED' WHERE id=$1 AND state='QUEUED'", [id]);
      return;
    }
    if (!/^(?:dev\/)?derivatives\/[a-f0-9-]{36}\.png$/.test(row.derivative_key)) throw new Error('Invalid derivative key');
    const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: row.derivative_key }), { abortSignal: AbortSignal.timeout(15000) });
    if (!object.ContentLength || object.ContentLength > 12 * 1024 * 1024 || !object.Body) throw new Error('Invalid derivative size');
    const output = await redactImage(Buffer.from(await object.Body.transformToByteArray()), row.rectangles);
    if (!output) {
      await pool.query("UPDATE public.evidence_redactions SET state='REJECTED' WHERE id=$1 AND state='QUEUED'", [id]);
      return;
    }
    const key = (row.derivative_key.startsWith('dev/') ? 'dev/' : '') + 'derivatives/redacted-' + id + '.png';
    await write(key, output, 'image/png');
    await pool.query("UPDATE public.evidence_redactions SET state='READY', object_key=$2 WHERE id=$1 AND state='QUEUED'", [id, key]);
  }

  const worker = new Worker(evidenceQueue, async job => {
    const { resourceId } = jobData.parse(job.data);
    if (job.name === redactionJob) return redact(resourceId);
    if (job.name !== evidenceJob) throw new Error('Unsupported evidence job');
    const selected = await pool.query<Evidence & {state: string}>(
      'SELECT id, mime, size, quarantine_key, sha256, state FROM public.report_evidence WHERE id=$1', [resourceId]);
    const item = selected.rows[0];
    if (!item) return;
    if (item.state !== 'QUEUED') {
      if (item.state === 'CLEAN' || item.state === 'REJECTED') await clearQuarantine(item.quarantine_key);
      return;
    }
    if (!/^(?:dev\/)?quarantine\/[a-f0-9-]{36}$/.test(item.quarantine_key)) throw new Error('Invalid evidence key');
    const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: item.quarantine_key }), { abortSignal: AbortSignal.timeout(15000) });
    if (object.ContentLength !== item.size || item.size < 1 || item.size > evidenceLimit(item.mime)) {
      (object.Body as { destroy?: () => void } | undefined)?.destroy?.();
      await finish(item, 'REJECTED', 'INVALID_SIZE');
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of object.Body as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > item.size) break;
      chunks.push(Buffer.from(chunk));
    }
    const bytes = Buffer.concat(chunks);
    if (size !== item.size || createHash('sha256').update(bytes).digest('hex') !== item.sha256 || magicType(bytes) !== item.mime) {
      await finish(item, 'REJECTED', 'INVALID_FILE');
      return;
    }
    if (!await scanFile(config.CLAMAV_HOST, config.CLAMAV_PORT, bytes)) {
      await finish(item, 'REJECTED', 'SCAN_REJECTED');
      return;
    }
    let derivative: Buffer | undefined;
    if (item.mime !== 'application/pdf') {
      try { derivative = await safeDerivative(bytes); }
      catch {
        await finish(item, 'REJECTED', 'IMAGE_DECODE_FAILED');
        return;
      }
    }
    const prefix = item.quarantine_key.startsWith('dev/') ? 'dev/' : '';
    const originalKey = prefix + 'originals/' + item.id;
    const derivativeKey = derivative ? prefix + 'derivatives/' + item.id + '.png' : undefined;
    await write(originalKey, bytes, item.mime);
    if (derivative && derivativeKey) await write(derivativeKey, derivative, 'image/png');
    await finish(item, 'CLEAN', null, originalKey, derivativeKey);
  }, { connection, concurrency: 2 });

  worker.on('error', () => log.error('Evidence worker connection error'));
  worker.on('completed', job => {
    void pool.query<{request_id: string | null}>("select to_jsonb(report_outbox)->>'request_id' as request_id from public.report_outbox where id=$1", [job.id])
      .then(result => log.info({ requestId: result.rows[0]?.request_id ?? undefined, jobId: job.id }, 'Evidence job completed'))
      .catch(() => log.error('Evidence correlation unavailable'));
  });
  worker.on('failed', job => {
    if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
    const data = jobData.safeParse(job.data);
    const query = job.name === redactionJob ? "UPDATE public.evidence_redactions SET state='FAILED' WHERE id=$1 AND state='QUEUED'"
      : "UPDATE public.report_evidence SET state='FAILED', reason='SCAN_UNAVAILABLE' WHERE id=$1 AND state='QUEUED'";
    if (data.success) void pool.query(query, [data.data.resourceId]).catch(() => log.error('Evidence failure could not be saved'));
  });

  let polling: Promise<void> | undefined;
  async function publish() {
    const rows = await pool.query<{id: string; resource_id: string; topic: string}>(
      "SELECT id, resource_id, topic FROM public.report_outbox WHERE topic IN ('EVIDENCE_SCAN','EVIDENCE_REDACT') AND published_at IS NULL ORDER BY created_at LIMIT 25");
    for (const row of rows.rows) {
      await queue.add(row.topic === 'EVIDENCE_SCAN' ? evidenceJob : redactionJob, { resourceId: row.resource_id, version: 1 },
        { jobId: row.id, attempts: 3, backoff: { type: 'exponential', delay: 3000 } });
      await pool.query('UPDATE public.report_outbox SET published_at=now() WHERE id=$1 AND published_at IS NULL', [row.id]);
    }
  }
  const timer = setInterval(() => {
    if (!polling) polling = publish().catch(() => log.error('Evidence outbox awaiting retry')).finally(() => { polling = undefined; });
  }, 1200);
  let maintenance: Promise<void> | undefined;
  async function maintainDrafts() {
    await pool.query('select public.schedule_draft_reminders()');
    await pool.query('select public.expire_private_drafts()');
    const pending = await pool.query<{key: string}>(`
      select c.key from public.evidence_cleanup c
      where not exists (
        select 1 from public.report_evidence e where c.key in (e.quarantine_key, e.original_key, e.derivative_key)
      ) and not exists (
        select 1 from public.evidence_redactions r where r.object_key=c.key
      )
      order by c.created_at limit 50
    `);
    for (const { key } of pending.rows) {
      if (!/^(?:dev\/)?(?:quarantine|originals|derivatives)\/[a-f0-9-]{36}(?:\.png)?$/.test(key)) {
        log.error('Unexpected private draft cleanup key');
        continue;
      }
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: AbortSignal.timeout(8000) });
      await pool.query('delete from public.evidence_cleanup where key=$1', [key]);
    }
  }
  const retention = process.env.DRAFT_RETENTION_ENABLED === 'true' ? setInterval(() => {
    if (!maintenance) maintenance = maintainDrafts().catch(() => log.error('Draft maintenance awaiting retry'))
      .finally(() => { maintenance = undefined; });
  }, 30_000) : undefined;
  return async () => {
    clearInterval(timer);
    clearInterval(retention);
    await Promise.all([polling, maintenance]);
    await Promise.all([worker.close(), queue.close()]);
    await pool.end();
    client.destroy();
  };
}
