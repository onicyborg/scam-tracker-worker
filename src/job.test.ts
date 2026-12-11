import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { smokeJob } from './job';

test('validates the v1 synthetic job', () => {
  const job = { name: 'smoke', data: { requestId: randomUUID() } };
  assert.deepEqual(smokeJob.parse(job), job);
  assert.equal(smokeJob.safeParse({ ...job, data: { requestId: 'invalid' } }).success, false);
});
