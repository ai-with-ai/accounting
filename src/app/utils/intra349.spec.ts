import { computeModelo349, intraGroups } from './intra349';
import { buildModelo349Pdf } from './modelo349-pdf';
import { VatInvoice } from './vat303';

let id = 0;
const inv = (o: Partial<VatInvoice>): VatInvoice => ({
  ID: ++id, INVOICE_DATE: '2024-02-10', INVOICE_YEAR: 2024, INVOICE_QUARTER: 1, TYPE: 'GASTO', CONCEPT: 'BUY',
  STATUS: 'PRESENTADO_T1', VAT_RATE: 0, VAT_AMOUNT: '0.00', BASE_AMOUNT: '0.00', INTRA_COMMUNITY: 1, DOCUMENT: 'x.pdf', ...o,
});

/** Invoices behind the real 2024 T1 return: 3 operator lines, 24.228,75 in total. */
const Q1: VatInvoice[] = [
  inv({ CONCEPT: 'FENERO', BASE_AMOUNT: '60.00' }), inv({ CONCEPT: 'FENERO', BASE_AMOUNT: '60.00' }), inv({ CONCEPT: 'FENERO', BASE_AMOUNT: '60.00' }),
  inv({ TYPE: 'ACTIVO', CONCEPT: 'BUY', BASE_AMOUNT: '48.75' }),
  inv({ TYPE: 'INGRESO', CONCEPT: 'CARLOS', BASE_AMOUNT: '8625.00' }),
  inv({ TYPE: 'INGRESO', CONCEPT: 'CARLOS', BASE_AMOUNT: '7500.00' }),
  inv({ TYPE: 'INGRESO', CONCEPT: 'CARLOS', BASE_AMOUNT: '7875.00' }),
  // never counted:
  inv({ CONCEPT: 'SS', BASE_AMOUNT: '297.67', INTRA_COMMUNITY: 0 }),                                   // Social Security, domestic
  inv({ CONCEPT: 'BUY', BASE_AMOUNT: '15.95', VAT_RATE: 21, VAT_AMOUNT: '3.35', INTRA_COMMUNITY: 0 }),  // domestic, with VAT
  inv({ CONCEPT: 'BUY', BASE_AMOUNT: '14.86', INTRA_COMMUNITY: 0 }),                                    // not marked international
];

describe('modelo 349 keys by goods / services', () => {
  it('uses E/S for income and A/I for purchases, in separate lines per type', () => {
    const rows = [
      inv({ ID: 1, TYPE: 'INGRESO', INTRA_COMMUNITY: 1, INTRA_TYPE: 'GOOD', BASE_AMOUNT: '10.00' }),
      inv({ ID: 2, TYPE: 'INGRESO', INTRA_COMMUNITY: 1, INTRA_TYPE: 'SERVICE', BASE_AMOUNT: '20.00' }),
      inv({ ID: 3, TYPE: 'GASTO', INTRA_COMMUNITY: 1, INTRA_TYPE: 'SERVICE', BASE_AMOUNT: '30.00' }),
      inv({ ID: 4, TYPE: 'GASTO', INTRA_COMMUNITY: 1, INTRA_TYPE: 'GOOD', BASE_AMOUNT: '40.00' }),
      inv({ ID: 5, TYPE: 'GASTO', INTRA_COMMUNITY: 1, BASE_AMOUNT: '50.00' }),
    ].map(i => ({ ...i, VAT_AMOUNT: '0.00' }));
    const g = intraGroups(rows);
    expect(g.map(x => x.defaultClave).sort()).toEqual(['A', 'A', 'E', 'I', 'S']);
    expect(g.length).toBe(5);
  });
});

describe('modelo 349 draft', () => {
  it('groups only the international invoices without VAT: purchases first, then income', () => {
    const g = intraGroups(Q1);
    expect(g.map(x => [x.key, x.defaultClave, x.count, x.base])).toEqual([
      ['G:BUY', 'A', 1, 48.75],
      ['G:FENERO', 'A', 3, 180],
      ['I:CARLOS', 'S', 3, 24000],
    ]);
  });

  it('reproduces the totals of the real 2024 T1 return', () => {
    const d = computeModelo349(intraGroups(Q1), {});
    expect(d.operators).toBe(3);
    expect(d.amount).toBe(24228.75);
    expect(d.incomplete.length).toBe(3);
  });

  it('uses the operator entered for each group and lets the key be changed', () => {
    const d = computeModelo349(intraGroups(Q1), {
      'G:FENERO': { country: 'ie', nif: '9790982i', name: 'Fenero Outsourcing Limited' },
      'I:CARLOS': { country: 'IE', nif: '9790982I', name: 'FENERO OUTSOURCING LIMITED', clave: 'S' },
      'G:BUY': { country: 'DE', nif: '814584193', name: 'AMAZON EU, S.A.R.L.', clave: 'I' },
    });
    expect(d.incomplete).toEqual([]);
    const fenero = d.lines.find(l => l.key === 'G:FENERO')!;
    expect([fenero.country, fenero.nif, fenero.name, fenero.clave]).toEqual(['IE', '9790982I', 'FENERO OUTSOURCING LIMITED', 'A']);
    expect(d.lines.find(l => l.key === 'G:BUY')!.clave).toBe('I');
  });

  it('builds a well-formed PDF: a summary sheet plus one interior sheet per 8 operators', () => {
    const ops = {
      'G:FENERO': { country: 'IE', nif: '9790982I', name: 'FENERO OUTSOURCING LIMITED' },
      'I:CARLOS': { country: 'IE', nif: '9790982I', name: 'FENERO OUTSOURCING LIMITED' },
      'G:BUY': { country: 'DE', nif: '814584193', name: 'AMAZON EU, S.A.R.L.' },
    };
    const data = computeModelo349(intraGroups(Q1), ops);
    const bytes = buildModelo349Pdf({ year: 2024, quarter: 1, nif: '12345678Z', name: 'GARCIA LOPEZ MARIA',
      contactName: 'MARIA GARCIA LOPEZ', phone: '600000000', data });
    const text = Array.from(bytes, b => String.fromCharCode(b)).join('');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 2');
    expect(text).toContain('(24.228,75)');
    expect(text).toContain('(24.000,00)');
    expect(text).toContain('(180,00)');
    expect(text).toContain('(48,75)');
    expect(text).toContain('(AMAZON EU, S.A.R.L.)');
    expect(text).toContain('(600000000)');
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe('xref');

    const many = computeModelo349(Array.from({ length: 9 }, (_, k) => ({
      key: `G:C${k}`, concept: `C${k}`, side: 'GASTO' as const, defaultClave: 'A', count: 1, base: 10 })), {});
    const big = Array.from(buildModelo349Pdf({ year: 2024, quarter: 1, nif: '', name: '', contactName: '', phone: '', data: many }), b => String.fromCharCode(b)).join('');
    expect(big).toContain('/Count 3');   // summary + 2 interior sheets for 9 operators
  });
});
