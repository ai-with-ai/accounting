import type { ReadTaxModel } from './tax-validate';

/** A model PDF kept on the server, as the models endpoint lists it. */
export interface UploadedModel { name: string; model: string; year: number; quarter: number | null; size: number; mtime: number }

/**
 * Name an uploaded model is stored and listed under: <yyyy>-T<1-4>-Mod-<model>, or <yyyy>-Mod-390 for the annual 390.
 * Null when the document does not say which model, year or quarter it is.
 */
export function taxModelName(read: Pick<ReadTaxModel, 'model' | 'year' | 'period'>): string | null {
  if (!read.model || read.year === null) return null;
  if (read.model === '390') return `${read.year}-Mod-390`;
  const quarter = /^([1-4])T$/.exec(read.period ?? '')?.[1];
  return quarter ? `${read.year}-T${quarter}-Mod-${read.model}` : null;
}
