import { A4, PdfBuilder, Rgb } from './pdf';
import { Modelo303 } from './vat303';

export interface Modelo303PdfInput {
  year: number;
  quarter: number;
  nif: string;
  name: string;
  data: Modelo303;
}

const GREEN: Rgb = [0.62, 0.70, 0.38];
const LIGHT: Rgb = [0.90, 0.93, 0.80];
const GREY: Rgb = [0.35, 0.35, 0.35];
const GRID: Rgb = [0.45, 0.45, 0.45];

const L = 38;                    // left margin
const R = A4.w - 38;             // right edge

/** 1234.5 → "1.234,50" (Spanish format, like the AEAT form). */
export function fmtEs(v: number): string {
  const [int, dec] = Math.abs(v).toFixed(2).split('.');
  return `${v < 0 ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
}

type Kind = 'base' | 'rate' | 'quota' | 'single';

// Column geometry of the numbered boxes: [x of the number cell, x of the value cell, width of the value cell]
const COLS: Record<Kind, [number, number, number]> = {
  base:   [318, 340, 70],
  rate:   [414, 436, 40],
  quota:  [480, 502, 55],
  single: [440, 462, 95],
};
const NUM_W = 22;
const ROW = 13;

class Page303 {
  constructor(private pdf: PdfBuilder) {}

  /** Numbered box: small cell with the box number and a value cell (right aligned). */
  box(top: number, kind: Kind, num: number | string, value?: number | string, opts: { always?: boolean; grey?: boolean; at?: [number, number, number] } = {}) {
    const [nx, vx, vw] = opts.at ?? COLS[kind];
    const p = this.pdf;
    p.rect(nx, top, NUM_W, ROW, { stroke: GRID, width: 0.5 });
    p.text(nx + 3, top + 9, String(num), { size: 6.5, color: GREY });
    p.rect(vx, top, vw, ROW, { stroke: GRID, width: 0.5, fill: opts.grey ? [0.82, 0.82, 0.82] : undefined });
    if (value === undefined || value === '' || opts.grey) return;
    if (typeof value === 'number' && value === 0 && !opts.always) return;
    p.text(vx + vw - 3, top + 9.5, typeof value === 'number' ? fmtEs(value) : value, { size: 8.5, align: 'right' });
  }

  section(top: number, label: string, width = 110) {
    this.pdf.rect(L, top, width, 13, { fill: GREEN, stroke: null });
    this.pdf.text(L + 6, top + 9.5, label, { size: 8, bold: true, color: [1, 1, 1] });
  }

  frame(top: number, bottom: number) {
    this.pdf.rect(L - 3, top, R - L + 6, bottom - top, { stroke: GREEN, width: 1.2 });
  }

  label(top: number, s: string, o: { bold?: boolean; size?: number; x?: number } = {}) {
    this.pdf.text(o.x ?? L + 4, top + 9.5, s, { size: o.size ?? 8, bold: o.bold });
  }

  header(year: number, quarter: number, nif: string, name: string, pageTitle?: string) {
    const p = this.pdf;
    if (!pageTitle) {
      p.rect(L, 28, 110, 56, { fill: LIGHT, stroke: null });
      p.text(L + 8, 50, 'Agencia Tributaria', { size: 10, bold: true });
      p.text(L + 8, 66, 'sede.agenciatributaria.gob.es', { size: 6.5, color: GREY });
      p.rect(L + 112, 28, 250, 56, { fill: GREEN, stroke: null });
      p.text(L + 122, 48, 'Impuesto sobre el Valor Añadido', { size: 12, bold: true, color: [1, 1, 1] });
      p.text(L + 122, 63, 'Autoliquidación', { size: 9, bold: true, color: [1, 1, 1] });
      p.rect(L + 364, 28, R - L - 364, 56, { fill: LIGHT, stroke: null });
      p.text(L + 372, 44, 'Modelo', { size: 8, bold: true });
      p.text(L + 372, 74, '303', { size: 28, bold: true });
    } else {
      p.rect(L, 28, R - L, 26, { fill: LIGHT, stroke: null });
      p.text(L + 6, 40, 'Modelo', { size: 7 });
      p.text(L + 6, 50, '303', { size: 12, bold: true });
      p.text(L + 60, 36, 'NIF', { size: 6.5, color: GREY });
      p.text(L + 60, 48, nif, { size: 9 });
      p.text(L + 150, 36, 'Apellidos y Nombre o Razón social', { size: 6.5, color: GREY });
      p.text(L + 150, 48, name, { size: 9 });
      p.rect(R - 66, 34, 62, 14, { fill: GREEN, stroke: null });
      p.text(R - 35, 44, pageTitle, { size: 8, bold: true, color: [1, 1, 1], align: 'center' });
      return;
    }
    p.rect(L, 92, R - L, 78, { stroke: GREEN, width: 1.2 });
    this.section(88, 'Identificación (1)');
    p.rect(R - 215, 96, 215 - 4, 16, { fill: GREEN, stroke: null });
    p.text(R - 208, 107, 'Devengo (2)', { size: 8, bold: true, color: [1, 1, 1] });
    p.text(R - 138, 107, 'Ejercicio', { size: 7.5 });
    p.rect(R - 100, 97, 40, 14, { stroke: GRID, width: 0.5 });
    p.text(R - 80, 107, String(year), { size: 9, align: 'center' });
    p.text(R - 55, 107, 'Período', { size: 7.5 });
    p.rect(R - 22, 97, 18, 14, { stroke: GRID, width: 0.5 });
    p.text(R - 13, 107, `${quarter}T`, { size: 8.5, align: 'center' });
    p.text(L + 4, 124, 'NIF', { size: 6.5, color: GREY });
    p.rect(L + 4, 127, 110, 14, { stroke: GRID, width: 0.5 });
    p.text(L + 8, 137, nif, { size: 9 });
    p.text(L + 124, 124, 'Apellidos y nombre o Razón social', { size: 6.5, color: GREY });
    p.rect(L + 124, 127, R - L - 130, 14, { stroke: GRID, width: 0.5 });
    p.text(L + 128, 137, name, { size: 9 });
    p.text(L + 4, 158, 'Régimen general · sin marcas especiales de identificación.', { size: 7, color: GREY });
  }
}

/** Builds the 3-page "modelo 303" draft (same boxes as the AEAT form) with the computed amounts. */
export function buildModelo303Pdf(input: Modelo303PdfInput): Uint8Array {
  const { year, quarter, nif, name, data } = input;
  const b = data.b;
  const pdf = new PdfBuilder();
  const pg = new Page303(pdf);
  const note = (y: number) =>
    pdf.text(A4.w / 2, y, 'Borrador orientativo generado por la aplicación. No válido para su presentación.',
      { size: 7, color: GREY, align: 'center' });

  // ── Page 1: identification, issued VAT, deductible VAT ──
  pdf.addPage();
  pg.header(year, quarter, nif, name);

  pg.frame(188, 640);
  pg.section(182, 'Liquidación (3)');
  pg.section(196, 'Régimen general', 100);
  pg.label(214, 'IVA devengado', { bold: true });
  pdf.text(COLS.base[1] + 35, 220, 'Base imponible', { size: 7, align: 'center' });
  pdf.text(COLS.rate[1] + 20, 220, 'Tipo %', { size: 7, align: 'center' });
  pdf.text(COLS.quota[1] + 27, 220, 'Cuota', { size: 7, align: 'center' });

  let y = 224;
  const rateRow = (label: string, base: number, rate: number, quota: number, rateText: string) => {
    pg.label(y, label);
    pg.box(y, 'base', base, b[base]);
    pg.box(y, 'rate', rate, rateText, { always: true });
    pg.box(y, 'quota', quota, b[quota]);
    y += ROW;
  };
  // 150/151/152 (0,5 %) is not used: printed empty like in the official form.
  pg.box(y, 'base', 150); pg.box(y, 'rate', 151); pg.box(y, 'quota', 152); y += ROW;
  pg.label(y + 1, 'Régimen general ..............................................................');
  rateRow('', 1, 2, 3, '4,00');
  rateRow('', 153, 154, 155, '5,00');
  rateRow('', 4, 5, 6, '10,00');
  rateRow('', 7, 8, 9, '21,00');

  pg.label(y, 'Adquisiciones intracomunitarias de bienes y servicios ........');
  pg.box(y, 'base', 10, b[10]); pg.box(y, 'rate', '', '', { grey: true }); pg.box(y, 'quota', 11, b[11]); y += ROW;
  pg.label(y, 'Otras operaciones con inversión del sujeto pasivo (excepto adq. intracom.) ...', { size: 7 });
  pg.box(y, 'base', 12); pg.box(y, 'quota', 13); y += ROW;
  pg.label(y, 'Modificación bases y cuotas ..............................................');
  pg.box(y, 'base', 14); pg.box(y, 'quota', 15); y += ROW;
  pg.label(y, 'Recargo equivalencia ........................................................');
  for (const [bs, rt, q, text] of [[156, 157, 158, '1,75'], [16, 17, 18, ''], [19, 20, 21, '1,40'], [22, 23, 24, '5,20']] as const) {
    pg.box(y, 'base', bs); pg.box(y, 'rate', rt, text, { always: true }); pg.box(y, 'quota', q); y += ROW;
  }
  pg.label(y, 'Modificaciones bases y cuotas del recargo de equivalencia .....');
  pg.box(y, 'base', 25); pg.box(y, 'rate', '', '', { grey: true }); pg.box(y, 'quota', 26); y += ROW + 6;

  pg.label(y, 'Total cuota devengada (152 + 03 + 155 + 06 + 09 + 11 + 13 + 15 + 158 + 18 + 21 + 24 + 26) ...........', { bold: true, size: 7 });
  pg.box(y, 'quota', 27, b[27], { always: true }); y += ROW + 14;

  pdf.line(L - 3, y - 6, R + 3, y - 6, GREEN, 1.2);
  pg.label(y, 'IVA deducible', { bold: true });
  pdf.text(COLS.base[1] + 35, y + 6, 'Base', { size: 7, align: 'center' });
  pdf.text(COLS.quota[1] + 27, y + 6, 'Cuota', { size: 7, align: 'center' });
  y += 12;
  const dedRow = (label: string, base: number | null, quota: number) => {
    pg.label(y, label);
    if (base !== null) pg.box(y, 'base', base, b[base]);
    pg.box(y, 'quota', quota, b[quota]);
    y += ROW;
  };
  dedRow('Por cuotas soportadas en operaciones interiores corrientes ...', 28, 29);
  dedRow('Por cuotas soportadas en operaciones interiores con bienes de inversión ...', 30, 31);
  dedRow('Por cuotas soportadas en las importaciones de bienes corrientes ...', 32, 33);
  dedRow('Por cuotas soportadas en las importaciones de bienes de inversión ...', 34, 35);
  dedRow('En adquisiciones intracomunitarias de bienes y servicios corrientes ...', 36, 37);
  dedRow('En adquisiciones intracomunitarias de bienes de inversión ...', 38, 39);
  dedRow('Rectificación de deducciones ...', 40, 41);
  for (const [label, num] of [['Compensaciones Régimen Especial A.G. y P.', 42], ['Regularización bienes de inversión', 43],
    ['Regularización por aplicación del porcentaje definitivo de prorrata', 44]] as const) {
    pg.label(y, label + ' ...'); pg.box(y, 'quota', num, b[num]); y += ROW;
  }
  y += 4;
  pg.label(y, 'Total a deducir (29 + 31 + 33 + 35 + 37 + 39 + 41 + 42 + 43 + 44) ......', { bold: true, size: 7.5 });
  pg.box(y, 'quota', 45, b[45], { always: true }); y += ROW + 10;
  pdf.line(L - 3, y - 4, R + 3, y - 4, GREEN, 1.2);
  pg.label(y + 2, 'Resultado régimen general (27 - 45) ..............................................', { bold: true, size: 8 });
  pg.box(y + 2, 'quota', 46, b[46], { always: true });
  note(790);

  // ── Page 2: additional information and result ──
  pdf.addPage();
  pg.header(year, quarter, nif, name, 'Página 3');
  pg.frame(72, 222);
  pg.section(66, 'Información adicional', 130);
  y = 82;
  const single = (label: string, num: number, always = false) => {
    pg.label(y, label); pg.box(y, 'single', num, b[num], { always }); y += ROW + 3;
  };
  single('Entregas intracomunitarias de bienes y servicios ...', 59);
  single('Exportaciones y operaciones asimiladas ...', 60);
  single('Operaciones no sujetas por reglas de localización (excepto las incluidas en la casilla 123) ...', 120);
  single('Operaciones sujetas con inversión del sujeto pasivo ...', 122);
  single('Operaciones no sujetas por reglas de localización acogidas a ventanilla única ...', 123);
  single('Operaciones sujetas y acogidas a los regímenes especiales de ventanilla única ...', 124);
  pg.label(y, 'Criterio de caja: operaciones devengadas por regla general ...', { size: 7 });
  pg.box(y, 'base', 62); pg.box(y, 'quota', 63); y += ROW + 3;
  pg.label(y, 'Criterio de caja: adquisiciones a las que afecta ...', { size: 7 });
  pg.box(y, 'base', 74); pg.box(y, 'quota', 75);

  pg.frame(244, 462);
  pg.section(238, 'Resultado', 90);
  y = 254;
  const res = (label: string, num: number, always = false) => {
    pg.label(y, label); pg.box(y, 'single', num, b[num], { always }); y += ROW + 4;
  };
  res('Regularización cuotas art. 80.Cinco.5ª LIVA ...', 76);
  res('Suma de resultados (46 + 58 + 76) ...', 64, true);
  pg.label(y, 'Atribuible a la Administración del Estado ...');
  pg.box(y, 'single', 65, '100,00', { always: true, at: [262, 284, 50] });
  pdf.text(338, y + 9.5, '%', { size: 8.5 });
  pg.box(y, 'single', 66, b[66], { always: true }); y += ROW + 4;
  res('IVA a la importación liquidado por la Aduana pendiente de ingreso ...', 77);
  res('Cuotas a compensar pendientes de periodos anteriores ...', 110);
  res('Cuotas a compensar de periodos anteriores aplicadas en este periodo ...', 78);
  res('Cuotas a compensar de periodos previos pendientes para periodos posteriores (110 - 78) ...', 87, b[110] > 0);
  pg.label(y, 'Resultado de la autoliquidación (66 + 77 - 78 + 68) ...', { bold: true });
  pg.box(y, 'single', 69, b[69], { always: true }); y += ROW + 4;
  res('Resultados a ingresar de anteriores autoliquidaciones ...', 70);
  res('Devoluciones acordadas por la Agencia Tributaria ...', 109);
  pg.label(y, 'Resultado (69 - 70 + 109) ...', { bold: true });
  pg.box(y, 'single', 71, b[71], { always: true });

  pdf.rect(L - 3, 484, R - L + 6, 34, { stroke: GREEN, width: 1.2 });
  pg.section(478, 'Sin actividad (4)', 120);
  pdf.text(L + 20, 505, 'Sin actividad', { size: 9 });
  pdf.rect(L + 100, 494, 12, 12, { stroke: GRID, width: 0.6 });
  note(790);

  // ── Page 3: compensation / payment / refund ──
  pdf.addPage();
  pg.header(year, quarter, nif, name, 'Página 6');
  pg.frame(72, 150);
  pg.section(66, 'Compensación (6)', 120);
  pg.label(86, 'Si resulta [71] negativa consignar el importe a compensar');
  pg.box(106, 'single', '72 C', data.toOffset);

  pg.frame(172, 240);
  pg.section(166, 'Ingreso (7)', 100);
  pg.label(186, 'Ingreso efectuado a favor del Tesoro Público, cuenta restringida de colaboración en la recaudación de la AEAT');
  pg.label(204, 'Importe:');
  pg.box(204, 'single', 'I', data.toPay);
  pg.label(224, 'IBAN');
  pdf.rect(L + 40, 215, 250, 14, { stroke: GRID, width: 0.5 });

  pg.frame(262, 400);
  pg.section(256, 'Devolución (8)', 110);
  pg.label(276, 'Importe a devolver mediante transferencia bancaria (solo en los casos en que proceda).');
  pg.box(294, 'single', '73 D');
  pg.label(316, 'IBAN (cuenta abierta en España)');
  pdf.rect(L + 4, 326, 290, 14, { stroke: GRID, width: 0.5 });
  note(790);

  return pdf.build(`Modelo 303 ${year} ${quarter}T`);
}
