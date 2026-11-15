import { A4, PdfBuilder, Rgb } from './pdf';
import { fmtEs } from './modelo303-pdf';
import { Modelo349 } from './intra349';

export interface Modelo349PdfInput {
  year: number;
  quarter: number;
  nif: string;
  name: string;          // surname(s) and name, in that order
  contactName: string;
  phone: string;
  data: Modelo349;
}

const TEAL: Rgb = [0.40, 0.76, 0.62];
const LIGHT: Rgb = [0.88, 0.95, 0.91];
const GREY: Rgb = [0.35, 0.35, 0.35];
const GRID: Rgb = [0.45, 0.45, 0.45];
const L = 38;
const R = A4.w - 38;
const PER_SHEET = 8;

/** Builds the modelo 349 draft: a summary sheet plus one interior sheet for every 8 operator lines. */
export function buildModelo349Pdf(input: Modelo349PdfInput): Uint8Array {
  const { year, quarter, nif, name, contactName, phone, data } = input;
  const pdf = new PdfBuilder();
  const note = () => pdf.text(A4.w / 2, 818, 'Borrador orientativo generado por la aplicación. No válido para su presentación.',
    { size: 7, color: GREY, align: 'center' });
  const tag = (x: number, top: number, w: number, label: string) => {
    pdf.rect(x, top, w, 13, { fill: TEAL, stroke: null });
    pdf.text(x + 6, top + 9.5, label, { size: 8, bold: true, color: [1, 1, 1] });
  };
  const field = (x: number, top: number, w: number, label: string, value: string, opts: { right?: boolean } = {}) => {
    pdf.text(x, top + 6, label, { size: 6.5, color: GREY });
    pdf.rect(x, top + 9, w, 14, { stroke: GRID, width: 0.5 });
    if (value) {
      if (opts.right) pdf.text(x + w - 4, top + 19.5, value, { size: 9, align: 'right' });
      else pdf.text(x + 4, top + 19.5, value, { size: 9 });
    }
  };
  const check = (x: number, top: number, label: string) => {
    pdf.text(x, top + 9, label, { size: 7.5, bold: true });
    pdf.rect(x + 185, top, 11, 11, { stroke: GRID, width: 0.8 });
  };

  // ── Summary sheet ──
  pdf.addPage();
  pdf.rect(L, 28, 110, 62, { fill: LIGHT, stroke: null });
  pdf.text(L + 8, 54, 'Agencia Tributaria', { size: 10, bold: true });
  pdf.text(L + 8, 70, 'sede.agenciatributaria.gob.es', { size: 6.5, color: GREY });
  pdf.rect(L + 112, 28, 290, 62, { fill: TEAL, stroke: null });
  pdf.text(L + 122, 48, 'Declaración recapitulativa de operaciones', { size: 11, bold: true, color: [1, 1, 1] });
  pdf.text(L + 122, 62, 'intracomunitarias', { size: 11, bold: true, color: [1, 1, 1] });
  pdf.text(L + 122, 80, 'Art. 78 al 81 del Reglamento del IVA (R.D. 1624/1992)', { size: 7, bold: true, color: [1, 1, 1] });
  pdf.rect(L + 404, 28, R - L - 404, 62, { fill: LIGHT, stroke: null });
  pdf.text(L + 412, 44, 'Hoja Resumen', { size: 8, bold: true });
  pdf.text(L + 412, 80, '349', { size: 28, bold: true });

  pdf.rect(L, 112, 300, 96, { stroke: TEAL, width: 1.2 }); tag(L, 106, 70, 'Declarante');
  field(L + 8, 120, 120, 'N.º de identificación fiscal (NIF)', nif);
  field(L + 8, 148, 284, 'Apellidos y nombre (por este orden), denominación o razón social', name);
  field(L + 8, 176, 120, 'NIF del representante legal', '');
  pdf.rect(L + 312, 112, R - L - 312, 96, { stroke: TEAL, width: 1.2 }); tag(L + 312, 106, 70, 'Ejercicio');
  field(L + 322, 120, 90, 'Ejercicio (con 4 cifras)', String(year), { right: true });
  field(L + 322, 148, 90, 'Período', `${quarter}T`, { right: true });

  pdf.rect(L, 240, R - L, 62, { stroke: TEAL, width: 1.2 }); tag(L, 234, 150, 'Persona y teléfono de contacto');
  field(L + 8, 252, 330, 'Apellidos y nombre (por este orden) de la persona con quien relacionarse', contactName);
  field(L + 350, 252, 130, 'Teléfono de contacto', phone);

  pdf.rect(L, 334, R - L, 140, { stroke: TEAL, width: 1.2 }); tag(L, 328, 220, 'Resumen de los datos incluidos en la declaración');
  const summary = (top: number, label: string, num: string, value: string) => {
    pdf.text(L + 8, top + 11, label, { size: 8.5, bold: true });
    pdf.rect(R - 168, top, 24, 16, { fill: TEAL, stroke: null });
    pdf.text(R - 156, top + 11.5, num, { size: 7.5, bold: true, color: [1, 1, 1], align: 'center' });
    pdf.rect(R - 144, top, 134, 16, { stroke: GRID, width: 0.5 });
    if (value) pdf.text(R - 14, top + 12, value, { size: 9.5, align: 'right' });
  };
  summary(348, 'Número total de operadores intracomunitarios ...', '01', String(data.operators));
  summary(376, 'Importe de las operaciones intracomunitarias ...', '02', fmtEs(data.amount));
  summary(404, 'Número total de operadores intracomunitarios con rectificaciones ...', '03', '');
  summary(432, 'Importe de las rectificaciones ...', '04', '');

  pdf.rect(L, 506, R - L, 110, { stroke: TEAL, width: 1.2 }); tag(L, 500, 200, 'Declaración complementaria o sustitutiva');
  pdf.text(L + 8, 530, 'Marque "X" solo si esta declaración completa u omite operaciones de otra ya presentada del mismo período', { size: 7 });
  pdf.text(L + 8, 541, '(complementaria) o si anula y sustituye por completo a otra del mismo ejercicio (sustitutiva).', { size: 7 });
  check(L + 8, 556, 'Declaración complementaria ...');
  check(L + 8, 576, 'Declaración sustitutiva ...');
  field(L + 250, 560, 200, 'Número identificativo de la declaración anterior', '');
  note();

  // ── Interior sheets: 8 operators each ──
  const sheets = Math.max(1, Math.ceil(data.lines.length / PER_SHEET));
  for (let s = 0; s < sheets; s++) {
    pdf.addPage();
    pdf.rect(L, 28, R - L, 22, { fill: LIGHT, stroke: null });
    pdf.text(L + 6, 43, 'Agencia Tributaria', { size: 9, bold: true });
    pdf.text(L + 130, 43, 'Resumen operaciones con la Unión Europea · Relación de operaciones intracomunitarias', { size: 7.5, bold: true });
    pdf.text(R - 6, 43, `Hoja Interior ${s + 1}/${sheets} · 349`, { size: 8, bold: true, align: 'right' });
    pdf.rect(L, 64, R - L, 36, { stroke: TEAL, width: 1.2 }); tag(L, 58, 150, 'Datos identificativos de esta hoja');
    field(L + 8, 70, 100, 'NIF del declarante', nif);
    field(L + 120, 70, 50, 'Ejercicio', String(year));
    field(L + 180, 70, 40, 'Período', `${quarter}T`);

    for (let k = 0; k < PER_SHEET; k++) {
      const line = data.lines[s * PER_SHEET + k];
      const top = 118 + k * 85;
      pdf.rect(L, top + 6, R - L, 72, { stroke: TEAL, width: 1, fill: LIGHT });
      tag(L, top, 60, `Operador ${k + 1}`);
      const f = (x: number, y: number, w: number, label: string, value: string, right = false) => {
        pdf.text(x, y + 5, label, { size: 6, color: GREY });
        pdf.rect(x, y + 7, w, 13, { stroke: GRID, width: 0.5, fill: [1, 1, 1] });
        if (value) pdf.text(right ? x + w - 3 : x + 3, y + 17, value, { size: 8.5, align: right ? 'right' : 'left' });
      };
      f(L + 8, top + 18, 28, 'País', line?.country ?? '');
      f(L + 42, top + 18, 80, 'NIF comunitario', line?.nif ?? '');
      f(L + 128, top + 18, 245, 'Apellidos y nombre, denominación o razón social', line?.name ?? '');
      f(L + 380, top + 18, 18, 'Clave', line?.clave ?? '');
      f(L + 404, top + 18, R - L - 412, 'Base imponible', line ? fmtEs(line.base) : '', true);
      pdf.text(L + 8, top + 52, 'Solo con clave C: datos del operador final sustituto', { size: 6, color: GREY });
      f(L + 8, top + 50, 28, '', '');
      f(L + 42, top + 50, 80, '', '');
      f(L + 128, top + 50, 245, '', '');
    }
    note();
  }

  return pdf.build(`Modelo 349 ${year} ${quarter}T`);
}
