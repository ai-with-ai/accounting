import { BOXES_390 } from './vat390';

/**
 * Checks a filled-in tax model (PDF read into plain data) against what the app computes from the invoices.
 * Pure functions, shared by the server (parsing the reply) and the browser (comparison).
 */
export type TaxModelId = '303' | '130' | '349' | '390';

export interface ReadOperator {
  country: string;
  nif: string;
  name: string;
  clave: string;
  base: number;
}

/** What was read from the document. Blank boxes are simply absent from `boxes`. */
export interface ReadTaxModel {
  model: string | null;     // "303", "130", "349"
  year: number | null;
  period: string | null;    // "1T".."4T" (or a month for monthly 349)
  nif: string | null;
  boxes: Record<string, number>;
  operators: ReadOperator[];
}

export type CheckIssue =
  | { kind: 'box'; box: number; expected: number; found: number; fromInput: boolean }
  | { kind: 'nif'; expected: string; found: string }
  | { kind: 'operatorMissing'; clave: string; base: number; concept: string }
  | { kind: 'operatorExtra'; clave: string; base: number; name: string }
  | { kind: 'operatorBase'; clave: string; expected: number; found: number; name: string }
  | { kind: 'operatorField'; field: 'country' | 'nif' | 'name'; expected: string; found: string; concept: string };

export interface CheckResult {
  ok: boolean;
  /** How many data points were compared. */
  checked: number;
  issues: CheckIssue[];
  /** Modelo 349 only: for each expected operator (same order), the base found in the document for it, or null if there is none. */
  operatorRows?: { found: number | null }[];
}

export type IdentityProblem = 'NOT_RECOGNISED' | 'WRONG_MODEL' | 'WRONG_YEAR' | 'WRONG_PERIOD';

export interface Identity {
  ok: boolean;
  problem?: IdentityProblem;
  found?: string;
}

