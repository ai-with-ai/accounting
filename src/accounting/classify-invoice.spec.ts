import { classifyInvoice } from './classify-invoice';

const OWNER = { name: 'Carlos', surname: 'Esteban Peña' };

describe('classifyInvoice', () => {
  it('CARLOS (income): the owner issues the invoice to his client', () => {
    expect(classifyInvoice('Carlos Esteban Peña', 'Servicios de consultoría', OWNER)).toEqual({ CONCEPT: 'CARLOS', TYPE: 'INGRESO' });
  });

  it('recognises the owner regardless of case, accents or word order', () => {
    expect(classifyInvoice('ESTEBAN PEÑA, CARLOS', '', OWNER)?.CONCEPT).toBe('CARLOS');
    expect(classifyInvoice('carlos esteban pena', '', OWNER)?.CONCEPT).toBe('CARLOS');
  });

  it('SS (expense): "seguridad social" appears in the invoice', () => {
    expect(classifyInvoice('Tesorería General', 'Cuota de autónomos - Seguridad Social', OWNER))
      .toEqual({ CONCEPT: 'SS', TYPE: 'GASTO' });
    expect(classifyInvoice('Tesorería General de la SEGURIDAD SOCIAL', '', OWNER)?.CONCEPT).toBe('SS');
  });

  it('FENERO and AUREN (expenses): issued by them', () => {
    expect(classifyInvoice('Fenero Asesores S.L.', 'Honorarios', OWNER)).toEqual({ CONCEPT: 'FENERO', TYPE: 'GASTO' });
    expect(classifyInvoice('AUREN Consultores', 'Gestión trimestral', OWNER)).toEqual({ CONCEPT: 'AUREN', TYPE: 'GASTO' });
  });

  it('only looks at the issuer for Fenero / Auren, not at who the invoice is addressed to', () => {
    expect(classifyInvoice('Amazon EU', 'Factura para Auren y Fenero', OWNER)?.CONCEPT).toBe('BUY');
  });

  it('BUY (expense): any other invoice with a known issuer', () => {
    expect(classifyInvoice('Amazon EU S.à r.l.', 'Teclado', OWNER)).toEqual({ CONCEPT: 'BUY', TYPE: 'GASTO' });
  });

  it('deduces nothing when the issuer could not be read', () => {
    expect(classifyInvoice('', 'algo', OWNER)).toBeUndefined();
  });

  it('does not take every invoice for CARLOS when the owner is unknown', () => {
    expect(classifyInvoice('Carlos Esteban Peña', '', { name: '', surname: '' })?.CONCEPT).toBe('BUY');
  });
});
