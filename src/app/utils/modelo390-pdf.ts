import { A4, PdfBuilder, Rgb } from './pdf';
import { fmtEs } from './modelo303-pdf';
import { Modelo390, RATE_BOXES_390 } from './vat390';

export interface Modelo390PdfInput {
  year: number;
  nif: string;
  name: string;
  data: Modelo390;
}

const GREEN: Rgb = [0.62, 0.70, 0.38];
const LIGHT: Rgb = [0.90, 0.93, 0.80];
const GREY: Rgb = [0.35, 0.35, 0.35];
const GRID: Rgb = [0.45, 0.45, 0.45];

const L = 38;
const R = A4.w - 38;
const ROW = 13;
const NUM_W = 22;
const RATES = [4, 5, 10, 21] as const;

// [x of the number cell, x of the value cell, width of the value cell]
const COLS = {
  base:   [218, 240, 130],
  rate:   [374, 374, 30],
  quota:  [410, 432, 100],
  single: [418, 440, 95],
} as const;
type Kind = keyof typeof COLS;

/**
 * Builds the "modelo 390" draft (annual VAT summary: same boxes as the AEAT form) with the computed amounts.
 * Same drawing conventions as the 303: small box numbers, bigger right-aligned amounts, so that the checker can read it back.
 */
export function buildModelo390Pdf(input: Modelo390PdfInput): Uint8Array {
  const { year, nif, name, data } = input;
  const b = data.b;
  const pdf = new PdfBuilder();

  const box = (top: number, kind: Kind, num: number | string, value?: number | string, opts: { always?: boolean; grey?: boolean } = {}) => {
    const [nx, vx, vw] = COLS[kind];
    pdf.rect(nx, top, NUM_W, ROW, { stroke: GRID, width: 0.5 });
    pdf.text(nx + 3, top + 9, String(num), { size: 6.5, color: GREY });
    pdf.rect(vx, top, vw, ROW, { stroke: GRID, width: 0.5, fill: opts.grey ? [0.82, 0.82, 0.82] : undefined });
    if (value === undefined || value === '' || opts.grey) return;
    if (typeof value === 'number' && value === 0 && !opts.always) return;
    pdf.text(vx + vw - 3, top + 9.5, typeof value === 'number' ? fmtEs(value) : value, { size: 8.5, align: 'right' });
  };
  const section = (top: number, label: string, width = 150) => {
    pdf.rect(L, top, width, 13, { fill: GREEN, stroke: null });
    pdf.text(L + 6, top + 9.5, label, { size: 8, bold: true, color: [1, 1, 1] });
  };
  const frame = (top: number, bottom: number) => pdf.rect(L - 3, top, R - L + 6, bottom - top, { stroke: GREEN, width: 1.2 });
  const label = (top: number, s: string, o: { bold?: boolean; size?: number } = {}) =>
    pdf.text(L + 4, top + 9.5, s, { size: o.size ?? 8, bold: o.bold });
  const note = () => pdf.text(A4.w / 2, 790, 'Borrador orientativo generado por la aplicación. No válido para su presentación.',
    { size: 7, color: GREY, align: 'center' });

  const header = (pageTitle: string) => {
    pdf.rect(L, 28, R - L, 26, { fill: LIGHT, stroke: null });
    pdf.text(L + 6, 40, 'Modelo', { size: 7 });
    pdf.text(L + 6, 50, '390', { size: 12, bold: true });
    pdf.text(L + 60, 36, 'NIF', { size: 6.5, color: GREY });
    pdf.text(L + 60, 48, nif, { size: 9 });
    pdf.text(L + 150, 36, 'Apellidos y Nombre o Razón social', { size: 6.5, color: GREY });
    pdf.text(L + 150, 48, name, { size: 9 });
    pdf.rect(R - 66, 34, 62, 14, { fill: GREEN, stroke: null });
    pdf.text(R - 35, 44, pageTitle, { size: 8, bold: true, color: [1, 1, 1], align: 'center' });
  };

  /** One row per VAT rate: base [rate] quota. */
  const rateRows = (y: number, title: string, set: Record<number, [number, number]>, withQuota = true): number => {
    label(y + 1, title, { size: 7.5 });
    for (const rate of RATES) {
      const [bs, q] = set[rate];
      box(y, 'base', bs, b[bs]);
      pdf.text(COLS.rate[1] + COLS.rate[2] / 2, y + 9, String(rate), { size: 6.5, align: 'center', color: GREY });
      pdf.rect(COLS.rate[1], y, COLS.rate[2], ROW, { stroke: GRID, width: 0.5 });
      if (withQuota) box(y, 'quota', q, b[q]);
      y += ROW;
    }
    return y;
  };
  const total = (y: number, text: string, base: number | null, quota: number): number => {
    label(y, text, { bold: true, size: 7.5 });
    if (base !== null) box(y, 'base', base, b[base], { always: true });
    box(y, 'quota', quota, b[quota], { always: true });
    return y + ROW + 8;
  };

  // ── Page 1: identification ──
  pdf.addPage();
  pdf.rect(L, 28, 110, 56, { fill: LIGHT, stroke: null });
  pdf.text(L + 8, 50, 'Agencia Tributaria', { size: 10, bold: true });
  pdf.text(L + 8, 66, 'sede.agenciatributaria.gob.es', { size: 6.5, color: GREY });
  pdf.rect(L + 112, 28, 250, 56, { fill: GREEN, stroke: null });
  pdf.text(L + 122, 48, 'Impuesto sobre el Valor Añadido', { size: 12, bold: true, color: [1, 1, 1] });
  pdf.text(L + 122, 63, 'Declaración-Resumen anual', { size: 9, bold: true, color: [1, 1, 1] });
  pdf.rect(L + 364, 28, R - L - 364, 56, { fill: LIGHT, stroke: null });
  pdf.text(L + 372, 44, 'Modelo', { size: 8, bold: true });
  pdf.text(L + 372, 74, '390', { size: 28, bold: true });
  frame(110, 220);
  section(104, 'Sujeto pasivo (1)', 110);
  pdf.text(R - 150, 126, 'Ejercicio', { size: 7.5 });
  pdf.rect(R - 100, 116, 40, 14, { stroke: GRID, width: 0.5 });
  pdf.text(R - 80, 126, String(year), { size: 9, align: 'center' });
  pdf.text(L + 4, 146, 'NIF', { size: 6.5, color: GREY });
  pdf.rect(L + 4, 149, 110, 14, { stroke: GRID, width: 0.5 });
  pdf.text(L + 8, 159, nif, { size: 9 });
  pdf.text(L + 124, 146, 'Apellidos y nombre o Razón social', { size: 6.5, color: GREY });
  pdf.rect(L + 124, 149, R - L - 130, 14, { stroke: GRID, width: 0.5 });
  pdf.text(L + 128, 159, name, { size: 9 });
  pdf.text(L + 4, 190, 'Régimen general · sin marcas especiales de identificación.', { size: 7, color: GREY });
  note();

  // ── Page 2: issued VAT ──
  pdf.addPage();
  header('Pág. 2');
  frame(72, 330);
  section(66, 'Operaciones en régimen general (5)', 190);
  label(80, 'IVA devengado', { bold: true });
  pdf.text(COLS.base[1] + COLS.base[2] / 2, 90, 'Base imponible', { size: 7, align: 'center' });
  pdf.text(COLS.rate[1] + COLS.rate[2] / 2, 90, 'Tipo %', { size: 7, align: 'center' });
  pdf.text(COLS.quota[1] + COLS.quota[2] / 2, 90, 'Cuota devengada', { size: 7, align: 'center' });
  let y = 96;
  y = rateRows(y, 'Régimen ordinario', RATE_BOXES_390.issued) + 6;
  y = rateRows(y, 'Adquisiciones intracomunitarias de bienes', RATE_BOXES_390.intraGoods) + 6;
  y = rateRows(y, 'Adquisiciones intracomunitarias de servicios', RATE_BOXES_390.intraServices) + 8;
  label(y, 'Total bases y cuotas IVA', { bold: true, size: 7.5 });
  box(y, 'base', 33, b[33], { always: true }); box(y, 'quota', 34, b[34], { always: true }); y += ROW + 8;
  label(y, 'Total cuotas IVA y recargo de equivalencia', { bold: true, size: 7.5 });
  box(y, 'quota', 47, b[47], { always: true });
  note();

  // ── Page 3: deductible VAT ──
  pdf.addPage();
  header('Pág. 3');
  frame(72, 640);
  section(66, 'IVA deducible (5)', 150);
  pdf.text(COLS.base[1] + COLS.base[2] / 2, 88, 'Base imponible', { size: 7, align: 'center' });
  pdf.text(COLS.quota[1] + COLS.quota[2] / 2, 88, 'Cuota deducible', { size: 7, align: 'center' });
  y = 94;
  const blocks: [string, Record<number, [number, number]>, number, number][] = [
    ['Operaciones interiores corrientes', RATE_BOXES_390.domCurrent, 48, 49],
    ['Operaciones interiores de bienes de inversión', RATE_BOXES_390.domInvestment, 50, 51],
    ['Adquisiciones intracomunitarias de bienes corrientes', RATE_BOXES_390.dedGoods, 56, 57],
    ['Adquisiciones intracomunitarias de bienes de inversión', RATE_BOXES_390.dedInvestment, 58, 59],
    ['Adquisiciones intracomunitarias de servicios', RATE_BOXES_390.dedServices, 597, 598],
  ];
  for (const [title, set, tb, tq] of blocks) {
    y = rateRows(y, title, set);
    y = total(y, 'Total bases imponibles y cuotas deducibles', tb, tq);
  }
  y += 4;
  label(y, 'Suma de deducciones (49 + 513 + 51 + 521 + 53 + 55 + 57 + 59 + 598 + 61 + 661 + 62 + 652 + 63 + 522)', { bold: true, size: 7 });
  box(y, 'single', 64, b[64], { always: true }); y += ROW + 8;
  label(y, 'Resultado régimen general (47 - 64)', { bold: true, size: 8 });
  box(y, 'single', 65, b[65], { always: true });
  note();

  // ── Page 4: annual result, results of the returns and volume of operations ──
  pdf.addPage();
  header('Pág. 6');
  frame(72, 190);
  section(66, 'Resultado liquidación anual (7)', 170);
  y = 82;
  const single = (text: string, num: number, always = false) => {
    label(y, text, { size: 7.5 }); box(y, 'single', num, b[num], { always }); y += ROW + 4;
  };
  single('Suma de resultados (65 + 83 + 658)', 84, true);
  single('Compensación de cuotas del ejercicio anterior', 85);
  single('Resultado de la liquidación (84 + 659 - 85)', 86, true);

  frame(212, 290);
  section(206, 'Resultado de las liquidaciones (9)', 170);
  y = 222;
  single('Si el resultado del último periodo es a compensar: importe', 97);
  single('Cuotas pendientes de compensación generadas en el ejercicio', 662);

  frame(312, 400);
  section(306, 'Volumen de operaciones (10)', 150);
  y = 322;
  single('Operaciones en régimen general', 99);
  single('Entregas intracomunitarias de bienes y servicios', 103);
  single('Total volumen de operaciones', 108, true);
  note();

  return pdf.build(`Modelo 390 ${year}`);
}
