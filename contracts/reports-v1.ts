export const categories = [
  { code: 'SALE', label: 'Jual beli' },
  { code: 'INVESTMENT', label: 'Investasi' },
  { code: 'LOAN', label: 'Pinjaman' },
  { code: 'JOB', label: 'Lowongan kerja' },
  { code: 'IMPERSONATION', label: 'Penyamaran identitas' },
  { code: 'OTHER', label: 'Lainnya' },
] as const;

export const relations = {
  DIRECTLY_AFFECTED: 'Pihak terdampak langsung',
  DIRECT_WITNESS: 'Saksi langsung',
  AUTHORIZED_REPRESENTATIVE: 'Perwakilan berizin',
} as const;

export const losses = {
  KNOWN_AMOUNT: 'Ada kerugian, nominal diketahui',
  UNKNOWN_AMOUNT: 'Ada kerugian, nominal belum diketahui',
  NO_MONETARY_LOSS: 'Tidak ada kerugian uang',
} as const;

export const agreement = {
  version: 'report-v1',
  text: 'Saya menyatakan laporan ini sesuai pengetahuan saya, bukti yang saya lampirkan relevan dan boleh saya bagikan untuk ditinjau, serta saya memahami bahwa laporan harus diperiksa sebelum dapat dipublikasikan.',
} as const;

export const evidenceMime = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export const evidenceMaxFiles = 10;
export const evidenceMaxBytes = 20 * 1024 * 1024;
export const evidenceLimit = (mime: string) => mime === 'application/pdf' ? evidenceMaxBytes : 10 * 1024 * 1024;
export const evidenceQueue = 'scamtracker-evidence-v1';
export const evidenceJob = 'scan-evidence-v1';
export type EvidenceJobData = { resourceId: string; version: 1 };

export type ReportStatus = 'DRAFT' | 'PENDING_REVIEW' | 'NEEDS_EVIDENCE' | 'APPROVED' | 'REJECTED' | 'RETRACTED';
export type EvidenceStatus = 'AWAITING_UPLOAD' | 'QUEUED' | 'CLEAN' | 'REJECTED' | 'FAILED';
export type ReportFields = {
  category?: string;
  relationship?: keyof typeof relations;
  chronology?: string;
  occurredOn?: string;
  loss?: keyof typeof losses;
  amountMinor?: string;
  currency?: string;
  target?: { type: 'BANK' | 'WALLET' | 'QRIS'; namespace: string; masked: string };
};
export type ReportEvidence = { id: string; mime: string; size: number; status: EvidenceStatus; reason: string | null };
export type ReportView = {
  caseId?: string | null;
  id: string;
  version: number;
  state: ReportStatus;
  fields: ReportFields;
  updatedAt: string;
  expiresAt: string | null;
  evidence?: ReportEvidence[];
};

export const redactionJob = 'redact-evidence-v1';
export type RedactionRectangle = { left: number; top: number; width: number; height: number };
