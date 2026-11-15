import { VatInvoice, declarationQuarter, r2 } from './vat303';

/**
 * Draft of the Spanish IRPF quarterly instalment (modelo 130, economic activities in direct estimation, part I).
 * Figures are CUMULATIVE from 1 January to the end of the quarter.
 *
 * Rules (checked against a real filed 2024 T1 return):
 *  - Income (01)   = base of the INGRESO invoices filed up to that quarter ("PRESENTADO_Tn" wins over the date, as in the 303).
 *  - Expenses (02) = base of the GASTO invoices filed up to that quarter
 *                    + depreciation of the ACTIVO invoices that state a yearly rate (AMORT_PCT): base × rate, prorated by the
 *                      days in use from the invoice date to the end of the quarter (first year only)
 *                    + 5 % of (income - expenses - depreciation), capped at 2.000 € a year, for "gastos de difícil justificación"
 *                    (simplified direct estimation). It can be switched off.
 *  - 03 = 01 - 02;  04 = 20 % of 03 when positive;  07 = 04 - 05 - 06;
 *  - 05 = positive 07 of the earlier quarters of the year (computed here unless the user supplies it).
 *  - 12 = 07 + 11 (never negative);  14 = 12 - 13;  17 = 14 - 15 - 16;  19 = 17 - 18.
 *  - Part II (agricultural activities) is not supported: boxes 08-11 stay empty.
 */
export interface Irpf130Options {
  /** Apply the 5 % "gastos de difícil justificación" (default true). */
  difficult?: boolean;
  /** Box 05 supplied by the user; when undefined it is computed from the earlier quarters. */
  prevPayments?: number;
  /** Box 06: withholdings and payments on account suffered, cumulative. */
  withholdings?: number;
  /** Box 13: reduction art. 110.3 c) of the Reglamento (up to 100 € per quarter for low incomes). */
  reduction?: number;
  /** Box 15: negative results of earlier quarters (only deducted up to a positive box 14). */
  negativePrev?: number;
}

export interface Modelo130 {
  count: number;
  /** Amount of every box of the form (0 when empty). */
  b: Record<number, number>;
  toPay: number;
  /** Negative result (casilla 19 < 0) as a positive amount. */
  negative: number;
  /** The invoices added up directly into each box (calculated boxes have none: see FORMULAS_130). */
  sources: Record<number, VatInvoice[]>;
  /** Depreciation (€) each ACTIVO invoice adds to box 02, by invoice ID. */
  amort: Record<number, number>;
}

const BOXES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
const DIFFICULT_RATE = 0.05;
const DIFFICULT_CAP = 2000;

/** Depreciation of an asset invoice from its date to the end of `quarter` of its year: base × yearly rate × days in use / days of the year. */
export function assetDepreciation(i: VatInvoice, quarter: number): number {
  const pct = Number(i.AMORT_PCT ?? 0);
  if (!(pct > 0)) return 0;
  const start = Date.parse(`${i.INVOICE_DATE}T00:00:00Z`);
  const end = Date.UTC(i.INVOICE_YEAR, quarter * 3, 0);                       // last day of the quarter
  const yearDays = (Date.UTC(i.INVOICE_YEAR + 1, 0, 1) - Date.UTC(i.INVOICE_YEAR, 0, 1)) / 86_400_000;
  const days = Math.min(yearDays, Math.max(0, Math.floor((end - start) / 86_400_000) + 1));
  return r2(Number(i.BASE_AMOUNT) * pct / 100 * days / yearDays);
}

const cumulative = (rows: VatInvoice[], quarter: number) => rows.filter(i => declarationQuarter(i) <= quarter);

/** How each calculated box of the 130 is obtained from other boxes (shown next to its legend). Keep in sync with computeModelo130. */
export const FORMULAS_130: Record<number, string> = {
  3: '[1]−[2]',
  4: '20 % × [3]',
  7: '[4]−[5]−[6]',
  12: '[7]+[11]',
  14: '[12]−[13]',
  17: '[14]−[15]−[16]',
  19: '[17]−[18]',
};

/** `rows` = every invoice of the year being declared (already filtered by topic); `quarter` is 1..4. */
export function computeModelo130(rows: VatInvoice[], quarter: number, o: Irpf130Options = {}): Modelo130 {
  const use = cumulative(rows, quarter);
  const b: Record<number, number> = Object.fromEntries(BOXES.map(k => [k, 0]));
  const difficult = o.difficult ?? true;

  const incomeRows = use.filter(i => i.TYPE === 'INGRESO');
  const expenseRows = use.filter(i => i.TYPE === 'GASTO');
  const income = r2(incomeRows.reduce((s, i) => s + Number(i.BASE_AMOUNT), 0));
  const expenses = r2(expenseRows.reduce((s, i) => s + Number(i.BASE_AMOUNT), 0));
  const assetRows = use.filter(i => i.TYPE === 'ACTIVO' && Number(i.AMORT_PCT ?? 0) > 0);
  const amort: Record<number, number> = {};
  for (const i of assetRows) amort[i.ID] = assetDepreciation(i, quarter);
  const depreciation = r2(Object.values(amort).reduce((s, v) => s + v, 0));
  const extra = difficult ? r2(Math.min(DIFFICULT_CAP, Math.max(0, (income - expenses - depreciation) * DIFFICULT_RATE))) : 0;

  b[1] = income;
  b[2] = r2(expenses + depreciation + extra);
  b[3] = r2(b[1] - b[2]);
  b[4] = b[3] > 0 ? r2(b[3] * 0.2) : 0;

  let prev = o.prevPayments;
  if (prev === undefined) {
    prev = 0;
    for (let q = 1; q < quarter; q++) prev += Math.max(0, computeModelo130(rows, q, { ...o, prevPayments: undefined, withholdings: 0 }).b[7]);
  }
  b[5] = r2(Math.max(0, prev));
  b[6] = r2(Math.max(0, o.withholdings ?? 0));
  b[7] = r2(b[4] - b[5] - b[6]);

  b[12] = r2(Math.max(0, b[7] + b[11]));
  b[13] = r2(Math.max(0, o.reduction ?? 0));
  b[14] = r2(b[12] - b[13]);
  b[15] = r2(Math.min(Math.max(0, o.negativePrev ?? 0), Math.max(0, b[14])));
  b[17] = r2(b[14] - b[15] - b[16]);
  b[19] = r2(b[17] - b[18]);

  return {
    count: use.length, b, toPay: b[19] > 0 ? b[19] : 0, negative: b[19] < 0 ? r2(-b[19]) : 0,
    sources: { 1: incomeRows, 2: [...expenseRows, ...assetRows] }, amort,
  };
}
