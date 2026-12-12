import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import type { ExportDocument, ExportFormat, ExportSection } from '../contracts/phase07-v1';
import { exportDisclaimer } from '../contracts/phase07-v1';

const columns: (keyof ExportSection)[] = ['id', 'kind', 'label', 'status', 'date', 'from', 'to', 'x', 'y', 'sources'];

export function spreadsheetCell(value: string | number | undefined) {
  if (typeof value === 'number') return value;
  const text = (value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  return /^(?:\s|\p{Cf})*[=+\-@]|^[\t\r\n]/u.test(text) ? "'" + text : text;
}

function tables(data: ExportDocument) {
  return {
    Dokumentasi: [
      ['Judul', data.title], ['Versi snapshot', data.version], ['Waktu permintaan (UTC)', data.generatedAt],
      ['Mode', data.mode], ['Status dokumentasi', exportDisclaimer],
    ],
    'Canvas dan kronologi': [
      columns, ...data.rows.map(row => columns.map(field => row[field] ?? '')),
    ],
    Bukti: [
      ['Bukti', 'SHA-256 sumber', 'Lampiran', 'Mode'],
      ...data.evidence.map((item, index) => [index + 1, item.sha256, item.key ? 'Tersedia di arsip' : 'Hash saja', item.redacted ? 'Tersamar' : 'Asli']),
    ],
  };
}

function drawGraph(pdf: PDFKit.PDFDocument, data: ExportDocument) {
  const nodes = data.rows.filter(row => row.x !== undefined && row.y !== undefined);
  if (!nodes.length) return;
  const links = data.rows.filter(row => row.from && row.to);
  pdf.addPage().fontSize(18).text('Diagram proposal');
  pdf.moveDown().fontSize(10).text('Kode node dan hubungan dijelaskan pada bagian rincian.');
  const coordinatesX = nodes.map(node => node.x!);
  const coordinatesY = nodes.map(node => node.y!);
  const offsetX = Math.min(...coordinatesX);
  const offsetY = Math.min(...coordinatesY);
  const width = Math.max(1, Math.max(...coordinatesX) - offsetX);
  const height = Math.max(1, Math.max(...coordinatesY) - offsetY);
  const nodesById = new Map(nodes.map(node => [node.id, { x: 65 + (node.x! - offsetX) / width * 450, y: 140 + (node.y! - offsetY) / height * 535 }]));
  pdf.lineWidth(0.8).strokeColor('#64748b');
  for (const link of links) {
    const from = nodesById.get(link.from);
    const to = nodesById.get(link.to);
    if (from && to) pdf.moveTo(from.x, from.y).lineTo(to.x, to.y).stroke();
  }
  for (const [id, point] of nodesById) {
    pdf.roundedRect(point.x - 12, point.y - 7, 24, 14, 3).fillAndStroke('#f1f5f9', '#0f766e');
    pdf.fillColor('#0b1f2a').fontSize(7).text(id, point.x - 12, point.y - 3.5, { width: 24, height: 10, align: 'center', lineBreak: false });
  }
}

function renderPdf(data: ExportDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'A4', margin: 42, info: {
      Title: data.title, Author: 'ScamTracker', Subject: exportDisclaimer,
      CreationDate: new Date(data.generatedAt), ModDate: new Date(data.generatedAt),
    } });
    const chunks: Buffer[] = [];
    pdf.on('data', chunk => chunks.push(Buffer.from(chunk)));
    pdf.on('error', reject);
    pdf.on('end', () => resolve(Buffer.concat(chunks)));

    pdf.fillColor('#0b1f2a').fontSize(23).text(data.title);
    pdf.moveDown(0.5).fontSize(10).text('Versi ' + data.version + ' | ' + data.generatedAt + ' | ' + data.mode);
    pdf.text(exportDisclaimer).moveDown();
    pdf.fontSize(16).text('Rincian canvas dan kronologi').moveDown(0.5);
    for (const row of data.rows) {
      const description = [row.id, row.kind, row.status, row.label, row.date, row.from ? row.from + ' > ' + row.to : ''].filter(Boolean).join(' | ');
      pdf.fontSize(10).text(description);
      if (row.sources) pdf.fontSize(9).text('Sumber ' + row.sources);
      pdf.moveDown(0.45);
    }
    pdf.moveDown().fontSize(16).text('Bukti dan hash').moveDown(0.5);
    data.evidence.forEach((evidence, index) => {
      pdf.fontSize(9).text('Bukti ' + (index + 1) + ' | SHA-256 ' + evidence.sha256);
    });
    drawGraph(pdf, data);
    pdf.end();
  });
}

export async function renderCase(format: ExportFormat, data: ExportDocument): Promise<Buffer> {
  if (format === 'pdf') return renderPdf(data);
  if (format === 'json') {
    return Buffer.from(JSON.stringify({
      ...data, disclaimer: exportDisclaimer,
      evidence: data.evidence.map(({ sha256, key, redacted }, index) => ({ number: index + 1, sha256, attached: !!key, redacted })),
    }, null, 2) + '\n');
  }
  const sheets = tables(data);
  if (format === 'csv') {
    const lines = Object.entries(sheets).flatMap(([name, rows]) => [[name], ...rows, []]);
    const escape = (value: string | number) => '"' + String(spreadsheetCell(value)).replaceAll('"', '""') + '"';
    return Buffer.from('\uFEFF' + lines.map(row => row.map(escape).join(',')).join('\r\n') + '\r\n');
  }
  const book = new ExcelJS.Workbook();
  book.creator = 'ScamTracker';
  book.created = new Date(data.generatedAt);
  book.modified = book.created;
  for (const [name, rows] of Object.entries(sheets)) {
    const sheet = book.addWorksheet(name);
    rows.forEach(row => sheet.addRow(row.map(spreadsheetCell)));
    sheet.getRow(1).font = { bold: true };
    sheet.columns.forEach(column => { column.width = 21; });
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}
