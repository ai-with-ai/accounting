import { buildModelo130Pdf } from './modelo130-pdf';
import { buildModelo303Pdf } from './modelo303-pdf';
import { buildModelo349Pdf } from './modelo349-pdf';
import { computeModelo130 } from './irpf130';
import { computeModelo349, intraGroups } from './intra349';
import { PdfJsLike, extractPdfItems } from './pdf-text';
import { parseSpanishAmount, parseTaxPdf } from './tax-pdf-parse';
import { PAGES_130, PAGES_303, PAGES_349, PAGES_390 } from './tax-pdf-fixtures';
import { buildModelo390Pdf } from './modelo390-pdf';
import { computeModelo390 } from './vat390';
import { YEAR_2025 } from './vat390-fixtures';
import { checkModel, readConsistency } from './tax-validate';
import { VatInvoice, computeModelo303 } from './vat303';

let id = 0;
const inv = (o: Partial<VatInvoice>): VatInvoice => ({
  ID: ++id, INVOICE_DATE: '2024-02-10', INVOICE_YEAR: 2024, INVOICE_QUARTER: 1, TYPE: 'GASTO', CONCEPT: 'BUY',
  STATUS: 'PRESENTADO_T1', VAT_RATE: 0, VAT_AMOUNT: '0.00', BASE_AMOUNT: '0.00', INTRA_COMMUNITY: 0, DOCUMENT: 'x.pdf', ...o,
});
const Q1: VatInvoice[] = [
  inv({ CONCEPT: 'FENERO', BASE_AMOUNT: '60.00', INTRA_COMMUNITY: 1 }), inv({ CONCEPT: 'FENERO', BASE_AMOUNT: '60.00', INTRA_COMMUNITY: 1 }),
  inv({ CONCEPT: 'FENERO', BASE_AMOUNT: '60.00', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'ACTIVO', BASE_AMOUNT: '48.75', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'INGRESO', CONCEPT: 'CARLOS', BASE_AMOUNT: '8625.00', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'INGRESO', CONCEPT: 'CARLOS', BASE_AMOUNT: '7500.00', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'INGRESO', CONCEPT: 'CARLOS', BASE_AMOUNT: '7875.00', INTRA_COMMUNITY: 1 }),
  inv({ BASE_AMOUNT: '15.95', VAT_RATE: 21, VAT_AMOUNT: '3.35' }),
  inv({ CONCEPT: 'SS', BASE_AMOUNT: '297.67' }),
];

