import { computeModelo130 } from './irpf130';
import { buildModelo130Pdf } from './modelo130-pdf';
import { VatInvoice } from './vat303';

let id = 0;
const inv = (o: Partial<VatInvoice>): VatInvoice => ({
  ID: ++id, INVOICE_DATE: '2024-02-10', INVOICE_YEAR: 2024, INVOICE_QUARTER: 1, TYPE: 'GASTO', CONCEPT: 'BUY',
  STATUS: 'PRESENTADO_T1', VAT_RATE: 0, VAT_AMOUNT: '0.00', BASE_AMOUNT: '0.00', INTRA_COMMUNITY: 0, DOCUMENT: 'x.pdf', ...o,
});

/** Invoices of the real 2024 T1 return (modelo 130 filed for that quarter). */
const YEAR: VatInvoice[] = [
  inv({ TYPE: 'INGRESO', BASE_AMOUNT: '8625.00' }),
  inv({ TYPE: 'INGRESO', BASE_AMOUNT: '7500.00' }),
  inv({ TYPE: 'INGRESO', BASE_AMOUNT: '7875.00' }),
  inv({ BASE_AMOUNT: '60.00' }), inv({ BASE_AMOUNT: '60.00' }), inv({ BASE_AMOUNT: '60.00' }),
  inv({ BASE_AMOUNT: '15.95', VAT_RATE: 21, VAT_AMOUNT: '3.35' }),
  inv({ BASE_AMOUNT: '86.66', CONCEPT: 'SS' }), inv({ BASE_AMOUNT: '86.66', CONCEPT: 'SS' }), inv({ BASE_AMOUNT: '297.67', CONCEPT: 'SS' }),
  inv({ TYPE: 'ACTIVO', BASE_AMOUNT: '48.75' }),                                                      // assets are not expenses here
  // Filed later: they must not enter the T1 return even though they are dated in the first quarter.
  inv({ CONCEPT: 'AUREN', STATUS: 'PRESENTADO_T4', VAT_RATE: 21, VAT_AMOUNT: '16.24', BASE_AMOUNT: '77.33' }),
];

describe('modelo 130 draft', () => {
  it('reproduces the real 2024 T1 return', () => {
    const d = computeModelo130(YEAR, 1, { reduction: 100 });
    expect(d.b[1]).toBe(24000);
    expect(d.b[2]).toBe(1833.59);
    expect(d.b[3]).toBe(22166.41);
    expect(d.b[4]).toBe(4433.28);
    expect(d.b[5]).toBe(0);
    expect(d.b[7]).toBe(4433.28);
    expect(d.b[12]).toBe(4433.28);
    expect(d.b[13]).toBe(100);
    expect(d.b[14]).toBe(4333.28);
    expect(d.b[17]).toBe(4333.28);
    expect(d.b[19]).toBe(4333.28);
    expect(d.toPay).toBe(4333.28);
    expect(d.negative).toBe(0);
  });

  it('can skip the 5 % of hard-to-document expenses', () => {
    const d = computeModelo130(YEAR, 1, { difficult: false });
    expect(d.b[2]).toBe(666.94);
    expect(d.b[3]).toBe(23333.06);
  });

  it('deducts the depreciation of an asset, prorated by days in use, and takes the 5 % after it', () => {
    const rows = [
      inv({ TYPE: 'INGRESO', BASE_AMOUNT: '10000.00' }),
      inv({ TYPE: 'ACTIVO', BASE_AMOUNT: '1000.00', AMORT_PCT: 25, INVOICE_DATE: '2024-01-01' }),
    ];
    const q1 = computeModelo130(rows, 1, { difficult: false });
    expect(q1.amort[rows[1].ID]).toBe(62.16);                      // 1000 × 25 % × 91 / 366
    expect(q1.b[2]).toBe(62.16);
    const t = computeModelo130(rows, 1);
    expect(t.b[2]).toBe(559.05);                          // 62.16 + 5 % × (10000 − 62.16)
    expect(computeModelo130(rows, 4, { difficult: false }).b[2]).toBe(250);
  });

  it('caps the 5 % at 2.000 € a year', () => {
    const d = computeModelo130([inv({ TYPE: 'INGRESO', BASE_AMOUNT: '100000.00' })], 1);
    expect(d.b[2]).toBe(2000);
  });

  it('accumulates and takes the earlier instalments into box 05', () => {
    const rows = [
      inv({ TYPE: 'INGRESO', BASE_AMOUNT: '10000.00', STATUS: 'PRESENTADO_T1' }),
      inv({ TYPE: 'INGRESO', BASE_AMOUNT: '10000.00', STATUS: 'PRESENTADO_T2' }),
    ];
    const t1 = computeModelo130(rows, 1, { difficult: false });
    const t2 = computeModelo130(rows, 2, { difficult: false });
    expect(t1.b[7]).toBe(2000);
    expect(t2.b[1]).toBe(20000);
    expect(t2.b[4]).toBe(4000);
    expect(t2.b[5]).toBe(2000);
    expect(t2.b[7]).toBe(2000);
    expect(computeModelo130(rows, 2, { difficult: false, prevPayments: 500 }).b[5]).toBe(500);
  });

  it('reports a negative result and never deducts more than a positive box 14', () => {
    const loss = computeModelo130([inv({ BASE_AMOUNT: '500.00' })], 1, { difficult: false });
    expect(loss.b[3]).toBe(-500);
    expect(loss.b[4]).toBe(0);
    expect(loss.b[12]).toBe(0);
    expect(loss.b[19]).toBe(0);
    const withNegatives = computeModelo130(YEAR, 1, { negativePrev: 99999 });
    expect(withNegatives.b[15]).toBe(withNegatives.b[14]);
    expect(withNegatives.b[19]).toBe(0);
  });

  it('builds a well-formed 1-page PDF with the amounts', () => {
    const data = computeModelo130(YEAR, 1, { reduction: 100 });
    const bytes = buildModelo130Pdf({ year: 2024, quarter: 1, nif: '12345678Z', firstName: 'CARLOS', surname: 'GARCIA LOPEZ',
      iban: 'ES0000000000000000000000', data });
    const text = Array.from(bytes, b => String.fromCharCode(b)).join('');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 1');
    expect(text).toContain('(24.000,00)');
    expect(text).toContain('(1.833,59)');
    expect(text).toContain('(4.433,28)');
    expect(text).toContain('(4.333,28)');
    expect(text).toContain('(ES0000000000000000000000)');
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe('xref');
  });
});
