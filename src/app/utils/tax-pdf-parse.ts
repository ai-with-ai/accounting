import { PdfItem } from './pdf-text';
import { ReadOperator, ReadTaxModel } from './tax-validate';

/**
 * Turns the positioned text of an AEAT tax form (modelo 303, 130 or 349) into plain data, with no guessing:
 *  - a BOX NUMBER is a small integer ("28"); an AMOUNT is bigger text with a number format ("15,95", "24.000,00", "3");
 *  - an amount belongs to the box number that sits on its row, immediately to its left;
 *  - the model number is the big "303"/"130"/"349" of the heading; year, period and NIF are the first items with their format.
 */
const LABEL_MAX_HEIGHT = 7.6;
const VALUE_MIN_HEIGHT = 8.5;
const ROW_TOLERANCE = 4;

const isLabel = (i: PdfItem) => i.h <= LABEL_MAX_HEIGHT && /^\d{1,3}$/.test(i.str);
const AMOUNT = /^-?\d{1,3}(\.\d{3})*(,\d+)?$/;
const isAmount = (i: PdfItem) => i.h >= VALUE_MIN_HEIGHT && AMOUNT.test(i.str);

/** "24.000,00" → 24000, "-3,35" → -3.35, "3" → 3. */
export function parseSpanishAmount(s: string): number {
  return Number(s.replace(/\./g, '').replace(',', '.'));
}

export function parseTaxPdf(pages: PdfItem[][]): ReadTaxModel {
  const all = pages.flat();
  const big = (re: RegExp, minH: number) => all.find(i => i.h >= minH && re.test(i.str))?.str ?? null;

  const model = big(/^(303|130|349|390)$/, 20) ?? /Modelo\s*(303|130|349|390)/.exec(all.map(i => i.str).join(' '))?.[1] ?? null;
  const yearStr = big(/^20\d{2}$/, VALUE_MIN_HEIGHT);
  const period = big(/^[1-4]T$/, VALUE_MIN_HEIGHT);
  const nif = big(/^[XYZ]?\d{7,8}[A-Z]$/, VALUE_MIN_HEIGHT);

  // box → amount; when a box seems to hold two different amounts the one furthest to the right (the real cell) wins
  const boxes: Record<string, number> = {};
  const boxX: Record<string, number> = {};
  for (const items of pages) {
    const labels = items.filter(isLabel);
    for (const v of items.filter(isAmount)) {
      const label = labels
        .filter(l => l.x < v.x && Math.abs(l.y - v.y) <= ROW_TOLERANCE)
        .sort((a, b) => b.x - a.x)[0];
      if (!label) continue;
      const key = String(Number(label.str));
      if (key in boxes && boxX[key] >= v.x) continue;
      boxes[key] = parseSpanishAmount(v.str);
      boxX[key] = v.x;
    }
  }

  return {
    model,
    year: yearStr ? Number(yearStr) : null,
    period,
    nif,
    boxes,
    operators: model === '349' ? parseOperators(pages) : [],
  };
}

/** Operator lines of the modelo 349 interior sheets: country, EU VAT number, name…, key (a letter) and amount. */
function parseOperators(pages: PdfItem[][]): ReadOperator[] {
  const operators: ReadOperator[] = [];
  for (const items of pages) {
    const text = items.filter(i => i.h >= VALUE_MIN_HEIGHT).sort((a, b) => a.y - b.y || a.x - b.x);
    const rows: PdfItem[][] = [];
    for (const it of text) {
      const row = rows[rows.length - 1];
      if (row && Math.abs(it.y - row[0].y) <= 3) row.push(it);
      else rows.push([it]);
    }
    for (const row of rows) {
      const r = [...row].sort((a, b) => a.x - b.x);
      if (r.length < 5) continue;
      const [country, nifItem] = r;
      const amount = r[r.length - 1];
      const clave = r[r.length - 2];
      if (!/^[A-Z]{2}$/.test(country.str) || !/^[A-Z0-9]{5,15}$/.test(nifItem.str)) continue;
      if (!/^[A-Z]$/.test(clave.str) || !AMOUNT.test(amount.str)) continue;
      operators.push({
        country: country.str,
        nif: nifItem.str,
        name: r.slice(2, -2).map(i => i.str).join(' '),
        clave: clave.str,
        base: parseSpanishAmount(amount.str),
      });
    }
  }
  return operators;
}
