import { taxModelName } from './tax-model-name';

describe('taxModelName', () => {
  it('names quarterly models with year, quarter and model', () => {
    expect(taxModelName({ model: '303', year: 2023, period: '2T' })).toBe('2023-T2-Mod-303');
    expect(taxModelName({ model: '349', year: 2024, period: '4T' })).toBe('2024-T4-Mod-349');
  });

  it('names the annual 390 without quarter', () => {
    expect(taxModelName({ model: '390', year: 2023, period: null })).toBe('2023-Mod-390');
    expect(taxModelName({ model: '390', year: 2023, period: '0A' })).toBe('2023-Mod-390');
  });

  it('refuses documents that do not say which model, year or quarter they are', () => {
    expect(taxModelName({ model: null, year: 2023, period: '2T' })).toBeNull();
    expect(taxModelName({ model: '303', year: null, period: '2T' })).toBeNull();
    expect(taxModelName({ model: '303', year: 2023, period: null })).toBeNull();
    expect(taxModelName({ model: '130', year: 2023, period: '0A' })).toBeNull();
  });
});
