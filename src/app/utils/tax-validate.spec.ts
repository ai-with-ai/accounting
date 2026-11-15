import { computeModelo130 } from './irpf130';
import { computeModelo349, intraGroups } from './intra349';
import { ExpectedModel, ReadTaxModel, checkIdentity, checkModel, readConsistency } from './tax-validate';
import { VatInvoice, computeModelo303 } from './vat303';

let id = 0;
const inv = (o: Partial<VatInvoice>): VatInvoice => ({
  ID: ++id, INVOICE_DATE: '2024-02-10', INVOICE_YEAR: 2024, INVOICE_QUARTER: 1, TYPE: 'GASTO', CONCEPT: 'BUY',
  STATUS: 'PRESENTADO_T1', VAT_RATE: 0, VAT_AMOUNT: '0.00', BASE_AMOUNT: '0.00', INTRA_COMMUNITY: 0, DOCUMENT: 'x.pdf', ...o,
});

/** Invoices behind the real 2024 T1 returns. */
const Q1: VatInvoice[] = [
  inv({ CONCEPT: 'FENERO', BASE_AMOUNT: '60.00', INTRA_COMMUNITY: 1 }), inv({ CONCEPT: 'FENERO', BASE_AMOUNT: '60.00', INTRA_COMMUNITY: 1 }),
  inv({ CONCEPT: 'FENERO', BASE_AMOUNT: '60.00', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'ACTIVO', BASE_AMOUNT: '48.75', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'INGRESO', CONCEPT: 'CARLOS', BASE_AMOUNT: '8625.00', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'INGRESO', CONCEPT: 'CARLOS', BASE_AMOUNT: '7500.00', INTRA_COMMUNITY: 1 }),
  inv({ TYPE: 'INGRESO', CONCEPT: 'CARLOS', BASE_AMOUNT: '7875.00', INTRA_COMMUNITY: 1 }),
  inv({ BASE_AMOUNT: '15.95', VAT_RATE: 21, VAT_AMOUNT: '3.35' }),
  inv({ CONCEPT: 'SS', BASE_AMOUNT: '86.66' }), inv({ CONCEPT: 'SS', BASE_AMOUNT: '86.66' }), inv({ CONCEPT: 'SS', BASE_AMOUNT: '297.67' }),
];

const read = (o: Partial<ReadTaxModel>): ReadTaxModel => ({ model: '303', year: 2024, period: '1T', nif: '12345678Z', boxes: {}, operators: [], ...o });

/** The boxes printed on the real 2024 T1 modelo 303 (the AEAT draft). */
const REAL_303 = { '10': 228.75, '11': 48.04, '27': 48.04, '28': 15.95, '29': 3.35, '36': 180, '37': 37.8, '38': 48.75, '39': 10.24,
  '45': 51.39, '46': -3.35, '59': 24000, '64': -3.35, '66': -3.35, '69': -3.35, '71': -3.35, '87': 482.78, '110': 482.78 };