/** Boxes compared for every model (amount boxes only: rates and percentages are not derived from invoices). */
export const COMPARE_BOXES: Record<TaxModelId, readonly number[]> = {
  '303': [1, 3, 4, 6, 7, 9, 10, 11, 12, 13, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46,
          59, 60, 64, 66, 69, 71, 78, 87, 110, 120, 122, 153, 155],
  '130': [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
  '349': [1, 2, 3, 4],
  '390': BOXES_390,
};

/** Amounts are equal when they differ by at most a cent (the forms round every box on its own). */
const EPS = 0.0100001;
const same = (a: number, b: number) => Math.abs(a - b) <= EPS;
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// ── Is this the right document? ──

export function checkIdentity(read: ReadTaxModel, model: TaxModelId, year: number, quarter: number): Identity {
  if (!read.model) return { ok: false, problem: 'NOT_RECOGNISED' };
  if (read.model !== model) return { ok: false, problem: 'WRONG_MODEL', found: read.model };
  if (read.year !== null && read.year !== year) return { ok: false, problem: 'WRONG_YEAR', found: String(read.year) };
  if (read.period && /^[1-4]T$/.test(read.period) && read.period !== `${quarter}T`) {
    return { ok: false, problem: 'WRONG_PERIOD', found: read.period };
  }
  return { ok: true };
}

// ── Are the figures right? ──

export interface ExpectedModel {
  boxes: Record<number, number>;
  /** Boxes whose value depends on data the user typed in (carry-overs, withholdings…): flagged as such in the report. */
  inputBoxes?: readonly number[];
  nif?: string;
  /** Modelo 349 only. */
  operators?: { concept: string; clave: string; base: number; country: string; nif: string; name: string }[];
}

export function checkModel(model: TaxModelId, expected: ExpectedModel, read: ReadTaxModel): CheckResult {
  const issues: CheckIssue[] = [];
  let checked = 0;

  for (const box of COMPARE_BOXES[model]) {
    checked++;
    const exp = expected.boxes[box] ?? 0;
    const found = read.boxes[String(box)] ?? 0;
    if (!same(exp, found)) {
      issues.push({ kind: 'box', box, expected: exp, found, fromInput: !!expected.inputBoxes?.includes(box) });
    }
  }

  if (expected.nif && read.nif) {
    checked++;
    if (norm(expected.nif) !== norm(read.nif)) issues.push({ kind: 'nif', expected: expected.nif, found: read.nif });
  }

  let operatorRows: { found: number | null }[] | undefined;
  if (model === '349') {
    operatorRows = [];
    compareOperators(expected.operators ?? [], read.operators, issues, () => checked++, operatorRows);
  }
  return { ok: issues.length === 0, checked, issues, operatorRows };
}

function compareOperators(
  expected: NonNullable<ExpectedModel['operators']>, found: ReadOperator[], issues: CheckIssue[], count: () => void,
  rows: { found: number | null }[],
) {
  const free = found.map((o, i) => ({ o, i, used: false }));
  const take = (pick: (o: ReadOperator) => boolean) => {
    const hit = free.find(f => !f.used && pick(f.o));
    if (hit) hit.used = true;
    return hit?.o;
  };

  for (const e of expected) {
    count();
    const eNif = norm(e.nif);
    // 1) same key and amount (preferring the same EU VAT number), 2) same key and operator but another amount
    const exact = (eNif ? take(o => o.clave === e.clave && same(o.base, e.base) && norm(o.nif) === eNif) : undefined)
      ?? take(o => o.clave === e.clave && same(o.base, e.base));
    if (exact) {
      rows.push({ found: exact.base });
      for (const [field, exp, got] of [['country', e.country, exact.country], ['nif', e.nif, exact.nif], ['name', e.name, exact.name]] as const) {
        if (exp && norm(exp) !== norm(got)) issues.push({ kind: 'operatorField', field, expected: exp, found: got, concept: e.concept });
      }
      continue;
    }
    const other = eNif ? take(o => o.clave === e.clave && norm(o.nif) === eNif) : undefined;
    rows.push({ found: other ? other.base : null });
    if (other) issues.push({ kind: 'operatorBase', clave: e.clave, expected: e.base, found: other.base, name: other.name });
    else issues.push({ kind: 'operatorMissing', clave: e.clave, base: e.base, concept: e.concept });
  }
  for (const f of free) if (!f.used) issues.push({ kind: 'operatorExtra', clave: f.o.clave, base: f.o.base, name: f.o.name });
}

// ── Is the reading itself trustworthy? ──
//
// A correctly filled form always satisfies its own arithmetic. If what was read does not, the reader mixed up boxes (or
// misread an amount) and the comparison with the invoices must not be trusted: better to say so than to report
// differences that are not in the document.

const TOL = 0.02;
/** Every quota box of the "IVA devengado" blocks of the modelo 390 (the amounts that add up to box 34). */
const QUOTAS_390 = [701, 668, 2, 703, 670, 4, 6, 705, 672, 501, 707, 674, 503, 505, 709, 676, 644, 711, 678, 646, 648, 713, 680, 8, 715, 682, 10, 12,
  14, 717, 684, 22, 719, 686, 24, 26, 721, 688, 546, 723, 690, 548, 552, 28, 30, 650, 32];
const sum = (boxes: Record<string, number>, keys: readonly number[]) => keys.reduce((s, k) => s + (boxes[String(k)] ?? 0), 0);
const near = (a: number, b: number) => Math.abs(a - b) <= TOL;

/** Names of the arithmetic checks of the form that the reading does NOT satisfy (empty = coherent). */
export function readConsistency(model: TaxModelId, read: ReadTaxModel): string[] {
  const b = read.boxes;
  const v = (k: number) => b[String(k)] ?? 0;
  const failed: string[] = [];
  const check = (name: string, ok: boolean) => { if (!ok) failed.push(name); };

  if (model === '303') {
    check('27 = 152+03+155+06+09+11+13+15+158+18+21+24+26', near(v(27), sum(b, [152, 3, 155, 6, 9, 11, 13, 15, 158, 18, 21, 24, 26])));
    check('45 = 29+31+33+35+37+39+41+42+43+44', near(v(45), sum(b, [29, 31, 33, 35, 37, 39, 41, 42, 43, 44])));
    check('46 = 27 - 45', near(v(46), v(27) - v(45)));
    check('64 = 46+58+76', near(v(64), sum(b, [46, 58, 76])));
    check('69 = 66+77-78+68', near(v(69), v(66) + v(77) - v(78) + v(68)));
    check('71 = 69-70+109', near(v(71), v(69) - v(70) + v(109)));
  } else if (model === '130') {
    check('03 = 01 - 02', near(v(3), v(1) - v(2)));
    check('04 = 20% of 03', v(3) <= 0 ? near(v(4), 0) : near(v(4), Math.round(v(3) * 20) / 100));
    check('07 = 04-05-06', near(v(7), v(4) - v(5) - v(6)));
    check('14 = 12 - 13', near(v(14), v(12) - v(13)));
    check('17 = 14-15-16', near(v(17), v(14) - v(15) - v(16)));
    check('19 = 17 - 18', near(v(19), v(17) - v(18)));
  } else if (model === '390') {
    check('34 = sum of the issued quotas', near(v(34), sum(b, QUOTAS_390)));
    check('47 = 34 + recargo de equivalencia', near(v(47), sum(b, [34, 664, 692, 36, 666, 694, 600, 602, 42, 44, 46])));
    check('64 = 49+513+51+521+53+55+57+59+598+61+661+62+652+63+522', near(v(64), sum(b, [49, 513, 51, 521, 53, 55, 57, 59, 598, 61, 661, 62, 652, 63, 522])));
    check('65 = 47 - 64', near(v(65), v(47) - v(64)));
    check('86 = 84 + 659 - 85', near(v(86), v(84) + v(659) - v(85)));
    if (v(86) < 0 && (v(97) || v(662))) check('97 + 662 = -86', near(v(97) + v(662), -v(86)));
  } else if (read.operators.length) {
    check('02 = sum of the operators', near(v(2), read.operators.reduce((s, o) => s + o.base, 0)));
    check('01 = number of operators', v(1) === 0 || v(1) === read.operators.length);
  }
  return failed;
}
