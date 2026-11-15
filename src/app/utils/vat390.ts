import { VatInvoice, VatWarningReason, computeModelo303, declarationQuarter, r2 } from './vat303';

/**
 * Draft of the annual VAT summary (modelo 390, general regime) computed from the invoices of one year.
 *
 * It follows the rules of the quarterly return (see vat303.ts) added up over the year, but laid out like the annual form:
 * the amounts go by VAT rate, and intra-community acquisitions are split into goods and services.
 *  - Intra-community purchases are goods or services as their invoice states (INTRA_TYPE). When it is not stated, expenses
 *    are taken as SERVICES and the user can move part of them to goods (`goods`). Assets are always investment GOODS.
 *  - The quotas pending to offset at the end of the year are split between box 97 (the result of the last return, which
 *    can be offset in the next one) and box 662 (the rest). Box 97 is taken from the last quarter unless the user states it.
 */
export interface Modelo390Options {
  /**
   * Base of the intra-community expenses that are goods (not services): moved to boxes 25/26 and 629/630.
   * Only applies to the expenses whose invoice does not state INTRA_TYPE; the stated ones go where their type says.
   */
  goods?: number;
  /** Box 85: quotas of the previous year offset in this one. */
  offsetPrev?: number;
  /** Box 97 when it is not the one derived from the last quarter. */
  box97?: number;
}

export interface Modelo390 {
  count: number;
  b: Record<number, number>;
  warnings: { inv: VatInvoice; reason: VatWarningReason }[];
  /** The invoices added up directly into each box (calculated boxes have none: see FORMULAS_390). */
  sources: Record<number, VatInvoice[]>;
}

type RateBoxes = Record<number, [number, number]>;

/** Boxes [base, quota] of each VAT rate of every block of the form. */
export const RATE_BOXES_390 = {
  issued:        { 4: [1, 2], 5: [702, 703], 10: [3, 4], 21: [5, 6] } as RateBoxes,
  intraGoods:    { 4: [21, 22], 5: [718, 719], 10: [23, 24], 21: [25, 26] } as RateBoxes,
  intraServices: { 4: [545, 546], 5: [722, 723], 10: [547, 548], 21: [551, 552] } as RateBoxes,
  domCurrent:    { 4: [190, 191], 5: [724, 725], 10: [603, 604], 21: [605, 606] } as RateBoxes,
  domInvestment: { 4: [196, 197], 5: [728, 729], 10: [611, 612], 21: [613, 614] } as RateBoxes,
  dedGoods:      { 4: [214, 215], 5: [736, 737], 10: [627, 628], 21: [629, 630] } as RateBoxes,
  dedInvestment: { 4: [220, 221], 5: [738, 739], 10: [631, 632], 21: [633, 634] } as RateBoxes,
  dedServices:   { 4: [587, 588], 5: [740, 741], 10: [635, 636], 21: [637, 638] } as RateBoxes,
};

const sumOf = (sets: RateBoxes[], i: 0 | 1) => sets.flatMap(s => Object.values(s).map(x => `[${x[i]}]`)).join('+');
const ISSUED_SETS = [RATE_BOXES_390.issued, RATE_BOXES_390.intraGoods, RATE_BOXES_390.intraServices];

/** How each calculated box of the 390 is obtained from other boxes (shown next to its legend). Keep in sync with computeModelo390. */
export const FORMULAS_390: Record<number, string> = {
  33: sumOf(ISSUED_SETS, 0),
  34: sumOf(ISSUED_SETS, 1),
  47: '[34]',
  48: sumOf([RATE_BOXES_390.domCurrent], 0),      49: sumOf([RATE_BOXES_390.domCurrent], 1),
  50: sumOf([RATE_BOXES_390.domInvestment], 0),   51: sumOf([RATE_BOXES_390.domInvestment], 1),
  56: sumOf([RATE_BOXES_390.dedGoods], 0),        57: sumOf([RATE_BOXES_390.dedGoods], 1),
  58: sumOf([RATE_BOXES_390.dedInvestment], 0),   59: sumOf([RATE_BOXES_390.dedInvestment], 1),
  597: sumOf([RATE_BOXES_390.dedServices], 0),    598: sumOf([RATE_BOXES_390.dedServices], 1),
  64: '[49]+[51]+[57]+[59]+[598]',
  65: '[47]−[64]',
  86: '[65]−[85]',
  662: '−[86]−[97]  ([86] < 0)',
  99: sumOf([RATE_BOXES_390.issued], 0),
  108: '[99]+[103]',
};

/** Every box with an amount that the draft computes (0 when empty). */
export const BOXES_390: readonly number[] = [
  ...Object.values(RATE_BOXES_390).flatMap(r => Object.values(r).flat()),
  33, 34, 47, 48, 49, 50, 51, 56, 57, 58, 59, 597, 598, 64, 65, 84, 85, 86, 97, 662, 99, 103, 108,
];

const DEFAULT_RATE = 21;

