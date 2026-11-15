import { buildModelo303Pdf, fmtEs } from './modelo303-pdf';
import { VatInvoice, computeModelo303, declarationQuarter, inVatPeriod } from './vat303';

let id = 0;
const inv = (o: Partial<VatInvoice>): VatInvoice => ({
  ID: ++id, INVOICE_DATE: '2024-02-10', INVOICE_YEAR: 2024, INVOICE_QUARTER: 1, TYPE: 'GASTO', CONCEPT: 'BUY',
  STATUS: 'PRESENTADO_T1', VAT_RATE: 0, VAT_AMOUNT: '0.00', BASE_AMOUNT: '0.00', INTRA_COMMUNITY: 0, DOCUMENT: 'x.pdf', ...o,
});

/** The invoices of the real 2024 T1 return (modelo 303 filed for that quarter). */
const Q1: VatInvoice[] = [
  inv({ TYPE: 'GASTO', CONCEPT: 'FENERO', BASE_AMOUNT: '60.00', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'INGRESO', CONCEPT: 'CARLOS', BASE_AMOUNT: '8625.00', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'INGRESO', CONCEPT: 'CARLOS', BASE_AMOUNT: '7500.00', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'ACTIVO', CONCEPT: 'BUY', BASE_AMOUNT: '48.75', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'GASTO', CONCEPT: 'BUY', BASE_AMOUNT: '15.95', VAT_RATE: 21, VAT_AMOUNT: '3.35' }),
  inv({ TYPE: 'GASTO', CONCEPT: 'FENERO', BASE_AMOUNT: '60.00', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'GASTO', CONCEPT: 'FENERO', BASE_AMOUNT: '60.00', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'INGRESO', CONCEPT: 'CARLOS', BASE_AMOUNT: '7875.00', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'GASTO', CONCEPT: 'SS', BASE_AMOUNT: '86.66' }),
  inv({ TYPE: 'GASTO', CONCEPT: 'SS', BASE_AMOUNT: '297.67' }),
];

describe('modelo 303 draft', () => {
  it('reproduces the real 2024 T1 return', () => {
    const d = computeModelo303(Q1, 482.78);
    expect(d.warnings).toEqual([]);
    expect(d.b[10]).toBe(228.75);
    expect(d.b[11]).toBe(48.04);
    expect(d.b[27]).toBe(48.04);
    expect(d.b[28]).toBe(15.95);
    expect(d.b[29]).toBe(3.35);
    expect(d.b[36]).toBe(180);
    expect(d.b[37]).toBe(37.8);
    expect(d.b[38]).toBe(48.75);
    expect(d.b[39]).toBe(10.24);
    expect(d.b[45]).toBe(51.39);
    expect(d.b[46]).toBe(-3.35);
    expect(d.b[59]).toBe(24000);
    expect(d.b[64]).toBe(-3.35);
    expect(d.b[66]).toBe(-3.35);
    expect(d.b[78]).toBe(0);
    expect(d.b[87]).toBe(482.78);
    expect(d.b[71]).toBe(-3.35);
    expect(d.toOffset).toBe(3.35);
    expect(d.toPay).toBe(0);
  });

  it('files an invoice in the quarter of its "Presentado" status, not of its date', () => {
    const auren = inv({ CONCEPT: 'AUREN', INVOICE_QUARTER: 1, STATUS: 'PRESENTADO_T4', VAT_RATE: 21, VAT_AMOUNT: '16.24', BASE_AMOUNT: '77.33' });
    expect(declarationQuarter(auren)).toBe(4);
    expect(inVatPeriod(auren, 2024, 1)).toBe(false);
    expect(inVatPeriod(auren, 2024, 4)).toBe(true);
    expect(declarationQuarter(inv({ STATUS: 'PENDING', INVOICE_QUARTER: 2 }))).toBe(2);
  });

  it('applies the carried-over quotas when the result is positive', () => {
    const rows = [inv({ TYPE: 'INGRESO', BASE_AMOUNT: '1000.00', VAT_RATE: 21, VAT_AMOUNT: '210.00' })];
    const d = computeModelo303(rows, 100);
    expect(d.b[7]).toBe(1000);
    expect(d.b[9]).toBe(210);
    expect(d.b[78]).toBe(100);
    expect(d.b[87]).toBe(0);
    expect(d.b[71]).toBe(110);
    expect(d.toPay).toBe(110);
  });

  it('warns about purchases without VAT that are not international, and ignores Social Security', () => {
    const d = computeModelo303([inv({ BASE_AMOUNT: '10.00' }), inv({ CONCEPT: 'SS', BASE_AMOUNT: '300.00' })]);
    expect(d.warnings.map(w => w.reason)).toEqual(['W_ZERO_VAT']);
    expect(d.b[10]).toBe(0);
  });

  it('formats amounts like the official form', () => {
    expect(fmtEs(24000)).toBe('24.000,00');
    expect(fmtEs(-3.35)).toBe('-3,35');
    expect(fmtEs(0.5)).toBe('0,50');
  });

  it('builds a well-formed 3-page PDF with the amounts', () => {
    const bytes = buildModelo303Pdf({ year: 2024, quarter: 1, nif: '12345678Z', name: 'GARCIA LOPEZ MARIA', data: computeModelo303(Q1, 482.78) });
    const text = Array.from(bytes, b => String.fromCharCode(b)).join('');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 3');
    expect(text).toContain('(24.000,00)');
    expect(text).toContain('(-3,35)');
    expect(text).toContain('(3,35)');
    expect(text).toContain('(12345678Z)');
    // xref offsets must point at the objects
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe('xref');
    const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]));
    offsets.forEach((o, i) => expect(text.slice(o, o + String(i + 1).length + 6)).toBe(`${i + 1} 0 obj`));
  });
});
