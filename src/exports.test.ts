import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { unzipSync } from 'fflate';
import type { ExportDocument } from '../contracts/phase07-v1';
import { renderCase, spreadsheetCell } from './export-render';
import { processExport } from './exports';

const fixture: ExportDocument = {
  version: 4, generatedAt: '2026-12-12T02:04:00.000Z', mode: 'redacted', title: 'Dokumentasi investigasi',
  rows: [{ id: 'N1', kind: 'BANK', label: '  =HYPERLINK("https://example.invalid")', x: 0, y: 0, status: 'Proposal',
    from: '', to: '', date: '', sources: 'Catatan disamarkan' }],
  evidence: [{ id: 'private-reference', sha256: 'a'.repeat(64), mime: 'image/png', key: 'dev/derivatives/reference', redacted: true }],
};

test('CSV and XLSX treat formula-like cells as text', async () => {
  for (const value of ['\tcmd', '\r\n-1 + 2', '+cmd', '@SUM(A1)', '\u200B =cmd']) assert.equal(spreadsheetCell(value), "'" + value);
  const csv = (await renderCase('csv', fixture)).toString();
  assert(csv.includes(`"'  =HYPERLINK(""https://example.invalid"")"`));
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await renderCase('xlsx', fixture) as unknown as ExcelJS.Buffer);
  const cell = book.getWorksheet('Canvas dan kronologi')?.getCell('C2');
  assert.equal(cell?.type, ExcelJS.ValueType.String);
  assert.equal(cell?.formula, undefined);
  assert.equal(cell?.value, "'" + fixture.rows[0].label);
});

test('PDF renders with outbound requests disabled and JSON drops storage metadata', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Network disabled'); });
  const pdf = await renderCase('pdf', fixture);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.match(pdf.toString('latin1'), /\/Count 2/);
  assert.equal(fetch.mock.callCount(), 0);
  const json = (await renderCase('json', fixture)).toString();
  assert(!json.includes('private-reference'));
  assert(!json.includes('dev/derivatives'));
  assert.equal(JSON.parse(json).version, 4);
});

test('worker finishes a single export archive and skips an already completed job', async () => {
  const id = '01a2687f-1114-71ae-87e8-271c0e9dfc7a';
  const object = 'dev/exports/' + id + '.zip';
  const files = new Map<string, Buffer>();
  const image = Buffer.from('synthetic evidence');
  let finished = false;
  const deps = {
    claim: async () => finished ? { render: false as const } : {
      render: true as const, format: 'json' as const, object, data: fixture,
    },
    finish: async (_id: string, result: boolean) => { assert.equal(result, true); finished = true; },
    get: async () => image,
    put: async (key: string, bytes: Buffer) => { assert(!files.has(key)); files.set(key, bytes); },
  };
  await processExport(id, deps);
  await processExport(id, deps);
  assert.equal(files.size, 1);
  const archive = unzipSync(files.get(object)!);
  assert.equal(JSON.parse(Buffer.from(archive['dokumentasi.json']).toString()).version, 4);
  assert.deepEqual(Buffer.from(archive['bukti-1.png']), image);
  const originals = { ...fixture, mode: 'original' as const,
    evidence: [{ ...fixture.evidence[0], key: 'dev/originals/reference', redacted: false,
      sha256: createHash('sha256').update('different').digest('hex') }] };
  await assert.rejects(processExport(id, { ...deps, claim: async () => ({ render: true, format: 'pdf', object, data: originals }) }), /hash mismatch/);
  assert.equal(files.size, 1);
});
