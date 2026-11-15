import { A4, PdfBuilder, Rgb } from './pdf';
import { fmtEs } from './modelo303-pdf';
import { Modelo130 } from './irpf130';

export interface Modelo130PdfInput {
  year: number;
  quarter: number;
  nif: string;
  firstName: string;
  surname: string;
  iban: string;
  data: Modelo130;
}

const BLUE: Rgb = [0.12, 0.30, 0.55];
const LIGHT: Rgb = [0.88, 0.91, 0.96];
const GREY: Rgb = [0.35, 0.35, 0.35];
const GRID: Rgb = [0.45, 0.45, 0.45];
const L = 38;
const R = A4.w - 38;
const NUM_X = 466, NUM_W = 24, VAL_X = 490, VAL_W = R - VAL_X;
const ROW = 14;

/** Builds the 1-page "modelo 130" draft (same boxes as the AEAT form) with the computed amounts. */
export function buildModelo130Pdf(input: Modelo130PdfInput): Uint8Array {
  const { year, quarter, nif, firstName, surname, iban, data } = input;
  const b = data.b;
  const pdf = new PdfBuilder().addPage();

  // ── Header ──
  pdf.rect(L, 28, 110, 56, { fill: LIGHT, stroke: null });
  pdf.text(L + 8, 50, 'Agencia Tributaria', { size: 10, bold: true });
  pdf.text(L + 8, 66, 'sede.agenciatributaria.gob.es', { size: 6.5, color: GREY });
  pdf.rect(L + 112, 28, 288, 56, { fill: BLUE, stroke: null });
  pdf.text(L + 122, 46, 'Impuesto sobre la Renta de las Personas Físicas', { size: 11, bold: true, color: [1, 1, 1] });
  pdf.text(L + 122, 60, 'Actividades económicas en estimación directa', { size: 8.5, bold: true, color: [1, 1, 1] });
  pdf.text(L + 122, 76, 'Pago fraccionado · Autoliquidación', { size: 10, bold: true, color: [1, 1, 1] });
  pdf.rect(L + 402, 28, R - L - 402, 56, { fill: LIGHT, stroke: null });
  pdf.text(L + 410, 44, 'Modelo', { size: 8, bold: true });
  pdf.text(L + 410, 74, '130', { size: 28, bold: true });

  // ── Declarante / devengo ──
  pdf.rect(L, 96, R - L, 84, { stroke: BLUE, width: 1.2 });
  pdf.rect(L, 90, 90, 13, { fill: BLUE, stroke: null });
  pdf.text(L + 6, 99.5, 'Declarante (1)', { size: 8, bold: true, color: [1, 1, 1] });
  const field = (x: number, top: number, w: number, label: string, value: string) => {
    pdf.text(x, top + 6, label, { size: 6.5, color: GREY });
    pdf.rect(x, top + 9, w, 14, { stroke: GRID, width: 0.5 });
    pdf.text(x + 4, top + 19.5, value, { size: 9 });
  };
  field(L + 8, 106, 120, 'NIF', nif);
  field(L + 140, 106, 150, 'Nombre', firstName);
  field(L + 8, 138, 282, 'Apellidos', surname);
  pdf.rect(L + 330, 106, R - L - 338, 36, { fill: LIGHT, stroke: null });
  pdf.text(L + 336, 118, 'Devengo (2)', { size: 8, bold: true, color: BLUE });
  pdf.text(L + 336, 134, 'Ejercicio', { size: 7.5 });
  pdf.rect(L + 376, 124, 44, 14, { stroke: GRID, width: 0.5 });
  pdf.text(L + 398, 134.5, String(year), { size: 9, align: 'center' });
  pdf.text(L + 428, 134, 'Período', { size: 7.5 });
  pdf.rect(L + 462, 124, 20, 14, { stroke: GRID, width: 0.5 });
  pdf.text(L + 472, 134.5, `${quarter}T`, { size: 9, align: 'center' });

  // ── Liquidación ──
  pdf.rect(L, 196, R - L, 440, { stroke: BLUE, width: 1.2 });
  pdf.rect(L, 190, 100, 13, { fill: BLUE, stroke: null });
  pdf.text(L + 6, 199.5, 'Liquidación (3)', { size: 8, bold: true, color: [1, 1, 1] });

  let y = 210;
  const heading = (s: string) => { pdf.text(L + 6, y + 8, s, { size: 8, bold: true }); y += ROW + 2; };
  const row = (label: string, num: number, opts: { bold?: boolean; indent?: number; always?: boolean; empty?: boolean } = {}) => {
    pdf.text(L + 8 + (opts.indent ?? 0), y + 9.5, label, { size: 7.5, bold: opts.bold });
    pdf.rect(NUM_X, y, NUM_W, ROW, { stroke: GRID, width: opts.bold ? 1 : 0.5 });
    pdf.text(NUM_X + 4, y + 9.5, String(num).padStart(2, '0'), { size: 6.5, color: GREY, bold: opts.bold });
    pdf.rect(VAL_X, y, VAL_W, ROW, { stroke: GRID, width: opts.bold ? 1 : 0.5 });
    const v = b[num] ?? 0;
    if (!opts.empty && (v !== 0 || opts.always)) pdf.text(R - 4, y + 10, fmtEs(v), { size: 9, bold: opts.bold, align: 'right' });
    y += ROW + 3;
  };
  const note = (s: string, indent = 0) => { pdf.text(L + 8 + indent, y + 8, s, { size: 7.5 }); y += ROW - 2; };

  heading('I. Actividades económicas en estimación directa, modalidad normal o simplificada (datos acumulados del año).');
  row('Ingresos computables correspondientes al conjunto de las actividades ejercidas ...', 1, { always: true });
  row('Gastos fiscalmente deducibles correspondientes al conjunto de las actividades ejercidas ...', 2, { always: true });
  row('Rendimiento neto (01 – 02). Si es negativo, consígnelo con signo menos (–) ...', 3, { always: true });
  row('20 por 100 del importe de la casilla 03, si es positivo (si es negativa, cero) ...', 4, { always: true });
  note('A deducir:');
  row('De los trimestres anteriores: suma de los importes positivos de la casilla 07 menos la suma de la 16 ...', 5, { indent: 14 });
  row('Retenciones e ingresos a cuenta soportados (del 1 de enero al último día del trimestre) ...', 6, { indent: 14 });
  row('Pago fraccionado previo del trimestre (04 – 05 – 06) ...', 7, { bold: true, always: true });
  y += 6;
  heading('II. Actividades agrícolas, ganaderas, forestales y pesqueras en estimación directa.');
  row('Volumen de ingresos del trimestre ...', 8, { empty: true });
  row('2 por 100 del importe de la casilla 08 ...', 9, { empty: true });
  row('A deducir: retenciones e ingresos a cuenta soportados en el trimestre ...', 10, { empty: true });
  row('Pago fraccionado previo del trimestre (09 – 10) ...', 11, { bold: true, empty: true });
  y += 6;
  heading('III. Total liquidación.');
  row('Suma de pagos fraccionados previos del trimestre (07 + 11). Si es negativa, cero ...', 12, { bold: true, always: true });
  row('A deducir: minoración por aplicación de la deducción del artículo 110.3 c) del Reglamento ...', 13);
  row('Diferencia (12 – 13). Si es negativa, consígnela con signo menos (–) ...', 14, { bold: true, always: true });
  note('A deducir (si la diferencia anterior es positiva y con el máximo de su importe):');
  row('Resultados negativos de trimestres anteriores ...', 15, { indent: 14 });
  row('Por destinar cantidades a la adquisición o rehabilitación de la vivienda habitual ...', 16, { indent: 14 });
  row('Total (14 – 15 – 16). Si es negativa, consígnela con signo menos (–) ...', 17, { bold: true, always: true });
  note('A deducir (exclusivamente en caso de autoliquidación complementaria):');
  row('Resultado a ingresar de anteriores autoliquidaciones (mismo concepto, ejercicio y período) ...', 18, { indent: 14 });
  row('Resultado de la autoliquidación (17 – 18) ...', 19, { bold: true, always: true });

  // ── Ingreso / checkboxes ──
  const boxTop = 658;
  pdf.rect(L, boxTop, 262, 96, { stroke: BLUE, width: 1.2 });
  pdf.rect(L, boxTop - 6, 70, 13, { fill: BLUE, stroke: null });
  pdf.text(L + 6, boxTop + 3.5, 'Ingreso (4)', { size: 8, bold: true, color: [1, 1, 1] });
  pdf.text(L + 8, boxTop + 22, 'Ingreso a favor del Tesoro Público (casilla 19)', { size: 7.5, bold: true });
  pdf.rect(L + 8, boxTop + 30, 18, 14, { stroke: GRID, width: 1 });
  pdf.text(L + 17, boxTop + 40.5, 'I', { size: 9, bold: true, align: 'center' });
  pdf.rect(L + 26, boxTop + 30, 120, 14, { stroke: GRID, width: 1 });
  if (data.toPay > 0) pdf.text(L + 142, boxTop + 40.5, fmtEs(data.toPay), { size: 9, align: 'right' });
  pdf.text(L + 8, boxTop + 58, 'Forma de pago', { size: 6.5, color: GREY });
  pdf.rect(L + 60, boxTop + 49, 150, 13, { stroke: GRID, width: 0.5 });
  if (data.toPay > 0 && iban) pdf.text(L + 64, boxTop + 59, 'Domiciliación', { size: 8.5 });
  pdf.text(L + 8, boxTop + 76, 'Código IBAN', { size: 6.5, color: GREY });
  pdf.rect(L + 60, boxTop + 67, 190, 13, { stroke: GRID, width: 0.5 });
  if (data.toPay > 0 && iban) pdf.text(L + 64, boxTop + 77, iban, { size: 8.5 });

  const check = (x: number, top: number, label: string, checked: boolean) => {
    pdf.rect(x, top, 11, 11, { stroke: GRID, width: 0.8 });
    if (checked) pdf.text(x + 5.5, top + 9, 'X', { size: 9, bold: true, align: 'center' });
    pdf.text(x + 18, top + 9, label, { size: 7.5, bold: true });
  };
  pdf.rect(L + 272, boxTop, R - L - 272, 96, { stroke: BLUE, width: 1.2 });
  pdf.rect(L + 272, boxTop - 6, 80, 13, { fill: BLUE, stroke: null });
  pdf.text(L + 278, boxTop + 3.5, 'Opciones (5, 6, 7)', { size: 8, bold: true, color: [1, 1, 1] });
  check(L + 282, boxTop + 18, 'A deducir en los siguientes pagos fraccionados', data.negative > 0 && quarter < 4);
  check(L + 282, boxTop + 42, 'Autoliquidación negativa', data.negative > 0 && quarter === 4);
  check(L + 282, boxTop + 66, 'Autoliquidación complementaria', false);

  pdf.text(A4.w / 2, 790, 'Borrador orientativo generado por la aplicación. No válido para su presentación.',
    { size: 7, color: GREY, align: 'center' });
  return pdf.build(`Modelo 130 ${year} ${quarter}T`);
}