export function computeModelo390(rows: VatInvoice[], opt: Modelo390Options = {}): Modelo390 {
  const b: Record<number, number> = Object.fromEntries(BOXES_390.map(k => [k, 0]));
  const warnings: Modelo390['warnings'] = [];
  const warn = (inv: VatInvoice, reason: VatWarningReason) => warnings.push({ inv, reason });
  const sources: Record<number, VatInvoice[]> = {};
  const use = (set: RateBoxes, rate: number, invs: VatInvoice[]) =>
    set[rate].forEach(k => (sources[k] ??= []).push(...invs.filter(x => !sources[k]?.includes(x))));
  const add = (set: RateBoxes, rate: number, base: number, quota: number, invs: VatInvoice[] = []) => {
    const boxes = set[rate];
    b[boxes[0]] += base;
    b[boxes[1]] += quota;
    use(set, rate, invs);
  };

  let expenseGoods = 0, expenseServices = 0, expenseUntyped = 0, assetIntra = 0, supplies = 0;
  const goodsInv: VatInvoice[] = [], servicesInv: VatInvoice[] = [], untypedInv: VatInvoice[] = [], assetInv: VatInvoice[] = [], suppliesInv: VatInvoice[] = [];
  for (const i of rows) {
    const base = Number(i.BASE_AMOUNT), vat = Number(i.VAT_AMOUNT);
    const hasVat = vat > 0;
    const intl = !!i.INTRA_COMMUNITY;
    if (i.TYPE === 'INGRESO') {
      if (hasVat) {
        if (!RATE_BOXES_390.issued[i.VAT_RATE]) { warn(i, 'W_RATE'); continue; }
        add(RATE_BOXES_390.issued, i.VAT_RATE, base, vat, [i]);
      } else if (intl) { supplies += base; suppliesInv.push(i); }
      else warn(i, 'W_INCOME_ZERO');
    } else if (hasVat) {
      const set = i.TYPE === 'GASTO' ? RATE_BOXES_390.domCurrent : RATE_BOXES_390.domInvestment;
      if (!set[i.VAT_RATE]) { warn(i, 'W_RATE'); continue; }
      add(set, i.VAT_RATE, base, vat, [i]);
    } else if (i.CONCEPT !== 'SS') {
      if (!intl) { warn(i, 'W_ZERO_VAT'); continue; }
      if (i.TYPE !== 'GASTO') { assetIntra += base; assetInv.push(i); }
      else if (i.INTRA_TYPE === 'GOOD') { expenseGoods += base; goodsInv.push(i); }
      else if (i.INTRA_TYPE === 'SERVICE') { expenseServices += base; servicesInv.push(i); }
      else { expenseUntyped += base; untypedInv.push(i); }
    }
  }

  // Intra-community acquisitions: self-charged at 21 % and deducted in the same amount.
  const movedToGoods = Math.min(Math.max(0, opt.goods ?? 0), expenseUntyped);
  const goods = r2(expenseGoods + movedToGoods);
  const services = r2(expenseServices + expenseUntyped - movedToGoods);
  const quota = (base: number) => r2(base * DEFAULT_RATE / 100);
  // Untyped expenses count as services, except the part the user moved to goods (then they are listed in both).
  const goodsOnly = [...goodsInv, ...(movedToGoods > 0 ? untypedInv : [])];
  const servicesOnly = [...servicesInv, ...(expenseUntyped - movedToGoods > 0 ? untypedInv : [])];
  add(RATE_BOXES_390.intraGoods, DEFAULT_RATE, r2(goods + assetIntra), quota(goods) + quota(assetIntra), [...goodsOnly, ...assetInv]);
  add(RATE_BOXES_390.intraServices, DEFAULT_RATE, services, quota(services), servicesOnly);
  add(RATE_BOXES_390.dedGoods, DEFAULT_RATE, goods, quota(goods), goodsOnly);
  add(RATE_BOXES_390.dedInvestment, DEFAULT_RATE, assetIntra, quota(assetIntra), assetInv);
  add(RATE_BOXES_390.dedServices, DEFAULT_RATE, services, quota(services), servicesOnly);
  sources[103] = suppliesInv;

  for (const k of Object.keys(b)) b[+k] = r2(b[+k]);
  const sum = (keys: number[]) => r2(keys.reduce((s, k) => s + b[k], 0));
  const bases = (set: RateBoxes) => sum(Object.values(set).map(x => x[0]));
  const quotas = (set: RateBoxes) => sum(Object.values(set).map(x => x[1]));

  b[33] = r2(bases(RATE_BOXES_390.issued) + bases(RATE_BOXES_390.intraGoods) + bases(RATE_BOXES_390.intraServices));
  b[34] = r2(quotas(RATE_BOXES_390.issued) + quotas(RATE_BOXES_390.intraGoods) + quotas(RATE_BOXES_390.intraServices));
  b[47] = b[34];

  b[48] = bases(RATE_BOXES_390.domCurrent);       b[49] = quotas(RATE_BOXES_390.domCurrent);
  b[50] = bases(RATE_BOXES_390.domInvestment);    b[51] = quotas(RATE_BOXES_390.domInvestment);
  b[56] = bases(RATE_BOXES_390.dedGoods);         b[57] = quotas(RATE_BOXES_390.dedGoods);
  b[58] = bases(RATE_BOXES_390.dedInvestment);    b[59] = quotas(RATE_BOXES_390.dedInvestment);
  b[597] = bases(RATE_BOXES_390.dedServices);     b[598] = quotas(RATE_BOXES_390.dedServices);

  b[64] = sum([49, 51, 57, 59, 598]);
  b[65] = r2(b[47] - b[64]);
  b[84] = b[65];
  b[85] = r2(Math.max(0, opt.offsetPrev ?? 0));
  b[86] = r2(b[84] - b[85]);

  // Result of the last return and quotas that remain to be offset.
  const pending = b[86] < 0 ? r2(-b[86]) : 0;
  const lastQuarter = computeModelo303(rows.filter(i => declarationQuarter(i) === 4)).toOffset;
  b[97] = pending ? r2(Math.min(pending, opt.box97 ?? lastQuarter)) : 0;
  b[662] = r2(pending - b[97]);

  b[99] = bases(RATE_BOXES_390.issued);
  b[103] = r2(supplies);
  b[108] = r2(b[99] + b[103]);

  return { count: rows.length, b, warnings, sources };
}
