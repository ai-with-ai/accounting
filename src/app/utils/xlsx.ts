/**
 * Minimal .xlsx writer with no dependencies: one sheet, a bold frozen header row with a filter, and
 * text / number / money / date cells. An .xlsx is a zip of XML parts; the zip is written uncompressed ("stored").
 */

import { zip } from './zip';

export type XlsxCell = string | number | { money: number } | { date: string } | null;

const encoder = new TextEncoder();

// ── SpreadsheetML ─────────────────────────────────────────────────────────────

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Escapes XML and drops characters that are not allowed in XML 1.0. */
function esc(value: string): string {
  return value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function colName(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/** Excel serial number of an ISO date (YYYY-MM-DD). */
function dateSerial(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86_400_000 + 25569;
}

// Style indexes of styles.xml (cellXfs)
const STYLE_HEADER = 1, STYLE_MONEY = 2, STYLE_DATE = 3;

function cellXml(ref: string, cell: XlsxCell, header = false): string {
  if (cell === null || cell === '') return '';
  if (header) return `<c r="${ref}" s="${STYLE_HEADER}" t="inlineStr"><is><t>${esc(String(cell))}</t></is></c>`;
  if (typeof cell === 'number') return Number.isFinite(cell) ? `<c r="${ref}"><v>${cell}</v></c>` : '';
  if (typeof cell === 'string') return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(cell)}</t></is></c>`;
  if ('money' in cell) return Number.isFinite(cell.money) ? `<c r="${ref}" s="${STYLE_MONEY}"><v>${cell.money}</v></c>` : '';
  const serial = dateSerial(cell.date);
  return serial === null
    ? `<c r="${ref}" t="inlineStr"><is><t>${esc(cell.date)}</t></is></c>`
    : `<c r="${ref}" s="${STYLE_DATE}"><v>${serial}</v></c>`;
}

function textOf(cell: XlsxCell): string {
  if (cell === null) return '';
  if (typeof cell === 'object') return 'money' in cell ? cell.money.toFixed(2) : cell.date;
  return String(cell);
}

function sheetXml(headers: string[], rows: XlsxCell[][]): string {
  const widths = headers.map((h, c) =>
    Math.min(50, Math.max(8, h.length + 2, ...rows.map(r => textOf(r[c] ?? null).length + 2))));
  const lastRef = `${colName(Math.max(headers.length - 1, 0))}${rows.length + 1}`;

  const headerRow = `<row r="1">${headers.map((h, c) => cellXml(`${colName(c)}1`, h, true)).join('')}</row>`;
  const body = rows.map((row, r) =>
    `<row r="${r + 2}">${headers.map((_, c) => cellXml(`${colName(c)}${r + 2}`, row[c] ?? null)).join('')}</row>`).join('');

  return XML_HEAD +
    `<worksheet xmlns="${NS}">` +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${headerRow}${body}</sheetData>` +
    (headers.length ? `<autoFilter ref="A1:${lastRef}"/>` : '') +
    '</worksheet>';
}

const STYLES_XML = XML_HEAD +
  `<styleSheet xmlns="${NS}">` +
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="4">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

/** Builds the bytes of an .xlsx file with a single sheet. */
export function buildXlsx(sheetName: string, headers: string[], rows: XlsxCell[][]): Uint8Array {
  // Sheet names: max 31 chars and none of \ / ? * [ ] :
  const name = esc(sheetName.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet1');
  const text = (s: string) => encoder.encode(s);
  return zip([
    { name: '[Content_Types].xml', data: text(XML_HEAD +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '</Types>') },
    { name: '_rels/.rels', data: text(XML_HEAD +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>') },
    { name: 'xl/workbook.xml', data: text(XML_HEAD +
      `<workbook xmlns="${NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`) },
    { name: 'xl/_rels/workbook.xml.rels', data: text(XML_HEAD +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>') },
    { name: 'xl/styles.xml', data: text(STYLES_XML) },
    { name: 'xl/worksheets/sheet1.xml', data: text(sheetXml(headers, rows)) },
  ]);
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