describe('checking a filled-in tax model', () => {
  describe('is it the right document?', () => {
    it('accepts the same model, year and period', () => {
      expect(checkIdentity(read({}), '303', 2024, 1)).toEqual({ ok: true });
    });
    it('rejects a document that is not recognised, another model, another year or another quarter', () => {
      expect(checkIdentity(read({ model: null }), '303', 2024, 1)).toEqual({ ok: false, problem: 'NOT_RECOGNISED' });
      expect(checkIdentity(read({ model: '130' }), '303', 2024, 1)).toEqual({ ok: false, problem: 'WRONG_MODEL', found: '130' });
      expect(checkIdentity(read({ year: 2023 }), '303', 2024, 1)).toEqual({ ok: false, problem: 'WRONG_YEAR', found: '2023' });
      expect(checkIdentity(read({ period: '2T' }), '303', 2024, 1)).toEqual({ ok: false, problem: 'WRONG_PERIOD', found: '2T' });
    });
    it('does not judge a period it cannot interpret (e.g. a month)', () => {
      expect(checkIdentity(read({ model: '349', period: '03' }), '349', 2024, 1).ok).toBe(true);
    });
  });

  describe('modelo 303', () => {
    const expected = (carry = 482.78): ExpectedModel => ({ boxes: computeModelo303(Q1, carry).b, inputBoxes: [78, 87, 110], nif: '12345678Z' });

    it('says the real T1 return is correct', () => {
      const r = checkModel('303', expected(), read({ boxes: REAL_303 }));
      expect(r.issues).toEqual([]);
      expect(r.ok).toBe(true);
      expect(r.checked).toBeGreaterThan(40);
    });

    it('reports a wrong amount, a missing one and an extra one', () => {
      const boxes = { ...REAL_303, '29': 3.53 } as Record<string, number>;
      delete boxes['59'];
      boxes['60'] = 100;
      const r = checkModel('303', expected(), read({ boxes }));
      expect(r.ok).toBe(false);
      const byBox = Object.fromEntries(r.issues.flatMap(i => (i.kind === 'box' ? [[i.box, i]] : [])));
      expect(byBox[29]).toMatchObject({ expected: 3.35, found: 3.53, fromInput: false });
      expect(byBox[59]).toMatchObject({ expected: 24000, found: 0 });
      expect(byBox[60]).toMatchObject({ expected: 0, found: 100 });
    });

    it('flags the carry-over boxes as depending on what the user typed', () => {
      const r = checkModel('303', expected(0), read({ boxes: REAL_303 }));
      const carry = r.issues.find(i => i.kind === 'box' && i.box === 110);
      expect(carry).toMatchObject({ expected: 0, found: 482.78, fromInput: true });
    });

    it('reports a different NIF', () => {
      const r = checkModel('303', expected(), read({ boxes: REAL_303, nif: '11111111H' }));
      expect(r.issues).toEqual([{ kind: 'nif', expected: '12345678Z', found: '11111111H' }]);
    });

    it('tolerates one cent of rounding but not two', () => {
      expect(checkModel('303', expected(), read({ boxes: { ...REAL_303, '27': 48.05 } })).ok).toBe(true);
      expect(checkModel('303', expected(), read({ boxes: { ...REAL_303, '27': 48.06 } })).ok).toBe(false);
    });
  });

  describe('modelo 130', () => {
    const REAL_130 = { '1': 24000, '2': 1833.59, '3': 22166.41, '4': 4433.28, '7': 4433.28, '12': 4433.28, '13': 100, '14': 4333.28, '17': 4333.28, '19': 4333.28 };
    const expected = (reduction: number): ExpectedModel =>
      ({ boxes: computeModelo130(Q1.map(i => ({ ...i })), 1, { reduction }).b, inputBoxes: [5, 6, 13, 15] });

    it('says the real T1 return is correct', () => {
      expect(checkModel('130', expected(100), read({ model: '130', boxes: REAL_130 })).ok).toBe(true);
    });

    it('reports the expenses and everything that follows from them', () => {
      const r = checkModel('130', expected(100), read({ model: '130', boxes: { ...REAL_130, '2': 666.94 } }));
      const boxes = r.issues.flatMap(i => (i.kind === 'box' ? [i.box] : []));
      expect(boxes).toContain(2);
      expect(r.ok).toBe(false);
    });
  });

  describe('modelo 349', () => {
    const OPS = {
      'G:FENERO': { country: 'IE', nif: '9790982I', name: 'FENERO OUTSOURCING LIMITED' },
      'I:CARLOS': { country: 'IE', nif: '9790982I', name: 'FENERO OUTSOURCING LIMITED' },
      'G:BUY': { country: 'DE', nif: '814584193', name: 'AMAZON EU, S.A.R.L.' },
    };
    const data = computeModelo349(intraGroups(Q1), OPS);
    const expected: ExpectedModel = {
      boxes: { 1: data.operators, 2: data.amount },
      operators: data.lines.map(l => ({ concept: l.concept, clave: l.clave, base: l.base, country: l.country, nif: l.nif, name: l.name })),
    };
    const REAL_OPERATORS = [
      { country: 'IE', nif: '9790982I', name: 'FENERO OUTSOURCING LIMITED', clave: 'A', base: 180 },
      { country: 'DE', nif: '814584193', name: 'AMAZON EU, S.A.R.L.', clave: 'A', base: 48.75 },
      { country: 'IE', nif: '9790982I', name: 'FENERO OUTSOURCING LIMITED', clave: 'S', base: 24000 },
    ];

    it('says the real T1 declaration is correct (the operators may come in any order)', () => {
      const doc = read({ model: '349', boxes: { '1': 3, '2': 24228.75 }, operators: [...REAL_OPERATORS].reverse() });
      const r = checkModel('349', expected, doc);
      expect(r.issues).toEqual([]);
    });

    it('reports a changed amount, a missing operator and an extra one', () => {
      const doc = read({
        model: '349', boxes: { '1': 3, '2': 24228.75 },
        operators: [
          { ...REAL_OPERATORS[0], base: 120 },                                                   // amount differs
          { country: 'FR', nif: 'FR123', name: 'ACME', clave: 'A', base: 10 },                   // not expected
          REAL_OPERATORS[2],                                                                     // (Amazon missing)
        ],
      });
      const kinds = checkModel('349', expected, doc).issues.map(i => i.kind).sort();
      expect(kinds).toEqual(['operatorBase', 'operatorExtra', 'operatorMissing']);
    });

    it('reports an operator whose data differs from the one entered', () => {
      const operators = REAL_OPERATORS.map(o => (o.nif === '814584193' ? { ...o, country: 'FR' } : o));
      const r = checkModel('349', expected, read({ model: '349', boxes: { '1': 3, '2': 24228.75 }, operators }));
      expect(r.issues).toEqual([{ kind: 'operatorField', field: 'country', expected: 'DE', found: 'FR', concept: 'BUY' }]);
    });
  });

  describe('is the reading coherent? (a correct form always adds up)', () => {
    it('accepts the boxes of the real T1 modelo 303', () => {
      expect(readConsistency('303', read({ boxes: REAL_303 }))).toEqual([]);
    });

    it('detects the reading that put the intra-community row also in boxes 01 and 03', () => {
      const mixedUp = { ...REAL_303, '1': 228.75, '3': 48.04 };
      const failed = readConsistency('303', read({ boxes: mixedUp }));
      expect(failed.length).toBe(1);
      expect(failed[0]).toContain('27 =');
    });

    it('detects a wrong total, a wrong result and an operator list that does not add up', () => {
      expect(readConsistency('303', read({ boxes: { ...REAL_303, '45': 50 } })).length).toBeGreaterThan(0);
      expect(readConsistency('303', read({ boxes: { ...REAL_303, '71': 3.35 } })).length).toBeGreaterThan(0);
      const ops = [{ country: 'IE', nif: 'X', name: 'A', clave: 'A', base: 100 }];
      expect(readConsistency('349', read({ model: '349', boxes: { '1': 1, '2': 100 }, operators: ops }))).toEqual([]);
      expect(readConsistency('349', read({ model: '349', boxes: { '1': 1, '2': 90 }, operators: ops }))).toEqual(['02 = sum of the operators']);
    });

    it('checks the arithmetic of the modelo 130', () => {
      const ok = { '1': 24000, '2': 1833.59, '3': 22166.41, '4': 4433.28, '7': 4433.28, '12': 4433.28, '13': 100, '14': 4333.28, '17': 4333.28, '19': 4333.28 };
      expect(readConsistency('130', read({ model: '130', boxes: ok }))).toEqual([]);
      expect(readConsistency('130', read({ model: '130', boxes: { ...ok, '3': 24000 } })).length).toBeGreaterThan(0);
    });
  });
});
