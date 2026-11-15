import { VatInvoice, r2 } from './vat303';

/**
 * Draft of the Spanish "declaración recapitulativa de operaciones intracomunitarias" (modelo 349).
 *
 * The invoices do not store who the counterparty is, so the operations are GROUPED by concept and side
 * (income / purchases) and the user fills in the operator of each group once (country, EU VAT number, name, key).
 *
 * Which invoices count: the international ones without VAT (the same ones the 303 treats as intra-community),
 * except Social Security. The quarter of an invoice is decided as in the 303 (see vat303.ts).
 *
 * Default keys follow INTRA_TYPE: income → "E" (goods delivered) or "S" (services supplied); purchases → "A" (goods acquired)
 * or "I" (services acquired). Without it: income "S", purchases "A". The user can change them.
 * Goods and services of the same concept are different lines (their keys differ).
 */
export interface Intra349Group {
  /** `${I|G}:${CONCEPT}` — stable id used to remember the operator. */
  key: string;
  concept: string;
  side: 'INGRESO' | 'GASTO';
  defaultClave: string;
  count: number;
  base: number;
}

export interface Intra349Operator {
  country: string;
  nif: string;
  name: string;
  clave: string;
}

export interface Intra349Line extends Intra349Operator {
  key: string;
  concept: string;
  side: 'INGRESO' | 'GASTO';
  count: number;
  base: number;
}

export interface Modelo349 {
  lines: Intra349Line[];
  /** Box 01: number of operator lines. */
  operators: number;
  /** Box 02: total amount of the intra-community operations. */
  amount: number;
  /** Lines still lacking country, EU VAT number or name. */
  incomplete: Intra349Line[];
}

export const CLAVES_349 = ['A', 'E', 'T', 'S', 'I', 'M', 'H', 'R', 'C'] as const;

export function intraGroups(rows: VatInvoice[]): Intra349Group[] {
  const map = new Map<string, Intra349Group>();
  for (const i of rows) {
    if (!i.INTRA_COMMUNITY || Number(i.VAT_AMOUNT) > 0 || i.CONCEPT === 'SS') continue;
    const side = i.TYPE === 'INGRESO' ? 'INGRESO' : 'GASTO';
    const type = i.INTRA_TYPE ?? null;
    const key = `${side === 'INGRESO' ? 'I' : 'G'}:${i.CONCEPT}${type ? ':' + type : ''}`;   // no suffix when not stated: keeps the old key
    let g = map.get(key);
    if (!g) {
      const goods = type === 'GOOD';
      const defaultClave = side === 'INGRESO' ? (goods ? 'E' : 'S') : (type === 'SERVICE' ? 'I' : 'A');
      g = { key, concept: i.CONCEPT, side, defaultClave, count: 0, base: 0 };
      map.set(key, g);
    }
    g.count++;
    g.base += Number(i.BASE_AMOUNT);
  }
  // purchases first, then income, each by concept
  return [...map.values()]
    .map(g => ({ ...g, base: r2(g.base) }))
    .sort((a, b) => (a.side === b.side ? a.concept.localeCompare(b.concept) : a.side === 'GASTO' ? -1 : 1));
}

export function computeModelo349(groups: Intra349Group[], operators: Record<string, Partial<Intra349Operator>>): Modelo349 {
  const lines: Intra349Line[] = groups.map(g => {
    const o = operators[g.key] ?? {};
    return {
      key: g.key, concept: g.concept, side: g.side, count: g.count, base: g.base,
      country: (o.country ?? '').trim().toUpperCase(),
      nif: (o.nif ?? '').trim().toUpperCase(),
      name: (o.name ?? '').trim().toUpperCase(),
      clave: o.clave || g.defaultClave,
    };
  });
  return {
    lines,
    operators: lines.length,
    amount: r2(lines.reduce((s, l) => s + l.base, 0)),
    incomplete: lines.filter(l => !l.country || !l.nif || !l.name),
  };
}
