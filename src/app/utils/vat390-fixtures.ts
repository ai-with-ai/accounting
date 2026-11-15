import { VatInvoice } from './vat303';

let id = 0;
const inv = (o: Partial<VatInvoice>): VatInvoice => ({
  ID: ++id, INVOICE_DATE: '2025-02-10', INVOICE_YEAR: 2025, INVOICE_QUARTER: 1, TYPE: 'GASTO', CONCEPT: 'BUY',
  STATUS: 'PRESENTADO_T1', VAT_RATE: 0, VAT_AMOUNT: '0.00', BASE_AMOUNT: '0.00', INTRA_COMMUNITY: 0, DOCUMENT: 'x.pdf', ...o,
});

/** Invoices behind a 2025 return of the same shape as the real one. */
export const YEAR_2025: VatInvoice[] = [
  inv({ BASE_AMOUNT: '1016.76', VAT_RATE: 21, VAT_AMOUNT: '213.57' }),
  inv({ TYPE: 'ACTIVO', BASE_AMOUNT: '547.93', VAT_RATE: 21, VAT_AMOUNT: '115.06' }),
  inv({ BASE_AMOUNT: '1546.24', INTRA_COMMUNITY: 1, STATUS: 'PRESENTADO_T4', INVOICE_QUARTER: 4 }),
  inv({ BASE_AMOUNT: '29.99', INTRA_COMMUNITY: 1, STATUS: 'PRESENTADO_T4', INVOICE_QUARTER: 4 }),
  inv({ TYPE: 'INGRESO', BASE_AMOUNT: '108487.50', INTRA_COMMUNITY: 1 }),
  inv({ CONCEPT: 'SS', BASE_AMOUNT: '297.67' }),
];
