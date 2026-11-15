import { VatInvoice } from './vat303';
import { computeModelo390 } from './vat390';
import { buildModelo390Pdf } from './modelo390-pdf';
import { YEAR_2025 } from './vat390-fixtures';

const inv = (o: Partial<VatInvoice>): VatInvoice => ({ ID: 1, INVOICE_DATE: '2025-02-10', INVOICE_YEAR: 2025, INVOICE_QUARTER: 1, TYPE: 'GASTO', CONCEPT: 'BUY',
  STATUS: 'PRESENTADO_T1', VAT_RATE: 0, VAT_AMOUNT: '0.00', BASE_AMOUNT: '0.00', INTRA_COMMUNITY: 0, DOCUMENT: 'x.pdf', ...o });

describe('modelo 390 draft', () => {
  it('reproduces the real 2025 annual summary (goods stated by the user, last quarter result stated)', () => {
    const d = computeModelo390(YEAR_2025, { goods: 29.99, box97: 155 });
    expect(d.b).toMatchObject({
      25: 29.99, 26: 6.3, 551: 1546.24, 552: 324.71, 33: 1576.23, 34: 331.01, 47: 331.01,
      605: 1016.76, 606: 213.57, 48: 1016.76, 49: 213.57, 613: 547.93, 614: 115.06, 50: 547.93, 51: 115.06,
      629: 29.99, 630: 6.3, 56: 29.99, 57: 6.3, 637: 1546.24, 638: 324.71, 597: 1546.24, 598: 324.71,
      64: 659.64, 65: -328.63, 84: -328.63, 86: -328.63, 97: 155, 662: 173.63, 99: 0, 103: 108487.5, 108: 108487.5,
    });
    expect(d.warnings).toEqual([]);
  });

  it('takes expenses as services and assets as investment goods unless told otherwise', () => {
    const d = computeModelo390([
      inv({ BASE_AMOUNT: '100.00', INTRA_COMMUNITY: 1 }),
      inv({ TYPE: 'ACTIVO', BASE_AMOUNT: '200.00', INTRA_COMMUNITY: 1 }),
    ]);
    expect([d.b[551], d.b[25], d.b[633], d.b[637]]).toEqual([100, 200, 200, 100]);
    expect([d.b[34], d.b[64], d.b[65]]).toEqual([63, 63, 0]);
  });

  it('puts each intra-community expense where its invoice says (goods or services); the typed ones ignore the manual amount', () => {
    const rows = [
      inv({ BASE_AMOUNT: '100.00', INTRA_COMMUNITY: 1, INTRA_TYPE: 'GOOD' }),
      inv({ ID: 2, BASE_AMOUNT: '40.00', INTRA_COMMUNITY: 1, INTRA_TYPE: 'SERVICE' }),
      inv({ ID: 3, BASE_AMOUNT: '10.00', INTRA_COMMUNITY: 1 }),          // not stated: services by default
    ];
    const d = computeModelo390(rows, { goods: 999 });                      // can only move the untyped 10, never the typed ones
    expect([d.b[25], d.b[551], d.b[629], d.b[637]]).toEqual([110, 40, 110, 40]);
    const none = computeModelo390(rows);
    expect([none.b[25], none.b[551]]).toEqual([100, 50]);
  });

  it('keeps the invoices each box is made of (to list them under the legend)', () => {
    const good = inv({ ID: 1, BASE_AMOUNT: '100.00', INTRA_COMMUNITY: 1, INTRA_TYPE: 'GOOD' });
    const service = inv({ ID: 2, BASE_AMOUNT: '40.00', INTRA_COMMUNITY: 1, INTRA_TYPE: 'SERVICE' });
    const sale = inv({ ID: 3, TYPE: 'INGRESO', BASE_AMOUNT: '10.00', VAT_RATE: 21, VAT_AMOUNT: '2.10' });
    const d = computeModelo390([good, service, sale]);
    expect(d.sources[25]).toEqual([good]);
    expect(d.sources[26]).toEqual([good]);
    expect(d.sources[551]).toEqual([service]);
    expect(d.sources[5]).toEqual([sale]);
    expect(d.sources[629]).toEqual([good]);
  });

  it('adds the issued VAT by rate and its volume of operations', () => {
    const d = computeModelo390([
      inv({ TYPE: 'INGRESO', BASE_AMOUNT: '100.00', VAT_RATE: 21, VAT_AMOUNT: '21.00' }),
      inv({ TYPE: 'INGRESO', BASE_AMOUNT: '50.00', VAT_RATE: 10, VAT_AMOUNT: '5.00' }),
    ]);
    expect([d.b[5], d.b[6], d.b[3], d.b[4], d.b[99], d.b[108], d.b[65]]).toEqual([100, 21, 50, 5, 150, 150, 26]);
    expect([d.b[97], d.b[662]]).toEqual([0, 0]);          // a result to pay offsets nothing
  });

  it('warns about rates it cannot place and uses the last quarter for box 97', () => {
    const d = computeModelo390([
      inv({ TYPE: 'INGRESO', BASE_AMOUNT: '100.00', VAT_RATE: 7, VAT_AMOUNT: '7.00' }),
      inv({ BASE_AMOUNT: '100.00', VAT_RATE: 21, VAT_AMOUNT: '21.00', STATUS: 'PRESENTADO_T4', INVOICE_QUARTER: 4 }),
      inv({ BASE_AMOUNT: '100.00', VAT_RATE: 21, VAT_AMOUNT: '21.00' }),
    ]);
    expect(d.warnings.map(w => w.reason)).toEqual(['W_RATE']);
    expect([d.b[65], d.b[97], d.b[662]]).toEqual([-42, 21, 21]);
  });

  it('builds a well-formed 4-page PDF with the amounts', () => {
    const d = computeModelo390(YEAR_2025, { goods: 29.99, box97: 155 });
    const bytes = buildModelo390Pdf({ year: 2025, nif: '12345678Z', name: 'GARCIA LOPEZ MARIA', data: d });
    const text = Array.from(bytes, b => String.fromCharCode(b)).join('');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 4');
    for (const s of ['(1.576,23)', '(331,01)', '(-328,63)', '(108.487,50)']) expect(text).toContain(s);
  });
});
