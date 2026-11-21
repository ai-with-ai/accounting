import { parseTaxModelName, taxModelPath } from './invoice-storage';

describe('parseTaxModelName', () => {
  it('accepts quarterly models with their quarter', () => {
    expect(parseTaxModelName('2023-T2-Mod-303')).toEqual({ name: '2023-T2-Mod-303', model: '303', year: 2023, quarter: 2 });
    expect(parseTaxModelName('2024-T4-Mod-130')?.quarter).toBe(4);
  });

  it('accepts the annual 390 without quarter', () => {
    expect(parseTaxModelName('2023-Mod-390')).toEqual({ name: '2023-Mod-390', model: '390', year: 2023, quarter: null });
  });

  it('rejects a quarter on the 390 and a missing quarter on the others', () => {
    expect(parseTaxModelName('2023-T1-Mod-390')).toBeUndefined();
    expect(parseTaxModelName('2023-Mod-303')).toBeUndefined();
  });

  it('rejects anything that is not exactly the format (also path tricks)', () => {
    for (const bad of ['2023-T5-Mod-303', '2023-T2-Mod-111', '../2023-T2-Mod-303', '2023-T2-Mod-303.pdf', '2023-T2-Mod-303/../x', '']) {
      expect(parseTaxModelName(bad)).toBeUndefined();
    }
  });
});

describe('taxModelPath', () => {
  it('keeps the models of a user in their own "models" folder', () => {
    expect(taxModelPath('CarlosEsteban', '2023-T2-Mod-303')).toBe('CarlosEsteban/models/2023-T2-Mod-303.pdf');
  });
});
