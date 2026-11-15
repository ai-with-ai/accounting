const plain = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export interface InvoiceOwner { name: string; surname: string }

/**
 * Concept and type of an invoice, from what was read in it. Deterministic rules, not a model guess:
 *   SS      – the text mentions "seguridad social"                    → GASTO
 *   FENERO  – issued by Fenero (to the owner)                         → GASTO
 *   AUREN   – issued by Auren (to the owner)                          → GASTO
 *   CARLOS  – issued by the owner himself to his client               → INGRESO
 *   BUY     – any other invoice whose issuer is known                 → GASTO
 * Nothing is deduced when the issuer could not be read (and it is not Social Security).
 */
export function classifyInvoice(
  issuer: string, text: string, owner: InvoiceOwner,
): { CONCEPT: string; TYPE: string } | undefined {
  const who = plain(issuer);
  if (plain(`${issuer} ${text}`).includes('seguridad social')) return { CONCEPT: 'SS', TYPE: 'GASTO' };
  if (!who.trim()) return undefined;
  if (who.includes('fenero')) return { CONCEPT: 'FENERO', TYPE: 'GASTO' };
  if (who.includes('auren')) return { CONCEPT: 'AUREN', TYPE: 'GASTO' };

  const first = plain(owner.name).trim();
  const lastName = plain(owner.surname).trim().split(/\s+/)[0] ?? '';
  if (first && lastName && who.includes(first) && who.includes(lastName)) return { CONCEPT: 'CARLOS', TYPE: 'INGRESO' };
  return { CONCEPT: 'BUY', TYPE: 'GASTO' };
}