describe('reading a tax form from the text layer of its PDF', () => {
  it('parses Spanish amounts', () => {
    expect(parseSpanishAmount('24.000,00')).toBe(24000);
    expect(parseSpanishAmount('-3,35')).toBe(-3.35);
    expect(parseSpanishAmount('3')).toBe(3);
    expect(parseSpanishAmount('1.833,59')).toBe(1833.59);
  });

  describe('the official AEAT drafts (positions of the real forms, personal data replaced)', () => {
    it('modelo 303: every amount lands in the box printed to its left, and the empty boxes stay empty', () => {
      const r = parseTaxPdf(PAGES_303);
      expect([r.model, r.year, r.period, r.nif]).toEqual(['303', 2024, '1T', '12345678Z']);
      expect(r.boxes).toMatchObject({
        10: 228.75, 11: 48.04, 27: 48.04, 28: 15.95, 29: 3.35, 36: 180, 37: 37.8, 38: 48.75, 39: 10.24,
        45: 51.39, 46: -3.35, 59: 24000, 64: -3.35, 66: -3.35, 69: -3.35, 71: -3.35, 87: 482.78, 110: 482.78,
      });
      for (const empty of [1, 3, 4, 6, 7, 9, 78, 120]) expect(r.boxes[empty]).toBeUndefined();   // the reader once put the 10/11 row here
      expect(readConsistency('303', r)).toEqual([]);
    });

    it('modelo 130', () => {
      const r = parseTaxPdf(PAGES_130);
      expect([r.model, r.year, r.period, r.nif]).toEqual(['130', 2024, '1T', '12345678Z']);
      expect(r.boxes).toEqual({ 1: 24000, 2: 1833.59, 3: 22166.41, 4: 4433.28, 7: 4433.28, 12: 4433.28, 13: 100, 14: 4333.28, 17: 4333.28, 19: 4333.28 });
      expect(readConsistency('130', r)).toEqual([]);
    });

    it('modelo 349: the summary boxes and every operator line', () => {
      const r = parseTaxPdf(PAGES_349);
      expect([r.model, r.year, r.period, r.nif]).toEqual(['349', 2024, '1T', '12345678Z']);
      expect(r.boxes).toEqual({ 1: 3, 2: 24228.75 });
      expect(r.operators).toEqual([
        { country: 'IE', nif: '9790982I', name: 'FENERO OUTSOURCING LIMITED', clave: 'A', base: 180 },
        { country: 'DE', nif: '814584193', name: 'AMAZON EU, S.A.R.L.', clave: 'A', base: 48.75 },
        { country: 'IE', nif: '9790982I', name: 'FENERO OUTSOURCING LIMITED', clave: 'S', base: 24000 },
      ]);
      expect(readConsistency('349', r)).toEqual([]);
    });

    it('modelo 390: the rate cells do not steal the amounts of the boxes next to them', () => {
      const r = parseTaxPdf(PAGES_390);
      expect([r.model, r.year, r.period, r.nif]).toEqual(['390', 2025, null, '12345678Z']);
      expect(r.boxes).toEqual({
        25: 29.99, 26: 6.3, 33: 1576.23, 34: 331.01, 47: 331.01, 48: 1016.76, 49: 213.57, 50: 547.93, 51: 115.06, 56: 29.99, 57: 6.3,
        64: 659.64, 65: -328.63, 84: -328.63, 86: -328.63, 97: 155, 103: 108487.5, 108: 108487.5, 551: 1546.24, 552: 324.71,
        597: 1546.24, 598: 324.71, 605: 1016.76, 606: 213.57, 613: 547.93, 614: 115.06, 629: 29.99, 630: 6.3, 637: 1546.24, 638: 324.71, 662: 173.63,
      });
      expect(readConsistency('390', r)).toEqual([]);
    });

    it('does not take the page numbers, the year or the period for amounts', () => {
      const r = parseTaxPdf(PAGES_303);
      expect(Object.values(r.boxes)).not.toContain(2024);
    });

    it('returns nothing recognisable for a document without the form text', () => {
      const r = parseTaxPdf([[{ str: 'Hola', x: 10, y: 10, h: 12, w: 20 }]]);
      expect(r).toEqual({ model: null, year: null, period: null, nif: null, boxes: {}, operators: [] });
    });
  });

  // The PDFs the app generates must be readable by the same reader (a user will surely drop one on the checker).
  describe('round trip: the PDFs generated by the app', () => {
    let lib: PdfJsLike;
    beforeAll(async () => { lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsLike; });
    const read = async (bytes: Uint8Array) => parseTaxPdf(await extractPdfItems(bytes, lib));

    it('modelo 303', async () => {
      const data = computeModelo303(Q1, 482.78);
      const r = await read(buildModelo303Pdf({ year: 2024, quarter: 1, nif: '12345678Z', name: 'GARCIA LOPEZ MARIA', data }));
      expect([r.model, r.year, r.period, r.nif]).toEqual(['303', 2024, '1T', '12345678Z']);
      expect(readConsistency('303', r)).toEqual([]);
      expect(checkModel('303', { boxes: data.b, inputBoxes: [78, 87, 110], nif: '12345678Z' }, r).issues).toEqual([]);
    });

    it('modelo 130', async () => {
      const data = computeModelo130(Q1, 1, { reduction: 100 });
      const r = await read(buildModelo130Pdf({ year: 2024, quarter: 1, nif: '12345678Z', firstName: 'MARIA', surname: 'GARCIA LOPEZ', iban: '', data }));
      expect([r.model, r.year, r.period]).toEqual(['130', 2024, '1T']);
      expect(readConsistency('130', r)).toEqual([]);
      expect(checkModel('130', { boxes: data.b, inputBoxes: [5, 6, 13, 15] }, r).issues).toEqual([]);
    });

    it('modelo 390', async () => {
      const data = computeModelo390(YEAR_2025, { goods: 29.99, box97: 155 });
      const r = await read(buildModelo390Pdf({ year: 2025, nif: '12345678Z', name: 'GARCIA LOPEZ MARIA', data }));
      expect([r.model, r.year, r.nif]).toEqual(['390', 2025, '12345678Z']);
      expect(readConsistency('390', r)).toEqual([]);
      expect(checkModel('390', { boxes: data.b, inputBoxes: [85, 97, 662], nif: '12345678Z' }, r).issues).toEqual([]);
    });

    it('modelo 349', async () => {
      const ops = {
        'G:FENERO': { country: 'IE', nif: '9790982I', name: 'FENERO OUTSOURCING LIMITED' },
        'I:CARLOS': { country: 'IE', nif: '9790982I', name: 'FENERO OUTSOURCING LIMITED' },
        'G:BUY': { country: 'DE', nif: '814584193', name: 'AMAZON EU, S.A.R.L.' },
      };
      const data = computeModelo349(intraGroups(Q1), ops);
      const r = await read(buildModelo349Pdf({ year: 2024, quarter: 1, nif: '12345678Z', name: 'GARCIA LOPEZ MARIA',
        contactName: 'MARIA GARCIA LOPEZ', phone: '600000000', data }));
      expect([r.model, r.year, r.period]).toEqual(['349', 2024, '1T']);
      expect(readConsistency('349', r)).toEqual([]);
      const expected = { boxes: { 1: data.operators, 2: data.amount },
        operators: data.lines.map(l => ({ concept: l.concept, clave: l.clave, base: l.base, country: l.country, nif: l.nif, name: l.name })) };
      expect(checkModel('349', expected, r).issues).toEqual([]);
    });
  });
});
