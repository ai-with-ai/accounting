/**
 * Draft of the Spanish quarterly VAT return (modelo 303, general regime) computed from the invoices of one quarter.
 *
 * Rules (all of them can be checked against a real filed return):
 *  - The quarter an invoice belongs to is the one it was FILED in: "PRESENTADO_Tn" wins over the invoice date
 *    (an invoice dated in January and filed in T4 goes in the T4 return). Without that status the date decides.
 *  - INGRESO with VAT                   → issued VAT by rate (boxes 01-09 / 153-155).
 *  - INGRESO without VAT, international → intra-community supplies (box 59).
 *  - GASTO / ACTIVO with VAT            → deductible VAT on domestic purchases (28-29 / 30-31).
 *  - GASTO / ACTIVO without VAT, international (and not Social Security)
 *                                       → intra-community acquisition: self-charged at 21 % (10-11) and deducted
 *                                         in the same amount (36-37 current / 38-39 investment goods).
 *  - Social Security (concept SS) has no VAT and is ignored.
 */
export interface VatInvoice {
  ID: number;
  INVOICE_DATE: string;
  INVOICE_YEAR: number;
  INVOICE_QUARTER: number;
  TYPE: 'INGRESO' | 'GASTO' | 'ACTIVO';
  CONCEPT: string;
  STATUS: string;
  VAT_RATE: number;
  VAT_AMOUNT: number | string;
  BASE_AMOUNT: number | string;
  TOTAL_AMOUNT?: number | string;
  INTRA_COMMUNITY?: number;
  /** Goods or services of an intra-community operation (null / absent when not stated). */
  INTRA_TYPE?: 'GOOD' | 'SERVICE' | null;
  DOCUMENT?: string | null;
  /** Yearly depreciation rate (%) of an ACTIVO invoice (null / absent when not stated). */
  AMORT_PCT?: number | null;
}

export type VatWarningReason = 'W_ZERO_VAT' | 'W_INCOME_ZERO' | 'W_RATE';

export interface Modelo303 {
  count: number;
  /** Amount of every box of the form (0 when empty). */
  b: Record<number, number>;
  /** Result to pay (box 71 > 0) or to carry forward (box 71 < 0, as a positive amount). */
  toPay: number;
  toOffset: number;
  warnings: { inv: VatInvoice; reason: VatWarningReason }[];
  /** The invoices added up directly into each box (calculated boxes have none: see FORMULAS_303). */
  sources: Record<number, VatInvoice[]>;
}

/** Boxes of the issued-VAT rates: [base, rate, quota]. */
export const VAT_RATE_BOXES: Record<number, [number, number, number]> = {
  4:  [1, 2, 3],
  5:  [153, 154, 155],
  10: [4, 5, 6],
  21: [7, 8, 9],
};

const BOXES = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 27, 28, 29, 30, 31, 36, 37, 38, 39, 45, 46, 59,
  64, 65, 66, 69, 71, 78, 87, 110, 153, 154, 155,
];

export const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** Quarter in which the invoice is declared (see the rules above). */
export function declarationQuarter(i: Pick<VatInvoice, 'STATUS' | 'INVOICE_QUARTER'>): number {
  const m = /^PRESENTADO_T([1-4])$/.exec(i.STATUS);
  return m ? Number(m[1]) : i.INVOICE_QUARTER;
}

export function inVatPeriod(i: VatInvoice, year: number, quarter: number): boolean {
  return i.INVOICE_YEAR === year && declarationQuarter(i) === quarter;
}

/** `rows` must already be the invoices of the period. `carry` = box 110, quotas pending from earlier periods. */
/** How each calculated box of the 303 is obtained from other boxes (shown next to its legend). Keep in sync with computeModelo303. */
export const FORMULAS_303: Record<number, string> = {
  10: '[36]+[38]',
  11: '[37]+[39]',
  27: '[3]+[155]+[6]+[9]+[11]',
  45: '[29]+[31]+[37]+[39]',
  46: '[27]−[45]',
  71: '[46]−[78]',
};

export function computeModelo303(rows: VatInvoice[], carry = 0): Modelo303 {
  const b: Record<number, number> = Object.fromEntries(BOXES.map(k => [k, 0]));
  const warnings: Modelo303['warnings'] = [];
  const warn = (inv: VatInvoice, reason: VatWarningReason) => warnings.push({ inv, reason });
  const sources: Record<number, VatInvoice[]> = {};
  const use = (inv: VatInvoice, ...boxes: number[]) => boxes.forEach(k => (sources[k] ??= []).push(inv));
  let currentIntra = 0, investmentIntra = 0;

  for (const i of rows) {
    const base = Number(i.BASE_AMOUNT), vat = Number(i.VAT_AMOUNT);
    const hasVat = vat > 0;
    const intl = !!i.INTRA_COMMUNITY;

    if (i.TYPE === 'INGRESO') {
      if (hasVat) {
        const boxes = VAT_RATE_BOXES[i.VAT_RATE];
        if (!boxes) { warn(i, 'W_RATE'); continue; }
        b[boxes[0]] += base;
        b[boxes[2]] += vat;
        use(i, boxes[0], boxes[2]);
      } else if (intl) {
        b[59] += base;
        use(i, 59);
      } else {
        warn(i, 'W_INCOME_ZERO');
      }
    } else if (hasVat) {
      if (i.TYPE === 'GASTO') { b[28] += base; b[29] += vat; use(i, 28, 29); }
      else { b[30] += base; b[31] += vat; use(i, 30, 31); }
    } else if (i.CONCEPT !== 'SS') {
      if (!intl) { warn(i, 'W_ZERO_VAT'); continue; }
      if (i.TYPE === 'GASTO') { currentIntra += base; use(i, 36, 37); } else { investmentIntra += base; use(i, 38, 39); }
    }
  }

  // Intra-community acquisitions: self-charged at 21 % and deducted in the same amount.
  b[36] = currentIntra;
  b[37] = r2(currentIntra * 0.21);
  b[38] = investmentIntra;
  b[39] = r2(investmentIntra * 0.21);
  b[10] = currentIntra + investmentIntra;
  b[11] = r2(b[37] + b[39]);

  for (const k of Object.keys(b)) b[+k] = r2(b[+k]);

  b[27] = r2(b[3] + b[155] + b[6] + b[9] + b[11]);
  b[45] = r2(b[29] + b[31] + b[37] + b[39]);
  b[46] = r2(b[27] - b[45]);

  b[65] = 100;                               // 100 % attributable to the State administration
  b[64] = b[46];                             // + 58 + 76, not covered
  b[66] = r2(b[64] * b[65] / 100);
  b[110] = r2(Math.max(0, carry));
  b[78] = b[66] > 0 ? Math.min(b[110], b[66]) : 0;
  b[87] = r2(b[110] - b[78]);
  b[69] = r2(b[66] - b[78]);
  b[71] = b[69];

  return {
    count: rows.length, b, warnings, sources,
    toPay: b[71] > 0 ? b[71] : 0,
    toOffset: b[71] < 0 ? r2(-b[71]) : 0,
  };
}
