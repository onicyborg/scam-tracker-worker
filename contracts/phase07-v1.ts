export const exportFormats = ['pdf', 'csv', 'xlsx', 'json'] as const;
export type ExportFormat = typeof exportFormats[number];
export const exportQueue = 'scamtracker.case-exports.v1';
export const exportJob = 'render-case-v1';

export type ExportEvidence = { id: string; sha256: string; key: string | null; mime: string; redacted: boolean };
export type ExportSection = { id: string; kind: string; label: string; status: string; date: string; from: string; to: string; x?: number; y?: number; sources: string };
export type ExportDocument = {
  version: number; generatedAt: string; mode: 'redacted' | 'original'; title: string;
  rows: ExportSection[]; evidence: ExportEvidence[];
};
export const exportDisclaimer = 'Dokumentasi kasus privat. Bukan dokumen resmi atau kesimpulan hukum.';
